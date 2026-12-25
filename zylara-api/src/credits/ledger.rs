//! Append-only credit ledger movements: purchases, refunds, disputes and
//! manual adjustments. Balance mutation and ledger insertion always happen in
//! the same transaction under the wallet row lock.

use chrono::{DateTime, Utc};
use serde::Serialize;
use serde_json::Value;
use sqlx::{PgPool, Row};
use uuid::Uuid;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LedgerEntry {
    pub id: i64,
    pub kind: String,
    pub amount_micro_usd: i64,
    pub balance_after_micro_usd: i64,
    pub reference_type: Option<String>,
    pub reference_id: Option<String>,
    pub metadata: Value,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone)]
pub struct AdjustmentResult {
    pub applied: bool,
    pub balance_after_micro_usd: i64,
}

async fn lock_or_create_wallet(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    user_id: Uuid,
) -> anyhow::Result<i64> {
    let _ = sqlx::query("INSERT INTO wallets (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING")
        .bind(user_id)
        .execute(&mut **tx)
        .await?;
    let row = sqlx::query("SELECT balance_micro_usd FROM wallets WHERE user_id = $1 FOR UPDATE")
        .bind(user_id)
        .fetch_one(&mut **tx)
        .await?;
    Ok(row.try_get("balance_micro_usd")?)
}

/// Applies a signed ledger movement exactly once per `idempotency_key` inside
/// an existing transaction. Callers can therefore update purchase/webhook state
/// and the wallet atomically while keeping the wallet row lock ordering.
#[allow(clippy::too_many_arguments)]
pub async fn apply_ledger_movement_tx(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    user_id: Uuid,
    kind: &str,
    amount_micro_usd: i64,
    reference_type: &str,
    reference_id: &str,
    idempotency_key: &str,
    metadata: Value,
) -> anyhow::Result<AdjustmentResult> {
    let balance = lock_or_create_wallet(tx, user_id).await?;
    let existing: Option<(i64,)> =
        sqlx::query_as("SELECT id FROM credit_ledger WHERE idempotency_key = $1")
            .bind(idempotency_key)
            .fetch_optional(&mut **tx)
            .await?;
    if existing.is_some() {
        return Ok(AdjustmentResult {
            applied: false,
            balance_after_micro_usd: balance,
        });
    }
    let balance_after = balance.saturating_add(amount_micro_usd);
    sqlx::query("UPDATE wallets SET balance_micro_usd = $1, updated_at = now() WHERE user_id = $2")
        .bind(balance_after)
        .bind(user_id)
        .execute(&mut **tx)
        .await?;
    sqlx::query(
        "INSERT INTO credit_ledger
            (user_id, kind, amount_micro_usd, balance_after_micro_usd, reference_type,
             reference_id, idempotency_key, metadata)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)",
    )
    .bind(user_id)
    .bind(kind)
    .bind(amount_micro_usd)
    .bind(balance_after)
    .bind(reference_type)
    .bind(reference_id)
    .bind(idempotency_key)
    .bind(metadata)
    .execute(&mut **tx)
    .await?;
    Ok(AdjustmentResult {
        applied: true,
        balance_after_micro_usd: balance_after,
    })
}

/// Applies a signed ledger movement exactly once per `idempotency_key`.
#[allow(clippy::too_many_arguments)]
pub async fn apply_ledger_movement(
    pool: &PgPool,
    user_id: Uuid,
    kind: &str,
    amount_micro_usd: i64,
    reference_type: &str,
    reference_id: &str,
    idempotency_key: &str,
    metadata: Value,
) -> anyhow::Result<AdjustmentResult> {
    let mut tx = pool.begin().await?;
    let result = apply_ledger_movement_tx(
        &mut tx,
        user_id,
        kind,
        amount_micro_usd,
        reference_type,
        reference_id,
        idempotency_key,
        metadata,
    )
    .await?;
    tx.commit().await?;
    Ok(result)
}

pub async fn list_ledger(
    pool: &PgPool,
    user_id: Uuid,
    before_id: Option<i64>,
    limit: i64,
) -> anyhow::Result<Vec<LedgerEntry>> {
    let limit = limit.clamp(1, 100);
    let rows = match before_id {
        Some(before) => {
            sqlx::query(
                "SELECT id, kind, amount_micro_usd, balance_after_micro_usd, reference_type,
                        reference_id, metadata, created_at
                   FROM credit_ledger
                  WHERE user_id = $1 AND id < $2
                  ORDER BY id DESC
                  LIMIT $3",
            )
            .bind(user_id)
            .bind(before)
            .bind(limit)
            .fetch_all(pool)
            .await?
        }
        None => {
            sqlx::query(
                "SELECT id, kind, amount_micro_usd, balance_after_micro_usd, reference_type,
                        reference_id, metadata, created_at
                   FROM credit_ledger
                  WHERE user_id = $1
                  ORDER BY id DESC
                  LIMIT $2",
            )
            .bind(user_id)
            .bind(limit)
            .fetch_all(pool)
            .await?
        }
    };
    let mut entries = Vec::with_capacity(rows.len());
    for row in rows {
        entries.push(LedgerEntry {
            id: row.try_get("id")?,
            kind: row.try_get("kind")?,
            amount_micro_usd: row.try_get("amount_micro_usd")?,
            balance_after_micro_usd: row.try_get("balance_after_micro_usd")?,
            reference_type: row.try_get("reference_type")?,
            reference_id: row.try_get("reference_id")?,
            metadata: row.try_get("metadata")?,
            created_at: row.try_get("created_at")?,
        });
    }
    Ok(entries)
}
