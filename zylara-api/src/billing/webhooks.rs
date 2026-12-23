//! Stripe webhook handling: signature verification, event dedupe, credit
//! granting and refund/dispute reversals. Every ledger movement is idempotent.

use axum::extract::State;
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::Json;
use bytes::Bytes;
use serde::Deserialize;
use serde_json::{json, Value};
use sqlx::{PgPool, Row};
use uuid::Uuid;

use crate::billing::stripe::{now_unix, verify_webhook_signature, StripeClient};
use crate::credits::ledger::{apply_ledger_movement, AdjustmentResult};
use crate::state::AppState;

#[derive(Debug, Deserialize)]
struct StripeEvent {
    id: String,
    #[serde(rename = "type")]
    event_type: String,
    data: StripeEventData,
}

#[derive(Debug, Deserialize)]
struct StripeEventData {
    object: Value,
}

#[derive(Debug, Clone)]
struct PurchaseRow {
    id: Uuid,
    user_id: Uuid,
    pack_id: String,
    amount_cents: i64,
    credits_micro_usd: i64,
    refunded_amount_cents: i64,
    status: String,
}

async fn load_purchase_by(id: Uuid, pool: &PgPool) -> anyhow::Result<Option<PurchaseRow>> {
    let row = sqlx::query(
        "SELECT id, user_id, pack_id, amount_cents, credits_micro_usd, refunded_amount_cents, status
           FROM purchases WHERE id = $1",
    )
    .bind(id)
    .fetch_optional(pool)
    .await?;
    Ok(row.map(|row| PurchaseRow {
        id: row.get("id"),
        user_id: row.get("user_id"),
        pack_id: row.get("pack_id"),
        amount_cents: row.get("amount_cents"),
        credits_micro_usd: row.get("credits_micro_usd"),
        refunded_amount_cents: row.get("refunded_amount_cents"),
        status: row.get("status"),
    }))
}

async fn find_purchase(
    pool: &PgPool,
    session_id: Option<&str>,
    payment_intent: Option<&str>,
    metadata: Option<&Value>,
) -> anyhow::Result<Option<PurchaseRow>> {
    if let Some(session_id) = session_id {
        let row = sqlx::query(
            "SELECT id, user_id, pack_id, amount_cents, credits_micro_usd, refunded_amount_cents, status
               FROM purchases WHERE stripe_checkout_session_id = $1",
        )
        .bind(session_id)
        .fetch_optional(pool)
        .await?;
        if let Some(row) = row {
            return Ok(Some(PurchaseRow {
                id: row.get("id"),
                user_id: row.get("user_id"),
                pack_id: row.get("pack_id"),
                amount_cents: row.get("amount_cents"),
                credits_micro_usd: row.get("credits_micro_usd"),
                refunded_amount_cents: row.get("refunded_amount_cents"),
                status: row.get("status"),
            }));
        }
    }
    if let Some(payment_intent) = payment_intent {
        let row = sqlx::query(
            "SELECT id, user_id, pack_id, amount_cents, credits_micro_usd, refunded_amount_cents, status
               FROM purchases WHERE stripe_payment_intent_id = $1",
        )
        .bind(payment_intent)
        .fetch_optional(pool)
        .await?;
        if let Some(row) = row {
            return Ok(Some(PurchaseRow {
                id: row.get("id"),
                user_id: row.get("user_id"),
                pack_id: row.get("pack_id"),
                amount_cents: row.get("amount_cents"),
                credits_micro_usd: row.get("credits_micro_usd"),
                refunded_amount_cents: row.get("refunded_amount_cents"),
                status: row.get("status"),
            }));
        }
    }
    if let Some(purchase_id) = metadata
        .and_then(|meta| meta.get("purchase_id"))
        .and_then(Value::as_str)
        .and_then(|raw| Uuid::parse_str(raw).ok())
    {
        return load_purchase_by(purchase_id, pool).await;
    }
    Ok(None)
}

/// Proportional reversal (round half up), never above the original credits.
pub fn prorated_refund_credits(credits_micro_usd: i64, refund_cents: i64, amount_cents: i64) -> i64 {
    if refund_cents <= 0 || amount_cents <= 0 || credits_micro_usd <= 0 {
        return 0;
    }
    let numerator = i128::from(credits_micro_usd) * i128::from(refund_cents.min(amount_cents));
    let reversed = ((numerator + i128::from(amount_cents) / 2) / i128::from(amount_cents)) as i64;
    reversed.clamp(0, credits_micro_usd)
}

fn string_field<'a>(object: &'a Value, key: &str) -> Option<&'a str> {
    object.get(key).and_then(Value::as_str).filter(|value| !value.is_empty())
}

fn payment_intent_of(object: &Value) -> Option<String> {
    match object.get("payment_intent") {
        Some(Value::String(value)) if !value.is_empty() => Some(value.clone()),
        Some(Value::Object(map)) => map.get("id").and_then(Value::as_str).map(str::to_string),
        _ => None,
    }
}

async fn handle_checkout_paid(
    state: &AppState,
    purchase: &PurchaseRow,
    object: &Value,
    event_type: &str,
) -> anyhow::Result<String> {
    let session_id = string_field(object, "id").unwrap_or_default();
    let payment_intent = payment_intent_of(object);
    let payment_status = string_field(object, "payment_status").unwrap_or_default();
    if event_type != "checkout.session.async_payment_succeeded" && payment_status != "paid" {
        sqlx::query(
            "UPDATE purchases
                SET stripe_payment_intent_id = COALESCE($2, stripe_payment_intent_id), updated_at = now()
              WHERE id = $1",
        )
        .bind(purchase.id)
        .bind(&payment_intent)
        .execute(&state.pool)
        .await?;
        return Ok(format!("pending_payment:{payment_status}"));
    }
    let result = apply_ledger_movement(
        &state.pool,
        purchase.user_id,
        "purchase",
        purchase.credits_micro_usd,
        "purchase",
        &purchase.id.to_string(),
        &format!("purchase:{}", purchase.id),
        json!({
            "packId": purchase.pack_id,
            "amountCents": purchase.amount_cents,
            "stripeSessionId": session_id,
            "stripePaymentIntentId": payment_intent,
            "eventType": event_type,
        }),
    )
    .await?;
    sqlx::query(
        "UPDATE purchases
            SET stripe_checkout_session_id = COALESCE(stripe_checkout_session_id, $2),
                stripe_payment_intent_id = COALESCE($3, stripe_payment_intent_id),
                status = CASE WHEN status IN ('pending', 'failed') THEN 'paid' ELSE status END,
                paid_at = COALESCE(paid_at, now()),
                updated_at = now()
          WHERE id = $1",
    )
    .bind(purchase.id)
    .bind(session_id)
    .bind(&payment_intent)
    .execute(&state.pool)
    .await?;
    Ok(if result.applied {
        "credited".to_string()
    } else {
        "already_credited".to_string()
    })
}

async fn handle_refund(state: &AppState, object: &Value) -> anyhow::Result<String> {
    let charge_id = string_field(object, "id").unwrap_or_default().to_string();
    let payment_intent = payment_intent_of(object);
    let amount_refunded = object
        .get("amount_refunded")
        .and_then(Value::as_i64)
        .unwrap_or(0);
    if amount_refunded <= 0 {
        return Ok("ignored:no_refund_amount".into());
    }
    let Some(purchase) = find_purchase(&state.pool, None, payment_intent.as_deref(), None).await?
    else {
        return Ok("ignored:unknown_purchase".into());
    };
    let delta = amount_refunded.saturating_sub(purchase.refunded_amount_cents);
    if delta <= 0 {
        return Ok("already_processed".into());
    }
    let credits_to_reverse = prorated_refund_credits(
        purchase.credits_micro_usd,
        delta,
        purchase.amount_cents,
    );
    let result: AdjustmentResult = apply_ledger_movement(
        &state.pool,
        purchase.user_id,
        "refund",
        -credits_to_reverse,
        "purchase",
        &purchase.id.to_string(),
        &format!("refund:{charge_id}:{amount_refunded}"),
        json!({
            "purchaseId": purchase.id,
            "chargeId": charge_id,
            "amountRefundedCents": amount_refunded,
            "creditsReversedMicroUsd": credits_to_reverse,
        }),
    )
    .await?;
    let new_status = if amount_refunded >= purchase.amount_cents {
        "refunded"
    } else {
        "partially_refunded"
    };
    sqlx::query(
        "UPDATE purchases SET refunded_amount_cents = $2, status = $3, updated_at = now() WHERE id = $1",
    )
    .bind(purchase.id)
    .bind(amount_refunded.min(purchase.amount_cents))
    .bind(new_status)
    .execute(&state.pool)
    .await?;
    Ok(if result.applied {
        "refunded".into()
    } else {
        "refund_already_applied".into()
    })
}

async fn handle_dispute_created(state: &AppState, object: &Value) -> anyhow::Result<String> {
    let dispute_id = string_field(object, "id").unwrap_or_default().to_string();
    let charge_id = string_field(object, "charge").unwrap_or_default().to_string();
    let amount = object.get("amount").and_then(Value::as_i64).unwrap_or(0);
    if dispute_id.is_empty() || amount <= 0 {
        return Ok("ignored:empty_dispute".into());
    }
    let mut payment_intent = payment_intent_of(object);
    if payment_intent.is_none() && !charge_id.is_empty() {
        let stripe = StripeClient::new(&state.config).ok_or_else(|| {
            anyhow::anyhow!("dispute sem payment_intent e Stripe não configurado")
        })?;
        let charge = stripe.fetch_charge(&charge_id).await?;
        payment_intent = payment_intent_of(&charge);
    }
    let Some(purchase) = find_purchase(&state.pool, None, payment_intent.as_deref(), None).await?
    else {
        return Ok("ignored:unknown_purchase".into());
    };
    let credits = prorated_refund_credits(purchase.credits_micro_usd, amount, purchase.amount_cents);
    let result = apply_ledger_movement(
        &state.pool,
        purchase.user_id,
        "dispute",
        -credits,
        "dispute",
        &dispute_id,
        &format!("dispute:{dispute_id}"),
        json!({
            "purchaseId": purchase.id,
            "userId": purchase.user_id,
            "disputeId": dispute_id,
            "chargeId": charge_id,
            "amountCents": amount,
            "creditsReversedMicroUsd": credits,
        }),
    )
    .await?;
    sqlx::query("UPDATE purchases SET status = 'disputed', updated_at = now() WHERE id = $1")
        .bind(purchase.id)
        .execute(&state.pool)
        .await?;
    Ok(if result.applied {
        "disputed".into()
    } else {
        "dispute_already_applied".into()
    })
}

async fn handle_dispute_closed(state: &AppState, object: &Value) -> anyhow::Result<String> {
    let dispute_id = string_field(object, "id").unwrap_or_default().to_string();
    let status = string_field(object, "status").unwrap_or_default().to_string();
    let row = sqlx::query(
        "SELECT user_id, -amount_micro_usd AS credits, metadata
           FROM credit_ledger WHERE idempotency_key = $1",
    )
    .bind(format!("dispute:{dispute_id}"))
    .fetch_optional(&state.pool)
    .await?;
    let Some(row) = row else {
        return Ok("ignored:unknown_dispute".into());
    };
    let user_id: Uuid = row.get("user_id");
    let credits: i64 = row.get("credits");
    let metadata: Value = row.get("metadata");
    let purchase_id = metadata.get("purchaseId").and_then(Value::as_str).unwrap_or("");
    if status == "won" {
        let result = apply_ledger_movement(
            &state.pool,
            user_id,
            "dispute_won",
            credits,
            "dispute",
            &dispute_id,
            &format!("dispute_won:{dispute_id}"),
            json!({ "purchaseId": purchase_id, "disputeId": dispute_id }),
        )
        .await?;
        if let Ok(purchase_uuid) = Uuid::parse_str(purchase_id) {
            let _ = sqlx::query(
                "UPDATE purchases SET status = CASE WHEN refunded_amount_cents > 0 THEN 'partially_refunded' ELSE 'paid' END, updated_at = now() WHERE id = $1 AND status = 'disputed'",
            )
            .bind(purchase_uuid)
            .execute(&state.pool)
            .await;
        }
        Ok(if result.applied {
            "dispute_won".into()
        } else {
            "dispute_won_already_applied".into()
        })
    } else if status == "lost" {
        if let Ok(purchase_uuid) = Uuid::parse_str(purchase_id) {
            let _ = sqlx::query(
                "UPDATE purchases SET status = 'disputed_lost', updated_at = now() WHERE id = $1 AND status = 'disputed'",
            )
            .bind(purchase_uuid)
            .execute(&state.pool)
            .await;
        }
        Ok("dispute_lost".into())
    } else {
        Ok(format!("dispute_closed:{status}"))
    }
}

async fn process_event(state: &AppState, event: &StripeEvent) -> anyhow::Result<String> {
    let object = &event.data.object;
    match event.event_type.as_str() {
        "checkout.session.completed" | "checkout.session.async_payment_succeeded" => {
            let metadata = object.get("metadata");
            let session_id = string_field(object, "id");
            let payment_intent = payment_intent_of(object);
            let Some(purchase) =
                find_purchase(&state.pool, session_id, payment_intent.as_deref(), metadata).await?
            else {
                return Ok("ignored:unknown_purchase".into());
            };
            handle_checkout_paid(state, &purchase, object, &event.event_type).await
        }
        "checkout.session.async_payment_failed" => {
            let metadata = object.get("metadata");
            let session_id = string_field(object, "id");
            let payment_intent = payment_intent_of(object);
            let Some(purchase) =
                find_purchase(&state.pool, session_id, payment_intent.as_deref(), metadata).await?
            else {
                return Ok("ignored:unknown_purchase".into());
            };
            sqlx::query(
                "UPDATE purchases SET status = CASE WHEN status = 'pending' THEN 'failed' ELSE status END, updated_at = now() WHERE id = $1",
            )
            .bind(purchase.id)
            .execute(&state.pool)
            .await?;
            Ok("payment_failed".into())
        }
        "charge.refunded" => handle_refund(state, object).await,
        "charge.dispute.created" => handle_dispute_created(state, object).await,
        "charge.dispute.closed" => handle_dispute_closed(state, object).await,
        _ => Ok("ignored:event_type".into()),
    }
}

/// `POST /webhooks/stripe`.
pub async fn stripe_webhook(
    State(state): State<AppState>,
    headers: HeaderMap,
    body: Bytes,
) -> Response {
    let Some(secret) = state.config.stripe_webhook_secret.clone() else {
        return (
            StatusCode::SERVICE_UNAVAILABLE,
            Json(json!({ "error": "webhook_unavailable" })),
        )
            .into_response();
    };
    let Some(signature) = headers
        .get("stripe-signature")
        .and_then(|value| value.to_str().ok())
    else {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({ "error": "missing_signature" })),
        )
            .into_response();
    };
    if let Err(error) = verify_webhook_signature(&secret, signature, &body, now_unix()) {
        tracing::warn!(error = %error, "webhook Stripe rejeitado");
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({ "error": "invalid_signature" })),
        )
            .into_response();
    }
    let event: StripeEvent = match serde_json::from_slice(&body) {
        Ok(event) => event,
        Err(error) => {
            return (
                StatusCode::BAD_REQUEST,
                Json(json!({ "error": format!("payload inválido: {error}") })),
            )
                .into_response();
        }
    };

    let claimed = sqlx::query(
        "INSERT INTO stripe_events (event_id, event_type) VALUES ($1, $2)
         ON CONFLICT (event_id) DO NOTHING",
    )
    .bind(&event.id)
    .bind(&event.event_type)
    .execute(&state.pool)
    .await;
    match claimed {
        Ok(result) if result.rows_affected() == 0 => {
            return (StatusCode::OK, Json(json!({ "received": true, "duplicate": true })))
                .into_response();
        }
        Ok(_) => {}
        Err(error) => {
            tracing::error!(error = %error, "falha ao registrar evento Stripe");
            return (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(json!({ "error": "db_error" })),
            )
                .into_response();
        }
    }

    match process_event(&state, &event).await {
        Ok(outcome) => {
            let _ = sqlx::query(
                "UPDATE stripe_events SET processed_at = now(), outcome = $2 WHERE event_id = $1",
            )
            .bind(&event.id)
            .bind(&outcome)
            .execute(&state.pool)
            .await;
            tracing::info!(event = %event.id, event_type = %event.event_type, outcome = %outcome, "webhook Stripe processado");
            (StatusCode::OK, Json(json!({ "received": true, "outcome": outcome }))).into_response()
        }
        Err(error) => {
            tracing::error!(event = %event.id, error = %error, "falha ao processar webhook Stripe; será repetido");
            let _ = sqlx::query("DELETE FROM stripe_events WHERE event_id = $1")
                .bind(&event.id)
                .execute(&state.pool)
                .await;
            (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(json!({ "error": "processing_failed" })),
            )
                .into_response()
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn prorated_reversals_round_and_clamp() {
        assert_eq!(prorated_refund_credits(10_000_000, 1000, 1000), 10_000_000);
        assert_eq!(prorated_refund_credits(10_000_000, 500, 1000), 5_000_000);
        assert_eq!(prorated_refund_credits(10_000_000, 333, 1000), 3_330_000);
        assert_eq!(prorated_refund_credits(10_000_000, 0, 1000), 0);
        assert_eq!(prorated_refund_credits(10_000_000, 2000, 1000), 10_000_000);
    }

    #[test]
    fn payment_intent_accepts_string_or_expanded_object() {
        assert_eq!(
            payment_intent_of(&json!({ "payment_intent": "pi_123" })),
            Some("pi_123".to_string())
        );
        assert_eq!(
            payment_intent_of(&json!({ "payment_intent": { "id": "pi_456" } })),
            Some("pi_456".to_string())
        );
        assert_eq!(payment_intent_of(&json!({})), None);
    }
}
