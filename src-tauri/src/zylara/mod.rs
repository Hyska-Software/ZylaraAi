//! Native ZylaraAI integration: OAuth login for the account, token refresh,
//! authenticated account/usage/billing calls and API key provisioning.
//!
//! Tokens never cross the IPC boundary. The renderer only receives account
//! status and JSON payloads from the ZylaraAI API.

pub mod client;
pub mod types;

use std::sync::Arc;

use parking_lot::Mutex;
use tokio_util::sync::CancellationToken;

pub use client::{
    api_keys_create, api_keys_list, api_keys_revoke, auth_status, billing_catalog, billing_portal,
    create_checkout, ledger, login_cancel, login_start, login_wait, overview, provider_base_url,
    set_quota, sign_out, usage, usage_summary,
};

/// Pending loopback login attempt. Mirrors the OpenAI OAuth state but is kept
/// separate so both providers can coexist without sharing credentials.
pub(crate) struct PendingZylaraLogin {
    pub(crate) attempt_id: String,
    pub(crate) expires_at: i64,
    pub(crate) cancel: CancellationToken,
    pub(crate) notify: Arc<tokio::sync::Notify>,
    pub(crate) result: Arc<Mutex<Option<Result<(), String>>>>,
}

/// Runtime state kept in `AppState`.
#[derive(Default)]
pub struct ZylaraState {
    pub(crate) pending: Mutex<Option<PendingZylaraLogin>>,
    pub(crate) refresh_lock: tokio::sync::Mutex<()>,
}

impl ZylaraState {
    pub fn new() -> Self {
        Self::default()
    }
}

#[cfg(test)]
mod tests {
    use super::client::web_links_for;

    #[test]
    fn links_are_derived_from_the_web_base() {
        assert_eq!(
            web_links_for("https://zylara.dev"),
            (
                "https://zylara.dev/billing".to_string(),
                "https://zylara.dev/api-keys".to_string()
            )
        );
        assert_eq!(
            web_links_for("http://localhost:8080/"),
            (
                "http://localhost:8080/billing".to_string(),
                "http://localhost:8080/api-keys".to_string()
            )
        );
    }
}
