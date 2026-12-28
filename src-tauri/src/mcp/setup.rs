//! Interação pendente para configuração de servidor MCP (`mcp_manage`).
//!
//! O agente nunca recebe valores de `env`: ele propõe um rascunho sem segredos,
//! o usuário preenche/revisa o card e o comando `respond_mcp_setup` salva e
//! testa a conexão. O resultado que volta ao modelo é sempre redigido.

use std::collections::{HashMap, HashSet};
use std::sync::Arc;
use std::time::Duration;

use parking_lot::Mutex;
use serde::Serialize;
use tokio::sync::oneshot;
use tokio_util::sync::CancellationToken;

use crate::domain::McpSetupRequest;
use crate::events::TurnEvent;
use crate::harness::EventEmitter;
use crate::mcp::{McpServerView, McpToolView};

/// Resultado redigido de salvar/testar um servidor. Nunca contém valores de env.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct McpSetupOutcome {
    pub action: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub server: Option<McpServerView>,
    #[serde(default)]
    pub tools: Vec<McpToolView>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

#[derive(Debug, Clone)]
pub struct McpSetupResponse {
    pub request_id: String,
    /// `saved` | `cancelled` | `expired`
    pub action: String,
    pub outcome: Option<McpSetupOutcome>,
}

impl McpSetupResponse {
    pub fn cancelled(request_id: impl Into<String>, action: &str) -> Self {
        Self {
            request_id: request_id.into(),
            action: action.to_string(),
            outcome: None,
        }
    }
}

struct PendingSetup {
    request: McpSetupRequest,
    sender: oneshot::Sender<McpSetupResponse>,
}

/// Registro de pedidos de configuração MCP pendentes (fica dentro do
/// `McpManager`, compartilhado por Chat, Code e Agentes).
#[derive(Default)]
pub struct McpSetupRegistry {
    pending: Mutex<HashMap<String, PendingSetup>>,
    claims: Mutex<HashSet<String>>,
}

impl McpSetupRegistry {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn register(&self, request: McpSetupRequest) -> oneshot::Receiver<McpSetupResponse> {
        let (tx, rx) = oneshot::channel();
        let id = request.id.clone();
        self.pending.lock().insert(
            id,
            PendingSetup {
                request,
                sender: tx,
            },
        );
        rx
    }

    pub fn get(&self, request_id: &str) -> Option<McpSetupRequest> {
        self.pending
            .lock()
            .get(request_id)
            .map(|entry| entry.request.clone())
    }

    /// Impede que dois submits concorrentes salvem o mesmo pedido ao mesmo tempo.
    pub fn try_claim(&self, request_id: &str) -> bool {
        self.claims.lock().insert(request_id.to_string())
    }

    pub fn release_claim(&self, request_id: &str) {
        self.claims.lock().remove(request_id);
    }

    pub fn resolve(&self, response: McpSetupResponse) -> bool {
        let pending = self.pending.lock().remove(&response.request_id);
        self.claims.lock().remove(&response.request_id);
        match pending {
            Some(entry) => entry.sender.send(response).is_ok(),
            None => false,
        }
    }

    pub fn pending_requests(&self) -> Vec<McpSetupRequest> {
        let mut requests: Vec<McpSetupRequest> = self
            .pending
            .lock()
            .values()
            .map(|entry| entry.request.clone())
            .collect();
        requests.sort_by(|left, right| left.created_at.cmp(&right.created_at));
        requests
    }

    pub fn pending_for(&self, conversation_id: &str) -> Vec<McpSetupRequest> {
        self.pending_requests()
            .into_iter()
            .filter(|request| request.conversation_id == conversation_id)
            .collect()
    }

    pub fn cancel_for_conversation(&self, conversation_id: &str) -> usize {
        let mut pending = self.pending.lock();
        let ids: Vec<String> = pending
            .iter()
            .filter(|(_, entry)| entry.request.conversation_id == conversation_id)
            .map(|(id, _)| id.clone())
            .collect();
        let count = ids.len();
        for id in ids {
            if let Some(entry) = pending.remove(&id) {
                let _ = entry
                    .sender
                    .send(McpSetupResponse::cancelled(id.clone(), "cancelled"));
                self.claims.lock().remove(&id);
            }
        }
        count
    }

    pub fn cancel_all(&self) -> usize {
        let pending: Vec<(String, PendingSetup)> = self.pending.lock().drain().collect();
        let count = pending.len();
        for (id, entry) in pending {
            let _ = entry
                .sender
                .send(McpSetupResponse::cancelled(id.clone(), "cancelled"));
        }
        self.claims.lock().clear();
        count
    }
}

fn emit_resolved(
    emit: Option<&Arc<dyn EventEmitter>>,
    request_id: &str,
    action: &str,
    outcome: Option<&McpSetupOutcome>,
) {
    let Some(emit) = emit else {
        return;
    };
    let server = outcome.and_then(|outcome| outcome.server.as_ref());
    emit.emit(TurnEvent::McpSetupResolved {
        request_id: request_id.to_string(),
        action: action.to_string(),
        server_name: server.map(|server| server.name.clone()),
        status: server.map(|server| server.status.clone()),
        tools_count: outcome
            .map(|outcome| u32::try_from(outcome.tools.len()).unwrap_or(u32::MAX))
            .unwrap_or(0),
        error: outcome.and_then(|outcome| outcome.error.clone()),
    });
}

/// Registra, anuncia, aguarda a resposta do card e emite a resolução.
/// Cancelamento do turno e timeout encerram o pedido como `cancelled`/`expired`.
pub async fn request_mcp_setup(
    registry: &McpSetupRegistry,
    emit: Option<Arc<dyn EventEmitter>>,
    request: McpSetupRequest,
    timeout: Duration,
    cancel: &CancellationToken,
) -> McpSetupResponse {
    let id = request.id.clone();
    let receiver = registry.register(request.clone());
    if let Some(emit) = &emit {
        emit.emit(TurnEvent::McpSetupRequested { request });
    }
    let mut response = tokio::select! {
        biased;
        _ = cancel.cancelled() => {
            let response = McpSetupResponse::cancelled(id.clone(), "cancelled");
            let _ = registry.resolve(response.clone());
            response
        }
        result = tokio::time::timeout(timeout, receiver) => match result {
            Ok(Ok(response)) => response,
            Ok(Err(_)) => McpSetupResponse::cancelled(id.clone(), "cancelled"),
            Err(_) => {
                let response = McpSetupResponse::cancelled(id.clone(), "expired");
                let _ = registry.resolve(response.clone());
                response
            }
        },
    };
    response.request_id = id.clone();
    emit_resolved(emit.as_ref(), &id, &response.action, response.outcome.as_ref());
    response
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::{McpEnvRequirement, McpSetupDraft};

    fn request(id: &str, conversation_id: &str) -> McpSetupRequest {
        McpSetupRequest {
            id: id.to_string(),
            conversation_id: conversation_id.to_string(),
            tool_call_id: "call-1".to_string(),
            server: McpSetupDraft {
                name: "fs".to_string(),
                existing: false,
                command: "node".to_string(),
                args: vec!["server.js".to_string()],
                cwd: None,
                enabled: true,
                env_keys: Vec::new(),
                env_requirements: vec![McpEnvRequirement {
                    key: "TOKEN".to_string(),
                    description: None,
                    required: true,
                    secret: true,
                }],
                notes: None,
                source_url: None,
                ..Default::default()
            },
            created_at: 1,
        }
    }

    #[test]
    fn registry_registers_lists_and_resolves_pending_setups() {
        let registry = McpSetupRegistry::new();
        let _rx = registry.register(request("setup-1", "conv-1"));
        assert_eq!(registry.pending_requests().len(), 1);
        assert_eq!(registry.pending_for("conv-1").len(), 1);
        assert!(registry.pending_for("conv-2").is_empty());
        assert!(registry.try_claim("setup-1"));
        assert!(!registry.try_claim("setup-1"));
        registry.release_claim("setup-1");
        assert!(registry.resolve(McpSetupResponse {
            request_id: "setup-1".to_string(),
            action: "saved".to_string(),
            outcome: None,
        }));
        assert!(registry.pending_requests().is_empty());
        assert!(!registry.resolve(McpSetupResponse::cancelled("setup-1", "cancelled")));
    }

    #[test]
    fn cancel_for_conversation_only_touches_its_requests() {
        let registry = McpSetupRegistry::new();
        let _one = registry.register(request("setup-1", "conv-1"));
        let _two = registry.register(request("setup-2", "conv-2"));
        assert_eq!(registry.cancel_for_conversation("conv-1"), 1);
        assert!(registry.pending_for("conv-1").is_empty());
        assert_eq!(registry.pending_for("conv-2").len(), 1);
        assert_eq!(registry.cancel_all(), 1);
        assert!(registry.pending_requests().is_empty());
    }

    #[tokio::test]
    async fn timeout_resolves_as_expired_and_removes_the_pending_request() {
        let registry = McpSetupRegistry::new();
        let response = request_mcp_setup(
            &registry,
            None,
            request("setup-1", "conv-1"),
            Duration::from_millis(10),
            &CancellationToken::new(),
        )
        .await;
        assert_eq!(response.action, "expired");
        assert!(registry.pending_requests().is_empty());
    }
}
