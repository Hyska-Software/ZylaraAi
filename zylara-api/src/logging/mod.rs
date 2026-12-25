//! Sistema de logs do zylara-api: console estruturado/sanitizado + persistência
//! assíncrona em `active_logs`, com request id e access log HTTP.

pub mod layer;
pub mod sanitize;
pub mod store;

use std::net::SocketAddr;
use std::sync::atomic::AtomicU64;
use std::sync::Arc;
use std::time::{Duration, Instant};

use axum::extract::{ConnectInfo, MatchedPath, Request, State};
use axum::http::{header, HeaderMap, HeaderValue};
use axum::middleware::Next;
use axum::response::Response;
use tokio::sync::mpsc;
use tracing::Instrument;
use uuid::Uuid;

use crate::error::ApiErrorCode;
use crate::state::AppState;

pub use layer::LogRecord;
use sanitize::AccessLevel;

const LOG_CHANNEL_CAPACITY: usize = store::LOG_CHANNEL_CAPACITY;
const SHUTDOWN_FLUSH_WAIT: Duration = Duration::from_secs(4);

/// Request id gerado pelo servidor; inserido nas extensões da requisição pelo
/// middleware e reaproveitado pelo proxy de inferência (billing/uso).
#[derive(Debug, Clone)]
pub struct RequestId(pub String);

#[derive(Default)]
struct SanitizedFormat {
    inner: tracing_subscriber::fmt::format::Format,
}

impl<S, N> tracing_subscriber::fmt::format::FormatEvent<S, N> for SanitizedFormat
where
    S: tracing::Subscriber + for<'a> tracing_subscriber::registry::LookupSpan<'a>,
    N: for<'a> tracing_subscriber::fmt::FormatFields<'a> + 'static,
{
    fn format_event(
        &self,
        ctx: &tracing_subscriber::fmt::FmtContext<'_, S, N>,
        mut writer: tracing_subscriber::fmt::format::Writer<'_>,
        event: &tracing::Event<'_>,
    ) -> std::fmt::Result {
        let mut buffer = String::new();
        let buffer_writer = tracing_subscriber::fmt::format::Writer::new(&mut buffer);
        tracing_subscriber::fmt::format::FormatEvent::format_event(
            &self.inner,
            ctx,
            buffer_writer,
            event,
        )?;
        let sanitized = sanitize::sanitize_console_line(&buffer);
        writer.write_str(&sanitized)
    }
}

/// Handle do pipeline de logging. Mantenha-o vivo durante o servidor; chame
/// `attach_pool` após as migrations e `flush` no encerramento.
pub struct LogHandle {
    cmd_tx: mpsc::Sender<store::WriterCommand>,
}

impl LogHandle {
    pub fn attach_pool(&self, pool: sqlx::PgPool) {
        let _ = self.cmd_tx.try_send(store::WriterCommand::SetPool(pool));
    }

    /// Drena o que estiver pendente e espera o batch atual ser gravado.
    pub async fn flush(&self) {
        let (ack_tx, ack_rx) = tokio::sync::oneshot::channel();
        if self
            .cmd_tx
            .send(store::WriterCommand::Flush(ack_tx))
            .await
            .is_err()
        {
            return;
        }
        let _ = tokio::time::timeout(SHUTDOWN_FLUSH_WAIT, ack_rx).await;
    }
}

/// Inicializa o subscriber global (console sanitizado + layer do banco).
pub fn init() -> LogHandle {
    use tracing_subscriber::prelude::*;

    let filter = tracing_subscriber::EnvFilter::try_from_default_env()
        .unwrap_or_else(|_| tracing_subscriber::EnvFilter::new("info"));
    let (record_tx, record_rx) = mpsc::channel::<LogRecord>(LOG_CHANNEL_CAPACITY);
    let dropped = Arc::new(AtomicU64::new(0));
    let cmd_tx = store::spawn_writer(record_rx, dropped.clone());

    let console = tracing_subscriber::fmt::layer()
        .with_writer(std::io::stdout)
        .with_target(true)
        .with_ansi(false)
        .event_format(SanitizedFormat::default());
    let database = layer::DatabaseLogLayer::new(record_tx, dropped);

    let _ = tracing_subscriber::registry()
        .with(filter)
        .with(console)
        .with(database)
        .try_init();

    LogHandle { cmd_tx }
}

/// Registra o ator autenticado no span HTTP atual (sem efeito fora de request).
pub fn record_actor(user_id: Option<Uuid>, api_key_id: Option<Uuid>) {
    let span = tracing::Span::current();
    if let Some(user_id) = user_id {
        span.record("user_id", tracing::field::display(user_id));
    }
    if let Some(api_key_id) = api_key_id {
        span.record("api_key_id", tracing::field::display(api_key_id));
    }
}

/// Registra upstream/modelo resolvidos no span HTTP atual.
pub fn record_inference(upstream: &str, model_id: &str) {
    let span = tracing::Span::current();
    span.record("upstream", tracing::field::display(upstream));
    span.record("model_id", tracing::field::display(model_id));
}

fn resolve_ip_hash(state: &AppState, request: &Request) -> Option<String> {
    let peer = request
        .extensions()
        .get::<ConnectInfo<SocketAddr>>()?
        .0;
    let ip = crate::client_ip::resolve_client_ip(
        request.headers(),
        peer,
        &state.config.trusted_proxy_cidrs,
    );
    Some(state.config.crypto.ip_hash(&ip))
}

fn resolve_user_agent_hash(state: &AppState, headers: &HeaderMap) -> Option<String> {
    let raw = headers.get(header::USER_AGENT)?.to_str().ok()?.trim();
    if raw.is_empty() {
        return None;
    }
    let truncated: String = raw.chars().take(512).collect();
    Some(state.config.crypto.blind_index("active-log-user-agent", &truncated))
}

fn emit_access(level: AccessLevel, status: u16, latency_ms: i64, response_bytes: i64) {
    match level {
        AccessLevel::Error => tracing::error!(
            target: "zylara_api::http",
            status,
            latency_ms,
            response_bytes,
            "http_request"
        ),
        AccessLevel::Warn => tracing::warn!(
            target: "zylara_api::http",
            status,
            latency_ms,
            response_bytes,
            "http_request"
        ),
        AccessLevel::Debug => tracing::debug!(
            target: "zylara_api::http",
            status,
            latency_ms,
            response_bytes,
            "http_request"
        ),
        AccessLevel::Info => tracing::info!(
            target: "zylara_api::http",
            status,
            latency_ms,
            response_bytes,
            "http_request"
        ),
    }
}

/// Middleware HTTP: gera `RequestId` (e `x-request-id`), resolve IP/User-Agent
/// como hash, cria o span `http_request` e emite um access log por requisição.
pub async fn request_middleware(
    State(state): State<AppState>,
    mut request: Request,
    next: Next,
) -> Response {
    let started = Instant::now();
    let method = sanitize::sanitize_text(request.method().as_str(), 16);
    let path = sanitize::sanitize_text(request.uri().path(), 512);
    let route = request
        .extensions()
        .get::<MatchedPath>()
        .map(|matched| sanitize::sanitize_text(matched.as_str(), 256))
        .unwrap_or_default();
    let client_request_id = request
        .headers()
        .get("x-request-id")
        .and_then(|value| value.to_str().ok())
        .map(|value| sanitize::sanitize_text(value.trim(), 64))
        .filter(|value| !value.is_empty());
    let ip_hash = resolve_ip_hash(&state, &request);
    let user_agent_hash = resolve_user_agent_hash(&state, request.headers());
    let request_id = Uuid::new_v4().to_string();
    request
        .extensions_mut()
        .insert(RequestId(request_id.clone()));

    let span = tracing::info_span!(
        "http_request",
        request_id = %request_id,
        method = %method,
        path = %path,
        route = %route,
        ip_hash = tracing::field::Empty,
        user_agent_hash = tracing::field::Empty,
        client_request_id = tracing::field::Empty,
        user_id = tracing::field::Empty,
        api_key_id = tracing::field::Empty,
        error_code = tracing::field::Empty,
        upstream = tracing::field::Empty,
        model_id = tracing::field::Empty
    );
    if let Some(ip_hash) = &ip_hash {
        span.record("ip_hash", tracing::field::display(ip_hash));
    }
    if let Some(user_agent_hash) = &user_agent_hash {
        span.record("user_agent_hash", tracing::field::display(user_agent_hash));
    }
    if let Some(client_request_id) = &client_request_id {
        span.record(
            "client_request_id",
            tracing::field::display(client_request_id),
        );
    }

    let rate_limited = path == "/healthz" && !crate::health::allow_probe(&state, ip_hash.as_deref());
    let mut response = if rate_limited {
        crate::health::rate_limited_response()
    } else {
        next.run(request).instrument(span.clone()).await
    };
    let status = response.status();
    let latency_ms = i64::try_from(started.elapsed().as_millis()).unwrap_or(i64::MAX);
    let response_bytes = response
        .headers()
        .get(header::CONTENT_LENGTH)
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.parse::<i64>().ok())
        .unwrap_or(0);
    if let Some(code) = response.extensions().get::<ApiErrorCode>() {
        span.record("error_code", tracing::field::display(&code.0));
    }
    if !response.headers().contains_key("x-request-id") {
        if let Ok(value) = HeaderValue::from_str(&request_id) {
            response.headers_mut().insert("x-request-id", value);
        }
    }
    let level = sanitize::access_level(status.as_u16(), &path);
    span.in_scope(|| emit_access(level, status.as_u16(), latency_ms, response_bytes));
    response
}
