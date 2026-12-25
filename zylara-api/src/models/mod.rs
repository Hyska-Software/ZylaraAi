//! Model catalog synced from official upstream APIs + credit pricing engine.

pub mod models_dev;
pub mod registry;
pub mod sync;
pub mod upstreams;

use anyhow::{bail, Context, Result};
use futures_util::StreamExt;

/// Hard cap for catalog / models.dev downloads (prevents memory exhaustion from
/// a misbehaving or compromised feed).
pub const MAX_FEED_BYTES: usize = 32 * 1024 * 1024;

pub async fn read_limited_text(response: reqwest::Response, max_bytes: usize) -> Result<String> {
    let mut stream = response.bytes_stream();
    let mut buffer: Vec<u8> = Vec::new();
    while let Some(chunk) = stream.next().await {
        let chunk = chunk.context("falha ao ler corpo da resposta")?;
        if buffer.len().saturating_add(chunk.len()) > max_bytes {
            bail!("resposta excedeu o limite de {max_bytes} bytes");
        }
        buffer.extend_from_slice(&chunk);
    }
    String::from_utf8(buffer).context("resposta não é UTF-8 válido")
}

pub use registry::{
    plan_request, quote_usage, CostInfo, ModelRegistry, ModelRow, PlanError, PriceQuote, PriceTier,
    RequestPlan, TierRule, TokenUsage, MAX_COST_MICRO_USD, MAX_LIMIT_MICRO_USD, MICRO_PER_USD,
};
