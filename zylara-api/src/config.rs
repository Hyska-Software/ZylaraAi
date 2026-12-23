//! Runtime configuration loaded from environment variables plus the embedded
//! operational files `config/upstreams.toml` and `config/credit_packs.json`.
//!
//! Nothing here declares model prices: prices come from the upstream catalog
//! sync and live in Postgres.

use std::collections::HashMap;
use std::path::Path;

use anyhow::{Context, Result};
use chrono_tz::Tz;
use serde::{Deserialize, Serialize};

pub const DEFAULT_UPSTREAMS_TOML: &str = include_str!("../config/upstreams.toml");
pub const DEFAULT_CREDIT_PACKS_JSON: &str = include_str!("../config/credit_packs.json");

/// Daily model-catalog sync: 19:00 (7 PM) in `America/Sao_Paulo` by default.
/// Override with `CATALOG_SYNC_HOUR` (0-23) and `SYNC_TIMEZONE` (IANA).
pub const DEFAULT_CATALOG_SYNC_HOUR: u32 = 19;
/// Daily price sync (models.dev): 20:00 (8 PM) in `America/Sao_Paulo` by default.
/// Override with `PRICE_SYNC_HOUR` (0-23) and `SYNC_TIMEZONE` (IANA).
pub const DEFAULT_PRICE_SYNC_HOUR: u32 = 20;
pub const DEFAULT_SYNC_TIMEZONE: &str = "America/Sao_Paulo";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SmtpSecurity {
    None,
    StartTls,
    Tls,
}

#[derive(Debug, Clone, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CreditPack {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub description: String,
    pub amount_cents: i64,
    pub credits_micro_usd: i64,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreditPacksFile {
    pub currency: String,
    pub packs: Vec<CreditPack>,
}

#[derive(Debug, Clone, Deserialize, Serialize, PartialEq, Eq)]
pub struct UpstreamConfig {
    pub id: String,
    pub protocol: String,
    pub base_url: String,
    pub models_url: String,
    /// models.dev provider bucket (`openai`, `anthropic`, `google`, `deepseek`,
    /// `moonshotai`) — the same price/capability source the app's catalog uses.
    #[serde(default)]
    pub models_dev_provider: String,
    pub api_key_env: String,
}

/// Default models.dev bucket for an upstream id (`moonshot` is `moonshotai` there).
pub fn default_models_dev_provider(upstream_id: &str) -> &str {
    match upstream_id {
        "moonshot" => "moonshotai",
        other => other,
    }
}

impl UpstreamConfig {
    /// models.dev bucket used to price this upstream.
    pub fn models_dev_provider(&self) -> &str {
        let configured = self.models_dev_provider.trim();
        if configured.is_empty() {
            default_models_dev_provider(&self.id)
        } else {
            configured
        }
    }
}

#[derive(Debug, Clone, Deserialize, Default)]
pub struct UpstreamsFile {
    #[serde(default)]
    pub upstreams: Vec<UpstreamConfig>,
}

/// Fully resolved runtime configuration.
#[derive(Debug, Clone)]
pub struct Config {
    pub bind_addr: String,
    pub database_url: String,
    pub public_api_url: String,
    pub public_web_url: String,
    pub smtp_host: String,
    pub smtp_port: u16,
    pub smtp_security: SmtpSecurity,
    pub email_from: String,
    pub google_client_id: Option<String>,
    pub google_client_secret: Option<String>,
    pub google_auth_url: String,
    pub google_token_url: String,
    pub google_jwks_url: String,
    pub google_redirect_url: String,
    pub stripe_secret_key: Option<String>,
    pub stripe_webhook_secret: Option<String>,
    pub stripe_api_url: String,
    pub stripe_success_url: String,
    pub stripe_cancel_url: String,
    pub stripe_portal_return_url: String,
    pub stripe_automatic_tax: bool,
    /// models.dev catalog URL (prices and capabilities, same feed as the app).
    pub models_dev_url: String,
    /// Hour (0-23) of the daily catalog (models) sync in `sync_tz`.
    pub catalog_sync_hour: u32,
    /// Hour (0-23) of the daily price sync (models.dev) in `sync_tz`.
    pub price_sync_hour: u32,
    /// IANA timezone of both daily syncs.
    pub sync_tz: Tz,
    pub hold_ttl_secs: i64,
    pub credit_currency: String,
    pub credit_packs: Vec<CreditPack>,
    pub upstreams: Vec<UpstreamConfig>,
    /// upstream API keys resolved from the environment (or tests) at startup.
    pub upstream_keys: HashMap<String, String>,
    pub inference_rpm: u32,
    pub login_rpm: u32,
    pub streaming_idle_timeout_secs: u64,
    pub streaming_total_timeout_secs: u64,
}

fn env_non_empty(key: &str) -> Option<String> {
    std::env::var(key)
        .ok()
        .map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty())
}

fn env_or(key: &str, default: &str) -> String {
    env_non_empty(key).unwrap_or_else(|| default.to_string())
}

fn env_u64(key: &str, default: u64) -> u64 {
    env_non_empty(key)
        .and_then(|value| value.parse::<u64>().ok())
        .unwrap_or(default)
}

fn env_u32(key: &str, default: u32) -> u32 {
    env_non_empty(key)
        .and_then(|value| value.parse::<u32>().ok())
        .unwrap_or(default)
}

fn env_i64(key: &str, default: i64) -> i64 {
    env_non_empty(key)
        .and_then(|value| value.parse::<i64>().ok())
        .unwrap_or(default)
}

fn env_bool(key: &str, default: bool) -> bool {
    env_non_empty(key)
        .map(|value| matches!(value.to_ascii_lowercase().as_str(), "1" | "true" | "yes" | "on"))
        .unwrap_or(default)
}

fn trim_slash(value: &str) -> String {
    value.trim_end_matches('/').to_string()
}

/// Parses an IANA timezone name (`America/Sao_Paulo`, `UTC`, ...).
pub fn parse_sync_timezone(raw: &str) -> Result<Tz> {
    let trimmed = raw.trim();
    trimmed.parse::<Tz>().map_err(|_| {
        anyhow::anyhow!(
            "SYNC_TIMEZONE inválido: `{raw}` (use um nome IANA, ex.: America/Sao_Paulo ou UTC)"
        )
    })
}

/// Reads an hour-of-day env var (0-23).
fn env_hour(key: &str, default: u32) -> Result<u32> {
    let raw = env_u64(key, default as u64);
    anyhow::ensure!(raw <= 23, "{key} inválido (0-23): {raw}");
    Ok(raw as u32)
}

fn parse_smtp_security(raw: &str) -> SmtpSecurity {
    match raw.trim().to_ascii_lowercase().as_str() {
        "starttls" => SmtpSecurity::StartTls,
        "tls" | "ssl" => SmtpSecurity::Tls,
        _ => SmtpSecurity::None,
    }
}

impl Config {
    /// Loads configuration from the process environment.
    pub fn from_env() -> Result<Self> {
        let public_api_url = trim_slash(&env_or("PUBLIC_API_URL", "http://localhost:8080"));
        let public_web_url = trim_slash(&env_or("PUBLIC_WEB_URL", "https://zylara.dev"));
        let upstreams = load_upstreams(
            env_non_empty("UPSTREAMS_CONFIG_PATH")
                .map(|path| Path::new(&path).to_path_buf())
                .as_deref(),
        )?;
        let (credit_currency, credit_packs) = load_credit_packs(
            env_non_empty("CREDIT_PACKS_PATH")
                .map(|path| Path::new(&path).to_path_buf())
                .as_deref(),
        )?;

        let mut upstream_keys = HashMap::new();
        for upstream in &upstreams {
            if let Some(key) = env_non_empty(&upstream.api_key_env) {
                upstream_keys.insert(upstream.id.clone(), key);
            }
        }

        let google_redirect_url = env_or(
            "GOOGLE_REDIRECT_URL",
            &format!("{public_api_url}/auth/google/callback"),
        );
        let stripe_success_url = env_or(
            "STRIPE_SUCCESS_URL",
            &format!("{public_api_url}/billing/success?session_id={{CHECKOUT_SESSION_ID}}"),
        );
        let stripe_cancel_url = env_or(
            "STRIPE_CANCEL_URL",
            &format!("{public_api_url}/billing/cancel"),
        );
        let stripe_portal_return_url = env_or(
            "STRIPE_PORTAL_RETURN_URL",
            &format!("{public_web_url}/"),
        );
        let catalog_sync_hour = env_hour("CATALOG_SYNC_HOUR", DEFAULT_CATALOG_SYNC_HOUR)?;
        let price_sync_hour = env_hour("PRICE_SYNC_HOUR", DEFAULT_PRICE_SYNC_HOUR)?;
        let sync_tz = parse_sync_timezone(&env_or("SYNC_TIMEZONE", DEFAULT_SYNC_TIMEZONE))?;

        Ok(Self {
            bind_addr: env_or("API_BIND_ADDR", "0.0.0.0:8080"),
            database_url: env_or(
                "DATABASE_URL",
                "postgres://zylara:zylara_dev@localhost:5432/zylara",
            ),
            public_api_url,
            public_web_url,
            smtp_host: env_or("SMTP_HOST", "localhost"),
            smtp_port: env_u64("SMTP_PORT", 1025) as u16,
            smtp_security: parse_smtp_security(&env_or("SMTP_SECURITY", "none")),
            email_from: env_or("EMAIL_FROM", "ZylaraAI <no-reply@zylara.dev>"),
            google_client_id: env_non_empty("GOOGLE_CLIENT_ID"),
            google_client_secret: env_non_empty("GOOGLE_CLIENT_SECRET"),
            google_auth_url: env_or(
                "GOOGLE_AUTH_URL",
                "https://accounts.google.com/o/oauth2/v2/auth",
            ),
            google_token_url: env_or("GOOGLE_TOKEN_URL", "https://oauth2.googleapis.com/token"),
            google_jwks_url: env_or(
                "GOOGLE_JWKS_URL",
                "https://www.googleapis.com/oauth2/v3/certs",
            ),
            google_redirect_url,
            stripe_secret_key: env_non_empty("STRIPE_SECRET_KEY"),
            stripe_webhook_secret: env_non_empty("STRIPE_WEBHOOK_SECRET"),
            stripe_api_url: trim_slash(&env_or("STRIPE_API_URL", "https://api.stripe.com")),
            stripe_success_url,
            stripe_cancel_url,
            stripe_portal_return_url,
            stripe_automatic_tax: env_bool("STRIPE_AUTOMATIC_TAX", true),
            models_dev_url: env_or(
                "MODELS_DEV_URL",
                crate::models::models_dev::DEFAULT_MODELS_DEV_URL,
            ),
            catalog_sync_hour,
            price_sync_hour,
            sync_tz,
            hold_ttl_secs: env_i64("HOLD_TTL_SECS", 35 * 60),
            credit_currency,
            credit_packs,
            upstreams,
            upstream_keys,
            inference_rpm: env_u32("INFERENCE_RPM", 120),
            login_rpm: env_u32("LOGIN_RPM", 30),
            streaming_idle_timeout_secs: env_u64("STREAMING_IDLE_TIMEOUT_SECS", 120),
            streaming_total_timeout_secs: env_u64("STREAMING_TOTAL_TIMEOUT_SECS", 1800),
        })
    }

    pub fn google_configured(&self) -> bool {
        self.google_client_id.is_some() && self.google_client_secret.is_some()
    }

    pub fn stripe_configured(&self) -> bool {
        self.stripe_secret_key.is_some()
    }

    pub fn upstream(&self, id: &str) -> Option<&UpstreamConfig> {
        self.upstreams.iter().find(|upstream| upstream.id == id)
    }

    pub fn upstream_key(&self, upstream_id: &str) -> Option<&str> {
        self.upstream_keys
            .get(upstream_id)
            .map(String::as_str)
            .filter(|key| !key.is_empty())
    }

    pub fn pack(&self, id: &str) -> Option<&CreditPack> {
        self.credit_packs.iter().find(|pack| pack.id == id)
    }

    /// Test-friendly constructor with explicit values.
    #[allow(clippy::too_many_arguments)]
    pub fn for_tests(
        public_api_url: &str,
        database_url: &str,
        upstreams: Vec<UpstreamConfig>,
        upstream_keys: HashMap<String, String>,
    ) -> Self {
        let public_api_url = trim_slash(public_api_url);
        let public_web_url = "http://localhost:3000".to_string();
        let packs: CreditPacksFile =
            serde_json::from_str(DEFAULT_CREDIT_PACKS_JSON).expect("embedded packs");
        Self {
            bind_addr: "127.0.0.1:0".into(),
            database_url: database_url.to_string(),
            public_api_url: public_api_url.clone(),
            public_web_url: public_web_url.clone(),
            smtp_host: "localhost".into(),
            smtp_port: 1025,
            smtp_security: SmtpSecurity::None,
            email_from: "ZylaraAI <no-reply@zylara.test>".into(),
            google_client_id: None,
            google_client_secret: None,
            google_auth_url: "https://accounts.google.com/o/oauth2/v2/auth".into(),
            google_token_url: "https://oauth2.googleapis.com/token".into(),
            google_jwks_url: "https://www.googleapis.com/oauth2/v3/certs".into(),
            google_redirect_url: format!("{public_api_url}/auth/google/callback"),
            stripe_secret_key: None,
            stripe_webhook_secret: None,
            stripe_api_url: "https://api.stripe.com".into(),
            stripe_success_url: format!(
                "{public_api_url}/billing/success?session_id={{CHECKOUT_SESSION_ID}}"
            ),
            stripe_cancel_url: format!("{public_api_url}/billing/cancel"),
            stripe_portal_return_url: format!("{public_web_url}/"),
            stripe_automatic_tax: false,
            models_dev_url: crate::models::models_dev::DEFAULT_MODELS_DEV_URL.to_string(),
            catalog_sync_hour: DEFAULT_CATALOG_SYNC_HOUR,
            price_sync_hour: DEFAULT_PRICE_SYNC_HOUR,
            sync_tz: chrono_tz::America::Sao_Paulo,
            hold_ttl_secs: 35 * 60,
            credit_currency: packs.currency,
            credit_packs: packs.packs,
            upstreams,
            upstream_keys,
            inference_rpm: 600,
            login_rpm: 300,
            streaming_idle_timeout_secs: 120,
            streaming_total_timeout_secs: 1800,
        }
    }
}

pub fn load_upstreams(path: Option<&Path>) -> Result<Vec<UpstreamConfig>> {
    let raw = match path {
        Some(path) => std::fs::read_to_string(path)
            .with_context(|| format!("falha ao ler {}", path.display()))?,
        None => DEFAULT_UPSTREAMS_TOML.to_string(),
    };
    let parsed: UpstreamsFile = toml::from_str(&raw).context("config/upstreams.toml inválido")?;
    let mut seen = std::collections::HashSet::new();
    for upstream in &parsed.upstreams {
        anyhow::ensure!(!upstream.id.trim().is_empty(), "upstream sem id");
        anyhow::ensure!(
            seen.insert(upstream.id.clone()),
            "upstream duplicado: {}",
            upstream.id
        );
        anyhow::ensure!(
            matches!(
                upstream.protocol.as_str(),
                "openai-chat" | "openai-responses" | "anthropic" | "google"
            ),
            "protocolo inválido para {}: {}",
            upstream.id,
            upstream.protocol
        );
        anyhow::ensure!(
            upstream.base_url.starts_with("http"),
            "base_url inválida para {}",
            upstream.id
        );
        anyhow::ensure!(
            upstream.models_url.starts_with("http"),
            "models_url inválida para {}",
            upstream.id
        );
    }
    Ok(parsed.upstreams)
}

pub fn load_credit_packs(path: Option<&Path>) -> Result<(String, Vec<CreditPack>)> {
    let raw = match path {
        Some(path) => std::fs::read_to_string(path)
            .with_context(|| format!("falha ao ler {}", path.display()))?,
        None => DEFAULT_CREDIT_PACKS_JSON.to_string(),
    };
    let parsed: CreditPacksFile =
        serde_json::from_str(&raw).context("config/credit_packs.json inválido")?;
    anyhow::ensure!(!parsed.packs.is_empty(), "nenhum pack de créditos configurado");
    let mut seen = std::collections::HashSet::new();
    for pack in &parsed.packs {
        anyhow::ensure!(!pack.id.trim().is_empty(), "pack sem id");
        anyhow::ensure!(seen.insert(pack.id.clone()), "pack duplicado: {}", pack.id);
        anyhow::ensure!(pack.amount_cents > 0, "pack com valor inválido: {}", pack.id);
        anyhow::ensure!(
            pack.credits_micro_usd > 0,
            "pack sem créditos: {}",
            pack.id
        );
    }
    Ok((parsed.currency, parsed.packs))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn embedded_credit_packs_are_valid() {
        let (currency, packs) =
            load_credit_packs(None).expect("embedded packs should parse");
        assert_eq!(currency, "usd");
        assert_eq!(packs.len(), 4);
        assert_eq!(packs[0].amount_cents, 1000);
        assert_eq!(packs[0].credits_micro_usd, 10_000_000);
    }

    #[test]
    fn embedded_upstreams_are_valid() {
        let upstreams = load_upstreams(None).expect("embedded upstreams should parse");
        let ids: Vec<&str> = upstreams.iter().map(|u| u.id.as_str()).collect();
        assert_eq!(ids, vec!["openai", "anthropic", "google", "deepseek", "moonshot"]);
        let buckets: Vec<&str> = upstreams.iter().map(|u| u.models_dev_provider()).collect();
        assert_eq!(
            buckets,
            vec!["openai", "anthropic", "google", "deepseek", "moonshotai"]
        );
    }

    #[test]
    fn daily_schedules_default_to_7pm_catalog_and_8pm_prices_in_sao_paulo() {
        let config = Config::for_tests(
            "http://localhost:8080",
            "postgres://test",
            Vec::new(),
            HashMap::new(),
        );
        assert_eq!(config.catalog_sync_hour, 19);
        assert_eq!(config.price_sync_hour, 20);
        assert_eq!(config.sync_tz, chrono_tz::America::Sao_Paulo);
        assert_eq!(
            parse_sync_timezone("America/Sao_Paulo").unwrap(),
            chrono_tz::America::Sao_Paulo
        );
        assert_eq!(parse_sync_timezone("UTC").unwrap(), chrono_tz::UTC);
        assert!(parse_sync_timezone("Mars/Olympus").is_err());
        assert!(parse_sync_timezone("").is_err());
        assert_eq!(env_hour("SYNC_TEST_MISSING_HOUR", 19).unwrap(), 19);
    }

    #[test]
    fn models_dev_provider_falls_back_to_the_upstream_id() {
        let mut upstream = load_upstreams(None).expect("embedded upstreams")[0].clone();
        upstream.models_dev_provider.clear();
        assert_eq!(upstream.models_dev_provider(), "openai");
        upstream.id = "moonshot".into();
        assert_eq!(upstream.models_dev_provider(), "moonshotai");
        upstream.models_dev_provider = "custom-bucket".into();
        assert_eq!(upstream.models_dev_provider(), "custom-bucket");
    }

    #[test]
    fn duplicate_upstream_ids_are_rejected() {
        let dir = std::env::temp_dir().join(format!("zylara-api-cfg-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).expect("tmp dir");
        let path = dir.join("upstreams.toml");
        std::fs::write(
            &path,
            r#"
[[upstreams]]
id = "a"
protocol = "openai-chat"
base_url = "https://example.test/v1"
models_url = "https://example.test/v1/models"
api_key_env = "A"

[[upstreams]]
id = "a"
protocol = "openai-chat"
base_url = "https://example.test/v1"
models_url = "https://example.test/v1/models"
api_key_env = "A"
"#,
        )
        .expect("write");
        assert!(load_upstreams(Some(&path)).is_err());
        let _ = std::fs::remove_dir_all(&dir);
    }
}
