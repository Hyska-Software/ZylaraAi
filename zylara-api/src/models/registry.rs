//! Model registry loaded from the synced catalog tables plus the credit
//! pricing engine. Prices are stored in the same `CostInfo` shape as the
//! desktop catalog: USD per million tokens, optional context tiers.

use std::collections::HashMap;

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sqlx::{PgPool, Row};

/// Maximum billable amount accepted by the API in one request (US$ 10.000).
pub const MAX_COST_MICRO_USD: i64 = 10_000_000_000;
pub const MAX_LIMIT_MICRO_USD: i64 = 100_000_000_000;
pub const MICRO_PER_USD: i64 = 1_000_000;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Default)]
pub struct CostInfo {
    #[serde(default)]
    pub input: f64,
    #[serde(default)]
    pub output: f64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cache_read: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cache_write: Option<f64>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub tiers: Vec<PriceTier>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct PriceTier {
    pub input: f64,
    pub output: f64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cache_read: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cache_write: Option<f64>,
    pub tier: TierRule,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct TierRule {
    #[serde(rename = "type", default = "default_tier_kind")]
    pub kind: String,
    pub size: u64,
}

fn default_tier_kind() -> String {
    "context".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize, Default, PartialEq, Eq)]
pub struct TokenUsage {
    #[serde(default)]
    pub input: u64,
    #[serde(default)]
    pub cache_read: u64,
    #[serde(default)]
    pub cache_write: u64,
    #[serde(default)]
    pub output: u64,
}

impl TokenUsage {
    pub fn total_prompt(&self) -> u64 {
        self.input
            .saturating_add(self.cache_read)
            .saturating_add(self.cache_write)
    }

    pub fn total_tokens(&self) -> u64 {
        self.total_prompt().saturating_add(self.output)
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct PriceQuote {
    pub cost_micro_usd: i64,
    pub tier_index: Option<usize>,
    pub price_snapshot: Value,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct RatesMicro {
    pub input: i64,
    pub output: i64,
    pub cache_read: i64,
    pub cache_write: i64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RequestPlan {
    pub output_cap: u32,
    pub hold_micro_usd: i64,
    pub required_min_micro_usd: i64,
    pub input_hold_micro_usd: i64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum PlanError {
    InsufficientCredits {
        required_micro_usd: i64,
        available_micro_usd: i64,
    },
    InvalidPrice,
}

fn finite_non_negative(value: f64) -> bool {
    value.is_finite() && value >= 0.0
}

impl CostInfo {
    /// Validates prices and converts to integer micro-USD per million tokens.
    pub fn validate(&self) -> Result<(), String> {
        if !finite_non_negative(self.input) || !finite_non_negative(self.output) {
            return Err("preço input/output inválido".into());
        }
        for opt in [self.cache_read, self.cache_write] {
            if let Some(value) = opt {
                if !finite_non_negative(value) {
                    return Err("preço de cache inválido".into());
                }
            }
        }
        for tier in &self.tiers {
            if !finite_non_negative(tier.input) || !finite_non_negative(tier.output) {
                return Err("preço de tier inválido".into());
            }
            if tier.tier.kind != "context" || tier.tier.size == 0 {
                return Err("tier inválido (esperado context com size > 0)".into());
            }
            for opt in [tier.cache_read, tier.cache_write] {
                if let Some(value) = opt {
                    if !finite_non_negative(value) {
                        return Err("preço de cache do tier inválido".into());
                    }
                }
            }
        }
        Ok(())
    }

    fn rate_to_micro(usd_per_mtok: f64) -> i64 {
        (usd_per_mtok * MICRO_PER_USD as f64).round() as i64
    }

    fn rates_from(
        input: f64,
        output: f64,
        cache_read: Option<f64>,
        cache_write: Option<f64>,
    ) -> RatesMicro {
        let base_read = cache_read.unwrap_or(input);
        let base_write = cache_write.unwrap_or(input);
        RatesMicro {
            input: Self::rate_to_micro(input),
            output: Self::rate_to_micro(output),
            cache_read: Self::rate_to_micro(base_read),
            cache_write: Self::rate_to_micro(base_write),
        }
    }

    /// Picks the context tier whose threshold is crossed by the total prompt
    /// tokens. Multiple tiers apply in ascending threshold order.
    pub fn select_tier(&self, total_prompt_tokens: u64) -> Option<usize> {
        let mut best: Option<(u64, usize)> = None;
        for (index, tier) in self.tiers.iter().enumerate() {
            if tier.tier.kind == "context" && total_prompt_tokens > tier.tier.size {
                if best.map(|(size, _)| tier.tier.size > size).unwrap_or(true) {
                    best = Some((tier.tier.size, index));
                }
            }
        }
        best.map(|(_, index)| index)
    }

    pub fn rates_for_tier(&self, tier_index: Option<usize>) -> RatesMicro {
        match tier_index.and_then(|index| self.tiers.get(index)) {
            Some(tier) => {
                let mut rates = Self::rates_from(
                    tier.input,
                    tier.output,
                    tier.cache_read.or(self.cache_read),
                    tier.cache_write.or(self.cache_write),
                );
                // A tier overrides the base for buckets it declares; buckets it
                // omits fall back to the base rate.
                if tier.cache_read.is_none() {
                    rates.cache_read = Self::rates_from(
                        self.input,
                        self.output,
                        self.cache_read,
                        self.cache_write,
                    )
                    .cache_read;
                }
                if tier.cache_write.is_none() {
                    rates.cache_write = Self::rates_from(
                        self.input,
                        self.output,
                        self.cache_read,
                        self.cache_write,
                    )
                    .cache_write;
                }
                rates
            }
            None => Self::rates_from(self.input, self.output, self.cache_read, self.cache_write),
        }
    }

    /// Highest rate of each bucket across base and tiers. Used for conservative
    /// holds so a tier/threshold crossing cannot under-hold.
    pub fn max_rates(&self) -> RatesMicro {
        let mut rates = self.rates_for_tier(None);
        for index in 0..self.tiers.len() {
            let tier_rates = self.rates_for_tier(Some(index));
            rates.input = rates.input.max(tier_rates.input);
            rates.output = rates.output.max(tier_rates.output);
            rates.cache_read = rates.cache_read.max(tier_rates.cache_read);
            rates.cache_write = rates.cache_write.max(tier_rates.cache_write);
        }
        rates
    }
}

fn round_div_half_up(numerator: i128, denominator: i128) -> i128 {
    if numerator >= 0 {
        (numerator + denominator / 2) / denominator
    } else {
        -((-numerator + denominator / 2) / denominator)
    }
}

fn ceil_div(numerator: i128, denominator: i128) -> i128 {
    if numerator <= 0 {
        0
    } else {
        (numerator + denominator - 1) / denominator
    }
}

fn bucket_cost(numerator: i128) -> i64 {
    round_div_half_up(numerator, MICRO_PER_USD as i128).clamp(0, i64::MAX as i128) as i64
}

/// Computes the actual credit cost for the billed buckets and returns the
/// snapshot used to settle the request. `cost` must already be validated.
pub fn quote_usage(cost: &CostInfo, usage: &TokenUsage) -> Result<PriceQuote, String> {
    cost.validate()?;
    let tier_index = cost.select_tier(usage.total_prompt());
    let rates = cost.rates_for_tier(tier_index);
    let numerator = i128::from(usage.input) * i128::from(rates.input)
        + i128::from(usage.cache_read) * i128::from(rates.cache_read)
        + i128::from(usage.cache_write) * i128::from(rates.cache_write)
        + i128::from(usage.output) * i128::from(rates.output);
    let cost_micro_usd = bucket_cost(numerator).min(MAX_COST_MICRO_USD);
    Ok(PriceQuote {
        cost_micro_usd,
        tier_index,
        price_snapshot: json!({
            "cost": cost,
            "tierIndex": tier_index,
            "usage": usage,
        }),
    })
}

fn ceil_bucket_cost(numerator: i128) -> i64 {
    ceil_div(numerator, MICRO_PER_USD as i128).clamp(0, i64::MAX as i128) as i64
}

/// Plans a request: caps the output tokens to what the available amount
/// covers and computes the hold. `min_output_tokens` is the reasoning budget
/// that must fit even if the client asked for less (or 1).
pub fn plan_request(
    cost: &CostInfo,
    model_max_output: u32,
    input_tokens_estimate: u64,
    requested_max_output: Option<u32>,
    min_output_tokens: u32,
    spendable_micro_usd: i64,
) -> Result<RequestPlan, PlanError> {
    if cost.validate().is_err() {
        return Err(PlanError::InvalidPrice);
    }
    let max_rates = cost.max_rates();
    let input_rate = max_rates
        .input
        .max(max_rates.cache_read)
        .max(max_rates.cache_write);
    let output_rate = max_rates.output;
    let input_hold = if input_rate == 0 {
        0
    } else {
        ceil_bucket_cost(i128::from(input_tokens_estimate) * i128::from(input_rate))
    };
    let model_cap = model_max_output.max(1);
    let min_out = min_output_tokens.max(1).min(model_cap);
    let min_output_cost = if output_rate == 0 {
        0
    } else {
        ceil_bucket_cost(i128::from(min_out) * i128::from(output_rate))
    };
    let required_min = input_hold.saturating_add(min_output_cost);
    let spendable = spendable_micro_usd.max(0);
    if spendable < required_min {
        return Err(PlanError::InsufficientCredits {
            required_micro_usd: required_min,
            available_micro_usd: spendable,
        });
    }
    let mut desired = requested_max_output.unwrap_or(model_cap).clamp(min_out, model_cap);
    if desired < min_out {
        desired = min_out;
    }
    let affordable = if output_rate == 0 {
        model_cap as i64
    } else {
        // `output_rate` is micro-USD per million tokens, so convert the
        // remaining micro-USD budget into tokens with MICRO_PER_USD.
        ((i128::from((spendable - input_hold).max(0)) * i128::from(MICRO_PER_USD)
            / i128::from(output_rate))
            .min(i64::MAX as i128)) as i64
    };
    let mut cap = desired.min(affordable.min(i64::from(u32::MAX)) as u32).max(min_out);
    if i64::from(cap) > affordable {
        return Err(PlanError::InsufficientCredits {
            required_micro_usd: required_min,
            available_micro_usd: spendable,
        });
    }
    loop {
        let output_hold = if output_rate == 0 {
            0
        } else {
            ceil_bucket_cost(i128::from(cap) * i128::from(output_rate))
        };
        let hold = input_hold.saturating_add(output_hold);
        if hold <= spendable {
            return Ok(RequestPlan {
                output_cap: cap,
                hold_micro_usd: hold,
                required_min_micro_usd: required_min,
                input_hold_micro_usd: input_hold,
            });
        }
        if cap <= min_out {
            return Err(PlanError::InsufficientCredits {
                required_micro_usd: input_hold.saturating_add(output_hold),
                available_micro_usd: spendable,
            });
        }
        cap -= 1;
    }
}

/// One model row joined with its synced price.
#[derive(Debug, Clone)]
pub struct ModelRow {
    pub public_id: String,
    pub upstream: String,
    pub upstream_model: String,
    pub display_name: String,
    pub family: String,
    pub protocols: Vec<String>,
    pub reasoning: bool,
    pub reasoning_options: Value,
    pub attachment: bool,
    pub modalities: Value,
    pub context_window: u32,
    pub max_output: u32,
    pub description: Option<String>,
    pub tags: Vec<String>,
    pub status: String,
    pub cost: CostInfo,
}

impl ModelRow {
    pub fn to_public_json(&self) -> Value {
        let modalities = if self.modalities.is_object() {
            self.modalities.clone()
        } else {
            json!({ "input": ["text"], "output": ["text"] })
        };
        let reasoning_options = if self.reasoning_options.is_array() {
            self.reasoning_options.clone()
        } else {
            json!([])
        };
        json!({
            "id": self.public_id,
            "name": self.display_name,
            "family": self.family,
            "protocols": self.protocols,
            "reasoning": self.reasoning,
            "reasoningOptions": reasoning_options,
            "attachment": self.attachment,
            "modalities": modalities,
            "contextWindow": self.context_window,
            "maxOutput": self.max_output,
            "cost": self.cost,
            "description": self.description,
            "tags": self.tags,
            "status": self.status,
            "upstreamProvider": self.upstream,
        })
    }

    pub fn supports_protocol(&self, protocol: &str) -> bool {
        self.protocols.iter().any(|item| item == protocol)
    }
}

#[derive(Debug, Clone, Default)]
pub struct ModelRegistry {
    models: Vec<ModelRow>,
    index: HashMap<String, usize>,
}

impl ModelRegistry {
    pub fn from_rows(rows: Vec<ModelRow>) -> Self {
        let index = rows
            .iter()
            .enumerate()
            .map(|(idx, row)| (row.public_id.clone(), idx))
            .collect();
        Self {
            models: rows,
            index,
        }
    }

    pub async fn load_enabled(pool: &PgPool) -> anyhow::Result<Self> {
        let rows = sqlx::query(
            "SELECT m.public_id, m.upstream, m.upstream_model, m.display_name, m.family,
                    m.protocols, m.reasoning, m.reasoning_options, m.attachment, m.modalities,
                    m.context_window, m.max_output, m.description, m.tags, m.status, p.cost
               FROM upstream_models m
               JOIN model_prices p ON p.public_id = m.public_id
              WHERE m.enabled = TRUE
              ORDER BY m.upstream, m.display_name, m.public_id",
        )
        .fetch_all(pool)
        .await?;
        let mut models = Vec::with_capacity(rows.len());
        for row in rows {
            let cost_value: Value = row.try_get("cost")?;
            let cost: CostInfo = match serde_json::from_value::<CostInfo>(cost_value) {
                Ok(cost) if cost.validate().is_ok() => cost,
                _ => {
                    tracing::warn!(
                        model = %row.try_get::<String, _>("public_id").unwrap_or_default(),
                        "modelo ignorado: preço sincronizado inválido"
                    );
                    continue;
                }
            };
            models.push(ModelRow {
                public_id: row.try_get("public_id")?,
                upstream: row.try_get("upstream")?,
                upstream_model: row.try_get("upstream_model")?,
                display_name: row.try_get("display_name")?,
                family: row.try_get("family")?,
                protocols: row.try_get("protocols")?,
                reasoning: row.try_get("reasoning")?,
                reasoning_options: row.try_get("reasoning_options")?,
                attachment: row.try_get("attachment")?,
                modalities: row.try_get("modalities")?,
                context_window: row.try_get::<i32, _>("context_window")? as u32,
                max_output: row.try_get::<i32, _>("max_output")? as u32,
                description: row.try_get("description")?,
                tags: row.try_get("tags")?,
                status: row.try_get("status")?,
                cost,
            });
        }
        Ok(Self::from_rows(models))
    }

    pub fn get(&self, public_id: &str) -> Option<&ModelRow> {
        self.index.get(public_id).and_then(|idx| self.models.get(*idx))
    }

    pub fn models(&self) -> &[ModelRow] {
        &self.models
    }

    pub fn is_empty(&self) -> bool {
        self.models.is_empty()
    }

    pub fn public_models_json(&self) -> Vec<Value> {
        self.models.iter().map(ModelRow::to_public_json).collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn cost(input: f64, output: f64) -> CostInfo {
        CostInfo {
            input,
            output,
            cache_read: Some(input / 10.0),
            cache_write: Some(input * 1.25),
            tiers: vec![],
        }
    }

    #[test]
    fn quote_uses_buckets_and_rounds_half_up() {
        // $3/MTok input = 3 micro-USD/token, $15/MTok output = 15 micro/token.
        let price = cost(3.0, 15.0);
        let quote = quote_usage(
            &price,
            &TokenUsage {
                input: 1000,
                cache_read: 0,
                cache_write: 0,
                output: 100,
            },
        )
        .unwrap();
        assert_eq!(quote.cost_micro_usd, 3000 + 1500);
        assert_eq!(quote.tier_index, None);
        let quote = quote_usage(
            &price,
            &TokenUsage {
                input: 1,
                cache_read: 1,
                cache_write: 0,
                output: 0,
            },
        )
        .unwrap();
        // 3 + 0.3 micro -> 3 (round half up); with 2 cached: 3 + 0.6 -> 4.
        assert_eq!(quote.cost_micro_usd, 3);
        let quote = quote_usage(
            &price,
            &TokenUsage {
                input: 1,
                cache_read: 2,
                cache_write: 0,
                output: 0,
            },
        )
        .unwrap();
        assert_eq!(quote.cost_micro_usd, 4);
    }

    #[test]
    fn context_tier_applies_when_prompt_exceeds_threshold() {
        let mut price = cost(2.0, 10.0);
        price.tiers.push(PriceTier {
            input: 4.0,
            output: 20.0,
            cache_read: None,
            cache_write: None,
            tier: TierRule {
                kind: "context".into(),
                size: 200_000,
            },
        });
        let under = quote_usage(
            &price,
            &TokenUsage {
                input: 200_000,
                output: 0,
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(under.tier_index, None);
        assert_eq!(under.cost_micro_usd, 400_000);
        let over = quote_usage(
            &price,
            &TokenUsage {
                input: 200_001,
                output: 100,
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(over.tier_index, Some(0));
        // 200_001 * 4 + 100 * 20 = 800_004 + 2_000 = 802_004 micro-USD.
        assert_eq!(over.cost_micro_usd, 802_004);
        let snapshot = over.price_snapshot;
        assert_eq!(snapshot["tierIndex"], 0);
    }

    #[test]
    fn plan_caps_output_to_affordable_tokens_and_holds_worst_case() {
        // Input $1/MTok, output $10/MTok; available $0.002 (2000 micro).
        let price = CostInfo {
            input: 1.0,
            output: 10.0,
            cache_read: None,
            cache_write: None,
            tiers: vec![],
        };
        // Input estimate 1000 tokens = 1000 micro; remaining 1000 micro buys 100 output tokens.
        let plan = plan_request(&price, 8192, 1000, Some(4096), 1, 2000).unwrap();
        assert_eq!(plan.output_cap, 100);
        assert_eq!(plan.input_hold_micro_usd, 1000);
        assert_eq!(plan.hold_micro_usd, 2000);
    }

    #[test]
    fn plan_rejects_when_minimum_does_not_fit() {
        let price = CostInfo {
            input: 3.0,
            output: 15.0,
            cache_read: None,
            cache_write: None,
            tiers: vec![],
        };
        // 1000 input tokens = 3000 micro; min output 100 = 1500; total 4500 > 4000.
        let error = plan_request(&price, 4096, 1000, None, 100, 4000).unwrap_err();
        assert_eq!(
            error,
            PlanError::InsufficientCredits {
                required_micro_usd: 4500,
                available_micro_usd: 4000
            }
        );
    }

    #[test]
    fn plan_respects_thinking_budget_and_uses_max_tier_rate_for_holds() {
        let mut price = cost(1.0, 10.0);
        price.tiers.push(PriceTier {
            input: 2.0,
            output: 20.0,
            cache_read: None,
            cache_write: None,
            tier: TierRule {
                kind: "context".into(),
                size: 1000,
            },
        });
        // At max rates: input 2 micro/token, output 20 micro/token.
        // 500 input -> 1000 micro; available 5000; remaining 4000 -> 200 output tokens.
        let plan = plan_request(&price, 4096, 500, Some(4096), 128, 5000).unwrap();
        assert_eq!(plan.output_cap, 200);
        assert_eq!(plan.hold_micro_usd, 5000);
        // If thinking budget needs 300 tokens (6000 micro) it must be rejected, not capped.
        assert!(plan_request(&price, 4096, 500, Some(4096), 300, 5000).is_err());
    }

    #[test]
    fn free_model_has_zero_cost() {
        let price = CostInfo::default();
        let plan = plan_request(&price, 1000, 10_000, None, 1, 0).unwrap();
        assert_eq!(plan.output_cap, 1000);
        assert_eq!(plan.hold_micro_usd, 0);
        let quote = quote_usage(
            &price,
            &TokenUsage {
                input: 100,
                output: 100,
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(quote.cost_micro_usd, 0);
    }
}
