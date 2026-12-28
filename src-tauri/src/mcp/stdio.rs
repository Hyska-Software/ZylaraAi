//! stdio MCP transport (newline-delimited JSON-RPC over a child process).
//!
//! Handles Windows shim resolution, process-tree shutdown, dual-era handshake
//! (modern `server/discover` probe with legacy `initialize` fallback) and
//! request/notification plumbing shared by the MCP client.

use std::collections::{HashMap, VecDeque};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Arc;
use std::time::Duration;

use parking_lot::Mutex;
use serde_json::{json, Value};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::sync::{mpsc, oneshot};
use tokio::task::JoinHandle;
use tokio_util::sync::CancellationToken;

use super::error::{protocol_failure, RpcCallError, RpcFailure};
use super::protocol::{
    self, is_unsupported_protocol_error, next_legacy_index, select_modern_version,
    server_supported_versions, NegotiatedProtocol, LEGACY_PROTOCOL_VERSIONS,
    MODERN_PROTOCOL_VERSION,
};
use super::McpServerConfig;

pub(crate) const REQUEST_TIMEOUT: Duration = Duration::from_secs(60);
/// Initial wait for the stdio handshake (covers `npx -y` cold start).
pub(crate) const CONNECT_TIMEOUT: Duration = Duration::from_secs(60);
/// Extended wait when stderr shows an OAuth/browser flow in progress.
pub(crate) const AUTH_CONNECT_TIMEOUT: Duration = Duration::from_secs(180);
/// Timeout for the modern `server/discover` backward-compatibility probe.
const MODERN_PROBE_TIMEOUT: Duration = Duration::from_secs(15);
const MAX_STDERR_LINES: usize = 40;
/// Console children of the GUI binary must not allocate a visible window.
#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

pub(crate) struct HandshakeResult {
    pub protocol: NegotiatedProtocol,
    pub server_info: Option<Value>,
    pub capabilities: Value,
    pub instructions: Option<String>,
}

enum RpcRequest {
    Request { payload: String },
    Notify(String),
    Response(String),
}

impl RpcRequest {
    fn into_payload(self) -> String {
        match self {
            RpcRequest::Request { payload } => payload,
            RpcRequest::Notify(payload) => payload,
            RpcRequest::Response(payload) => payload,
        }
    }
}

struct StdioShared {
    tx: mpsc::UnboundedSender<RpcRequest>,
    pending: Mutex<HashMap<u64, oneshot::Sender<Result<Value, RpcFailure>>>>,
    next_id: AtomicU64,
    child: Mutex<Option<tokio::process::Child>>,
    alive: AtomicBool,
    stderr_tail: Mutex<VecDeque<String>>,
    tasks: Mutex<Vec<JoinHandle<()>>>,
    tools_changed: AtomicBool,
}

impl StdioShared {
    fn alive(&self) -> bool {
        self.alive.load(Ordering::Relaxed)
    }

    fn stderr_suggests_auth_flow(&self) -> bool {
        let tail = self.stderr_tail.lock();
        stderr_suggests_auth_flow(tail.iter().map(String::as_str))
    }

    fn fail_pending(&self, message: &str) {
        let mut pending = self.pending.lock();
        for (_, sender) in pending.drain() {
            let _ = sender.send(Err(RpcFailure::Transport(message.to_string())));
        }
    }

    fn mark_disconnected(&self) {
        self.alive.store(false, Ordering::Relaxed);
        let child = self.child.lock().take();
        if let Some(mut child) = child {
            kill_child_tree(&mut child);
        }
        self.fail_pending("MCP_UNAVAILABLE: server connection closed");
    }

    fn shutdown(&self) {
        self.alive.store(false, Ordering::Relaxed);
        let child = self.child.lock().take();
        if let Some(mut child) = child {
            kill_child_tree(&mut child);
        }
        let handles: Vec<JoinHandle<()>> = self.tasks.lock().drain(..).collect();
        for handle in handles {
            handle.abort();
        }
        self.fail_pending("MCP_UNAVAILABLE: client shut down");
    }

    fn push_stderr(&self, line: String) {
        let mut tail = self.stderr_tail.lock();
        if tail.len() >= MAX_STDERR_LINES {
            tail.pop_front();
        }
        tail.push_back(line);
    }

    /// Sends one request and waits for its reply. `should_extend` is consulted
    /// at `initial_timeout`: when true, waits up to `max_timeout` (OAuth).
    async fn request_rpc_extend(
        &self,
        method: &str,
        params: Value,
        initial_timeout: Duration,
        max_timeout: Duration,
        should_extend: impl Fn(&Self) -> bool,
        cancel: Option<&CancellationToken>,
    ) -> Result<Value, RpcCallError> {
        if !self.alive() {
            return Err(RpcCallError::Rpc(RpcFailure::Transport(
                "MCP_UNAVAILABLE: server is not running".to_string(),
            )));
        }
        let id = self.next_id.fetch_add(1, Ordering::Relaxed);
        let (reply_tx, mut reply_rx) = oneshot::channel();
        self.pending.lock().insert(id, reply_tx);
        struct PendingGuard<'a> {
            pending: &'a Mutex<HashMap<u64, oneshot::Sender<Result<Value, RpcFailure>>>>,
            id: u64,
            armed: bool,
        }
        impl Drop for PendingGuard<'_> {
            fn drop(&mut self) {
                if self.armed {
                    self.pending.lock().remove(&self.id);
                }
            }
        }
        let mut guard = PendingGuard {
            pending: &self.pending,
            id,
            armed: true,
        };
        let payload = json!({
            "jsonrpc": "2.0",
            "id": id,
            "method": method,
            "params": params,
        })
        .to_string();
        if self.tx.send(RpcRequest::Request { payload }).is_err() {
            return Err(RpcCallError::Rpc(RpcFailure::Transport(
                "MCP_UNAVAILABLE: write channel closed".to_string(),
            )));
        }
        let started = tokio::time::Instant::now();
        let max_deadline = started + max_timeout;
        let mut deadline = started + initial_timeout;
        loop {
            let sleep = tokio::time::sleep_until(deadline);
            tokio::pin!(sleep);
            tokio::select! {
                result = &mut reply_rx => {
                    guard.armed = false;
                    return match result {
                        Ok(reply) => reply.map_err(RpcCallError::Rpc),
                        Err(_) => Err(RpcCallError::Rpc(RpcFailure::Transport(
                            "MCP_UNAVAILABLE: response lost".to_string(),
                        ))),
                    };
                }
                _ = async {
                    match cancel {
                        Some(token) => token.cancelled().await,
                        None => std::future::pending::<()>().await,
                    }
                } => {
                    let notice = json!({
                        "jsonrpc": "2.0",
                        "method": "notifications/cancelled",
                        "params": { "requestId": id, "reason": "cancelled by user" }
                    });
                    let _ = self.tx.send(RpcRequest::Notify(notice.to_string()));
                    return Err(RpcCallError::Rpc(RpcFailure::Transport(
                        "MCP_CANCELLED: request cancelled".to_string(),
                    )));
                }
                _ = &mut sleep => {
                    if deadline < max_deadline && should_extend(self) {
                        deadline = max_deadline;
                        continue;
                    }
                    return Err(RpcCallError::Timeout {
                        method: method.to_string(),
                        seconds: initial_timeout.as_secs(),
                    });
                }
            }
        }
    }

    async fn request_rpc(
        &self,
        method: &str,
        params: Value,
        timeout: Duration,
    ) -> Result<Value, RpcCallError> {
        self.request_rpc_extend(method, params, timeout, timeout, |_| false, None)
            .await
    }
}

impl Drop for StdioShared {
    fn drop(&mut self) {
        self.alive.store(false, Ordering::Relaxed);
        let child = self.child.lock().take();
        if let Some(mut child) = child {
            kill_child_tree(&mut child);
        }
        for handle in self.tasks.lock().drain(..) {
            handle.abort();
        }
    }
}

#[derive(Clone)]
pub(crate) struct StdioTransport {
    shared: Arc<StdioShared>,
}

impl StdioTransport {
    pub(crate) async fn spawn(config: &McpServerConfig) -> Result<Self, String> {
        let program = resolve_spawn_program(&config.command, &config.env);
        let mut command = tokio::process::Command::new(&program);
        command
            .args(&config.args)
            .stdin(std::process::Stdio::piped())
            .stdout(std::process::Stdio::piped())
            .stderr(std::process::Stdio::piped())
            .kill_on_drop(true);
        #[cfg(windows)]
        {
            command.creation_flags(CREATE_NO_WINDOW);
        }
        #[cfg(unix)]
        {
            command.process_group(0);
        }
        if let Some(cwd) = &config.cwd {
            command.current_dir(cwd);
        }
        for (key, value) in &config.env {
            command.env(key, value);
        }
        let mut child = command.spawn().map_err(|error| {
            format!(
                "MCP_SPAWN: server `{}` (`{}`): {error}",
                config.name,
                program.display()
            )
        })?;
        let stdin = child
            .stdin
            .take()
            .ok_or_else(|| crate::i18n::t("mcp.errors.stdinUnavailable"))?;
        let stdout = child
            .stdout
            .take()
            .ok_or_else(|| crate::i18n::t("mcp.errors.stdoutUnavailable"))?;
        let stderr = child.stderr.take();

        let (request_tx, mut request_rx) = mpsc::unbounded_channel::<RpcRequest>();
        let shared = Arc::new(StdioShared {
            tx: request_tx,
            pending: Mutex::new(HashMap::new()),
            next_id: AtomicU64::new(1),
            child: Mutex::new(Some(child)),
            alive: AtomicBool::new(true),
            stderr_tail: Mutex::new(VecDeque::new()),
            tasks: Mutex::new(Vec::new()),
            tools_changed: AtomicBool::new(false),
        });

        let writer = tokio::spawn(async move {
            let mut stdin = stdin;
            while let Some(request) = request_rx.recv().await {
                let payload = request.into_payload();
                if stdin.write_all(payload.as_bytes()).await.is_err() {
                    break;
                }
                if stdin.write_all(b"\n").await.is_err() {
                    break;
                }
                if stdin.flush().await.is_err() {
                    break;
                }
            }
            let _ = stdin.shutdown().await;
        });

        let reader_inner = shared.clone();
        let reader = tokio::spawn(async move {
            let mut lines = BufReader::new(stdout).lines();
            while let Ok(Some(line)) = lines.next_line().await {
                let trimmed = line.trim();
                if trimmed.is_empty() {
                    continue;
                }
                let Ok(message) = serde_json::from_str::<Value>(trimmed) else {
                    continue;
                };
                let id = message.get("id").cloned();
                let method = message.get("method").and_then(Value::as_str);
                if let Some(method) = method {
                    if let Some(id) = id {
                        // Legacy server-initiated request: answer `ping` and
                        // reject unsupported methods so the server never hangs.
                        let response = if method == "ping" {
                            json!({ "jsonrpc": "2.0", "id": id, "result": {} })
                        } else {
                            json!({
                                "jsonrpc": "2.0",
                                "id": id,
                                "error": { "code": -32601, "message": "method not supported by client" }
                            })
                        };
                        let _ = reader_inner
                            .tx
                            .send(RpcRequest::Response(response.to_string()));
                    } else if method == "notifications/tools/list_changed" {
                        reader_inner.tools_changed.store(true, Ordering::Relaxed);
                    }
                    continue;
                }
                let Some(id) = id.and_then(|value| value.as_u64()) else {
                    continue;
                };
                let Some(sender) = reader_inner.pending.lock().remove(&id) else {
                    continue;
                };
                if let Some(error) = message.get("error") {
                    let _ = sender.send(Err(protocol_failure(error.clone())));
                } else {
                    let _ = sender.send(Ok(message.get("result").cloned().unwrap_or(Value::Null)));
                }
            }
            reader_inner.mark_disconnected();
        });

        let stderr_task = stderr.map(|stderr| {
            let stderr_inner = shared.clone();
            tokio::spawn(async move {
                let mut lines = BufReader::new(stderr).lines();
                while let Ok(Some(line)) = lines.next_line().await {
                    stderr_inner.push_stderr(line);
                }
            })
        });

        {
            let mut tasks = shared.tasks.lock();
            tasks.push(writer);
            tasks.push(reader);
            if let Some(task) = stderr_task {
                tasks.push(task);
            }
        }

        Ok(Self { shared })
    }

    /// Dual-era stdio handshake: probe with modern `server/discover`, falling
    /// back to legacy `initialize` for non-modern errors or a probe timeout.
    pub(crate) async fn handshake(&self, server_name: &str) -> Result<HandshakeResult, String> {
        let discover_params = protocol::with_request_meta(json!({}), MODERN_PROTOCOL_VERSION);
        let probe = self
            .shared
            .request_rpc_extend(
                "server/discover",
                discover_params,
                MODERN_PROBE_TIMEOUT,
                MODERN_PROBE_TIMEOUT,
                |_| false,
                None,
            )
            .await;
        match probe {
            Ok(result) => return modern_from_discover(server_name, result),
            Err(RpcCallError::Rpc(RpcFailure::Protocol(error)))
                if is_unsupported_protocol_error(&error) =>
            {
                let supported = server_supported_versions(&error);
                if let Some(version) = supported.as_deref().and_then(select_modern_version) {
                    let params = protocol::with_request_meta(json!({}), version);
                    let retry = self
                        .shared
                        .request_rpc_extend(
                            "server/discover",
                            params,
                            MODERN_PROBE_TIMEOUT,
                            MODERN_PROBE_TIMEOUT,
                            |_| false,
                            None,
                        )
                        .await;
                    return match retry {
                        Ok(result) => modern_from_discover(server_name, result),
                        Err(RpcCallError::Rpc(RpcFailure::Protocol(error2)))
                            if is_unsupported_protocol_error(&error2) =>
                        {
                            Err(format!(
                                "MCP_INIT: `{server_name}`: MCP_PROTOCOL: server rejected modern version {version} (server supports: {})",
                                supported.unwrap_or_default().join(", ")
                            ))
                        }
                        Err(other) => Err(init_error(server_name, other)),
                    };
                }
                return Err(format!(
                    "MCP_INIT: `{server_name}`: MCP_PROTOCOL: server does not support {MODERN_PROTOCOL_VERSION} (server supports: {})",
                    supported.unwrap_or_default().join(", ")
                ));
            }
            Err(RpcCallError::Rpc(RpcFailure::CapabilityRequired(capabilities))) => {
                return Err(format!(
                    "MCP_INIT: `{server_name}`: MCP_CAPABILITY_REQUIRED: server requires client capabilities: {}",
                    capabilities.join(", ")
                ));
            }
            Err(RpcCallError::Rpc(RpcFailure::Protocol(error))) => {
                log_stderr_tail(server_name, &format!("server/discover: {error}"), &self.stderr_tail());
                // Per the stdio compatibility rules, any error that is not a
                // recognized modern error identifies a legacy server.
            }
            Err(RpcCallError::Rpc(RpcFailure::Transport(_))) | Err(RpcCallError::Timeout { .. }) => {
                // Transport error/timeout on the probe: fall back to initialize;
                // if the process is dead the initialize will fail fast.
            }
            Err(RpcCallError::Rpc(other)) => {
                return Err(format!("MCP_INIT: `{server_name}`: {}", other.into_message()));
            }
        }
        self.legacy_initialize(server_name).await
    }

    async fn legacy_initialize(&self, server_name: &str) -> Result<HandshakeResult, String> {
        let mut index = 0usize;
        let mut tried: Vec<&'static str> = Vec::new();
        let mut last_error: Option<String> = None;
        while index < LEGACY_PROTOCOL_VERSIONS.len() {
            let version = LEGACY_PROTOCOL_VERSIONS[index];
            tried.push(version);
            let params = json!({
                "protocolVersion": version,
                "capabilities": {},
                "clientInfo": protocol::client_info(),
            });
            let initialized = self
                .shared
                .request_rpc_extend(
                    "initialize",
                    params,
                    CONNECT_TIMEOUT,
                    AUTH_CONNECT_TIMEOUT,
                    |shared| shared.stderr_suggests_auth_flow(),
                    None,
                )
                .await;
            match initialized {
                Ok(result) => {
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
                    let capabilities = result
                        .get("capabilities")
                        .cloned()
                        .unwrap_or_else(|| json!({}));
                    let server_info = result.get("serverInfo").cloned();
                    let instructions = result
                        .get("instructions")
                        .and_then(Value::as_str)
                        .map(str::to_string);
                    self.notify("notifications/initialized", json!({}));
                    return Ok(HandshakeResult {
                        protocol: NegotiatedProtocol::legacy(negotiated),
                        server_info,
                        capabilities,
                        instructions,
                    });
                }
                Err(RpcCallError::Rpc(RpcFailure::Protocol(error)))
                    if is_unsupported_protocol_error(&error) =>
                {
                    let supported = server_supported_versions(&error);
                    last_error = Some(error.to_string());
                    if let Some(next) = next_legacy_index(index, supported.as_deref(), &tried) {
                        index = next;
                        continue;
                    }
                    break;
                }
                Err(RpcCallError::Rpc(failure)) => {
                    let message = failure.into_message();
                    log_stderr_tail(server_name, &message, &self.stderr_tail());
                    return Err(format!("MCP_INIT: `{server_name}`: {message}"));
                }
                Err(RpcCallError::Timeout { .. }) => {
                    let timeout_error = crate::i18n::t_args(
                        "mcp.errors.initializeTimeout",
                        &[("server", server_name)],
                    );
                    log_stderr_tail(server_name, &timeout_error, &self.stderr_tail());
                    return Err(timeout_error);
                }
            }
        }
        Err(format!(
            "MCP_INIT: `{server_name}`: MCP_PROTOCOL: no mutually supported protocol version (client: {}; tried: {}): {}",
            LEGACY_PROTOCOL_VERSIONS.join(", "),
            tried.join(", "),
            last_error.unwrap_or_else(|| "server rejected initialize".to_string()),
        ))
    }

    pub(crate) fn is_alive(&self) -> bool {
        self.shared.alive()
    }

    pub(crate) fn shutdown(&self) {
        self.shared.shutdown();
    }

    pub(crate) fn stderr_tail(&self) -> Vec<String> {
        self.shared.stderr_tail.lock().iter().cloned().collect()
    }

    pub(crate) fn take_tools_changed(&self) -> bool {
        self.shared.tools_changed.swap(false, Ordering::Relaxed)
    }

    pub(crate) fn notify(&self, method: &str, params: Value) {
        let message = json!({ "jsonrpc": "2.0", "method": method, "params": params });
        let _ = self.shared.tx.send(RpcRequest::Notify(message.to_string()));
    }

    pub(crate) async fn request(
        &self,
        method: &str,
        params: Value,
        timeout: Duration,
    ) -> Result<Value, RpcCallError> {
        self.shared.request_rpc(method, params, timeout).await
    }

    pub(crate) async fn request_cancellable(
        &self,
        method: &str,
        params: Value,
        timeout: Duration,
        cancel: Option<&CancellationToken>,
    ) -> Result<Value, RpcCallError> {
        self.shared
            .request_rpc_extend(method, params, timeout, timeout, |_| false, cancel)
            .await
    }
}

fn init_error(server_name: &str, error: RpcCallError) -> String {
    match error {
        RpcCallError::Timeout { .. } => crate::i18n::t_args(
            "mcp.errors.initializeTimeout",
            &[("server", server_name)],
        ),
        other => format!("MCP_INIT: `{server_name}`: {}", other.into_message()),
    }
}

fn modern_from_discover(server_name: &str, result: Value) -> Result<HandshakeResult, String> {
    let supported: Vec<String> = result
        .get("supportedVersions")
        .and_then(Value::as_array)
        .map(|items| {
            items
                .iter()
                .filter_map(Value::as_str)
                .map(str::to_string)
                .collect()
        })
        .unwrap_or_default();
    let version = select_modern_version(&supported).ok_or_else(|| {
        format!(
            "MCP_INIT: `{server_name}`: MCP_PROTOCOL: server/discover did not offer {MODERN_PROTOCOL_VERSION} (server supports: {})",
            supported.join(", ")
        )
    })?;
    let capabilities = result
        .get("capabilities")
        .cloned()
        .unwrap_or_else(|| json!({}));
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

/// Resolve a command to the executable `Command::new` can actually start.
///
/// On Windows, package-manager shims exist both as extensionless shell scripts
/// and as `.cmd`/`.exe`; prefer the native variants before the bare name.
pub(crate) fn resolve_spawn_program(command: &str, env: &HashMap<String, String>) -> PathBuf {
    #[cfg(not(windows))]
    {
        let _ = env;
        PathBuf::from(command)
    }
    #[cfg(windows)]
    {
        let trimmed = command.trim();
        if trimmed.contains('\\') || trimmed.contains('/') || trimmed.contains(':') {
            return PathBuf::from(trimmed);
        }
        let path_var = env
            .iter()
            .find(|(key, _)| key.eq_ignore_ascii_case("PATH"))
            .map(|(_, value)| value.clone())
            .or_else(|| std::env::var("PATH").ok());
        let has_extension = Path::new(trimmed).extension().is_some();
        let names: Vec<String> = if has_extension {
            vec![trimmed.to_string()]
        } else {
            vec![
                format!("{trimmed}.exe"),
                format!("{trimmed}.cmd"),
                format!("{trimmed}.bat"),
                format!("{trimmed}.com"),
                trimmed.to_string(),
            ]
        };
        if let Some(path_var) = path_var {
            for dir in std::env::split_paths(&path_var) {
                for name in &names {
                    let candidate = dir.join(name);
                    if candidate.is_file() {
                        return candidate;
                    }
                }
            }
        }
        PathBuf::from(trimmed)
    }
}

/// Indícios no stderr de fluxo OAuth em andamento (`mcp-remote` abrindo o navegador).
pub(crate) fn stderr_suggests_auth_flow<'a>(lines: impl IntoIterator<Item = &'a str>) -> bool {
    const MARKERS: [&str; 7] = [
        "oauth",
        "authoriz",
        "login",
        "sign in",
        "browser",
        "http://",
        "https://",
    ];
    lines.into_iter().any(|line| {
        let lower = line.to_ascii_lowercase();
        MARKERS.iter().any(|marker| lower.contains(marker))
    })
}

/// Loga o final do stderr apenas no log local do app (nunca no status/modelo).
pub(crate) fn log_stderr_tail(server: &str, error: &str, tail: &[String]) {
    if tail.is_empty() {
        eprintln!("MCP `{server}`: {error}");
        return;
    }
    let recent: Vec<String> = tail.iter().rev().take(8).cloned().collect();
    let recent: Vec<&str> = recent.iter().rev().map(String::as_str).collect();
    eprintln!("MCP `{server}`: {error} (stderr: {})", recent.join(" | "));
}

/// Encerra o processo e seus filhos (best effort) antes do `start_kill`.
pub(crate) fn kill_child_tree(child: &mut tokio::process::Child) {
    if let Some(pid) = child.id() {
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            let mut command = std::process::Command::new("taskkill");
            command
                .args(["/PID", &pid.to_string(), "/T", "/F"])
                .stdin(std::process::Stdio::null())
                .stdout(std::process::Stdio::null())
                .stderr(std::process::Stdio::null());
            command.creation_flags(CREATE_NO_WINDOW);
            let _ = command.status();
        }
        #[cfg(unix)]
        {
            let _ = std::process::Command::new("kill")
                .args(["-KILL", &format!("-{pid}")])
                .stdin(std::process::Stdio::null())
                .stdout(std::process::Stdio::null())
                .stderr(std::process::Stdio::null())
                .status();
        }
        #[cfg(not(any(windows, unix)))]
        {
            let _ = pid;
        }
    }
    let _ = child.start_kill();
}
