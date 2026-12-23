//! Mediated RPC surface for sandboxed/trusted plugins.
//!
//! Every method checks a persisted grant. Secrets are never returned to the
//! plugin; `net.request` can inject one into an outgoing header. Network access
//! is allowlisted, HTTPS-only, redirect-revalidated and blocks loopback/private
//! targets (including DNS answers).

use std::net::{IpAddr, Ipv4Addr, SocketAddr};
use std::path::Path;
use std::time::Duration;

use anyhow::{bail, Context, Result};
use serde_json::{json, Value};
use tauri_plugin_opener::OpenerExt;

use super::contract;
use super::permissions::{self, ERR_PERMISSION_DENIED};
use super::PluginManager;

const MAX_SETTINGS_JSON: usize = 256 * 1024;
const MAX_NET_REDIRECTS: usize = 3;

const MAX_PACKAGE_REDIRECTS: usize = 3;

/// Result of a bounded, SSRF-hardened HTTPS GET.
pub struct SafeFetch {
    /// HTTP status (200, 304, …).
    pub status: u16,
    pub body: Vec<u8>,
    pub etag: Option<String>,
}

/// Downloads a plugin package without trusting the network stack.
///
/// The shared `AppState::http` client follows redirects to any host (including
/// loopback and link-local metadata endpoints), so package and registry
/// downloads use this helper instead: HTTPS only, no URL credentials, one
/// validated DNS pin per hop, redirects followed manually (max 3) and every hop
/// re-checked against `is_forbidden_ip`.
pub async fn fetch_package_bytes(url: &str, limit: usize, timeout: Duration) -> Result<Vec<u8>> {
    let fetched = fetch_url(url, limit, timeout, None).await?;
    if fetched.status == 304 {
        bail!("PLUGIN_PACKAGE_HTTP: unexpected 304 response");
    }
    Ok(fetched.body)
}

/// Canonical host plus DNS answers for a URL. Literal IPv4/IPv6 hosts never hit
/// the resolver (so `[::1]`/`::1` rules cannot be skipped by bracketed parsing),
/// and domain lookups are bounded by the request timeout.
async fn resolve_url_host(
    url: &url::Url,
    timeout: Duration,
    prefix: &str,
) -> Result<(String, bool, Vec<SocketAddr>)> {
    let port = url.port_or_known_default().unwrap_or(443);
    match url.host() {
        Some(url::Host::Ipv4(ip)) => Ok((
            ip.to_string(),
            false,
            vec![SocketAddr::new(IpAddr::V4(ip), port)],
        )),
        Some(url::Host::Ipv6(ip)) => Ok((
            ip.to_string(),
            false,
            vec![SocketAddr::new(IpAddr::V6(ip), port)],
        )),
        Some(url::Host::Domain(domain)) => {
            let host = permissions::canonical_net_host(domain)
                .ok_or_else(|| anyhow::anyhow!("{prefix}: invalid host"))?;
            let lookup = tokio::net::lookup_host((host.as_str(), port));
            let resolved = tokio::time::timeout(timeout, lookup)
                .await
                .map_err(|_| anyhow::anyhow!("{prefix}: host resolution timed out"))?
                .with_context(|| format!("{prefix}: cannot resolve host"))?;
            let addresses = resolved.collect::<Vec<_>>();
            if addresses.is_empty() {
                bail!("{prefix}: host did not resolve");
            }
            Ok((host, true, addresses))
        }
        None => bail!("{prefix}: URL has no host"),
    }
}

fn pinned_client(
    host: &str,
    is_domain: bool,
    addresses: &[SocketAddr],
    timeout: Duration,
) -> Result<reqwest::Client> {
    let mut builder = reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(timeout)
        .user_agent(format!("Zylara/{}", env!("CARGO_PKG_VERSION")));
    if is_domain {
        for address in addresses {
            builder = builder.resolve(host, *address);
        }
    }
    builder.build().context("cannot build HTTP client")
}

/// Safe conditional GET used by the store (ETag → 304 without a body).
pub async fn fetch_url(
    url: &str,
    limit: usize,
    timeout: Duration,
    etag: Option<&str>,
) -> Result<SafeFetch> {
    let mut current = url::Url::parse(url).context("PLUGIN_PACKAGE_URL: invalid URL")?;
    for redirect in 0..=MAX_PACKAGE_REDIRECTS {
        if current.scheme() != "https" {
            bail!("PLUGIN_PACKAGE_URL: URL must use https");
        }
        if !current.username().is_empty() || current.password().is_some() {
            bail!("PLUGIN_PACKAGE_URL: credentials in URL are not allowed");
        }
        let (host, is_domain, addresses) =
            resolve_url_host(&current, timeout, "PLUGIN_PACKAGE_URL").await?;
        if addresses.iter().any(|address| is_forbidden_ip(address.ip())) {
            bail!("PLUGIN_PACKAGE_URL: private/loopback target is not allowed");
        }
        let client = pinned_client(&host, is_domain, &addresses, timeout)?;
        let mut request = client.get(current.clone());
        // The ETag belongs to the original resource; do not forward it across
        // an origin/host redirect.
        if redirect == 0 {
            if let Some(etag) = etag.filter(|value| !value.trim().is_empty()) {
                request = request.header(reqwest::header::IF_NONE_MATCH, etag);
            }
        }
        let response = request
            .send()
            .await
            .context("PLUGIN_PACKAGE_HTTP: download failed")?;
        let status = response.status();
        let response_etag = response
            .headers()
            .get(reqwest::header::ETAG)
            .and_then(|value| value.to_str().ok())
            .map(str::to_string);
        if status == reqwest::StatusCode::NOT_MODIFIED {
            return Ok(SafeFetch {
                status: status.as_u16(),
                body: Vec::new(),
                etag: response_etag,
            });
        }
        if matches!(status.as_u16(), 301 | 302 | 303 | 307 | 308) {
            if redirect >= MAX_PACKAGE_REDIRECTS {
                bail!("PLUGIN_PACKAGE_HTTP: too many redirects");
            }
            let location = response
                .headers()
                .get(reqwest::header::LOCATION)
                .ok_or_else(|| anyhow::anyhow!("PLUGIN_PACKAGE_HTTP: redirect without Location"))?;
            let location = location.to_str().context("invalid redirect")?;
            current = current.join(location).context("invalid redirect URL")?;
            continue;
        }
        if !status.is_success() {
            bail!("PLUGIN_PACKAGE_HTTP: status {status}");
        }
        let mut bytes = Vec::new();
        let mut response = response;
        if response
            .content_length()
            .is_some_and(|length| length > limit as u64)
        {
            bail!("PLUGIN_PACKAGE_TOO_LARGE: response exceeds the limit");
        }
        while let Some(chunk) = response
            .chunk()
            .await
            .context("PLUGIN_PACKAGE_HTTP: stream failed")?
        {
            if bytes.len().saturating_add(chunk.len()) > limit {
                bail!("PLUGIN_PACKAGE_TOO_LARGE: response exceeds the limit");
            }
            bytes.extend_from_slice(&chunk);
        }
        return Ok(SafeFetch {
            status: status.as_u16(),
            body: bytes,
            etag: response_etag,
        });
    }
    bail!("PLUGIN_PACKAGE_HTTP: too many redirects")
}


fn params_size(params: &Value) -> Option<usize> {
    serde_json::to_vec(params).ok().map(|bytes| bytes.len())
}

/// `(scheme, host, port)` of a URL. Credentials may only be forwarded by a
/// redirect that keeps the full origin, not just the host.
fn origin_of(url: &url::Url) -> (String, String, u16) {
    (
        url.scheme().to_string(),
        url.host_str()
            .and_then(permissions::canonical_net_host)
            .unwrap_or_default(),
        url.port_or_known_default().unwrap_or(0),
    )
}

/// Every method [`PluginManager::rpc`] dispatches. The parity test asserts this
/// list matches `data/plugin-contract.json` (`contract::RPC_METHODS`), so a new
/// contract method cannot be added without a handler (and vice versa).
pub(crate) const HANDLED_METHODS: &[&str] = &[
    "ping",
    "storage.get",
    "storage.set",
    "storage.remove",
    "storage.list",
    "settings.get",
    "settings.set",
    "settings.all",
    "secrets.has",
    "secrets.names",
    "secrets.read",
    "net.request",
    "chat.read",
    "chat.draft",
    "chat.list",
    "log",
    "notify",
    "opener.open",
    "clipboard.read",
    "fs.read",
    "fs.write",
    "fs.list",
];

impl PluginManager {
    pub async fn rpc(&self, plugin_id: &str, method: &str, params: Value) -> Result<Value> {
        let Some(record) = self.record(plugin_id) else {
            bail!("PLUGIN_NOT_FOUND: `{plugin_id}` is not installed");
        };
        if !record.active {
            bail!("PLUGIN_NOT_ACTIVE: `{plugin_id}` is not enabled");
        }
        if params_size(&params).unwrap_or(0) > contract::limits().rpc_bytes as usize {
            bail!("PLUGIN_RPC_TOO_LARGE: params exceed the RPC limit");
        }
        if !HANDLED_METHODS.contains(&method) {
            bail!("PLUGIN_RPC_UNKNOWN: unknown method `{method}`");
        }
        if !self.rpc_budget_available(plugin_id) {
            let _ = self.db().plugin_audit(plugin_id, method, None, "rate_limited");
            bail!(
                "PLUGIN_RATE_LIMITED: more than {} RPC calls in a minute",
                contract::limits().rpc_calls_per_minute
            );
        }
        let grants = self
            .db()
            .plugin_granted_permissions(plugin_id)
            .context("cannot read plugin permissions")?;
        let result = match method {
            "ping" => Ok(json!({ "ok": true, "pluginId": plugin_id })),
            "storage.get" => self.storage_get(plugin_id, &grants, &params),
            "storage.set" => self.storage_set(plugin_id, &grants, &params),
            "storage.remove" => self.storage_remove(plugin_id, &grants, &params),
            "storage.list" => self.storage_list(plugin_id, &grants),
            "settings.get" => self.settings_get(plugin_id, &grants, &params),
            "settings.set" => self.settings_set(plugin_id, &grants, &params),
            "settings.all" => self.settings_all(plugin_id, &grants),
            "secrets.has" => self.secrets_has(plugin_id, &grants, &params),
            "secrets.names" => self.secrets_names(plugin_id, &grants),
            "secrets.read" => self.secrets_read(plugin_id, &grants, &params),
            "net.request" => self.net_request(plugin_id, &grants, &params).await,
            "chat.read" => self.chat_read(plugin_id, &grants, &params),
            "chat.draft" => self.chat_draft_rpc(plugin_id, &grants, &params),
            "chat.list" => self.chat_list(plugin_id, &grants),
            "log" => self.log_rpc(plugin_id, &params),
            "notify" => self.notify_rpc(plugin_id, &grants, &params),
            "opener.open" => self.opener_open(plugin_id, &grants, &params),
            "clipboard.read" => self.clipboard_read(plugin_id, &grants).await,
            "fs.read" => self.fs_read(plugin_id, &grants, &params),
            "fs.write" => self.fs_write(plugin_id, &grants, &params),
            "fs.list" => self.fs_list(plugin_id, &grants, &params),
            other => bail!("PLUGIN_RPC_UNKNOWN: unknown method `{other}`"),
        };
        let decision = match &result {
            Ok(_) => "allowed",
            Err(error) if error.to_string().contains("PLUGIN_PERMISSION_DENIED") => "denied",
            Err(_) => "error",
        };
        let _ = self.db().plugin_audit(
            plugin_id,
            method,
            Some(&super::params_digest(&params)),
            decision,
        );
        result
    }

    /// Sliding one-minute budget for `plugin_rpc`. A sandboxed frame can call the
    /// broker in a loop, so the backend (not the renderer) must bound it.
    fn rpc_budget_available(&self, plugin_id: &str) -> bool {
        let limit = contract::limits().rpc_calls_per_minute as u32;
        let now = crate::domain::now_ms();
        let mut windows = self.rpc_window.lock();
        let entry = windows.entry(plugin_id.to_string()).or_insert((now, 0));
        if now.saturating_sub(entry.0) >= 60_000 {
            *entry = (now, 0);
        }
        if entry.1 >= limit {
            return false;
        }
        entry.1 += 1;
        true
    }

    fn storage_key(params: &Value) -> Result<String> {
        let key = params
            .get("key")
            .and_then(Value::as_str)
            .unwrap_or_default()
            .trim();
        if key.is_empty() || key.chars().count() > 200 || key.contains(['/', '\\', '\0']) {
            bail!("PLUGIN_RPC_INVALID: invalid storage key");
        }
        Ok(key.to_string())
    }

    fn storage_get(&self, plugin_id: &str, grants: &[String], params: &Value) -> Result<Value> {
        permissions::require(grants, "storage")?;
        let key = Self::storage_key(params)?;
        let value = self.db().plugin_state_get(plugin_id, &key)?;
        let value = value
            .map(|raw| serde_json::from_str::<Value>(&raw).unwrap_or(Value::Null))
            .unwrap_or(Value::Null);
        Ok(json!({ "value": value }))
    }

    fn storage_set(&self, plugin_id: &str, grants: &[String], params: &Value) -> Result<Value> {
        permissions::require(grants, "storage")?;
        let key = Self::storage_key(params)?;
        let value = params.get("value").cloned().unwrap_or(Value::Null);
        let raw = serde_json::to_string(&value)?;
        // The whole quota check plus write happens under one lock: otherwise two
        // concurrent `storage.set` calls both pass the check and exceed `kvBytes`.
        let _guard = self.kv_lock.lock();
        let current = self.db().plugin_state_bytes(plugin_id).unwrap_or(0);
        let previous = self
            .db()
            .plugin_state_get(plugin_id, &key)?
            .map(|raw| key.len() as u64 + raw.len() as u64)
            .unwrap_or(0);
        let next = current
            .saturating_sub(previous)
            .saturating_add(key.len() as u64 + raw.len() as u64);
        if next > contract::limits().kv_bytes {
            bail!("PLUGIN_QUOTA_KV: plugin storage exceeds the 5 MiB limit");
        }
        self.db().plugin_state_set(plugin_id, &key, &raw)?;
        Ok(json!({ "ok": true }))
    }

    fn storage_remove(&self, plugin_id: &str, grants: &[String], params: &Value) -> Result<Value> {
        permissions::require(grants, "storage")?;
        let key = Self::storage_key(params)?;
        self.db().plugin_state_delete(plugin_id, &key)?;
        Ok(json!({ "ok": true }))
    }

    fn storage_list(&self, plugin_id: &str, grants: &[String]) -> Result<Value> {
        permissions::require(grants, "storage")?;
        let keys = self
            .db()
            .plugin_state_all(plugin_id)?
            .keys()
            .cloned()
            .collect::<Vec<_>>();
        Ok(json!({ "keys": keys }))
    }

    fn settings_key(params: &Value) -> Result<String> {
        let key = params
            .get("key")
            .and_then(Value::as_str)
            .unwrap_or_default()
            .trim();
        if key.is_empty()
            || key.chars().count() > 120
            || !key
                .chars()
                .all(|character| character.is_ascii_alphanumeric() || matches!(character, '.' | '_' | '-'))
        {
            bail!("PLUGIN_RPC_INVALID: invalid settings key");
        }
        Ok(key.to_string())
    }

    fn settings_get(&self, plugin_id: &str, grants: &[String], params: &Value) -> Result<Value> {
        permissions::require(grants, "settings")?;
        let key = Self::settings_key(params)?;
        let value = self
            .db()
            .plugin_setting_get(plugin_id, &key)?
            .map(|raw| serde_json::from_str::<Value>(&raw).unwrap_or(Value::Null))
            .unwrap_or(Value::Null);
        Ok(json!({ "value": value }))
    }

    fn settings_set(&self, plugin_id: &str, grants: &[String], params: &Value) -> Result<Value> {
        permissions::require(grants, "settings")?;
        let key = Self::settings_key(params)?;
        let value = params.get("value").cloned().unwrap_or(Value::Null);
        let raw = serde_json::to_string(&value)?;
        if raw.len() > MAX_SETTINGS_JSON {
            bail!("PLUGIN_QUOTA_SETTINGS: setting exceeds 256 KiB");
        }
        let _guard = self.kv_lock.lock();
        let current = self.db().plugin_data_bytes(plugin_id).unwrap_or(0);
        let previous = self
            .db()
            .plugin_setting_get(plugin_id, &key)?
            .map(|raw| key.len() as u64 + raw.len() as u64)
            .unwrap_or(0);
        let next = current
            .saturating_sub(previous)
            .saturating_add(key.len() as u64)
            .saturating_add(raw.len() as u64);
        if next > contract::limits().data_bytes {
            bail!("PLUGIN_QUOTA_DATA: plugin data exceeds the 100 MiB limit");
        }
        self.db().plugin_setting_set(plugin_id, &key, &raw)?;
        Ok(json!({ "ok": true }))
    }

    fn settings_all(&self, plugin_id: &str, grants: &[String]) -> Result<Value> {
        permissions::require(grants, "settings")?;
        let mut values = serde_json::Map::new();
        for (key, raw) in self.db().plugin_settings_all(plugin_id)? {
            values.insert(
                key,
                serde_json::from_str::<Value>(&raw).unwrap_or(Value::Null),
            );
        }
        Ok(Value::Object(values))
    }

    fn secrets_has(&self, plugin_id: &str, grants: &[String], params: &Value) -> Result<Value> {
        permissions::require(grants, "secrets.use")?;
        let key = Self::settings_key(params)?;
        let app = self
            .app()
            .ok_or_else(|| anyhow::anyhow!("PLUGIN_RUNTIME_UNAVAILABLE: no app handle"))?;
        Ok(json!({
            "has": crate::config::plugin_secret(app, plugin_id, &key).is_some()
        }))
    }

    fn secrets_names(&self, plugin_id: &str, grants: &[String]) -> Result<Value> {
        permissions::require(grants, "secrets.use")?;
        let app = self
            .app()
            .ok_or_else(|| anyhow::anyhow!("PLUGIN_RUNTIME_UNAVAILABLE: no app handle"))?;
        Ok(json!({ "names": crate::config::plugin_secret_names(app, plugin_id) }))
    }

    /// Returns the secret value. Trusted-only (`secrets.read`); every call is
    /// audited by the dispatcher with a params digest that never contains the
    /// value.
    fn secrets_read(&self, plugin_id: &str, grants: &[String], params: &Value) -> Result<Value> {
        permissions::require(grants, "secrets.read")?;
        let key = Self::settings_key(params)?;
        let app = self
            .app()
            .ok_or_else(|| anyhow::anyhow!("PLUGIN_RUNTIME_UNAVAILABLE: no app handle"))?;
        Ok(json!({
            "value": crate::config::plugin_secret(app, plugin_id, &key)
        }))
    }

    /// Inserts text into the composer draft of the active conversation. The
    /// renderer listens for `zylara:plugin-composer-draft` and routes it through
    /// the same composer path as the declarative `insertDraft` action.
    fn chat_draft_rpc(&self, plugin_id: &str, grants: &[String], params: &Value) -> Result<Value> {
        permissions::require(grants, "chat.write")?;
        let text: String = params
            .get("text")
            .and_then(Value::as_str)
            .unwrap_or_default()
            .chars()
            .take(20_000)
            .collect();
        if text.trim().is_empty() {
            bail!("PLUGIN_RPC_INVALID: draft text is required");
        }
        let active = self.active_conversation().ok_or_else(|| {
            anyhow::anyhow!("PLUGIN_NO_ACTIVE_CONVERSATION: select a conversation first")
        })?;
        let requested = params
            .get("conversationId")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|value| !value.is_empty());
        if let Some(requested) = requested {
            if requested != active {
                bail!("PLUGIN_PERMISSION_DENIED: `{requested}` is not the selected conversation");
            }
        }
        let conversation_id = active;
        let mode = params
            .get("mode")
            .and_then(Value::as_str)
            .filter(|mode| matches!(*mode, "append" | "replace" | "prepend"))
            .unwrap_or("append")
            .to_string();
        if let Some(app) = self.app() {
            use tauri::Emitter;
            let _ = app.emit(
                "zylara:plugin-composer-draft",
                json!({
                    "pluginId": plugin_id,
                    "conversationId": conversation_id,
                    "text": text,
                    "mode": mode,
                }),
            );
        }
        Ok(json!({ "ok": true, "conversationId": conversation_id }))
    }

    fn log_rpc(&self, plugin_id: &str, params: &Value) -> Result<Value> {
        let level = params
            .get("level")
            .and_then(Value::as_str)
            .unwrap_or("info");
        let message = params
            .get("message")
            .and_then(Value::as_str)
            .unwrap_or_default();
        self.log_from_plugin(plugin_id, level, message)?;
        Ok(json!({ "ok": true }))
    }

    fn notify_rpc(&self, plugin_id: &str, grants: &[String], params: &Value) -> Result<Value> {
        permissions::require(grants, "notifications")?;
        let title = params
            .get("title")
            .and_then(Value::as_str)
            .unwrap_or_default()
            .chars()
            .take(120)
            .collect::<String>();
        let body = params
            .get("body")
            .and_then(Value::as_str)
            .unwrap_or_default()
            .chars()
            .take(1_000)
            .collect::<String>();
        if title.trim().is_empty() {
            bail!("PLUGIN_RPC_INVALID: notification title is required");
        }
        if let Some(app) = self.app() {
            use tauri::Emitter;
            let _ = app.emit(
                "zylara:plugin-notification",
                json!({ "pluginId": plugin_id, "title": title, "body": body }),
            );
        }
        Ok(json!({ "ok": true }))
    }

    fn opener_open(&self, plugin_id: &str, grants: &[String], params: &Value) -> Result<Value> {
        permissions::require(grants, "opener")?;
        let raw = params
            .get("url")
            .and_then(Value::as_str)
            .unwrap_or_default();
        let url = url::Url::parse(raw).context("invalid URL")?;
        if !matches!(url.scheme(), "https" | "http") {
            bail!("PLUGIN_OPENER_BLOCKED: only http(s) links can be opened");
        }
        let app = self
            .app()
            .ok_or_else(|| anyhow::anyhow!("PLUGIN_RUNTIME_UNAVAILABLE: no app handle"))?;
        app.opener()
            .open_url(url.as_str(), None::<&str>)
            .context("cannot open link")?;
        let _ = self.db().plugin_audit(plugin_id, "opener", None, "opened");
        Ok(json!({ "ok": true }))
    }

    async fn clipboard_read(&self, _plugin_id: &str, grants: &[String]) -> Result<Value> {
        permissions::require(grants, "clipboard.read")?;
        let text = tauri::async_runtime::spawn_blocking(|| {
            arboard::Clipboard::new()
                .ok()
                .and_then(|mut clipboard| clipboard.get_text().ok())
                .unwrap_or_default()
        })
        .await
        .unwrap_or_default();
        Ok(json!({ "text": text.chars().take(200_000).collect::<String>() }))
    }

    fn chat_read(&self, _plugin_id: &str, grants: &[String], params: &Value) -> Result<Value> {
        permissions::require(grants, "chat.read")?;
        let active = self.active_conversation().ok_or_else(|| {
            anyhow::anyhow!("PLUGIN_NO_ACTIVE_CONVERSATION: select a conversation first")
        })?;
        let conversation_id = params
            .get("conversationId")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|value| !value.is_empty())
            .ok_or_else(|| anyhow::anyhow!("PLUGIN_RPC_INVALID: conversationId is required"))?;
        if conversation_id != active {
            bail!("PLUGIN_PERMISSION_DENIED: `{conversation_id}` is not the selected conversation");
        }
        let Some(conversation) = self.db().get_conversation(conversation_id)? else {
            bail!("PLUGIN_RPC_NOT_FOUND: conversation not found");
        };
        let messages: Vec<Value> = self
            .db()
            .list_recent_messages(conversation_id, 100)?
            .iter()
            .map(|message| {
                json!({
                    "id": message.id,
                    "role": message.role,
                    "content": message.content.chars().take(20_000).collect::<String>(),
                    "createdAt": message.created_at,
                    "toolCalls": message.tool_calls.iter().map(|call| json!({
                        "name": call.name,
                        "status": call.status,
                    })).collect::<Vec<_>>(),
                })
            })
            .collect();
        Ok(json!({
            "conversation": {
                "id": conversation.id,
                "title": conversation.title,
                "mode": conversation.mode,
                "providerId": conversation.provider_id,
                "modelId": conversation.model_id,
            },
            "messages": messages,
        }))
    }

    fn chat_list(&self, _plugin_id: &str, grants: &[String]) -> Result<Value> {
        permissions::require(grants, "chat.read")?;
        let Some(active) = self.active_conversation() else {
            return Ok(json!({ "conversations": [] }));
        };
        let conversations = self
            .db()
            .get_conversation(&active)?
            .map(|conversation| {
                vec![json!({
                    "id": conversation.id,
                    "title": conversation.title,
                    "mode": conversation.mode,
                    "updatedAt": conversation.updated_at,
                    "messageCount": conversation.message_count,
                })]
            })
            .unwrap_or_default();
        Ok(json!({ "conversations": conversations }))
    }

    async fn net_request(
        &self,
        plugin_id: &str,
        grants: &[String],
        params: &Value,
    ) -> Result<Value> {
        if !grants.iter().any(|grant| grant.starts_with("net:")) {
            bail!("{ERR_PERMISSION_DENIED}: no `net:` grant");
        }
        let url = params
            .get("url")
            .and_then(Value::as_str)
            .ok_or_else(|| anyhow::anyhow!("PLUGIN_RPC_INVALID: url is required"))?;
        let method = params
            .get("method")
            .and_then(Value::as_str)
            .unwrap_or("GET")
            .to_ascii_uppercase();
        if !matches!(
            method.as_str(),
            "GET" | "POST" | "PUT" | "PATCH" | "DELETE" | "HEAD"
        ) {
            bail!("PLUGIN_NET_BLOCKED: method `{method}` is not allowed");
        }
        let mut headers = reqwest::header::HeaderMap::new();
        if let Some(header_object) = params.get("headers").and_then(Value::as_object) {
            for (name, value) in header_object {
                let Some(value) = value.as_str() else {
                    continue;
                };
                let lowercase = name.to_ascii_lowercase();
                if matches!(
                    lowercase.as_str(),
                    "host" | "content-length" | "connection" | "transfer-encoding" | "cookie"
                ) {
                    bail!("PLUGIN_NET_BLOCKED: header `{name}` is reserved");
                }
                if value.len() > 4_000 || name.len() > 120 {
                    bail!("PLUGIN_NET_BLOCKED: header exceeds the size limit");
                }
                let name = reqwest::header::HeaderName::from_bytes(name.as_bytes())
                    .context("invalid header name")?;
                let value = reqwest::header::HeaderValue::from_str(value)
                    .context("invalid header value")?;
                headers.insert(name, value);
            }
        }
        if let Some(secret) = params.get("secret") {
            permissions::require(grants, "secrets.use")?;
            let name = secret
                .get("name")
                .and_then(Value::as_str)
                .ok_or_else(|| anyhow::anyhow!("PLUGIN_RPC_INVALID: secret.name"))?;
            let header = secret
                .get("header")
                .and_then(Value::as_str)
                .unwrap_or("Authorization");
            if matches!(
                header.to_ascii_lowercase().as_str(),
                "host" | "content-length" | "connection" | "transfer-encoding" | "cookie"
            ) {
                bail!("PLUGIN_NET_BLOCKED: secret header `{header}` is reserved");
            }
            let prefix = secret.get("prefix").and_then(Value::as_str).unwrap_or("");
            let app = self
                .app()
                .ok_or_else(|| anyhow::anyhow!("PLUGIN_RUNTIME_UNAVAILABLE: no app handle"))?;
            let value = crate::config::plugin_secret(app, plugin_id, name)
                .ok_or_else(|| anyhow::anyhow!("PLUGIN_SECRET_MISSING: `{name}` is not configured"))?;
            let header = reqwest::header::HeaderName::from_bytes(header.as_bytes())
                .context("invalid secret header")?;
            let value = reqwest::header::HeaderValue::from_str(&format!("{prefix}{value}"))
                .context("invalid secret value")?;
            headers.insert(header, value);
        }
        let body = params
            .get("body")
            .and_then(Value::as_str)
            .map(str::to_string);
        if body.as_ref().is_some_and(|body| body.len() > 2 * 1024 * 1024) {
            bail!("PLUGIN_NET_BLOCKED: request body exceeds 2 MiB");
        }
        let timeout = params
            .get("timeoutSecs")
            .and_then(Value::as_u64)
            .unwrap_or(30)
            .clamp(1, 120);
        let mut current = url::Url::parse(url).context("invalid URL")?;
        let mut response_body = Vec::new();
        let mut response_truncated = false;
        let mut status = 0u16;
        let mut response_headers = serde_json::Map::new();
        let mut final_url = current.to_string();
        for redirect in 0..=MAX_NET_REDIRECTS {
            self.validate_net_url(&current, grants)?;
            let timeout_duration = Duration::from_secs(timeout);
            let (host, is_domain, addresses) =
                resolve_url_host(&current, timeout_duration, "PLUGIN_NET_BLOCKED").await?;
            for address in &addresses {
                if is_forbidden_ip(address.ip()) {
                    bail!("PLUGIN_NET_BLOCKED: private/loopback target");
                }
            }
            let client = pinned_client(&host, is_domain, &addresses, timeout_duration)?;
            let request = client
                .request(
                    reqwest::Method::from_bytes(method.as_bytes()).context("invalid method")?,
                    current.clone(),
                )
                .headers(headers.clone());
            let request = if let Some(body) = &body {
                request.body(body.clone())
            } else {
                request
            };
            let response = request.send().await.context("network request failed")?;
            status = response.status().as_u16();
            final_url = response.url().to_string();
            response_headers.clear();
            for (name, value) in response.headers() {
                let name = name.as_str().to_ascii_lowercase();
                if matches!(name.as_str(), "set-cookie" | "authorization" | "www-authenticate") {
                    continue;
                }
                if let Ok(value) = value.to_str() {
                    response_headers.insert(name, Value::String(value.chars().take(1_000).collect()));
                }
            }
            if matches!(status, 301 | 302 | 303 | 307 | 308) && redirect < MAX_NET_REDIRECTS {
                let Some(location) = response.headers().get(reqwest::header::LOCATION) else {
                    break;
                };
                let location = location.to_str().context("invalid redirect")?;
                let next = current.join(location).context("invalid redirect URL")?;
                let carries_credentials = params.get("secret").is_some()
                    || headers.contains_key(reqwest::header::AUTHORIZATION)
                    || headers.contains_key(reqwest::header::PROXY_AUTHORIZATION);
                if carries_credentials && origin_of(&next) != origin_of(&current) {
                    bail!("PLUGIN_NET_BLOCKED: redirect would forward credentials to another host");
                }
                current = next;
                continue;
            }
            let mut response = response;
            let limit = contract::limits().network_bytes as usize;
            while let Some(chunk) = response.chunk().await.context("network stream failed")? {
                if response_body.len() + chunk.len() > limit {
                    response_body.extend_from_slice(&chunk[..limit.saturating_sub(response_body.len())]);
                    response_truncated = true;
                    break;
                }
                response_body.extend_from_slice(&chunk);
            }
            break;
        }
        let text = String::from_utf8_lossy(&response_body).to_string();
        Ok(json!({
            "status": status,
            "url": final_url,
            "headers": response_headers,
            "body": text,
            "truncated": response_truncated,
        }))
    }

    fn validate_net_url(&self, url: &url::Url, grants: &[String]) -> Result<()> {
        let scheme_allowed = match url.scheme() {
            "https" => true,
            "http" => self.options().dev_mode,
            _ => false,
        };
        if !scheme_allowed {
            bail!("PLUGIN_NET_BLOCKED: only HTTPS is allowed");
        }
        if !url.username().is_empty() || url.password().is_some() {
            bail!("PLUGIN_NET_BLOCKED: URL credentials are not allowed");
        }
        let host = url
            .host_str()
            .and_then(permissions::canonical_net_host)
            .ok_or_else(|| anyhow::anyhow!("PLUGIN_NET_BLOCKED: URL has no host"))?;
        if matches!(
            host.as_str(),
            "localhost" | "metadata.google.internal" | "metadata" | "instance-data"
        ) || host.ends_with(".local")
            || host.ends_with(".internal")
        {
            bail!("PLUGIN_NET_BLOCKED: local/private host");
        }
        if let Ok(ip) = host.parse::<IpAddr>() {
            if is_forbidden_ip(ip) {
                bail!("PLUGIN_NET_BLOCKED: private/loopback target");
            }
        }
        if !permissions::net_host_allowed(grants, &host) {
            bail!("{ERR_PERMISSION_DENIED}: no `net:{host}` grant");
        }
        Ok(())
    }
    fn fs_path(params: &Value) -> Result<std::path::PathBuf> {
        let path = params
            .get("path")
            .and_then(Value::as_str)
            .unwrap_or_default()
            .trim();
        if path.is_empty() || path.contains('\0') {
            bail!("PLUGIN_RPC_INVALID: path is required");
        }
        let path = std::path::PathBuf::from(path);
        if !path.is_absolute() {
            bail!("PLUGIN_RPC_INVALID: filesystem paths must be absolute");
        }
        Ok(path)
    }

    /// Opens `path` and proves the handle is the file that was validated.
    ///
    /// The grant check runs on a canonical path; a symlink swapped in between
    /// that check and the open would redirect the operation. Opening first and
    /// comparing the handle with the path closes that window: Unix opens the
    /// final component with `O_NOFOLLOW` and compares `dev/ino`; elsewhere the
    /// path is re-canonicalized and the metadata compared (`std` exposes no
    /// portable file id on Windows).
    fn open_verified(path: &Path) -> Result<std::fs::File> {
        Self::open_verified_with(path, false)
    }

    /// Same identity/no-follow checks as [`Self::open_verified`], but opens for
    /// writing so `fs.write` can truncate and overwrite an existing file.
    fn open_verified_for_write(path: &Path) -> Result<std::fs::File> {
        Self::open_verified_with(path, true)
    }

    fn open_verified_with(path: &Path, writable: bool) -> Result<std::fs::File> {
        let mut options = std::fs::OpenOptions::new();
        options.read(true);
        if writable {
            options.write(true);
        }
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt as _;
            options.custom_flags(libc::O_NOFOLLOW);
        }
        let file = options
            .open(path)
            .with_context(|| format!("cannot open {}", path.display()))?;
        let after = dunce::canonicalize(path)
            .with_context(|| format!("cannot resolve {}", path.display()))?;
        if after != path {
            bail!("PLUGIN_RPC_INVALID: path changed while opening");
        }
        let handle = file.metadata()?;
        let current = std::fs::metadata(path)?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::MetadataExt as _;
            if handle.dev() != current.dev() || handle.ino() != current.ino() {
                bail!("PLUGIN_RPC_INVALID: path changed while opening");
            }
        }
        #[cfg(not(unix))]
        {
            if handle.len() != current.len() || handle.modified().ok() != current.modified().ok() {
                bail!("PLUGIN_RPC_INVALID: path changed while opening");
            }
        }
        Ok(file)
    }

    fn fs_read(&self, _plugin_id: &str, grants: &[String], params: &Value) -> Result<Value> {
        use std::io::Read as _;

        let requested = Self::fs_path(params)?;
        let path = dunce::canonicalize(&requested)
            .with_context(|| format!("cannot resolve {}", requested.display()))?;
        if !permissions::fs_path_allowed(grants, "fs.read", &path) {
            bail!("{ERR_PERMISSION_DENIED}: no `fs.read` grant matches the path");
        }
        let file = Self::open_verified(&path)?;
        let metadata = file.metadata()?;
        if !metadata.is_file() {
            bail!("PLUGIN_RPC_INVALID: path is not a file");
        }
        if metadata.len() > 10 * 1024 * 1024 {
            bail!("PLUGIN_QUOTA_FS: file exceeds 10 MiB");
        }
        // Read through the verified handle, capped even if the file grows.
        let mut bytes = Vec::new();
        file.take(10 * 1024 * 1024 + 1)
            .read_to_end(&mut bytes)
            .with_context(|| format!("cannot read {}", path.display()))?;
        if bytes.len() > 10 * 1024 * 1024 {
            bail!("PLUGIN_QUOTA_FS: file exceeds 10 MiB");
        }
        let (content, base64) = match String::from_utf8(bytes.clone()) {
            Ok(text) => (text, None),
            Err(_) => {
                use base64::Engine as _;
                (
                    String::new(),
                    Some(base64::engine::general_purpose::STANDARD.encode(bytes)),
                )
            }
        };
        Ok(json!({
            "path": path.to_string_lossy(),
            "content": content,
            "base64": base64,
            "size": metadata.len(),
        }))
    }

    fn fs_write(&self, _plugin_id: &str, grants: &[String], params: &Value) -> Result<Value> {
        use std::io::Write as _;

        let requested = Self::fs_path(params)?;
        let parent = requested
            .parent()
            .ok_or_else(|| anyhow::anyhow!("PLUGIN_RPC_INVALID: path has no parent"))?;
        // `dunce` drops the Windows verbatim prefix (`\\?\`) that would never
        // match a glob grant written as `C:/work/**`.
        let parent = dunce::canonicalize(parent)
            .with_context(|| format!("cannot resolve {}", parent.display()))?;
        let name = requested
            .file_name()
            .ok_or_else(|| anyhow::anyhow!("PLUGIN_RPC_INVALID: path has no file name"))?;
        let path = parent.join(name);
        if !permissions::fs_path_allowed(grants, "fs.write", &path) {
            bail!("{ERR_PERMISSION_DENIED}: no `fs.write` grant matches the path");
        }
        let content = params
            .get("content")
            .and_then(Value::as_str)
            .ok_or_else(|| anyhow::anyhow!("PLUGIN_RPC_INVALID: content is required"))?;
        if content.len() > 2 * 1024 * 1024 {
            bail!("PLUGIN_QUOTA_FS: write exceeds 2 MiB");
        }
        // Open first, then write through the handle: a symlink swapped in after
        // the grant check cannot redirect the write to another tree.
        let mut file = match std::fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&path)
        {
            Ok(file) => file,
            Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => {
                // Existing file: verify the handle is the path that passed the
                // grant check, then truncate through the writable handle.
                let file = Self::open_verified_for_write(&path)?;
                file.set_len(0)?;
                file
            }
            Err(error) => {
                return Err(error).with_context(|| format!("cannot create {}", path.display()));
            }
        };
        file.write_all(content.as_bytes())
            .with_context(|| format!("cannot write {}", path.display()))?;
        Ok(json!({ "path": path.to_string_lossy(), "bytes": content.len() }))
    }

    fn fs_list(&self, _plugin_id: &str, grants: &[String], params: &Value) -> Result<Value> {
        let requested = Self::fs_path(params)?;
        let path = dunce::canonicalize(&requested)
            .with_context(|| format!("cannot resolve {}", requested.display()))?;
        if !permissions::fs_path_allowed(grants, "fs.read", &path) {
            bail!("{ERR_PERMISSION_DENIED}: no `fs.read` grant matches the path");
        }
        if !path.is_dir() {
            bail!("PLUGIN_RPC_INVALID: path is not a directory");
        }
        let mut entries = Vec::new();
        let dir = std::fs::read_dir(&path)?;
        // Re-resolve after opening the directory: a swapped component would
        // otherwise list a tree that never passed the grant check.
        let after = dunce::canonicalize(&path)
            .with_context(|| format!("cannot resolve {}", path.display()))?;
        if after != path {
            bail!("PLUGIN_RPC_INVALID: path changed while listing");
        }
        for entry in dir.flatten().take(500) {
            // Never follow a link while listing: its target was not granted.
            let Ok(file_type) = entry.file_type() else {
                continue;
            };
            if file_type.is_symlink() {
                continue;
            }
            let metadata = entry.metadata().ok();
            entries.push(json!({
                "name": entry.file_name().to_string_lossy(),
                "directory": metadata.as_ref().is_some_and(|metadata| metadata.is_dir()),
                "size": metadata.map(|metadata| metadata.len()).unwrap_or(0),
            }));
        }
        entries.sort_by(|left, right| {
            left["name"]
                .as_str()
                .unwrap_or_default()
                .cmp(right["name"].as_str().unwrap_or_default())
        });
        Ok(json!({ "path": path.to_string_lossy(), "entries": entries }))
    }
}

pub fn is_forbidden_ip(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(ip) => is_forbidden_v4(ip),
        IpAddr::V6(ip) => {
            // IPv4-mapped (`::ffff:127.0.0.1`) and IPv4-compatible (`::127.0.0.1`)
            // addresses reach the same v4 host.
            if let Some(v4) = ip.to_ipv4_mapped().or_else(|| ip.to_ipv4()) {
                return is_forbidden_v4(v4);
            }
            let segments = ip.segments();
            // NAT64 well-known prefix 64:ff9b::/96 and 6to4 2002::/16 embed IPv4.
            if segments[0] == 0x0064
                && segments[1] == 0xff9b
                && segments[2..6] == [0, 0, 0, 0]
            {
                return is_forbidden_v4(Ipv4Addr::new(
                    (segments[6] >> 8) as u8,
                    segments[6] as u8,
                    (segments[7] >> 8) as u8,
                    segments[7] as u8,
                ));
            }
            if segments[0] == 0x2002 {
                return is_forbidden_v4(Ipv4Addr::new(
                    (segments[1] >> 8) as u8,
                    segments[1] as u8,
                    (segments[2] >> 8) as u8,
                    segments[2] as u8,
                ));
            }
            ip.is_loopback()
                || ip.is_unspecified()
                || ip.is_unique_local()
                || ip.is_unicast_link_local()
                || ip.is_multicast()
                // Deprecated site-local fec0::/10, discard-only 100::/64,
                // documentation 2001:db8::/32 and Teredo 2001::/32.
                || (segments[0] & 0xffc0) == 0xfec0
                || (segments[0] == 0x0100 && segments[1] == 0 && segments[2] == 0 && segments[3] == 0)
                || (segments[0] == 0x2001 && segments[1] == 0x0db8)
                || (segments[0] == 0x2001 && segments[1] == 0x0000)
        }
    }
}

fn is_forbidden_v4(ip: Ipv4Addr) -> bool {
    let octets = ip.octets();
    ip.is_private()
        || ip.is_loopback()
        || ip.is_link_local()
        || ip.is_broadcast()
        || ip.is_documentation()
        || ip.is_unspecified()
        || ip.is_multicast()
        || octets[0] == 0
        // Carrier-grade NAT 100.64.0.0/10.
        || (octets[0] == 100 && (64..=127).contains(&octets[1]))
        // IETF protocol assignments 192.0.0.0/24, deprecated 6to4 relay
        // 192.88.99.0/24, benchmarking 198.18.0.0/15 and reserved 240.0.0.0/4.
        || (octets[0] == 192 && octets[1] == 0 && octets[2] == 0)
        || (octets[0] == 192 && octets[1] == 88 && octets[2] == 99)
        || (octets[0] == 198 && (18..=19).contains(&octets[1]))
        || octets[0] >= 240
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn private_addresses_are_rejected() {
        for raw in ["127.0.0.1", "10.0.0.2", "192.168.1.2", "169.254.1.1", "0.0.0.0", "::1"] {
            assert!(is_forbidden_ip(raw.parse().unwrap()), "{raw}");
        }
        assert!(!is_forbidden_ip("8.8.8.8".parse().unwrap()));
    }

    #[test]
    fn params_size_counts_serialized_bytes() {
        assert!(params_size(&json!({"a": "b"})).unwrap() > 0);
    }

    #[test]
    fn handled_methods_match_the_contract() {
        let mut handled = HANDLED_METHODS.to_vec();
        handled.sort_unstable();
        let mut declared = crate::plugins::contract_generated::RPC_METHODS.to_vec();
        declared.sort_unstable();
        assert_eq!(handled, declared, "plugin_rpc dispatch and contract diverge");
    }

    #[test]
    fn redirect_origin_keeps_scheme_host_and_port() {
        let base = url::Url::parse("https://api.example.com/v1").unwrap();
        let same = url::Url::parse("https://api.example.com/v2").unwrap();
        let other_port = url::Url::parse("https://api.example.com:8443/v2").unwrap();
        assert_eq!(origin_of(&base), origin_of(&same));
        assert_ne!(origin_of(&base), origin_of(&other_port));
    }

    #[cfg(unix)]
    #[test]
    fn fs_open_rejects_a_symlink() {
        use std::os::unix::fs::symlink;

        let dir = tempfile::tempdir().expect("tempdir");
        let secret = dir.path().join("secret.txt");
        std::fs::write(&secret, b"secret").expect("write secret");
        let link = dir.path().join("swap.txt");
        symlink(&secret, &link).expect("symlink");

        let error = PluginManager::open_verified(&link)
            .expect_err("opening through a symlink must fail");
        assert!(!error.to_string().is_empty());
    }
}
