//! Inference proxy core: authentication, preflight credits/quota planning,
//! upstream forwarding, streaming pass-through with usage tee, and settlement.

use std::time::{Duration, Instant};

use axum::body::Body;
use axum::http::{header, HeaderMap, HeaderValue, StatusCode};
use axum::response::{IntoResponse, Response};
use bytes::{Bytes, BytesMut};
use chrono::{DateTime, Utc};
use futures_util::StreamExt;
use serde_json::Value;
use sqlx::PgPool;
use tokio::sync::{mpsc, OwnedSemaphorePermit};
use tokio_stream::wrappers::ReceiverStream;
use uuid::Uuid;

use crate::auth::require_api_key;
use crate::credits::holds::{
    open_hold, record_failed_usage, release_hold, settle_hold, HoldError, UsageRecordInput,
};
use crate::credits::quota::load_wallet_snapshot;
use crate::error::{ApiError, ApiResult};
use crate::inference::upstream::{
    apply_request_plan, build_upstream_url, is_stream, target_for, UpstreamTarget,
};
use crate::inference::usage_parse::{
    estimate_input_tokens, fallback_usage, min_output_tokens, requested_max_output,
    usage_from_json_body, Protocol, SseUsageParser,
};
use crate::models::{
    plan_request, quote_usage, CostInfo, ModelRegistry, ModelRow, PlanError, TokenUsage,
    MAX_COST_MICRO_USD,
};
use crate::state::AppState;

const UPSTREAM_HEADERS_TIMEOUT_SECS: u64 = 120;
const MAX_UPSTREAM_RESPONSE_BYTES: usize = 32 * 1024 * 1024;

pub struct ProxyRequest {
    /// Request id gerado pelo middleware HTTP (reaproveitado no billing/uso).
    pub request_id: Option<String>,
    pub protocol: Protocol,
    pub path_model: Option<String>,
    pub google_action: Option<String>,
    pub body: Bytes,
}

async fn collect_limited_body(
    response: reqwest::Response,
    max_bytes: usize,
) -> Result<Bytes, &'static str> {
    let mut stream = response.bytes_stream();
    let mut buffer = BytesMut::new();
    while let Some(chunk) = stream.next().await {
        let chunk = chunk.map_err(|_| "upstream_read_failed")?;
        if buffer.len().saturating_add(chunk.len()) > max_bytes {
            return Err("upstream_response_too_large");
        }
        buffer.extend_from_slice(&chunk);
    }
    Ok(buffer.freeze())
}

pub async fn handle_proxy(
    state: AppState,
    headers: HeaderMap,
    mut request: ProxyRequest,
) -> Response {
    let request_id = request
        .request_id
        .take()
        .filter(|value| !value.trim().is_empty())
        .unwrap_or_else(|| Uuid::new_v4().to_string());
    let style = request.protocol.error_style();
    let result = proxy_inner(&state, &headers, request, &request_id).await;
    let mut response = match result {
        Ok(response) => response,
        Err(error) => error.with_style(style).into_response(),
    };
    if let Ok(value) = HeaderValue::from_str(&request_id) {
        response.headers_mut().insert("x-request-id", value);
    }
    response
}

fn map_plan_error(
    error: PlanError,
    snapshot: &crate::credits::quota::WalletSnapshot,
) -> ApiError {
    match error {
        PlanError::InvalidPrice => ApiError::new(
            StatusCode::SERVICE_UNAVAILABLE,
            "model_unavailable",
            "O preço sincronizado deste modelo é inválido.",
        ),
        PlanError::InsufficientCredits {
            required_micro_usd,
            available_micro_usd,
        } => {
            let monthly_remaining = snapshot.monthly_remaining_micro_usd;
            let quota_limited = snapshot.monthly_limit_micro_usd.is_some()
                && monthly_remaining
                    .map(|remaining| required_micro_usd > remaining.max(0))
                    .unwrap_or(false)
                && monthly_remaining
                    .map(|remaining| remaining <= snapshot.available_micro_usd)
                    .unwrap_or(false);
            if quota_limited {
                ApiError::quota_exceeded(Some(snapshot.period.next_reset().to_rfc3339()))
            } else {
                ApiError::insufficient_credits(required_micro_usd, available_micro_usd)
            }
        }
    }
}

fn map_hold_error(error: HoldError, required: i64) -> ApiError {
    match error {
        HoldError::InsufficientCredits {
            available_micro_usd, ..
        } => ApiError::insufficient_credits(required, available_micro_usd),
        HoldError::QuotaExceeded { reset_at } => {
            ApiError::quota_exceeded(Some(reset_at.to_rfc3339()))
        }
        HoldError::Database(message) => ApiError::internal(format!("db: {message}")),
    }
}

fn map_upstream_error(status: reqwest::StatusCode, _body: &str) -> ApiError {
    match status.as_u16() {
        400 | 422 => ApiError::new(
            StatusCode::BAD_REQUEST,
            "bad_request",
            "O provedor upstream rejeitou a requisição.",
        ),
        413 => ApiError::new(
            StatusCode::PAYLOAD_TOO_LARGE,
            "request_too_large",
            "A requisição excede o limite aceito pelo provedor upstream.",
        ),
        404 => ApiError::new(
            StatusCode::NOT_FOUND,
            "model_unavailable",
            "O modelo não está disponível no provedor upstream.",
        ),
        408 => ApiError::new(
            StatusCode::GATEWAY_TIMEOUT,
            "upstream_unavailable",
            "O provedor upstream demorou demais para responder.",
        ),
        429 => ApiError::new(
            StatusCode::TOO_MANY_REQUESTS,
            "rate_limited",
            "O provedor upstream está limitando requisições. Tente novamente em instantes.",
        ),
        500..=599 => ApiError::new(
            StatusCode::BAD_GATEWAY,
            "upstream_unavailable",
            "O provedor upstream falhou. Tente novamente.",
        ),
        _ => ApiError::new(
            StatusCode::BAD_GATEWAY,
            "upstream_unavailable",
            "O provedor upstream recusou a requisição.",
        ),
    }
}

fn auth_request(
    builder: reqwest::RequestBuilder,
    target: &UpstreamTarget,
) -> reqwest::RequestBuilder {
    match target.id.as_str() {
        "anthropic" => builder
            .header("x-api-key", &target.api_key)
            .header("anthropic-version", "2023-06-01"),
        "google" => builder.header("x-goog-api-key", &target.api_key),
        _ => builder.bearer_auth(&target.api_key),
    }
}

struct SettlementContext {
    pool: PgPool,
    hold_id: Uuid,
    user_id: Uuid,
    api_key_id: Uuid,
    model_id: String,
    upstream: String,
    protocol: Protocol,
    cost: CostInfo,
    request_id: String,
    input_estimate: u64,
    started_at: DateTime<Utc>,
    started_instant: Instant,
    _permit: OwnedSemaphorePermit,
}

fn build_usage_record(
    ctx: &SettlementContext,
    usage: TokenUsage,
    cost_micro_usd: i64,
    price_snapshot: Option<Value>,
    usage_estimated: bool,
    status: &str,
    http_status: Option<i32>,
    error_code: Option<String>,
    ttft_ms: Option<i64>,
) -> UsageRecordInput {
    UsageRecordInput {
        request_id: ctx.request_id.clone(),
        user_id: ctx.user_id,
        api_key_id: Some(ctx.api_key_id),
        upstream: ctx.upstream.clone(),
        model_id: ctx.model_id.clone(),
        protocol: ctx.protocol.as_str().to_string(),
        status: status.to_string(),
        usage,
        cost_micro_usd,
        price_snapshot,
        usage_estimated,
        http_status,
        error_code,
        latency_ms: Some(i64::try_from(ctx.started_instant.elapsed().as_millis()).unwrap_or(i64::MAX)),
        ttft_ms,
        started_at: ctx.started_at,
        finished_at: Utc::now(),
    }
}

#[allow(clippy::too_many_arguments)]
fn log_inference_completion(
    ctx: &SettlementContext,
    usage: &TokenUsage,
    cost_micro_usd: i64,
    usage_estimated: bool,
    status: &str,
    error_code: &str,
    ttft_ms: Option<i64>,
    latency_ms: i64,
) {
    let ttft_ms = ttft_ms.unwrap_or(-1);
    if status == "completed" {
        tracing::info!(
            target: "zylara_api::inference",
            request_id = %ctx.request_id,
            upstream = %ctx.upstream,
            model_id = %ctx.model_id,
            protocol = %ctx.protocol.as_str(),
            status = %status,
            input_tokens = usage.input,
            cache_read_tokens = usage.cache_read,
            cache_write_tokens = usage.cache_write,
            output_tokens = usage.output,
            cost_micro_usd,
            usage_estimated,
            latency_ms,
            ttft_ms,
            error_code = %error_code,
            "inferência concluída"
        );
    } else {
        tracing::warn!(
            target: "zylara_api::inference",
            request_id = %ctx.request_id,
            upstream = %ctx.upstream,
            model_id = %ctx.model_id,
            protocol = %ctx.protocol.as_str(),
            status = %status,
            input_tokens = usage.input,
            cache_read_tokens = usage.cache_read,
            cache_write_tokens = usage.cache_write,
            output_tokens = usage.output,
            cost_micro_usd,
            usage_estimated,
            latency_ms,
            ttft_ms,
            error_code = %error_code,
            "inferência finalizada sem conclusão"
        );
    }
}

async fn finalize_hold(
    ctx: &SettlementContext,
    usage: TokenUsage,
    usage_estimated: bool,
    status: &str,
    error_code: Option<String>,
    ttft_ms: Option<i64>,
) {
    let latency_ms = i64::try_from(ctx.started_instant.elapsed().as_millis()).unwrap_or(i64::MAX);
    match quote_usage(&ctx.cost, &usage) {
        Ok(quote) => {
            let cost = quote.cost_micro_usd.min(MAX_COST_MICRO_USD);
            let log_usage = usage.clone();
            let log_error_code = error_code.clone().unwrap_or_default();
            let record = build_usage_record(
                ctx,
                usage,
                cost,
                Some(quote.price_snapshot),
                usage_estimated,
                status,
                Some(200),
                error_code,
                ttft_ms,
            );
            match settle_hold(&ctx.pool, ctx.hold_id, ctx.user_id, &record).await {
                Ok(_settlement) => {
                    log_inference_completion(
                        ctx,
                        &log_usage,
                        cost,
                        usage_estimated,
                        status,
                        &log_error_code,
                        ttft_ms,
                        latency_ms,
                    );
                }
                Err(error) => {
                    tracing::error!(error = %error, request_id = %ctx.request_id, "falha ao liquidar hold");
                    let _ = release_hold(&ctx.pool, ctx.hold_id).await;
                    log_inference_completion(
                        ctx,
                        &log_usage,
                        0,
                        usage_estimated,
                        "error",
                        "settlement_failed",
                        ttft_ms,
                        latency_ms,
                    );
                }
            }
        }
        Err(error) => {
            tracing::error!(error = %error, request_id = %ctx.request_id, "preço inválido na liquidação; hold liberado");
            let _ = release_hold(&ctx.pool, ctx.hold_id).await;
            log_inference_completion(
                ctx,
                &usage,
                0,
                usage_estimated,
                "error",
                "invalid_price",
                ttft_ms,
                latency_ms,
            );
        }
    }
}

async fn record_failure(
    ctx: &SettlementContext,
    http_status: Option<i32>,
    error_code: &str,
) {
    let latency_ms = i64::try_from(ctx.started_instant.elapsed().as_millis()).unwrap_or(i64::MAX);
    tracing::warn!(
        target: "zylara_api::inference",
        request_id = %ctx.request_id,
        upstream = %ctx.upstream,
        model_id = %ctx.model_id,
        protocol = %ctx.protocol.as_str(),
        status = "error",
        error_code = %error_code,
        http_status = http_status.unwrap_or(0),
        latency_ms,
        "inferência falhou"
    );
    let record = build_usage_record(
        ctx,
        TokenUsage::default(),
        0,
        None,
        false,
        "error",
        http_status,
        Some(error_code.to_string()),
        None,
    );
    if let Err(error) = record_failed_usage(&ctx.pool, &record).await {
        tracing::warn!(error = %error, request_id = %ctx.request_id, "falha ao registrar uso com erro");
    }
}

async fn proxy_inner(
    state: &AppState,
    headers: &HeaderMap,
    request: ProxyRequest,
    request_id: &str,
) -> ApiResult<Response> {
    let started_at = Utc::now();
    let started_instant = Instant::now();
    let protocol = request.protocol;

    let api_auth = require_api_key(state, headers).await?;
    let allowed = crate::rate_limit::check_shared(
        &state.pool,
        &format!("infer:{}", api_auth.api_key_id),
        state.config.inference_rpm,
        Duration::from_secs(60),
    )
    .await
    .map_err(|error| ApiError::internal(format!("rate limit: {error}")))?;
    if !allowed {
        return Err(ApiError::new(
            StatusCode::TOO_MANY_REQUESTS,
            "rate_limited",
            "Muitas requisições por minuto. Aguarde e tente novamente.",
        ));
    }
    let permit = state
        .inference_semaphore
        .clone()
        .try_acquire_owned()
        .map_err(|_| {
            ApiError::new(
                StatusCode::TOO_MANY_REQUESTS,
                "rate_limited",
                "Muitas requisições simultâneas. Aguarde e tente novamente.",
            )
        })?;

    let mut body: Value = serde_json::from_slice(&request.body).map_err(|error| {
        ApiError::bad_request("invalid_json", format!("JSON inválido: {error}"))
    })?;
    if !body.is_object() {
        return Err(ApiError::bad_request(
            "invalid_request",
            "O corpo da requisição precisa ser um objeto JSON.",
        ));
    }

    let model_id = match (protocol, request.path_model.as_deref()) {
        (Protocol::Google, Some(path_model)) => path_model.trim().to_string(),
        (_, _) => body
            .get("model")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|value| !value.is_empty())
            .map(str::to_string)
            .ok_or_else(|| {
                ApiError::bad_request("invalid_request", "Informe o campo `model`.")
            })?,
    };
    if model_id.is_empty() {
        return Err(ApiError::bad_request(
            "invalid_request",
            "Informe um modelo válido.",
        ));
    }

    let registry = ModelRegistry::load_enabled(&state.pool)
        .await
        .map_err(|error| ApiError::internal(format!("catálogo: {error}")))?;
    if registry.is_empty() {
        return Err(ApiError::new(
            StatusCode::SERVICE_UNAVAILABLE,
            "catalog_not_ready",
            "O catálogo de modelos ainda não foi sincronizado.",
        ));
    }
    let model: &ModelRow = registry.get(&model_id).ok_or_else(|| {
        ApiError::not_found("model_not_found", format!("Modelo desconhecido: {model_id}"))
    })?;
    if !model.supports_protocol(protocol.as_str()) {
        return Err(ApiError::bad_request(
            "protocol_not_supported",
            format!(
                "O modelo {model_id} não aceita o protocolo {} (protocolos: {}).",
                protocol.as_str(),
                model.protocols.join(", ")
            ),
        ));
    }
    let target = target_for(state, model)?;
    crate::logging::record_inference(&target.id, &model.public_id);

    let snapshot = load_wallet_snapshot(&state.pool, api_auth.user_id)
        .await
        .map_err(|error| ApiError::internal(format!("db: {error}")))?;
    if snapshot
        .monthly_limit_micro_usd
        .is_some_and(|_| snapshot.monthly_remaining_micro_usd.unwrap_or(0) <= 0)
    {
        return Err(ApiError::quota_exceeded(Some(
            snapshot.period.next_reset().to_rfc3339(),
        )));
    }

    let input_estimate = estimate_input_tokens(&body);
    let min_output = min_output_tokens(protocol, &body);
    let requested_max = requested_max_output(protocol, &body);
    let plan = plan_request(
        &model.cost,
        model.max_output,
        input_estimate,
        requested_max,
        min_output,
        snapshot.spendable_micro_usd(),
    )
    .map_err(|error| map_plan_error(error, &snapshot))?;

    let hold = open_hold(
        &state.pool,
        api_auth.user_id,
        request_id,
        plan.hold_micro_usd,
        Duration::from_secs(state.config.hold_ttl_secs.max(60) as u64),
    )
    .await
    .map_err(|error| map_hold_error(error, plan.hold_micro_usd))?;

    let ctx = SettlementContext {
        pool: state.pool.clone(),
        hold_id: hold.id,
        user_id: api_auth.user_id,
        api_key_id: api_auth.api_key_id,
        model_id: model.public_id.clone(),
        upstream: model.upstream.clone(),
        protocol,
        cost: model.cost.clone(),
        request_id: request_id.to_string(),
        input_estimate,
        started_at,
        started_instant,
        _permit: permit,
    };

    let stream = is_stream(protocol, &body, request.google_action.as_deref());
    apply_request_plan(
        protocol,
        &mut body,
        &model.upstream_model,
        &plan,
        stream,
    );
    let url = match build_upstream_url(
        &target,
        protocol,
        &model.upstream_model,
        request.google_action.as_deref(),
    ) {
        Ok(url) => url,
        Err(error) => {
            let _ = release_hold(&state.pool, hold.id).await;
            return Err(error);
        }
    };
    let accept = if stream {
        "text/event-stream"
    } else {
        "application/json"
    };
    let request_builder = auth_request(
        state
            .http
            .post(&url)
            .header(header::CONTENT_TYPE, "application/json")
            .header(header::ACCEPT, accept)
            .json(&body),
        &target,
    );
    let upstream_response = match tokio::time::timeout(
        Duration::from_secs(UPSTREAM_HEADERS_TIMEOUT_SECS),
        request_builder.send(),
    )
    .await
    {
        Ok(Ok(response)) => response,
        Ok(Err(error)) => {
            tracing::warn!(error = %error, request_id, "falha de rede no upstream");
            let _ = release_hold(&state.pool, hold.id).await;
            record_failure(&ctx, None, "upstream_unavailable").await;
            return Err(ApiError::new(
                StatusCode::BAD_GATEWAY,
                "upstream_unavailable",
                "Não foi possível contatar o provedor upstream.",
            ));
        }
        Err(_) => {
            let _ = release_hold(&state.pool, hold.id).await;
            record_failure(&ctx, None, "upstream_unavailable").await;
            return Err(ApiError::new(
                StatusCode::GATEWAY_TIMEOUT,
                "upstream_unavailable",
                "O provedor upstream não respondeu a tempo.",
            ));
        }
    };

    let upstream_status = upstream_response.status();
    if !upstream_status.is_success() {
        let text = upstream_response.text().await.unwrap_or_default();
        let error = map_upstream_error(upstream_status, &text);
        let _ = release_hold(&state.pool, hold.id).await;
        record_failure(&ctx, Some(upstream_status.as_u16() as i32), &error.code).await;
        tracing::warn!(
            request_id,
            upstream = %target.id,
            status = upstream_status.as_u16(),
            "upstream recusou a requisição"
        );
        return Err(error);
    }

    let upstream_content_type = upstream_response
        .headers()
        .get(header::CONTENT_TYPE)
        .and_then(|value| value.to_str().ok())
        .unwrap_or(if stream {
            "text/event-stream; charset=utf-8"
        } else {
            "application/json"
        })
        .to_string();
    let mime = upstream_content_type
        .split(';')
        .next()
        .unwrap_or_default()
        .trim()
        .to_ascii_lowercase();
    let allowed_mime = if stream {
        mime == "text/event-stream"
    } else {
        mime == "application/json"
    };
    if !allowed_mime {
        let _ = release_hold(&state.pool, hold.id).await;
        record_failure(&ctx, Some(200), "upstream_unavailable").await;
        tracing::warn!(
            request_id,
            content_type = %upstream_content_type,
            "upstream retornou content-type inesperado"
        );
        return Err(ApiError::new(
            StatusCode::BAD_GATEWAY,
            "upstream_unavailable",
            "O provedor upstream retornou uma resposta inválida.",
        ));
    }

    if !stream {
        let timeout_secs = state.config.non_streaming_timeout_secs.max(1);
        let bytes = match tokio::time::timeout(
            Duration::from_secs(timeout_secs),
            collect_limited_body(upstream_response, MAX_UPSTREAM_RESPONSE_BYTES),
        )
        .await
        {
            Ok(Ok(bytes)) => bytes,
            Ok(Err(reason)) => {
                tracing::warn!(request_id, reason, "resposta do upstream excedeu/demorou");
                let _ = release_hold(&state.pool, hold.id).await;
                record_failure(&ctx, Some(200), "upstream_unavailable").await;
                return Err(ApiError::new(
                    StatusCode::BAD_GATEWAY,
                    "upstream_unavailable",
                    "Falha ao ler a resposta do provedor upstream.",
                ));
            }
            Err(_) => {
                tracing::warn!(request_id, "timeout ao ler resposta do upstream");
                let _ = release_hold(&state.pool, hold.id).await;
                record_failure(&ctx, Some(200), "upstream_unavailable").await;
                return Err(ApiError::new(
                    StatusCode::GATEWAY_TIMEOUT,
                    "upstream_unavailable",
                    "O provedor upstream demorou demais para responder.",
                ));
            }
        };
        let parsed = serde_json::from_slice::<Value>(&bytes)
            .ok()
            .and_then(|value| usage_from_json_body(protocol, &value));
        let (usage, estimated) = match parsed {
            Some(usage) => (usage, false),
            None => (fallback_usage(input_estimate, bytes.len() as u64), true),
        };
        finalize_hold(&ctx, usage, estimated, "completed", None, None).await;
        let mut response = Response::builder()
            .status(StatusCode::OK)
            .header(header::CONTENT_TYPE, upstream_content_type)
            .body(Body::from(bytes))
            .map_err(|error| ApiError::internal(format!("resposta: {error}")))?;
        if let Ok(value) = HeaderValue::from_str(request_id) {
            response.headers_mut().insert("x-request-id", value);
        }
        return Ok(response);
    }

    let (tx, rx) = mpsc::channel::<Result<Bytes, std::io::Error>>(32);
    let idle_secs = state.config.streaming_idle_timeout_secs.max(1);
    let total_secs = state.config.streaming_total_timeout_secs.max(1);
    tokio::spawn(run_stream_proxy(
        upstream_response,
        tx,
        ctx,
        protocol,
        idle_secs,
        total_secs,
    ));

    let mut response = Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, upstream_content_type)
        .header(header::CACHE_CONTROL, "no-cache")
        .header("x-accel-buffering", "no")
        .body(Body::from_stream(ReceiverStream::new(rx)))
        .map_err(|error| ApiError::internal(format!("resposta: {error}")))?;
    if let Ok(value) = HeaderValue::from_str(request_id) {
        response.headers_mut().insert("x-request-id", value);
    }
    Ok(response)
}

async fn run_stream_proxy(
    upstream_response: reqwest::Response,
    tx: mpsc::Sender<Result<Bytes, std::io::Error>>,
    ctx: SettlementContext,
    protocol: Protocol,
    idle_secs: u64,
    total_secs: u64,
) {
    let mut stream = upstream_response.bytes_stream();
    let mut parser = SseUsageParser::new(protocol);
    let mut bytes_seen: u64 = 0;
    let mut ttft_ms: Option<i64> = None;
    let mut cancelled = false;
    let mut stream_error: Option<&'static str> = None;
    let total_deadline = Instant::now() + Duration::from_secs(total_secs);
    let idle = Duration::from_secs(idle_secs);

    loop {
        let remaining = total_deadline.saturating_duration_since(Instant::now());
        if remaining.is_zero() {
            stream_error = Some("stream_timeout");
            break;
        }
        let wait = remaining.min(idle);
        tokio::select! {
            biased;
            _ = tx.closed() => {
                cancelled = true;
                break;
            }
            next = tokio::time::timeout(wait, stream.next()) => {
                match next {
                    Err(_) => {
                        stream_error = Some("stream_timeout");
                        break;
                    }
                    Ok(None) => break,
                    Ok(Some(Err(_))) => {
                        stream_error = Some("stream_interrupted");
                        break;
                    }
                    Ok(Some(Ok(chunk))) => {
                        if ttft_ms.is_none() {
                            ttft_ms = Some(i64::try_from(ctx.started_instant.elapsed().as_millis()).unwrap_or(i64::MAX));
                        }
                        parser.feed(&chunk);
                        bytes_seen = bytes_seen.saturating_add(chunk.len() as u64);
                        if tx.send(Ok(chunk)).await.is_err() {
                            cancelled = true;
                            break;
                        }
                    }
                }
            }
        }
    }

    let parsed = parser.finish();
    let (usage, estimated) = match parsed {
        Some(usage) => (usage, false),
        None => (fallback_usage(ctx.input_estimate, bytes_seen), true),
    };
    let status = if cancelled {
        "cancelled"
    } else if stream_error.is_some() {
        "error"
    } else {
        "completed"
    };
    let error_code = if cancelled {
        None
    } else {
        stream_error.map(str::to_string)
    };
    finalize_hold(&ctx, usage, estimated, status, error_code, ttft_ms).await;
    drop(tx);
}

/// Shared response helper for API endpoints that need to plug into the same
/// style-independent error envelope.
#[allow(dead_code)]
pub fn empty_ok() -> Response {
    StatusCode::OK.into_response()
}
