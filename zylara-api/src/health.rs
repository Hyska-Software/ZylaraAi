//! Healthcheck público completo do zylara-api.
//!
//! O endpoint é somente leitura, não recebe entrada, usa apenas checks
//! internos (sem chamadas externas) e expõe uma allowlist de dados de saúde:
//! nunca devolve erros, SQL, DSN, variáveis de ambiente, segredos, URLs
//! internas ou dados de usuários.

use std::collections::HashMap;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use axum::extract::State;
use axum::http::{header, HeaderValue, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::Json;
use chrono::{DateTime, Duration as ChronoDuration, Utc};
use serde::Serialize;
use serde_json::{json, Value};
use sqlx::{PgPool, Row};

use crate::state::{AppState, DB_POOL_MAX_CONNECTIONS};

pub const SERVICE_NAME: &str = "zylara-api";
const HEALTH_CACHE_TTL: Duration = Duration::from_secs(2);
const HEALTH_DB_TIMEOUT: Duration = Duration::from_secs(2);
const SYNC_STALE_HOURS: i64 = 36;
const CLEANUP_STALE_SECS: i64 = 2 * 60 * 60;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HealthResponse {
    pub status: &'static str,
    pub service: &'static str,
    pub version: &'static str,
    pub environment: &'static str,
    pub timestamp: DateTime<Utc>,
    pub started_at: DateTime<Utc>,
    pub uptime_seconds: u64,
    pub db: &'static str,
    pub checks: HealthChecks,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HealthChecks {
    pub database: DatabaseHealth,
    pub migrations: SimpleHealth,
    pub catalog: CatalogHealth,
    pub sync: SyncHealth,
    pub cleanup: CleanupHealth,
    pub inference: InferenceHealth,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DatabaseHealth {
    pub status: &'static str,
    pub latency_ms: i64,
    pub pool: PoolHealth,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PoolHealth {
    pub size: u32,
    pub idle: usize,
    pub max: u32,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SimpleHealth {
    pub status: &'static str,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogHealth {
    pub status: &'static str,
    pub models_enabled: i64,
    pub models_priced: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncHealth {
    pub status: &'static str,
    pub catalog: SyncJobHealth,
    pub prices: SyncJobHealth,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncJobHealth {
    pub status: &'static str,
    pub last_run_status: Option<String>,
    pub last_finished_at: Option<DateTime<Utc>>,
    pub last_success_at: Option<DateTime<Utc>>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CleanupHealth {
    pub status: &'static str,
    pub last_run_at: Option<DateTime<Utc>>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InferenceHealth {
    pub status: &'static str,
    pub available_slots: usize,
    pub concurrency_limit: usize,
}

#[derive(Debug, Clone, Default)]
struct CleanupHeartbeat {
    last_run_at: Option<DateTime<Utc>>,
    last_ok: Option<bool>,
}

struct CachedHealth {
    computed_at: Instant,
    status: StatusCode,
    body: Value,
}

/// Estado de saúde mantido em `AppState`: início do processo, heartbeat do
/// cleanup e cache curto das respostas do `/healthz`.
pub struct HealthState {
    started_at: Instant,
    started_at_utc: DateTime<Utc>,
    cleanup: Mutex<CleanupHeartbeat>,
    cache: tokio::sync::Mutex<Option<CachedHealth>>,
}

impl HealthState {
    pub fn new() -> Self {
        Self {
            started_at: Instant::now(),
            started_at_utc: Utc::now(),
            cleanup: Mutex::new(CleanupHeartbeat::default()),
            cache: tokio::sync::Mutex::new(None),
        }
    }

    pub fn uptime_seconds(&self) -> u64 {
        self.started_at.elapsed().as_secs()
    }

    pub fn started_at_utc(&self) -> DateTime<Utc> {
        self.started_at_utc
    }

    pub fn record_cleanup(&self, at: DateTime<Utc>, ok: bool) {
        let mut guard = self
            .cleanup
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        guard.last_run_at = Some(at);
        guard.last_ok = Some(ok);
    }

    fn cleanup_snapshot(&self) -> CleanupHeartbeat {
        self.cleanup
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .clone()
    }
}

impl Default for HealthState {
    fn default() -> Self {
        Self::new()
    }
}

struct DbSnapshot {
    database: DatabaseHealth,
    migrations: SimpleHealth,
    catalog: CatalogHealth,
    sync: SyncHealth,
}

/// Gate de rate limit do probe (chamado pelo middleware HTTP antes do handler).
pub fn allow_probe(state: &AppState, ip_hash: Option<&str>) -> bool {
    if state.config.health_rpm == 0 {
        return true;
    }
    let key = format!("health:{}", ip_hash.unwrap_or("anonymous"));
    state
        .rate_limiter
        .check(&key, state.config.health_rpm, Duration::from_secs(60))
}

pub fn rate_limited_response() -> Response {
    let mut response = (
        StatusCode::TOO_MANY_REQUESTS,
        Json(json!({ "status": "rate_limited" })),
    )
        .into_response();
    response
        .headers_mut()
        .insert(header::RETRY_AFTER, HeaderValue::from_static("60"));
    response.headers_mut().insert(
        header::CACHE_CONTROL,
        HeaderValue::from_static("no-store, max-age=0"),
    );
    response
}

fn json_response(status: StatusCode, body: Value) -> Response {
    let mut response = (status, Json(body)).into_response();
    response.headers_mut().insert(
        header::CACHE_CONTROL,
        HeaderValue::from_static("no-store, max-age=0"),
    );
    response.headers_mut().insert(
        "x-robots-tag",
        HeaderValue::from_static("noindex, nofollow"),
    );
    response
}

/// `GET /healthz` — público, com cache interno curto para não amplificar carga.
pub async fn healthz(State(state): State<AppState>) -> Response {
    let mut cache = state.health.cache.lock().await;
    if let Some(cached) = cache.as_ref() {
        if cached.computed_at.elapsed() < HEALTH_CACHE_TTL {
            return json_response(cached.status, cached.body.clone());
        }
    }
    let (status, body) = compute_health(&state).await;
    *cache = Some(CachedHealth {
        computed_at: Instant::now(),
        status,
        body: body.clone(),
    });
    json_response(status, body)
}

async fn compute_health(state: &AppState) -> (StatusCode, Value) {
    let now = Utc::now();
    let snapshot = match tokio::time::timeout(
        HEALTH_DB_TIMEOUT,
        collect_db_checks(&state.pool, now),
    )
    .await
    {
        Ok(snapshot) => snapshot,
        Err(_) => {
            tracing::warn!("healthcheck do banco excedeu o tempo limite");
            unavailable_snapshot(Some(&state.pool))
        }
    };
    let cleanup = cleanup_health(&state.health, now);
    let inference = InferenceHealth {
        status: "ok",
        available_slots: state.inference_semaphore.available_permits(),
        concurrency_limit: state.config.inference_concurrency.max(1),
    };
    let checks = HealthChecks {
        database: snapshot.database,
        migrations: snapshot.migrations,
        catalog: snapshot.catalog,
        sync: snapshot.sync,
        cleanup,
        inference,
    };
    let status = compute_overall(&checks);
    let http_status = http_status_for(&checks);
    let db = if checks.database.status == "ok" {
        "ok"
    } else {
        "unavailable"
    };
    let response = HealthResponse {
        status,
        service: SERVICE_NAME,
        version: env!("CARGO_PKG_VERSION"),
        environment: state.config.environment_name(),
        timestamp: now,
        started_at: state.health.started_at_utc(),
        uptime_seconds: state.health.uptime_seconds(),
        db,
        checks,
    };
    let body = serde_json::to_value(&response)
        .unwrap_or_else(|_| json!({ "status": "degraded", "db": "unavailable" }));
    (http_status, body)
}

fn pool_health(pool: &PgPool) -> PoolHealth {
    PoolHealth {
        size: pool.size(),
        idle: pool.num_idle(),
        max: DB_POOL_MAX_CONNECTIONS,
    }
}

fn elapsed_ms(started: Instant) -> i64 {
    i64::try_from(started.elapsed().as_millis()).unwrap_or(i64::MAX)
}

fn unavailable_job() -> SyncJobHealth {
    SyncJobHealth {
        status: "unavailable",
        last_run_status: None,
        last_finished_at: None,
        last_success_at: None,
    }
}

fn unavailable_snapshot(pool: Option<&PgPool>) -> DbSnapshot {
    let pool_health = pool.map(pool_health).unwrap_or(PoolHealth {
        size: 0,
        idle: 0,
        max: DB_POOL_MAX_CONNECTIONS,
    });
    DbSnapshot {
        database: DatabaseHealth {
            status: "unavailable",
            latency_ms: 0,
            pool: pool_health,
        },
        migrations: SimpleHealth {
            status: "unavailable",
        },
        catalog: CatalogHealth {
            status: "unavailable",
            models_enabled: 0,
            models_priced: 0,
        },
        sync: SyncHealth {
            status: "unavailable",
            catalog: unavailable_job(),
            prices: unavailable_job(),
        },
    }
}

async fn collect_db_checks(pool: &PgPool, now: DateTime<Utc>) -> DbSnapshot {
    let started = Instant::now();
    if sqlx::query_scalar::<_, i32>("SELECT 1")
        .fetch_one(pool)
        .await
        .is_err()
    {
        tracing::warn!("healthcheck do banco falhou");
        return DbSnapshot {
            database: DatabaseHealth {
                status: "unavailable",
                latency_ms: elapsed_ms(started),
                pool: pool_health(pool),
            },
            ..unavailable_snapshot(Some(pool))
        };
    }
    let database = DatabaseHealth {
        status: "ok",
        latency_ms: elapsed_ms(started),
        pool: pool_health(pool),
    };

    let expected = latest_embedded_migration();
    let migrations = match sqlx::query_scalar::<_, i64>(
        "SELECT COALESCE(MAX(version), 0)::BIGINT
           FROM _sqlx_migrations
          WHERE success = TRUE",
    )
    .fetch_one(pool)
    .await
    {
        Ok(applied) if applied >= expected => SimpleHealth { status: "ok" },
        Ok(_) => SimpleHealth { status: "pending" },
        Err(_) => {
            tracing::warn!("healthcheck das migrations falhou");
            SimpleHealth {
                status: "unavailable",
            }
        }
    };

    let catalog = match sqlx::query(
        "SELECT
            (SELECT COUNT(*)::BIGINT FROM upstream_models WHERE enabled) AS models_enabled,
            (SELECT COUNT(*)::BIGINT
               FROM upstream_models m
               JOIN model_prices p ON p.public_id = m.public_id
              WHERE m.enabled) AS models_priced",
    )
    .fetch_one(pool)
    .await
    {
        Ok(row) => {
            let models_enabled: i64 = row.get("models_enabled");
            let models_priced: i64 = row.get("models_priced");
            CatalogHealth {
                status: if models_priced > 0 { "ok" } else { "not_ready" },
                models_enabled,
                models_priced,
            }
        }
        Err(_) => {
            tracing::warn!("healthcheck do catálogo falhou");
            CatalogHealth {
                status: "unavailable",
                models_enabled: 0,
                models_priced: 0,
            }
        }
    };

    let sync = match collect_sync(pool, now).await {
        Ok(sync) => sync,
        Err(_) => {
            tracing::warn!("healthcheck do sync de modelos falhou");
            SyncHealth {
                status: "unavailable",
                catalog: unavailable_job(),
                prices: unavailable_job(),
            }
        }
    };

    DbSnapshot {
        database,
        migrations,
        catalog,
        sync,
    }
}

fn latest_embedded_migration() -> i64 {
    sqlx::migrate!("./migrations")
        .iter()
        .map(|migration| migration.version)
        .max()
        .unwrap_or(0)
}

async fn collect_sync(pool: &PgPool, now: DateTime<Utc>) -> Result<SyncHealth, sqlx::Error> {
    let runs = sqlx::query(
        "SELECT DISTINCT ON (kind) kind, status, finished_at
           FROM model_sync_runs
          WHERE kind IN ('catalog', 'prices')
          ORDER BY kind, finished_at DESC NULLS LAST, id DESC",
    )
    .fetch_all(pool)
    .await?;
    let successes = sqlx::query(
        "SELECT kind, MAX(finished_at) AS last_success
           FROM model_sync_runs
          WHERE kind IN ('catalog', 'prices') AND status = 'ok'
          GROUP BY kind",
    )
    .fetch_all(pool)
    .await?;

    let mut last_runs: HashMap<String, (String, Option<DateTime<Utc>>)> = HashMap::new();
    for row in runs {
        let kind: String = row.get("kind");
        let status: String = row.get("status");
        let finished_at: Option<DateTime<Utc>> = row.get("finished_at");
        last_runs.insert(kind, (status, finished_at));
    }
    let mut last_successes: HashMap<String, DateTime<Utc>> = HashMap::new();
    for row in successes {
        let kind: String = row.get("kind");
        if let Some(at) = row.get::<Option<DateTime<Utc>>, _>("last_success") {
            last_successes.insert(kind, at);
        }
    }

    let catalog = build_job_health(
        last_runs.get("catalog"),
        last_successes.get("catalog").copied(),
        now,
    );
    let prices = build_job_health(
        last_runs.get("prices"),
        last_successes.get("prices").copied(),
        now,
    );
    let status = aggregate_sync_status(&catalog, &prices);
    Ok(SyncHealth {
        status,
        catalog,
        prices,
    })
}

fn build_job_health(
    last_run: Option<&(String, Option<DateTime<Utc>>)>,
    last_success: Option<DateTime<Utc>>,
    now: DateTime<Utc>,
) -> SyncJobHealth {
    let (last_run_status, last_finished_at) = match last_run {
        Some((status, finished_at)) => (Some(status.clone()), *finished_at),
        None => (None, None),
    };
    let status = match last_run_status.as_deref() {
        None => {
            if last_success.is_some() {
                "ok"
            } else {
                "never"
            }
        }
        Some("ok") => match last_success {
            Some(at) if now.signed_duration_since(at) > ChronoDuration::hours(SYNC_STALE_HOURS) => {
                "stale"
            }
            _ => "ok",
        },
        Some(_) => "failed",
    };
    SyncJobHealth {
        status,
        last_run_status,
        last_finished_at,
        last_success_at: last_success,
    }
}

fn aggregate_sync_status(catalog: &SyncJobHealth, prices: &SyncJobHealth) -> &'static str {
    if matches!(catalog.status, "failed" | "stale") || matches!(prices.status, "failed" | "stale") {
        "degraded"
    } else if matches!(catalog.status, "unavailable") || matches!(prices.status, "unavailable") {
        "unavailable"
    } else if catalog.status == "never" && prices.status == "never" {
        "never"
    } else {
        "ok"
    }
}

fn cleanup_health(health: &HealthState, now: DateTime<Utc>) -> CleanupHealth {
    let snapshot = health.cleanup_snapshot();
    match snapshot.last_run_at {
        None => CleanupHealth {
            status: if health.uptime_seconds() as i64 > CLEANUP_STALE_SECS {
                "degraded"
            } else {
                "pending"
            },
            last_run_at: None,
        },
        Some(at) => {
            let age = now.signed_duration_since(at).num_seconds();
            let status = if snapshot.last_ok == Some(false) || age > CLEANUP_STALE_SECS {
                "degraded"
            } else {
                "ok"
            };
            CleanupHealth {
                status,
                last_run_at: Some(at),
            }
        }
    }
}

/// Status geral: `degraded` para qualquer check crítico/operacional fora do
/// normal; `never`/`pending` são neutros (primeiro boot / sem upstreams).
pub fn compute_overall(checks: &HealthChecks) -> &'static str {
    if checks.database.status != "ok" || checks.migrations.status != "ok" {
        return "degraded";
    }
    if checks.catalog.status != "ok" {
        return "degraded";
    }
    if matches!(checks.sync.status, "degraded" | "unavailable") {
        return "degraded";
    }
    if matches!(checks.cleanup.status, "degraded" | "unavailable") {
        return "degraded";
    }
    "ok"
}

/// 503 somente quando banco ou migrations estão indisponíveis/pendentes.
pub fn http_status_for(checks: &HealthChecks) -> StatusCode {
    if checks.database.status != "ok" || checks.migrations.status != "ok" {
        StatusCode::SERVICE_UNAVAILABLE
    } else {
        StatusCode::OK
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn checks() -> HealthChecks {
        HealthChecks {
            database: DatabaseHealth {
                status: "ok",
                latency_ms: 1,
                pool: PoolHealth {
                    size: 1,
                    idle: 1,
                    max: 10,
                },
            },
            migrations: SimpleHealth { status: "ok" },
            catalog: CatalogHealth {
                status: "ok",
                models_enabled: 2,
                models_priced: 2,
            },
            sync: SyncHealth {
                status: "ok",
                catalog: SyncJobHealth {
                    status: "ok",
                    last_run_status: Some("ok".into()),
                    last_finished_at: None,
                    last_success_at: None,
                },
                prices: SyncJobHealth {
                    status: "ok",
                    last_run_status: Some("ok".into()),
                    last_finished_at: None,
                    last_success_at: None,
                },
            },
            cleanup: CleanupHealth {
                status: "ok",
                last_run_at: None,
            },
            inference: InferenceHealth {
                status: "ok",
                available_slots: 10,
                concurrency_limit: 10,
            },
        }
    }

    #[test]
    fn overall_status_and_http_mapping() {
        let ok = checks();
        assert_eq!(compute_overall(&ok), "ok");
        assert_eq!(http_status_for(&ok), StatusCode::OK);

        let mut missing_db = checks();
        missing_db.database.status = "unavailable";
        assert_eq!(compute_overall(&missing_db), "degraded");
        assert_eq!(http_status_for(&missing_db), StatusCode::SERVICE_UNAVAILABLE);

        let mut pending_migration = checks();
        pending_migration.migrations.status = "pending";
        assert_eq!(compute_overall(&pending_migration), "degraded");
        assert_eq!(
            http_status_for(&pending_migration),
            StatusCode::SERVICE_UNAVAILABLE
        );

        let mut no_catalog = checks();
        no_catalog.catalog.status = "not_ready";
        assert_eq!(compute_overall(&no_catalog), "degraded");
        assert_eq!(http_status_for(&no_catalog), StatusCode::OK);

        let mut stale_sync = checks();
        stale_sync.sync.status = "degraded";
        assert_eq!(compute_overall(&stale_sync), "degraded");
        assert_eq!(http_status_for(&stale_sync), StatusCode::OK);

        let mut pending_cleanup = checks();
        pending_cleanup.cleanup.status = "pending";
        assert_eq!(compute_overall(&pending_cleanup), "ok");
        assert_eq!(http_status_for(&pending_cleanup), StatusCode::OK);

        let mut stale_cleanup = checks();
        stale_cleanup.cleanup.status = "degraded";
        assert_eq!(compute_overall(&stale_cleanup), "degraded");
        assert_eq!(http_status_for(&stale_cleanup), StatusCode::OK);
    }

    #[test]
    fn sync_job_status_detects_failed_stale_and_never() {
        let now = Utc::now();
        let fresh = build_job_health(
            Some(&("ok".to_string(), Some(now))),
            Some(now),
            now,
        );
        assert_eq!(fresh.status, "ok");

        let failed = build_job_health(
            Some(&("error".to_string(), Some(now))),
            Some(now - ChronoDuration::hours(1)),
            now,
        );
        assert_eq!(failed.status, "failed");

        let old = now - ChronoDuration::hours(SYNC_STALE_HOURS + 1);
        let stale = build_job_health(
            Some(&("ok".to_string(), Some(old))),
            Some(old),
            now,
        );
        assert_eq!(stale.status, "stale");

        let never = build_job_health(None, None, now);
        assert_eq!(never.status, "never");

        assert_eq!(
            aggregate_sync_status(&fresh, &failed),
            "degraded"
        );
        assert_eq!(aggregate_sync_status(&never, &never), "never");
        assert_eq!(aggregate_sync_status(&fresh, &never), "ok");
    }

    #[test]
    fn cleanup_heartbeat_marks_pending_and_stale() {
        let health = HealthState::new();
        let now = Utc::now();
        assert_eq!(cleanup_health(&health, now).status, "pending");

        health.record_cleanup(now, true);
        assert_eq!(cleanup_health(&health, now).status, "ok");

        let stale_now = now + ChronoDuration::seconds(CLEANUP_STALE_SECS + 1);
        assert_eq!(cleanup_health(&health, stale_now).status, "degraded");

        health.record_cleanup(now, false);
        assert_eq!(cleanup_health(&health, now).status, "degraded");
    }
}
