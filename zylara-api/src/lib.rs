//! ZylaraAI native provider API.
//!
//! Modules:
//! - `auth` / `web`: Google OIDC + e-mail accounts, browser sessions, desktop
//!   OAuth 2.0 (PKCE loopback), API keys and the minimal browser pages.
//! - `models`: official upstream catalog sync and the credit pricing engine.
//! - `credits` / `billing`: wallet, holds, ledger, quota, Stripe Checkout and
//!   signed webhooks.
//! - `inference`: native-protocol pass-through gateway with usage tee and
//!   settlement.
//! - `account` / `usage`: JSON endpoints consumed by the app and future console.

pub mod account;
pub mod auth;
pub mod billing;
pub mod config;
pub mod credits;
pub mod error;
pub mod inference;
pub mod mailer;
pub mod models;
pub mod rate_limit;
pub mod state;
pub mod usage;
pub mod web;

use axum::extract::{DefaultBodyLimit, State};
use axum::http::{header, HeaderValue, Method, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::{delete, get, patch, post};
use axum::{Json, Router};
use serde_json::json;
use tower_http::cors::{AllowOrigin, CorsLayer};
use tower_http::trace::TraceLayer;

use crate::state::AppState;

const INFERENCE_BODY_LIMIT: usize = 25 * 1024 * 1024;

async fn healthz(State(state): State<AppState>) -> Response {
    match sqlx::query_scalar::<_, i32>("SELECT 1")
        .fetch_one(&state.pool)
        .await
    {
        Ok(_) => (StatusCode::OK, Json(json!({ "status": "ok", "db": "ok" }))).into_response(),
        Err(error) => {
            tracing::error!(error = %error, "healthcheck do banco falhou");
            (
                StatusCode::SERVICE_UNAVAILABLE,
                Json(json!({ "status": "degraded", "db": "unavailable" })),
            )
                .into_response()
        }
    }
}

fn cors_layer(state: &AppState) -> CorsLayer {
    let mut origins: Vec<HeaderValue> = Vec::new();
    for raw in [
        state.config.public_web_url.as_str(),
        state.config.public_api_url.as_str(),
        "http://localhost:5173",
        "http://127.0.0.1:5173",
    ] {
        if let Ok(value) = HeaderValue::from_str(raw.trim_end_matches('/')) {
            if !origins.contains(&value) {
                origins.push(value);
            }
        }
    }
    CorsLayer::new()
        .allow_origin(AllowOrigin::list(origins))
        .allow_methods([
            Method::GET,
            Method::POST,
            Method::PATCH,
            Method::DELETE,
            Method::OPTIONS,
        ])
        .allow_headers([
            header::AUTHORIZATION,
            header::CONTENT_TYPE,
            header::ACCEPT,
            header::HeaderName::from_static("x-api-key"),
        ])
}

fn api_routes() -> Router<AppState> {
    Router::new()
        .route("/v1/account/me", get(account::handlers::me))
        .route("/v1/account/overview", get(account::handlers::overview))
        .route("/v1/account/quota", patch(account::handlers::patch_quota))
        .route("/v1/account/credits/ledger", get(account::handlers::ledger))
        .route(
            "/v1/account/api-keys",
            get(account::handlers::list_api_keys).post(account::handlers::create_api_key),
        )
        .route(
            "/v1/account/api-keys/{id}",
            delete(account::handlers::revoke_api_key),
        )
        .route("/v1/account/usage", get(usage::handlers::list_usage))
        .route(
            "/v1/account/usage/summary",
            get(usage::handlers::usage_summary),
        )
        .route("/v1/billing/packs", get(billing::checkout::packs))
        .route(
            "/v1/billing/checkout-sessions",
            post(billing::checkout::checkout),
        )
        .route(
            "/v1/billing/portal-sessions",
            post(billing::checkout::portal),
        )
}

fn inference_routes() -> Router<AppState> {
    Router::new()
        .route("/v1/models", get(inference::router::models))
        .route(
            "/v1/chat/completions",
            post(inference::router::chat_completions),
        )
        .route("/v1/responses", post(inference::router::responses))
        .route("/v1/messages", post(inference::router::messages))
        .route(
            "/v1beta/models/{model_action}",
            post(inference::router::google_generate),
        )
        .layer(DefaultBodyLimit::max(INFERENCE_BODY_LIMIT))
}

pub fn build_router(state: AppState) -> Router {
    let cors = cors_layer(&state);
    let web_routes = Router::new()
        .route("/", get(web::root))
        .route("/signup", get(web::signup_page).post(web::signup_submit))
        .route("/login", get(web::login_page).post(web::login_submit))
        .route("/logout", post(web::logout))
        .route("/verify-email", get(web::verify_email))
        .route(
            "/forgot-password",
            get(web::forgot_page).post(web::forgot_submit),
        )
        .route(
            "/reset-password",
            get(web::reset_page).post(web::reset_submit),
        )
        .route("/billing/success", get(web::billing_success))
        .route("/billing/cancel", get(web::billing_cancel))
        .route("/auth/google/start", get(auth::google::start))
        .route("/auth/google/callback", get(auth::google::callback))
        .route(
            "/oauth/authorize",
            get(auth::oauth::authorize).post(auth::oauth::authorize_consent),
        )
        .route("/oauth/token", post(auth::oauth::token))
        .route("/oauth/revoke", post(auth::oauth::revoke))
        .route("/webhooks/stripe", post(billing::webhooks::stripe_webhook))
        .route("/healthz", get(healthz));

    Router::new()
        .merge(web_routes)
        .merge(api_routes())
        .merge(inference_routes())
        .layer(cors)
        .layer(TraceLayer::new_for_http())
        .with_state(state)
}
