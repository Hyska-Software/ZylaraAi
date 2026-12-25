//! Agent tools: web search, page fetching, file creation, code execution and
//! skills.

use std::path::PathBuf;

use serde_json::{json, Value};
use tokio_util::sync::CancellationToken;

use crate::db::Db;
use crate::domain::{Artifact, Citation, Settings, ToolCallRecord, TurnOptions};
use crate::i18n;
use crate::providers::ToolDefinition;

pub mod artifact_library;
pub mod artifacts;
pub mod attach_file;
pub mod agents;
pub mod code;
pub mod code_exec;
pub mod composio;
pub mod create_file;
pub mod fetch_url;
pub mod genui;
pub mod mcp_admin;
pub mod memory;
pub mod pipeline;
pub mod plugins;
pub mod plugins_studio;
pub mod progress;
pub mod reactions;
pub mod registry;
pub mod skills;
pub mod tasks;
pub mod web_search;

/// Runtime hooks available to tools that mutate agent collaboration state.
/// Production wires this to Tauri events and the active-turn registry; tests
/// pass `None`.
pub trait AgentHooks: Send + Sync {
    fn task_updated(&self, task: &crate::agents::AgentTask);
    fn channel_updated(&self, channel_id: &str);
    fn cancel_conversation(&self, conversation_id: &str);
    /// Creates a persona through the production command validation. Tests and
    /// read-only harnesses keep the default failure.
    fn create_agent(
        &self,
        _input: &crate::agents::AgentInput,
    ) -> Result<crate::agents::Agent, String> {
        Err(format!(
            "AGENT_CREATE_UNAVAILABLE: {}",
            i18n::t("tools.mod.createUnavailable")
        ))
    }
    /// Emitted after a tool-created persona so the renderer refreshes the team.
    fn agent_created(&self, _agent: &crate::agents::Agent) {}
    /// Updates an existing persona through the production command validation.
    /// Tests and read-only harnesses keep the default failure.
    fn update_agent(
        &self,
        _agent_id: &str,
        _input: &crate::agents::AgentInput,
    ) -> Result<crate::agents::Agent, String> {
        Err(format!(
            "AGENT_UPDATE_UNAVAILABLE: {}",
            i18n::t("tools.mod.updateUnavailable")
        ))
    }
    /// Emitted after a tool-updated persona so the renderer refreshes the team.
    fn agent_updated(&self, _agent: &crate::agents::Agent) {}
}

/// Upper bound for the text fed back to the model from a single tool call.
pub const MAX_TOOL_RESULT_CHARS: usize = 120_000;

#[derive(Clone)]
pub struct ToolRuntime {
    pub db: std::sync::Arc<Db>,
    /// Shared browser-like client (`AppState::search_http`) used by the web
    /// tools: search engines and scraped pages reject the plain API client.
    pub http: reqwest::Client,
    pub conversation_id: String,
    pub message_id: String,
    pub options: TurnOptions,
    /// Effective settings for this turn (code interpreter paths, timeout, …).
    pub settings: Settings,
    /// Turn cancellation token: `run_code` kills the process tree on cancel.
    pub cancel: CancellationToken,
    /// Production hooks for agent task/channel events and real cancellation.
    pub agent_hooks: Option<std::sync::Arc<dyn AgentHooks>>,
    /// Resolved `<app-data>` directory (artifacts, code-runs, skills).
    pub data_dir: PathBuf,
    /// External skills repositories (Codex/Claude/OpenCode/Agent Skills) read
    /// by the `list_skills`/`read_skill` tools; empty in most unit tests.
    pub skills_roots: Vec<skills::ExternalSkillRoot>,
    /// Interactive approvals available to the turn. Chat also uses this for
    /// plugin and MCP tools (the Code profile has its own policy gate).
    pub approval: Option<std::sync::Arc<crate::policy::approval::ApprovalRegistry>>,
    /// Turn event sink used by approval cards.
    pub emit: Option<std::sync::Arc<dyn crate::harness::EventEmitter>>,
    /// MCP servers for dynamic `mcp__server__tool` tools in the Chat profile.
    /// `None` in subagents and tests that do not exercise MCP.
    pub mcp: Option<std::sync::Arc<crate::mcp::McpManager>>,
}

impl ToolRuntime {
    /// Requests consent for a plugin tool. Plugin tools always pass through an
    /// explicit approval in Chat; a missing approval channel fails closed.
    async fn approve_plugin_tool(
        &self,
        plugin_id: &str,
        tool: &crate::plugins::ToolContribution,
        call_id: &str,
    ) -> Result<(), ToolOutcome> {
        let Some(registry) = &self.approval else {
            return Err(ToolOutcome::error(
                "PLUGIN_APPROVAL_UNAVAILABLE: plugin tools require an interactive approval channel",
            ));
        };
        let risk = match tool.risk.as_str() {
            "write" => crate::domain::RiskClass::Write,
            "shell" => crate::domain::RiskClass::Shell,
            "network" => crate::domain::RiskClass::Network,
            _ => crate::domain::RiskClass::Read,
        };
        let request = crate::domain::ApprovalRequest {
            id: format!("apr-{}", uuid::Uuid::new_v4().simple()),
            conversation_id: self.conversation_id.clone(),
            tool_call_id: call_id.to_string(),
            tool: format!("plugin:{plugin_id}:{}", tool.name),
            title: format!("Plugin `{plugin_id}` · {}", tool.name),
            detail: crate::domain::ApprovalDetail::Other {
                text: format!(
                    "Plugin `{plugin_id}` wants to run `{}` (risk: {}).",
                    tool.name, tool.risk
                ),
            },
            risk,
            preview: None,
            options: vec![
                crate::domain::ApprovalOption {
                    id: "allow".into(),
                    label: i18n::t("approvals.allowOnce"),
                    scope: None,
                },
                crate::domain::ApprovalOption {
                    id: "deny".into(),
                    label: i18n::t("approvals.deny"),
                    scope: None,
                },
            ],
            created_at: crate::domain::now_ms(),
        };
        let outcome = crate::policy::approval::request_interactive(
            registry,
            self.emit.clone(),
            request,
            std::time::Duration::from_secs(self.settings.approval_timeout_secs.max(30) as u64),
            &self.cancel,
        )
        .await;
        if outcome.is_approved() {
            Ok(())
        } else {
            Err(ToolOutcome::error(format!(
                "PLUGIN_APPROVAL_{}: the plugin tool was not approved",
                outcome.decision.as_str().to_ascii_uppercase()
            )))
        }
    }
}

#[derive(Debug, Clone, Default)]
pub struct ToolOutcome {
    /// Text fed back to the model as the tool result.
    pub content: String,
    /// Short human readable summary shown on the tool card.
    pub summary: Option<String>,
    pub citations: Vec<Citation>,
    pub artifacts: Vec<Artifact>,
    /// Raster images returned by the tool (screenshots). The harness persists
    /// them under `<app-data>/tool-images` and only feeds them to vision models.
    pub images: Vec<ToolImage>,
    pub is_error: bool,
    /// Apresentação estruturada do resultado (diff, lista de tarefas, plano,
    /// job, aprovação) usada pelos cards do renderer e persistida em
    /// `ToolCallRecord.presentation`. JSON opaco versionado por `kind` — ver
    /// `docs/goals/code-harness/TOOLS.md` §1.1.
    pub presentation: Option<Value>,
}

impl ToolOutcome {
    pub fn error(message: impl Into<String>) -> Self {
        Self {
            content: format!("ERROR: {}", message.into()),
            is_error: true,
            ..Default::default()
        }
    }
}

/// Image returned by a tool. Kept in memory for the immediate next step; the
/// harness writes it to disk before persisting the tool call record.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct ToolImage {
    pub mime_type: String,
    pub data_base64: String,
    pub width: u32,
    pub height: u32,
}

/// `None` inherits every tool; `Some(list)` is the agent allowlist.
/// App tools are governed by their own capability, so callers that add them
/// after the global `composio_disabled` gate keep them outside this list.
pub fn tool_allowed(options: &TurnOptions, name: &str) -> bool {
    options
        .allowed_tools
        .as_ref()
        .map_or(true, |list| list.iter().any(|allowed| allowed == name))
}

/// App tools are governed by the Composio capability, not by the generic
/// `tools` allowlist: role templates predate the app tools and would otherwise
/// silently hide an authorized connection in Chat.
pub fn app_tool_or_allowed(options: &TurnOptions, name: &str) -> bool {
    (name.starts_with("composio__") && !options.composio_disabled)
        || tool_allowed(options, name)
}

/// Tool definitions exposed to the model for the current turn.
pub fn definitions(options: &TurnOptions) -> Vec<ToolDefinition> {
    let mut tools = Vec::new();
    if options.web_search {
        tools.push(web_search::definition());
    }
    tools.push(fetch_url::definition());
    if options.create_files {
        tools.push(create_file::definition());
    }
    if options.run_code {
        tools.push(code_exec::definition());
    }
    // Sempre disponíveis: skills não contam no orçamento de ferramentas de
    // dados e o agente precisa poder lê-las antes de gerar arquivos.
    tools.push(skills::list_definition());
    tools.push(skills::read_definition());
    // Sempre disponíveis: a biblioteca de artefatos do USUÁRIO (todas as
    // conversas) é somente leitura e resolve o caso de arquivos de turnos e
    // conversas anteriores (o histórico não carrega o conteúdo deles). Elas
    // contam no orçamento de ferramentas de dados, mas nunca são escondidas
    // pelas flags do turno.
    tools.push(artifact_library::list_definition());
    tools.push(artifact_library::read_definition());
    // GenUI validation is only offered while the user allows GenUI generation.
    if options.genui_enabled {
        tools.push(genui::definition());
    }
    // O agente pode preparar um plugin, mas nunca ativá-lo: a instalação deixa
    // o plugin desativado e o usuário concede as permissões/ativa na UI.
    // Subagentes não instalam plugins no host.
    if options.delegation_depth == 0 {
        tools.push(plugins::definition());
        if options.plugin_creator {
            tools.push(plugins_studio::definition());
        }
    }
    // MCP server administration is top-level only: subagents never configure
    // host servers or ask the user for secrets.
    if options.delegation_depth == 0 {
        tools.push(mcp_admin::definition());
    }
    if options.agent_memory {
        tools.push(memory::definition());
    }
    if options.agent_delegation {
        tools.extend(tasks::definitions());
    }
    // Composio meta-tools: always listed after the built-ins so the Chat spec
    // order and the wire catalog stay identical (`CHAT_SPECS` parity test).
    if !options.composio_disabled && composio::composio_ready() {
        tools.extend(composio::definitions(crate::domain::TurnProfile::Chat));
    }
    // Agent capabilities restrict the catalog **after** the global gates: a
    // persona can remove tools, never add ones the app disabled globally.
    tools.retain(|tool| app_tool_or_allowed(options, &tool.name));
    // Plugin tools are an overlay: they appear only for top-level turns and
    // when the agent allowlist (if any) permits them. The execution boundary in
    // the harness re-checks the same catalog.
    if options.delegation_depth == 0 {
        if let Some(manager) = crate::plugins::global_manager() {
            for definition in manager.tool_definitions(crate::domain::TurnProfile::Chat) {
                if !tools.iter().any(|tool| tool.name == definition.name)
                    && tool_allowed(options, &definition.name)
                {
                    tools.push(definition);
                }
            }
        }
    }
    apply_plugin_mode_tools(options, &mut tools);
    tools
}

/// Applies the catalog delta of the active plugin modes: `remove` hides tools,
/// `writes: "blocked"` hides mutating ones and `add` re-exposes catalog tools
/// that a turn flag disabled.
fn apply_plugin_mode_tools(options: &TurnOptions, tools: &mut Vec<ToolDefinition>) {
    if !options.plugin_mode_tools_remove.is_empty() {
        tools.retain(|tool| {
            !options
                .plugin_mode_tools_remove
                .iter()
                .any(|name| name == &tool.name)
        });
    }
    if options.plugin_mode_writes_blocked {
        tools.retain(|tool| !crate::tools::registry::spec_is_mutating(&tool.name));
        if let Some(manager) = crate::plugins::global_manager() {
            tools.retain(|tool| {
                manager
                    .tool_risk(&tool.name)
                    .map_or(true, |risk| risk != "write" && risk != "shell")
            });
        }
    }
    if !options.plugin_mode_tools_add.is_empty() {
        for candidate in crate::tools::registry::definitions_for(crate::domain::TurnProfile::Chat) {
            if options
                .plugin_mode_tools_add
                .iter()
                .any(|name| name == &candidate.name)
                && !tools.iter().any(|tool| tool.name == candidate.name)
                && tool_allowed(options, &candidate.name)
                // A mode can re-expose a catalog tool, but never against the
                // global settings or another mode's explicit removal.
                && mode_tool_flag_enabled(options, &candidate.name)
                && !options
                    .plugin_mode_tools_remove
                    .iter()
                    .any(|name| name == &candidate.name)
                && !(candidate.name.starts_with("composio__") && options.composio_disabled)
                && !(options.plugin_mode_writes_blocked
                    && crate::tools::registry::spec_is_mutating(&candidate.name))
            {
                tools.push(candidate);
            }
        }
    }
}

/// Global settings that gate a catalog tool. `tools.add` from a plugin mode must
/// respect them, otherwise the tool reappears in the prompt and every call is
/// rejected at execution time.
pub fn mode_tool_flag_enabled(options: &TurnOptions, name: &str) -> bool {
    mode_spec_allowed(
        name,
        options.web_search,
        options.create_files,
        options.run_code,
        options.genui_enabled,
    )
}

/// Pure form of [`mode_tool_flag_enabled`] shared with the Code catalog, which
/// keeps the same global gates in `Settings` instead of `TurnOptions`.
pub fn mode_spec_allowed(
    name: &str,
    web_search: bool,
    create_files: bool,
    run_code: bool,
    genui_enabled: bool,
) -> bool {
    match name {
        "web_search" => web_search,
        "run_code" => run_code,
        "create_file" | "write_file" | "edit_file" => create_files,
        "validate_ui" => genui_enabled,
        _ => true,
    }
}

/// Whether a *plugin* tool survives the active plugin modes.
///
/// The Chat catalog goes through `apply_plugin_mode_tools`; the Code catalog
/// appends plugin tools after the static ones, so it calls this helper to get
/// the same `tools.remove` / `writes: "blocked"` behaviour.
pub fn plugin_tool_allowed_by_modes(
    options: &TurnOptions,
    name: &str,
    risk: Option<&str>,
) -> bool {
    plugin_tool_allowed_by_mode_deltas(
        &options.plugin_mode_tools_remove,
        options.plugin_mode_writes_blocked,
        name,
        risk,
    )
}

/// Shared delta check for callers that carry `mode_tools_remove` and
/// `mode_writes_blocked` directly (the Code turn context).
pub fn plugin_tool_allowed_by_mode_deltas(
    tools_remove: &[String],
    writes_blocked: bool,
    name: &str,
    risk: Option<&str>,
) -> bool {
    if tools_remove.iter().any(|removed| removed == name) {
        return false;
    }
    if writes_blocked && risk.is_some_and(|risk| risk == "write" || risk == "shell") {
        return false;
    }
    true
}

/// Stable error code when the active plugin modes forbid executing `name`.
///
/// This is the execution boundary matching `apply_plugin_mode_tools`: a tool
/// hidden by a mode can never execute even if the model hallucinates the call.
/// `plugin_risk` is the plugin tool's `risk` when the name belongs to a plugin.
pub fn plugin_mode_blocks_call(
    options: &TurnOptions,
    name: &str,
    plugin_risk: Option<&str>,
) -> Option<&'static str> {
    if options
        .plugin_mode_tools_remove
        .iter()
        .any(|removed| removed == name)
    {
        return Some("PLUGIN_MODE_TOOL_BLOCKED");
    }
    if options.plugin_mode_writes_blocked {
        let plugin_mutating = plugin_risk.is_some_and(|risk| risk == "write" || risk == "shell");
        if crate::tools::registry::spec_is_mutating(name) || plugin_mutating {
            return Some("PLUGIN_MODE_WRITES_BLOCKED");
        }
    }
    None
}

/// Whether a plugin tool is exposed in the Chat profile. The Chat executor is
/// the Chat boundary, so code-only plugin tools are rejected even if called by
/// name (the catalog also filters them through `manager.tool_definitions`).
pub fn plugin_tool_allowed_in_chat(tool: &crate::plugins::ToolContribution) -> bool {
    tool.profiles.iter().any(|profile| profile == "chat")
}

/// Chat-profile MCP execution: validates the server allowlist and active plugin
/// modes, parsing arguments exactly like the static tools. Approval is owned by
/// the shared runner in `mcp::exec` (Chat always requires it unless a persisted
/// rule allows the call).
async fn execute_mcp_tool(rt: &ToolRuntime, call: &ToolCallRecord) -> ToolOutcome {
    if rt.mcp.is_none() {
        return ToolOutcome::error(i18n::t("tools.exec.mcp.unavailable"));
    }
    let Some((server_wire, _)) = crate::mcp::parse_wire_name(&call.name) else {
        return ToolOutcome::error(i18n::t_args(
            "tools.exec.mcp.invalidName",
            &[("wire", &call.name)],
        ));
    };
    if let Some(allowed) = rt.options.allowed_mcp_servers.as_deref() {
        let permitted = allowed
            .iter()
            .any(|name| crate::mcp::sanitize_name(name) == server_wire);
        if !permitted {
            return ToolOutcome::error(i18n::t_args(
                "tools.mod.notAuthorized",
                &[("tool", &call.name)],
            ));
        }
    }
    if rt.options.plugin_mode_writes_blocked {
        return ToolOutcome::error(format!(
            "PLUGIN_MODE_WRITES_BLOCKED: tool `{}` is blocked by active plugin modes",
            call.name
        ));
    }
    if rt
        .options
        .plugin_mode_tools_remove
        .iter()
        .any(|name| name == &call.name)
    {
        return ToolOutcome::error(format!(
            "PLUGIN_MODE_TOOL_REMOVED: tool `{}` is blocked by active plugin modes",
            call.name
        ));
    }
    let arguments = match parse_arguments(&call.arguments) {
        Ok(arguments) => arguments,
        Err(error) => return ToolOutcome::error(error),
    };
    let mut call_ctx = crate::mcp::exec::McpCallContext::from_runtime(rt, true);
    call_ctx.tool_call_id = call.id.clone();
    let outcome = crate::mcp::exec::run_mcp(&call_ctx, &call.name, arguments).await;
    truncate_outcome(outcome)
}

/// Execute a tool call. Must never panic: failures are returned as `ToolOutcome::error`.
pub async fn execute(rt: &ToolRuntime, call: &ToolCallRecord) -> ToolOutcome {
    if call.name.starts_with("mcp__") {
        return execute_mcp_tool(rt, call).await;
    }
    if !app_tool_or_allowed(&rt.options, &call.name) {
        return ToolOutcome::error(i18n::t_args(
            "tools.mod.notAuthorized",
            &[("tool", &call.name)],
        ));
    }
    // Active plugin modes are an execution boundary, not only a prompt hint:
    // a tool removed by a mode or mutating tool under `writes: "blocked"` never
    // dispatches, even if the model hallucinates the call.
    let manager = crate::plugins::global_manager();
    let plugin_owner = manager
        .as_ref()
        .and_then(|manager| manager.tool_owner(&call.name));
    let plugin_risk = plugin_owner
        .as_ref()
        .map(|(_, tool)| tool.risk.as_str());
    if let Some(code) = plugin_mode_blocks_call(&rt.options, &call.name, plugin_risk) {
        return ToolOutcome::error(format!(
            "{code}: a ferramenta `{}` está bloqueada pelos modos de plugin ativos",
            call.name
        ));
    }
    let arguments = match parse_arguments(&call.arguments) {
        Ok(arguments) => arguments,
        Err(error) => return ToolOutcome::error(error),
    };

    if let (Some(manager), Some((plugin_id, tool))) = (manager, plugin_owner) {
        if !plugin_tool_allowed_in_chat(&tool) {
            return ToolOutcome::error(format!(
                "PLUGIN_TOOL_PROFILE: a ferramenta `{}` do plugin `{plugin_id}` não está habilitada no perfil Chat",
                call.name
            ));
        }
        if let Err(denied) = rt
            .approve_plugin_tool(&plugin_id, &tool, &call.id)
            .await
        {
            let _ = manager.db().plugin_audit(
                &plugin_id,
                &format!("approval:{}", tool.name),
                None,
                "denied",
            );
            return denied;
        }
        let _ = manager.db().plugin_audit(
            &plugin_id,
            &format!("approval:{}", tool.name),
            None,
            "allowed",
        );
        return manager
            .execute_tool(
                &plugin_id,
                &tool,
                arguments,
                &rt.conversation_id,
                &rt.message_id,
                &rt.cancel,
            )
            .await;
    }

    let outcome = match call.name.as_str() {
        "web_search" if !rt.options.web_search => {
            ToolOutcome::error(i18n::t("tools.mod.webSearchDisabled"))
        }
        "web_search" => web_search::run(rt, &arguments).await,
        "fetch_url" => fetch_url::run(rt, &arguments).await,
        "create_file" if !rt.options.create_files => {
            ToolOutcome::error(i18n::t("tools.mod.createFilesDisabled"))
        }
        "create_file" => create_file::run(rt, &arguments).await,
        "run_code" if !rt.options.run_code => {
            ToolOutcome::error(i18n::t("tools.mod.runCodeDisabled"))
        }
        "run_code" => code_exec::run(rt, &arguments).await,
        // Skills: sempre disponíveis, independentes das flags do turno.
        "list_skills" => skills::run_list(rt),
        "read_skill" => skills::run_read(rt, &arguments),
        // Biblioteca de artefatos do usuário (todas as conversas), somente
        // leitura; não depende das flags do turno.
        "list_artifacts" => artifact_library::run_list(rt, &arguments).await,
        "read_artifact" => artifact_library::run_read(rt, &arguments).await,
        // Validação local do bloco `ui`; não depende de flags do turno.
        "validate_ui" if !rt.options.genui_enabled => ToolOutcome::error(
            "TOOL_NOT_ENABLED: validate_ui is disabled in this conversation",
        ),
        "validate_ui" => genui::run(
            &arguments,
            if rt.options.agent_id.is_some() {
                genui::GenUiSurface::AgentBubble
            } else {
                genui::GenUiSurface::Chat
            },
        ),
        // Preparar um plugin (desativado) para o usuário ativar depois.
        "install_plugin" => plugins::run_chat(rt, &arguments).await,
        "mcp_manage" => mcp_admin::run_chat(rt, &call.id, &arguments).await,
        // Plugin Studio is only callable in Plugin Creator mode.
        "plugin_studio" if !rt.options.plugin_creator => ToolOutcome::error(
            "TOOL_UNAVAILABLE: plugin_studio requires Plugin Creator mode",
        ),
        "plugin_studio" => plugins_studio::run_chat(rt, &arguments).await,
        // Durable agent memory (only for agent turns with memory enabled).
        "memory" => memory::run(rt, &arguments),
        name if agents::is_agent_tool(name) => {
            if name == "agent_message" && rt.options.inbox_delivery {
                return ToolOutcome::error("An inbox delivery cannot start another conversation");
            }
            let Some(agent_id) = rt.options.agent_id.as_deref() else {
                return ToolOutcome::error(i18n::t("tools.mod.agentToolsRequireAgent"));
            };
            // Chat-profile agent turns have no ToolCtx, so the shared policy
            // check cannot run here. At minimum, plan mode must block persona
            // edits in both dispatch paths.
            if name == "update_agent"
                && crate::harness::code::session::plan_mode_active(&rt.db, &rt.conversation_id)
                    .unwrap_or(true)
            {
                return ToolOutcome::error(format!(
                    "AGENT_PLAN_MODE: {}",
                    i18n::t("tools.agents.planModeDenied")
                ));
            }
            agents::run_with_context(&rt.db, agent_id, name, &arguments, &rt.settings, rt.agent_hooks.as_deref(),
                rt.options.channel_run_id.as_deref().map(|id| (id, rt.conversation_id.as_str())))
        }
        "task_wait" => {
            let Some(agent_id) = rt.options.agent_id.as_deref() else {
                return ToolOutcome::error(i18n::t("tools.mod.taskToolsRequireAgent"));
            };
            tasks::wait_for_task(
                &rt.db,
                agent_id,
                &rt.conversation_id,
                &arguments,
                &rt.cancel,
            )
            .await
        }
        name if tasks::is_delegation_tool(name) => {
            let Some(agent_id) = rt.options.agent_id.as_deref() else {
                return ToolOutcome::error(i18n::t("tools.mod.delegationRequiresAgent"));
            };
            tasks::run_with_channel_run(
                &rt.db,
                agent_id,
                &rt.conversation_id,
                name,
                &arguments,
                rt.options.channel_run_id.as_deref(),
                rt.agent_hooks.as_deref(),
            )
        }
        name if composio::NAMES.contains(&name) => {
            composio::run_chat(rt, &call.id, name, &arguments).await
        }
        other => ToolOutcome::error(i18n::t_args(
            "tools.mod.unknownTool",
            &[("tool", other)],
        )),
    };
    truncate_outcome(outcome)
}

fn parse_arguments(raw: &str) -> Result<Value, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Ok(json!({}));
    }
    match serde_json::from_str::<Value>(trimmed) {
        Ok(Value::Null) => Ok(json!({})),
        Ok(Value::Object(map)) => Ok(Value::Object(map)),
        Ok(_) => Err(i18n::t("tools.mod.argumentsNotObject")),
        Err(error) => Err(i18n::t_args(
            "tools.mod.argumentsInvalid",
            &[("error", &error.to_string())],
        )),
    }
}

fn truncate_outcome(mut outcome: ToolOutcome) -> ToolOutcome {
    if outcome.content.chars().count() > MAX_TOOL_RESULT_CHARS {
        outcome.content = truncate_chars(&outcome.content, MAX_TOOL_RESULT_CHARS);
        outcome
            .content
            .push_str(&format!("\n\n{}", i18n::t("tools.mod.truncated")));
    }
    outcome
}

/* ------------------------------------------------------------------ */
/* Shared helpers                                                      */
/* ------------------------------------------------------------------ */

pub(crate) fn json_str(value: &Value, key: &str) -> Option<String> {
    value.get(key).and_then(|v| v.as_str()).map(|s| s.to_string())
}

pub(crate) fn json_u32(value: &Value, key: &str) -> Option<u32> {
    value
        .get(key)
        .and_then(|v| v.as_u64())
        .and_then(|v| u32::try_from(v).ok())
}

pub(crate) fn truncate_chars(text: &str, max: usize) -> String {
    if text.chars().count() <= max {
        return text.to_string();
    }
    text.chars().take(max).collect()
}

/// Collapse runs of whitespace into single spaces and trim the result.
pub(crate) fn clean_inline(text: &str) -> String {
    let mut output = String::with_capacity(text.len());
    for word in text.split_whitespace() {
        if !output.is_empty() {
            output.push(' ');
        }
        output.push_str(word);
    }
    output
}

/// Normalize extracted article text: single spaces inside lines, at most one
/// blank line between blocks.
pub(crate) fn normalize_blocks(text: &str) -> String {
    let mut output = String::with_capacity(text.len());
    let mut blank_lines = 0usize;
    for line in text.lines() {
        let cleaned = clean_inline(line);
        if cleaned.is_empty() {
            blank_lines += 1;
            if blank_lines <= 1 && !output.is_empty() {
                output.push('\n');
            }
        } else {
            blank_lines = 0;
            output.push_str(&cleaned);
            output.push('\n');
        }
    }
    output.trim().to_string()
}

pub(crate) fn host_of(url: &str) -> Option<String> {
    let parsed = url::Url::parse(url).ok()?;
    let host = parsed.host_str()?;
    Some(host.trim_start_matches("www.").to_string())
}

/// Stable, unique citation id derived from the source URL.
pub(crate) fn citation_id(url: &str) -> String {
    use std::collections::hash_map::DefaultHasher;
    use std::hash::{Hash, Hasher};

    let mut hasher = DefaultHasher::new();
    url.hash(&mut hasher);
    format!("src-{:016x}", hasher.finish())
}

pub(crate) fn selector(query: &str) -> Option<scraper::Selector> {
    scraper::Selector::parse(query).ok()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::TurnOptions;

    #[test]
    fn app_tools_bypass_the_generic_allowlist_but_respect_the_global_gate() {
        let mut options = TurnOptions::default();
        options.allowed_tools = Some(Vec::new());
        assert!(app_tool_or_allowed(&options, "composio__search"));
        assert!(!app_tool_or_allowed(&options, "web_search"));

        options.composio_disabled = true;
        assert!(!app_tool_or_allowed(&options, "composio__search"));
    }

    #[test]
    fn definitions_respect_turn_options() {
        let composio_names: Vec<String> = if crate::tools::composio::composio_ready() {
            [
                "composio__search",
                "composio__schemas",
                "composio__multi_execute",
                "composio__connections",
                "composio__wait",
            ]
            .iter()
            .map(|name| (*name).to_string())
            .collect()
        } else {
            Vec::new()
        };
        let mut options = TurnOptions::default();
        options.web_search = true;
        options.create_files = true;
        options.run_code = true;
        let names: Vec<String> = definitions(&options).into_iter().map(|tool| tool.name).collect();
        let mut expected: Vec<String> = [
            "web_search",
            "fetch_url",
            "create_file",
            "run_code",
            "list_skills",
            "read_skill",
            "list_artifacts",
            "read_artifact",
            "validate_ui",
            "install_plugin",
            "mcp_manage",
        ]
        .iter()
        .map(|name| (*name).to_string())
        .collect();
        expected.extend(composio_names.iter().cloned());
        assert_eq!(names, expected);

        options.web_search = false;
        options.create_files = false;
        options.run_code = false;
        let names: Vec<String> = definitions(&options).into_iter().map(|tool| tool.name).collect();
        // `list_skills`, `read_skill`, `list_artifacts`, `read_artifact`,
        // `validate_ui` e `install_plugin` são sempre expostas; apenas as duas
        // primeiras e a validação de UI não entram no orçamento de ferramentas
        // de dados.
        let mut expected: Vec<String> = [
            "fetch_url",
            "list_skills",
            "read_skill",
            "list_artifacts",
            "read_artifact",
            "validate_ui",
            "install_plugin",
            "mcp_manage",
        ]
        .iter()
        .map(|name| (*name).to_string())
        .collect();
        expected.extend(composio_names);
        assert_eq!(names, expected);
    }

    #[test]
    fn definitions_hide_validate_ui_when_genui_is_disabled() {
        let options = TurnOptions {
            genui_enabled: false,
            ..TurnOptions::default()
        };
        let names: Vec<String> = definitions(&options).into_iter().map(|tool| tool.name).collect();
        assert!(!names.iter().any(|name| name == "validate_ui"), "{names:?}");
        assert!(names.iter().any(|name| name == "fetch_url"), "{names:?}");
    }

    #[test]
    fn agent_allowlist_filters_the_catalog_and_blocks_hallucinated_calls() {
        let mut options = TurnOptions::default();
        options.allowed_tools = Some(vec!["web_search".to_string()]);
        let names: Vec<String> = definitions(&options).into_iter().map(|tool| tool.name).collect();
        assert_eq!(names, vec!["web_search"]);

        options.allowed_tools = Some(Vec::new());
        assert!(definitions(&options).is_empty());

        options.allowed_tools = None;
        options.agent_memory = true;
        assert!(definitions(&options)
            .iter()
            .any(|tool| tool.name == "memory"));
    }

    #[test]
    fn plugin_studio_is_only_visible_in_plugin_creator_mode() {
        let normal = TurnOptions::default();
        assert!(!definitions(&normal)
            .iter()
            .any(|tool| tool.name == "plugin_studio"));

        let creator = TurnOptions {
            plugin_creator: true,
            ..Default::default()
        };
        let names: Vec<String> = definitions(&creator)
            .into_iter()
            .map(|tool| tool.name)
            .collect();
        assert_eq!(
            names.iter().filter(|name| name.as_str() == "plugin_studio").count(),
            1
        );

        let subagent = TurnOptions {
            plugin_creator: true,
            delegation_depth: 1,
            ..Default::default()
        };
        assert!(!definitions(&subagent)
            .iter()
            .any(|tool| tool.name == "plugin_studio"));
    }

    #[test]
    fn subagents_do_not_receive_the_plugin_install_tool() {
        let options = TurnOptions {
            delegation_depth: 1,
            ..Default::default()
        };
        let names: Vec<String> = definitions(&options).into_iter().map(|tool| tool.name).collect();
        assert!(!names.iter().any(|name| name == "install_plugin"));
    }

    #[tokio::test]
    async fn artifact_library_tools_are_dispatched_without_turn_flags() {
        // As duas tools são somente leitura: nenhuma flag do turno as desativa.
        let mut options = TurnOptions::default();
        options.web_search = false;
        options.create_files = false;
        options.run_code = false;
        let names: Vec<String> = definitions(&options).into_iter().map(|tool| tool.name).collect();
        for name in ["list_artifacts", "read_artifact"] {
            assert!(names.contains(&name.to_string()), "tool `{name}` ausente");
        }

        let runtime = ToolRuntime {
            db: std::sync::Arc::new(Db::open_in_memory().expect("banco em memória")),
            http: reqwest::Client::new(),
            conversation_id: "conv-1".to_string(),
            message_id: "msg-1".to_string(),
            options,
            settings: Settings::default(),
            cancel: tokio_util::sync::CancellationToken::new(),
            agent_hooks: None,
            data_dir: std::env::temp_dir().join(format!(
                "zylara-tools-dispatch-{}",
                uuid::Uuid::new_v4()
            )),
            skills_roots: Vec::new(),
            approval: None,
            emit: None,
            mcp: None,
        };
        let mut list_call = ToolCallRecord::running("call-1", "list_artifacts");
        list_call.arguments = "{}".to_string();
        let list = execute(&runtime, &list_call).await;
        assert!(!list.is_error, "erro inesperado: {}", list.content);
        assert_eq!(list.summary.as_deref(), Some("nenhum artefato"));

        let mut read_call = ToolCallRecord::running("call-2", "read_artifact");
        read_call.arguments = "{}".to_string();
        let read = execute(&runtime, &read_call).await;
        assert!(read.is_error, "sem id/nome deve ser erro orientativo");
        assert!(read.content.contains("`id`"));
    }

    #[tokio::test]
    async fn chat_agent_update_is_blocked_in_plan_mode() {
        let db = std::sync::Arc::new(Db::open_in_memory().expect("db"));
        let conversation = db
            .create_conversation("Agente", "opencode-go", "deepseek-v4.1-flash")
            .expect("conversation");
        crate::harness::code::session::set_plan_mode(&db, &conversation.id, true)
            .expect("plan mode");
        let runtime = ToolRuntime {
            db,
            http: reqwest::Client::new(),
            conversation_id: conversation.id,
            message_id: "msg-1".to_string(),
            options: TurnOptions {
                agent_id: Some("agent-1".to_string()),
                ..Default::default()
            },
            settings: Settings::default(),
            cancel: tokio_util::sync::CancellationToken::new(),
            agent_hooks: None,
            data_dir: std::env::temp_dir(),
            skills_roots: Vec::new(),
            approval: None,
            emit: None,
            mcp: None,
        };
        let mut call = ToolCallRecord::running("call-1", "update_agent");
        call.arguments = serde_json::json!({
            "agentId": "agent-2",
            "patch": { "name": "Novo nome" }
        })
        .to_string();
        let outcome = execute(&runtime, &call).await;
        assert!(outcome.is_error, "plan mode must block persona edits");
        assert!(
            outcome.content.contains("AGENT_PLAN_MODE"),
            "{}",
            outcome.content
        );
    }

    #[test]
    fn parses_tool_arguments() {
        assert!(parse_arguments("").unwrap().is_object());
        assert!(parse_arguments("{\"query\":\"rust\"}").unwrap().is_object());
        assert!(parse_arguments("[1,2]").is_err());
        assert!(parse_arguments("{oops").is_err());
    }

    #[test]
    fn cleans_and_truncates_text() {
        assert_eq!(clean_inline("  olá   mundo \n"), "olá mundo");
        assert_eq!(truncate_chars("abcdef", 3), "abc");
        assert_eq!(host_of("https://www.example.com/a/b"), Some("example.com".to_string()));
    }

    struct AutoApprovalEmitter {
        registry: std::sync::Arc<crate::policy::approval::ApprovalRegistry>,
        approve: bool,
    }

    impl crate::harness::EventEmitter for AutoApprovalEmitter {
        fn emit(&self, event: crate::events::TurnEvent) {
            if let crate::events::TurnEvent::ApprovalRequested { approval } = event {
                let outcome = if self.approve {
                    crate::policy::approval::ApprovalOutcome::approved(None)
                } else {
                    crate::policy::approval::ApprovalOutcome::denied(None)
                };
                self.registry.resolve(&approval.id, outcome);
            }
        }
    }

    async fn approval_runtime(
        approve: bool,
    ) -> (ToolRuntime, std::sync::Arc<crate::policy::approval::ApprovalRegistry>) {
        let registry = std::sync::Arc::new(crate::policy::approval::ApprovalRegistry::new());
        let runtime = ToolRuntime {
            db: std::sync::Arc::new(Db::open_in_memory().expect("db")),
            http: reqwest::Client::new(),
            conversation_id: "conv-1".to_string(),
            message_id: "msg-1".to_string(),
            options: TurnOptions::default(),
            settings: Settings::default(),
            cancel: CancellationToken::new(),
            agent_hooks: None,
            data_dir: std::env::temp_dir(),
            skills_roots: Vec::new(),
            approval: Some(registry.clone()),
            emit: Some(std::sync::Arc::new(AutoApprovalEmitter {
                registry: registry.clone(),
                approve,
            })),
            mcp: None,
        };
        (runtime, registry)
    }

    fn approval_tool() -> crate::plugins::ToolContribution {
        serde_json::from_value(json!({
            "name": "lookup",
            "description": "Look up a record.",
            "parameters": { "type": "object", "properties": {} },
            "risk": "write",
            "profiles": ["chat", "code"]
        }))
        .expect("tool contribution")
    }

    #[tokio::test]
    async fn plugin_tools_require_an_approved_interactive_request() {
        let (runtime, _) = approval_runtime(true).await;
        assert!(runtime
            .approve_plugin_tool("com.acme.demo", &approval_tool(), "call-1")
            .await
            .is_ok());

        let (runtime, _) = approval_runtime(false).await;
        let denied = runtime
            .approve_plugin_tool("com.acme.demo", &approval_tool(), "call-2")
            .await
            .expect_err("denied");
        assert!(denied.is_error);
        assert!(denied.content.contains("PLUGIN_APPROVAL_DENIED"));

        let mut runtime = runtime;
        runtime.approval = None;
        let unavailable = runtime
            .approve_plugin_tool("com.acme.demo", &approval_tool(), "call-3")
            .await
            .expect_err("no approval channel");
        assert!(unavailable.content.contains("PLUGIN_APPROVAL_UNAVAILABLE"));
    }

    fn mode_test_runtime(options: TurnOptions) -> ToolRuntime {
        ToolRuntime {
            db: std::sync::Arc::new(Db::open_in_memory().expect("db")),
            http: reqwest::Client::new(),
            conversation_id: "conv-1".to_string(),
            message_id: "msg-1".to_string(),
            options,
            settings: Settings::default(),
            cancel: CancellationToken::new(),
            agent_hooks: None,
            data_dir: std::env::temp_dir().join("zylara-tools-mode-test"),
            skills_roots: Vec::new(),
            approval: None,
            emit: None,
            mcp: None,
        }
    }

    #[tokio::test]
    async fn plugin_mode_remove_blocks_tool_execution() {
        let runtime = mode_test_runtime(TurnOptions {
            plugin_mode_tools_remove: vec!["install_plugin".to_string()],
            ..TurnOptions::default()
        });
        let mut call = ToolCallRecord::running("call-install", "install_plugin");
        call.arguments = json!({ "source": "https://example.test/plugin.zplugin" }).to_string();
        let outcome = execute(&runtime, &call).await;
        assert!(outcome.is_error, "{}", outcome.content);
        assert!(
            outcome.content.contains("PLUGIN_MODE_TOOL_BLOCKED"),
            "{}",
            outcome.content
        );
    }

    #[tokio::test]
    async fn plugin_mode_writes_blocked_blocks_mutating_builtin_execution() {
        let runtime = mode_test_runtime(TurnOptions {
            plugin_mode_writes_blocked: true,
            ..TurnOptions::default()
        });
        for name in ["install_plugin", "run_code", "create_file"] {
            let mut call = ToolCallRecord::running(format!("call-{name}"), name);
            call.arguments = "{}".to_string();
            let outcome = execute(&runtime, &call).await;
            assert!(outcome.is_error, "{name}: {}", outcome.content);
            assert!(
                outcome.content.contains("PLUGIN_MODE_WRITES_BLOCKED"),
                "{name}: {}",
                outcome.content
            );
        }
        // Read-only tools remain executable under `writes: "blocked"`.
        let call = ToolCallRecord::running("call-skills", "list_skills");
        let outcome = execute(&runtime, &call).await;
        assert!(
            !outcome.content.contains("PLUGIN_MODE_WRITES_BLOCKED"),
            "{}",
            outcome.content
        );
    }

    #[test]
    fn plugin_mode_blocks_plugin_tools_by_risk() {
        let mut options = TurnOptions {
            plugin_mode_writes_blocked: true,
            ..TurnOptions::default()
        };
        assert_eq!(
            plugin_mode_blocks_call(&options, "plugin__com_acme__write", Some("write")),
            Some("PLUGIN_MODE_WRITES_BLOCKED")
        );
        assert_eq!(
            plugin_mode_blocks_call(&options, "plugin__com_acme__shell", Some("shell")),
            Some("PLUGIN_MODE_WRITES_BLOCKED")
        );
        assert_eq!(
            plugin_mode_blocks_call(&options, "plugin__com_acme__read", Some("read")),
            None
        );
        options.plugin_mode_tools_remove = vec!["plugin__com_acme__read".to_string()];
        assert_eq!(
            plugin_mode_blocks_call(&options, "plugin__com_acme__read", Some("read")),
            Some("PLUGIN_MODE_TOOL_BLOCKED")
        );
    }

    #[test]
    fn mode_tool_flag_enabled_respects_genui_and_global_flags() {
        let mut options = TurnOptions::default();
        assert!(mode_tool_flag_enabled(&options, "validate_ui"));
        options.genui_enabled = false;
        assert!(!mode_tool_flag_enabled(&options, "validate_ui"));
        assert!(!definitions(&options)
            .iter()
            .any(|tool| tool.name == "validate_ui"));

        options.web_search = false;
        options.run_code = false;
        options.create_files = false;
        for name in ["web_search", "run_code", "create_file"] {
            assert!(
                !mode_tool_flag_enabled(&options, name),
                "{name} deveria respeitar a flag"
            );
        }
        // Mode `tools.add` cannot re-expose a tool the settings disabled.
        options.plugin_mode_tools_add = vec![
            "web_search".to_string(),
            "run_code".to_string(),
            "create_file".to_string(),
            "validate_ui".to_string(),
        ];
        let names: Vec<String> = definitions(&options)
            .into_iter()
            .map(|tool| tool.name)
            .collect();
        assert!(!names
            .iter()
            .any(|name| ["web_search", "run_code", "create_file", "validate_ui"].contains(&name.as_str())));
    }

    #[test]
    fn mode_tools_add_respects_removals_and_composio_gate() {
        let mut options = TurnOptions::default();
        options.plugin_mode_tools_add = vec!["web_search".to_string()];
        options.plugin_mode_tools_remove = vec!["web_search".to_string()];
        assert!(!definitions(&options)
            .iter()
            .any(|tool| tool.name == "web_search"));

        options.plugin_mode_tools_remove.clear();
        assert!(definitions(&options)
            .iter()
            .any(|tool| tool.name == "web_search"));

        options.composio_disabled = true;
        options.plugin_mode_tools_add = vec!["composio__search".to_string()];
        assert!(!definitions(&options)
            .iter()
            .any(|tool| tool.name == "composio__search"));
    }

    #[tokio::test]
    async fn chat_mcp_respects_allowlist_modes_and_requires_approval() {
        let mut call = ToolCallRecord::running("call-mcp", "mcp__fs__read");
        call.arguments = "{}".to_string();

        let mut allowed = mode_test_runtime(TurnOptions {
            allowed_mcp_servers: Some(vec!["fs".to_string()]),
            ..TurnOptions::default()
        });
        allowed.mcp = Some(std::sync::Arc::new(crate::mcp::McpManager::empty()));
        let outcome = execute(&allowed, &call).await;
        assert!(outcome.is_error);
        assert!(
            outcome.content.contains("APPROVAL_UNAVAILABLE"),
            "{}",
            outcome.content
        );

        let mut denied = mode_test_runtime(TurnOptions {
            allowed_mcp_servers: Some(vec!["other".to_string()]),
            ..TurnOptions::default()
        });
        denied.mcp = Some(std::sync::Arc::new(crate::mcp::McpManager::empty()));
        let outcome = execute(&denied, &call).await;
        assert!(outcome.is_error);
        assert!(outcome.content.contains("mcp__fs__read"), "{}", outcome.content);

        let mut blocked = mode_test_runtime(TurnOptions {
            plugin_mode_writes_blocked: true,
            ..TurnOptions::default()
        });
        blocked.mcp = Some(std::sync::Arc::new(crate::mcp::McpManager::empty()));
        let outcome = execute(&blocked, &call).await;
        assert!(outcome.is_error);
        assert!(
            outcome.content.contains("PLUGIN_MODE_WRITES_BLOCKED"),
            "{}",
            outcome.content
        );
    }

    #[test]
    fn plugin_tool_profile_filter_targets_chat() {
        let chat: crate::plugins::ToolContribution = serde_json::from_value(json!({
            "name": "lookup",
            "description": "Look up a record.",
            "parameters": { "type": "object", "properties": {} },
            "profiles": ["chat", "code"]
        }))
        .expect("chat tool");
        assert!(plugin_tool_allowed_in_chat(&chat));
        let code_only: crate::plugins::ToolContribution = serde_json::from_value(json!({
            "name": "code_lookup",
            "description": "Code only.",
            "parameters": { "type": "object", "properties": {} },
            "profiles": ["code"]
        }))
        .expect("code tool");
        assert!(!plugin_tool_allowed_in_chat(&code_only));
    }
}
