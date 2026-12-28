//! Cliente **MCP** (Model Context Protocol): stdio + Streamable HTTP.
//!
//! Servidores configurados em `<app-data>/mcp.json`:
//!
//! ```json
//! { "servers": [
//!   { "name": "fs", "command": "npx", "args": ["-y", "…"], "enabled": true },
//!   { "name": "stripe", "transport": "http", "url": "https://mcp.stripe.com", "headerKeys": [] }
//! ] }
//! ```
//!
//! O cliente fala o transporte oficial **stdio** (JSON-RPC 2.0 por linha) e
//! **Streamable HTTP** (POST JSON/SSE), nas eras legacy (handshake até
//! 2025-11-25) e moderna (2026-07-28, sem handshake, `_meta` por request e
//! `server/discover`). O Zylara expõe as tools como
//! `mcp__<servidor>__<tool>` nos perfis Chat/Code/Agents e executa
//! `tools/call` sob aprovação explícita nos modos interativos.
//!
//! O gerenciador é dono da configuração em memória (mutável pela UI), do status
//! por servidor e do cache de tools. Valores de `env` e headers/credenciais
//! OAuth nunca saem no status enviado ao renderer.

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Instant;

use futures_util::future::join_all;
use parking_lot::{Mutex, RwLock};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use tokio_util::sync::CancellationToken;

use crate::config;

pub mod auth;
pub mod client;
pub mod error;
pub mod exec;
pub mod http;
pub mod protocol;
pub mod setup;
pub mod stdio;
#[cfg(test)]
pub(crate) mod test_support;

pub use client::McpClient;
pub use protocol::{LEGACY_PROTOCOL_VERSIONS, MODERN_PROTOCOL_VERSION, MODERN_PROTOCOL_VERSIONS};
/// Versão moderna anunciada por padrão (alias de compatibilidade).
pub const MCP_PROTOCOL_VERSION: &str = MODERN_PROTOCOL_VERSION;

const MAX_SERVER_NAME_CHARS: usize = 64;
const MAX_ARGS: usize = 256;
const MAX_ARG_CHARS: usize = 4_096;
const MAX_ENV_ENTRIES: usize = 64;
const MAX_ENV_KEY_CHARS: usize = 128;
const MAX_ENV_VALUE_CHARS: usize = 32_768;
const MAX_HEADER_ENTRIES: usize = 64;
const MAX_HEADER_NAME_CHARS: usize = 128;
const MAX_HEADER_VALUE_CHARS: usize = 16_384;

/// Transporte configurado para um servidor MCP.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum McpTransportKind {
    #[default]
    Stdio,
    Http,
}

impl McpTransportKind {
    pub fn as_str(self) -> &'static str {
        match self {
            McpTransportKind::Stdio => "stdio",
            McpTransportKind::Http => "http",
        }
    }
}

/// Configuração de um servidor MCP.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct McpServerConfig {
    pub name: String,
    #[serde(default)]
    pub command: String,
    #[serde(default)]
    pub args: Vec<String>,
    #[serde(default)]
    pub env: HashMap<String, String>,
    #[serde(default = "default_true")]
    pub enabled: bool,
    #[serde(default)]
    pub cwd: Option<String>,
    #[serde(default)]
    pub transport: McpTransportKind,
    #[serde(default)]
    pub url: Option<String>,
    /// Header names whose values live in `secrets.json` (never in mcp.json).
    #[serde(default)]
    pub header_keys: Vec<String>,
    /// Optional pre-registered public OAuth client id.
    #[serde(default)]
    pub oauth_client_id: Option<String>,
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
            .filter(|server| {
                server.enabled
                    && match server.transport {
                        McpTransportKind::Stdio => !server.command.trim().is_empty(),
                        McpTransportKind::Http => server
                            .url
                            .as_deref()
                            .is_some_and(|url| !url.trim().is_empty()),
                    }
            })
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
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct McpServerInput {
    pub name: String,
    #[serde(default)]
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
    #[serde(default)]
    pub transport: McpTransportKind,
    #[serde(default)]
    pub url: Option<String>,
    /// New/updated header values; stored in `secrets.json`, never in mcp.json.
    #[serde(default)]
    pub headers: HashMap<String, String>,
    /// Existing header names whose stored secret value must be preserved.
    #[serde(default)]
    pub keep_headers: Vec<String>,
    #[serde(default)]
    pub oauth_client_id: Option<String>,
}

/// Status público de um servidor (sem `env`/headers/OAuth tokens).
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct McpServerView {
    pub name: String,
    pub enabled: bool,
    pub command: String,
    pub args: Vec<String>,
    pub cwd: Option<String>,
    pub env_keys: Vec<String>,
    pub transport: McpTransportKind,
    pub url: Option<String>,
    pub header_keys: Vec<String>,
    pub status: String,
    pub tools_count: usize,
    pub error: Option<String>,
    /// Versão de protocolo negociada (presente quando conectado).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub protocol_version: Option<String>,
    /// `modern` (2026-07-28) ou `legacy` (handshake).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub protocol_era: Option<String>,
    /// `none` | `headers` | `signed-in` | `signed-out` | `reauth-required`.
    #[serde(default)]
    pub auth_state: String,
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
    protocol_era: Option<String>,
    auth_state: Option<String>,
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

pub(crate) fn header_name_is_valid(name: &str) -> bool {
    !name.is_empty()
        && name.bytes().all(|byte| {
            byte.is_ascii_alphanumeric()
                || matches!(
                    byte,
                    b'!' | b'#'
                        | b'$'
                        | b'%'
                        | b'&'
                        | b'\''
                        | b'*'
                        | b'+'
                        | b'-'
                        | b'.'
                        | b'^'
                        | b'_'
                        | b'`'
                        | b'|'
                        | b'~'
                )
        })
}

pub(crate) fn header_name_is_reserved(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    lower.starts_with("mcp-")
        || matches!(
            lower.as_str(),
            "host"
                | "content-length"
                | "transfer-encoding"
                | "connection"
                | "upgrade"
                | "accept"
                | "content-type"
                | "mcp-protocol-version"
                | "mcp-session-id"
        )
}

fn validate_header_pairs(
    headers: &HashMap<String, String>,
    keep_headers: &[String],
) -> Result<(), String> {
    if headers.len() > MAX_HEADER_ENTRIES || keep_headers.len() > MAX_HEADER_ENTRIES {
        return Err(format!(
            "MCP_INVALID: at most {MAX_HEADER_ENTRIES} headers are allowed"
        ));
    }
    for name in keep_headers.iter().chain(headers.keys()) {
        let name = name.trim();
        if name.is_empty()
            || name.chars().count() > MAX_HEADER_NAME_CHARS
            || !header_name_is_valid(name)
        {
            return Err(format!("MCP_INVALID: invalid header name `{name}`"));
        }
        if header_name_is_reserved(name) {
            return Err(format!(
                "MCP_INVALID: header `{name}` is reserved by the MCP protocol"
            ));
        }
    }
    for (name, value) in headers {
        if value.chars().count() > MAX_HEADER_VALUE_CHARS {
            return Err(format!(
                "MCP_INVALID: header value for `{}` is too long",
                name.trim()
            ));
        }
        if value.contains('\r') || value.contains('\n') || value.contains('\0') {
            return Err(format!(
                "MCP_INVALID: header value for `{}` contains invalid characters",
                name.trim()
            ));
        }
    }
    Ok(())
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
    let mut command = input.command.trim().to_string();
    let mut args = Vec::with_capacity(input.args.len());
    let mut cwd = input
        .cwd
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(str::to_string);
    let mut url = None;
    let mut oauth_client_id = None;
    match input.transport {
        McpTransportKind::Stdio => {
            if command.is_empty() {
                return Err("MCP_INVALID: command is required".to_string());
            }
            if command.chars().any(|ch| ch == '\n' || ch == '\r' || ch == '\0') {
                return Err("MCP_INVALID: command contains invalid characters".to_string());
            }
            if input.args.len() > MAX_ARGS {
                return Err(format!("MCP_INVALID: at most {MAX_ARGS} arguments are allowed"));
            }
            for arg in &input.args {
                if arg.chars().count() > MAX_ARG_CHARS {
                    return Err(format!(
                        "MCP_INVALID: each argument must be at most {MAX_ARG_CHARS} characters"
                    ));
                }
                if arg.contains('\0') || arg.contains('\n') || arg.contains('\r') {
                    return Err(
                        "MCP_INVALID: arguments cannot contain line breaks or NUL".to_string()
                    );
                }
                args.push(arg.clone());
            }
        }
        McpTransportKind::Http => {
            let raw_url = input
                .url
                .as_deref()
                .map(str::trim)
                .filter(|value| !value.is_empty())
                .ok_or_else(|| "MCP_INVALID: URL is required for http transport".to_string())?;
            let validated = http::validate_http_endpoint(raw_url)?;
            url = Some(validated.to_string());
            command.clear();
            args.clear();
            cwd = None;
            validate_header_pairs(&input.headers, &input.keep_headers)?;
            if let Some(client_id) = input
                .oauth_client_id
                .as_deref()
                .map(str::trim)
                .filter(|value| !value.is_empty())
            {
                if client_id.chars().count() > 512 || client_id.chars().any(char::is_control) {
                    return Err("MCP_INVALID: invalid OAuth client id".to_string());
                }
                oauth_client_id = Some(client_id.to_string());
            }
        }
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
    Ok(McpServerConfig {
        name,
        command,
        args,
        env: HashMap::new(),
        enabled: input.enabled,
        cwd,
        transport: input.transport,
        url,
        header_keys: Vec::new(),
        oauth_client_id,
    })
}

fn server_config_invalid_reason(server: &McpServerConfig) -> Option<&'static str> {
    match server.transport {
        McpTransportKind::Stdio => server
            .command
            .trim()
            .is_empty()
            .then_some("MCP_INVALID: command is empty"),
        McpTransportKind::Http => server
            .url
            .as_deref()
            .map(str::trim)
            .unwrap_or("")
            .is_empty()
            .then_some("MCP_INVALID: URL is empty"),
    }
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
    http: Option<reqwest::Client>,
    oauth: Option<Arc<auth::McpOAuthManager>>,
}

impl McpManager {
    fn from_parts(data_dir: PathBuf, http: Option<reqwest::Client>) -> Self {
        let (config, config_error) = if data_dir.as_os_str().is_empty() {
            (McpConfig::default(), None)
        } else {
            McpConfig::load_checked(&data_dir)
        };
        let oauth = http.as_ref().map(|client| {
            Arc::new(auth::McpOAuthManager::new(
                client.clone(),
                data_dir.clone(),
            ))
        });
        Self {
            data_dir,
            config: RwLock::new(config),
            config_error: RwLock::new(config_error),
            clients: Mutex::new(HashMap::new()),
            statuses: RwLock::new(HashMap::new()),
            tools: RwLock::new(CachedTools::default()),
            refresh_lock: tokio::sync::Mutex::new(()),
            last_refresh: RwLock::new(None),
            setup: setup::McpSetupRegistry::new(),
            http,
            oauth,
        }
    }

    /// Loads configuration for stdio-only usage/tests (HTTP transport needs
    /// [`Self::load_with_http`]).
    pub fn load(data_dir: &Path) -> Self {
        Self::from_parts(data_dir.to_path_buf(), None)
    }

    /// Loads configuration with the dedicated HTTP/OAuth client
    /// (used by `AppState` and HTTP integration tests).
    pub fn load_with_http(data_dir: &Path, http: reqwest::Client) -> Self {
        Self::from_parts(data_dir.to_path_buf(), Some(http))
    }

    pub fn empty() -> Self {
        Self::from_parts(PathBuf::new(), None)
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
            let invalid = server_config_invalid_reason(server);
            let (status, error, protocol_version, protocol_era, auth_state) = if !server.enabled {
                ("disabled".to_string(), None, None, None, None)
            } else if let Some(reason) = invalid {
                ("error".to_string(), Some(reason.to_string()), None, None, None)
            } else {
                match statuses.get(&server.name) {
                    Some(entry) => (
                        entry.state.to_string(),
                        entry.error.clone(),
                        entry.protocol_version.clone(),
                        entry.protocol_era.clone(),
                        entry.auth_state.clone(),
                    ),
                    None => (
                        "idle".to_string(),
                        None,
                        None,
                        None,
                        Some(self.auth_state_for(server)),
                    ),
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
                transport: server.transport,
                url: server.url.clone(),
                header_keys: server.header_keys.clone(),
                tools_count: tools_counts.get(&server.name).copied().unwrap_or(0),
                status,
                error,
                protocol_version,
                protocol_era,
                auth_state: auth_state.unwrap_or_else(|| "none".to_string()),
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
        self.set_status_full(name, state, error, None, None, None);
    }

    fn set_status_full(
        &self,
        name: &str,
        state: &'static str,
        error: Option<String>,
        protocol_version: Option<String>,
        protocol_era: Option<String>,
        auth_state: Option<String>,
    ) {
        self.statuses.write().insert(
            name.to_string(),
            ServerStatus {
                state,
                error,
                protocol_version,
                protocol_era,
                auth_state,
            },
        );
    }

    /// Auth label shown by the UI. Static header values/tokens never leave
    /// the backend; only the state label is derived here.
    fn auth_state_for(&self, server: &McpServerConfig) -> String {
        if server.transport != McpTransportKind::Http {
            return "none".to_string();
        }
        let secrets = config::mcp_secrets_at(&self.data_dir);
        if server
            .header_keys
            .iter()
            .any(|key| key.eq_ignore_ascii_case("authorization"))
            || secrets.header(&server.name, "authorization").is_some()
        {
            return "headers".to_string();
        }
        if let Some(oauth) = &self.oauth {
            let state = oauth.oauth_state(&server.name);
            if state == "signed-in" {
                return state.to_string();
            }
        }
        if !server.header_keys.is_empty() {
            return "headers".to_string();
        }
        "signed-out".to_string()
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
        let data_dir = (!self.data_dir.as_os_str().is_empty()).then_some(self.data_dir.as_path());
        let client = Arc::new(
            McpClient::connect_with(
                server,
                self.http.clone(),
                self.oauth.clone(),
                data_dir,
            )
            .await?,
        );
        self.clients
            .lock()
            .insert(server.name.clone(), client.clone());
        Ok(client)
    }

    /// Conecta/atualiza um servidor. O chamador deve segurar `refresh_lock`.
    async fn refresh_server_locked(&self, server: &McpServerConfig) -> Result<(), String> {
        if !server.enabled || server_config_invalid_reason(server).is_some() {
            self.drop_server_runtime(&server.name);
            if !server.enabled {
                self.set_status(&server.name, "disabled", None);
            } else {
                self.set_status(
                    &server.name,
                    "error",
                    Some(
                        server_config_invalid_reason(server)
                            .unwrap_or("MCP_INVALID: configuration is incomplete")
                            .to_string(),
                    ),
                );
            }
            return Ok(());
        }
        let result = match self.client_locked(server).await {
            Ok(client) => match client.list_tools(&server.name).await {
                Ok(tools) => Ok((tools, client.protocol_version(), client.protocol_era().to_string())),
                Err(error) => {
                    stdio::log_stderr_tail(&server.name, &error, &client.stderr_tail());
                    Err(error)
                }
            },
            Err(error) => Err(error),
        };
        let auth_state = self.auth_state_for(server);
        match result {
            Ok((tools, protocol_version, protocol_era)) => {
                // A public remote server connected without any credential is
                // "none", not "signed-out"; custom headers (non-OAuth) stay "headers".
                let auth_state = if server.transport == McpTransportKind::Http
                    && auth_state == "signed-out"
                {
                    if server.header_keys.is_empty() {
                        "none".to_string()
                    } else {
                        "headers".to_string()
                    }
                } else {
                    auth_state
                };
                self.tools
                    .write()
                    .by_server
                    .insert(server.name.clone(), tools);
                self.set_status_full(
                    &server.name,
                    "connected",
                    None,
                    Some(protocol_version),
                    Some(protocol_era),
                    Some(auth_state),
                );
                Ok(())
            }
            Err(error) => {
                eprintln!("MCP `{}`: {error}", server.name);
                // A failed server must not keep stale tools or a dead client.
                self.remove_client(&server.name);
                self.tools.write().by_server.remove(&server.name);
                let (state, stored_error, auth_state) =
                    if error.starts_with("MCP_AUTH_REQUIRED") {
                        let state = self
                            .oauth
                            .as_ref()
                            .map(|oauth| oauth.oauth_state(&server.name).to_string())
                            .unwrap_or_else(|| "signed-out".to_string());
                        ("auth_required", None, state)
                    } else {
                        ("error", Some(error.clone()), auth_state)
                    };
                self.set_status_full(
                    &server.name,
                    state,
                    stored_error,
                    None,
                    None,
                    Some(auth_state),
                );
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
            if let Some(reason) = server_config_invalid_reason(server) {
                self.drop_server_runtime(&server.name);
                self.set_status(&server.name, "error", Some(reason.to_string()));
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

    /// Creates or updates a server, writes `mcp.json` (and secret headers in
    /// `secrets.json`), refreshes that server and returns the fresh status.
    pub async fn save_server(&self, input: McpServerInput) -> Result<McpStatusView, String> {
        let _guard = self.refresh_lock.lock().await;
        let validated = validate_server_input(&input)?;
        let mut config = self.config.read().clone();
        self.validate_name_collision(&config, &validated.name)?;
        let existing_index = config
            .servers
            .iter()
            .position(|server| server.name == validated.name);
        let existing = existing_index.map(|index| config.servers[index].clone());
        let mut env = HashMap::new();
        if let Some(existing) = &existing {
            for key in &input.keep_env {
                if let Some(value) = existing.env.get(key) {
                    env.insert(key.clone(), value.clone());
                }
            }
        }
        for (key, value) in &input.env {
            if !value.is_empty() {
                env.insert(key.clone(), value.clone());
            }
        }
        let mut server = validated;
        server.env = env;

        // Header values live in secrets.json; mcp.json only keeps the names.
        let existing_headers = existing
            .as_ref()
            .map(|server| server.header_keys.clone())
            .unwrap_or_default();
        let existing_secrets = config::mcp_secrets_at(&self.data_dir);
        let existing_values = existing_secrets
            .headers
            .get(&server.name)
            .cloned()
            .unwrap_or_default();
        let new_values: HashMap<String, String> = input
            .headers
            .iter()
            .filter(|(name, value)| !name.trim().is_empty() && !value.is_empty())
            .map(|(name, value)| (name.trim().to_string(), value.clone()))
            .collect();
        let keep_header_set: HashSet<String> = input
            .keep_headers
            .iter()
            .map(|name| name.trim().to_ascii_lowercase())
            .collect();
        let mut header_keys: Vec<String> = Vec::new();
        if server.transport == McpTransportKind::Http {
            for name in &existing_headers {
                let lower = name.to_ascii_lowercase();
                if keep_header_set.contains(&lower)
                    && !new_values
                        .keys()
                        .any(|new_name| new_name.eq_ignore_ascii_case(name))
                {
                    header_keys.push(name.clone());
                }
            }
            for name in new_values.keys() {
                if !header_keys
                    .iter()
                    .any(|existing| existing.eq_ignore_ascii_case(name))
                {
                    header_keys.push(name.clone());
                }
            }
            header_keys.sort_by_key(|name| name.to_ascii_lowercase());
        }
        server.header_keys = header_keys;
        if !self.data_dir.as_os_str().is_empty() {
            let server_name = server.name.clone();
            let header_keys_for_secret = server.header_keys.clone();
            let existing_values_for_secret = existing_values.clone();
            let new_values_for_secret = new_values.clone();
            config::update_mcp_secrets_at(&self.data_dir, |secrets| {
                let mut resolved: std::collections::BTreeMap<String, String> =
                    std::collections::BTreeMap::new();
                for key in &header_keys_for_secret {
                    let lower = key.to_ascii_lowercase();
                    let value = new_values_for_secret
                        .iter()
                        .find(|(name, _)| name.eq_ignore_ascii_case(key))
                        .map(|(_, value)| value.clone())
                        .or_else(|| {
                            existing_values_for_secret
                                .iter()
                                .find(|(name, _)| name.eq_ignore_ascii_case(key))
                                .map(|(_, value)| value.clone())
                        });
                    if let Some(value) = value {
                        resolved.insert(lower, value);
                    }
                }
                if resolved.is_empty() {
                    secrets.headers.remove(&server_name);
                } else {
                    secrets.headers.insert(server_name.clone(), resolved);
                }
                Ok(())
            })
            .map_err(|error| format!("MCP_SECRETS_WRITE: {error:#}"))?;
        }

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

    /// Removes a server and its runtime state (including stored headers/OAuth).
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
        if !self.data_dir.as_os_str().is_empty() {
            let server_name = name.to_string();
            let _ = config::update_mcp_secrets_at(&self.data_dir, |secrets| {
                secrets.headers.remove(&server_name);
                secrets.oauth.remove(&server_name);
                secrets.oauth_client_secrets.remove(&server_name);
                Ok(())
            });
        }
        if let Some(oauth) = &self.oauth {
            oauth.cancel_pending_for_server(name);
        }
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
    pub async fn call(
        &self,
        wire: &str,
        arguments: Value,
        cancel: Option<&CancellationToken>,
    ) -> Result<Value, String> {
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
        } else {
            // Server signalled list_changed: refresh the catalog before use.
            let changed = self
                .clients
                .lock()
                .get(&server.name)
                .is_some_and(|client| client.take_tools_changed());
            if changed {
                let _guard = self.refresh_lock.lock().await;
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
                }
                tool = self.find_tool(&server.name, wire);
            }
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
        client.call_tool(&tool.name, arguments, cancel).await
    }

    /// Looks up one configured server (used by OAuth commands).
    pub fn server_config(&self, name: &str) -> Option<McpServerConfig> {
        self.config
            .read()
            .servers
            .iter()
            .find(|server| server.name == name)
            .cloned()
    }

    /// Starts an OAuth 2.1 login for a remote MCP server.
    pub async fn start_oauth(&self, name: &str) -> Result<auth::OAuthStart, String> {
        let Some(server) = self.server_config(name) else {
            return Err(format!("MCP_UNKNOWN_SERVER: `{name}`"));
        };
        if server.transport != McpTransportKind::Http {
            return Err("MCP_OAUTH_INVALID: OAuth is only available for http transport".to_string());
        }
        let oauth = self
            .oauth
            .as_ref()
            .ok_or_else(|| "MCP_OAUTH_UNAVAILABLE: HTTP client is not configured".to_string())?;
        oauth.start(&server).await
    }

    /// Waits for the loopback callback/token exchange and returns the server
    /// name (the credential itself never crosses the command boundary).
    pub async fn wait_oauth(&self, attempt_id: &str) -> Result<String, String> {
        let oauth = self
            .oauth
            .as_ref()
            .ok_or_else(|| "MCP_OAUTH_UNAVAILABLE: HTTP client is not configured".to_string())?;
        let (server_name, _credential) = oauth.wait(attempt_id).await?;
        Ok(server_name)
    }

    pub fn cancel_oauth(&self, attempt_id: &str) -> Result<(), String> {
        let oauth = self
            .oauth
            .as_ref()
            .ok_or_else(|| "MCP_OAUTH_UNAVAILABLE: HTTP client is not configured".to_string())?;
        oauth.cancel(attempt_id)
    }

    pub async fn sign_out_oauth(&self, name: &str) -> Result<McpStatusView, String> {
        if self.server_config(name).is_none() {
            return Err(format!("MCP_UNKNOWN_SERVER: `{name}`"));
        }
        let oauth = self
            .oauth
            .as_ref()
            .ok_or_else(|| "MCP_OAUTH_UNAVAILABLE: HTTP client is not configured".to_string())?;
        oauth.sign_out(name)?;
        Ok(self.refresh_server(name).await)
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
    use serde_json::json;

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
        assert!(manager.call("mcp__x__y", json!({}), None).await.is_err());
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
            ..Default::default()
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
                ..Default::default()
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
                ..Default::default()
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
                ..Default::default()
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
                ..Default::default()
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
                ..Default::default()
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
                ..Default::default()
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
                ..Default::default()
            })
            .await
            .expect("save");
        let error = manager
            .call("mcp__fake__other", json!({}), None)
            .await
            .expect_err("unknown tool");
        assert!(error.contains("MCP_UNKNOWN_TOOL"), "{error}");
        let result = manager
            .call("mcp__fake__echo", json!({ "text": "oi" }), None)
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
  if (mode === 'modern' && message.method === 'server/discover') {
    process.stdout.write(JSON.stringify({
      jsonrpc: '2.0',
      id: message.id,
      result: {
        resultType: 'complete',
        supportedVersions: ['2026-07-28'],
        capabilities: { tools: {} },
        _meta: { 'io.modelcontextprotocol/serverInfo': { name: 'fake', version: '2' } }
      }
    }) + '\n');
    return;
  }
  if (mode === 'modern' && message.method !== 'server/discover') {
    const meta = message.params && message.params._meta;
    if (!meta
      || meta['io.modelcontextprotocol/protocolVersion'] !== '2026-07-28'
      || !meta['io.modelcontextprotocol/clientCapabilities']) {
      process.stdout.write(JSON.stringify({
        jsonrpc: '2.0',
        id: message.id,
        error: { code: -32602, message: 'missing modern request metadata' }
      }) + '\n');
      return;
    }
  }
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
            ..Default::default()
        }
    }

    #[test]
    fn stderr_auth_hints_are_detected() {
        assert!(!stdio::stderr_suggests_auth_flow(
            ["MCP server listening on stdio"].into_iter()
        ));
        assert!(stdio::stderr_suggests_auth_flow(
            ["Please authorize this client by visiting https://example.com/oauth"]
                .into_iter()
        ));
        assert!(stdio::stderr_suggests_auth_flow(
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
        let client = McpClient::connect_stdio(&server)
            .await
            .expect("handshake");
        assert_eq!(client.protocol_version(), LEGACY_PROTOCOL_VERSIONS[0]);
        assert_eq!(client.protocol_era(), "legacy");
        let tools = client.list_tools("fake").await.expect("tools/list");
        assert_eq!(tools.len(), 1);
        assert_eq!(tools[0].wire_name, "mcp__fake__echo");
        let result = client
            .call_tool("echo", json!({ "text": "olá" }), None)
            .await
            .expect("tools/call");
        assert!(result["content"][0]["text"]
            .as_str()
            .expect("text")
            .contains("olá"));
        client.shutdown();
    }

    #[tokio::test]
    async fn client_uses_modern_stdio_discover_and_stateless_metadata() {
        if !node_available() {
            eprintln!("node missing: MCP test skipped");
            return;
        }
        let dir = tempfile::tempdir().expect("tempdir");
        let server = fake_server_config(dir.path(), &[("FAKE_PROTOCOL", "modern")]);
        let client = McpClient::connect_stdio(&server)
            .await
            .expect("modern handshake");
        assert_eq!(client.protocol_version(), MODERN_PROTOCOL_VERSION);
        assert_eq!(client.protocol_era(), "modern");
        let tools = client.list_tools("fake").await.expect("tools/list");
        assert_eq!(tools.len(), 1);
        let result = client
            .call_tool("echo", json!({ "text": "ok" }), None)
            .await
            .expect("tools/call");
        assert!(result["content"][0]["text"]
            .as_str()
            .expect("text")
            .contains("ok"));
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
        let client = McpClient::connect_stdio(&server)
            .await
            .expect("handshake");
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
        let client = McpClient::connect_stdio(&server)
            .await
            .expect("handshake");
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
        let client = McpClient::connect_stdio(&server)
            .await
            .expect("handshake");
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
        let error = McpClient::connect_stdio(&server)
            .await
            .expect_err("protocol rejected");
        assert!(error.contains("MCP_PROTOCOL"), "{error}");
        assert!(error.contains("tried:"), "{error}");
        for version in LEGACY_PROTOCOL_VERSIONS {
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
            let resolved = stdio::resolve_spawn_program("npx", &env);
            assert_eq!(
                resolved.file_name().and_then(|name| name.to_str()),
                Some("npx.cmd")
            );

            std::fs::write(dir.path().join("tool.exe"), "MZ").expect("exe");
            std::fs::write(dir.path().join("tool.cmd"), "@echo off\n").expect("cmd");
            std::fs::write(dir.path().join("tool"), "#!/bin/sh\n").expect("bare");
            let resolved = stdio::resolve_spawn_program("tool", &env);
            assert_eq!(
                resolved.file_name().and_then(|name| name.to_str()),
                Some("tool.exe")
            );

            let explicit = r"C:\Program Files\nodejs\node.exe";
            assert_eq!(
                stdio::resolve_spawn_program(explicit, &env),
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
                ..Default::default()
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
            Some(LEGACY_PROTOCOL_VERSIONS[0])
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
            .call("mcp__fake__echo", json!({ "text": "oi" }), None)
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
                ..Default::default()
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
                ..Default::default()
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
