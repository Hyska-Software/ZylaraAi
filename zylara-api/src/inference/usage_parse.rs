//! Protocol-specific usage extraction for streaming (SSE) and buffered JSON
//! responses, plus input-token estimation and output-token request fields.

use serde_json::Value;

use crate::models::TokenUsage;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Protocol {
    OpenAiChat,
    OpenAiResponses,
    Anthropic,
    Google,
}

impl Protocol {
    pub fn parse(value: &str) -> Option<Self> {
        match value {
            "openai-chat" => Some(Self::OpenAiChat),
            "openai-responses" => Some(Self::OpenAiResponses),
            "anthropic" => Some(Self::Anthropic),
            "google" => Some(Self::Google),
            _ => None,
        }
    }

    pub fn as_str(self) -> &'static str {
        match self {
            Self::OpenAiChat => "openai-chat",
            Self::OpenAiResponses => "openai-responses",
            Self::Anthropic => "anthropic",
            Self::Google => "google",
        }
    }

    pub fn error_style(self) -> crate::error::ErrorStyle {
        match self {
            Self::OpenAiChat | Self::OpenAiResponses => crate::error::ErrorStyle::OpenAi,
            Self::Anthropic => crate::error::ErrorStyle::Anthropic,
            Self::Google => crate::error::ErrorStyle::Google,
        }
    }
}

fn u64_at(value: &Value, pointer: &str) -> u64 {
    value
        .pointer(pointer)
        .and_then(Value::as_u64)
        .unwrap_or(0)
}

fn normalize_openai_chat_usage(usage: &Value) -> TokenUsage {
    let prompt = u64_at(usage, "/prompt_tokens");
    let completion = u64_at(usage, "/completion_tokens");
    // OpenAI: prompt_tokens_details.cached_tokens; DeepSeek:
    // prompt_cache_hit_tokens; both are included in prompt_tokens.
    let cached = usage
        .pointer("/prompt_tokens_details/cached_tokens")
        .and_then(Value::as_u64)
        .or_else(|| usage.get("prompt_cache_hit_tokens").and_then(Value::as_u64))
        .or_else(|| usage.get("cached_tokens").and_then(Value::as_u64))
        .unwrap_or(0)
        .min(prompt);
    TokenUsage {
        input: prompt.saturating_sub(cached),
        cache_read: cached,
        cache_write: 0,
        output: completion,
    }
}

fn normalize_openai_responses_usage(usage: &Value) -> TokenUsage {
    let input_total = u64_at(usage, "/input_tokens");
    let output = u64_at(usage, "/output_tokens");
    let cached = u64_at(usage, "/input_tokens_details/cached_tokens").min(input_total);
    TokenUsage {
        input: input_total.saturating_sub(cached),
        cache_read: cached,
        cache_write: 0,
        output,
    }
}

fn normalize_anthropic_usage(usage: &Value) -> TokenUsage {
    // Anthropic reports input_tokens excluding cache buckets.
    TokenUsage {
        input: u64_at(usage, "/input_tokens"),
        cache_read: u64_at(usage, "/cache_read_input_tokens"),
        cache_write: u64_at(usage, "/cache_creation_input_tokens"),
        output: u64_at(usage, "/output_tokens"),
    }
}

fn normalize_google_usage(metadata: &Value) -> TokenUsage {
    let prompt_total = u64_at(metadata, "/promptTokenCount");
    let cached = u64_at(metadata, "/cachedContentTokenCount").min(prompt_total);
    let candidates = u64_at(metadata, "/candidatesTokenCount");
    let thoughts = u64_at(metadata, "/thoughtsTokenCount");
    TokenUsage {
        input: prompt_total.saturating_sub(cached),
        cache_read: cached,
        cache_write: 0,
        output: candidates.saturating_add(thoughts),
    }
}

/// Normalizes the full JSON response of a non-streaming request.
pub fn usage_from_json_body(protocol: Protocol, body: &Value) -> Option<TokenUsage> {
    match protocol {
        Protocol::OpenAiChat => body.get("usage").filter(|u| u.is_object()).map(normalize_openai_chat_usage),
        Protocol::OpenAiResponses => body
            .pointer("/response/usage")
            .or_else(|| body.get("usage"))
            .filter(|u| u.is_object())
            .map(normalize_openai_responses_usage),
        Protocol::Anthropic => body.get("usage").filter(|u| u.is_object()).map(normalize_anthropic_usage),
        Protocol::Google => body
            .get("usageMetadata")
            .filter(|u| u.is_object())
            .map(normalize_google_usage),
    }
}

/// Incremental SSE usage parser. It tees raw lines, ignoring framing, and only
/// inspects `data:` JSON payloads.
pub struct SseUsageParser {
    protocol: Protocol,
    buffer: Vec<u8>,
    usage: Option<TokenUsage>,
}

impl SseUsageParser {
    pub fn new(protocol: Protocol) -> Self {
        Self {
            protocol,
            buffer: Vec::new(),
            usage: None,
        }
    }

    pub fn feed(&mut self, chunk: &[u8]) {
        self.buffer.extend_from_slice(chunk);
        while let Some(position) = self.buffer.iter().position(|byte| *byte == b'\n') {
            let line: Vec<u8> = self.buffer.drain(..=position).collect();
            self.process_line(&line);
        }
        // Defensive cap: SSE lines are small; huge data without newline is
        // not a valid SSE line for our supported protocols.
        if self.buffer.len() > 4 * 1024 * 1024 {
            self.buffer.clear();
        }
    }

    pub fn finish(&mut self) -> Option<TokenUsage> {
        if !self.buffer.is_empty() {
            let line = std::mem::take(&mut self.buffer);
            self.process_line(&line);
        }
        self.usage.clone()
    }

    pub fn usage(&self) -> Option<&TokenUsage> {
        self.usage.as_ref()
    }

    fn process_line(&mut self, raw_line: &[u8]) {
        let line = String::from_utf8_lossy(raw_line);
        let trimmed = line.trim();
        let Some(data) = trimmed.strip_prefix("data:") else {
            return;
        };
        let data = data.trim();
        if data.is_empty() || data == "[DONE]" {
            return;
        }
        let Ok(value) = serde_json::from_str::<Value>(data) else {
            return;
        };
        self.consume_event(&value);
    }

    fn consume_event(&mut self, value: &Value) {
        match self.protocol {
            Protocol::OpenAiChat => {
                if let Some(usage) = value.get("usage").filter(|usage| usage.is_object()) {
                    let parsed = normalize_openai_chat_usage(usage);
                    if parsed.total_tokens() > 0 || self.usage.is_none() {
                        self.usage = Some(parsed);
                    }
                }
            }
            Protocol::OpenAiResponses => {
                // `response.completed` / `response.incomplete` carry
                // `response.usage`; some gateways also emit top-level `usage`.
                if let Some(usage) = value
                    .pointer("/response/usage")
                    .filter(|usage| usage.is_object())
                    .or_else(|| value.get("usage").filter(|usage| usage.is_object()))
                {
                    self.usage = Some(normalize_openai_responses_usage(usage));
                }
            }
            Protocol::Anthropic => {
                let event_type = value.get("type").and_then(Value::as_str).unwrap_or("");
                if event_type == "message_start" {
                    if let Some(usage) = value.pointer("/message/usage").filter(|u| u.is_object()) {
                        self.usage = Some(normalize_anthropic_usage(usage));
                    }
                } else if event_type == "message_delta" {
                    if let Some(usage) = value.get("usage").filter(|u| u.is_object()) {
                        let delta = normalize_anthropic_usage(usage);
                        match self.usage.as_mut() {
                            Some(current) => {
                                // message_delta output_tokens is cumulative. Input
                                // counters can also be repeated/updated.
                                if usage.get("output_tokens").is_some() {
                                    current.output = delta.output;
                                }
                                if usage.get("input_tokens").is_some() {
                                    current.input = delta.input;
                                }
                                if usage.get("cache_read_input_tokens").is_some() {
                                    current.cache_read = delta.cache_read;
                                }
                                if usage.get("cache_creation_input_tokens").is_some() {
                                    current.cache_write = delta.cache_write;
                                }
                            }
                            None => self.usage = Some(delta),
                        }
                    }
                } else if let Some(usage) = value.get("usage").filter(|u| u.is_object()) {
                    self.usage = Some(normalize_anthropic_usage(usage));
                }
            }
            Protocol::Google => {
                if let Some(metadata) = value.get("usageMetadata").filter(|u| u.is_object()) {
                    // Cumulative counters: the latest chunk wins.
                    self.usage = Some(normalize_google_usage(metadata));
                }
            }
        }
    }
}

/// Conservative input token estimate used for preflight holds. Image data URLs
/// count as a fixed allowance instead of being measured as base64 text.
pub fn estimate_input_tokens(body: &Value) -> u64 {
    fn walk(value: &Value, total: &mut u64) {
        match value {
            Value::String(text) => {
                if text.starts_with("data:image/") || text.starts_with("data:application/pdf") {
                    *total = total.saturating_add(1_600);
                } else {
                    // Conservative preflight estimate: ASCII is ~3 chars/token;
                    // CJK and other non-ASCII text can approach 1 token/char, and
                    // 4-byte code points (emoji) can split into 2+ tokens.
                    let mut ascii = 0u64;
                    let mut non_ascii = 0u64;
                    let mut wide = 0u64;
                    for ch in text.chars() {
                        if ch.is_ascii() {
                            ascii += 1;
                        } else {
                            non_ascii += 1;
                            if ch.len_utf8() >= 4 {
                                wide += 1;
                            }
                        }
                    }
                    *total = total
                        .saturating_add(ascii.div_ceil(3))
                        .saturating_add(non_ascii)
                        .saturating_add(wide);
                }
            }
            Value::Array(items) => {
                for item in items {
                    walk(item, total);
                }
            }
            Value::Object(map) => {
                for (key, item) in map {
                    if key == "model" || key == "stream" || key == "stream_options" {
                        continue;
                    }
                    walk(item, total);
                }
            }
            _ => {}
        }
    }
    let mut total = 32u64;
    walk(body, &mut total);
    total
}

pub fn requested_max_output(protocol: Protocol, body: &Value) -> Option<u32> {
    let raw = match protocol {
        Protocol::OpenAiChat => body
            .get("max_completion_tokens")
            .or_else(|| body.get("max_tokens")),
        Protocol::OpenAiResponses => body.get("max_output_tokens"),
        Protocol::Anthropic => body.get("max_tokens"),
        Protocol::Google => body.pointer("/generationConfig/maxOutputTokens"),
    }?;
    raw.as_u64()
        .filter(|value| *value > 0 && *value <= u32::MAX as u64)
        .map(|value| value as u32)
}

/// Minimum output tokens that must fit in the plan. Reasoning budgets are
/// billed as output and must not be truncated silently.
pub fn min_output_tokens(protocol: Protocol, body: &Value) -> u32 {
    match protocol {
        Protocol::Anthropic => {
            let thinking = body.get("thinking");
            let enabled = thinking
                .and_then(|t| t.get("type"))
                .and_then(Value::as_str)
                .map(|kind| kind != "disabled")
                .unwrap_or(false);
            let budget = thinking
                .and_then(|t| t.get("budget_tokens"))
                .and_then(Value::as_u64)
                .unwrap_or(0);
            if enabled && budget > 0 {
                (budget.saturating_add(1)).min(u32::MAX as u64) as u32
            } else {
                1
            }
        }
        Protocol::Google => {
            let budget = body
                .pointer("/generationConfig/thinkingConfig/thinkingBudget")
                .and_then(Value::as_u64)
                .unwrap_or(0);
            if budget > 0 {
                budget.min(u32::MAX as u64) as u32
            } else {
                1
            }
        }
        _ => 1,
    }
}

/// Estimated output tokens when the upstream ended without usage data: one
/// token per 4 bytes of streamed payload is deliberately conservative.
pub fn fallback_usage(input_estimate: u64, output_bytes: u64) -> TokenUsage {
    TokenUsage {
        input: input_estimate,
        cache_read: 0,
        cache_write: 0,
        output: output_bytes.div_ceil(4),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn openai_chat_usage_subtracts_cached_tokens() {
        let usage = json!({
            "prompt_tokens": 1000,
            "completion_tokens": 200,
            "prompt_tokens_details": { "cached_tokens": 400 }
        });
        let parsed = usage_from_json_body(Protocol::OpenAiChat, &json!({ "usage": usage })).unwrap();
        assert_eq!(
            parsed,
            TokenUsage {
                input: 600,
                cache_read: 400,
                cache_write: 0,
                output: 200
            }
        );
        // DeepSeek prompt_cache_hit_tokens shape.
        let parsed = usage_from_json_body(
            Protocol::OpenAiChat,
            &json!({ "usage": { "prompt_tokens": 100, "completion_tokens": 10, "prompt_cache_hit_tokens": 80 } }),
        )
        .unwrap();
        assert_eq!((parsed.input, parsed.cache_read, parsed.output), (20, 80, 10));
    }

    #[test]
    fn openai_responses_usage_from_completed_event() {
        let mut parser = SseUsageParser::new(Protocol::OpenAiResponses);
        parser.feed(b"event: response.output_text.delta\ndata: {\"type\":\"response.output_text.delta\",\"delta\":\"hi\"}\n\n");
        assert!(parser.usage().is_none());
        parser.feed(b"data: {\"type\":\"response.completed\",\"response\":{\"usage\":{\"input_tokens\":500,\"output_tokens\":40,\"input_tokens_details\":{\"cached_tokens\":100}}}}\n\n");
        let usage = parser.finish().unwrap();
        assert_eq!(
            usage,
            TokenUsage {
                input: 400,
                cache_read: 100,
                cache_write: 0,
                output: 40
            }
        );
    }

    #[test]
    fn anthropic_stream_merges_message_start_and_delta() {
        let mut parser = SseUsageParser::new(Protocol::Anthropic);
        parser.feed(b"event: message_start\ndata: {\"type\":\"message_start\",\"message\":{\"usage\":{\"input_tokens\":100,\"cache_creation_input_tokens\":50,\"cache_read_input_tokens\":20,\"output_tokens\":1}}}\n\n");
        parser.feed(b"event: content_block_delta\ndata: {\"type\":\"content_block_delta\",\"delta\":{\"type\":\"text_delta\",\"text\":\"hello\"}}\n\n");
        parser.feed(b"event: message_delta\ndata: {\"type\":\"message_delta\",\"usage\":{\"output_tokens\":250}}\n\n");
        let usage = parser.finish().unwrap();
        assert_eq!(
            usage,
            TokenUsage {
                input: 100,
                cache_read: 20,
                cache_write: 50,
                output: 250
            }
        );
    }

    #[test]
    fn google_usage_counts_thoughts_as_output_and_cache_as_read() {
        let mut parser = SseUsageParser::new(Protocol::Google);
        parser.feed(b"data: {\"candidates\":[{\"content\":{\"parts\":[{\"text\":\"hi\"}]}}]}\n\n");
        parser.feed(b"data: {\"usageMetadata\":{\"promptTokenCount\":1000,\"cachedContentTokenCount\":200,\"candidatesTokenCount\":50,\"thoughtsTokenCount\":30,\"totalTokenCount\":1080}}\n\n");
        let usage = parser.finish().unwrap();
        assert_eq!(
            usage,
            TokenUsage {
                input: 800,
                cache_read: 200,
                cache_write: 0,
                output: 80
            }
        );
    }

    #[test]
    fn parser_handles_chunks_split_inside_a_line() {
        let mut parser = SseUsageParser::new(Protocol::OpenAiChat);
        parser.feed(b"data: {\"choices\":[],\"usage\":{\"prompt_tokens\":10,");
        parser.feed(b"\"completion_tokens\":5}}\n\n");
        let usage = parser.finish().unwrap();
        assert_eq!((usage.input, usage.output), (10, 5));
    }

    #[test]
    fn estimates_input_and_reads_output_constraints() {
        let body = json!({
            "model": "claude-x",
            "messages": [{ "role": "user", "content": "a".repeat(3000) }],
            "max_tokens": 2048,
            "thinking": { "type": "enabled", "budget_tokens": 1024 }
        });
        let estimate = estimate_input_tokens(&body);
        assert!(estimate >= 1000 && estimate < 1100, "{estimate}");
        assert_eq!(requested_max_output(Protocol::Anthropic, &body), Some(2048));
        assert_eq!(min_output_tokens(Protocol::Anthropic, &body), 1025);

        let google = json!({ "generationConfig": { "maxOutputTokens": 500, "thinkingConfig": { "thinkingBudget": 256 } } });
        assert_eq!(requested_max_output(Protocol::Google, &google), Some(500));
        assert_eq!(min_output_tokens(Protocol::Google, &google), 256);

        let chat = json!({ "max_completion_tokens": 300 });
        assert_eq!(requested_max_output(Protocol::OpenAiChat, &chat), Some(300));
        assert_eq!(requested_max_output(Protocol::OpenAiChat, &json!({ "max_tokens": 100 })), Some(100));
        assert_eq!(requested_max_output(Protocol::OpenAiChat, &json!({})), None);
    }

    #[test]
    fn non_ascii_text_uses_conservative_token_allowance() {
        let body = json!({
            "messages": [{ "role": "user", "content": "汉".repeat(1000) }]
        });
        let estimate = estimate_input_tokens(&body);
        assert!(estimate >= 1000, "{estimate}");
        let emoji = json!({
            "messages": [{ "role": "user", "content": "😀".repeat(1000) }]
        });
        let estimate = estimate_input_tokens(&emoji);
        assert!(estimate >= 2000, "{estimate}");
    }

    #[test]
    fn image_data_urls_use_fixed_allowance() {
        let body = json!({
            "messages": [{ "content": [{ "type": "image_url", "image_url": { "url": format!("data:image/png;base64,{}", "A".repeat(500_000)) } }] }]
        });
        let estimate = estimate_input_tokens(&body);
        assert!(estimate < 2000, "{estimate}");
    }
}
