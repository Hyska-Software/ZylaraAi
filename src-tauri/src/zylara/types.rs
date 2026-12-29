//! IPC DTOs for the native ZylaraAI provider. None of these structs carries a
//! token or API key; secrets stay in `config` / the zylara client module.

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ZylaraLoginChallenge {
    pub attempt_id: String,
    pub auth_url: String,
    pub expires_at: i64,
    pub browser_opened: bool,
    pub browser_error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ZylaraAccountSummary {
    pub email: String,
    pub name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ZylaraAuthStatus {
    /// `signed-in` | `signed-out`
    pub state: String,
    pub account: Option<ZylaraAccountSummary>,
    pub access_expires_at: Option<i64>,
    pub has_refresh_token: bool,
    /// True when a `zylara-ai` inference API key is saved locally (or in env).
    pub api_key_configured: bool,
    pub web_base_url: String,
    /// API origin where the OAuth login page and `/oauth/authorize` live.
    pub api_base_url: String,
    pub billing_url: String,
    pub api_keys_url: String,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ZylaraUsageParams {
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

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ZylaraQuotaInput {
    #[serde(default)]
    pub monthly_limit_micro_credits: Option<i64>,
    #[serde(default)]
    pub low_balance_threshold_micro_credits: Option<i64>,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ZylaraCheckoutInput {
    #[serde(default)]
    pub pack_id: Option<String>,
    #[serde(default)]
    pub plan_id: Option<String>,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ZylaraApiKeyInput {
    #[serde(default)]
    pub name: String,
}
