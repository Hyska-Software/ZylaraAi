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
pub const HOST_SESSION_COOKIE: &str = "__Host-zyl_session";
pub const CSRF_COOKIE: &str = "zyl_csrf";
pub const HOST_CSRF_COOKIE: &str = "__Host-zyl_csrf";
pub const BROWSER_SESSION_IDLE_SECS: i64 = 7 * 24 * 60 * 60;
const CSRF_CONTEXT: &str = "zylara-csrf-v1";

fn is_https_public_url(config_public_url: &str) -> bool {
    url::Url::parse(config_public_url)
        .map(|url| url.scheme() == "https")
        .unwrap_or(false)
}

pub fn session_cookie_name(config_public_url: &str) -> &'static str {
    if is_https_public_url(config_public_url) {
        HOST_SESSION_COOKIE
    } else {
        SESSION_COOKIE
    }
}

pub fn csrf_cookie_name(config_public_url: &str) -> &'static str {
    if is_https_public_url(config_public_url) {
        HOST_CSRF_COOKIE
    } else {
        CSRF_COOKIE
    }
}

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
    let secure = if is_https_public_url(config_public_url) {
        "; Secure"
    } else {
        ""
    };
    format!(
        "{}={token}; Path=/; HttpOnly; SameSite=Lax; Max-Age={BROWSER_SESSION_TTL_SECS}{secure}",
        session_cookie_name(config_public_url)
    )
}

pub fn clear_session_cookie(config_public_url: &str) -> String {
    let secure = if is_https_public_url(config_public_url) {
        "; Secure"
    } else {
        ""
    };
    format!(
        "{}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0{secure}",
        session_cookie_name(config_public_url)
    )
}

pub fn csrf_cookie(config_public_url: &str, token: &str) -> String {
    let secure = if is_https_public_url(config_public_url) {
        "; Secure"
    } else {
        ""
    };
    format!(
        "{}={token}; Path=/; HttpOnly; SameSite=Lax; Max-Age={BROWSER_SESSION_TTL_SECS}{secure}",
        csrf_cookie_name(config_public_url)
    )
}

pub fn clear_csrf_cookie(config_public_url: &str) -> String {
    let secure = if is_https_public_url(config_public_url) {
        "; Secure"
    } else {
        ""
    };
    format!(
        "{}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0{secure}",
        csrf_cookie_name(config_public_url)
    )
}

/// Reads the CSRF double-submit cookie. Accepts the legacy name while cookies
/// are rolling over from previous deployments.
pub fn csrf_cookie_from_headers(config_public_url: &str, headers: &HeaderMap) -> Option<String> {
    cookie_from_headers(headers, csrf_cookie_name(config_public_url))
        .or_else(|| cookie_from_headers(headers, CSRF_COOKIE))
}

/// Constant-time double-submit validation: hidden form field must equal the
/// HttpOnly CSRF cookie.
pub fn verify_csrf_double_submit(
    config_public_url: &str,
    headers: &HeaderMap,
    provided: &str,
) -> bool {
    let Some(cookie) = csrf_cookie_from_headers(config_public_url, headers) else {
        return false;
    };
    !cookie.is_empty() && crate::auth::constant_time_eq(&cookie, provided.trim())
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
    let Some(token) = cookie_from_headers(
        headers,
        session_cookie_name(&state.config.public_api_url),
    )
    .or_else(|| cookie_from_headers(headers, SESSION_COOKIE))
    else {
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
            AND s.last_seen_at > now() - ($2::bigint * interval '1 second')
            AND u.status = 'active'",
    )
    .bind(&hash)
    .bind(BROWSER_SESSION_IDLE_SECS)
    .fetch_optional(&state.pool)
    .await
    .map_err(|error| ApiError::internal(format!("db: {error}")))?;
    if let Some((user_id,)) = row {
        let _ = sqlx::query("UPDATE browser_sessions SET last_seen_at = now() WHERE token_hash = $1")
            .bind(&hash)
            .execute(&state.pool)
            .await;
        Ok(Some((user_id, token)))
    } else {
        Ok(None)
    }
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
