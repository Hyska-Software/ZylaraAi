//! Meta-tool `react_message`: optional WhatsApp-style emoji reaction on a user
//! message of an agent thread or channel.
//!
//! The call is a normal persisted tool call, but it never asks for approval
//! and never renders as a technical row. The reaction lives on the target
//! message (`reactions` JSON column in `messages` / `agent_channel_messages`),
//! so it survives reloads; direct threads update live via
//! `TurnEvent::MessageUpdated` and channels reload through `channel_updated`.

use serde_json::{json, Value};

use crate::providers::ToolDefinition;
use crate::tools::registry::ToolCtx;
use crate::tools::ToolOutcome;

pub const NAME: &str = "react_message";
pub const MAX_EMOJI_CHARS: usize = 24;
pub const MAX_MESSAGE_ID_CHARS: usize = 128;

pub const GUIDANCE: &str = "Use `react_message` only if you want to react to the user's latest message with one emoji, like a chat reaction. It is optional and never required: do not react on every turn, do not replace your answer with a reaction, and never target system messages. Calling it again replaces your previous reaction on the same message. In channels you may pass a user message id seen in the channel history.";

pub fn definition() -> ToolDefinition {
    ToolDefinition {
        name: NAME.to_string(),
        description: "Optionally react to the user's latest message (or a user message id in this channel) with one emoji, like a WhatsApp reaction. It is not required and adds no message text; calling it again replaces your previous reaction on that message."
            .to_string(),
        parameters: schema(),
    }
}

fn schema() -> Value {
    json!({
        "type": "object",
        "properties": {
            "emoji": {
                "type": "string",
                "description": "One emoji to react with (for example 😻, 👍🏽, 🎉). No words or spaces.",
                "minLength": 1,
                "maxLength": MAX_EMOJI_CHARS
            },
            "messageId": {
                "type": "string",
                "description": "Optional target user-message id (for example from the channel history). Omit to react to the most recent user message.",
                "minLength": 1,
                "maxLength": MAX_MESSAGE_ID_CHARS
            }
        },
        "required": ["emoji"],
        "additionalProperties": false
    })
}

fn emoji_base(c: char) -> bool {
    matches!(
        c as u32,
        0x00A9
            | 0x00AE
            | 0x203C
            | 0x2049
            | 0x2122
            | 0x2139
            | 0x2194..=0x2199
            | 0x21A9..=0x21AA
            | 0x231A..=0x231B
            | 0x2328
            | 0x23CF
            | 0x23E9..=0x23F3
            | 0x23F8..=0x23FA
            | 0x24C2
            | 0x25AA..=0x25AB
            | 0x25B6
            | 0x25C0
            | 0x25FB..=0x25FE
            | 0x2600..=0x27BF
            | 0x2934..=0x2935
            | 0x2B05..=0x2B07
            | 0x2B1B..=0x2B1C
            | 0x2B50
            | 0x2B55
            | 0x3030
            | 0x303D
            | 0x3297
            | 0x3299
            | 0x1F000..=0x1FAFF
    ) && !(0x1F3FB..=0x1F3FF).contains(&(c as u32))
}

/// Accepts one emoji or a single emoji sequence (skin tones, ZWJ sequences,
/// flags, keycaps, variation selector). Rejects words, ASCII letters, spaces
/// and punctuation so a reaction can never render arbitrary text.
pub fn is_valid_emoji_reaction(raw: &str) -> bool {
    let text = raw.trim();
    if text.is_empty() || text.chars().count() > MAX_EMOJI_CHARS {
        return false;
    }
    if text.chars().any(|c| c.is_whitespace() || c.is_ascii_alphabetic()) {
        return false;
    }
    let chars: Vec<char> = text.chars().collect();
    let mut has_base = false;
    let mut index = 0usize;
    while index < chars.len() {
        let c = chars[index];
        let cp = c as u32;
        if emoji_base(c) {
            has_base = true;
            index += 1;
            continue;
        }
        if cp == 0xFE0F || cp == 0x200D || cp == 0x20E3 || (0x1F3FB..=0x1F3FF).contains(&cp) {
            index += 1;
            continue;
        }
        // Keycap sequences: digit/#/* + optional VS16 + U+20E3.
        let is_keycap_base = c.is_ascii_digit() || c == '#' || c == '*';
        if is_keycap_base {
            let mut next = index + 1;
            if chars.get(next) == Some(&'\u{FE0F}') {
                next += 1;
            }
            if chars.get(next) == Some(&'\u{20E3}') {
                has_base = true;
                index += 1;
                continue;
            }
        }
        return false;
    }
    has_base
}

pub fn run(ctx: &ToolCtx, args: &Value) -> ToolOutcome {
    let Some(raw_emoji) = args.get("emoji").and_then(Value::as_str) else {
        return invalid("tools.reactions.emojiRequired");
    };
    let emoji = raw_emoji.trim();
    if emoji.is_empty() {
        return invalid("tools.reactions.emojiRequired");
    }
    if !is_valid_emoji_reaction(emoji) {
        return invalid("tools.reactions.emojiInvalid");
    }
    let message_id = match args.get("messageId") {
        None | Some(Value::Null) => None,
        Some(Value::String(value)) => {
            let trimmed = value.trim();
            if trimmed.is_empty() {
                None
            } else if trimmed.chars().count() > MAX_MESSAGE_ID_CHARS {
                return invalid("tools.reactions.targetUnavailable");
            } else {
                Some(trimmed.to_string())
            }
        }
        Some(_) => return invalid("tools.reactions.targetUnavailable"),
    };

    let conversation = match ctx.db.get_conversation(&ctx.conversation_id) {
        Ok(Some(conversation)) => conversation,
        Ok(None) => return ToolOutcome::error(crate::i18n::t("tools.reactions.targetUnavailable")),
        Err(error) => {
            return ToolOutcome::error(crate::i18n::t_args(
                "tools.reactions.saveFailed",
                &[("error", &format!("{error:#}"))],
            ))
        }
    };
    let Some(agent_id) = conversation.agent_id.clone() else {
        return ToolOutcome::error(crate::i18n::t("tools.reactions.notAgent"));
    };

    let channel_id = match conversation.channel_id.clone() {
        Some(channel_id) => Some(channel_id),
        None => ctx
            .agent_options
            .channel_run_id
            .as_deref()
            .and_then(|run_id| ctx.db.get_agent_channel_run(run_id).ok().flatten())
            .map(|run| run.channel_id),
    };
    let now = crate::domain::now_ms();

    let content = if let Some(channel_id) = channel_id {
        match ctx
            .db
            .react_to_channel_message(&channel_id, message_id.as_deref(), &agent_id, emoji, now)
        {
            Ok(Some(_message)) => {
                if let Some(hooks) = ctx.agent_hooks.as_deref() {
                    hooks.channel_updated(&channel_id);
                }
                crate::i18n::t_args("tools.reactions.added", &[("emoji", emoji)])
            }
            Ok(None) => {
                return ToolOutcome::error(crate::i18n::t("tools.reactions.targetUnavailable"))
            }
            Err(error) => {
                return ToolOutcome::error(crate::i18n::t_args(
                    "tools.reactions.saveFailed",
                    &[("error", &format!("{error:#}"))],
                ))
            }
        }
    } else {
        match ctx.db.react_to_thread_message(
            &ctx.conversation_id,
            message_id.as_deref(),
            &agent_id,
            emoji,
            now,
        ) {
            Ok(Some(message)) => {
                ctx.emit_event(crate::events::TurnEvent::MessageUpdated { message });
                crate::i18n::t_args("tools.reactions.added", &[("emoji", emoji)])
            }
            Ok(None) => {
                return ToolOutcome::error(crate::i18n::t("tools.reactions.targetUnavailable"))
            }
            Err(error) => {
                return ToolOutcome::error(crate::i18n::t_args(
                    "tools.reactions.saveFailed",
                    &[("error", &format!("{error:#}"))],
                ))
            }
        }
    };

    ToolOutcome {
        content,
        ..Default::default()
    }
}

fn invalid(key: &str) -> ToolOutcome {
    ToolOutcome::error(format!("TOOL_INVALID_ARGS: {}", crate::i18n::t(key)))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::agents::{AgentChannelInput, AgentInput};
    use crate::domain::{
        MessageRole, PermissionMode, Settings, TurnOptions,
    };
    use std::path::PathBuf;
    use std::sync::Arc;
    use tokio_util::sync::CancellationToken;

    fn test_db() -> Arc<crate::db::Db> {
        Arc::new(crate::db::Db::open_in_memory().expect("db"))
    }

    fn agent_input(name: &str) -> AgentInput {
        AgentInput {
            name: name.to_string(),
            role: "Assistente".to_string(),
            description: String::new(),
            avatar: crate::agents::AgentAvatar::emoji("🤖"),
            department: "Geral".to_string(),
            provider_id: "opencode-go".to_string(),
            model_id: "glm-5.3-flash".to_string(),
            fallback_provider_id: None,
            fallback_model_id: None,
            reasoning: None,
            instructions: String::new(),
            starters: Vec::new(),
            capabilities: crate::agents::AgentCapabilities::default(),
            memory_enabled: false,
            workspace_id: None,
            permission_mode: PermissionMode::Edit,
            docker_image: None,
            computer_environment: "auto".to_string(),
            template: None,
        }
    }

    fn ctx_for(db: Arc<crate::db::Db>, conversation_id: &str, agent_id: Option<&str>) -> ToolCtx {
        let mut options = TurnOptions::default();
        options.agent_id = agent_id.map(str::to_string);
        ToolCtx {
            agent_options: options,
            supports_images: true,
            db,
            http: reqwest::Client::new(),
            conversation_id: conversation_id.to_string(),
            message_id: "assistant-message".to_string(),
            tool_call_id: String::new(),
            turn_id: "turn-1".to_string(),
            workspace: None,
            settings: Settings::default(),
            cancel: CancellationToken::new(),
            agent_hooks: None,
            data_dir: PathBuf::new(),
            approval: None,
            observed: None,
            journal_owner: None,
            emit: None,
            rules: Vec::new(),
            jobs: None,
            questions: None,
            turn_kind: crate::domain::TurnKind::User,
            mcp: None,
            subagent: None,
            enabled_tools: Arc::new([NAME.to_string()].into_iter().collect()),
            subagent_budget: Arc::new(std::sync::atomic::AtomicU32::new(0)),
            subagent_slots: Arc::new(tokio::sync::Semaphore::new(1)),
            skills_roots: Vec::new(),
            allowed_skills: None,
        }
    }

    fn conversation_with_messages(
        db: &crate::db::Db,
        agent_id: &str,
    ) -> (crate::domain::Conversation, String, String) {
        let conversation = db
            .create_agent_conversation(agent_id, "Thread")
            .expect("conversation");
        let first = crate::domain::ChatMessage::user(&conversation.id, "Olha o gato dormindo");
        db.insert_message(&first).expect("first");
        let answer = crate::domain::ChatMessage::assistant(&conversation.id);
        db.insert_message(&answer).expect("answer");
        let second = crate::domain::ChatMessage::user(&conversation.id, "Ele se chama Mingau");
        db.insert_message(&second).expect("second");
        (conversation, first.id, second.id)
    }

    #[test]
    fn schema_is_strict_and_mentions_optional_use() {
        let schema = schema();
        assert_eq!(schema["type"], "object");
        assert_eq!(schema["additionalProperties"], false);
        assert_eq!(schema["required"], json!(["emoji"]));
        assert_eq!(schema["properties"]["emoji"]["minLength"], 1);
        assert_eq!(schema["properties"]["emoji"]["maxLength"], MAX_EMOJI_CHARS);
        assert_eq!(definition().name, NAME);
        assert!(definition().description.contains("Optionally"));
        assert!(GUIDANCE.contains("optional"));
        assert!(GUIDANCE.contains("never required"));
    }

    #[test]
    fn validates_emoji_sequences_and_rejects_text() {
        for emoji in ["😻", "👍🏽", "❤️", "👨‍👩‍👧", "🇧🇷", "1️⃣", "🎉"] {
            assert!(is_valid_emoji_reaction(emoji), "should accept {emoji}");
        }
        for bad in ["", "   ", "hello", "😻 gato", "😻😻 texto", "a", "<3", "123"] {
            assert!(!is_valid_emoji_reaction(bad), "should reject {bad:?}");
        }
        let too_long = "😻".repeat(MAX_EMOJI_CHARS + 1);
        assert!(!is_valid_emoji_reaction(&too_long));
    }

    #[test]
    fn reacts_to_the_latest_user_message_and_replaces_own_reaction() {
        let db = test_db();
        let agent = db.create_agent(&agent_input("Ana")).expect("agent");
        let (conversation, first_id, second_id) = conversation_with_messages(&db, &agent.id);
        let ctx = ctx_for(db.clone(), &conversation.id, Some(&agent.id));

        let outcome = run(&ctx, &json!({ "emoji": "😻" }));
        assert!(!outcome.is_error, "{}", outcome.content);
        let stored = db.get_message(&second_id).expect("read").expect("second");
        assert_eq!(stored.reactions.len(), 1);
        assert_eq!(stored.reactions[0].emoji, "😻");
        assert_eq!(stored.reactions[0].agent_id.as_deref(), Some(agent.id.as_str()));
        let first = db.get_message(&first_id).expect("read").expect("first");
        assert!(first.reactions.is_empty());

        // Same agent reacts again: replaces its previous reaction.
        let outcome = run(&ctx, &json!({ "emoji": "🎉" }));
        assert!(!outcome.is_error, "{}", outcome.content);
        let stored = db.get_message(&second_id).expect("read").expect("second");
        assert_eq!(stored.reactions.len(), 1);
        assert_eq!(stored.reactions[0].emoji, "🎉");

        // An explicit id can target an older user message.
        let outcome = run(&ctx, &json!({ "emoji": "👍", "messageId": first_id }));
        assert!(!outcome.is_error, "{}", outcome.content);
        let first = db.get_message(&first_id).expect("read").expect("first");
        assert_eq!(first.reactions[0].emoji, "👍");
    }

    #[test]
    fn rejects_assistant_system_foreign_and_invalid_targets() {
        let db = test_db();
        let agent = db.create_agent(&agent_input("Ana")).expect("agent");
        let (conversation, _first_id, _second_id) = conversation_with_messages(&db, &agent.id);
        let other = db
            .create_agent_conversation(&agent.id, "Outra")
            .expect("other conversation");
        let foreign = crate::domain::ChatMessage::user(&other.id, "Outra thread");
        db.insert_message(&foreign).expect("foreign");
        let messages = db.list_messages(&conversation.id).expect("messages");
        let assistant_id = messages
            .iter()
            .find(|message| message.role == MessageRole::Assistant)
            .expect("assistant")
            .id
            .clone();
        let mut system = crate::domain::ChatMessage::system(&conversation.id, "nota");
        system.role = MessageRole::System;
        db.insert_message(&system).expect("system");

        let ctx = ctx_for(db.clone(), &conversation.id, Some(&agent.id));
        for args in [
            json!({}),
            json!({ "emoji": "   " }),
            json!({ "emoji": "texto" }),
            json!({ "emoji": "😻", "messageId": foreign.id }),
            json!({ "emoji": "😻", "messageId": assistant_id }),
            json!({ "emoji": "😻", "messageId": system.id }),
            json!({ "emoji": "😻", "messageId": "missing" }),
        ] {
            let outcome = run(&ctx, &args);
            assert!(outcome.is_error, "expected error for {args}: {}", outcome.content);
        }
    }

    #[test]
    fn channel_reactions_are_per_agent_and_keep_multiple_agents() {
        let db = test_db();
        let ana = db.create_agent(&agent_input("Ana")).expect("ana");
        let bia = db.create_agent(&agent_input("Bia")).expect("bia");
        let channel = db
            .create_agent_channel(
                &AgentChannelInput {
                    name: "Geral".to_string(),
                    member_ids: vec![ana.id.clone(), bia.id.clone()],
                    leader_agent_id: None,
                    workspace_id: None,
                },
                1,
            )
            .expect("channel");
        let post = db
            .append_agent_channel_message(&channel.id, "user", None, "Boa notícia!", &[], 10)
            .expect("post");
        let thread = db
            .get_or_create_channel_conversation(&channel.id, &ana.id, "#Geral · Ana")
            .expect("thread");
        let bia_thread = db
            .get_or_create_channel_conversation(&channel.id, &bia.id, "#Geral · Bia")
            .expect("bia thread");
        let ctx = ctx_for(db.clone(), &thread.id, Some(&ana.id));

        let outcome = run(&ctx, &json!({ "emoji": "🎉" }));
        assert!(!outcome.is_error, "{}", outcome.content);
        let stored = db.get_agent_channel_message(&post.id).expect("read").expect("post");
        assert_eq!(stored.reactions.len(), 1);
        assert_eq!(stored.reactions[0].emoji, "🎉");
        assert_eq!(stored.reactions[0].agent_id.as_deref(), Some(ana.id.as_str()));

        // A second agent (in its own hidden thread) adds its own reaction
        // without replacing Ana's.
        let outcome = run(
            &ctx_for(db.clone(), &bia_thread.id, Some(&bia.id)),
            &json!({ "emoji": "😻", "messageId": post.id }),
        );
        assert!(!outcome.is_error, "{}", outcome.content);
        let stored = db.get_agent_channel_message(&post.id).expect("read").expect("post");
        assert_eq!(stored.reactions.len(), 2);

        // Ana reacting again replaces only Ana's entry.
        let outcome = run(&ctx, &json!({ "emoji": "👍" }));
        assert!(!outcome.is_error, "{}", outcome.content);
        let stored = db.get_agent_channel_message(&post.id).expect("read").expect("post");
        assert_eq!(stored.reactions.len(), 2);
        assert_eq!(stored.reactions[0].emoji, "😻");
        assert_eq!(stored.reactions[0].agent_id.as_deref(), Some(bia.id.as_str()));
        assert_eq!(stored.reactions[1].emoji, "👍");
        assert_eq!(stored.reactions[1].agent_id.as_deref(), Some(ana.id.as_str()));
    }

    #[test]
    fn channel_rejects_agent_message_targets() {
        let db = test_db();
        let ana = db.create_agent(&agent_input("Ana")).expect("ana");
        let channel = db
            .create_agent_channel(
                &AgentChannelInput {
                    name: "Geral".to_string(),
                    member_ids: vec![ana.id.clone()],
                    leader_agent_id: None,
                    workspace_id: None,
                },
                1,
            )
            .expect("channel");
        let agent_post = db
            .append_agent_channel_message(&channel.id, "agent", Some(&ana.id), "Oi", &[], 10)
            .expect("post");
        let thread = db
            .get_or_create_channel_conversation(&channel.id, &ana.id, "#Geral · Ana")
            .expect("thread");
        let ctx = ctx_for(db.clone(), &thread.id, Some(&ana.id));
        let outcome = run(&ctx, &json!({ "emoji": "😻", "messageId": agent_post.id }));
        assert!(outcome.is_error, "{}", outcome.content);
        // No user message in the channel yet -> default target also fails.
        let outcome = run(&ctx, &json!({ "emoji": "😻" }));
        assert!(outcome.is_error, "{}", outcome.content);
    }

    #[test]
    fn requires_an_agent_bound_to_the_conversation() {
        let db = test_db();
        let conversation = db
            .create_conversation("Chat", "opencode-go", "glm-5.3-flash")
            .expect("chat conversation");
        let message = crate::domain::ChatMessage::user(&conversation.id, "Oi");
        db.insert_message(&message).expect("message");
        let ctx = ctx_for(db, &conversation.id, Some("agent-1"));
        let outcome = run(&ctx, &json!({ "emoji": "😻" }));
        assert!(outcome.is_error);
        assert!(!outcome.content.is_empty());
    }
}
