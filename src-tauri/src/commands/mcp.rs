//! Tauri commands for the MCP server configuration UI.
//!
//! `mcp_status` is a cached, fast, redacted snapshot (no process spawn, no env
//! values). `mcp_refresh` connects/tests the configured servers. Mutations
//! write `<app-data>/mcp.json`, refresh only the affected server and return the
//! fresh status.

use tauri::State;

use crate::mcp::setup::{McpSetupOutcome, McpSetupResponse};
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

/// Resolves a pending `McpSetupCard` from `mcp_manage` (`configure`).
///
/// `save` validates and saves through the same manager path used by Settings
/// (which also refreshes/tests the edited server). Values from `input.env`
/// never enter the pending request, events or the model's tool result. On a
/// validation/save error the request stays pending so the card can show the
/// error and let the user fix it.
#[tauri::command]
pub async fn respond_mcp_setup(
    state: State<'_, AppState>,
    request_id: String,
    action: String,
    input: Option<McpServerInput>,
) -> Result<McpSetupOutcome, String> {
    let Some(request) = state.mcp.get_setup(&request_id) else {
        return Err("MCP_SETUP_ALREADY_RESOLVED: setup request is no longer pending".to_string());
    };
    if action == "cancel" {
        if !state.mcp.setup_registry().try_claim(&request_id) {
            return Err("MCP_SETUP_BUSY: setup request is being saved".to_string());
        }
        let response = McpSetupResponse::cancelled(&request_id, "cancelled");
        if !state.mcp.resolve_setup(response) {
            return Err("MCP_SETUP_ALREADY_RESOLVED: setup request is no longer pending".to_string());
        }
        return Ok(McpSetupOutcome {
            action: "cancelled".to_string(),
            server: None,
            tools: Vec::new(),
            error: None,
        });
    }
    if action != "save" {
        return Err(format!("MCP_SETUP_INVALID: unknown action `{action}`"));
    }
    let Some(input) = input else {
        return Err("MCP_SETUP_INVALID: `input` is required to save".to_string());
    };
    let input_name = input.name.trim().to_string();
    if request.server.existing && input_name != request.server.name {
        return Err(format!(
            "MCP_SETUP_NAME_MISMATCH: existing server `{}` cannot be renamed",
            request.server.name
        ));
    }
    if !state.mcp.setup_registry().try_claim(&request_id) {
        return Err("MCP_SETUP_BUSY: setup request is being saved".to_string());
    }
    let status = match state.mcp.save_server(input).await {
        Ok(status) => status,
        Err(error) => {
            state.mcp.setup_registry().release_claim(&request_id);
            return Err(error);
        }
    };
    let server = status
        .servers
        .into_iter()
        .find(|server| server.name == input_name);
    let tools = status
        .tools
        .into_iter()
        .filter(|tool| tool.server == input_name)
        .collect();
    let error = server.as_ref().and_then(|server| server.error.clone());
    let outcome = McpSetupOutcome {
        action: "saved".to_string(),
        server,
        tools,
        error,
    };
    let _ = state.mcp.resolve_setup(McpSetupResponse {
        request_id: request_id.clone(),
        action: "saved".to_string(),
        outcome: Some(outcome.clone()),
    });
    Ok(outcome)
}
