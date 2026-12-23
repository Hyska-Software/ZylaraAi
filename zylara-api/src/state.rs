//! Shared application state.

use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use chrono::{DateTime, Utc};
use sqlx::postgres::PgPoolOptions;
use sqlx::PgPool;

use crate::config::Config;
use crate::mailer::Mailer;
use crate::rate_limit::RateLimiter;

#[derive(Debug, Clone)]
pub struct PendingGoogleLogin {
    pub nonce: String,
    pub code_verifier: String,
    pub return_to: String,
    pub expires_at: DateTime<Utc>,
}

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
    pub google_pending: Arc<Mutex<HashMap<String, PendingGoogleLogin>>>,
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
        Self {
            pool,
            http,
            config: Arc::new(config),
            mailer,
            rate_limiter: Arc::new(RateLimiter::new()),
            google_pending: Arc::new(Mutex::new(HashMap::new())),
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
        .user_agent(concat!("ZylaraAI-Gateway/", env!("CARGO_PKG_VERSION")))
        .build()
        .unwrap_or_else(|_| reqwest::Client::new())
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
