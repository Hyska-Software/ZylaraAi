//! End-to-end API integration tests against a real PostgreSQL database.
//!
//! Runs only when `TEST_DATABASE_URL` or `DATABASE_URL` is set. The mock
//! upstream server emulates the official models API, the OpenAI Responses
//! stream, Stripe REST and Google OIDC token/JWKS endpoints.

use std::collections::HashMap;
use std::net::SocketAddr;
use std::sync::{Arc, Mutex, OnceLock};

use axum::body::Body;
use axum::extract::{ConnectInfo, Form, State as AxumState};
use axum::http::{header, HeaderMap, Method, Request, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use bytes::Bytes;
use chrono::Utc;
use http_body_util::BodyExt;
use jsonwebtoken::{encode, Algorithm, EncodingKey, Header};
use rsa::pkcs1::EncodeRsaPrivateKey;
use rsa::traits::PublicKeyParts;
use rsa::{RsaPrivateKey, RsaPublicKey};
use serde_json::{json, Value};
use sqlx::PgPool;
use tower::ServiceExt;
use uuid::Uuid;

use zylara_api::config::{Config, UpstreamConfig};
use zylara_api::mailer::{Mailer, MemoryMailer};
use zylara_api::models::sync::{sync_all, sync_catalog, sync_prices};
use zylara_api::state::{connect_db, default_http_client, run_migrations, AppState};

fn test_lock() -> &'static tokio::sync::Mutex<()> {
    static LOCK: OnceLock<tokio::sync::Mutex<()>> = OnceLock::new();
    LOCK.get_or_init(|| tokio::sync::Mutex::new(()))
}

fn database_url() -> Option<String> {
    std::env::var("TEST_DATABASE_URL")
        .ok()
        .or_else(|| std::env::var("DATABASE_URL").ok())
        .filter(|value| !value.trim().is_empty())
}

async fn reset_database(pool: &PgPool) {
    sqlx::query(
        "TRUNCATE users, user_identities, email_tokens, browser_sessions, oauth_codes,
                  oauth_access_tokens, oauth_refresh_tokens, api_keys, wallets, credit_holds,
                  credit_ledger, purchases, stripe_events, account_limits, usage_records,
                  upstream_models, model_prices, model_sync_runs, oauth_login_states,
                  rate_limit_buckets, security_audit_log, active_logs RESTART IDENTITY CASCADE",
    )
    .execute(pool)
    .await
    .expect("truncate");
}

/* ------------------------------------------------------------------ */
/* Mock upstream / Stripe / Google server                              */
/* ------------------------------------------------------------------ */

#[derive(Clone)]
struct MockState {
    google_nonce: Arc<Mutex<Option<String>>>,
    google_email: Arc<Mutex<String>>,
    google_key: Arc<EncodingKey>,
    google_jwk: Value,
    upstream_last_body: Arc<Mutex<Option<Value>>>,
    upstream_last_auth: Arc<Mutex<Option<String>>>,
    stripe_last_checkout: Arc<Mutex<Option<HashMap<String, String>>>>,
    /// `(input, output)` USD/MTok of `gpt-test` in the mock models.dev catalog.
    models_dev_price: Arc<Mutex<(f64, f64)>>,
}

async fn mock_models(AxumState(state): AxumState<MockState>, headers: HeaderMap) -> Response {
    let auth = headers
        .get(header::AUTHORIZATION)
        .and_then(|v| v.to_str().ok())
        .map(str::to_string);
    *state.upstream_last_auth.lock().unwrap() = auth;
    Json(json!({
        "object": "list",
        "data": [
            {
                // Priced by models.dev (the inline cost below must be ignored).
                "id": "gpt-test",
                "context_window": 64000,
                "max_output_tokens": 1000,
                "cost": { "input": 99.0, "output": 99.0 }
            },
            {
                // Not indexed by models.dev: falls back to the inline cost.
                "id": "gpt-inline-only",
                "display_name": "GPT Inline Only",
                "cost": { "input": 2.0, "output": 20.0 }
            },
            { "id": "gpt-unpriced" },
            {
                // models.dev says its output is audio, so it is not a chat model.
                "id": "gpt-voice",
                "cost": { "input": 1.0, "output": 10.0 }
            },
            {
                "id": "text-embedding-3-small",
                "cost": { "input": 0.02, "output": 0.0 }
            }
        ]
    }))
    .into_response()
}

/// Same shape as `https://models.dev/api.json` (provider buckets → models),
/// mirroring the app catalog's price source for the API-key providers.
async fn mock_models_dev(AxumState(state): AxumState<MockState>) -> Response {
    let (input, output) = *state.models_dev_price.lock().unwrap();
    let tier_input = input * 2.0;
    let tier_output = output * 2.0;
    Json(json!({
        "openai": {
            "id": "openai",
            "models": {
                "gpt-test": {
                    "id": "gpt-test",
                    "name": "GPT Test",
                    "description": "Modelo de teste do models.dev",
                    "cost": {
                        "input": input,
                        "output": output,
                        "cache_read": input,
                        "cache_write": input,
                        "tiers": [{
                            "input": tier_input,
                            "output": tier_output,
                            "cache_read": tier_input,
                            "cache_write": tier_input,
                            "tier": { "type": "context", "size": 128000 }
                        }]
                    },
                    "limit": { "context": 128000, "output": 2000 },
                    "reasoning": true,
                    "reasoning_options": [{ "type": "effort", "values": ["low", "high"] }],
                    "attachment": true,
                    "modalities": { "input": ["text", "image"], "output": ["text"] }
                },
                "gpt-voice": {
                    "id": "gpt-voice",
                    "cost": { "input": 1, "output": 10 },
                    "modalities": { "input": ["text"], "output": ["audio"] }
                }
            }
        }
    }))
    .into_response()
}

async fn mock_responses(
    AxumState(state): AxumState<MockState>,
    headers: HeaderMap,
    body: Bytes,
) -> Response {
    let value: Value = serde_json::from_slice(&body).unwrap_or(Value::Null);
    *state.upstream_last_body.lock().unwrap() = Some(value);
    *state.upstream_last_auth.lock().unwrap() = headers
        .get(header::AUTHORIZATION)
        .and_then(|v| v.to_str().ok())
        .map(str::to_string);
    let stream = concat!(
        "event: response.output_text.delta\n",
        "data: {\"type\":\"response.output_text.delta\",\"delta\":\"Hello\"}\n\n",
        "event: response.completed\n",
        "data: {\"type\":\"response.completed\",\"response\":{\"usage\":{\"input_tokens\":100,\"output_tokens\":10,\"input_tokens_details\":{\"cached_tokens\":20}}}}\n\n"
    );
    Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, "text/event-stream")
        .body(Body::from(stream))
        .unwrap()
}

async fn mock_stripe_customer() -> Response {
    Json(json!({ "id": "cus_test_1" })).into_response()
}

async fn mock_stripe_checkout(
    AxumState(state): AxumState<MockState>,
    Form(form): Form<HashMap<String, String>>,
) -> Response {
    *state.stripe_last_checkout.lock().unwrap() = Some(form);
    Json(json!({
        "id": "cs_test_1",
        "url": "https://checkout.stripe.test/cs_test_1"
    }))
    .into_response()
}

async fn mock_google_jwks(AxumState(state): AxumState<MockState>) -> Response {
    Json(json!({ "keys": [state.google_jwk] })).into_response()
}

async fn mock_google_token(AxumState(state): AxumState<MockState>) -> Response {
    let nonce = state
        .google_nonce
        .lock()
        .unwrap()
        .clone()
        .unwrap_or_default();
    let email = state.google_email.lock().unwrap().clone();
    let now = Utc::now().timestamp();
    let claims = json!({
        "iss": "https://accounts.google.com",
        "aud": "test-google-client",
        "sub": "google-sub-1",
        "email": email,
        "email_verified": true,
        "name": "Google Tester",
        "nonce": nonce,
        "iat": now,
        "exp": now + 600
    });
    let mut header = Header::new(Algorithm::RS256);
    header.kid = Some("test-key".into());
    let id_token = encode(&header, &claims, &state.google_key).expect("sign id token");
    Json(json!({
        "access_token": "google-access",
        "token_type": "Bearer",
        "expires_in": 3600,
        "id_token": id_token
    }))
    .into_response()
}

async fn start_mock() -> (String, MockState) {
    let mut rng = rand::thread_rng();
    let private = RsaPrivateKey::new(&mut rng, 2048).expect("rsa key");
    let public = RsaPublicKey::from(&private);
    let n = URL_SAFE_NO_PAD.encode(public.n().to_bytes_be());
    let e = URL_SAFE_NO_PAD.encode(public.e().to_bytes_be());
    let der = private.to_pkcs1_der().expect("pkcs1 der");
    let encoding = EncodingKey::from_rsa_der(der.as_bytes());
    let state = MockState {
        google_nonce: Arc::new(Mutex::new(None)),
        google_email: Arc::new(Mutex::new("guser@example.com".into())),
        google_key: Arc::new(encoding),
        google_jwk: json!({
            "kid": "test-key", "kty": "RSA", "use": "sig", "alg": "RS256", "n": n, "e": e
        }),
        upstream_last_body: Arc::new(Mutex::new(None)),
        upstream_last_auth: Arc::new(Mutex::new(None)),
        stripe_last_checkout: Arc::new(Mutex::new(None)),
        models_dev_price: Arc::new(Mutex::new((1.0, 10.0))),
    };
    let app = Router::new()
        .route("/v1/models", get(mock_models))
        .route("/models.dev.json", get(mock_models_dev))
        .route("/v1/responses", post(mock_responses))
        .route("/v1/customers", post(mock_stripe_customer))
        .route("/v1/checkout/sessions", post(mock_stripe_checkout))
        .route("/token", post(mock_google_token))
        .route("/jwks", get(mock_google_jwks))
        .with_state(state.clone());
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0")
        .await
        .expect("bind mock");
    let addr = listener.local_addr().expect("mock addr");
    tokio::spawn(async move {
        let _ = axum::serve(listener, app).await;
    });
    (format!("http://{addr}"), state)
}

/* ------------------------------------------------------------------ */
/* Test environment and HTTP helpers                                   */
/* ------------------------------------------------------------------ */

struct TestEnv {
    app: Router,
    state: AppState,
    pool: PgPool,
    mailer: Arc<MemoryMailer>,
    mock: MockState,
    mock_base: String,
}

async fn setup_env(google: bool) -> Option<TestEnv> {
    let database_url = database_url()?;
    let pool = connect_db(&database_url).await.expect("connect db");
    run_migrations(&pool).await.expect("migrate");
    reset_database(&pool).await;
    let (mock_base, mock) = start_mock().await;

    let upstreams = vec![UpstreamConfig {
        id: "openai".into(),
        protocol: "openai-responses".into(),
        base_url: format!("{mock_base}/v1"),
        models_url: format!("{mock_base}/v1/models"),
        models_dev_provider: "openai".into(),
        api_key_env: "OPENAI_API_KEY".into(),
    }];
    let mut config = Config::for_tests(
        "http://localhost:8080",
        &database_url,
        upstreams,
        HashMap::from([("openai".to_string(), "sk-upstream-test".to_string())]),
    );
    config.models_dev_url = format!("{mock_base}/models.dev.json");
    config.stripe_secret_key = Some("sk_test_stripe".into());
    config.stripe_webhook_secret = Some("whsec_test_secret".into());
    config.stripe_api_url = mock_base.clone();
    if google {
        config.google_client_id = Some("test-google-client".into());
        config.google_client_secret = Some("test-google-secret".into());
        config.google_token_url = format!("{mock_base}/token");
        config.google_jwks_url = format!("{mock_base}/jwks");
        config.google_redirect_url = "http://localhost:8080/auth/google/callback".into();
    }
    let mailer = Arc::new(MemoryMailer::new());
    let http = default_http_client();
    let state = AppState::with_http(pool.clone(), config, mailer.clone(), http);
    let app = zylara_api::build_router(state.clone());
    Some(TestEnv {
        app,
        state,
        pool,
        mailer,
        mock,
        mock_base,
    })
}

async fn send(app: &Router, mut request: Request<Body>) -> (StatusCode, HeaderMap, Bytes) {
    if request
        .extensions()
        .get::<ConnectInfo<SocketAddr>>()
        .is_none()
    {
        request
            .extensions_mut()
            .insert(ConnectInfo(SocketAddr::from(([127, 0, 0, 1], 40000))));
    }
    let response = app
        .clone()
        .oneshot(request)
        .await
        .expect("router response");
    let status = response.status();
    let headers = response.headers().clone();
    let bytes = response
        .into_body()
        .collect()
        .await
        .expect("collect body")
        .to_bytes();
    (status, headers, bytes)
}

fn form_body(pairs: &[(&str, &str)]) -> String {
    serde_urlencoded::to_string(pairs).expect("form encode")
}

fn get_request(uri: &str, headers: &[(&str, &str)]) -> Request<Body> {
    let mut builder = Request::builder().method(Method::GET).uri(uri);
    for (name, value) in headers {
        builder = builder.header(*name, *value);
    }
    builder.body(Body::empty()).unwrap()
}

fn post_form_request(uri: &str, pairs: &[(&str, &str)], headers: &[(&str, &str)]) -> Request<Body> {
    let mut builder = Request::builder()
        .method(Method::POST)
        .uri(uri)
        .header(header::CONTENT_TYPE, "application/x-www-form-urlencoded");
    for (name, value) in headers {
        builder = builder.header(*name, *value);
    }
    builder.body(Body::from(form_body(pairs))).unwrap()
}

fn post_json_request(
    uri: &str,
    body: &Value,
    headers: &[(&str, &str)],
) -> Request<Body> {
    let mut builder = Request::builder()
        .method(Method::POST)
        .uri(uri)
        .header(header::CONTENT_TYPE, "application/json");
    for (name, value) in headers {
        builder = builder.header(*name, *value);
    }
    builder
        .body(Body::from(serde_json::to_vec(body).unwrap()))
        .unwrap()
}

fn patch_json_request(uri: &str, body: &Value, headers: &[(&str, &str)]) -> Request<Body> {
    let mut builder = Request::builder()
        .method(Method::PATCH)
        .uri(uri)
        .header(header::CONTENT_TYPE, "application/json");
    for (name, value) in headers {
        builder = builder.header(*name, *value);
    }
    builder
        .body(Body::from(serde_json::to_vec(body).unwrap()))
        .unwrap()
}

fn delete_request(uri: &str, headers: &[(&str, &str)]) -> Request<Body> {
    let mut builder = Request::builder().method(Method::DELETE).uri(uri);
    for (name, value) in headers {
        builder = builder.header(*name, *value);
    }
    builder.body(Body::empty()).unwrap()
}

fn cookie_pair(headers: &HeaderMap, name: &str) -> String {
    for value in headers.get_all(header::SET_COOKIE) {
        let raw = value.to_str().unwrap_or("");
        let first = raw.split(';').next().unwrap_or("").trim();
        if first.starts_with(&format!("{name}=")) {
            return first.to_string();
        }
    }
    panic!("cookie {name} não encontrado em {headers:?}");
}

fn between<'a>(haystack: &'a str, start: &str, end: &str) -> Option<&'a str> {
    let from = haystack.find(start)? + start.len();
    let rest = &haystack[from..];
    let to = rest.find(end)?;
    Some(&rest[..to])
}

fn query_param(url: &str, key: &str) -> Option<String> {
    let parsed = url::Url::parse(url).ok()?;
    parsed
        .query_pairs()
        .find(|(name, _)| name == key)
        .map(|(_, value)| value.to_string())
}

fn bearer(token: &str) -> String {
    format!("Bearer {token}")
}

struct UserSession {
    cookie: String,
    access_token: String,
    refresh_token: String,
    user_id: Uuid,
}

const SCOPES: &str = "account:read account:write usage:read billing:read keys:read keys:write offline_access";

async fn fetch_csrf(env: &TestEnv, path: &str) -> (String, String) {
    let (status, headers, body) = send(&env.app, get_request(path, &[])).await;
    assert_eq!(status, StatusCode::OK, "GET {path}");
    let cookie = cookie_pair(&headers, "zyl_csrf");
    let html = String::from_utf8_lossy(&body);
    let csrf = between(&html, "name=\"csrf\" value=\"", "\"")
        .expect("csrf hidden field")
        .to_string();
    (cookie, csrf)
}

fn token_from_mail(body: &str) -> String {
    let raw = body
        .split("token=")
        .nth(1)
        .expect("token in email")
        .split_whitespace()
        .next()
        .expect("token value");
    percent_encoding::percent_decode_str(raw)
        .decode_utf8()
        .expect("token utf8")
        .to_string()
}

async fn bootstrap_user(env: &TestEnv, email: &str) -> UserSession {
    // 1. Signup + verify + login (browser session), with CSRF double-submit.
    let (signup_cookie, signup_csrf) = fetch_csrf(env, "/signup").await;
    let (status, _, _) = send(
        &env.app,
        post_form_request(
            "/signup",
            &[
                ("name", "Test User"),
                ("email", email),
                ("password", "password123"),
                ("return_to", ""),
                ("csrf", &signup_csrf),
            ],
            &[("cookie", &signup_cookie)],
        ),
    )
    .await;
    assert_eq!(status, StatusCode::SEE_OTHER, "signup redirects");
    let mail = env.mailer.last_to(email).expect("verification email");
    let raw_token = mail
        .body
        .split("token=")
        .nth(1)
        .expect("token in email")
        .split_whitespace()
        .next()
        .unwrap();
    let token = percent_encoding::percent_decode_str(raw_token)
        .decode_utf8()
        .expect("token utf8")
        .to_string();

    // GET renders a confirmation form and does not consume the token.
    let (status, headers, body) = send(
        &env.app,
        get_request(&format!("/verify-email?token={token}"), &[]),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "verify confirmation page");
    let verify_cookie = cookie_pair(&headers, "zyl_csrf");
    let verify_html = String::from_utf8_lossy(&body);
    let verify_csrf = between(&verify_html, "name=\"csrf\" value=\"", "\"")
        .expect("verify csrf")
        .to_string();
    let (status, _, body) = send(
        &env.app,
        post_form_request(
            "/verify-email",
            &[("token", &token), ("csrf", &verify_csrf)],
            &[("cookie", &verify_cookie)],
        ),
    )
    .await;
    assert_eq!(
        status,
        StatusCode::SEE_OTHER,
        "verify POST redirects: {}",
        String::from_utf8_lossy(&body)
    );

    let (login_cookie, login_csrf) = fetch_csrf(env, "/login").await;
    let (status, headers, _) = send(
        &env.app,
        post_form_request(
            "/login",
            &[
                ("email", email),
                ("password", "password123"),
                ("return_to", ""),
                ("csrf", &login_csrf),
            ],
            &[("cookie", &login_cookie)],
        ),
    )
    .await;
    assert_eq!(status, StatusCode::SEE_OTHER, "login redirects");
    let cookie = cookie_pair(&headers, "zyl_session");

    // 2. Desktop OAuth authorization code + PKCE.
    let (verifier, challenge) = zylara_api::auth::tokens::new_pkce().expect("pkce");
    let redirect_uri = "http://127.0.0.1:5555/auth/callback";
    let authorize_query = form_body(&[
        ("client_id", "zylara-desktop"),
        ("redirect_uri", redirect_uri),
        ("response_type", "code"),
        ("scope", SCOPES),
        ("state", "state-test"),
        ("code_challenge", &challenge),
        ("code_challenge_method", "S256"),
    ]);
    let (status, _, html) = send(
        &env.app,
        get_request(
            &format!("/oauth/authorize?{authorize_query}"),
            &[("cookie", &cookie)],
        ),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "consent page");
    let html = String::from_utf8_lossy(&html);
    let csrf = between(&html, "name=\"csrf\" value=\"", "\"")
        .expect("csrf hidden field")
        .to_string();
    let (status, headers, _) = send(
        &env.app,
        post_form_request(
            "/oauth/authorize",
            &[
                ("client_id", "zylara-desktop"),
                ("redirect_uri", redirect_uri),
                ("response_type", "code"),
                ("scope", SCOPES),
                ("state", "state-test"),
                ("code_challenge", &challenge),
                ("code_challenge_method", "S256"),
                ("csrf", &csrf),
            ],
            &[("cookie", &cookie)],
        ),
    )
    .await;
    assert_eq!(status, StatusCode::SEE_OTHER, "consent redirects");
    let location = headers
        .get(header::LOCATION)
        .and_then(|v| v.to_str().ok())
        .expect("redirect location");
    let location = if location.starts_with("http") {
        location.to_string()
    } else {
        format!("http://localhost{location}")
    };
    let code = query_param(&location, "code").expect("authorization code");
    assert_eq!(query_param(&location, "state").as_deref(), Some("state-test"));

    let (status, _, body) = send(
        &env.app,
        post_form_request(
            "/oauth/token",
            &[
                ("grant_type", "authorization_code"),
                ("code", &code),
                ("redirect_uri", redirect_uri),
                ("client_id", "zylara-desktop"),
                ("code_verifier", &verifier),
            ],
            &[],
        ),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "token exchange: {}", String::from_utf8_lossy(&body));
    let tokens: Value = serde_json::from_slice(&body).unwrap();
    let access_token = tokens["access_token"].as_str().unwrap().to_string();
    let refresh_token = tokens["refresh_token"].as_str().unwrap().to_string();

    let (status, _, me) = send(
        &env.app,
        get_request("/v1/account/me", &[("authorization", &bearer(&access_token))]),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let me: Value = serde_json::from_slice(&me).unwrap();
    let user_id = Uuid::parse_str(me["id"].as_str().unwrap()).unwrap();
    assert!(me["emailVerified"].as_bool().unwrap());

    UserSession {
        cookie,
        access_token,
        refresh_token,
        user_id,
    }
}

async fn path_parameter_get(app: &Router, uri: &str, token: &str) -> (StatusCode, Value) {
    let (status, _, body) = send(
        app,
        get_request(uri, &[("authorization", &bearer(token))]),
    )
    .await;
    (status, serde_json::from_slice(&body).unwrap_or(Value::Null))
}

/* ------------------------------------------------------------------ */
/* Tests                                                               */
/* ------------------------------------------------------------------ */

#[tokio::test]
async fn oauth_desktop_refresh_revocation_and_api_keys_flow() {
    let _guard = test_lock().lock().await;
    let Some(env) = setup_env(false).await else {
        eprintln!("ignored: TEST_DATABASE_URL/DATABASE_URL não definido");
        return;
    };
    let session = bootstrap_user(&env, "alice@example.com").await;

    // Overview starts empty.
    let (status, overview) = path_parameter_get(&env.app, "/v1/account/overview", &session.access_token).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(overview["credits"]["balanceMicros"], 0);
    assert_eq!(overview["apiKeyConfigured"], false);
    assert_eq!(overview["quota"]["monthlyLimitMicros"], Value::Null);

    // Quota update.
    let (status, _, body) = send(
        &env.app,
        patch_json_request(
            "/v1/account/quota",
            &json!({ "monthlyLimitMicros": 25_000_000, "lowBalanceThresholdMicros": 1_000_000 }),
            &[("authorization", &bearer(&session.access_token))],
        ),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{}", String::from_utf8_lossy(&body));
    let overview: Value = serde_json::from_slice(&body).unwrap();
    assert_eq!(overview["quota"]["monthlyLimitMicros"], 25_000_000);
    assert_eq!(overview["quota"]["monthlyRemainingMicros"], 25_000_000);
    assert_eq!(overview["credits"]["lowBalanceThresholdMicros"], 1_000_000);

    // API key creation returns secret once and enables inference flag.
    let (status, _, body) = send(
        &env.app,
        post_json_request(
            "/v1/account/api-keys",
            &json!({ "name": "Desktop" }),
            &[("authorization", &bearer(&session.access_token))],
        ),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);
    let created: Value = serde_json::from_slice(&body).unwrap();
    let secret = created["secret"].as_str().expect("secret").to_string();
    assert!(secret.starts_with("zyl_sk_"));
    let key_id = created["key"]["id"].as_str().unwrap().to_string();
    assert_eq!(created["key"]["lastFour"].as_str().unwrap().len(), 4);
    assert!(created["key"].get("hash").is_none());

    let (_, overview) = path_parameter_get(&env.app, "/v1/account/overview", &session.access_token).await;
    assert_eq!(overview["apiKeyConfigured"], true);

    // List keys never exposes the secret.
    let (_, list) = path_parameter_get(&env.app, "/v1/account/api-keys", &session.access_token).await;
    assert_eq!(list["items"].as_array().unwrap().len(), 1);
    assert!(!list.to_string().contains(&secret));

    // Refresh token rotation and reuse detection.
    let (status, _, body) = send(
        &env.app,
        post_form_request(
            "/oauth/token",
            &[
                ("grant_type", "refresh_token"),
                ("refresh_token", &session.refresh_token),
                ("client_id", "zylara-desktop"),
            ],
            &[],
        ),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{}", String::from_utf8_lossy(&body));
    let rotated: Value = serde_json::from_slice(&body).unwrap();
    let new_access = rotated["access_token"].as_str().unwrap().to_string();
    assert_ne!(rotated["refresh_token"].as_str().unwrap(), session.refresh_token);

    // Reusing the old refresh token revokes the whole family and all access tokens.
    let (status, _, body) = send(
        &env.app,
        post_form_request(
            "/oauth/token",
            &[
                ("grant_type", "refresh_token"),
                ("refresh_token", &session.refresh_token),
                ("client_id", "zylara-desktop"),
            ],
            &[],
        ),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    assert_eq!(serde_json::from_slice::<Value>(&body).unwrap()["error"], "invalid_grant");

    let (status, _, _) = send(
        &env.app,
        get_request("/v1/account/overview", &[("authorization", &bearer(&new_access))]),
    )
    .await;
    assert_eq!(status, StatusCode::UNAUTHORIZED, "family revoked after reuse");

    // API keys remain usable even after the desktop session is revoked.
    let (status, _, _body) = send(
        &env.app,
        delete_request(
            &format!("/v1/account/api-keys/{key_id}"),
            &[("authorization", &bearer(&new_access))],
        ),
    )
    .await;
    assert_eq!(status, StatusCode::UNAUTHORIZED, "revoked access token can't manage keys");

    // Logout clears the browser session.
    let (status, headers, _) = send(
        &env.app,
        Request::builder()
            .method(Method::POST)
            .uri("/logout")
            .header("cookie", &session.cookie)
            .body(Body::empty())
            .unwrap(),
    )
    .await;
    assert_eq!(status, StatusCode::SEE_OTHER);
    assert!(cookie_pair(&headers, "zyl_session").ends_with("zyl_session="));
}

#[tokio::test]
async fn stripe_checkout_webhook_idempotency_and_refund_flow() {
    let _guard = test_lock().lock().await;
    let Some(env) = setup_env(false).await else {
        eprintln!("ignored: TEST_DATABASE_URL/DATABASE_URL não definido");
        return;
    };
    let session = bootstrap_user(&env, "billing@example.com").await;

    // Packs list.
    let (status, packs) = path_parameter_get(&env.app, "/v1/billing/packs", &session.access_token).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(packs["packs"].as_array().unwrap().len(), 4);
    assert_eq!(packs["currency"], "usd");

    // Checkout session creation.
    let (status, _, body) = send(
        &env.app,
        post_json_request(
            "/v1/billing/checkout-sessions",
            &json!({ "packId": "credits-10" }),
            &[("authorization", &bearer(&session.access_token))],
        ),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{}", String::from_utf8_lossy(&body));
    let checkout: Value = serde_json::from_slice(&body).unwrap();
    assert_eq!(checkout["url"], "https://checkout.stripe.test/cs_test_1");
    let purchase_id = checkout["purchaseId"].as_str().unwrap().to_string();
    let stripe_form = env.mock.stripe_last_checkout.lock().unwrap().clone().expect("stripe checkout form");
    assert_eq!(stripe_form.get("metadata[purchase_id]").map(String::as_str), Some(purchase_id.as_str()));
    assert_eq!(stripe_form.get("line_items[0][price_data][unit_amount]").map(String::as_str), Some("1000"));
    assert_eq!(stripe_form.get("mode").map(String::as_str), Some("payment"));

    // Paid webhook via Checkout completion.
    let paid_event = json!({
        "id": "evt_paid_1",
        "type": "checkout.session.completed",
        "data": { "object": {
            "id": "cs_test_1",
            "payment_status": "paid",
            "payment_intent": "pi_test_1",
            "metadata": { "purchase_id": purchase_id }
        }}
    });
    let send_webhook = |event: &Value, _event_id: &str| {
        let payload = serde_json::to_vec(event).unwrap();
        let signature = zylara_api::billing::stripe::sign_webhook_payload(
            "whsec_test_secret",
            zylara_api::billing::stripe::now_unix(),
            &payload,
        );
        let request = Request::builder()
            .method(Method::POST)
            .uri("/webhooks/stripe")
            .header(header::CONTENT_TYPE, "application/json")
            .header("stripe-signature", signature)
            .body(Body::from(payload))
            .unwrap();
        let app = env.app.clone();
        async move {
            let (status, _, body) = send(&app, request).await;
            (status, serde_json::from_slice::<Value>(&body).unwrap_or(Value::Null))
        }
    };
    let (status, body) = send_webhook(&paid_event, "evt_paid_1").await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert_eq!(body["outcome"], "credited");

    let (_, overview) = path_parameter_get(&env.app, "/v1/account/overview", &session.access_token).await;
    assert_eq!(overview["credits"]["balanceMicros"], 10_000_000);

    // Same event again (Stripe retry) is deduped.
    let (status, body) = send_webhook(&paid_event, "evt_paid_1").await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["duplicate"], true);
    let (_, overview) = path_parameter_get(&env.app, "/v1/account/overview", &session.access_token).await;
    assert_eq!(overview["credits"]["balanceMicros"], 10_000_000);

    // A different event id with the same paid session is idempotent by purchase.
    let mut paid_event_retry = paid_event.clone();
    paid_event_retry["id"] = json!("evt_paid_retry");
    let (status, body) = send_webhook(&paid_event_retry, "evt_paid_retry").await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert_eq!(body["outcome"], "already_credited");
    let (_, overview) = path_parameter_get(&env.app, "/v1/account/overview", &session.access_token).await;
    assert_eq!(overview["credits"]["balanceMicros"], 10_000_000);

    // Partial refund reverses credits proportionally.
    let refund_event = json!({
        "id": "evt_refund_1",
        "type": "charge.refunded",
        "data": { "object": {
            "id": "ch_test_1",
            "payment_intent": "pi_test_1",
            "amount_refunded": 500,
            "refunded": false
        }}
    });
    let (status, body) = send_webhook(&refund_event, "evt_refund_1").await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert_eq!(body["outcome"], "refunded");
    let (_, overview) = path_parameter_get(&env.app, "/v1/account/overview", &session.access_token).await;
    assert_eq!(overview["credits"]["balanceMicros"], 5_000_000);

    // Duplicate refund with a new event id is not applied twice.
    let mut refund_retry = refund_event.clone();
    refund_retry["id"] = json!("evt_refund_retry");
    let (status, body) = send_webhook(&refund_retry, "evt_refund_retry").await;
    assert_eq!(status, StatusCode::OK, "{body}");
    let (_, overview) = path_parameter_get(&env.app, "/v1/account/overview", &session.access_token).await;
    assert_eq!(overview["credits"]["balanceMicros"], 5_000_000);

    // Ledger has purchase + refund entries.
    let (_, ledger) = path_parameter_get(&env.app, "/v1/account/credits/ledger", &session.access_token).await;
    let kinds: Vec<&str> = ledger["items"]
        .as_array()
        .unwrap()
        .iter()
        .map(|item| item["kind"].as_str().unwrap())
        .collect();
    assert_eq!(kinds, vec!["refund", "purchase"]);

    // Invalid signature is rejected.
    let payload = serde_json::to_vec(&paid_event).unwrap();
    let bad = Request::builder()
        .method(Method::POST)
        .uri("/webhooks/stripe")
        .header(header::CONTENT_TYPE, "application/json")
        .header("stripe-signature", "t=1,v1=deadbeef")
        .body(Body::from(payload))
        .unwrap();
    let (status, _, _) = send(&env.app, bad).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
}

async fn create_api_key(env: &TestEnv, access_token: &str) -> String {
    let (status, _, body) = send(
        &env.app,
        post_json_request(
            "/v1/account/api-keys",
            &json!({ "name": "Inference" }),
            &[("authorization", &bearer(access_token))],
        ),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);
    serde_json::from_slice::<Value>(&body).unwrap()["secret"]
        .as_str()
        .unwrap()
        .to_string()
}

#[tokio::test]
async fn catalog_sync_streaming_settlement_quota_and_revocation_flow() {
    let _guard = test_lock().lock().await;
    let Some(env) = setup_env(false).await else {
        eprintln!("ignored: TEST_DATABASE_URL/DATABASE_URL não definido");
        return;
    };

    // Catalog sync: availability from the official models API (mock), prices
    // and capabilities from models.dev (mock) — the same source the app uses.
    let reports = sync_all(&env.pool, &env.state.http, &env.state.config).await;
    assert_eq!(reports.len(), 1);
    assert!(reports[0].ok, "sync failed: {:?}", reports[0].error);
    assert_eq!(reports[0].models_seen, 4);
    assert_eq!(reports[0].prices_seen, 2);
    assert_eq!(
        env.mock.upstream_last_auth.lock().unwrap().as_deref(),
        Some("Bearer sk-upstream-test")
    );
    // A full sync = catalog job + prices job: one run row per kind.
    let kinds: Vec<(String,)> = sqlx::query_as("SELECT kind FROM model_sync_runs ORDER BY kind")
        .fetch_all(&env.pool)
        .await
        .unwrap();
    assert_eq!(kinds, vec![("catalog".to_string(),), ("prices".to_string(),)]);
    let models_dev_url = format!("{}/models.dev.json", env.mock_base);
    let (source_urls,): (Value,) = sqlx::query_as(
        "SELECT source_urls FROM model_sync_runs WHERE kind = 'catalog' LIMIT 1",
    )
    .fetch_one(&env.pool)
    .await
    .unwrap();
    assert!(source_urls
        .as_array()
        .unwrap()
        .iter()
        .any(|url| url.as_str() == Some(models_dev_url.as_str())));
    let gpt_test_source: (String,) =
        sqlx::query_as("SELECT source_url FROM model_prices WHERE public_id = 'gpt-test'")
            .fetch_one(&env.pool)
            .await
            .unwrap();
    assert_eq!(gpt_test_source.0, models_dev_url);
    let inline_source: (String,) =
        sqlx::query_as("SELECT source_url FROM model_prices WHERE public_id = 'gpt-inline-only'")
            .fetch_one(&env.pool)
            .await
            .unwrap();
    assert_eq!(inline_source.0, format!("{}/v1/models", env.mock_base));

    let session = bootstrap_user(&env, "inference@example.com").await;

    // Fund the wallet through Checkout + paid webhook.
    let (status, _, body) = send(
        &env.app,
        post_json_request(
            "/v1/billing/checkout-sessions",
            &json!({ "packId": "credits-10" }),
            &[("authorization", &bearer(&session.access_token))],
        ),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let purchase_id = serde_json::from_slice::<Value>(&body).unwrap()["purchaseId"]
        .as_str()
        .unwrap()
        .to_string();
    let payload = serde_json::to_vec(&json!({
        "id": "evt_infer_fund",
        "type": "checkout.session.completed",
        "data": { "object": {
            "id": "cs_test_1", "payment_status": "paid", "payment_intent": "pi_infer_1",
            "metadata": { "purchase_id": purchase_id }
        }}
    }))
    .unwrap();
    let signature = zylara_api::billing::stripe::sign_webhook_payload(
        "whsec_test_secret",
        zylara_api::billing::stripe::now_unix(),
        &payload,
    );
    let (status, _, _) = send(
        &env.app,
        Request::builder()
            .method(Method::POST)
            .uri("/webhooks/stripe")
            .header(header::CONTENT_TYPE, "application/json")
            .header("stripe-signature", signature)
            .body(Body::from(payload))
            .unwrap(),
    )
    .await;
    assert_eq!(status, StatusCode::OK);

    let api_key = create_api_key(&env, &session.access_token).await;
    let auth = bearer(&api_key);

    // Models require a valid API key.
    let (status, _, _) = send(&env.app, get_request("/v1/models", &[])).await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
    let (status, _, body) = send(&env.app, get_request("/v1/models", &[("authorization", &auth)])).await;
    assert_eq!(status, StatusCode::OK, "{}", String::from_utf8_lossy(&body));
    let models: Value = serde_json::from_slice(&body).unwrap();
    let listed: Vec<&str> = models["data"]
        .as_array()
        .unwrap()
        .iter()
        .map(|model| model["id"].as_str().unwrap())
        .collect();
    // gpt-unpriced has no price anywhere; gpt-voice outputs audio (not chat).
    assert_eq!(listed, vec!["gpt-inline-only", "gpt-test"]);
    let model_by_id = |id: &str| -> &Value {
        models["data"]
            .as_array()
            .unwrap()
            .iter()
            .find(|model| model["id"] == id)
            .unwrap_or_else(|| panic!("modelo {id} ausente em {models}"))
    };
    let gpt_test = model_by_id("gpt-test");
    assert_eq!(gpt_test["upstreamProvider"], "openai");
    assert_eq!(gpt_test["protocols"], json!(["openai-responses"]));
    // models.dev price wins over the inline cost (99/99) from the models API.
    assert_eq!(gpt_test["cost"]["input"], 1.0);
    assert_eq!(gpt_test["cost"]["output"], 10.0);
    assert_eq!(gpt_test["cost"]["cache_read"], 1.0);
    assert_eq!(gpt_test["cost"]["cache_write"], 1.0);
    assert_eq!(gpt_test["cost"]["tiers"][0]["tier"]["size"], 128_000);
    assert_eq!(gpt_test["cost"]["tiers"][0]["input"], 2.0);
    // models.dev fills what the models API omits; explicit upstream metadata
    // (limits) is kept.
    assert_eq!(gpt_test["name"], "GPT Test");
    assert_eq!(gpt_test["contextWindow"], 64_000);
    assert_eq!(gpt_test["maxOutput"], 1_000);
    assert_eq!(gpt_test["reasoning"], true);
    assert_eq!(
        gpt_test["reasoningOptions"],
        json!([{ "type": "effort", "values": ["low", "high"] }])
    );
    assert_eq!(gpt_test["attachment"], true);
    assert_eq!(
        gpt_test["modalities"],
        json!({ "input": ["text", "image"], "output": ["text"] })
    );
    assert_eq!(gpt_test["description"], "Modelo de teste do models.dev");

    let inline_only = model_by_id("gpt-inline-only");
    assert_eq!(inline_only["name"], "GPT Inline Only");
    assert_eq!(inline_only["cost"]["input"], 2.0);
    assert_eq!(inline_only["cost"]["output"], 20.0);
    assert!(inline_only["cost"]["tiers"].is_null());

    // Streaming inference: upstream SSE is passed through and settled by usage.
    let request_body = json!({
        "model": "gpt-test",
        "input": "hello there",
        "stream": true
    });
    let (status, response_headers, streamed) = send(
        &env.app,
        post_json_request("/v1/responses", &request_body, &[("authorization", &auth)]),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{}", String::from_utf8_lossy(&streamed));
    let text = String::from_utf8_lossy(&streamed);
    assert!(text.contains("response.output_text.delta"));
    assert!(text.contains("response.completed"));
    assert!(response_headers.get("x-request-id").is_some());
    assert!(response_headers
        .get(header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .starts_with("text/event-stream"));

    let upstream_body = env.mock.upstream_last_body.lock().unwrap().clone().expect("upstream body");
    assert_eq!(upstream_body["model"], "gpt-test");
    assert!(upstream_body["max_output_tokens"].as_u64().is_some());
    assert_eq!(
        env.mock.upstream_last_auth.lock().unwrap().as_deref(),
        Some("Bearer sk-upstream-test"),
        "server-side upstream key is used, never the client's Zylara key"
    );

    // Wait briefly for the spawned settlement transaction to commit.
    let mut usage_row: Option<(String, i64, i64, i64, i64, i64, bool)> = None;
    for _ in 0..50 {
        usage_row = sqlx::query_as(
            "SELECT status, input_tokens, cache_read_tokens, output_tokens, cost_micro_usd, cost_micro_usd, usage_estimated
               FROM usage_records WHERE user_id = $1 ORDER BY created_at DESC LIMIT 1",
        )
        .bind(session.user_id)
        .fetch_optional(&env.pool)
        .await
        .unwrap();
        if usage_row.is_some() {
            break;
        }
        tokio::time::sleep(std::time::Duration::from_millis(50)).await;
    }
    let (usage_status, input_tokens, cache_read, output_tokens, _cost_twice, cost_micros, estimated) =
        usage_row.expect("usage record");
    assert_eq!(usage_status, "completed");
    assert_eq!(input_tokens, 80);
    assert_eq!(cache_read, 20);
    assert_eq!(output_tokens, 10);
    assert_eq!(cost_micros, 200); // 80*1 + 20*1 + 10*10 micro-USD
    assert!(!estimated);

    let (_, overview) = path_parameter_get(&env.app, "/v1/account/overview", &session.access_token).await;
    assert_eq!(overview["credits"]["balanceMicros"], 10_000_000 - 200);
    assert_eq!(overview["credits"]["heldMicros"], 0);

    // Usage filters and summary.
    let (status, _, body) = send(
        &env.app,
        get_request(
            "/v1/account/usage?model=gpt-test&provider=openai&status=completed",
            &[("authorization", &bearer(&session.access_token))],
        ),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let usage: Value = serde_json::from_slice(&body).unwrap();
    assert_eq!(usage["items"].as_array().unwrap().len(), 1);
    assert_eq!(usage["items"][0]["costMicros"], 200);
    assert_eq!(usage["items"][0]["upstreamProvider"], "openai");

    let (status, summary) = path_parameter_get(
        &env.app,
        "/v1/account/usage/summary?groupBy=model",
        &session.access_token,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(summary["totals"]["requests"], 1);
    assert_eq!(summary["totals"]["costMicros"], 200);
    assert_eq!(summary["groups"][0]["key"], "gpt-test");
    assert_eq!(summary["groups"][0]["costMicros"], 200);

    // Monthly quota blocks with a distinct 402 code.
    let (status, _, _) = send(
        &env.app,
        patch_json_request(
            "/v1/account/quota",
            &json!({ "monthlyLimitMicros": 1, "lowBalanceThresholdMicros": null }),
            &[("authorization", &bearer(&session.access_token))],
        ),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let (status, _, body) = send(
        &env.app,
        post_json_request("/v1/responses", &request_body, &[("authorization", &auth)]),
    )
    .await;
    assert_eq!(status, StatusCode::PAYMENT_REQUIRED, "{}", String::from_utf8_lossy(&body));
    let error: Value = serde_json::from_slice(&body).unwrap();
    assert_eq!(error["error"]["code"], "quota_exceeded");

    // Insufficient credits after removing quota and draining the wallet.
    let (status, _, _) = send(
        &env.app,
        patch_json_request(
            "/v1/account/quota",
            &json!({ "monthlyLimitMicros": null, "lowBalanceThresholdMicros": null }),
            &[("authorization", &bearer(&session.access_token))],
        ),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    sqlx::query("UPDATE wallets SET balance_micro_usd = 0 WHERE user_id = $1")
        .bind(session.user_id)
        .execute(&env.pool)
        .await
        .unwrap();
    let (status, _, body) = send(
        &env.app,
        post_json_request("/v1/responses", &request_body, &[("authorization", &auth)]),
    )
    .await;
    assert_eq!(status, StatusCode::PAYMENT_REQUIRED);
    let error: Value = serde_json::from_slice(&body).unwrap();
    assert_eq!(error["error"]["code"], "insufficient_credits");
    assert!(error["error"]["details"]["requiredMicros"].as_i64().unwrap() > 0);

    // Look up the key id to revoke it; revoked keys stop working.
    let key_rows: Vec<(Uuid,)> = sqlx::query_as("SELECT id FROM api_keys WHERE user_id = $1")
        .bind(session.user_id)
        .fetch_all(&env.pool)
        .await
        .unwrap();
    let key_id = key_rows[0].0;
    let (status, _, _) = send(
        &env.app,
        delete_request(
            &format!("/v1/account/api-keys/{key_id}"),
            &[("authorization", &bearer(&session.access_token))],
        ),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let (status, _, _) = send(&env.app, get_request("/v1/models", &[("authorization", &auth)])).await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
}

#[tokio::test]
async fn daily_catalog_and_price_jobs_update_separately() {
    let _guard = test_lock().lock().await;
    let Some(env) = setup_env(false).await else {
        eprintln!("ignored: TEST_DATABASE_URL/DATABASE_URL não definido");
        return;
    };

    // 19:00 job (models): writes upstream_models only, never model_prices.
    let reports = sync_catalog(&env.pool, &env.state.http, &env.state.config).await;
    assert_eq!(reports.len(), 1);
    assert!(reports[0].ok, "catalog failed: {:?}", reports[0].error);
    // gpt-test, gpt-inline-only and gpt-unpriced (gpt-voice is audio output).
    assert_eq!(reports[0].models_upserted, 3);
    assert_eq!(reports[0].prices_seen, 0);
    let enabled: (i64,) =
        sqlx::query_as("SELECT COUNT(*)::BIGINT FROM upstream_models WHERE enabled")
            .fetch_one(&env.pool)
            .await
            .unwrap();
    assert_eq!(enabled.0, 3);
    let price_rows: (i64,) = sqlx::query_as("SELECT COUNT(*)::BIGINT FROM model_prices")
        .fetch_one(&env.pool)
        .await
        .unwrap();
    assert_eq!(price_rows.0, 0, "o job de catálogo não grava preços");

    // 20:00 job (prices): models.dev for gpt-test, inline raw fallback for
    // gpt-inline-only; gpt-unpriced stays without a price.
    let reports = sync_prices(&env.pool, &env.state.http, &env.state.config).await;
    assert_eq!(reports.len(), 1);
    assert!(reports[0].ok, "prices failed: {:?}", reports[0].error);
    assert_eq!(reports[0].models_seen, 3);
    assert_eq!(reports[0].prices_seen, 2);
    let models_dev_url = format!("{}/models.dev.json", env.mock_base);
    let models_url = format!("{}/v1/models", env.mock_base);
    let rows: Vec<(String, Value, Option<String>)> =
        sqlx::query_as("SELECT public_id, cost, source_url FROM model_prices ORDER BY public_id")
            .fetch_all(&env.pool)
            .await
            .unwrap();
    let ids: Vec<&str> = rows.iter().map(|row| row.0.as_str()).collect();
    assert_eq!(ids, vec!["gpt-inline-only", "gpt-test"]);
    assert_eq!(rows[1].1["input"], 1.0);
    assert_eq!(rows[1].1["output"], 10.0);
    assert_eq!(rows[1].1["tiers"][0]["tier"]["size"], 128_000);
    assert_eq!(rows[1].2.as_deref(), Some(models_dev_url.as_str()));
    assert_eq!(rows[0].1["input"], 2.0);
    assert_eq!(rows[0].1["output"], 20.0);
    assert_eq!(rows[0].2.as_deref(), Some(models_url.as_str()));

    // Next daily price job picks up the new models.dev prices.
    *env.mock.models_dev_price.lock().unwrap() = (2.5, 25.0);
    let reports = sync_prices(&env.pool, &env.state.http, &env.state.config).await;
    assert_eq!(reports.len(), 1);
    assert!(reports[0].ok, "prices failed: {:?}", reports[0].error);
    let (cost, source): (Value, Option<String>) =
        sqlx::query_as("SELECT cost, source_url FROM model_prices WHERE public_id = 'gpt-test'")
            .fetch_one(&env.pool)
            .await
            .unwrap();
    assert_eq!(cost["input"], 2.5);
    assert_eq!(cost["output"], 25.0);
    assert_eq!(cost["tiers"][0]["input"], 5.0);
    assert_eq!(source.as_deref(), Some(models_dev_url.as_str()));

    // models.dev down: price job records an error and preserves the prices.
    let mut broken = (*env.state.config).clone();
    broken.models_dev_url = format!("{}/missing-models-dev.json", env.mock_base);
    let reports = sync_prices(&env.pool, &env.state.http, &broken).await;
    assert_eq!(reports.len(), 1);
    assert!(!reports[0].ok);
    let (cost,): (Value,) =
        sqlx::query_as("SELECT cost FROM model_prices WHERE public_id = 'gpt-test'")
            .fetch_one(&env.pool)
            .await
            .unwrap();
    assert_eq!(cost["input"], 2.5);
    let (failed_prices,): (i64,) = sqlx::query_as(
        "SELECT COUNT(*)::BIGINT FROM model_sync_runs WHERE kind = 'prices' AND status = 'error'",
    )
    .fetch_one(&env.pool)
    .await
    .unwrap();
    assert_eq!(failed_prices, 1);

    // Models API down: catalog job records an error and keeps the snapshot.
    let mut broken = (*env.state.config).clone();
    broken.upstreams[0].models_url = format!("{}/missing-models.json", env.mock_base);
    let reports = sync_catalog(&env.pool, &env.state.http, &broken).await;
    assert_eq!(reports.len(), 1);
    assert!(!reports[0].ok);
    let (enabled,): (i64,) =
        sqlx::query_as("SELECT COUNT(*)::BIGINT FROM upstream_models WHERE enabled")
            .fetch_one(&env.pool)
            .await
            .unwrap();
    assert_eq!(enabled, 3, "catalog falho deve manter o snapshot anterior");
}

#[tokio::test]
async fn google_oidc_login_and_unverified_account_collision() {
    let _guard = test_lock().lock().await;
    let Some(env) = setup_env(true).await else {
        eprintln!("ignored: TEST_DATABASE_URL/DATABASE_URL não definido");
        return;
    };

    let return_to = "/oauth/authorize?client_id=zylara-desktop&redirect_uri=http%3A%2F%2F127.0.0.1%3A5555%2Fauth%2Fcallback&response_type=code&scope=account%3Aread&state=s&code_challenge=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa&code_challenge_method=S256";
    let start_uri = format!("/auth/google/start?return_to={}", url::form_urlencoded::byte_serialize(return_to.as_bytes()).collect::<String>());
    let (status, headers, _) = send(&env.app, get_request(&start_uri, &[])).await;
    assert_eq!(status, StatusCode::SEE_OTHER);
    let location = headers
        .get(header::LOCATION)
        .and_then(|v| v.to_str().ok())
        .unwrap();
    assert!(location.starts_with("https://accounts.google.com/o/oauth2/v2/auth"));
    let state = query_param(location, "state").expect("state");
    let nonce = query_param(location, "nonce").expect("nonce");
    let oidc_cookie = cookie_pair(&headers, "zyl_oidc");
    assert_eq!(query_param(location, "code_challenge_method").as_deref(), Some("S256"));
    *env.mock.google_nonce.lock().unwrap() = Some(nonce);

    let (status, headers, body) = send(
        &env.app,
        get_request(
            &format!("/auth/google/callback?code=google-code&state={state}"),
            &[("cookie", &oidc_cookie)],
        ),
    )
    .await;
    assert_eq!(status, StatusCode::SEE_OTHER, "{}", String::from_utf8_lossy(&body));
    let location = headers.get(header::LOCATION).and_then(|v| v.to_str().ok()).unwrap();
    assert!(location.starts_with("/oauth/authorize?"));
    let cookie = cookie_pair(&headers, "zyl_session");

    // Session cookie is valid and lands on the consent page with the Google e-mail.
    let (status, _, html) = send(&env.app, get_request(location, &[("cookie", &cookie)])).await;
    assert_eq!(status, StatusCode::OK);
    let html = String::from_utf8_lossy(&html);
    assert!(html.contains("guser@example.com"));
    let user: (Option<String>, Option<String>, Option<chrono::DateTime<Utc>>) =
        sqlx::query_as("SELECT email_enc, email_hash, email_verified_at FROM users LIMIT 1")
            .fetch_one(&env.pool)
            .await
            .unwrap();
    let email_enc = user.0.expect("encrypted email");
    assert!(!email_enc.contains("guser@example.com"), "email must not be plaintext");
    assert_eq!(
        user.1.as_deref(),
        Some(env.state.config.crypto.email_hash("guser@example.com").as_str())
    );
    assert!(user.2.is_some(), "Google-verified e-mail is marked verified");
    let identity_count: (i64,) = sqlx::query_as("SELECT COUNT(*)::BIGINT FROM user_identities WHERE provider = 'google'")
        .fetch_one(&env.pool)
        .await
        .unwrap();
    assert_eq!(identity_count.0, 1);

    // A second Google login reuses the same user instead of duplicating it.
    let (status, headers, _) = send(&env.app, get_request(&start_uri, &[])).await;
    assert_eq!(status, StatusCode::SEE_OTHER);
    let oidc_cookie = cookie_pair(&headers, "zyl_oidc");
    let location = headers.get(header::LOCATION).and_then(|v| v.to_str().ok()).unwrap();
    let state = query_param(location, "state").unwrap();
    *env.mock.google_nonce.lock().unwrap() = query_param(location, "nonce");
    let (status, _, _) = send(
        &env.app,
        get_request(
            &format!("/auth/google/callback?code=google-code-2&state={state}"),
            &[("cookie", &oidc_cookie)],
        ),
    )
    .await;
    assert_eq!(status, StatusCode::SEE_OTHER);
    let users: (i64,) = sqlx::query_as("SELECT COUNT(*)::BIGINT FROM users")
        .fetch_one(&env.pool)
        .await
        .unwrap();
    assert_eq!(users.0, 1);

    // Collision with an existing local unverified account is blocked.
    reset_database(&env.pool).await;
    let local_id = Uuid::new_v4();
    let local_email = "guser2@example.com";
    let local_email_hash = env.state.config.crypto.email_hash(local_email);
    let local_email_enc = env
        .state
        .config
        .crypto
        .encrypt_user_email(local_id, local_email)
        .unwrap();
    let local_name_enc = env
        .state
        .config
        .crypto
        .encrypt_user_name(local_id, "Local")
        .unwrap();
    sqlx::query(
        "INSERT INTO users (id, email_enc, email_hash, name_enc, password_hash)
         VALUES ($1, $2, $3, $4, 'x')",
    )
    .bind(local_id)
    .bind(&local_email_enc)
    .bind(&local_email_hash)
    .bind(&local_name_enc)
    .execute(&env.pool)
    .await
    .unwrap();
    *env.mock.google_email.lock().unwrap() = local_email.into();
    let (status, headers, _) = send(&env.app, get_request(&start_uri, &[])).await;
    assert_eq!(status, StatusCode::SEE_OTHER);
    let oidc_cookie = cookie_pair(&headers, "zyl_oidc");
    let location = headers.get(header::LOCATION).and_then(|v| v.to_str().ok()).unwrap();
    let state = query_param(location, "state").unwrap();
    *env.mock.google_nonce.lock().unwrap() = query_param(location, "nonce");
    let (status, _, body) = send(
        &env.app,
        get_request(
            &format!("/auth/google/callback?code=google-code-3&state={state}"),
            &[("cookie", &oidc_cookie)],
        ),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    let text = String::from_utf8_lossy(&body);
    assert!(text.contains("não verificada"), "{text}");
    let identities: (i64,) = sqlx::query_as("SELECT COUNT(*)::BIGINT FROM user_identities")
        .fetch_one(&env.pool)
        .await
        .unwrap();
    assert_eq!(identities.0, 0, "unverified local account must not be linked");
}

#[tokio::test]
async fn oauth_revoke_accepts_standard_token_parameter() {
    let _guard = test_lock().lock().await;
    let Some(env) = setup_env(false).await else {
        eprintln!("ignored: TEST_DATABASE_URL/DATABASE_URL não definido");
        return;
    };
    let session = bootstrap_user(&env, "revoke@example.com").await;

    let (status, _, body) = send(
        &env.app,
        post_form_request(
            "/oauth/revoke",
            &[("token", &session.refresh_token)],
            &[],
        ),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{}", String::from_utf8_lossy(&body));
    assert_eq!(serde_json::from_slice::<Value>(&body).unwrap()["revoked"], true);

    let (status, _, _) = send(
        &env.app,
        get_request(
            "/v1/account/me",
            &[("authorization", &bearer(&session.access_token))],
        ),
    )
    .await;
    assert_eq!(status, StatusCode::UNAUTHORIZED, "access token family revoked");

    let (status, _, body) = send(
        &env.app,
        post_form_request(
            "/oauth/token",
            &[
                ("grant_type", "refresh_token"),
                ("refresh_token", &session.refresh_token),
                ("client_id", "zylara-desktop"),
            ],
            &[],
        ),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    assert_eq!(serde_json::from_slice::<Value>(&body).unwrap()["error"], "invalid_grant");
}

#[tokio::test]
async fn login_and_signup_reject_missing_csrf_and_cross_site_origin() {
    let _guard = test_lock().lock().await;
    let Some(env) = setup_env(false).await else {
        eprintln!("ignored: TEST_DATABASE_URL/DATABASE_URL não definido");
        return;
    };
    let (cookie, csrf) = fetch_csrf(&env, "/login").await;

    // Missing CSRF token.
    let (status, _, _) = send(
        &env.app,
        post_form_request(
            "/login",
            &[("email", "a@example.com"), ("password", "password123")],
            &[("cookie", &cookie)],
        ),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);

    // Valid token from a cross-site origin.
    let (status, _, _) = send(
        &env.app,
        post_form_request(
            "/login",
            &[
                ("email", "a@example.com"),
                ("password", "password123"),
                ("csrf", &csrf),
            ],
            &[("cookie", &cookie), ("origin", "https://evil.example")],
        ),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);

    let (status, _, _) = send(
        &env.app,
        post_form_request(
            "/signup",
            &[
                ("name", "Attacker"),
                ("email", "victim@example.com"),
                ("password", "password123"),
            ],
            &[],
        ),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
}

#[tokio::test]
async fn google_callback_requires_the_browser_binding_cookie() {
    let _guard = test_lock().lock().await;
    let Some(env) = setup_env(true).await else {
        eprintln!("ignored: TEST_DATABASE_URL/DATABASE_URL não definido");
        return;
    };
    let (status, headers, _) = send(
        &env.app,
        get_request("/auth/google/start", &[]),
    )
    .await;
    assert_eq!(status, StatusCode::SEE_OTHER);
    let location = headers.get(header::LOCATION).and_then(|v| v.to_str().ok()).unwrap();
    let state = query_param(location, "state").unwrap();
    *env.mock.google_nonce.lock().unwrap() = query_param(location, "nonce");
    let oidc_cookie = cookie_pair(&headers, "zyl_oidc");

    // Without the binding cookie the callback must not create a session.
    let (status, _, body) = send(
        &env.app,
        get_request(
            &format!("/auth/google/callback?code=google-code&state={state}"),
            &[],
        ),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST, "{}", String::from_utf8_lossy(&body));
    let sessions: (i64,) = sqlx::query_as("SELECT COUNT(*)::BIGINT FROM browser_sessions")
        .fetch_one(&env.pool)
        .await
        .unwrap();
    assert_eq!(sessions.0, 0);

    // The failed attempt did not consume the state; the binding cookie succeeds.
    let (status, headers, body) = send(
        &env.app,
        get_request(
            &format!("/auth/google/callback?code=google-code&state={state}"),
            &[("cookie", &oidc_cookie)],
        ),
    )
    .await;
    assert_eq!(status, StatusCode::SEE_OTHER, "{}", String::from_utf8_lossy(&body));
    cookie_pair(&headers, "zyl_session");
}

#[tokio::test]
async fn password_reset_revokes_api_keys_oauth_tokens_and_old_reset_links() {
    let _guard = test_lock().lock().await;
    let Some(env) = setup_env(false).await else {
        eprintln!("ignored: TEST_DATABASE_URL/DATABASE_URL não definido");
        return;
    };
    let email = "reset@example.com";
    let session = bootstrap_user(&env, email).await;
    let api_key = create_api_key(&env, &session.access_token).await;

    let (forgot_cookie, forgot_csrf) = fetch_csrf(&env, "/forgot-password").await;
    let request_forgot = |csrf: String, cookie: String| {
        post_form_request(
            "/forgot-password",
            &[("email", email), ("csrf", &csrf)],
            &[("cookie", &cookie)],
        )
    };
    let (status, _, _) = send(
        &env.app,
        request_forgot(forgot_csrf.clone(), forgot_cookie.clone()),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let old_token = token_from_mail(&env.mailer.last_to(email).expect("reset mail 1").body);

    // Second request invalidates the first link and issues a new one.
    let (status, _, _) = send(
        &env.app,
        request_forgot(forgot_csrf.clone(), forgot_cookie.clone()),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let token = token_from_mail(&env.mailer.last_to(email).expect("reset mail 2").body);
    assert_ne!(old_token, token);

    let (status, headers, body) = send(
        &env.app,
        get_request(&format!("/reset-password?token={token}"), &[]),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let reset_cookie = cookie_pair(&headers, "zyl_csrf");
    let html = String::from_utf8_lossy(&body);
    let reset_csrf = between(&html, "name=\"csrf\" value=\"", "\"")
        .expect("reset csrf")
        .to_string();
    let (status, _, body) = send(
        &env.app,
        post_form_request(
            "/reset-password",
            &[
                ("token", &token),
                ("password", "new-password-123"),
                ("confirm", "new-password-123"),
                ("csrf", &reset_csrf),
            ],
            &[("cookie", &reset_cookie)],
        ),
    )
    .await;
    assert_eq!(status, StatusCode::SEE_OTHER, "{}", String::from_utf8_lossy(&body));

    // Old browser/OAuth credentials are dead.
    let (status, _, _) = send(
        &env.app,
        get_request(
            "/v1/account/me",
            &[("authorization", &bearer(&session.access_token))],
        ),
    )
    .await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
    let (status, _, _) = send(
        &env.app,
        post_form_request(
            "/oauth/token",
            &[
                ("grant_type", "refresh_token"),
                ("refresh_token", &session.refresh_token),
                ("client_id", "zylara-desktop"),
            ],
            &[],
        ),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);

    // Inference API keys are revoked by the password reset.
    let (status, _, _) = send(
        &env.app,
        get_request(
            "/v1/models",
            &[("authorization", &bearer(&api_key))],
        ),
    )
    .await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);

    // The older reset link was invalidated by the newer request.
    let (status, headers, body) = send(
        &env.app,
        get_request(&format!("/reset-password?token={old_token}"), &[]),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let old_cookie = cookie_pair(&headers, "zyl_csrf");
    let old_html = String::from_utf8_lossy(&body);
    let old_csrf = between(&old_html, "name=\"csrf\" value=\"", "\"")
        .expect("old reset csrf")
        .to_string();
    let (status, _, _) = send(
        &env.app,
        post_form_request(
            "/reset-password",
            &[
                ("token", &old_token),
                ("password", "another-password-123"),
                ("confirm", "another-password-123"),
                ("csrf", &old_csrf),
            ],
            &[("cookie", &old_cookie)],
        ),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);

    // The new password works.
    let (login_cookie, login_csrf) = fetch_csrf(&env, "/login").await;
    let (status, _, _) = send(
        &env.app,
        post_form_request(
            "/login",
            &[
                ("email", email),
                ("password", "new-password-123"),
                ("csrf", &login_csrf),
            ],
            &[("cookie", &login_cookie)],
        ),
    )
    .await;
    assert_eq!(status, StatusCode::SEE_OTHER);
}

#[tokio::test]
async fn webhook_reprocesses_an_event_left_unprocessed_after_a_crash() {
    let _guard = test_lock().lock().await;
    let Some(env) = setup_env(false).await else {
        eprintln!("ignored: TEST_DATABASE_URL/DATABASE_URL não definido");
        return;
    };
    let session = bootstrap_user(&env, "recovery@example.com").await;
    let (status, _, body) = send(
        &env.app,
        post_json_request(
            "/v1/billing/checkout-sessions",
            &json!({ "packId": "credits-10" }),
            &[("authorization", &bearer(&session.access_token))],
        ),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{}", String::from_utf8_lossy(&body));
    let checkout: Value = serde_json::from_slice(&body).unwrap();
    let purchase_id = checkout["purchaseId"].as_str().unwrap().to_string();

    // Simulate a process crash after claiming the event but before processing.
    sqlx::query(
        "INSERT INTO stripe_events (event_id, event_type, status, attempts)
         VALUES ('evt_recovered_1', 'checkout.session.completed', 'received', 0)",
    )
    .execute(&env.pool)
    .await
    .unwrap();

    let event = json!({
        "id": "evt_recovered_1",
        "type": "checkout.session.completed",
        "data": { "object": {
            "id": "cs_test_1",
            "payment_status": "paid",
            "payment_intent": "pi_recovered_1",
            "metadata": { "purchase_id": purchase_id }
        }}
    });
    let payload = serde_json::to_vec(&event).unwrap();
    let signature = zylara_api::billing::stripe::sign_webhook_payload(
        "whsec_test_secret",
        zylara_api::billing::stripe::now_unix(),
        &payload,
    );
    let request = Request::builder()
        .method(Method::POST)
        .uri("/webhooks/stripe")
        .header(header::CONTENT_TYPE, "application/json")
        .header("stripe-signature", signature)
        .body(Body::from(payload))
        .unwrap();
    let (status, _, body) = send(&env.app, request).await;
    assert_eq!(status, StatusCode::OK, "{}", String::from_utf8_lossy(&body));
    assert_eq!(serde_json::from_slice::<Value>(&body).unwrap()["outcome"], "credited");

    let (_, overview) = path_parameter_get(
        &env.app,
        "/v1/account/overview",
        &session.access_token,
    )
    .await;
    assert_eq!(overview["credits"]["balanceMicros"], 10_000_000);
    let (status_value,): (String,) =
        sqlx::query_as("SELECT status FROM stripe_events WHERE event_id = 'evt_recovered_1'")
            .fetch_one(&env.pool)
            .await
            .unwrap();
    assert_eq!(status_value, "processed");
}

#[tokio::test]
async fn security_headers_and_static_stylesheet_are_present() {
    let _guard = test_lock().lock().await;
    let Some(env) = setup_env(false).await else {
        eprintln!("ignored: TEST_DATABASE_URL/DATABASE_URL não definido");
        return;
    };
    let (status, headers, body) = send(&env.app, get_request("/login", &[])).await;
    assert_eq!(status, StatusCode::OK);
    let csp = headers
        .get("content-security-policy")
        .and_then(|v| v.to_str().ok())
        .unwrap_or_default();
    assert!(csp.contains("default-src 'none'"), "{csp}");
    assert_eq!(
        headers.get("x-content-type-options").and_then(|v| v.to_str().ok()),
        Some("nosniff")
    );
    assert_eq!(
        headers.get("x-frame-options").and_then(|v| v.to_str().ok()),
        Some("DENY")
    );
    assert_eq!(
        headers.get("referrer-policy").and_then(|v| v.to_str().ok()),
        Some("no-referrer")
    );
    assert!(headers
        .get("cache-control")
        .and_then(|v| v.to_str().ok())
        .unwrap_or_default()
        .contains("no-store"));
    let html = String::from_utf8_lossy(&body);
    assert!(html.contains("/assets/web.css"));
    assert!(!html.contains("<style"));

    let (status, headers, body) =
        send(&env.app, get_request("/assets/web.css", &[])).await;
    assert_eq!(status, StatusCode::OK);
    assert!(headers
        .get("content-type")
        .and_then(|v| v.to_str().ok())
        .unwrap_or_default()
        .starts_with("text/css"));
    assert!(!body.is_empty());
}

#[tokio::test]
async fn query_string_api_key_is_not_accepted_for_google_routes() {
    let _guard = test_lock().lock().await;
    let Some(env) = setup_env(false).await else {
        eprintln!("ignored: TEST_DATABASE_URL/DATABASE_URL não definido");
        return;
    };
    let session = bootstrap_user(&env, "querykey@example.com").await;
    let api_key = create_api_key(&env, &session.access_token).await;
    let request = Request::builder()
        .method(Method::POST)
        .uri(format!("/v1beta/models/gemini-x:generateContent?key={api_key}"))
        .header(header::CONTENT_TYPE, "application/json")
        .body(Body::from("{}"))
        .unwrap();
    let (status, _, body) = send(&env.app, request).await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
    let value: Value = serde_json::from_slice(&body).unwrap();
    assert_eq!(value["error"]["status"], "invalid_api_key");
}

fn signed_webhook_request(event: &Value) -> Request<Body> {
    let payload = serde_json::to_vec(event).unwrap();
    let signature = zylara_api::billing::stripe::sign_webhook_payload(
        "whsec_test_secret",
        zylara_api::billing::stripe::now_unix(),
        &payload,
    );
    Request::builder()
        .method(Method::POST)
        .uri("/webhooks/stripe")
        .header(header::CONTENT_TYPE, "application/json")
        .header("stripe-signature", signature)
        .body(Body::from(payload))
        .unwrap()
}

#[tokio::test]
async fn concurrent_refund_events_do_not_over_reverse_credits() {
    let _guard = test_lock().lock().await;
    let Some(env) = setup_env(false).await else {
        eprintln!("ignored: TEST_DATABASE_URL/DATABASE_URL não definido");
        return;
    };
    let session = bootstrap_user(&env, "refund-race@example.com").await;
    let (status, _, body) = send(
        &env.app,
        post_json_request(
            "/v1/billing/checkout-sessions",
            &json!({ "packId": "credits-10" }),
            &[("authorization", &bearer(&session.access_token))],
        ),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{}", String::from_utf8_lossy(&body));
    let checkout: Value = serde_json::from_slice(&body).unwrap();
    let purchase_id = checkout["purchaseId"].as_str().unwrap().to_string();
    let paid = json!({
        "id": "evt_paid_race",
        "type": "checkout.session.completed",
        "data": { "object": {
            "id": "cs_test_1",
            "payment_status": "paid",
            "payment_intent": "pi_race_1",
            "metadata": { "purchase_id": purchase_id }
        }}
    });
    let (status, _, body) = send(&env.app, signed_webhook_request(&paid)).await;
    assert_eq!(status, StatusCode::OK, "{}", String::from_utf8_lossy(&body));

    let refund_a = json!({
        "id": "evt_refund_race_a",
        "type": "charge.refunded",
        "data": { "object": {
            "id": "ch_race_1",
            "payment_intent": "pi_race_1",
            "amount_refunded": 400
        }}
    });
    let refund_b = json!({
        "id": "evt_refund_race_b",
        "type": "charge.refunded",
        "data": { "object": {
            "id": "ch_race_1",
            "payment_intent": "pi_race_1",
            "amount_refunded": 500
        }}
    });
    let (a, b) = tokio::join!(
        send(&env.app, signed_webhook_request(&refund_a)),
        send(&env.app, signed_webhook_request(&refund_b))
    );
    assert_eq!(a.0, StatusCode::OK, "{}", String::from_utf8_lossy(&a.2));
    assert_eq!(b.0, StatusCode::OK, "{}", String::from_utf8_lossy(&b.2));

    let (_, overview) = path_parameter_get(
        &env.app,
        "/v1/account/overview",
        &session.access_token,
    )
    .await;
    assert_eq!(
        overview["credits"]["balanceMicros"], 5_000_000,
        "total reversal must equal the 50% cumulative refund, not double-count"
    );
}

#[tokio::test]
async fn healthz_reports_complete_safe_health_and_request_id() {
    let _guard = test_lock().lock().await;
    let Some(env) = setup_env(false).await else {
        eprintln!("ignored: TEST_DATABASE_URL/DATABASE_URL não definido");
        return;
    };

    // Fresh database without a synced catalog: DB/migrations are ok, the API serves,
    // and health is explicit about the catalog not being ready yet.
    let (status, headers, body) = send(
        &env.app,
        get_request("/healthz", &[("user-agent", "zylara-test/1.0")]),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{}", String::from_utf8_lossy(&body));
    let content_type = headers
        .get(header::CONTENT_TYPE)
        .and_then(|value| value.to_str().ok())
        .unwrap_or_default();
    assert!(content_type.starts_with("application/json"), "{content_type}");
    let request_id = headers
        .get("x-request-id")
        .and_then(|value| value.to_str().ok())
        .expect("x-request-id no healthz");
    assert!(Uuid::parse_str(request_id).is_ok(), "request id inválido: {request_id}");
    assert!(headers
        .get(header::CACHE_CONTROL)
        .and_then(|value| value.to_str().ok())
        .unwrap_or_default()
        .contains("no-store"));
    assert_eq!(
        headers.get("x-content-type-options").and_then(|value| value.to_str().ok()),
        Some("nosniff")
    );

    let value: Value = serde_json::from_slice(&body).expect("json");
    assert_eq!(value["status"], "degraded");
    assert_eq!(value["db"], "ok");
    assert_eq!(value["service"], "zylara-api");
    assert_eq!(value["version"], env!("CARGO_PKG_VERSION"));
    assert!(value["uptimeSeconds"].is_u64());
    assert_eq!(value["checks"]["database"]["status"], "ok");
    assert_eq!(value["checks"]["database"]["pool"]["max"], 10);
    assert_eq!(value["checks"]["migrations"]["status"], "ok");
    assert_eq!(value["checks"]["catalog"]["status"], "not_ready");
    assert_eq!(value["checks"]["catalog"]["modelsEnabled"], 0);
    assert_eq!(value["checks"]["catalog"]["modelsPriced"], 0);
    assert_eq!(value["checks"]["sync"]["status"], "never");
    assert_eq!(value["checks"]["cleanup"]["status"], "pending");
    assert_eq!(value["checks"]["inference"]["status"], "ok");
    assert_eq!(value["checks"]["inference"]["concurrencyLimit"], 64);

    let text = String::from_utf8_lossy(&body).to_ascii_lowercase();
    for forbidden in ["database_url", "postgres://", "password", "secret", "error", "stripe"] {
        assert!(!text.contains(forbidden), "health expôs `{forbidden}`: {text}");
    }

    // After the sync, a fresh state (new cache) reports full health.
    let reports = sync_all(&env.pool, &env.state.http, &env.state.config).await;
    assert!(reports.iter().all(|report| report.ok), "{reports:?}");
    let fresh_state = AppState::with_http(
        env.pool.clone(),
        (*env.state.config).clone(),
        env.mailer.clone(),
        env.state.http.clone(),
    );
    let fresh_app = zylara_api::build_router(fresh_state);
    let (status, _, body) = send(&fresh_app, get_request("/healthz", &[])).await;
    assert_eq!(status, StatusCode::OK, "{}", String::from_utf8_lossy(&body));
    let value: Value = serde_json::from_slice(&body).expect("json");
    assert_eq!(value["status"], "ok", "{value}");
    assert_eq!(value["checks"]["catalog"]["status"], "ok");
    assert!(value["checks"]["catalog"]["modelsPriced"].as_i64().unwrap() > 0);
    assert_eq!(value["checks"]["sync"]["status"], "ok");
    assert_eq!(value["checks"]["sync"]["catalog"]["status"], "ok");
    assert_eq!(value["checks"]["sync"]["prices"]["status"], "ok");
}

#[tokio::test]
async fn healthz_returns_503_without_leaking_database_details() {
    let _guard = test_lock().lock().await;
    let Some(env) = setup_env(false).await else {
        eprintln!("ignored: TEST_DATABASE_URL/DATABASE_URL não definido");
        return;
    };
    env.pool.close().await;
    let (status, headers, body) = send(&env.app, get_request("/healthz", &[])).await;
    assert_eq!(status, StatusCode::SERVICE_UNAVAILABLE);
    assert!(headers.get("x-request-id").is_some());
    let value: Value = serde_json::from_slice(&body).expect("json");
    assert_eq!(value["status"], "degraded");
    assert_eq!(value["db"], "unavailable");
    assert_eq!(value["checks"]["database"]["status"], "unavailable");
    let text = String::from_utf8_lossy(&body).to_ascii_lowercase();
    for forbidden in ["closed", "sql", "postgres", "database_url", "password", "secret", "error"] {
        assert!(!text.contains(forbidden), "health expôs `{forbidden}`: {text}");
    }
}

#[tokio::test]
async fn active_logs_store_and_cleanup_respect_retention() {
    use sqlx::Row;
    use zylara_api::logging::LogRecord;

    let _guard = test_lock().lock().await;
    let Some(env) = setup_env(false).await else {
        eprintln!("ignored: TEST_DATABASE_URL/DATABASE_URL não definido");
        return;
    };
    let now = chrono::Utc::now();
    let mut fresh = LogRecord::new(now, "info", "zylara_api::http", "http_request");
    fresh.request_id = Some("req-test".into());
    fresh.method = Some("GET".into());
    fresh.path = Some("/v1/models".into());
    fresh.route = Some("/v1/models".into());
    fresh.status = Some(200);
    fresh.latency_ms = Some(12);
    fresh.user_id = Some(Uuid::new_v4());
    fresh.metadata = json!({ "input_tokens": 10 });
    let expired = LogRecord::new(
        now - chrono::Duration::days(40),
        "warn",
        "zylara_api::test",
        "registro antigo",
    );

    zylara_api::logging::store::insert_records(&env.pool, &[fresh, expired])
        .await
        .expect("insert active_logs");
    let removed = zylara_api::logging::store::cleanup_active_logs(&env.pool, 30)
        .await
        .expect("cleanup active_logs");
    assert_eq!(removed, 1);

    let rows = sqlx::query(
        "SELECT level, target, message, request_id, method, path, status, latency_ms, user_id, metadata
           FROM active_logs",
    )
    .fetch_all(&env.pool)
    .await
    .expect("select active_logs");
    assert_eq!(rows.len(), 1);
    let row = &rows[0];
    assert_eq!(row.get::<String, _>("level"), "info");
    assert_eq!(row.get::<String, _>("target"), "zylara_api::http");
    assert_eq!(row.get::<String, _>("message"), "http_request");
    assert_eq!(
        row.get::<Option<String>, _>("request_id").as_deref(),
        Some("req-test")
    );
    assert_eq!(row.get::<Option<String>, _>("method").as_deref(), Some("GET"));
    assert_eq!(row.get::<Option<String>, _>("path").as_deref(), Some("/v1/models"));
    assert_eq!(row.get::<Option<i32>, _>("status"), Some(200));
    assert_eq!(row.get::<Option<i64>, _>("latency_ms"), Some(12));
    assert!(row.get::<Option<Uuid>, _>("user_id").is_some());
    assert_eq!(row.get::<Value, _>("metadata")["input_tokens"], 10);
}

#[tokio::test]
async fn request_middleware_persists_access_logs_with_actor_and_request_id() {
    use std::sync::atomic::AtomicU64;
    use sqlx::Row;
    use tokio::sync::{mpsc, oneshot};
    use tracing::instrument::WithSubscriber;
    use tracing_subscriber::prelude::*;
    use zylara_api::logging::layer::DatabaseLogLayer;
    use zylara_api::logging::store::{self, WriterCommand};

    let _guard = test_lock().lock().await;
    let Some(env) = setup_env(false).await else {
        eprintln!("ignored: TEST_DATABASE_URL/DATABASE_URL não definido");
        return;
    };
    let (tx, rx) = mpsc::channel(64);
    let dropped = Arc::new(AtomicU64::new(0));
    let cmd_tx = store::spawn_writer(rx, dropped.clone());
    cmd_tx
        .send(WriterCommand::SetPool(env.pool.clone()))
        .await
        .expect("set pool");

    // 401 route: access log at WARN with stable error code.
    let subscriber = tracing_subscriber::registry().with(DatabaseLogLayer::new(tx.clone(), dropped.clone()));
    let (status, headers, _) = send(&env.app, get_request("/v1/models", &[]))
        .with_subscriber(subscriber)
        .await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
    let unauth_request_id = headers
        .get("x-request-id")
        .and_then(|value| value.to_str().ok())
        .expect("x-request-id")
        .to_string();
    assert!(Uuid::parse_str(&unauth_request_id).is_ok());

    // Authenticated inference route: access log carries user_id/api_key_id.
    let session = bootstrap_user(&env, "logging-access@example.com").await;
    let api_key = create_api_key(&env, &session.access_token).await;
    let auth = bearer(&api_key);
    let subscriber = tracing_subscriber::registry().with(DatabaseLogLayer::new(tx, dropped));
    let (status, headers, _) = send(&env.app, get_request("/v1/models", &[("authorization", &auth)]))
        .with_subscriber(subscriber)
        .await;
    // Catálogo ainda não sincronizado neste banco de teste: o erro 503 é
    // registrado no access log com o ator autenticado e o código estável.
    assert_eq!(status, StatusCode::SERVICE_UNAVAILABLE);
    let auth_request_id = headers
        .get("x-request-id")
        .and_then(|value| value.to_str().ok())
        .expect("x-request-id")
        .to_string();

    let (ack_tx, ack_rx) = oneshot::channel();
    cmd_tx
        .send(WriterCommand::Flush(ack_tx))
        .await
        .expect("flush command");
    tokio::time::timeout(std::time::Duration::from_secs(5), ack_rx)
        .await
        .expect("flush timeout")
        .expect("flush ack");

    let row = sqlx::query(
        "SELECT level, method, path, route, status, error_code, ip_hash, user_id, api_key_id
           FROM active_logs
          WHERE request_id = $1 AND target = 'zylara_api::http'
          ORDER BY id DESC LIMIT 1",
    )
    .bind(&unauth_request_id)
    .fetch_optional(&env.pool)
    .await
    .expect("select access log")
    .expect("access log 401 persistido");
    assert_eq!(row.get::<String, _>("level"), "warn");
    assert_eq!(row.get::<Option<String>, _>("method").as_deref(), Some("GET"));
    assert_eq!(row.get::<Option<String>, _>("path").as_deref(), Some("/v1/models"));
    assert_eq!(row.get::<Option<String>, _>("route").as_deref(), Some("/v1/models"));
    assert_eq!(row.get::<Option<i32>, _>("status"), Some(401));
    assert_eq!(
        row.get::<Option<String>, _>("error_code").as_deref(),
        Some("invalid_api_key")
    );
    assert!(row.get::<Option<String>, _>("ip_hash").is_some());

    let row = sqlx::query(
        "SELECT level, status, error_code, user_id, api_key_id
           FROM active_logs
          WHERE request_id = $1 AND target = 'zylara_api::http'
          ORDER BY id DESC LIMIT 1",
    )
    .bind(&auth_request_id)
    .fetch_optional(&env.pool)
    .await
    .expect("select access log")
    .expect("access log 200 persistido");
    assert_eq!(row.get::<String, _>("level"), "error");
    assert_eq!(row.get::<Option<i32>, _>("status"), Some(503));
    assert_eq!(
        row.get::<Option<String>, _>("error_code").as_deref(),
        Some("catalog_not_ready")
    );
    assert_eq!(row.get::<Option<Uuid>, _>("user_id"), Some(session.user_id));
    assert!(row.get::<Option<Uuid>, _>("api_key_id").is_some());
}

#[allow(dead_code)]
fn _assert_mailer_object_safe(_: &dyn Mailer) {}
