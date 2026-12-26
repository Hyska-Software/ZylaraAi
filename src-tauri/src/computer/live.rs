//! Ephemeral live telemetry for computer-use actions.
//!
//! The renderer uses these events to overlay what the agent is doing on the
//! live preview. Nothing here is persisted or added to the durable audit:
//! payloads carry geometry, phase, tool/op and redacted text lengths only —
//! never typed text, clipboard contents, select values or URLs.

use std::collections::HashMap;
use std::sync::OnceLock;

use parking_lot::Mutex;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri::Emitter;

pub const EVENT_ACTIVITY: &str = "zylara:computer-activity";

pub const PHASE_OBSERVING: &str = "observing";
pub const PHASE_AWAITING_APPROVAL: &str = "awaiting_approval";
pub const PHASE_ACTING: &str = "acting";
pub const PHASE_DONE: &str = "done";
pub const PHASE_ERROR: &str = "error";

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ComputerLiveActivity {
    pub conversation_id: String,
    pub action_id: String,
    pub turn_id: String,
    pub tool: String,
    pub target: String,
    pub op: Option<String>,
    pub phase: String,
    pub x: Option<i32>,
    pub y: Option<i32>,
    pub from_x: Option<i32>,
    pub from_y: Option<i32>,
    pub to_x: Option<i32>,
    pub to_y: Option<i32>,
    pub reference: Option<String>,
    pub text_length: Option<u32>,
    pub error_code: Option<String>,
    pub result: Option<String>,
    pub started_at: i64,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct LiveGeometry {
    pub x: Option<i32>,
    pub y: Option<i32>,
    pub from_x: Option<i32>,
    pub from_y: Option<i32>,
    pub to_x: Option<i32>,
    pub to_y: Option<i32>,
    pub reference: Option<String>,
    pub text_length: Option<u32>,
}

static APP: OnceLock<tauri::AppHandle> = OnceLock::new();

fn activities() -> &'static Mutex<HashMap<String, ComputerLiveActivity>> {
    static ACTIVITIES: OnceLock<Mutex<HashMap<String, ComputerLiveActivity>>> = OnceLock::new();
    ACTIVITIES.get_or_init(Default::default)
}

pub fn init(app: tauri::AppHandle) {
    let _ = APP.set(app);
}

fn emit(activity: &ComputerLiveActivity) {
    if let Some(app) = APP.get() {
        let _ = app.emit(EVENT_ACTIVITY, activity);
    }
}

fn sanitize_ref(value: &str) -> Option<String> {
    let trimmed = value.trim();
    if trimmed.is_empty() {
        return None;
    }
    Some(trimmed.chars().take(80).collect())
}

fn text_length(args: &Value) -> Option<u32> {
    args.get("text")
        .and_then(Value::as_str)
        .map(|text| text.chars().count() as u32)
}

fn coordinate(args: &Value, key: &str, origin: (i32, i32), axis: usize) -> Option<i32> {
    let raw = args.get(key).and_then(Value::as_i64)?;
    let shifted = raw - i64::from(if axis == 0 { origin.0 } else { origin.1 });
    i32::try_from(shifted).ok()
}

/// Extracts only overlay-safe data from an action's arguments.
///
/// `tool` and `args` must be the final (mapped) action call. `origin` is the
/// virtual-screen origin for desktop actions; browser actions use `(0, 0)`.
/// Text, select values, clipboard payloads and URLs are never copied.
pub fn geometry_for(tool: &str, args: &Value, origin: (i32, i32)) -> LiveGeometry {
    let mut geometry = LiveGeometry::default();
    match tool {
        "computer_click" | "computer_scroll" | "computer_move" => {
            geometry.x = coordinate(args, "x", origin, 0);
            geometry.y = coordinate(args, "y", origin, 1);
        }
        "computer_drag" => {
            geometry.from_x = coordinate(args, "fromX", origin, 0);
            geometry.from_y = coordinate(args, "fromY", origin, 1);
            geometry.to_x = coordinate(args, "toX", origin, 0);
            geometry.to_y = coordinate(args, "toY", origin, 1);
        }
        "computer_type" => {
            geometry.text_length = text_length(args);
        }
        "computer_clipboard" => {
            if args.get("action").and_then(Value::as_str) == Some("write") {
                geometry.text_length = text_length(args);
            }
        }
        "browser_click" | "browser_hover" | "browser_select" | "browser_upload"
        | "browser_download" | "browser_type" => {
            geometry.reference = args.get("ref").and_then(Value::as_str).and_then(sanitize_ref);
            if tool == "browser_type" {
                geometry.text_length = text_length(args);
            }
        }
        _ => {}
    }
    geometry
}

pub fn target_for(tool: &str, args: &Value) -> &'static str {
    if tool.starts_with("browser_")
        || args.get("target").and_then(Value::as_str) == Some("browser")
    {
        "browser"
    } else {
        "desktop"
    }
}

pub fn op_for(tool: &str, args: &Value) -> Option<String> {
    if let Some(op) = args.get("op").and_then(Value::as_str) {
        return sanitize_ref(op);
    }
    if tool == "computer_observe" {
        return Some("observe".to_string());
    }
    tool.strip_prefix("computer_")
        .or_else(|| tool.strip_prefix("browser_"))
        .and_then(sanitize_ref)
}

/// Starts (or replaces) the live activity of a conversation.
pub fn begin(
    conversation_id: &str,
    action_id: &str,
    turn_id: &str,
    tool: &str,
    target: &str,
    op: Option<&str>,
    phase: &str,
) -> ComputerLiveActivity {
    let now = crate::domain::now_ms();
    let activity = ComputerLiveActivity {
        conversation_id: conversation_id.to_string(),
        action_id: action_id.to_string(),
        turn_id: turn_id.to_string(),
        tool: tool.to_string(),
        target: if target == "browser" { "browser" } else { "desktop" }.to_string(),
        op: op.map(str::to_string),
        phase: phase.to_string(),
        x: None,
        y: None,
        from_x: None,
        from_y: None,
        to_x: None,
        to_y: None,
        reference: None,
        text_length: None,
        error_code: None,
        result: None,
        started_at: now,
        updated_at: now,
    };
    activities()
        .lock()
        .insert(conversation_id.to_string(), activity.clone());
    emit(&activity);
    activity
}

fn update<F>(conversation_id: &str, change: F) -> Option<ComputerLiveActivity>
where
    F: FnOnce(&mut ComputerLiveActivity),
{
    let mut map = activities().lock();
    let activity = map.get_mut(conversation_id)?;
    change(activity);
    activity.updated_at = crate::domain::now_ms();
    let snapshot = activity.clone();
    drop(map);
    emit(&snapshot);
    Some(snapshot)
}

pub fn attach_geometry(conversation_id: &str, geometry: LiveGeometry) -> Option<ComputerLiveActivity> {
    update(conversation_id, |activity| {
        activity.x = geometry.x;
        activity.y = geometry.y;
        activity.from_x = geometry.from_x;
        activity.from_y = geometry.from_y;
        activity.to_x = geometry.to_x;
        activity.to_y = geometry.to_y;
        activity.reference = geometry.reference;
        activity.text_length = geometry.text_length;
    })
}

/// Advances a sequence's live overlay to its next step without starting a new
/// audit action. Only sanitized op/geometry fields are copied.
pub fn set_step(
    conversation_id: &str,
    op: Option<&str>,
    geometry: LiveGeometry,
) -> Option<ComputerLiveActivity> {
    let op = op.and_then(sanitize_ref);
    update(conversation_id, move |activity| {
        if let Some(op) = op {
            activity.op = Some(op);
        }
        activity.phase = PHASE_ACTING.to_string();
        activity.x = geometry.x;
        activity.y = geometry.y;
        activity.from_x = geometry.from_x;
        activity.from_y = geometry.from_y;
        activity.to_x = geometry.to_x;
        activity.to_y = geometry.to_y;
        activity.reference = geometry.reference;
        activity.text_length = geometry.text_length;
        activity.error_code = None;
        activity.result = None;
    })
}

pub fn set_phase(conversation_id: &str, phase: &str) -> Option<ComputerLiveActivity> {
    update(conversation_id, |activity| {
        activity.phase = phase.to_string();
    })
}

/// Closes the active activity. Failures keep the latest entry visible with
/// `phase = error` so the renderer can surface the redacted error code.
pub fn finish(conversation_id: &str, result: &str, error_code: Option<&str>) -> Option<ComputerLiveActivity> {
    update(conversation_id, |activity| {
        activity.phase = if result == "ok" { PHASE_DONE } else { PHASE_ERROR }.to_string();
        activity.result = Some(result.to_string());
        activity.error_code = error_code.map(|code| code.chars().take(80).collect());
    })
}

pub fn snapshot(conversation_id: &str) -> Option<ComputerLiveActivity> {
    activities().lock().get(conversation_id).cloned()
}

pub fn clear(conversation_id: &str) {
    activities().lock().remove(conversation_id);
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn unique(prefix: &str) -> String {
        format!("{prefix}-{}", uuid::Uuid::new_v4())
    }

    #[test]
    fn geometry_never_copies_text_value_clipboard_or_url() {
        let origin = (100, 50);
        let click = geometry_for("computer_click", &json!({ "x": 140, "y": 90, "text": "segredo" }), origin);
        assert_eq!((click.x, click.y), (Some(40), Some(40)));

        let typed = geometry_for("computer_type", &json!({ "text": "senha-super-secreta" }), origin);
        assert_eq!(typed.text_length, Some(19));
        assert_eq!(typed.x, None);

        let clipboard = geometry_for("computer_clipboard", &json!({ "action": "write", "text": "cartao-1234" }), origin);
        assert_eq!(clipboard.text_length, Some(11));

        let select = geometry_for("browser_select", &json!({ "ref": "e7", "value": "cartao-1234" }), (0, 0));
        assert_eq!(select.reference.as_deref(), Some("e7"));
        assert_eq!(select.text_length, None);

        let navigate = geometry_for("browser_navigate", &json!({ "url": "https://example.com/?token=segredo" }), (0, 0));
        assert_eq!(navigate, LiveGeometry::default());

        let serialized = format!(
            "{:?} {:?} {:?} {:?}",
            click, typed, clipboard, navigate
        );
        assert!(!serialized.contains("segredo"));
        assert!(!serialized.contains("senha"));
        assert!(!serialized.contains("cartao"));
    }

    #[test]
    fn phases_progress_and_finish_in_the_snapshot() {
        let conversation = unique("live");
        let started = begin(&conversation, "action-1", "turn-1", "computer_act", "desktop", Some("click"), PHASE_ACTING);
        assert_eq!(started.phase, PHASE_ACTING);
        assert_eq!(snapshot(&conversation).expect("snapshot").action_id, "action-1");

        attach_geometry(&conversation, LiveGeometry { x: Some(10), y: Some(20), ..Default::default() });
        set_phase(&conversation, PHASE_AWAITING_APPROVAL);
        assert_eq!(snapshot(&conversation).expect("snapshot").phase, PHASE_AWAITING_APPROVAL);
        assert_eq!(snapshot(&conversation).expect("snapshot").x, Some(10));

        finish(&conversation, "error", Some("APPROVAL_DENIED"));
        let done = snapshot(&conversation).expect("snapshot");
        assert_eq!(done.phase, PHASE_ERROR);
        assert_eq!(done.result.as_deref(), Some("error"));
        assert_eq!(done.error_code.as_deref(), Some("APPROVAL_DENIED"));

        clear(&conversation);
        assert!(snapshot(&conversation).is_none());
    }

    #[test]
    fn conversations_are_isolated() {
        let first = unique("live-a");
        let second = unique("live-b");
        begin(&first, "a1", "t1", "computer_observe", "desktop", None, PHASE_OBSERVING);
        begin(&second, "b1", "t2", "browser_click", "browser", Some("click"), PHASE_ACTING);
        assert_eq!(snapshot(&first).expect("first").action_id, "a1");
        assert_eq!(snapshot(&second).expect("second").target, "browser");
        clear(&first);
        clear(&second);
    }

    #[test]
    fn set_step_updates_sanitized_op_and_geometry() {
        let conversation = unique("live-step");
        begin(
            &conversation,
            "action-step",
            "turn-step",
            "computer_act",
            "desktop",
            Some("sequence"),
            PHASE_ACTING,
        );
        set_step(
            &conversation,
            Some("click"),
            LiveGeometry {
                x: Some(12),
                y: Some(34),
                reference: Some("e1".into()),
                text_length: Some(5),
                ..Default::default()
            },
        )
        .expect("step");
        let activity = snapshot(&conversation).expect("snapshot");
        assert_eq!(activity.op.as_deref(), Some("click"));
        assert_eq!((activity.x, activity.y), (Some(12), Some(34)));
        assert_eq!(activity.reference.as_deref(), Some("e1"));
        assert_eq!(activity.text_length, Some(5));
        assert_eq!(activity.phase, PHASE_ACTING);
        assert_eq!(activity.action_id, "action-step");
        clear(&conversation);
    }

    #[test]
    fn target_and_op_helpers_are_sanitized() {
        assert_eq!(target_for("browser_click", &json!({})), "browser");
        assert_eq!(target_for("computer_act", &json!({ "target": "browser" })), "browser");
        assert_eq!(target_for("computer_click", &json!({})), "desktop");
        assert_eq!(op_for("computer_act", &json!({ "op": "click" })).as_deref(), Some("click"));
        assert_eq!(op_for("computer_act", &json!({ "op": "wait_for" })).as_deref(), Some("wait_for"));
        assert_eq!(op_for("computer_act", &json!({ "op": "minimize" })).as_deref(), Some("minimize"));
        assert_eq!(op_for("browser_navigate", &json!({})).as_deref(), Some("navigate"));
        assert_eq!(op_for("computer_observe", &json!({})).as_deref(), Some("observe"));
    }
}
