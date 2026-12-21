//! DSP puro do ditado: downmix para mono e reamostragem em streaming para
//! 16 kHz mono (taxa do Whisper).
//!
//! A captura entrega blocos no formato/taxa do dispositivo; o callback só
//! converte amostras para mono f32. A reamostragem acontece na thread de
//! trabalho, em blocos fixos (`rubato::Fft`), fora do caminho de tempo real.

use std::collections::VecDeque;

use anyhow::{anyhow, bail, Result};
use audioadapter_buffers::direct::InterleavedSlice;
use rubato::{Fft, FixedSync, Resampler};

use crate::audio::stream::GATE_HOP_SAMPLES;

/// Taxa de saída exigida pelo Whisper e pelo motor de streaming.
pub const TARGET_SAMPLE_RATE: u32 = 16_000;
/// Tamanho do bloco de entrada do reamostrador FFT (frames por canal).
const RESAMPLER_CHUNK_FRAMES: usize = 1024;
/// Janela de um evento de nível: 800 amostras a 16 kHz = 50 ms (~20 níveis/s),
/// cadência suficiente para a waveform interpolada no composer.
pub const LEVEL_WINDOW_SAMPLES: usize = 800;
/// Piso e faixa dinâmica (dBFS) usados para normalizar o nível visual 0..1000.
const LEVEL_FLOOR_DB: f32 = -55.0;
const LEVEL_RANGE_DB: f32 = 50.0;

/// Converte um RMS linear em nível visual 0..=1000 (escala logarítmica entre
/// -55 dBFS e -5 dBFS). Silêncio e valores não finitos viram 0.
pub fn level_from_rms(rms: f32) -> u16 {
    if !rms.is_finite() || rms <= 0.0 {
        return 0;
    }
    let db = 20.0 * rms.log10();
    let normalized = ((db - LEVEL_FLOOR_DB) / LEVEL_RANGE_DB).clamp(0.0, 1.0);
    (normalized * 1000.0).round() as u16
}

/// Medidor de nível da waveform: agrega a energia (RMS) de blocos PCM a 16 kHz
/// e emite um nível a cada `LEVEL_WINDOW_SAMPLES` amostras.
#[derive(Debug, Default)]
pub struct LevelMeter {
    energy: f64,
    samples: usize,
}

impl LevelMeter {
    pub fn new() -> Self {
        Self::default()
    }

    /// Acumula amostras e emite um nível (0..=1000) a cada janela fechada.
    /// Blocos maiores que a janela geram vários níveis e a sobra é preservada
    /// para a janela seguinte; amostras não finitas são ignoradas.
    pub fn push_each(&mut self, samples: &[f32], mut emit: impl FnMut(u16)) {
        for &sample in samples {
            if !sample.is_finite() {
                continue;
            }
            let value = f64::from(sample);
            self.energy += value * value;
            self.samples += 1;
            if self.samples == LEVEL_WINDOW_SAMPLES {
                let rms = (self.energy / self.samples as f64).sqrt() as f32;
                emit(level_from_rms(rms));
                self.energy = 0.0;
                self.samples = 0;
            }
        }
    }
}

/// Agrupa PCM 16 kHz em blocos de 100 ms (um hop do VAD) para atravessar o
/// canal pump → motor sem uma mensagem por callback do dispositivo.
#[derive(Debug, Default)]
pub struct PcmChunker {
    pending: Vec<f32>,
}

impl PcmChunker {
    pub fn new() -> Self {
        Self {
            pending: Vec::with_capacity(GATE_HOP_SAMPLES * 2),
        }
    }

    /// Acrescenta amostras e entrega blocos completos de `GATE_HOP_SAMPLES`.
    pub fn push(&mut self, samples: &[f32], mut emit: impl FnMut(Vec<f32>)) {
        self.pending.extend_from_slice(samples);
        while self.pending.len() >= GATE_HOP_SAMPLES {
            let chunk: Vec<f32> = self.pending.drain(..GATE_HOP_SAMPLES).collect();
            emit(chunk);
        }
    }

    /// Entrega o resto acumulado ao encerrar a captura; o chunker fica vazio.
    pub fn flush(&mut self, mut emit: impl FnMut(Vec<f32>)) {
        if !self.pending.is_empty() {
            emit(std::mem::take(&mut self.pending));
        }
    }
}

struct FftResampler {
    resampler: Fft<f32>,
    input_frames: usize,
    output_capacity: usize,
}

/// Reamostrador incremental: aceita blocos de qualquer tamanho e devolve
/// amostras a 16 kHz. Quando a taxa já é 16 kHz, é passthrough.
pub struct StreamResampler {
    inner: Option<FftResampler>,
    pending: VecDeque<f32>,
    chunk: Vec<f32>,
    output: Vec<f32>,
}

impl StreamResampler {
    pub fn new(input_rate: u32) -> Result<Self> {
        if input_rate == 0 {
            bail!(crate::i18n::t("audio.errors.invalidSampleRate"));
        }
        if input_rate == TARGET_SAMPLE_RATE {
            return Ok(Self {
                inner: None,
                pending: VecDeque::new(),
                chunk: Vec::new(),
                output: Vec::new(),
            });
        }
        let resampler = Fft::<f32>::new(
            input_rate as usize,
            TARGET_SAMPLE_RATE as usize,
            RESAMPLER_CHUNK_FRAMES,
            1,
            FixedSync::Input,
        )
        .map_err(|error| {
            anyhow!(crate::i18n::t_args(
                "audio.errors.resamplerCreateFailed",
                &[("detail", &format!("{error:?}"))],
            ))
        })?;
        let input_frames = resampler.input_frames_next();
        let output_capacity = resampler.output_frames_max();
        Ok(Self {
            inner: Some(FftResampler {
                resampler,
                input_frames,
                output_capacity,
            }),
            pending: VecDeque::with_capacity(input_frames * 2),
            chunk: vec![0.0; input_frames],
            output: vec![0.0; output_capacity],
        })
    }

    /// Processa `mono` (taxa de entrada) e acrescenta as amostras a 16 kHz em
    /// `out`. O que sobra para completar um bloco fica retido para a próxima
    /// chamada (latência de até um bloco de 1024 frames).
    pub fn push(&mut self, mono: &[f32], out: &mut Vec<f32>) -> Result<()> {
        if self.inner.is_none() {
            out.extend_from_slice(mono);
            return Ok(());
        }
        self.pending.extend(mono.iter().copied());
        let input_frames = self
            .inner
            .as_ref()
            .map(|inner| inner.input_frames)
            .unwrap_or(0);
        while self.pending.len() >= input_frames && input_frames > 0 {
            for slot in &mut self.chunk {
                *slot = self.pending.pop_front().unwrap_or(0.0);
            }
            self.process_chunk(out)?;
        }
        Ok(())
    }

    fn process_chunk(&mut self, out: &mut Vec<f32>) -> Result<()> {
        let Some(inner) = self.inner.as_mut() else {
            return Ok(());
        };
        let input = InterleavedSlice::new(&self.chunk, 1, inner.input_frames).map_err(|error| {
            anyhow!(crate::i18n::t_args(
                "audio.errors.invalidAudioBuffer",
                &[("detail", &format!("{error:?}"))],
            ))
        })?;
        let written = {
            let mut output = InterleavedSlice::new_mut(
                &mut self.output,
                1,
                inner.output_capacity,
            )
            .map_err(|error| {
                anyhow!(crate::i18n::t_args(
                    "audio.errors.invalidAudioBuffer",
                    &[("detail", &format!("{error:?}"))],
                ))
            })?;
            let (_read, written) = inner
                .resampler
                .process_into_buffer(&input, &mut output, None)
                .map_err(|error| {
                    anyhow!(crate::i18n::t_args(
                        "audio.errors.resampleFailed",
                        &[("detail", &format!("{error:?}"))],
                    ))
                })?;
            written
        };
        out.extend_from_slice(&self.output[..written.min(self.output.len())]);
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sine(freq_hz: f32, rate: u32, seconds: f32) -> Vec<f32> {
        let frames = (rate as f32 * seconds).round() as usize;
        (0..frames)
            .map(|i| {
                let t = i as f32 / rate as f32;
                (2.0 * std::f32::consts::PI * freq_hz * t).sin() * 0.5
            })
            .collect()
    }

    fn rms(samples: &[f32]) -> f32 {
        if samples.is_empty() {
            return 0.0;
        }
        (samples.iter().map(|s| s * s).sum::<f32>() / samples.len() as f32).sqrt()
    }

    #[test]
    fn same_rate_is_a_lossless_passthrough() {
        let mut resampler = StreamResampler::new(16_000).expect("resampler");
        let input: Vec<f32> = (0..5_000).map(|i| (i as f32 * 0.01).sin()).collect();
        let mut out = Vec::new();
        for chunk in input.chunks(333) {
            resampler.push(chunk, &mut out).expect("push");
        }
        assert_eq!(out, input);
    }

    #[test]
    fn resamples_48k_to_16k_preserving_signal() {
        let mut resampler = StreamResampler::new(48_000).expect("resampler");
        let input = sine(300.0, 48_000, 0.5);
        let mut out = Vec::new();
        for chunk in input.chunks(333) {
            resampler.push(chunk, &mut out).expect("push");
        }
        // 0,5 s a 16 kHz = 8000 amostras (menos o bloco ainda retido).
        assert!(
            (7_600..=8_050).contains(&out.len()),
            "saída inesperada: {} amostras",
            out.len()
        );
        assert!(out.iter().all(|sample| sample.is_finite()));
        assert!((rms(&out) - 0.353).abs() < 0.08, "rms={}", rms(&out));
    }

    #[test]
    fn resamples_44k1_to_16k_in_variable_chunks() {
        let mut resampler = StreamResampler::new(44_100).expect("resampler");
        let input = sine(440.0, 44_100, 1.0);
        let mut out = Vec::new();
        for chunk in input.chunks(640) {
            resampler.push(chunk, &mut out).expect("push");
        }
        assert!(
            (15_000..=16_100).contains(&out.len()),
            "saída inesperada: {} amostras",
            out.len()
        );
        assert!(out.iter().all(|sample| sample.is_finite()));
        assert!(rms(&out) > 0.2);
    }

    #[test]
    fn rejects_zero_sample_rate() {
        assert!(StreamResampler::new(0).is_err());
    }

    #[test]
    fn level_from_rms_maps_decibels_to_visual_range() {
        assert_eq!(level_from_rms(0.0), 0);
        assert_eq!(level_from_rms(-0.2), 0);
        assert_eq!(level_from_rms(f32::NAN), 0);
        assert_eq!(level_from_rms(f32::INFINITY), 0);
        assert_eq!(level_from_rms(1e-7), 0, "abaixo do piso de -55 dBFS");
        let speech = level_from_rms(0.05);
        assert!((550..=650).contains(&speech), "fala típica: {speech}");
        assert_eq!(level_from_rms(1.0), 1000);
    }

    #[test]
    fn level_meter_emits_per_window_and_preserves_leftover() {
        let mut meter = LevelMeter::new();

        // Duas janelas cheias + meia janela: emite 2 níveis e guarda a sobra.
        let mut levels = Vec::new();
        let block = vec![0.5_f32; LEVEL_WINDOW_SAMPLES * 2 + LEVEL_WINDOW_SAMPLES / 2];
        meter.push_each(&block, |level| levels.push(level));
        assert_eq!(levels.len(), 2);
        assert!(levels.iter().all(|&level| (950..=1000).contains(&level)));

        // Completar a janela com silêncio mistura metade 0,5 + metade 0.
        levels.clear();
        meter.push_each(&vec![0.0; LEVEL_WINDOW_SAMPLES / 2], |level| {
            levels.push(level)
        });
        assert_eq!(levels.len(), 1);
        assert!(
            (850..=980).contains(&levels[0]),
            "metade da energia: {}",
            levels[0]
        );

        // Janela seguinte começa zerada: silêncio → 0.
        levels.clear();
        meter.push_each(&vec![0.0; LEVEL_WINDOW_SAMPLES], |level| levels.push(level));
        assert_eq!(levels, vec![0]);

        // Blocos pequenos acumulam até fechar a janela.
        let mut small = LevelMeter::new();
        let mut emitted = Vec::new();
        small.push_each(&vec![0.5; LEVEL_WINDOW_SAMPLES / 2], |level| {
            emitted.push(level)
        });
        assert!(emitted.is_empty());
        small.push_each(&vec![0.5; LEVEL_WINDOW_SAMPLES / 2], |level| {
            emitted.push(level)
        });
        assert_eq!(emitted.len(), 1);

        // Amostras não finitas não contam e não fecham a janela.
        let mut only_nan = LevelMeter::new();
        let mut nan_levels = Vec::new();
        only_nan.push_each(&vec![f32::NAN; LEVEL_WINDOW_SAMPLES], |level| {
            nan_levels.push(level)
        });
        assert!(nan_levels.is_empty());
        only_nan.push_each(&vec![0.0; LEVEL_WINDOW_SAMPLES], |level| {
            nan_levels.push(level)
        });
        assert_eq!(nan_levels, vec![0]);
    }

    #[test]
    fn pcm_chunker_emits_100ms_chunks_and_flushes_the_remainder() {
        let mut chunker = PcmChunker::new();
        let mut chunks: Vec<Vec<f32>> = Vec::new();

        let first = vec![0.25_f32; GATE_HOP_SAMPLES / 2];
        let second = vec![-0.25_f32; GATE_HOP_SAMPLES + 400];
        chunker.push(&first, |chunk| chunks.push(chunk));
        assert!(chunks.is_empty(), "meio bloco ainda não pode sair");
        chunker.push(&second, |chunk| chunks.push(chunk));
        assert_eq!(chunks.len(), 1);
        assert_eq!(chunks[0].len(), GATE_HOP_SAMPLES);
        assert!(chunks[0][..GATE_HOP_SAMPLES / 2]
            .iter()
            .all(|&sample| sample == 0.25));
        assert!(chunks[0][GATE_HOP_SAMPLES / 2..]
            .iter()
            .all(|&sample| sample == -0.25));

        chunker.flush(|chunk| chunks.push(chunk));
        assert_eq!(chunks.len(), 2);
        assert_eq!(chunks[1].len(), 1200);
        assert!(chunks[1].iter().all(|&sample| sample == -0.25));
        chunker.flush(|chunk| chunks.push(chunk));
        assert_eq!(chunks.len(), 2, "flush sem sobra não emite nada");

        // Um bloco maior que vários hops gera todos os chunks cheios + resto.
        let mut bulk = PcmChunker::new();
        let mut bulk_chunks = Vec::new();
        bulk.push(&vec![0.1; GATE_HOP_SAMPLES * 2 + 123], |chunk| {
            bulk_chunks.push(chunk)
        });
        bulk.flush(|chunk| bulk_chunks.push(chunk));
        let sizes: Vec<usize> = bulk_chunks.iter().map(Vec::len).collect();
        assert_eq!(sizes, vec![GATE_HOP_SAMPLES, GATE_HOP_SAMPLES, 123]);
    }
}
