//! Dual-era MCP protocol helpers (legacy handshake and 2026-07-28 stateless).
//!
//! Pure functions only: protocol metadata, version/error classification and
//! Streamable HTTP header rules (`Mcp-Method`, `Mcp-Name`, `x-mcp-header`).

use base64::engine::general_purpose::STANDARD as BASE64;
use base64::Engine;
use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};

/// Current stateless protocol revision (2026-07-28).
pub const MODERN_PROTOCOL_VERSION: &str = "2026-07-28";
pub const MODERN_PROTOCOL_VERSIONS: &[&str] = &[MODERN_PROTOCOL_VERSION];
/// Last handshake-based protocol revisions, newest first.
pub const LEGACY_PROTOCOL_VERSIONS: &[&str] = &[
    "2025-11-25",
    "2025-06-18",
    "2025-03-26",
    "2024-11-05",
];

pub const PROTOCOL_VERSION_HEADER: &str = "MCP-Protocol-Version";
pub const MCP_METHOD_HEADER: &str = "Mcp-Method";
pub const MCP_NAME_HEADER: &str = "Mcp-Name";
pub const CLIENT_CAPABILITIES_META_KEY: &str = "io.modelcontextprotocol/clientCapabilities";
pub const PROTOCOL_VERSION_META_KEY: &str = "io.modelcontextprotocol/protocolVersion";
pub const CLIENT_INFO_META_KEY: &str = "io.modelcontextprotocol/clientInfo";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ProtocolEra {
    Modern,
    Legacy,
}

impl ProtocolEra {
    pub fn as_str(self) -> &'static str {
        match self {
            ProtocolEra::Modern => "modern",
            ProtocolEra::Legacy => "legacy",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NegotiatedProtocol {
    pub era: ProtocolEra,
    pub version: String,
}

impl NegotiatedProtocol {
    pub fn modern(version: impl Into<String>) -> Self {
        Self {
            era: ProtocolEra::Modern,
            version: version.into(),
        }
    }

    pub fn legacy(version: impl Into<String>) -> Self {
        Self {
            era: ProtocolEra::Legacy,
            version: version.into(),
        }
    }

    pub fn is_modern(&self) -> bool {
        self.era == ProtocolEra::Modern
    }

    /// Legacy HTTP revisions before 2025-06-18 did not define the
    /// `MCP-Protocol-Version` header; modern revisions always require it.
    pub fn sends_protocol_header(&self) -> bool {
        self.is_modern() || self.version.as_str() >= "2025-06-18"
    }
}

/// Client identity advertised in modern per-request `_meta`.
pub fn client_info() -> Value {
    json!({
        "name": "zylara",
        "version": env!("CARGO_PKG_VERSION"),
    })
}

/// Modern per-request metadata (`clientCapabilities` is empty: we only
/// advertise features actually implemented).
pub fn request_meta(version: &str) -> Value {
    json!({
        PROTOCOL_VERSION_META_KEY: version,
        CLIENT_INFO_META_KEY: client_info(),
        CLIENT_CAPABILITIES_META_KEY: {},
    })
}

/// Injects the modern `_meta` fields into request params, preserving any
/// existing `_meta` entries.
pub fn with_request_meta(params: Value, version: &str) -> Value {
    let mut object = match params {
        Value::Object(map) => map,
        Value::Null => Map::new(),
        other => {
            let mut map = Map::new();
            map.insert("value".to_string(), other);
            map
        }
    };
    let mut meta = match object.remove("_meta") {
        Some(Value::Object(existing)) => existing,
        _ => Map::new(),
    };
    if let Value::Object(defaults) = request_meta(version) {
        for (key, value) in defaults {
            meta.entry(key).or_insert(value);
        }
    }
    object.insert("_meta".to_string(), Value::Object(meta));
    Value::Object(object)
}

/// Recognizes an unsupported protocol version error, including the legacy
/// `mcp-remote` wrapper (`-32001` whose message embeds a remote JSON error).
pub fn is_unsupported_protocol_error(error: &Value) -> bool {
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
    if message.contains("unsupported protocol") || message.contains("unrecognized protocol") {
        return true;
    }
    message.contains("protocol version")
        && ["unsupported", "unrecognized", "not supported", "invalid"]
            .iter()
            .any(|needle| message.contains(needle))
}

/// `-32021 MissingRequiredClientCapability` (modern servers).
pub fn is_missing_capability_error(error: &Value) -> bool {
    if error.get("code").and_then(Value::as_i64) == Some(-32021) {
        return true;
    }
    let message = error
        .get("message")
        .and_then(Value::as_str)
        .unwrap_or_default()
        .to_ascii_lowercase();
    message.contains("missingrequiredclientcapability")
        || message.contains("required client capabilit")
}

/// `-32020 HeaderMismatch` (Streamable HTTP modern).
pub fn is_header_mismatch_error(error: &Value) -> bool {
    error.get("code").and_then(Value::as_i64) == Some(-32020)
}

/// Capabilities listed by `-32021 MissingRequiredClientCapability`.
pub fn missing_capabilities(error: &Value) -> Option<Vec<String>> {
    if !is_missing_capability_error(error) {
        return None;
    }
    let capabilities = error
        .pointer("/data/requiredCapabilities")
        .or_else(|| error.pointer("/data/required_capabilities"))
        .and_then(Value::as_array)
        .map(|items| {
            items
                .iter()
                .filter_map(Value::as_str)
                .map(str::to_string)
                .collect::<Vec<_>>()
        })
        .unwrap_or_default();
    Some(capabilities)
}

/// Versions the server declared in `error.data.supported`.
pub fn server_supported_versions(error: &Value) -> Option<Vec<String>> {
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

/// Picks the highest modern version supported by both sides.
pub fn select_modern_version(supported: &[String]) -> Option<&'static str> {
    MODERN_PROTOCOL_VERSIONS.iter().copied().find(|version| {
        supported
            .iter()
            .any(|candidate| candidate.as_str() == *version)
    })
}

/// Picks the highest legacy version supported by both sides.
pub fn select_legacy_version(supported: &[String]) -> Option<&'static str> {
    LEGACY_PROTOCOL_VERSIONS.iter().copied().find(|version| {
        supported
            .iter()
            .any(|candidate| candidate.as_str() == *version)
    })
}

/// Next legacy candidate to try when the server did not list supported
/// versions; if it listed versions, honors that list first.
pub fn next_legacy_index(
    current: usize,
    server_supported: Option<&[String]>,
    tried: &[&str],
) -> Option<usize> {
    if let Some(supported) = server_supported {
        return LEGACY_PROTOCOL_VERSIONS
            .iter()
            .enumerate()
            .find(|(_, version)| {
                !tried.contains(version)
                    && supported
                        .iter()
                        .any(|item| item.as_str() == **version)
            })
            .map(|(index, _)| index);
    }
    let next = current + 1;
    (next < LEGACY_PROTOCOL_VERSIONS.len()).then_some(next)
}

/// `MCP-Protocol-Version` value for HTTP requests of a negotiated protocol.
pub fn protocol_header_value(protocol: &NegotiatedProtocol) -> Option<&str> {
    protocol
        .sends_protocol_header()
        .then_some(protocol.version.as_str())
}

/// `Mcp-Name` source field for methods that define it.
pub fn mcp_name_from_params(method: &str, params: &Value) -> Option<String> {
    match method {
        "tools/call" | "prompts/get" => params.get("name").and_then(Value::as_str),
        "resources/read" => params.get("uri").and_then(Value::as_str),
        _ => None,
    }
    .map(str::to_string)
}

fn is_plain_header_value(value: &str) -> bool {
    if value.is_empty() {
        return true;
    }
    if value.trim() != value {
        return false;
    }
    if value.starts_with("=?base64?") && value.ends_with("?=") {
        return false;
    }
    value
        .bytes()
        .all(|byte| byte == b'\t' || byte == b' ' || (0x21..=0x7e).contains(&byte))
}

/// Encodes a header value as mandated by the Streamable HTTP spec: visible
/// ASCII can go as-is (except sentinel-like values); anything else uses the
/// `=?base64?...?=` sentinel.
pub fn encode_header_value(value: &str) -> String {
    if is_plain_header_value(value) {
        value.to_string()
    } else {
        format!("=?base64?{}?=", BASE64.encode(value.as_bytes()))
    }
}

pub fn encode_mcp_name(name: &str) -> String {
    encode_header_value(name)
}

fn is_http_token(value: &str) -> bool {
    !value.is_empty()
        && value.bytes().all(|byte| {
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

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PrimitiveKind {
    String,
    Integer,
    Boolean,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct HeaderAnnotation {
    pub path: Vec<String>,
    pub header: String,
    pub kind: PrimitiveKind,
}

const MAX_HEADER_SCHEMA_DEPTH: usize = 20;

fn x_mcp_header_name(node: &Map<String, Value>) -> Result<Option<String>, String> {
    let Some(value) = node.get("x-mcp-header") else {
        return Ok(None);
    };
    let Some(name) = value.as_str() else {
        return Err("x-mcp-header must be a string".to_string());
    };
    if !is_http_token(name) {
        return Err(format!("invalid x-mcp-header `{name}`"));
    }
    Ok(Some(name.to_string()))
}

fn primitive_kind(node: &Map<String, Value>) -> Option<PrimitiveKind> {
    match node.get("type").and_then(Value::as_str) {
        Some("string") => Some(PrimitiveKind::String),
        Some("integer") => Some(PrimitiveKind::Integer),
        Some("boolean") => Some(PrimitiveKind::Boolean),
        _ => None,
    }
}

fn collect_header_annotations(
    node: &Value,
    path: &mut Vec<String>,
    reachable: bool,
    depth: usize,
    out: &mut Vec<HeaderAnnotation>,
) -> Result<(), String> {
    if depth > MAX_HEADER_SCHEMA_DEPTH {
        return Err("inputSchema is too deep".to_string());
    }
    let Some(object) = node.as_object() else {
        return Ok(());
    };
    if object.contains_key("x-mcp-header") {
        if !reachable {
            return Err("x-mcp-header is only allowed on statically reachable properties".to_string());
        }
        let Some(header) = x_mcp_header_name(object)? else {
            return Ok(());
        };
        let Some(kind) = primitive_kind(object) else {
            return Err(format!(
                "x-mcp-header `{header}` must annotate a string, integer or boolean property"
            ));
        };
        out.push(HeaderAnnotation {
            path: path.clone(),
            header,
            kind,
        });
    }
    // Nested `properties` stay statically reachable through properties keys.
    if let Some(properties) = object.get("properties").and_then(Value::as_object) {
        for (name, child) in properties {
            path.push(name.clone());
            collect_header_annotations(child, path, reachable, depth + 1, out)?;
            path.pop();
        }
    }
    // Any x-mcp-header inside non-properties subschemas is invalid.
    for (key, child) in object {
        if key == "properties" || key == "x-mcp-header" {
            continue;
        }
        collect_disallowed_annotations(child, depth + 1)?;
    }
    Ok(())
}

fn collect_disallowed_annotations(node: &Value, depth: usize) -> Result<(), String> {
    if depth > MAX_HEADER_SCHEMA_DEPTH {
        return Ok(());
    }
    match node {
        Value::Object(object) => {
            if object.contains_key("x-mcp-header") {
                return Err("x-mcp-header must be a reachable property of the root schema".to_string());
            }
            for value in object.values() {
                collect_disallowed_annotations(value, depth + 1)?;
            }
        }
        Value::Array(items) => {
            for item in items {
                collect_disallowed_annotations(item, depth + 1)?;
            }
        }
        _ => {}
    }
    Ok(())
}

/// Validates `x-mcp-header` annotations in a tool input schema. Invalid
/// definitions must be excluded from tools/list by HTTP clients.
pub fn validate_x_mcp_headers(schema: &Value) -> Result<Vec<HeaderAnnotation>, String> {
    let Some(_) = schema.as_object() else {
        return Err("inputSchema must be an object".to_string());
    };
    let mut out = Vec::new();
    let mut path = Vec::new();
    collect_header_annotations(schema, &mut path, true, 0, &mut out)?;
    let mut seen = std::collections::HashSet::new();
    for annotation in &out {
        let lower = annotation.header.to_ascii_lowercase();
        if !seen.insert(lower) {
            return Err("duplicate x-mcp-header name".to_string());
        }
    }
    Ok(out)
}

fn value_at_path<'a>(root: &'a Value, path: &[String]) -> Option<&'a Value> {
    let mut current = root;
    for segment in path {
        current = current.as_object()?.get(segment)?;
    }
    Some(current)
}

pub const SAFE_INTEGER_MAX: i64 = 9_007_199_254_740_991;
pub const SAFE_INTEGER_MIN: i64 = -9_007_199_254_740_991;

/// Extracts `Mcp-Param-*` headers for a tool call from validated annotations.
pub fn extract_param_headers(
    annotations: &[HeaderAnnotation],
    arguments: &Value,
) -> Vec<(String, String)> {
    let mut headers = Vec::new();
    for annotation in annotations {
        let Some(value) = value_at_path(arguments, &annotation.path) else {
            continue;
        };
        if value.is_null() {
            continue;
        }
        let encoded = match annotation.kind {
            PrimitiveKind::String => match value.as_str() {
                Some(text) => encode_header_value(text),
                None => continue,
            },
            PrimitiveKind::Boolean => match value.as_bool() {
                Some(flag) => flag.to_string(),
                None => continue,
            },
            PrimitiveKind::Integer => {
                let Some(number) = value.as_i64() else {
                    continue;
                };
                if !(SAFE_INTEGER_MIN..=SAFE_INTEGER_MAX).contains(&number) {
                    continue;
                }
                number.to_string()
            }
        };
        headers.push((
            format!("Mcp-Param-{}", annotation.header),
            encoded,
        ));
    }
    headers
}

/// Best-effort JSON-RPC error object shortener for logs/status (never includes
/// request params or tokens).
pub fn summarize_error(error: &Value) -> String {
    let code = error.get("code").and_then(Value::as_i64);
    let message = error
        .get("message")
        .and_then(Value::as_str)
        .unwrap_or("unknown error");
    match code {
        Some(code) => format!("{code}: {message}"),
        None => message.to_string(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn injects_modern_meta_without_clobbering_existing_keys() {
        let params = json!({
            "name": "echo",
            "arguments": { "text": "oi" },
            "_meta": { "progressToken": "p-1", "traceparent": "00-abc" }
        });
        let wrapped = with_request_meta(params, MODERN_PROTOCOL_VERSION);
        let meta = wrapped.get("_meta").and_then(Value::as_object).expect("meta");
        assert_eq!(
            meta.get(PROTOCOL_VERSION_META_KEY).and_then(Value::as_str),
            Some(MODERN_PROTOCOL_VERSION)
        );
        assert!(meta.get(CLIENT_INFO_META_KEY).is_some());
        assert_eq!(
            meta.get(CLIENT_CAPABILITIES_META_KEY),
            Some(&json!({}))
        );
        assert_eq!(meta.get("progressToken"), Some(&json!("p-1")));
        assert_eq!(wrapped["name"], json!("echo"));
    }

    #[test]
    fn injects_meta_into_empty_or_missing_params() {
        let wrapped = with_request_meta(Value::Null, MODERN_PROTOCOL_VERSION);
        let meta = wrapped.get("_meta").and_then(Value::as_object).expect("meta");
        assert_eq!(
            meta.get(PROTOCOL_VERSION_META_KEY).and_then(Value::as_str),
            Some(MODERN_PROTOCOL_VERSION)
        );
    }

    #[test]
    fn protocol_header_is_sent_only_for_supported_legacy_and_modern() {
        assert!(NegotiatedProtocol::modern(MODERN_PROTOCOL_VERSION).sends_protocol_header());
        assert!(NegotiatedProtocol::legacy("2025-11-25").sends_protocol_header());
        assert!(NegotiatedProtocol::legacy("2025-06-18").sends_protocol_header());
        assert!(!NegotiatedProtocol::legacy("2025-03-26").sends_protocol_header());
        assert!(!NegotiatedProtocol::legacy("2024-11-05").sends_protocol_header());
    }

    #[test]
    fn classifies_version_and_capability_errors() {
        let wrapped = json!({
            "code": -32001,
            "message": "mcp-remote: Error POSTing to endpoint: {\"jsonrpc\":\"2.0\",\"error\":{\"code\":-32022,\"message\":\"Unsupported/unrecognized protocol version\"}}"
        });
        assert!(is_unsupported_protocol_error(&wrapped));
        let official = json!({
            "code": -32022,
            "message": "Unsupported protocol version",
            "data": { "supported": ["2026-07-28", "2025-11-25"], "requested": "1900-01-01" }
        });
        assert!(is_unsupported_protocol_error(&official));
        assert_eq!(
            server_supported_versions(&official),
            Some(vec!["2026-07-28".to_string(), "2025-11-25".to_string()])
        );
        assert_eq!(
            select_modern_version(&["2025-11-25".to_string(), "2026-07-28".to_string()]),
            Some("2026-07-28")
        );
        assert_eq!(
            select_legacy_version(&["2024-11-05".to_string(), "2025-11-25".to_string()]),
            Some("2025-11-25")
        );
        let capability = json!({ "code": -32021, "message": "Missing required client capability", "data": { "requiredCapabilities": ["elicitation"] } });
        assert!(is_missing_capability_error(&capability));
        assert!(is_header_mismatch_error(&json!({ "code": -32020 })));
        let auth = json!({ "code": -32001, "message": "401 missing_api_key" });
        assert!(!is_unsupported_protocol_error(&auth));
        assert!(!is_missing_capability_error(&auth));
    }

    #[test]
    fn legacy_fallback_respects_supported_versions() {
        let supported = vec!["2024-11-05".to_string()];
        assert_eq!(
            next_legacy_index(0, Some(&supported), &["2025-11-25"]),
            Some(3)
        );
        assert_eq!(
            next_legacy_index(1, None, &["2025-11-25", "2025-06-18"]),
            Some(2)
        );
        assert_eq!(
            next_legacy_index(3, None, &["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"]),
            None
        );
    }

    #[test]
    fn header_value_encoding_matches_the_spec_examples() {
        assert_eq!(encode_header_value("us-west1"), "us-west1");
        assert_eq!(
            encode_header_value("Hello, 世界"),
            "=?base64?SGVsbG8sIOS4lueVjA==?="
        );
        assert_eq!(
            encode_header_value(" padded "),
            "=?base64?IHBhZGRlZCA=?="
        );
        assert_eq!(
            encode_header_value("line1\nline2"),
            "=?base64?bGluZTEKbGluZTI=?="
        );
        assert_eq!(
            encode_header_value("=?base64?literal?="),
            "=?base64?PT9iYXNlNjQ/bGl0ZXJhbD89?="
        );
        assert_eq!(encode_mcp_name("read file"), "read file");
        assert_eq!(encode_mcp_name("read/文件"), "=?base64?cmVhZC/mlofku7Y=?=");
    }

    #[test]
    fn mcp_name_only_applies_to_defined_methods() {
        assert_eq!(
            mcp_name_from_params("tools/call", &json!({ "name": "echo" })),
            Some("echo".to_string())
        );
        assert_eq!(
            mcp_name_from_params("resources/read", &json!({ "uri": "file:///a b" })),
            Some("file:///a b".to_string())
        );
        assert_eq!(
            mcp_name_from_params("prompts/get", &json!({ "name": "summarize" })),
            Some("summarize".to_string())
        );
        assert_eq!(mcp_name_from_params("tools/list", &json!({})), None);
    }

    #[test]
    fn validates_and_extracts_x_mcp_headers() {
        let schema = json!({
            "type": "object",
            "properties": {
                "region": { "type": "string", "x-mcp-header": "Region" },
                "limit": { "type": "integer", "x-mcp-header": "Limit" },
                "dryRun": { "type": "boolean", "x-mcp-header": "Dry-Run" },
                "query": { "type": "string" },
                "options": {
                    "type": "object",
                    "properties": {
                        "tenant": { "type": "string", "x-mcp-header": "Tenant" }
                    }
                }
            },
            "required": ["region", "query"]
        });
        let annotations = validate_x_mcp_headers(&schema).expect("valid schema");
        assert_eq!(annotations.len(), 4);
        let headers = extract_param_headers(
            &annotations,
            &json!({
                "region": "us-west1",
                "limit": 42,
                "dryRun": true,
                "query": "select 1",
                "options": { "tenant": "a b" }
            }),
        );
        assert!(headers.contains(&("Mcp-Param-Region".to_string(), "us-west1".to_string())));
        assert!(headers.contains(&("Mcp-Param-Limit".to_string(), "42".to_string())));
        assert!(headers.contains(&("Mcp-Param-Dry-Run".to_string(), "true".to_string())));
        assert!(headers.contains(&("Mcp-Param-Tenant".to_string(), "a b".to_string())));
        let missing = extract_param_headers(
            &annotations,
            &json!({ "region": "us-west1", "limit": null }),
        );
        assert_eq!(
            missing,
            vec![("Mcp-Param-Region".to_string(), "us-west1".to_string())]
        );
    }

    #[test]
    fn rejects_invalid_x_mcp_header_definitions() {
        let duplicate = json!({
            "type": "object",
            "properties": {
                "a": { "type": "string", "x-mcp-header": "Region" },
                "b": { "type": "string", "x-mcp-header": "region" }
            }
        });
        assert!(validate_x_mcp_headers(&duplicate).is_err());
        let number = json!({
            "type": "object",
            "properties": { "amount": { "type": "number", "x-mcp-header": "Amount" } }
        });
        assert!(validate_x_mcp_headers(&number).is_err());
        let invalid_name = json!({
            "type": "object",
            "properties": { "x": { "type": "string", "x-mcp-header": "bad header" } }
        });
        assert!(validate_x_mcp_headers(&invalid_name).is_err());
        let inside_array = json!({
            "type": "object",
            "properties": {
                "items": {
                    "type": "array",
                    "items": { "type": "string", "x-mcp-header": "Item" }
                }
            }
        });
        assert!(validate_x_mcp_headers(&inside_array).is_err());
    }

    #[test]
    fn summarizes_errors_without_params() {
        let error = json!({ "code": -32022, "message": "Unsupported protocol version", "data": { "token": "secret" } });
        let summary = summarize_error(&error);
        assert_eq!(summary, "-32022: Unsupported protocol version");
        assert!(!summary.contains("secret"));
    }
}
