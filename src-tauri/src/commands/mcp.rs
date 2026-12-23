//! Tauri commands for the MCP server configuration UI.
//!
//! `mcp_status` is a cached, fast, redacted snapshot (no process spawn, no env
//! values). `mcp_refresh` connects/tests the configured servers. Mutations
//! write `<app-data>/mcp.json`, refresh only the affected server and return the
//! fresh status.

use tauri::State;

use crate::mcp::{McpServerInput, McpStatusView};
use crate::state::AppState;

/// Cached status of configured MCP servers and discovered tools (no secrets).
#[tauri::command]
pub fn mcp_status(state: State<'_, AppState>) -> Result<McpStatusView, String> {
    Ok(state.mcp.status_view())
}

/// Connects enabled servers and refreshes the discovered tool catalog.
#[tauri::command]
pub async fn mcp_refresh(state: State<'_, AppState>) -> Result<McpStatusView, String> {
    Ok(state.mcp.refresh().await)
}

/// Creates or updates one MCP server. Existing env values are preserved only
/// for keys listed in `keepEnv`; values never travel back to the renderer.
#[tauri::command]
pub async fn mcp_save_server(
    state: State<'_, AppState>,
    input: McpServerInput,
) -> Result<McpStatusView, String> {
    state.mcp.save_server(input).await
}

/// Enables or disables one MCP server, refreshing it when enabled.
#[tauri::command]
pub async fn mcp_set_server_enabled(
    state: State<'_, AppState>,
    name: String,
    enabled: bool,
) -> Result<McpStatusView, String> {
    state.mcp.set_server_enabled(&name, enabled).await
}

/// Removes one MCP server and stops its child process.
#[tauri::command]
pub async fn mcp_remove_server(
    state: State<'_, AppState>,
    name: String,
) -> Result<McpStatusView, String> {
    state.mcp.remove_server(&name).await
}
