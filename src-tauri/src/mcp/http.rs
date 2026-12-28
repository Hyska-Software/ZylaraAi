//! Streamable HTTP MCP transport (legacy 2025-xx sessions + modern 2026-07-28).
//!
//! One POST per JSON-RPC message; responses are JSON or request-scoped SSE.
//! The transport detects the server era (modern vs legacy), negotiates the
//! protocol version, attaches OAuth/static headers and serializes/parses SSE.

use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Arc;
use std::time::Duration;

use futures_util::StreamExt;
use parking_lot::{Mutex, RwLock};
use serde_json::{json, Value};
use tokio_util::sync::CancellationToken;
use url::Url;

use super::auth::McpOAuthManager;
use super::error::{protocol_failure, RpcCallError, RpcFailure};
use super::protocol::{
    self, is_header_mismatch_error, is_missing_capability_error, is_unsupported_protocol_error,
    next_legacy_index, select_modern_version, server_supported_versions, NegotiatedProtocol,
    LEGACY_PROTOCOL_VERSIONS, MCP_METHOD_HEADER, MCP_NAME_HEADER, MODERN_PROTOCOL_VERSION,
    PROTOCOL_VERSION_HEADER,
};
use super::stdio::{HandshakeResult, REQUEST_TIMEOUT};
use super::McpServerConfig;

const MAX_BODY_BYTES: usize = 4 * 1024 * 1024;
const MAX_SSE_BUFFER: usize = 4 * 1024 * 1024;
const MAX_SSE_EVENTS: usize = 10_000;

/// Dedicated MCP HTTP/OAuth client. Never follows redirects so bearer tokens
/// cannot leak cross-origin.
pub(crate) fn build_http_client() -> reqwest::Client {
    reqwest::Client::builder()
        .user_agent(concat!("Zylara/", env!("CARGO_PKG_VERSION")))
        .connect_timeout(Duration::from_secs(20))
        .pool_idle_timeout(Duration::from_secs(60))
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .expect("failed to build MCP HTTP client")
}

pub(crate) fn validate_http_endpoint(raw: &str) -> Result<Url, String> {
    let url = Url::parse(raw.trim()).map_err(|_| "MCP_INVALID: invalid server URL".to_string())?;
    if !url.username().is_empty() || url.password().is_some() {
        return Err("MCP_INVALID: server URL must not include credentials".to_string());
    }
    if url.fragment().is_some() {
        return Err("MCP_INVALID: server URL must not include a fragment".to_string());
    }
    let scheme = url.scheme();
    let loopback = matches!(
        url.host_str(),
        Some("localhost") | Some("127.0.0.1") | Some("::1") | Some("[::1]")
    );
    if scheme != "https" && !(scheme == "http" && loopback) {
        return Err("MCP_INVALID: server URL must use https (http allowed only on loopback)".to_string());
    }
    Ok(url)
}

struct RawResponse {
    status: reqwest::StatusCode,
    content_type: String,
    session_id: Option<String>,
    body: Vec<u8>,
}

pub(crate) struct HttpTransport {
    http: reqwest::Client,
    endpoint: Url,
    server_name: String,
    static_headers: Vec<(String, String)>,
    oauth: Option<Arc<McpOAuthManager>>,
    session_id: Mutex<Option<String>>,
    protocol: RwLock<Option<NegotiatedProtocol>>,
    next_id: AtomicU64,
    tools_changed: AtomicBool,
    alive: AtomicBool,
}

impl HttpTransport {
    pub(crate) fn new(
        config: &McpServerConfig,
        http: reqwest::Client,
        static_headers: Vec<(String, String)>,
        oauth: Option<Arc<McpOAuthManager>>,
    ) -> Result<Self, String> {
        let raw = config
            .url
            .as_deref()
            .ok_or_else(|| "MCP_INVALID: http transport requires a URL".to_string())?;
        let endpoint = validate_http_endpoint(raw)?;
        Ok(Self {
            http,
            endpoint,
            server_name: config.name.clone(),
            static_headers,
            oauth,
            session_id: Mutex::new(None),
            protocol: RwLock::new(None),
            next_id: AtomicU64::new(1),
            tools_changed: AtomicBool::new(false),
            alive: AtomicBool::new(true),
        })
    }

    fn has_static_auth(&self) -> bool {
        self.static_headers
            .iter()
            .any(|(name, _)| name.eq_ignore_ascii_case("authorization"))
    }

    pub(crate) fn is_alive(&self) -> bool {
        self.alive.load(Ordering::Relaxed)
    }

    pub(crate) fn take_tools_changed(&self) -> bool {
        self.tools_changed.swap(false, Ordering::Relaxed)
    }

    pub(crate) fn stderr_tail(&self) -> Vec<String> {
        Vec::new()
    }

    pub(crate) fn protocol(&self) -> Option<NegotiatedProtocol> {
        self.protocol.read().clone()
    }

    /// Shutdown sends a best-effort DELETE for legacy sessions.
    pub(crate) fn shutdown(&self) {
        self.alive.store(false, Ordering::Relaxed);
        let Some(session) = self.session_id.lock().clone() else {
            return;
        };
        let Some(protocol) = self.protocol() else {
            return;
        };
        let http = self.http.clone();
        let endpoint = self.endpoint.clone();
        let headers = self
            .request_headers(Some(&protocol), "DELETE", None, &[]) // no auth token refresh in shutdown
            .unwrap_or_default();
        let _ = tokio::runtime::Handle::try_current().map(|handle| {
            handle.spawn(async move {
                let mut request = http.delete(endpoint);
                for (name, value) in headers {
                    request = request.header(name, value);
                }
                let _ = request
                    .header("Mcp-Session-Id", session)
                    .timeout(Duration::from_secs(5))
                    .send()
                    .await;
            });
        });
    }

    fn request_headers(
        &self,
        protocol: Option<&NegotiatedProtocol>,
        method: &str,
        params: Option<&Value>,
        extra_headers: &[(String, String)],
    ) -> Result<Vec<(String, String)>, String> {
        let mut headers: Vec<(String, String)> = vec![
            (
                "Accept".to_string(),
                "application/json, text/event-stream".to_string(),
            ),
            ("Content-Type".to_string(), "application/json".to_string()),
        ];
        for (name, value) in &self.static_headers {
            if !name.eq_ignore_ascii_case("accept")
                && !name.eq_ignore_ascii_case("content-type")
            {
                headers.push((name.clone(), value.clone()));
            }
        }
        if let Some(protocol) = protocol {
            if let Some(value) = protocol::protocol_header_value(protocol) {
                headers.push((PROTOCOL_VERSION_HEADER.to_string(), value.to_string()));
            }
            if protocol.is_modern() {
                headers.push((MCP_METHOD_HEADER.to_string(), method.to_string()));
                if let Some(params) = params {
                    if let Some(name) = protocol::mcp_name_from_params(method, params) {
                        headers.push((MCP_NAME_HEADER.to_string(), protocol::encode_mcp_name(&name)));
                    }
                }
            }
        }
        for (name, value) in extra_headers {
            headers.retain(|(existing, _)| !existing.eq_ignore_ascii_case(name));
            headers.push((name.clone(), value.clone()));
        }
        if let Some(session) = self.session_id.lock().clone() {
            headers.push(("Mcp-Session-Id".to_string(), session));
        }
        Ok(headers)
    }

    async fn bearer(&self, force_refresh: bool) -> Option<String> {
        if self.has_static_auth() {
            return None;
        }
        let oauth = self.oauth.as_ref()?;
        if force_refresh {
            oauth
                .force_refresh(&self.server_name)
                .await
                .ok()
                .flatten()
        } else {
            oauth.bearer_token(&self.server_name).await
        }
    }

    async fn send_authorized(
        &self,
        protocol: Option<&NegotiatedProtocol>,
        method: &str,
        params: Option<&Value>,
        extra_headers: &[(String, String)],
        body: &Value,
    ) -> Result<reqwest::Response, RpcFailure> {
        let headers = self
            .request_headers(protocol, method, params, extra_headers)
            .map_err(RpcFailure::Transport)?;
        let mut attempt = 0usize;
        loop {
            let mut request = self.http.post(self.endpoint.clone());
            for (name, value) in &headers {
                request = request.header(name, value);
            }
            if !self.has_static_auth() {
                if let Some(token) = self.bearer(attempt > 0).await {
                    request = request.header(
                        reqwest::header::AUTHORIZATION,
                        format!("Bearer {token}"),
                    );
                }
            }
            let response = request
                .json(body)
                .timeout(REQUEST_TIMEOUT)
                .send()
                .await
                .map_err(|error| RpcFailure::Transport(format!("MCP_HTTP: {error}")))?;
            let status = response.status();
            let challenge = response
                .headers()
                .get(reqwest::header::WWW_AUTHENTICATE)
                .and_then(|value| value.to_str().ok())
                .map(str::to_string);
            let insufficient_scope = status == reqwest::StatusCode::FORBIDDEN
                && challenge
                    .as_deref()
                    .is_some_and(|value| value.to_ascii_lowercase().contains("insufficient_scope"));
            if status == reqwest::StatusCode::UNAUTHORIZED || insufficient_scope {
                if attempt == 0 && self.oauth.is_some() && !self.has_static_auth() {
                    attempt = 1;
                    // Refresh the token and retry once; headers don't include auth.
                    continue;
                }
                return Err(RpcFailure::AuthRequired { challenge });
            }
            return Ok(response);
        }
    }

    async fn send_raw(
        &self,
        protocol: Option<&NegotiatedProtocol>,
        method: &str,
        params: Option<&Value>,
        extra_headers: &[(String, String)],
        body: &Value,
    ) -> Result<RawResponse, RpcFailure> {
        let response = self
            .send_authorized(protocol, method, params, extra_headers, body)
            .await?;
        let status = response.status();
        let content_type = response
            .headers()
            .get(reqwest::header::CONTENT_TYPE)
            .and_then(|value| value.to_str().ok())
            .unwrap_or_default()
            .to_ascii_lowercase();
        let session_id = response
            .headers()
            .get("mcp-session-id")
            .and_then(|value| value.to_str().ok())
            .map(str::to_string);
        let bytes = response
            .bytes()
            .await
            .map_err(|error| RpcFailure::Transport(format!("MCP_HTTP: {error}")))?;
        if bytes.len() > MAX_BODY_BYTES {
            return Err(RpcFailure::Transport(
                "MCP_HTTP: response exceeds size limit".to_string(),
            ));
        }
        Ok(RawResponse {
            status,
            content_type,
            session_id,
            body: bytes.to_vec(),
        })
    }

    /// Dual-era HTTP handshake.
    pub(crate) async fn handshake(&self, server_name: &str) -> Result<HandshakeResult, String> {
        let modern_protocol = NegotiatedProtocol::modern(MODERN_PROTOCOL_VERSION);
        let params = protocol::with_request_meta(json!({}), MODERN_PROTOCOL_VERSION);
        let id = self.next_id.fetch_add(1, Ordering::Relaxed);
        let body = json!({
            "jsonrpc": "2.0",
            "id": id,
            "method": "server/discover",
            "params": params,
        });
        let raw = self
            .send_raw(Some(&modern_protocol), "server/discover", Some(&params), &[], &body)
            .await
            .map_err(|failure| init_error(server_name, failure))?;
        match self.interpret_discover_response(server_name, &modern_protocol, &raw, id).await {
            Ok(Some(result)) => return Ok(result),
            Ok(None) => {
                // Legacy fallback is handled below.
            }
            Err(error) => return Err(error),
        }
        self.legacy_handshake(server_name).await
    }

    async fn interpret_discover_response(
        &self,
        server_name: &str,
        protocol_used: &NegotiatedProtocol,
        raw: &RawResponse,
        id: u64,
    ) -> Result<Option<HandshakeResult>, String> {
        let status = raw.status;
        let parsed = parse_body_messages(&raw.body, &raw.content_type);
        if status.is_success() {
            let message = match parsed {
                Ok(messages) => messages.into_iter().find(|message| {
                    message.get("id").and_then(Value::as_u64) == Some(id)
                        || message.get("result").is_some()
                        || message.get("error").is_some()
                }),
                Err(error) => return Err(format!("MCP_INIT: `{server_name}`: MCP_PROTOCOL: {error}")),
            };
            let Some(message) = message else {
                return Err(format!(
                    "MCP_INIT: `{server_name}`: MCP_PROTOCOL: server/discover returned no JSON-RPC response"
                ));
            };
            if let Some(error) = message.get("error").cloned() {
                return self
                    .handle_discover_error(server_name, protocol_used, &error, id)
                    .await;
            }
            let result = message.get("result").cloned().unwrap_or(Value::Null);
            return match modern_from_discover(server_name, result) {
                Ok(handshake) => Ok(Some(handshake)),
                Err(error) => Err(error),
            };
        }

        // Non-2xx: modern servers return 400 with a recognized JSON-RPC error;
        // anything else (empty body, non-modern JSON-RPC error, 404/405) means
        // the server is legacy, per Streamable HTTP backward compatibility.
        if let Ok(messages) = parsed {
            if let Some(error) = messages
                .iter()
                .find_map(|message| message.get("error"))
                .cloned()
            {
                return self
                    .handle_discover_error(server_name, protocol_used, &error, id)
                    .await;
            }
        }
        Ok(None)
    }

    /// Returns `Ok(Some(handshake))` when a modern retry succeeded, `Ok(None)`
    /// for non-modern errors (legacy fallback), or `Err` for a definitive
    /// modern negotiation failure.
    async fn handle_discover_error(
        &self,
        server_name: &str,
        protocol_used: &NegotiatedProtocol,
        error: &Value,
        id: u64,
    ) -> Result<Option<HandshakeResult>, String> {
        if is_unsupported_protocol_error(error) {
            let supported = server_supported_versions(error).unwrap_or_default();
            if let Some(version) = select_modern_version(&supported) {
                if version != protocol_used.version {
                    return self
                        .retry_discover_modern(server_name, version, id)
                        .await
                        .map(Some);
                }
            }
            return Err(format!(
                "MCP_INIT: `{server_name}`: MCP_PROTOCOL: server does not support {MODERN_PROTOCOL_VERSION} (server supports: {})",
                supported.join(", ")
            ));
        }
        if is_missing_capability_error(error) {
            let caps = protocol::missing_capabilities(error).unwrap_or_default();
            return Err(format!(
                "MCP_INIT: `{server_name}`: MCP_CAPABILITY_REQUIRED: server requires client capabilities: {}",
                caps.join(", ")
            ));
        }
        if is_header_mismatch_error(error) {
            return Err(format!(
                "MCP_INIT: `{server_name}`: MCP_PROTOCOL: header validation failed: {}",
                protocol::summarize_error(error)
            ));
        }
        Ok(None)
    }

    async fn retry_discover_modern(
        &self,
        server_name: &str,
        version: &str,
        _previous_id: u64,
    ) -> Result<HandshakeResult, String> {
        let protocol_used = NegotiatedProtocol::modern(version);
        let params = protocol::with_request_meta(json!({}), version);
        let id = self.next_id.fetch_add(1, Ordering::Relaxed);
        let body = json!({
            "jsonrpc": "2.0",
            "id": id,
            "method": "server/discover",
            "params": params,
        });
        let raw = self
            .send_raw(Some(&protocol_used), "server/discover", Some(&params), &[], &body)
            .await
            .map_err(|failure| init_error(server_name, failure))?;
        let messages = parse_body_messages(&raw.body, &raw.content_type)
            .map_err(|error| format!("MCP_INIT: `{server_name}`: MCP_PROTOCOL: {error}"))?;
        let message = messages
            .into_iter()
            .find(|message| message.get("id").and_then(Value::as_u64) == Some(id))
            .ok_or_else(|| format!("MCP_INIT: `{server_name}`: MCP_PROTOCOL: no response to server/discover"))?;
        if let Some(error) = message.get("error") {
            return Err(format!(
                "MCP_INIT: `{server_name}`: MCP_PROTOCOL: {}",
                protocol::summarize_error(error)
            ));
        }
        modern_from_discover(server_name, message.get("result").cloned().unwrap_or(Value::Null))
    }

    async fn legacy_handshake(&self, server_name: &str) -> Result<HandshakeResult, String> {
        let mut index = 0usize;
        let mut tried: Vec<&'static str> = Vec::new();
        let mut last_error: Option<String> = None;
        while index < LEGACY_PROTOCOL_VERSIONS.len() {
            let version = LEGACY_PROTOCOL_VERSIONS[index];
            tried.push(version);
            let candidate = NegotiatedProtocol::legacy(version);
            let params = json!({
                "protocolVersion": version,
                "capabilities": {},
                "clientInfo": protocol::client_info(),
            });
            let id = self.next_id.fetch_add(1, Ordering::Relaxed);
            let body = json!({
                "jsonrpc": "2.0",
                "id": id,
                "method": "initialize",
                "params": params,
            });
            let raw = match self
                .send_raw(Some(&candidate), "initialize", Some(&params), &[], &body)
                .await
            {
                Ok(raw) => raw,
                Err(failure) => return Err(init_error(server_name, failure)),
            };
            if !raw.status.is_success() {
                if let Ok(messages) = parse_body_messages(&raw.body, &raw.content_type) {
                    if let Some(error) = messages.iter().find_map(|message| message.get("error")).cloned() {
                        if is_unsupported_protocol_error(&error) {
                            let supported = server_supported_versions(&error);
                            last_error = Some(error.to_string());
                            if let Some(next) = next_legacy_index(index, supported.as_deref(), &tried) {
                                index = next;
                                continue;
                            }
                            break;
                        }
                        if is_missing_capability_error(&error) {
                            let caps = protocol::missing_capabilities(&error).unwrap_or_default();
                            return Err(format!(
                                "MCP_INIT: `{server_name}`: MCP_CAPABILITY_REQUIRED: {}",
                                caps.join(", ")
                            ));
                        }
                        return Err(format!(
                            "MCP_INIT: `{server_name}`: {}",
                            protocol_failure(error).into_message()
                        ));
                    }
                }
                return Err(format!(
                    "MCP_INIT: `{server_name}`: MCP_HTTP: HTTP {} during initialize (Streamable HTTP required; HTTP+SSE is not supported)",
                    raw.status.as_u16()
                ));
            }
            let messages = parse_body_messages(&raw.body, &raw.content_type)
                .map_err(|error| format!("MCP_INIT: `{server_name}`: MCP_PROTOCOL: {error}"))?;
            let message = messages
                .into_iter()
                .find(|message| message.get("id").and_then(Value::as_u64) == Some(id))
                .ok_or_else(|| format!("MCP_INIT: `{server_name}`: MCP_PROTOCOL: initialize returned no response"))?;
            if let Some(error) = message.get("error") {
                if is_unsupported_protocol_error(error) {
                    let supported = server_supported_versions(error);
                    last_error = Some(error.to_string());
                    if let Some(next) = next_legacy_index(index, supported.as_deref(), &tried) {
                        index = next;
                        continue;
                    }
                    break;
                }
                return Err(format!(
                    "MCP_INIT: `{server_name}`: {}",
                    protocol_failure(error.clone()).into_message()
                ));
            }
            let result = message.get("result").cloned().unwrap_or(Value::Null);
            let selected = match result.get("protocolVersion") {
                Some(Value::String(value)) => Some(value.trim().to_string()),
                Some(Value::Null) | None => None,
                Some(_) => {
                    return Err(format!(
                        "MCP_INIT: `{server_name}`: MCP_PROTOCOL: initialize returned an invalid protocolVersion"
                    ));
                }
            };
            let negotiated = match selected {
                Some(value) if LEGACY_PROTOCOL_VERSIONS.contains(&value.as_str()) => value,
                Some(value) => {
                    return Err(format!(
                        "MCP_INIT: `{server_name}`: MCP_PROTOCOL: server selected unsupported protocol version `{value}` (client supports: {})",
                        LEGACY_PROTOCOL_VERSIONS.join(", ")
                    ));
                }
                None => version.to_string(),
            };
            let protocol_used = NegotiatedProtocol::legacy(negotiated);
            *self.protocol.write() = Some(protocol_used.clone());
            *self.session_id.lock() = raw.session_id.clone();
            // Required initialized notification (notification POST returns 202).
            let notify_body = json!({
                "jsonrpc": "2.0",
                "method": "notifications/initialized",
                "params": {},
            });
            let _ = self
                .send_raw(
                    Some(&protocol_used),
                    "notifications/initialized",
                    None,
                    &[],
                    &notify_body,
                )
                .await;
            let capabilities = result.get("capabilities").cloned().unwrap_or_else(|| json!({}));
            let server_info = result.get("serverInfo").cloned();
            let instructions = result
                .get("instructions")
                .and_then(Value::as_str)
                .map(str::to_string);
            return Ok(HandshakeResult {
                protocol: protocol_used,
                server_info,
                capabilities,
                instructions,
            });
        }
        Err(format!(
            "MCP_INIT: `{server_name}`: MCP_PROTOCOL: no mutually supported protocol version (client: {}; tried: {}): {}",
            LEGACY_PROTOCOL_VERSIONS.join(", "),
            tried.join(", "),
            last_error.unwrap_or_else(|| "server rejected initialize".to_string()),
        ))
    }

    /// Sends one JSON-RPC request over Streamable HTTP.
    pub(crate) async fn request(
        &self,
        protocol_used: &NegotiatedProtocol,
        method: &str,
        params: Value,
        extra_headers: &[(String, String)],
        cancel: Option<&CancellationToken>,
    ) -> Result<Value, RpcCallError> {
        let cancelled = || {
            RpcCallError::Rpc(RpcFailure::Transport(
                "MCP_CANCELLED: request cancelled".to_string(),
            ))
        };
        // A tool call may have side effects as soon as the server receives it.
        if cancel.is_some_and(CancellationToken::is_cancelled) {
            return Err(cancelled());
        }

        let id = self.next_id.fetch_add(1, Ordering::Relaxed);
        let body = json!({
            "jsonrpc": "2.0",
            "id": id,
            "method": method,
            "params": params,
        });
        let response = self
            .send_authorized(
                Some(protocol_used),
                method,
                Some(&params),
                extra_headers,
                &body,
            )
            .await
            .map_err(RpcCallError::Rpc)?;
        let status = response.status();
        let content_type = response
            .headers()
            .get(reqwest::header::CONTENT_TYPE)
            .and_then(|value| value.to_str().ok())
            .unwrap_or_default()
            .to_ascii_lowercase();
        let work = async {
            if content_type.contains("text/event-stream") {
                self.consume_sse_response(response, id).await
            } else {
                let bytes = response
                    .bytes()
                    .await
                    .map_err(|error| RpcCallError::Rpc(RpcFailure::Transport(format!("MCP_HTTP: {error}"))))?;
                if bytes.len() > MAX_BODY_BYTES {
                    return Err(RpcCallError::Rpc(RpcFailure::Transport(
                        "MCP_HTTP: response exceeds size limit".to_string(),
                    )));
                }
                let messages = parse_body_messages(&bytes, &content_type)
                    .map_err(|error| RpcCallError::Rpc(RpcFailure::Transport(format!("MCP_HTTP: {error}"))))?;
                let message = messages
                    .into_iter()
                    .find(|message| message.get("id").and_then(Value::as_u64) == Some(id))
                    .ok_or_else(|| RpcCallError::Rpc(RpcFailure::Transport(
                        format!("MCP_HTTP: HTTP {} without a JSON-RPC response for id {id}", status.as_u16()),
                    )))?;
                response_to_result(message)
            }
        };
        let result = match cancel {
            Some(cancel) => tokio::select! {
                biased;
                _ = cancel.cancelled() => return Err(cancelled()),
                result = tokio::time::timeout(REQUEST_TIMEOUT, work) => match result {
                    Ok(result) => result,
                    Err(_) => return Err(RpcCallError::Timeout { method: method.to_string(), seconds: REQUEST_TIMEOUT.as_secs() }),
                },
            },
            None => match tokio::time::timeout(REQUEST_TIMEOUT, work).await {
                Ok(result) => result,
                Err(_) => return Err(RpcCallError::Timeout { method: method.to_string(), seconds: REQUEST_TIMEOUT.as_secs() }),
            },
        };
        result
    }

    async fn consume_sse_response(
        &self,
        response: reqwest::Response,
        expected_id: u64,
    ) -> Result<Value, RpcCallError> {
        let mut parser = SseParser::default();
        let mut stream = response.bytes_stream();
        let mut events = 0usize;
        while let Some(chunk) = stream.next().await {
            let chunk = chunk.map_err(|error| {
                RpcCallError::Rpc(RpcFailure::Transport(format!("MCP_HTTP: {error}")))
            })?;
            for message in parser
                .push(chunk.as_ref())
                .map_err(|error| RpcCallError::Rpc(RpcFailure::Transport(format!("MCP_HTTP: {error}"))))?
            {
                events += 1;
                if events > MAX_SSE_EVENTS {
                    return Err(RpcCallError::Rpc(RpcFailure::Transport(
                        "MCP_HTTP: too many SSE events".to_string(),
                    )));
                }
                if self.handle_stream_message(&message)? {
                    if message.get("id").and_then(Value::as_u64) == Some(expected_id) {
                        return response_to_result(message);
                    }
                }
            }
        }
        for message in parser
            .finish()
            .map_err(|error| RpcCallError::Rpc(RpcFailure::Transport(format!("MCP_HTTP: {error}"))))?
        {
            if self.handle_stream_message(&message)? {
                if message.get("id").and_then(Value::as_u64) == Some(expected_id) {
                    return response_to_result(message);
                }
            }
        }
        Err(RpcCallError::Rpc(RpcFailure::Transport(
            "MCP_UNAVAILABLE: SSE stream closed without a response".to_string(),
        )))
    }

    /// Returns true when the message is a response (with an id); notifications
    /// are handled here (list_changed invalidates caches).
    fn handle_stream_message(&self, message: &Value) -> Result<bool, RpcCallError> {
        if message.get("method").is_some() {
            if message.get("id").is_some() {
                // We advertise no client capabilities; ignore server requests.
            } else if message.get("method").and_then(Value::as_str)
                == Some("notifications/tools/list_changed")
            {
                self.tools_changed.store(true, Ordering::Relaxed);
            }
            return Ok(false);
        }
        Ok(true)
    }

    pub(crate) async fn notify(
        &self,
        protocol_used: &NegotiatedProtocol,
        method: &str,
        params: Value,
    ) -> Result<(), RpcFailure> {
        let body = json!({
            "jsonrpc": "2.0",
            "method": method,
            "params": params,
        });
        let raw = self
            .send_raw(Some(protocol_used), method, None, &[], &body)
            .await?;
        if raw.status.is_success() {
            Ok(())
        } else {
            Err(RpcFailure::Transport(format!(
                "MCP_HTTP: notification failed with HTTP {}",
                raw.status.as_u16()
            )))
        }
    }
}

fn init_error(server_name: &str, failure: RpcFailure) -> String {
    match failure {
        RpcFailure::AuthRequired { .. } => format!(
            "MCP_AUTH_REQUIRED: `{server_name}` requires OAuth authentication"
        ),
        other => format!("MCP_INIT: `{server_name}`: {}", other.into_message()),
    }
}

fn modern_from_discover(server_name: &str, result: Value) -> Result<HandshakeResult, String> {
    let supported: Vec<String> = result
        .get("supportedVersions")
        .and_then(Value::as_array)
        .map(|items| items.iter().filter_map(Value::as_str).map(str::to_string).collect())
        .unwrap_or_default();
    let version = select_modern_version(&supported).ok_or_else(|| {
        format!(
            "MCP_INIT: `{server_name}`: MCP_PROTOCOL: server/discover did not offer {MODERN_PROTOCOL_VERSION} (server supports: {})",
            supported.join(", ")
        )
    })?;
    let capabilities = result.get("capabilities").cloned().unwrap_or_else(|| json!({}));
    let server_info = result
        .pointer("/_meta/io.modelcontextprotocol/serverInfo")
        .or_else(|| result.get("serverInfo"))
        .cloned();
    let instructions = result
        .get("instructions")
        .and_then(Value::as_str)
        .map(str::to_string);
    Ok(HandshakeResult {
        protocol: NegotiatedProtocol::modern(version),
        server_info,
        capabilities,
        instructions,
    })
}

/// Parses a JSON response body or an SSE body into JSON-RPC messages.
fn parse_body_messages(body: &[u8], content_type: &str) -> Result<Vec<Value>, String> {
    if body.is_empty() {
        return Ok(Vec::new());
    }
    if content_type.contains("text/event-stream") {
        let mut parser = SseParser::default();
        let mut out = parser.push(body)?;
        out.extend(parser.finish()?);
        return Ok(out);
    }
    let value: Value = serde_json::from_slice(body)
        .map_err(|error| format!("invalid JSON response: {error}"))?;
    Ok(match value {
        Value::Array(items) => items,
        other => vec![other],
    })
}

fn response_to_result(message: Value) -> Result<Value, RpcCallError> {
    if let Some(error) = message.get("error") {
        return Err(RpcCallError::Rpc(protocol_failure(error.clone())));
    }
    let result = message.get("result").cloned().unwrap_or(Value::Null);
    match result.get("resultType").and_then(Value::as_str) {
        Some("input_required") => Err(RpcCallError::Rpc(RpcFailure::InputRequired(result))),
        Some("complete") | None => Ok(result),
        Some(other) => Err(RpcCallError::Rpc(RpcFailure::Protocol(json!({
            "code": -32603,
            "message": format!("unrecognized resultType `{other}`"),
        })))),
    }
}

/// Incremental Server-Sent Events parser: emits parsed JSON payloads from
/// `data:` lines; comments (`:`), `event:`, `id:` and `retry:` are ignored.
#[derive(Default)]
struct SseParser {
    buffer: Vec<u8>,
}

impl SseParser {
    fn push(&mut self, chunk: &[u8]) -> Result<Vec<Value>, String> {
        self.buffer.extend_from_slice(chunk);
        let mut out = Vec::new();
        loop {
            let Some((index, separator_len)) = find_event_boundary(&self.buffer) else {
                break;
            };
            let event = self.buffer[..index].to_vec();
            self.buffer.drain(..index + separator_len);
            if let Some(value) = parse_sse_block(&event)? {
                out.push(value);
            }
        }
        if self.buffer.len() > MAX_SSE_BUFFER {
            return Err("SSE event exceeds size limit".to_string());
        }
        Ok(out)
    }

    fn finish(&mut self) -> Result<Vec<Value>, String> {
        if self.buffer.is_empty() {
            return Ok(Vec::new());
        }
        let event = std::mem::take(&mut self.buffer);
        Ok(parse_sse_block(&event)?.into_iter().collect())
    }
}

fn find_event_boundary(buffer: &[u8]) -> Option<(usize, usize)> {
    let mut index = 0;
    while index + 1 < buffer.len() {
        if buffer[index] == b'\n' && buffer[index + 1] == b'\n' {
            return Some((index, 2));
        }
        if index + 3 < buffer.len()
            && buffer[index] == b'\r'
            && buffer[index + 1] == b'\n'
            && buffer[index + 2] == b'\r'
            && buffer[index + 3] == b'\n'
        {
            return Some((index, 4));
        }
        index += 1;
    }
    None
}

fn parse_sse_block(block: &[u8]) -> Result<Option<Value>, String> {
    let text = String::from_utf8_lossy(block);
    let mut data_lines: Vec<&str> = Vec::new();
    for raw_line in text.lines() {
        let line = raw_line.trim_end_matches('\r');
        if line.is_empty() || line.starts_with(':') {
            continue;
        }
        if let Some(value) = line.strip_prefix("data:") {
            let value = value.strip_prefix(' ').unwrap_or(value);
            data_lines.push(value);
        }
    }
    if data_lines.is_empty() {
        return Ok(None);
    }
    let data = data_lines.join("\n");
    if data.trim().is_empty() {
        return Ok(None);
    }
    serde_json::from_str::<Value>(&data)
        .map(Some)
        .map_err(|error| format!("invalid SSE JSON: {error}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_http_endpoints() {
        assert!(validate_http_endpoint("https://mcp.stripe.com").is_ok());
        assert!(validate_http_endpoint("https://mcp.example.com/mcp?x=1").is_ok());
        assert!(validate_http_endpoint("http://127.0.0.1:8787/mcp").is_ok());
        assert!(validate_http_endpoint("http://localhost:8787/mcp").is_ok());
        assert!(validate_http_endpoint("http://mcp.example.com/mcp").is_err());
        assert!(validate_http_endpoint("https://user:pass@mcp.example.com").is_err());
        assert!(validate_http_endpoint("https://mcp.example.com/mcp#frag").is_err());
    }

    #[test]
    fn parses_sse_events_with_comments_multiline_and_split_chunks() {
        let mut parser = SseParser::default();
        let first = b": keep-alive\n\nevent: message\ndata: {\"jsonrpc\":\"2.0\",\"method\":\"notifications/progress\",\ndata: \"params\":{}}\n\n";
        let mut out = parser.push(first).expect("parse");
        assert_eq!(out.len(), 1);
        assert_eq!(out[0]["method"], "notifications/progress");
        out = parser
            .push(b"data: {\"jsonrpc\":\"2.0\",\"id\":1,\"result\":{\"resultType\":\"complete\",\"ok\":true}}")
            .expect("partial");
        assert!(out.is_empty());
        out = parser.push(b"\n\n").expect("finish chunk");
        assert_eq!(out.len(), 1);
        assert_eq!(out[0]["result"]["ok"], true);
    }

    #[test]
    fn response_to_result_maps_errors_and_input_required() {
        let complete = json!({ "jsonrpc": "2.0", "id": 1, "result": { "resultType": "complete", "content": [] } });
        assert!(response_to_result(complete).is_ok());
        let legacy = json!({ "jsonrpc": "2.0", "id": 1, "result": { "content": [] } });
        assert!(response_to_result(legacy).is_ok());
        let input = json!({
            "jsonrpc": "2.0",
            "id": 1,
            "result": { "resultType": "input_required", "inputRequests": {} }
        });
        let error = response_to_result(input).expect_err("input required");
        assert!(error.into_message().contains("MCP_INPUT_REQUIRED"));
        let capability = json!({ "jsonrpc": "2.0", "id": 1, "error": { "code": -32021, "message": "Missing required client capability", "data": { "requiredCapabilities": ["elicitation"] } } });
        let error = response_to_result(capability).expect_err("capability");
        assert!(error.into_message().contains("elicitation"));
    }

    #[tokio::test]
    async fn startup_http_client_follows_redirects_but_mcp_client_does_not() {
        use crate::mcp::test_support::{MockResponse, MockServer};

        let startup_http = crate::http::client();
        let mcp_http = build_http_client();
        let server = MockServer::start(|request| match request.path.as_str() {
            "/redirect" => MockResponse::empty(302).header("Location", "/target"),
            "/target" => MockResponse::empty(200),
            _ => MockResponse::empty(404),
        })
        .await;
        let url = server.url("/redirect");
        let response = startup_http
            .get(&url)
            .timeout(Duration::from_secs(2))
            .send()
            .await
            .expect("shared HTTP request");
        assert_eq!(response.status(), reqwest::StatusCode::OK);
        assert_eq!(response.url().path(), "/target");

        let response = mcp_http
            .get(&url)
            .timeout(Duration::from_secs(2))
            .send()
            .await
            .expect("MCP HTTP request");
        assert_eq!(response.status(), reqwest::StatusCode::FOUND);
    }

    #[tokio::test]
    async fn modern_http_manager_connects_lists_and_calls_with_required_headers() {
        use crate::mcp::test_support::{MockResponse, MockServer};
        use crate::mcp::{McpManager, McpServerInput, McpTransportKind};
        use parking_lot::Mutex as ParkingMutex;

        let observed = Arc::new(ParkingMutex::new(Vec::<String>::new()));
        let observed_handler = observed.clone();
        let server = MockServer::start(move |request| {
            let body = request.json();
            let method = body.get("method").and_then(Value::as_str).unwrap_or("");
            let id = body.get("id").cloned().unwrap_or(json!(1));
            match method {
                "server/discover" => {
                    if request.header("MCP-Protocol-Version") != Some("2026-07-28")
                        || request.header("Mcp-Method") != Some("server/discover")
                    {
                        return MockResponse::json(400, json!({
                            "jsonrpc": "2.0", "id": id,
                            "error": { "code": -32020, "message": "Header mismatch" }
                        }));
                    }
                    let meta = body.pointer("/params/_meta");
                    if meta.and_then(|value| value.get("io.modelcontextprotocol/protocolVersion")).and_then(Value::as_str) != Some("2026-07-28") {
                        return MockResponse::json(400, json!({
                            "jsonrpc": "2.0", "id": id,
                            "error": { "code": -32602, "message": "missing _meta" }
                        }));
                    }
                    MockResponse::json(200, json!({
                        "jsonrpc": "2.0", "id": id,
                        "result": {
                            "resultType": "complete",
                            "supportedVersions": ["2026-07-28"],
                            "capabilities": { "tools": {} },
                            "_meta": { "io.modelcontextprotocol/serverInfo": { "name": "mock", "version": "1" } }
                        }
                    }))
                }
                "tools/list" => {
                    observed_handler.lock().push(format!(
                        "list:{}:{}",
                        request.header("Mcp-Method").unwrap_or(""),
                        request.header("Mcp-Name").unwrap_or("-")
                    ));
                    MockResponse::json(200, json!({
                        "jsonrpc": "2.0", "id": id,
                        "result": {
                            "resultType": "complete",
                            "tools": [{
                                "name": "run",
                                "description": "Run",
                                "inputSchema": {
                                    "type": "object",
                                    "properties": {
                                        "region": { "type": "string", "x-mcp-header": "Region" }
                                    }
                                }
                            }]
                        }
                    }))
                }
                "tools/call" => {
                    observed_handler.lock().push(format!(
                        "call:{}:{}:{}",
                        request.header("Mcp-Method").unwrap_or(""),
                        request.header("Mcp-Name").unwrap_or(""),
                        request.header("Mcp-Param-Region").unwrap_or("")
                    ));
                    MockResponse::json(200, json!({
                        "jsonrpc": "2.0", "id": id,
                        "result": {
                            "resultType": "complete",
                            "content": [{ "type": "text", "text": "ok" }],
                            "structuredContent": { "ok": true }
                        }
                    }))
                }
                other => MockResponse::json(200, json!({
                    "jsonrpc": "2.0", "id": id,
                    "error": { "code": -32601, "message": format!("unknown method {other}") }
                })),
            }
        })
        .await;

        let dir = tempfile::tempdir().expect("tempdir");
        let manager = McpManager::load_with_http(dir.path(), build_http_client());
        let status = manager
            .save_server(McpServerInput {
                name: "remote".to_string(),
                transport: McpTransportKind::Http,
                url: Some(server.url("/mcp")),
                enabled: true,
                ..Default::default()
            })
            .await
            .expect("save remote server");
        let view = status.servers.iter().find(|server| server.name == "remote").expect("view");
        assert_eq!(view.status, "connected", "{:?}", view.error);
        assert_eq!(view.protocol_version.as_deref(), Some("2026-07-28"));
        assert_eq!(view.protocol_era.as_deref(), Some("modern"));
        assert_eq!(view.auth_state, "none");
        let result = manager
            .call("mcp__remote__run", json!({ "region": "us-west1" }), None)
            .await
            .expect("call tool");
        assert_eq!(result["content"][0]["text"], "ok");
        assert_eq!(result["structuredContent"]["ok"], true);
        let recorded = observed.lock().clone();
        assert!(recorded.contains(&"list:tools/list:-".to_string()), "{recorded:?}");
        assert!(recorded.contains(&"call:tools/call:run:us-west1".to_string()), "{recorded:?}");

        let cancelled = tokio_util::sync::CancellationToken::new();
        cancelled.cancel();
        let error = manager
            .call("mcp__remote__run", json!({ "region": "us-west1" }), Some(&cancelled))
            .await
            .expect_err("cancelled call");
        assert!(error.starts_with("MCP_CANCELLED:"), "{error}");
        assert_eq!(
            observed.lock().as_slice(),
            recorded.as_slice(),
            "a pre-cancelled tool call must not reach the server"
        );
    }

    #[tokio::test]
    async fn legacy_http_session_and_sse_response_work_end_to_end() {
        use crate::mcp::test_support::{rpc_error, MockResponse, MockServer};
        use crate::mcp::{McpManager, McpServerInput, McpTransportKind};

        let server = MockServer::start(move |request| {
            let body = request.json();
            let method = body.get("method").and_then(Value::as_str).unwrap_or("");
            let id = body.get("id").cloned().unwrap_or(json!(1));
            match method {
                "server/discover" => MockResponse::json(400, json!({
                    "jsonrpc": "2.0", "id": id, "error": rpc_error(-32601, "unknown method")["error"]
                })),
                "initialize" => {
                    assert_eq!(
                        body.pointer("/params/protocolVersion").and_then(Value::as_str),
                        Some("2025-11-25")
                    );
                    MockResponse::json(200, json!({
                        "jsonrpc": "2.0", "id": id,
                        "result": {
                            "protocolVersion": "2025-11-25",
                            "capabilities": { "tools": {} },
                            "serverInfo": { "name": "legacy", "version": "1" }
                        }
                    }))
                    .header("Mcp-Session-Id", "sess-1")
                }
                "notifications/initialized" => {
                    assert_eq!(request.header("Mcp-Session-Id"), Some("sess-1"));
                    MockResponse::empty(202)
                }
                "tools/list" => {
                    assert_eq!(request.header("Mcp-Session-Id"), Some("sess-1"));
                    assert_eq!(request.header("MCP-Protocol-Version"), Some("2025-11-25"));
                    MockResponse::sse(&[json!({
                        "jsonrpc": "2.0", "id": id,
                        "result": {
                            "tools": [{ "name": "ping_tool", "description": "Ping", "inputSchema": { "type": "object", "properties": {} } }]
                        }
                    })])
                }
                _ => MockResponse::json(200, json!({
                    "jsonrpc": "2.0", "id": id,
                    "error": { "code": -32601, "message": "unknown method" }
                })),
            }
        })
        .await;

        let dir = tempfile::tempdir().expect("tempdir");
        let manager = McpManager::load_with_http(dir.path(), build_http_client());
        let status = manager
            .save_server(McpServerInput {
                name: "legacy".to_string(),
                transport: McpTransportKind::Http,
                url: Some(server.url("/mcp")),
                enabled: true,
                ..Default::default()
            })
            .await
            .expect("save legacy server");
        let view = status.servers.iter().find(|server| server.name == "legacy").expect("view");
        assert_eq!(view.status, "connected", "{:?}", view.error);
        assert_eq!(view.protocol_version.as_deref(), Some("2025-11-25"));
        assert_eq!(view.protocol_era.as_deref(), Some("legacy"));
        assert_eq!(view.tools_count, 1);
    }

    #[tokio::test]
    async fn static_headers_live_in_secrets_and_401_reports_auth_required() {
        use crate::mcp::test_support::{MockResponse, MockServer};
        use crate::mcp::{McpManager, McpServerInput, McpTransportKind};

        let server = MockServer::start(move |request| {
            let body = request.json();
            let method = body.get("method").and_then(Value::as_str).unwrap_or("");
            let id = body.get("id").cloned().unwrap_or(json!(1));
            if request.header("Authorization") != Some("Bearer static-secret-token") {
                return MockResponse::empty(401).header(
                    "WWW-Authenticate",
                    "Bearer resource_metadata=\"http://127.0.0.1/.well-known/oauth-protected-resource\"",
                );
            }
            match method {
                "tools/list" => MockResponse::json(200, json!({
                    "jsonrpc": "2.0", "id": id,
                    "result": { "resultType": "complete", "tools": [] }
                })),
                _ => MockResponse::json(200, json!({
                    "jsonrpc": "2.0", "id": id,
                    "result": {
                        "resultType": "complete",
                        "supportedVersions": ["2026-07-28"],
                        "capabilities": { "tools": {} }
                    }
                })),
            }
        })
        .await;

        let dir = tempfile::tempdir().expect("tempdir");
        let manager = McpManager::load_with_http(dir.path(), build_http_client());
        let mut headers = std::collections::HashMap::new();
        headers.insert("Authorization".to_string(), "Bearer static-secret-token".to_string());
        let status = manager
            .save_server(McpServerInput {
                name: "authed".to_string(),
                transport: McpTransportKind::Http,
                url: Some(server.url("/mcp")),
                enabled: true,
                headers,
                ..Default::default()
            })
            .await
            .expect("save authed server");
        let view = status.servers.iter().find(|server| server.name == "authed").expect("view");
        assert_eq!(view.status, "connected", "{:?}", view.error);
        assert_eq!(view.auth_state, "headers");
        assert_eq!(view.header_keys, vec!["Authorization".to_string()]);
        let serialized = serde_json::to_string(&status).expect("json");
        assert!(!serialized.contains("static-secret-token"));
        let raw_config = std::fs::read_to_string(dir.path().join("mcp.json")).expect("mcp.json");
        assert!(!raw_config.contains("static-secret-token"));
        let secrets = crate::config::mcp_secrets_at(dir.path());
        assert_eq!(
            secrets.header("authed", "authorization"),
            Some("Bearer static-secret-token")
        );
        assert!(secrets.header_names("authed").contains(&"authorization".to_string()));

        let unauth = manager
            .save_server(McpServerInput {
                name: "needs-auth".to_string(),
                transport: McpTransportKind::Http,
                url: Some(server.url("/mcp")),
                enabled: true,
                ..Default::default()
            })
            .await
            .expect("save unauth server");
        let view = unauth
            .servers
            .iter()
            .find(|server| server.name == "needs-auth")
            .expect("view");
        assert_eq!(view.status, "auth_required");
        assert_eq!(view.auth_state, "signed-out");
    }

    #[tokio::test]
    async fn manager_oauth_flow_signs_in_and_connects_authenticated_http_server() {
        use crate::mcp::test_support::{MockResponse, MockServer};
        use crate::mcp::{McpManager, McpServerInput, McpTransportKind};
        use parking_lot::Mutex as ParkingMutex;
        use url::Url;

        let observed_auth = Arc::new(ParkingMutex::new(Vec::<String>::new()));
        let observed_handler = observed_auth.clone();
        let server = MockServer::start(move |request| {
            let host = request.header("host").unwrap_or("127.0.0.1").to_string();
            let base = format!("http://{host}");
            match (request.method.as_str(), request.path.as_str()) {
                ("POST", "/mcp") => {
                    if request.header("Authorization") != Some("Bearer access-1") {
                        return MockResponse::empty(401).header(
                            "WWW-Authenticate",
                            &format!("Bearer resource_metadata=\"{base}/prm\", scope=\"read\""),
                        );
                    }
                    let body = request.json();
                    let method = body.get("method").and_then(Value::as_str).unwrap_or("");
                    let id = body.get("id").cloned().unwrap_or(json!(1));
                    observed_handler
                        .lock()
                        .push(format!("{method}:{}", request.header("Authorization").unwrap_or("")));
                    match method {
                        "server/discover" => MockResponse::json(200, json!({
                            "jsonrpc": "2.0", "id": id,
                            "result": {
                                "resultType": "complete",
                                "supportedVersions": ["2026-07-28"],
                                "capabilities": { "tools": {} }
                            }
                        })),
                        "tools/list" => MockResponse::json(200, json!({
                            "jsonrpc": "2.0", "id": id,
                            "result": {
                                "resultType": "complete",
                                "tools": [{
                                    "name": "whoami",
                                    "description": "Who am I",
                                    "inputSchema": { "type": "object", "properties": {} }
                                }]
                            }
                        })),
                        "tools/call" => MockResponse::json(200, json!({
                            "jsonrpc": "2.0", "id": id,
                            "result": {
                                "resultType": "complete",
                                "content": [{ "type": "text", "text": "authenticated" }]
                            }
                        })),
                        other => MockResponse::json(200, json!({
                            "jsonrpc": "2.0", "id": id,
                            "error": { "code": -32601, "message": format!("unknown {other}") }
                        })),
                    }
                }
                ("GET", "/prm") => MockResponse::json(200, json!({
                    "resource": format!("{base}/mcp"),
                    "authorization_servers": [base],
                    "scopes_supported": ["read"]
                })),
                ("GET", "/.well-known/oauth-authorization-server") => MockResponse::json(200, json!({
                    "issuer": base,
                    "authorization_endpoint": format!("{base}/authorize"),
                    "token_endpoint": format!("{base}/token"),
                    "registration_endpoint": format!("{base}/register"),
                    "code_challenge_methods_supported": ["S256"],
                    "scopes_supported": ["read"],
                    "authorization_response_iss_parameter_supported": true,
                    "token_endpoint_auth_methods_supported": ["none"]
                })),
                ("POST", "/register") => MockResponse::json(200, json!({
                    "client_id": "client-1",
                    "token_endpoint_auth_method": "none"
                })),
                ("POST", "/token") => {
                    let form = request.form();
                    let grant = form.get("grant_type").map(String::as_str).unwrap_or("");
                    if grant != "authorization_code" {
                        return MockResponse::json(400, json!({ "error": "unsupported_grant_type" }));
                    }
                    assert_eq!(form.get("code").map(String::as_str), Some("code-1"));
                    MockResponse::json(200, json!({
                        "access_token": "access-1",
                        "refresh_token": "refresh-1",
                        "token_type": "Bearer",
                        "expires_in": 3600,
                        "scope": "read"
                    }))
                }
                _ => MockResponse::json(404, json!({ "error": "not_found" })),
            }
        })
        .await;

        let dir = tempfile::tempdir().expect("tempdir");
        let http = build_http_client();
        let manager = McpManager::load_with_http(dir.path(), http.clone());
        let status = manager
            .save_server(McpServerInput {
                name: "remote".to_string(),
                transport: McpTransportKind::Http,
                url: Some(server.url("/mcp")),
                enabled: true,
                ..Default::default()
            })
            .await
            .expect("save remote");
        let view = status.servers.iter().find(|server| server.name == "remote").expect("view");
        assert_eq!(view.status, "auth_required");
        assert_eq!(view.auth_state, "signed-out");

        let start = manager.start_oauth("remote").await.expect("oauth start");
        let auth_url = Url::parse(&start.auth_url).expect("auth url");
        let query: std::collections::HashMap<String, String> = auth_url
            .query_pairs()
            .map(|(key, value)| (key.to_string(), value.to_string()))
            .collect();
        let redirect = query.get("redirect_uri").expect("redirect");
        let state = query.get("state").expect("state");
        let issuer = server.url("");
        let mut callback = Url::parse(redirect).expect("callback url");
        callback
            .query_pairs_mut()
            .append_pair("code", "code-1")
            .append_pair("state", state)
            .append_pair("iss", &issuer);
        let callback_response = http.get(callback).send().await.expect("callback");
        assert!(callback_response.status().is_success());
        let server_name = manager.wait_oauth(&start.attempt_id).await.expect("oauth wait");
        assert_eq!(server_name, "remote");

        let refreshed = manager.refresh_server("remote").await;
        let view = refreshed.servers.iter().find(|server| server.name == "remote").expect("view");
        assert_eq!(view.status, "connected", "{:?}", view.error);
        assert_eq!(view.protocol_version.as_deref(), Some("2026-07-28"));
        assert_eq!(view.auth_state, "signed-in");
        assert_eq!(view.tools_count, 1);
        let result = manager
            .call("mcp__remote__whoami", json!({}), None)
            .await
            .expect("authenticated call");
        assert_eq!(result["content"][0]["text"], "authenticated");
        let calls = observed_auth.lock().clone();
        assert!(calls.iter().any(|entry| entry == "tools/call:Bearer access-1"), "{calls:?}");
    }
}
