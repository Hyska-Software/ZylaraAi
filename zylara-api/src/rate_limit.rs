//! Small fixed-window in-memory rate limiter. Adequate for a single VPS
//! process; swap for a shared store if the API is ever scaled horizontally.

use std::collections::HashMap;
use std::sync::Mutex;
use std::time::{Duration, Instant};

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
