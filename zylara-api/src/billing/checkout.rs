//! Checkout and billing portal orchestration.

use axum::extract::State;
use axum::http::{HeaderMap, StatusCode};
use axum::Json;
use chrono::Utc;
use serde::Deserialize;
use serde_json::{json, Value};
use sqlx::Row;
use uuid::Uuid;

use crate::auth::{require_account, AccountAuth};
use crate::billing::stripe::{CheckoutSessionParams, StripeClient};
use crate::error::{ApiError, ApiResult};
use crate::state::AppState;

struct BillingAccount {
    email: String,
    email_verified: bool,
    stripe_customer_id: Option<String>,
}

async fn load_billing_account(state: &AppState, user_id: Uuid) -> ApiResult<BillingAccount> {
    let row = sqlx::query(
        "SELECT email_enc, email_verified_at, stripe_customer_id_enc
           FROM users WHERE id = $1",
    )
    .bind(user_id)
    .fetch_optional(&state.pool)
    .await
    .map_err(|error| ApiError::internal(format!("db: {error}")))?
    .ok_or_else(|| ApiError::not_found("account_not_found", "Conta não encontrada."))?;
    let email_enc: Option<String> = row
        .try_get("email_enc")
        .map_err(|error| ApiError::internal(format!("db: {error}")))?;
    let customer_enc: Option<String> = row
        .try_get("stripe_customer_id_enc")
        .map_err(|error| ApiError::internal(format!("db: {error}")))?;
    let email = match email_enc {
        Some(value) => state
            .config
            .crypto
            .decrypt_user_email(user_id, &value)
            .map_err(|error| ApiError::internal(format!("decrypt email: {error}")))?,
        None => {
            return Err(ApiError::internal(format!(
                "usuário {user_id} sem e-mail cifrado; execute backfill-encryption"
            )));
        }
    };
    let stripe_customer_id = match customer_enc {
        Some(value) => Some(
            state
                .config
                .crypto
                .decrypt_stripe_customer(user_id, &value)
                .map_err(|error| ApiError::internal(format!("decrypt stripe customer: {error}")))?,
        ),
        None => None,
    };
    Ok(BillingAccount {
        email,
        email_verified: row
            .try_get::<Option<chrono::DateTime<Utc>>, _>("email_verified_at")
            .map_err(|error| ApiError::internal(format!("db: {error}")))?
            .is_some(),
        stripe_customer_id,
    })
}

pub fn packs_json(state: &AppState) -> Value {
    json!({
        "currency": state.config.credit_currency,
        "packs": state.config.credit_packs,
    })
}

/// Creates (or reuses) the Stripe customer and returns a Checkout Session URL.
/// The caller is the authenticated desktop app or the future site console.
pub async fn create_checkout_session(
    state: &AppState,
    auth: &AccountAuth,
    pack_id: &str,
) -> ApiResult<Value> {
    auth.require("account:write")?;
    let pack = state.config.pack(pack_id).ok_or_else(|| {
        ApiError::not_found("pack_not_found", "Pack de créditos não encontrado.")
    })?;
    let account = load_billing_account(state, auth.user_id).await?;
    if !account.email_verified {
        return Err(ApiError::forbidden(
            "email_unverified",
            "Verifique seu e-mail antes de comprar créditos.",
        ));
    }
    let stripe = StripeClient::new(&state.config).ok_or_else(|| {
        ApiError::new(
            StatusCode::SERVICE_UNAVAILABLE,
            "billing_unavailable",
            "Pagamentos não estão configurados neste servidor.",
        )
    })?;

    let customer_id = match account.stripe_customer_id {
        Some(customer_id) => customer_id,
        None => {
            let created = stripe
                .create_customer(&account.email, &auth.user_id.to_string())
                .await
                .map_err(|error| {
                    tracing::error!(error = %error, "falha ao criar cliente Stripe");
                    ApiError::new(
                        StatusCode::BAD_GATEWAY,
                        "billing_unavailable",
                        "Não foi possível iniciar o pagamento agora.",
                    )
                })?;
            let customer_enc = state
                .config
                .crypto
                .encrypt_stripe_customer(auth.user_id, &created)
                .map_err(|error| ApiError::internal(format!("crypto: {error}")))?;
            let customer_hash = state.config.crypto.stripe_customer_hash(&created);
            sqlx::query(
                "UPDATE users
                    SET stripe_customer_id_enc = $1,
                        stripe_customer_hash = $2,
                        updated_at = now()
                  WHERE id = $3",
            )
            .bind(&customer_enc)
            .bind(&customer_hash)
            .bind(auth.user_id)
            .execute(&state.pool)
            .await
            .map_err(|error| ApiError::internal(format!("db: {error}")))?;
            created
        }
    };

    let purchase_id = Uuid::new_v4();
    sqlx::query(
        "INSERT INTO purchases (id, user_id, pack_id, amount_cents, credits_micro_usd, currency, status)
         VALUES ($1, $2, $3, $4, $5, $6, 'pending')",
    )
    .bind(purchase_id)
    .bind(auth.user_id)
    .bind(&pack.id)
    .bind(pack.amount_cents)
    .bind(pack.credits_micro_usd)
    .bind(&state.config.credit_currency)
    .execute(&state.pool)
    .await
    .map_err(|error| ApiError::internal(format!("db: {error}")))?;

    let params = CheckoutSessionParams {
        customer_id: customer_id.clone(),
        user_id: auth.user_id.to_string(),
        pack_id: pack.id.clone(),
        purchase_id: purchase_id.to_string(),
        product_name: format!("ZylaraAI — {}", pack.name),
        amount_cents: pack.amount_cents,
        currency: state.config.credit_currency.clone(),
        idempotency_key: format!("checkout:{purchase_id}"),
    };
    let session = match stripe
        .create_checkout_session(
            &params,
            &state.config.stripe_success_url,
            &state.config.stripe_cancel_url,
            state.config.stripe_automatic_tax,
        )
        .await
    {
        Ok(session) => session,
        Err(error) => {
            tracing::error!(error = %error, "falha ao criar sessão Stripe Checkout");
            let _ = sqlx::query("UPDATE purchases SET status = 'failed', updated_at = now() WHERE id = $1")
                .bind(purchase_id)
                .execute(&state.pool)
                .await;
            return Err(ApiError::new(
                StatusCode::BAD_GATEWAY,
                "billing_unavailable",
                "Não foi possível iniciar o pagamento agora. Tente novamente.",
            ));
        }
    };
    let session_hash = state.config.crypto.stripe_session_hash(&session.id);
    sqlx::query(
        "UPDATE purchases SET stripe_checkout_session_hash = $1, updated_at = now() WHERE id = $2",
    )
    .bind(&session_hash)
    .bind(purchase_id)
    .execute(&state.pool)
    .await
    .map_err(|error| ApiError::internal(format!("db: {error}")))?;
    crate::audit::record(
        state,
        Some(auth.user_id),
        "billing.checkout_created",
        None,
        None,
        json!({ "packId": pack.id, "purchaseId": purchase_id }),
    )
    .await;

    Ok(json!({
        "purchaseId": purchase_id,
        "sessionId": session.id,
        "url": session.url,
        "packId": pack.id,
        "amountCents": pack.amount_cents,
        "creditsMicroUsd": pack.credits_micro_usd,
        "currency": state.config.credit_currency,
    }))
}

pub async fn create_portal_session(state: &AppState, auth: &AccountAuth) -> ApiResult<Value> {
    auth.require("account:write")?;
    let account = load_billing_account(state, auth.user_id).await?;
    let stripe = StripeClient::new(&state.config).ok_or_else(|| {
        ApiError::new(
            StatusCode::SERVICE_UNAVAILABLE,
            "billing_unavailable",
            "Pagamentos não estão configurados neste servidor.",
        )
    })?;
    let Some(customer_id) = account.stripe_customer_id else {
        return Err(ApiError::bad_request(
            "no_billing_customer",
            "A conta ainda não tem um cliente de cobrança.",
        ));
    };
    let url = stripe
        .create_portal_session(&customer_id, &state.config.stripe_portal_return_url)
        .await
        .map_err(|error| {
            tracing::error!(error = %error, "falha ao criar sessão do portal Stripe");
            ApiError::new(
                StatusCode::BAD_GATEWAY,
                "billing_unavailable",
                "Não foi possível abrir o portal de cobrança agora.",
            )
        })?;
    crate::audit::record(
        state,
        Some(auth.user_id),
        "billing.portal_created",
        None,
        None,
        json!({}),
    )
    .await;
    Ok(json!({ "url": url }))
}

/// `GET /v1/billing/packs`.
pub async fn packs(State(state): State<AppState>, headers: HeaderMap) -> ApiResult<Json<Value>> {
    let _auth = require_account(&state, &headers, "billing:read").await?;
    Ok(Json(packs_json(&state)))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CheckoutRequest {
    #[serde(default)]
    pub pack_id: String,
}

/// `POST /v1/billing/checkout-sessions`.
pub async fn checkout(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(request): Json<CheckoutRequest>,
) -> ApiResult<Json<Value>> {
    let auth = require_account(&state, &headers, "account:write").await?;
    if request.pack_id.trim().is_empty() {
        return Err(ApiError::bad_request(
            "invalid_pack",
            "Informe o pack de créditos.",
        ));
    }
    Ok(Json(
        create_checkout_session(&state, &auth, request.pack_id.trim()).await?,
    ))
}

/// `POST /v1/billing/portal-sessions`.
pub async fn portal(State(state): State<AppState>, headers: HeaderMap) -> ApiResult<Json<Value>> {
    let auth = require_account(&state, &headers, "account:write").await?;
    Ok(Json(create_portal_session(&state, &auth).await?))
}
