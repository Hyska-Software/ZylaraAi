//! Shared MCP tool execution for Chat, Code and Agents.
//!
//! Approval, standing rules, cancellation, timeout and result formatting live
//! here so every profile applies the same security contract. Chat sets
//! `always_require_approval` (its conversations have no permission modes), while
//! Code/Agents may run without a prompt in Autonomous mode.

use std::sync::Arc;
use std::time::Duration;

use serde_json::{json, Value};
use tokio_util::sync::CancellationToken;

use crate::db::Db;
use crate::domain::{
    now_ms, ApprovalDecision, ApprovalDetail, ApprovalRequest, ApprovalRule, PermissionMode,
    RiskClass,
};
use crate::harness::EventEmitter;
use crate::mcp::{parse_wire_name, McpManager};
use crate::policy::approval::ApprovalRegistry;
use crate::tools::registry::ToolCtx;
use crate::tools::{ToolOutcome, ToolRuntime};

const MCP_CALL_TIMEOUT: Duration = Duration::from_secs(120);
const EV_APPROVAL_ASKED: &str = "approval/asked";
const EV_APPROVAL_DECIDED: &str = "approval/decided";

/// Everything the shared MCP runner needs from the calling profile.
pub struct McpCallContext {
    pub db: Arc<Db>,
    pub conversation_id: String,
    pub tool_call_id: String,
    /// Present in the Code/Agents harness (used for audit events).
    pub turn_id: Option<String>,
    pub manager: Option<Arc<McpManager>>,
    /// Rules loaded for the turn (denied inherited rules are preserved).
    pub rules: Vec<ApprovalRule>,
    pub approval: Option<Arc<ApprovalRegistry>>,
    pub emit: Option<Arc<dyn EventEmitter>>,
    pub cancel: CancellationToken,
    pub approval_timeout_secs: u32,
    /// Chat must always ask unless an explicit persisted rule allows the call.
    pub always_require_approval: bool,
}

impl McpCallContext {
    pub fn from_tool_ctx(ctx: &ToolCtx) -> Self {
        Self {
            db: ctx.db.clone(),
            conversation_id: ctx.conversation_id.clone(),
            tool_call_id: ctx.tool_call_id.clone(),
            turn_id: Some(ctx.turn_id.clone()),
            manager: ctx.mcp.clone(),
            rules: ctx.rules.clone(),
            approval: ctx.approval.clone(),
            emit: ctx.emit.clone(),
            cancel: ctx.cancel.clone(),
            approval_timeout_secs: ctx.settings.approval_timeout_secs,
            always_require_approval: false,
        }
    }

    pub fn from_runtime(rt: &ToolRuntime, always_require_approval: bool) -> Self {
        Self {
            db: rt.db.clone(),
            conversation_id: rt.conversation_id.clone(),
            tool_call_id: String::new(),
            turn_id: None,
            manager: rt.mcp.clone(),
            rules: Vec::new(),
            approval: rt.approval.clone(),
            emit: rt.emit.clone(),
            cancel: rt.cancel.clone(),
            approval_timeout_secs: rt.settings.approval_timeout_secs,
            always_require_approval,
        }
    }
}

fn err(code: &str, message: impl Into<String>) -> ToolOutcome {
    ToolOutcome::error(format!("{code}: {}", message.into()))
}

fn audit_append(ctx: &McpCallContext, kind: &str, payload: &Value) {
    let Some(turn_id) = ctx.turn_id.as_deref() else {
        return;
    };
    let _ = crate::harness::code::session::append(
        &ctx.db,
        &ctx.conversation_id,
        Some(turn_id),
        kind,
        payload,
    );
}

fn resolve_rules(ctx: &McpCallContext) -> (Vec<ApprovalRule>, Option<String>, Option<String>) {
    let conversation = ctx.db.get_conversation(&ctx.conversation_id).ok().flatten();
    let workspace_id = conversation
        .as_ref()
        .and_then(|conversation| conversation.workspace_id.clone());
    let agent_id = conversation
        .as_ref()
        .and_then(|conversation| conversation.agent_id.clone());
    let mut rules = ctx
        .db
        .list_approval_rules_for_context_with_agent(
            Some(ctx.conversation_id.as_str()),
            workspace_id.as_deref(),
            agent_id.as_deref(),
        )
        .unwrap_or_else(|_| ctx.rules.clone());
    // Denials inherited from a parent turn (subagents) are not in the DB and
    // must always win.
    for rule in &ctx.rules {
        if rule.decision == ApprovalDecision::Denied
            && !rules.iter().any(|existing| existing.id == rule.id)
        {
            rules.push(rule.clone());
        }
    }
    (rules, workspace_id, agent_id)
}

/// Resolves a persisted standing rule for this MCP wire name. Public so the
/// Composio helper and tests keep the exact same matcher semantics.
pub(crate) fn mcp_rule_decision(ctx: &McpCallContext, wire: &str) -> Option<ApprovalDecision> {
    let (rules, workspace_id, agent_id) = resolve_rules(ctx);
    crate::policy::approval::rule_decision_for_tool(
        &rules,
        &ctx.conversation_id,
        workspace_id.as_deref(),
        agent_id.as_deref(),
        wire,
    )
}

fn permission_mode(ctx: &McpCallContext) -> PermissionMode {
    ctx.db
        .get_conversation(&ctx.conversation_id)
        .ok()
        .flatten()
        .map(|conversation| conversation.permission_mode)
        .unwrap_or(PermissionMode::Edit)
}

fn map_manager_error(error: String) -> ToolOutcome {
    if error.starts_with("MCP_") {
        ToolOutcome::error(error)
    } else {
        ToolOutcome::error(format!("MCP_FAILED: {error}"))
    }
}

/// Runs a dynamic MCP server tool (`mcp__server__tool`).
///
/// Persisted deny rules always win. Without a rule, interactive profiles ask
/// for approval and Chat always asks (its conversations ignore permission
/// modes); Code/Agents in Autonomous run directly. Turn cancellation aborts;
/// the call times out at 120 s.
pub async fn run_mcp(ctx: &McpCallContext, wire: &str, args: Value) -> ToolOutcome {
    let Some(manager) = ctx.manager.clone() else {
        return err(
            "MCP_UNAVAILABLE",
            crate::i18n::t("tools.exec.mcp.unavailable"),
        );
    };
    let Some((server, tool)) = parse_wire_name(wire) else {
        return err(
            "MCP_INVALID",
            crate::i18n::t_args("tools.exec.mcp.invalidName", &[("wire", wire)]),
        );
    };
    let display = format!("{server} · {tool}");

    match mcp_rule_decision(ctx, wire) {
        Some(ApprovalDecision::Denied) => {
            return err(
                "APPROVAL_DENIED",
                crate::i18n::t_args("tools.exec.mcp.ruleDenied", &[("wire", wire)]),
            )
        }
        Some(ApprovalDecision::Approved) => {}
        _ if !ctx.always_require_approval
            && permission_mode(ctx) == PermissionMode::Autonomous => {}
        _ => {
            if ctx.approval.is_none() {
                return err(
                    "APPROVAL_UNAVAILABLE",
                    crate::i18n::t("tools.exec.mcp.approvalRequired"),
                );
            }
            let detail = ApprovalDetail::Other {
                text: crate::i18n::t_args(
                    "tools.exec.approvals.mcpDetail",
                    &[
                        ("server", server),
                        ("tool", tool),
                        ("args", &truncate_json(&args, 1_200)),
                    ],
                ),
            };
            let request = ApprovalRequest {
                id: format!("apr-{}", uuid::Uuid::new_v4().simple()),
                conversation_id: ctx.conversation_id.clone(),
                tool_call_id: ctx.tool_call_id.clone(),
                tool: wire.to_string(),
                title: crate::i18n::t_args(
                    "tools.exec.approvals.callMcpNamed",
                    &[("server", server), ("tool", tool)],
                ),
                detail,
                risk: RiskClass::Network,
                preview: None,
                options: crate::policy::approval::standard_options(),
                created_at: now_ms(),
            };
            let approval_id = request.id.clone();
            audit_append(
                ctx,
                EV_APPROVAL_ASKED,
                &json!({ "approvalId": approval_id, "tool": wire, "risk": "network" }),
            );
            let Some(registry) = ctx.approval.as_ref() else {
                return err(
                    "APPROVAL_UNAVAILABLE",
                    crate::i18n::t("tools.exec.mcp.approvalRequired"),
                );
            };
            let outcome = crate::policy::approval::request_interactive(
                registry,
                ctx.emit.clone(),
                request,
                Duration::from_secs(u64::from(ctx.approval_timeout_secs.max(30))),
                &ctx.cancel,
            )
            .await;
            audit_append(
                ctx,
                EV_APPROVAL_DECIDED,
                &json!({
                    "approvalId": approval_id,
                    "decision": outcome.decision.as_str(),
                    "scope": outcome.scope.map(|scope| scope.as_str()),
                }),
            );
            if !outcome.is_approved() {
                let feedback = outcome
                    .feedback
                    .filter(|value| !value.trim().is_empty())
                    .map(|value| format!(": {value}"))
                    .unwrap_or_default();
                return match outcome.decision {
                    ApprovalDecision::Denied => err(
                        "APPROVAL_DENIED",
                        crate::i18n::t_args(
                            "tools.exec.mcp.denied",
                            &[("feedback", &feedback)],
                        ),
                    ),
                    ApprovalDecision::Cancelled => {
                        err("APPROVAL_CANCELLED", crate::i18n::t("tools.exec.approval.cancelled"))
                    }
                    _ => err(
                        "APPROVAL_EXPIRED",
                        crate::i18n::t("tools.exec.approval.expired"),
                    ),
                };
            }
        }
    }

    let result = tokio::select! {
        _ = ctx.cancel.cancelled() => {
            return err("MCP_CANCELLED", crate::i18n::t("tools.exec.turn.cancelled"))
        }
        result = tokio::time::timeout(MCP_CALL_TIMEOUT, manager.call(wire, args, Some(&ctx.cancel))) => match result {
            Ok(Ok(value)) => value,
            Ok(Err(error)) => return map_manager_error(error),
            Err(_) => return err("MCP_TIMEOUT", crate::i18n::t("tools.exec.mcp.timeout")),
        },
    };
    let is_error = result
        .get("isError")
        .and_then(Value::as_bool)
        .unwrap_or(false);
    let content = mcp_result_text(&result);
    ToolOutcome {
        content,
        summary: Some(format!("MCP {display}")),
        presentation: Some(json!({
            "kind": "mcp",
            "server": server,
            "tool": tool,
            "isError": is_error,
        })),
        is_error,
        ..Default::default()
    }
}

/// Extracts text from an MCP result (`content: [{type:"text",text}]`).
pub(crate) fn mcp_result_text(result: &Value) -> String {
    let is_error = result
        .get("isError")
        .and_then(Value::as_bool)
        .unwrap_or(false);
    let mut parts = Vec::new();
    if let Some(items) = result.get("content").and_then(Value::as_array) {
        for item in items {
            if let Some(text) = item.get("text").and_then(Value::as_str) {
                parts.push(text.to_string());
            } else {
                parts.push(item.to_string());
            }
        }
    }
    if parts.is_empty() {
        if let Some(structured) = result.get("structuredContent") {
            parts.push(
                serde_json::to_string_pretty(structured).unwrap_or_else(|_| structured.to_string()),
            );
        } else {
            parts.push(serde_json::to_string_pretty(result).unwrap_or_else(|_| result.to_string()));
        }
    }
    let body = parts.join("\n");
    if is_error {
        format!("MCP_ERROR: {body}")
    } else {
        body
    }
}

fn truncate_json(value: &Value, max: usize) -> String {
    let text = serde_json::to_string_pretty(value).unwrap_or_else(|_| value.to_string());
    if text.chars().count() <= max {
        return text;
    }
    text.chars().take(max).collect::<String>() + "…"
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn mcp_result_text_extracts_content_and_flags_errors() {
        let ok = json!({
            "content": [{ "type": "text", "text": "line 1" }, { "type": "text", "text": "line 2" }]
        });
        assert_eq!(mcp_result_text(&ok), "line 1\nline 2");
        let failed = json!({
            "isError": true,
            "content": [{ "type": "text", "text": "failed" }]
        });
        assert!(mcp_result_text(&failed).starts_with("MCP_ERROR"));
        let raw = json!({ "foo": "bar" });
        assert!(mcp_result_text(&raw).contains("foo"));
        let structured = json!({
            "resultType": "complete",
            "content": [],
            "structuredContent": { "temperature": 22.5, "unit": "C" }
        });
        let text = mcp_result_text(&structured);
        assert!(text.contains("22.5"));
        assert!(text.contains("\"unit\": \"C\""));
        assert!(truncate_json(&raw, 100).contains("foo"));
        assert!(truncate_json(&raw, 3).ends_with('…'));
    }

    #[test]
    fn approval_options_include_persisted_scopes() {
        let scopes: Vec<_> = crate::policy::approval::standard_options()
            .into_iter()
            .filter_map(|option| option.scope)
            .collect();
        assert!(!scopes.is_empty());
    }

    #[test]
    fn manager_error_preserves_stable_mcp_codes() {
        let outcome = map_manager_error("MCP_UNKNOWN_TOOL: `mcp__x__y`".to_string());
        assert!(outcome.content.contains("MCP_UNKNOWN_TOOL:"), "{}", outcome.content);
        let fallback = map_manager_error("something else".to_string());
        assert!(fallback.content.contains("MCP_FAILED:"), "{}", fallback.content);
    }
}
