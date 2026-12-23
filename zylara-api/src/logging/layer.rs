//! Camada `tracing` que converte eventos (e campos de span) em `LogRecord`
//! e os envia para o writer assíncrono de `active_logs`.

use std::fmt;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};

use chrono::{DateTime, Utc};
use serde_json::{Map, Number, Value};
use tokio::sync::mpsc;
use tracing::field::{Field, Visit};
use tracing::span::{Attributes, Id, Record as SpanRecord};
use tracing::{Event, Subscriber};
use tracing_subscriber::layer::{Context, Layer};
use tracing_subscriber::registry::LookupSpan;
use uuid::Uuid;

use super::sanitize::{finalize_metadata, insert_field, is_sensitive_key, sanitize_text, MAX_MESSAGE_CHARS};

#[derive(Debug, Clone)]
pub struct LogRecord {
    pub occurred_at: DateTime<Utc>,
    pub level: String,
    pub target: String,
    pub message: String,
    pub request_id: Option<String>,
    pub method: Option<String>,
    pub path: Option<String>,
    pub route: Option<String>,
    pub status: Option<i32>,
    pub latency_ms: Option<i64>,
    pub user_id: Option<Uuid>,
    pub api_key_id: Option<Uuid>,
    pub ip_hash: Option<String>,
    pub user_agent_hash: Option<String>,
    pub error_code: Option<String>,
    pub upstream: Option<String>,
    pub model_id: Option<String>,
    pub metadata: Value,
}

impl LogRecord {
    /// Usado nos testes de persistência para montar um registro completo.
    #[allow(clippy::too_many_arguments)]
    pub fn new(
        occurred_at: DateTime<Utc>,
        level: &str,
        target: &str,
        message: &str,
    ) -> Self {
        Self {
            occurred_at,
            level: level.to_string(),
            target: target.to_string(),
            message: message.to_string(),
            request_id: None,
            method: None,
            path: None,
            route: None,
            status: None,
            latency_ms: None,
            user_id: None,
            api_key_id: None,
            ip_hash: None,
            user_agent_hash: None,
            error_code: None,
            upstream: None,
            model_id: None,
            metadata: Value::Object(Map::new()),
        }
    }
}

struct JsonVisitor<'a> {
    fields: &'a mut Map<String, Value>,
}

impl<'a> JsonVisitor<'a> {
    fn new(fields: &'a mut Map<String, Value>) -> Self {
        Self { fields }
    }
}

impl Visit for JsonVisitor<'_> {
    fn record_bool(&mut self, field: &Field, value: bool) {
        insert_field(self.fields, field.name(), Value::Bool(value));
    }

    fn record_f64(&mut self, field: &Field, value: f64) {
        match Number::from_f64(value) {
            Some(number) => insert_field(self.fields, field.name(), Value::Number(number)),
            None => insert_field(
                self.fields,
                field.name(),
                Value::String(value.to_string()),
            ),
        }
    }

    fn record_i64(&mut self, field: &Field, value: i64) {
        insert_field(self.fields, field.name(), Value::Number(value.into()));
    }

    fn record_u64(&mut self, field: &Field, value: u64) {
        match i64::try_from(value) {
            Ok(signed) => insert_field(self.fields, field.name(), Value::Number(signed.into())),
            Err(_) => insert_field(
                self.fields,
                field.name(),
                Value::String(value.to_string()),
            ),
        }
    }

    fn record_str(&mut self, field: &Field, value: &str) {
        if is_sensitive_key(field.name()) {
            return;
        }
        insert_field(self.fields, field.name(), Value::String(value.to_string()));
    }

    fn record_debug(&mut self, field: &Field, value: &dyn fmt::Debug) {
        if is_sensitive_key(field.name()) {
            return;
        }
        let rendered = format!("{value:?}");
        insert_field(self.fields, field.name(), Value::String(rendered));
    }
}

#[derive(Default)]
struct SpanFieldBag(Mutex<Map<String, Value>>);

pub struct DatabaseLogLayer {
    tx: mpsc::Sender<LogRecord>,
    dropped: Arc<AtomicU64>,
}

impl DatabaseLogLayer {
    pub fn new(tx: mpsc::Sender<LogRecord>, dropped: Arc<AtomicU64>) -> Self {
        Self { tx, dropped }
    }
}

fn should_persist_target(target: &str) -> bool {
    if target == "zylara_api::logging" || target.starts_with("zylara_api::logging::") {
        return false;
    }
    // `active_logs` guarda os logs operacionais da própria API; logs de
    // dependências (sqlx/hyper/tower etc.) continuam apenas no console.
    target == "zylara_api" || target.starts_with("zylara_api::")
}

impl<S> Layer<S> for DatabaseLogLayer
where
    S: Subscriber + for<'a> LookupSpan<'a>,
{
    fn on_new_span(&self, attrs: &Attributes<'_>, id: &Id, ctx: Context<'_, S>) {
        let mut fields = Map::new();
        attrs.record(&mut JsonVisitor::new(&mut fields));
        if let Some(span) = ctx.span(id) {
            span.extensions_mut().insert(SpanFieldBag(Mutex::new(fields)));
        }
    }

    fn on_record(&self, id: &Id, values: &SpanRecord<'_>, ctx: Context<'_, S>) {
        let Some(span) = ctx.span(id) else { return };
        let extensions = span.extensions();
        let Some(bag) = extensions.get::<SpanFieldBag>() else {
            return;
        };
        let mut fields = bag
            .0
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        values.record(&mut JsonVisitor::new(&mut fields));
    }

    fn on_event(&self, event: &Event<'_>, ctx: Context<'_, S>) {
        if !should_persist_target(event.metadata().target()) {
            return;
        }
        let mut fields = Map::new();
        event.record(&mut JsonVisitor::new(&mut fields));
        if let Some(span) = ctx.event_span(event) {
            if let Some(bag) = span.extensions().get::<SpanFieldBag>() {
                let span_fields = bag
                    .0
                    .lock()
                    .unwrap_or_else(|poisoned| poisoned.into_inner());
                for (key, value) in span_fields.iter() {
                    if !fields.contains_key(key) {
                        fields.insert(key.clone(), value.clone());
                    }
                }
            }
        }
        let record = build_record(event.metadata(), fields);
        if self.tx.try_send(record).is_err() {
            self.dropped.fetch_add(1, Ordering::Relaxed);
        }
    }
}

fn take_string(fields: &mut Map<String, Value>, key: &str) -> Option<String> {
    match fields.remove(key)? {
        Value::String(text) => Some(text),
        Value::Number(number) => Some(number.to_string()),
        Value::Bool(flag) => Some(flag.to_string()),
        _ => None,
    }
}

fn take_i64(fields: &mut Map<String, Value>, key: &str) -> Option<i64> {
    match fields.remove(key)? {
        Value::Number(number) => number
            .as_i64()
            .or_else(|| number.as_f64().map(|value| value as i64)),
        Value::String(text) => text.trim().parse::<i64>().ok(),
        _ => None,
    }
}

fn take_uuid(fields: &mut Map<String, Value>, key: &str) -> Option<Uuid> {
    let raw = take_string(fields, key)?;
    Uuid::parse_str(raw.trim()).ok()
}

fn take_text_opt(fields: &mut Map<String, Value>, key: &str, max_chars: usize) -> Option<String> {
    let raw = take_string(fields, key)?;
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }
    Some(sanitize_text(trimmed, max_chars))
}

fn build_record(metadata: &tracing::Metadata<'_>, mut fields: Map<String, Value>) -> LogRecord {
    let message = take_string(&mut fields, "message")
        .filter(|value| !value.trim().is_empty())
        .unwrap_or_else(|| metadata.name().to_string());
    let message = sanitize_text(&message, MAX_MESSAGE_CHARS);
    let level = metadata.level().as_str().to_ascii_lowercase();
    let target = sanitize_text(metadata.target(), 128);

    let request_id = take_text_opt(&mut fields, "request_id", 64);
    let method = take_text_opt(&mut fields, "method", 16);
    let path = take_text_opt(&mut fields, "path", 512);
    let route = take_text_opt(&mut fields, "route", 256);
    let status = take_i64(&mut fields, "status").and_then(|value| i32::try_from(value).ok());
    let latency_ms = take_i64(&mut fields, "latency_ms");
    let user_id = take_uuid(&mut fields, "user_id");
    let api_key_id = take_uuid(&mut fields, "api_key_id");
    let ip_hash = take_text_opt(&mut fields, "ip_hash", 128);
    let user_agent_hash = take_text_opt(&mut fields, "user_agent_hash", 128);
    let error_code = take_text_opt(&mut fields, "error_code", 128);
    let upstream = take_text_opt(&mut fields, "upstream", 128);
    let model_id = take_text_opt(&mut fields, "model_id", 256);
    let metadata_json = finalize_metadata(fields);

    LogRecord {
        occurred_at: Utc::now(),
        level,
        target,
        message,
        request_id,
        method,
        path,
        route,
        status,
        latency_ms,
        user_id,
        api_key_id,
        ip_hash,
        user_agent_hash,
        error_code,
        upstream,
        model_id,
        metadata: metadata_json,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tracing_subscriber::prelude::*;

    #[test]
    fn events_capture_message_columns_and_drop_sensitive_fields() {
        let (tx, mut rx) = mpsc::channel::<LogRecord>(8);
        let dropped = Arc::new(AtomicU64::new(0));
        let subscriber = tracing_subscriber::registry().with(DatabaseLogLayer::new(tx, dropped));

        tracing::subscriber::with_default(subscriber, || {
            let span = tracing::info_span!(
                "http_request",
                request_id = "req-1",
                method = "GET",
                path = "/v1/models",
                user_id = tracing::field::Empty,
                error_code = tracing::field::Empty
            );
            span.in_scope(|| {
                span.record("user_id", tracing::field::display(Uuid::nil()));
                tracing::info!(
                    target: "zylara_api::http",
                    status = 200,
                    latency_ms = 12,
                    authorization = "Bearer zyl_sk_deadbeef_secret",
                    input_tokens = 10,
                    "http_request"
                );
            });
        });

        let record = rx.try_recv().expect("record");
        assert_eq!(record.level, "info");
        assert_eq!(record.request_id.as_deref(), Some("req-1"));
        assert_eq!(record.method.as_deref(), Some("GET"));
        assert_eq!(record.path.as_deref(), Some("/v1/models"));
        assert_eq!(record.status, Some(200));
        assert_eq!(record.latency_ms, Some(12));
        assert_eq!(record.user_id, Some(Uuid::nil()));
        assert_eq!(record.metadata["input_tokens"], 10);
        assert!(record.metadata.get("authorization").is_none());
    }

    #[test]
    fn internal_and_dependency_targets_are_not_persisted() {
        let (tx, mut rx) = mpsc::channel::<LogRecord>(8);
        let dropped = Arc::new(AtomicU64::new(0));
        let subscriber =
            tracing_subscriber::registry().with(DatabaseLogLayer::new(tx, dropped.clone()));
        tracing::subscriber::with_default(subscriber, || {
            tracing::warn!(target: "zylara_api::logging::store", "nao persistir");
            tracing::debug!(target: "sqlx::query", "SELECT 1");
            tracing::info!(target: "hyper", "conexao");
        });
        assert!(rx.try_recv().is_err());
        assert_eq!(dropped.load(Ordering::Relaxed), 0);
    }
}
