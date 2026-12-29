//! Tauri commands for the native ZylaraAI provider: account login, credits,
//! quota, usage, API keys and Stripe checkout. Secrets never cross this IPC
//! boundary; only account status and JSON payloads are returned.

use serde_json::Value;
use tauri::{AppHandle, State};

use crate::state::AppState;
use crate::zylara::types::{
    ZylaraApiKeyInput, ZylaraAuthStatus, ZylaraCheckoutInput, ZylaraLoginChallenge,
    ZylaraQuotaInput, ZylaraUsageParams,
};

#[tauri::command]
pub fn zylara_auth_status(app: AppHandle) -> ZylaraAuthStatus {
    crate::zylara::auth_status(&app)
}

#[tauri::command]
pub async fn zylara_login_start(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<ZylaraLoginChallenge, String> {
    crate::zylara::login_start(&app, &state).await
}

#[tauri::command]
pub async fn zylara_login_wait(
    app: AppHandle,
    state: State<'_, AppState>,
    attempt_id: String,
) -> Result<ZylaraAuthStatus, String> {
    crate::zylara::login_wait(&app, &state, &attempt_id).await
}

#[tauri::command]
pub fn zylara_login_cancel(state: State<'_, AppState>, attempt_id: String) -> Result<(), String> {
    crate::zylara::login_cancel(&state, &attempt_id)
}

#[tauri::command]
pub async fn zylara_sign_out(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<ZylaraAuthStatus, String> {
    crate::zylara::sign_out(&app, &state).await
}

#[tauri::command]
pub async fn zylara_overview(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<Value, String> {
    crate::zylara::overview(&app, &state).await
}

#[tauri::command]
pub async fn zylara_set_quota(
    app: AppHandle,
    state: State<'_, AppState>,
    input: ZylaraQuotaInput,
) -> Result<Value, String> {
    crate::zylara::set_quota(
        &app,
        &state,
        input.monthly_limit_micro_credits,
        input.low_balance_threshold_micro_credits,
    )
    .await
}

#[tauri::command]
pub async fn zylara_usage(
    app: AppHandle,
    state: State<'_, AppState>,
    params: ZylaraUsageParams,
) -> Result<Value, String> {
    crate::zylara::usage(&app, &state, params).await
}

#[tauri::command]
pub async fn zylara_usage_summary(
    app: AppHandle,
    state: State<'_, AppState>,
    params: ZylaraUsageParams,
) -> Result<Value, String> {
    crate::zylara::usage_summary(&app, &state, params).await
}

#[tauri::command]
pub async fn zylara_credits_ledger(
    app: AppHandle,
    state: State<'_, AppState>,
    before_id: Option<i64>,
    limit: Option<i64>,
) -> Result<Value, String> {
    crate::zylara::ledger(&app, &state, before_id, limit).await
}

#[tauri::command]
pub async fn zylara_api_keys_list(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<Value, String> {
    crate::zylara::api_keys_list(&app, &state).await
}

#[tauri::command]
pub async fn zylara_api_keys_create(
    app: AppHandle,
    state: State<'_, AppState>,
    input: ZylaraApiKeyInput,
) -> Result<Value, String> {
    crate::zylara::api_keys_create(&app, &state, &input.name).await
}

#[tauri::command]
pub async fn zylara_api_keys_revoke(
    app: AppHandle,
    state: State<'_, AppState>,
    key_id: String,
) -> Result<Value, String> {
    crate::zylara::api_keys_revoke(&app, &state, &key_id).await
}

#[tauri::command]
pub async fn zylara_billing_catalog(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<Value, String> {
    crate::zylara::billing_catalog(&app, &state).await
}

#[tauri::command]
pub async fn zylara_create_checkout(
    app: AppHandle,
    state: State<'_, AppState>,
    input: ZylaraCheckoutInput,
) -> Result<Value, String> {
    crate::zylara::create_checkout(
        &app,
        &state,
        input.pack_id.as_deref(),
        input.plan_id.as_deref(),
    )
    .await
}

#[tauri::command]
pub async fn zylara_billing_portal(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<Value, String> {
    crate::zylara::billing_portal(&app, &state).await
}

#[cfg(test)]
mod tests {
    #[test]
    fn zylara_commands_are_registered() {
        let lib = include_str!("../lib.rs");
        for command in [
            "commands::zylara::zylara_auth_status",
            "commands::zylara::zylara_login_start",
            "commands::zylara::zylara_login_wait",
            "commands::zylara::zylara_login_cancel",
            "commands::zylara::zylara_sign_out",
            "commands::zylara::zylara_overview",
            "commands::zylara::zylara_set_quota",
            "commands::zylara::zylara_usage",
            "commands::zylara::zylara_usage_summary",
            "commands::zylara::zylara_credits_ledger",
            "commands::zylara::zylara_api_keys_list",
            "commands::zylara::zylara_api_keys_create",
            "commands::zylara::zylara_api_keys_revoke",
            "commands::zylara::zylara_billing_catalog",
            "commands::zylara::zylara_create_checkout",
            "commands::zylara::zylara_billing_portal",
        ] {
            assert!(
                lib.contains(command),
                "comando {command} não está registrado no generate_handler!"
            );
        }
    }
}
