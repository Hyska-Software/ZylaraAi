//! Native Composio meta-tools (F2).
//!
//! The model discovers app tools, fetches schemas, manages connections and
//! executes them through one session per conversation. Only meta-tools are
//! exposed; the app tool catalog is never loaded into the prompt.

use std::sync::Arc;
use std::time::Duration;

use serde_json::{json, Value};
use tokio_util::sync::CancellationToken;

use crate::domain::{
    now_ms, ApprovalDetail, ApprovalRequest, ComposioConnectionList, PermissionMode, RiskClass,
    TurnProfile,
};
use crate::events::TurnEvent;
use crate::harness::EventEmitter;
use crate::providers::ToolDefinition;
use crate::tools::registry::{ParallelClass, ToolCtx, ToolSpec};
use crate::tools::{ToolOutcome, ToolRuntime, MAX_TOOL_RESULT_CHARS};

pub const SEARCH: &str = "composio__search";
pub const SCHEMAS: &str = "composio__schemas";
pub const MULTI_EXECUTE: &str = "composio__multi_execute";
pub const CONNECTIONS: &str = "composio__connections";
pub const WAIT: &str = "composio__wait";
pub const NAMES: [&str; 5] = [SEARCH, SCHEMAS, MULTI_EXECUTE, CONNECTIONS, WAIT];

const META_SEARCH: &str = "COMPOSIO_SEARCH_TOOLS";
const META_SCHEMAS: &str = "COMPOSIO_GET_TOOL_SCHEMAS";
const META_MULTI_EXECUTE: &str = "COMPOSIO_MULTI_EXECUTE_TOOL";
const META_CONNECTIONS: &str = "COMPOSIO_MANAGE_CONNECTIONS";
const META_WAIT: &str = "COMPOSIO_WAIT_FOR_CONNECTIONS";

const CHAT_PROFILES: &[TurnProfile] = &[TurnProfile::Chat];
const CODE_PROFILES: &[TurnProfile] = &[TurnProfile::Code];

fn object(properties: Value, required: &[&str]) -> Value {
    json!({
        "type": "object",
        "properties": properties,
        "required": required,
        "additionalProperties": false,
    })
}

pub fn search_schema() -> Value {
    object(
        json!({
            "queries": {
                "type": "array",
                "minItems": 1,
                "maxItems": 5,
                "items": object(json!({
                    "use_case": { "type": "string", "minLength": 3, "maxLength": 400 },
                    "known_fields": { "type": "string", "maxLength": 400 }
                }), &["use_case"]),
                "description": "One atomic English use case per app action."
            },
            "model": { "type": "string", "description": "Optional model name used for planning." },
            "session_id": {
                "type": "string",
                "description": "Workflow session id from a previous search; omit to start a new workflow."
            }
        }),
        &["queries"],
    )
}

pub fn schemas_schema() -> Value {
    object(
        json!({
            "tool_slugs": {
                "type": "array",
                "minItems": 1,
                "maxItems": 50,
                "items": { "type": "string", "pattern": "^[A-Z0-9_]+$" }
            },
            "session_id": {
                "type": "string",
                "description": "Workflow session id returned by the search that found these slugs."
            }
        }),
        &["tool_slugs"],
    )
}

pub fn multi_execute_schema() -> Value {
    object(
        json!({
            "tools": {
                "type": "array",
                "minItems": 1,
                "maxItems": 50,
                "items": object(json!({
                    "tool_slug": { "type": "string", "pattern": "^[A-Z0-9_]+$" },
                    "arguments": { "type": "object" }
                }), &["tool_slug", "arguments"])
            },
            "thought": { "type": "string", "maxLength": 400 },
            "current_step": { "type": "string", "maxLength": 120 },
            "current_step_metric": { "type": "string", "maxLength": 120 },
            "input_responses": {
                "type": "array",
                "description": "Answers to a prior inputRequests result; repeat the same call unchanged otherwise."
            },
            "request_state": {
                "description": "Opaque state from a prior inputRequests result; pass it back unchanged."
            },
            "session_id": {
                "type": "string",
                "description": "Workflow session id returned by the search that found these tools."
            },
            "sync_response_to_workbench": {
                "type": "boolean",
                "description": "Save a large response to the workbench and return an inline preview."
            }
        }),
        &["tools"],
    )
}

pub fn connections_schema() -> Value {
    object(
        json!({
            "toolkits": {
                "type": "array",
                "minItems": 1,
                "maxItems": 20,
                "items": { "type": "string", "pattern": "^[a-z0-9_-]+$" },
                "description": "Omit to list every connected app for the current user."
            },
            "reinitiate_all": { "type": "boolean", "description": "Force a fresh connection." },
            "session_id": {
                "type": "string",
                "description": "Workflow session id returned by a previous search."
            }
        }),
        &[],
    )
}

pub fn wait_schema() -> Value {
    object(
        json!({
            "toolkits": {
                "type": "array",
                "minItems": 1,
                "maxItems": 20,
                "items": { "type": "string", "pattern": "^[a-z0-9_-]+$" }
            },
            "timeout_seconds": {
                "type": "integer",
                "minimum": 1,
                "maximum": 300,
                "default": 120
            }
        }),
        &["toolkits"],
    )
}

const fn make_spec(
    name: &'static str,
    description: &'static str,
    schema: fn() -> Value,
    risk: RiskClass,
    mutating: bool,
    guidance: &'static str,
    profiles: &'static [TurnProfile],
) -> ToolSpec {
    ToolSpec {
        name,
        description,
        schema,
        parallel: ParallelClass::Safe,
        risk,
        mutating,
        requires_workspace: false,
        profiles,
        guidance,
    }
}

const SEARCH_DESC: &str = "Find Composio app tools for a task.";
const SEARCH_GUIDANCE: &str = "Call `composio__search` first for any external-app task. Keep each query atomic and name the app. Omitting `session_id` starts a new workflow; pass the workflow id returned in `data.session.id` to later Composio calls.";
const SCHEMAS_DESC: &str = "Fetch input schemas for discovered Composio tools.";
const SCHEMAS_GUIDANCE: &str = "Call `composio__schemas` only with slugs returned by `composio__search`; pass its `session_id` and never invent a slug.";
const MULTI_DESC: &str = "Execute discovered tools in one Composio app workflow.";
const MULTI_GUIDANCE: &str = "Call `composio__multi_execute` only after `composio__search`/`composio__schemas`, with the search `session_id`, an active connection and schema-compliant arguments. It changes external systems and requires approval. If the result contains `inputRequests`, repeat the same call with `inputResponses` and the unchanged `requestState`.";
const CONNECTIONS_DESC: &str =
    "List connected Composio apps, or check/start a connection to one toolkit.";
const CONNECTIONS_GUIDANCE: &str = "Call `composio__connections` without arguments first to see which apps are connected. Pass `toolkits` (and a previous search `session_id` when available) to check or start a connection; show the returned link to the user and wait before executing that toolkit's tools.";
const WAIT_DESC: &str = "Wait for the user to finish a Composio connection.";
const WAIT_GUIDANCE: &str = "Call `composio__wait` after sharing a connect link instead of polling. It is bounded by timeout_seconds and respects turn cancellation.";

pub static SEARCH_SPEC_CHAT: ToolSpec =
    make_spec(SEARCH, SEARCH_DESC, search_schema, RiskClass::Network, false, SEARCH_GUIDANCE, CHAT_PROFILES);
pub static SCHEMAS_SPEC_CHAT: ToolSpec =
    make_spec(SCHEMAS, SCHEMAS_DESC, schemas_schema, RiskClass::Network, false, SCHEMAS_GUIDANCE, CHAT_PROFILES);
pub static MULTI_EXECUTE_SPEC_CHAT: ToolSpec =
    make_spec(MULTI_EXECUTE, MULTI_DESC, multi_execute_schema, RiskClass::Network, true, MULTI_GUIDANCE, CHAT_PROFILES);
pub static CONNECTIONS_SPEC_CHAT: ToolSpec =
    make_spec(CONNECTIONS, CONNECTIONS_DESC, connections_schema, RiskClass::Network, false, CONNECTIONS_GUIDANCE, CHAT_PROFILES);
pub static WAIT_SPEC_CHAT: ToolSpec =
    make_spec(WAIT, WAIT_DESC, wait_schema, RiskClass::Network, false, WAIT_GUIDANCE, CHAT_PROFILES);

pub static SEARCH_SPEC_CODE: ToolSpec =
    make_spec(SEARCH, SEARCH_DESC, search_schema, RiskClass::Network, false, SEARCH_GUIDANCE, CODE_PROFILES);
pub static SCHEMAS_SPEC_CODE: ToolSpec =
    make_spec(SCHEMAS, SCHEMAS_DESC, schemas_schema, RiskClass::Network, false, SCHEMAS_GUIDANCE, CODE_PROFILES);
pub static MULTI_EXECUTE_SPEC_CODE: ToolSpec =
    make_spec(MULTI_EXECUTE, MULTI_DESC, multi_execute_schema, RiskClass::Network, true, MULTI_GUIDANCE, CODE_PROFILES);
pub static CONNECTIONS_SPEC_CODE: ToolSpec =
    make_spec(CONNECTIONS, CONNECTIONS_DESC, connections_schema, RiskClass::Network, false, CONNECTIONS_GUIDANCE, CODE_PROFILES);
pub static WAIT_SPEC_CODE: ToolSpec =
    make_spec(WAIT, WAIT_DESC, wait_schema, RiskClass::Network, false, WAIT_GUIDANCE, CODE_PROFILES);

pub static CHAT_SPECS: [&ToolSpec; 5] = [
    &SEARCH_SPEC_CHAT,
    &SCHEMAS_SPEC_CHAT,
    &MULTI_EXECUTE_SPEC_CHAT,
    &CONNECTIONS_SPEC_CHAT,
    &WAIT_SPEC_CHAT,
];
pub static CODE_SPECS: [&ToolSpec; 5] = [
    &SEARCH_SPEC_CODE,
    &SCHEMAS_SPEC_CODE,
    &MULTI_EXECUTE_SPEC_CODE,
    &CONNECTIONS_SPEC_CODE,
    &WAIT_SPEC_CODE,
];

fn meta_slug(name: &str) -> Option<&'static str> {
    match name {
        SEARCH => Some(META_SEARCH),
        SCHEMAS => Some(META_SCHEMAS),
        MULTI_EXECUTE => Some(META_MULTI_EXECUTE),
        CONNECTIONS => Some(META_CONNECTIONS),
        WAIT => Some(META_WAIT),
        _ => None,
    }
}

fn timeout_for(name: &str) -> Duration {
    match name {
        MULTI_EXECUTE => Duration::from_secs(120),
        WAIT => Duration::from_secs(180),
        _ => Duration::from_secs(60),
    }
}

pub fn definitions(profile: TurnProfile) -> Vec<ToolDefinition> {
    let specs: &[&ToolSpec] = match profile {
        TurnProfile::Chat => &CHAT_SPECS,
        TurnProfile::Code => &CODE_SPECS,
    };
    specs
        .iter()
        .map(|spec| ToolDefinition {
            name: spec.name.to_string(),
            description: spec.description.to_string(),
            parameters: (spec.schema)(),
        })
        .collect()
}

/// App tools are advertised only when a project key is configured. Connection
/// status is checked at execution time by Composio, so an app can still be
/// connected from the chat after the catalog is exposed.
pub fn composio_ready() -> bool {
    crate::composio::global_manager()
        .and_then(|manager| manager.status().ok())
        .is_some_and(|status| status.state == "configured")
}

fn invalid(message: impl Into<String>) -> ToolOutcome {
    ToolOutcome::error(format!("COMPOSIO_INVALID_ARGS: {}", message.into()))
}

/// Resolves the bound persona's Composio capability. No agent id means a
/// global Chat/Code turn, which keeps the product-wide default access.
fn agent_capability(
    agent_id: Option<&str>,
    db: &crate::db::Db,
) -> Option<crate::agents::ComposioCapabilities> {
    let agent_id = agent_id?;
    db.get_agent(agent_id)
        .ok()
        .flatten()?
        .capabilities
        .composio
        .clone()
}

fn code_agent_id(ctx: &ToolCtx) -> Option<String> {
    ctx.db
        .get_conversation(&ctx.conversation_id)
        .ok()
        .flatten()?
        .agent_id
}

fn toolkit_denied(toolkit: &str, capability: Option<&crate::agents::ComposioCapabilities>) -> bool {
    capability.is_some_and(|capability| !capability.allows_toolkit(toolkit))
}

/// Compares a tool slug with a toolkit slug without relying on the first
/// underscore-separated token: `GOOGLE_SHEETS_UPDATE` belongs to `googlesheets`.
fn toolkit_allows_slug(slug: &str, capability: Option<&crate::agents::ComposioCapabilities>) -> bool {
    let Some(capability) = capability else {
        return true;
    };
    let Some(toolkits) = capability.toolkits.as_ref() else {
        return true;
    };
    let normalized: String = slug
        .chars()
        .filter(|character| character.is_ascii_alphanumeric())
        .flat_map(char::to_lowercase)
        .collect();
    toolkits
        .iter()
        .any(|toolkit| {
            let toolkit: String = toolkit
                .chars()
                .filter(|character| character.is_ascii_alphanumeric())
                .flat_map(char::to_lowercase)
                .collect();
            normalized.starts_with(&toolkit)
        })
}

/// Workflow id echoed from `COMPOSIO_SEARCH_TOOLS` into later meta-tools.
/// Composio accepts it as a plain string on schemas/execute/connections and as
/// `session.id` on a new search; an absent id starts a fresh workflow.
fn optional_session_id(
    arguments: &serde_json::Map<String, Value>,
) -> Result<Option<String>, ToolOutcome> {
    match arguments.get("session_id") {
        None | Some(Value::Null) => Ok(None),
        Some(Value::String(id)) if !id.is_empty() && id.chars().count() <= 128 => {
            Ok(Some(id.clone()))
        }
        _ => Err(invalid("session_id must be a non-empty string")),
    }
}

fn normalize_args(
    name: &str,
    args: &Value,
    capability: Option<&crate::agents::ComposioCapabilities>,
) -> Result<Value, ToolOutcome> {
    let arguments = args
        .as_object()
        .ok_or_else(|| invalid("arguments must be an object"))?;
    match name {
        SEARCH => {
            let queries = arguments
                .get("queries")
                .and_then(Value::as_array)
                .ok_or_else(|| invalid("queries must be an array"))?;
            if queries.is_empty() || queries.len() > 5 {
                return Err(invalid("queries must contain 1 to 5 items"));
            }
            for query in queries {
                let use_case = query.get("use_case").and_then(Value::as_str).unwrap_or("");
                if use_case.chars().count() < 3 {
                    return Err(invalid("each query needs a use_case of at least 3 chars"));
                }
            }
            let session = match optional_session_id(arguments)? {
                Some(id) => json!({ "id": id }),
                None => json!({ "generate_id": true }),
            };
            let mut out = json!({ "queries": queries, "session": session });
            if let Some(model) = arguments.get("model") {
                out["model"] = model.clone();
            }
            Ok(out)
        }
        SCHEMAS => {
            let slugs = arguments
                .get("tool_slugs")
                .and_then(Value::as_array)
                .ok_or_else(|| invalid("tool_slugs must be an array"))?;
            if slugs.is_empty() || slugs.len() > 50 {
                return Err(invalid("tool_slugs must contain 1 to 50 items"));
            }
            for slug in slugs {
                let slug = slug.as_str().unwrap_or_default();
                crate::composio::connections::validate_tool_slug(slug)
                    .map_err(|error| invalid(error.to_string()))?;
                if !toolkit_allows_slug(slug, capability) {
                    return Err(invalid(format!("toolkit of {slug} is not allowed")));
                }
            }
            let mut out = json!({ "tool_slugs": slugs });
            if let Some(id) = optional_session_id(arguments)? {
                out["session_id"] = json!(id);
            }
            Ok(out)
        }
        MULTI_EXECUTE => {
            let tools = arguments
                .get("tools")
                .and_then(Value::as_array)
                .ok_or_else(|| invalid("tools must be an array"))?;
            if tools.is_empty() || tools.len() > 50 {
                return Err(invalid("tools must contain 1 to 50 items"));
            }
            for tool in tools {
                let slug = tool.get("tool_slug").and_then(Value::as_str).unwrap_or("");
                crate::composio::connections::validate_tool_slug(slug)
                    .map_err(|error| invalid(error.to_string()))?;
                if !toolkit_allows_slug(slug, capability) {
                    return Err(invalid(format!("toolkit of {slug} is not allowed")));
                }
                if tool.get("arguments").and_then(Value::as_object).is_none() {
                    return Err(invalid("each tool needs an arguments object"));
                }
            }
            let mut out = json!({ "tools": tools });
            for key in [
                "thought",
                "current_step",
                "current_step_metric",
                "input_responses",
                "request_state",
            ] {
                if let Some(value) = arguments.get(key) {
                    out[key] = value.clone();
                }
            }
            if let Some(id) = optional_session_id(arguments)? {
                out["session_id"] = json!(id);
            }
            if let Some(sync) = arguments.get("sync_response_to_workbench").and_then(Value::as_bool) {
                out["sync_response_to_workbench"] = json!(sync);
            }
            Ok(out)
        }
        CONNECTIONS | WAIT => {
            let toolkits = match arguments.get("toolkits") {
                Some(Value::Array(items)) => items,
                Some(_) => return Err(invalid("toolkits must be an array")),
                None if name == CONNECTIONS => return Ok(json!({})),
                None => return Err(invalid("toolkits must be an array")),
            };
            if toolkits.is_empty() {
                if name == CONNECTIONS {
                    return Ok(json!({}));
                }
                return Err(invalid("toolkits must contain 1 to 20 items"));
            }
            if toolkits.len() > 20 {
                return Err(invalid("toolkits must contain 1 to 20 items"));
            }
            for toolkit in toolkits {
                let toolkit = toolkit.as_str().unwrap_or_default();
                crate::composio::connections::validate_toolkit(toolkit)
                    .map_err(|error| invalid(error.to_string()))?;
                if toolkit_denied(toolkit, capability) {
                    return Err(invalid(format!("toolkit {toolkit} is not allowed")));
                }
            }
            if name == CONNECTIONS {
                let mut out = json!({ "toolkits": toolkits });
                if let Some(reinitiate) = arguments.get("reinitiate_all") {
                    out["reinitiate_all"] = reinitiate.clone();
                }
                if let Some(id) = optional_session_id(arguments)? {
                    out["session_id"] = json!(id);
                }
                Ok(out)
            } else {
                let seconds = arguments
                    .get("timeout_seconds")
                    .and_then(Value::as_u64)
                    .unwrap_or(120)
                    .clamp(1, 300);
                Ok(json!({ "toolkits": toolkits, "timeout_seconds": seconds }))
            }
        }
        _ => Err(invalid("unknown tool")),
    }
}

fn needs_approval(name: &str, args: &Value) -> bool {
    if name == MULTI_EXECUTE {
        return true;
    }
    name == CONNECTIONS
        && args
            .get("reinitiate_all")
            .and_then(Value::as_bool)
            .unwrap_or(false)
}

struct CallEnv {
    conversation_id: String,
    tool_call_id: String,
    turn_id: String,
    cancel: CancellationToken,
    emit: Option<Arc<dyn EventEmitter>>,
    timeout: Duration,
}

impl CallEnv {
    fn progress(&self, delta: String) {
        if let Some(emit) = &self.emit {
            emit.emit(TurnEvent::ToolProgress {
                id: self.tool_call_id.clone(),
                stream: Some("composio".to_string()),
                delta,
            });
        }
    }
}

/// Drops credential-shaped fields before a tool result reaches the model or a
/// card. Composio redacts tokens server-side; this is defense in depth.
pub(crate) fn redact_sensitive(value: &Value) -> Value {
    match value {
        Value::Object(map) => {
            let mut out = serde_json::Map::new();
            for (key, child) in map {
                let lower = key.to_ascii_lowercase();
                if matches!(
                    lower.as_str(),
                    "state"
                        | "oauth_token"
                        | "access_token"
                        | "refresh_token"
                        | "api_key"
                        | "authorization"
                        | "password"
                        | "secret"
                        | "token"
                ) {
                    continue;
                }
                out.insert(key.clone(), redact_sensitive(child));
            }
            Value::Object(out)
        }
        Value::Array(items) => Value::Array(items.iter().map(redact_sensitive).collect()),
        _ => value.clone(),
    }
}

/// Safely normalizes a serialized Composio payload for event persistence.
/// Non-JSON text is replaced entirely rather than guessed at.
pub(crate) fn redact_json_text(text: &str) -> String {
    match serde_json::from_str::<Value>(text) {
        Ok(value) => serde_json::to_string(&redact_sensitive(&value))
            .unwrap_or_else(|_| "[redacted]".to_string()),
        Err(_) => "[redacted]".to_string(),
    }
}

/// Connected accounts are a local REST read: no credentials, no link creation.
fn connected_accounts_outcome(
    connections: ComposioConnectionList,
    capability: Option<&crate::agents::ComposioCapabilities>,
) -> ToolOutcome {
    let items: Vec<Value> = connections
        .items
        .into_iter()
        .filter(|item| !toolkit_denied(&item.toolkit, capability))
        .map(|item| {
            json!({
                "toolkit": item.toolkit,
                "status": item.status,
                "connectedAccountId": item.connected_account_id,
                "alias": item.alias,
            })
        })
        .collect();
    ToolOutcome {
        content: json!({ "connectedAccounts": items }).to_string(),
        summary: Some(crate::i18n::t("tools.composio.summary.connectionsList")),
        ..Default::default()
    }
}

/// Discovery results can mention tools from apps the persona may not use.
/// Drop those entries/slugs before the payload reaches the model.
fn filter_search_data(data: &Value, capability: Option<&crate::agents::ComposioCapabilities>) -> Value {
    let Some(capability) = capability else {
        return data.clone();
    };
    if capability.toolkits.is_none() {
        return data.clone();
    }
    let Some(results) = data.get("results").and_then(Value::as_array) else {
        return data.clone();
    };
    let mut kept = Vec::new();
    for result in results {
        if let Some(toolkit) = result.get("toolkit").and_then(Value::as_str) {
            if toolkit_denied(toolkit, Some(capability)) {
                continue;
            }
        }
        let mut item = result.clone();
        if let Some(slugs) = item.get("primary_tool_slugs").and_then(Value::as_array) {
            let allowed: Vec<Value> = slugs
                .iter()
                .filter(|slug| {
                    slug
                        .as_str()
                        .is_some_and(|slug| toolkit_allows_slug(slug, Some(capability)))
                })
                .cloned()
                .collect();
            if allowed.is_empty() && !slugs.is_empty() {
                continue;
            }
            item["primary_tool_slugs"] = Value::Array(allowed);
        }
        kept.push(item);
    }
    let mut out = data.clone();
    out["results"] = Value::Array(kept);
    out
}

/// Composio meta-tools frequently fail with a null envelope `error` and put
/// the useful text inside `data`: search reports "X out of Y searches failed",
/// schemas reports `not_found_message`, and per-tool failures live under
/// `results`. Pick the first non-empty text so failures are diagnosable.
fn failure_detail(result: &crate::domain::ComposioExecuteResult) -> String {
    fn clean(value: &str) -> Option<String> {
        let text = value.trim();
        if text.is_empty() {
            None
        } else {
            Some(text.chars().take(500).collect())
        }
    }

    if let Some(detail) = result.error.as_deref().and_then(clean) {
        return detail;
    }
    let data = &result.data;
    for key in ["error", "notFoundMessage", "not_found_message", "message"] {
        if let Some(detail) = data.get(key).and_then(Value::as_str).and_then(clean) {
            return detail;
        }
    }
    let errors: Vec<&Value> = match data.get("results") {
        Some(Value::Array(items)) => items.iter().collect(),
        Some(Value::Object(entries)) => entries.values().collect(),
        _ => Vec::new(),
    };
    for item in errors {
        if let Some(detail) = item.get("error").and_then(Value::as_str).and_then(clean) {
            return detail;
        }
    }
    if result.result_type.trim().is_empty() {
        "unknown result type".to_string()
    } else {
        result.result_type.clone()
    }
}

fn outcome_from_result(
    name: &str,
    result: crate::domain::ComposioExecuteResult,
    capability: Option<&crate::agents::ComposioCapabilities>,
) -> ToolOutcome {
    if result.result_type != "completed" {
        let detail = failure_detail(&result);
        eprintln!(
            "[composio] failed tool={name} result_type={:?} log_id={:?} detail={detail}",
            result.result_type, result.log_id
        );
        let suffix = result
            .log_id
            .filter(|value| !value.is_empty())
            .map(|value| format!(" (log {value})"))
            .unwrap_or_default();
        return ToolOutcome::error(format!(
            "COMPOSIO_FAILED: {}{suffix}",
            crate::i18n::t_args("tools.composio.summary.failed", &[("detail", &detail)])
        ));
    }
    let safe_data = redact_sensitive(&result.data);
    let safe_data = if name == SEARCH {
        filter_search_data(&safe_data, capability)
    } else {
        safe_data
    };
    let mut content = serde_json::to_string(&safe_data).unwrap_or_else(|_| "{}".to_string());
    if !result.input_requests.is_empty() {
        content = json!({
            "message": format!(
                "COMPOSIO_INPUT_REQUIRED: {}",
                crate::i18n::t("tools.composio.summary.inputRequired")
            ),
            "inputRequests": result.input_requests,
            "requestState": result.request_state,
        })
        .to_string();
    }
    if content.chars().count() > MAX_TOOL_RESULT_CHARS {
        content = content.chars().take(MAX_TOOL_RESULT_CHARS).collect();
    }
    let toolkit = safe_data
        .get("results")
        .and_then(Value::as_object)
        .and_then(|results| results.values().next())
        .and_then(|value| value.get("toolkit").and_then(Value::as_str))
        .unwrap_or("app")
        .to_string();
    let summary = match name {
        SEARCH => crate::i18n::t_args(
            "tools.composio.summary.search",
            &[("count", &safe_data.get("results").map_or(0, |v| v.as_array().map_or(0, Vec::len)).to_string())],
        ),
        SCHEMAS => crate::i18n::t("tools.composio.summary.schemas"),
        MULTI_EXECUTE => crate::i18n::t("tools.composio.summary.multiExecute"),
        CONNECTIONS => crate::i18n::t_args("tools.composio.summary.connections", &[("toolkit", &toolkit)]),
        WAIT => crate::i18n::t_args("tools.composio.summary.wait", &[("toolkit", &toolkit)]),
        _ => crate::i18n::t("tools.composio.summary.connections"),
    };
    let presentation = if name == CONNECTIONS {
        connect_link_presentation(&safe_data)
    } else {
        None
    };
    eprintln!(
        "[composio] ok tool={name} result_type={} log_id={:?} content_chars={}",
        result.result_type,
        result.log_id,
        content.chars().count()
    );
    ToolOutcome {
        content,
        summary: Some(summary),
        presentation,
        ..Default::default()
    }
}

fn connect_link_presentation(data: &Value) -> Option<Value> {
    let results = data.get("results")?.as_object()?;
    for (key, value) in results {
        let url = value.get("redirect_url").and_then(Value::as_str).unwrap_or("");
        if !url.starts_with("https://") {
            continue;
        }
        let status = value
            .get("status")
            .and_then(Value::as_str)
            .filter(|status| matches!(*status, "initiated" | "active" | "failed"))
            .unwrap_or("initiated")
            .to_string();
        let toolkit = value
            .get("toolkit")
            .and_then(Value::as_str)
            .unwrap_or(key.as_str())
            .to_string();
        return Some(json!({
            "kind": "connect_link",
            "toolkit": toolkit,
            "url": url,
            "status": status,
        }));
    }
    None
}

fn approval_detail(name: &str, args: &Value) -> ApprovalDetail {
    let arguments = serde_json::to_string(&redact_sensitive(args))
        .unwrap_or_else(|_| "{}".to_string());
    let arguments = arguments.chars().take(1200).collect::<String>();
    ApprovalDetail::Other {
        text: crate::i18n::t_args(
            "tools.composio.approve.detail",
            &[("tool", name), ("args", &arguments)],
        ),
    }
}

async fn run(
    env: CallEnv,
    name: &str,
    args: &Value,
    capability: Option<&crate::agents::ComposioCapabilities>,
) -> ToolOutcome {
    let Some(manager) = crate::composio::global_manager() else {
        return ToolOutcome::error(crate::i18n::t("tools.composio.errors.unavailable"));
    };
    if capability.is_some_and(|capability| !capability.enabled) {
        return ToolOutcome::error(format!(
            "COMPOSIO_TOOL_DENIED: Composio is disabled for this agent"
        ));
    }
    if capability.is_some_and(|capability| !capability.allows_tool(name)) {
        return ToolOutcome::error(format!(
            "COMPOSIO_TOOL_DENIED: {name} is not allowed for this agent"
        ));
    }
    if let Err(error) = manager.try_consume_call(&env.conversation_id) {
        return ToolOutcome::error(format!("COMPOSIO_FAILED: {error}"));
    }
    if let Err(error) = manager.try_consume_turn_call(&env.conversation_id, &env.turn_id) {
        return ToolOutcome::error(format!("COMPOSIO_FAILED: {error}"));
    }
    let arguments = match normalize_args(name, args, capability) {
        Ok(arguments) => arguments,
        Err(outcome) => return outcome,
    };
    let logged_args = serde_json::to_string(&redact_sensitive(&arguments))
        .unwrap_or_else(|_| "{}".to_string());
    eprintln!(
        "[composio] tool={name} conversation={} args={logged_args}",
        env.conversation_id
    );
    env.progress(crate::i18n::t_args(
        "tools.composio.progress.start",
        &[("tool", name)],
    ));
    if name == CONNECTIONS && arguments.get("toolkits").is_none() {
        let connections = tokio::select! {
            _ = env.cancel.cancelled() => {
                return ToolOutcome::error(crate::i18n::t("tools.composio.errors.cancelled"));
            }
            response = tokio::time::timeout(env.timeout, manager.connections()) => match response {
                Ok(Ok(connections)) => connections,
                Ok(Err(error)) => return ToolOutcome::error(format!("COMPOSIO_FAILED: {error}")),
                Err(_) => return ToolOutcome::error(crate::i18n::t("tools.composio.errors.timeout")),
            },
        };
        env.progress(crate::i18n::t_args(
            "tools.composio.progress.done",
            &[("tool", name)],
        ));
        return connected_accounts_outcome(connections, capability);
    }
    let slug = meta_slug(name).unwrap_or_default();
    let request = manager.execute_meta_tool(&env.conversation_id, slug, arguments);
    let result = tokio::select! {
        _ = env.cancel.cancelled() => {
            return ToolOutcome::error(crate::i18n::t("tools.composio.errors.cancelled"));
        }
        response = tokio::time::timeout(env.timeout, request) => match response {
            Ok(Ok(result)) => result,
            Ok(Err(error)) => {
                return ToolOutcome::error(format!(
                    "COMPOSIO_FAILED: {error}"
                ));
            }
            Err(_) => {
                return ToolOutcome::error(crate::i18n::t("tools.composio.errors.timeout"));
            }
        },
    };
    env.progress(crate::i18n::t_args(
        "tools.composio.progress.done",
        &[("tool", name)],
    ));
    outcome_from_result(name, result, capability)
}

async fn approve_chat(
    rt: &ToolRuntime,
    call_id: &str,
    name: &str,
    args: &Value,
) -> Result<(), ToolOutcome> {
    // Standing rules win before any UI handshake, exactly as in the Code path.
    let conversation = rt.db.get_conversation(&rt.conversation_id).ok().flatten();
    let workspace_id = conversation
        .as_ref()
        .and_then(|conversation| conversation.workspace_id.as_deref());
    let agent_id = conversation
        .as_ref()
        .and_then(|conversation| conversation.agent_id.as_deref());
    let rules = rt
        .db
        .list_approval_rules_for_context_with_agent(
            Some(&rt.conversation_id),
            workspace_id,
            agent_id,
        )
        .unwrap_or_default();
    match crate::policy::approval::rule_decision_for_tool(
        &rules,
        &rt.conversation_id,
        workspace_id,
        agent_id,
        name,
    ) {
        Some(crate::domain::ApprovalDecision::Denied) => {
            return Err(ToolOutcome::error(crate::i18n::t(
                "tools.composio.errors.ruleDenied",
            )));
        }
        Some(crate::domain::ApprovalDecision::Approved) => return Ok(()),
        Some(crate::domain::ApprovalDecision::Cancelled)
        | Some(crate::domain::ApprovalDecision::Expired)
        | None => {}
    }
    // Unattended turns have no approval registry. Fail closed before the
    // Autonomous shortcut so background routines/tasks/channels never mutate
    // external apps without a standing rule.
    let Some(registry) = &rt.approval else {
        return Err(ToolOutcome::error(crate::i18n::t(
            "tools.composio.errors.approvalUnavailable",
        )));
    };
    if conversation
        .as_ref()
        .is_some_and(|conversation| conversation.permission_mode == PermissionMode::Autonomous)
    {
        return Ok(());
    }
    let request = ApprovalRequest {
        id: format!("apr-{}", uuid::Uuid::new_v4().simple()),
        conversation_id: rt.conversation_id.clone(),
        tool_call_id: call_id.to_string(),
        tool: name.to_string(),
        title: crate::i18n::t_args("tools.composio.approve.title", &[("tool", name)]),
        detail: approval_detail(name, args),
        risk: RiskClass::Network,
        preview: None,
        options: crate::policy::approval::standard_options(),
        created_at: now_ms(),
    };
    let outcome = crate::policy::approval::request_interactive(
        registry,
        rt.emit.clone(),
        request,
        Duration::from_secs(rt.settings.approval_timeout_secs.max(30) as u64),
        &rt.cancel,
    )
    .await;
    if outcome.is_approved() {
        Ok(())
    } else {
        Err(ToolOutcome::error(crate::i18n::t_args(
            "tools.composio.approve.notApproved",
            &[("decision", outcome.decision.as_str())],
        )))
    }
}

async fn approve_code(ctx: &ToolCtx, name: &str, args: &Value) -> Result<(), ToolOutcome> {
    use crate::tools::code::exec::{conversation_permission_mode, mcp_rule_decision};
    match mcp_rule_decision(ctx, name) {
        Some(crate::domain::ApprovalDecision::Denied) => {
            return Err(ToolOutcome::error(crate::i18n::t(
                "tools.composio.errors.ruleDenied",
            )));
        }
        Some(crate::domain::ApprovalDecision::Approved) => return Ok(()),
        Some(crate::domain::ApprovalDecision::Cancelled)
        | Some(crate::domain::ApprovalDecision::Expired) => {
            return Err(ToolOutcome::error(crate::i18n::t_args(
                "tools.composio.approve.notApproved",
                &[("decision", "cancelled")],
            )));
        }
        None => {}
    }
    // Unattended turns have no approval registry. Fail closed before the
    // Autonomous shortcut so background routines/tasks/channels never mutate
    // external apps without a human.
    if ctx.approval.is_none() {
        return Err(ToolOutcome::error(crate::i18n::t(
            "tools.composio.errors.approvalUnavailable",
        )));
    }
    if conversation_permission_mode(ctx) == crate::domain::PermissionMode::Autonomous {
        return Ok(());
    }
    let request = ApprovalRequest {
        id: format!("apr-{}", uuid::Uuid::new_v4().simple()),
        conversation_id: ctx.conversation_id.clone(),
        tool_call_id: ctx.tool_call_id.clone(),
        tool: name.to_string(),
        title: crate::i18n::t_args("tools.composio.approve.title", &[("tool", name)]),
        detail: approval_detail(name, args),
        risk: RiskClass::Network,
        preview: None,
        options: crate::policy::approval::standard_options(),
        created_at: now_ms(),
    };
    let outcome = ctx.request_approval(request).await;
    if outcome.is_approved() {
        Ok(())
    } else {
        Err(ToolOutcome::error(crate::i18n::t_args(
            "tools.composio.approve.notApproved",
            &[("decision", outcome.decision.as_str())],
        )))
    }
}

pub async fn run_chat(rt: &ToolRuntime, call_id: &str, name: &str, args: &Value) -> ToolOutcome {
    if meta_slug(name).is_none() {
        return ToolOutcome::error(format!("COMPOSIO_UNKNOWN_TOOL: {name}"));
    }
    if needs_approval(name, args) {
        if let Err(outcome) = approve_chat(rt, call_id, name, args).await {
            return outcome;
        }
    }
    let capability = agent_capability(rt.options.agent_id.as_deref(), &rt.db);
    let env = CallEnv {
        conversation_id: rt.conversation_id.clone(),
        tool_call_id: call_id.to_string(),
        turn_id: rt.message_id.clone(),
        cancel: rt.cancel.clone(),
        emit: rt.emit.clone(),
        timeout: timeout_for(name),
    };
    run(env, name, args, capability.as_ref()).await
}

pub async fn run_code(ctx: &ToolCtx, name: &str, args: &Value) -> ToolOutcome {
    if meta_slug(name).is_none() {
        return ToolOutcome::error(format!("COMPOSIO_UNKNOWN_TOOL: {name}"));
    }
    if needs_approval(name, args) {
        if let Err(outcome) = approve_code(ctx, name, args).await {
            return outcome;
        }
    }
    let agent_id = code_agent_id(ctx);
    let capability = agent_capability(agent_id.as_deref(), &ctx.db);
    let env = CallEnv {
        conversation_id: ctx.conversation_id.clone(),
        tool_call_id: ctx.tool_call_id.clone(),
        turn_id: ctx.turn_id.clone(),
        cancel: ctx.cancel.clone(),
        emit: ctx.emit.clone(),
        timeout: timeout_for(name),
    };
    run(env, name, args, capability.as_ref()).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::composio::transport::fake::FakeTransport;
    use crate::db::Db;
    use crate::domain::{
        ApprovalDecision, ApprovalScope, ComposioConnectionList, ComposioConnectionSummary,
        PermissionMode, Settings, TurnKind, TurnOptions,
    };
    use crate::agents::ComposioCapabilities;
    use crate::tools::registry::WorkspaceHandle;
    use std::collections::BTreeMap;
    use std::path::PathBuf;
    use std::sync::OnceLock;

    static TEST_LOCK: OnceLock<parking_lot::Mutex<()>> = OnceLock::new();

    struct Fixture {
        _dir: tempfile::TempDir,
        _guard: parking_lot::MutexGuard<'static, ()>,
        db: Arc<Db>,
        fake: Arc<FakeTransport>,
        manager: Arc<crate::composio::ComposioManager>,
    }

    fn setup() -> Fixture {
        crate::keychain::set_disabled_for_tests(true);
        let guard = TEST_LOCK
            .get_or_init(|| parking_lot::Mutex::new(()))
            .lock();
        let dir = tempfile::tempdir().expect("temp dir");
        crate::config::set_composio_key_at(dir.path(), Some("ckey_1234567890abcdefghij"))
            .expect("key");
        let db = Arc::new(Db::open_in_memory().expect("db"));
        let fake = Arc::new(FakeTransport::new());
        let manager = Arc::new(crate::composio::ComposioManager::with_transport(
            db.clone(),
            dir.path(),
            fake.clone(),
        ));
        crate::composio::set_global_manager(&manager);
        Fixture {
            _dir: dir,
            _guard: guard,
            db,
            fake,
            manager,
        }
    }

    fn runtime(db: Arc<Db>) -> ToolRuntime {
        ToolRuntime {
            db,
            http: reqwest::Client::new(),
            conversation_id: "conv-1".into(),
            message_id: "msg-1".into(),
            options: TurnOptions::default(),
            settings: Settings::default(),
            cancel: CancellationToken::new(),
            agent_hooks: None,
            data_dir: PathBuf::new(),
            skills_roots: Vec::new(),
            approval: None,
            emit: None,
            mcp: None,
        }
    }

    fn code_ctx(db: Arc<Db>) -> ToolCtx {
        ToolCtx {
            agent_options: Default::default(),
            supports_images: true,
            db,
            http: reqwest::Client::new(),
            conversation_id: "conv-1".into(),
            message_id: "msg-1".into(),
            tool_call_id: "call-1".into(),
            turn_id: "turn-1".into(),
            workspace: Some(WorkspaceHandle {
                root: std::env::temp_dir(),
                trusted: true,
                internal: false,
                permission_mode: crate::domain::PermissionMode::Edit,
            }),
            settings: Settings::default(),
            cancel: CancellationToken::new(),
            agent_hooks: None,
            data_dir: std::env::temp_dir().join("zylara-composio-test"),
            approval: None,
            observed: None,
            journal_owner: None,
            emit: None,
            rules: Vec::new(),
            jobs: None,
            questions: None,
            turn_kind: TurnKind::User,
            mcp: None,
            subagent: None,
            enabled_tools: Arc::new(NAMES.iter().map(|name| name.to_string()).collect()),
            subagent_budget: Arc::new(std::sync::atomic::AtomicU32::new(0)),
            subagent_slots: Arc::new(tokio::sync::Semaphore::new(1)),
            skills_roots: Vec::new(),
            allowed_skills: None,
        }
    }

    fn session_response() -> Value {
        json!({ "session_id": "sess-1" })
    }

    #[tokio::test]
    async fn chat_catalog_and_code_catalog_expose_the_same_five_tools() {
        let chat = definitions(TurnProfile::Chat);
        let code = definitions(TurnProfile::Code);
        assert_eq!(chat.len(), 5);
        assert_eq!(code.len(), 5);
        for (left, right) in chat.iter().zip(code.iter()) {
            assert_eq!(left.name, right.name);
            assert_eq!(left.parameters, right.parameters);
        }
    }

    #[tokio::test]
    async fn configured_key_exposes_the_composio_catalog() {
        let _fixture = setup();
        let names: Vec<String> = crate::tools::definitions(&TurnOptions::default())
            .into_iter()
            .map(|tool| tool.name)
            .collect();
        for name in NAMES {
            assert!(names.contains(&name.to_string()), "missing {name}");
        }
    }

    #[tokio::test]
    async fn missing_key_hides_the_composio_catalog() {
        crate::keychain::set_disabled_for_tests(true);
        let _guard = TEST_LOCK
            .get_or_init(|| parking_lot::Mutex::new(()))
            .lock();
        let dir = tempfile::tempdir().expect("temp dir");
        let db = Arc::new(Db::open_in_memory().expect("db"));
        let fake = Arc::new(FakeTransport::new());
        let manager = Arc::new(crate::composio::ComposioManager::with_transport(
            db,
            dir.path(),
            fake,
        ));
        crate::composio::set_global_manager(&manager);
        assert!(!composio_ready());
        let names: Vec<String> = crate::tools::definitions(&TurnOptions::default())
            .into_iter()
            .map(|tool| tool.name)
            .collect();
        assert!(
            !names.iter().any(|name| name.starts_with("composio__")),
            "no app tools without a configured key: {names:?}"
        );
    }

    #[tokio::test]
    async fn search_executes_the_meta_tool_and_returns_slugs() {
        let fixture = setup();
        fixture.fake.push(session_response());
        fixture.fake.push(json!({
            "resultType": "completed",
            "data": {
                "results": [{ "index": 1, "primary_tool_slugs": ["GITHUB_LIST_ISSUES"] }],
                "session": { "id": "wf-1" }
            },
            "error": null
        }));
        let rt = runtime(fixture.db.clone());
        let outcome = run_chat(
            &rt,
            "call-1",
            SEARCH,
            &json!({ "queries": [{ "use_case": "list open github issues" }] }),
        )
        .await;
        assert!(!outcome.is_error, "{:?}", outcome.content);
        assert!(outcome.content.contains("GITHUB_LIST_ISSUES"));
        assert!(fixture.manager.user_id().is_ok());
        let calls = fixture.fake.calls();
        assert_eq!(calls[0].path, "/tool_router/session");
        assert_eq!(calls[1].path, "/tool_router/session/sess-1/execute_meta");
        assert_eq!(calls[1].body.as_ref().unwrap()["slug"], META_SEARCH);
        assert_eq!(
            calls[1].body.as_ref().unwrap()["arguments"]["session"],
            json!({ "generate_id": true })
        );
    }

    #[tokio::test]
    async fn search_forwards_explicit_session_id() {
        let fixture = setup();
        fixture.fake.push(session_response());
        fixture.fake.push(json!({
            "resultType": "completed",
            "data": { "results": [], "session": { "id": "wf-1" } },
            "error": null
        }));
        let rt = runtime(fixture.db.clone());
        let outcome = run_chat(
            &rt,
            "call-1",
            SEARCH,
            &json!({
                "queries": [{ "use_case": "list open github issues" }],
                "session_id": "wf-1"
            }),
        )
        .await;
        assert!(!outcome.is_error, "{:?}", outcome.content);
        let calls = fixture.fake.calls();
        assert_eq!(
            calls[1].body.as_ref().unwrap()["arguments"]["session"],
            json!({ "id": "wf-1" })
        );
    }

    #[tokio::test]
    async fn snake_case_result_envelope_is_a_success() {
        let fixture = setup();
        fixture.fake.push(session_response());
        fixture.fake.push(json!({
            "result_type": "completed",
            "data": {
                "results": [{ "index": 1, "primary_tool_slugs": ["GMAIL_FETCH_EMAILS"] }]
            },
            "error": null,
            "log_id": "log-wire-1"
        }));
        let rt = runtime(fixture.db.clone());
        let outcome = run_chat(
            &rt,
            "call-1",
            SEARCH,
            &json!({ "queries": [{ "use_case": "list recent emails" }] }),
        )
        .await;
        assert!(!outcome.is_error, "{:?}", outcome.content);
        assert!(outcome.content.contains("GMAIL_FETCH_EMAILS"));
    }

    #[tokio::test]
    async fn schemas_forwards_workflow_session_id() {
        let fixture = setup();
        let rt = runtime(fixture.db.clone());
        let bad = run_chat(
            &rt,
            "call-1",
            SCHEMAS,
            &json!({ "tool_slugs": ["GMAIL_FETCH_EMAILS"], "session_id": 7 }),
        )
        .await;
        assert!(bad.is_error);
        assert!(bad.content.contains("COMPOSIO_INVALID_ARGS"));
        assert!(fixture.fake.calls().is_empty());

        fixture.fake.push(session_response());
        fixture.fake.push(json!({
            "resultType": "completed",
            "data": { "tool_schemas": { "GMAIL_FETCH_EMAILS": { "type": "object" } } },
            "error": null
        }));
        let ok = run_chat(
            &rt,
            "call-2",
            SCHEMAS,
            &json!({ "tool_slugs": ["GMAIL_FETCH_EMAILS"], "session_id": "wf-1" }),
        )
        .await;
        assert!(!ok.is_error, "{:?}", ok.content);
        let calls = fixture.fake.calls();
        assert_eq!(calls[1].body.as_ref().unwrap()["slug"], META_SCHEMAS);
        assert_eq!(
            calls[1].body.as_ref().unwrap()["arguments"]["session_id"],
            json!("wf-1")
        );
    }

    #[tokio::test]
    async fn schemas_uses_only_validated_slugs() {
        let fixture = setup();
        let rt = runtime(fixture.db.clone());
        let bad = run_chat(&rt, "call-1", SCHEMAS, &json!({ "tool_slugs": [] })).await;
        assert!(bad.is_error);
        assert!(bad.content.contains("COMPOSIO_INVALID_ARGS"));
        assert!(fixture.fake.calls().is_empty());

        fixture.fake.push(session_response());
        fixture.fake.push(json!({
            "resultType": "completed",
            "data": { "tool_schemas": { "GMAIL_SEND_EMAIL": { "type": "object" } } },
            "error": null
        }));
        let ok = run_chat(
            &rt,
            "call-2",
            SCHEMAS,
            &json!({ "tool_slugs": ["GMAIL_SEND_EMAIL"] }),
        )
        .await;
        assert!(!ok.is_error, "{:?}", ok.content);
        assert_eq!(fixture.fake.calls()[1].body.as_ref().unwrap()["slug"], META_SCHEMAS);
    }

    #[tokio::test]
    async fn connections_emits_a_safe_connect_link_presentation() {
        let fixture = setup();
        fixture.fake.push(session_response());
        fixture.fake.push(json!({
            "resultType": "completed",
            "data": {
                "results": {
                    "gmail": {
                        "toolkit": "gmail",
                        "status": "initiated",
                        "redirect_url": "https://connect.composio.dev/link/ln_1",
                        "state": { "val": { "oauth_token": "SECRET" } }
                    }
                }
            },
            "error": null
        }));
        let rt = runtime(fixture.db.clone());
        let outcome = run_chat(
            &rt,
            "call-1",
            CONNECTIONS,
            &json!({ "toolkits": ["gmail"] }),
        )
        .await;
        let presentation = outcome.presentation.expect("presentation");
        assert_eq!(presentation["kind"], "connect_link");
        assert_eq!(presentation["toolkit"], "gmail");
        assert_eq!(presentation["url"], "https://connect.composio.dev/link/ln_1");
        assert!(!outcome.content.contains("SECRET"));
        assert!(!presentation.to_string().contains("SECRET"));
    }

    #[tokio::test]
    async fn multi_execute_fails_closed_without_an_approval_channel() {
        let fixture = setup();
        let rt = runtime(fixture.db.clone());
        let outcome = run_chat(
            &rt,
            "call-1",
            MULTI_EXECUTE,
            &json!({ "tools": [{ "tool_slug": "GMAIL_SEND_EMAIL", "arguments": {} }] }),
        )
        .await;
        assert!(outcome.is_error);
        assert!(outcome.content.contains("COMPOSIO_APPROVAL_UNAVAILABLE"));
        assert!(fixture.fake.calls().is_empty());
    }

    #[tokio::test]
    async fn code_read_only_tool_works_without_approvals() {
        let fixture = setup();
        fixture.fake.push(session_response());
        fixture.fake.push(json!({
            "resultType": "completed",
            "data": { "results": [] },
            "error": null
        }));
        let ctx = code_ctx(fixture.db.clone());
        let outcome = run_code(
            &ctx,
            SEARCH,
            &json!({ "queries": [{ "use_case": "list open github issues" }] }),
        )
        .await;
        assert!(!outcome.is_error, "{:?}", outcome.content);
        assert_eq!(fixture.fake.calls().len(), 2);
    }

    #[test]
    fn input_responses_and_request_state_survive_argument_validation() {
        let args = json!({
            "tools": [{ "tool_slug": "GMAIL_SEND_EMAIL", "arguments": { "to": "a@b.c" } }],
            "input_responses": [{ "id": "q1", "value": "yes" }],
            "request_state": { "state": "opaque" }
        });
        let normalized = normalize_args(MULTI_EXECUTE, &args, None).expect("valid args");
        assert_eq!(normalized["input_responses"], args["input_responses"]);
        assert_eq!(normalized["request_state"], args["request_state"]);
    }

    #[test]
    fn normalize_args_forwards_workflow_fields() {
        let multi_args = json!({
            "tools": [{ "tool_slug": "GMAIL_FETCH_EMAILS", "arguments": {} }],
            "session_id": "wf-1",
            "sync_response_to_workbench": true
        });
        let multi = normalize_args(MULTI_EXECUTE, &multi_args, None).expect("multi args");
        assert_eq!(multi["session_id"], json!("wf-1"));
        assert_eq!(multi["sync_response_to_workbench"], json!(true));

        let connection_args = json!({ "toolkits": ["gmail"], "session_id": "wf-1" });
        let connections = normalize_args(CONNECTIONS, &connection_args, None).expect("connection args");
        assert_eq!(connections["session_id"], json!("wf-1"));
    }

    #[tokio::test]
    async fn failed_result_type_is_an_error_even_without_error_text() {
        let fixture = setup();
        fixture.fake.push(session_response());
        fixture.fake.push(json!({
            "resultType": "failed",
            "data": {},
            "error": null,
            "logId": "log-1"
        }));
        let rt = runtime(fixture.db.clone());
        let outcome = run_chat(
            &rt,
            "call-1",
            SEARCH,
            &json!({ "queries": [{ "use_case": "list open github issues" }] }),
        )
        .await;
        assert!(outcome.is_error);
        assert!(outcome.content.contains("log-1"));
    }

    #[tokio::test]
    async fn failed_meta_tool_surfaces_data_error_detail() {
        let fixture = setup();
        fixture.fake.push(session_response());
        fixture.fake.push(json!({
            "resultType": "failed",
            "data": { "error": "1 out of 2 searches failed" },
            "error": null
        }));
        let rt = runtime(fixture.db.clone());
        let outcome = run_chat(
            &rt,
            "call-1",
            SEARCH,
            &json!({ "queries": [{ "use_case": "list open github issues" }] }),
        )
        .await;
        assert!(outcome.is_error);
        assert!(
            outcome.content.contains("1 out of 2 searches failed"),
            "{:?}",
            outcome.content
        );
    }

    #[test]
    fn capability_rejects_disallowed_toolkit_and_escaped_tool_slug() {
        let capability = ComposioCapabilities {
            enabled: true,
            toolkits: Some(Vec::new()),
            tools: None,
            connections: BTreeMap::new(),
            sandbox: false,
        };
        let outcome = normalize_args(
            CONNECTIONS,
            &json!({ "toolkits": ["gmail"] }),
            Some(&capability),
        )
        .expect_err("toolkit denied");
        assert!(outcome.content.contains("COMPOSIO_INVALID_ARGS"));
    }

    #[tokio::test]
    async fn denied_meta_tool_never_reaches_the_api() {
        let fixture = setup();
        let capability = ComposioCapabilities {
            enabled: true,
            toolkits: None,
            tools: Some(Vec::new()),
            connections: BTreeMap::new(),
            sandbox: false,
        };
        let env = CallEnv {
            conversation_id: "conv-cap".to_string(),
            tool_call_id: "call-cap".to_string(),
            turn_id: "turn-cap".to_string(),
            cancel: CancellationToken::new(),
            emit: None,
            timeout: Duration::from_secs(5),
        };
        let outcome = run(
            env,
            SEARCH,
            &json!({ "queries": [{ "use_case": "list open github issues" }] }),
            Some(&capability),
        )
        .await;
        assert!(outcome.is_error);
        assert!(outcome.content.contains("COMPOSIO_TOOL_DENIED"));
        assert!(fixture.fake.calls().is_empty());
    }

    #[tokio::test]
    async fn persona_opt_out_blocks_composio_before_any_api_call() {
        let fixture = setup();
        let capability = ComposioCapabilities {
            enabled: false,
            toolkits: None,
            tools: None,
            connections: BTreeMap::new(),
            sandbox: false,
        };
        let env = CallEnv {
            conversation_id: "conv-opt-out".to_string(),
            tool_call_id: "call-opt-out".to_string(),
            turn_id: "turn-opt-out".to_string(),
            cancel: CancellationToken::new(),
            emit: None,
            timeout: Duration::from_secs(5),
        };
        let outcome = run(
            env,
            CONNECTIONS,
            &json!({}),
            Some(&capability),
        )
        .await;
        assert!(outcome.is_error);
        assert!(outcome.content.contains("COMPOSIO_TOOL_DENIED"));
        assert!(fixture.fake.calls().is_empty());
    }

    #[tokio::test]
    async fn unattended_autonomous_turn_still_fails_closed_for_mutating_tools() {
        let fixture = setup();
        let conversation = fixture
            .db
            .create_conversation_with_mode_and_permission(
                "tarefa",
                "opencode-go",
                "glm-5.3-flash",
                "agent",
                crate::domain::PermissionMode::Autonomous,
            )
            .expect("conversation");
        let mut ctx = code_ctx(fixture.db.clone());
        ctx.conversation_id = conversation.id;
        let outcome = run_code(
            &ctx,
            MULTI_EXECUTE,
            &json!({ "tools": [{ "tool_slug": "GMAIL_SEND_EMAIL", "arguments": {} }] }),
        )
        .await;
        assert!(outcome.is_error);
        assert!(outcome.content.contains("COMPOSIO_APPROVAL_UNAVAILABLE"));
        assert!(fixture.fake.calls().is_empty());
    }

    #[tokio::test]
    async fn chat_standing_allow_rule_works_without_an_approval_channel() {
        let fixture = setup();
        let conversation = fixture
            .db
            .create_conversation_with_mode_and_permission(
                "conversation",
                "provider",
                "model",
                "chat",
                PermissionMode::Edit,
            )
            .expect("conversation");
        fixture
            .db
            .create_approval_rule(&crate::db::NewApprovalRule {
                scope: ApprovalScope::Session,
                scope_id: Some(&conversation.id),
                tool: MULTI_EXECUTE,
                matcher: "exact",
                pattern: MULTI_EXECUTE,
                decision: ApprovalDecision::Approved,
            })
            .expect("rule");
        let mut rt = runtime(fixture.db.clone());
        rt.conversation_id = conversation.id;
        let result = approve_chat(&rt, "call-1", MULTI_EXECUTE, &json!({})).await;
        assert!(result.is_ok(), "standing rule should skip the prompt");
        assert!(fixture.fake.calls().is_empty());
    }

    #[tokio::test]
    async fn chat_deny_rule_wins_over_autonomous_mode() {
        let fixture = setup();
        let conversation = fixture
            .db
            .create_conversation_with_mode_and_permission(
                "conversation",
                "provider",
                "model",
                "agent",
                PermissionMode::Autonomous,
            )
            .expect("conversation");
        fixture
            .db
            .create_approval_rule(&crate::db::NewApprovalRule {
                scope: ApprovalScope::Session,
                scope_id: Some(&conversation.id),
                tool: MULTI_EXECUTE,
                matcher: "exact",
                pattern: MULTI_EXECUTE,
                decision: ApprovalDecision::Denied,
            })
            .expect("rule");
        let registry = Arc::new(crate::policy::approval::ApprovalRegistry::new());
        let mut rt = runtime(fixture.db.clone());
        rt.conversation_id = conversation.id;
        rt.approval = Some(registry.clone());
        let result = approve_chat(&rt, "call-1", MULTI_EXECUTE, &json!({})).await;
        assert!(result.is_err(), "deny must win over autonomous mode");
        assert!(registry.pending_ids().is_empty());
    }

    #[tokio::test]
    async fn chat_autonomous_skips_interactive_prompt() {
        let fixture = setup();
        let conversation = fixture
            .db
            .create_conversation_with_mode_and_permission(
                "conversation",
                "provider",
                "model",
                "agent",
                PermissionMode::Autonomous,
            )
            .expect("conversation");
        let registry = Arc::new(crate::policy::approval::ApprovalRegistry::new());
        let mut rt = runtime(fixture.db.clone());
        rt.conversation_id = conversation.id;
        rt.approval = Some(registry.clone());
        let result = approve_chat(&rt, "call-1", MULTI_EXECUTE, &json!({})).await;
        assert!(result.is_ok(), "autonomous interactive turn must not ask");
        assert!(registry.pending_ids().is_empty());
        assert!(fixture.fake.calls().is_empty());
    }

    #[tokio::test]
    async fn connections_without_toolkits_lists_accounts_without_creating_links() {
        let fixture = setup();
        fixture.fake.push(json!({
            "items": [
                { "id": "ca_1", "status": "ACTIVE", "toolkit": { "slug": "gmail" }, "alias": "work" },
                { "id": "ca_2", "status": "ACTIVE", "toolkit": { "slug": "github" } }
            ],
            "next_cursor": null
        }));
        let rt = runtime(fixture.db.clone());
        let outcome = run_chat(&rt, "call-1", CONNECTIONS, &json!({})).await;
        assert!(!outcome.is_error, "{:?}", outcome.content);
        assert!(outcome.content.contains("connectedAccounts"));
        assert!(outcome.content.contains("ca_1"));
        assert!(outcome.content.contains("gmail"));
        let calls = fixture.fake.calls();
        assert_eq!(calls.len(), 1);
        assert_eq!(calls[0].path, "/connected_accounts");
    }

    #[test]
    fn connected_accounts_and_search_respect_toolkit_allowlist() {
        let capability = ComposioCapabilities {
            enabled: true,
            toolkits: Some(vec!["gmail".to_string()]),
            tools: None,
            connections: BTreeMap::new(),
            sandbox: false,
        };
        let list = ComposioConnectionList {
            items: vec![
                ComposioConnectionSummary {
                    toolkit: "gmail".to_string(),
                    status: "ACTIVE".to_string(),
                    connected_account_id: "ca_1".to_string(),
                    alias: None,
                    word_id: None,
                },
                ComposioConnectionSummary {
                    toolkit: "github".to_string(),
                    status: "ACTIVE".to_string(),
                    connected_account_id: "ca_2".to_string(),
                    alias: None,
                    word_id: None,
                },
            ],
            next_cursor: None,
        };
        let outcome = connected_accounts_outcome(list, Some(&capability));
        assert!(outcome.content.contains("gmail"));
        assert!(!outcome.content.contains("github"));

        let data = json!({
            "results": [
                { "toolkit": "gmail", "primary_tool_slugs": ["GMAIL_FETCH_EMAILS"] },
                { "toolkit": "github", "primary_tool_slugs": ["GITHUB_LIST_ISSUES"] },
                { "primary_tool_slugs": ["GMAIL_SEND_EMAIL", "GITHUB_CREATE_ISSUE"] }
            ]
        });
        let filtered = filter_search_data(&data, Some(&capability));
        let results = filtered["results"].as_array().expect("results");
        assert_eq!(results.len(), 2);
        assert_eq!(results[1]["primary_tool_slugs"].as_array().expect("slugs").len(), 1);
    }

    #[test]
    fn multiword_toolkit_slug_matching_uses_normalized_prefix() {
        let capability = ComposioCapabilities {
            enabled: true,
            toolkits: Some(vec!["googlesheets".to_string()]),
            tools: None,
            connections: BTreeMap::new(),
            sandbox: false,
        };
        assert!(toolkit_allows_slug("GOOGLE_SHEETS_UPDATE", Some(&capability)));
        assert!(!toolkit_allows_slug("GMAIL_SEND_EMAIL", Some(&capability)));
        assert!(toolkit_allows_slug("anything", None));
    }
}
