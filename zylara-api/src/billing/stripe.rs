//! Minimal Stripe REST client (Checkout Sessions, Billing Portal, Customers
//! and Charges) plus webhook signature verification. Avoids a heavyweight SDK
//! and keeps every call mockable via `STRIPE_API_URL`.

use std::time::{SystemTime, UNIX_EPOCH};

use anyhow::{anyhow, Context, Result};
use hmac::{Hmac, Mac};
use serde_json::Value;
use sha2::Sha256;
use subtle::ConstantTimeEq;

use crate::config::Config;

type HmacSha256 = Hmac<Sha256>;

pub const WEBHOOK_TOLERANCE_SECS: i64 = 300;

#[derive(Clone)]
pub struct StripeClient {
    http: reqwest::Client,
    api_base: String,
    secret_key: String,
}

impl std::fmt::Debug for StripeClient {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter
            .debug_struct("StripeClient")
            .field("api_base", &self.api_base)
            .field("secret_key", &"<redacted>")
            .finish()
    }
}

#[derive(Debug, Clone)]
pub struct CheckoutSessionParams {
    pub customer_id: String,
    pub user_id: String,
    pub pack_id: String,
    pub purchase_id: String,
    pub product_name: String,
    pub amount_cents: i64,
    pub currency: String,
    pub idempotency_key: String,
}

#[derive(Debug, Clone)]
pub struct CheckoutSession {
    pub id: String,
    pub url: String,
}

#[derive(Debug)]
pub struct StripeError {
    pub status: u16,
    pub message: String,
}

impl std::fmt::Display for StripeError {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(formatter, "stripe HTTP {}: {}", self.status, self.message)
    }
}

impl std::error::Error for StripeError {}

fn stripe_error(status: u16, body: &str) -> anyhow::Error {
    let message = serde_json::from_str::<Value>(body)
        .ok()
        .and_then(|value| {
            value
                .pointer("/error/message")
                .and_then(Value::as_str)
                .map(str::to_string)
        })
        .unwrap_or_else(|| body.chars().take(300).collect());
    anyhow::Error::new(StripeError { status, message })
}

impl StripeClient {
    pub fn new(config: &Config) -> Option<Self> {
        let secret_key = config.stripe_secret_key.clone()?;
        Some(Self {
            http: reqwest::Client::builder()
                .connect_timeout(std::time::Duration::from_secs(10))
                .timeout(std::time::Duration::from_secs(30))
                .redirect(reqwest::redirect::Policy::none())
                .build()
                .unwrap_or_else(|_| {
                    reqwest::Client::builder()
                        .redirect(reqwest::redirect::Policy::none())
                        .build()
                        .unwrap_or_else(|_| reqwest::Client::new())
                }),
            api_base: config.stripe_api_url.trim_end_matches('/').to_string(),
            secret_key,
        })
    }

    async fn post_form(
        &self,
        path: &str,
        form: &[(String, String)],
        idempotency_key: Option<&str>,
    ) -> Result<Value> {
        let url = format!("{}{}", self.api_base, path);
        let mut request = self
            .http
            .post(&url)
            .bearer_auth(&self.secret_key)
            .form(form);
        if let Some(key) = idempotency_key {
            request = request.header("Idempotency-Key", key);
        }
        let response = request
            .send()
            .await
            .with_context(|| format!("falha ao contatar Stripe em {path}"))?;
        let status = response.status();
        let text = response.text().await.unwrap_or_default();
        if !status.is_success() {
            return Err(stripe_error(status.as_u16(), &text));
        }
        serde_json::from_str::<Value>(&text).context("resposta inválida do Stripe")
    }

    async fn get(&self, path: &str) -> Result<Value> {
        let url = format!("{}{}", self.api_base, path);
        let response = self
            .http
            .get(&url)
            .bearer_auth(&self.secret_key)
            .send()
            .await
            .with_context(|| format!("falha ao contatar Stripe em {path}"))?;
        let status = response.status();
        let text = response.text().await.unwrap_or_default();
        if !status.is_success() {
            return Err(stripe_error(status.as_u16(), &text));
        }
        serde_json::from_str::<Value>(&text).context("resposta inválida do Stripe")
    }

    pub async fn create_customer(&self, email: &str, user_id: &str) -> Result<String> {
        let form = vec![
            ("email".to_string(), email.to_string()),
            ("metadata[user_id]".to_string(), user_id.to_string()),
            ("description".to_string(), "Conta ZylaraAI".to_string()),
        ];
        let value = self
            .post_form("/v1/customers", &form, Some(&format!("customer:{user_id}")))
            .await?;
        value
            .get("id")
            .and_then(Value::as_str)
            .map(str::to_string)
            .ok_or_else(|| anyhow!("Stripe não retornou customer id"))
    }

    pub async fn create_checkout_session(
        &self,
        params: &CheckoutSessionParams,
        success_url: &str,
        cancel_url: &str,
        automatic_tax: bool,
    ) -> Result<CheckoutSession> {
        let metadata = [
            ("user_id", params.user_id.as_str()),
            ("pack_id", params.pack_id.as_str()),
            ("purchase_id", params.purchase_id.as_str()),
        ];
        let mut form: Vec<(String, String)> = vec![
            ("mode".into(), "payment".into()),
            ("customer".into(), params.customer_id.clone()),
            ("client_reference_id".into(), params.user_id.clone()),
            ("success_url".into(), success_url.to_string()),
            ("cancel_url".into(), cancel_url.to_string()),
            (
                "line_items[0][price_data][currency]".into(),
                params.currency.clone(),
            ),
            (
                "line_items[0][price_data][unit_amount]".into(),
                params.amount_cents.to_string(),
            ),
            (
                "line_items[0][price_data][product_data][name]".into(),
                params.product_name.clone(),
            ),
            ("line_items[0][quantity]".into(), "1".into()),
            ("locale".into(), "auto".into()),
            (
                "automatic_tax[enabled]".into(),
                if automatic_tax { "true" } else { "false" }.into(),
            ),
        ];
        for (key, value) in metadata {
            form.push((format!("metadata[{key}]"), value.into()));
            form.push((format!("payment_intent_data[metadata][{key}]"), value.into()));
        }
        let value = self
            .post_form(
                "/v1/checkout/sessions",
                &form,
                Some(&params.idempotency_key),
            )
            .await?;
        let id = value
            .get("id")
            .and_then(Value::as_str)
            .map(str::to_string)
            .ok_or_else(|| anyhow!("Stripe não retornou sessão de checkout"))?;
        let url = value
            .get("url")
            .and_then(Value::as_str)
            .map(str::to_string)
            .ok_or_else(|| anyhow!("Stripe não retornou URL do checkout"))?;
        Ok(CheckoutSession { id, url })
    }

    pub async fn create_portal_session(
        &self,
        customer_id: &str,
        return_url: &str,
    ) -> Result<String> {
        let form = vec![
            ("customer".to_string(), customer_id.to_string()),
            ("return_url".to_string(), return_url.to_string()),
        ];
        let value = self
            .post_form(
                "/v1/billing_portal/sessions",
                &form,
                Some(&format!("portal:{customer_id}:{}", now_unix())),
            )
            .await?;
        value
            .get("url")
            .and_then(Value::as_str)
            .map(str::to_string)
            .ok_or_else(|| anyhow!("Stripe não retornou URL do portal"))
    }

    pub async fn fetch_charge(&self, charge_id: &str) -> Result<Value> {
        self.get(&format!("/v1/charges/{charge_id}")).await
    }
}

pub fn now_unix() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_secs() as i64)
        .unwrap_or(0)
}

/// Verifies a `Stripe-Signature` header (`t=<unix>,v1=<hex>,…`) against the
/// raw request body. Constant-time comparison; rejects timestamps outside the
/// tolerance window.
pub fn verify_webhook_signature(
    secret: &str,
    header: &str,
    payload: &[u8],
    now: i64,
) -> Result<(), String> {
    let mut timestamp: Option<i64> = None;
    let mut signatures: Vec<String> = Vec::new();
    for part in header.split(',') {
        let Some((key, value)) = part.trim().split_once('=') else {
            continue;
        };
        match key.trim() {
            "t" => timestamp = value.trim().parse::<i64>().ok(),
            "v1" => signatures.push(value.trim().to_string()),
            _ => {}
        }
    }
    let Some(timestamp) = timestamp else {
        return Err("assinatura sem timestamp".into());
    };
    if now.abs_diff(timestamp) > WEBHOOK_TOLERANCE_SECS as u64 {
        return Err("timestamp da assinatura fora da tolerância".into());
    }
    if signatures.is_empty() {
        return Err("assinatura sem v1".into());
    }
    let mut mac = HmacSha256::new_from_slice(secret.as_bytes())
        .map_err(|_| "segredo de webhook inválido".to_string())?;
    mac.update(timestamp.to_string().as_bytes());
    mac.update(b".");
    mac.update(payload);
    let expected = hex::encode(mac.finalize().into_bytes());
    let matched = signatures.iter().any(|candidate| {
        candidate.len() == expected.len()
            && bool::from(candidate.as_bytes().ct_eq(expected.as_bytes()))
    });
    if matched {
        Ok(())
    } else {
        Err("assinatura inválida".into())
    }
}

/// Test/helper: signs a payload the same way Stripe does.
pub fn sign_webhook_payload(secret: &str, timestamp: i64, payload: &[u8]) -> String {
    let mut mac = HmacSha256::new_from_slice(secret.as_bytes()).expect("hmac");
    mac.update(timestamp.to_string().as_bytes());
    mac.update(b".");
    mac.update(payload);
    format!(
        "t={},v1={}",
        timestamp,
        hex::encode(mac.finalize().into_bytes())
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn signature_verification_accepts_valid_and_rejects_tampering() {
        let secret = "whsec_test_secret";
        let payload = br#"{"id":"evt_1","type":"checkout.session.completed"}"#;
        let now = 1_800_000_000;
        let header = sign_webhook_payload(secret, now, payload);
        assert!(verify_webhook_signature(secret, &header, payload, now).is_ok());
        assert!(verify_webhook_signature(secret, &header, b"{}", now).is_err());
        assert!(verify_webhook_signature("whsec_other", &header, payload, now).is_err());
        let expired = sign_webhook_payload(secret, now - 301, payload);
        assert!(verify_webhook_signature(secret, &expired, payload, now).is_err());
        assert!(verify_webhook_signature(secret, "v1=abc", payload, now).is_err());
    }
}
