//! Local and Docker computer-use backends.
//!
//! The model-facing tools live in `tools::code::computer`; this module only
//! implements the operating-system/Docker side. Screenshots are saved under
//! `<app-data>/computer/<conversation>/` and the agent receives dimensions and
//! a path; input actions are approved by the policy layer before reaching here.

use std::path::{Path, PathBuf};
use std::time::Duration;

use serde::Serialize;
use tokio_util::sync::CancellationToken;

use crate::domain::Settings;
use crate::workspace::exec::{self, ExecRequest};

pub mod browser;
pub mod control;
pub mod docker;
pub mod live;
#[cfg(windows)]
pub mod ocr;
pub mod stream;
#[cfg(windows)]
pub mod win;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ComputerSession {
    pub id: String,
    pub agent_id: Option<String>,
    pub conversation_id: String,
    pub backend: String,
    pub status: String,
    pub started_at: i64,
    pub ended_at: Option<i64>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ComputerActionRecord {
    pub id: String,
    pub session_id: String,
    pub agent_id: Option<String>,
    pub conversation_id: String,
    pub turn_id: String,
    pub tool: String,
    pub action: String,
    pub target: serde_json::Value,
    pub approval_scope: Option<String>,
    pub decision: Option<String>,
    pub result: String,
    pub error_code: Option<String>,
    pub error_message: Option<String>,
    pub redacted_text_len: Option<i64>,
    pub policy_rule: Option<String>,
    pub initiator: Option<String>,
    pub created_at: i64,
    pub ended_at: Option<i64>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ComputerScreenshot {
    pub path: String,
    pub width: u32,
    pub height: u32,
    pub display: String,
    pub captured_at: i64,
}

#[derive(Debug, Clone, Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ComputerWindow {
    pub id: String,
    pub title: String,
    pub app: String,
    #[serde(default)]
    pub minimized: bool,
    #[serde(default)]
    pub active: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ComputerBackend {
    Local,
    Docker,
}

pub fn backend(settings: &Settings) -> ComputerBackend {
    match settings.computer_environment.trim() {
        "this_computer" => ComputerBackend::Local,
        "private_desktop" => ComputerBackend::Docker,
        // `browser`/`off` have no desktop backend; tools are not injected in
        // those modes. Keep Local as a safe default for direct callers.
        "browser" | "off" => ComputerBackend::Local,
        _ => {
            if settings.execution_environment == "docker" {
                ComputerBackend::Docker
            } else {
                ComputerBackend::Local
            }
        }
    }
}

/// Per-conversation computer policy. Explicit values live in
/// `computer_control.mode`; an empty value keeps the legacy behavior derived
/// from the conversation permission mode and the persona capabilities.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum ComputerMode {
    Observe,
    Ask,
    Auto,
}

impl ComputerMode {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Observe => "observe",
            Self::Ask => "ask",
            Self::Auto => "auto",
        }
    }

    pub fn parse(value: &str) -> Option<Self> {
        match value.trim().to_ascii_lowercase().as_str() {
            "observe" => Some(Self::Observe),
            "ask" => Some(Self::Ask),
            "auto" => Some(Self::Auto),
            _ => None,
        }
    }
}

/// Explicit mode chosen for this conversation, when present.
pub fn explicit_mode(
    db: &crate::db::Db,
    conversation_id: &str,
) -> anyhow::Result<Option<ComputerMode>> {
    let raw = db.computer_mode(conversation_id)?;
    if raw.trim().is_empty() {
        return Ok(None);
    }
    ComputerMode::parse(&raw)
        .map(Some)
        .ok_or_else(|| anyhow::anyhow!("COMPUTER_MODE_INVALID: `{raw}`"))
}

/// Resolves the mode that actually governs computer/browser actions.
///
/// Legacy fallback (no explicit choice): Autonomous conversations behave as
/// `auto`; personas that can only observe the screen (`screenCapture` without
/// `computerUse`/`browserUse`) behave as `observe`; everything else asks.
pub fn effective_mode(
    db: &crate::db::Db,
    conversation_id: &str,
) -> anyhow::Result<ComputerMode> {
    if let Some(mode) = explicit_mode(db, conversation_id)? {
        return Ok(mode);
    }
    let Some(conversation) = db.get_conversation(conversation_id)? else {
        anyhow::bail!("COMPUTER_CONVERSATION_NOT_FOUND: `{conversation_id}`");
    };
    if conversation.permission_mode == crate::domain::PermissionMode::Autonomous {
        return Ok(ComputerMode::Auto);
    }
    if let Some(agent_id) = conversation.agent_id.as_deref() {
        if let Some(agent) = db.get_agent(agent_id)? {
            if !agent.capabilities.computer_use
                && !agent.capabilities.browser_use
                && agent.capabilities.screen_capture
            {
                return Ok(ComputerMode::Observe);
            }
        }
    }
    Ok(ComputerMode::Ask)
}

/// Desktop computer use is available in `auto`, `this_computer` and
/// `private_desktop`; the browser/off modes deliberately disable it.
pub fn desktop_enabled(settings: &Settings) -> bool {
    !matches!(
        settings.computer_environment.trim(),
        "browser" | "off"
    )
}

/// Per-conversation graphical container. The configured base name is kept as a
/// prefix so users can still find it, but two threads never share a desktop.
pub fn container_for(settings: &Settings, conversation_id: &str) -> String {
    let base = settings.computer_docker_container.trim();
    let base = if base.is_empty() { "zylara-computer" } else { base };
    let safe: String = conversation_id
        .chars()
        .map(|ch| if ch.is_ascii_alphanumeric() || ch == '-' || ch == '_' { ch } else { '-' })
        .collect();
    format!("{base}-{safe}")
}

pub fn prune_old_screenshots(root: &Path, cutoff_ms: i64) -> u64 {
    let mut removed = 0;
    let Ok(entries) = std::fs::read_dir(root) else {
        return 0;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        let Ok(metadata) = entry.metadata() else {
            continue;
        };
        if metadata.is_dir() {
            removed += prune_old_screenshots(&path, cutoff_ms);
            if std::fs::read_dir(&path)
                .map(|mut entries| entries.next().is_none())
                .unwrap_or(false)
            {
                let _ = std::fs::remove_dir(&path);
            }
            continue;
        }
        let modified = metadata
            .modified()
            .ok()
            .and_then(|time| time.duration_since(std::time::UNIX_EPOCH).ok())
            .map(|duration| duration.as_millis() as i64)
            .unwrap_or(0);
        if modified < cutoff_ms && std::fs::remove_file(&path).is_ok() {
            removed += 1;
        }
    }
    removed
}

fn screenshot_dir(data_dir: &Path, conversation_id: &str) -> PathBuf {
    let safe: String = conversation_id
        .chars()
        .map(|ch| if ch.is_ascii_alphanumeric() || ch == '-' || ch == '_' { ch } else { '-' })
        .collect();
    data_dir.join("computer").join(safe)
}

async fn sh(
    data_dir: &Path,
    program: &str,
    args: Vec<String>,
    timeout: Duration,
) -> anyhow::Result<exec::ExecOutput> {
    exec::run(
        ExecRequest {
            program: program.to_string(),
            args,
            cwd: data_dir.to_path_buf(),
            env: exec::sanitized_env(&[]),
            timeout,
            cancel: CancellationToken::new(),
            max_output_bytes: 2 * 1024 * 1024,
            stdin: None,
        },
        None,
    )
    .await
    .map_err(|error| anyhow::anyhow!("{error}"))
}

fn sh_quote(value: &str) -> String {
    format!("'{}'", value.replace('\'', "'\\''"))
}

/// Screenshot the primary virtual screen (Windows) or the Docker X display.
pub async fn screenshot(
    settings: &Settings,
    data_dir: &Path,
    conversation_id: &str,
) -> anyhow::Result<ComputerScreenshot> {
    let dir = screenshot_dir(data_dir, conversation_id);
    std::fs::create_dir_all(&dir)?;
    let path = dir.join(format!("shot-{}.png", uuid::Uuid::new_v4()));
    match backend(settings) {
        ComputerBackend::Local => {
            #[cfg(windows)]
            {
                return win::screenshot_async(settings, data_dir, conversation_id).await;
            }
            #[cfg(not(windows))]
            {
                let _ = (&dir, &path);
                anyhow::bail!(
                    "COMPUTER_UNSUPPORTED: captura local implementada no Windows; use Docker"
                );
            }
        }
        ComputerBackend::Docker => {
            use base64::Engine as _;
            let result = docker::request(
                settings,
                data_dir,
                conversation_id,
                "screenshot",
                serde_json::json!({}),
            )
            .await?;
            let encoded = result
                .get("data_base64")
                .and_then(serde_json::Value::as_str)
                .ok_or_else(|| anyhow::anyhow!("COMPUTER_SCREENSHOT_FAILED: agent returned no image"))?;
            let bytes = base64::engine::general_purpose::STANDARD
                .decode(encoded)
                .map_err(|error| anyhow::anyhow!("COMPUTER_SCREENSHOT_INVALID: {error}"))?;
            std::fs::write(&path, bytes)?;
        }
    }
    let (width, height) = image::image_dimensions(&path)
        .map_err(|error| anyhow::anyhow!("COMPUTER_SCREENSHOT_INVALID: {error}"))?;
    Ok(ComputerScreenshot {
        path: path.to_string_lossy().to_string(),
        width,
        height,
        display: if backend(settings) == ComputerBackend::Docker {
            ":99".to_string()
        } else {
            "primary".to_string()
        },
        captured_at: crate::domain::now_ms(),
    })
}

/// Windows titles that must never receive automated input (best effort). This
/// is intentionally conservative; the user still sees every approval.
pub fn is_sensitive_title(title: &str) -> bool {
    let title = title.to_lowercase();
    [
        "1password",
        "bitwarden",
        "keepass",
        "lastpass",
        "dashlane",
        "password",
        "senha",
        "credential",
        "windows security",
        "segurança do windows",
        "user account control",
        "paypal",
        "bank",
        "banco",
        "itau",
        "bradesco",
        "nubank",
    ]
    .iter()
    .any(|needle| title.contains(needle))
}

/// Title and application of the foreground window in one backend call.
pub async fn active_window(
    settings: &Settings,
    data_dir: &Path,
    conversation_id: &str,
) -> anyhow::Result<(String, String)> {
    match backend(settings) {
        ComputerBackend::Local => {
            #[cfg(windows)]
            {
                let _ = (data_dir, conversation_id);
                Ok(win::active_window())
            }
            #[cfg(not(windows))]
            {
                let _ = (data_dir, conversation_id);
                Ok((String::new(), String::new()))
            }
        }
        ComputerBackend::Docker => {
            ensure_container(settings, data_dir, conversation_id).await?;
            match docker::request(
                settings,
                data_dir,
                conversation_id,
                "active_window",
                serde_json::json!({}),
            )
            .await
            {
                Ok(value) => Ok((
                    value
                        .get("title")
                        .and_then(serde_json::Value::as_str)
                        .unwrap_or("")
                        .to_string(),
                    value
                        .get("app")
                        .and_then(serde_json::Value::as_str)
                        .unwrap_or("")
                        .to_string(),
                )),
                Err(error) if error.to_string().contains("COMPUTER_OP_UNSUPPORTED") => {
                    // Older images predate the `active_window` op; keep the
                    // previous docker-exec path working for them.
                    let title = docker_exec(
                        settings,
                        data_dir,
                        conversation_id,
                        "DISPLAY=:99 xdotool getactivewindow getwindowname",
                    )
                    .await?;
                    let app = docker_exec(
                        settings,
                        data_dir,
                        conversation_id,
                        "id=$(DISPLAY=:99 xdotool getactivewindow); DISPLAY=:99 xprop -id $id WM_CLASS 2>/dev/null | sed 's/.*= //'",
                    )
                    .await?;
                    Ok((
                        title.stdout.trim().to_string(),
                        app.stdout.trim().replace('"', ""),
                    ))
                }
                Err(error) => Err(error),
            }
        }
    }
}

pub async fn active_window_title(
    settings: &Settings,
    data_dir: &Path,
    conversation_id: &str,
) -> anyhow::Result<String> {
    Ok(active_window(settings, data_dir, conversation_id)
        .await?
        .0)
}

/// Application/process of the foreground window. Used for app allow/deny
/// policy before any input action.
pub async fn active_window_app(
    settings: &Settings,
    data_dir: &Path,
    conversation_id: &str,
) -> anyhow::Result<String> {
    Ok(active_window(settings, data_dir, conversation_id)
        .await?
        .1)
}

/// Opens an http(s) URL in the local default browser or in Chromium inside the
/// Docker desktop. The browser is then driven by the computer tools; this is
/// deliberately not an embedded WebView (remote content never shares the app
/// origin).
pub async fn open_url(
    settings: &Settings,
    data_dir: &Path,
    conversation_id: &str,
    raw_url: &str,
) -> anyhow::Result<()> {
    let parsed = url::Url::parse(raw_url.trim())
        .map_err(|error| anyhow::anyhow!("COMPUTER_URL_INVALID: {error}"))?;
    if !matches!(parsed.scheme(), "http" | "https") {
        anyhow::bail!(crate::i18n::t("computer.errors.urlScheme"));
    }
    match backend(settings) {
        ComputerBackend::Local => {
            #[cfg(windows)]
            {
                let output = sh(
                    data_dir,
                    "cmd",
                    vec![
                        "/C".to_string(),
                        "start".to_string(),
                        String::new(),
                        parsed.to_string(),
                    ],
                    Duration::from_secs(15),
                )
                .await?;
                if output.exit_code != Some(0) {
                    anyhow::bail!("COMPUTER_BROWSER_FAILED: {}", output.stderr.trim());
                }
            }
            #[cfg(not(windows))]
            {
                let opener = if cfg!(target_os = "macos") { "open" } else { "xdg-open" };
                let output = sh(
                    data_dir,
                    opener,
                    vec![parsed.to_string()],
                    Duration::from_secs(15),
                )
                .await?;
                if output.exit_code != Some(0) {
                    anyhow::bail!("COMPUTER_BROWSER_FAILED: {}", output.stderr.trim());
                }
            }
        }
        ComputerBackend::Docker => {
            docker::request(
                settings,
                data_dir,
                conversation_id,
                "open_url",
                serde_json::json!({ "url": parsed.as_str() }),
            )
            .await?;
        }
    }
    Ok(())
}

pub async fn click(
    settings: &Settings,
    data_dir: &Path,
    conversation_id: &str,
    x: i32,
    y: i32,
    button: &str,
    clicks: u8,
) -> anyhow::Result<()> {
    match backend(settings) {
        ComputerBackend::Local => {
            #[cfg(windows)]
            {
                let _ = (data_dir, conversation_id);
                let button = button.to_string();
                return tokio::task::spawn_blocking(move || win::click(x, y, &button, clicks))
                    .await
                    .map_err(|error| anyhow::anyhow!("COMPUTER_CLICK_FAILED: {error}"))?;
            }
            #[cfg(not(windows))]
            {
                anyhow::bail!("COMPUTER_UNSUPPORTED: use Docker neste sistema");
            }
        }
        ComputerBackend::Docker => {
            docker::request(
                settings,
                data_dir,
                conversation_id,
                "click",
                serde_json::json!({
                    "x": x,
                    "y": y,
                    "button": button,
                    "clicks": clicks.clamp(1, 3),
                }),
            )
            .await?;
        }
    }
    Ok(())
}

pub async fn type_text(
    settings: &Settings,
    data_dir: &Path,
    conversation_id: &str,
    text: &str,
) -> anyhow::Result<()> {
    if text.chars().count() > 4_000 {
        anyhow::bail!("COMPUTER_INPUT_TOO_LARGE: o texto passa de 4.000 caracteres");
    }
    match backend(settings) {
        ComputerBackend::Local => {
            #[cfg(windows)]
            {
                let _ = (data_dir, conversation_id);
                let text = text.to_string();
                return tokio::task::spawn_blocking(move || win::type_text(&text))
                    .await
                    .map_err(|error| anyhow::anyhow!("COMPUTER_TYPE_FAILED: {error}"))?;
            }
            #[cfg(not(windows))]
            {
                anyhow::bail!("COMPUTER_UNSUPPORTED: use Docker neste sistema");
            }
        }
        ComputerBackend::Docker => {
            docker::request(
                settings,
                data_dir,
                conversation_id,
                "type",
                serde_json::json!({ "text": text }),
            )
            .await?;
        }
    }
    Ok(())
}

pub async fn key(
    settings: &Settings,
    data_dir: &Path,
    conversation_id: &str,
    combo: &str,
) -> anyhow::Result<()> {
    let combo = combo.trim();
    if combo.is_empty() || combo.chars().count() > 80 {
        anyhow::bail!(crate::i18n::t("computer.errors.keyCombo"));
    }
    match backend(settings) {
        ComputerBackend::Local => {
            #[cfg(windows)]
            {
                let _ = (data_dir, conversation_id);
                let combo = combo.to_string();
                return tokio::task::spawn_blocking(move || win::key(&combo))
                    .await
                    .map_err(|error| anyhow::anyhow!("COMPUTER_KEY_FAILED: {error}"))?;
            }
            #[cfg(not(windows))]
            {
                anyhow::bail!("COMPUTER_UNSUPPORTED: use Docker neste sistema");
            }
        }
        ComputerBackend::Docker => {
            docker::request(
                settings,
                data_dir,
                conversation_id,
                "key",
                serde_json::json!({ "key": combo }),
            )
            .await?;
        }
    }
    Ok(())
}

pub async fn windows(
    settings: &Settings,
    data_dir: &Path,
    conversation_id: &str,
) -> anyhow::Result<Vec<ComputerWindow>> {
    match backend(settings) {
        ComputerBackend::Local => {
            #[cfg(windows)]
            {
                let _ = (data_dir, conversation_id);
                tokio::task::spawn_blocking(win::windows)
                    .await
                    .map_err(|error| anyhow::anyhow!("COMPUTER_WINDOWS_FAILED: {error}"))
            }
            #[cfg(not(windows))]
            {
                Ok(Vec::new())
            }
        }
        ComputerBackend::Docker => {
            let value = docker::request(
                settings,
                data_dir,
                conversation_id,
                "windows",
                serde_json::json!({}),
            )
            .await?;
            let windows: Vec<ComputerWindow> = serde_json::from_value(value)
                .map_err(|error| anyhow::anyhow!("COMPUTER_WINDOWS_FAILED: {error}"))?;
            Ok(windows)
        }
    }
}

/// Read-only accessibility tree. This is the text fallback for models without
/// vision: name/type/bounds/id of actionable elements on the Windows desktop.
pub async fn ui_tree(
    settings: &Settings,
    data_dir: &Path,
    conversation_id: &str,
) -> anyhow::Result<serde_json::Value> {
    ui_tree_scoped(settings, data_dir, conversation_id, false).await
}

/// Accessibility tree scoped to the foreground window (and its active popup)
/// when `active_only` is true. Docker only has a window list, not UIA.
pub async fn ui_tree_scoped(
    settings: &Settings,
    data_dir: &Path,
    conversation_id: &str,
    active_only: bool,
) -> anyhow::Result<serde_json::Value> {
    match backend(settings) {
        ComputerBackend::Local => {
            #[cfg(windows)]
            {
                let _ = (data_dir, conversation_id);
                tokio::task::spawn_blocking(move || win::ui_tree_scoped(active_only))
                    .await
                    .map_err(|error| anyhow::anyhow!("COMPUTER_TREE_FAILED: {error}"))?
            }
            #[cfg(not(windows))]
            {
                let _ = active_only;
                Ok(serde_json::Value::Array(Vec::new()))
            }
        }
        ComputerBackend::Docker => Ok(serde_json::to_value(
            windows(settings, data_dir, conversation_id).await?,
        )?),
    }
}

/// Visible text of the foreground window (or `window_id`) through UI
/// Automation. The private desktop has no UIA; only the local Windows desktop
/// and the controlled browser (page extract) provide text.
pub async fn extract_text(
    settings: &Settings,
    data_dir: &Path,
    conversation_id: &str,
    window_id: Option<&str>,
    max_chars: usize,
) -> anyhow::Result<String> {
    match backend(settings) {
        ComputerBackend::Local => {
            #[cfg(windows)]
            {
                let _ = (data_dir, conversation_id);
                let window_id = window_id.map(str::to_string);
                tokio::task::spawn_blocking(move || win::extract_text(window_id.as_deref(), max_chars))
                    .await
                    .map_err(|error| anyhow::anyhow!("COMPUTER_TREE_FAILED: {error}"))?
            }
            #[cfg(not(windows))]
            {
                let _ = (window_id, max_chars);
                anyhow::bail!("COMPUTER_UNSUPPORTED: text extraction requires the local Windows desktop")
            }
        }
        ComputerBackend::Docker => {
            let _ = (window_id, max_chars);
            anyhow::bail!(
                "COMPUTER_UNSUPPORTED: the private desktop has no UI Automation text extraction; use the browser target for web pages"
            )
        }
    }
}

pub async fn drag(
    settings: &Settings,
    data_dir: &Path,
    conversation_id: &str,
    from_x: i32,
    from_y: i32,
    to_x: i32,
    to_y: i32,
    button: &str,
) -> anyhow::Result<()> {
    match backend(settings) {
        ComputerBackend::Local => {
            #[cfg(windows)]
            {
                let _ = (data_dir, conversation_id);
                let button = button.to_string();
                return tokio::task::spawn_blocking(move || {
                    win::drag(from_x, from_y, to_x, to_y, &button)
                })
                .await
                .map_err(|error| anyhow::anyhow!("COMPUTER_DRAG_FAILED: {error}"))?;
            }
            #[cfg(not(windows))]
            {
                anyhow::bail!("COMPUTER_UNSUPPORTED: use Docker neste sistema");
            }
        }
        ComputerBackend::Docker => {
            docker::request(
                settings,
                data_dir,
                conversation_id,
                "drag",
                serde_json::json!({
                    "fromX": from_x,
                    "fromY": from_y,
                    "toX": to_x,
                    "toY": to_y,
                    "button": button,
                }),
            )
            .await?;
        }
    }
    Ok(())
}

pub async fn scroll(
    settings: &Settings,
    data_dir: &Path,
    conversation_id: &str,
    x: i32,
    y: i32,
    delta: i32,
) -> anyhow::Result<()> {
    let delta = delta.clamp(-2_400, 2_400);
    if delta == 0 {
        return Ok(());
    }
    match backend(settings) {
        ComputerBackend::Local => {
            #[cfg(windows)]
            {
                let _ = (data_dir, conversation_id);
                return tokio::task::spawn_blocking(move || win::scroll(x, y, delta))
                    .await
                    .map_err(|error| anyhow::anyhow!("COMPUTER_SCROLL_FAILED: {error}"))?;
            }
            #[cfg(not(windows))]
            {
                anyhow::bail!("COMPUTER_UNSUPPORTED: use Docker neste sistema");
            }
        }
        ComputerBackend::Docker => {
            docker::request(
                settings,
                data_dir,
                conversation_id,
                "scroll",
                serde_json::json!({ "x": x, "y": y, "delta": delta }),
            )
            .await?;
        }
    }
    Ok(())
}

pub async fn move_pointer(
    settings: &Settings,
    data_dir: &Path,
    conversation_id: &str,
    x: i32,
    y: i32,
) -> anyhow::Result<()> {
    match backend(settings) {
        ComputerBackend::Local => {
            #[cfg(windows)]
            {
                let _ = (data_dir, conversation_id);
                return tokio::task::spawn_blocking(move || win::move_pointer(x, y))
                    .await
                    .map_err(|error| anyhow::anyhow!("COMPUTER_MOVE_FAILED: {error}"))?;
            }
            #[cfg(not(windows))]
            {
                anyhow::bail!("COMPUTER_UNSUPPORTED: use Docker neste sistema");
            }
        }
        ComputerBackend::Docker => {
            docker::request(
                settings,
                data_dir,
                conversation_id,
                "move",
                serde_json::json!({ "x": x, "y": y }),
            )
            .await?;
        }
    }
    Ok(())
}

pub async fn clipboard_read(
    settings: &Settings,
    data_dir: &Path,
    conversation_id: &str,
) -> anyhow::Result<String> {
    match backend(settings) {
        ComputerBackend::Local => {
            #[cfg(windows)]
            {
                let _ = (data_dir, conversation_id);
                return tokio::task::spawn_blocking(win::clipboard_read)
                    .await
                    .map_err(|error| anyhow::anyhow!("COMPUTER_CLIPBOARD_FAILED: {error}"))?;
            }
            #[cfg(not(windows))]
            {
                anyhow::bail!("COMPUTER_UNSUPPORTED: clipboard local implementado no Windows");
            }
        }
        ComputerBackend::Docker => {
            let value = docker::request(
                settings,
                data_dir,
                conversation_id,
                "clipboard_read",
                serde_json::json!({}),
            )
            .await?;
            Ok(value
                .get("text")
                .and_then(serde_json::Value::as_str)
                .unwrap_or("")
                .to_string())
        }
    }
}

pub async fn clipboard_write(
    settings: &Settings,
    data_dir: &Path,
    conversation_id: &str,
    text: &str,
) -> anyhow::Result<()> {
    if text.chars().count() > 20_000 {
        anyhow::bail!("COMPUTER_CLIPBOARD_TOO_LARGE: o texto passa de 20.000 caracteres");
    }
    match backend(settings) {
        ComputerBackend::Local => {
            #[cfg(windows)]
            {
                let _ = (data_dir, conversation_id);
                let text = text.to_string();
                return tokio::task::spawn_blocking(move || win::clipboard_write(&text))
                    .await
                    .map_err(|error| anyhow::anyhow!("COMPUTER_CLIPBOARD_FAILED: {error}"))?;
            }
            #[cfg(not(windows))]
            {
                anyhow::bail!("COMPUTER_UNSUPPORTED: clipboard local implementado no Windows");
            }
        }
        ComputerBackend::Docker => {
            docker::request(
                settings,
                data_dir,
                conversation_id,
                "clipboard_write",
                serde_json::json!({ "text": text }),
            )
            .await?;
        }
    }
    Ok(())
}

pub async fn focus(
    settings: &Settings,
    data_dir: &Path,
    conversation_id: &str,
    window_id: &str,
) -> anyhow::Result<()> {
    window_action(settings, data_dir, conversation_id, window_id, "focus")
        .await
        .map(|_| ())
}

/// Focus, minimize, maximize or restore a visible window and return its state
/// after the operation (verified by the backend).
pub async fn window_action(
    settings: &Settings,
    data_dir: &Path,
    conversation_id: &str,
    window_id: &str,
    action: &str,
) -> anyhow::Result<ComputerWindow> {
    match backend(settings) {
        ComputerBackend::Local => {
            #[cfg(windows)]
            {
                let _ = (data_dir, conversation_id);
                let window_id = window_id.to_string();
                let action = action.to_string();
                return tokio::task::spawn_blocking(move || win::window_action(&window_id, &action))
                    .await
                    .map_err(|error| anyhow::anyhow!("COMPUTER_WINDOW_FAILED: {error}"))?;
            }
            #[cfg(not(windows))]
            {
                let _ = (window_id, action);
                anyhow::bail!("COMPUTER_UNSUPPORTED: use Docker neste sistema");
            }
        }
        ComputerBackend::Docker => {
            let op = match action {
                "focus" | "minimize" | "maximize" | "restore" => action,
                other => anyhow::bail!("COMPUTER_OP_UNSUPPORTED: `{other}`"),
            };
            let value = docker::request(
                settings,
                data_dir,
                conversation_id,
                op,
                serde_json::json!({ "windowId": window_id }),
            )
            .await?;
            Ok(window_from_value(&value, window_id))
        }
    }
}

fn window_from_value(value: &serde_json::Value, fallback_id: &str) -> ComputerWindow {
    let read = |key: &str| {
        value
            .get(key)
            .and_then(serde_json::Value::as_str)
            .unwrap_or("")
            .to_string()
    };
    let flag = |key: &str| value.get(key).and_then(serde_json::Value::as_bool).unwrap_or(false);
    let id = read("id");
    ComputerWindow {
        id: if id.is_empty() {
            fallback_id.to_string()
        } else {
            id
        },
        title: read("title"),
        app: read("app"),
        minimized: flag("minimized"),
        active: flag("active"),
    }
}

async fn docker_exec(
    settings: &Settings,
    data_dir: &Path,
    conversation_id: &str,
    command: &str,
) -> anyhow::Result<exec::ExecOutput> {
    sh(
        data_dir,
        "docker",
        vec![
            "exec".into(),
            container_for(settings, conversation_id),
            "sh".into(),
            "-lc".into(),
            command.to_string(),
        ],
        Duration::from_secs(30),
    )
    .await
}

pub async fn remove_container(
    settings: &Settings,
    data_dir: &Path,
    conversation_id: &str,
) -> anyhow::Result<()> {
    let container = container_for(settings, conversation_id);
    docker::forget(&container);
    let output = sh(
        data_dir,
        "docker",
        vec!["rm".into(), "-f".into(), container],
        Duration::from_secs(30),
    )
    .await?;
    if output.exit_code != Some(0) && !output.stderr.contains("No such container") {
        anyhow::bail!("COMPUTER_CONTAINER_REMOVE_FAILED: {}", output.stderr.trim());
    }
    Ok(())
}

pub async fn verify_stream_support(settings: &Settings, data_dir: &Path, conversation_id: &str) -> anyhow::Result<()> {
    let result = docker_exec(settings, data_dir, conversation_id, "command -v socat >/dev/null && test -x /usr/local/bin/zylara-clear-input && test -x /usr/local/bin/zylara-agent && test -f /tmp/x11vnc-view.log && test -f /tmp/x11vnc-control.log").await?;
    if result.exit_code != Some(0) {
        anyhow::bail!(crate::i18n::t("computer.errors.imageOutdated"));
    }
    Ok(())
}

/// Resolves the loopback noVNC URL of a conversation's container.
pub async fn vnc_url(
    settings: &Settings,
    data_dir: &Path,
    conversation_id: &str,
) -> anyhow::Result<String> {
    let output = sh(
        data_dir,
        "docker",
        vec![
            "port".into(),
            container_for(settings, conversation_id),
            "6080/tcp".into(),
        ],
        Duration::from_secs(10),
    )
    .await?;
    if output.exit_code != Some(0) {
        anyhow::bail!(crate::i18n::t_args(
            "computer.errors.noVncUnpublished",
            &[("error", output.stderr.trim())],
        ));
    }
    let port = output
        .stdout
        .lines()
        .next()
        .and_then(|line| line.rsplit(':').next())
        .and_then(|value| value.trim().parse::<u16>().ok())
        .ok_or_else(|| anyhow::anyhow!(crate::i18n::t("computer.errors.noVncPort")))?;
    Ok(format!("http://127.0.0.1:{port}/vnc.html"))
}

pub async fn ensure_container(
    settings: &Settings,
    data_dir: &Path,
    conversation_id: &str,
) -> anyhow::Result<()> {
    let gate = control::gate(conversation_id);
    let _startup = gate.startup.lock().await;
    let name = container_for(settings, conversation_id);
    let inspect = sh(
        data_dir,
        "docker",
        vec![
            "inspect".into(),
            "-f".into(),
            "{{.State.Running}}".into(),
            name.clone(),
        ],
        Duration::from_secs(10),
    )
    .await?;
    if inspect.exit_code == Some(0) && inspect.stdout.trim() == "true" {
        return Ok(());
    }
    if inspect.exit_code == Some(0) {
        let start = sh(
            data_dir,
            "docker",
            vec!["start".into(), name.clone()],
            Duration::from_secs(30),
        )
        .await?;
        if start.exit_code == Some(0) {
            return Ok(());
        }
    }
    // A stopped engine looks like a container problem here: bring Docker
    // Desktop up (bounded) so the start below has a chance instead of failing
    // with the raw named-pipe error.
    if crate::workspace::docker::error_is_daemon_down(&inspect.stderr) {
        crate::workspace::docker::ensure(data_dir, Duration::from_secs(120))
            .await
            .map_err(|_| anyhow::anyhow!(crate::i18n::t("computer.errors.dockerDaemon")))?;
    }
    let mut args = vec![
        "run".to_string(),
        "-d".to_string(),
        "--name".to_string(),
        name.clone(),
        "--cap-drop".to_string(),
        "ALL".to_string(),
        "--security-opt".to_string(),
        "no-new-privileges".to_string(),
        "--label".to_string(),
        "zylara.owner=zylara".to_string(),
        "--pids-limit".to_string(),
        "256".to_string(),
        "--memory".to_string(),
        "2g".to_string(),
        "--cpus".to_string(),
        "2".to_string(),
        "--network".to_string(),
        if settings.docker_network {
            "bridge".to_string()
        } else {
            "none".to_string()
        },
    ];
    args.push(settings.computer_docker_image.clone());
    let run = sh(data_dir, "docker", args, Duration::from_secs(120)).await?;
    if run.exit_code != Some(0) {
        anyhow::bail!(crate::i18n::t_args(
            "computer.errors.dockerStart",
            &[
                ("image", &settings.computer_docker_image),
                ("error", run.stderr.trim()),
            ],
        ));
    }
    // Give Xvfb/the desktop a brief moment to come up.
    tokio::time::sleep(Duration::from_millis(700)).await;
    Ok(())
}

/// A screen-text match from the Windows OCR fallback, in absolute desktop
/// coordinates (the virtual-screen origin is already applied).
#[derive(Debug, Clone)]
pub struct OcrMatch {
    pub text: String,
    pub line: String,
    pub x: i32,
    pub y: i32,
    pub width: i32,
    pub height: i32,
}

/// OCR text search for canvas/game windows without UI Automation elements.
/// Local Windows desktop only; coordinates are absolute virtual-screen pixels.
pub async fn find_text(
    settings: &Settings,
    data_dir: &Path,
    conversation_id: &str,
    image_path: &Path,
    query: &str,
    limit: usize,
) -> anyhow::Result<Vec<OcrMatch>> {
    match backend(settings) {
        ComputerBackend::Local => {
            #[cfg(windows)]
            {
                let _ = (data_dir, conversation_id);
                let path = image_path.to_path_buf();
                let query = query.to_string();
                let matches = tokio::task::spawn_blocking(move || ocr::find(&path, &query, limit))
                    .await
                    .map_err(|error| anyhow::anyhow!("COMPUTER_OCR_FAILED: {error}"))??;
                let origin = win::virtual_screen_origin();
                Ok(matches
                    .into_iter()
                    .map(|item| OcrMatch {
                        text: item.text,
                        line: item.line,
                        x: item.x + origin.0,
                        y: item.y + origin.1,
                        width: item.width,
                        height: item.height,
                    })
                    .collect())
            }
            #[cfg(not(windows))]
            {
                let _ = (image_path, query, limit);
                anyhow::bail!("COMPUTER_UNSUPPORTED: OCR requires the local Windows desktop")
            }
        }
        ComputerBackend::Docker => {
            let _ = (image_path, query, limit);
            anyhow::bail!(
                "COMPUTER_UNSUPPORTED: OCR requires the local Windows desktop; the private desktop has no OCR"
            )
        }
    }
}

/// OCR text lines of `image_path`, capped at `max_chars`.
pub async fn ocr_lines(
    settings: &Settings,
    data_dir: &Path,
    conversation_id: &str,
    image_path: &Path,
    max_chars: usize,
) -> anyhow::Result<String> {
    match backend(settings) {
        ComputerBackend::Local => {
            #[cfg(windows)]
            {
                let _ = (data_dir, conversation_id);
                let path = image_path.to_path_buf();
                tokio::task::spawn_blocking(move || ocr::lines(&path, max_chars))
                    .await
                    .map_err(|error| anyhow::anyhow!("COMPUTER_OCR_FAILED: {error}"))?
            }
            #[cfg(not(windows))]
            {
                let _ = (image_path, max_chars);
                anyhow::bail!("COMPUTER_UNSUPPORTED: OCR requires the local Windows desktop")
            }
        }
        ComputerBackend::Docker => {
            let _ = (image_path, max_chars);
            anyhow::bail!(
                "COMPUTER_UNSUPPORTED: OCR requires the local Windows desktop; the private desktop has no OCR"
            )
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn screenshot_retention_removes_old_files_and_empty_dirs() {
        let root = std::env::temp_dir().join(format!(
            "zylara-screenshot-prune-{}",
            uuid::Uuid::new_v4()
        ));
        let nested = root.join("conv-1");
        std::fs::create_dir_all(&nested).expect("dir");
        let file = nested.join("old.png");
        std::fs::write(&file, b"x").expect("file");
        let removed = prune_old_screenshots(&root, crate::domain::now_ms() + 60_000);
        assert_eq!(removed, 1);
        assert!(!file.exists());
        assert!(!nested.exists());
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn graphical_container_is_isolated_per_conversation() {
        let settings = Settings::default();
        let first = container_for(&settings, "conv-1");
        let second = container_for(&settings, "conv-2");
        assert_ne!(first, second);
        assert!(first.starts_with(&settings.computer_docker_container));
        assert!(first.ends_with("conv-1"));
    }

    #[test]
    fn backend_follows_execution_environment() {
        let mut settings = Settings::default();
        assert_eq!(backend(&settings), ComputerBackend::Local);
        settings.execution_environment = "docker".into();
        assert_eq!(backend(&settings), ComputerBackend::Docker);
    }

    #[test]
    fn per_agent_environment_overrides_the_global_execution_environment() {
        let mut settings = Settings::default();
        settings.execution_environment = "docker".into();
        settings.computer_environment = "this_computer".into();
        assert_eq!(backend(&settings), ComputerBackend::Local);
        settings.computer_environment = "private_desktop".into();
        assert_eq!(backend(&settings), ComputerBackend::Docker);
        settings.computer_environment = "auto".into();
        assert_eq!(backend(&settings), ComputerBackend::Docker);
        settings.computer_environment = "browser".into();
        assert!(!desktop_enabled(&settings));
        settings.computer_environment = "off".into();
        assert!(!desktop_enabled(&settings));
        settings.computer_environment = "this_computer".into();
        assert!(desktop_enabled(&settings));
    }

    #[test]
    fn computer_mode_parses_and_resolves_legacy_fallback() {
        assert_eq!(ComputerMode::parse(" OBSERVE "), Some(ComputerMode::Observe));
        assert_eq!(ComputerMode::parse("ask"), Some(ComputerMode::Ask));
        assert_eq!(ComputerMode::parse("auto"), Some(ComputerMode::Auto));
        assert_eq!(ComputerMode::parse("other"), None);

        let db = crate::db::Db::open_in_memory().expect("database");
        let create_agent = |name: &str, permission: &str, capabilities: serde_json::Value| {
            let input: crate::agents::AgentInput = serde_json::from_value(serde_json::json!({
                "name": name,
                "providerId": "provider",
                "modelId": "model",
                "permissionMode": permission,
                "computerEnvironment": "this_computer",
                "capabilities": capabilities,
            }))
            .expect("agent input");
            db.create_agent(&input).expect("agent")
        };

        let interactive = create_agent(
            "Interactive",
            "edit",
            serde_json::json!({ "computerUse": true, "screenCapture": false, "browserUse": false }),
        );
        let interactive_conversation = db
            .create_agent_conversation(&interactive.id, "Interactive")
            .expect("conversation");
        assert_eq!(
            effective_mode(&db, &interactive_conversation.id).expect("mode"),
            ComputerMode::Ask
        );
        assert_eq!(
            explicit_mode(&db, &interactive_conversation.id).expect("explicit"),
            None
        );

        db.set_conversation_permission_mode(
            &interactive_conversation.id,
            crate::domain::PermissionMode::Autonomous,
        )
        .expect("autonomous");
        assert_eq!(
            effective_mode(&db, &interactive_conversation.id).expect("mode"),
            ComputerMode::Auto
        );

        db.set_computer_mode(&interactive_conversation.id, "observe")
            .expect("explicit mode");
        assert_eq!(
            effective_mode(&db, &interactive_conversation.id).expect("mode"),
            ComputerMode::Observe
        );
        assert_eq!(
            explicit_mode(&db, &interactive_conversation.id).expect("explicit"),
            Some(ComputerMode::Observe)
        );
        db.set_computer_mode(&interactive_conversation.id, "")
            .expect("clear explicit");
        assert_eq!(
            effective_mode(&db, &interactive_conversation.id).expect("mode"),
            ComputerMode::Auto
        );

        let screen_only = create_agent(
            "Screen only",
            "edit",
            serde_json::json!({ "computerUse": false, "screenCapture": true, "browserUse": false }),
        );
        let screen_conversation = db
            .create_agent_conversation(&screen_only.id, "Screen")
            .expect("conversation");
        assert_eq!(
            effective_mode(&db, &screen_conversation.id).expect("mode"),
            ComputerMode::Observe
        );

        let browser_only = create_agent(
            "Browser only",
            "edit",
            serde_json::json!({ "computerUse": false, "screenCapture": false, "browserUse": true }),
        );
        let browser_conversation = db
            .create_agent_conversation(&browser_only.id, "Browser")
            .expect("conversation");
        assert_eq!(
            effective_mode(&db, &browser_conversation.id).expect("mode"),
            ComputerMode::Ask
        );
    }

    #[test]
    fn sensitive_titles_are_blocked() {
        assert!(is_sensitive_title("1Password — Vault"));
        assert!(is_sensitive_title("Banco do Brasil"));
        assert!(is_sensitive_title("Windows Security"));
        assert!(!is_sensitive_title("Visual Studio Code — src/main.rs"));
        assert!(!is_sensitive_title("Notepad"));
    }

    #[tokio::test]
    #[ignore = "requires Docker and the zylara/computer:test image"]
    async fn docker_graphical_backend_screenshot_and_click() {
        let temp = tempfile::tempdir().expect("tempdir");
        let container = format!("zylara-computer-it-{}", uuid::Uuid::new_v4().simple());
        let settings = Settings {
            execution_environment: "docker".to_string(),
            computer_docker_image: "zylara/computer:test".to_string(),
            computer_docker_container: container.clone(),
            ..Settings::default()
        };
        ensure_container(&settings, temp.path(), "it")
            .await
            .expect("start graphical container");
        let shot = screenshot(&settings, temp.path(), "it")
            .await
            .expect("screenshot");
        assert!(shot.width >= 1024 && shot.height >= 700);
        click(&settings, temp.path(), "it", 20, 20, "left", 1)
            .await
            .expect("click");
        let windows = windows(&settings, temp.path(), "it").await.expect("windows");
        let _ = windows;
        let _ = sh(
            temp.path(),
            "docker",
            vec![
                "rm".into(),
                "-f".into(),
                crate::computer::container_for(&settings, "it"),
            ],
            Duration::from_secs(30),
        )
        .await;
    }
}
