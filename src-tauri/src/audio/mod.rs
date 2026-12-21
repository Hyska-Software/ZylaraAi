//! Ditado por voz local: captura, transcrição em tempo real e modelos.
//!
//! Arquitetura (docs/AUDIO.md):
//! - `languages`: catálogo dos 20 idiomas + `auto`;
//! - `models` / `download`: catálogo verificado (SHA-256) e download cancelável;
//! - `dsp` / `capture`: downmix, reamostragem para 16 kHz e captura via `cpal`;
//! - `stream`: máquina de estados pura (VAD, LocalAgreement-2, finalização);
//! - `transcriber`: adaptador whisper-rs + VAD Silero;
//! - `runtime` (em `mod.rs`): sessão única, pump de captura + worker de
//!   transcrição e ciclo de vida.
//!
//! Nenhum áudio é persistido nem enviado a lugar algum: a única rede usada é o
//! download dos modelos, verificado por tamanho e SHA-256.

pub mod capture;
pub mod download;
pub mod dsp;
pub mod languages;
pub mod models;
pub mod stream;
pub mod transcriber;

use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{self, RecvTimeoutError, Sender};
use std::sync::Arc;
use std::thread::JoinHandle;
use std::time::Duration;

use parking_lot::Mutex;
use serde::{Deserialize, Serialize};
use tauri::ipc::Channel;
use uuid::Uuid;

use crate::audio::capture::CaptureSession;
use crate::audio::dsp::{LevelMeter, PcmChunker, StreamResampler};
use crate::audio::languages::AudioLanguageInfo;
use crate::audio::models::{AudioModelInfo, AudioModelSpec};
use crate::audio::stream::{StreamEngine, TranscriptUpdate};
use crate::audio::transcriber::{SileroGate, WhisperTranscriber};

/// Status do ditado para a UI (modelos instalados, idiomas, microfone).
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AudioDictationStatus {
    pub models: Vec<AudioModelInfo>,
    pub vad_installed: bool,
    pub languages: Vec<AudioLanguageInfo>,
    pub input_device: Option<String>,
    pub input_available: bool,
}

/// Fase de uma sessão de ditado.
#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum AudioDictationPhase {
    Loading,
    Listening,
    Stopping,
}

/// Eventos da sessão de ditado enviados pelo `Channel` de `start_audio_dictation`.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(tag = "kind", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum AudioDictationEvent {
    Status { phase: AudioDictationPhase },
    /// Nível RMS normalizado (0..=1000) para a waveform do composer.
    Level { level: u16 },
    Transcript { committed: String, interim: String },
    Done { text: String, cancelled: bool },
    Error { code: String, message: String },
}

/// Eventos do download de um modelo (modelo + VAD quando necessário).
#[derive(Debug, Clone, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum AudioModelDownloadEvent {
    Started { total: u64 },
    Progress { received: u64, total: u64, percent: f32 },
    Verifying,
    Done {
        model: AudioModelInfo,
        vad_installed: bool,
    },
    Cancelled,
}

/// Retorno de `download_audio_model`.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AudioModelDownloadResult {
    pub cancelled: bool,
}

/// Pedido de `start_audio_dictation`.
#[derive(Debug, Clone, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct StartAudioDictationRequest {
    pub model_id: String,
    pub language: String,
}

/// Sessão criada por `start_audio_dictation`.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AudioDictationSession {
    pub session_id: String,
}

struct ActiveSession {
    session_id: String,
    model_id: String,
    stop: Arc<AtomicBool>,
    cancel: Arc<AtomicBool>,
}

/// Limpa a sessão ativa ao sair do worker (inclusive em panic). `release`
/// explícito acontece antes do evento terminal para que um novo clique no
/// microfone logo após `done`/`error` não encontre `AUDIO_SESSION_ACTIVE`.
struct SessionGuard {
    session: Arc<Mutex<Option<ActiveSession>>>,
    session_id: String,
}

impl SessionGuard {
    fn release(&self) {
        let mut active = self.session.lock();
        if active
            .as_ref()
            .is_some_and(|entry| entry.session_id == self.session_id)
        {
            *active = None;
        }
    }
}

impl Drop for SessionGuard {
    fn drop(&mut self) {
        self.release();
    }
}

/// Estado de runtime do ditado: sessão única, download único e cancelamento.
pub struct AudioRuntime {
    data_dir: PathBuf,
    session: Arc<Mutex<Option<ActiveSession>>>,
    download_busy: AtomicBool,
    download_cancel: AtomicBool,
}

impl AudioRuntime {
    pub fn new(data_dir: PathBuf) -> Self {
        Self {
            data_dir,
            session: Arc::new(Mutex::new(None)),
            download_busy: AtomicBool::new(false),
            download_cancel: AtomicBool::new(false),
        }
    }

    /// Status para a UI: modelos, idiomas e disponibilidade do microfone.
    pub fn status(&self) -> AudioDictationStatus {
        let input_device = capture::default_input_device_name();
        AudioDictationStatus {
            models: models::model_infos(&self.data_dir),
            vad_installed: models::vad_installed(&self.data_dir),
            languages: languages::dictation_languages(),
            input_available: input_device.is_some(),
            input_device,
        }
    }

    /* -------- download de modelos -------- */

    pub fn begin_download(&self) -> bool {
        self.download_busy
            .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
            .is_ok()
    }

    pub fn end_download(&self) {
        self.download_cancel.store(false, Ordering::SeqCst);
        self.download_busy.store(false, Ordering::SeqCst);
    }

    pub fn cancel_download(&self) {
        self.download_cancel.store(true, Ordering::SeqCst);
    }

    pub fn download_cancel_flag(&self) -> &AtomicBool {
        &self.download_cancel
    }

    /* -------- modelos -------- */

    /// Remove um modelo instalado. Recusa enquanto ele está em uso por uma
    /// sessão de ditado ou enquanto há download em andamento.
    pub fn delete_model(&self, model_id: &str) -> Result<(), String> {
        let spec = models::model_spec(model_id)
            .ok_or_else(|| crate::i18n::t("audio.errors.invalidModel"))?;
        if self.download_busy.load(Ordering::SeqCst) {
            return Err(crate::i18n::t("audio.errors.downloadActive"));
        }
        {
            let active = self.session.lock();
            if active
                .as_ref()
                .is_some_and(|entry| entry.model_id == spec.id)
            {
                return Err(crate::i18n::t("audio.errors.modelInUse"));
            }
        }
        let path = models::model_path(&self.data_dir, spec);
        match std::fs::remove_file(&path) {
            Ok(()) => Ok(()),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
            Err(error) => Err(crate::i18n::t_args(
                "audio.errors.deleteFailed",
                &[("error", &error.to_string())],
            )),
        }
    }

    /* -------- sessão de ditado -------- */

    /// Inicia uma sessão (uma por vez). A thread de trabalho carrega VAD +
    /// Whisper e consome o PCM de um thread de captura dedicado (que drena o
    /// microfone e emite níveis), enviando `status`/`transcript`/`done`/`error`
    /// pelo `Channel` até terminar.
    pub fn start(
        &self,
        request: StartAudioDictationRequest,
        on_event: Channel<AudioDictationEvent>,
    ) -> Result<AudioDictationSession, String> {
        let spec = models::model_spec(&request.model_id)
            .ok_or_else(|| crate::i18n::t("audio.errors.invalidModel"))?;
        let language = languages::normalize_dictation_language(&request.language)
            .ok_or_else(|| crate::i18n::t("audio.errors.invalidLanguage"))?;
        if !models::model_installed(&self.data_dir, spec) {
            return Err(crate::i18n::t("audio.errors.modelMissing"));
        }
        if !models::vad_installed(&self.data_dir) {
            return Err(crate::i18n::t("audio.errors.vadMissing"));
        }

        let session_id = Uuid::new_v4().to_string();
        let stop = Arc::new(AtomicBool::new(false));
        let cancel = Arc::new(AtomicBool::new(false));
        {
            let mut active = self.session.lock();
            if active.is_some() {
                return Err(crate::i18n::t("audio.errors.sessionActive"));
            }
            *active = Some(ActiveSession {
                session_id: session_id.clone(),
                model_id: spec.id.to_string(),
                stop: Arc::clone(&stop),
                cancel: Arc::clone(&cancel),
            });
        }

        let guard = SessionGuard {
            session: Arc::clone(&self.session),
            session_id: session_id.clone(),
        };
        let data_dir = self.data_dir.clone();
        let spawned = std::thread::Builder::new()
            .name("zylara-audio-dictation".into())
            .spawn(move || {
                run_worker(data_dir, spec, language, guard, stop, cancel, on_event);
            });
        match spawned {
            Ok(_) => Ok(AudioDictationSession { session_id }),
            Err(error) => Err(crate::i18n::t_args(
                "audio.errors.workerStartFailed",
                &[("error", &error.to_string())],
            )),
        }
    }

    /// Sinaliza parada: a fala corrente é finalizada e o texto confirmado é
    /// entregue em `done`. Idempotente se a sessão já terminou.
    pub fn stop(&self, session_id: &str) -> Result<(), String> {
        let active = self.session.lock();
        match active.as_ref() {
            None => Ok(()),
            Some(entry) if entry.session_id == session_id => {
                entry.stop.store(true, Ordering::SeqCst);
                Ok(())
            }
            Some(_) => Err(crate::i18n::t("audio.errors.sessionNotFound")),
        }
    }

    /// Cancela a sessão imediatamente (descarta a cauda não confirmada e
    /// libera o microfone sem decode final). Idempotente se já terminou.
    pub fn cancel(&self, session_id: &str) -> Result<(), String> {
        let active = self.session.lock();
        match active.as_ref() {
            None => Ok(()),
            Some(entry) if entry.session_id == session_id => {
                entry.cancel.store(true, Ordering::SeqCst);
                entry.stop.store(true, Ordering::SeqCst);
                Ok(())
            }
            Some(_) => Err(crate::i18n::t("audio.errors.sessionNotFound")),
        }
    }

    /// Interrompe tudo (esconder na bandeja, saída do app, reset de dados):
    /// sessão ativa e download em andamento.
    pub fn shutdown(&self) {
        if let Some(entry) = self.session.lock().as_ref() {
            entry.cancel.store(true, Ordering::SeqCst);
            entry.stop.store(true, Ordering::SeqCst);
        }
        self.download_cancel.store(true, Ordering::SeqCst);
    }
}

fn fail_session(
    guard: &SessionGuard,
    events: &Channel<AudioDictationEvent>,
    code: &str,
    message: String,
) {
    guard.release();
    let _ = events.send(AudioDictationEvent::Error {
        code: code.to_string(),
        message,
    });
}

fn finish_cancelled(guard: &SessionGuard, events: &Channel<AudioDictationEvent>) {
    guard.release();
    let _ = events.send(AudioDictationEvent::Done {
        text: String::new(),
        cancelled: true,
    });
}

fn emit_updates(events: &Channel<AudioDictationEvent>, updates: &[TranscriptUpdate]) {
    for update in updates {
        let _ = events.send(AudioDictationEvent::Transcript {
            committed: update.committed.clone(),
            interim: update.interim.clone(),
        });
    }
}

/// Eventos do thread de captura (pump) para o worker de transcrição.
#[derive(Debug)]
enum PumpEvent {
    /// Bloco de PCM 16 kHz mono (até 100 ms) pronto para o `StreamEngine`.
    Pcm(Vec<f32>),
    /// Captura drenada e microfone fechado após `stop`.
    Stopped,
    /// Erro fatal assíncrono do backend de áudio (detalhe da mensagem).
    InputLost(String),
    /// Canal de captura encerrou sem `stop`/`cancel`.
    InputClosed,
    /// Falha ao reamostrar o áudio capturado.
    ProcessingFailed(String),
}

/// Núcleo puro do pump: reamostra para 16 kHz, mede o nível e agrupa o PCM em
/// blocos de 100 ms. Separado da captura para ser testável sem microfone.
struct AudioPumpCore {
    resampler: StreamResampler,
    meter: LevelMeter,
    chunker: PcmChunker,
}

impl AudioPumpCore {
    fn new(input_rate: u32) -> anyhow::Result<Self> {
        Ok(Self {
            resampler: StreamResampler::new(input_rate)?,
            meter: LevelMeter::new(),
            chunker: PcmChunker::new(),
        })
    }

    fn push(
        &mut self,
        block: &[f32],
        mut on_level: impl FnMut(u16),
        mut on_pcm: impl FnMut(Vec<f32>),
    ) -> anyhow::Result<()> {
        let mut pcm = Vec::new();
        self.resampler.push(block, &mut pcm)?;
        if pcm.is_empty() {
            return Ok(());
        }
        self.meter.push_each(&pcm, &mut on_level);
        self.chunker.push(&pcm, &mut on_pcm);
        Ok(())
    }

    fn flush(&mut self, mut on_pcm: impl FnMut(Vec<f32>)) {
        self.chunker.flush(&mut on_pcm);
    }
}

fn join_pump(pump: &mut Option<JoinHandle<()>>) {
    if let Some(handle) = pump.take() {
        let _ = handle.join();
    }
}

/// Thread de captura: drena o microfone continuamente, emite níveis para a
/// waveform e enfileira PCM 16 kHz para o worker de transcrição. Nunca executa
/// decode, então o Whisper não bloqueia captura, níveis nem liberação do mic.
fn run_capture_pump(
    capture: CaptureSession,
    mut core: AudioPumpCore,
    stop: Arc<AtomicBool>,
    cancel: Arc<AtomicBool>,
    events: Channel<AudioDictationEvent>,
    tx: Sender<PumpEvent>,
) {
    loop {
        if cancel.load(Ordering::SeqCst) {
            drop(capture);
            return;
        }
        if stop.load(Ordering::SeqCst) {
            break;
        }
        if let Some(detail) = capture.take_error() {
            drop(capture);
            let _ = tx.send(PumpEvent::InputLost(detail));
            return;
        }
        match capture.recv_timeout(Duration::from_millis(40)) {
            Ok(Some(block)) => {
                let result = core.push(
                    &block,
                    |level| {
                        let _ = events.send(AudioDictationEvent::Level { level });
                    },
                    |pcm| {
                        let _ = tx.send(PumpEvent::Pcm(pcm));
                    },
                );
                if let Err(error) = result {
                    drop(capture);
                    let _ = tx.send(PumpEvent::ProcessingFailed(format!("{error:#}")));
                    return;
                }
            }
            Ok(None) => {}
            Err(()) => {
                drop(capture);
                let _ = tx.send(PumpEvent::InputClosed);
                return;
            }
        }
    }

    // `stop`: drena o que já estava na fila, fecha o microfone e só então
    // avisa o worker para o decode final (que pode levar centenas de ms).
    while let Some(block) = capture.try_recv() {
        if cancel.load(Ordering::SeqCst) {
            drop(capture);
            return;
        }
        if let Err(error) = core.push(&block, |_| {}, |pcm| {
            let _ = tx.send(PumpEvent::Pcm(pcm));
        }) {
            drop(capture);
            let _ = tx.send(PumpEvent::ProcessingFailed(format!("{error:#}")));
            return;
        }
    }
    drop(capture);
    if cancel.load(Ordering::SeqCst) {
        return;
    }
    core.flush(|pcm| {
        let _ = tx.send(PumpEvent::Pcm(pcm));
    });
    let _ = tx.send(PumpEvent::Stopped);
}

#[allow(clippy::too_many_arguments)]
fn run_worker(
    data_dir: PathBuf,
    spec: &'static AudioModelSpec,
    language: String,
    guard: SessionGuard,
    stop: Arc<AtomicBool>,
    cancel: Arc<AtomicBool>,
    events: Channel<AudioDictationEvent>,
) {
    let _ = events.send(AudioDictationEvent::Status {
        phase: AudioDictationPhase::Loading,
    });

    let model_path = models::model_path(&data_dir, spec);
    let vad_path = models::vad_path(&data_dir);
    let gate = match SileroGate::load(&vad_path) {
        Ok(gate) => gate,
        Err(error) => {
            fail_session(
                &guard,
                &events,
                "AUDIO_VAD_LOAD_FAILED",
                format!("{error:#}"),
            );
            return;
        }
    };
    let transcriber =
        match WhisperTranscriber::load(&model_path, &language, Arc::clone(&cancel)) {
            Ok(transcriber) => transcriber,
            Err(error) => {
                fail_session(
                    &guard,
                    &events,
                    "AUDIO_MODEL_LOAD_FAILED",
                    format!("{error:#}"),
                );
                return;
            }
        };
    if cancel.load(Ordering::SeqCst) {
        finish_cancelled(&guard, &events);
        return;
    }

    let capture = match capture::open_default_input() {
        Ok(capture) => capture,
        Err(error) => {
            let code = error.code();
            let message = error.message();
            fail_session(&guard, &events, code, message);
            return;
        }
    };
    let core = match AudioPumpCore::new(capture.input_rate()) {
        Ok(core) => core,
        Err(error) => {
            fail_session(
                &guard,
                &events,
                "AUDIO_RESAMPLER_FAILED",
                format!("{error:#}"),
            );
            return;
        }
    };

    let mut engine = StreamEngine::new(Box::new(transcriber), Box::new(gate));
    let (pump_tx, pump_rx) = mpsc::channel::<PumpEvent>();
    let pump_events = events.clone();
    let pump_stop = Arc::clone(&stop);
    let pump_cancel = Arc::clone(&cancel);
    let _ = events.send(AudioDictationEvent::Status {
        phase: AudioDictationPhase::Listening,
    });
    let pump = std::thread::Builder::new()
        .name("zylara-audio-pump".into())
        .spawn(move || {
            run_capture_pump(capture, core, pump_stop, pump_cancel, pump_events, pump_tx);
        });
    let mut pump = match pump {
        Ok(handle) => Some(handle),
        Err(error) => {
            fail_session(
                &guard,
                &events,
                "AUDIO_INPUT_ERROR",
                crate::i18n::t_args(
                    "audio.errors.workerStartFailed",
                    &[("error", &error.to_string())],
                ),
            );
            return;
        }
    };

    let mut updates: Vec<TranscriptUpdate> = Vec::new();
    let mut stopping_announced = false;

    loop {
        if cancel.load(Ordering::SeqCst) {
            join_pump(&mut pump);
            finish_cancelled(&guard, &events);
            return;
        }
        // O `stop` pode chegar enquanto o worker está ocupado; anunciar e
        // pausar os parciais antes de drenar o PCM enfileirado evita decodes
        // extras durante a finalização.
        if stop.load(Ordering::SeqCst) && !stopping_announced {
            stopping_announced = true;
            let _ = events.send(AudioDictationEvent::Status {
                phase: AudioDictationPhase::Stopping,
            });
            engine.pause_partials();
        }
        match pump_rx.recv_timeout(Duration::from_millis(40)) {
            Ok(PumpEvent::Pcm(pcm)) => {
                updates.clear();
                if let Err(error) = engine.feed(&pcm, &mut updates) {
                    join_pump(&mut pump);
                    if cancel.load(Ordering::SeqCst) {
                        finish_cancelled(&guard, &events);
                    } else {
                        fail_session(
                            &guard,
                            &events,
                            "AUDIO_TRANSCRIPTION_FAILED",
                            format!("{error:#}"),
                        );
                    }
                    return;
                }
                emit_updates(&events, &updates);
            }
            Ok(PumpEvent::Stopped) => break,
            Ok(PumpEvent::InputLost(detail)) => {
                join_pump(&mut pump);
                fail_session(
                    &guard,
                    &events,
                    "AUDIO_INPUT_ERROR",
                    crate::i18n::t_args("audio.errors.inputLost", &[("detail", &detail)]),
                );
                return;
            }
            Ok(PumpEvent::InputClosed) => {
                join_pump(&mut pump);
                fail_session(
                    &guard,
                    &events,
                    "AUDIO_INPUT_ERROR",
                    crate::i18n::t("audio.errors.inputClosed"),
                );
                return;
            }
            Ok(PumpEvent::ProcessingFailed(detail)) => {
                join_pump(&mut pump);
                fail_session(
                    &guard,
                    &events,
                    "AUDIO_TRANSCRIPTION_FAILED",
                    detail,
                );
                return;
            }
            Err(RecvTimeoutError::Timeout) => {}
            Err(RecvTimeoutError::Disconnected) => {
                join_pump(&mut pump);
                if cancel.load(Ordering::SeqCst) {
                    finish_cancelled(&guard, &events);
                } else {
                    fail_session(
                        &guard,
                        &events,
                        "AUDIO_INPUT_ERROR",
                        crate::i18n::t("audio.errors.inputClosed"),
                    );
                }
                return;
            }
        }
    }
    join_pump(&mut pump);

    if !stopping_announced {
        let _ = events.send(AudioDictationEvent::Status {
            phase: AudioDictationPhase::Stopping,
        });
        engine.pause_partials();
    }
    if cancel.load(Ordering::SeqCst) {
        finish_cancelled(&guard, &events);
        return;
    }
    updates.clear();
    if let Err(error) = engine.finish(&mut updates) {
        if cancel.load(Ordering::SeqCst) {
            finish_cancelled(&guard, &events);
            return;
        }
        fail_session(
            &guard,
            &events,
            "AUDIO_TRANSCRIPTION_FAILED",
            format!("{error:#}"),
        );
        return;
    }
    emit_updates(&events, &updates);
    let text = engine.committed_text();
    guard.release();
    let _ = events.send(AudioDictationEvent::Done {
        text,
        cancelled: cancel.load(Ordering::SeqCst),
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::audio::stream::GATE_HOP_SAMPLES;
    use std::path::Path;
    use tauri::ipc::{InvokeResponseBody, Channel};

    fn test_runtime() -> (tempfile::TempDir, AudioRuntime) {
        let dir = tempfile::tempdir().expect("tempdir");
        let runtime = AudioRuntime::new(dir.path().to_path_buf());
        (dir, runtime)
    }

    fn install_fake_models(data_dir: &Path) {
        for spec in models::AUDIO_MODELS {
            let path = models::model_path(data_dir, spec);
            std::fs::create_dir_all(path.parent().expect("parent")).expect("dir");
            let file = std::fs::File::create(&path).expect("model");
            file.set_len(spec.size_bytes).expect("tamanho do modelo");
        }
        let vad = models::vad_path(data_dir);
        std::fs::create_dir_all(vad.parent().expect("parent")).expect("dir");
        let file = std::fs::File::create(&vad).expect("vad");
        file.set_len(models::VAD_MODEL.size_bytes).expect("tamanho do vad");
    }

    #[test]
    fn pump_core_resamples_meters_and_chunks_without_losing_samples() {
        let rate = 48_000u32;
        let mut core = AudioPumpCore::new(rate).expect("pump core");
        let input: Vec<f32> = (0..rate as usize)
            .map(|i| (2.0 * std::f32::consts::PI * 440.0 * i as f32 / rate as f32).sin() * 0.5)
            .collect();
        let mut levels = Vec::new();
        let mut chunks: Vec<Vec<f32>> = Vec::new();
        for block in input.chunks(480) {
            core.push(block, |level| levels.push(level), |pcm| chunks.push(pcm))
                .expect("push");
        }
        core.flush(|pcm| chunks.push(pcm));

        let total: usize = chunks.iter().map(Vec::len).sum();
        assert!((15_000..=16_100).contains(&total), "amostras: {total}");
        assert!(chunks.len() > 2);
        assert!(chunks[..chunks.len() - 1]
            .iter()
            .all(|chunk| chunk.len() == GATE_HOP_SAMPLES));
        assert!(chunks
            .last()
            .is_some_and(|chunk| !chunk.is_empty() && chunk.len() <= GATE_HOP_SAMPLES));
        // ~20 níveis por segundo; o FFT retém parte do último bloco.
        assert!(
            (17..=20).contains(&levels.len()),
            "níveis: {}",
            levels.len()
        );
        assert!(levels.iter().all(|&level| level > 0));
    }

    fn sink() -> (Channel<AudioDictationEvent>, Arc<Mutex<Vec<AudioDictationEvent>>>) {
        // A sessão de teste não deve abrir microfone real: usamos apenas
        // caminhos de erro (modelo ausente / idioma inválido) e o download.
        let events = Arc::new(Mutex::new(Vec::new()));
        let target = Arc::clone(&events);
        let channel = Channel::<AudioDictationEvent>::new(move |body| {
            let _ = &target;
            if let InvokeResponseBody::Json(_json) = body {}
            Ok(())
        });
        (channel, events)
    }

    fn json_event_sink() -> (Channel<AudioDictationEvent>, Arc<Mutex<Vec<serde_json::Value>>>) {
        let events = Arc::new(Mutex::new(Vec::new()));
        let target = Arc::clone(&events);
        let channel = Channel::<AudioDictationEvent>::new(move |body| {
            if let InvokeResponseBody::Json(json) = body {
                if let Ok(value) = serde_json::from_str::<serde_json::Value>(&json) {
                    target.lock().push(value);
                }
            }
            Ok(())
        });
        (channel, events)
    }

    /// Smoke real opcional do worker completo: copia os modelos de
    /// `ZYLARA_TEST_WHISPER_MODELS_DIR`, abre o microfone físico, aguarda o
    /// status `listening`, pede `stop` e exige um evento terminal `done`.
    /// `cargo test --lib audio::tests::runs_real_microphone_session_until_stop -- --ignored --nocapture`.
    #[test]
    #[ignore = "requer modelos reais e microfone físico (ZYLARA_TEST_WHISPER_MODELS_DIR)"]
    fn runs_real_microphone_session_until_stop() {
        let Ok(source_dir) = std::env::var("ZYLARA_TEST_WHISPER_MODELS_DIR") else {
            eprintln!("sem ZYLARA_TEST_WHISPER_MODELS_DIR: teste pulado");
            return;
        };
        let source_dir = Path::new(&source_dir);
        let dir = tempfile::tempdir().expect("tempdir");
        let base = models::model_spec("base-q5_1").expect("spec base");
        let model_dest = models::model_path(dir.path(), base);
        std::fs::create_dir_all(model_dest.parent().expect("parent")).expect("dir");
        std::fs::copy(source_dir.join(base.file_name), &model_dest).expect("copiar modelo");
        let vad_dest = models::vad_path(dir.path());
        std::fs::create_dir_all(vad_dest.parent().expect("parent")).expect("dir");
        std::fs::copy(
            source_dir.join(models::VAD_MODEL.file_name),
            &vad_dest,
        )
        .expect("copiar VAD");

        let runtime = AudioRuntime::new(dir.path().to_path_buf());
        let (channel, events) = json_event_sink();
        let session = runtime
            .start(
                StartAudioDictationRequest {
                    model_id: "base-q5_1".into(),
                    language: "pt".into(),
                },
                channel,
            )
            .expect("iniciar sessão real");
        let has_event = |kind: &str, phase: Option<&str>| {
            events.lock().iter().any(|event| {
                event["kind"] == kind
                    && phase.is_none_or(|expected| event["phase"] == expected)
            })
        };
        let deadline = std::time::Instant::now() + Duration::from_secs(15);
        loop {
            if has_event("error", None) {
                panic!("erro na sessão real: {:?}", events.lock().clone());
            }
            if has_event("status", Some("listening")) {
                break;
            }
            assert!(
                std::time::Instant::now() < deadline,
                "timeout aguardando listening: {:?}",
                events.lock().clone()
            );
            std::thread::sleep(Duration::from_millis(40));
        }
        // Deixa o microfone capturar ~1,2 s de áudio ambiente e então para.
        std::thread::sleep(Duration::from_millis(1200));
        runtime.stop(&session.session_id).expect("stop");
        let deadline = std::time::Instant::now() + Duration::from_secs(15);
        loop {
            if has_event("done", None) || has_event("error", None) {
                break;
            }
            assert!(
                std::time::Instant::now() < deadline,
                "timeout aguardando done: {:?}",
                events.lock().clone()
            );
            std::thread::sleep(Duration::from_millis(40));
        }
        let snapshot = events.lock().clone();
        println!("[real session] eventos: {snapshot:?}");
        assert!(has_event("done", None), "sessão sem evento done: {snapshot:?}");
        runtime.shutdown();
        assert!(has_event("transcript", None) || has_event("done", None));
    }

    #[test]
    fn level_event_serializes_for_ipc() {
        let value = serde_json::to_value(AudioDictationEvent::Level { level: 640 }).expect("json");
        assert_eq!(value, serde_json::json!({ "kind": "level", "level": 640 }));
    }

    #[test]
    fn status_exposes_catalog_vad_and_languages() {
        let dir = tempfile::tempdir().expect("tempdir");
        let runtime = AudioRuntime::new(dir.path().to_path_buf());
        let status = runtime.status();
        assert_eq!(status.models.len(), 2);
        assert!(!status.vad_installed);
        assert_eq!(status.languages.len(), 20);
        assert!(status.models.iter().all(|model| !model.installed));
        assert!(status.languages.iter().any(|language| language.code == "pt"));
        assert!(status.languages.iter().any(|language| language.code == "zh"));
        let _ = dir;
    }

    #[test]
    fn start_rejects_unknown_language_model_and_missing_files() {
        let (dir, runtime) = test_runtime();
        install_fake_models(dir.path());
        let (channel, _events) = sink();

        let err = runtime
            .start(
                StartAudioDictationRequest {
                    model_id: "base-q5_1".into(),
                    language: "klingon".into(),
                },
                channel.clone(),
            )
            .expect_err("idioma inválido");
        assert_eq!(err, crate::i18n::t("audio.errors.invalidLanguage"));

        let err = runtime
            .start(
                StartAudioDictationRequest {
                    model_id: "nope".into(),
                    language: "auto".into(),
                },
                channel.clone(),
            )
            .expect_err("modelo inválido");
        assert_eq!(err, crate::i18n::t("audio.errors.invalidModel"));

        // Remove o modelo e confirma o erro de ausência.
        runtime.delete_model("base-q5_1").expect("delete");
        let err = runtime
            .start(
                StartAudioDictationRequest {
                    model_id: "base-q5_1".into(),
                    language: "auto".into(),
                },
                channel,
            )
            .expect_err("modelo ausente");
        assert_eq!(err, crate::i18n::t("audio.errors.modelMissing"));
    }

    #[test]
    fn stop_and_cancel_are_idempotent_for_finished_or_unknown_sessions() {
        let (_dir, runtime) = test_runtime();
        assert!(runtime.stop("desconhecida").is_ok());
        assert!(runtime.cancel("desconhecida").is_ok());
    }

    #[test]
    fn delete_model_refuses_while_a_download_is_active() {
        let (dir, runtime) = test_runtime();
        install_fake_models(dir.path());
        assert!(runtime.begin_download());
        let err = runtime.delete_model("base-q5_1").expect_err("download ativo");
        assert_eq!(err, crate::i18n::t("audio.errors.downloadActive"));
        runtime.end_download();
        runtime.delete_model("base-q5_1").expect("remover após download");
        assert!(!models::model_installed(
            dir.path(),
            models::model_spec("base-q5_1").expect("spec")
        ));
        // VAD permanece compartilhado.
        assert!(models::vad_installed(dir.path()));
    }

    #[test]
    fn delete_unknown_model_is_rejected() {
        let (_dir, runtime) = test_runtime();
        let err = runtime.delete_model("nao-existe").expect_err("id inválido");
        assert_eq!(err, crate::i18n::t("audio.errors.invalidModel"));
    }

    #[test]
    fn shutdown_cancels_download_and_releases_download_after_end() {
        let (_dir, runtime) = test_runtime();
        assert!(runtime.begin_download());
        runtime.shutdown();
        assert!(runtime.download_cancel_flag().load(Ordering::SeqCst));
        runtime.end_download();
        assert!(!runtime.download_cancel_flag().load(Ordering::SeqCst));
        assert!(runtime.begin_download(), "download pode recomeçar depois");
    }
}
