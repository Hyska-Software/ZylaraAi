//! Sanitização compartilhada entre o console e `active_logs`.
//!
//! Nenhum segredo, corpo de requisição, prompt, cookie ou query string deve
//! chegar ao console ou ao banco. A sanitização é textual (sem novas crates):
//! mascara prefixos de credenciais conhecidos, `Bearer <token>`, e-mails e
//! query strings de URLs, remove caracteres de controle e trunca tamanhos.

use serde_json::{Map, Value};

pub const MAX_MESSAGE_CHARS: usize = 2000;
pub const MAX_FIELD_CHARS: usize = 512;
pub const MAX_CONSOLE_LINE_CHARS: usize = 16 * 1024;
pub const MAX_METADATA_FIELDS: usize = 24;
pub const MAX_METADATA_BYTES: usize = 8 * 1024;

const REDACTED: &str = "[REDACTED]";

const SECRET_PREFIXES: &[&str] = &[
    "zyl_sk_",
    "zyl_at_",
    "zyl_rt_",
    "zyl_ac_",
    "zyl_bs_",
    "zyl_tok_",
    "zyl_session=",
    "__Host-zyl_session=",
    "zyl_csrf=",
    "__Host-zyl_csrf=",
    "sk_live_",
    "sk_test_",
    "pk_live_",
    "pk_test_",
    "whsec_",
];

const SENSITIVE_KEYS: &[&str] = &[
    "authorization",
    "proxyauthorization",
    "cookie",
    "setcookie",
    "xapikey",
    "apikey",
    "password",
    "passwordhash",
    "clientsecret",
    "token",
    "accesstoken",
    "refreshtoken",
    "idtoken",
    "authtoken",
    "email",
    "emails",
    "prompt",
    "prompts",
    "body",
    "requestbody",
    "responsebody",
    "messages",
    "headers",
    "content",
    "response",
    "input",
    "code",
    "authcode",
    "authorizationcode",
    "codeverifier",
    "verifier",
    "nonce",
    "state",
    "signature",
    "stripesignature",
    "query",
];

fn normalize_key(key: &str) -> String {
    key.chars()
        .filter(|ch| *ch != '_' && *ch != '-')
        .flat_map(char::to_lowercase)
        .collect()
}

/// Campos cujo nome indica credencial/PII/conteúdo são descartados antes de
/// virar coluna ou metadata.
pub fn is_sensitive_key(key: &str) -> bool {
    let normalized = normalize_key(key);
    if SENSITIVE_KEYS.contains(&normalized.as_str()) {
        return true;
    }
    normalized.contains("secret")
        || normalized.contains("password")
        || normalized.contains("authorization")
        || normalized.contains("cookie")
        || normalized.contains("credential")
        || normalized.contains("email")
}

fn is_token_char(ch: char) -> bool {
    ch.is_ascii_alphanumeric()
        || matches!(
            ch,
            '_' | '-' | '.' | '~' | '+' | '/' | '=' | ':' | '?' | '&' | '%' | '@'
        )
}

fn looks_like_url(token: &str) -> bool {
    token.contains("://") || token.starts_with('/')
}

fn is_sensitive_token(token: &str) -> bool {
    let lower = token.to_ascii_lowercase();
    if SECRET_PREFIXES
        .iter()
        .any(|prefix| lower.contains(prefix) || lower.starts_with(prefix))
    {
        return true;
    }
    // JWT (header.payload.signature) — tokens de sessão/OIDC nunca devem vazar.
    if token.len() > 20 && token.starts_with("eyJ") && token.matches('.').count() >= 2 {
        return true;
    }
    // Endereço de e-mail.
    if let Some((local, domain)) = token.split_once('@') {
        if !local.is_empty() && domain.contains('.') && !domain.ends_with('.') {
            return true;
        }
    }
    false
}

/// Mascara credenciais, e-mails e query strings em um texto livre.
pub fn redact_secrets(input: &str) -> String {
    let chars: Vec<char> = input.chars().collect();
    let mut output = String::with_capacity(input.len());
    let mut index = 0;
    while index < chars.len() {
        let ch = chars[index];
        if !is_token_char(ch) {
            output.push(ch);
            index += 1;
            continue;
        }
        let start = index;
        while index < chars.len() && is_token_char(chars[index]) {
            index += 1;
        }
        let token: String = chars[start..index].iter().collect();
        let lower = token.to_ascii_lowercase();
        if lower == "bearer" || lower == "basic" {
            output.push_str(&token);
            let ws_start = index;
            while index < chars.len() && chars[index].is_whitespace() {
                index += 1;
            }
            output.extend(&chars[ws_start..index]);
            if index < chars.len() && is_token_char(chars[index]) {
                while index < chars.len() && is_token_char(chars[index]) {
                    index += 1;
                }
                output.push_str(REDACTED);
            }
            continue;
        }
        if is_sensitive_token(&token) {
            output.push_str(REDACTED);
        } else if token.contains('?') && looks_like_url(&token) {
            let base = token.split_once('?').map(|(base, _)| base).unwrap_or("");
            output.push_str(base);
            output.push_str("?[REDACTED]");
        } else {
            output.push_str(&token);
        }
    }
    output
}

/// Sanitiza um valor textual destinado ao console ou ao banco.
pub fn sanitize_text(raw: &str, max_chars: usize) -> String {
    let redacted = redact_secrets(raw);
    let cleaned: String = redacted
        .chars()
        .map(|ch| if ch.is_control() { ' ' } else { ch })
        .collect();
    truncate_clean(cleaned.trim(), max_chars)
}

fn truncate_clean(value: &str, max_chars: usize) -> String {
    if max_chars == 0 {
        return String::new();
    }
    if value.chars().count() <= max_chars {
        return value.to_string();
    }
    let mut truncated: String = value.chars().take(max_chars.saturating_sub(1)).collect();
    truncated.push('…');
    truncated
}

/// Sanitiza uma linha completa formatada para o console (mantém `\n`).
pub fn sanitize_console_line(line: &str) -> String {
    let redacted = redact_secrets(line);
    let cleaned: String = redacted
        .chars()
        .map(|ch| {
            if ch == '\n' || ch == '\r' {
                ch
            } else if ch.is_control() {
                ' '
            } else {
                ch
            }
        })
        .collect();
    if cleaned.chars().count() <= MAX_CONSOLE_LINE_CHARS {
        return cleaned;
    }
    let mut truncated: String = cleaned
        .chars()
        .take(MAX_CONSOLE_LINE_CHARS.saturating_sub(1))
        .collect();
    truncated.push('…');
    truncated
}

/// Insere um campo sanitizado respeitando o limite de campos e tamanho.
pub fn insert_field(map: &mut Map<String, Value>, key: &str, value: Value) {
    if is_sensitive_key(key) || map.len() >= MAX_METADATA_FIELDS + 16 {
        return;
    }
    let sanitized = match value {
        Value::String(text) => {
            let limit = if key == "message" {
                MAX_MESSAGE_CHARS
            } else {
                MAX_FIELD_CHARS
            };
            Value::String(sanitize_text(&text, limit))
        }
        other => other,
    };
    map.insert(key.to_string(), sanitized);
}

/// Nível do access log HTTP.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AccessLevel {
    Error,
    Warn,
    Info,
    Debug,
}

/// 5xx → error, 4xx → warn, resto → info; probes de `/healthz` ficam em debug
/// para não poluir o console nem `active_logs` (RUST_LOG default `info`).
pub fn access_level(status: u16, path: &str) -> AccessLevel {
    if path == "/healthz" {
        AccessLevel::Debug
    } else if status >= 500 {
        AccessLevel::Error
    } else if status >= 400 {
        AccessLevel::Warn
    } else {
        AccessLevel::Info
    }
}

/// Reduz a metadata restante aos limites de campos e bytes.
pub fn finalize_metadata(map: Map<String, Value>) -> Value {
    let mut output = Map::new();
    for (key, value) in map {
        if output.len() >= MAX_METADATA_FIELDS || is_sensitive_key(&key) {
            continue;
        }
        output.insert(key.clone(), value);
        if Value::Object(output.clone()).to_string().len() > MAX_METADATA_BYTES {
            output.remove(&key);
            break;
        }
    }
    Value::Object(output)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn redacts_known_credential_prefixes_and_bearer_tokens() {
        let raw = "falha com zyl_sk_abcdef012345_segredo e zyl_at_token123 e Bearer abc.def-ghi";
        let redacted = redact_secrets(raw);
        assert!(!redacted.contains("zyl_sk_abcdef"));
        assert!(!redacted.contains("zyl_at_token123"));
        assert!(!redacted.contains("abc.def-ghi"));
        assert!(redacted.contains(REDACTED));
        assert!(redacted.contains("Bearer [REDACTED]"));
    }

    #[test]
    fn redacts_emails_and_url_query_strings() {
        let raw = "contato user@example.com em https://api.example.com/cb?code=123&token=abc";
        let redacted = redact_secrets(raw);
        assert!(!redacted.contains("user@example.com"));
        assert!(!redacted.contains("code=123"));
        assert!(!redacted.contains("token=abc"));
        assert!(redacted.contains("https://api.example.com/cb?[REDACTED]"));
    }

    #[test]
    fn strips_control_characters_and_truncates() {
        let sanitized = sanitize_text("linha\ncom\tcontrole", 100);
        assert_eq!(sanitized, "linha com controle");
        let long = "a".repeat(100);
        let truncated = sanitize_text(&long, 11);
        assert_eq!(truncated.chars().count(), 11);
        assert!(truncated.ends_with('…'));
        assert_eq!(sanitize_text(&long, 10), "aaaaaaaaa…");
    }

    #[test]
    fn drops_sensitive_field_names_but_allows_usage_counters() {
        assert!(is_sensitive_key("authorization"));
        assert!(is_sensitive_key("x-api-key"));
        assert!(is_sensitive_key("access_token"));
        assert!(is_sensitive_key("user_email"));
        assert!(is_sensitive_key("prompt"));
        assert!(is_sensitive_key("client_secret"));
        assert!(!is_sensitive_key("input_tokens"));
        assert!(!is_sensitive_key("output_tokens"));
        assert!(!is_sensitive_key("api_key_id"));
        assert!(!is_sensitive_key("error_code"));
        assert!(!is_sensitive_key("user_id"));
    }

    #[test]
    fn access_log_levels_follow_status_and_health_probes() {
        assert_eq!(access_level(200, "/v1/models"), AccessLevel::Info);
        assert_eq!(access_level(404, "/v1/models"), AccessLevel::Warn);
        assert_eq!(access_level(500, "/v1/models"), AccessLevel::Error);
        assert_eq!(access_level(200, "/healthz"), AccessLevel::Debug);
    }

    #[test]
    fn finalize_metadata_enforces_field_and_size_limits() {
        let mut map = Map::new();
        for index in 0..40 {
            insert_field(&mut map, &format!("field_{index}"), Value::String("x".into()));
        }
        let value = finalize_metadata(map);
        let object = value.as_object().expect("metadata object");
        assert!(object.len() <= MAX_METADATA_FIELDS);
    }
}
