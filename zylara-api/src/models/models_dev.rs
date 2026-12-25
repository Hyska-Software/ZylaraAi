//! models.dev catalog reader.
//!
//! Prices and capabilities for the API-key providers come from the same public
//! feed the desktop app uses when it builds its bundled catalog:
//! `scripts/sync-catalog.mjs` downloads `https://models.dev/api.json` and
//! `scripts/build-catalog.mjs` maps its provider buckets to catalog models.
//! Availability still comes from each upstream's official models API; this
//! module reads the models.dev snapshot keyed by provider bucket (`openai`,
//! `anthropic`, `google`, `deepseek`, `moonshotai`).

use std::collections::HashMap;
use std::time::Duration;

use anyhow::{bail, Context, Result};
use serde_json::{json, Value};

use crate::models::registry::CostInfo;
use crate::models::upstreams::parse_cost_entry;

/// Same default URL as `MODELS_DEV_URL` in `scripts/catalog-sources.mjs`.
pub const DEFAULT_MODELS_DEV_URL: &str = "https://models.dev/api.json";

/// One models.dev model entry, normalized to what the synced catalog stores.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct ModelsDevModel {
    pub name: Option<String>,
    pub description: Option<String>,
    pub cost: Option<CostInfo>,
    pub context_window: Option<u32>,
    pub max_output: Option<u32>,
    pub reasoning: Option<bool>,
    pub reasoning_options: Option<Value>,
    pub attachment: Option<bool>,
    pub modalities: Option<Value>,
}

impl ModelsDevModel {
    /// Mirrors `chatModelEntries` in `scripts/build-catalog.mjs`: entries whose
    /// declared outputs contain no text are not chat models.
    pub fn speaks_text(&self) -> bool {
        let Some(outputs) = self
            .modalities
            .as_ref()
            .and_then(|modalities| modalities.get("output"))
            .and_then(Value::as_array)
        else {
            return true;
        };
        outputs.is_empty() || outputs.iter().any(|value| value.as_str() == Some("text"))
    }
}

/// Parsed `models.dev/api.json` document.
#[derive(Debug, Clone, Default)]
pub struct ModelsDevCatalog {
    source_url: String,
    providers: HashMap<String, HashMap<String, ModelsDevModel>>,
}

impl ModelsDevCatalog {
    pub fn source_url(&self) -> &str {
        &self.source_url
    }

    pub fn provider(&self, provider: &str) -> Option<&HashMap<String, ModelsDevModel>> {
        self.providers.get(provider)
    }

    pub fn model(&self, provider: &str, model_id: &str) -> Option<&ModelsDevModel> {
        self.provider(provider)
            .and_then(|bucket| bucket.get(model_id))
    }

    pub fn provider_count(&self) -> usize {
        self.providers.len()
    }
}

fn truncate(value: &str, max: usize) -> String {
    let trimmed = value.trim();
    if trimmed.chars().count() <= max {
        trimmed.to_string()
    } else {
        format!("{}…", trimmed.chars().take(max).collect::<String>())
    }
}

/// Downloads and parses the models.dev catalog (no credentials, like the app).
pub async fn fetch_models_dev(http: &reqwest::Client, url: &str) -> Result<ModelsDevCatalog> {
    let url = url.trim();
    let response = http
        .get(url)
        .timeout(Duration::from_secs(60))
        .header("accept", "application/json")
        .send()
        .await
        .with_context(|| format!("falha ao buscar {url}"))?;
    let status = response.status();
    let text = crate::models::read_limited_text(response, crate::models::MAX_FEED_BYTES)
        .await
        .unwrap_or_default();
    if !status.is_success() {
        bail!(
            "models.dev retornou HTTP {} para {url}: {}",
            status.as_u16(),
            truncate(&text, 200)
        );
    }
    let document: Value = serde_json::from_str(&text)
        .with_context(|| format!("{url} não retornou JSON válido"))?;
    parse_models_dev_document(&document, url)
}

/// Parses the provider buckets of a models.dev document. Providers without
/// models are ignored; a document without any model is rejected.
pub fn parse_models_dev_document(document: &Value, source_url: &str) -> Result<ModelsDevCatalog> {
    let object = document
        .as_object()
        .context("models.dev: documento não é um objeto JSON")?;
    let mut providers = HashMap::new();
    for (provider_key, provider) in object {
        let Some(models) = provider.get("models").and_then(Value::as_object) else {
            continue;
        };
        let mut bucket = HashMap::new();
        for (key, entry) in models {
            let Some(entry_object) = entry.as_object() else {
                continue;
            };
            let id = entry_object
                .get("id")
                .and_then(Value::as_str)
                .map(str::trim)
                .filter(|id| !id.is_empty())
                .unwrap_or_else(|| key.trim());
            if id.is_empty() {
                continue;
            }
            bucket.insert(id.to_string(), parse_models_dev_model(entry));
        }
        if !bucket.is_empty() {
            providers.insert(provider_key.clone(), bucket);
        }
    }
    if providers.is_empty() {
        bail!("models.dev sem provedores com modelos");
    }
    Ok(ModelsDevCatalog {
        source_url: source_url.to_string(),
        providers,
    })
}

fn parse_models_dev_model(entry: &Value) -> ModelsDevModel {
    let Some(object) = entry.as_object() else {
        return ModelsDevModel::default();
    };
    let text = |key: &str| {
        object
            .get(key)
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|value| !value.is_empty())
            .map(str::to_string)
    };
    let limit = object.get("limit").and_then(Value::as_object);
    let limit_value = |key: &str| {
        limit
            .and_then(|limit| limit.get(key))
            .and_then(Value::as_u64)
            .filter(|value| *value > 0 && *value <= u32::MAX as u64)
            .map(|value| value as u32)
    };
    ModelsDevModel {
        name: text("name"),
        description: text("description"),
        cost: parse_cost_entry(entry),
        context_window: limit_value("context"),
        max_output: limit_value("output"),
        reasoning: object.get("reasoning").and_then(Value::as_bool),
        reasoning_options: object
            .get("reasoning_options")
            .and_then(sanitize_reasoning_options),
        attachment: object.get("attachment").and_then(Value::as_bool),
        modalities: object.get("modalities").and_then(sanitize_modalities),
    }
}

/// Keeps only the option shapes the desktop catalog understands (`toggle`,
/// `effort { values }`, `budget_tokens { min?, max? }`) so the app can
/// deserialize `GET /v1/models`. Mirrors `sanitizeReasoningOptions` in
/// `scripts/build-catalog.mjs` (negative or oversized budget limits dropped).
fn sanitize_reasoning_options(value: &Value) -> Option<Value> {
    let items = value.as_array()?;
    let mut options = Vec::new();
    for item in items {
        let Some(object) = item.as_object() else {
            continue;
        };
        let Some(kind) = object.get("type").and_then(Value::as_str) else {
            continue;
        };
        match kind {
            "toggle" => options.push(json!({ "type": "toggle" })),
            "effort" => {
                let values: Vec<&str> = object
                    .get("values")
                    .and_then(Value::as_array)
                    .map(|values| {
                        values
                            .iter()
                            .filter_map(Value::as_str)
                            .filter(|value| !value.is_empty())
                            .collect()
                    })
                    .unwrap_or_default();
                if !values.is_empty() {
                    options.push(json!({ "type": "effort", "values": values }));
                }
            }
            "budget_tokens" => {
                let mut next = serde_json::Map::new();
                next.insert("type".to_string(), json!("budget_tokens"));
                for key in ["min", "max"] {
                    if let Some(number) = object
                        .get(key)
                        .and_then(Value::as_u64)
                        .filter(|number| *number <= u32::MAX as u64)
                    {
                        next.insert(key.to_string(), json!(number));
                    }
                }
                options.push(Value::Object(next));
            }
            _ => {}
        }
    }
    Some(Value::Array(options))
}

fn string_list(value: Option<&Value>) -> Vec<String> {
    value
        .and_then(Value::as_array)
        .map(|items| {
            items
                .iter()
                .filter_map(Value::as_str)
                .map(str::trim)
                .filter(|item| !item.is_empty())
                .map(str::to_string)
                .collect()
        })
        .unwrap_or_default()
}

fn sanitize_modalities(value: &Value) -> Option<Value> {
    let object = value.as_object()?;
    let input = string_list(object.get("input"));
    let output = string_list(object.get("output"));
    if input.is_empty() && output.is_empty() {
        return None;
    }
    Some(json!({ "input": input, "output": output }))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn document() -> Value {
        json!({
            "openai": {
                "id": "openai",
                "models": {
                    "gpt-tiers": {
                        "id": "gpt-tiers",
                        "name": "GPT Tiers",
                        "description": "Modelo com tiers",
                        "cost": {
                            "input": 8,
                            "output": 40,
                            "cache_read": 0.4,
                            "cache_write": 10,
                            "tiers": [{
                                "input": 16,
                                "output": 60,
                                "cache_read": 0.8,
                                "cache_write": 20,
                                "tier": { "type": "context", "size": 272000 }
                            }],
                            "context_over_200k": { "input": 16, "output": 60 }
                        },
                        "limit": { "context": 1050000, "output": 128000 },
                        "reasoning": true,
                        "reasoning_options": [
                            { "type": "effort", "values": ["low", "high"] },
                            { "type": "budget_tokens", "min": -1, "max": 32768 },
                            { "type": "future_option", "values": ["x"] }
                        ],
                        "attachment": true,
                        "modalities": { "input": ["text", "image", "pdf"], "output": ["text"] }
                    },
                    "gpt-legacy": {
                        "cost": {
                            "input": 1,
                            "output": 10,
                            "context_over_200k": { "input": 2, "output": 20 }
                        }
                    },
                    "gpt-tts": {
                        "cost": { "input": 1, "output": 10 },
                        "modalities": { "input": ["text"], "output": ["audio"] }
                    },
                    "gpt-unpriced": { "name": "Sem preço" }
                }
            },
            "moonshotai": {
                "models": {
                    "kimi-k3": { "cost": { "input": 3, "output": 15 } }
                }
            }
        })
    }

    #[test]
    fn parses_provider_buckets_costs_and_capabilities() {
        let catalog = parse_models_dev_document(&document(), "https://models.dev/api.json")
            .expect("documento válido");
        assert_eq!(catalog.source_url(), "https://models.dev/api.json");
        assert_eq!(catalog.provider_count(), 2);

        let model = catalog.model("openai", "gpt-tiers").expect("gpt-tiers");
        let cost = model.cost.as_ref().expect("cost");
        assert_eq!(cost.input, 8.0);
        assert_eq!(cost.output, 40.0);
        assert_eq!(cost.cache_read, Some(0.4));
        assert_eq!(cost.cache_write, Some(10.0));
        assert_eq!(cost.tiers.len(), 1);
        assert_eq!(cost.tiers[0].tier.size, 272_000);
        assert_eq!(cost.tiers[0].input, 16.0);
        assert_eq!(model.name.as_deref(), Some("GPT Tiers"));
        assert_eq!(model.description.as_deref(), Some("Modelo com tiers"));
        assert_eq!(model.context_window, Some(1_050_000));
        assert_eq!(model.max_output, Some(128_000));
        assert_eq!(model.reasoning, Some(true));
        assert_eq!(model.attachment, Some(true));
        assert_eq!(
            model.modalities,
            Some(json!({ "input": ["text", "image", "pdf"], "output": ["text"] }))
        );

        let moonshot = catalog.model("moonshotai", "kimi-k3").expect("kimi-k3");
        assert_eq!(moonshot.cost.as_ref().map(|cost| cost.input), Some(3.0));
        assert!(catalog.model("anthropic", "kimi-k3").is_none());
        assert_eq!(catalog.provider("missing"), None);

        let unpriced = catalog.model("openai", "gpt-unpriced").expect("gpt-unpriced");
        assert!(unpriced.cost.is_none());
        assert_eq!(unpriced.name.as_deref(), Some("Sem preço"));
    }

    #[test]
    fn legacy_context_over_200k_becomes_a_tier_only_without_tiers() {
        let catalog = parse_models_dev_document(&document(), "memory").expect("documento");
        let legacy = catalog.model("openai", "gpt-legacy").expect("gpt-legacy");
        let cost = legacy.cost.as_ref().expect("cost");
        assert_eq!(cost.input, 1.0);
        assert_eq!(cost.tiers.len(), 1);
        assert_eq!(cost.tiers[0].tier.kind, "context");
        assert_eq!(cost.tiers[0].tier.size, 200_000);
        assert_eq!(cost.tiers[0].input, 2.0);
        assert_eq!(cost.tiers[0].output, 20.0);

        let tiers = catalog.model("openai", "gpt-tiers").expect("gpt-tiers");
        assert_eq!(tiers.cost.as_ref().expect("cost").tiers.len(), 1);
    }

    #[test]
    fn sanitizes_reasoning_options_and_text_output() {
        let catalog = parse_models_dev_document(&document(), "memory").expect("documento");
        let model = catalog.model("openai", "gpt-tiers").expect("gpt-tiers");
        assert_eq!(
            model.reasoning_options,
            Some(json!([
                { "type": "effort", "values": ["low", "high"] },
                { "type": "budget_tokens", "max": 32768 }
            ]))
        );
        assert!(model.speaks_text());
        let tts = catalog.model("openai", "gpt-tts").expect("gpt-tts");
        assert!(!tts.speaks_text());
        assert!(ModelsDevModel::default().speaks_text());
    }

    #[test]
    fn rejects_documents_without_providers_or_models() {
        assert!(parse_models_dev_document(&json!([]), "memory").is_err());
        assert!(parse_models_dev_document(&json!({}), "memory").is_err());
        assert!(parse_models_dev_document(&json!({ "openai": { "models": {} } }), "memory").is_err());
    }
}
