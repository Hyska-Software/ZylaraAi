//! "Continuar com Google": OIDC authorization code flow used to create or
//! sign in to a ZylaraAI account in the browser. After the browser session is
//! established, the normal desktop OAuth consent flow resumes.

use std::net::SocketAddr;
use std::time::{Duration, Instant};

use askama::Template;
use axum::extract::{ConnectInfo, Query, State};
use axum::http::{header, HeaderMap, StatusCode};
use axum::response::{Html, IntoResponse, Redirect, Response};
use chrono::{Duration as ChronoDuration, Utc};
use jsonwebtoken::{decode, decode_header, Algorithm, DecodingKey, Validation};
use serde::Deserialize;
use serde_json::Value;
use uuid::Uuid;

use crate::auth::session::{cookie_from_headers, create_browser_session, session_cookie};
use crate::auth::tokens::{new_pkce, random_token};
use crate::client_ip::resolve_client_ip;
use crate::error::{ApiError, ApiResult};
use crate::state::{AppState, GoogleJwk};
use crate::web::MessageTemplate;

#[allow(dead_code)]
const GOOGLE_AUTH_URL_DEFAULT: &str = "https://accounts.google.com/o/oauth2/v2/auth";
const OIDC_BINDING_COOKIE: &str = "zyl_oidc";
const HOST_OIDC_BINDING_COOKIE: &str = "__Host-zyl_oidc";
const OIDC_STATE_TTL_SECS: i64 = 600;

fn oidc_binding_cookie_name(public_api_url: &str) -> &'static str {
    let https = url::Url::parse(public_api_url)
        .map(|url| url.scheme() == "https")
        .unwrap_or(false);
    if https {
        HOST_OIDC_BINDING_COOKIE
    } else {
        OIDC_BINDING_COOKIE
    }
}

fn oidc_binding_cookie(public_api_url: &str, binding: &str) -> String {
    let secure = if public_api_url.starts_with("https://") {
        "; Secure"
    } else {
        ""
    };
    format!(
        "{}={binding}; Path=/; HttpOnly; SameSite=Lax; Max-Age={OIDC_STATE_TTL_SECS}{secure}",
        oidc_binding_cookie_name(public_api_url)
    )
}

fn clear_oidc_binding_cookie(public_api_url: &str) -> String {
    let secure = if public_api_url.starts_with("https://") {
        "; Secure"
    } else {
        ""
    };
    format!(
        "{}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0{secure}",
        oidc_binding_cookie_name(public_api_url)
    )
}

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
    #[serde(default, rename = "use")]
    key_use: Option<String>,
    #[serde(default)]
    alg: Option<String>,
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
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    Query(query): Query<GoogleStartQuery>,
) -> Response {
    if !state.config.google_configured() {
        return safe_message(
            "Google indisponível",
            "O login com Google não está configurado neste servidor.",
        );
    }
    let ip = resolve_client_ip(&headers, peer, &state.config.trusted_proxy_cidrs);
    match crate::rate_limit::check_shared(
        &state.pool,
        &format!("google-start:{ip}"),
        state.config.login_rpm,
        Duration::from_secs(300),
    )
    .await
    {
        Ok(true) => {}
        Ok(false) => {
            return safe_message("Muitas tentativas", "Aguarde alguns minutos e tente novamente.");
        }
        Err(error) => {
            tracing::error!(error = %error, "falha no rate limit do login Google");
            return safe_message("Erro", "Serviço temporariamente indisponível.");
        }
    }
    let (verifier, challenge) = match new_pkce() {
        Ok(pair) => pair,
        Err(_) => return safe_message("Erro", "Falha ao iniciar o login."),
    };
    let Ok(state_token) = random_token("", 32) else {
        return safe_message("Erro", "Falha ao gerar state.");
    };
    let Ok(nonce) = random_token("", 32) else {
        return safe_message("Erro", "Falha ao gerar nonce.");
    };
    let Ok(binding_token) = random_token("", 32) else {
        return safe_message("Erro", "Falha ao gerar binding.");
    };
    let return_to = safe_return_to(&query.return_to);
    let state_hash = crate::auth::sha256_hex(&state_token);
    let binding_hash = crate::auth::sha256_hex(&binding_token);
    let code_verifier_enc = match state
        .config
        .crypto
        .encrypt_login_verifier(&state_hash, &verifier)
    {
        Ok(value) => value,
        Err(error) => {
            tracing::error!(error = %error, "falha ao cifrar verifier OIDC");
            return safe_message("Erro", "Falha ao iniciar o login.");
        }
    };
    let expires = Utc::now() + ChronoDuration::seconds(OIDC_STATE_TTL_SECS);
    let stored: Result<(), sqlx::Error> = async {
        let _ = sqlx::query(
            "DELETE FROM oauth_login_states WHERE expires_at < now() - interval '1 day'",
        )
        .execute(&state.pool)
        .await;
        sqlx::query(
            "INSERT INTO oauth_login_states
                (state_hash, binding_hash, nonce, code_verifier_enc, return_to, expires_at)
             VALUES ($1, $2, $3, $4, $5, $6)",
        )
        .bind(&state_hash)
        .bind(&binding_hash)
        .bind(&nonce)
        .bind(&code_verifier_enc)
        .bind(&return_to)
        .bind(expires)
        .execute(&state.pool)
        .await?;
        Ok(())
    }
    .await;
    if let Err(error) = stored {
        tracing::error!(error = %error, "falha ao gravar estado OIDC");
        return safe_message("Erro", "Serviço temporariamente indisponível.");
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
    let mut response = Redirect::to(url.as_str()).into_response();
    let cookie = oidc_binding_cookie(&state.config.public_api_url, &binding_token);
    if let Ok(value) = header::HeaderValue::from_str(&cookie) {
        response.headers_mut().append(header::SET_COOKIE, value);
    }
    response
}

/// `GET /auth/google/callback`.
pub async fn callback(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(query): Query<GoogleCallbackQuery>,
) -> Response {
    if !query.error.is_empty() {
        return safe_message(
            "Login não concluído",
            "O login com Google foi cancelado.",
        );
    }
    if query.code.is_empty() || query.state.is_empty() {
        return safe_message("Requisição inválida", "Retorno do Google incompleto.");
    }
    let Some(binding_token) = cookie_from_headers(
        &headers,
        oidc_binding_cookie_name(&state.config.public_api_url),
    )
    .or_else(|| cookie_from_headers(&headers, OIDC_BINDING_COOKIE)) else {
        return safe_message(
            "Sessão expirada",
            "O login com Google expirou ou não pertence a este navegador. Tente novamente.",
        );
    };
    let state_hash = crate::auth::sha256_hex(&query.state);
    let binding_hash = crate::auth::sha256_hex(&binding_token);
    let consumed: Result<Option<(String, String, String)>, sqlx::Error> = sqlx::query_as(
        "UPDATE oauth_login_states
            SET consumed_at = now()
          WHERE state_hash = $1
            AND binding_hash = $2
            AND consumed_at IS NULL
            AND expires_at > now()
          RETURNING nonce, code_verifier_enc, return_to",
    )
    .bind(&state_hash)
    .bind(&binding_hash)
    .fetch_optional(&state.pool)
    .await;
    let row = match consumed {
        Ok(Some(row)) => row,
        Ok(None) => {
            return safe_message(
                "Sessão expirada",
                "O login com Google expirou ou já foi utilizado. Tente novamente.",
            );
        }
        Err(error) => {
            tracing::error!(error = %error, "falha ao consumir estado OIDC");
            return safe_message("Erro", "Serviço temporariamente indisponível.");
        }
    };
    let (nonce, code_verifier_enc, return_to) = row;
    let code_verifier = match state
        .config
        .crypto
        .decrypt_login_verifier(&state_hash, &code_verifier_enc)
    {
        Ok(value) => value,
        Err(error) => {
            tracing::error!(error = %error, "falha ao decifrar verifier OIDC");
            return safe_message("Erro", "Não foi possível concluir o login.");
        }
    };
    let id_token = match exchange_code(&state, &query.code, &code_verifier).await {
        Ok(token) => token,
        Err(error) => return safe_message("Falha no login com Google", &error.message),
    };
    let claims = match verify_id_token(&state, &id_token, &nonce).await {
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
    let clear_binding = clear_oidc_binding_cookie(&state.config.public_api_url);
    let mut response = Redirect::to(&return_to).into_response();
    for value in [cookie, clear_binding] {
        if let Ok(value) = header::HeaderValue::from_str(&value) {
            response.headers_mut().append(header::SET_COOKIE, value);
        }
    }
    response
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
        .timeout(Duration::from_secs(15))
        .form(&form)
        .send()
        .await
        .map_err(|_| ApiError::new(StatusCode::BAD_GATEWAY, "google_unavailable", "Falha ao contatar o Google."))?;
    if !response.status().is_success() {
        return Err(ApiError::new(
            StatusCode::BAD_GATEWAY,
            "google_token_failed",
            "O Google recusou a troca de código.",
        ));
    }
    let body: GoogleTokenResponse = response.json().await.map_err(|_| {
        ApiError::new(
            StatusCode::BAD_GATEWAY,
            "google_token_invalid",
            "Resposta inválida do Google.",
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

async fn fetch_jwks(state: &AppState, force_refresh: bool) -> ApiResult<Vec<GoogleJwk>> {
    if !force_refresh {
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
        .timeout(Duration::from_secs(10))
        .send()
        .await
        .map_err(|_| ApiError::new(StatusCode::BAD_GATEWAY, "google_jwks_unavailable", "JWKS do Google indisponível."))?;
    if !response.status().is_success() {
        return Err(ApiError::new(
            StatusCode::BAD_GATEWAY,
            "google_jwks_unavailable",
            "JWKS do Google indisponível.",
        ));
    }
    let document: JwksDocument = response.json().await.map_err(|_| {
        ApiError::new(
            StatusCode::BAD_GATEWAY,
            "google_jwks_invalid",
            "JWKS do Google inválido.",
        )
    })?;
    let keys: Vec<GoogleJwk> = document
        .keys
        .into_iter()
        .filter(|key| {
            key.kty == "RSA"
                && !key.kid.is_empty()
                && !key.n.is_empty()
                && !key.e.is_empty()
                && key.key_use.as_deref().map_or(true, |value| value == "sig")
                && key.alg.as_deref().map_or(true, |value| value == "RS256")
        })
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
            "JWKS do Google sem chaves de assinatura RSA.",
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
    let kid = header
        .kid
        .filter(|value| !value.is_empty())
        .ok_or_else(|| ApiError::bad_request("google_token_invalid", "ID token sem kid."))?;
    let mut keys = fetch_jwks(state, false).await?;
    let mut jwk = keys.iter().find(|key| key.kid == kid).cloned();
    if jwk.is_none() {
        // Key rotation: refresh once and require an exact kid match. Never
        // fall back to an arbitrary key.
        keys = fetch_jwks(state, true).await?;
        jwk = keys.iter().find(|key| key.kid == kid).cloned();
    }
    let jwk = jwk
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
        .map_err(|_| ApiError::bad_request("google_token_invalid", "ID token inválido."))?;
    let claims = decoded.claims;
    if !matches!(
        claims.iss.as_str(),
        "https://accounts.google.com" | "accounts.google.com"
    ) {
        return Err(ApiError::bad_request(
            "google_token_invalid",
            "Emissor do token não confere.",
        ));
    }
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
    let email_hash = state.config.crypto.email_hash(&email);
    let subject_hash = state.config.crypto.subject_hash("google", &claims.sub);
    let mut tx = state
        .pool
        .begin()
        .await
        .map_err(|error| ApiError::internal(format!("db: {error}")))?;

    // 1. Existing identity wins.
    let existing: Option<(Uuid,)> = sqlx::query_as(
        "SELECT user_id FROM user_identities WHERE provider = 'google' AND subject_hash = $1",
    )
    .bind(&subject_hash)
    .fetch_optional(&mut *tx)
    .await
    .map_err(|error| ApiError::internal(format!("db: {error}")))?;
    if let Some((user_id,)) = existing {
        tx.commit().await.ok();
        return Ok(user_id);
    }

    // 2. Link to an existing local account only when its e-mail is verified.
    let by_email: Option<(Uuid, Option<chrono::DateTime<Utc>>)> =
        sqlx::query_as("SELECT id, email_verified_at FROM users WHERE email_hash = $1 FOR UPDATE")
            .bind(&email_hash)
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
        let name = claims.name.clone().unwrap_or_default();
        let email_enc = state
            .config
            .crypto
            .encrypt_user_email(user_id, &email)
            .map_err(|error| ApiError::internal(format!("crypto: {error}")))?;
        let name_enc = state
            .config
            .crypto
            .encrypt_user_name(user_id, &name)
            .map_err(|error| ApiError::internal(format!("crypto: {error}")))?;
        sqlx::query(
            "INSERT INTO users (id, email_enc, email_hash, name_enc, email_verified_at)
             VALUES ($1, $2, $3, $4, now())",
        )
        .bind(user_id)
        .bind(&email_enc)
        .bind(&email_hash)
        .bind(&name_enc)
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

    let identity_id = Uuid::new_v4();
    let identity_email_enc = state
        .config
        .crypto
        .encrypt_identity_email(identity_id, &email)
        .map_err(|error| ApiError::internal(format!("crypto: {error}")))?;
    sqlx::query(
        "INSERT INTO user_identities (id, user_id, provider, subject_hash, email_enc)
         VALUES ($1, $2, 'google', $3, $4)",
    )
    .bind(identity_id)
    .bind(user_id)
    .bind(&subject_hash)
    .bind(&identity_email_enc)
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
