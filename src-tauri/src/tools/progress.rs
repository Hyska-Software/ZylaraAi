//! Meta-tool `progress_update`: feedback curto para o usuário durante o
//! trabalho, sem transformar a atualização em resposta final.
//!
//! A chamada é registrada normalmente em `tool_calls` (para replay e para o
//! renderer ler `arguments.message`), mas não muta estado, não pede aprovação
//! e não deve ser exibida como tool na timeline técnica.

use serde_json::{json, Value};

use crate::providers::ToolDefinition;
use crate::tools::ToolOutcome;

pub const NAME: &str = "progress_update";
pub(crate) const MAX_MESSAGE_CHARS: usize = 400;

pub const GUIDANCE: &str = "Use `progress_update` only when the user would benefit from a short, concrete update: what you are starting, a meaningful finding, a change of plan or a blocker. Call it in the same tool batch as your next work tool call, never as the only call and never as the final answer. Do not narrate every tool call, repeat waiting messages or reveal private reasoning, secrets or credentials.";

pub fn definition() -> ToolDefinition {
    ToolDefinition {
        name: NAME.to_string(),
        description: "Send one short, concrete progress update to the user while you keep working. Use it only in the same tool batch as your next work tool call; never use it as the final answer or to narrate every call.".to_string(),
        parameters: schema(),
    }
}

fn schema() -> Value {
    json!({
        "type": "object",
        "properties": {
            "message": {
                "type": "string",
                "description": "Short user-facing update in the conversation language (1 to 400 characters).",
                "minLength": 1,
                "maxLength": MAX_MESSAGE_CHARS
            }
        },
        "required": ["message"],
        "additionalProperties": false
    })
}

pub fn run(args: &Value) -> ToolOutcome {
    let Some(message) = args.get("message").and_then(Value::as_str) else {
        return invalid("tools.progress.messageRequired");
    };
    let message = message.trim();
    if message.is_empty() {
        return invalid("tools.progress.messageRequired");
    }
    if message.chars().count() > MAX_MESSAGE_CHARS {
        return ToolOutcome::error(format!(
            "TOOL_INVALID_ARGS: {}",
            crate::i18n::t_args(
                "tools.progress.messageTooLong",
                &[("limit", &MAX_MESSAGE_CHARS.to_string())],
            )
        ));
    }
    ToolOutcome {
        content: crate::i18n::t("tools.progress.delivered"),
        ..Default::default()
    }
}

fn invalid(key: &str) -> ToolOutcome {
    ToolOutcome::error(format!("TOOL_INVALID_ARGS: {}", crate::i18n::t(key)))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn schema_is_strict_and_caps_the_message() {
        let schema = schema();
        assert_eq!(schema["type"], "object");
        assert_eq!(schema["additionalProperties"], false);
        assert_eq!(schema["required"], json!(["message"]));
        assert_eq!(schema["properties"]["message"]["minLength"], 1);
        assert_eq!(schema["properties"]["message"]["maxLength"], MAX_MESSAGE_CHARS);
        assert_eq!(definition().name, NAME);
    }

    #[test]
    fn accepts_a_short_message_without_touching_state() {
        let outcome = run(&json!({ "message": "  Vou verificar os testes.  " }));
        assert!(!outcome.is_error, "{}", outcome.content);
        assert!(!outcome.content.is_empty());
        assert!(outcome.summary.is_none());
        assert!(outcome.presentation.is_none());
        assert!(outcome.artifacts.is_empty());
    }

    #[test]
    fn rejects_missing_empty_and_oversized_messages() {
        for args in [json!({}), json!({ "message": "   " }), json!({ "message": 3 })] {
            let outcome = run(&args);
            assert!(outcome.is_error);
            assert!(outcome.content.contains("TOOL_INVALID_ARGS"), "{}", outcome.content);
        }
        let long = "a".repeat(MAX_MESSAGE_CHARS + 1);
        let outcome = run(&json!({ "message": long }));
        assert!(outcome.is_error);
        assert!(outcome.content.contains("TOOL_INVALID_ARGS"), "{}", outcome.content);
        assert!(
            outcome.content.contains(&MAX_MESSAGE_CHARS.to_string()),
            "{}",
            outcome.content
        );
    }
}
