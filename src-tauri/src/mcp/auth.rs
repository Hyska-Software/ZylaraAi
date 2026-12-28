//! OAuth 2.1 for remote MCP servers (Streamable HTTP).
//!
//! Implements the MCP authorization subset needed for hosted servers:
//! Protected Resource Metadata (RFC 9728), Authorization Server metadata
//! (RFC 8414 / OIDC discovery), optional pre-registered client or Dynamic
//! Client Registration (RFC 7591, native app), PKCE S256, loopback redirect,
//! RFC 8707 `resource`, RFC 9207 `iss` validation and refresh tokens.
//!
//! Tokens/header secrets live only in `secrets.json` via `config` helpers and
//! never cross the IPC boundary.

use std::collections::HashMap;
use std::sync::Arc;
use std::time::Duration;

use base64::engine::general_purpose::STANDARD as BASE64;
use base64::Engine;
use parking_lot::Mutex;
use serde_json::{json, Value};
use tokio_util::sync::CancellationToken;
use url::Url;

use crate::config::{self, McpOAuthCredential};
use crate::oauth::{loopback, pkce};

use super::protocol::{self, MODERN_PROTOCOL_VERSION};
use super::McpServerConfig;

const LOGIN_TTL: Duration = Duration::from_secs(10 * 60);
const LOGIN_TTL_MS: i64 = 10 * 60 * 1000;
const HTTP_TIMEOUT: Duration = Duration::from_secs(30);
const MAX_JSON_BYTES: usize = 512 * 1024;
const CALLBACK_PATH: &str = "/callback";

pub(crate) struct OAuthStart {
    pub attempt_id: String,
    pub auth_url: String,
    pub expires_at: i64,
}

#[derive(Debug, Clone, Default)]
struct WwwAuthenticateChallenge {
    resource_metadata: Option<String>,
    scope: Option<String>,
    error: Option<String>,
    error_description: Option<String>,
}

#[derive(Debug, Clone)]
struct ProtectedResourceMetadata {
    resource: Option<String>,
    authorization_servers: Vec<String>,
    scopes_supported: Vec<String>,
}

#[derive(Debug, Clone)]
struct AuthorizationServerMetadata {
    issuer: String,
    authorization_endpoint: String,
    token_endpoint: String,
    registration_endpoint: Option<String>,
    scopes_supported: Vec<String>,
    code_challenge_methods_supported: Option<Vec<String>>,
    authorization_response_iss_parameter_supported: bool,
    token_endpoint_auth_methods_supported: Vec<String>,
}

#[derive(Debug, Clone)]
struct OAuthClientInfo {
    client_id: String,
    client_secret: Option<String>,
    token_endpoint_auth_method: String,
}

struct LoginPlan {
    server_name: String,
    resource: String,
    issuer: String,
    redirect_uri: String,
    token_endpoint: String,
    client: OAuthClientInfo,
    pkce: pkce::PkceCodes,
    oauth_state: String,
    scopes: Vec<String>,
    issuer_required_in_response: bool,
}

struct PendingLogin {
    attempt_id: String,
    server_name: String,
    expires_at: i64,
    cancel: CancellationToken,
    notify: Arc<tokio::sync::Notify>,
    result: Arc<Mutex<Option<Result<McpOAuthCredential, String>>>>,
}

/// Per-manager OAuth state: pending logins and single-flight refresh locks.
pub(crate) struct McpOAuthManager {
    http: reqwest::Client,
    data_dir: std::path::PathBuf,
    pending: Mutex<HashMap<String, PendingLogin>>,
    server_attempts: Mutex<HashMap<String, String>>,
    refresh_locks: Mutex<HashMap<String, Arc<tokio::sync::Mutex<()>>>>,
}

impl McpOAuthManager {
    pub(crate) fn new(http: reqwest::Client, data_dir: std::path::PathBuf) -> Self {
        Self {
            http,
            data_dir,
            pending: Mutex::new(HashMap::new()),
            server_attempts: Mutex::new(HashMap::new()),
            refresh_locks: Mutex::new(HashMap::new()),
        }
    }

    fn refresh_lock(&self, server: &str) -> Arc<tokio::sync::Mutex<()>> {
        let mut locks = self.refresh_locks.lock();
        locks
            .entry(server.to_string())
            .or_insert_with(|| Arc::new(tokio::sync::Mutex::new(())))
            .clone()
    }

    /// Initiates OAuth discovery + browser authorization. The caller opens
    /// `auth_url` in the system browser and then calls [`Self::wait`].
    pub(crate) async fn start(&self, server: &McpServerConfig) -> Result<OAuthStart, String> {
        let url = server
            .url
            .as_deref()
            .ok_or_else(|| "MCP_OAUTH_INVALID: server has no URL".to_string())?;
        let resource = normalize_resource(url)?;
        let challenge = self.probe_challenge(url).await;
        let prm = self.discover_protected_resource(&resource, challenge.as_ref()).await?;
        let resource = prm
            .resource
            .as_deref()
            .map(normalize_resource)
            .transpose()?
            .unwrap_or(resource);
        let issuer = prm
            .authorization_servers
            .first()
            .cloned()
            .ok_or_else(|| "MCP_OAUTH_DISCOVERY: protected resource metadata has no authorization_servers".to_string())?;
        let as_meta = self.discover_authorization_server(&issuer).await?;
        let (listener, port) = loopback::bind("127.0.0.1")
            .await
            .map_err(|error| format!("MCP_OAUTH_LOOPBACK: {error:#}"))?;
        let redirect_uri = format!("http://127.0.0.1:{port}{CALLBACK_PATH}");
        let client = self
            .resolve_client(server, &as_meta, &redirect_uri)
            .await?;
        let pkce = pkce::generate_pkce().map_err(|error| format!("MCP_OAUTH: {error:#}"))?;
        let oauth_state = pkce::generate_state().map_err(|error| format!("MCP_OAUTH: {error:#}"))?;
        let mut scopes: Vec<String> = challenge
            .as_ref()
            .and_then(|value| value.scope.as_deref())
            .map(|scope| {
                scope
                    .split_whitespace()
                    .map(str::to_string)
                    .collect::<Vec<_>>()
            })
            .unwrap_or_else(|| prm.scopes_supported.clone());
        if as_meta
            .scopes_supported
            .iter()
            .any(|scope| scope == "offline_access")
            && !scopes.iter().any(|scope| scope == "offline_access")
        {
            scopes.push("offline_access".to_string());
        }
        let auth_url = build_authorize_url(
            &as_meta,
            &client.client_id,
            &redirect_uri,
            &pkce.challenge,
            &oauth_state,
            &resource,
            &scopes,
        )?;
        let attempt_id = uuid::Uuid::new_v4().to_string();
        let expires_at = crate::domain::now_ms() + LOGIN_TTL_MS;
        let cancel = CancellationToken::new();
        let notify = Arc::new(tokio::sync::Notify::new());
        let result: Arc<Mutex<Option<Result<McpOAuthCredential, String>>>> =
            Arc::new(Mutex::new(None));

        self.cancel_pending_for_server(&server.name);
        {
            let mut pending = self.pending.lock();
            pending.insert(
                attempt_id.clone(),
                PendingLogin {
                    attempt_id: attempt_id.clone(),
                    server_name: server.name.clone(),
                    expires_at,
                    cancel: cancel.clone(),
                    notify: notify.clone(),
                    result: result.clone(),
                },
            );
        }
        self.server_attempts
            .lock()
            .insert(server.name.clone(), attempt_id.clone());

        let plan = LoginPlan {
            server_name: server.name.clone(),
            resource,
            issuer: as_meta.issuer.clone(),
            redirect_uri,
            token_endpoint: as_meta.token_endpoint.clone(),
            client,
            pkce,
            oauth_state,
            scopes,
            issuer_required_in_response: as_meta.authorization_response_iss_parameter_supported,
        };
        let http = self.http.clone();
        let data_dir = self.data_dir.clone();
        let task_cancel = cancel.clone();
        let task_result = result.clone();
        let task_notify = notify.clone();
        tauri::async_runtime::spawn(async move {
            let outcome = run_login_task(http, data_dir, plan, listener, task_cancel).await;
            *task_result.lock() = Some(outcome);
            task_notify.notify_waiters();
        });

        Ok(OAuthStart {
            attempt_id,
            auth_url,
            expires_at,
        })
    }

    pub(crate) async fn wait(
        &self,
        attempt_id: &str,
    ) -> Result<(String, McpOAuthCredential), String> {
        let (result, notify, expires_at, cancel, server_name) = {
            let pending = self.pending.lock();
            let Some(entry) = pending.get(attempt_id) else {
                return Err("MCP_OAUTH_UNKNOWN_ATTEMPT: login is no longer pending".to_string());
            };
            (
                entry.result.clone(),
                entry.notify.clone(),
                entry.expires_at,
                entry.cancel.clone(),
                entry.server_name.clone(),
            )
        };
        let outcome = loop {
            if let Some(outcome) = result.lock().take() {
                break outcome;
            }
            if cancel.is_cancelled() {
                break Err("MCP_OAUTH_CANCELLED: login was cancelled".to_string());
            }
            if crate::domain::now_ms() > expires_at {
                cancel.cancel();
                break Err("MCP_OAUTH_TIMEOUT: login timed out".to_string());
            }
            tokio::select! {
                _ = notify.notified() => {}
                _ = tokio::time::sleep(Duration::from_millis(150)) => {}
            }
        };
        {
            let mut pending = self.pending.lock();
            pending.remove(attempt_id);
            let mut by_server = self.server_attempts.lock();
            if by_server.get(&server_name).map(String::as_str) == Some(attempt_id) {
                by_server.remove(&server_name);
            }
        }
        outcome.map(|credential| (server_name, credential))
    }

    pub(crate) fn cancel(&self, attempt_id: &str) -> Result<(), String> {
        let entry = {
            let mut pending = self.pending.lock();
            pending.remove(attempt_id)
        };
        let Some(entry) = entry else {
            return Ok(());
        };
        entry.cancel.cancel();
        *entry.result.lock() = Some(Err("MCP_OAUTH_CANCELLED: login was cancelled".to_string()));
        entry.notify.notify_waiters();
        let mut by_server = self.server_attempts.lock();
        if by_server.get(&entry.server_name).map(String::as_str) == Some(attempt_id) {
            by_server.remove(&entry.server_name);
        }
        Ok(())
    }

    pub(crate) fn cancel_pending_for_server(&self, server_name: &str) {
        let attempt = self
            .server_attempts
            .lock()
            .get(server_name)
            .cloned();
        if let Some(attempt_id) = attempt {
            let _ = self.cancel(&attempt_id);
        }
    }

    /// Clears tokens while keeping the DCR/pre-registered client registration
    /// so the next sign-in can reuse it.
    pub(crate) fn sign_out(&self, server_name: &str) -> Result<(), String> {
        self.cancel_pending_for_server(server_name);
        let now = crate::domain::now_ms();
        config::update_mcp_secrets_at(&self.data_dir, |secrets| {
            if let Some(credentials) = secrets.oauth.get_mut(server_name) {
                for credential in credentials.values_mut() {
                    credential.access_token.clear();
                    credential.refresh_token = None;
                    credential.expires_at = None;
                    credential.saved_at = now;
                }
            }
            Ok(())
        })
        .map_err(|error| format!("MCP_OAUTH_SIGN_OUT: {error:#}"))
    }

    /// Returns a valid bearer token for the server, refreshing it if needed.
    /// `None` means no usable credential exists (caller should surface auth).
    pub(crate) async fn bearer_token(&self, server_name: &str) -> Option<String> {
        let secrets = config::mcp_secrets_at(&self.data_dir);
        let credential = secrets.active_oauth(server_name)?.clone();
        if credential.access_token.trim().is_empty() {
            return None;
        }
        if !credential.access_token_expired(crate::domain::now_ms()) {
            return Some(credential.access_token);
        }
        match self.force_refresh(server_name).await {
            Ok(token) => token,
            Err(error) => {
                eprintln!("MCP `{server_name}` OAuth refresh failed: {error}");
                None
            }
        }
    }

    /// Forces a token refresh (used after a 401 too). Single-flight per server.
    pub(crate) async fn force_refresh(&self, server_name: &str) -> Result<Option<String>, String> {
        let lock = self.refresh_lock(server_name);
        let _guard = lock.lock().await;
        let secrets = config::mcp_secrets_at(&self.data_dir);
        let Some(credential) = secrets.active_oauth(server_name).cloned() else {
            return Ok(None);
        };
        if credential.access_token.trim().is_empty() {
            return Ok(None);
        }
        if !credential.access_token_expired(crate::domain::now_ms()) {
            return Ok(Some(credential.access_token.clone()));
        }
        let Some(refresh_token) = credential
            .refresh_token
            .as_deref()
            .map(str::trim)
            .filter(|value| !value.is_empty())
            .map(str::to_string)
        else {
            return Ok(None);
        };
        let client = OAuthClientInfo {
            client_id: credential.client_id.clone(),
            client_secret: credential.client_secret.clone(),
            token_endpoint_auth_method: credential
                .token_endpoint_auth_method
                .clone()
                .unwrap_or_else(|| "none".to_string()),
        };
        let mut form = vec![
            ("grant_type".to_string(), "refresh_token".to_string()),
            ("refresh_token".to_string(), refresh_token),
            ("client_id".to_string(), client.client_id.clone()),
        ];
        if !credential.resource.is_empty() {
            form.push(("resource".to_string(), credential.resource.clone()));
        }
        let token = post_form_with_client_auth(
            &self.http,
            &credential.token_endpoint,
            &form,
            &client,
        )
        .await?;
        let access_token = token
            .get("access_token")
            .and_then(Value::as_str)
            .map(str::to_string)
            .ok_or_else(|| "MCP_OAUTH_TOKEN: token endpoint returned no access_token".to_string())?;
        let refresh_token = token
            .get("refresh_token")
            .and_then(Value::as_str)
            .map(str::to_string)
            .or_else(|| credential.refresh_token.clone());
        let expires_at = token
            .get("expires_in")
            .and_then(Value::as_u64)
            .map(|seconds| crate::domain::now_ms() + i64::try_from(seconds.saturating_mul(1000)).unwrap_or(i64::MAX));
        let scopes = token
            .get("scope")
            .and_then(Value::as_str)
            .map(|scope| {
                scope
                    .split_whitespace()
                    .map(str::to_string)
                    .collect::<Vec<_>>()
            })
            .filter(|list| !list.is_empty())
            .unwrap_or_else(|| credential.scopes.clone());
        let updated = McpOAuthCredential {
            access_token: access_token.clone(),
            refresh_token,
            expires_at,
            scopes,
            saved_at: crate::domain::now_ms(),
            ..credential.clone()
        };
        config::update_mcp_secrets_at(&self.data_dir, |secrets| {
            let entry = secrets.oauth.entry(server_name.to_string()).or_default();
            entry.insert(credential.issuer.clone(), updated.clone());
            Ok(())
        })
        .map_err(|error| format!("MCP_OAUTH_STORE: {error:#}"))?;
        Ok(Some(access_token))
    }

    /// Short auth state for status/UI (`none` handled by the manager when
    /// there are static headers; this reports OAuth credential presence).
    pub(crate) fn oauth_state(&self, server_name: &str) -> &'static str {
        let secrets = config::mcp_secrets_at(&self.data_dir);
        match secrets.active_oauth(server_name) {
            Some(credential)
                if !credential.access_token.trim().is_empty()
                    || credential
                        .refresh_token
                        .as_deref()
                        .map(str::trim)
                        .is_some_and(|token| !token.is_empty()) =>
            {
                "signed-in"
            }
            Some(_) => "signed-out",
            None => "signed-out",
        }
    }

    async fn probe_challenge(&self, mcp_url: &str) -> Option<WwwAuthenticateChallenge> {
        let url = Url::parse(mcp_url).ok()?;
        let body = json!({
            "jsonrpc": "2.0",
            "id": 1,
            "method": "server/discover",
            "params": protocol::with_request_meta(json!({}), MODERN_PROTOCOL_VERSION),
        });
        let response = self
            .http
            .post(url)
            .header(reqwest::header::ACCEPT, "application/json, text/event-stream")
            .header(reqwest::header::CONTENT_TYPE, "application/json")
            .header(protocol::PROTOCOL_VERSION_HEADER, MODERN_PROTOCOL_VERSION)
            .header(protocol::MCP_METHOD_HEADER, "server/discover")
            .header(
                reqwest::header::USER_AGENT,
                concat!("Zylara/", env!("CARGO_PKG_VERSION")),
            )
            .json(&body)
            .send()
            .await
            .ok()?;
        let status = response.status();
        let header = response
            .headers()
            .get(reqwest::header::WWW_AUTHENTICATE)
            .and_then(|value| value.to_str().ok())
            .map(str::to_string)?;
        if status == reqwest::StatusCode::UNAUTHORIZED || header.to_ascii_lowercase().contains("bearer") {
            parse_www_authenticate(&header)
        } else {
            None
        }
    }

    async fn discover_protected_resource(
        &self,
        resource: &str,
        challenge: Option<&WwwAuthenticateChallenge>,
    ) -> Result<ProtectedResourceMetadata, String> {
        let mut candidates: Vec<String> = Vec::new();
        if let Some(challenge) = challenge {
            if let Some(url) = challenge.resource_metadata.as_deref() {
                candidates.push(url.to_string());
            }
        }
        let parsed = Url::parse(resource).map_err(|_| "MCP_OAUTH_INVALID: invalid server URL".to_string())?;
        let origin = format!(
            "{}://{}",
            parsed.scheme(),
            parsed.host_str().map(|host| {
                match parsed.port() {
                    Some(port) => format!("{host}:{port}"),
                    None => host.to_string(),
                }
            }).unwrap_or_default()
        );
        let path = parsed.path().trim_end_matches('/');
        if path.is_empty() {
            candidates.push(format!("{origin}/.well-known/oauth-protected-resource"));
        } else {
            candidates.push(format!(
                "{origin}/.well-known/oauth-protected-resource{path}"
            ));
            candidates.push(format!("{origin}/.well-known/oauth-protected-resource"));
        }
        let mut last_error = String::new();
        for candidate in candidates {
            let Some(url) = validate_endpoint_url(&candidate, "protected resource metadata") else {
                continue;
            };
            match fetch_json(&self.http, url.as_str(), MAX_JSON_BYTES).await {
                Ok(value) => match parse_protected_resource_metadata(&value) {
                    Ok(metadata) => return Ok(metadata),
                    Err(error) => last_error = error,
                },
                Err(error) => last_error = error,
            }
        }
        Err(if last_error.is_empty() {
            "MCP_OAUTH_DISCOVERY: protected resource metadata not found".to_string()
        } else {
            format!("MCP_OAUTH_DISCOVERY: {last_error}")
        })
    }

    async fn discover_authorization_server(
        &self,
        issuer: &str,
    ) -> Result<AuthorizationServerMetadata, String> {
        let issuer_url = validate_endpoint_url(issuer, "issuer")
            .ok_or_else(|| "MCP_OAUTH_DISCOVERY: issuer must use https (or http on loopback)".to_string())?;
        let origin = format!(
            "{}://{}",
            issuer_url.scheme(),
            issuer_url
                .host_str()
                .map(|host| match issuer_url.port() {
                    Some(port) => format!("{host}:{port}"),
                    None => host.to_string(),
                })
                .unwrap_or_default()
        );
        let path = issuer_url.path().trim_end_matches('/');
        let candidates: Vec<String> = if path.is_empty() {
            vec![
                format!("{origin}/.well-known/oauth-authorization-server"),
                format!("{origin}/.well-known/openid-configuration"),
            ]
        } else {
            vec![
                format!("{origin}/.well-known/oauth-authorization-server{path}"),
                format!("{origin}/.well-known/openid-configuration{path}"),
                format!("{origin}{path}/.well-known/openid-configuration"),
            ]
        };
        let mut last_error = String::from("no metadata endpoint responded");
        for candidate in candidates {
            let Some(url) = validate_endpoint_url(&candidate, "authorization server metadata") else {
                continue;
            };
            match fetch_json(&self.http, url.as_str(), MAX_JSON_BYTES).await {
                Ok(value) => match parse_authorization_server_metadata(&value, issuer) {
                    Ok(metadata) => return Ok(metadata),
                    Err(error) => return Err(error),
                },
                Err(error) => last_error = error,
            }
        }
        Err(format!("MCP_OAUTH_DISCOVERY: {last_error}"))
    }

    async fn resolve_client(
        &self,
        server: &McpServerConfig,
        as_meta: &AuthorizationServerMetadata,
        redirect_uri: &str,
    ) -> Result<OAuthClientInfo, String> {
        let secrets = config::mcp_secrets_at(&self.data_dir);
        let existing = secrets
            .oauth
            .get(&server.name)
            .and_then(|map| map.get(&as_meta.issuer))
            .filter(|credential| !credential.client_id.trim().is_empty())
            .cloned();
        if let Some(client_id) = server
            .oauth_client_id
            .as_deref()
            .map(str::trim)
            .filter(|value| !value.is_empty())
        {
            let secret = secrets
                .oauth_client_secrets
                .get(&server.name)
                .cloned()
                .or_else(|| existing.as_ref().and_then(|credential| credential.client_secret.clone()));
            let method = if secret.is_some() {
                "client_secret_post".to_string()
            } else {
                "none".to_string()
            };
            return Ok(OAuthClientInfo {
                client_id: client_id.to_string(),
                client_secret: secret,
                token_endpoint_auth_method: method,
            });
        }
        if let Some(existing) = existing {
            if !existing.client_id.trim().is_empty() {
                return Ok(OAuthClientInfo {
                    client_id: existing.client_id.clone(),
                    client_secret: existing
                        .client_secret
                        .clone()
                        .or_else(|| secrets.oauth_client_secrets.get(&server.name).cloned()),
                    token_endpoint_auth_method: existing
                        .token_endpoint_auth_method
                        .clone()
                        .unwrap_or_else(|| "none".to_string()),
                });
            }
        }
        let endpoint = as_meta.registration_endpoint.as_deref().ok_or_else(|| {
            "MCP_OAUTH_REGISTRATION: server supports neither pre-registered client nor dynamic registration".to_string()
        })?;
        let url = validate_endpoint_url(endpoint, "registration endpoint")
            .ok_or_else(|| "MCP_OAUTH_REGISTRATION: registration endpoint must be https".to_string())?;
        let method = choose_registration_auth_method(&as_meta.token_endpoint_auth_methods_supported);
        let body = json!({
            "client_name": "Zylara",
            "application_type": "native",
            "redirect_uris": [redirect_uri],
            "grant_types": ["authorization_code", "refresh_token"],
            "response_types": ["code"],
            "token_endpoint_auth_method": method,
        });
        let response = self
            .http
            .post(url)
            .header(reqwest::header::ACCEPT, "application/json")
            .header(reqwest::header::CONTENT_TYPE, "application/json")
            .header(
                reqwest::header::USER_AGENT,
                concat!("Zylara/", env!("CARGO_PKG_VERSION")),
            )
            .json(&body)
            .timeout(HTTP_TIMEOUT)
            .send()
            .await
            .map_err(|error| format!("MCP_OAUTH_REGISTRATION: {error}"))?;
        let status = response.status();
        let bytes = response
            .bytes()
            .await
            .map_err(|error| format!("MCP_OAUTH_REGISTRATION: {error}"))?;
        if !status.is_success() {
            return Err(format!(
                "MCP_OAUTH_REGISTRATION: dynamic registration failed with HTTP {}",
                status.as_u16()
            ));
        }
        if bytes.len() > MAX_JSON_BYTES {
            return Err("MCP_OAUTH_REGISTRATION: registration response too large".to_string());
        }
        let value: Value = serde_json::from_slice(&bytes)
            .map_err(|error| format!("MCP_OAUTH_REGISTRATION: invalid JSON: {error}"))?;
        let client_id = value
            .get("client_id")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|value| !value.is_empty())
            .map(str::to_string)
            .ok_or_else(|| "MCP_OAUTH_REGISTRATION: response has no client_id".to_string())?;
        let client_secret = value
            .get("client_secret")
            .and_then(Value::as_str)
            .map(str::to_string);
        let auth_method = value
            .get("token_endpoint_auth_method")
            .and_then(Value::as_str)
            .map(str::to_string)
            .unwrap_or(method);
        Ok(OAuthClientInfo {
            client_id,
            client_secret,
            token_endpoint_auth_method: auth_method,
        })
    }
}

fn normalize_resource(raw: &str) -> Result<String, String> {
    let mut url = Url::parse(raw.trim())
        .map_err(|_| "MCP_OAUTH_INVALID: invalid server URL".to_string())?;
    if !url.username().is_empty() || url.password().is_some() {
        return Err("MCP_OAUTH_INVALID: URL must not embed credentials".to_string());
    }
    url.set_fragment(None);
    let scheme = url.scheme();
    if scheme != "https" && !(scheme == "http" && is_loopback(&url)) {
        return Err("MCP_OAUTH_INVALID: server URL must use https (http only on loopback)".to_string());
    }
    let mut value = url.to_string();
    if url.path() == "/" {
        value = value.trim_end_matches('/').to_string();
    }
    Ok(value)
}

fn is_loopback(url: &Url) -> bool {
    match url.host_str() {
        Some(host) => {
            host.eq_ignore_ascii_case("localhost")
                || host == "127.0.0.1"
                || host == "::1"
                || host == "[::1]"
        }
        None => false,
    }
}

fn validate_endpoint_url(raw: &str, label: &str) -> Option<Url> {
    let url = Url::parse(raw.trim()).ok()?;
    if !url.username().is_empty() || url.password().is_some() || url.fragment().is_some() {
        return None;
    }
    let scheme = url.scheme();
    let allowed = scheme == "https" || (scheme == "http" && is_loopback(&url));
    if !allowed {
        // OAuth endpoints other than loopback must be HTTPS.
        eprintln!("MCP OAuth: refusing non-HTTPS {label} URL");
        return None;
    }
    Some(url)
}

fn parse_www_authenticate(header: &str) -> Option<WwwAuthenticateChallenge> {
    let trimmed = header.trim();
    let lower = trimmed.to_ascii_lowercase();
    if !lower.starts_with("bearer") {
        return None;
    }
    let mut challenge = WwwAuthenticateChallenge::default();
    let mut rest = trimmed[6..].trim();
    while !rest.is_empty() {
        rest = rest.trim_start_matches([',', ' ', '\t']);
        let Some(eq) = rest.find('=') else {
            break;
        };
        let key = rest[..eq].trim().to_ascii_lowercase();
        rest = rest[eq + 1..].trim_start();
        let (value, remainder) = if let Some(stripped) = rest.strip_prefix('"') {
            let mut escaped = false;
            let mut end = None;
            for (idx, ch) in stripped.char_indices() {
                if ch == '"' && !escaped {
                    end = Some(idx);
                    break;
                }
                escaped = ch == '\\' && !escaped;
                if ch != '\\' {
                    escaped = false;
                }
            }
            match end {
                Some(end) => {
                    let value = stripped[..end].replace("\\\"", "\"").replace("\\\\", "\\");
                    let after = &stripped[end + 1..];
                    (value, after.trim_start_matches([',', ' ', '\t']))
                }
                None => (stripped.to_string(), ""),
            }
        } else {
            let end = rest.find(',').unwrap_or(rest.len());
            (rest[..end].trim().to_string(), rest[end..].trim_start_matches(','))
        };
        match key.as_str() {
            "resource_metadata" => challenge.resource_metadata = Some(value),
            "scope" => challenge.scope = Some(value),
            "error" => challenge.error = Some(value),
            "error_description" => challenge.error_description = Some(value),
            _ => {}
        }
        rest = remainder;
    }
    Some(challenge)
}

async fn fetch_json(http: &reqwest::Client, url: &str, max_bytes: usize) -> Result<Value, String> {
    let response = http
        .get(url)
        .header(reqwest::header::ACCEPT, "application/json")
        .header(
            reqwest::header::USER_AGENT,
            concat!("Zylara/", env!("CARGO_PKG_VERSION")),
        )
        .timeout(HTTP_TIMEOUT)
        .send()
        .await
        .map_err(|error| error.to_string())?;
    let status = response.status();
    let bytes = response.bytes().await.map_err(|error| error.to_string())?;
    if !status.is_success() {
        return Err(format!("HTTP {} from {url}", status.as_u16()));
    }
    if bytes.len() > max_bytes {
        return Err("response too large".to_string());
    }
    serde_json::from_slice::<Value>(&bytes).map_err(|error| format!("invalid JSON: {error}"))
}

fn parse_protected_resource_metadata(value: &Value) -> Result<ProtectedResourceMetadata, String> {
    let authorization_servers = value
        .get("authorization_servers")
        .and_then(Value::as_array)
        .map(|items| {
            items
                .iter()
                .filter_map(Value::as_str)
                .map(str::trim)
                .filter(|value| !value.is_empty())
                .map(str::to_string)
                .collect::<Vec<_>>()
        })
        .unwrap_or_default();
    if authorization_servers.is_empty() {
        return Err("MCP_OAUTH_DISCOVERY: protected resource metadata has no authorization_servers".to_string());
    }
    let scopes_supported = value
        .get("scopes_supported")
        .and_then(Value::as_array)
        .map(|items| {
            items
                .iter()
                .filter_map(Value::as_str)
                .map(str::to_string)
                .collect()
        })
        .unwrap_or_default();
    Ok(ProtectedResourceMetadata {
        resource: value.get("resource").and_then(Value::as_str).map(str::to_string),
        authorization_servers,
        scopes_supported,
    })
}

fn parse_authorization_server_metadata(
    value: &Value,
    expected_issuer: &str,
) -> Result<AuthorizationServerMetadata, String> {
    let issuer = value
        .get("issuer")
        .and_then(Value::as_str)
        .ok_or_else(|| "MCP_OAUTH_DISCOVERY: authorization server metadata has no issuer".to_string())?;
    if issuer != expected_issuer {
        return Err("MCP_OAUTH_DISCOVERY: authorization server issuer does not match the configured issuer".to_string());
    }
    let authorization_endpoint = value
        .get("authorization_endpoint")
        .and_then(Value::as_str)
        .ok_or_else(|| "MCP_OAUTH_DISCOVERY: metadata has no authorization_endpoint".to_string())?
        .to_string();
    let token_endpoint = value
        .get("token_endpoint")
        .and_then(Value::as_str)
        .ok_or_else(|| "MCP_OAUTH_DISCOVERY: metadata has no token_endpoint".to_string())?
        .to_string();
    if validate_endpoint_url(&authorization_endpoint, "authorization endpoint").is_none() {
        return Err("MCP_OAUTH_DISCOVERY: authorization_endpoint must be https (or loopback http)".to_string());
    }
    if validate_endpoint_url(&token_endpoint, "token endpoint").is_none() {
        return Err("MCP_OAUTH_DISCOVERY: token_endpoint must be https (or loopback http)".to_string());
    }
    let registration_endpoint = value
        .get("registration_endpoint")
        .and_then(Value::as_str)
        .map(str::to_string);
    let code_challenge_methods_supported = value
        .get("code_challenge_methods_supported")
        .and_then(Value::as_array)
        .map(|items| {
            items
                .iter()
                .filter_map(Value::as_str)
                .map(str::to_string)
                .collect::<Vec<_>>()
        });
    if !code_challenge_methods_supported
        .as_ref()
        .is_some_and(|methods| methods.iter().any(|method| method == "S256"))
    {
        return Err("MCP_OAUTH_PKCE_UNSUPPORTED: authorization server metadata does not advertise PKCE S256".to_string());
    }
    let scopes_supported = value
        .get("scopes_supported")
        .and_then(Value::as_array)
        .map(|items| {
            items
                .iter()
                .filter_map(Value::as_str)
                .map(str::to_string)
                .collect()
        })
        .unwrap_or_default();
    let token_endpoint_auth_methods_supported = value
        .get("token_endpoint_auth_methods_supported")
        .and_then(Value::as_array)
        .map(|items| {
            items
                .iter()
                .filter_map(Value::as_str)
                .map(str::to_string)
                .collect()
        })
        .unwrap_or_default();
    Ok(AuthorizationServerMetadata {
        issuer: issuer.to_string(),
        authorization_endpoint,
        token_endpoint,
        registration_endpoint,
        scopes_supported,
        code_challenge_methods_supported,
        authorization_response_iss_parameter_supported: value
            .get("authorization_response_iss_parameter_supported")
            .and_then(Value::as_bool)
            .unwrap_or(false),
        token_endpoint_auth_methods_supported,
    })
}

fn choose_registration_auth_method(supported: &[String]) -> String {
    if supported.is_empty() || supported.iter().any(|method| method == "none") {
        "none".to_string()
    } else if supported.iter().any(|method| method == "client_secret_post") {
        "client_secret_post".to_string()
    } else if supported.iter().any(|method| method == "client_secret_basic") {
        "client_secret_basic".to_string()
    } else {
        "none".to_string()
    }
}

fn build_authorize_url(
    meta: &AuthorizationServerMetadata,
    client_id: &str,
    redirect_uri: &str,
    code_challenge: &str,
    state: &str,
    resource: &str,
    scopes: &[String],
) -> Result<String, String> {
    let mut url = Url::parse(&meta.authorization_endpoint)
        .map_err(|_| "MCP_OAUTH_DISCOVERY: invalid authorization endpoint".to_string())?;
    {
        let mut query = url.query_pairs_mut();
        query.append_pair("response_type", "code");
        query.append_pair("client_id", client_id);
        query.append_pair("redirect_uri", redirect_uri);
        query.append_pair("code_challenge", code_challenge);
        query.append_pair("code_challenge_method", "S256");
        query.append_pair("state", state);
        query.append_pair("resource", resource);
        if !scopes.is_empty() {
            query.append_pair("scope", &scopes.join(" "));
        }
    }
    Ok(url.to_string())
}

async fn post_form_with_client_auth(
    http: &reqwest::Client,
    endpoint: &str,
    form: &[(String, String)],
    client: &OAuthClientInfo,
) -> Result<Value, String> {
    let url = validate_endpoint_url(endpoint, "token endpoint")
        .ok_or_else(|| "MCP_OAUTH_TOKEN: token endpoint must be https".to_string())?;
    let mut request = http
        .post(url)
        .header(reqwest::header::ACCEPT, "application/json")
        .header(reqwest::header::CONTENT_TYPE, "application/x-www-form-urlencoded");
    let method = client.token_endpoint_auth_method.as_str();
    let mut body = form.to_vec();
    if method == "client_secret_basic" {
        if let Some(secret) = client.client_secret.as_deref() {
            let credentials = BASE64.encode(format!("{}:{}", client.client_id, secret));
            request = request.header(
                reqwest::header::AUTHORIZATION,
                format!("Basic {credentials}"),
            );
        }
    } else if method == "client_secret_post" {
        if let Some(secret) = client.client_secret.as_deref() {
            body.push(("client_secret".to_string(), secret.to_string()));
        }
    }
    let encoded = body
        .iter()
        .map(|(key, value)| format!("{}={}", url_encode(key), url_encode(value)))
        .collect::<Vec<_>>()
        .join("&");
    let response = request
        .body(encoded)
        .timeout(HTTP_TIMEOUT)
        .send()
        .await
        .map_err(|error| format!("MCP_OAUTH_TOKEN: {error}"))?;
    let status = response.status();
    let bytes = response
        .bytes()
        .await
        .map_err(|error| format!("MCP_OAUTH_TOKEN: {error}"))?;
    if !status.is_success() {
        return Err(format!(
            "MCP_OAUTH_TOKEN: token endpoint returned HTTP {}",
            status.as_u16()
        ));
    }
    if bytes.len() > MAX_JSON_BYTES {
        return Err("MCP_OAUTH_TOKEN: token response too large".to_string());
    }
    serde_json::from_slice::<Value>(&bytes)
        .map_err(|error| format!("MCP_OAUTH_TOKEN: invalid JSON: {error}"))
}

fn url_encode(value: &str) -> String {
    let mut out = String::with_capacity(value.len());
    for byte in value.bytes() {
        if byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'.' | b'_' | b'~') {
            out.push(byte as char);
        } else {
            out.push_str(&format!("%{byte:02X}"));
        }
    }
    out
}

async fn run_login_task(
    http: reqwest::Client,
    data_dir: std::path::PathBuf,
    plan: LoginPlan,
    listener: tokio::net::TcpListener,
    cancel: CancellationToken,
) -> Result<McpOAuthCredential, String> {
    let params = tokio::select! {
        _ = cancel.cancelled() => {
            return Err("MCP_OAUTH_CANCELLED: login was cancelled".to_string());
        }
        result = tokio::time::timeout(LOGIN_TTL, loopback::serve_once_at(listener, CALLBACK_PATH, cancel.clone())) => {
            match result {
                Ok(Ok(params)) => params,
                Ok(Err(error)) => return Err(format!("MCP_OAUTH_CALLBACK: {error:#}")),
                Err(_) => return Err("MCP_OAUTH_TIMEOUT: login timed out".to_string()),
            }
        }
    };
    if let Some(error) = params.error.as_deref() {
        let description = params.error_description.as_deref().unwrap_or("");
        return Err(format!(
            "MCP_OAUTH_DENIED: authorization failed ({error}) {}",
            description.chars().take(200).collect::<String>()
        ));
    }
    if params.state.as_deref() != Some(plan.oauth_state.as_str()) {
        return Err("MCP_OAUTH_STATE: authorization response state does not match".to_string());
    }
    match params.iss.as_deref() {
        Some(iss) if iss != plan.issuer => {
            return Err("MCP_OAUTH_ISSUER: authorization response issuer does not match".to_string());
        }
        None if plan.issuer_required_in_response => {
            return Err("MCP_OAUTH_ISSUER: authorization server requires the iss parameter".to_string());
        }
        _ => {}
    }
    let code = params
        .code
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .ok_or_else(|| "MCP_OAUTH_CALLBACK: missing authorization code".to_string())?;
    let form = vec![
        ("grant_type".to_string(), "authorization_code".to_string()),
        ("code".to_string(), code.to_string()),
        ("redirect_uri".to_string(), plan.redirect_uri.clone()),
        ("client_id".to_string(), plan.client.client_id.clone()),
        ("code_verifier".to_string(), plan.pkce.verifier.clone()),
        ("resource".to_string(), plan.resource.clone()),
    ];
    let token = post_form_with_client_auth(&http, &plan.token_endpoint, &form, &plan.client).await?;
    let access_token = token
        .get("access_token")
        .and_then(Value::as_str)
        .map(str::to_string)
        .ok_or_else(|| "MCP_OAUTH_TOKEN: token endpoint returned no access_token".to_string())?;
    let refresh_token = token
        .get("refresh_token")
        .and_then(Value::as_str)
        .map(str::to_string);
    let expires_at = token
        .get("expires_in")
        .and_then(Value::as_u64)
        .map(|seconds| crate::domain::now_ms() + i64::try_from(seconds.saturating_mul(1000)).unwrap_or(i64::MAX));
    let scopes = token
        .get("scope")
        .and_then(Value::as_str)
        .map(|scope| {
            scope
                .split_whitespace()
                .map(str::to_string)
                .collect::<Vec<_>>()
        })
        .filter(|list| !list.is_empty())
        .unwrap_or(plan.scopes.clone());
    let credential = McpOAuthCredential {
        issuer: plan.issuer.clone(),
        client_id: plan.client.client_id.clone(),
        client_secret: plan.client.client_secret.clone(),
        token_endpoint: plan.token_endpoint.clone(),
        access_token,
        refresh_token,
        expires_at,
        scopes,
        resource: plan.resource.clone(),
        token_endpoint_auth_method: Some(plan.client.token_endpoint_auth_method.clone()),
        saved_at: crate::domain::now_ms(),
    };
    let server_name = plan.server_name.clone();
    let issuer_key = plan.issuer.clone();
    let stored = credential.clone();
    config::update_mcp_secrets_at(&data_dir, |secrets| {
        secrets
            .oauth
            .entry(server_name)
            .or_default()
            .insert(issuer_key, stored);
        Ok(())
    })
    .map_err(|error| format!("MCP_OAUTH_STORE: {error:#}"))?;
    Ok(credential)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_www_authenticate_with_quoted_values() {
        let challenge = parse_www_authenticate(
            "Bearer resource_metadata=\"https://mcp.example.com/.well-known/oauth-protected-resource/mcp\", scope=\"files:read files:write\", error=\"insufficient_scope\"",
        )
        .expect("challenge");
        assert_eq!(
            challenge.resource_metadata.as_deref(),
            Some("https://mcp.example.com/.well-known/oauth-protected-resource/mcp")
        );
        assert_eq!(challenge.scope.as_deref(), Some("files:read files:write"));
        assert_eq!(challenge.error.as_deref(), Some("insufficient_scope"));
    }

    #[test]
    fn rejects_non_https_endpoints_except_loopback() {
        assert!(validate_endpoint_url("https://auth.example.com/token", "token").is_some());
        assert!(validate_endpoint_url("http://127.0.0.1:8080/token", "token").is_some());
        assert!(validate_endpoint_url("http://localhost:8080/token", "token").is_some());
        assert!(validate_endpoint_url("http://auth.example.com/token", "token").is_none());
        assert!(validate_endpoint_url("https://user:pass@auth.example.com/token", "token").is_none());
        assert!(validate_endpoint_url("https://auth.example.com/token#frag", "token").is_none());
    }

    #[test]
    fn requires_pkce_s256_and_exact_issuer() {
        let base = json!({
            "issuer": "https://auth.example.com",
            "authorization_endpoint": "https://auth.example.com/authorize",
            "token_endpoint": "https://auth.example.com/token",
            "code_challenge_methods_supported": ["S256"]
        });
        assert!(parse_authorization_server_metadata(&base, "https://auth.example.com").is_ok());
        let mut no_pkce = base.clone();
        no_pkce.as_object_mut().unwrap().remove("code_challenge_methods_supported");
        assert!(parse_authorization_server_metadata(&no_pkce, "https://auth.example.com").is_err());
        let mut wrong_issuer = base.clone();
        wrong_issuer["issuer"] = json!("https://attacker.example");
        assert!(parse_authorization_server_metadata(&wrong_issuer, "https://auth.example.com").is_err());
    }

    #[test]
    fn builds_authorize_url_with_resource_and_pkce() {
        let meta = AuthorizationServerMetadata {
            issuer: "https://auth.example.com".to_string(),
            authorization_endpoint: "https://auth.example.com/authorize".to_string(),
            token_endpoint: "https://auth.example.com/token".to_string(),
            registration_endpoint: None,
            scopes_supported: vec![],
            code_challenge_methods_supported: Some(vec!["S256".to_string()]),
            authorization_response_iss_parameter_supported: false,
            token_endpoint_auth_methods_supported: vec![],
        };
        let url = build_authorize_url(
            &meta,
            "client-1",
            "http://127.0.0.1:1234/callback",
            "challenge",
            "state-1",
            "https://mcp.example.com/mcp",
            &["files:read".to_string()],
        )
        .expect("url");
        let parsed = Url::parse(&url).expect("parse");
        let pairs: HashMap<String, String> = parsed
            .query_pairs()
            .map(|(k, v)| (k.to_string(), v.to_string()))
            .collect();
        assert_eq!(pairs.get("resource").map(String::as_str), Some("https://mcp.example.com/mcp"));
        assert_eq!(pairs.get("code_challenge_method").map(String::as_str), Some("S256"));
        assert_eq!(pairs.get("scope").map(String::as_str), Some("files:read"));
    }

    #[tokio::test]
    async fn full_oauth_flow_discovers_registers_pkce_and_stores_tokens() {
        use crate::mcp::http::build_http_client;
        use crate::mcp::test_support::{MockResponse, MockServer};
        use crate::mcp::McpTransportKind;

        let server = MockServer::start(move |request| {
            let host = request
                .header("host")
                .unwrap_or("127.0.0.1")
                .to_string();
            let base = format!("http://{host}");
            match (request.method.as_str(), request.path.as_str()) {
                ("POST", "/mcp") => MockResponse::empty(401).header(
                    "WWW-Authenticate",
                    &format!(
                        "Bearer resource_metadata=\"{base}/prm\", scope=\"read\""
                    ),
                ),
                ("GET", "/prm") => MockResponse::json(
                    200,
                    json!({
                        "resource": format!("{base}/mcp"),
                        "authorization_servers": [base],
                        "scopes_supported": ["read"]
                    }),
                ),
                ("GET", "/.well-known/oauth-authorization-server") => MockResponse::json(
                    200,
                    json!({
                        "issuer": base,
                        "authorization_endpoint": format!("{base}/authorize"),
                        "token_endpoint": format!("{base}/token"),
                        "registration_endpoint": format!("{base}/register"),
                        "code_challenge_methods_supported": ["S256"],
                        "scopes_supported": ["read"],
                        "authorization_response_iss_parameter_supported": true,
                        "token_endpoint_auth_methods_supported": ["none"]
                    }),
                ),
                ("POST", "/register") => MockResponse::json(
                    200,
                    json!({ "client_id": "client-1", "token_endpoint_auth_method": "none" }),
                ),
                ("POST", "/token") => {
                    let form = request.form();
                    match form.get("grant_type").map(String::as_str) {
                        Some("authorization_code") => {
                            assert_eq!(form.get("code").map(String::as_str), Some("code-1"));
                            assert!(form.get("code_verifier").is_some_and(|value| !value.is_empty()));
                            assert_eq!(form.get("client_id").map(String::as_str), Some("client-1"));
                            assert!(form.get("resource").is_some_and(|value| value.ends_with("/mcp")));
                            MockResponse::json(
                                200,
                                json!({
                                    "access_token": "access-1",
                                    "refresh_token": "refresh-1",
                                    "token_type": "Bearer",
                                    "expires_in": 3600,
                                    "scope": "read"
                                }),
                            )
                        }
                        Some("refresh_token") => MockResponse::json(
                            200,
                            json!({
                                "access_token": "access-2",
                                "refresh_token": "refresh-2",
                                "token_type": "Bearer",
                                "expires_in": 3600
                            }),
                        ),
                        other => MockResponse::json(
                            400,
                            json!({ "error": "unsupported_grant_type", "got": other }),
                        ),
                    }
                }
                _ => MockResponse::json(404, json!({ "error": "not_found" })),
            }
        })
        .await;

        let dir = tempfile::tempdir().expect("tempdir");
        let http = build_http_client();
        let oauth = McpOAuthManager::new(http.clone(), dir.path().to_path_buf());
        let config = McpServerConfig {
            name: "remote".to_string(),
            transport: McpTransportKind::Http,
            url: Some(server.url("/mcp")),
            enabled: true,
            ..Default::default()
        };
        let start = oauth.start(&config).await.expect("oauth start");
        let auth_url = Url::parse(&start.auth_url).expect("auth url");
        let query: HashMap<String, String> = auth_url
            .query_pairs()
            .map(|(k, v)| (k.to_string(), v.to_string()))
            .collect();
        assert_eq!(
            query.get("code_challenge_method").map(String::as_str),
            Some("S256")
        );
        assert_eq!(query.get("client_id").map(String::as_str), Some("client-1"));
        assert!(query.get("resource").is_some_and(|value| value.ends_with("/mcp")));
        let redirect = query.get("redirect_uri").expect("redirect_uri");
        let state = query.get("state").expect("state");
        let issuer = server.url("");
        let mut callback = Url::parse(redirect).expect("callback url");
        callback
            .query_pairs_mut()
            .append_pair("code", "code-1")
            .append_pair("state", state)
            .append_pair("iss", &issuer);
        let response = http.get(callback).send().await.expect("callback request");
        assert!(response.status().is_success());

        let (server_name, credential) = oauth.wait(&start.attempt_id).await.expect("oauth wait");
        assert_eq!(server_name, "remote");
        assert_eq!(credential.access_token, "access-1");
        assert_eq!(credential.refresh_token.as_deref(), Some("refresh-1"));
        let stored = config::mcp_secrets_at(dir.path());
        assert_eq!(
            stored.active_oauth("remote").map(|credential| credential.access_token.as_str()),
            Some("access-1")
        );
        assert_eq!(
            oauth.bearer_token("remote").await.as_deref(),
            Some("access-1")
        );

        // Force an expired token and check refresh rotates it.
        config::update_mcp_secrets_at(dir.path(), |secrets| {
            if let Some(credential) = secrets
                .oauth
                .get_mut("remote")
                .and_then(|map| map.values_mut().next())
            {
                credential.expires_at = Some(1);
            }
            Ok(())
        })
        .expect("expire token");
        let refreshed = oauth.force_refresh("remote").await.expect("refresh").expect("token");
        assert_eq!(refreshed, "access-2");
        let stored = config::mcp_secrets_at(dir.path());
        let active = stored.active_oauth("remote").expect("stored credential");
        assert_eq!(active.access_token, "access-2");
        assert_eq!(active.refresh_token.as_deref(), Some("refresh-2"));
    }
}
