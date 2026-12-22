//! Comandos do ditado por voz local (docs/AUDIO.md).
//!
//! Toda a captura e transcrição acontecem no backend, com modelos locais
//! verificados. Eventos de sessão e de download chegam ao renderer por
//! `tauri::ipc::Channel`, no mesmo padrão de `download_update`.

use tauri::ipc::Channel;
use tauri::State;

use crate::audio::models;
use crate::audio::{
    AudioDictationEvent, AudioDictationSession, AudioDictationStatus, AudioModelDownloadEvent,
    AudioModelDownloadResult, StartAudioDictationRequest,
};
use crate::state::AppState;

fn to_error(error: impl std::fmt::Display) -> String {
    format!("{error:#}")
}

/// Status do ditado: modelos instalados, VAD, os 20 idiomas e microfone padrão.
#[tauri::command]
pub fn get_audio_dictation_status(state: State<'_, AppState>) -> Result<AudioDictationStatus, String> {
    Ok(state.audio.status())
}

/// Baixa (uma vez) o modelo escolhido e o VAD, com progresso verificado.
/// Nunca baixa nada sem esta chamada explícita.
#[tauri::command]
pub async fn download_audio_model(
    state: State<'_, AppState>,
    model_id: String,
    on_event: Channel<AudioModelDownloadEvent>,
) -> Result<AudioModelDownloadResult, String> {
    let spec = models::model_spec(&model_id)
        .ok_or_else(|| crate::i18n::t("audio.errors.invalidModel"))?;
    if !state.audio.begin_download() {
        return Err(crate::i18n::t("audio.errors.downloadActive"));
    }
    let result = crate::audio::download::download_model(
        &state.http,
        &state.data_dir,
        spec,
        state.audio.download_cancel_flag(),
        &on_event,
    )
    .await;
    state.audio.end_download();
    result.map_err(to_error)
}

/// Cancela o download em andamento (se houver).
#[tauri::command]
pub fn cancel_audio_model_download(state: State<'_, AppState>) -> Result<(), String> {
    state.audio.cancel_download();
    Ok(())
}

/// Remove um modelo instalado (recusado enquanto está em uso).
#[tauri::command]
pub fn delete_audio_model(
    state: State<'_, AppState>,
    model_id: String,
) -> Result<AudioDictationStatus, String> {
    state.audio.delete_model(&model_id)?;
    Ok(state.audio.status())
}

/// Inicia uma sessão de ditado (sessão única) e devolve seu id. Eventos
/// `status`/`transcript`/`done`/`error` chegam pelo `Channel` até o término.
#[tauri::command]
pub fn start_audio_dictation(
    state: State<'_, AppState>,
    request: StartAudioDictationRequest,
    on_event: Channel<AudioDictationEvent>,
) -> Result<AudioDictationSession, String> {
    state.audio.start(request, on_event)
}

/// Pede a finalização da fala corrente; o texto confirmado vem em `done`.
#[tauri::command]
pub fn stop_audio_dictation(
    state: State<'_, AppState>,
    session_id: String,
) -> Result<(), String> {
    state.audio.stop(&session_id)
}

/// Cancela a sessão imediatamente (descarta a cauda e libera o microfone).
#[tauri::command]
pub fn cancel_audio_dictation(
    state: State<'_, AppState>,
    session_id: String,
) -> Result<(), String> {
    state.audio.cancel(&session_id)
}
