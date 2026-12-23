//! Inference HTTP handlers and `/v1/models`.

use std::collections::HashMap;

use axum::extract::{Path, Query, State};
use axum::http::{HeaderMap, HeaderValue, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::Json;
use bytes::Bytes;
use serde_json::json;

use crate::auth::require_api_key;
use crate::error::ErrorStyle;
use crate::inference::proxy::{handle_proxy, ProxyRequest};
use crate::inference::usage_parse::Protocol;
use crate::models::ModelRegistry;
use crate::state::AppState;

/// `GET /v1/models` — requires an inference API key; lists enabled synced
/// models with their prices and protocols in `ModelInfo`-compatible form.
pub async fn models(State(state): State<AppState>, headers: HeaderMap) -> Response {
    match models_inner(&state, &headers).await {
        Ok(response) => response,
        Err(error) => error.with_style(ErrorStyle::OpenAi).into_response(),
    }
}

async fn models_inner(
    state: &AppState,
    headers: &HeaderMap,
) -> Result<Response, crate::error::ApiError> {
    let auth = require_api_key(state, headers, None).await?;
    if !state.rate_limiter.check(
        &format!("models:{}", auth.api_key_id),
        state.config.inference_rpm.saturating_mul(4).max(60),
        std::time::Duration::from_secs(60),
    ) {
        return Err(crate::error::ApiError::new(
            StatusCode::TOO_MANY_REQUESTS,
            "rate_limited",
            "Muitas requisições por minuto. Aguarde e tente novamente.",
        ));
    }
    let registry = ModelRegistry::load_enabled(&state.pool)
        .await
        .map_err(|error| crate::error::ApiError::internal(format!("catálogo: {error}")))?;
    if registry.is_empty() {
        return Err(crate::error::ApiError::new(
            StatusCode::SERVICE_UNAVAILABLE,
            "catalog_not_ready",
            "O catálogo de modelos ainda não foi sincronizado.",
        ));
    }
    let mut response = Json(json!({
        "object": "list",
        "data": registry.public_models_json(),
    }))
    .into_response();
    response
        .headers_mut()
        .insert("cache-control", HeaderValue::from_static("no-store"));
    Ok(response)
}

fn query_key(params: &HashMap<String, String>) -> Option<String> {
    params
        .get("key")
        .or_else(|| params.get("api_key"))
        .map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty())
}

/// `POST /v1/chat/completions`.
pub async fn chat_completions(
    State(state): State<AppState>,
    headers: HeaderMap,
    body: Bytes,
) -> Response {
    handle_proxy(
        state,
        headers,
        ProxyRequest {
            protocol: Protocol::OpenAiChat,
            path_model: None,
            google_action: None,
            query_key: None,
            body,
        },
    )
    .await
}

/// `POST /v1/responses`.
pub async fn responses(
    State(state): State<AppState>,
    headers: HeaderMap,
    body: Bytes,
) -> Response {
    handle_proxy(
        state,
        headers,
        ProxyRequest {
            protocol: Protocol::OpenAiResponses,
            path_model: None,
            google_action: None,
            query_key: None,
            body,
        },
    )
    .await
}

/// `POST /v1/messages`.
pub async fn messages(
    State(state): State<AppState>,
    headers: HeaderMap,
    body: Bytes,
) -> Response {
    handle_proxy(
        state,
        headers,
        ProxyRequest {
            protocol: Protocol::Anthropic,
            path_model: None,
            google_action: None,
            query_key: None,
            body,
        },
    )
    .await
}

/// `POST /v1beta/models/{model}:streamGenerateContent` and `:generateContent`.
pub async fn google_generate(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(model_action): Path<String>,
    Query(params): Query<HashMap<String, String>>,
    body: Bytes,
) -> Response {
    let (model, action) = match model_action.split_once(':') {
        Some((model, action)) => (model.trim().to_string(), Some(action.trim().to_string())),
        None => (model_action.trim().to_string(), None),
    };
    handle_proxy(
        state,
        headers,
        ProxyRequest {
            protocol: Protocol::Google,
            path_model: Some(model),
            google_action: action,
            query_key: query_key(&params),
            body,
        },
    )
    .await
}

/// Parses `<model>:<action>` (exposed for tests).
pub fn parse_google_model_action(raw: &str) -> (String, Option<String>) {
    match raw.split_once(':') {
        Some((model, action)) => (model.to_string(), Some(action.to_string())),
        None => (raw.to_string(), None),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_google_model_action() {
        assert_eq!(
            parse_google_model_action("gemini-4-argon:streamGenerateContent"),
            (
                "gemini-4-argon".to_string(),
                Some("streamGenerateContent".to_string())
            )
        );
        assert_eq!(
            parse_google_model_action("gemini-4-argon"),
            ("gemini-4-argon".to_string(), None)
        );
    }

    #[test]
    fn query_key_prefers_key_then_api_key() {
        let mut params = HashMap::new();
        params.insert("key".to_string(), "zyl_sk_a_b".to_string());
        assert_eq!(query_key(&params).as_deref(), Some("zyl_sk_a_b"));
        params.clear();
        params.insert("api_key".to_string(), "zyl_sk_c_d".to_string());
        assert_eq!(query_key(&params).as_deref(), Some("zyl_sk_c_d"));
        params.clear();
        assert_eq!(query_key(&params), None);
    }
}
