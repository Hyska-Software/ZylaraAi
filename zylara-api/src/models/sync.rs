//! Catalog synchronization orchestration.
//!
//! Two independent daily jobs, scheduled by `spawn_sync_loop`:
//! - **catalog** (default 19:00): official models APIs + models.dev metadata →
//!   upserts `upstream_models` (availability, capabilities, enabled flag);
//! - **prices** (default 20:00): models.dev costs → upserts `model_prices`
//!   (inline `cost`/`pricing` kept in `upstream_models.raw` is the fallback
//!   when models.dev has no price for a model).
//!
//! Each job is atomic per upstream and preserves the last good snapshot on
//! failure. `sync_all` runs both in sequence (CLI and tests) and merges the
//! reports per upstream.

use std::collections::HashMap;
use std::time::Duration;

use chrono::{DateTime, Days, TimeZone, Utc};
use chrono_tz::Tz;
use serde_json::{json, Value};
use sqlx::{PgPool, Row};

use crate::config::{Config, UpstreamConfig};
use crate::models::models_dev::{fetch_models_dev, ModelsDevCatalog};
use crate::models::registry::CostInfo;
use crate::models::upstreams::{fetch_upstream, parse_cost_entry, UpstreamFetch};
use crate::state::AppState;

pub const SYNC_KIND_CATALOG: &str = "catalog";
pub const SYNC_KIND_PRICES: &str = "prices";

#[derive(Debug, Clone)]
pub struct SyncReport {
    pub upstream: String,
    pub ok: bool,
    pub models_seen: usize,
    pub prices_seen: usize,
    pub models_upserted: usize,
    pub error: Option<String>,
}

impl SyncReport {
    fn failed(upstream: &str, error: String, models_seen: usize) -> Self {
        Self {
            upstream: upstream.to_string(),
            ok: false,
            models_seen,
            prices_seen: 0,
            models_upserted: 0,
            error: Some(error),
        }
    }

    fn empty(upstream: &str) -> Self {
        Self {
            upstream: upstream.to_string(),
            ok: true,
            models_seen: 0,
            prices_seen: 0,
            models_upserted: 0,
            error: None,
        }
    }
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

async fn load_models_dev(http: &reqwest::Client, config: &Config) -> Option<ModelsDevCatalog> {
    match fetch_models_dev(http, &config.models_dev_url).await {
        Ok(catalog) => Some(catalog),
        Err(error) => {
            tracing::warn!(
                error = %format!("{error:#}"),
                url = %config.models_dev_url,
                "models.dev indisponível"
            );
            None
        }
    }
}

/// Inline `cost`/`pricing` from the stored official model entry (fallback price
/// used only when models.dev has no cost for the model).
fn inline_price_from_raw(raw: &Value) -> Option<CostInfo> {
    let object = raw.as_object()?;
    if !object.contains_key("cost") && !object.contains_key("pricing") {
        return None;
    }
    parse_cost_entry(raw).filter(|cost| cost.validate().is_ok())
}

fn log_report(job: &str, report: &SyncReport) {
    if report.ok {
        tracing::info!(
            job,
            upstream = %report.upstream,
            seen = report.models_seen,
            priced = report.prices_seen,
            upserted = report.models_upserted,
            "sync diário concluído"
        );
    } else {
        tracing::warn!(
            job,
            upstream = %report.upstream,
            error = report.error.as_deref().unwrap_or(""),
            "sync diário falhou; snapshot anterior preservado"
        );
    }
}

async fn record_run(
    pool: &PgPool,
    upstream: &str,
    kind: &str,
    started_at: DateTime<Utc>,
    status: &str,
    error: Option<&str>,
    models_seen: usize,
    prices_seen: usize,
    source_urls: &[String],
) {
    let source_urls = serde_json::to_value(source_urls).unwrap_or_else(|_| json!([]));
    let _ = sqlx::query(
        "INSERT INTO model_sync_runs
            (upstream, kind, started_at, finished_at, status, error, models_seen, prices_seen, source_urls)
         VALUES ($1, $2, $3, now(), $4, $5, $6, $7, $8)",
    )
    .bind(upstream)
    .bind(kind)
    .bind(started_at)
    .bind(status)
    .bind(error)
    .bind(models_seen as i32)
    .bind(prices_seen as i32)
    .bind(source_urls)
    .execute(pool)
    .await;
}

/* ------------------------------------------------------------------ */
/* Catalog job (models)                                                */
/* ------------------------------------------------------------------ */

/// Daily models job: updates `upstream_models` from the official models APIs,
/// enriched with models.dev metadata (name, limits, reasoning, modalities).
/// Models.dev prices are not written here — the price job does that. Models
/// absent from the official list are disabled; failures preserve the snapshot.
pub async fn sync_catalog(pool: &PgPool, http: &reqwest::Client, config: &Config) -> Vec<SyncReport> {
    let has_keyed_upstream = config
        .upstreams
        .iter()
        .any(|upstream| config.upstream_key(&upstream.id).is_some());
    let models_dev = if has_keyed_upstream {
        load_models_dev(http, config).await
    } else {
        None
    };
    let mut reports = Vec::new();
    for upstream in &config.upstreams {
        let Some(api_key) = config.upstream_key(&upstream.id) else {
            tracing::debug!(upstream = %upstream.id, "sync do catálogo ignorado: API key ausente");
            continue;
        };
        let report = sync_catalog_one(pool, http, upstream, api_key, models_dev.as_ref()).await;
        log_report("catálogo", &report);
        reports.push(report);
    }
    if reports.is_empty() {
        tracing::info!("sync do catálogo ocioso: nenhum upstream com API key configurada");
    }
    reports
}

async fn sync_catalog_one(
    pool: &PgPool,
    http: &reqwest::Client,
    upstream: &UpstreamConfig,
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
                SYNC_KIND_CATALOG,
                started_at,
                "error",
                Some(&message),
                0,
                0,
                &[],
            )
            .await;
            return SyncReport::failed(&upstream.id, message, 0);
        }
    };

    match persist_catalog(pool, upstream, &fetch).await {
        Ok(upserted) => {
            record_run(
                pool,
                &upstream.id,
                SYNC_KIND_CATALOG,
                started_at,
                "ok",
                None,
                fetch.models_seen,
                0,
                &fetch.source_urls,
            )
            .await;
            SyncReport {
                upstream: upstream.id.clone(),
                ok: true,
                models_seen: fetch.models_seen,
                prices_seen: 0,
                models_upserted: upserted,
                error: None,
            }
        }
        Err(error) => {
            let message = format!("{error:#}");
            record_run(
                pool,
                &upstream.id,
                SYNC_KIND_CATALOG,
                started_at,
                "error",
                Some(&message),
                fetch.models_seen,
                0,
                &fetch.source_urls,
            )
            .await;
            SyncReport::failed(&upstream.id, message, fetch.models_seen)
        }
    }
}

/// Replaces the upstream's catalog snapshot inside one transaction. Prices are
/// left untouched (owned by the price job).
async fn persist_catalog(
    pool: &PgPool,
    upstream: &UpstreamConfig,
    fetch: &UpstreamFetch,
) -> anyhow::Result<usize> {
    let mut tx = pool.begin().await?;
    let rows = sqlx::query("SELECT public_id, upstream, upstream_model FROM upstream_models")
        .fetch_all(&mut *tx)
        .await?;
    let mut by_pair: HashMap<(String, String), String> = HashMap::new();
    let mut owners: HashMap<String, String> = HashMap::new();
    for row in rows {
        let public_id: String = row.try_get("public_id")?;
        let upstream_id: String = row.try_get("upstream")?;
        let upstream_model: String = row.try_get("upstream_model")?;
        by_pair.insert((upstream_id.clone(), upstream_model), public_id.clone());
        owners.insert(public_id, upstream_id);
    }

    // A failed/partial payload must never delete the last good snapshot: we only
    // disable models absent from a *successful* fetch, inside this transaction.
    sqlx::query("UPDATE upstream_models SET enabled = FALSE WHERE upstream = $1")
        .bind(&upstream.id)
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
        upserted += 1;
    }
    tx.commit().await?;
    Ok(upserted)
}

/* ------------------------------------------------------------------ */
/* Prices job (models.dev)                                             */
/* ------------------------------------------------------------------ */

/// Daily prices job: refreshes `model_prices` from the models.dev catalog (same
/// source as the app) for every enabled model in `upstream_models`. Models not
/// priced by models.dev fall back to the inline `cost`/`pricing` kept in
/// `upstream_models.raw`; models with neither keep their last stored price.
/// Doesn't need upstream API keys. A models.dev failure records an error run and
/// preserves the previous prices.
pub async fn sync_prices(pool: &PgPool, http: &reqwest::Client, config: &Config) -> Vec<SyncReport> {
    let models_dev = load_models_dev(http, config).await;
    let mut reports = Vec::new();
    for upstream in &config.upstreams {
        let report = sync_prices_one(
            pool,
            upstream,
            models_dev.as_ref(),
            &config.models_dev_url,
            config.price_max_change_factor,
        )
        .await;
        if report.ok && report.models_seen == 0 {
            continue; // no enabled catalog models for this upstream yet
        }
        log_report("preços", &report);
        reports.push(report);
    }
    reports
}

/// Rejects abrupt price swings (including a positive price turning free) so a
/// compromised public feed cannot silently zero out or inflate billing.
fn price_anomaly(old: &CostInfo, new: &CostInfo, max_factor: f64) -> bool {
    let pairs = [
        (old.input, new.input),
        (old.output, new.output),
        (old.cache_read.unwrap_or(old.input), new.cache_read.unwrap_or(new.input)),
        (
            old.cache_write.unwrap_or(old.input),
            new.cache_write.unwrap_or(new.input),
        ),
    ];
    for (previous, next) in pairs {
        if previous > 0.0 {
            if next <= 0.0 || next / previous > max_factor || previous / next > max_factor {
                return true;
            }
        } else if next > 0.0 {
            return true;
        }
    }
    false
}

async fn sync_prices_one(
    pool: &PgPool,
    upstream: &UpstreamConfig,
    models_dev: Option<&ModelsDevCatalog>,
    models_dev_url: &str,
    max_change_factor: f64,
) -> SyncReport {
    let started_at = Utc::now();
    let rows: Vec<(String, String, Value)> = match sqlx::query_as(
        "SELECT public_id, upstream_model, raw FROM upstream_models
          WHERE upstream = $1 AND enabled = TRUE
          ORDER BY public_id",
    )
    .bind(&upstream.id)
    .fetch_all(pool)
    .await
    {
        Ok(rows) => rows,
        Err(error) => {
            let message = format!("db: {error}");
            record_run(
                pool,
                &upstream.id,
                SYNC_KIND_PRICES,
                started_at,
                "error",
                Some(&message),
                0,
                0,
                &[],
            )
            .await;
            return SyncReport::failed(&upstream.id, message, 0);
        }
    };
    let checked = rows.len();
    if checked == 0 {
        return SyncReport::empty(&upstream.id);
    }
    let Some(catalog) = models_dev else {
        let message = format!(
            "models.dev indisponível ({models_dev_url}); preços anteriores preservados"
        );
        record_run(
            pool,
            &upstream.id,
            SYNC_KIND_PRICES,
            started_at,
            "error",
            Some(&message),
            checked,
            0,
            &[],
        )
        .await;
        return SyncReport::failed(&upstream.id, message, checked);
    };
    let provider = upstream.models_dev_provider();
    let Some(bucket) = catalog.provider(provider) else {
        let message = format!(
            "models.dev sem o provedor `{provider}`; preços anteriores preservados"
        );
        record_run(
            pool,
            &upstream.id,
            SYNC_KIND_PRICES,
            started_at,
            "error",
            Some(&message),
            checked,
            0,
            &[],
        )
        .await;
        return SyncReport::failed(&upstream.id, message, checked);
    };

    let source_url = catalog.source_url().to_string();
    let mut updated = 0usize;
    let mut anomalies = 0usize;
    let outcome: anyhow::Result<()> = async {
        let mut tx = pool.begin().await?;
        for (public_id, upstream_model, raw) in &rows {
            let resolved = match bucket.get(upstream_model).and_then(|model| model.cost.clone()) {
                Some(cost) => Some((cost, source_url.clone())),
                None => inline_price_from_raw(raw).map(|cost| (cost, upstream.models_url.clone())),
            };
            let Some((cost, source)) = resolved else {
                continue;
            };
            if let Err(error) = cost.validate() {
                tracing::warn!(
                    upstream = %upstream.id,
                    model = %upstream_model,
                    "preço inválido ignorado: {error}"
                );
                continue;
            }
            let previous: Option<(Value,)> = sqlx::query_as(
                "SELECT cost FROM model_prices WHERE public_id = $1",
            )
            .bind(public_id)
            .fetch_optional(&mut *tx)
            .await?;
            if let Some((old_value,)) = previous {
                if let Ok(old_cost) = serde_json::from_value::<CostInfo>(old_value) {
                    if price_anomaly(&old_cost, &cost, max_change_factor) {
                        anomalies += 1;
                        tracing::warn!(
                            upstream = %upstream.id,
                            model = %upstream_model,
                            factor = max_change_factor,
                            "preço anômalo ignorado; último preço preservado"
                        );
                        continue;
                    }
                }
            }
            let cost_value = serde_json::to_value(&cost)?;
            sqlx::query(
                "INSERT INTO model_prices (public_id, currency, cost, source_url, fetched_at)
                 VALUES ($1, 'USD', $2, $3, now())
                 ON CONFLICT (public_id) DO UPDATE SET
                    currency = 'USD',
                    cost = EXCLUDED.cost,
                    source_url = EXCLUDED.source_url,
                    fetched_at = now()",
            )
            .bind(public_id)
            .bind(cost_value)
            .bind(source)
            .execute(&mut *tx)
            .await?;
            updated += 1;
        }
        tx.commit().await?;
        Ok(())
    }
    .await;

    match outcome {
        Ok(()) => {
            let anomaly_message = (anomalies > 0).then(|| {
                format!(
                    "{anomalies} preço(s) anômalo(s) ignorado(s) (fator máximo {max_change_factor}x); último preço preservado"
                )
            });
            record_run(
                pool,
                &upstream.id,
                SYNC_KIND_PRICES,
                started_at,
                if anomalies > 0 { "error" } else { "ok" },
                anomaly_message.as_deref(),
                checked,
                updated,
                &[source_url],
            )
            .await;
            SyncReport {
                upstream: upstream.id.clone(),
                ok: anomalies == 0,
                models_seen: checked,
                prices_seen: updated,
                models_upserted: 0,
                error: anomaly_message,
            }
        }
        Err(error) => {
            let message = format!("{error:#}");
            record_run(
                pool,
                &upstream.id,
                SYNC_KIND_PRICES,
                started_at,
                "error",
                Some(&message),
                checked,
                0,
                &[source_url],
            )
            .await;
            SyncReport::failed(&upstream.id, message, checked)
        }
    }
}

/* ------------------------------------------------------------------ */
/* Full sync (CLI + tests)                                             */
/* ------------------------------------------------------------------ */

/// Full sync used by the CLI (`sync-models` / `--sync-models-only`) and tests:
/// runs the catalog job and then the prices job, merging reports per upstream.
pub async fn sync_all(pool: &PgPool, http: &reqwest::Client, config: &Config) -> Vec<SyncReport> {
    let catalog_reports = sync_catalog(pool, http, config).await;
    let price_reports = sync_prices(pool, http, config).await;
    let mut prices: HashMap<String, SyncReport> = price_reports
        .into_iter()
        .map(|report| (report.upstream.clone(), report))
        .collect();
    catalog_reports
        .into_iter()
        .map(|catalog| match prices.remove(&catalog.upstream) {
            Some(price) => SyncReport {
                upstream: catalog.upstream,
                ok: catalog.ok && price.ok,
                models_seen: catalog.models_seen,
                prices_seen: catalog.prices_seen + price.prices_seen,
                models_upserted: catalog.models_upserted,
                error: catalog.error.or(price.error),
            },
            None => catalog,
        })
        .collect()
}

/* ------------------------------------------------------------------ */
/* Daily schedule                                                      */
/* ------------------------------------------------------------------ */

/// Daily schedule of a sync job: `hour:00` in `timezone`.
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

/// The two daily jobs. The catalog (models) runs first, then prices.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum DailyJob {
    Catalog,
    Prices,
}

impl DailyJob {
    fn kind(self) -> &'static str {
        match self {
            DailyJob::Catalog => SYNC_KIND_CATALOG,
            DailyJob::Prices => SYNC_KIND_PRICES,
        }
    }

    fn label(self) -> &'static str {
        match self {
            DailyJob::Catalog => "catálogo (modelos)",
            DailyJob::Prices => "preços (models.dev)",
        }
    }

    fn schedule(self, config: &Config) -> SyncSchedule {
        let hour = match self {
            DailyJob::Catalog => config.catalog_sync_hour,
            DailyJob::Prices => config.price_sync_hour,
        };
        SyncSchedule::new(hour, config.sync_tz)
    }
}

async fn last_successful_sync(pool: &PgPool, kind: &str) -> Option<DateTime<Utc>> {
    sqlx::query_scalar::<_, Option<DateTime<Utc>>>(
        "SELECT MAX(finished_at) FROM model_sync_runs WHERE status = 'ok' AND kind = $1",
    )
    .bind(kind)
    .fetch_one(pool)
    .await
    .ok()
    .flatten()
}

async fn needs_catch_up(state: &AppState, job: DailyJob, schedule: &SyncSchedule) -> bool {
    let previous = schedule.previous(Utc::now());
    match last_successful_sync(&state.pool, job.kind()).await {
        Some(last_ok) => last_ok < previous,
        None => true,
    }
}

async fn run_job(state: &AppState, job: DailyJob) {
    let reports = match job {
        DailyJob::Catalog => sync_catalog(&state.pool, &state.http, &state.config).await,
        DailyJob::Prices => sync_prices(&state.pool, &state.http, &state.config).await,
    };
    if reports.is_empty() {
        tracing::info!(
            job = job.label(),
            "sync diário ocioso: nenhum upstream com chave/catálogo"
        );
    }
}

/// Background loop started by the server with two daily jobs:
/// - catalog (models): `catalog_sync_hour`, default 19:00 (7 PM);
/// - prices (models.dev): `price_sync_hour`, default 20:00 (8 PM);
/// both in `sync_tz` (default `America/Sao_Paulo`).
///
/// On startup each job runs immediately only when there is no successful run
/// after its previous scheduled slot (first boot or a missed run); otherwise it
/// waits for the next slot. At boot the catalog job runs before the prices job
/// so prices apply to fresh catalog rows.
pub fn spawn_sync_loop(state: AppState) {
    tokio::spawn(async move {
        for job in [DailyJob::Catalog, DailyJob::Prices] {
            let schedule = job.schedule(&state.config);
            if needs_catch_up(&state, job, &schedule).await {
                tracing::info!(
                    job = job.label(),
                    hour = schedule.hour,
                    timezone = %schedule.timezone,
                    "sync diário: executando agora (primeiro boot ou slot anterior perdido)"
                );
                run_job(&state, job).await;
            }
        }

        let catalog_schedule = DailyJob::Catalog.schedule(&state.config);
        let price_schedule = DailyJob::Prices.schedule(&state.config);
        let mut catalog_next = catalog_schedule.next(Utc::now());
        let mut prices_next = price_schedule.next(Utc::now());
        tracing::info!(
            catalog_next_run = %catalog_next.to_rfc3339(),
            catalog_hour = catalog_schedule.hour,
            prices_next_run = %prices_next.to_rfc3339(),
            price_hour = price_schedule.hour,
            timezone = %state.config.sync_tz,
            "syncs diários agendados: catálogo (modelos) e preços (models.dev)"
        );
        loop {
            let (job, next) = if catalog_next <= prices_next {
                (DailyJob::Catalog, catalog_next)
            } else {
                (DailyJob::Prices, prices_next)
            };
            let now = Utc::now();
            if next > now {
                let wait = (next - now)
                    .to_std()
                    .unwrap_or_else(|_| Duration::from_secs(60));
                let schedule = job.schedule(&state.config);
                tracing::info!(
                    job = job.label(),
                    next_run = %next.to_rfc3339(),
                    hour = schedule.hour,
                    timezone = %schedule.timezone,
                    "próximo sync diário agendado"
                );
                tokio::time::sleep(wait).await;
            }
            run_job(&state, job).await;
            match job {
                DailyJob::Catalog => {
                    catalog_next = DailyJob::Catalog.schedule(&state.config).next(next)
                }
                DailyJob::Prices => {
                    prices_next = DailyJob::Prices.schedule(&state.config).next(next)
                }
            }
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
    fn price_anomaly_rejects_free_or_abrupt_changes() {
        let old = CostInfo {
            input: 3.0,
            output: 15.0,
            cache_read: None,
            cache_write: None,
            tiers: vec![],
        };
        let same = old.clone();
        assert!(!price_anomaly(&old, &same, 5.0));
        let mut zeroed = old.clone();
        zeroed.input = 0.0;
        assert!(price_anomaly(&old, &zeroed, 5.0));
        let mut inflated = old.clone();
        inflated.output = 100.0;
        assert!(price_anomaly(&old, &inflated, 5.0));
        let mut cheaper = old.clone();
        cheaper.input = 2.5;
        assert!(!price_anomaly(&old, &cheaper, 5.0));
    }

    #[test]
    fn daily_schedules_default_to_7pm_catalog_and_8pm_prices_in_sao_paulo() {
        // 21:00 UTC = 18:00 em São Paulo → catálogo (19:00 locais) às 22:00 UTC.
        let catalog = SyncSchedule::new(19, chrono_tz::America::Sao_Paulo);
        assert_eq!(catalog.next(utc(2026, 12, 23, 21, 0)), utc(2026, 12, 23, 22, 0));
        assert_eq!(catalog.next(utc(2026, 12, 23, 22, 0)), utc(2026, 12, 24, 22, 0));
        assert_eq!(catalog.previous(utc(2026, 12, 23, 22, 0)), utc(2026, 12, 23, 22, 0));

        // 22:00 UTC = 19:00 local → preços (20:00 locais) às 23:00 UTC.
        let prices = SyncSchedule::new(20, chrono_tz::America::Sao_Paulo);
        assert_eq!(prices.next(utc(2026, 12, 23, 22, 0)), utc(2026, 12, 23, 23, 0));
        assert_eq!(prices.next(utc(2026, 12, 23, 23, 0)), utc(2026, 12, 24, 23, 0));
        assert_eq!(prices.previous(utc(2026, 12, 23, 23, 0)), utc(2026, 12, 23, 23, 0));
        assert_eq!(prices.previous(utc(2026, 12, 24, 22, 59)), utc(2026, 12, 23, 23, 0));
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

    #[test]
    fn inline_price_fallback_only_reads_cost_bearing_raw_entries() {
        let with_cost = json!({ "id": "gpt-x", "cost": { "input": 2.0, "output": 20.0 } });
        let cost = inline_price_from_raw(&with_cost).expect("inline cost");
        assert_eq!(cost.input, 2.0);
        assert_eq!(cost.output, 20.0);

        let without_cost = json!({ "id": "gpt-y", "name": "Sem custo", "input": 10 });
        assert!(inline_price_from_raw(&without_cost).is_none());
    }
}
