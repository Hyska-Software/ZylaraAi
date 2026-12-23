//! Minimal server-rendered browser pages required for account login, OAuth
//! consent, e-mail verification/password reset and Checkout return. The full
//! site console lives elsewhere and consumes the JSON API.

pub mod templates;

pub use templates::{
    BillingResultTemplate, ConsentTemplate, ForgotTemplate, LoginTemplate, MessageTemplate,
    ResetTemplate, SignupTemplate,
};

use std::time::Duration;

use askama::Template;
use axum::extract::{Query, State};
use axum::http::{header, HeaderMap, StatusCode};
use axum::response::{Html, IntoResponse, Redirect, Response};
use axum::Form;
use chrono::{Duration as ChronoDuration, Utc};
use serde::Deserialize;
use sqlx::{PgPool, Row};
use uuid::Uuid;

use crate::auth::google::{client_ip, safe_return_to};
use crate::auth::password::{hash_password, validate_password, verify_password};
use crate::auth::session::{
    clear_session_cookie, create_browser_session, resolve_browser_session, revoke_browser_session,
    session_cookie,
};
use crate::auth::tokens::random_token;
use crate::auth::{sha256_hex, tokens::new_pkce};
use crate::state::AppState;

fn encode(value: &str) -> String {
    percent_encoding::utf8_percent_encode(value, percent_encoding::NON_ALPHANUMERIC).to_string()
}

fn redirect_cookie(location: &str, cookie: String) -> Response {
    let mut response = Redirect::to(location).into_response();
    if let Ok(value) = header::HeaderValue::from_str(&cookie) {
        response.headers_mut().append(header::SET_COOKIE, value);
    }
    response
}

fn render<T: Template>(template: &T) -> Response {
    match template.render() {
        Ok(html) => Html(html).into_response(),
        Err(error) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            format!("erro ao renderizar página: {error}"),
        )
            .into_response(),
    }
}

fn render_status<T: Template>(status: StatusCode, template: &T) -> Response {
    match template.render() {
        Ok(html) => (status, Html(html)).into_response(),
        Err(error) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            format!("erro ao renderizar página: {error}"),
        )
            .into_response(),
    }
}

fn message_page(status: StatusCode, title: &str, message: &str) -> Response {
    render_status(status, &MessageTemplate::new(title, message))
}

fn message_page_link(status: StatusCode, title: &str, message: &str, href: &str, label: &str) -> Response {
    render_status(
        status,
        &MessageTemplate::new(title, message).with_link(href, label),
    )
}

fn keep_return_to(raw: &str) -> String {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        String::new()
    } else {
        safe_return_to(trimmed)
    }
}

fn google_start(return_to: &str) -> String {
    if return_to.is_empty() {
        "/auth/google/start".to_string()
    } else {
        format!("/auth/google/start?return_to={}", encode(return_to))
    }
}

fn notice_text(code: &str) -> String {
    match code {
        "verify" => "Conta criada! Enviamos um link de verificação para o seu e-mail. Verifique antes de entrar.".into(),
        "verified" => "E-mail verificado com sucesso. Agora você pode entrar.".into(),
        "reset" => "Senha redefinida com sucesso. Entre com a nova senha.".into(),
        "welcome" => "Login concluído. Sua conta ZylaraAI está conectada.".into(),
        _ => String::new(),
    }
}

#[derive(Debug, Deserialize, Default)]
pub struct ReturnToQuery {
    #[serde(default)]
    pub return_to: String,
    #[serde(default)]
    pub notice: String,
    #[serde(default)]
    pub token: String,
}

fn login_page_data(
    state: &AppState,
    return_to: &str,
    notice: &str,
    error: &str,
    email: &str,
) -> LoginTemplate {
    let suffix = if return_to.is_empty() {
        String::new()
    } else {
        format!("?return_to={}", encode(return_to))
    };
    LoginTemplate {
        email: email.to_string(),
        notice: notice_text(notice),
        error: error.to_string(),
        return_to: return_to.to_string(),
        google_enabled: state.config.google_configured(),
        google_start_url: google_start(return_to),
        signup_url: format!("/signup{suffix}"),
        forgot_url: "/forgot-password".to_string(),
    }
}

fn signup_page_data(
    state: &AppState,
    return_to: &str,
    name: &str,
    email: &str,
    error: &str,
) -> SignupTemplate {
    let suffix = if return_to.is_empty() {
        String::new()
    } else {
        format!("?return_to={}", encode(return_to))
    };
    SignupTemplate {
        name: name.to_string(),
        email: email.to_string(),
        error: error.to_string(),
        return_to: return_to.to_string(),
        google_enabled: state.config.google_configured(),
        google_start_url: google_start(return_to),
        login_url: format!("/login{suffix}"),
    }
}

/// `GET /` — minimal landing page.
pub async fn root(State(state): State<AppState>, headers: HeaderMap) -> Response {
    match resolve_browser_session(&state, &headers).await {
        Ok(Some(_)) => message_page(
            StatusCode::OK,
            "ZylaraAI",
            "Sua conta está conectada. Volte ao aplicativo Zylara para continuar.",
        ),
        _ => Redirect::to("/login").into_response(),
    }
}

/// `GET /login`.
pub async fn login_page(
    State(state): State<AppState>,
    Query(query): Query<ReturnToQuery>,
) -> Response {
    let return_to = keep_return_to(&query.return_to);
    render(&login_page_data(
        &state,
        &return_to,
        &query.notice,
        "",
        "",
    ))
}

#[derive(Debug, Deserialize)]
pub struct LoginForm {
    #[serde(default)]
    pub email: String,
    #[serde(default)]
    pub password: String,
    #[serde(default)]
    pub return_to: String,
}

fn valid_email(email: &str) -> bool {
    if email.is_empty() || email.len() > 320 || email.chars().any(char::is_whitespace) {
        return false;
    }
    let Some((local, domain)) = email.split_once('@') else {
        return false;
    };
    !local.is_empty() && domain.contains('.') && !domain.starts_with('.') && !domain.ends_with('.')
}

/// `POST /login`.
pub async fn login_submit(
    State(state): State<AppState>,
    headers: HeaderMap,
    Form(form): Form<LoginForm>,
) -> Response {
    let return_to = keep_return_to(&form.return_to);
    let email = form.email.trim().to_ascii_lowercase();
    let ip = client_ip(&headers);
    if !state
        .rate_limiter
        .check(&format!("login:{ip}"), state.config.login_rpm, Duration::from_secs(300))
    {
        return message_page(
            StatusCode::TOO_MANY_REQUESTS,
            "Muitas tentativas",
            "Aguarde alguns minutos antes de tentar novamente.",
        );
    }
    let row = sqlx::query(
        "SELECT id, password_hash, email_verified_at FROM users WHERE email = $1 AND status = 'active'",
    )
    .bind(&email)
    .fetch_optional(&state.pool)
    .await
    .ok()
    .flatten();
    let Some(row) = row else {
        return render_status(
            StatusCode::UNAUTHORIZED,
            &login_page_data(
                &state,
                &return_to,
                "",
                "E-mail ou senha inválidos.",
                &email,
            ),
        );
    };
    let user_id: Uuid = row.get("id");
    let password_hash: Option<String> = row.get("password_hash");
    let verified_at: Option<chrono::DateTime<Utc>> = row.get("email_verified_at");
    if verified_at.is_none() {
        return render_status(
            StatusCode::FORBIDDEN,
            &login_page_data(
                &state,
                &return_to,
                "",
                "Verifique seu e-mail antes de entrar. Confira a caixa de entrada.",
                &email,
            ),
        );
    }
    let password = form.password.clone();
    let Some(password_hash) = password_hash else {
        return render_status(
            StatusCode::UNAUTHORIZED,
            &login_page_data(
                &state,
                &return_to,
                "",
                "Esta conta usa login com Google. Use “Continuar com Google”.",
                &email,
            ),
        );
    };
    let valid = tokio::task::spawn_blocking(move || verify_password(&password_hash, &password))
        .await
        .unwrap_or(false);
    if !valid {
        return render_status(
            StatusCode::UNAUTHORIZED,
            &login_page_data(
                &state,
                &return_to,
                "",
                "E-mail ou senha inválidos.",
                &email,
            ),
        );
    }
    let user_agent = headers
        .get(header::USER_AGENT)
        .and_then(|value| value.to_str().ok());
    let token = match create_browser_session(&state, user_id, user_agent).await {
        Ok(token) => token,
        Err(error) => return message_page(StatusCode::INTERNAL_SERVER_ERROR, "Erro", &error.message),
    };
    let destination = if return_to.is_empty() {
        "/login?notice=welcome".to_string()
    } else {
        return_to
    };
    let cookie = session_cookie(&state.config.public_api_url, &token);
    redirect_cookie(&destination, cookie)
}

/// `GET /signup`.
pub async fn signup_page(
    State(state): State<AppState>,
    Query(query): Query<ReturnToQuery>,
) -> Response {
    let return_to = keep_return_to(&query.return_to);
    render(&signup_page_data(&state, &return_to, "", "", ""))
}

#[derive(Debug, Deserialize)]
pub struct SignupForm {
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub email: String,
    #[serde(default)]
    pub password: String,
    #[serde(default)]
    pub return_to: String,
}

async fn create_email_token(
    pool: &PgPool,
    user_id: Uuid,
    kind: &str,
    ttl: ChronoDuration,
) -> anyhow::Result<String> {
    let token = random_token("zyl_tok_", 32)?;
    let expires = Utc::now() + ttl;
    sqlx::query(
        "INSERT INTO email_tokens (id, user_id, kind, token_hash, expires_at)
         VALUES ($1, $2, $3, $4, $5)",
    )
    .bind(Uuid::new_v4())
    .bind(user_id)
    .bind(kind)
    .bind(sha256_hex(&token))
    .bind(expires)
    .execute(pool)
    .await?;
    Ok(token)
}

/// `POST /signup`.
pub async fn signup_submit(
    State(state): State<AppState>,
    headers: HeaderMap,
    Form(form): Form<SignupForm>,
) -> Response {
    let return_to = keep_return_to(&form.return_to);
    let name = form.name.trim().chars().take(120).collect::<String>();
    let email = form.email.trim().to_ascii_lowercase();
    let ip = client_ip(&headers);
    if !state
        .rate_limiter
        .check(&format!("signup:{ip}"), state.config.login_rpm, Duration::from_secs(300))
    {
        return message_page(
            StatusCode::TOO_MANY_REQUESTS,
            "Muitas tentativas",
            "Aguarde alguns minutos antes de tentar novamente.",
        );
    }
    if !valid_email(&email) {
        return render_status(
            StatusCode::BAD_REQUEST,
            &signup_page_data(&state, &return_to, &name, &email, "Informe um e-mail válido."),
        );
    }
    if let Err(message) = validate_password(&form.password) {
        return render_status(
            StatusCode::BAD_REQUEST,
            &signup_page_data(&state, &return_to, &name, &email, message),
        );
    }
    let exists: Option<(Uuid,)> = sqlx::query_as("SELECT id FROM users WHERE email = $1")
        .bind(&email)
        .fetch_optional(&state.pool)
        .await
        .ok()
        .flatten();
    if exists.is_some() {
        return render_status(
            StatusCode::CONFLICT,
            &signup_page_data(
                &state,
                &return_to,
                &name,
                &email,
                "Já existe uma conta com este e-mail. Faça login ou use “Continuar com Google”.",
            ),
        );
    }
    let password = form.password.clone();
    let hash = match tokio::task::spawn_blocking(move || hash_password(&password)).await {
        Ok(Ok(hash)) => hash,
        _ => return message_page(StatusCode::INTERNAL_SERVER_ERROR, "Erro", "Falha ao criar a senha."),
    };
    let user_id = Uuid::new_v4();
    let mut tx = match state.pool.begin().await {
        Ok(tx) => tx,
        Err(error) => return message_page(StatusCode::INTERNAL_SERVER_ERROR, "Erro", &format!("db: {error}")),
    };
    let inserted = sqlx::query(
        "INSERT INTO users (id, email, name, password_hash) VALUES ($1, $2, $3, $4)",
    )
    .bind(user_id)
    .bind(&email)
    .bind(&name)
    .bind(&hash)
    .execute(&mut *tx)
    .await;
    if let Err(error) = inserted {
        let message = if error.to_string().contains("duplicate key") {
            "Já existe uma conta com este e-mail.".to_string()
        } else {
            format!("falha ao criar conta: {error}")
        };
        return render_status(
            StatusCode::CONFLICT,
            &signup_page_data(&state, &return_to, &name, &email, &message),
        );
    }
    let _ = sqlx::query("INSERT INTO wallets (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING")
        .bind(user_id)
        .execute(&mut *tx)
        .await;
    if let Err(error) = tx.commit().await {
        return message_page(
            StatusCode::INTERNAL_SERVER_ERROR,
            "Erro",
            &format!("db: {error}"),
        );
    }

    match create_email_token(&state.pool, user_id, "verify", ChronoDuration::hours(24)).await {
        Ok(token) => {
            let link = format!(
                "{}/verify-email?token={}",
                state.config.public_api_url,
                encode(&token)
            );
            let body = format!(
                "Olá,\n\nConfirme seu e-mail para ativar sua conta ZylaraAI:\n{link}\n\nO link expira em 24 horas.\nSe você não criou esta conta, ignore este e-mail.\n"
            );
            if let Err(error) = state
                .mailer
                .send(&email, "Verifique seu e-mail — ZylaraAI", body)
                .await
            {
                tracing::error!(error = %error, "falha ao enviar e-mail de verificação");
                return message_page_link(
                    StatusCode::SERVICE_UNAVAILABLE,
                    "Conta criada",
                    "Sua conta foi criada, mas não foi possível enviar o e-mail de verificação agora. Tente novamente em instantes.",
                    "/login",
                    "Ir para o login",
                );
            }
        }
        Err(error) => {
            tracing::error!(error = %error, "falha ao gerar token de verificação");
            return message_page(
                StatusCode::INTERNAL_SERVER_ERROR,
                "Erro",
                "Conta criada, mas não foi possível gerar o link de verificação.",
            );
        }
    }
    Redirect::to("/login?notice=verify").into_response()
}

#[derive(Debug, Deserialize, Default)]
pub struct TokenQuery {
    #[serde(default)]
    pub token: String,
}

/// `GET /verify-email?token=…`.
pub async fn verify_email(
    State(state): State<AppState>,
    Query(query): Query<TokenQuery>,
) -> Response {
    if query.token.trim().is_empty() {
        return message_page(StatusCode::BAD_REQUEST, "Link inválido", "Token de verificação ausente.");
    }
    let hash = sha256_hex(query.token.trim());
    let mut tx = match state.pool.begin().await {
        Ok(tx) => tx,
        Err(error) => return message_page(StatusCode::INTERNAL_SERVER_ERROR, "Erro", &format!("db: {error}")),
    };
    let row = sqlx::query(
        "SELECT id, user_id FROM email_tokens
          WHERE token_hash = $1 AND kind = 'verify' AND used_at IS NULL AND expires_at > now()
          FOR UPDATE",
    )
    .bind(&hash)
    .fetch_optional(&mut *tx)
    .await
    .ok()
    .flatten();
    let Some(row) = row else {
        return message_page_link(
            StatusCode::BAD_REQUEST,
            "Link inválido ou expirado",
            "Solicite um novo link criando a conta novamente ou fale com o suporte.",
            "/login",
            "Ir para o login",
        );
    };
    let token_id: Uuid = row.get("id");
    let user_id: Uuid = row.get("user_id");
    let _ = sqlx::query("UPDATE email_tokens SET used_at = now() WHERE id = $1")
        .bind(token_id)
        .execute(&mut *tx)
        .await;
    let _ = sqlx::query(
        "UPDATE users SET email_verified_at = COALESCE(email_verified_at, now()), updated_at = now() WHERE id = $1",
    )
    .bind(user_id)
    .execute(&mut *tx)
    .await;
    let _ = tx.commit().await;
    Redirect::to("/login?notice=verified").into_response()
}

/// `POST /logout`.
pub async fn logout(State(state): State<AppState>, headers: HeaderMap) -> Response {
    if let Ok(Some((_, token))) = resolve_browser_session(&state, &headers).await {
        let _ = revoke_browser_session(&state, &token).await;
    }
    redirect_cookie(
        "/login",
        clear_session_cookie(&state.config.public_api_url),
    )
}

/// `GET /forgot-password`.
pub async fn forgot_page(State(_state): State<AppState>) -> Response {
    render(&ForgotTemplate {
        error: String::new(),
    })
}

#[derive(Debug, Deserialize)]
pub struct ForgotForm {
    #[serde(default)]
    pub email: String,
}

/// `POST /forgot-password` — never reveals whether the e-mail exists.
pub async fn forgot_submit(
    State(state): State<AppState>,
    Form(form): Form<ForgotForm>,
) -> Response {
    let email = form.email.trim().to_ascii_lowercase();
    if let Ok(Some(row)) = sqlx::query("SELECT id FROM users WHERE email = $1 AND status = 'active'")
        .bind(&email)
        .fetch_optional(&state.pool)
        .await
    {
        let user_id: Uuid = row.get("id");
        if let Ok(token) = create_email_token(&state.pool, user_id, "reset", ChronoDuration::hours(1)).await {
            let link = format!(
                "{}/reset-password?token={}",
                state.config.public_api_url,
                encode(&token)
            );
            let body = format!(
                "Olá,\n\nRecebemos um pedido para redefinir sua senha ZylaraAI:\n{link}\n\nO link expira em 1 hora. Se não foi você, ignore este e-mail.\n"
            );
            if let Err(error) = state
                .mailer
                .send(&email, "Redefinir senha — ZylaraAI", body)
                .await
            {
                tracing::error!(error = %error, "falha ao enviar e-mail de reset");
            }
        }
    }
    message_page_link(
        StatusCode::OK,
        "Verifique seu e-mail",
        "Se existir uma conta com esse e-mail, enviaremos um link para redefinir a senha.",
        "/login",
        "Voltar ao login",
    )
}

/// `GET /reset-password?token=…`.
pub async fn reset_page(
    State(_state): State<AppState>,
    Query(query): Query<TokenQuery>,
) -> Response {
    render(&ResetTemplate {
        token: query.token,
        error: String::new(),
    })
}

#[derive(Debug, Deserialize)]
pub struct ResetForm {
    #[serde(default)]
    pub token: String,
    #[serde(default)]
    pub password: String,
    #[serde(default)]
    pub confirm: String,
}

/// `POST /reset-password`.
pub async fn reset_submit(
    State(state): State<AppState>,
    Form(form): Form<ResetForm>,
) -> Response {
    let token = form.token.trim().to_string();
    if form.password != form.confirm {
        return render_status(
            StatusCode::BAD_REQUEST,
            &ResetTemplate {
                token,
                error: "As senhas não conferem.".into(),
            },
        );
    }
    if let Err(message) = validate_password(&form.password) {
        return render_status(
            StatusCode::BAD_REQUEST,
            &ResetTemplate {
                token,
                error: message.into(),
            },
        );
    }
    let hash = sha256_hex(&token);
    let password = form.password.clone();
    let password_hash = match tokio::task::spawn_blocking(move || hash_password(&password)).await {
        Ok(Ok(hash)) => hash,
        _ => return message_page(StatusCode::INTERNAL_SERVER_ERROR, "Erro", "Falha ao redefinir."),
    };
    let mut tx = match state.pool.begin().await {
        Ok(tx) => tx,
        Err(error) => return message_page(StatusCode::INTERNAL_SERVER_ERROR, "Erro", &format!("db: {error}")),
    };
    let row = sqlx::query(
        "SELECT id, user_id FROM email_tokens
          WHERE token_hash = $1 AND kind = 'reset' AND used_at IS NULL AND expires_at > now()
          FOR UPDATE",
    )
    .bind(&hash)
    .fetch_optional(&mut *tx)
    .await
    .ok()
    .flatten();
    let Some(row) = row else {
        return message_page_link(
            StatusCode::BAD_REQUEST,
            "Link inválido ou expirado",
            "Solicite um novo link de redefinição de senha.",
            "/forgot-password",
            "Solicitar novo link",
        );
    };
    let token_id: Uuid = row.get("id");
    let user_id: Uuid = row.get("user_id");
    let _ = sqlx::query("UPDATE users SET password_hash = $1, updated_at = now() WHERE id = $2")
        .bind(&password_hash)
        .bind(user_id)
        .execute(&mut *tx)
        .await;
    let _ = sqlx::query("UPDATE email_tokens SET used_at = now() WHERE id = $1")
        .bind(token_id)
        .execute(&mut *tx)
        .await;
    // Reset invalidates existing browser sessions and desktop tokens.
    let _ = sqlx::query(
        "UPDATE browser_sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL",
    )
    .bind(user_id)
    .execute(&mut *tx)
    .await;
    let _ = sqlx::query(
        "UPDATE oauth_refresh_tokens SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL",
    )
    .bind(user_id)
    .execute(&mut *tx)
    .await;
    let _ = sqlx::query(
        "UPDATE oauth_access_tokens SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL",
    )
    .bind(user_id)
    .execute(&mut *tx)
    .await;
    if let Err(error) = tx.commit().await {
        return message_page(StatusCode::INTERNAL_SERVER_ERROR, "Erro", &format!("db: {error}"));
    }
    Redirect::to("/login?notice=reset").into_response()
}

/// `GET /billing/success`.
pub async fn billing_success() -> Response {
    render(&BillingResultTemplate {
        success: true,
        title: "Pagamento recebido".into(),
        message: "Obrigado! Os créditos serão adicionados à sua conta automaticamente após a confirmação do Stripe.".into(),
    })
}

/// `GET /billing/cancel`.
pub async fn billing_cancel() -> Response {
    render(&BillingResultTemplate {
        success: false,
        title: "Compra cancelada".into(),
        message: "Nenhum valor foi cobrado. Você pode comprar créditos quando quiser.".into(),
    })
}

/// Referenced so the PKCE helper module is part of the web build graph.
#[allow(dead_code)]
pub fn _pkce_available() -> bool {
    new_pkce().is_ok()
}
