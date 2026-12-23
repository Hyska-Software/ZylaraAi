//! First-party OAuth 2.0 authorization server for the desktop app.
//!
//! Public client `zylara-desktop` uses Authorization Code + PKCE S256 with a
//! loopback redirect. Access tokens are opaque and short-lived; refresh tokens
//! rotate and reuse of an already-rotated token revokes the whole family.

use askama::Template;
use axum::extract::{OriginalUri, Query, State};
use axum::http::{header, HeaderMap, StatusCode};
use axum::response::{Html, IntoResponse, Redirect, Response};
use axum::Form;
use chrono::{Duration, Utc};
use serde::{Deserialize, Serialize};
use serde_json::json;
use sqlx::{PgConnection, Postgres, Transaction};
use uuid::Uuid;

use crate::auth::session::{
    create_browser_session, csrf_token_for_session, resolve_browser_session, verify_csrf,
};
use crate::auth::tokens::{pkce_challenge, random_token};
use crate::auth::{
    scopes_string, sha256_hex, validate_desktop_scopes, ACCESS_TOKEN_TTL_SECS, AUTH_CODE_TTL_SECS,
    REFRESH_TOKEN_TTL_SECS,
};
use crate::error::{ApiError, ApiResult};
use crate::state::AppState;
use crate::web::{ConsentTemplate, MessageTemplate};

const DESKTOP_CLIENT_ID: &str = "zylara-desktop";

#[derive(Debug, Clone, Deserialize, Serialize, Default)]
pub struct AuthorizeParams {
    #[serde(default)]
    pub client_id: String,
    #[serde(default)]
    pub redirect_uri: String,
    #[serde(default)]
    pub response_type: String,
    #[serde(default)]
    pub scope: String,
    #[serde(default)]
    pub state: String,
    #[serde(default)]
    pub code_challenge: String,
    #[serde(default)]
    pub code_challenge_method: String,
    #[serde(default)]
    pub csrf: String,
}

pub fn is_loopback_redirect(uri: &str) -> bool {
    let Ok(url) = url::Url::parse(uri) else {
        return false;
    };
    if url.scheme() != "http"
        || url.fragment().is_some()
        || url.query().is_some()
        || !url.username().is_empty()
    {
        return false;
    }
    if url.password().is_some() || url.path() != "/auth/callback" {
        return false;
    }
    matches!(url.host_str(), Some("127.0.0.1" | "localhost" | "[::1]" | "::1"))
}

pub async fn validate_client_redirect(
    state: &AppState,
    client_id: &str,
    redirect_uri: &str,
) -> ApiResult<()> {
    let row: Option<(serde_json::Value,)> =
        sqlx::query_as("SELECT redirect_uris FROM oauth_clients WHERE client_id = $1")
            .bind(client_id)
            .fetch_optional(&state.pool)
            .await
            .map_err(|error| ApiError::internal(format!("db: {error}")))?;
    let Some((redirect_uris,)) = row else {
        return Err(ApiError::bad_request("invalid_client", "Cliente OAuth desconhecido."));
    };
    if client_id == DESKTOP_CLIENT_ID {
        if is_loopback_redirect(redirect_uri) {
            return Ok(());
        }
        return Err(ApiError::bad_request(
            "invalid_redirect_uri",
            "O cliente desktop só aceita loopback http://127.0.0.1:<porta>/auth/callback.",
        ));
    }
    let allowed = redirect_uris
        .as_array()
        .map(|items| items.iter().filter_map(|v| v.as_str()).any(|v| v == redirect_uri))
        .unwrap_or(false);
    if allowed {
        Ok(())
    } else {
        Err(ApiError::bad_request(
            "invalid_redirect_uri",
            "redirect_uri não cadastrada para o cliente.",
        ))
    }
}

fn validate_authorize_params(params: &AuthorizeParams) -> ApiResult<Vec<String>> {
    if params.response_type != "code" {
        return Err(ApiError::bad_request(
            "unsupported_response_type",
            "response_type precisa ser code.",
        ));
    }
    if params.state.trim().is_empty() {
        return Err(ApiError::bad_request("invalid_request", "state é obrigatório."));
    }
    if params.code_challenge_method != "S256" || params.code_challenge.len() < 43 {
        return Err(ApiError::bad_request(
            "invalid_request",
            "PKCE S256 com code_challenge é obrigatório.",
        ));
    }
    let requested: Vec<String> = params
        .scope
        .split_whitespace()
        .map(str::to_string)
        .collect();
    validate_desktop_scopes(&requested)
}

fn encode_query_value(value: &str) -> String {
    percent_encoding::utf8_percent_encode(value, percent_encoding::NON_ALPHANUMERIC).to_string()
}

fn redirect_with_cookie(location: &str, cookie: String) -> Response {
    let mut response = Redirect::to(location).into_response();
    if let Ok(value) = header::HeaderValue::from_str(&cookie) {
        response.headers_mut().append(header::SET_COOKIE, value);
    }
    response
}

fn simple_message(title: &str, message: &str) -> Response {
    let page = MessageTemplate::new(title, message);
    match page.render() {
        Ok(html) => (StatusCode::BAD_REQUEST, Html(html)).into_response(),
        Err(_) => (StatusCode::BAD_REQUEST, message.to_string()).into_response(),
    }
}

fn login_redirect_for(return_to: &str) -> String {
    format!("/login?return_to={}", encode_query_value(return_to))
}

/// `GET /oauth/authorize` — requires a browser session, then renders consent.
pub async fn authorize(
    State(state): State<AppState>,
    headers: HeaderMap,
    OriginalUri(uri): OriginalUri,
    Query(params): Query<AuthorizeParams>,
) -> Response {
    if let Err(error) = validate_authorize_params(&params) {
        return simple_message("Requisição inválida", &error.message);
    }
    if let Err(error) = validate_client_redirect(&state, &params.client_id, &params.redirect_uri).await
    {
        return simple_message("Cliente inválido", &error.message);
    }
    let session = match resolve_browser_session(&state, &headers).await {
        Ok(Some(session)) => session,
        Ok(None) => {
            let return_to = uri
                .path_and_query()
                .map(|pq| pq.as_str().to_string())
                .unwrap_or_else(|| "/oauth/authorize".to_string());
            return Redirect::to(&login_redirect_for(&return_to)).into_response();
        }
        Err(error) => return simple_message("Erro", &error.message),
    };
    let (user_id, cookie_token) = session;
    let email: Option<(String,)> = sqlx::query_as("SELECT email FROM users WHERE id = $1")
        .bind(user_id)
        .fetch_optional(&state.pool)
        .await
        .ok()
        .flatten();
    let scopes = match validate_desktop_scopes(
        &params
            .scope
            .split_whitespace()
            .map(str::to_string)
            .collect::<Vec<_>>(),
    ) {
        Ok(scopes) => scopes,
        Err(error) => return simple_message("Escopo inválido", &error.message),
    };
    let page = ConsentTemplate {
        client_id: params.client_id.clone(),
        redirect_uri: params.redirect_uri.clone(),
        response_type: "code".to_string(),
        scope: scopes.join(" "),
        state: params.state.clone(),
        code_challenge: params.code_challenge.clone(),
        code_challenge_method: "S256".to_string(),
        csrf: csrf_token_for_session(&cookie_token),
        account: email.map(|(email,)| email).unwrap_or_default(),
        scopes,
    };
    match page.render() {
        Ok(html) => Html(html).into_response(),
        Err(error) => simple_message("Erro", &format!("template: {error}")),
    }
}

/// `POST /oauth/authorize` — user approved consent; issues a one-time code.
pub async fn authorize_consent(
    State(state): State<AppState>,
    headers: HeaderMap,
    Form(params): Form<AuthorizeParams>,
) -> Response {
    if let Err(error) = validate_authorize_params(&params) {
        return simple_message("Requisição inválida", &error.message);
    }
    if let Err(error) = validate_client_redirect(&state, &params.client_id, &params.redirect_uri).await
    {
        return simple_message("Cliente inválido", &error.message);
    }
    let (user_id, cookie_token) = match resolve_browser_session(&state, &headers).await {
        Ok(Some(session)) => session,
        Ok(None) => return Redirect::to("/login").into_response(),
        Err(error) => return simple_message("Erro", &error.message),
    };
    if !verify_csrf(&cookie_token, &params.csrf) {
        return simple_message("Sessão inválida", "Recarregue a página e tente novamente.");
    }
    let scopes = match validate_desktop_scopes(
        &params
            .scope
            .split_whitespace()
            .map(str::to_string)
            .collect::<Vec<_>>(),
    ) {
        Ok(scopes) => scopes,
        Err(error) => return simple_message("Escopo inválido", &error.message),
    };
    let code = match random_token("zyl_ac_", 32) {
        Ok(code) => code,
        Err(error) => return simple_message("Erro", &error.to_string()),
    };
    let expires = Utc::now() + Duration::seconds(AUTH_CODE_TTL_SECS);
    let insert = sqlx::query(
        "INSERT INTO oauth_codes
            (code_hash, client_id, user_id, redirect_uri, scope, code_challenge, expires_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7)",
    )
    .bind(sha256_hex(&code))
    .bind(&params.client_id)
    .bind(user_id)
    .bind(&params.redirect_uri)
    .bind(scopes_string(&scopes))
    .bind(&params.code_challenge)
    .bind(expires)
    .execute(&state.pool)
    .await;
    if let Err(error) = insert {
        return simple_message("Erro", &format!("db: {error}"));
    }
    let Ok(mut target) = url::Url::parse(&params.redirect_uri) else {
        return simple_message("redirect_uri inválida", "Não foi possível redirecionar.");
    };
    target.query_pairs_mut().append_pair("code", &code);
    if !params.state.is_empty() {
        target.query_pairs_mut().append_pair("state", &params.state);
    }
    Redirect::to(target.as_str()).into_response()
}

#[derive(Debug, Default, Deserialize)]
pub struct TokenRequest {
    pub grant_type: Option<String>,
    pub code: Option<String>,
    pub redirect_uri: Option<String>,
    pub client_id: Option<String>,
    pub code_verifier: Option<String>,
    pub refresh_token: Option<String>,
    pub scope: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct TokenResponse {
    pub access_token: String,
    pub token_type: &'static str,
    pub expires_in: i64,
    pub refresh_token: String,
    pub scope: String,
}

fn oauth_error(status: StatusCode, error: &str, description: &str) -> Response {
    let mut response = (status, axum::Json(json!({ "error": error, "error_description": description }))).into_response();
    response
        .headers_mut()
        .insert(header::CACHE_CONTROL, header::HeaderValue::from_static("no-store"));
    response
}

fn token_json_response(body: &TokenResponse) -> Response {
    let mut response = axum::Json(body).into_response();
    response
        .headers_mut()
        .insert(header::CACHE_CONTROL, header::HeaderValue::from_static("no-store"));
    response
}

struct IssuedTokens {
    access_plain: String,
    refresh_plain: String,
    refresh_id: Uuid,
    expires_in: i64,
}

async fn insert_token_pair(
    conn: &mut PgConnection,
    user_id: Uuid,
    client_id: &str,
    scope: &str,
    family_id: Uuid,
) -> Result<IssuedTokens, ApiError> {
    let access_plain = random_token("zyl_at_", 32)
        .map_err(|error| ApiError::internal(format!("token: {error}")))?;
    let access_expires = Utc::now() + Duration::seconds(ACCESS_TOKEN_TTL_SECS);
    sqlx::query(
        "INSERT INTO oauth_access_tokens (token_hash, user_id, client_id, scope, expires_at)
         VALUES ($1, $2, $3, $4, $5)",
    )
    .bind(sha256_hex(&access_plain))
    .bind(user_id)
    .bind(client_id)
    .bind(scope)
    .bind(access_expires)
    .execute(&mut *conn)
    .await
    .map_err(|error| ApiError::internal(format!("db: {error}")))?;

    let refresh_plain = random_token("zyl_rt_", 32)
        .map_err(|error| ApiError::internal(format!("token: {error}")))?;
    let refresh_id = Uuid::new_v4();
    let refresh_expires = Utc::now() + Duration::seconds(REFRESH_TOKEN_TTL_SECS);
    sqlx::query(
        "INSERT INTO oauth_refresh_tokens
            (id, token_hash, user_id, client_id, scope, family_id, expires_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7)",
    )
    .bind(refresh_id)
    .bind(sha256_hex(&refresh_plain))
    .bind(user_id)
    .bind(client_id)
    .bind(scope)
    .bind(family_id)
    .bind(refresh_expires)
    .execute(&mut *conn)
    .await
    .map_err(|error| ApiError::internal(format!("db: {error}")))?;

    Ok(IssuedTokens {
        access_plain,
        refresh_plain,
        refresh_id,
        expires_in: ACCESS_TOKEN_TTL_SECS,
    })
}

async fn token_exchange_code(state: &AppState, request: TokenRequest) -> Result<TokenResponse, Response> {
    let code = request.code.unwrap_or_default();
    let verifier = request.code_verifier.unwrap_or_default();
    let client_id = request.client_id.unwrap_or_default();
    let redirect_uri = request.redirect_uri.unwrap_or_default();
    if code.is_empty() || verifier.is_empty() || client_id.is_empty() || redirect_uri.is_empty() {
        return Err(oauth_error(
            StatusCode::BAD_REQUEST,
            "invalid_request",
            "code, code_verifier, client_id e redirect_uri são obrigatórios.",
        ));
    }
    let Ok(mut tx) = state.pool.begin().await else {
        return Err(oauth_error(StatusCode::INTERNAL_SERVER_ERROR, "server_error", "db indisponível"));
    };
    let row: Option<(Uuid, String, String, String, String, chrono::DateTime<Utc>, Option<chrono::DateTime<Utc>>)> =
        sqlx::query_as(
            "SELECT user_id, client_id, redirect_uri, scope, code_challenge, expires_at, consumed_at
               FROM oauth_codes
              WHERE code_hash = $1
              FOR UPDATE",
        )
        .bind(sha256_hex(&code))
        .fetch_optional(&mut *tx)
        .await
        .map_err(|_| oauth_error(StatusCode::INTERNAL_SERVER_ERROR, "server_error", "db"))?;
    let Some((user_id, stored_client, stored_redirect, scope, challenge, expires_at, consumed_at)) = row
    else {
        return Err(oauth_error(StatusCode::BAD_REQUEST, "invalid_grant", "Código inválido."));
    };
    if consumed_at.is_some() || expires_at <= Utc::now() {
        return Err(oauth_error(StatusCode::BAD_REQUEST, "invalid_grant", "Código expirado ou já usado."));
    }
    if stored_client != client_id || stored_redirect != redirect_uri {
        return Err(oauth_error(StatusCode::BAD_REQUEST, "invalid_grant", "Cliente ou redirect_uri não conferem."));
    }
    if pkce_challenge(&verifier) != challenge {
        return Err(oauth_error(StatusCode::BAD_REQUEST, "invalid_grant", "PKCE inválido."));
    }
    sqlx::query("UPDATE oauth_codes SET consumed_at = now() WHERE code_hash = $1")
        .bind(sha256_hex(&code))
        .execute(&mut *tx)
        .await
        .map_err(|_| oauth_error(StatusCode::INTERNAL_SERVER_ERROR, "server_error", "db"))?;
    let family_id = Uuid::new_v4();
    let issued = insert_token_pair(&mut tx, user_id, &stored_client, &scope, family_id)
        .await
        .map_err(|error| oauth_error(StatusCode::INTERNAL_SERVER_ERROR, "server_error", &error.message))?;
    tx.commit()
        .await
        .map_err(|_| oauth_error(StatusCode::INTERNAL_SERVER_ERROR, "server_error", "db"))?;
    Ok(TokenResponse {
        access_token: issued.access_plain,
        token_type: "Bearer",
        expires_in: issued.expires_in,
        refresh_token: issued.refresh_plain,
        scope,
    })
}

async fn token_refresh(state: &AppState, request: TokenRequest) -> Result<TokenResponse, Response> {
    let raw = request.refresh_token.unwrap_or_default();
    if raw.is_empty() {
        return Err(oauth_error(StatusCode::BAD_REQUEST, "invalid_request", "refresh_token obrigatório."));
    }
    let Ok(mut tx): Result<Transaction<'_, Postgres>, _> = state.pool.begin().await else {
        return Err(oauth_error(StatusCode::INTERNAL_SERVER_ERROR, "server_error", "db indisponível"));
    };
    let row: Option<(Uuid, Uuid, String, String, Uuid, chrono::DateTime<Utc>, Option<chrono::DateTime<Utc>>, Option<Uuid>)> =
        sqlx::query_as(
            "SELECT id, user_id, client_id, scope, family_id, expires_at, revoked_at, replaced_by
               FROM oauth_refresh_tokens
              WHERE token_hash = $1
              FOR UPDATE",
        )
        .bind(sha256_hex(&raw))
        .fetch_optional(&mut *tx)
        .await
        .map_err(|_| oauth_error(StatusCode::INTERNAL_SERVER_ERROR, "server_error", "db"))?;
    let Some((old_id, user_id, client_id, scope, family_id, expires_at, revoked_at, replaced_by)) = row
    else {
        return Err(oauth_error(StatusCode::BAD_REQUEST, "invalid_grant", "Refresh token inválido."));
    };
    if let Some(expected_client) = request.client_id.as_deref() {
        if !expected_client.is_empty() && expected_client != client_id {
            return Err(oauth_error(StatusCode::BAD_REQUEST, "invalid_grant", "Cliente não confere."));
        }
    }
    // Reuse detection: a rotated/revoked refresh token means the family is compromised.
    if revoked_at.is_some() || replaced_by.is_some() {
        let _ = sqlx::query(
            "UPDATE oauth_refresh_tokens SET revoked_at = now()
              WHERE family_id = $1 AND revoked_at IS NULL",
        )
        .bind(family_id)
        .execute(&mut *tx)
        .await;
        let _ = sqlx::query(
            "UPDATE oauth_access_tokens SET revoked_at = now()
              WHERE user_id = $1 AND revoked_at IS NULL",
        )
        .bind(user_id)
        .execute(&mut *tx)
        .await;
        let _ = tx.commit().await;
        return Err(oauth_error(
            StatusCode::BAD_REQUEST,
            "invalid_grant",
            "Refresh token reutilizado; sessão revogada.",
        ));
    }
    if expires_at <= Utc::now() {
        return Err(oauth_error(StatusCode::BAD_REQUEST, "invalid_grant", "Refresh token expirado."));
    }
    let issued_placeholder = match insert_token_pair(&mut tx, user_id, &client_id, &scope, family_id).await {
        Ok(issued) => issued,
        Err(error) => {
            return Err(oauth_error(
                StatusCode::INTERNAL_SERVER_ERROR,
                "server_error",
                &error.message,
            ))
        }
    };
    sqlx::query("UPDATE oauth_refresh_tokens SET revoked_at = now(), replaced_by = $1 WHERE id = $2")
        .bind(issued_placeholder.refresh_id)
        .bind(old_id)
        .execute(&mut *tx)
        .await
        .map_err(|_| oauth_error(StatusCode::INTERNAL_SERVER_ERROR, "server_error", "db"))?;
    tx.commit()
        .await
        .map_err(|_| oauth_error(StatusCode::INTERNAL_SERVER_ERROR, "server_error", "db"))?;
    Ok(TokenResponse {
        access_token: issued_placeholder.access_plain,
        token_type: "Bearer",
        expires_in: issued_placeholder.expires_in,
        refresh_token: issued_placeholder.refresh_plain,
        scope,
    })
}

/// `POST /oauth/token` — accepts `application/x-www-form-urlencoded` and JSON.
pub async fn token(State(state): State<AppState>, body: bytes::Bytes) -> Response {
    let request: TokenRequest = match serde_json::from_slice(&body) {
        Ok(request) => request,
        Err(_) => match serde_urlencoded::from_bytes(&body) {
            Ok(request) => request,
            Err(_) => {
                return oauth_error(
                    StatusCode::BAD_REQUEST,
                    "invalid_request",
                    "Corpo inválido: use form-urlencoded ou JSON.",
                )
            }
        },
    };
    let grant = request.grant_type.clone().unwrap_or_default();
    let result = match grant.as_str() {
        "authorization_code" => token_exchange_code(&state, request).await,
        "refresh_token" => token_refresh(&state, request).await,
        _ => Err(oauth_error(
            StatusCode::BAD_REQUEST,
            "unsupported_grant_type",
            "grant_type suportado: authorization_code, refresh_token.",
        )),
    };
    match result {
        Ok(tokens) => token_json_response(&tokens),
        Err(response) => response,
    }
}

/// `POST /oauth/revoke` — revokes an access or refresh token (RFC 7009 style).
pub async fn revoke(State(state): State<AppState>, body: bytes::Bytes) -> Response {
    let request: TokenRequest = match serde_json::from_slice(&body) {
        Ok(request) => request,
        Err(_) => serde_urlencoded::from_bytes(&body).unwrap_or_default(),
    };
    let token = request.refresh_token.or(request.code).unwrap_or_default();
    if !token.is_empty() {
        let hash = sha256_hex(&token);
        let _ = sqlx::query("UPDATE oauth_access_tokens SET revoked_at = now() WHERE token_hash = $1 AND revoked_at IS NULL")
            .bind(&hash)
            .execute(&state.pool)
            .await;
        let _ = sqlx::query("UPDATE oauth_refresh_tokens SET revoked_at = now() WHERE token_hash = $1 AND revoked_at IS NULL")
            .bind(&hash)
            .execute(&state.pool)
            .await;
    }
    (StatusCode::OK, axum::Json(json!({ "revoked": true }))).into_response()
}

/// Helper for the web login flow.
pub async fn login_cookie_response(
    state: &AppState,
    user_id: Uuid,
    location: &str,
    user_agent: Option<&str>,
) -> Response {
    match create_browser_session(state, user_id, user_agent).await {
        Ok(token) => redirect_with_cookie(
            location,
            crate::auth::session::session_cookie(&state.config.public_api_url, &token),
        ),
        Err(error) => simple_message("Erro", &error.message),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn loopback_redirect_accepts_any_port_and_rejects_other_paths() {
        assert!(is_loopback_redirect("http://127.0.0.1:14567/auth/callback"));
        assert!(is_loopback_redirect("http://localhost:9999/auth/callback"));
        assert!(!is_loopback_redirect("http://127.0.0.1:14567/auth/callback?x=1"));
        assert!(!is_loopback_redirect("http://127.0.0.1:14567/other"));
        assert!(!is_loopback_redirect("https://127.0.0.1:14567/auth/callback"));
        assert!(!is_loopback_redirect("http://evil.test:14567/auth/callback"));
        assert!(!is_loopback_redirect("http://127.0.0.1:14567/auth/callback#frag"));
    }

    #[test]
    fn authorize_params_require_pkce_s256_and_state() {
        let params = AuthorizeParams {
            client_id: "zylara-desktop".into(),
            redirect_uri: "http://127.0.0.1:1/auth/callback".into(),
            response_type: "code".into(),
            scope: "account:read usage:read".into(),
            state: "s".into(),
            code_challenge: "a".repeat(43),
            code_challenge_method: "S256".into(),
            csrf: String::new(),
        };
        assert!(validate_authorize_params(&params).is_ok());
        let mut missing_pkce = params.clone();
        missing_pkce.code_challenge.clear();
        assert!(validate_authorize_params(&missing_pkce).is_err());
        let mut plain = params;
        plain.code_challenge_method = "plain".into();
        assert!(validate_authorize_params(&plain).is_err());
    }
}
