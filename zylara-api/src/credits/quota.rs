//! Wallet snapshot and monthly spending quota helpers.

use anyhow::Result;
use chrono::{DateTime, Datelike, Duration, TimeZone, Utc};
use sqlx::{PgPool, Row};
use uuid::Uuid;

use crate::models::MICRO_PER_USD;

pub const DEFAULT_LOW_BALANCE_THRESHOLD_MICRO_USD: i64 = 2 * MICRO_PER_USD;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct MonthPeriod {
    pub start: DateTime<Utc>,
    pub end: DateTime<Utc>,
}

impl MonthPeriod {
    pub fn next_reset(&self) -> DateTime<Utc> {
        self.end
    }
}

/// Current UTC calendar month `[start, end)`.
pub fn current_month_period(now: DateTime<Utc>) -> MonthPeriod {
    let start = Utc
        .with_ymd_and_hms(now.year(), now.month(), 1, 0, 0, 0)
        .single()
        .unwrap_or(now);
    let (year, month) = if now.month() == 12 {
        (now.year() + 1, 1)
    } else {
        (now.year(), now.month() + 1)
    };
    let end = Utc
        .with_ymd_and_hms(year, month, 1, 0, 0, 0)
        .single()
        .unwrap_or(start + Duration::days(31));
    MonthPeriod { start, end }
}

#[derive(Debug, Clone, Default)]
pub struct AccountLimits {
    pub monthly_limit_micro_usd: Option<i64>,
    pub low_balance_threshold_micro_usd: Option<i64>,
}

impl AccountLimits {
    pub fn effective_low_balance_threshold(&self) -> i64 {
        self.low_balance_threshold_micro_usd
            .unwrap_or(DEFAULT_LOW_BALANCE_THRESHOLD_MICRO_USD)
    }
}

#[derive(Debug, Clone)]
pub struct WalletSnapshot {
    pub balance_micro_usd: i64,
    pub held_micro_usd: i64,
    pub available_micro_usd: i64,
    pub monthly_spent_micro_usd: i64,
    pub monthly_held_micro_usd: i64,
    pub monthly_limit_micro_usd: Option<i64>,
    pub monthly_remaining_micro_usd: Option<i64>,
    pub low_balance_threshold_micro_usd: i64,
    pub low_balance: bool,
    pub period: MonthPeriod,
}

impl WalletSnapshot {
    /// Amount that can be committed right now across wallet and monthly quota.
    pub fn spendable_micro_usd(&self) -> i64 {
        match self.monthly_remaining_micro_usd {
            Some(remaining) => self.available_micro_usd.min(remaining),
            None => self.available_micro_usd,
        }
    }
}

pub async fn load_limits(pool: &PgPool, user_id: Uuid) -> Result<AccountLimits> {
    let row = sqlx::query(
        "SELECT monthly_limit_micro_usd, low_balance_threshold_micro_usd
           FROM account_limits WHERE user_id = $1",
    )
    .bind(user_id)
    .fetch_optional(pool)
    .await?;
    Ok(match row {
        Some(row) => AccountLimits {
            monthly_limit_micro_usd: row.try_get("monthly_limit_micro_usd")?,
            low_balance_threshold_micro_usd: row.try_get("low_balance_threshold_micro_usd")?,
        },
        None => AccountLimits::default(),
    })
}

pub async fn update_limits(
    pool: &PgPool,
    user_id: Uuid,
    monthly_limit_micro_usd: Option<i64>,
    low_balance_threshold_micro_usd: Option<i64>,
) -> Result<()> {
    sqlx::query(
        "INSERT INTO account_limits (user_id, monthly_limit_micro_usd, low_balance_threshold_micro_usd, updated_at)
         VALUES ($1, $2, $3, now())
         ON CONFLICT (user_id) DO UPDATE SET
            monthly_limit_micro_usd = EXCLUDED.monthly_limit_micro_usd,
            low_balance_threshold_micro_usd = EXCLUDED.low_balance_threshold_micro_usd,
            updated_at = now()",
    )
    .bind(user_id)
    .bind(monthly_limit_micro_usd)
    .bind(low_balance_threshold_micro_usd)
    .execute(pool)
    .await?;
    Ok(())
}

/// Loads a consistent read of balance, active holds, monthly usage and limits.
/// Expired holds are excluded by the query and marked expired for hygiene.
pub async fn load_wallet_snapshot(pool: &PgPool, user_id: Uuid) -> Result<WalletSnapshot> {
    let _ = sqlx::query(
        "UPDATE credit_holds SET status = 'expired', settled_at = now()
          WHERE user_id = $1 AND status = 'held' AND expires_at <= now()",
    )
    .bind(user_id)
    .execute(pool)
    .await;

    // Make sure a wallet row exists for every account.
    let _ = sqlx::query("INSERT INTO wallets (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING")
        .bind(user_id)
        .execute(pool)
        .await;

    let period = current_month_period(Utc::now());
    let limits = load_limits(pool, user_id).await?;
    let wallet: (i64,) = sqlx::query_as("SELECT balance_micro_usd FROM wallets WHERE user_id = $1")
        .bind(user_id)
        .fetch_one(pool)
        .await?;
    let held: (i64,) = sqlx::query_as(
        "SELECT COALESCE(SUM(amount_micro_usd), 0)::BIGINT
           FROM credit_holds
          WHERE user_id = $1 AND status = 'held' AND expires_at > now()",
    )
    .bind(user_id)
    .fetch_one(pool)
    .await?;
    let spent: (i64,) = sqlx::query_as(
        "SELECT COALESCE(SUM(cost_micro_usd), 0)::BIGINT
           FROM usage_records
          WHERE user_id = $1 AND created_at >= $2 AND created_at < $3",
    )
    .bind(user_id)
    .bind(period.start)
    .bind(period.end)
    .fetch_one(pool)
    .await?;
    let monthly_held: (i64,) = sqlx::query_as(
        "SELECT COALESCE(SUM(amount_micro_usd), 0)::BIGINT
           FROM credit_holds
          WHERE user_id = $1 AND status = 'held' AND expires_at > now()
            AND created_at >= $2 AND created_at < $3",
    )
    .bind(user_id)
    .bind(period.start)
    .bind(period.end)
    .fetch_one(pool)
    .await?;

    let balance = wallet.0;
    let held = held.0;
    let available = balance.saturating_sub(held);
    let monthly_spent = spent.0;
    let monthly_held = monthly_held.0;
    let monthly_remaining = limits
        .monthly_limit_micro_usd
        .map(|limit| limit.saturating_sub(monthly_spent).saturating_sub(monthly_held));
    let threshold = limits.effective_low_balance_threshold();
    Ok(WalletSnapshot {
        balance_micro_usd: balance,
        held_micro_usd: held,
        available_micro_usd: available,
        monthly_spent_micro_usd: monthly_spent,
        monthly_held_micro_usd: monthly_held,
        monthly_limit_micro_usd: limits.monthly_limit_micro_usd,
        monthly_remaining_micro_usd: monthly_remaining,
        low_balance_threshold_micro_usd: threshold,
        low_balance: available <= threshold,
        period,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn month_period_handles_december_and_leap_years() {
        let now = Utc.with_ymd_and_hms(2026, 12, 23, 15, 0, 0).unwrap();
        let period = current_month_period(now);
        assert_eq!(period.start.to_rfc3339(), "2026-12-01T00:00:00+00:00");
        assert_eq!(period.end.to_rfc3339(), "2027-01-01T00:00:00+00:00");

        let leap = Utc.with_ymd_and_hms(2028, 2, 29, 10, 0, 0).unwrap();
        let period = current_month_period(leap);
        assert_eq!(period.end.to_rfc3339(), "2028-03-01T00:00:00+00:00");
    }

    #[test]
    fn spendable_takes_wallet_and_monthly_remaining() {
        let period = current_month_period(Utc::now());
        let mut snapshot = WalletSnapshot {
            balance_micro_usd: 5_000_000,
            held_micro_usd: 1_000_000,
            available_micro_usd: 4_000_000,
            monthly_spent_micro_usd: 2_000_000,
            monthly_held_micro_usd: 0,
            monthly_limit_micro_usd: Some(4_000_000),
            monthly_remaining_micro_usd: Some(2_000_000),
            low_balance_threshold_micro_usd: 1_000_000,
            low_balance: false,
            period,
        };
        assert_eq!(snapshot.spendable_micro_usd(), 2_000_000);
        snapshot.monthly_limit_micro_usd = None;
        snapshot.monthly_remaining_micro_usd = None;
        assert_eq!(snapshot.spendable_micro_usd(), 4_000_000);
    }
}
