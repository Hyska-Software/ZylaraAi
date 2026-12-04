//! Internal wire helpers for the Composio REST client.
//!
//! Public DTOs live in `domain.rs` so IPC contracts have a single owner; this
//! module only normalizes the different error/result envelopes returned by the
//! API without ever exposing provider secrets.

use serde_json::Value;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum ComposioErrorKind {
    AuthRequired,
    RateLimited,
    ConnectionExpired,
    InputRequired,
    Network,
    Timeout,
    Transient,
    Permanent,
}

impl ComposioErrorKind {
    pub(crate) fn code(self) -> &'static str {
        match self {
            Self::AuthRequired => "COMPOSIO_AUTH_REQUIRED",
            Self::RateLimited => "COMPOSIO_RATE_LIMITED",
            Self::ConnectionExpired => "COMPOSIO_CONNECTION_EXPIRED",
            Self::InputRequired => "COMPOSIO_INPUT_REQUIRED",
            Self::Network => "COMPOSIO_NETWORK",
            Self::Timeout => "COMPOSIO_TIMEOUT",
            Self::Transient => "COMPOSIO_TRANSIENT",
            Self::Permanent => "COMPOSIO_INVALID_RESPONSE",
        }
    }

    /// Only idempotent GETs may retry; the caller decides the method.
    pub(crate) fn retryable(self) -> bool {
        matches!(
            self,
            Self::RateLimited | Self::Timeout | Self::Network | Self::Transient
        )
    }
}

/// Maps a stable code emitted by the transport back to retry classification.
pub(crate) fn is_retryable_code(code: &str) -> bool {
    let kind = match code {
        "COMPOSIO_RATE_LIMITED" => ComposioErrorKind::RateLimited,
        "COMPOSIO_TIMEOUT" => ComposioErrorKind::Timeout,
        "COMPOSIO_NETWORK" => ComposioErrorKind::Network,
        "COMPOSIO_TRANSIENT" => ComposioErrorKind::Transient,
        _ => ComposioErrorKind::Permanent,
    };
    kind.retryable()
}

pub(crate) fn required_str(value: &Value, key: &str) -> anyhow::Result<String> {
    value
        .get(key)
        .and_then(Value::as_str)
        .map(str::to_string)
        .filter(|value| !value.is_empty())
        .ok_or_else(|| anyhow::anyhow!("COMPOSIO_INVALID_RESPONSE: missing {key}"))
}

pub(crate) fn optional_str(value: &Value, key: &str) -> Option<String> {
    value
        .get(key)
        .and_then(Value::as_str)
        .map(str::to_string)
        .filter(|value| !value.is_empty())
}

pub(crate) fn classify_error(body: &str, status: u16) -> ComposioErrorKind {
    let parsed: Value = serde_json::from_str(body).unwrap_or(Value::Null);
    let error = parsed.get("error").unwrap_or(&parsed);
    let slug = optional_str(error, "slug")
        .unwrap_or_default()
        .to_ascii_lowercase();
    if status == 401 || slug.contains("auth") || slug.contains("unauthorized") {
        ComposioErrorKind::AuthRequired
    } else if status == 429 || slug.contains("rate") {
        ComposioErrorKind::RateLimited
    } else if slug.contains("expired")
        || slug.contains("revoked")
        || slug.contains("disconnect")
        || slug.contains("connection")
    {
        ComposioErrorKind::ConnectionExpired
    } else if slug.contains("input") || slug.contains("approval") || slug.contains("confirm") {
        ComposioErrorKind::InputRequired
    } else if status >= 500 {
        ComposioErrorKind::Transient
    } else {
        ComposioErrorKind::Permanent
    }
}

/// Stable code first so the renderer/agent can branch on it, with raw upstream
/// detail kept after the colon. The API key is never part of this string.
pub(crate) fn error_message(body: &str, status: u16) -> String {
    let kind = classify_error(body, status);
    let parsed: Value = serde_json::from_str(body).unwrap_or(Value::Null);
    let error = parsed.get("error").unwrap_or(&parsed);
    let slug = optional_str(error, "slug").unwrap_or_default();
    let message = optional_str(error, "message").unwrap_or_default();
    let suffix = match (slug.is_empty(), message.is_empty()) {
        (true, true) => String::new(),
        (false, true) => format!(": {slug}"),
        (true, false) => format!(": {message}"),
        (false, false) => format!(": {slug}: {message}"),
    };
    format!("{}{suffix}", kind.code())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn classifies_stable_composio_error_codes() {
        let cases = [
            (r#"{"error":{"slug":"AUTH","message":"bad key"}}"#, 401, "COMPOSIO_AUTH_REQUIRED"),
            (r#"{"error":{"slug":"RATE_LIMIT","message":"slow down"}}"#, 429, "COMPOSIO_RATE_LIMITED"),
            (r#"{"error":{"slug":"CONNECTION_EXPIRED"}}"#, 400, "COMPOSIO_CONNECTION_EXPIRED"),
            (r#"{"error":{"slug":"INPUT_REQUIRED"}}"#, 422, "COMPOSIO_INPUT_REQUIRED"),
            (r#"{"error":{"slug":"SERVER_ERROR"}}"#, 503, "COMPOSIO_TRANSIENT"),
            (r#"{"error":{"slug":"BAD_REQUEST"}}"#, 400, "COMPOSIO_INVALID_RESPONSE"),
        ];
        for (body, status, code) in cases {
            assert_eq!(error_message(body, status).split(':').next().unwrap(), code);
        }
        assert!(is_retryable_code("COMPOSIO_RATE_LIMITED"));
        assert!(is_retryable_code("COMPOSIO_TIMEOUT"));
        assert!(!is_retryable_code("COMPOSIO_AUTH_REQUIRED"));
        assert!(!is_retryable_code("COMPOSIO_INPUT_REQUIRED"));
    }
}
