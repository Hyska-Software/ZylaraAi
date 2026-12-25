//! One-shot backfill: encrypts legacy plaintext user fields and populates
//! blind indexes. Run after deploying migration 0004 and before applying the
//! manual `migrations-manual/0006_drop_plaintext.sql` migration.
//!
//! Usage: `cargo run --bin backfill-encryption` (backfill)
//!        `cargo run --bin backfill-encryption -- --verify` (only report pending)

use anyhow::Context;
use sqlx::Row;
use zylara_api::config::Config;
use zylara_api::state::{connect_db, run_migrations};

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    let verify_only = std::env::args().any(|arg| arg == "--verify");
    let config = Config::from_env().context("carregando configuração")?;
    let pool = connect_db(&config.database_url)
        .await
        .context("conectando ao PostgreSQL")?;
    run_migrations(&pool).await.context("aplicando migrations")?;
    let crypto = &config.crypto;

    let mut users_updated = 0u64;
    let mut identities_updated = 0u64;
    let mut purchases_updated = 0u64;

    if !verify_only {
        let users = sqlx::query(
            "SELECT id, email, email_enc, email_hash, name, name_enc,
                    stripe_customer_id, stripe_customer_id_enc, stripe_customer_hash
               FROM users",
        )
        .fetch_all(&pool)
        .await
        .context("lendo usuários legados")?;
        for row in users {
            let id: uuid::Uuid = row.try_get("id")?;
            let email: Option<String> = row.try_get("email")?;
            let email_enc: Option<String> = row.try_get("email_enc")?;
            let email_hash: Option<String> = row.try_get("email_hash")?;
            let name: Option<String> = row.try_get("name")?;
            let name_enc: Option<String> = row.try_get("name_enc")?;
            let customer: Option<String> = row.try_get("stripe_customer_id")?;
            let customer_enc: Option<String> = row.try_get("stripe_customer_id_enc")?;
            let customer_hash: Option<String> = row.try_get("stripe_customer_hash")?;

            let new_email_hash = if email_hash.is_none() {
                email.as_deref().map(|value| crypto.email_hash(value))
            } else {
                None
            };
            let new_email_enc = if email_enc.is_none() {
                match email.as_deref() {
                    Some(value) => Some(crypto.encrypt_user_email(id, value)?),
                    None => None,
                }
            } else {
                None
            };
            let new_name_enc = if name_enc.is_none() {
                Some(crypto.encrypt_user_name(id, name.as_deref().unwrap_or(""))?)
            } else {
                None
            };
            let new_customer_enc = if customer_enc.is_none() {
                match customer.as_deref() {
                    Some(value) => Some(crypto.encrypt_stripe_customer(id, value)?),
                    None => None,
                }
            } else {
                None
            };
            let new_customer_hash = if customer_hash.is_none() {
                customer
                    .as_deref()
                    .map(|value| crypto.stripe_customer_hash(value))
            } else {
                None
            };

            if new_email_hash.is_some()
                || new_email_enc.is_some()
                || new_name_enc.is_some()
                || new_customer_enc.is_some()
                || new_customer_hash.is_some()
            {
                sqlx::query(
                    "UPDATE users
                        SET email_enc = COALESCE(email_enc, $2),
                            email_hash = COALESCE(email_hash, $3),
                            name_enc = COALESCE(name_enc, $4),
                            stripe_customer_id_enc = COALESCE(stripe_customer_id_enc, $5),
                            stripe_customer_hash = COALESCE(stripe_customer_hash, $6),
                            updated_at = now()
                      WHERE id = $1",
                )
                .bind(id)
                .bind(&new_email_enc)
                .bind(&new_email_hash)
                .bind(&new_name_enc)
                .bind(&new_customer_enc)
                .bind(&new_customer_hash)
                .execute(&pool)
                .await?;
                users_updated += 1;
            }
        }

        let identities = sqlx::query(
            "SELECT id, provider, subject, subject_hash, email, email_enc FROM user_identities",
        )
        .fetch_all(&pool)
        .await
        .context("lendo identidades legadas")?;
        for row in identities {
            let id: uuid::Uuid = row.try_get("id")?;
            let provider: String = row.try_get("provider")?;
            let subject: Option<String> = row.try_get("subject")?;
            let subject_hash: Option<String> = row.try_get("subject_hash")?;
            let email: Option<String> = row.try_get("email")?;
            let email_enc: Option<String> = row.try_get("email_enc")?;
            let new_subject_hash = if subject_hash.is_none() {
                subject
                    .as_deref()
                    .map(|value| crypto.subject_hash(&provider, value))
            } else {
                None
            };
            let new_email_enc = if email_enc.is_none() {
                Some(crypto.encrypt_identity_email(id, email.as_deref().unwrap_or(""))?)
            } else {
                None
            };
            if new_subject_hash.is_some() || new_email_enc.is_some() {
                sqlx::query(
                    "UPDATE user_identities
                        SET subject_hash = COALESCE(subject_hash, $2),
                            email_enc = COALESCE(email_enc, $3)
                      WHERE id = $1",
                )
                .bind(id)
                .bind(&new_subject_hash)
                .bind(&new_email_enc)
                .execute(&pool)
                .await?;
                identities_updated += 1;
            }
        }

        let purchases = sqlx::query(
            "SELECT id, stripe_checkout_session_id, stripe_checkout_session_hash,
                    stripe_payment_intent_id, stripe_payment_intent_hash
               FROM purchases",
        )
        .fetch_all(&pool)
        .await
        .context("lendo compras legadas")?;
        for row in purchases {
            let id: uuid::Uuid = row.try_get("id")?;
            let session_id: Option<String> = row.try_get("stripe_checkout_session_id")?;
            let session_hash: Option<String> = row.try_get("stripe_checkout_session_hash")?;
            let payment_intent: Option<String> = row.try_get("stripe_payment_intent_id")?;
            let payment_hash: Option<String> = row.try_get("stripe_payment_intent_hash")?;
            let new_session_hash = if session_hash.is_none() {
                session_id
                    .as_deref()
                    .map(|value| crypto.stripe_session_hash(value))
            } else {
                None
            };
            let new_payment_hash = if payment_hash.is_none() {
                payment_intent
                    .as_deref()
                    .map(|value| crypto.stripe_payment_intent_hash(value))
            } else {
                None
            };
            if new_session_hash.is_some() || new_payment_hash.is_some() {
                sqlx::query(
                    "UPDATE purchases
                        SET stripe_checkout_session_hash = COALESCE(stripe_checkout_session_hash, $2),
                            stripe_payment_intent_hash = COALESCE(stripe_payment_intent_hash, $3),
                            updated_at = now()
                      WHERE id = $1",
                )
                .bind(id)
                .bind(&new_session_hash)
                .bind(&new_payment_hash)
                .execute(&pool)
                .await?;
                purchases_updated += 1;
            }
        }
    }

    let mut ledger_scrubbed = 0u64;
    if !verify_only {
        // Legacy ledger metadata embedded Stripe object IDs and user IDs.
        // Operational keys needed for reconciliation (purchaseId, amounts)
        // remain; direct identifiers are removed.
        let result = sqlx::query(
            "UPDATE credit_ledger
                SET metadata = metadata
                    - 'stripeSessionId'
                    - 'stripePaymentIntentId'
                    - 'chargeId'
                    - 'disputeId'
                    - 'userId'
              WHERE metadata ?| ARRAY['stripeSessionId','stripePaymentIntentId','chargeId','disputeId','userId']",
        )
        .execute(&pool)
        .await
        .context("higienizando metadados legados do ledger")?;
        ledger_scrubbed = result.rows_affected();
    }

    let pending_users: i64 = sqlx::query_scalar(
        "SELECT COUNT(*)::BIGINT FROM users
          WHERE email_enc IS NULL OR email_hash IS NULL OR name_enc IS NULL",
    )
    .fetch_one(&pool)
    .await?;
    let pending_identities: i64 = sqlx::query_scalar(
        "SELECT COUNT(*)::BIGINT FROM user_identities
          WHERE subject_hash IS NULL OR email_enc IS NULL",
    )
    .fetch_one(&pool)
    .await?;
    let pending_purchases: i64 = sqlx::query_scalar(
        "SELECT COUNT(*)::BIGINT FROM purchases
          WHERE (stripe_checkout_session_id IS NOT NULL AND stripe_checkout_session_hash IS NULL)
             OR (stripe_payment_intent_id IS NOT NULL AND stripe_payment_intent_hash IS NULL)",
    )
    .fetch_one(&pool)
    .await?;

    println!(
        "backfill: users_updated={users_updated} identities_updated={identities_updated} purchases_updated={purchases_updated} ledger_scrubbed={ledger_scrubbed}"
    );
    println!(
        "pendentes: users={pending_users} identities={pending_identities} purchases={pending_purchases}"
    );
    if pending_users > 0 || pending_identities > 0 || pending_purchases > 0 {
        anyhow::bail!("backfill incompleto; não aplique 0006_drop_plaintext.sql ainda");
    }
    if verify_only {
        println!("verify ok");
    } else {
        println!("backfill concluído; prossiga com migrations-manual/0006_drop_plaintext.sql");
    }
    Ok(())
}
