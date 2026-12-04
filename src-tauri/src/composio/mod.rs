//! Composio apps foundation (F1): REST v3.1 client, local identity, BYOK key,
//! session persistence and Tauri commands. Tool registration is F2.

pub mod client;
pub mod connections;
pub mod model;
pub mod sessions;
pub mod transport;

use std::collections::{BTreeMap, HashMap};
use std::path::{Path, PathBuf};
use std::sync::{Arc, OnceLock, Weak};

use anyhow::{bail, Result};
use parking_lot::RwLock;
use serde_json::Value;

use crate::db::Db;
use crate::domain::{
    ComposioConnectionList, ComposioExecuteResult, ComposioStatus, ComposioToolkitSummary,
};

use self::client::ComposioClient;
use self::sessions::ComposioSessionStore;
use self::transport::{HttpTransport, SharedTransport};

/// Tools reach the manager through a weak global, like `plugins::global_manager`.
/// `AppState` owns the strong reference, so dropping it makes tools fail closed.
static GLOBAL_MANAGER: OnceLock<RwLock<Weak<ComposioManager>>> = OnceLock::new();

pub fn set_global_manager(manager: &Arc<ComposioManager>) {
    let slot = GLOBAL_MANAGER.get_or_init(|| RwLock::new(Weak::new()));
    *slot.write() = Arc::downgrade(manager);
}

pub fn global_manager() -> Option<Arc<ComposioManager>> {
    GLOBAL_MANAGER
        .get()
        .and_then(|slot| slot.read().upgrade())
}

/// Preflight used by unattended runners. Composio is inherited by default:
/// an explicit opt-out is a no-op, and without a project key the feature is
/// globally unavailable (so the agent is not blocked). With a key, the
/// persona's explicit toolkit list and account pins are validated.
pub async fn preflight_agent(
    db: &Db,
    manager: &ComposioManager,
    agent_id: Option<&str>,
) -> Result<()> {
    let Some(agent_id) = agent_id else {
        return Ok(());
    };
    let Some(agent) = db.get_agent(agent_id)? else {
        return Ok(());
    };
    let capability = agent.capabilities.composio.as_ref();
    if capability.is_some_and(|capability| !capability.enabled) {
        return Ok(());
    }
    let configured = manager
        .status()
        .map(|status| status.state == "configured")
        .unwrap_or(false);
    if !configured {
        return Ok(());
    }
    let required = capability
        .and_then(|capability| capability.toolkits.clone())
        .unwrap_or_default();
    let pinned = capability
        .map(|capability| capability.connections.clone())
        .unwrap_or_default();
    manager.preflight(&required, &pinned).await
}

/// Extra guard on top of the user's Composio quota: 50 calls per 5-minute
/// window per conversation. In-memory only; it restarts with the app.
pub const COMPOSIO_CALL_WINDOW_MS: i64 = 300_000;
pub const MAX_CALLS_PER_WINDOW: u32 = 50;
pub const MAX_CALLS_PER_TURN: u32 = 20;

pub struct ComposioManager {
    db: Arc<Db>,
    data_dir: PathBuf,
    transport: SharedTransport,
    sessions: ComposioSessionStore,
    call_counts: parking_lot::Mutex<HashMap<String, (i64, u32)>>,
    turn_counts: parking_lot::Mutex<HashMap<(String, String), u32>>,
}

impl ComposioManager {
    pub fn new(db: Arc<Db>, data_dir: &Path, http: reqwest::Client) -> Self {
        Self::with_transport(db, data_dir, Arc::new(HttpTransport::new(http)))
    }

    pub fn with_transport(db: Arc<Db>, data_dir: &Path, transport: SharedTransport) -> Self {
        Self {
            sessions: ComposioSessionStore::new(db.clone()),
            db,
            data_dir: data_dir.to_path_buf(),
            transport,
            call_counts: parking_lot::Mutex::new(HashMap::new()),
            turn_counts: parking_lot::Mutex::new(HashMap::new()),
        }
    }

    fn key(&self) -> Option<String> {
        crate::config::composio_key_at(&self.data_dir)
    }

    fn client(&self) -> Result<ComposioClient> {
        let key = self.key().ok_or_else(|| {
            anyhow::anyhow!("{}", crate::i18n::t("composio.errors.noKey"))
        })?;
        Ok(ComposioClient::new(self.transport.clone(), key))
    }

    pub fn status(&self) -> Result<ComposioStatus> {
        let user_id = crate::config::composio_user_id_at(&self.data_dir)?;
        let key = self.key();
        let masked = key.as_deref().map(crate::config::mask_key);
        let key_source = crate::config::composio_key_source(&self.data_dir).to_string();
        let warning = crate::config::composio_keychain_warning();
        Ok(client::local_status(
            user_id,
            key,
            key_source,
            warning,
            masked,
            None,
        ))
    }

    /// Bounded local guard against runaway background turns. Keyed by
    /// conversation and a 5-minute bucket; not a billing counter.
    pub fn try_consume_call(&self, conversation_id: &str) -> Result<()> {
        let mut counts = self.call_counts.lock();
        let bucket = crate::domain::now_ms() / COMPOSIO_CALL_WINDOW_MS;
        let entry = counts
            .entry(conversation_id.to_string())
            .or_insert((bucket, 0));
        if entry.0 != bucket {
            entry.0 = bucket;
            entry.1 = 0;
        }
        if entry.1 >= MAX_CALLS_PER_WINDOW {
            bail!("{}", crate::i18n::t("composio.errors.callLimit"));
        }
        entry.1 += 1;
        Ok(())
    }

    /// Per-turn cap, keyed by conversation + turn id. No explicit reset is
    /// needed: every turn has a fresh id, so the bucket is naturally isolated.
    pub fn try_consume_turn_call(&self, conversation_id: &str, turn_id: &str) -> Result<()> {
        let mut counts = self.turn_counts.lock();
        let entry = counts
            .entry((conversation_id.to_string(), turn_id.to_string()))
            .or_insert(0);
        if *entry >= MAX_CALLS_PER_TURN {
            bail!("{}", crate::i18n::t("composio.errors.turnCallLimit"));
        }
        *entry += 1;
        Ok(())
    }

    /// Called by unattended runners before a turn starts. Requires a key and
    /// an ACTIVE connection for every explicitly allowed toolkit; a pinned
    /// connected-account id must match the active connection.
    pub async fn preflight(
        &self,
        required_toolkits: &[String],
        pinned: &BTreeMap<String, String>,
    ) -> Result<()> {
        if self.status()?.state != "configured" {
            bail!("{}", crate::i18n::t("composio.preflight.keyRequired"));
        }
        if required_toolkits.is_empty() {
            return Ok(());
        }
        let connections = self.connections().await?;
        for toolkit in required_toolkits {
            let is_active = |item: &crate::domain::ComposioConnectionSummary| {
                item.toolkit == *toolkit && item.status.eq_ignore_ascii_case("ACTIVE")
            };
            if !connections.items.iter().any(|item| is_active(item)) {
                bail!("{}", crate::i18n::t_args(
                    "composio.preflight.connectionMissing",
                    &[("toolkit", toolkit)],
                ));
            }
            if let Some(account_id) = pinned.get(toolkit) {
                if !connections
                    .items
                    .iter()
                    .any(|item| is_active(item) && item.connected_account_id == *account_id)
                {
                    bail!("{}", crate::i18n::t_args(
                        "composio.preflight.connectionPinned",
                        &[("toolkit", toolkit)],
                    ));
                }
            }
        }
        Ok(())
    }

    pub fn reset_sessions(&self) -> Result<()> {
        self.db.clear_composio_sessions()
    }

    pub fn reset_session(&self, conversation_id: &str) -> Result<()> {
        self.sessions.reset(conversation_id)
    }

    async fn session_id(&self, conversation_id: &str) -> Result<String> {
        let user_id = crate::config::composio_user_id_at(&self.data_dir)?;
        let client = self.client()?;
        self.sessions
            .get_or_create(&client, conversation_id, &user_id)
            .await
    }

    pub async fn link(&self, conversation_id: &str, toolkit: &str) -> Result<String> {
        self::connections::validate_toolkit(toolkit)?;
        let session_id = self.session_id(conversation_id).await?;
        self.client()?.link(&session_id, toolkit).await
    }

    pub async fn connections(&self) -> Result<ComposioConnectionList> {
        let user_id = crate::config::composio_user_id_at(&self.data_dir)?;
        self.client()?.list_connections(&user_id, None).await
    }

    pub async fn toolkits(&self) -> Result<Vec<ComposioToolkitSummary>> {
        self.client()?.list_toolkits().await
    }

    pub async fn execute(
        &self,
        conversation_id: &str,
        tool_slug: &str,
        arguments: Value,
    ) -> Result<ComposioExecuteResult> {
        self::connections::validate_tool_slug(tool_slug)?;
        let session_id = self.session_id(conversation_id).await?;
        self.client()?.execute(&session_id, tool_slug, arguments).await
    }

    pub async fn disconnect(&self, connected_account_id: &str) -> Result<()> {
        self::connections::validate_connected_account_id(connected_account_id)?;
        self.client()?
            .delete_connection(connected_account_id)
            .await
    }

    /// Identity is stable for the lifetime of `<app-data>/composio.json`.
    pub fn user_id(&self) -> Result<String> {
        crate::config::composio_user_id_at(&self.data_dir)
    }

    /// Runs a Composio meta-tool inside the conversation's session. Tool names
    /// and arguments are validated by the caller; the session id comes from
    /// the backend, never from the model.
    pub async fn execute_meta_tool(
        &self,
        conversation_id: &str,
        slug: &'static str,
        arguments: serde_json::Value,
    ) -> Result<crate::domain::ComposioExecuteResult> {
        let session_id = self.session_id(conversation_id).await?;
        self.client()?.execute_meta(&session_id, slug, arguments).await
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::composio::transport::fake::FakeTransport;
    use serde_json::json;

    const KEY: &str = "ckey_1234567890abcdefghij";
    const KEY_2: &str = "ckey_other_project_987654321";

    fn setup() -> (tempfile::TempDir, Arc<FakeTransport>, ComposioManager) {
        crate::keychain::set_disabled_for_tests(true);
        let dir = tempfile::tempdir().expect("temp dir");
        crate::config::set_composio_key_at(dir.path(), Some(KEY)).expect("key");
        let db = Arc::new(Db::open_in_memory().expect("db"));
        let fake = Arc::new(FakeTransport::new());
        let manager = ComposioManager::with_transport(db, dir.path(), fake.clone());
        (dir, fake, manager)
    }

    #[test]
    fn status_without_key_never_calls_the_api() {
        crate::keychain::set_disabled_for_tests(true);
        let dir = tempfile::tempdir().expect("temp dir");
        let db = Arc::new(Db::open_in_memory().expect("db"));
        let fake = Arc::new(FakeTransport::new());
        let manager = ComposioManager::with_transport(db, dir.path(), fake.clone());
        let status = manager.status().expect("status");
        assert_eq!(status.state, "not_configured");
        assert_eq!(status.source, "none");
        assert!(status.masked_key.is_none());
        assert!(fake.calls().is_empty());
    }

    #[tokio::test]
    async fn session_is_created_once_per_conversation() {
        let (_dir, fake, manager) = setup();
        fake.push(json!({ "session_id": "sess-1" }));
        assert_eq!(manager.session_id("conv-1").await.expect("first"), "sess-1");
        assert_eq!(manager.session_id("conv-1").await.expect("reuse"), "sess-1");
        let calls = fake.calls();
        assert_eq!(calls.len(), 1);
        assert_eq!(calls[0].path, "/tool_router/session");
        assert_eq!(calls[0].body.as_ref().unwrap()["user_id"], manager.user_id().unwrap());
    }

    #[tokio::test]
    async fn resetting_sessions_after_a_key_change_forces_a_new_session() {
        let (dir, fake, manager) = setup();
        fake.push(json!({ "session_id": "sess-old" }));
        manager.session_id("conv-1").await.expect("old session");
        crate::config::set_composio_key_at(dir.path(), Some(KEY_2)).expect("new key");
        manager.reset_sessions().expect("clear cache");
        fake.push(json!({ "session_id": "sess-new" }));
        assert_eq!(manager.session_id("conv-1").await.expect("new"), "sess-new");
        assert_eq!(fake.calls().len(), 2);
    }

    #[tokio::test]
    async fn connections_are_filtered_by_user_and_provider_secrets_are_dropped() {
        let (_dir, fake, manager) = setup();
        fake.push(json!({
            "items": [{
                "id": "ca-1",
                "status": "ACTIVE",
                "toolkit": { "slug": "gmail" },
                "alias": "work",
                "word_id": "gmail_work",
                "state": { "val": { "oauth_token": "SECRET-TOKEN" } }
            }],
            "next_cursor": null
        }));
        let list = manager.connections().await.expect("connections");
        assert_eq!(list.items.len(), 1);
        assert_eq!(list.items[0].toolkit, "gmail");
        assert_eq!(list.items[0].connected_account_id, "ca-1");
        let wire = serde_json::to_string(&list).expect("serialize");
        assert!(!wire.contains("SECRET-TOKEN"));
        let calls = fake.calls();
        assert_eq!(calls[0].path, "/connected_accounts");
        assert!(calls[0].query.iter().any(|(key, value)| {
            key == "user_ids" && value == &manager.user_id().unwrap()
        }));
    }

    #[tokio::test]
    async fn link_validates_the_toolkit_and_returns_the_connect_url() {
        let (_dir, fake, manager) = setup();
        fake.push(json!({ "session_id": "sess-1" }));
        fake.push(json!({ "redirect_url": "https://connect.composio.dev/link/ln_1" }));
        let url = manager.link("conv-1", "gmail").await.expect("link");
        assert_eq!(url, "https://connect.composio.dev/link/ln_1");
        assert!(fake.calls()[1].path.ends_with("/link"));
        assert!(manager.link("conv-1", "../gmail").await.is_err());
        assert_eq!(fake.calls().len(), 2);
    }

    #[tokio::test]
    async fn execute_uses_result_type_and_keeps_input_requests() {
        let (_dir, fake, manager) = setup();
        fake.push(json!({ "session_id": "sess-1" }));
        fake.push(json!({
            "result_type": "failed",
            "data": {},
            "error": null,
            "log_id": "log-1",
            "input_requests": [{ "id": "q1", "question": "approve?" }],
            "request_state": "opaque"
        }));
        let result = manager
            .execute("conv-1", "GMAIL_FETCH_EMAILS", json!({}))
            .await
            .expect("result");
        assert_eq!(result.result_type, "failed");
        assert!(result.error.is_none());
        assert_eq!(result.log_id.as_deref(), Some("log-1"));
        assert_eq!(result.input_requests.len(), 1);
        assert_eq!(result.request_state, Some(serde_json::json!("opaque")));
        let calls = fake.calls();
        assert_eq!(
            calls[1].body.as_ref().unwrap()["tool_slug"],
            "GMAIL_FETCH_EMAILS"
        );
    }

    #[tokio::test]
    async fn execute_accepts_camel_case_result_envelopes() {
        let (_dir, fake, manager) = setup();
        fake.push(json!({ "session_id": "sess-1" }));
        fake.push(json!({
            "resultType": "completed",
            "data": { "ok": true },
            "error": null,
            "logId": "log-2"
        }));
        let result = manager
            .execute("conv-1", "GMAIL_FETCH_EMAILS", json!({}))
            .await
            .expect("result");
        assert_eq!(result.result_type, "completed");
        assert_eq!(result.log_id.as_deref(), Some("log-2"));
    }

    #[tokio::test]
    async fn upstream_errors_are_reported_without_the_key() {
        let (_dir, fake, manager) = setup();
        fake.push_error("COMPOSIO_HTTP_401: AUTH: bad key");
        let error = manager.toolkits().await.expect_err("upstream error");
        assert!(error.to_string().contains("COMPOSIO_HTTP_401"));
        assert!(!error.to_string().contains(KEY));
    }

    #[tokio::test]
    async fn disconnect_deletes_a_connection_and_rejects_unsafe_ids() {
        let (_dir, fake, manager) = setup();
        fake.push(json!({}));
        manager.disconnect("ca_abc123").await.expect("delete");
        let calls = fake.calls();
        assert_eq!(calls[0].method, "DELETE");
        assert_eq!(calls[0].path, "/connected_accounts/ca_abc123");

        assert!(manager.disconnect("../ca").await.is_err());
        assert_eq!(fake.calls().len(), 1);
    }

    #[test]
    fn call_limit_is_bounded_per_conversation_window() {
        let (_dir, _fake, manager) = setup();
        for _ in 0..MAX_CALLS_PER_WINDOW {
            manager.try_consume_call("conv-1").expect("allowed");
        }
        assert!(manager.try_consume_call("conv-1").is_err());
        assert!(manager.try_consume_call("conv-2").is_ok());
    }

    #[test]
    fn per_turn_call_limit_resets_with_a_new_turn_id() {
        let (_dir, _fake, manager) = setup();
        for _ in 0..MAX_CALLS_PER_TURN {
            manager
                .try_consume_turn_call("conv-1", "turn-1")
                .expect("allowed");
        }
        assert!(manager.try_consume_turn_call("conv-1", "turn-1").is_err());
        assert!(manager.try_consume_turn_call("conv-1", "turn-2").is_ok());
    }

    #[tokio::test]
    async fn preflight_checks_connections_and_pinned_accounts() {
        let (_dir, fake, manager) = setup();
        let active = json!({
            "items": [{
                "id": "ca_1",
                "status": "ACTIVE",
                "toolkit": { "slug": "gmail" },
                "alias": null,
                "word_id": null
            }],
            "next_cursor": null
        });

        fake.push(active.clone());
        manager
            .preflight(&["gmail".to_string()], &BTreeMap::new())
            .await
            .expect("active connection");

        fake.push(active.clone());
        let pinned = BTreeMap::from([("gmail".to_string(), "ca_other".to_string())]);
        assert!(manager.preflight(&["gmail".to_string()], &pinned).await.is_err());

        fake.push(active);
        assert!(manager.preflight(&["github".to_string()], &BTreeMap::new()).await.is_err());
    }

    #[tokio::test]
    async fn preflight_accepts_a_pinned_second_active_account() {
        let (_dir, fake, manager) = setup();
        fake.push(json!({
            "items": [
                { "id": "ca_1", "status": "ACTIVE", "toolkit": { "slug": "gmail" } },
                { "id": "ca_2", "status": "ACTIVE", "toolkit": { "slug": "gmail" } }
            ],
            "next_cursor": null
        }));
        let pinned = BTreeMap::from([("gmail".to_string(), "ca_2".to_string())]);
        manager
            .preflight(&["gmail".to_string()], &pinned)
            .await
            .expect("the pinned account need not be the first active one");
    }

    fn agent_with_capability(
        db: &Db,
        composio: Option<crate::agents::ComposioCapabilities>,
    ) -> String {
        let input = crate::agents::normalize_input(crate::agents::AgentInput {
            name: "Assistant".into(),
            role: "Assistant".into(),
            description: String::new(),
            avatar: crate::agents::AgentAvatar::emoji(""),
            department: "".into(),
            provider_id: "opencode-go".into(),
            model_id: "deepseek-v4.1-flash".into(),
            fallback_provider_id: None,
            fallback_model_id: None,
            reasoning: None,
            instructions: String::new(),
            starters: Vec::new(),
            capabilities: crate::agents::AgentCapabilities {
                composio,
                ..Default::default()
            },
            memory_enabled: false,
            workspace_id: None,
            permission_mode: crate::domain::PermissionMode::Edit,
            docker_image: None,
            computer_environment: "auto".into(),
            template: None,
        })
        .expect("valid agent");
        db.create_agent(&input).expect("agent").id
    }

    #[tokio::test]
    async fn preflight_agent_inherits_composio_without_an_explicit_toolkit_list() {
        let (_dir, fake, manager) = setup();
        let id = agent_with_capability(&manager.db, None);
        preflight_agent(&manager.db, &manager, Some(&id))
            .await
            .expect("default persona needs no explicit toolkit list");
        assert!(fake.calls().is_empty());
    }

    #[tokio::test]
    async fn preflight_agent_skips_an_explicit_persona_opt_out() {
        let (_dir, fake, manager) = setup();
        let capability = crate::agents::ComposioCapabilities {
            enabled: false,
            toolkits: Some(vec!["gmail".to_string()]),
            ..Default::default()
        };
        let id = agent_with_capability(&manager.db, Some(capability));
        preflight_agent(&manager.db, &manager, Some(&id))
            .await
            .expect("opt-out is a no-op");
        assert!(fake.calls().is_empty());
    }

    #[tokio::test]
    async fn preflight_agent_does_not_block_when_no_key_is_configured() {
        crate::keychain::set_disabled_for_tests(true);
        let dir = tempfile::tempdir().expect("temp dir");
        let db = Arc::new(Db::open_in_memory().expect("db"));
        let fake = Arc::new(FakeTransport::new());
        let manager = ComposioManager::with_transport(db.clone(), dir.path(), fake.clone());
        let capability = crate::agents::ComposioCapabilities {
            toolkits: Some(vec!["gmail".to_string()]),
            ..Default::default()
        };
        let id = agent_with_capability(&db, Some(capability));
        preflight_agent(&db, &manager, Some(&id))
            .await
            .expect("missing key disables the feature, it does not block the agent");
        assert!(fake.calls().is_empty());
    }
}
