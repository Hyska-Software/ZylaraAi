//! Security audit trail. IP and User-Agent are stored only as keyed hashes;
//! metadata must never contain credentials, tokens or prompt content.

use serde_json::Value;
use sqlx::PgPool;
use uuid::Uuid;

use crate::state::AppState;

pub async fn record(
    state: &AppState,
    user_id: Option<Uuid>,
    action: &str,
    ip: Option<&str>,
    user_agent: Option<&str>,
    metadata: Value,
) {
    let ip_hash = ip.map(|value| state.config.crypto.ip_hash(value));
    let user_agent_hash = user_agent
        .filter(|value| !value.trim().is_empty())
        .map(|value| state.config.crypto.blind_index("audit-user-agent", &value.chars().take(512).collect::<String>()));
    if let Err(error) = record_with_pool(
        &state.pool,
        user_id,
        action,
        ip_hash.as_deref(),
        user_agent_hash.as_deref(),
        metadata,
    )
    .await
    {
        tracing::warn!(error = %error, action, "falha ao gravar auditoria de segurança");
    }
}

async fn record_with_pool(
    pool: &PgPool,
    user_id: Option<Uuid>,
    action: &str,
    ip_hash: Option<&str>,
    user_agent_hash: Option<&str>,
    metadata: Value,
) -> anyhow::Result<()> {
    sqlx::query(
        "INSERT INTO security_audit_log (user_id, action, ip_hash, user_agent_hash, metadata)
         VALUES ($1, $2, $3, $4, $5)",
    )
    .bind(user_id)
    .bind(action)
    .bind(ip_hash)
    .bind(user_agent_hash)
    .bind(metadata)
    .execute(pool)
    .await?;
    Ok(())
}
