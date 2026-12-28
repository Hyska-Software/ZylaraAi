//! Shared MCP client error types across transports.

use serde_json::Value;

/// Failure of one JSON-RPC call.
#[derive(Debug, Clone)]
#[allow(dead_code)]
pub(crate) enum RpcFailure {
    /// JSON-RPC error object returned by the server.
    Protocol(Value),
    /// Transport/process/network failure (already contains a stable `MCP_*` code).
    Transport(String),
    /// HTTP 401 without a usable OAuth token. `challenge` is the raw
    /// `WWW-Authenticate` header value used for PRM discovery.
    AuthRequired { challenge: Option<String> },
    /// Modern 2026-07-28 `InputRequiredResult` (MRTR). The client does not
    /// advertise elicitation/sampling/roots, so this is surfaced as an
    /// actionable error until MRTR UI support exists.
    InputRequired(Value),
    /// Modern `-32021 MissingRequiredClientCapability`.
    CapabilityRequired(Vec<String>),
}

impl RpcFailure {
    pub fn into_message(self) -> String {
        match self {
            RpcFailure::Protocol(error) => format!("MCP_PROTOCOL: {error}"),
            RpcFailure::Transport(message) => message,
            RpcFailure::AuthRequired { .. } => {
                "MCP_AUTH_REQUIRED: authentication is required for this MCP server".to_string()
            }
            RpcFailure::InputRequired(_) => {
                "MCP_INPUT_REQUIRED: the MCP server requested additional client input (elicitation/MRTR is not supported yet)".to_string()
            }
            RpcFailure::CapabilityRequired(capabilities) if !capabilities.is_empty() => {
                format!(
                    "MCP_CAPABILITY_REQUIRED: the MCP server requires client capabilities not supported by Zylara: {}",
                    capabilities.join(", ")
                )
            }
            RpcFailure::CapabilityRequired(_) => {
                "MCP_CAPABILITY_REQUIRED: the MCP server requires an unsupported client capability"
                    .to_string()
            }
        }
    }
}

#[derive(Debug, Clone)]
pub(crate) enum RpcCallError {
    Rpc(RpcFailure),
    Timeout { method: String, seconds: u64 },
}

impl RpcCallError {
    pub fn into_message(self) -> String {
        match self {
            RpcCallError::Rpc(failure) => failure.into_message(),
            RpcCallError::Timeout { method, seconds } => {
                format!("MCP_TIMEOUT: `{method}` exceeded {seconds}s")
            }
        }
    }
}

/// Maps a JSON-RPC error value to the shared failure variant, preserving
/// modern capability errors and generic protocol errors.
pub(crate) fn protocol_failure(error: Value) -> RpcFailure {
    if let Some(capabilities) = crate::mcp::protocol::missing_capabilities(&error) {
        return RpcFailure::CapabilityRequired(capabilities);
    }
    if crate::mcp::protocol::is_header_mismatch_error(&error) {
        return RpcFailure::Protocol(error);
    }
    RpcFailure::Protocol(error)
}
