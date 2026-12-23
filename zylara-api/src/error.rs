//! API error envelope. Each inference protocol gets its native JSON error
//! shape while carrying a stable gateway code:
//! - OpenAI: `{"error": {"message", "type", "code", "param"}}`
//! - Anthropic: `{"type": "error", "error": {"type", "code", "message"}}`
//! - Google: `{"error": {"code": <http status>, "message", "status": <gateway code>}}`

use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use axum::Json;
use serde_json::{json, Value};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ErrorStyle {
    OpenAi,
    Anthropic,
    Google,
}

#[derive(Debug, Clone)]
pub struct ApiError {
    pub status: StatusCode,
    pub code: String,
    pub message: String,
    pub details: Option<Value>,
    pub style: ErrorStyle,
}

impl ApiError {
    pub fn new(status: StatusCode, code: &str, message: impl Into<String>) -> Self {
        Self {
            status,
            code: code.to_string(),
            message: message.into(),
            details: None,
            style: ErrorStyle::OpenAi,
        }
    }

    pub fn bad_request(code: &str, message: impl Into<String>) -> Self {
        Self::new(StatusCode::BAD_REQUEST, code, message)
    }

    pub fn unauthorized(code: &str, message: impl Into<String>) -> Self {
        Self::new(StatusCode::UNAUTHORIZED, code, message)
    }

    pub fn forbidden(code: &str, message: impl Into<String>) -> Self {
        Self::new(StatusCode::FORBIDDEN, code, message)
    }

    pub fn not_found(code: &str, message: impl Into<String>) -> Self {
        Self::new(StatusCode::NOT_FOUND, code, message)
    }

    pub fn conflict(code: &str, message: impl Into<String>) -> Self {
        Self::new(StatusCode::CONFLICT, code, message)
    }

    /// Logs the internal detail and returns a generic client-facing error.
    /// Database errors, SQL fragments and template internals must never be
    /// echoed to API/HTML clients.
    pub fn internal(message: impl Into<String>) -> Self {
        let detail = message.into();
        tracing::error!(error = %detail, "erro interno");
        Self::new(
            StatusCode::INTERNAL_SERVER_ERROR,
            "internal_error",
            "Erro interno. Tente novamente.",
        )
    }

    pub fn insufficient_credits(required_micros: i64, available_micros: i64) -> Self {
        let mut error = Self::new(
            StatusCode::PAYMENT_REQUIRED,
            "insufficient_credits",
            "Créditos insuficientes para esta requisição.",
        );
        error.details = Some(json!({
            "requiredMicros": required_micros,
            "availableMicros": available_micros,
        }));
        error
    }

    pub fn quota_exceeded(reset_at: Option<String>) -> Self {
        let mut error = Self::new(
            StatusCode::PAYMENT_REQUIRED,
            "quota_exceeded",
            "Limite mensal de gasto atingido.",
        );
        error.details = Some(json!({ "resetAt": reset_at }));
        error
    }

    pub fn with_style(mut self, style: ErrorStyle) -> Self {
        self.style = style;
        self
    }

    pub fn with_details(mut self, details: Value) -> Self {
        self.details = Some(details);
        self
    }

    pub fn into_json(&self) -> Value {
        match self.style {
            ErrorStyle::OpenAi => {
                let mut error = json!({
                    "error": {
                        "message": self.message,
                        "type": self.code,
                        "code": self.code,
                        "param": Value::Null,
                    }
                });
                if let Some(details) = &self.details {
                    error["error"]["details"] = details.clone();
                }
                error
            }
            ErrorStyle::Anthropic => {
                let mut error = json!({
                    "type": "error",
                    "error": {
                        "type": self.code,
                        "code": self.code,
                        "message": self.message,
                    }
                });
                if let Some(details) = &self.details {
                    error["error"]["details"] = details.clone();
                }
                error
            }
            ErrorStyle::Google => {
                let mut error = json!({
                    "error": {
                        "code": self.status.as_u16(),
                        "message": self.message,
                        "status": self.code,
                    }
                });
                if let Some(details) = &self.details {
                    error["error"]["details"] = details.clone();
                }
                error
            }
        }
    }
}

impl std::fmt::Display for ApiError {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(formatter, "{} [{}]: {}", self.status, self.code, self.message)
    }
}

impl std::error::Error for ApiError {}

pub type ApiResult<T> = Result<T, ApiError>;

/// Código estável do erro anexado à resposta HTTP para o access log registrar
/// `error_code` sem expor detalhes adicionais ao cliente.
#[derive(Debug, Clone)]
pub struct ApiErrorCode(pub String);

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        let status = self.status;
        let code = self.code.clone();
        let body = self.into_json();
        let mut response = (status, Json(body)).into_response();
        response.extensions_mut().insert(ApiErrorCode(code));
        response
    }
}
