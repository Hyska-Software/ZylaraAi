//! Shared application state.

use std::sync::Arc;
use std::time::{Duration, Instant};

use sqlx::postgres::PgPoolOptions;
use sqlx::PgPool;
use tokio::sync::Semaphore;

use crate::config::Config;
use crate::mailer::Mailer;
use crate::rate_limit::RateLimiter;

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
        .max_connections(10)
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

/// Hourly cleanup task started by the server.
pub fn spawn_cleanup_loop(pool: PgPool) {
    tokio::spawn(async move {
        let mut interval = tokio::time::interval(Duration::from_secs(3600));
        loop {
            interval.tick().await;
            if let Err(error) = cleanup_security_tables(&pool).await {
                tracing::warn!(error = %error, "falha na limpeza de tabelas de segurança");
            }
        }
    });
}
