//! Download cancelável e verificado dos modelos locais de ditado.
//!
//! Espelha `update/download.rs`: bytes vão para um `.partial`, o SHA-256 é
//! calculado enquanto chegam, tamanho e hash são conferidos e só então o
//! arquivo é promovido ao nome final. Falha/cancelamento nunca deixa um modelo
//! parcial utilizável para trás.

use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

use anyhow::{anyhow, bail, Context, Result};
use sha2::{Digest, Sha256};
use tauri::ipc::Channel;
use tokio::io::AsyncWriteExt;

use crate::audio::models::{self, AudioModelInfo, AudioModelSpec, MAX_MODEL_BYTES};
use crate::audio::{AudioModelDownloadEvent, AudioModelDownloadResult};

const PROGRESS_INTERVAL: Duration = Duration::from_millis(120);
const READ_TIMEOUT: Duration = Duration::from_secs(60);

#[derive(Debug)]
pub(crate) enum AssetOutcome {
    Done,
    Cancelled,
}

fn model_info(data_dir: &Path, spec: &AudioModelSpec) -> AudioModelInfo {
    AudioModelInfo {
        id: spec.id,
        file_name: spec.file_name,
        size_bytes: spec.size_bytes,
        installed: models::model_installed(data_dir, spec),
    }
}

fn emit_cancelled(on_event: &Channel<AudioModelDownloadEvent>) {
    let _ = on_event.send(AudioModelDownloadEvent::Cancelled);
}

/// Baixa o modelo pedido e o VAD (se ainda não estiver instalado), reportando
/// progresso combinado. Nunca baixa nada sem chamada explícita.
pub async fn download_model(
    client: &reqwest::Client,
    data_dir: &Path,
    spec: &'static AudioModelSpec,
    cancel: &AtomicBool,
    on_event: &Channel<AudioModelDownloadEvent>,
) -> Result<AudioModelDownloadResult> {
    let need_vad = !models::vad_installed(data_dir);
    let mut planned: Vec<(&AudioModelSpec, std::path::PathBuf)> = vec![(
        spec,
        models::model_path(data_dir, spec),
    )];
    if need_vad {
        planned.push((&models::VAD_MODEL, models::vad_path(data_dir)));
    }
    let total: u64 = planned
        .iter()
        .map(|(asset, _)| asset.size_bytes)
        .sum::<u64>()
        .min(MAX_MODEL_BYTES + models::VAD_MODEL.size_bytes);
    let _ = on_event.send(AudioModelDownloadEvent::Started { total });

    let mut base = 0u64;
    for (asset, final_path) in &planned {
        if cancel.load(Ordering::SeqCst) {
            emit_cancelled(on_event);
            return Ok(AudioModelDownloadResult { cancelled: true });
        }
        match download_asset(client, asset, final_path, cancel, on_event, base, total).await? {
            AssetOutcome::Cancelled => {
                emit_cancelled(on_event);
                return Ok(AudioModelDownloadResult { cancelled: true });
            }
            AssetOutcome::Done => base = base.saturating_add(asset.size_bytes),
        }
    }

    if cancel.load(Ordering::SeqCst) {
        emit_cancelled(on_event);
        return Ok(AudioModelDownloadResult { cancelled: true });
    }
    let _ = on_event.send(AudioModelDownloadEvent::Done {
        model: model_info(data_dir, spec),
        vad_installed: models::vad_installed(data_dir),
    });
    Ok(AudioModelDownloadResult { cancelled: false })
}

/// Baixa um único arquivo para `final_path`, emitindo progresso com
/// `base_received`/`total` (para combinar modelo + VAD no mesmo percentual).
pub(crate) async fn download_asset(
    client: &reqwest::Client,
    asset: &AudioModelSpec,
    final_path: &Path,
    cancel: &AtomicBool,
    on_event: &Channel<AudioModelDownloadEvent>,
    base_received: u64,
    total: u64,
) -> Result<AssetOutcome> {
    if asset.size_bytes == 0 || asset.size_bytes > MAX_MODEL_BYTES {
        bail!(crate::i18n::t("audio.errors.invalidSize"));
    }
    let parent = final_path
        .parent()
        .ok_or_else(|| anyhow!(crate::i18n::t("audio.errors.invalidPath")))?;
    tokio::fs::create_dir_all(parent)
        .await
        .with_context(|| format!("falha ao criar {}", parent.display()))?;
    let partial_path = final_path.with_file_name(format!("{}.partial", asset.file_name));
    let _ = tokio::fs::remove_file(&partial_path).await;

    let result = stream_asset(
        client,
        asset,
        &partial_path,
        final_path,
        cancel,
        on_event,
        base_received,
        total,
    )
    .await;
    if result.is_err() || matches!(result, Ok(AssetOutcome::Cancelled)) {
        let _ = tokio::fs::remove_file(&partial_path).await;
    }
    result
}

#[allow(clippy::too_many_arguments)]
async fn stream_asset(
    client: &reqwest::Client,
    asset: &AudioModelSpec,
    partial_path: &Path,
    final_path: &Path,
    cancel: &AtomicBool,
    on_event: &Channel<AudioModelDownloadEvent>,
    base_received: u64,
    total: u64,
) -> Result<AssetOutcome> {
    if cancel.load(Ordering::SeqCst) {
        return Ok(AssetOutcome::Cancelled);
    }
    let mut response = client
        .get(asset.url)
        .header("Accept", "application/octet-stream")
        // Evita compressão transparente: o Content-Length precisa bater com o
        // tamanho do arquivo no disco e com o tamanho fixado no catálogo.
        .header("Accept-Encoding", "identity")
        .send()
        .await
        .context(crate::i18n::t("audio.errors.downloadFailed"))?;
    if !response.status().is_success() {
        bail!(crate::i18n::t_args(
            "audio.errors.downloadStatus",
            &[("status", &response.status().to_string())],
        ));
    }
    if let Some(length) = response.content_length() {
        if length != asset.size_bytes {
            bail!(crate::i18n::t_args(
                "audio.errors.sizeMismatch",
                &[
                    ("actual", &length.to_string()),
                    ("expected", &asset.size_bytes.to_string()),
                ],
            ));
        }
    }

    let mut file = tokio::fs::File::create(partial_path)
        .await
        .with_context(|| format!("falha ao criar {}", partial_path.display()))?;
    let mut hasher = Sha256::new();
    let mut received = 0u64;
    let mut last_emit = Instant::now() - PROGRESS_INTERVAL;
    let mut last_percent = -1.0f32;
    let safe_total = total.max(asset.size_bytes);

    loop {
        if cancel.load(Ordering::SeqCst) {
            let _ = file.flush().await;
            return Ok(AssetOutcome::Cancelled);
        }
        let Some(chunk) = tokio::time::timeout(READ_TIMEOUT, response.chunk())
            .await
            .map_err(|_| anyhow!(crate::i18n::t("audio.errors.downloadTimeout")))?
            .context(crate::i18n::t("audio.errors.downloadFailed"))?
        else {
            break;
        };
        received = received.saturating_add(chunk.len() as u64);
        if received > asset.size_bytes || received > MAX_MODEL_BYTES {
            bail!(crate::i18n::t_args(
                "audio.errors.sizeMismatch",
                &[
                    ("actual", &received.to_string()),
                    ("expected", &asset.size_bytes.to_string()),
                ],
            ));
        }
        hasher.update(&chunk);
        file.write_all(&chunk)
            .await
            .context(crate::i18n::t("audio.errors.writeFailed"))?;

        let combined = base_received.saturating_add(received);
        let percent = ((combined as f64 / safe_total as f64) * 100.0).clamp(0.0, 100.0) as f32;
        let emit_due = received == asset.size_bytes
            || last_emit.elapsed() >= PROGRESS_INTERVAL
            || percent - last_percent >= 1.0;
        if emit_due {
            let _ = on_event.send(AudioModelDownloadEvent::Progress {
                received: combined,
                total: safe_total,
                percent,
            });
            last_emit = Instant::now();
            last_percent = percent;
        }
    }

    file.flush()
        .await
        .context(crate::i18n::t("audio.errors.writeFailed"))?;
    drop(file);

    if cancel.load(Ordering::SeqCst) {
        return Ok(AssetOutcome::Cancelled);
    }
    if received != asset.size_bytes {
        bail!(crate::i18n::t_args(
            "audio.errors.incomplete",
            &[
                ("actual", &received.to_string()),
                ("expected", &asset.size_bytes.to_string()),
            ],
        ));
    }

    let _ = on_event.send(AudioModelDownloadEvent::Verifying);
    let digest: String = hasher
        .finalize()
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect();
    if !digest.eq_ignore_ascii_case(asset.sha256) {
        bail!(crate::i18n::t("audio.errors.hashMismatch"));
    }
    if cancel.load(Ordering::SeqCst) {
        return Ok(AssetOutcome::Cancelled);
    }

    // Rename atômico no mesmo diretório; no Windows o destino pode existir de
    // um download anterior, então removemos depois de o hash ter sido validado.
    let _ = tokio::fs::remove_file(final_path).await;
    tokio::fs::rename(partial_path, final_path)
        .await
        .with_context(|| format!("falha ao mover {}", final_path.display()))?;
    Ok(AssetOutcome::Done)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::net::TcpListener;
    use std::sync::{Arc, Mutex};
    use tauri::ipc::{InvokeResponseBody, Channel};

    fn sha(payload: &[u8]) -> String {
        let digest = Sha256::digest(payload);
        digest.iter().map(|byte| format!("{byte:02x}")).collect()
    }

    /// Servidor HTTP local que responde N vezes o mesmo payload (uma conexão
    /// por vez); garante que o teste não toca a rede externa.
    fn serve(payload: Vec<u8>, connections: usize) -> (String, std::thread::JoinHandle<()>) {
        let listener = TcpListener::bind("127.0.0.1:0").expect("bind");
        let port = listener.local_addr().expect("addr").port();
        let handle = std::thread::spawn(move || {
            use std::io::{Read, Write};
            for _ in 0..connections {
                let Ok((mut stream, _)) = listener.accept() else {
                    break;
                };
                let mut buffer = [0u8; 4096];
                let _ = stream.read(&mut buffer);
                let header = format!(
                    "HTTP/1.1 200 OK\r\nContent-Type: application/octet-stream\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                    payload.len()
                );
                let _ = stream.write_all(header.as_bytes());
                let _ = stream.write_all(&payload);
                let _ = stream.flush();
            }
        });
        (format!("http://127.0.0.1:{port}"), handle)
    }

    fn test_asset(base: &str, payload: &[u8], sha256: String) -> AudioModelSpec {
        AudioModelSpec {
            id: "test-model",
            file_name: "test-model.bin",
            url: Box::leak(format!("{base}/test-model.bin").into_boxed_str()),
            size_bytes: payload.len() as u64,
            sha256: Box::leak(sha256.into_boxed_str()),
        }
    }

    fn sink() -> (Channel<AudioModelDownloadEvent>, Arc<Mutex<Vec<serde_json::Value>>>) {
        let events = Arc::new(Mutex::new(Vec::new()));
        let target = Arc::clone(&events);
        let channel = Channel::<AudioModelDownloadEvent>::new(move |body| {
            if let InvokeResponseBody::Json(json) = body {
                if let Ok(value) = serde_json::from_str::<serde_json::Value>(&json) {
                    target.lock().expect("lock").push(value);
                }
            }
            Ok(())
        });
        (channel, events)
    }

    fn kinds(events: &Arc<Mutex<Vec<serde_json::Value>>>) -> Vec<String> {
        events
            .lock()
            .expect("lock")
            .iter()
            .filter_map(|event| event["kind"].as_str().map(str::to_string))
            .collect()
    }

    #[tokio::test]
    async fn downloads_verifies_and_promotes_asset_without_leaving_partial() {
        let payload = b"modelo-de-teste-local".to_vec();
        let (base, server) = serve(payload.clone(), 1);
        let spec = test_asset(&base, &payload, sha(&payload));
        let dir = tempfile::tempdir().expect("tempdir");
        let final_path = dir.path().join("models").join(spec.file_name);
        let (channel, events) = sink();
        let cancel = AtomicBool::new(false);
        let client = crate::http::client();

        let outcome = download_asset(
            &client,
            &spec,
            &final_path,
            &cancel,
            &channel,
            0,
            spec.size_bytes,
        )
        .await
        .expect("download");
        server.join().expect("server");

        assert!(matches!(outcome, AssetOutcome::Done));
        assert_eq!(std::fs::read(&final_path).expect("ler"), payload);
        assert!(!final_path.with_file_name("test-model.bin.partial").exists());
        let kinds = kinds(&events);
        assert!(kinds.contains(&"progress".to_string()), "{kinds:?}");
        assert!(kinds.contains(&"verifying".to_string()), "{kinds:?}");
    }

    #[tokio::test]
    async fn hash_mismatch_fails_and_removes_the_partial_file() {
        let payload = b"conteudo-errado".to_vec();
        let (base, server) = serve(payload.clone(), 1);
        let spec = test_asset(&base, &payload, "0".repeat(64));
        let dir = tempfile::tempdir().expect("tempdir");
        let final_path = dir.path().join("test-model.bin");
        let (channel, _events) = sink();
        let cancel = AtomicBool::new(false);
        let client = crate::http::client();

        let error = download_asset(
            &client,
            &spec,
            &final_path,
            &cancel,
            &channel,
            0,
            spec.size_bytes,
        )
        .await
        .expect_err("hash divergente deve falhar");
        server.join().expect("server");

        assert!(!format!("{error:#}").trim().is_empty());
        assert!(!final_path.exists());
        assert!(!final_path.with_file_name("test-model.bin.partial").exists());
    }

    #[tokio::test]
    async fn content_length_mismatch_fails_before_writing() {
        let payload = b"tamanho-diferente".to_vec();
        let (base, server) = serve(payload.clone(), 1);
        let spec = test_asset(&base, &payload, sha(&payload));
        // O catálogo espera um byte a mais do que o servidor anuncia.
        let mut wrong = spec;
        wrong.size_bytes += 1;
        let dir = tempfile::tempdir().expect("tempdir");
        let final_path = dir.path().join("test-model.bin");
        let (channel, _events) = sink();
        let cancel = AtomicBool::new(false);
        let client = crate::http::client();

        let error = download_asset(&client, &wrong, &final_path, &cancel, &channel, 0, wrong.size_bytes)
            .await
            .expect_err("tamanho divergente deve falhar");
        server.join().expect("server");

        let message = format!("{error:#}");
        assert!(message.contains("18") && message.contains("17"), "{message}");
        assert!(!final_path.exists());
    }

    #[tokio::test]
    async fn cancellation_removes_partial_and_reports_cancelled() {
        let payload = vec![7u8; 256 * 1024];
        let (base, server) = serve(payload.clone(), 1);
        let spec = test_asset(&base, &payload, sha(&payload));
        let dir = tempfile::tempdir().expect("tempdir");
        let final_path = dir.path().join("test-model.bin");
        let cancel = Arc::new(AtomicBool::new(false));
        let events = Arc::new(Mutex::new(Vec::new()));
        let target = Arc::clone(&events);
        let cancel_on_progress = Arc::clone(&cancel);
        let channel = Channel::<AudioModelDownloadEvent>::new(move |body| {
            if let InvokeResponseBody::Json(json) = body {
                if let Ok(value) = serde_json::from_str::<serde_json::Value>(&json) {
                    if value["kind"] == "progress" {
                        cancel_on_progress.store(true, Ordering::SeqCst);
                    }
                    target.lock().expect("lock").push(value);
                }
            }
            Ok(())
        });
        let client = crate::http::client();

        let outcome = download_asset(
            &client,
            &spec,
            &final_path,
            &cancel,
            &channel,
            0,
            spec.size_bytes,
        )
        .await
        .expect("cancelamento não é erro");
        server.join().expect("server");

        assert!(matches!(outcome, AssetOutcome::Cancelled));
        assert!(!final_path.exists());
        assert!(!final_path.with_file_name("test-model.bin.partial").exists());
    }
}
