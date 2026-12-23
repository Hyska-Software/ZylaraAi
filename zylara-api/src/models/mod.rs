//! Model catalog synced from official upstream APIs + credit pricing engine.

pub mod models_dev;
pub mod registry;
pub mod sync;
pub mod upstreams;

pub use registry::{
    plan_request, quote_usage, CostInfo, ModelRegistry, ModelRow, PlanError, PriceQuote, PriceTier,
    RequestPlan, TierRule, TokenUsage, MAX_COST_MICRO_USD, MAX_LIMIT_MICRO_USD, MICRO_PER_USD,
};
