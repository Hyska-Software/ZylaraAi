//! Tauri command surface for the plugin platform (`docs/PLUGINS.md`).

use tauri::{AppHandle, State};
use tauri_plugin_opener::OpenerExt;

use crate::plugins::{
    InstallOptions, PluginLocaleBundle, PluginManager, PluginPackageInspection, PluginRecord,
    PluginSnapshot, PluginStoreView, PluginToolResult, PluginUpdateInfo,
};
use crate::state::AppState;

fn to_error(error: impl std::fmt::Display) -> String {
    format!("{error:#}")
}

fn manager<'a>(state: &'a State<'_, AppState>) -> &'a PluginManager {
    &state.plugins
}

fn active_turn_error(operation: &str) -> String {
    format!(
        "PLUGIN_TURN_ACTIVE: finish or cancel active turns before {operation}"
    )
}

/// User-facing installs must carry the permission list the consent dialog
/// showed. Without it a fresh install would silently grant nothing (fail-closed
/// in `resolve_grants`) — failing here produces an actionable message instead of
/// a plugin that installs disabled for no visible reason.
fn require_consent(granted: Option<Vec<String>>) -> Result<Vec<String>, String> {
    granted.ok_or_else(|| {
        "PLUGIN_PERMISSIONS_REQUIRED: the installer must send the permissions the user approved"
            .to_string()
    })
}

#[tauri::command]
pub fn list_plugins(state: State<'_, AppState>) -> PluginSnapshot {
    manager(&state).snapshot()
}

#[tauri::command]
pub async fn inspect_plugin_package(
    state: State<'_, AppState>,
    path: String,
) -> Result<PluginPackageInspection, String> {
    let manager = state.plugins.clone();
    tauri::async_runtime::spawn_blocking(move || {
        manager
            .inspect(std::path::Path::new(&path))
            .map_err(to_error)
    })
    .await
    .map_err(to_error)?
}

#[tauri::command]
pub async fn inspect_plugin_folder(
    state: State<'_, AppState>,
    path: String,
) -> Result<PluginPackageInspection, String> {
    let manager = state.plugins.clone();
    tauri::async_runtime::spawn_blocking(move || {
        manager
            .inspect_dev_folder(std::path::Path::new(&path))
            .map_err(to_error)
    })
    .await
    .map_err(to_error)?
}

#[tauri::command]
pub async fn inspect_plugin_url(
    state: State<'_, AppState>,
    url: String,
) -> Result<PluginPackageInspection, String> {
    let limit = crate::plugins::contract::limits().trusted_package_bytes as usize;
    let bytes = crate::plugins::rpc::fetch_package_bytes(
        &url,
        limit,
        std::time::Duration::from_secs(120),
    )
    .await
    .map_err(to_error)?;
    // ZIP parsing and hashing are blocking; keep them off the async runtime.
    let manager = state.plugins.clone();
    tauri::async_runtime::spawn_blocking(move || manager.inspect_bytes(&bytes).map_err(to_error))
        .await
        .map_err(to_error)?
}

#[tauri::command]
pub async fn install_plugin(
    state: State<'_, AppState>,
    path: String,
    granted_permissions: Option<Vec<String>>,
    allow_unsigned: Option<bool>,
    allow_key_rotation: Option<bool>,
) -> Result<PluginRecord, String> {
    let granted_permissions = require_consent(granted_permissions)?;
    let manager = state.plugins.clone();
    let turns_active = !state.active_turns().is_empty();
    // ZIP parsing, hashing and extraction are blocking; keep them off the
    // Tokio worker so the command never stalls the runtime.
    let record = tauri::async_runtime::spawn_blocking(move || {
        let path = std::path::Path::new(&path);
        let existing = manager
            .inspect(path)
            .ok()
            .map(|inspection| inspection.manifest.id)
            .and_then(|id| manager.record(&id))
            .is_some();
        if existing && turns_active {
            return Err(active_turn_error("updating a plugin"));
        }
        manager
            .install_with_rotation(
                path,
                InstallOptions {
                    source: "file".to_string(),
                    allow_unsigned: allow_unsigned.unwrap_or(false),
                    granted_permissions: Some(granted_permissions),
                },
                allow_key_rotation.unwrap_or(false),
            )
            .map_err(to_error)
    })
    .await
    .map_err(to_error)??;
    state.prune_unknown_dynamic_models();
    Ok(record)
}

#[tauri::command]
pub async fn install_plugin_folder(
    state: State<'_, AppState>,
    path: String,
    granted_permissions: Option<Vec<String>>,
) -> Result<PluginRecord, String> {
    let granted_permissions = require_consent(granted_permissions)?;
    let manager = state.plugins.clone();
    let turns_active = !state.active_turns().is_empty();
    let record = tauri::async_runtime::spawn_blocking(move || {
        let path = std::path::Path::new(&path);
        let existing = manager
            .inspect_dev_folder(path)
            .ok()
            .map(|inspection| inspection.manifest.id)
            .and_then(|id| manager.record(&id))
            .is_some();
        if existing && turns_active {
            return Err(active_turn_error("updating a plugin"));
        }
        manager
            .install_dev_folder(path, Some(granted_permissions))
            .map_err(to_error)
    })
    .await
    .map_err(to_error)??;
    state.prune_unknown_dynamic_models();
    Ok(record)
}

#[tauri::command]
pub async fn install_plugin_url(
    state: State<'_, AppState>,
    url: String,
    granted_permissions: Option<Vec<String>>,
    allow_unsigned: Option<bool>,
    allow_key_rotation: Option<bool>,
) -> Result<PluginRecord, String> {
    let granted_permissions = require_consent(granted_permissions)?;
    let limit = crate::plugins::contract::limits().trusted_package_bytes as usize;
    let bytes = crate::plugins::rpc::fetch_package_bytes(
        &url,
        limit,
        std::time::Duration::from_secs(120),
    )
    .await
    .map_err(to_error)?;
    if let Ok(inspection) = manager(&state).inspect_bytes(&bytes) {
        if manager(&state).record(&inspection.manifest.id).is_some()
            && !state.active_turns().is_empty()
        {
            return Err(active_turn_error("updating a plugin"));
        }
    }
    // Extraction, signature verification and the atomic swap are blocking: run
    // them off the Tokio worker like the file/folder install paths do.
    let manager = state.plugins.clone();
    let record = tauri::async_runtime::spawn_blocking(move || {
        manager
            .install_bytes_with_rotation(
                &bytes,
                InstallOptions {
                    source: "url".to_string(),
                    allow_unsigned: allow_unsigned.unwrap_or(false),
                    granted_permissions: Some(granted_permissions),
                },
                allow_key_rotation.unwrap_or(false),
            )
            .map_err(to_error)
    })
    .await
    .map_err(to_error)??;
    state.prune_unknown_dynamic_models();
    Ok(record)
}

#[tauri::command]
pub async fn uninstall_plugin(
    state: State<'_, AppState>,
    plugin_id: String,
    keep_data: Option<bool>,
) -> Result<(), String> {
    if !state.active_turns().is_empty() {
        return Err(active_turn_error("uninstalling a plugin"));
    }
    let manager = state.plugins.clone();
    let keep_data = keep_data.unwrap_or(false);
    tauri::async_runtime::spawn_blocking(move || {
        manager.uninstall(&plugin_id, keep_data).map_err(to_error)
    })
    .await
    .map_err(to_error)??;
    state.prune_unknown_dynamic_models();
    Ok(())
}

#[tauri::command]
pub fn set_plugin_enabled(
    state: State<'_, AppState>,
    plugin_id: String,
    enabled: bool,
) -> Result<PluginRecord, String> {
    let record = manager(&state)
        .set_enabled(&plugin_id, enabled)
        .map_err(to_error)?;
    state.prune_unknown_dynamic_models();
    Ok(record)
}

#[tauri::command]
pub fn set_plugin_permissions(
    state: State<'_, AppState>,
    plugin_id: String,
    permissions: Vec<String>,
) -> Result<PluginRecord, String> {
    let record = manager(&state)
        .set_permissions(&plugin_id, permissions)
        .map_err(to_error)?;
    state.prune_unknown_dynamic_models();
    Ok(record)
}

#[tauri::command]
pub async fn plugin_rpc(
    state: State<'_, AppState>,
    plugin_id: String,
    method: String,
    params: Option<serde_json::Value>,
) -> Result<serde_json::Value, String> {
    manager(&state)
        .rpc(&plugin_id, &method, params.unwrap_or(serde_json::json!({})))
        .await
        .map_err(to_error)
}

#[tauri::command]
pub fn plugin_call_result(
    state: State<'_, AppState>,
    result: PluginToolResult,
) -> Result<(), String> {
    manager(&state).complete_tool_call(result).map_err(to_error)
}

#[tauri::command]
pub fn list_plugin_logs(
    state: State<'_, AppState>,
    plugin_id: Option<String>,
    limit: Option<u32>,
    before_id: Option<i64>,
) -> Result<Vec<crate::plugins::PluginLogRow>, String> {
    manager(&state)
        .list_logs(plugin_id.as_deref(), limit.unwrap_or(100), before_id)
        .map_err(to_error)
}

#[tauri::command]
pub fn list_plugin_audit(
    state: State<'_, AppState>,
    plugin_id: Option<String>,
    limit: Option<u32>,
) -> Result<Vec<crate::plugins::PluginAuditRow>, String> {
    manager(&state)
        .list_audit(plugin_id.as_deref(), limit.unwrap_or(100))
        .map_err(to_error)
}

#[tauri::command]
pub fn list_plugin_tool_calls(
    state: State<'_, AppState>,
    plugin_id: String,
    limit: Option<u32>,
) -> Result<Vec<crate::plugins::PluginToolCallRow>, String> {
    manager(&state)
        .list_tool_calls(&plugin_id, limit.unwrap_or(100))
        .map_err(to_error)
}

#[tauri::command]
pub fn open_plugin_dir(app: AppHandle, state: State<'_, AppState>, plugin_id: String) -> Result<(), String> {
    let root = manager(&state).plugin_root(&plugin_id).map_err(to_error)?;
    if !root.is_dir() {
        return Err("PLUGIN_FILES_MISSING: plugin folder does not exist".to_string());
    }
    app.opener()
        .open_path(root.to_string_lossy().to_string(), None::<&str>)
        .map_err(to_error)
}

#[tauri::command]
pub fn open_plugins_dir(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    let root = manager(&state).plugins_dir();
    std::fs::create_dir_all(&root).map_err(to_error)?;
    app.opener()
        .open_path(root.to_string_lossy().to_string(), None::<&str>)
        .map_err(to_error)
}

#[tauri::command]
pub fn plugin_dev_reload(
    state: State<'_, AppState>,
    plugin_id: Option<String>,
) -> Result<(), String> {
    manager(&state)
        .dev_reload(plugin_id.as_deref())
        .map_err(to_error)?;
    state.prune_unknown_dynamic_models();
    Ok(())
}

#[tauri::command]
pub fn plugin_runtime_ready(state: State<'_, AppState>) -> Result<(), String> {
    manager(&state).mark_boot_complete().map_err(to_error)
}

#[tauri::command]
pub fn plugin_leave_safe_mode(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let settings = crate::config::load_settings(&app);
    manager(&state)
        .recover_from_safe_mode(&settings)
        .map_err(to_error)
}

#[tauri::command]
pub fn take_plugin_deep_link() -> Option<String> {
    crate::plugins::take_pending_deep_link()
}

/// Tracks which conversation the user currently has selected. `chat.*` RPCs
/// are scoped to this conversation so a plugin cannot enumerate or read other
/// conversations without the user selecting them.
#[tauri::command]
pub fn plugin_set_active_conversation(
    state: State<'_, AppState>,
    conversation_id: Option<String>,
) -> Result<(), String> {
    manager(&state).set_active_conversation(conversation_id);
    Ok(())
}

#[tauri::command]
pub async fn rotate_plugin_registry_key(
    state: State<'_, AppState>,
    url: String,
    confirmation: String,
) -> Result<PluginStoreView, String> {
    manager(&state)
        .rotate_registry_key(&url, &confirmation)
        .await
        .map_err(to_error)
}

#[tauri::command]
pub fn get_plugin_locales(state: State<'_, AppState>) -> PluginLocaleBundle {
    manager(&state).locale_bundle()
}

#[tauri::command]
pub fn plugin_asset_text(
    state: State<'_, AppState>,
    plugin_id: String,
    path: String,
) -> Result<String, String> {
    let path = manager(&state)
        .asset_path(&plugin_id, &path)
        .ok_or_else(|| "PLUGIN_ASSET_NOT_FOUND: asset is unavailable".to_string())?;
    let metadata = std::fs::metadata(&path).map_err(to_error)?;
    if metadata.len() > 10 * 1024 * 1024 {
        return Err("PLUGIN_ASSET_TOO_LARGE: asset exceeds 10 MiB".to_string());
    }
    std::fs::read_to_string(&path).map_err(to_error)
}

#[tauri::command]
pub async fn store_refresh(
    app: AppHandle,
    state: State<'_, AppState>,
    url: Option<String>,
    force: Option<bool>,
) -> Result<PluginStoreView, String> {
    let settings = crate::config::load_settings(&app);
    let url = url
        .filter(|url| !url.trim().is_empty())
        .unwrap_or(settings.plugin_registry_url);
    manager(&state)
        .store_view(&url, force.unwrap_or(false))
        .await
        .map_err(to_error)
}

#[tauri::command]
pub async fn check_plugin_updates(
    app: AppHandle,
    state: State<'_, AppState>,
    url: Option<String>,
    force: Option<bool>,
) -> Result<Vec<PluginUpdateInfo>, String> {
    let settings = crate::config::load_settings(&app);
    let url = url
        .filter(|url| !url.trim().is_empty())
        .unwrap_or(settings.plugin_registry_url);
    manager(&state)
        .check_updates(&url, force.unwrap_or(false))
        .await
        .map_err(to_error)
}

#[tauri::command]
pub async fn update_plugin(
    app: AppHandle,
    state: State<'_, AppState>,
    plugin_id: String,
    url: Option<String>,
    granted_permissions: Option<Vec<String>>,
    allow_key_rotation: Option<bool>,
) -> Result<PluginRecord, String> {
    if !state.active_turns().is_empty() {
        return Err(active_turn_error("updating a plugin"));
    }
    let granted_permissions = require_consent(granted_permissions)?;
    let settings = crate::config::load_settings(&app);
    let url = url
        .filter(|url| !url.trim().is_empty())
        .unwrap_or(settings.plugin_registry_url);
    let record = manager(&state)
        .update_from_registry_with_rotation(
            &url,
            &plugin_id,
            Some(granted_permissions),
            allow_key_rotation.unwrap_or(false),
        )
        .await
        .map_err(to_error)?;
    state.prune_unknown_dynamic_models();
    Ok(record)
}

#[tauri::command]
pub async fn install_plugin_store(
    app: AppHandle,
    state: State<'_, AppState>,
    plugin_id: String,
    url: Option<String>,
    granted_permissions: Option<Vec<String>>,
    allow_key_rotation: Option<bool>,
) -> Result<PluginRecord, String> {
    let granted_permissions = require_consent(granted_permissions)?;
    let settings = crate::config::load_settings(&app);
    let url = url
        .filter(|url| !url.trim().is_empty())
        .unwrap_or(settings.plugin_registry_url);
    if manager(&state).record(&plugin_id).is_some() && !state.active_turns().is_empty() {
        return Err(active_turn_error("updating a plugin"));
    }
    let record = manager(&state)
        .install_from_registry_with_rotation(
            &url,
            &plugin_id,
            Some(granted_permissions),
            allow_key_rotation.unwrap_or(false),
        )
        .await
        .map_err(to_error)?;
    state.prune_unknown_dynamic_models();
    Ok(record)
}

#[tauri::command]
pub async fn rollback_plugin(
    state: State<'_, AppState>,
    plugin_id: String,
) -> Result<PluginRecord, String> {
    if !state.active_turns().is_empty() {
        return Err(active_turn_error("rolling back a plugin"));
    }
    let manager = state.plugins.clone();
    let record = tauri::async_runtime::spawn_blocking(move || {
        manager.rollback(&plugin_id).map_err(to_error)
    })
    .await
    .map_err(to_error)??;
    state.prune_unknown_dynamic_models();
    Ok(record)
}

#[tauri::command]
pub fn set_plugin_auto_update(
    state: State<'_, AppState>,
    plugin_id: String,
    enabled: bool,
) -> Result<(), String> {
    manager(&state)
        .set_auto_update(&plugin_id, enabled)
        .map_err(to_error)
}

#[tauri::command]
pub fn set_plugin_secret(
    app: AppHandle,
    plugin_id: String,
    key: String,
    value: Option<String>,
) -> Result<(), String> {
    crate::config::set_plugin_secret(&app, &plugin_id, &key, value.as_deref())
        .map_err(to_error)
}

#[tauri::command]
pub fn list_plugin_secrets(app: AppHandle, plugin_id: String) -> Vec<String> {
    crate::config::plugin_secret_names(&app, &plugin_id)
}
