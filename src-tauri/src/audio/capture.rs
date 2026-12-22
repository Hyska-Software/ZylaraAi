//! Captura nativa do microfone padrão via `cpal` (WASAPI, CoreAudio, ALSA).
//!
//! O callback de áudio apenas converte as amostras para mono f32 (média dos
//! canais) e tenta enviar para um canal limitado; nenhuma alocação pesada,
//! reamostragem ou decode acontece no caminho de tempo real. Todo o trabalho
//! pesado roda na thread de trabalho do `AudioRuntime`.

use std::sync::mpsc::{sync_channel, Receiver, SyncSender};
use std::sync::{Arc, Mutex};

use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use cpal::{FromSample, Sample, SampleFormat, SizedSample, StreamConfig};

/// Capacidade do canal de blocos (cada bloco é um callback do dispositivo).
const CHANNEL_CAPACITY: usize = 64;

/// Erros de captura com código estável para o evento `error` e mensagem
/// localizada para o toast.
#[derive(Debug, Clone)]
pub enum CaptureError {
    NoInputDevice,
    UnsupportedFormat(String),
    Unavailable(String),
}

impl CaptureError {
    pub fn code(&self) -> &'static str {
        match self {
            CaptureError::NoInputDevice => "AUDIO_NO_INPUT_DEVICE",
            CaptureError::UnsupportedFormat(_) => "AUDIO_UNSUPPORTED_FORMAT",
            CaptureError::Unavailable(_) => "AUDIO_INPUT_UNAVAILABLE",
        }
    }

    pub fn message(&self) -> String {
        match self {
            CaptureError::NoInputDevice => crate::i18n::t("audio.errors.noInputDevice"),
            CaptureError::UnsupportedFormat(detail) => crate::i18n::t_args(
                "audio.errors.unsupportedFormat",
                &[("detail", detail)],
            ),
            CaptureError::Unavailable(detail) => {
                crate::i18n::t_args("audio.errors.inputUnavailable", &[("detail", detail)])
            }
        }
    }
}

/// Nome do microfone padrão, sem abrir o stream (para o status da UI).
pub fn default_input_device_name() -> Option<String> {
    let host = cpal::default_host();
    let device = host.default_input_device()?;
    // Um dispositivo sem configuração de entrada não serve para ditado.
    device.default_input_config().ok()?;
    Some(device.to_string())
}

/// Stream aberto e já em execução. Fechar (drop) libera o microfone.
pub struct CaptureSession {
    _stream: cpal::Stream,
    receiver: Receiver<Vec<f32>>,
    input_rate: u32,
    error: Arc<Mutex<Option<String>>>,
}

impl CaptureSession {
    pub fn input_rate(&self) -> u32 {
        self.input_rate
    }

    /// Recebe o próximo bloco mono f32 na taxa do dispositivo (bloqueia até
    /// `timeout`). `None` = timeout; `Some(None)` = canal fechado.
    pub fn recv_timeout(&self, timeout: std::time::Duration) -> Result<Option<Vec<f32>>, ()> {
        match self.receiver.recv_timeout(timeout) {
            Ok(block) => Ok(Some(block)),
            Err(std::sync::mpsc::RecvTimeoutError::Timeout) => Ok(None),
            Err(std::sync::mpsc::RecvTimeoutError::Disconnected) => Err(()),
        }
    }

    /// Recebe um bloco já disponível, sem bloquear (drenagem no stop).
    pub fn try_recv(&self) -> Option<Vec<f32>> {
        self.receiver.try_recv().ok()
    }

    /// Erro assíncrono reportado pelo backend de áudio (ex.: microfone
    /// desconectado). Consome o erro para reportá-lo uma única vez.
    pub fn take_error(&self) -> Option<String> {
        self.error.lock().ok().and_then(|mut slot| slot.take())
    }
}

/// Falhas transitórias do backend de áudio não podem derrubar o ditado:
/// `Xrun` é um underrun/overrun de buffer, `DeviceChanged` é o roteamento
/// automático do dispositivo padrão e `RealtimeDenied` só afeta prioridade.
fn is_fatal_capture_error(kind: cpal::ErrorKind) -> bool {
    !matches!(
        kind,
        cpal::ErrorKind::Xrun | cpal::ErrorKind::DeviceChanged | cpal::ErrorKind::RealtimeDenied
    )
}

fn build_typed_stream<T>(
    device: &cpal::Device,
    config: &StreamConfig,
    sender: SyncSender<Vec<f32>>,
    error: Arc<Mutex<Option<String>>>,
) -> Result<cpal::Stream, cpal::Error>
where
    T: SizedSample + Sample + Send + 'static,
    f32: FromSample<T>,
{
    let channels = config.channels as usize;
    let mut scratch: Vec<f32> = Vec::new();
    let error_callback = Arc::clone(&error);
    device.build_input_stream::<T, _, _>(
        *config,
        move |data: &[T], _info| {
            if channels == 0 || data.is_empty() {
                return;
            }
            scratch.clear();
            scratch.reserve(data.len() / channels);
            let inverse = 1.0f32 / channels as f32;
            for frame in data.chunks_exact(channels) {
                let mut sum = 0.0f32;
                for sample in frame {
                    let value: f32 = (*sample).to_sample::<f32>();
                    if value.is_finite() {
                        sum += value;
                    }
                }
                scratch.push(sum * inverse);
            }
            // Se a thread de trabalho ficar para trás, o bloco é descartado
            // (nunca bloqueia o callback de tempo real).
            let _ = sender.try_send(scratch.clone());
        },
        move |err| {
            // Xruns e trocas de rota são transitórias: ignorar evita encerrar
            // o ditado por um glitch de buffer do WASAPI/CoreAudio/ALSA.
            if !is_fatal_capture_error(err.kind()) {
                return;
            }
            if let Ok(mut slot) = error_callback.lock() {
                // Preserva o primeiro erro fatal (ex.: device desconectado).
                if slot.is_none() {
                    *slot = Some(err.to_string());
                }
            }
        },
        None,
    )
}

/// Abre o microfone padrão e começa a capturar. Erros de dispositivo,
/// permissão ou formato viram `CaptureError` com mensagem localizada.
pub fn open_default_input() -> Result<CaptureSession, CaptureError> {
    let host = cpal::default_host();
    let device = host
        .default_input_device()
        .ok_or(CaptureError::NoInputDevice)?;
    let supported = device
        .default_input_config()
        .map_err(|error| CaptureError::Unavailable(error.to_string()))?;
    let sample_format = supported.sample_format();
    let config = supported.config();
    let input_rate = supported.sample_rate();
    if config.channels == 0 || input_rate == 0 {
        return Err(CaptureError::UnsupportedFormat(format!(
            "{sample_format}"
        )));
    }

    let (sender, receiver) = sync_channel::<Vec<f32>>(CHANNEL_CAPACITY);
    let error = Arc::new(Mutex::new(None));
    let stream = match sample_format {
        SampleFormat::F32 => {
            build_typed_stream::<f32>(&device, &config, sender, Arc::clone(&error))
        }
        SampleFormat::F64 => {
            build_typed_stream::<f64>(&device, &config, sender, Arc::clone(&error))
        }
        SampleFormat::I16 => {
            build_typed_stream::<i16>(&device, &config, sender, Arc::clone(&error))
        }
        SampleFormat::U16 => {
            build_typed_stream::<u16>(&device, &config, sender, Arc::clone(&error))
        }
        SampleFormat::I32 => {
            build_typed_stream::<i32>(&device, &config, sender, Arc::clone(&error))
        }
        other => {
            return Err(CaptureError::UnsupportedFormat(other.to_string()));
        }
    }
    .map_err(|error| CaptureError::Unavailable(error.to_string()))?;

    stream
        .play()
        .map_err(|error| CaptureError::Unavailable(error.to_string()))?;

    Ok(CaptureSession {
        _stream: stream,
        receiver,
        input_rate,
        error,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn transient_capture_errors_are_not_fatal() {
        assert!(!is_fatal_capture_error(cpal::ErrorKind::Xrun));
        assert!(!is_fatal_capture_error(cpal::ErrorKind::DeviceChanged));
        assert!(!is_fatal_capture_error(cpal::ErrorKind::RealtimeDenied));
        assert!(is_fatal_capture_error(cpal::ErrorKind::DeviceNotAvailable));
        assert!(is_fatal_capture_error(cpal::ErrorKind::PermissionDenied));
        assert!(is_fatal_capture_error(cpal::ErrorKind::StreamInvalidated));
        assert!(is_fatal_capture_error(cpal::ErrorKind::HostUnavailable));
    }

    /// Smoke real opcional: abre o microfone padrão e confirma que chegam
    /// blocos de áudio sem erro (precisa de microfone físico e permissão do SO).
    /// `cargo test --lib audio::capture::tests -- --ignored --nocapture`.
    #[test]
    #[ignore = "requer microfone físico e permissão de captura"]
    fn opens_default_input_and_receives_audio_blocks() {
        let name = default_input_device_name();
        println!("[capture] dispositivo padrão: {name:?}");
        let session = match open_default_input() {
            Ok(session) => session,
            Err(error) => panic!("captura indisponível: {} ({:?})", error.message(), error.code()),
        };
        assert!(session.input_rate() > 0);
        let deadline = std::time::Instant::now() + std::time::Duration::from_millis(1500);
        let mut blocks = 0usize;
        let mut samples = 0usize;
        while std::time::Instant::now() < deadline {
            match session.recv_timeout(std::time::Duration::from_millis(100)) {
                Ok(Some(block)) => {
                    blocks += 1;
                    samples += block.len();
                }
                Ok(None) => {}
                Err(()) => panic!("canal de captura fechou inesperadamente"),
            }
            if let Some(error) = session.take_error() {
                panic!("erro assíncrono de captura: {error}");
            }
        }
        println!(
            "[capture] taxa={} Hz, blocos={blocks}, amostras={samples}",
            session.input_rate()
        );
        assert!(blocks > 0 && samples > 0, "nenhum bloco recebido do microfone");
    }
}
