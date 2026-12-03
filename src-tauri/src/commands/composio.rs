//! Composio apps commands (F1): local key, identity, sessions, connections and
//! toolkit discovery. Provider tokens never cross this boundary.

use tauri::{AppHandle, State};

use crate::config;
use crate::domain::{
    ComposioConnectionList, ComposioStatus, ComposioToolkitSummary,
};
use crate::state::AppState;

fn to_error(error: impl std::fmt::Display) -> String {
    format!("{error:#}")
}

#[tauri::command]
pub fn composio_status(state: State<'_, AppState>) -> Result<ComposioStatus, String> {
    state.composio.status().map_err(to_error)
}

/// `None` removes the key. Changing the project invalidates cached sessions.
#[tauri::command]
pub fn composio_set_key(
    app: AppHandle,
    state: State<'_, AppState>,
    key: Option<String>,
) -> Result<ComposioStatus, String> {
    config::set_composio_key(&app, key.as_deref()).map_err(to_error)?;
    state.composio.reset_sessions().map_err(to_error)?;
    state.composio.status().map_err(to_error)
}

#[tauri::command]
pub fn composio_sessions_reset(
    state: State<'_, AppState>,
    conversation_id: String,
) -> Result<(), String> {
    state.composio.reset_session(&conversation_id).map_err(to_error)
}

#[tauri::command]
pub async fn composio_connections(
    state: State<'_, AppState>,
) -> Result<ComposioConnectionList, String> {
    state.composio.connections().await.map_err(to_error)
}

/// Starts (or reuses) the conversation session and returns a Connect Link.
#[tauri::command]
pub async fn composio_link(
    state: State<'_, AppState>,
    conversation_id: String,
    toolkit: String,
) -> Result<String, String> {
    state
        .composio
        .link(&conversation_id, &toolkit)
        .await
        .map_err(to_error)
}

#[tauri::command]
pub async fn composio_toolkits(
    state: State<'_, AppState>,
) -> Result<Vec<ComposioToolkitSummary>, String> {
    state.composio.toolkits().await.map_err(to_error)
}

/// Removes a connected account from Composio (not a provider-side revoke).
#[tauri::command]
pub async fn composio_disconnect(
    state: State<'_, AppState>,
    connected_account_id: String,
) -> Result<(), String> {
    state
        .composio
        .disconnect(&connected_account_id)
        .await
        .map_err(to_error)
}
