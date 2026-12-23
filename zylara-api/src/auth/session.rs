//! Browser session cookie helpers and CSRF derivation.
//!
//! Cookie value: `zyl_bs_<random>`. Only its SHA-256 hash is stored in
//! `browser_sessions`. The CSRF token for forms is derived from the cookie
//! value, so no extra server-side state is required.

use anyhow::Result;
use axum::http::header::{COOKIE, SET_COOKIE};
use axum::http::{HeaderMap, HeaderValue};
use chrono::{Duration, Utc};
use sha2::{Digest, Sha256};
use uuid::Uuid;

use crate::auth::{tokens::random_token, BROWSER_SESSION_TTL_SECS};
use crate::error::{ApiError, ApiResult};
use crate::state::AppState;

pub const SESSION_COOKIE: &str = "zyl_session";
const CSRF_CONTEXT: &str = "zylara-csrf-v1";

pub fn cookie_from_headers(headers: &HeaderMap, name: &str) -> Option<String> {
    for value in headers.get_all(COOKIE) {
        let Ok(raw) = value.to_str() else { continue };
        for part in raw.split(';') {
            let Some((key, val)) = part.trim().split_once('=') else {
                continue;
            };
            if key.trim() == name {
                return Some(val.trim().to_string());
            }
        }
    }
    None
}

pub fn session_cookie(config_public_url: &str, token: &str) -> String {
    let secure = if config_public_url.starts_with("https://") {
        "; Secure"
    } else {
        ""
    };
    format!(
        "{SESSION_COOKIE}={token}; Path=/; HttpOnly; SameSite=Lax; Max-Age={BROWSER_SESSION_TTL_SECS}{secure}"
    )
}

pub fn clear_session_cookie(config_public_url: &str) -> String {
    let secure = if config_public_url.starts_with("https://") {
        "; Secure"
    } else {
        ""
    };
    format!("{SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0{secure}")
}

fn csrf_for(session_token: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(CSRF_CONTEXT.as_bytes());
    hasher.update(b":");
    hasher.update(session_token.as_bytes());
    hex::encode(hasher.finalize())
}

pub fn csrf_token_for_session(session_token: &str) -> String {
    csrf_for(session_token)
}

pub fn verify_csrf(session_token: &str, provided: &str) -> bool {
    crate::auth::constant_time_eq(&csrf_for(session_token), provided.trim())
}

pub fn set_cookie_header(headers: &mut HeaderMap, cookie: String) -> Result<()> {
    let value = HeaderValue::from_str(&cookie).map_err(|error| anyhow::anyhow!("cookie: {error}"))?;
    headers.append(SET_COOKIE, value);
    Ok(())
}

/// Creates a browser session and returns the plain cookie token.
pub async fn create_browser_session(
    state: &AppState,
    user_id: Uuid,
    user_agent: Option<&str>,
) -> ApiResult<String> {
    let token = random_token("zyl_bs_", 32)
        .map_err(|error| ApiError::internal(format!("token: {error}")))?;
    let hash = crate::auth::sha256_hex(&token);
    let expires = Utc::now() + Duration::seconds(BROWSER_SESSION_TTL_SECS);
    sqlx::query(
        "INSERT INTO browser_sessions (id, user_id, token_hash, user_agent, expires_at)
         VALUES ($1, $2, $3, $4, $5)",
    )
    .bind(Uuid::new_v4())
    .bind(user_id)
    .bind(&hash)
    .bind(user_agent)
    .bind(expires)
    .execute(&state.pool)
    .await
    .map_err(|error| ApiError::internal(format!("db: {error}")))?;
    Ok(token)
}

/// Resolves a browser session cookie to `(user_id, plain cookie token)`.
pub async fn resolve_browser_session(
    state: &AppState,
    headers: &HeaderMap,
) -> ApiResult<Option<(Uuid, String)>> {
    let Some(token) = cookie_from_headers(headers, SESSION_COOKIE) else {
        return Ok(None);
    };
    if !token.starts_with("zyl_bs_") {
        return Ok(None);
    }
    let hash = crate::auth::sha256_hex(&token);
    let row: Option<(Uuid,)> = sqlx::query_as(
        "SELECT s.user_id
           FROM browser_sessions s
           JOIN users u ON u.id = s.user_id
          WHERE s.token_hash = $1
            AND s.revoked_at IS NULL
            AND s.expires_at > now()
            AND u.status = 'active'",
    )
    .bind(&hash)
    .fetch_optional(&state.pool)
    .await
    .map_err(|error| ApiError::internal(format!("db: {error}")))?;
    Ok(row.map(|(user_id,)| (user_id, token)))
}

pub async fn revoke_browser_session(state: &AppState, cookie_token: &str) -> Result<()> {
    let hash = crate::auth::sha256_hex(cookie_token);
    sqlx::query("UPDATE browser_sessions SET revoked_at = now() WHERE token_hash = $1 AND revoked_at IS NULL")
        .bind(hash)
        .execute(&state.pool)
        .await
        .map_err(|error| anyhow::anyhow!("db: {error}"))?;
    Ok(())
}

pub fn random_or_err(prefix: &str, bytes: usize) -> ApiResult<String> {
    random_token(prefix, bytes).map_err(|error| ApiError::internal(format!("token: {error}")))
}
