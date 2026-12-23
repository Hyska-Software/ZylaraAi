//! Account JSON endpoints consumed by the desktop app today and by the site
//! console later: profile, credits overview, quota, credit ledger and API keys.

use axum::extract::{Path, Query, State};
use axum::http::{HeaderMap, StatusCode};
use axum::Json;
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sqlx::Row;
use uuid::Uuid;

use crate::auth::tokens::generate_api_key;
use crate::auth::require_account;
use crate::credits::ledger::list_ledger;
use crate::credits::quota::{load_wallet_snapshot, update_limits};
use crate::error::{ApiError, ApiResult};
use crate::models::{MAX_LIMIT_MICRO_USD, MICRO_PER_USD};
use crate::state::AppState;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountProfile {
    pub id: Uuid,
    pub email: String,
    pub name: String,
    pub email_verified: bool,
    pub created_at: DateTime<Utc>,
}

pub async fn load_profile(state: &AppState, user_id: Uuid) -> ApiResult<AccountProfile> {
    let row = sqlx::query(
        "SELECT id, email_enc, name_enc, email_verified_at, created_at
           FROM users WHERE id = $1",
    )
    .bind(user_id)
    .fetch_optional(&state.pool)
    .await
    .map_err(|error| ApiError::internal(format!("db: {error}")))?
    .ok_or_else(|| ApiError::not_found("account_not_found", "Conta não encontrada."))?;
    let id: Uuid = row.get("id");
    let email_enc: Option<String> = row.get("email_enc");
    let name_enc: Option<String> = row.get("name_enc");
    let email = match email_enc {
        Some(value) => state
            .config
            .crypto
            .decrypt_user_email(id, &value)
            .map_err(|error| ApiError::internal(format!("decrypt email: {error}")))?,
        None => {
            return Err(ApiError::internal(format!(
                "usuário {id} sem e-mail cifrado; execute backfill-encryption"
            )));
        }
    };
    let name = match name_enc {
        Some(value) => state
            .config
            .crypto
            .decrypt_user_name(id, &value)
            .map_err(|error| ApiError::internal(format!("decrypt name: {error}")))?,
        None => String::new(),
    };
    Ok(AccountProfile {
        id,
        email,
        name,
        email_verified: row
            .get::<Option<DateTime<Utc>>, _>("email_verified_at")
            .is_some(),
        created_at: row.get("created_at"),
    })
}

/// Builds the aggregate `overview` payload from the wallet snapshot.
pub async fn build_overview(state: &AppState, user_id: Uuid) -> ApiResult<Value> {
    let profile = load_profile(state, user_id).await?;
    let snapshot = load_wallet_snapshot(&state.pool, user_id)
        .await
        .map_err(|error| ApiError::internal(format!("db: {error}")))?;
    let active_keys: (i64,) = sqlx::query_as(
        "SELECT COUNT(*)::BIGINT FROM api_keys
          WHERE user_id = $1 AND revoked_at IS NULL
            AND (expires_at IS NULL OR expires_at > now())",
    )
    .bind(user_id)
    .fetch_one(&state.pool)
    .await
    .map_err(|error| ApiError::internal(format!("db: {error}")))?;
    Ok(json!({
        "account": profile,
        "credits": {
            "balanceMicros": snapshot.balance_micro_usd,
            "heldMicros": snapshot.held_micro_usd,
            "availableMicros": snapshot.available_micro_usd,
            "currency": state.config.credit_currency,
            "lowBalance": snapshot.low_balance,
            "lowBalanceThresholdMicros": snapshot.low_balance_threshold_micro_usd,
        },
        "quota": {
            "monthlyLimitMicros": snapshot.monthly_limit_micro_usd,
            "monthlySpentMicros": snapshot.monthly_spent_micro_usd,
            "monthlyHeldMicros": snapshot.monthly_held_micro_usd,
            "monthlyRemainingMicros": snapshot.monthly_remaining_micro_usd,
            "periodStart": snapshot.period.start,
            "periodEnd": snapshot.period.end,
        },
        "apiKeyConfigured": active_keys.0 > 0,
        "billingConfigured": state.config.stripe_configured(),
    }))
}

/// `GET /v1/account/me`.
pub async fn me(State(state): State<AppState>, headers: HeaderMap) -> ApiResult<Json<AccountProfile>> {
    let auth = require_account(&state, &headers, "account:read").await?;
    Ok(Json(load_profile(&state, auth.user_id).await?))
}

/// `GET /v1/account/overview`.
pub async fn overview(State(state): State<AppState>, headers: HeaderMap) -> ApiResult<Json<Value>> {
    let auth = require_account(&state, &headers, "account:read").await?;
    Ok(Json(build_overview(&state, auth.user_id).await?))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QuotaPatch {
    #[serde(default)]
    pub monthly_limit_micros: Option<i64>,
    #[serde(default)]
    pub low_balance_threshold_micros: Option<i64>,
}

fn validate_limit(name: &str, value: Option<i64>) -> ApiResult<Option<i64>> {
    match value {
        None => Ok(None),
        Some(amount) if (0..=MAX_LIMIT_MICRO_USD).contains(&amount) => Ok(Some(amount)),
        Some(_) => Err(ApiError::bad_request(
            "invalid_quota",
            format!("{name} fora do intervalo permitido."),
        )),
    }
}

/// `PATCH /v1/account/quota`.
pub async fn patch_quota(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(patch): Json<QuotaPatch>,
) -> ApiResult<Json<Value>> {
    let auth = require_account(&state, &headers, "account:write").await?;
    let monthly_limit = validate_limit("monthlyLimitMicros", patch.monthly_limit_micros)?;
    let low_balance = validate_limit("lowBalanceThresholdMicros", patch.low_balance_threshold_micros)?;
    update_limits(&state.pool, auth.user_id, monthly_limit, low_balance)
        .await
        .map_err(|error| ApiError::internal(format!("db: {error}")))?;
    Ok(Json(build_overview(&state, auth.user_id).await?))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LedgerQuery {
    #[serde(default)]
    pub before_id: Option<i64>,
    #[serde(default)]
    pub limit: Option<i64>,
}

/// `GET /v1/account/credits/ledger`.
pub async fn ledger(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(query): Query<LedgerQuery>,
) -> ApiResult<Json<Value>> {
    let auth = require_account(&state, &headers, "account:read").await?;
    let limit = query.limit.unwrap_or(30).clamp(1, 100);
    let items = list_ledger(&state.pool, auth.user_id, query.before_id, limit)
        .await
        .map_err(|error| ApiError::internal(format!("db: {error}")))?;
    let next_cursor = if items.len() as i64 == limit {
        items.last().map(|entry| entry.id.to_string())
    } else {
        None
    };
    Ok(Json(json!({ "items": items, "nextCursor": next_cursor })))
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ApiKeyView {
    pub id: Uuid,
    pub name: String,
    pub key_prefix: String,
    pub last_four: String,
    pub scopes: Vec<String>,
    pub created_at: DateTime<Utc>,
    pub last_used_at: Option<DateTime<Utc>>,
    pub expires_at: Option<DateTime<Utc>>,
    pub revoked_at: Option<DateTime<Utc>>,
}

fn key_view(row: &sqlx::postgres::PgRow) -> ApiKeyView {
    ApiKeyView {
        id: row.get("id"),
        name: row.get("name"),
        key_prefix: row.get("key_prefix"),
        last_four: row.get("last_four"),
        scopes: row.get("scopes"),
        created_at: row.get("created_at"),
        last_used_at: row.get("last_used_at"),
        expires_at: row.get("expires_at"),
        revoked_at: row.get("revoked_at"),
    }
}

/// `GET /v1/account/api-keys`.
pub async fn list_api_keys(State(state): State<AppState>, headers: HeaderMap) -> ApiResult<Json<Value>> {
    let auth = require_account(&state, &headers, "keys:read").await?;
    let rows = sqlx::query(
        "SELECT id, name, key_prefix, last_four, scopes, created_at, last_used_at, expires_at, revoked_at
           FROM api_keys
          WHERE user_id = $1 AND revoked_at IS NULL
            AND (expires_at IS NULL OR expires_at > now())
          ORDER BY created_at DESC",
    )
    .bind(auth.user_id)
    .fetch_all(&state.pool)
    .await
    .map_err(|error| ApiError::internal(format!("db: {error}")))?;
    let items: Vec<ApiKeyView> = rows.iter().map(key_view).collect();
    Ok(Json(json!({ "items": items })))
}

#[derive(Debug, Deserialize)]
pub struct CreateApiKeyRequest {
    #[serde(default)]
    pub name: String,
}

/// `POST /v1/account/api-keys` — returns the secret exactly once.
pub async fn create_api_key(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(request): Json<CreateApiKeyRequest>,
) -> ApiResult<(StatusCode, Json<Value>)> {
    let auth = require_account(&state, &headers, "keys:write").await?;
    let profile = load_profile(&state, auth.user_id).await?;
    if !profile.email_verified {
        return Err(ApiError::forbidden(
            "email_unverified",
            "Verifique seu e-mail antes de criar uma API key.",
        ));
    }
    let name = request.name.trim().chars().take(64).collect::<String>();
    if name.is_empty() {
        return Err(ApiError::bad_request(
            "invalid_name",
            "Dê um nome para a API key.",
        ));
    }
    let count: (i64,) = sqlx::query_as(
        "SELECT COUNT(*)::BIGINT FROM api_keys
          WHERE user_id = $1 AND revoked_at IS NULL
            AND (expires_at IS NULL OR expires_at > now())",
    )
    .bind(auth.user_id)
    .fetch_one(&state.pool)
    .await
    .map_err(|error| ApiError::internal(format!("db: {error}")))?;
    if count.0 >= 20 {
        return Err(ApiError::conflict(
            "too_many_api_keys",
            "Limite de 20 API keys ativas atingido. Revogue uma antes de criar outra.",
        ));
    }
    let generated = generate_api_key().map_err(|error| ApiError::internal(format!("key: {error}")))?;
    let id = Uuid::new_v4();
    let inserted = sqlx::query(
        "INSERT INTO api_keys (id, user_id, name, key_prefix, key_hash, last_four, scopes, expires_at)
         VALUES ($1, $2, $3, $4, $5, $6, ARRAY['inference']::TEXT[], now() + interval '365 days')
         RETURNING id, name, key_prefix, last_four, scopes, created_at, last_used_at, expires_at, revoked_at",
    )
    .bind(id)
    .bind(auth.user_id)
    .bind(&name)
    .bind(&generated.prefix)
    .bind(&generated.hash)
    .bind(&generated.last_four)
    .fetch_one(&state.pool)
    .await
    .map_err(|error| ApiError::internal(format!("db: {error}")))?;
    let view = key_view(&inserted);
    crate::audit::record(
        &state,
        Some(auth.user_id),
        "api_key.created",
        None,
        None,
        json!({ "apiKeyId": id }),
    )
    .await;
    Ok((
        StatusCode::CREATED,
        Json(json!({ "key": view, "secret": generated.plain })),
    ))
}

/// `DELETE /v1/account/api-keys/{id}`.
pub async fn revoke_api_key(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(key_id): Path<Uuid>,
) -> ApiResult<Json<Value>> {
    let auth = require_account(&state, &headers, "keys:write").await?;
    let result = sqlx::query(
        "UPDATE api_keys SET revoked_at = now()
          WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL",
    )
    .bind(key_id)
    .bind(auth.user_id)
    .execute(&state.pool)
    .await
    .map_err(|error| ApiError::internal(format!("db: {error}")))?;
    if result.rows_affected() == 0 {
        return Err(ApiError::not_found(
            "api_key_not_found",
            "API key não encontrada ou já revogada.",
        ));
    }
    crate::audit::record(
        &state,
        Some(auth.user_id),
        "api_key.revoked",
        None,
        None,
        json!({ "apiKeyId": key_id }),
    )
    .await;
    Ok(Json(json!({ "revoked": true })))
}

/// Converts a USD amount to micro-USD (helper for tests/docs).
pub fn usd_to_micros(usd: f64) -> i64 {
    (usd * MICRO_PER_USD as f64).round() as i64
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn quota_validation_bounds() {
        assert_eq!(validate_limit("x", None).unwrap(), None);
        assert_eq!(validate_limit("x", Some(0)).unwrap(), Some(0));
        assert!(validate_limit("x", Some(MAX_LIMIT_MICRO_USD + 1)).is_err());
        assert!(validate_limit("x", Some(-1)).is_err());
    }

    #[test]
    fn usd_helper_matches_micro_unit() {
        assert_eq!(usd_to_micros(1.0), 1_000_000);
        assert_eq!(usd_to_micros(12.345678), 12_345_678);
    }
}
