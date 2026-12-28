//! Transport-agnostic MCP client wrapper (stdio + Streamable HTTP).

use std::collections::HashMap;
use std::path::Path;
use std::sync::Arc;

use parking_lot::RwLock;
use serde_json::{json, Value};
use tokio_util::sync::CancellationToken;

use super::auth::McpOAuthManager;
use super::http::HttpTransport;
use super::protocol::{self, HeaderAnnotation, NegotiatedProtocol};
use super::stdio::{HandshakeResult, StdioTransport, REQUEST_TIMEOUT};
use super::{wire_name, McpServerConfig, McpToolInfo, McpTransportKind};

enum Transport {
    Stdio(StdioTransport),
    Http(HttpTransport),
}

struct ClientInner {
    transport: Transport,
    protocol: NegotiatedProtocol,
    tools: RwLock<Vec<McpToolInfo>>,
    header_annotations: RwLock<HashMap<String, Vec<HeaderAnnotation>>>,
}

/// Um cliente conectado a um servidor MCP (stdio ou Streamable HTTP).
#[derive(Clone)]
pub struct McpClient {
    inner: Arc<ClientInner>,
}

impl McpClient {
    pub(crate) async fn connect_with(
        config: &McpServerConfig,
        http: Option<reqwest::Client>,
        oauth: Option<Arc<McpOAuthManager>>,
        data_dir: Option<&Path>,
    ) -> Result<Self, String> {
        let (transport, handshake): (Transport, HandshakeResult) = match config.transport {
            McpTransportKind::Stdio => {
                let transport = StdioTransport::spawn(config).await?;
                match transport.handshake(&config.name).await {
                    Ok(handshake) => (Transport::Stdio(transport), handshake),
                    Err(error) => {
                        transport.shutdown();
                        return Err(error);
                    }
                }
            }
            McpTransportKind::Http => {
                let http = http.ok_or_else(|| {
                    "MCP_HTTP: HTTP client is not available for this manager".to_string()
                })?;
                let secrets = data_dir
                    .map(crate::config::mcp_secrets_at)
                    .unwrap_or_default();
                let mut static_headers = Vec::new();
                for key in &config.header_keys {
                    if let Some(value) = secrets.header(&config.name, key) {
                        static_headers.push((key.clone(), value.to_string()));
                    }
                }
                let transport = HttpTransport::new(config, http, static_headers, oauth)?;
                match transport.handshake(&config.name).await {
                    Ok(handshake) => (Transport::Http(transport), handshake),
                    Err(error) => {
                        transport.shutdown();
                        return Err(error);
                    }
                }
            }
        };
        let protocol = handshake.protocol.clone();
        Ok(Self {
            inner: Arc::new(ClientInner {
                transport,
                protocol,
                tools: RwLock::new(Vec::new()),
                header_annotations: RwLock::new(HashMap::new()),
            }),
        })
    }

    #[cfg(test)]
    pub(crate) async fn connect_stdio(config: &McpServerConfig) -> Result<Self, String> {
        Self::connect_with(config, None, None, None).await
    }

    pub(crate) fn protocol(&self) -> NegotiatedProtocol {
        self.inner.protocol.clone()
    }

    pub(crate) fn protocol_version(&self) -> String {
        self.inner.protocol.version.clone()
    }

    pub(crate) fn protocol_era(&self) -> &'static str {
        self.inner.protocol.era.as_str()
    }

    pub(crate) fn is_alive(&self) -> bool {
        match &self.inner.transport {
            Transport::Stdio(transport) => transport.is_alive(),
            Transport::Http(transport) => transport.is_alive(),
        }
    }

    pub(crate) fn shutdown(&self) {
        match &self.inner.transport {
            Transport::Stdio(transport) => transport.shutdown(),
            Transport::Http(transport) => transport.shutdown(),
        }
    }

    pub(crate) fn stderr_tail(&self) -> Vec<String> {
        match &self.inner.transport {
            Transport::Stdio(transport) => transport.stderr_tail(),
            Transport::Http(transport) => transport.stderr_tail(),
        }
    }

    pub(crate) fn take_tools_changed(&self) -> bool {
        match &self.inner.transport {
            Transport::Stdio(transport) => transport.take_tools_changed(),
            Transport::Http(transport) => transport.take_tools_changed(),
        }
    }

    async fn request(
        &self,
        method: &str,
        params: Value,
        extra_headers: &[(String, String)],
        cancel: Option<&CancellationToken>,
    ) -> Result<Value, String> {
        let params = if self.inner.protocol.is_modern() {
            protocol::with_request_meta(params, &self.inner.protocol.version)
        } else {
            params
        };
        match &self.inner.transport {
            Transport::Stdio(transport) => {
                let result = transport
                    .request_cancellable(method, params, REQUEST_TIMEOUT, cancel)
                    .await
                    .map_err(|error| error.into_message())?;
                result_type_to_value(result)
            }
            Transport::Http(transport) => {
                let result = transport
                    .request(&self.inner.protocol, method, params, extra_headers, cancel)
                    .await
                    .map_err(|error| error.into_message())?;
                result_type_to_value(result)
            }
        }
    }

    async fn notify(&self, method: &str, params: Value) -> Result<(), String> {
        let params = if self.inner.protocol.is_modern() {
            protocol::with_request_meta(params, &self.inner.protocol.version)
        } else {
            params
        };
        match &self.inner.transport {
            Transport::Stdio(transport) => {
                transport.notify(method, params);
                Ok(())
            }
            Transport::Http(transport) => transport
                .notify(&self.inner.protocol, method, params)
                .await
                .map_err(|error| error.into_message()),
        }
    }

    /// Lista as tools do servidor (com paginação e cache por cliente).
    pub async fn list_tools(&self, server: &str) -> Result<Vec<McpToolInfo>, String> {
        let is_http = matches!(self.inner.transport, Transport::Http(_));
        let mut tools = Vec::new();
        let mut annotations_by_tool: HashMap<String, Vec<HeaderAnnotation>> = HashMap::new();
        let mut seen_wire = std::collections::HashSet::new();
        let mut seen_cursors = std::collections::HashSet::new();
        let mut cursor: Option<String> = None;
        for _ in 0..50 {
            let params = match &cursor {
                Some(value) => json!({ "cursor": value }),
                None => json!({}),
            };
            let response = self.request("tools/list", params, &[], None).await?;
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
                let mut annotations = Vec::new();
                if is_http {
                    match protocol::validate_x_mcp_headers(&schema) {
                        Ok(valid) => annotations = valid,
                        Err(reason) => {
                            eprintln!(
                                "MCP `{server}`: excluding tool `{name}` with invalid x-mcp-header: {reason}"
                            );
                            continue;
                        }
                    }
                }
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
                annotations_by_tool.insert(name.to_string(), annotations);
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
        *self.inner.header_annotations.write() = annotations_by_tool;
        Ok(tools)
    }

    /// Executa `tools/call` e devolve o resultado bruto do servidor.
    pub async fn call_tool(
        &self,
        name: &str,
        arguments: Value,
        cancel: Option<&CancellationToken>,
    ) -> Result<Value, String> {
        let extra_headers = {
            let annotations = self.inner.header_annotations.read();
            annotations
                .get(name)
                .map(|items| protocol::extract_param_headers(items, &arguments))
                .unwrap_or_default()
        };
        self.request(
            "tools/call",
            json!({ "name": name, "arguments": arguments }),
            &extra_headers,
            cancel,
        )
        .await
    }

}

fn result_type_to_value(result: Value) -> Result<Value, String> {
    match result.get("resultType").and_then(Value::as_str) {
        Some("input_required") => Err(
            "MCP_INPUT_REQUIRED: the MCP server requested additional client input (elicitation/MRTR is not supported yet)"
                .to_string(),
        ),
        Some("complete") | None => Ok(result),
        Some(other) => Err(format!("MCP_PROTOCOL: unrecognized resultType `{other}`")),
    }
}

impl std::fmt::Debug for McpClient {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter.write_str("McpClient")
    }
}
