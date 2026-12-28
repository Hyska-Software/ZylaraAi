//! Cliente **MCP** (Model Context Protocol) via stdio.
//!
//! Servidores configurados em `<app-data>/mcp.json`:
//!
//! ```json
//! { "servers": [ { "name": "fs", "command": "npx", "args": ["-y", "…"],
//!                  "env": { "CHAVE": "valor" }, "enabled": true } ] }
//! ```
//!
//! O transporte é o oficial de stdio: JSON-RPC 2.0 delimitado por linha (uma
//! mensagem por linha no stdin/stdout do processo filho). O Zylara faz
//! `initialize` → `notifications/initialized` → `tools/list`, expõe as tools
//! como `mcp__<servidor>__<tool>` nos perfis Chat/Code/Agents e executa
//! `tools/call` sob aprovação explícita do usuário nos modos interativos (o
//! Autônomo executa direto; a tool roda fora do processo do agente).
//!
//! O gerenciador é dono da configuração em memória (mutável pela UI), do status
//! por servidor e do cache de tools. Valores de `env` nunca saem no status
//! enviado ao renderer.
//!
//! Contrato: `docs/goals/code-harness/PLAN.md` F8 e `TOOLS.md` §2.6.

use std::collections::{HashMap, HashSet, VecDeque};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

use futures_util::future::join_all;
use parking_lot::{Mutex, RwLock};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::sync::{mpsc, oneshot};
use tokio::task::JoinHandle;

pub mod exec;
pub mod setup;

/// Revisões do protocolo MCP (handshake) que o cliente fala, da mais nova
/// para a mais antiga. O `initialize` anuncia a primeira e faz downgrade
/// quando o servidor rejeita a versão (ex.: `-32022` do Stripe via mcp-remote).
pub const MCP_PROTOCOL_VERSIONS: &[&str] = &["2025-06-18", "2025-03-26", "2024-11-05"];
/// Versão anunciada por padrão no `initialize` (alias de compatibilidade).
pub const MCP_PROTOCOL_VERSION: &str = MCP_PROTOCOL_VERSIONS[0];
const REQUEST_TIMEOUT: Duration = Duration::from_secs(60);
/// Espera inicial pelo `initialize`: cobre cold start do `npx -y` e falhas
/// silenciosas sem deixar o app preso por minutos.
const CONNECT_TIMEOUT: Duration = Duration::from_secs(60);
/// Espera máxima quando o stderr indica fluxo OAuth em andamento (o
/// `mcp-remote` só responde ao `initialize` depois do login no navegador).
const AUTH_CONNECT_TIMEOUT: Duration = Duration::from_secs(180);
const MAX_TOOLS_LIST_PAGES: usize = 50;
const MAX_STDERR_LINES: usize = 40;
const MAX_SERVER_NAME_CHARS: usize = 64;
const MAX_ARGS: usize = 256;
const MAX_ARG_CHARS: usize = 4_096;
const MAX_ENV_ENTRIES: usize = 64;
const MAX_ENV_KEY_CHARS: usize = 128;
const MAX_ENV_VALUE_CHARS: usize = 32_768;

/// Configuração de um servidor MCP.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct McpServerConfig {
    pub name: String,
    pub command: String,
    #[serde(default)]
    pub args: Vec<String>,
    #[serde(default)]
    pub env: HashMap<String, String>,
    #[serde(default = "default_true")]
    pub enabled: bool,
    #[serde(default)]
    pub cwd: Option<String>,
}

fn default_true() -> bool {
    true
}

/// Arquivo de configuração (`mcp.json`).
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct McpConfig {
    #[serde(default)]
    pub servers: Vec<McpServerConfig>,
}

impl McpConfig {
    /// Carrega tolerantemente: arquivo ausente/inválido vira lista vazia.
    pub fn load(data_dir: &Path) -> Self {
        Self::load_checked(data_dir).0
    }

    /// Carrega e devolve o erro de parse (se houver) para diagnóstico na UI.
    pub fn load_checked(data_dir: &Path) -> (Self, Option<String>) {
        let path = data_dir.join("mcp.json");
        let Ok(raw) = std::fs::read_to_string(&path) else {
            return (Self::default(), None);
        };
        match serde_json::from_str::<McpConfig>(&raw) {
            Ok(config) => (config, None),
            Err(error) => (
                Self::default(),
                Some(format!("mcp.json invalid: {error}")),
            ),
        }
    }

    /// Servidores habilitados com nome único.
    pub fn enabled_servers(&self) -> Vec<&McpServerConfig> {
        let mut seen = HashSet::new();
        self.servers
            .iter()
            .filter(|server| server.enabled && !server.command.trim().is_empty())
            .filter(|server| seen.insert(server.name.clone()))
            .collect()
    }
}

/// Tool descoberta em um servidor MCP.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct McpToolInfo {
    pub server: String,
    pub name: String,
    /// Nome exposto ao modelo (`mcp__servidor__tool`).
    pub wire_name: String,
    pub description: String,
    pub input_schema: Value,
}

/// Entrada para criar/atualizar um servidor pela UI.
///
/// `env` traz somente valores novos/alterados; `keepEnv` preserva chaves já
/// existentes (o renderer recebe só os nomes das chaves, nunca os valores).
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct McpServerInput {
    pub name: String,
    pub command: String,
    #[serde(default)]
    pub args: Vec<String>,
    #[serde(default)]
    pub cwd: Option<String>,
    #[serde(default = "default_true")]
    pub enabled: bool,
    #[serde(default)]
    pub env: HashMap<String, String>,
    #[serde(default)]
    pub keep_env: Vec<String>,
}

/// Status público de um servidor (sem `env`).
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct McpServerView {
    pub name: String,
    pub enabled: bool,
    pub command: String,
    pub args: Vec<String>,
    pub cwd: Option<String>,
    pub env_keys: Vec<String>,
    pub status: String,
    pub tools_count: usize,
    pub error: Option<String>,
    /// Versão de protocolo negociada no `initialize` (presente quando conectado).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub protocol_version: Option<String>,
}

/// Tool exposta no status (sem schema completo para manter o payload leve).
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct McpToolView {
    pub server: String,
    pub name: String,
    pub wire_name: String,
    pub description: String,
}

/// Status completo para Settings/editor de agente.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct McpStatusView {
    pub servers: Vec<McpServerView>,
    pub tools: Vec<McpToolView>,
    pub config_path: String,
    pub config_error: Option<String>,
}

#[derive(Debug, Clone)]
struct ServerStatus {
    state: &'static str,
    error: Option<String>,
    protocol_version: Option<String>,
}

#[derive(Debug, Clone, Default)]
struct CachedTools {
    by_server: HashMap<String, Vec<McpToolInfo>>,
}

/// Sanitiza nomes para o wire (`[a-zA-Z0-9_]`).
pub fn sanitize_name(value: &str) -> String {
    let mut out = String::with_capacity(value.len());
    for ch in value.chars() {
        if ch.is_ascii_alphanumeric() {
            out.push(ch.to_ascii_lowercase());
        } else if ch == '-' || ch == '_' || ch == '.' || ch == ' ' {
            out.push('_');
        }
    }
    while out.contains("__") {
        out = out.replace("__", "_");
    }
    out.trim_matches('_').to_string()
}

/// Nome wire de uma tool MCP.
pub fn wire_name(server: &str, tool: &str) -> String {
    format!("mcp__{}__{}", sanitize_name(server), sanitize_name(tool))
}

/// Separa `mcp__servidor__tool` em (servidor, tool) sanitizados.
pub fn parse_wire_name(name: &str) -> Option<(&str, &str)> {
    let rest = name.strip_prefix("mcp__")?;
    let (server, tool) = rest.split_once("__")?;
    if server.is_empty() || tool.is_empty() {
        return None;
    }
    Some((server, tool))
}

fn env_key_is_valid(key: &str) -> bool {
    let mut chars = key.chars();
    let Some(first) = chars.next() else {
        return false;
    };
    if !(first.is_ascii_alphabetic() || first == '_') {
        return false;
    }
    chars.all(|ch| ch.is_ascii_alphanumeric() || ch == '_')
}

fn validate_server_input(input: &McpServerInput) -> Result<McpServerConfig, String> {
    let name = input.name.trim().to_string();
    if name.is_empty() || name.chars().count() > MAX_SERVER_NAME_CHARS {
        return Err(format!(
            "MCP_INVALID: server name must be 1..{MAX_SERVER_NAME_CHARS} characters"
        ));
    }
    if name.chars().any(|ch| ch.is_control()) {
        return Err("MCP_INVALID: server name contains control characters".to_string());
    }
    if sanitize_name(&name).is_empty() {
        return Err("MCP_INVALID: server name has no wire-safe characters".to_string());
    }
    let command = input.command.trim().to_string();
    if command.is_empty() {
        return Err("MCP_INVALID: command is required".to_string());
    }
    if command.chars().any(|ch| ch == '\n' || ch == '\r' || ch == '\0') {
        return Err("MCP_INVALID: command contains invalid characters".to_string());
    }
    if input.args.len() > MAX_ARGS {
        return Err(format!("MCP_INVALID: at most {MAX_ARGS} arguments are allowed"));
    }
    let mut args = Vec::with_capacity(input.args.len());
    for arg in &input.args {
        if arg.chars().count() > MAX_ARG_CHARS {
            return Err(format!(
                "MCP_INVALID: each argument must be at most {MAX_ARG_CHARS} characters"
            ));
        }
        if arg.contains('\0') || arg.contains('\n') || arg.contains('\r') {
            return Err("MCP_INVALID: arguments cannot contain line breaks or NUL".to_string());
        }
        args.push(arg.clone());
    }
    if input.env.len() > MAX_ENV_ENTRIES {
        return Err(format!(
            "MCP_INVALID: at most {MAX_ENV_ENTRIES} environment entries are allowed"
        ));
    }
    for (key, value) in &input.env {
        if key.chars().count() > MAX_ENV_KEY_CHARS || !env_key_is_valid(key) {
            return Err(format!("MCP_INVALID: invalid environment key `{key}`"));
        }
        if value.chars().count() > MAX_ENV_VALUE_CHARS {
            return Err(format!(
                "MCP_INVALID: environment value for `{key}` is too long"
            ));
        }
    }
    let cwd = input
        .cwd
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(str::to_string);
    Ok(McpServerConfig {
        name,
        command,
        args,
        env: HashMap::new(),
        enabled: input.enabled,
        cwd,
    })
}

fn write_config_atomic(path: &Path, config: &McpConfig) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)
            .map_err(|error| format!("MCP_CONFIG_WRITE: {error}"))?;
    }
    let contents = serde_json::to_string_pretty(config)
        .map_err(|error| format!("MCP_CONFIG_SERIALIZE: {error}"))?;
    let file_name = path
        .file_name()
        .map(|name| name.to_string_lossy().to_string())
        .unwrap_or_else(|| "mcp.json".to_string());
    let tmp = path.with_file_name(format!(
        "{file_name}.{}.tmp",
        uuid::Uuid::new_v4().simple()
    ));
    let write_tmp = || -> std::io::Result<()> {
        use std::io::Write;
        let mut options = std::fs::OpenOptions::new();
        options.write(true).create_new(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            options.mode(0o600);
        }
        let mut file = options.open(&tmp)?;
        file.write_all(contents.as_bytes())?;
        file.sync_all()
    };
    let result = match write_tmp() {
        Ok(()) => match std::fs::rename(&tmp, path) {
            Ok(()) => Ok(()),
            Err(_) => {
                // Same-volume rename is atomic on Windows and Unix; this
                // fallback only exists for exotic filesystems.
                let fallback = std::fs::write(path, contents.as_bytes()).map(|_| {
                    #[cfg(unix)]
                    {
                        use std::os::unix::fs::PermissionsExt;
                        let _ = std::fs::set_permissions(
                            path,
                            std::fs::Permissions::from_mode(0o600),
                        );
                    }
                });
                let _ = std::fs::remove_file(&tmp);
                fallback
            }
        },
        Err(error) => Err(error),
    };
    if result.is_err() {
        let _ = std::fs::remove_file(&tmp);
    }
    result.map_err(|error| format!("MCP_CONFIG_WRITE: {error}"))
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

/// Falha de uma chamada JSON-RPC: erro de protocolo devolvido pelo servidor
/// (preservado estruturado para o handshake classificar versão) ou falha de
/// transporte/processo.
#[derive(Debug)]
enum RpcFailure {
    Protocol(Value),
    Transport(String),
}

impl RpcFailure {
    fn into_message(self) -> String {
        match self {
            RpcFailure::Protocol(error) => format!("MCP_PROTOCOL: {error}"),
            RpcFailure::Transport(message) => message,
        }
    }
}

#[derive(Debug)]
enum RpcCallError {
    Rpc(RpcFailure),
    Timeout,
}

enum ConnectError {
    UnsupportedProtocol {
        detail: String,
        supported: Option<Vec<String>>,
    },
    Fatal(String),
}

/// Resolve o comando para o executável real que o `Command` consegue iniciar.
///
/// No Windows, gerenciadores de pacotes instalam shims sem extensão (script
/// POSIX) ao lado da variante nativa (`npx` + `npx.cmd`). `Command::new` não
/// executa o shim sem extensão, então procuramos `.exe`/`.cmd`/`.bat`/`.com`
/// antes do nome puro, respeitando o `PATH` de `config.env` quando presente.
fn resolve_spawn_program(command: &str, env: &HashMap<String, String>) -> PathBuf {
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

/// Reconhece rejeição de versão de protocolo, inclusive quando o bridge
/// (`mcp-remote`) embrulha o erro do servidor remoto em `-32001`.
fn is_unsupported_protocol_error(error: &Value) -> bool {
    if error.get("code").and_then(Value::as_i64) == Some(-32022) {
        return true;
    }
    let message = error
        .get("message")
        .and_then(Value::as_str)
        .unwrap_or_default()
        .to_ascii_lowercase();
    if message.contains("unsupportedprotocolversion")
        || message.contains("unrecognizedprotocolversion")
    {
        return true;
    }
    if message.contains("unsupported protocol")
        || message.contains("unrecognized protocol")
    {
        return true;
    }
    message.contains("protocol version")
        && ["unsupported", "unrecognized", "not supported", "invalid"]
            .iter()
            .any(|needle| message.contains(needle))
}

/// Versões que o servidor declarou suportar em `error.data.supported`.
fn server_supported_versions(error: &Value) -> Option<Vec<String>> {
    error
        .get("data")
        .and_then(|data| data.get("supported"))
        .or_else(|| error.get("supported"))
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
        .filter(|versions| !versions.is_empty())
}

/// Próxima versão a tentar depois de uma rejeição: prefere a mais alta que o
/// servidor declarou suportar entre as ainda não tentadas; sem essa lista,
/// desce na ordem de `MCP_PROTOCOL_VERSIONS`.
fn next_protocol_index(
    current: usize,
    server_supported: Option<&[String]>,
    tried: &[&str],
) -> Option<usize> {
    if let Some(supported) = server_supported {
        return MCP_PROTOCOL_VERSIONS
            .iter()
            .enumerate()
            .find(|(_, version)| {
                !tried.contains(*version)
                    && supported.iter().any(|item| item.as_str() == **version)
            })
            .map(|(index, _)| index);
    }
    let next = current + 1;
    (next < MCP_PROTOCOL_VERSIONS.len()).then_some(next)
}

/// Indícios no stderr de que o servidor está conduzindo um fluxo de
/// autenticação (ex.: `mcp-remote` abrindo o navegador para OAuth).
fn stderr_suggests_auth_flow<'a>(lines: impl IntoIterator<Item = &'a str>) -> bool {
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

/// Loga o final do stderr do servidor apenas no log local do app (nunca no
/// status, nos eventos ou no resultado de tool).
fn log_stderr_tail(server: &str, error: &str, tail: &[String]) {
    if tail.is_empty() {
        eprintln!("MCP `{server}`: {error}");
        return;
    }
    let recent: Vec<String> = tail.iter().rev().take(8).cloned().collect::<Vec<_>>();
    let recent: Vec<&str> = recent.iter().rev().map(String::as_str).collect();
    eprintln!(
        "MCP `{server}`: {error} (stderr: {})",
        recent.join(" | ")
    );
}

/// Encerra o processo e seus filhos (best effort) antes do `start_kill`.
fn kill_child_tree(child: &mut tokio::process::Child) {
    if let Some(pid) = child.id() {
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            const CREATE_NO_WINDOW: u32 = 0x0800_0000;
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

struct ClientInner {
    tx: mpsc::UnboundedSender<RpcRequest>,
    pending: Mutex<HashMap<u64, oneshot::Sender<Result<Value, RpcFailure>>>>,
    next_id: AtomicU64,
    tools: RwLock<Vec<McpToolInfo>>,
    negotiated_version: RwLock<String>,
    child: Mutex<Option<tokio::process::Child>>,
    alive: AtomicBool,
    stderr_tail: Mutex<VecDeque<String>>,
    tasks: Mutex<Vec<JoinHandle<()>>>,
}

impl ClientInner {
    fn alive(&self) -> bool {
        self.alive.load(Ordering::Relaxed)
    }

    fn negotiated_version(&self) -> String {
        self.negotiated_version.read().clone()
    }

    fn set_negotiated_version(&self, version: &str) {
        *self.negotiated_version.write() = version.to_string();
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

    /// Kills the child, aborts reader/writer tasks and fails every pending call.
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

    /// Envia uma requisição e aguarda a resposta. `should_extend` é consultado
    /// ao fim de `initial_timeout`: se devolver `true`, estende a espera até
    /// `max_timeout` (usado no `initialize` durante OAuth).
    async fn request_rpc_extend(
        &self,
        method: &str,
        params: Value,
        initial_timeout: Duration,
        max_timeout: Duration,
        should_extend: impl Fn(&Self) -> bool,
    ) -> Result<Value, RpcCallError> {
        if !self.alive() {
            return Err(RpcCallError::Rpc(RpcFailure::Transport(
                "MCP_UNAVAILABLE: server is not running".to_string(),
            )));
        }
        let id = self.next_id.fetch_add(1, Ordering::Relaxed);
        let (reply_tx, mut reply_rx) = oneshot::channel();
        self.pending.lock().insert(id, reply_tx);
        // A guarda remove o `pending` se o future for cancelado por timeout do
        // chamador antes de a resposta chegar.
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
        if self
            .tx
            .send(RpcRequest::Request { payload })
            .is_err()
        {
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
                _ = &mut sleep => {
                    if deadline < max_deadline && should_extend(self) {
                        deadline = max_deadline;
                        continue;
                    }
                    return Err(RpcCallError::Timeout);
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
        self.request_rpc_extend(method, params, timeout, timeout, |_| false)
            .await
    }
}

impl Drop for ClientInner {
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

/// Um cliente conectado a um servidor MCP.
#[derive(Clone)]
pub struct McpClient {
    inner: Arc<ClientInner>,
}

impl McpClient {
    /// Conecta anunciando a revisão mais nova e negocia para baixo conforme a
    /// resposta/erro do servidor. Cada tentativa usa um processo novo.
    async fn connect(config: &McpServerConfig) -> Result<Self, String> {
        let mut index = 0usize;
        let mut tried: Vec<&'static str> = Vec::new();
        let mut last_protocol_error: Option<String> = None;
        while index < MCP_PROTOCOL_VERSIONS.len() {
            let version = MCP_PROTOCOL_VERSIONS[index];
            tried.push(version);
            match Self::connect_once(config, version).await {
                Ok(client) => return Ok(client),
                Err(ConnectError::Fatal(message)) => return Err(message),
                Err(ConnectError::UnsupportedProtocol { detail, supported }) => {
                    last_protocol_error = Some(detail);
                    if let Some(next) = next_protocol_index(index, supported.as_deref(), &tried) {
                        index = next;
                        continue;
                    }
                    break;
                }
            }
        }
        Err(format!(
            "MCP_INIT: `{}`: MCP_PROTOCOL: no mutually supported protocol version (client: {}; tried: {}): {}",
            config.name,
            MCP_PROTOCOL_VERSIONS.join(", "),
            tried.join(", "),
            last_protocol_error.unwrap_or_else(|| "server rejected initialize".to_string()),
        ))
    }

    async fn connect_once(
        config: &McpServerConfig,
        protocol_version: &'static str,
    ) -> Result<Self, ConnectError> {
        let program = resolve_spawn_program(&config.command, &config.env);
        let mut command = tokio::process::Command::new(&program);
        command
            .args(&config.args)
            .stdin(std::process::Stdio::piped())
            .stdout(std::process::Stdio::piped())
            .stderr(std::process::Stdio::piped())
            .kill_on_drop(true);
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
            ConnectError::Fatal(format!(
                "MCP_SPAWN: server `{}` (`{}`): {error}",
                config.name,
                program.display()
            ))
        })?;
        let stdin = child.stdin.take().ok_or_else(|| {
            ConnectError::Fatal(crate::i18n::t("mcp.errors.stdinUnavailable"))
        })?;
        let stdout = child.stdout.take().ok_or_else(|| {
            ConnectError::Fatal(crate::i18n::t("mcp.errors.stdoutUnavailable"))
        })?;
        let stderr = child.stderr.take();

        let (request_tx, mut request_rx) = mpsc::unbounded_channel::<RpcRequest>();
        let inner = Arc::new(ClientInner {
            tx: request_tx,
            pending: Mutex::new(HashMap::new()),
            next_id: AtomicU64::new(1),
            tools: RwLock::new(Vec::new()),
            negotiated_version: RwLock::new(String::new()),
            child: Mutex::new(Some(child)),
            alive: AtomicBool::new(true),
            stderr_tail: Mutex::new(VecDeque::new()),
            tasks: Mutex::new(Vec::new()),
        });

        // Escritor: serializa mensagens no stdin do servidor.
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

        // Leitor: linha → JSON-RPC; responde ao `pending` e trata requests do servidor.
        let reader_inner = inner.clone();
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
                    // Server-initiated request: answer `ping`; reject the rest so
                    // the server never waits forever for an unsupported method.
                    if let Some(id) = id {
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
                    }
                    // Notifications have no id and are ignored.
                    continue;
                }
                let Some(id) = id.and_then(|value| value.as_u64()) else {
                    continue;
                };
                let Some(sender) = reader_inner.pending.lock().remove(&id) else {
                    continue;
                };
                if let Some(error) = message.get("error") {
                    let _ = sender.send(Err(RpcFailure::Protocol(error.clone())));
                } else {
                    let _ = sender.send(Ok(message.get("result").cloned().unwrap_or(Value::Null)));
                }
            }
            reader_inner.mark_disconnected();
        });

        // Drena stderr para não travar o servidor e mantém um tail diagnóstico.
        let stderr_task = stderr.map(|stderr| {
            let stderr_inner = inner.clone();
            tokio::spawn(async move {
                let mut lines = BufReader::new(stderr).lines();
                while let Ok(Some(line)) = lines.next_line().await {
                    stderr_inner.push_stderr(line);
                }
            })
        });

        {
            let mut tasks = inner.tasks.lock();
            tasks.push(writer);
            tasks.push(reader);
            if let Some(task) = stderr_task {
                tasks.push(task);
            }
        }

        let client = Self { inner };
        let initialized = client
            .inner
            .request_rpc_extend(
                "initialize",
                json!({
                    "protocolVersion": protocol_version,
                    "capabilities": {},
                    "clientInfo": { "name": "zylara", "version": env!("CARGO_PKG_VERSION") }
                }),
                CONNECT_TIMEOUT,
                AUTH_CONNECT_TIMEOUT,
                |inner| inner.stderr_suggests_auth_flow(),
            )
            .await;
        let result = match initialized {
            Ok(result) => result,
            Err(RpcCallError::Rpc(RpcFailure::Protocol(error)))
                if is_unsupported_protocol_error(&error) =>
            {
                let supported = server_supported_versions(&error);
                let detail = error.to_string();
                client.shutdown();
                return Err(ConnectError::UnsupportedProtocol { detail, supported });
            }
            Err(RpcCallError::Rpc(failure)) => {
                let message = failure.into_message();
                log_stderr_tail(&config.name, &message, &client.stderr_tail());
                client.shutdown();
                return Err(ConnectError::Fatal(format!(
                    "MCP_INIT: `{}`: {message}",
                    config.name
                )));
            }
            Err(RpcCallError::Timeout) => {
                let timeout_error = crate::i18n::t_args(
                    "mcp.errors.initializeTimeout",
                    &[("server", &config.name)],
                );
                log_stderr_tail(&config.name, &timeout_error, &client.stderr_tail());
                client.shutdown();
                return Err(ConnectError::Fatal(timeout_error));
            }
        };

        let selected = match result.get("protocolVersion") {
            Some(Value::String(version)) => Some(version.trim().to_string()),
            Some(Value::Null) | None => None,
            Some(_) => {
                client.shutdown();
                return Err(ConnectError::Fatal(format!(
                    "MCP_INIT: `{}`: MCP_PROTOCOL: initialize returned an invalid protocolVersion",
                    config.name
                )));
            }
        };
        let negotiated = match selected {
            Some(version) if MCP_PROTOCOL_VERSIONS.contains(&version.as_str()) => version,
            Some(version) => {
                client.shutdown();
                return Err(ConnectError::Fatal(format!(
                    "MCP_INIT: `{}`: MCP_PROTOCOL: server selected unsupported protocol version `{version}` (client supports: {})",
                    config.name,
                    MCP_PROTOCOL_VERSIONS.join(", "),
                )));
            }
            None => protocol_version.to_string(),
        };
        client.inner.set_negotiated_version(&negotiated);
        // The initialized notification is required after a successful
        // initialize handshake; servers may wait for it before tools/list.
        client.notify("notifications/initialized", json!({}));
        Ok(client)
    }

    fn protocol_version(&self) -> String {
        self.inner.negotiated_version()
    }

    fn is_alive(&self) -> bool {
        self.inner.alive()
    }

    fn shutdown(&self) {
        self.inner.shutdown();
    }

    fn stderr_tail(&self) -> Vec<String> {
        self.inner.stderr_tail.lock().iter().cloned().collect()
    }

    fn notify(&self, method: &str, params: Value) {
        let message = json!({ "jsonrpc": "2.0", "method": method, "params": params });
        let _ = self
            .inner
            .tx
            .send(RpcRequest::Notify(message.to_string()));
    }

    async fn request(&self, method: &str, params: Value) -> Result<Value, String> {
        match self
            .inner
            .request_rpc(method, params, REQUEST_TIMEOUT)
            .await
        {
            Ok(result) => Ok(result),
            Err(RpcCallError::Rpc(failure)) => Err(failure.into_message()),
            Err(RpcCallError::Timeout) => Err(format!(
                "MCP_TIMEOUT: `{method}` exceeded {}s",
                REQUEST_TIMEOUT.as_secs()
            )),
        }
    }

    /// Lista as tools do servidor (com paginação e cache por cliente).
    pub async fn list_tools(&self, server: &str) -> Result<Vec<McpToolInfo>, String> {
        let mut tools = Vec::new();
        let mut seen_wire = HashSet::new();
        let mut seen_cursors = HashSet::new();
        let mut cursor: Option<String> = None;
        for _ in 0..MAX_TOOLS_LIST_PAGES {
            let params = match &cursor {
                Some(value) => json!({ "cursor": value }),
                None => json!({}),
            };
            let response = self.request("tools/list", params).await?;
            let Some(items) = response.get("tools").and_then(Value::as_array) else {
                return Err("MCP_PROTOCOL: `tools/list` returned no `tools`".to_string());
            };
            for item in items {
                let Some(name) = item.get("name").and_then(Value::as_str) else {
                    continue;
                };
                let wire = wire_name(server, name);
                if !seen_wire.insert(wire.clone()) {
                    continue;
                }
                let schema = item
                    .get("inputSchema")
                    .cloned()
                    .filter(Value::is_object)
                    .unwrap_or_else(|| json!({ "type": "object", "properties": {} }));
                tools.push(McpToolInfo {
                    server: server.to_string(),
                    name: name.to_string(),
                    wire_name: wire,
                    description: item
                        .get("description")
                        .and_then(Value::as_str)
                        .unwrap_or("MCP tool")
                        .to_string(),
                    input_schema: schema,
                });
            }
            let next = response
                .get("nextCursor")
                .and_then(Value::as_str)
                .map(str::trim)
                .filter(|value| !value.is_empty())
                .map(str::to_string);
            match next {
                Some(value) if seen_cursors.insert(value.clone()) => cursor = Some(value),
                _ => break,
            }
        }
        *self.inner.tools.write() = tools.clone();
        Ok(tools)
    }

    /// Executa `tools/call` e devolve o resultado bruto do servidor.
    pub async fn call_tool(&self, name: &str, arguments: Value) -> Result<Value, String> {
        self.request(
            "tools/call",
            json!({ "name": name, "arguments": arguments }),
        )
        .await
    }
}

impl std::fmt::Debug for McpClient {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter.write_str("McpClient")
    }
}

/// Dono dos servidores MCP do app (configuração mutável, conexão preguiçosa,
/// cache de tools e status por servidor).
pub struct McpManager {
    data_dir: PathBuf,
    config: RwLock<McpConfig>,
    config_error: RwLock<Option<String>>,
    clients: Mutex<HashMap<String, Arc<McpClient>>>,
    statuses: RwLock<HashMap<String, ServerStatus>>,
    tools: RwLock<CachedTools>,
    refresh_lock: tokio::sync::Mutex<()>,
    last_refresh: RwLock<Option<Instant>>,
    setup: setup::McpSetupRegistry,
}

impl McpManager {
    pub fn load(data_dir: &Path) -> Self {
        let (config, config_error) = McpConfig::load_checked(data_dir);
        Self {
            data_dir: data_dir.to_path_buf(),
            config: RwLock::new(config),
            config_error: RwLock::new(config_error),
            clients: Mutex::new(HashMap::new()),
            statuses: RwLock::new(HashMap::new()),
            tools: RwLock::new(CachedTools::default()),
            refresh_lock: tokio::sync::Mutex::new(()),
            last_refresh: RwLock::new(None),
            setup: setup::McpSetupRegistry::new(),
        }
    }

    pub fn empty() -> Self {
        Self {
            data_dir: PathBuf::new(),
            config: RwLock::new(McpConfig::default()),
            config_error: RwLock::new(None),
            clients: Mutex::new(HashMap::new()),
            statuses: RwLock::new(HashMap::new()),
            tools: RwLock::new(CachedTools::default()),
            refresh_lock: tokio::sync::Mutex::new(()),
            last_refresh: RwLock::new(None),
            setup: setup::McpSetupRegistry::new(),
        }
    }

    /// Snapshot da configuração (sem lock exposto). `env` continua presente
    /// apenas no backend; a UI usa [`Self::status_view`].
    pub fn config(&self) -> McpConfig {
        self.config.read().clone()
    }

    pub fn config_path(&self) -> PathBuf {
        self.data_dir.join("mcp.json")
    }

    /// Tools em cache (sem I/O; usado para montar o wire de um turno).
    pub fn cached_tools(&self) -> Vec<McpToolInfo> {
        let config = self.config.read().clone();
        let tools = self.tools.read();
        let mut out = Vec::new();
        let mut seen = HashSet::new();
        for server in config.enabled_servers() {
            let Some(list) = tools.by_server.get(&server.name) else {
                continue;
            };
            for tool in list {
                if tool.server == server.name && seen.insert(tool.wire_name.clone()) {
                    out.push(tool.clone());
                }
            }
        }
        out
    }

    pub fn has_servers(&self) -> bool {
        !self.config.read().enabled_servers().is_empty()
    }

    /// Status completo e redigido para UI/diagnóstico (não inicia processos).
    pub fn status_view(&self) -> McpStatusView {
        let config = self.config.read().clone();
        let statuses = self.statuses.read().clone();
        let tools_counts: HashMap<String, usize> = {
            let tools = self.tools.read();
            tools
                .by_server
                .iter()
                .map(|(name, list)| (name.clone(), list.len()))
                .collect()
        };
        let mut servers = Vec::with_capacity(config.servers.len());
        for server in &config.servers {
            let (status, error, protocol_version) = if !server.enabled {
                ("disabled".to_string(), None, None)
            } else if server.command.trim().is_empty() {
                (
                    "error".to_string(),
                    Some("MCP_INVALID: command is empty".to_string()),
                    None,
                )
            } else {
                match statuses.get(&server.name) {
                    Some(entry) => (
                        entry.state.to_string(),
                        entry.error.clone(),
                        entry.protocol_version.clone(),
                    ),
                    None => ("idle".to_string(), None, None),
                }
            };
            let mut env_keys: Vec<String> = server.env.keys().cloned().collect();
            env_keys.sort();
            servers.push(McpServerView {
                name: server.name.clone(),
                enabled: server.enabled,
                command: server.command.clone(),
                args: server.args.clone(),
                cwd: server.cwd.clone(),
                env_keys,
                tools_count: tools_counts.get(&server.name).copied().unwrap_or(0),
                status,
                error,
                protocol_version,
            });
        }
        let flat_tools = self.cached_tools();
        McpStatusView {
            servers,
            tools: flat_tools
                .into_iter()
                .map(|tool| McpToolView {
                    server: tool.server,
                    name: tool.name,
                    wire_name: tool.wire_name,
                    description: tool.description,
                })
                .collect(),
            config_path: self.config_path().to_string_lossy().to_string(),
            config_error: self.config_error.read().clone(),
        }
    }

    fn set_status(&self, name: &str, state: &'static str, error: Option<String>) {
        self.set_status_with_protocol(name, state, error, None);
    }

    fn set_status_with_protocol(
        &self,
        name: &str,
        state: &'static str,
        error: Option<String>,
        protocol_version: Option<String>,
    ) {
        self.statuses.write().insert(
            name.to_string(),
            ServerStatus {
                state,
                error,
                protocol_version,
            },
        );
    }

    fn remove_client(&self, name: &str) {
        if let Some(client) = self.clients.lock().remove(name) {
            client.shutdown();
        }
    }

    fn drop_server_runtime(&self, name: &str) {
        self.remove_client(name);
        self.tools.write().by_server.remove(name);
        self.statuses.write().remove(name);
    }

    async fn client_locked(&self, server: &McpServerConfig) -> Result<Arc<McpClient>, String> {
        if let Some(client) = self.clients.lock().get(&server.name).cloned() {
            if client.is_alive() {
                return Ok(client);
            }
            self.remove_client(&server.name);
        }
        let client = Arc::new(McpClient::connect(server).await?);
        self.clients
            .lock()
            .insert(server.name.clone(), client.clone());
        Ok(client)
    }

    /// Conecta/atualiza um servidor. O chamador deve segurar `refresh_lock`.
    async fn refresh_server_locked(&self, server: &McpServerConfig) -> Result<(), String> {
        if !server.enabled || server.command.trim().is_empty() {
            self.drop_server_runtime(&server.name);
            if !server.enabled {
                self.set_status(&server.name, "disabled", None);
            } else {
                self.set_status(
                    &server.name,
                    "error",
                    Some("MCP_INVALID: command is empty".to_string()),
                );
            }
            return Ok(());
        }
        let result = match self.client_locked(server).await {
            Ok(client) => match client.list_tools(&server.name).await {
                Ok(tools) => Ok((tools, client.protocol_version())),
                Err(error) => {
                    log_stderr_tail(&server.name, &error, &client.stderr_tail());
                    Err(error)
                }
            },
            Err(error) => Err(error),
        };
        match result {
            Ok((tools, protocol_version)) => {
                self.tools
                    .write()
                    .by_server
                    .insert(server.name.clone(), tools);
                self.set_status_with_protocol(
                    &server.name,
                    "connected",
                    None,
                    Some(protocol_version),
                );
                Ok(())
            }
            Err(error) => {
                eprintln!("MCP `{}`: {error}", server.name);
                // A failed server must not keep stale tools or a dead client.
                self.remove_client(&server.name);
                self.tools.write().by_server.remove(&server.name);
                self.set_status(&server.name, "error", Some(error.clone()));
                Err(error)
            }
        }
    }

    /// Atualiza todos os servidores habilitados (conexões em paralelo).
    pub async fn refresh(&self) -> McpStatusView {
        let _guard = self.refresh_lock.lock().await;
        self.refresh_all_locked().await;
        self.status_view()
    }

    async fn refresh_all_locked(&self) {
        let config = self.config.read().clone();
        let configured: HashSet<String> =
            config.servers.iter().map(|server| server.name.clone()).collect();
        // Cleanup removed servers.
        let stale_clients: Vec<String> = self
            .clients
            .lock()
            .keys()
            .filter(|name| !configured.contains(*name))
            .cloned()
            .collect();
        for name in stale_clients {
            self.remove_client(&name);
        }
        {
            let mut tools = self.tools.write();
            tools.by_server.retain(|name, _| configured.contains(name));
        }
        self.statuses
            .write()
            .retain(|name, _| configured.contains(name));

        let mut seen_raw = HashSet::new();
        let mut seen_sanitized = HashMap::new();
        let mut futures = Vec::new();
        for server in &config.servers {
            if !server.enabled {
                self.drop_server_runtime(&server.name);
                self.set_status(&server.name, "disabled", None);
                continue;
            }
            if server.command.trim().is_empty() {
                self.drop_server_runtime(&server.name);
                self.set_status(
                    &server.name,
                    "error",
                    Some("MCP_INVALID: command is empty".to_string()),
                );
                continue;
            }
            if !seen_raw.insert(server.name.clone()) {
                // Duplicate raw names in a hand-edited config share one runtime
                // slot; keep the first entry instead of clobbering its status.
                continue;
            }
            let sanitized = sanitize_name(&server.name);
            if sanitized.is_empty() {
                self.drop_server_runtime(&server.name);
                self.set_status(
                    &server.name,
                    "error",
                    Some("MCP_INVALID: server name has no wire-safe characters".to_string()),
                );
                continue;
            }
            if let Some(first) = seen_sanitized.get(&sanitized) {
                self.drop_server_runtime(&server.name);
                self.set_status(
                    &server.name,
                    "error",
                    Some(format!(
                        "MCP_NAME_COLLISION: server wire name collides with `{first}`"
                    )),
                );
                continue;
            }
            seen_sanitized.insert(sanitized, server.name.clone());
            futures.push(async move {
                let _ = self.refresh_server_locked(server).await;
            });
        }
        join_all(futures).await;
        *self.last_refresh.write() = Some(Instant::now());
    }

    /// Conecta os servidores habilitados e atualiza o cache de tools.
    /// Falhas por servidor não derrubam os demais (degradação honesta).
    pub async fn refresh_tools(&self) -> Vec<McpToolInfo> {
        self.refresh().await;
        self.cached_tools()
    }

    /// First turn with configured servers: connect once. Later turns use the
    /// cache; explicit refresh/CRUD commands update it.
    pub async fn ensure_ready(&self) {
        if !self.has_servers() {
            return;
        }
        if self.last_refresh.read().is_none() {
            self.refresh().await;
        }
    }

    /// Refresh of a single server (used after CRUD and by lazy `call`).
    pub async fn refresh_server(&self, name: &str) -> McpStatusView {
        let _guard = self.refresh_lock.lock().await;
        let server = {
            let config = self.config.read();
            config
                .servers
                .iter()
                .find(|server| server.name == name)
                .cloned()
        };
        if let Some(server) = server {
            let _ = self.refresh_server_locked(&server).await;
            *self.last_refresh.write() = Some(Instant::now());
        }
        self.status_view()
    }

    fn validate_name_collision(&self, config: &McpConfig, name: &str) -> Result<(), String> {
        let sanitized = sanitize_name(name);
        for other in &config.servers {
            if other.name != name && sanitize_name(&other.name) == sanitized {
                return Err(format!(
                    "MCP_NAME_COLLISION: `{name}` collides with `{}` on the wire",
                    other.name
                ));
            }
        }
        Ok(())
    }

    fn persist_config(&self, config: &McpConfig) -> Result<(), String> {
        let path = self.config_path();
        // Preserve a corrupt manual file before the first overwrite.
        let had_error = self.config_error.read().is_some();
        if had_error && path.exists() {
            let _ = std::fs::copy(&path, self.data_dir.join("mcp.json.bak"));
        }
        write_config_atomic(&path, config)?;
        *self.config_error.write() = None;
        Ok(())
    }

    /// Creates or updates a server, writes `mcp.json`, refreshes that server and
    /// returns the fresh redacted status.
    pub async fn save_server(&self, input: McpServerInput) -> Result<McpStatusView, String> {
        let _guard = self.refresh_lock.lock().await;
        let validated = validate_server_input(&input)?;
        let mut config = self.config.read().clone();
        self.validate_name_collision(&config, &validated.name)?;
        let existing_index = config
            .servers
            .iter()
            .position(|server| server.name == validated.name);
        let mut env = HashMap::new();
        if let Some(index) = existing_index {
            let existing = &config.servers[index];
            for key in &input.keep_env {
                if let Some(value) = existing.env.get(key) {
                    env.insert(key.clone(), value.clone());
                }
            }
        }
        for (key, value) in &input.env {
            if !value.is_empty() {
                // `keepEnv` is validated below only for new entries; values from
                // the input are validated by `validate_server_input` already.
                env.insert(key.clone(), value.clone());
            }
        }
        let mut server = validated;
        server.env = env;
        if let Some(index) = existing_index {
            config.servers[index] = server.clone();
        } else {
            config.servers.push(server.clone());
        }
        self.persist_config(&config)?;
        *self.config.write() = config;
        self.drop_server_runtime(&server.name);
        let _ = self.refresh_server_locked(&server).await;
        *self.last_refresh.write() = Some(Instant::now());
        Ok(self.status_view())
    }

    /// Enables/disables a server and refreshes it when it becomes active.
    pub async fn set_server_enabled(
        &self,
        name: &str,
        enabled: bool,
    ) -> Result<McpStatusView, String> {
        let _guard = self.refresh_lock.lock().await;
        let mut config = self.config.read().clone();
        let Some(server) = config
            .servers
            .iter_mut()
            .find(|server| server.name == name)
        else {
            return Err(format!("MCP_UNKNOWN_SERVER: `{name}`"));
        };
        if server.enabled == enabled {
            return Ok(self.status_view());
        }
        server.enabled = enabled;
        let stored = server.clone();
        self.persist_config(&config)?;
        *self.config.write() = config;
        self.drop_server_runtime(name);
        if enabled {
            let _ = self.refresh_server_locked(&stored).await;
        } else {
            self.set_status(name, "disabled", None);
        }
        *self.last_refresh.write() = Some(Instant::now());
        Ok(self.status_view())
    }

    /// Removes a server and its runtime state.
    pub async fn remove_server(&self, name: &str) -> Result<McpStatusView, String> {
        let _guard = self.refresh_lock.lock().await;
        let mut config = self.config.read().clone();
        let before = config.servers.len();
        config.servers.retain(|server| server.name != name);
        if config.servers.len() == before {
            return Err(format!("MCP_UNKNOWN_SERVER: `{name}`"));
        }
        self.persist_config(&config)?;
        *self.config.write() = config;
        self.drop_server_runtime(name);
        *self.last_refresh.write() = Some(Instant::now());
        Ok(self.status_view())
    }

    fn find_tool(&self, server_name: &str, wire: &str) -> Option<McpToolInfo> {
        self.tools
            .read()
            .by_server
            .get(server_name)?
            .iter()
            .find(|tool| tool.wire_name == wire)
            .cloned()
    }

    fn client_alive(&self, server_name: &str) -> bool {
        self.clients
            .lock()
            .get(server_name)
            .is_some_and(|client| client.is_alive())
    }

    /// Executa uma tool MCP pelo nome wire. Só aceita servidor habilitado e tool
    /// presente no catálogo descoberto; busca/reconecta uma vez antes de falhar.
    pub async fn call(&self, wire: &str, arguments: Value) -> Result<Value, String> {
        let Some((server_wire, _)) = parse_wire_name(wire) else {
            return Err(format!("MCP_INVALID: tool name `{wire}`"));
        };
        let server = {
            let config = self.config.read();
            config
                .enabled_servers()
                .into_iter()
                .find(|server| sanitize_name(&server.name) == server_wire)
                .cloned()
                .ok_or_else(|| format!("MCP_UNKNOWN_SERVER: `{server_wire}`"))?
        };
        let mut tool = self.find_tool(&server.name, wire);
        let mut refresh_error = None;
        if tool.is_none() || !self.client_alive(&server.name) {
            let _guard = self.refresh_lock.lock().await;
            if tool.is_none() || !self.client_alive(&server.name) {
                let current = {
                    let config = self.config.read();
                    config
                        .enabled_servers()
                        .into_iter()
                        .find(|candidate| candidate.name == server.name)
                        .cloned()
                };
                if let Some(current) = current {
                    if let Err(error) = self.refresh_server_locked(&current).await {
                        refresh_error = Some(error);
                    }
                    *self.last_refresh.write() = Some(Instant::now());
                }
            }
            tool = self.find_tool(&server.name, wire);
        }
        let Some(tool) = tool else {
            if let Some(error) = refresh_error {
                return Err(error);
            }
            return Err(format!(
                "MCP_UNKNOWN_TOOL: `{wire}` is not in the discovered catalog"
            ));
        };
        let client = {
            let clients = self.clients.lock();
            clients
                .get(&server.name)
                .filter(|client| client.is_alive())
                .cloned()
        }
        .ok_or_else(|| format!("MCP_UNAVAILABLE: server `{}` is not connected", server.name))?;
        client.call_tool(&tool.name, arguments).await
    }

    /// Shared registry for pending MCP configuration cards (`mcp_manage`).
    pub fn setup_registry(&self) -> &setup::McpSetupRegistry {
        &self.setup
    }

    pub fn pending_setups_for(&self, conversation_id: &str) -> Vec<crate::domain::McpSetupRequest> {
        self.setup.pending_for(conversation_id)
    }

    pub fn get_setup(&self, request_id: &str) -> Option<crate::domain::McpSetupRequest> {
        self.setup.get(request_id)
    }

    pub fn resolve_setup(&self, response: setup::McpSetupResponse) -> bool {
        self.setup.resolve(response)
    }

    pub fn cancel_setups_for_conversation(&self, conversation_id: &str) -> usize {
        self.setup.cancel_for_conversation(conversation_id)
    }

    /// Seeds cached tools/config without spawning processes (unit tests only).
    #[cfg(test)]
    pub(crate) fn seed_for_test(
        &self,
        servers: Vec<McpServerConfig>,
        tools: Vec<McpToolInfo>,
    ) {
        *self.config.write() = McpConfig { servers };
        let mut by_server: HashMap<String, Vec<McpToolInfo>> = HashMap::new();
        for tool in tools {
            by_server
                .entry(tool.server.clone())
                .or_default()
                .push(tool);
        }
        self.tools.write().by_server = by_server;
        *self.last_refresh.write() = Some(Instant::now());
    }

    /// Kills every child process and clears runtime caches (app shutdown).
    pub fn shutdown(&self) {
        self.setup.cancel_all();
        let clients: Vec<Arc<McpClient>> = self
            .clients
            .lock()
            .drain()
            .map(|(_, client)| client)
            .collect();
        for client in clients {
            client.shutdown();
        }
        self.tools.write().by_server.clear();
        self.statuses.write().clear();
    }
}

impl Default for McpManager {
    fn default() -> Self {
        Self::empty()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sanitizes_names_for_the_wire() {
        assert_eq!(sanitize_name("File System"), "file_system");
        assert_eq!(sanitize_name("a--b"), "a_b");
        assert_eq!(wire_name("fs", "read-file"), "mcp__fs__read_file");
        assert_eq!(parse_wire_name("mcp__fs__read_file"), Some(("fs", "read_file")));
        assert_eq!(parse_wire_name("write_file"), None);
        assert_eq!(parse_wire_name("mcp__x"), None);
    }

    #[test]
    fn config_parses_tolerantly_and_filters_disabled() {
        let dir = tempfile::tempdir().expect("tempdir");
        std::fs::write(
            dir.path().join("mcp.json"),
            r#"{"servers":[
                {"name":"fs","command":"node","args":["server.js"]},
                {"name":"off","command":"node","enabled":false},
                {"name":"bad","command":""}
            ]}"#,
        )
        .expect("write");
        let config = McpConfig::load(dir.path());
        let enabled = config.enabled_servers();
        assert_eq!(enabled.len(), 1);
        assert_eq!(enabled[0].name, "fs");

        std::fs::write(dir.path().join("mcp.json"), "{ no json").expect("write");
        let (parsed, error) = McpConfig::load_checked(dir.path());
        assert!(parsed.servers.is_empty());
        assert!(error.is_some());
    }

    #[tokio::test]
    async fn manager_without_servers_degrades_honestly() {
        let manager = McpManager::empty();
        assert!(!manager.has_servers());
        assert!(manager.cached_tools().is_empty());
        assert!(manager.call("mcp__x__y", json!({})).await.is_err());
        assert!(manager.refresh_tools().await.is_empty());
    }

    #[tokio::test]
    async fn status_redacts_env_and_reports_config_path() {
        let dir = tempfile::tempdir().expect("tempdir");
        let mut env = HashMap::new();
        env.insert("API_KEY".to_string(), "super-secret-value".to_string());
        let manager = McpManager::load(dir.path());
        let input = McpServerInput {
            name: "secret-server".to_string(),
            command: "node".to_string(),
            args: vec![],
            cwd: None,
            enabled: false,
            env,
            keep_env: vec![],
        };
        let status = manager.save_server(input).await.expect("save");
        let json = serde_json::to_string(&status).expect("json");
        assert!(!json.contains("super-secret-value"));
        assert_eq!(status.servers[0].env_keys, vec!["API_KEY".to_string()]);
        assert_eq!(status.servers[0].status, "disabled");
        assert!(status.config_path.ends_with("mcp.json"));
    }

    #[tokio::test]
    async fn save_merges_kept_env_and_updates_the_config_file() {
        let dir = tempfile::tempdir().expect("tempdir");
        let manager = McpManager::load(dir.path());
        let mut env = HashMap::new();
        env.insert("TOKEN".to_string(), "old-secret".to_string());
        manager
            .save_server(McpServerInput {
                name: "srv".to_string(),
                command: "node".to_string(),
                args: vec!["a.js".to_string()],
                cwd: None,
                enabled: false,
                env,
                keep_env: vec![],
            })
            .await
            .expect("create");
        let status = manager
            .save_server(McpServerInput {
                name: "srv".to_string(),
                command: "node".to_string(),
                args: vec!["b.js".to_string()],
                cwd: None,
                enabled: false,
                env: HashMap::new(),
                keep_env: vec!["TOKEN".to_string()],
            })
            .await
            .expect("update");
        assert_eq!(status.servers[0].args, vec!["b.js".to_string()]);
        let stored = McpConfig::load(dir.path());
        assert_eq!(stored.servers[0].env.get("TOKEN").map(String::as_str), Some("old-secret"));
        let path = dir.path().join("mcp.json");
        let raw = std::fs::read_to_string(&path).expect("read config");
        assert!(raw.contains("b.js"));
    }

    #[tokio::test]
    async fn rejects_sanitized_server_name_collisions() {
        let dir = tempfile::tempdir().expect("tempdir");
        let manager = McpManager::load(dir.path());
        manager
            .save_server(McpServerInput {
                name: "File System".to_string(),
                command: "node".to_string(),
                args: vec![],
                cwd: None,
                enabled: false,
                env: HashMap::new(),
                keep_env: vec![],
            })
            .await
            .expect("first");
        let error = manager
            .save_server(McpServerInput {
                name: "file-system".to_string(),
                command: "node".to_string(),
                args: vec![],
                cwd: None,
                enabled: false,
                env: HashMap::new(),
                keep_env: vec![],
            })
            .await
            .expect_err("collision");
        assert!(error.contains("MCP_NAME_COLLISION"), "{error}");
    }

    #[tokio::test]
    async fn refresh_reports_errors_per_server_without_killing_others() {
        if !node_available() {
            eprintln!("node missing: MCP test skipped");
            return;
        }
        let dir = tempfile::tempdir().expect("tempdir");
        let script = dir.path().join("fake-mcp.js");
        std::fs::write(&script, FAKE_SERVER).expect("write server");
        let manager = McpManager::load(dir.path());
        manager
            .save_server(McpServerInput {
                name: "good".to_string(),
                command: "node".to_string(),
                args: vec![script.to_string_lossy().to_string()],
                cwd: None,
                enabled: true,
                env: HashMap::new(),
                keep_env: vec![],
            })
            .await
            .expect("good");
        let status = manager
            .save_server(McpServerInput {
                name: "bad".to_string(),
                command: "definitely-not-a-real-mcp-command-zylara".to_string(),
                args: vec![],
                cwd: None,
                enabled: true,
                env: HashMap::new(),
                keep_env: vec![],
            })
            .await
            .expect("bad saved");
        let good = status.servers.iter().find(|server| server.name == "good").expect("good status");
        let bad = status.servers.iter().find(|server| server.name == "bad").expect("bad status");
        assert_eq!(good.status, "connected");
        assert_eq!(good.tools_count, 1);
        assert_eq!(bad.status, "error");
        assert!(bad.error.as_deref().unwrap_or_default().contains("MCP_SPAWN"));
        assert_eq!(status.tools.len(), 1);
        assert_eq!(status.tools[0].wire_name, "mcp__good__echo");
    }

    #[tokio::test]
    async fn call_rejects_tools_outside_the_discovered_catalog() {
        if !node_available() {
            eprintln!("node missing: MCP test skipped");
            return;
        }
        let dir = tempfile::tempdir().expect("tempdir");
        let script = dir.path().join("fake-mcp.js");
        std::fs::write(&script, FAKE_SERVER).expect("write server");
        let manager = McpManager::load(dir.path());
        manager
            .save_server(McpServerInput {
                name: "fake".to_string(),
                command: "node".to_string(),
                args: vec![script.to_string_lossy().to_string()],
                cwd: None,
                enabled: true,
                env: HashMap::new(),
                keep_env: vec![],
            })
            .await
            .expect("save");
        let error = manager
            .call("mcp__fake__other", json!({}))
            .await
            .expect_err("unknown tool");
        assert!(error.contains("MCP_UNKNOWN_TOOL"), "{error}");
        let result = manager
            .call("mcp__fake__echo", json!({ "text": "oi" }))
            .await
            .expect("call");
        assert!(result["content"][0]["text"]
            .as_str()
            .expect("text")
            .contains("oi"));
    }

    /// Servidor MCP fake em Node (apenas stdio JSON-RPC por linha).
    /// `FAKE_PROTOCOL` altera o handshake: `echo` (padrão), `older`,
    /// `reject-new`, `wrapped-reject` (erro aninhado estilo mcp-remote) ou
    /// `reject-all`.
    const FAKE_SERVER: &str = r#"
const readline = require('readline');
const mode = process.env.FAKE_PROTOCOL || 'echo';
const rl = readline.createInterface({ input: process.stdin });
function fail(id, error) {
  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, error }) + '\n');
}
rl.on('line', (line) => {
  let message;
  try { message = JSON.parse(line); } catch { return; }
  if (message.id === undefined) { return; }
  if (message.method === 'notifications/initialized') { return; }
  let result;
  if (message.method === 'initialize') {
    const requested = (message.params && message.params.protocolVersion) || '2024-11-05';
    if (mode === 'wrapped-reject' && requested !== '2025-03-26') {
      const inner = JSON.stringify({
        jsonrpc: '2.0',
        error: { code: -32022, message: 'Unsupported/unrecognized protocol version' }
      });
      fail(message.id, {
        code: -32001,
        message: 'mcp-remote: Error POSTing to endpoint: ' + inner
      });
      return;
    }
    if (mode === 'reject-new' && requested !== '2024-11-05') {
      fail(message.id, {
        code: -32022,
        message: 'Unsupported/unrecognized protocol version'
      });
      return;
    }
    if (mode === 'reject-all') {
      fail(message.id, {
        code: -32022,
        message: 'Unsupported/unrecognized protocol version'
      });
      return;
    }
    result = {
      protocolVersion: mode === 'older' ? '2024-11-05' : requested,
      capabilities: { tools: {} },
      serverInfo: { name: 'fake', version: '1' }
    };
  } else if (message.method === 'tools/list') {
    if (message.params && message.params.cursor) {
      result = { tools: [{ name: 'echo_two', description: 'Second echo', inputSchema: { type: 'object', properties: {}, additionalProperties: false } }] };
    } else if (process.env.FAKE_PAGINATED === '1') {
      result = { tools: [{ name: 'echo', description: 'Echo text', inputSchema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'], additionalProperties: false } }], nextCursor: 'page-2' };
    } else {
      result = { tools: [{ name: 'echo', description: 'Echo text', inputSchema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'], additionalProperties: false } }] };
    }
  } else if (message.method === 'tools/call') {
    result = { content: [{ type: 'text', text: 'echo:' + JSON.stringify(message.params.arguments) }] };
  } else {
    process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: message.id, error: { code: -32601, message: 'unknown method' } }) + '\n');
    return;
  }
  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: message.id, result }) + '\n');
});
"#;

    fn node_available() -> bool {
        crate::workspace::exec::find_executable("node").is_some()
    }

    fn fake_server_config(
        dir: &std::path::Path,
        extra_env: &[(&str, &str)],
    ) -> McpServerConfig {
        let script = dir.join("fake-mcp.js");
        std::fs::write(&script, FAKE_SERVER).expect("write server");
        let mut env = HashMap::new();
        for (key, value) in extra_env {
            env.insert((*key).to_string(), (*value).to_string());
        }
        McpServerConfig {
            name: "fake".to_string(),
            command: "node".to_string(),
            args: vec![script.to_string_lossy().to_string()],
            env,
            enabled: true,
            cwd: None,
        }
    }

    #[test]
    fn classifies_wrapped_and_official_protocol_errors_without_retrying_auth() {
        let wrapped = json!({
            "code": -32001,
            "message": "mcp-remote: Error POSTing to endpoint: {\"jsonrpc\":\"2.0\",\"error\":{\"code\":-32022,\"message\":\"Unsupported/unrecognized protocol version\"}}"
        });
        assert!(is_unsupported_protocol_error(&wrapped));
        let official = json!({
            "code": -32602,
            "message": "Unsupported protocol version",
            "data": { "supported": ["2024-11-05"] }
        });
        assert!(is_unsupported_protocol_error(&official));
        assert_eq!(
            server_supported_versions(&official),
            Some(vec!["2024-11-05".to_string()])
        );
        let auth = json!({ "code": -32001, "message": "401 missing_api_key" });
        assert!(!is_unsupported_protocol_error(&auth));
    }

    #[test]
    fn protocol_fallback_respects_server_supported_versions() {
        let supported = vec!["2024-11-05".to_string()];
        assert_eq!(
            next_protocol_index(0, Some(&supported), &["2025-06-18"]),
            Some(2)
        );
        assert_eq!(
            next_protocol_index(1, None, &["2025-06-18", "2025-03-26"]),
            Some(2)
        );
        assert_eq!(
            next_protocol_index(2, None, &["2025-06-18", "2025-03-26", "2024-11-05"]),
            None
        );
    }

    #[test]
    fn stderr_auth_hints_are_detected() {
        assert!(!stderr_suggests_auth_flow(
            ["MCP server listening on stdio"].into_iter()
        ));
        assert!(stderr_suggests_auth_flow(
            ["Please authorize this client by visiting https://example.com/oauth"]
                .into_iter()
        ));
        assert!(stderr_suggests_auth_flow(
            ["Opening browser for login..."].into_iter()
        ));
    }

    #[tokio::test]
    async fn client_performs_the_stdio_handshake_lists_and_calls_tools() {
        if !node_available() {
            eprintln!("node missing: MCP test skipped");
            return;
        }
        let dir = tempfile::tempdir().expect("tempdir");
        let server = fake_server_config(dir.path(), &[]);
        let client = McpClient::connect(&server).await.expect("handshake");
        assert_eq!(client.protocol_version(), MCP_PROTOCOL_VERSION);
        let tools = client.list_tools("fake").await.expect("tools/list");
        assert_eq!(tools.len(), 1);
        assert_eq!(tools[0].wire_name, "mcp__fake__echo");
        let result = client
            .call_tool("echo", json!({ "text": "olá" }))
            .await
            .expect("tools/call");
        assert!(result["content"][0]["text"]
            .as_str()
            .expect("text")
            .contains("olá"));
        client.shutdown();
    }

    #[tokio::test]
    async fn client_accepts_an_older_protocol_selected_by_the_server() {
        if !node_available() {
            eprintln!("node missing: MCP test skipped");
            return;
        }
        let dir = tempfile::tempdir().expect("tempdir");
        let server = fake_server_config(dir.path(), &[("FAKE_PROTOCOL", "older")]);
        let client = McpClient::connect(&server).await.expect("handshake");
        assert_eq!(client.protocol_version(), "2024-11-05");
        let tools = client.list_tools("fake").await.expect("tools/list");
        assert_eq!(tools.len(), 1);
        client.shutdown();
    }

    #[tokio::test]
    async fn client_falls_back_when_server_rejects_newer_protocol() {
        if !node_available() {
            eprintln!("node missing: MCP test skipped");
            return;
        }
        let dir = tempfile::tempdir().expect("tempdir");
        let server = fake_server_config(dir.path(), &[("FAKE_PROTOCOL", "reject-new")]);
        let client = McpClient::connect(&server).await.expect("handshake");
        assert_eq!(client.protocol_version(), "2024-11-05");
        client.shutdown();
    }

    #[tokio::test]
    async fn client_retries_when_bridge_wraps_protocol_version_error() {
        if !node_available() {
            eprintln!("node missing: MCP test skipped");
            return;
        }
        let dir = tempfile::tempdir().expect("tempdir");
        let server = fake_server_config(dir.path(), &[("FAKE_PROTOCOL", "wrapped-reject")]);
        let client = McpClient::connect(&server).await.expect("handshake");
        assert_eq!(client.protocol_version(), "2025-03-26");
        client.shutdown();
    }

    #[tokio::test]
    async fn client_reports_all_tried_versions_when_protocol_is_rejected() {
        if !node_available() {
            eprintln!("node missing: MCP test skipped");
            return;
        }
        let dir = tempfile::tempdir().expect("tempdir");
        let server = fake_server_config(dir.path(), &[("FAKE_PROTOCOL", "reject-all")]);
        let error = McpClient::connect(&server)
            .await
            .expect_err("protocol rejected");
        assert!(error.contains("MCP_PROTOCOL"), "{error}");
        assert!(error.contains("tried:"), "{error}");
        for version in MCP_PROTOCOL_VERSIONS {
            assert!(error.contains(version), "{error}");
        }
    }

    #[test]
    fn spawn_resolver_prefers_windows_shims_over_extensionless_scripts() {
        #[cfg(windows)]
        {
            let dir = tempfile::tempdir().expect("tempdir");
            std::fs::write(dir.path().join("npx"), "#!/bin/sh\n").expect("decoy");
            std::fs::write(dir.path().join("npx.cmd"), "@echo off\n").expect("cmd shim");
            let mut env = HashMap::new();
            env.insert(
                "PATH".to_string(),
                dir.path().to_string_lossy().to_string(),
            );
            let resolved = resolve_spawn_program("npx", &env);
            assert_eq!(
                resolved.file_name().and_then(|name| name.to_str()),
                Some("npx.cmd")
            );

            std::fs::write(dir.path().join("tool.exe"), "MZ").expect("exe");
            std::fs::write(dir.path().join("tool.cmd"), "@echo off\n").expect("cmd");
            std::fs::write(dir.path().join("tool"), "#!/bin/sh\n").expect("bare");
            let resolved = resolve_spawn_program("tool", &env);
            assert_eq!(
                resolved.file_name().and_then(|name| name.to_str()),
                Some("tool.exe")
            );

            let explicit = r"C:\Program Files\nodejs\node.exe";
            assert_eq!(
                resolve_spawn_program(explicit, &env),
                PathBuf::from(explicit)
            );
        }
    }

    #[cfg(windows)]
    #[tokio::test]
    async fn windows_spawn_runs_cmd_shim_even_with_extensionless_decoy() {
        if !node_available() {
            eprintln!("node missing: MCP test skipped");
            return;
        }
        let dir = tempfile::tempdir().expect("tempdir");
        let script = dir.path().join("fake-mcp.js");
        std::fs::write(&script, FAKE_SERVER).expect("write server");
        std::fs::write(
            dir.path().join("zylara-fake-mcp"),
            "#!/bin/sh\nexit 1\n",
        )
        .expect("decoy");
        let shim = dir.path().join("zylara-fake-mcp.cmd");
        let node = crate::workspace::exec::find_executable("node").expect("node path");
        std::fs::write(
            &shim,
            format!(
                "@echo off\r\n\"{}\" \"{}\"\r\n",
                node.display(),
                script.display()
            ),
        )
        .expect("cmd shim");
        let mut env = HashMap::new();
        let existing_path = std::env::var("PATH").unwrap_or_default();
        env.insert(
            "PATH".to_string(),
            format!("{};{}", dir.path().display(), existing_path),
        );
        let manager = McpManager::load(dir.path());
        let status = manager
            .save_server(McpServerInput {
                name: "shim".to_string(),
                command: "zylara-fake-mcp".to_string(),
                args: vec![],
                cwd: None,
                enabled: true,
                env,
                keep_env: vec![],
            })
            .await
            .expect("save");
        let server = status
            .servers
            .iter()
            .find(|server| server.name == "shim")
            .expect("shim status");
        assert_eq!(server.status, "connected", "{:?}", server.error);
        assert_eq!(
            server.protocol_version.as_deref(),
            Some(MCP_PROTOCOL_VERSION)
        );
        assert_eq!(status.tools.len(), 1);
        manager.shutdown();
    }

    #[tokio::test]
    async fn manager_refreshes_and_calls_through_the_wire_name() {
        if !node_available() {
            eprintln!("node missing: MCP test skipped");
            return;
        }
        let dir = tempfile::tempdir().expect("tempdir");
        let script = dir.path().join("fake-mcp.js");
        std::fs::write(&script, FAKE_SERVER).expect("write server");
        std::fs::write(
            dir.path().join("mcp.json"),
            serde_json::to_string(&json!({
                "servers": [{
                    "name": "fake",
                    "command": "node",
                    "args": [script.to_string_lossy().to_string()]
                }]
            }))
            .expect("json"),
        )
        .expect("write config");
        let manager = McpManager::load(dir.path());
        assert!(manager.has_servers());
        let tools = manager.refresh_tools().await;
        assert_eq!(tools.len(), 1);
        assert_eq!(manager.cached_tools()[0].name, "echo");
        let result = manager
            .call("mcp__fake__echo", json!({ "text": "oi" }))
            .await
            .expect("call");
        assert!(result["content"][0]["text"]
            .as_str()
            .expect("text")
            .contains("oi"));
        manager.shutdown();
    }

    #[tokio::test]
    async fn tools_list_follows_pagination_cursor() {
        if !node_available() {
            eprintln!("node missing: MCP test skipped");
            return;
        }
        let dir = tempfile::tempdir().expect("tempdir");
        let script = dir.path().join("fake-mcp.js");
        std::fs::write(&script, FAKE_SERVER).expect("write server");
        let manager = McpManager::load(dir.path());
        let mut env = HashMap::new();
        env.insert("FAKE_PAGINATED".to_string(), "1".to_string());
        let status = manager
            .save_server(McpServerInput {
                name: "fake".to_string(),
                command: "node".to_string(),
                args: vec![script.to_string_lossy().to_string()],
                cwd: None,
                enabled: true,
                env,
                keep_env: vec![],
            })
            .await
            .expect("save");
        let names: Vec<&str> = status.tools.iter().map(|tool| tool.name.as_str()).collect();
        assert_eq!(names, vec!["echo", "echo_two"]);
        manager.shutdown();
    }

    #[tokio::test]
    async fn refresh_recovers_a_dead_client() {
        if !node_available() {
            eprintln!("node missing: MCP test skipped");
            return;
        }
        let dir = tempfile::tempdir().expect("tempdir");
        let script = dir.path().join("fake-mcp.js");
        std::fs::write(&script, FAKE_SERVER).expect("write server");
        let manager = McpManager::load(dir.path());
        manager
            .save_server(McpServerInput {
                name: "fake".to_string(),
                command: "node".to_string(),
                args: vec![script.to_string_lossy().to_string()],
                cwd: None,
                enabled: true,
                env: HashMap::new(),
                keep_env: vec![],
            })
            .await
            .expect("save");
        manager.shutdown();
        let status = manager.refresh().await;
        let server = status.servers.iter().find(|server| server.name == "fake").expect("server");
        assert_eq!(server.status, "connected");
        assert_eq!(status.tools.len(), 1);
        manager.shutdown();
    }
}
