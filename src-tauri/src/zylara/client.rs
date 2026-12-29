//! ZylaraAI account client: loopback OAuth, single-flight refresh and
//! authenticated calls to the ZylaraAI API. No token or API key secret is ever
//! returned to the renderer.

use std::sync::OnceLock;
use std::time::Duration;

use serde_json::Value;
use tauri::AppHandle;
use tauri_plugin_opener::OpenerExt;
use tokio_util::sync::CancellationToken;

use crate::catalog::ProviderInfo;
use crate::config;
use crate::oauth::{loopback, pkce};
use crate::state::AppState;
use crate::zylara::types::{
    ZylaraAccountSummary, ZylaraAuthStatus, ZylaraLoginChallenge, ZylaraUsageParams,
};
use crate::zylara::{PendingZylaraLogin, ZylaraState};

pub const PRODUCTION_API_BASE: &str = "https://api.zylara.dev";
pub const PRODUCTION_WEB_BASE: &str = "https://zylara.dev";
const CLIENT_ID: &str = "zylara-desktop";
const SCOPES: &str =
    "account:read account:write usage:read billing:read keys:read keys:write offline_access";
const LOGIN_TTL_MS: i64 = 10 * 60 * 1000;
const REQUEST_TIMEOUT_SECS: u64 = 30;
const STRIPE_CHECKOUT_HOST: &str = "checkout.stripe.com";
const STRIPE_PORTAL_HOST: &str = "billing.stripe.com";

/// Post-quantum hybrid TLS for every call to the ZylaraAI API. rustls offers
/// `X25519MLKEM768` first and falls back to X25519/P-256 for older peers.
fn zylara_tls_config() -> rustls::ClientConfig {
    let mut roots = rustls::RootCertStore::empty();
    roots.extend(webpki_roots::TLS_SERVER_ROOTS.iter().cloned());
    let provider = rustls::crypto::aws_lc_rs::default_provider();
    rustls::ClientConfig::builder_with_provider(std::sync::Arc::new(provider))
        .with_safe_default_protocol_versions()
        .expect("rustls default TLS versions")
        .with_root_certificates(roots)
        .with_no_client_auth()
}

/// Dedicated client so bearer tokens never follow redirects and outbound TLS
/// uses the post-quantum provider instead of `state.http` defaults.
fn zylara_http_client() -> reqwest::Client {
    static CLIENT: OnceLock<reqwest::Client> = OnceLock::new();
    CLIENT
        .get_or_init(|| {
            reqwest::Client::builder()
                .use_preconfigured_tls(zylara_tls_config())
                .connect_timeout(Duration::from_secs(20))
                .redirect(reqwest::redirect::Policy::none())
                .user_agent(concat!("Zylara/", env!("CARGO_PKG_VERSION")))
                .build()
                .expect("invalid ZylaraAI TLS client")
        })
        .clone()
}

fn validate_hosted_billing_url(payload: Value) -> Result<Value, String> {
    let raw = payload
        .get("url")
        .and_then(Value::as_str)
        .ok_or_else(|| "Billing response without URL.".to_string())?;
    let parsed = url::Url::parse(raw).map_err(|_| {
        crate::i18n::t_args(
            "zylara.client.invalidResponse",
            &[("error", "billing URL")],
        )
    })?;
    let host = parsed.host_str().unwrap_or_default().to_ascii_lowercase();
    let allowed_host = host == STRIPE_CHECKOUT_HOST || host == STRIPE_PORTAL_HOST;
    if parsed.scheme() != "https"
        || !allowed_host
        || !parsed.username().is_empty()
        || parsed.password().is_some()
        || parsed.fragment().is_some()
    {
        return Err(crate::i18n::t_args(
            "zylara.client.invalidResponse",
            &[("error", "billing URL")],
        ));
    }
    Ok(payload)
}

fn debug_base_override(var: &str) -> Option<String> {
    if !cfg!(debug_assertions) {
        return None;
    }
    std::env::var(var)
        .ok()
        .map(|value| value.trim().trim_end_matches('/').to_string())
        .filter(|value| value.starts_with("http://") || value.starts_with("https://"))
}

/// API origin. In debug builds `ZYLARA_API_BASE_URL` can point at the local
/// Docker API; release builds always use the production origin.
pub fn api_base() -> String {
    debug_base_override("ZYLARA_API_BASE_URL").unwrap_or_else(|| PRODUCTION_API_BASE.to_string())
}

/// Web console origin. Debug-only override via `ZYLARA_WEB_BASE_URL`.
pub fn web_base() -> String {
    debug_base_override("ZYLARA_WEB_BASE_URL").unwrap_or_else(|| PRODUCTION_WEB_BASE.to_string())
}

/// Returns `(billing_url, api_keys_url)` for a web origin.
pub fn web_links_for(web: &str) -> (String, String) {
    let base = web.trim().trim_end_matches('/');
    (format!("{base}/billing"), format!("{base}/api-keys"))
}

/// Base URL used for the ZylaraAI catalog entry. The bundled catalog stores the
/// production URL; debug builds may redirect it to the local API.
pub fn provider_base_url(provider: &ProviderInfo) -> String {
    if provider.id == "zylara-ai" {
        api_base()
    } else {
        provider.base_url.clone()
    }
}

fn now_ms() -> i64 {
    crate::domain::now_ms()
}

fn truncate(value: &str, max: usize) -> String {
    let trimmed = value.trim();
    if trimmed.chars().count() <= max {
        trimmed.to_string()
    } else {
        format!("{}…", trimmed.chars().take(max).collect::<String>())
    }
}

/// Extracts a human message from a ZylaraAI API error envelope.
pub fn parse_api_error_body(status: u16, body: &str) -> String {
    let value: Option<Value> = serde_json::from_str(body).ok();
    if let Some(value) = value {
        for pointer in ["/error/message", "/message", "/error_description"] {
            if let Some(message) = value.pointer(pointer).and_then(Value::as_str) {
                if !message.trim().is_empty() {
                    return truncate(message, 400);
                }
            }
        }
        if let Some(message) = value.get("error").and_then(Value::as_str) {
            if !message.trim().is_empty() {
                return truncate(message, 400);
            }
        }
    }
    let fallback = body.trim();
    if !fallback.is_empty() {
        return truncate(fallback, 300);
    }
    if status == 401 {
        crate::i18n::t("zylara.client.sessionExpiredShort")
    } else {
        crate::i18n::t_args(
            "zylara.client.httpStatus",
            &[("status", &status.to_string())],
        )
    }
}

fn api_url(path: &str, query: &[(&str, String)]) -> String {
    let mut url = format!("{}{}", api_base(), path);
    if !query.is_empty() {
        let encoded = url::form_urlencoded::Serializer::new(String::new())
            .extend_pairs(query.iter().map(|(key, value)| (*key, value.as_str())))
            .finish();
        if !encoded.is_empty() {
            url.push('?');
            url.push_str(&encoded);
        }
    }
    url
}

fn save_tokens(
    app: &AppHandle,
    access_token: &str,
    refresh_token: &str,
    expires_in_secs: i64,
) -> Result<(), String> {
    let expires_at = now_ms().saturating_add(expires_in_secs.saturating_mul(1_000));
    config::update_zylara_session(app, |session| {
        session.access_token = Some(access_token.to_string());
        session.refresh_token = Some(refresh_token.to_string());
        session.access_expires_at = Some(expires_at);
        Ok(())
    })
    .map_err(|error| format!("{error:#}"))
}

fn persist_token_response(app: &AppHandle, body: &Value) -> Result<(String, i64), String> {
    let access = body
        .get("access_token")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|token| !token.is_empty())
        .ok_or_else(|| "Resposta de login sem access_token.".to_string())?;
    let refresh = body
        .get("refresh_token")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|token| !token.is_empty())
        .ok_or_else(|| "Resposta de login sem refresh_token.".to_string())?;
    let expires_in = body
        .get("expires_in")
        .and_then(Value::as_i64)
        .filter(|value| *value > 0)
        .unwrap_or(900);
    save_tokens(app, access, refresh, expires_in)?;
    let expires_at = now_ms().saturating_add(expires_in.saturating_mul(1_000));
    Ok((access.to_string(), expires_at))
}

fn cancel_other_login(state: &ZylaraState, message: &str) {
    if let Some(pending) = state.pending.lock().take() {
        pending.cancel.cancel();
        *pending.result.lock() = Some(Err(message.to_string()));
        pending.notify.notify_waiters();
    }
}

/// Exchanges a refresh token (single-flight) and persists the rotated pair.
/// `force = false` returns the cached access token when another caller already
/// refreshed it while this call waited for the lock.
async fn refresh_access_token(
    app: &AppHandle,
    state: &AppState,
    force: bool,
) -> Result<String, String> {
    let _guard = state.zylara.refresh_lock.lock().await;
    let session = config::zylara_session(app);
    if !force && session.has_refresh_token() && !session.is_expired(now_ms()) {
        if let Some(access) = session
            .access_token
            .as_deref()
            .map(str::trim)
            .filter(|token| !token.is_empty())
        {
            return Ok(access.to_string());
        }
    }
    let Some(refresh_token) = session
        .refresh_token
        .as_deref()
        .map(str::trim)
        .filter(|token| !token.is_empty())
        .map(str::to_string)
    else {
        return Err(crate::i18n::t("zylara.client.notSignedIn"));
    };
    let http = zylara_http_client();
    let response = http
        .post(&format!("{}/oauth/token", api_base()))
        .form(&[
            ("grant_type", "refresh_token"),
            ("refresh_token", refresh_token.as_str()),
            ("client_id", CLIENT_ID),
        ])
        .timeout(Duration::from_secs(REQUEST_TIMEOUT_SECS))
        .send()
        .await
        .map_err(|error| {
            crate::i18n::t_args(
                "zylara.client.refreshNetwork",
                &[("error", &error.to_string())],
            )
        })?;
    let status = response.status().as_u16();
    let text = response.text().await.unwrap_or_default();
    if !(200..300).contains(&status) {
        if status == 400 || status == 401 {
            // invalid_grant / reuse detected: the refresh token is dead.
            let _ = config::clear_zylara_session(app);
            return Err(crate::i18n::t("zylara.client.sessionExpired"));
        }
        return Err(parse_api_error_body(status, &text));
    }
    let body: Value = serde_json::from_str(&text)
        .map_err(|_| crate::i18n::t("zylara.client.refreshInvalid"))?;
    let (access, _) = persist_token_response(app, &body)?;
    Ok(access)
}

async fn ensure_access_token(app: &AppHandle, state: &AppState) -> Result<String, String> {
    let session = config::zylara_session(app);
    if session.has_refresh_token() && !session.is_expired(now_ms()) {
        if let Some(access) = session
            .access_token
            .as_deref()
            .map(str::trim)
            .filter(|token| !token.is_empty())
        {
            return Ok(access.to_string());
        }
    }
    refresh_access_token(app, state, false).await
}

async fn send_with_token(
    _state: &AppState,
    method: reqwest::Method,
    url: &str,
    access_token: &str,
    body: Option<&Value>,
) -> Result<reqwest::Response, String> {
    let mut request = zylara_http_client()
        .request(method, url)
        .bearer_auth(access_token)
        .header("accept", "application/json")
        .timeout(Duration::from_secs(REQUEST_TIMEOUT_SECS));
    if let Some(body) = body {
        request = request.json(body);
    }
    request
        .send()
        .await
        .map_err(|error| {
            crate::i18n::t_args(
                "zylara.client.network",
                &[("error", &error.to_string())],
            )
        })
}

/// Authenticated JSON request with one forced refresh on 401.
async fn api_request(
    app: &AppHandle,
    state: &AppState,
    method: reqwest::Method,
    path: &str,
    query: &[(&str, String)],
    body: Option<Value>,
) -> Result<Value, String> {
    let url = api_url(path, query);
    let access = ensure_access_token(app, state).await?;
    let response = send_with_token(state, method.clone(), &url, &access, body.as_ref()).await?;
    let response = if response.status().as_u16() == 401 {
        let refreshed = refresh_access_token(app, state, true).await?;
        let retry = send_with_token(state, method, &url, &refreshed, body.as_ref()).await?;
        if retry.status().as_u16() == 401 {
            let _ = config::clear_zylara_session(app);
            return Err(crate::i18n::t("zylara.client.sessionExpired"));
        }
        retry
    } else {
        response
    };
    let status = response.status().as_u16();
    let text = response.text().await.unwrap_or_default();
    if !(200..300).contains(&status) {
        return Err(parse_api_error_body(status, &text));
    }
    if text.trim().is_empty() {
        return Ok(Value::Null);
    }
    serde_json::from_str(&text).map_err(|error| {
        crate::i18n::t_args(
            "zylara.client.invalidResponse",
            &[("error", &error.to_string())],
        )
    })
}

async fn fetch_profile_with_access(
    http: &reqwest::Client,
    access_token: &str,
) -> Result<(String, String), String> {
    let response = http
        .get(&format!("{}/v1/account/me", api_base()))
        .bearer_auth(access_token)
        .timeout(Duration::from_secs(15))
        .send()
        .await
        .map_err(|error| format!("perfil: {error}"))?;
    if !response.status().is_success() {
        return Err(format!("perfil HTTP {}", response.status().as_u16()));
    }
    let value: Value = response.json().await.map_err(|error| {
        crate::i18n::t_args(
            "zylara.client.profileInvalid",
            &[("error", &error.to_string())],
        )
    })?;
    let email = value
        .get("email")
        .and_then(Value::as_str)
        .unwrap_or_default()
        .to_string();
    let name = value
        .get("name")
        .and_then(Value::as_str)
        .unwrap_or_default()
        .to_string();
    Ok((email, name))
}

async fn complete_login(
    app: &AppHandle,
    http: &reqwest::Client,
    listener: tokio::net::TcpListener,
    cancel: CancellationToken,
    expected_state: String,
    code_verifier: String,
    redirect_uri: String,
) -> Result<(), String> {
    let params = loopback::serve_once(listener, cancel)
        .await
        .map_err(|error| format!("{error:#}"))?;
    if params.state.as_deref() != Some(expected_state.as_str()) {
        return Err(crate::i18n::t("zylara.client.stateMismatch"));
    }
    if let Some(error) = params.error.as_deref() {
        let description = params
            .error_description
            .as_deref()
            .map(str::trim)
            .filter(|value| !value.is_empty())
            .unwrap_or("Login cancelado ou negado.");
        return Err(crate::i18n::t_args(
            "zylara.client.loginFailed",
            &[("error", error), ("description", description)],
        ));
    }
    let code = params
        .code
        .as_deref()
        .map(str::trim)
        .filter(|code| !code.is_empty())
        .ok_or_else(|| crate::i18n::t("zylara.client.missingCode"))?;
    let response = http
        .post(&format!("{}/oauth/token", api_base()))
        .form(&[
            ("grant_type", "authorization_code"),
            ("code", code),
            ("redirect_uri", redirect_uri.as_str()),
            ("client_id", CLIENT_ID),
            ("code_verifier", code_verifier.as_str()),
        ])
        .timeout(Duration::from_secs(REQUEST_TIMEOUT_SECS))
        .send()
        .await
        .map_err(|error| {
            crate::i18n::t_args(
                "zylara.client.loginNetwork",
                &[("error", &error.to_string())],
            )
        })?;
    let status = response.status().as_u16();
    let text = response.text().await.unwrap_or_default();
    if !(200..300).contains(&status) {
        return Err(parse_api_error_body(status, &text));
    }
    let body: Value = serde_json::from_str(&text).map_err(|error| {
        crate::i18n::t_args(
            "zylara.client.tokenInvalid",
            &[("error", &error.to_string())],
        )
    })?;
    let (access, _) = persist_token_response(app, &body)?;
    if let Ok((email, name)) = fetch_profile_with_access(http, &access).await {
        let _ = config::update_zylara_session(app, |session| {
            session.account_email = Some(email);
            session.account_name = Some(name);
            Ok(())
        });
    }
    Ok(())
}

/// Starts the loopback OAuth login. The authorization page runs in the system
/// browser; the browser session there handles Google or e-mail/password and
/// returns a one-time code to `http://127.0.0.1:<port>/auth/callback`.
pub async fn login_start(
    app: &AppHandle,
    state: &AppState,
) -> Result<ZylaraLoginChallenge, String> {
    cancel_other_login(&state.zylara, &crate::i18n::t("zylara.client.loginSuperseded"));
    let (listener, port) = loopback::bind("127.0.0.1")
        .await
        .map_err(|error| format!("{error:#}"))?;
    let pkce = pkce::generate_pkce().map_err(|error| format!("{error:#}"))?;
    let oauth_state =
        pkce::generate_state().map_err(|error| format!("{error:#}"))?;
    let redirect_uri = format!("http://127.0.0.1:{port}/auth/callback");
    // OAuth authorize/consent lives on the API origin (it owns the browser
    // session cookie and CSRF state); `web_base()` is only the site console.
    let mut url = url::Url::parse(&format!("{}/oauth/authorize", api_base())).map_err(|error| {
        crate::i18n::t_args(
            "zylara.client.invalidUrl",
            &[("error", &error.to_string())],
        )
    })?;
    {
        let mut pairs = url.query_pairs_mut();
        pairs.append_pair("client_id", CLIENT_ID);
        pairs.append_pair("redirect_uri", &redirect_uri);
        pairs.append_pair("response_type", "code");
        pairs.append_pair("scope", SCOPES);
        pairs.append_pair("state", &oauth_state);
        pairs.append_pair("code_challenge", &pkce.challenge);
        pairs.append_pair("code_challenge_method", "S256");
    }
    let auth_url = url.to_string();

    let attempt_id = uuid::Uuid::new_v4().to_string();
    let cancel = CancellationToken::new();
    let notify = std::sync::Arc::new(tokio::sync::Notify::new());
    let result: std::sync::Arc<parking_lot::Mutex<Option<Result<(), String>>>> =
        std::sync::Arc::new(parking_lot::Mutex::new(None));
    let expires_at = now_ms() + LOGIN_TTL_MS;
    *state.zylara.pending.lock() = Some(PendingZylaraLogin {
        attempt_id: attempt_id.clone(),
        expires_at,
        cancel: cancel.clone(),
        notify: notify.clone(),
        result: result.clone(),
    });

    let task_app = app.clone();
    let task_http = zylara_http_client();
    let task_state = oauth_state;
    let task_verifier = pkce.verifier;
    let task_redirect = redirect_uri;
    tauri::async_runtime::spawn(async move {
        let outcome = complete_login(
            &task_app,
            &task_http,
            listener,
            cancel,
            task_state,
            task_verifier,
            task_redirect,
        )
        .await;
        *result.lock() = Some(outcome);
        notify.notify_waiters();
    });

    let opened = app.opener().open_url(auth_url.as_str(), None::<&str>);
    let (browser_opened, browser_error) = match opened {
        Ok(()) => (true, None),
        Err(error) => (
            false,
            Some(truncate(
                &crate::i18n::t_args(
                    "zylara.client.browserOpenFailed",
                    &[("error", &error.to_string())],
                ),
                300,
            )),
        ),
    };
    Ok(ZylaraLoginChallenge {
        attempt_id,
        auth_url,
        expires_at,
        browser_opened,
        browser_error,
    })
}

/// Resolves when the loopback login finishes (bounded by the attempt TTL).
pub async fn login_wait(
    app: &AppHandle,
    state: &AppState,
    attempt_id: &str,
) -> Result<ZylaraAuthStatus, String> {
    let (result, notify, expires_at, cancel) = {
        let pending = state.zylara.pending.lock();
        let Some(pending) = pending.as_ref() else {
            return Err(crate::i18n::t("zylara.client.noLogin"));
        };
        if pending.attempt_id != attempt_id {
            return Err(crate::i18n::t("zylara.client.unknownAttempt"));
        }
        (
            pending.result.clone(),
            pending.notify.clone(),
            pending.expires_at,
            pending.cancel.clone(),
        )
    };
    loop {
        if let Some(outcome) = result.lock().take() {
            return match outcome {
                Ok(()) => Ok(auth_status(app)),
                Err(message) => Err(message),
            };
        }
        if cancel.is_cancelled() {
            return Err(crate::i18n::t("zylara.client.cancelled"));
        }
        if now_ms() > expires_at {
            cancel.cancel();
            return Err(crate::i18n::t("zylara.client.loginTimeout"));
        }
        tokio::select! {
            _ = notify.notified() => {}
            _ = tokio::time::sleep(Duration::from_millis(150)) => {}
        }
    }
}

/// Cancels a pending ZylaraAI login attempt.
pub fn login_cancel(state: &AppState, attempt_id: &str) -> Result<(), String> {
    let mut pending = state.zylara.pending.lock();
    let Some(current) = pending.as_ref() else {
        return Ok(());
    };
    if current.attempt_id != attempt_id {
        return Ok(());
    }
    if let Some(current) = pending.take() {
        current.cancel.cancel();
        *current.result.lock() = Some(Err(crate::i18n::t("zylara.client.cancelled")));
        current.notify.notify_waiters();
    }
    Ok(())
}

/// Renderer-facing account status. Never includes tokens or the API key.
pub fn auth_status(app: &AppHandle) -> ZylaraAuthStatus {
    let session = config::zylara_session(app);
    let web = web_base();
    let (billing_url, api_keys_url) = web_links_for(&web);
    let signed_in = session.has_refresh_token();
    let account = if signed_in {
        let email = session.account_email.clone().unwrap_or_default();
        let name = session.account_name.clone().unwrap_or_default();
        if email.is_empty() && name.is_empty() {
            None
        } else {
            Some(ZylaraAccountSummary { email, name })
        }
    } else {
        None
    };
    ZylaraAuthStatus {
        state: if signed_in { "signed-in" } else { "signed-out" }.to_string(),
        account,
        access_expires_at: if signed_in {
            session.access_expires_at
        } else {
            None
        },
        has_refresh_token: signed_in,
        api_key_configured: config::key_status(app, "zylara-ai").has_key,
        web_base_url: web,
        api_base_url: api_base(),
        billing_url,
        api_keys_url,
    }
}

/// Revokes the refresh token best-effort and clears the local session. The
/// locally saved inference API key is intentionally kept (it can be removed in
/// Settings → Providers or revoked in the console).
pub async fn sign_out(app: &AppHandle, state: &AppState) -> Result<ZylaraAuthStatus, String> {
    cancel_other_login(&state.zylara, &crate::i18n::t("zylara.client.cancelled"));
    let session = config::zylara_session(app);
    if let Some(refresh_token) = session
        .refresh_token
        .as_deref()
        .map(str::trim)
        .filter(|token| !token.is_empty())
    {
        let _ = zylara_http_client()
            .post(&format!("{}/oauth/revoke", api_base()))
            .form(&[("token", refresh_token)])
            .timeout(Duration::from_secs(8))
            .send()
            .await;
    }
    config::clear_zylara_session(app).map_err(|error| format!("{error:#}"))?;
    Ok(auth_status(app))
}

pub async fn overview(app: &AppHandle, state: &AppState) -> Result<Value, String> {
    api_request(app, state, reqwest::Method::GET, "/v1/account/overview", &[], None).await
}

pub async fn set_quota(
    app: &AppHandle,
    state: &AppState,
    monthly_limit_micro_credits: Option<i64>,
    low_balance_threshold_micro_credits: Option<i64>,
) -> Result<Value, String> {
    api_request(
        app,
        state,
        reqwest::Method::PATCH,
        "/v1/account/quota",
        &[],
        Some(serde_json::json!({
            "monthlyLimitMicroCredits": monthly_limit_micro_credits,
            "lowBalanceThresholdMicroCredits": low_balance_threshold_micro_credits,
        })),
    )
    .await
}

pub async fn ledger(
    app: &AppHandle,
    state: &AppState,
    before_id: Option<i64>,
    limit: Option<i64>,
) -> Result<Value, String> {
    let mut query: Vec<(&str, String)> = Vec::new();
    if let Some(before_id) = before_id {
        query.push(("beforeId", before_id.to_string()));
    }
    if let Some(limit) = limit {
        query.push(("limit", limit.to_string()));
    }
    api_request(
        app,
        state,
        reqwest::Method::GET,
        "/v1/account/credits/ledger",
        &query,
        None,
    )
    .await
}

fn usage_filter_pairs(params: &ZylaraUsageParams) -> Vec<(&'static str, String)> {
    let mut query: Vec<(&'static str, String)> = Vec::new();
    for (key, value) in [
        ("from", params.from.as_deref()),
        ("to", params.to.as_deref()),
        ("model", params.model.as_deref()),
        ("provider", params.provider.as_deref()),
        ("status", params.status.as_deref()),
        ("cursor", params.cursor.as_deref()),
    ] {
        if let Some(value) = value.map(str::trim).filter(|value| !value.is_empty()) {
            query.push((key, value.to_string()));
        }
    }
    if let Some(limit) = params.limit {
        query.push(("limit", limit.clamp(1, 100).to_string()));
    }
    query
}

pub async fn usage(
    app: &AppHandle,
    state: &AppState,
    params: ZylaraUsageParams,
) -> Result<Value, String> {
    let query = usage_filter_pairs(&params);
    api_request(
        app,
        state,
        reqwest::Method::GET,
        "/v1/account/usage",
        &query,
        None,
    )
    .await
}

pub async fn usage_summary(
    app: &AppHandle,
    state: &AppState,
    params: ZylaraUsageParams,
) -> Result<Value, String> {
    let mut query: Vec<(&str, String)> = usage_filter_pairs(&params)
        .into_iter()
        .filter(|(key, _)| *key != "limit" && *key != "cursor")
        .collect();
    if let Some(group_by) = params
        .group_by
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
    {
        query.push(("groupBy", group_by.to_string()));
    }
    api_request(
        app,
        state,
        reqwest::Method::GET,
        "/v1/account/usage/summary",
        &query,
        None,
    )
    .await
}

pub async fn api_keys_list(app: &AppHandle, state: &AppState) -> Result<Value, String> {
    api_request(app, state, reqwest::Method::GET, "/v1/account/api-keys", &[], None).await
}

/// Creates, validates and persists the Zylara API key in `secrets.json`. The
/// one-time `secret` field returned by the API is stripped before the payload
/// reaches the renderer.
pub async fn api_keys_create(
    app: &AppHandle,
    state: &AppState,
    name: &str,
) -> Result<Value, String> {
    let name = name.trim();
    let payload = if name.is_empty() {
        "Zylara Desktop".to_string()
    } else {
        name.to_string()
    };
    let mut response = api_request(
        app,
        state,
        reqwest::Method::POST,
        "/v1/account/api-keys",
        &[],
        Some(serde_json::json!({ "name": payload })),
    )
    .await?;
    let secret = response
        .get("secret")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|secret| !secret.is_empty())
        .map(str::to_string)
        .ok_or_else(|| crate::i18n::t("zylara.client.missingKey"))?;
    config::set_api_key(app, "zylara-ai", Some(&secret)).map_err(|error| format!("{error:#}"))?;
    if let Some(object) = response.as_object_mut() {
        object.remove("secret");
        object.insert("saved".to_string(), Value::Bool(true));
    }
    Ok(response)
}

pub async fn api_keys_revoke(
    app: &AppHandle,
    state: &AppState,
    key_id: &str,
) -> Result<Value, String> {
    let key_id = key_id.trim();
    if key_id.is_empty() || !key_id.chars().all(|ch| ch.is_ascii_hexdigit() || ch == '-') {
        return Err(crate::i18n::t("zylara.client.invalidKeyId"));
    }
    api_request(
        app,
        state,
        reqwest::Method::DELETE,
        &format!("/v1/account/api-keys/{key_id}"),
        &[],
        None,
    )
    .await
}

pub async fn billing_catalog(app: &AppHandle, state: &AppState) -> Result<Value, String> {
    api_request(app, state, reqwest::Method::GET, "/v1/billing/catalog", &[], None).await
}

/// Creates a Stripe Billing Portal session. The returned payload contains the
/// hosted portal URL to be opened in the system browser.
pub async fn billing_portal(app: &AppHandle, state: &AppState) -> Result<Value, String> {
    let payload = api_request(
        app,
        state,
        reqwest::Method::POST,
        "/v1/billing/portal-sessions",
        &[],
        Some(serde_json::json!({})),
    )
    .await?;
    validate_hosted_billing_url(payload)
}

/// Creates a Stripe Checkout Session for one-time credit pack or a monthly
/// credit plan. The returned payload contains the hosted Checkout URL to be
/// opened in the system browser.
pub async fn create_checkout(
    app: &AppHandle,
    state: &AppState,
    pack_id: Option<&str>,
    plan_id: Option<&str>,
) -> Result<Value, String> {
    let pack_id = pack_id.map(str::trim).filter(|value| !value.is_empty());
    let plan_id = plan_id.map(str::trim).filter(|value| !value.is_empty());
    let body = match (pack_id, plan_id) {
        (Some(pack_id), None) => serde_json::json!({ "packId": pack_id }),
        (None, Some(plan_id)) => serde_json::json!({ "planId": plan_id }),
        _ => return Err(crate::i18n::t("zylara.client.selectPack")),
    };
    let payload = api_request(
        app,
        state,
        reqwest::Method::POST,
        "/v1/billing/checkout-sessions",
        &[],
        Some(body),
    )
    .await?;
    validate_hosted_billing_url(payload)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_api_error_messages() {
        assert_eq!(
            parse_api_error_body(402, r#"{"error":{"code":"insufficient_credits","message":"Sem créditos"}}"#),
            "Sem créditos"
        );
        assert_eq!(
            parse_api_error_body(400, r#"{"error_description":"state inválido"}"#),
            "state inválido"
        );
        assert_eq!(
            parse_api_error_body(502, ""),
            crate::i18n::t_args("zylara.client.httpStatus", &[("status", "502")])
        );
        assert_eq!(
            parse_api_error_body(401, ""),
            crate::i18n::t("zylara.client.sessionExpiredShort")
        );
    }

    #[test]
    fn builds_urls_with_optional_query() {
        let url = api_url("/v1/account/usage", &[("model", "gpt-test".to_string()), ("limit", "10".to_string())]);
        assert!(url.starts_with("http"));
        assert!(url.contains("/v1/account/usage?"));
        assert!(url.contains("model=gpt-test"));
        assert!(url.contains("limit=10"));
    }

    #[test]
    fn pq_tls_provider_includes_x25519_mlkem768() {
        let groups = rustls::crypto::aws_lc_rs::DEFAULT_KX_GROUPS;
        assert!(groups
            .iter()
            .any(|group| group.name() == rustls::NamedGroup::X25519MLKEM768));
        let _ = zylara_tls_config();
        let _ = zylara_http_client();
    }

    #[test]
    fn hosted_billing_urls_must_be_https_stripe_hosts() {
        for url in [
            "https://checkout.stripe.com/c/pay/cs_1",
            "https://billing.stripe.com/p/session/1",
        ] {
            assert!(validate_hosted_billing_url(serde_json::json!({ "url": url })).is_ok());
        }
        for url in [
            "http://checkout.stripe.com/c/pay/cs_1",
            "https://evil.test/c/pay/cs_1",
            "https://checkout.stripe.com.evil.test/c/pay/cs_1",
            "javascript:alert(1)",
            "https://user:pass@checkout.stripe.com/c/pay/cs_1",
        ] {
            assert!(
                validate_hosted_billing_url(serde_json::json!({ "url": url })).is_err(),
                "{url}"
            );
        }
        assert!(validate_hosted_billing_url(serde_json::json!({})).is_err());
    }
}
