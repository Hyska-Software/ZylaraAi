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

/// Taxa de saída exigida pelo Whisper e pelo motor de streaming.
pub const TARGET_SAMPLE_RATE: u32 = 16_000;
/// Tamanho do bloco de entrada do reamostrador FFT (frames por canal).
const RESAMPLER_CHUNK_FRAMES: usize = 1024;
/// Janela mínima de áudio por evento de nível (512 amostras a 16 kHz ≈ 32 ms,
/// ~31 atualizações por segundo para a waveform do composer).
pub const LEVEL_WINDOW_SAMPLES: usize = 512;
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

    /// Acumula o bloco e devolve `Some(level)` (0..=1000) quando a janela fecha.
    pub fn push(&mut self, samples: &[f32]) -> Option<u16> {
        for &sample in samples {
            if sample.is_finite() {
                let value = f64::from(sample);
                self.energy += value * value;
                self.samples += 1;
            }
        }
        if self.samples < LEVEL_WINDOW_SAMPLES {
            return None;
        }
        let rms = (self.energy / self.samples as f64).sqrt() as f32;
        self.energy = 0.0;
        self.samples = 0;
        Some(level_from_rms(rms))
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
    fn level_meter_emits_one_level_per_window_and_ignores_non_finite() {
        let mut meter = LevelMeter::new();
        let half = vec![0.5_f32; LEVEL_WINDOW_SAMPLES / 2];
        assert_eq!(meter.push(&half), None);
        let level = meter.push(&half).expect("fecha a janela");
        assert!((950..=1000).contains(&level), "meia escala: {level}");
        // A janela seguinte recomeça do zero: silêncio → 0.
        assert_eq!(meter.push(&vec![0.0; LEVEL_WINDOW_SAMPLES]), Some(0));

        let mut only_nan = LevelMeter::new();
        assert_eq!(
            only_nan.push(&vec![f32::NAN; LEVEL_WINDOW_SAMPLES]),
            None,
            "amostras não finitas não contam para fechar a janela"
        );
        assert_eq!(only_nan.push(&vec![0.0; LEVEL_WINDOW_SAMPLES]), Some(0));
    }
}
