//! Adaptadores reais do motor: Whisper (whisper-rs/whisper.cpp) e VAD Silero.
//!
//! `WhisperTranscriber` implementa `StreamingTranscriber`; `SileroGate`
//! implementa `SpeechGate`. Os parâmetros seguem as recomendações do
//! whisper.cpp para ditado em tempo real: ganancioso, sem fallback de
//! temperatura, `suppress_blank`/`suppress_nst`, janela sem contexto entre
//! decodes e idioma fixado na sessão (auto detectado na primeira fala).

use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;

use anyhow::{anyhow, Result};
use whisper_rs::{
    FullParams, SamplingStrategy, WhisperContext, WhisperContextParameters, WhisperState,
    WhisperVadContext, WhisperVadContextParams, WhisperVadParams,
};

use crate::audio::stream::{
    SpeechGate, StreamingTranscriber, GATE_WINDOW_SAMPLES, SILENCE_FINALIZE_MS,
};

/// Threads máximas usadas pelo Whisper (deixa CPU livre para a UI).
pub const WHISPER_THREADS_MAX: usize = 4;

/// Threads do Whisper para uma máquina com `cpus` núcleos lógicos: no máximo
/// metade deles (entre 1 e `WHISPER_THREADS_MAX`) para que a WebView e o
/// streaming de texto continuem responsivos durante os decodes.
pub fn whisper_thread_count(cpus: usize) -> i32 {
    (cpus / 2).clamp(1, WHISPER_THREADS_MAX) as i32
}

/// Callback de cancelamento para o whisper.cpp. Recebe o ponteiro do
/// `AtomicBool` de cancelamento (mantido vivo pelo `Arc` durante `full`).
unsafe extern "C" fn abort_on_cancel(user_data: *mut std::ffi::c_void) -> bool {
    if user_data.is_null() {
        return false;
    }
    // SAFETY: `user_data` aponta para o `AtomicBool` dentro do `Arc` que vive
    // até depois de `state.full(...)` retornar; o callback só lê o atomic.
    let cancelled = &*(user_data as *const AtomicBool);
    cancelled.load(Ordering::Relaxed)
}

/// Whisper multilíngue local. O contexto fica vivo enquanto a sessão durar e
/// é liberado quando a sessão termina.
pub struct WhisperTranscriber {
    /// Dono do contexto C; precisa ser dropado depois do `state`.
    _ctx: WhisperContext,
    state: WhisperState,
    requested_language: Option<String>,
    pinned_language: Option<String>,
    threads: i32,
    cancelled: Arc<AtomicBool>,
}

impl WhisperTranscriber {
    pub fn load(model_path: &Path, language: &str, cancelled: Arc<AtomicBool>) -> Result<Self> {
        let path = model_path
            .to_str()
            .ok_or_else(|| anyhow!(crate::i18n::t("audio.errors.invalidPath")))?;
        let mut context_params = WhisperContextParameters::default();
        context_params.use_gpu(false);
        let ctx = WhisperContext::new_with_params(path, context_params).map_err(|error| {
            anyhow!(
                "{}: {error:?}",
                crate::i18n::t("audio.errors.modelLoadFailed")
            )
        })?;
        let state = ctx.create_state().map_err(|error| {
            anyhow!(
                "{}: {error:?}",
                crate::i18n::t("audio.errors.modelLoadFailed")
            )
        })?;
        let requested = language.trim().to_ascii_lowercase();
        let requested_language = if requested.is_empty() || requested == "auto" {
            None
        } else {
            Some(requested)
        };
        let cpus = std::thread::available_parallelism()
            .map(|value| value.get())
            .unwrap_or(4);
        let threads = whisper_thread_count(cpus);
        Ok(Self {
            _ctx: ctx,
            state,
            requested_language,
            pinned_language: None,
            threads,
            cancelled,
        })
    }
}

impl StreamingTranscriber for WhisperTranscriber {
    fn transcribe(&mut self, audio: &[f32], prompt: Option<&str>) -> Result<String> {
        if audio.is_empty() {
            return Ok(String::new());
        }
        if self.cancelled.load(Ordering::Relaxed) {
            return Err(anyhow!(crate::i18n::t("audio.errors.cancelled")));
        }

        let language = self
            .pinned_language
            .clone()
            .or_else(|| self.requested_language.clone());
        let prompt_clean = prompt
            .map(|value| value.replace('\0', " "))
            .filter(|value| !value.trim().is_empty());

        let mut params = FullParams::new(SamplingStrategy::Greedy { best_of: 1 });
        params.set_n_threads(self.threads);
        params.set_translate(false);
        params.set_no_context(true);
        params.set_no_timestamps(true);
        params.set_single_segment(false);
        params.set_print_special(false);
        params.set_print_progress(false);
        params.set_print_realtime(false);
        params.set_print_timestamps(false);
        params.set_suppress_blank(true);
        params.set_suppress_nst(true);
        params.set_temperature(0.0);
        // Sem fallback de temperatura: menos alucinação e latência mais estável.
        params.set_temperature_inc(0.0);
        if let Some(prompt_value) = prompt_clean.as_deref() {
            params.set_initial_prompt(prompt_value);
        }
        params.set_language(language.as_deref());
        // whisper-rs 0.16.0 tem um bug em `set_abort_callback_safe` (caixa o
        // closure duas vezes e entrega um ponteiro gordo ao trampolim, que
        // espera `*mut F`), fazendo o decode abortar com erro -9. Instalamos o
        // callback C diretamente com o ponteiro do atomic de cancelamento.
        // SAFETY: `self.cancelled` permanece vivo durante toda a chamada
        // `state.full` abaixo e o callback apenas lê o `AtomicBool`.
        let cancel_ptr = Arc::as_ptr(&self.cancelled) as *mut std::ffi::c_void;
        unsafe {
            params.set_abort_callback(Some(abort_on_cancel));
            params.set_abort_callback_user_data(cancel_ptr);
        }

        self.state.full(params, audio).map_err(|error| {
            if self.cancelled.load(Ordering::Relaxed) {
                anyhow!(crate::i18n::t("audio.errors.cancelled"))
            } else {
                anyhow!(
                    "{}: {error:?}",
                    crate::i18n::t("audio.errors.transcriptionFailed")
                )
            }
        })?;

        // Idioma automático: fixa o idioma detectado na primeira fala da sessão
        // para os próximos decodes não alternarem entre idiomas.
        if self.requested_language.is_none() && self.pinned_language.is_none() {
            let detected = self.state.full_lang_id_from_state();
            if let Some(code) = whisper_rs::get_lang_str(detected) {
                if !code.is_empty() && code != "auto" {
                    self.pinned_language = Some(code.to_string());
                }
            }
        }

        let mut text = String::new();
        let segments = self.state.full_n_segments();
        for index in 0..segments {
            let Some(segment) = self.state.get_segment(index) else {
                continue;
            };
            match segment.to_str() {
                Ok(part) => text.push_str(part),
                Err(_) => {
                    if let Ok(part) = segment.to_str_lossy() {
                        text.push_str(&part);
                    }
                }
            }
        }
        Ok(text)
    }
}

/// VAD Silero (modelo ggml do whisper.cpp) usado como porteiro antes de
/// qualquer decode. A janela recebida é a cauda recente (até 800 ms).
pub struct SileroGate {
    ctx: WhisperVadContext,
    params: WhisperVadParams,
}

impl SileroGate {
    pub fn load(vad_path: &Path) -> Result<Self> {
        let path = vad_path
            .to_str()
            .ok_or_else(|| anyhow!(crate::i18n::t("audio.errors.invalidPath")))?;
        let mut context_params = WhisperVadContextParams::new();
        context_params.set_use_gpu(false);
        context_params.set_n_threads(1);
        let ctx = WhisperVadContext::new(path, context_params).map_err(|error| {
            anyhow!(
                "{}: {error:?}",
                crate::i18n::t("audio.errors.vadLoadFailed")
            )
        })?;
        let mut params = WhisperVadParams::new();
        params.set_threshold(0.5);
        params.set_min_speech_duration(250);
        params.set_min_silence_duration(SILENCE_FINALIZE_MS as i32);
        params.set_speech_pad(30);
        Ok(Self { ctx, params })
    }
}

impl SpeechGate for SileroGate {
    fn is_speech(&mut self, window: &[f32]) -> bool {
        if window.len() < 512 {
            return false;
        }
        // O modelo espera janelas com tamanho de frame; no início da sessão a
        // janela ainda é menor que 800 ms, então completamos com silêncio à
        // esquerda (a fala recente fica no fim).
        let padded;
        let samples: &[f32] = if window.len() < GATE_WINDOW_SAMPLES {
            let mut buffer = vec![0.0f32; GATE_WINDOW_SAMPLES - window.len()];
            buffer.extend_from_slice(window);
            padded = buffer;
            &padded
        } else {
            window
        };
        match self.ctx.segments_from_samples(self.params, samples) {
            Ok(segments) => segments.num_segments() > 0,
            Err(_) => false,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::audio::dsp::StreamResampler;

    #[test]
    fn whisper_thread_count_uses_at_most_half_the_cpus() {
        assert_eq!(whisper_thread_count(0), 1);
        assert_eq!(whisper_thread_count(1), 1);
        assert_eq!(whisper_thread_count(2), 1);
        assert_eq!(whisper_thread_count(3), 1);
        assert_eq!(whisper_thread_count(4), 2);
        assert_eq!(whisper_thread_count(6), 3);
        assert_eq!(whisper_thread_count(8), 4);
        assert_eq!(whisper_thread_count(32), WHISPER_THREADS_MAX as i32);
    }

    /// Lê um WAV PCM 16-bit (mono ou estéreo, qualquer taxa) e devolve mono
    /// f32 a 16 kHz. Suficiente para os fixtures de fala dos testes reais.
    fn read_wav_16k_mono(path: &Path) -> Vec<f32> {
        let bytes = std::fs::read(path).expect("ler WAV");
        assert!(&bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WAVE", "WAV inválido");
        let mut offset = 12usize;
        let mut channels = 1usize;
        let mut sample_rate = 16_000u32;
        let mut bits = 16u16;
        let mut data: Option<&[u8]> = None;
        while offset + 8 <= bytes.len() {
            let id = &bytes[offset..offset + 4];
            let size = u32::from_le_bytes(bytes[offset + 4..offset + 8].try_into().expect("size"))
                as usize;
            let body_start = offset + 8;
            let body_end = (body_start + size).min(bytes.len());
            let body = &bytes[body_start..body_end];
            if id == b"fmt " {
                channels = u16::from_le_bytes(body[2..4].try_into().expect("canais")) as usize;
                sample_rate = u32::from_le_bytes(body[4..8].try_into().expect("taxa"));
                bits = u16::from_le_bytes(body[14..16].try_into().expect("bits"));
            } else if id == b"data" {
                data = Some(body);
            }
            offset = body_start + size + (size & 1);
        }
        assert_eq!(bits, 16, "fixture deve ser PCM 16-bit");
        assert!(channels >= 1);
        let data = data.expect("chunk data");
        let mut mono = Vec::with_capacity(data.len() / (2 * channels));
        for frame in data.chunks_exact(2 * channels) {
            let mut sum = 0.0f32;
            for channel in 0..channels {
                let start = channel * 2;
                let sample = i16::from_le_bytes([frame[start], frame[start + 1]]) as f32 / 32768.0;
                sum += sample;
            }
            mono.push(sum / channels as f32);
        }
        if sample_rate == 16_000 {
            return mono;
        }
        let mut resampler = StreamResampler::new(sample_rate).expect("reamostrador do teste");
        let mut out = Vec::new();
        for chunk in mono.chunks(1024) {
            resampler.push(chunk, &mut out).expect("resample");
        }
        out
    }

    /// Integração real opcional com os arquivos baixados pelo desenvolvedor:
    /// `ZYLARA_TEST_WHISPER_MODEL=...\ggml-base-q5_1.bin`
    /// `ZYLARA_TEST_WHISPER_VAD=...\ggml-silero-v5.1.2.bin`
    /// `ZYLARA_TEST_WHISPER_WAV=...\amostra.wav`
    /// (`ZYLARA_TEST_WHISPER_LANG=en|pt|auto`; padrão `auto`).
    #[test]
    #[ignore = "requer modelo Whisper, VAD e WAV locais (variáveis ZYLARA_TEST_WHISPER_*)"]
    fn transcribes_real_audio_with_local_whisper_and_vad() {
        let Ok(model) = std::env::var("ZYLARA_TEST_WHISPER_MODEL") else {
            eprintln!("sem ZYLARA_TEST_WHISPER_MODEL: teste pulado");
            return;
        };
        let Ok(vad) = std::env::var("ZYLARA_TEST_WHISPER_VAD") else {
            eprintln!("sem ZYLARA_TEST_WHISPER_VAD: teste pulado");
            return;
        };
        let Ok(wav) = std::env::var("ZYLARA_TEST_WHISPER_WAV") else {
            eprintln!("sem ZYLARA_TEST_WHISPER_WAV: teste pulado");
            return;
        };
        let language = std::env::var("ZYLARA_TEST_WHISPER_LANG").unwrap_or_else(|_| "auto".into());

        let audio = read_wav_16k_mono(Path::new(&wav));
        assert!(audio.len() > 16_000, "amostra curta demais");
        let mut gate = SileroGate::load(Path::new(&vad)).expect("VAD carrega");
        let speech_window = &audio[..audio.len().min(GATE_WINDOW_SAMPLES)];
        assert!(gate.is_speech(speech_window), "VAD deveria detectar fala na amostra");
        assert!(
            !gate.is_speech(&vec![0.0f32; GATE_WINDOW_SAMPLES]),
            "VAD não deveria detectar fala em silêncio"
        );

        let cancel = Arc::new(AtomicBool::new(false));
        let mut transcriber =
            WhisperTranscriber::load(Path::new(&model), &language, cancel).expect("modelo carrega");
        let text = transcriber
            .transcribe(&audio[..audio.len().min(20 * 16_000)], None)
            .expect("transcrição real");
        println!("[real whisper lang={language}] {text}");
        assert!(!text.trim().is_empty(), "transcrição real vazia");
    }

    /// Smoke real do pipeline de streaming completo (VAD + LocalAgreement-2 +
    /// Whisper real), alimentando um WAV em blocos de 100 ms e silêncio final.
    /// Usa as mesmas variáveis `ZYLARA_TEST_WHISPER_*` do teste acima.
    #[test]
    #[ignore = "requer modelo Whisper, VAD e WAV locais (variáveis ZYLARA_TEST_WHISPER_*)"]
    fn streams_real_audio_end_to_end() {
        use crate::audio::stream::{StreamEngine, GATE_HOP_SAMPLES};

        let Ok(model) = std::env::var("ZYLARA_TEST_WHISPER_MODEL") else {
            return;
        };
        let Ok(vad) = std::env::var("ZYLARA_TEST_WHISPER_VAD") else {
            return;
        };
        let Ok(wav) = std::env::var("ZYLARA_TEST_WHISPER_WAV") else {
            return;
        };
        let language = std::env::var("ZYLARA_TEST_WHISPER_LANG").unwrap_or_else(|_| "auto".into());
        let audio = read_wav_16k_mono(Path::new(&wav));
        let gate = SileroGate::load(Path::new(&vad)).expect("VAD carrega");
        let cancel = Arc::new(AtomicBool::new(false));
        let transcriber =
            WhisperTranscriber::load(Path::new(&model), &language, cancel).expect("modelo carrega");
        let mut engine = StreamEngine::new(Box::new(transcriber), Box::new(gate));
        let mut updates = Vec::new();
        for block in audio.chunks(GATE_HOP_SAMPLES) {
            engine.feed(block, &mut updates).expect("feed real");
        }
        // 1 s de silêncio: o VAD deve encerrar a fala e confirmar o texto.
        let silence = vec![0.0f32; GATE_HOP_SAMPLES];
        for _ in 0..10 {
            engine.feed(&silence, &mut updates).expect("silêncio real");
        }
        engine.finish(&mut updates).expect("finish real");
        let committed = engine.committed_text();
        println!(
            "[real stream lang={language}] updates={} committed={committed}",
            updates.len()
        );
        assert!(!updates.is_empty(), "streaming real não emitiu atualizações");
        assert!(!committed.trim().is_empty(), "streaming real sem texto confirmado");
    }
}
