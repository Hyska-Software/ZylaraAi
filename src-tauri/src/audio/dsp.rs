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
}
