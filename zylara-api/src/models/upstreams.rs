//! Upstream catalog fetchers. Models (availability) come from each provider's
//! official models API. Prices and capabilities come from the models.dev
//! catalog — the same source the app uses for its API-key providers — and the
//! models API inline `cost`/`pricing` metadata is only a fallback when
//! models.dev has no entry for a model. No price is ever hardcoded in this crate.

use anyhow::{bail, Context, Result};
use serde_json::{json, Map, Value};

use crate::config::UpstreamConfig;
use crate::models::models_dev::ModelsDevCatalog;
use crate::models::registry::{CostInfo, PriceTier, TierRule};

#[derive(Debug, Clone)]
pub struct SyncedModel {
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
    pub raw: Value,
    pub price_source: String,
}

#[derive(Debug, Clone)]
pub struct UpstreamFetch {
    pub models: Vec<SyncedModel>,
    pub source_urls: Vec<String>,
    pub models_seen: usize,
    pub prices_seen: usize,
}

struct Candidate {
    id: String,
    /// Explicit name from the upstream response; `None` falls back to the
    /// models.dev name and then to a prettified id.
    display_name: Option<String>,
    context_window: Option<u32>,
    max_output: Option<u32>,
    reasoning: Option<bool>,
    reasoning_options: Option<Value>,
    attachment: Option<bool>,
    modalities: Option<Value>,
    description: Option<String>,
    tags: Vec<String>,
    status: String,
    inline_cost: Option<CostInfo>,
    raw: Value,
}

fn apply_auth(
    request: reqwest::RequestBuilder,
    upstream: &UpstreamConfig,
    api_key: &str,
) -> reqwest::RequestBuilder {
    match upstream.id.as_str() {
        "anthropic" => request
            .header("x-api-key", api_key)
            .header("anthropic-version", "2023-06-01"),
        "google" => request.header("x-goog-api-key", api_key),
        _ => request.header("authorization", format!("Bearer {api_key}")),
    }
}

fn origin_of(raw: &str) -> Option<(String, String, Option<u16>)> {
    let url = url::Url::parse(raw).ok()?;
    Some((
        url.scheme().to_string(),
        url.host_str()?.to_string(),
        url.port_or_known_default(),
    ))
}

async fn fetch_json(
    http: &reqwest::Client,
    url: &str,
    upstream: &UpstreamConfig,
    api_key: &str,
) -> Result<Value> {
    let same_origin = origin_of(url).is_some() && origin_of(url) == origin_of(&upstream.models_url);
    let mut request = http.get(url).header("accept", "application/json");
    if same_origin {
        request = apply_auth(request, upstream, api_key);
    }
    let response = request
        .send()
        .await
        .with_context(|| format!("falha ao buscar {url}"))?;
    let status = response.status();
    let text = response.text().await.unwrap_or_default();
    if !status.is_success() {
        bail!(
            "fonte oficial retornou HTTP {} para {}: {}",
            status.as_u16(),
            url,
            truncate(&text, 200)
        );
    }
    serde_json::from_str::<Value>(&text)
        .with_context(|| format!("{url} não retornou JSON válido (fonte oficial precisa ser JSON)"))
}

fn truncate(value: &str, max: usize) -> String {
    let trimmed = value.trim();
    if trimmed.chars().count() <= max {
        trimmed.to_string()
    } else {
        format!("{}…", trimmed.chars().take(max).collect::<String>())
    }
}

fn f64_value(value: &Value) -> Option<f64> {
    match value {
        Value::Number(number) => number.as_f64(),
        Value::String(text) => text.trim().parse::<f64>().ok(),
        _ => None,
    }
}

fn f64_field(object: &Map<String, Value>, keys: &[&str]) -> Option<f64> {
    keys.iter().find_map(|key| object.get(*key).and_then(f64_value))
}

fn u32_field(object: &Map<String, Value>, keys: &[&str]) -> Option<u32> {
    f64_field(object, keys)
        .filter(|value| *value >= 0.0 && *value <= u32::MAX as f64)
        .map(|value| value.round() as u32)
}

fn parse_tier(value: &Value) -> Option<PriceTier> {
    let object = value.as_object()?;
    let input = f64_field(object, &["input", "input_per_mtok", "inputPerMtok"])?;
    let output = f64_field(object, &["output", "output_per_mtok", "outputPerMtok"])?;
    let cache_read = f64_field(object, &["cache_read", "cacheRead"]);
    let cache_write = f64_field(object, &["cache_write", "cacheWrite"]);
    let rule = object
        .get("tier")
        .or_else(|| object.get("threshold"))
        .and_then(Value::as_object);
    let size = rule.and_then(|rule| u64_field(rule, &["size", "threshold", "tokens"]))
        .or_else(|| u64_field(object, &["size", "threshold", "threshold_tokens"]))?;
    let kind = rule
        .and_then(|rule| rule.get("type").and_then(Value::as_str))
        .unwrap_or("context")
        .to_string();
    Some(PriceTier {
        input,
        output,
        cache_read,
        cache_write,
        tier: TierRule { kind, size },
    })
}

fn u64_field(object: &Map<String, Value>, keys: &[&str]) -> Option<u64> {
    f64_field(object, keys)
        .filter(|value| *value >= 0.0 && *value <= u64::MAX as f64)
        .map(|value| value.round() as u64)
}

/// Parses one price object (`input`, `output`, optional cache rates/tiers).
pub fn parse_cost_value(value: &Value) -> Option<CostInfo> {
    let object = value.as_object()?;
    let nested = object
        .get("cost")
        .or_else(|| object.get("pricing"))
        .and_then(Value::as_object);
    let source = nested.unwrap_or(object);
    let input = f64_field(source, &["input", "input_per_mtok", "inputPerMtok", "prompt"])?;
    let output = f64_field(source, &["output", "output_per_mtok", "outputPerMtok", "completion"])?;
    let cache_read = f64_field(
        source,
        &["cache_read", "cache_read_per_mtok", "cacheRead", "cached_input"],
    );
    let cache_write = f64_field(
        source,
        &["cache_write", "cache_write_per_mtok", "cacheWrite", "cache_creation"],
    );
    let tiers = source
        .get("tiers")
        .and_then(Value::as_array)
        .map(|items| items.iter().filter_map(parse_tier).collect::<Vec<_>>())
        .unwrap_or_default();
    let cost = CostInfo {
        input,
        output,
        cache_read,
        cache_write,
        tiers,
    };
    cost.validate().ok()?;
    Some(cost)
}

/// Parses a models.dev `cost` object (also used for inline `cost`/`pricing` in
/// upstream responses). Besides `input`/`output`/cache rates and `tiers`, the
/// legacy `context_over_200k` shape from models.dev becomes a 200k context tier
/// when `tiers` is absent.
pub fn parse_cost_entry(entry: &Value) -> Option<CostInfo> {
    let object = entry.as_object()?;
    let nested = object
        .get("cost")
        .or_else(|| object.get("pricing"))
        .and_then(Value::as_object);
    let source = nested.unwrap_or(object);
    let mut cost = parse_cost_value(entry)?;
    if cost.tiers.is_empty() {
        if let Some(legacy) = source.get("context_over_200k").and_then(Value::as_object) {
            let mut tier = legacy.clone();
            tier.insert(
                "tier".to_string(),
                json!({ "type": "context", "size": 200_000u64 }),
            );
            if let Some(parsed) = parse_tier(&Value::Object(tier)) {
                cost.tiers.push(parsed);
                if cost.validate().is_err() {
                    return None;
                }
            }
        }
    }
    Some(cost)
}

fn inline_cost_from(item: &Map<String, Value>) -> Option<CostInfo> {
    let cost = item.get("cost").or_else(|| item.get("pricing"))?;
    let wrapper = json!({ "cost": cost });
    parse_cost_value(&wrapper)
}

fn family_for(upstream: &str, id: &str) -> String {
    let lower = id.to_ascii_lowercase();
    if lower.contains("claude") {
        "claude".into()
    } else if lower.contains("gpt") || lower.starts_with("o1") || lower.starts_with("o3") || lower.starts_with("o4") || lower.starts_with("chatgpt") {
        "gpt".into()
    } else if lower.contains("gemini") {
        "gemini".into()
    } else if lower.contains("deepseek") {
        "deepseek".into()
    } else if lower.contains("kimi") || lower.contains("moonshot") {
        "kimi".into()
    } else {
        upstream.to_string()
    }
}

fn default_context(family: &str) -> u32 {
    match family {
        "claude" | "gpt" => 200_000,
        "gemini" => 1_000_000,
        "deepseek" => 128_000,
        "kimi" => 128_000,
        _ => 128_000,
    }
}

fn default_max_output(family: &str) -> u32 {
    match family {
        "claude" => 64_000,
        "gpt" => 32_000,
        "gemini" => 65_536,
        "deepseek" => 64_000,
        "kimi" => 32_000,
        _ => 16_384,
    }
}

fn reasoning_options(family: &str, reasoning: bool) -> Value {
    if !reasoning {
        return json!([]);
    }
    match family {
        "claude" => json!([
            { "type": "toggle" },
            { "type": "effort", "values": ["low", "medium", "high", "xhigh", "max"] }
        ]),
        "gpt" => json!([
            { "type": "effort", "values": ["none", "low", "medium", "high", "xhigh", "max"] }
        ]),
        "gemini" => json!([
            { "type": "effort", "values": ["low", "medium", "high"] }
        ]),
        "deepseek" => json!([
            { "type": "toggle" },
            { "type": "effort", "values": ["low", "high", "max"] }
        ]),
        "kimi" => json!([
            { "type": "toggle" },
            { "type": "effort", "values": ["low", "high", "max"] }
        ]),
        _ => json!([{ "type": "toggle" }]),
    }
}

fn modalities_for(family: &str) -> (bool, Value) {
    match family {
        "claude" => (
            true,
            json!({ "input": ["text", "image", "pdf"], "output": ["text"] }),
        ),
        "gpt" => (
            true,
            json!({ "input": ["text", "image", "pdf"], "output": ["text"] }),
        ),
        "gemini" => (
            true,
            json!({ "input": ["text", "image", "pdf"], "output": ["text"] }),
        ),
        "kimi" => (
            true,
            json!({ "input": ["text", "image"], "output": ["text"] }),
        ),
        _ => (false, json!({ "input": ["text"], "output": ["text"] })),
    }
}

fn is_chat_model(upstream: &str, id: &str) -> bool {
    let lower = id.to_ascii_lowercase();
    let excluded = [
        "embed", "whisper", "tts", "dall-e", "moderation", "audio", "realtime", "transcribe",
        "image", "sora", "rerank", "search", "babbage", "davinci", "guard", "computer-use",
    ];
    if excluded.iter().any(|word| lower.contains(word)) {
        return false;
    }
    match upstream {
        "openai" => {
            lower.starts_with("gpt-")
                || lower.starts_with("o1")
                || lower.starts_with("o3")
                || lower.starts_with("o4")
                || lower.starts_with("chatgpt-")
        }
        "deepseek" => lower.contains("deepseek"),
        "moonshot" => {
            lower.contains("kimi")
                || lower.contains("moonshot")
                || lower.starts_with("k2")
                || lower.starts_with("k3")
        }
        _ => true,
    }
}

fn parse_openai_like(upstream: &str, document: &Value) -> Vec<Candidate> {
    let mut candidates = Vec::new();
    let items = document
        .get("data")
        .and_then(Value::as_array)
        .or_else(|| document.as_array())
        .cloned()
        .unwrap_or_default();
    for item in items {
        let Some(object) = item.as_object() else { continue };
        let Some(id) = object
            .get("id")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|id| !id.is_empty())
        else {
            continue;
        };
        if !is_chat_model(upstream, id) {
            continue;
        }
        let family = family_for(upstream, id);
        let lower = id.to_ascii_lowercase();
        let default_reasoning = match family.as_str() {
            "deepseek" | "kimi" => true,
            "gpt" => {
                lower.contains("gpt-5")
                    || lower.contains("gpt-6")
                    || lower.starts_with("o1")
                    || lower.starts_with("o3")
                    || lower.starts_with("o4")
            }
            _ => false,
        };
        let reasoning = object
            .get("reasoning")
            .and_then(Value::as_bool)
            .unwrap_or(default_reasoning);
        let (default_attachment, default_modalities) = modalities_for(&family);
        let display = object
            .get("display_name")
            .or_else(|| object.get("displayName"))
            .or_else(|| object.get("name"))
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|name| !name.is_empty() && *name != id)
            .map(str::to_string);
        let inline_cost = inline_cost_from(object);
        candidates.push(Candidate {
            id: id.to_string(),
            display_name: display,
            context_window: u32_field(
                object,
                &["context_window", "contextWindow", "context_length", "max_input_tokens"],
            ),
            max_output: u32_field(
                object,
                &["max_output_tokens", "maxOutputTokens", "max_tokens", "output_token_limit"],
            ),
            reasoning: Some(reasoning),
            reasoning_options: object
                .get("reasoning_options")
                .or_else(|| object.get("reasoningOptions"))
                .cloned()
                .or_else(|| Some(reasoning_options(&family, reasoning))),
            attachment: Some(
                object
                    .get("attachment")
                    .and_then(Value::as_bool)
                    .unwrap_or(default_attachment),
            ),
            modalities: object
                .get("modalities")
                .cloned()
                .or(Some(default_modalities)),
            description: object
                .get("description")
                .and_then(Value::as_str)
                .map(str::to_string),
            tags: Vec::new(),
            status: if object.get("deprecated").and_then(Value::as_bool) == Some(true) {
                "unavailable".into()
            } else {
                "stable".into()
            },
            inline_cost,
            raw: item,
        });
    }
    candidates
}

fn parse_anthropic(document: &Value) -> Vec<Candidate> {
    let mut candidates = Vec::new();
    let items = document
        .get("data")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();
    for item in items {
        let Some(object) = item.as_object() else { continue };
        let Some(id) = object
            .get("id")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|id| !id.is_empty())
        else {
            continue;
        };
        if object.get("lifecycle").and_then(Value::as_str) == Some("retired") {
            continue;
        }
        let capabilities = object.get("capabilities");
        let thinking = capabilities
            .and_then(|c| c.pointer("/thinking/supported"))
            .and_then(Value::as_bool)
            .unwrap_or(true);
        let mut efforts: Vec<String> = capabilities
            .and_then(|c| c.get("effort"))
            .and_then(Value::as_object)
            .map(|efforts| {
                efforts
                    .iter()
                    .filter(|(name, entry)| {
                        name.as_str() != "supported"
                            && entry.get("supported").and_then(Value::as_bool) == Some(true)
                    })
                    .map(|(name, _)| name.clone())
                    .collect()
            })
            .unwrap_or_default();
        let order = ["none", "minimal", "low", "medium", "high", "xhigh", "max"];
        efforts.sort_by_key(|value| {
            (
                order.iter().position(|known| known == value).unwrap_or(order.len()),
                value.clone(),
            )
        });
        let mut options: Vec<Value> = Vec::new();
        if thinking {
            options.push(json!({ "type": "toggle" }));
        }
        if !efforts.is_empty() {
            options.push(json!({ "type": "effort", "values": efforts }));
        }
        let image = capabilities
            .and_then(|c| c.pointer("/image_input/supported"))
            .and_then(Value::as_bool)
            .unwrap_or(false);
        let pdf = capabilities
            .and_then(|c| c.pointer("/pdf_input/supported"))
            .and_then(Value::as_bool)
            .unwrap_or(false);
        let mut input = vec!["text"];
        if image {
            input.push("image");
        }
        if pdf {
            input.push("pdf");
        }
        let inline_cost = inline_cost_from(object);
        candidates.push(Candidate {
            id: id.to_string(),
            display_name: object
                .get("display_name")
                .and_then(Value::as_str)
                .map(str::trim)
                .filter(|name| !name.is_empty())
                .map(str::to_string),
            context_window: u32_field(object, &["max_input_tokens", "context_window"]),
            max_output: u32_field(object, &["max_tokens", "max_output_tokens"]),
            reasoning: Some(thinking || !options.is_empty()),
            reasoning_options: Some(Value::Array(options)),
            attachment: Some(image || pdf),
            modalities: Some(json!({ "input": input, "output": ["text"] })),
            description: None,
            tags: Vec::new(),
            status: if object.get("lifecycle").and_then(Value::as_str) == Some("deprecated") {
                "beta".into()
            } else {
                "stable".into()
            },
            inline_cost,
            raw: item,
        });
    }
    candidates
}

fn parse_google(document: &Value) -> Vec<Candidate> {
    let mut candidates = Vec::new();
    let items = document
        .get("models")
        .and_then(Value::as_array)
        .or_else(|| document.get("data").and_then(Value::as_array))
        .cloned()
        .unwrap_or_default();
    for item in items {
        let Some(object) = item.as_object() else { continue };
        let raw_name = object
            .get("name")
            .and_then(Value::as_str)
            .or_else(|| object.get("id").and_then(Value::as_str))
            .unwrap_or_default();
        let id = raw_name.rsplit('/').next().unwrap_or(raw_name).trim();
        if id.is_empty() {
            continue;
        }
        let methods: Vec<&str> = object
            .get("supportedGenerationMethods")
            .or_else(|| object.get("supported_generation_methods"))
            .and_then(Value::as_array)
            .map(|items| items.iter().filter_map(Value::as_str).collect())
            .unwrap_or_default();
        if !methods.is_empty() && !methods.iter().any(|method| *method == "generateContent") {
            continue;
        }
        let lower = id.to_ascii_lowercase();
        if lower.contains("embed") {
            continue;
        }
        let inline_cost = inline_cost_from(object);
        candidates.push(Candidate {
            id: id.to_string(),
            display_name: object
                .get("displayName")
                .and_then(Value::as_str)
                .map(str::trim)
                .filter(|name| !name.is_empty())
                .map(str::to_string),
            context_window: u32_field(object, &["inputTokenLimit", "input_token_limit"]),
            max_output: u32_field(object, &["outputTokenLimit", "output_token_limit"]),
            reasoning: Some(true),
            reasoning_options: Some(reasoning_options("gemini", true)),
            attachment: Some(true),
            modalities: Some(modalities_for("gemini").1),
            description: object
                .get("description")
                .and_then(Value::as_str)
                .map(str::to_string),
            tags: Vec::new(),
            status: "stable".into(),
            inline_cost,
            raw: item,
        });
    }
    candidates
}

fn prettify_id(id: &str) -> String {
    id.split('-')
        .map(|chunk| {
            if chunk.is_empty() {
                chunk.to_string()
            } else if chunk.chars().all(|c| c.is_ascii_digit()) {
                chunk.to_string()
            } else if chunk.len() <= 4 && chunk.chars().all(|c| c.is_ascii_alphabetic()) {
                chunk.to_ascii_uppercase()
            } else {
                let mut chars = chunk.chars();
                match chars.next() {
                    Some(first) => format!("{}{}", first.to_ascii_uppercase(), chars.as_str()),
                    None => String::new(),
                }
            }
        })
        .collect::<Vec<_>>()
        .join(" ")
}

/// Fetches the official model list for one upstream and prices each chat model
/// with the same source the app uses: the models.dev catalog bucket mapped by
/// `models_dev_provider`. Inline `cost`/`pricing` from the models API is only a
/// fallback when models.dev has no cost for that model.
pub async fn fetch_upstream(
    http: &reqwest::Client,
    upstream: &UpstreamConfig,
    api_key: &str,
    models_dev: Option<&ModelsDevCatalog>,
) -> Result<UpstreamFetch> {
    let models_doc = fetch_json(http, &upstream.models_url, upstream, api_key).await?;
    let candidates = match upstream.id.as_str() {
        "anthropic" => parse_anthropic(&models_doc),
        "google" => parse_google(&models_doc),
        _ => parse_openai_like(&upstream.id, &models_doc),
    };
    let models_seen = candidates.len();
    if candidates.is_empty() {
        bail!(
            "a API oficial de {} não retornou modelos de chat",
            upstream.id
        );
    }

    let provider_key = upstream.models_dev_provider();
    let md_bucket = models_dev.and_then(|catalog| catalog.provider(provider_key));
    let md_source = models_dev.map(|catalog| catalog.source_url().to_string());

    let mut models = Vec::new();
    for candidate in candidates {
        let md = md_bucket.and_then(|bucket| bucket.get(&candidate.id));
        // Same filter as the app catalog: entries whose declared outputs have no
        // text (audio/image/TTS models) are not chat models.
        if md.is_some_and(|model| !model.speaks_text()) {
            continue;
        }
        let (cost, price_source) = match md.and_then(|model| model.cost.clone()) {
            Some(cost) => (cost, md_source.clone().unwrap_or_default()),
            None => match candidate.inline_cost.clone() {
                Some(cost) => (cost, upstream.models_url.clone()),
                None => continue,
            },
        };
        if let Err(error) = cost.validate() {
            tracing::warn!(upstream = %upstream.id, model = %candidate.id, "preço inválido ignorado: {error}");
            continue;
        }
        let family = family_for(&upstream.id, &candidate.id);
        let reasoning = md
            .and_then(|model| model.reasoning)
            .or(candidate.reasoning)
            .unwrap_or(false);
        let reasoning_options = if reasoning {
            md.and_then(|model| model.reasoning_options.clone())
                .or(candidate.reasoning_options)
                .unwrap_or_else(|| reasoning_options(&family, true))
        } else {
            json!([])
        };
        let attachment = md
            .and_then(|model| model.attachment)
            .or(candidate.attachment)
            .unwrap_or(false);
        let modalities = md
            .and_then(|model| model.modalities.clone())
            .or(candidate.modalities)
            .unwrap_or_else(|| modalities_for(&family).1);
        let display_name = candidate
            .display_name
            .or_else(|| md.and_then(|model| model.name.clone()))
            .unwrap_or_else(|| prettify_id(&candidate.id));
        let context_window = candidate
            .context_window
            .or_else(|| md.and_then(|model| model.context_window))
            .unwrap_or_else(|| default_context(&family));
        let max_output = candidate
            .max_output
            .or_else(|| md.and_then(|model| model.max_output))
            .unwrap_or_else(|| default_max_output(&family));
        let description = candidate
            .description
            .or_else(|| md.and_then(|model| model.description.clone()));
        models.push(SyncedModel {
            public_id: candidate.id.clone(),
            upstream: upstream.id.clone(),
            upstream_model: candidate.id.clone(),
            display_name,
            family,
            protocols: vec![upstream.protocol.clone()],
            reasoning,
            reasoning_options,
            attachment,
            modalities,
            context_window,
            max_output,
            description,
            tags: candidate.tags,
            status: candidate.status,
            cost,
            raw: candidate.raw,
            price_source,
        });
    }
    let prices_seen = models.len();
    if models.is_empty() {
        let reason = if models_dev.is_none() {
            "models.dev indisponível e a API oficial não trouxe preços".to_string()
        } else if md_bucket.is_none() {
            format!("models.dev sem o provedor `{provider_key}`")
        } else {
            format!("sem preço no models.dev (`{provider_key}`) nem na resposta oficial")
        };
        bail!(
            "nenhum modelo de {} tinha preço utilizável ({reason})",
            upstream.id
        );
    }
    let mut source_urls = vec![upstream.models_url.clone()];
    if let Some(source) = md_source {
        if models.iter().any(|model| model.price_source == source) {
            source_urls.push(source);
        }
    }
    Ok(UpstreamFetch {
        models,
        source_urls,
        models_seen,
        prices_seen,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cost_entry_handles_models_dev_tiers_and_legacy_context_over_200k() {
        let model = json!({
            "id": "gpt-tiers",
            "cost": {
                "input": 8.0,
                "output": 40.0,
                "cache_read": 0.4,
                "cache_write": 10.0,
                "tiers": [{
                    "input": 16.0,
                    "output": 60.0,
                    "cache_read": 0.8,
                    "cache_write": 20.0,
                    "tier": { "type": "context", "size": 272000 }
                }],
                "context_over_200k": { "input": 16, "output": 60 }
            }
        });
        let cost = parse_cost_entry(&model).expect("cost");
        assert_eq!(cost.input, 8.0);
        assert_eq!(cost.output, 40.0);
        assert_eq!(cost.cache_read, Some(0.4));
        assert_eq!(cost.cache_write, Some(10.0));
        assert_eq!(cost.tiers.len(), 1);
        assert_eq!(cost.tiers[0].tier.size, 272_000);
        assert_eq!(cost.tiers[0].input, 16.0);

        let legacy = json!({
            "id": "gpt-legacy",
            "cost": {
                "input": 1,
                "output": 10,
                "context_over_200k": { "input": 2, "output": 20 }
            }
        });
        let cost = parse_cost_entry(&legacy).expect("cost");
        assert_eq!(cost.input, 1.0);
        assert_eq!(cost.tiers.len(), 1);
        assert_eq!(cost.tiers[0].tier.kind, "context");
        assert_eq!(cost.tiers[0].tier.size, 200_000);
        assert_eq!(cost.tiers[0].input, 2.0);
        assert_eq!(cost.tiers[0].output, 20.0);

        let unpriced = json!({ "id": "gpt-unpriced", "name": "Sem preço" });
        assert!(parse_cost_entry(&unpriced).is_none());
    }

    #[test]
    fn openai_like_filters_non_chat_models_and_extracts_prices() {
        let document = json!({
            "data": [
                { "id": "gpt-6.1-sol", "cost": { "input": 2.0, "output": 10.0 } },
                { "id": "text-embedding-3-large", "cost": { "input": 0.13, "output": 0 } },
                { "id": "gpt-6.1-sol-audio", "cost": { "input": 2.0, "output": 10.0 } },
                { "id": "gpt-6-luna" }
            ]
        });
        let candidates = parse_openai_like("openai", &document);
        let ids: Vec<&str> = candidates.iter().map(|c| c.id.as_str()).collect();
        assert_eq!(ids, vec!["gpt-6.1-sol", "gpt-6-luna"]);
        assert!(candidates[0].inline_cost.is_some());
        assert!(candidates[1].inline_cost.is_none());
    }

    #[test]
    fn anthropic_capabilities_map_to_reasoning_and_modalities() {
        let document = json!({
            "data": [{
                "id": "claude-opus-5-5",
                "display_name": "Claude Opus 5.5",
                "lifecycle": "active",
                "max_input_tokens": 1000000,
                "max_tokens": 128000,
                "capabilities": {
                    "thinking": { "supported": true },
                    "effort": {
                        "supported": true,
                        "low": { "supported": true },
                        "high": { "supported": true }
                    },
                    "image_input": { "supported": true },
                    "pdf_input": { "supported": true }
                }
            }, {
                "id": "claude-retired",
                "lifecycle": "retired"
            }]
        });
        let candidates = parse_anthropic(&document);
        assert_eq!(candidates.len(), 1);
        let model = &candidates[0];
        assert_eq!(model.context_window, Some(1_000_000));
        assert_eq!(model.max_output, Some(128_000));
        assert_eq!(model.reasoning, Some(true));
        assert_eq!(model.attachment, Some(true));
        let options = model.reasoning_options.as_ref().unwrap().to_string();
        assert!(options.contains("\"low\"") && options.contains("\"high\""));
        assert!(!options.contains("\"medium\""));
    }

    #[test]
    fn google_only_keeps_generate_content_models() {
        let document = json!({
            "models": [
                {
                    "name": "models/gemini-4-argon",
                    "displayName": "Gemini 4 Argon",
                    "inputTokenLimit": 1048576,
                    "outputTokenLimit": 65536,
                    "supportedGenerationMethods": ["generateContent", "countTokens"]
                },
                {
                    "name": "models/text-embedding-004",
                    "supportedGenerationMethods": ["embedContent"]
                }
            ]
        });
        let candidates = parse_google(&document);
        assert_eq!(candidates.len(), 1);
        assert_eq!(candidates[0].id, "gemini-4-argon");
        assert_eq!(candidates[0].context_window, Some(1_048_576));
    }
}
