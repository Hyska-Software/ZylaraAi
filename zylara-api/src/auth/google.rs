//! "Continuar com Google": OIDC authorization code flow used to create or
//! sign in to a ZylaraAI account in the browser. After the browser session is
//! established, the normal desktop OAuth consent flow resumes.

use std::time::{Duration, Instant};

use askama::Template;
use axum::extract::{Query, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::{Html, IntoResponse, Redirect, Response};
use chrono::{Duration as ChronoDuration, Utc};
use jsonwebtoken::{decode, decode_header, Algorithm, DecodingKey, Validation};
use serde::Deserialize;
use serde_json::Value;
use uuid::Uuid;

use crate::auth::session::{create_browser_session, session_cookie};
use crate::auth::tokens::{new_pkce, random_token};
use crate::error::{ApiError, ApiResult};
use crate::state::{AppState, GoogleJwk, PendingGoogleLogin};
use crate::web::MessageTemplate;

const GOOGLE_AUTH_URL_DEFAULT: &str = "https://accounts.google.com/o/oauth2/v2/auth";

#[derive(Debug, Deserialize)]
pub struct GoogleStartQuery {
    #[serde(default)]
    pub return_to: String,
}

#[derive(Debug, Deserialize)]
pub struct GoogleCallbackQuery {
    #[serde(default)]
    pub code: String,
    #[serde(default)]
    pub state: String,
    #[serde(default)]
    pub error: String,
    #[serde(default)]
    pub error_description: String,
}

#[derive(Debug, Deserialize)]
struct GoogleTokenResponse {
    #[serde(default)]
    id_token: String,
}

#[derive(Debug, Deserialize)]
struct GoogleClaims {
    #[serde(default)]
    sub: String,
    #[serde(default)]
    email: String,
    #[serde(default)]
    email_verified: Option<bool>,
    #[serde(default)]
    name: Option<String>,
    #[serde(default)]
    nonce: Option<String>,
    #[serde(default)]
    exp: Option<i64>,
    #[serde(default)]
    iss: String,
    #[serde(default)]
    aud: Value,
}

#[derive(Debug, Deserialize)]
struct JwksDocument {
    #[serde(default)]
    keys: Vec<JwkDocument>,
}

#[derive(Debug, Deserialize)]
struct JwkDocument {
    #[serde(default)]
    kid: String,
    #[serde(default)]
    kty: String,
    #[serde(default)]
    n: String,
    #[serde(default)]
    e: String,
}

/// Only same-origin relative paths are accepted as post-login destinations.
pub fn safe_return_to(raw: &str) -> String {
    let trimmed = raw.trim();
    if trimmed.starts_with('/')
        && !trimmed.starts_with("//")
        && !trimmed.contains('\\')
        && !trimmed.contains('\r')
        && !trimmed.contains('\n')
    {
        trimmed.to_string()
    } else {
        "/".to_string()
    }
}

fn safe_message(title: &str, message: &str) -> Response {
    let page = MessageTemplate::new(title, message).with_link("/login", "Ir para o login");
    match page.render() {
        Ok(html) => (StatusCode::BAD_REQUEST, Html(html)).into_response(),
        Err(_) => (StatusCode::BAD_REQUEST, message.to_string()).into_response(),
    }
}

/// `GET /auth/google/start`.
pub async fn start(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(query): Query<GoogleStartQuery>,
) -> Response {
    if !state.config.google_configured() {
        return safe_message(
            "Google indisponível",
            "O login com Google não está configurado neste servidor.",
        );
    }
    let ip = client_ip(&headers);
    if !state
        .rate_limiter
        .check(&format!("google-start:{ip}"), state.config.login_rpm, Duration::from_secs(300))
    {
        return safe_message("Muitas tentativas", "Aguarde alguns minutos e tente novamente.");
    }
    let (verifier, challenge) = match new_pkce() {
        Ok(pair) => pair,
        Err(error) => return safe_message("Erro", &error.to_string()),
    };
    let Ok(state_token) = random_token("", 32) else {
        return safe_message("Erro", "Falha ao gerar state.");
    };
    let Ok(nonce) = random_token("", 32) else {
        return safe_message("Erro", "Falha ao gerar nonce.");
    };
    let return_to = safe_return_to(&query.return_to);
    let pending = PendingGoogleLogin {
        nonce: nonce.clone(),
        code_verifier: verifier,
        return_to,
        expires_at: Utc::now() + ChronoDuration::minutes(10),
    };
    if let Ok(mut map) = state.google_pending.lock() {
        map.retain(|_, entry| entry.expires_at > Utc::now());
        if map.len() > 5000 {
            map.clear();
        }
        map.insert(state_token.clone(), pending);
    }
    let client_id = state.config.google_client_id.clone().unwrap_or_default();
    let mut url = match url::Url::parse(&state.config.google_auth_url) {
        Ok(url) => url,
        Err(_) => {
            return safe_message(
                "Configuração inválida",
                "GOOGLE_AUTH_URL não é uma URL válida.",
            )
        }
    };
    {
        let mut pairs = url.query_pairs_mut();
        pairs.append_pair("client_id", &client_id);
        pairs.append_pair("redirect_uri", &state.config.google_redirect_url);
        pairs.append_pair("response_type", "code");
        pairs.append_pair("scope", "openid email profile");
        pairs.append_pair("state", &state_token);
        pairs.append_pair("nonce", &nonce);
        pairs.append_pair("code_challenge", &challenge);
        pairs.append_pair("code_challenge_method", "S256");
        pairs.append_pair("access_type", "online");
        pairs.append_pair("prompt", "select_account");
    }
    Redirect::to(url.as_str()).into_response()
}

/// `GET /auth/google/callback`.
pub async fn callback(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(query): Query<GoogleCallbackQuery>,
) -> Response {
    if !query.error.is_empty() {
        let message = if query.error_description.is_empty() {
            "O login com Google foi cancelado.".to_string()
        } else {
            query.error_description.clone()
        };
        return safe_message("Login não concluído", &message);
    }
    if query.code.is_empty() || query.state.is_empty() {
        return safe_message("Requisição inválida", "Retorno do Google incompleto.");
    }
    let pending = state
        .google_pending
        .lock()
        .ok()
        .and_then(|mut map| map.remove(&query.state));
    let Some(pending) = pending else {
        return safe_message(
            "Sessão expirada",
            "O login com Google expirou ou já foi utilizado. Tente novamente.",
        );
    };
    if pending.expires_at <= Utc::now() {
        return safe_message("Sessão expirada", "Tente novamente.");
    }
    let id_token = match exchange_code(&state, &query.code, &pending.code_verifier).await {
        Ok(token) => token,
        Err(error) => return safe_message("Falha no login com Google", &error.message),
    };
    let claims = match verify_id_token(&state, &id_token, &pending.nonce).await {
        Ok(claims) => claims,
        Err(error) => return safe_message("Falha ao validar o Google", &error.message),
    };
    let user_id = match upsert_google_user(&state, &claims).await {
        Ok(user_id) => user_id,
        Err(error) => return safe_message("Não foi possível entrar", &error.message),
    };
    let user_agent = headers
        .get(axum::http::header::USER_AGENT)
        .and_then(|v| v.to_str().ok());
    let cookie_token = match create_browser_session(&state, user_id, user_agent).await {
        Ok(token) => token,
        Err(error) => return safe_message("Erro", &error.message),
    };
    let cookie = session_cookie(&state.config.public_api_url, &cookie_token);
    let mut response = Redirect::to(&pending.return_to).into_response();
    if let Ok(value) = axum::http::HeaderValue::from_str(&cookie) {
        response.headers_mut().append(axum::http::header::SET_COOKIE, value);
    }
    response
}

pub fn client_ip(headers: &HeaderMap) -> String {
    headers
        .get("x-forwarded-for")
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.split(',').next())
        .map(|v| v.trim().to_string())
        .filter(|v| !v.is_empty())
        .or_else(|| {
            headers
                .get("x-real-ip")
                .and_then(|v| v.to_str().ok())
                .map(|v| v.trim().to_string())
        })
        .unwrap_or_else(|| "local".to_string())
}

async fn exchange_code(state: &AppState, code: &str, verifier: &str) -> ApiResult<String> {
    let client_id = state.config.google_client_id.clone().unwrap_or_default();
    let client_secret = state.config.google_client_secret.clone().unwrap_or_default();
    let form = [
        ("code", code),
        ("client_id", client_id.as_str()),
        ("client_secret", client_secret.as_str()),
        ("redirect_uri", state.config.google_redirect_url.as_str()),
        ("grant_type", "authorization_code"),
        ("code_verifier", verifier),
    ];
    let response = state
        .http
        .post(&state.config.google_token_url)
        .form(&form)
        .send()
        .await
        .map_err(|error| ApiError::new(StatusCode::BAD_GATEWAY, "google_unavailable", format!("Falha ao contatar o Google: {error}")))?;
    if !response.status().is_success() {
        return Err(ApiError::new(
            StatusCode::BAD_GATEWAY,
            "google_token_failed",
            "O Google recusou a troca de código.",
        ));
    }
    let body: GoogleTokenResponse = response.json().await.map_err(|error| {
        ApiError::new(
            StatusCode::BAD_GATEWAY,
            "google_token_invalid",
            format!("Resposta inválida do Google: {error}"),
        )
    })?;
    if body.id_token.is_empty() {
        return Err(ApiError::new(
            StatusCode::BAD_GATEWAY,
            "google_token_invalid",
            "O Google não retornou id_token.",
        ));
    }
    Ok(body.id_token)
}

async fn fetch_jwks(state: &AppState) -> ApiResult<Vec<GoogleJwk>> {
    {
        let guard = state.google_jwks.lock().await;
        if let Some((fetched_at, keys)) = guard.as_ref() {
            if fetched_at.elapsed() < Duration::from_secs(3600) && !keys.is_empty() {
                return Ok(keys.clone());
            }
        }
    }
    let response = state
        .http
        .get(&state.config.google_jwks_url)
        .send()
        .await
        .map_err(|error| ApiError::new(StatusCode::BAD_GATEWAY, "google_jwks_unavailable", format!("Falha ao buscar JWKS do Google: {error}")))?;
    if !response.status().is_success() {
        return Err(ApiError::new(
            StatusCode::BAD_GATEWAY,
            "google_jwks_unavailable",
            "JWKS do Google indisponível.",
        ));
    }
    let document: JwksDocument = response.json().await.map_err(|error| {
        ApiError::new(
            StatusCode::BAD_GATEWAY,
            "google_jwks_invalid",
            format!("JWKS inválido: {error}"),
        )
    })?;
    let keys: Vec<GoogleJwk> = document
        .keys
        .into_iter()
        .filter(|key| key.kty == "RSA" && !key.kid.is_empty() && !key.n.is_empty() && !key.e.is_empty())
        .map(|key| GoogleJwk {
            kid: key.kid,
            n: key.n,
            e: key.e,
        })
        .collect();
    if keys.is_empty() {
        return Err(ApiError::new(
            StatusCode::BAD_GATEWAY,
            "google_jwks_invalid",
            "JWKS do Google sem chaves RSA.",
        ));
    }
    let mut guard = state.google_jwks.lock().await;
    *guard = Some((Instant::now(), keys.clone()));
    Ok(keys)
}

fn audience_matches(aud: &Value, client_id: &str) -> bool {
    match aud {
        Value::String(value) => value == client_id,
        Value::Array(values) => values.iter().any(|value| value.as_str() == Some(client_id)),
        _ => false,
    }
}

async fn verify_id_token(
    state: &AppState,
    id_token: &str,
    expected_nonce: &str,
) -> ApiResult<GoogleClaims> {
    let client_id = state.config.google_client_id.clone().unwrap_or_default();
    let header = decode_header(id_token).map_err(|_| {
        ApiError::bad_request("google_token_invalid", "ID token do Google inválido.")
    })?;
    if header.alg != Algorithm::RS256 {
        return Err(ApiError::bad_request(
            "google_token_invalid",
            "Algoritmo do ID token não suportado.",
        ));
    }
    let keys = fetch_jwks(state).await?;
    let kid = header.kid.unwrap_or_default();
    let jwk = keys
        .iter()
        .find(|key| key.kid == kid)
        .or_else(|| keys.first())
        .ok_or_else(|| ApiError::bad_request("google_token_invalid", "Chave do Google não encontrada."))?;
    let decoding_key = DecodingKey::from_rsa_components(&jwk.n, &jwk.e).map_err(|_| {
        ApiError::bad_request("google_token_invalid", "Chave RSA do Google inválida.")
    })?;
    let mut validation = Validation::new(Algorithm::RS256);
    validation.set_audience(&[client_id.as_str()]);
    validation.set_issuer(&["https://accounts.google.com", "accounts.google.com"]);
    validation.set_required_spec_claims(&["exp", "iss", "aud", "sub"]);
    validation.leeway = 30;
    let decoded = decode::<GoogleClaims>(id_token, &decoding_key, &validation)
        .map_err(|error| ApiError::bad_request("google_token_invalid", format!("ID token inválido: {error}")))?;
    let claims = decoded.claims;
    if claims.exp.is_some_and(|exp| exp + 30 < Utc::now().timestamp()) {
        return Err(ApiError::bad_request("google_token_invalid", "ID token expirado."));
    }
    if !audience_matches(&claims.aud, &client_id) {
        return Err(ApiError::bad_request("google_token_invalid", "Audiência do token não confere."));
    }
    if claims.nonce.as_deref() != Some(expected_nonce) {
        return Err(ApiError::bad_request("google_token_invalid", "Nonce do Google não confere."));
    }
    if claims.sub.is_empty() || claims.email.is_empty() {
        return Err(ApiError::bad_request("google_token_invalid", "Conta Google sem e-mail."));
    }
    if claims.email_verified != Some(true) {
        return Err(ApiError::bad_request(
            "google_email_unverified",
            "O e-mail da conta Google não está verificado.",
        ));
    }
    Ok(claims)
}

async fn upsert_google_user(state: &AppState, claims: &GoogleClaims) -> ApiResult<Uuid> {
    let email = claims.email.trim().to_ascii_lowercase();
    let mut tx = state
        .pool
        .begin()
        .await
        .map_err(|error| ApiError::internal(format!("db: {error}")))?;

    // 1. Existing identity wins.
    let existing: Option<(Uuid,)> = sqlx::query_as(
        "SELECT user_id FROM user_identities WHERE provider = 'google' AND subject = $1",
    )
    .bind(&claims.sub)
    .fetch_optional(&mut *tx)
    .await
    .map_err(|error| ApiError::internal(format!("db: {error}")))?;
    if let Some((user_id,)) = existing {
        tx.commit().await.ok();
        return Ok(user_id);
    }

    // 2. Link to an existing local account only when its e-mail is verified.
    let by_email: Option<(Uuid, Option<chrono::DateTime<Utc>>)> =
        sqlx::query_as("SELECT id, email_verified_at FROM users WHERE email = $1 FOR UPDATE")
            .bind(&email)
            .fetch_optional(&mut *tx)
            .await
            .map_err(|error| ApiError::internal(format!("db: {error}")))?;
    let user_id = if let Some((user_id, verified_at)) = by_email {
        if verified_at.is_none() {
            return Err(ApiError::new(
                StatusCode::CONFLICT,
                "email_unverified",
                "Já existe uma conta com este e-mail ainda não verificada. Verifique o e-mail ou entre com senha antes de vincular o Google.",
            ));
        }
        let has_google: Option<(Uuid,)> = sqlx::query_as(
            "SELECT id FROM user_identities WHERE user_id = $1 AND provider = 'google'",
        )
        .bind(user_id)
        .fetch_optional(&mut *tx)
        .await
        .map_err(|error| ApiError::internal(format!("db: {error}")))?;
        if has_google.is_some() {
            return Err(ApiError::conflict(
                "google_already_linked",
                "Esta conta já está vinculada a outro Google.",
            ));
        }
        user_id
    } else {
        let user_id = Uuid::new_v4();
        sqlx::query(
            "INSERT INTO users (id, email, name, email_verified_at) VALUES ($1, $2, $3, now())",
        )
        .bind(user_id)
        .bind(&email)
        .bind(claims.name.clone().unwrap_or_default())
        .execute(&mut *tx)
        .await
        .map_err(|error| ApiError::internal(format!("db: {error}")))?;
        sqlx::query("INSERT INTO wallets (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING")
            .bind(user_id)
            .execute(&mut *tx)
            .await
            .map_err(|error| ApiError::internal(format!("db: {error}")))?;
        user_id
    };

    sqlx::query(
        "INSERT INTO user_identities (id, user_id, provider, subject, email)
         VALUES ($1, $2, 'google', $3, $4)",
    )
    .bind(Uuid::new_v4())
    .bind(user_id)
    .bind(&claims.sub)
    .bind(&email)
    .execute(&mut *tx)
    .await
    .map_err(|error| ApiError::internal(format!("db: {error}")))?;
    tx.commit()
        .await
        .map_err(|error| ApiError::internal(format!("db: {error}")))?;
    Ok(user_id)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn return_to_only_accepts_relative_same_origin_paths() {
        assert_eq!(safe_return_to("/oauth/authorize?client_id=x"), "/oauth/authorize?client_id=x");
        assert_eq!(safe_return_to("https://evil.test"), "/");
        assert_eq!(safe_return_to("//evil.test"), "/");
        assert_eq!(safe_return_to("/\\evil"), "/");
        assert_eq!(safe_return_to(""), "/");
    }

    #[test]
    fn audience_accepts_string_or_array() {
        assert!(audience_matches(&Value::String("abc".into()), "abc"));
        assert!(audience_matches(&serde_json::json!(["x", "abc"]), "abc"));
        assert!(!audience_matches(&serde_json::json!(["x"]), "abc"));
    }

    #[test]
    fn default_google_auth_url_constant_is_https() {
        assert!(GOOGLE_AUTH_URL_DEFAULT.starts_with("https://"));
    }
}
