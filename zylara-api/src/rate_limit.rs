//! Rate limiting. The HTTP handlers use the Postgres-backed fixed-window
//! limiter so limits survive restarts and are shared across instances. The
//! in-memory limiter is kept for unit tests and local fallbacks.

use std::collections::HashMap;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use sqlx::PgPool;

/// Shared fixed-window limiter. The key is hashed before storage so raw IPs and
/// e-mail addresses are never persisted in `rate_limit_buckets`.
pub async fn check_shared(
    pool: &PgPool,
    key: &str,
    limit: u32,
    window: Duration,
) -> anyhow::Result<bool> {
    if limit == 0 {
        return Ok(true);
    }
    let bucket = crate::auth::sha256_hex(key);
    let window_secs = i64::try_from(window.as_secs()).unwrap_or(60).max(1);
    let count: i32 = sqlx::query_scalar(
        "INSERT INTO rate_limit_buckets (bucket_key, window_started, count, expires_at)
         VALUES ($1, now(), 1, now() + ($2::bigint * interval '1 second'))
         ON CONFLICT (bucket_key) DO UPDATE SET
             count = CASE
                 WHEN rate_limit_buckets.expires_at <= now() THEN 1
                 ELSE rate_limit_buckets.count + 1
             END,
             window_started = CASE
                 WHEN rate_limit_buckets.expires_at <= now() THEN now()
                 ELSE rate_limit_buckets.window_started
             END,
             expires_at = CASE
                 WHEN rate_limit_buckets.expires_at <= now() THEN now() + ($2::bigint * interval '1 second')
                 ELSE rate_limit_buckets.expires_at
             END
         RETURNING count",
    )
    .bind(&bucket)
    .bind(window_secs)
    .fetch_one(pool)
    .await?;
    Ok(count.max(0) as u32 <= limit)
}

#[derive(Default)]
pub struct RateLimiter {
    windows: Mutex<HashMap<String, (Instant, u32)>>,
}

impl RateLimiter {
    pub fn new() -> Self {
        Self::default()
    }

    /// Returns true when the call is allowed. `limit == 0` disables limiting.
    pub fn check(&self, key: &str, limit: u32, window: Duration) -> bool {
        if limit == 0 {
            return true;
        }
        let now = Instant::now();
        let mut windows = self.windows.lock().expect("rate limiter mutex");
        if windows.len() > 20_000 {
            windows.retain(|_, (started, _)| now.duration_since(*started) < window);
        }
        let entry = windows.entry(key.to_string()).or_insert((now, 0));
        if now.duration_since(entry.0) >= window {
            *entry = (now, 0);
        }
        if entry.1 >= limit {
            return false;
        }
        entry.1 += 1;
        true
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn allows_up_to_limit_then_blocks_until_window_resets() {
        let limiter = RateLimiter::new();
        let window = Duration::from_millis(30);
        assert!(limiter.check("k", 2, window));
        assert!(limiter.check("k", 2, window));
        assert!(!limiter.check("k", 2, window));
        std::thread::sleep(Duration::from_millis(40));
        assert!(limiter.check("k", 2, window));
    }

    #[test]
    fn zero_limit_disables() {
        let limiter = RateLimiter::new();
        for _ in 0..100 {
            assert!(limiter.check("k", 0, Duration::from_secs(1)));
        }
    }
}
