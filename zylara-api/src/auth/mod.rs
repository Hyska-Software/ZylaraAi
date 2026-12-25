//! Authentication and authorization: password hashing, browser sessions,
//! desktop OAuth 2.0 (PKCE), Google OIDC login and inference API keys.

pub mod google;
pub mod oauth;
pub mod password;
pub mod session;
pub mod tokens;

use axum::http::HeaderMap;
use sha2::{Digest, Sha256};
use subtle::ConstantTimeEq;
use uuid::Uuid;

use crate::error::{ApiError, ApiResult};
use crate::state::AppState;

/// Requested by the desktop client. The browser consent page always shows the
/// granular list.
pub const DESKTOP_SCOPES: &[&str] = &[
    "account:read",
    "account:write",
    "usage:read",
    "billing:read",
    "keys:read",
    "keys:write",
    "offline_access",
];

pub const ACCESS_TOKEN_TTL_SECS: i64 = 15 * 60;
pub const REFRESH_TOKEN_TTL_SECS: i64 = 30 * 24 * 60 * 60;
pub const AUTH_CODE_TTL_SECS: i64 = 5 * 60;
pub const BROWSER_SESSION_TTL_SECS: i64 = 30 * 24 * 60 * 60;

#[derive(Debug, Clone)]
pub struct AccountAuth {
    pub user_id: Uuid,
    pub client_id: String,
    pub scopes: Vec<String>,
}

impl AccountAuth {
    pub fn require(&self, scope: &str) -> ApiResult<()> {
        if has_scope(&self.scopes, scope) {
            Ok(())
        } else {
            Err(ApiError::forbidden(
                "insufficient_scope",
                format!("Escopo necessário: {scope}"),
            ))
        }
    }
}

#[derive(Debug, Clone)]
pub struct ApiKeyAuth {
    pub user_id: Uuid,
    pub api_key_id: Uuid,
    pub scopes: Vec<String>,
}

pub fn has_scope(scopes: &[String], required: &str) -> bool {
    scopes.iter().any(|scope| scope == required)
}

pub fn normalize_scopes(raw: &str) -> Vec<String> {
    let mut scopes: Vec<String> = raw
        .split_whitespace()
        .map(str::trim)
        .filter(|scope| !scope.is_empty())
        .map(str::to_string)
        .collect();
    scopes.sort();
    scopes.dedup();
    scopes
}

pub fn scopes_string(scopes: &[String]) -> String {
    normalize_scopes(&scopes.join(" ")).join(" ")
}

pub fn validate_desktop_scopes(requested: &[String]) -> ApiResult<Vec<String>> {
    let scopes = normalize_scopes(&requested.join(" "));
    if scopes.is_empty() {
        return Err(ApiError::bad_request(
            "invalid_scope",
            "Informe ao menos um escopo. O escopo vazio não concede acesso implícito.",
        ));
    }
    for scope in &scopes {
        if !DESKTOP_SCOPES.contains(&scope.as_str()) {
            return Err(ApiError::bad_request(
                "invalid_scope",
                format!("Escopo não permitido: {scope}"),
            ));
        }
    }
    Ok(scopes)
}

pub fn sha256_hex(value: &str) -> String {
    hex::encode(Sha256::digest(value.as_bytes()))
}

pub fn constant_time_eq(a: &str, b: &str) -> bool {
    a.as_bytes().ct_eq(b.as_bytes()).into()
}

/// Extracts a bearer credential from `Authorization: Bearer …` or `x-api-key`.
pub fn credential_from_headers(headers: &HeaderMap) -> Option<String> {
    if let Some(value) = headers.get("x-api-key").and_then(|v| v.to_str().ok()) {
        let trimmed = value.trim();
        if !trimmed.is_empty() {
            return Some(trimmed.to_string());
        }
    }
    let header = headers.get(axum::http::header::AUTHORIZATION)?.to_str().ok()?.trim();
    let (scheme, token) = header.split_once(' ')?;
    if scheme.eq_ignore_ascii_case("bearer") {
        let token = token.trim();
        if !token.is_empty() {
            return Some(token.to_string());
        }
    }
    None
}

/// Resolves an OAuth desktop access token and enforces a scope.
pub async fn require_account(
    state: &AppState,
    headers: &HeaderMap,
    scope: &str,
) -> ApiResult<AccountAuth> {
    let token = credential_from_headers(headers).ok_or_else(|| {
        ApiError::unauthorized("invalid_token", "Token de acesso ausente.")
    })?;
    if !token.starts_with("zyl_at_") {
        return Err(ApiError::unauthorized(
            "invalid_token",
            "Token de acesso inválido.",
        ));
    }
    let hash = sha256_hex(&token);
    let row: Option<(Uuid, String, String)> = sqlx::query_as(
        "SELECT a.user_id, a.client_id, a.scope
           FROM oauth_access_tokens a
           JOIN users u ON u.id = a.user_id
          WHERE a.token_hash = $1
            AND a.revoked_at IS NULL
            AND a.expires_at > now()
            AND u.status = 'active'",
    )
    .bind(&hash)
    .fetch_optional(&state.pool)
    .await
    .map_err(|error| ApiError::internal(format!("db: {error}")))?;
    let (user_id, client_id, raw_scope) = row.ok_or_else(|| {
        ApiError::unauthorized("invalid_token", "Token de acesso expirado ou revogado.")
    })?;
    let scopes = normalize_scopes(&raw_scope);
    let auth = AccountAuth {
        user_id,
        client_id,
        scopes,
    };
    auth.require(scope)?;
    crate::logging::record_actor(Some(user_id), None);
    Ok(auth)
}

/// Parses `zyl_sk_<prefix>_<secret>` and returns `(prefix, full)`.
pub fn parse_api_key(raw: &str) -> Option<(String, String)> {
    let trimmed = raw.trim();
    let rest = trimmed.strip_prefix("zyl_sk_")?;
    // The prefix is hex, while the base64url secret may legitimately contain
    // underscores; split only at the first separator.
    let (prefix, secret) = rest.split_once('_')?;
    if prefix.len() < 8 || secret.len() < 20 {
        return None;
    }
    Some((prefix.to_string(), trimmed.to_string()))
}

/// Resolves an inference API key and updates `last_used_at`.
pub async fn require_api_key(state: &AppState, headers: &HeaderMap) -> ApiResult<ApiKeyAuth> {
    let raw = credential_from_headers(headers)
        .ok_or_else(|| ApiError::unauthorized("invalid_api_key", "API key ausente."))?;
    let (prefix, full) = parse_api_key(&raw).ok_or_else(|| {
        ApiError::unauthorized("invalid_api_key", "API key inválida.")
    })?;
    let row: Option<(Uuid, Uuid, String, Vec<String>, String)> = sqlx::query_as(
        "SELECT k.id, k.user_id, k.key_hash, k.scopes, u.status
           FROM api_keys k
           JOIN users u ON u.id = k.user_id
          WHERE k.key_prefix = $1
            AND k.revoked_at IS NULL
            AND (k.expires_at IS NULL OR k.expires_at > now())",
    )
    .bind(&prefix)
    .fetch_optional(&state.pool)
    .await
    .map_err(|error| ApiError::internal(format!("db: {error}")))?;
    let (api_key_id, user_id, key_hash, scopes, status) = row.ok_or_else(|| {
        ApiError::unauthorized("invalid_api_key", "API key inválida ou revogada.")
    })?;
    if status != "active" || !constant_time_eq(&key_hash, &sha256_hex(&full)) {
        return Err(ApiError::unauthorized(
            "invalid_api_key",
            "API key inválida ou revogada.",
        ));
    }
    let _ = sqlx::query("UPDATE api_keys SET last_used_at = now() WHERE id = $1")
        .bind(api_key_id)
        .execute(&state.pool)
        .await;
    if !has_scope(&scopes, "inference") {
        return Err(ApiError::forbidden(
            "insufficient_scope",
            "Escopo necessário: inference",
        ));
    }
    crate::logging::record_actor(Some(user_id), Some(api_key_id));
    Ok(ApiKeyAuth {
        user_id,
        api_key_id,
        scopes,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn api_key_format_round_trips() {
        let generated = tokens::generate_api_key().expect("key");
        let (prefix, full) = parse_api_key(&generated.plain).expect("parse");
        assert_eq!(prefix, generated.prefix);
        assert_eq!(full, generated.plain);
        assert!(parse_api_key("zyl_at_abcdef12345_secretsecretsecret").is_none());
        assert!(parse_api_key("zyl_sk_short").is_none());
    }

    #[test]
    fn scopes_are_normalized_and_validated() {
        let scopes = validate_desktop_scopes(&["usage:read".into(), "account:read".into()]).unwrap();
        assert_eq!(scopes, vec!["account:read", "usage:read"]);
        assert!(validate_desktop_scopes(&["admin".into()]).is_err());
        assert!(
            validate_desktop_scopes(&[]).is_err(),
            "empty scope must not grant all permissions"
        );
    }
}
