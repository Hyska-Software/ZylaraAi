//! Usage tracking queries: paginated metadata-only request history and
//! aggregated summaries with filters (period, model, upstream provider, status).

use axum::extract::{Query, State};
use axum::http::HeaderMap;
use axum::Json;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use chrono::{DateTime, NaiveDate, TimeZone, Utc};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sqlx::Row;
use uuid::Uuid;

use crate::auth::require_account;
use crate::error::{ApiError, ApiResult};
use crate::state::AppState;

#[derive(Debug, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct UsageQuery {
    #[serde(default)]
    pub from: Option<String>,
    #[serde(default)]
    pub to: Option<String>,
    #[serde(default)]
    pub model: Option<String>,
    #[serde(default)]
    pub provider: Option<String>,
    #[serde(default)]
    pub status: Option<String>,
    #[serde(default)]
    pub limit: Option<i64>,
    #[serde(default)]
    pub cursor: Option<String>,
    #[serde(default)]
    pub group_by: Option<String>,
}

#[derive(Debug, Clone)]
struct Filters {
    from: Option<DateTime<Utc>>,
    to: Option<DateTime<Utc>>,
    model: Option<String>,
    provider: Option<String>,
    status: Option<String>,
}

#[derive(Debug, Clone)]
struct UsageCursor {
    created_at: DateTime<Utc>,
    id: Uuid,
}

fn parse_time(raw: &str, as_end: bool) -> ApiResult<DateTime<Utc>> {
    let trimmed = raw.trim();
    if let Ok(value) = DateTime::parse_from_rfc3339(trimmed) {
        return Ok(value.with_timezone(&Utc));
    }
    if let Ok(date) = NaiveDate::parse_from_str(trimmed, "%Y-%m-%d") {
        let naive = date
            .and_hms_opt(0, 0, 0)
            .ok_or_else(|| ApiError::bad_request("invalid_filter", "Data inválida."))?;
        let mut value = Utc.from_utc_datetime(&naive);
        if as_end {
            value += chrono::Duration::days(1);
        }
        return Ok(value);
    }
    if let Ok(ms) = trimmed.parse::<i64>() {
        return DateTime::<Utc>::from_timestamp_millis(ms)
            .ok_or_else(|| ApiError::bad_request("invalid_filter", "Timestamp inválido."));
    }
    Err(ApiError::bad_request(
        "invalid_filter",
        format!("Data inválida: {trimmed} (use RFC3339 ou YYYY-MM-DD)."),
    ))
}

fn parse_filters(query: &UsageQuery) -> ApiResult<Filters> {
    let from = query
        .from
        .as_deref()
        .map(|raw| parse_time(raw, false))
        .transpose()?;
    let to = query
        .to
        .as_deref()
        .map(|raw| parse_time(raw, true))
        .transpose()?;
    if let (Some(from), Some(to)) = (from, to) {
        if from >= to {
            return Err(ApiError::bad_request(
                "invalid_filter",
                "O início do período precisa ser anterior ao fim.",
            ));
        }
        if (to - from) > chrono::Duration::days(366 * 2) {
            return Err(ApiError::bad_request(
                "invalid_filter",
                "Período máximo de 2 anos.",
            ));
        }
    }
    Ok(Filters {
        from,
        to,
        model: query
            .model
            .as_deref()
            .map(str::trim)
            .filter(|value| !value.is_empty())
            .map(str::to_string),
        provider: query
            .provider
            .as_deref()
            .map(str::trim)
            .filter(|value| !value.is_empty())
            .map(str::to_string),
        status: query
            .status
            .as_deref()
            .map(str::trim)
            .filter(|value| !value.is_empty())
            .map(str::to_string),
    })
}

fn encode_cursor(created_at: DateTime<Utc>, id: Uuid) -> String {
    URL_SAFE_NO_PAD.encode(format!("{}|{}", created_at.to_rfc3339(), id))
}

fn decode_cursor(raw: &str) -> ApiResult<UsageCursor> {
    let bytes = URL_SAFE_NO_PAD
        .decode(raw)
        .map_err(|_| ApiError::bad_request("invalid_cursor", "Cursor inválido."))?;
    let text = String::from_utf8(bytes)
        .map_err(|_| ApiError::bad_request("invalid_cursor", "Cursor inválido."))?;
    let (time, id) = text
        .split_once('|')
        .ok_or_else(|| ApiError::bad_request("invalid_cursor", "Cursor inválido."))?;
    let created_at = DateTime::parse_from_rfc3339(time)
        .map_err(|_| ApiError::bad_request("invalid_cursor", "Cursor inválido."))?
        .with_timezone(&Utc);
    let id = Uuid::parse_str(id)
        .map_err(|_| ApiError::bad_request("invalid_cursor", "Cursor inválido."))?;
    Ok(UsageCursor { created_at, id })
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UsageItem {
    pub id: Uuid,
    pub request_id: String,
    pub model_id: String,
    pub upstream_provider: String,
    pub protocol: String,
    pub status: String,
    pub input_tokens: i64,
    pub cache_read_tokens: i64,
    pub cache_write_tokens: i64,
    pub output_tokens: i64,
    pub cost_micros: i64,
    pub usage_estimated: bool,
    pub latency_ms: Option<i64>,
    pub ttft_ms: Option<i64>,
    pub error_code: Option<String>,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UsageTotals {
    pub requests: i64,
    pub failed_requests: i64,
    pub input_tokens: i64,
    pub cache_read_tokens: i64,
    pub cache_write_tokens: i64,
    pub output_tokens: i64,
    pub cost_micros: i64,
}

fn totals_from_row(row: &sqlx::postgres::PgRow) -> ApiResult<UsageTotals> {
    Ok(UsageTotals {
        requests: row
            .try_get("requests")
            .map_err(|error| ApiError::internal(format!("db: {error}")))?,
        failed_requests: row
            .try_get("failed_requests")
            .map_err(|error| ApiError::internal(format!("db: {error}")))?,
        input_tokens: row
            .try_get("input_tokens")
            .map_err(|error| ApiError::internal(format!("db: {error}")))?,
        cache_read_tokens: row
            .try_get("cache_read_tokens")
            .map_err(|error| ApiError::internal(format!("db: {error}")))?,
        cache_write_tokens: row
            .try_get("cache_write_tokens")
            .map_err(|error| ApiError::internal(format!("db: {error}")))?,
        output_tokens: row
            .try_get("output_tokens")
            .map_err(|error| ApiError::internal(format!("db: {error}")))?,
        cost_micros: row
            .try_get("cost_micro_usd")
            .map_err(|error| ApiError::internal(format!("db: {error}")))?,
    })
}

/// `GET /v1/account/usage`.
pub async fn list_usage(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(query): Query<UsageQuery>,
) -> ApiResult<Json<Value>> {
    let auth = require_account(&state, &headers, "usage:read").await?;
    let filters = parse_filters(&query)?;
    let cursor = query
        .cursor
        .as_deref()
        .filter(|value| !value.is_empty())
        .map(decode_cursor)
        .transpose()?;
    let limit = query.limit.unwrap_or(30).clamp(1, 100);
    let cursor_time = cursor.as_ref().map(|cursor| cursor.created_at);
    let cursor_id = cursor.as_ref().map(|cursor| cursor.id);
    let rows = sqlx::query(
        "SELECT id, request_id, model_id, upstream, protocol, status,
                input_tokens, cache_read_tokens, cache_write_tokens, output_tokens,
                cost_micro_usd, usage_estimated, latency_ms, ttft_ms, error_code, created_at
           FROM usage_records
          WHERE user_id = $1
            AND ($2::timestamptz IS NULL OR created_at >= $2)
            AND ($3::timestamptz IS NULL OR created_at < $3)
            AND ($4::text IS NULL OR model_id = $4)
            AND ($5::text IS NULL OR upstream = $5)
            AND ($6::text IS NULL OR status = $6)
            AND ($7::timestamptz IS NULL OR (created_at, id) < ($7::timestamptz, $8::uuid))
          ORDER BY created_at DESC, id DESC
          LIMIT $9",
    )
    .bind(auth.user_id)
    .bind(filters.from)
    .bind(filters.to)
    .bind(&filters.model)
    .bind(&filters.provider)
    .bind(&filters.status)
    .bind(cursor_time)
    .bind(cursor_id)
    .bind(limit + 1)
    .fetch_all(&state.pool)
    .await
    .map_err(|error| ApiError::internal(format!("db: {error}")))?;
    let mut items: Vec<UsageItem> = Vec::with_capacity(rows.len());
    for row in rows.iter().take(limit as usize) {
        items.push(UsageItem {
            id: row.get("id"),
            request_id: row.get("request_id"),
            model_id: row.get("model_id"),
            upstream_provider: row.get("upstream"),
            protocol: row.get("protocol"),
            status: row.get("status"),
            input_tokens: row.get("input_tokens"),
            cache_read_tokens: row.get("cache_read_tokens"),
            cache_write_tokens: row.get("cache_write_tokens"),
            output_tokens: row.get("output_tokens"),
            cost_micros: row.get("cost_micro_usd"),
            usage_estimated: row.get("usage_estimated"),
            latency_ms: row.get("latency_ms"),
            ttft_ms: row.get("ttft_ms"),
            error_code: row.get("error_code"),
            created_at: row.get("created_at"),
        });
    }
    let has_more = rows.len() as i64 > limit;
    let next_cursor = if has_more {
        items
            .last()
            .map(|item| encode_cursor(item.created_at, item.id))
    } else {
        None
    };
    Ok(Json(json!({ "items": items, "nextCursor": next_cursor })))
}

const TOTALS_SELECT: &str = "SELECT COUNT(*)::BIGINT AS requests,
        COUNT(*) FILTER (WHERE status = 'error')::BIGINT AS failed_requests,
        COALESCE(SUM(input_tokens), 0)::BIGINT AS input_tokens,
        COALESCE(SUM(cache_read_tokens), 0)::BIGINT AS cache_read_tokens,
        COALESCE(SUM(cache_write_tokens), 0)::BIGINT AS cache_write_tokens,
        COALESCE(SUM(output_tokens), 0)::BIGINT AS output_tokens,
        COALESCE(SUM(cost_micro_usd), 0)::BIGINT AS cost_micro_usd
   FROM usage_records";

/// `GET /v1/account/usage/summary`.
pub async fn usage_summary(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(query): Query<UsageQuery>,
) -> ApiResult<Json<Value>> {
    let auth = require_account(&state, &headers, "usage:read").await?;
    let filters = parse_filters(&query)?;

    let totals_sql = format!(
        "{TOTALS_SELECT}
          WHERE user_id = $1
            AND ($2::timestamptz IS NULL OR created_at >= $2)
            AND ($3::timestamptz IS NULL OR created_at < $3)
            AND ($4::text IS NULL OR model_id = $4)
            AND ($5::text IS NULL OR upstream = $5)
            AND ($6::text IS NULL OR status = $6)"
    );
    let totals_row = sqlx::query(&totals_sql)
        .bind(auth.user_id)
        .bind(filters.from)
        .bind(filters.to)
        .bind(&filters.model)
        .bind(&filters.provider)
        .bind(&filters.status)
        .fetch_one(&state.pool)
        .await
        .map_err(|error| ApiError::internal(format!("db: {error}")))?;
    let totals = totals_from_row(&totals_row)?;

    let group_by = query.group_by.as_deref().unwrap_or("");
    let key_expression = match group_by {
        "day" => Some("to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD')"),
        "model" => Some("model_id"),
        "provider" => Some("upstream"),
        "" => None,
        other => {
            return Err(ApiError::bad_request(
                "invalid_group_by",
                format!("groupBy inválido: {other} (use day, model ou provider)."),
            ))
        }
    };

    let groups: Vec<Value> = if let Some(key_expr) = key_expression {
        let groups_sql = format!(
            "SELECT {key_expr} AS key,
                    COUNT(*)::BIGINT AS requests,
                    COUNT(*) FILTER (WHERE status = 'error')::BIGINT AS failed_requests,
                    COALESCE(SUM(input_tokens), 0)::BIGINT AS input_tokens,
                    COALESCE(SUM(cache_read_tokens), 0)::BIGINT AS cache_read_tokens,
                    COALESCE(SUM(cache_write_tokens), 0)::BIGINT AS cache_write_tokens,
                    COALESCE(SUM(output_tokens), 0)::BIGINT AS output_tokens,
                    COALESCE(SUM(cost_micro_usd), 0)::BIGINT AS cost_micro_usd
               FROM usage_records
              WHERE user_id = $1
                AND ($2::timestamptz IS NULL OR created_at >= $2)
                AND ($3::timestamptz IS NULL OR created_at < $3)
                AND ($4::text IS NULL OR model_id = $4)
                AND ($5::text IS NULL OR upstream = $5)
                AND ($6::text IS NULL OR status = $6)
              GROUP BY 1
              ORDER BY 1"
        );
        let rows = sqlx::query(&groups_sql)
            .bind(auth.user_id)
            .bind(filters.from)
            .bind(filters.to)
            .bind(&filters.model)
            .bind(&filters.provider)
            .bind(&filters.status)
            .fetch_all(&state.pool)
            .await
            .map_err(|error| ApiError::internal(format!("db: {error}")))?;
        rows.iter()
            .map(|row| {
                let totals = totals_from_row(row)?;
                let key: String = row
                    .try_get("key")
                    .map_err(|error| ApiError::internal(format!("db: {error}")))?;
                Ok(json!({
                    "key": key,
                    "requests": totals.requests,
                    "failedRequests": totals.failed_requests,
                    "inputTokens": totals.input_tokens,
                    "cacheReadTokens": totals.cache_read_tokens,
                    "cacheWriteTokens": totals.cache_write_tokens,
                    "outputTokens": totals.output_tokens,
                    "costMicros": totals.cost_micros,
                }))
            })
            .collect::<ApiResult<Vec<Value>>>()?
    } else {
        Vec::new()
    };

    Ok(Json(json!({
        "totals": totals,
        "groups": groups,
        "groupBy": if group_by.is_empty() { Value::Null } else { json!(group_by) },
        "from": filters.from,
        "to": filters.to,
    })))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_iso_and_date_filters() {
        let from = parse_time("2026-12-01", false).unwrap();
        assert_eq!(from.to_rfc3339(), "2026-12-01T00:00:00+00:00");
        let to = parse_time("2026-12-01", true).unwrap();
        assert_eq!(to.to_rfc3339(), "2026-12-02T00:00:00+00:00");
        let iso = parse_time("2026-12-23T10:30:00Z", false).unwrap();
        assert_eq!(iso.timestamp(), 1_798_021_800);
        assert!(parse_time("banana", false).is_err());
    }

    #[test]
    fn cursor_round_trips() {
        let id = Uuid::new_v4();
        let now = Utc::now();
        let cursor = decode_cursor(&encode_cursor(now, id)).unwrap();
        assert_eq!(cursor.id, id);
        assert_eq!(cursor.created_at.timestamp(), now.timestamp());
        assert!(decode_cursor("bad").is_err());
    }

    #[test]
    fn period_validation_rejects_inverted_and_huge_ranges() {
        let inverted = UsageQuery {
            from: Some("2026-12-10".into()),
            to: Some("2026-12-01".into()),
            ..Default::default()
        };
        assert!(parse_filters(&inverted).is_err());
        let too_long = UsageQuery {
            from: Some("2020-01-01".into()),
            to: Some("2026-01-01".into()),
            ..Default::default()
        };
        assert!(parse_filters(&too_long).is_err());
    }
}
