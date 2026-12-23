//! Shared application state.

use std::sync::Arc;
use std::time::{Duration, Instant};

use sqlx::postgres::PgPoolOptions;
use sqlx::PgPool;
use tokio::sync::Semaphore;

use crate::config::Config;
use crate::mailer::Mailer;
use crate::rate_limit::RateLimiter;

/// Máximo de conexões do pool principal (informado no `/healthz` e usado por `connect_db`).
pub const DB_POOL_MAX_CONNECTIONS: u32 = 10;

#[derive(Debug, Clone)]
pub struct GoogleJwk {
    pub kid: String,
    pub n: String,
    pub e: String,
}

#[derive(Clone)]
pub struct AppState {
    pub pool: PgPool,
    pub http: reqwest::Client,
    pub config: Arc<Config>,
    pub mailer: Arc<dyn Mailer>,
    pub rate_limiter: Arc<RateLimiter>,
    pub password_semaphore: Arc<Semaphore>,
    pub inference_semaphore: Arc<Semaphore>,
    pub google_jwks: Arc<tokio::sync::Mutex<Option<(Instant, Vec<GoogleJwk>)>>>,
    pub health: Arc<crate::health::HealthState>,
}

impl AppState {
    pub fn new(pool: PgPool, config: Config, mailer: Arc<dyn Mailer>) -> Self {
        Self::with_http(pool, config, mailer, default_http_client())
    }

    pub fn with_http(
        pool: PgPool,
        config: Config,
        mailer: Arc<dyn Mailer>,
        http: reqwest::Client,
    ) -> Self {
        let password_permits = 4;
        let inference_permits = config.inference_concurrency.max(1);
        Self {
            pool,
            http,
            config: Arc::new(config),
            mailer,
            rate_limiter: Arc::new(RateLimiter::new()),
            password_semaphore: Arc::new(Semaphore::new(password_permits)),
            inference_semaphore: Arc::new(Semaphore::new(inference_permits)),
            google_jwks: Arc::new(tokio::sync::Mutex::new(None)),
            health: Arc::new(crate::health::HealthState::new()),
        }
    }

    pub fn state_for_tests(&self) -> &Self {
        self
    }
}

pub fn default_http_client() -> reqwest::Client {
    reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(20))
        .redirect(reqwest::redirect::Policy::none())
        .user_agent(concat!("ZylaraAI-Gateway/", env!("CARGO_PKG_VERSION")))
        .build()
        .unwrap_or_else(|_| {
            reqwest::Client::builder()
                .redirect(reqwest::redirect::Policy::none())
                .build()
                .unwrap_or_else(|_| reqwest::Client::new())
        })
}

pub async fn connect_db(database_url: &str) -> anyhow::Result<PgPool> {
    let pool = PgPoolOptions::new()
        .max_connections(DB_POOL_MAX_CONNECTIONS)
        .acquire_timeout(Duration::from_secs(10))
        .connect(database_url)
        .await?;
    Ok(pool)
}

pub async fn run_migrations(pool: &PgPool) -> anyhow::Result<()> {
    sqlx::migrate!("./migrations").run(pool).await?;
    Ok(())
}

/// Removes expired operational rows. Retention windows are deliberately short
/// for transient tokens and rate-limit buckets; audit/ledger rows are not
/// touched here.
pub async fn cleanup_security_tables(pool: &PgPool) -> anyhow::Result<()> {
    sqlx::query("DELETE FROM rate_limit_buckets WHERE expires_at < now()")
        .execute(pool)
        .await?;
    sqlx::query("DELETE FROM oauth_login_states WHERE expires_at < now() - interval '1 day'")
        .execute(pool)
        .await?;
    sqlx::query("DELETE FROM oauth_codes WHERE expires_at < now() - interval '1 day'")
        .execute(pool)
        .await?;
    sqlx::query("DELETE FROM email_tokens WHERE expires_at < now() - interval '7 days'")
        .execute(pool)
        .await?;
    sqlx::query("DELETE FROM browser_sessions WHERE expires_at < now() - interval '7 days'")
        .execute(pool)
        .await?;
    Ok(())
}

/// Hourly cleanup task started by the server: transient auth/rate-limit rows,
/// `active_logs` beyond retention and the health heartbeat.
pub fn spawn_cleanup_loop(state: AppState) {
    tokio::spawn(async move {
        let mut interval = tokio::time::interval(Duration::from_secs(3600));
        loop {
            interval.tick().await;
            let started = chrono::Utc::now();
            let security = cleanup_security_tables(&state.pool).await;
            let logs = crate::logging::store::cleanup_active_logs(
                &state.pool,
                state.config.active_log_retention_days,
            )
            .await;
            let error = security.err().or_else(|| logs.err());
            if let Some(ref error) = error {
                tracing::warn!(error = %error, "falha na limpeza periódica");
            }
            state.health.record_cleanup(started, error.is_none());
        }
    });
}
