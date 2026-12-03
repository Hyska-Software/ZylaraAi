//! Internal wire helpers for the Composio REST client.
//!
//! Public DTOs live in `domain.rs` so IPC contracts have a single owner; this
//! module only normalizes the different error/result envelopes returned by the
//! API without ever exposing provider secrets.

use serde_json::Value;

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

/// Error body from the API is `{ error: { message, slug, status, ... } }`.
/// The key is never part of this string.
pub(crate) fn error_message(body: &str, status: u16) -> String {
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
    format!("COMPOSIO_HTTP_{status}{suffix}")
}
