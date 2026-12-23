//! Catalog synchronization orchestration: fetch each configured upstream from
//! its official models API, price it with the models.dev catalog (the same
//! source the app uses) and atomically replace that upstream's models and
//! prices while preserving the last good snapshot on failure.

use std::collections::HashMap;
use std::time::Duration;

use chrono::{DateTime, Days, TimeZone, Utc};
use chrono_tz::Tz;
use serde_json::json;
use sqlx::{PgPool, Row};

use crate::config::Config;
use crate::models::models_dev::{fetch_models_dev, ModelsDevCatalog};
use crate::models::upstreams::fetch_upstream;
use crate::state::AppState;

#[derive(Debug, Clone)]
pub struct SyncReport {
    pub upstream: String,
    pub ok: bool,
    pub models_seen: usize,
    pub prices_seen: usize,
    pub models_upserted: usize,
    pub error: Option<String>,
}

fn resolve_public_id(
    upstream: &str,
    model_id: &str,
    by_pair: &HashMap<(String, String), String>,
    owners: &mut HashMap<String, String>,
) -> String {
    if let Some(existing) = by_pair.get(&(upstream.to_string(), model_id.to_string())) {
        return existing.clone();
    }
    let preferred = model_id.to_string();
    let mut candidate = match owners.get(&preferred) {
        Some(owner) if owner != upstream => format!("{upstream}-{preferred}"),
        _ => preferred,
    };
    let mut suffix = 2;
    while let Some(owner) = owners.get(&candidate) {
        if owner == upstream && by_pair.get(&(upstream.to_string(), model_id.to_string())).is_some() {
            break;
        }
        candidate = format!("{upstream}-{model_id}-{suffix}");
        suffix += 1;
    }
    owners.insert(candidate.clone(), upstream.to_string());
    candidate
}

/// Synchronizes every upstream that has an API key configured. Failures are
/// recorded per upstream and never delete the last successful snapshot.
///
/// The models.dev catalog is fetched once per run (credential-free, like the
/// app's catalog sync) and shared by every upstream as its price source.
pub async fn sync_all(pool: &PgPool, http: &reqwest::Client, config: &Config) -> Vec<SyncReport> {
    let has_keyed_upstream = config
        .upstreams
        .iter()
        .any(|upstream| config.upstream_key(&upstream.id).is_some());
    let models_dev = if has_keyed_upstream {
        match fetch_models_dev(http, &config.models_dev_url).await {
            Ok(catalog) => Some(catalog),
            Err(error) => {
                tracing::warn!(
                    error = %format!("{error:#}"),
                    url = %config.models_dev_url,
                    "models.dev indisponível; usando apenas preços inline das APIs oficiais"
                );
                None
            }
        }
    } else {
        None
    };
    let mut reports = Vec::new();
    for upstream in &config.upstreams {
        let Some(api_key) = config.upstream_key(&upstream.id) else {
            tracing::debug!(upstream = %upstream.id, "sync ignorado: API key ausente");
            continue;
        };
        let report = sync_one(pool, http, upstream, api_key, models_dev.as_ref()).await;
        if report.ok {
            tracing::info!(
                upstream = %report.upstream,
                seen = report.models_seen,
                priced = report.prices_seen,
                upserted = report.models_upserted,
                "catálogo sincronizado"
            );
        } else {
            tracing::warn!(
                upstream = %report.upstream,
                error = report.error.as_deref().unwrap_or(""),
                "sync do catálogo falhou; snapshot anterior preservado"
            );
        }
        reports.push(report);
    }
    reports
}

async fn record_run(
    pool: &PgPool,
    upstream: &str,
    started_at: chrono::DateTime<Utc>,
    status: &str,
    error: Option<&str>,
    models_seen: usize,
    prices_seen: usize,
    source_urls: &[String],
) {
    let source_urls = serde_json::to_value(source_urls).unwrap_or_else(|_| json!([]));
    let _ = sqlx::query(
        "INSERT INTO model_sync_runs
            (upstream, started_at, finished_at, status, error, models_seen, prices_seen, source_urls)
         VALUES ($1, $2, now(), $3, $4, $5, $6, $7)",
    )
    .bind(upstream)
    .bind(started_at)
    .bind(status)
    .bind(error)
    .bind(models_seen as i32)
    .bind(prices_seen as i32)
    .bind(source_urls)
    .execute(pool)
    .await;
}

pub async fn sync_one(
    pool: &PgPool,
    http: &reqwest::Client,
    upstream: &crate::config::UpstreamConfig,
    api_key: &str,
    models_dev: Option<&ModelsDevCatalog>,
) -> SyncReport {
    let started_at = Utc::now();
    let fetch = match fetch_upstream(http, upstream, api_key, models_dev).await {
        Ok(fetch) => fetch,
        Err(error) => {
            let message = format!("{error:#}");
            record_run(
                pool,
                &upstream.id,
                started_at,
                "error",
                Some(&message),
                0,
                0,
                &[],
            )
            .await;
            return SyncReport {
                upstream: upstream.id.clone(),
                ok: false,
                models_seen: 0,
                prices_seen: 0,
                models_upserted: 0,
                error: Some(message),
            };
        }
    };

    let outcome = persist_snapshot(pool, &upstream.id, &fetch).await;
    match outcome {
        Ok(upserted) => {
            record_run(
                pool,
                &upstream.id,
                started_at,
                "ok",
                None,
                fetch.models_seen,
                fetch.prices_seen,
                &fetch.source_urls,
            )
            .await;
            SyncReport {
                upstream: upstream.id.clone(),
                ok: true,
                models_seen: fetch.models_seen,
                prices_seen: fetch.prices_seen,
                models_upserted: upserted,
                error: None,
            }
        }
        Err(error) => {
            let message = format!("{error:#}");
            record_run(
                pool,
                &upstream.id,
                started_at,
                "error",
                Some(&message),
                fetch.models_seen,
                fetch.prices_seen,
                &fetch.source_urls,
            )
            .await;
            SyncReport {
                upstream: upstream.id.clone(),
                ok: false,
                models_seen: fetch.models_seen,
                prices_seen: fetch.prices_seen,
                models_upserted: 0,
                error: Some(message),
            }
        }
    }
}

async fn persist_snapshot(
    pool: &PgPool,
    upstream_id: &str,
    fetch: &crate::models::upstreams::UpstreamFetch,
) -> anyhow::Result<usize> {
    let mut tx = pool.begin().await?;
    let rows = sqlx::query("SELECT public_id, upstream, upstream_model FROM upstream_models")
        .fetch_all(&mut *tx)
        .await?;
    let mut by_pair: HashMap<(String, String), String> = HashMap::new();
    let mut owners: HashMap<String, String> = HashMap::new();
    for row in rows {
        let public_id: String = row.try_get("public_id")?;
        let upstream: String = row.try_get("upstream")?;
        let upstream_model: String = row.try_get("upstream_model")?;
        by_pair.insert((upstream.clone(), upstream_model), public_id.clone());
        owners.insert(public_id, upstream);
    }

    // A failed/partial payload must never delete the last good snapshot: we only
    // disable models absent from a *successful* fetch, inside this transaction.
    sqlx::query("UPDATE upstream_models SET enabled = FALSE WHERE upstream = $1")
        .bind(upstream_id)
        .execute(&mut *tx)
        .await?;

    let mut upserted = 0usize;
    for model in &fetch.models {
        let public_id = resolve_public_id(
            &model.upstream,
            &model.upstream_model,
            &by_pair,
            &mut owners,
        );
        by_pair.insert(
            (model.upstream.clone(), model.upstream_model.clone()),
            public_id.clone(),
        );
        let result = sqlx::query(
            "INSERT INTO upstream_models
                (public_id, upstream, upstream_model, display_name, family, protocols,
                 reasoning, reasoning_options, attachment, modalities, context_window,
                 max_output, description, tags, status, enabled, raw, synced_at)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,TRUE,$16,now())
             ON CONFLICT (public_id) DO UPDATE SET
                upstream = EXCLUDED.upstream,
                upstream_model = EXCLUDED.upstream_model,
                display_name = EXCLUDED.display_name,
                family = EXCLUDED.family,
                protocols = EXCLUDED.protocols,
                reasoning = EXCLUDED.reasoning,
                reasoning_options = EXCLUDED.reasoning_options,
                attachment = EXCLUDED.attachment,
                modalities = EXCLUDED.modalities,
                context_window = EXCLUDED.context_window,
                max_output = EXCLUDED.max_output,
                description = EXCLUDED.description,
                tags = EXCLUDED.tags,
                status = EXCLUDED.status,
                enabled = TRUE,
                raw = EXCLUDED.raw,
                synced_at = now()
             WHERE upstream_models.upstream = EXCLUDED.upstream",
        )
        .bind(&public_id)
        .bind(&model.upstream)
        .bind(&model.upstream_model)
        .bind(&model.display_name)
        .bind(&model.family)
        .bind(&model.protocols)
        .bind(model.reasoning)
        .bind(&model.reasoning_options)
        .bind(model.attachment)
        .bind(&model.modalities)
        .bind(model.context_window as i32)
        .bind(model.max_output as i32)
        .bind(&model.description)
        .bind(&model.tags)
        .bind(&model.status)
        .bind(&model.raw)
        .execute(&mut *tx)
        .await?;
        if result.rows_affected() == 0 {
            tracing::warn!(
                upstream = %model.upstream,
                public_id = %public_id,
                "colisão de public_id com outro upstream; modelo ignorado"
            );
            continue;
        }
        let cost = serde_json::to_value(&model.cost)?;
        sqlx::query(
            "INSERT INTO model_prices (public_id, currency, cost, source_url, fetched_at)
             VALUES ($1, 'USD', $2, $3, now())
             ON CONFLICT (public_id) DO UPDATE SET
                cost = EXCLUDED.cost,
                source_url = EXCLUDED.source_url,
                fetched_at = now()",
        )
        .bind(&public_id)
        .bind(cost)
        .bind(&model.price_source)
        .execute(&mut *tx)
        .await?;
        upserted += 1;
    }
    tx.commit().await?;
    Ok(upserted)
}

/// Daily schedule of the catalog sync: `hour:00` in `timezone`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct SyncSchedule {
    pub hour: u32,
    pub timezone: Tz,
}

impl SyncSchedule {
    pub fn new(hour: u32, timezone: Tz) -> Self {
        Self {
            hour: hour.min(23),
            timezone,
        }
    }

    /// Next scheduled moment strictly after `now`.
    pub fn next(&self, now: DateTime<Utc>) -> DateTime<Utc> {
        let local_now = now.with_timezone(&self.timezone);
        let today = local_now.date_naive();
        for offset in 0..=2 {
            let date = today + Days::new(offset);
            let Some(naive) = date.and_hms_opt(self.hour, 0, 0) else {
                continue;
            };
            let Some(local) = self.timezone.from_local_datetime(&naive).earliest() else {
                continue;
            };
            let candidate = local.with_timezone(&Utc);
            if candidate > now {
                return candidate;
            }
        }
        now + chrono::Duration::hours(24)
    }

    /// Most recent scheduled moment at or before `now`.
    pub fn previous(&self, now: DateTime<Utc>) -> DateTime<Utc> {
        let local_now = now.with_timezone(&self.timezone);
        let today = local_now.date_naive();
        for offset in 0..=2 {
            let date = today - Days::new(offset);
            let Some(naive) = date.and_hms_opt(self.hour, 0, 0) else {
                continue;
            };
            let Some(local) = self.timezone.from_local_datetime(&naive).earliest() else {
                continue;
            };
            let candidate = local.with_timezone(&Utc);
            if candidate <= now {
                return candidate;
            }
        }
        now - chrono::Duration::hours(24)
    }
}

async fn last_successful_sync(pool: &PgPool) -> Option<DateTime<Utc>> {
    sqlx::query_scalar::<_, Option<DateTime<Utc>>>(
        "SELECT MAX(finished_at) FROM model_sync_runs WHERE status = 'ok'",
    )
    .fetch_one(pool)
    .await
    .ok()
    .flatten()
}

async fn sync_once(state: &AppState) {
    let reports = sync_all(&state.pool, &state.http, &state.config).await;
    if reports.is_empty() {
        tracing::info!("nenhum upstream com API key configurada; sync de catálogo ocioso");
    }
}

/// Background loop started by the server: updates the catalog (model lists and
/// prices) once a day at `catalog_sync_hour` in `catalog_sync_tz` — by default
/// 20:00 (8 PM) in `America/Sao_Paulo`.
///
/// On startup it runs immediately only when there is no successful sync after
/// the previous scheduled slot (first boot or a missed run), so a fresh deploy
/// gets a catalog without waiting for 20:00; otherwise it waits for the next
/// slot and runs once a day.
pub fn spawn_sync_loop(state: AppState) {
    tokio::spawn(async move {
        let schedule = SyncSchedule::new(state.config.catalog_sync_hour, state.config.catalog_sync_tz);
        let now = Utc::now();
        let previous = schedule.previous(now);
        let last_ok = last_successful_sync(&state.pool).await;
        let needs_catch_up = match last_ok {
            Some(last_ok) => last_ok < previous,
            None => true,
        };
        if needs_catch_up {
            tracing::info!(
                hour = schedule.hour,
                timezone = %schedule.timezone,
                "sync diário do catálogo: executando agora (primeiro boot ou slot anterior perdido)"
            );
            sync_once(&state).await;
        }
        loop {
            let now = Utc::now();
            let next = schedule.next(now);
            let wait = (next - now)
                .to_std()
                .unwrap_or_else(|_| Duration::from_secs(60));
            tracing::info!(
                next_run = %next.to_rfc3339(),
                hour = schedule.hour,
                timezone = %schedule.timezone,
                "próximo sync diário do catálogo agendado"
            );
            tokio::time::sleep(wait).await;
            sync_once(&state).await;
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    fn utc(year: i32, month: u32, day: u32, hour: u32, minute: u32) -> DateTime<Utc> {
        Utc.with_ymd_and_hms(year, month, day, hour, minute, 0)
            .single()
            .expect("data válida")
    }

    #[test]
    fn daily_schedule_defaults_to_twenty_hundred_in_sao_paulo() {
        let schedule = SyncSchedule::new(20, chrono_tz::America::Sao_Paulo);
        // 22:00 UTC = 19:00 em São Paulo → próximo slot às 20:00 locais (23:00 UTC).
        assert_eq!(schedule.next(utc(2026, 12, 23, 22, 0)), utc(2026, 12, 23, 23, 0));
        // 23:00 UTC = 20:00 locais (no slot) → o próximo é o dia seguinte.
        assert_eq!(schedule.next(utc(2026, 12, 23, 23, 0)), utc(2026, 12, 24, 23, 0));
        assert_eq!(schedule.previous(utc(2026, 12, 23, 23, 0)), utc(2026, 12, 23, 23, 0));
        assert_eq!(schedule.previous(utc(2026, 12, 24, 22, 59)), utc(2026, 12, 23, 23, 0));
    }

    #[test]
    fn daily_schedule_respects_utc_and_daylight_saving() {
        let utc_schedule = SyncSchedule::new(20, chrono_tz::UTC);
        assert_eq!(utc_schedule.next(utc(2026, 12, 23, 19, 59)), utc(2026, 12, 23, 20, 0));
        assert_eq!(utc_schedule.next(utc(2026, 12, 23, 20, 0)), utc(2026, 12, 24, 20, 0));
        assert_eq!(utc_schedule.previous(utc(2026, 12, 23, 20, 0)), utc(2026, 12, 23, 20, 0));
        assert_eq!(utc_schedule.previous(utc(2026, 12, 23, 19, 59)), utc(2026, 12, 22, 20, 0));

        // Nova York: 7/3 20:00 EST = 01:00 UTC (8/3); 8/3 20:00 EDT = 00:00 UTC (9/3).
        let new_york = SyncSchedule::new(20, chrono_tz::America::New_York);
        assert_eq!(new_york.next(utc(2026, 3, 7, 22, 0)), utc(2026, 3, 8, 1, 0));
        assert_eq!(new_york.next(utc(2026, 3, 8, 12, 0)), utc(2026, 3, 9, 0, 0));
        assert_eq!(new_york.previous(utc(2026, 3, 8, 12, 0)), utc(2026, 3, 8, 1, 0));
    }
}
