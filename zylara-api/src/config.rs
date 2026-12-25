//! Runtime configuration loaded from environment variables plus the embedded
//! operational files `config/upstreams.toml` and `config/credit_packs.json`.
//!
//! Nothing here declares model prices: prices come from the upstream catalog
//! sync and live in Postgres.

use std::collections::HashMap;
use std::fmt;
use std::path::Path;

use anyhow::{bail, Context, Result};
use chrono_tz::Tz;
use ipnet::IpNet;
use serde::{Deserialize, Serialize};

use crate::crypto::Crypto;

pub const DEFAULT_UPSTREAMS_TOML: &str = include_str!("../config/upstreams.toml");
pub const DEFAULT_CREDIT_PACKS_JSON: &str = include_str!("../config/credit_packs.json");

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Environment {
    Development,
    Production,
}

impl Environment {
    pub fn from_env() -> Self {
        match std::env::var("APP_ENV")
            .ok()
            .map(|value| value.trim().to_ascii_lowercase())
            .as_deref()
        {
            Some("production" | "prod") => Self::Production,
            _ => Self::Development,
        }
    }

    pub fn is_production(self) -> bool {
        matches!(self, Self::Production)
    }
}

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
#[derive(Clone)]
pub struct Config {
    pub environment: Environment,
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
    pub non_streaming_timeout_secs: u64,
    pub inference_concurrency: usize,
    /// Dias de retenção dos logs operacionais em `active_logs`.
    pub active_log_retention_days: i64,
    /// Requisições por minuto (por IP) permitidas em `GET /healthz`; 0 desativa.
    pub health_rpm: u32,
    pub price_max_change_factor: f64,
    pub trusted_proxy_cidrs: Vec<IpNet>,
    pub crypto: Crypto,
}

impl fmt::Debug for Config {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter
            .debug_struct("Config")
            .field("environment", &self.environment)
            .field("bind_addr", &self.bind_addr)
            .field("public_api_url", &self.public_api_url)
            .field("public_web_url", &self.public_web_url)
            .field("smtp_host", &self.smtp_host)
            .field("smtp_security", &self.smtp_security)
            .field("google_configured", &self.google_configured())
            .field("stripe_configured", &self.stripe_configured())
            .field("upstreams", &self.upstreams.len())
            .field("trusted_proxy_cidrs", &self.trusted_proxy_cidrs.len())
            .field("secrets", &"<redacted>")
            .finish()
    }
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

fn parse_smtp_security(raw: &str) -> Result<SmtpSecurity> {
    match raw.trim().to_ascii_lowercase().as_str() {
        "none" => Ok(SmtpSecurity::None),
        "starttls" => Ok(SmtpSecurity::StartTls),
        "tls" | "ssl" => Ok(SmtpSecurity::Tls),
        other => bail!("SMTP_SECURITY inválido: `{other}` (use none, starttls ou tls)"),
    }
}

fn require_https(label: &str, raw: &str) -> Result<()> {
    let url = url::Url::parse(raw).with_context(|| format!("{label} não é uma URL válida"))?;
    if url.scheme() != "https" {
        bail!("{label} precisa usar https em produção: {raw}");
    }
    Ok(())
}

fn parse_cidrs(raw: Option<String>) -> Result<Vec<IpNet>> {
    let mut cidrs = Vec::new();
    let Some(raw) = raw else {
        return Ok(cidrs);
    };
    for part in raw.split(',').map(str::trim).filter(|part| !part.is_empty()) {
        let net: IpNet = part
            .parse()
            .with_context(|| format!("TRUSTED_PROXY_CIDRS inválido: `{part}`"))?;
        cidrs.push(net);
    }
    Ok(cidrs)
}

fn database_tls_mode(database_url: &str) -> Option<String> {
    let url = url::Url::parse(database_url).ok()?;
    url.query_pairs()
        .find(|(key, _)| key == "sslmode")
        .map(|(_, value)| value.to_string())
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
        let environment = Environment::from_env();
        let smtp_security = parse_smtp_security(&env_or("SMTP_SECURITY", "none"))?;
        let trusted_proxy_cidrs = parse_cidrs(env_non_empty("TRUSTED_PROXY_CIDRS"))?;
        let price_max_change_factor = env_non_empty("PRICE_MAX_CHANGE_FACTOR")
            .map(|raw| raw.parse::<f64>())
            .transpose()
            .context("PRICE_MAX_CHANGE_FACTOR inválido")?
            .unwrap_or(5.0);
        anyhow::ensure!(
            price_max_change_factor.is_finite() && price_max_change_factor > 1.0,
            "PRICE_MAX_CHANGE_FACTOR precisa ser um número finito maior que 1"
        );

        let active_log_retention_days = env_i64("ACTIVE_LOG_RETENTION_DAYS", 30);
        anyhow::ensure!(
            (1..=3650).contains(&active_log_retention_days),
            "ACTIVE_LOG_RETENTION_DAYS inválido (use 1 a 3650 dias): {active_log_retention_days}"
        );
        let health_rpm = env_u32("HEALTH_RPM", 120);

        let crypto = match (
            env_non_empty("DATA_ENCRYPTION_KEYS"),
            env_non_empty("BLIND_INDEX_KEY"),
        ) {
            (Some(keys_raw), Some(blind_raw)) => Crypto::from_env_strings(
                &keys_raw,
                env_non_empty("DATA_ENCRYPTION_ACTIVE_KEY_ID").as_deref(),
                &blind_raw,
            )
            .context("configurando criptografia de campos")?,
            _ if environment.is_production() => {
                bail!("DATA_ENCRYPTION_KEYS e BLIND_INDEX_KEY são obrigatórios em produção")
            }
            _ => {
                tracing::warn!(
                    "DATA_ENCRYPTION_KEYS/BLIND_INDEX_KEY ausentes; usando chaves de desenvolvimento"
                );
                Crypto::development()
            }
        };

        let config = Self {
            environment,
            bind_addr: env_or("API_BIND_ADDR", "0.0.0.0:8080"),
            database_url: env_or(
                "DATABASE_URL",
                "postgres://zylara:zylara_dev@localhost:5432/zylara",
            ),
            public_api_url,
            public_web_url,
            smtp_host: env_or("SMTP_HOST", "localhost"),
            smtp_port: env_u64("SMTP_PORT", 1025) as u16,
            smtp_security,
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
            non_streaming_timeout_secs: env_u64("NON_STREAMING_TIMEOUT_SECS", 120),
            inference_concurrency: env_u64("INFERENCE_CONCURRENCY", 64).max(1) as usize,
            active_log_retention_days,
            health_rpm,
            price_max_change_factor,
            trusted_proxy_cidrs,
            crypto,
        };
        config.validate()?;
        Ok(config)
    }

    pub fn is_production(&self) -> bool {
        self.environment.is_production()
    }

    /// Nome público do ambiente exposto no healthcheck (`production`/`development`).
    pub fn environment_name(&self) -> &'static str {
        if self.is_production() {
            "production"
        } else {
            "development"
        }
    }

    fn validate(&self) -> Result<()> {
        if !self.is_production() {
            return Ok(());
        }
        require_https("PUBLIC_API_URL", &self.public_api_url)?;
        require_https("PUBLIC_WEB_URL", &self.public_web_url)?;
        require_https("GOOGLE_AUTH_URL", &self.google_auth_url)?;
        require_https("GOOGLE_TOKEN_URL", &self.google_token_url)?;
        require_https("GOOGLE_JWKS_URL", &self.google_jwks_url)?;
        require_https("GOOGLE_REDIRECT_URL", &self.google_redirect_url)?;
        require_https("STRIPE_API_URL", &self.stripe_api_url)?;
        require_https("MODELS_DEV_URL", &self.models_dev_url)?;
        for upstream in &self.upstreams {
            require_https(
                &format!("upstream {}.base_url", upstream.id),
                &upstream.base_url,
            )?;
            require_https(
                &format!("upstream {}.models_url", upstream.id),
                &upstream.models_url,
            )?;
        }
        if self.smtp_security == SmtpSecurity::None {
            bail!("SMTP_SECURITY precisa usar starttls ou tls em produção");
        }
        match database_tls_mode(&self.database_url).as_deref() {
            Some("verify-full") => {}
            _ => bail!("DATABASE_URL precisa usar sslmode=verify-full em produção"),
        }
        if self.database_url.contains("zylara_dev") {
            bail!("DATABASE_URL não pode usar as credenciais de desenvolvimento em produção");
        }
        if self.stripe_secret_key.is_some() && self.stripe_webhook_secret.is_none() {
            bail!("STRIPE_WEBHOOK_SECRET é obrigatório quando o Stripe está configurado");
        }
        if self.google_client_id.is_some() != self.google_client_secret.is_some() {
            bail!("GOOGLE_CLIENT_ID e GOOGLE_CLIENT_SECRET devem ser configurados juntos");
        }
        Ok(())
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
            environment: Environment::Development,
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
            non_streaming_timeout_secs: 120,
            inference_concurrency: 64,
            active_log_retention_days: 30,
            health_rpm: 120,
            price_max_change_factor: 5.0,
            trusted_proxy_cidrs: Vec::new(),
            crypto: Crypto::for_tests(),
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
        for (label, raw) in [
            ("base_url", upstream.base_url.as_str()),
            ("models_url", upstream.models_url.as_str()),
        ] {
            let url = url::Url::parse(raw)
                .with_context(|| format!("{label} inválida para {}", upstream.id))?;
            anyhow::ensure!(
                matches!(url.scheme(), "http" | "https") && url.host_str().is_some(),
                "{label} inválida para {}: use http(s) com host",
                upstream.id
            );
        }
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
    fn smtp_security_rejects_unknown_values_instead_of_disabling_tls() {
        assert_eq!(parse_smtp_security("starttls").unwrap(), SmtpSecurity::StartTls);
        assert_eq!(parse_smtp_security("TLS").unwrap(), SmtpSecurity::Tls);
        assert_eq!(parse_smtp_security("none").unwrap(), SmtpSecurity::None);
        assert!(parse_smtp_security("startls").is_err());
    }

    #[test]
    fn production_validation_rejects_http_smtp_none_and_missing_tls() {
        let mut config = Config::for_tests(
            "http://localhost:8080",
            "postgres://user:pass@localhost:5432/db",
            Vec::new(),
            HashMap::new(),
        );
        config.environment = Environment::Production;
        assert!(config.validate().is_err());
        config.public_api_url = "https://api.zylara.dev".into();
        config.public_web_url = "https://zylara.dev".into();
        config.google_redirect_url = "https://api.zylara.dev/auth/google/callback".into();
        config.smtp_security = SmtpSecurity::StartTls;
        config.database_url = "postgres://app:secret@db:5432/zylara?sslmode=verify-full".into();
        assert!(config.validate().is_ok());
        config.stripe_secret_key = Some("sk_live_x".into());
        assert!(config.validate().is_err(), "stripe sem webhook secret deve falhar");
    }

    #[test]
    fn debug_output_redacts_secrets() {
        let mut config = Config::for_tests(
            "http://localhost:8080",
            "postgres://user:supersecret@localhost:5432/db",
            Vec::new(),
            HashMap::new(),
        );
        config.stripe_secret_key = Some("sk_test_topsecret".into());
        config.stripe_webhook_secret = Some("whsec_topsecret".into());
        let rendered = format!("{config:?}");
        assert!(!rendered.contains("supersecret"));
        assert!(!rendered.contains("sk_test_topsecret"));
        assert!(!rendered.contains("whsec_topsecret"));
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
