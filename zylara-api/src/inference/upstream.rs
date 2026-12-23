//! Upstream URL, auth and request-body rewriting for the native protocols.

use axum::http::StatusCode;
use serde_json::{json, Value};

use crate::error::{ApiError, ApiResult};
use crate::inference::usage_parse::Protocol;
use crate::models::{ModelRow, RequestPlan};
use crate::state::AppState;

#[derive(Debug, Clone)]
pub struct UpstreamTarget {
    pub id: String,
    pub base_url: String,
    pub api_key: String,
}

pub fn target_for(state: &AppState, model: &ModelRow) -> ApiResult<UpstreamTarget> {
    let upstream = state.config.upstream(&model.upstream).ok_or_else(|| {
        ApiError::new(
            StatusCode::SERVICE_UNAVAILABLE,
            "model_unavailable",
            "Upstream do modelo não está configurado.",
        )
    })?;
    let api_key = state.config.upstream_key(&model.upstream).ok_or_else(|| {
        ApiError::new(
            StatusCode::SERVICE_UNAVAILABLE,
            "model_unavailable",
            "Upstream do modelo está sem credencial no servidor.",
        )
    })?;
    Ok(UpstreamTarget {
        id: upstream.id.clone(),
        base_url: upstream.base_url.trim_end_matches('/').to_string(),
        api_key: api_key.to_string(),
    })
}

/// Percent-encodes one URL path segment, keeping unreserved characters.
const PATH_SEGMENT_SET: &percent_encoding::AsciiSet = &percent_encoding::NON_ALPHANUMERIC
    .remove(b'-')
    .remove(b'.')
    .remove(b'_')
    .remove(b'~');

pub fn encode_path_segment(value: &str) -> String {
    percent_encoding::utf8_percent_encode(value, PATH_SEGMENT_SET).to_string()
}

pub fn google_stream_action() -> &'static str {
    "streamGenerateContent"
}

pub fn google_buffered_action() -> &'static str {
    "generateContent"
}

pub fn is_stream(protocol: Protocol, body: &Value, google_action: Option<&str>) -> bool {
    match protocol {
        Protocol::Google => google_action == Some(google_stream_action()),
        _ => body.get("stream").and_then(Value::as_bool).unwrap_or(false),
    }
}

pub fn build_upstream_url(
    target: &UpstreamTarget,
    protocol: Protocol,
    upstream_model: &str,
    google_action: Option<&str>,
) -> ApiResult<String> {
    let base = target.base_url.trim_end_matches('/');
    let url = match protocol {
        Protocol::OpenAiChat => format!("{base}/chat/completions"),
        Protocol::OpenAiResponses => format!("{base}/responses"),
        Protocol::Anthropic => format!("{base}/messages"),
        Protocol::Google => {
            let action = google_action.ok_or_else(|| {
                ApiError::bad_request("invalid_action", "Ação Google inválida.")
            })?;
            if action != google_stream_action() && action != google_buffered_action() {
                return Err(ApiError::bad_request(
                    "invalid_action",
                    "Ação Google suportada: streamGenerateContent ou generateContent.",
                ));
            }
            let encoded_model = encode_path_segment(upstream_model);
            if action == google_stream_action() {
                format!("{base}/models/{encoded_model}:{action}?alt=sse")
            } else {
                format!("{base}/models/{encoded_model}:{action}")
            }
        }
    };
    Ok(url)
}

/// Rewrites the client body for the upstream: model mapping, output cap and
/// usage-inclusion flags. The rest of the request is passed through untouched.
pub fn apply_request_plan(
    protocol: Protocol,
    body: &mut Value,
    upstream_model: &str,
    plan: &RequestPlan,
    stream: bool,
) {
    let Some(object) = body.as_object_mut() else {
        return;
    };
    if protocol != Protocol::Google {
        object.insert("model".into(), json!(upstream_model));
    }
    let cap = plan.output_cap as u64;
    match protocol {
        Protocol::OpenAiChat => {
            if object.contains_key("max_completion_tokens") {
                object.insert("max_completion_tokens".into(), json!(cap));
            } else if object.contains_key("max_tokens") {
                object.insert("max_tokens".into(), json!(cap));
            } else {
                object.insert("max_tokens".into(), json!(cap));
            }
            if stream {
                let options = object
                    .entry("stream_options")
                    .or_insert_with(|| json!({}));
                if let Some(options) = options.as_object_mut() {
                    options.insert("include_usage".into(), json!(true));
                } else {
                    *options = json!({ "include_usage": true });
                }
            }
        }
        Protocol::OpenAiResponses => {
            object.insert("max_output_tokens".into(), json!(cap));
        }
        Protocol::Anthropic => {
            object.insert("max_tokens".into(), json!(cap));
        }
        Protocol::Google => {
            let generation = object
                .entry("generationConfig")
                .or_insert_with(|| json!({}));
            if !generation.is_object() {
                *generation = json!({});
            }
            if let Some(generation) = generation.as_object_mut() {
                generation.insert("maxOutputTokens".into(), json!(cap));
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn plan(cap: u32) -> RequestPlan {
        RequestPlan {
            output_cap: cap,
            hold_micro_usd: 0,
            required_min_micro_usd: 0,
            input_hold_micro_usd: 0,
        }
    }

    #[test]
    fn builds_protocol_specific_urls() {
        let target = UpstreamTarget {
            id: "test".into(),
            base_url: "https://upstream.test/v1".into(),
            api_key: "k".into(),
        };
        assert_eq!(
            build_upstream_url(&target, Protocol::OpenAiChat, "m", None).unwrap(),
            "https://upstream.test/v1/chat/completions"
        );
        assert_eq!(
            build_upstream_url(&target, Protocol::OpenAiResponses, "m", None).unwrap(),
            "https://upstream.test/v1/responses"
        );
        assert_eq!(
            build_upstream_url(&target, Protocol::Anthropic, "m", None).unwrap(),
            "https://upstream.test/v1/messages"
        );
        assert_eq!(
            build_upstream_url(&target, Protocol::Google, "gemini-x", Some("streamGenerateContent")).unwrap(),
            "https://upstream.test/v1/models/gemini-x:streamGenerateContent?alt=sse"
        );
        assert_eq!(
            build_upstream_url(&target, Protocol::Google, "gemini-x", Some("generateContent")).unwrap(),
            "https://upstream.test/v1/models/gemini-x:generateContent"
        );
        assert!(build_upstream_url(&target, Protocol::Google, "gemini-x", Some("delete")).is_err());
    }

    #[test]
    fn rewrites_model_and_caps_and_injects_include_usage() {
        let mut chat = json!({
            "model": "public-id",
            "messages": [],
            "max_completion_tokens": 5000,
            "stream": true
        });
        apply_request_plan(Protocol::OpenAiChat, &mut chat, "upstream-id", &plan(321), true);
        assert_eq!(chat["model"], "upstream-id");
        assert_eq!(chat["max_completion_tokens"], 321);
        assert_eq!(chat["stream_options"]["include_usage"], true);
        assert!(!chat.as_object().unwrap().contains_key("max_tokens"));

        let mut chat_plain = json!({ "model": "x", "messages": [] });
        apply_request_plan(Protocol::OpenAiChat, &mut chat_plain, "y", &plan(100), false);
        assert_eq!(chat_plain["max_tokens"], 100);
        assert!(chat_plain.get("stream_options").is_none());

        let mut responses = json!({ "model": "x", "input": "hi" });
        apply_request_plan(Protocol::OpenAiResponses, &mut responses, "y", &plan(50), true);
        assert_eq!(responses["max_output_tokens"], 50);

        let mut anthropic = json!({ "model": "x", "max_tokens": 9000, "stream": true });
        apply_request_plan(Protocol::Anthropic, &mut anthropic, "y", &plan(800), true);
        assert_eq!(anthropic["model"], "y");
        assert_eq!(anthropic["max_tokens"], 800);

        let mut google = json!({ "contents": [], "generationConfig": { "temperature": 0.2 } });
        apply_request_plan(Protocol::Google, &mut google, "ignored", &plan(700), true);
        assert_eq!(google["generationConfig"]["maxOutputTokens"], 700);
        assert_eq!(google["generationConfig"]["temperature"], 0.2);
        assert!(google.get("model").is_none());
    }
}
