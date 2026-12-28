//! Tauri commands for the MCP server configuration UI.
//!
//! `mcp_status` is a cached, fast, redacted snapshot (no process spawn, no env
//! values). `mcp_refresh` connects/tests the configured servers. Mutations
//! write `<app-data>/mcp.json`, refresh only the affected server and return the
//! fresh status.

use tauri::{AppHandle, State};
use tauri_plugin_opener::OpenerExt;

use crate::domain::LoginChallenge;
use crate::mcp::setup::{McpSetupOutcome, McpSetupResponse};
use crate::mcp::{McpServerInput, McpStatusView};
use crate::state::AppState;

fn redact_auth_url(message: &str, auth_url: &str) -> String {
    let redacted = message.replace(auth_url, "<login-link>");
    redacted.chars().take(300).collect()
}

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

/// Starts the OAuth 2.1 login for a remote MCP server. Returns the
/// authorization URL (also handed to the system browser) and an attempt id;
/// tokens never cross this boundary.
#[tauri::command]
pub async fn mcp_oauth_start(
    app: AppHandle,
    state: State<'_, AppState>,
    name: String,
) -> Result<LoginChallenge, String> {
    let start = state.mcp.start_oauth(&name).await?;
    let opened = app.opener().open_url(&start.auth_url, None::<&str>);
    let (browser_opened, browser_error) = match opened {
        Ok(()) => (true, None),
        Err(error) => (
            false,
            Some(redact_auth_url(&format!("{error}"), &start.auth_url)),
        ),
    };
    Ok(LoginChallenge {
        attempt_id: start.attempt_id,
        auth_url: start.auth_url,
        expires_at: start.expires_at,
        browser_opened,
        browser_error,
    })
}

/// Waits for the loopback callback/token exchange, then refreshes the server
/// and returns the redacted status (tokens stay in `secrets.json`).
#[tauri::command]
pub async fn mcp_oauth_wait(
    state: State<'_, AppState>,
    attempt_id: String,
) -> Result<McpStatusView, String> {
    let server_name = state.mcp.wait_oauth(&attempt_id).await?;
    Ok(state.mcp.refresh_server(&server_name).await)
}

#[tauri::command]
pub fn mcp_oauth_cancel(state: State<'_, AppState>, attempt_id: String) -> Result<(), String> {
    state.mcp.cancel_oauth(&attempt_id)
}

#[tauri::command]
pub async fn mcp_oauth_sign_out(
    state: State<'_, AppState>,
    name: String,
) -> Result<McpStatusView, String> {
    state.mcp.sign_out_oauth(&name).await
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
    if server
        .as_ref()
        .is_some_and(|server| server.status == "auth_required")
    {
        // The server is saved but needs the user to finish OAuth in the card.
        // Keep the setup request pending and let the card resubmit after login.
        state.mcp.setup_registry().release_claim(&request_id);
        return Ok(McpSetupOutcome {
            action: "auth_required".to_string(),
            server,
            tools: Vec::new(),
            error: None,
        });
    }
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

#[cfg(test)]
mod tests {
    #[test]
    fn mcp_oauth_commands_are_registered() {
        let lib = include_str!("../lib.rs");
        for command in [
            "commands::mcp::mcp_oauth_start",
            "commands::mcp::mcp_oauth_wait",
            "commands::mcp::mcp_oauth_cancel",
            "commands::mcp::mcp_oauth_sign_out",
        ] {
            assert!(
                lib.contains(command),
                "comando {command} não está registrado no generate_handler!"
            );
        }
    }
}
