//! Persistent channel to the graphical container's `zylara-agent`.
//!
//! One `docker exec -i` child is kept per conversation and speaks JSON lines
//! over stdin/stdout. This avoids paying a new `docker exec` (and `scrot` +
//! `docker cp`) for every screenshot/action while preserving the container's
//! own isolation.

use std::collections::HashMap;
use std::process::Stdio;
use std::sync::{Arc, OnceLock};
use std::time::Duration;

use serde_json::{json, Value};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader, Lines};
use tokio::process::{Child, ChildStdin, ChildStdout};

use crate::domain::Settings;

struct DockerAgent {
    _child: Child,
    stdin: ChildStdin,
    stdout: Lines<BufReader<ChildStdout>>,
    next_id: u64,
}

fn agents() -> &'static parking_lot::Mutex<HashMap<String, Arc<tokio::sync::Mutex<DockerAgent>>>> {
    static AGENTS: OnceLock<
        parking_lot::Mutex<HashMap<String, Arc<tokio::sync::Mutex<DockerAgent>>>>,
    > = OnceLock::new();
    AGENTS.get_or_init(Default::default)
}

async fn agent_for(container: &str) -> anyhow::Result<Arc<tokio::sync::Mutex<DockerAgent>>> {
    if let Some(existing) = agents().lock().get(container).cloned() {
        return Ok(existing);
    }
    let mut command = tokio::process::Command::new("docker");
    command
        .args([
            "exec",
            "-i",
            container,
            "python3",
            "/usr/local/bin/zylara-agent",
            "--stdio",
        ])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .kill_on_drop(true);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        command.creation_flags(CREATE_NO_WINDOW);
    }
    let mut child = command
        .spawn()
        .map_err(|error| anyhow::anyhow!("COMPUTER_AGENT_UNAVAILABLE: docker exec falhou: {error}"))?;
    let Some(stdin) = child.stdin.take() else {
        anyhow::bail!("COMPUTER_AGENT_UNAVAILABLE: stdin do agente indisponível");
    };
    let Some(stdout) = child.stdout.take() else {
        anyhow::bail!("COMPUTER_AGENT_UNAVAILABLE: stdout do agente indisponível");
    };
    let agent = Arc::new(tokio::sync::Mutex::new(DockerAgent {
        _child: child,
        stdin,
        stdout: BufReader::new(stdout).lines(),
        next_id: 1,
    }));
    let mut map = agents().lock();
    Ok(map
        .entry(container.to_string())
        .or_insert_with(|| agent.clone())
        .clone())
}

/// Drops a cached agent; dropping the last Arc kills the `docker exec` child.
pub fn forget(container: &str) {
    agents().lock().remove(container);
}

pub async fn request(
    settings: &Settings,
    data_dir: &std::path::Path,
    conversation_id: &str,
    op: &str,
    args: Value,
) -> anyhow::Result<Value> {
    super::ensure_container(settings, data_dir, conversation_id).await?;
    let container = super::container_for(settings, conversation_id);
    let shared = agent_for(&container).await?;
    let mut guard = tokio::time::timeout(Duration::from_secs(20), shared.lock())
        .await
        .map_err(|_| anyhow::anyhow!("COMPUTER_AGENT_TIMEOUT: agente do desktop ocupado"))?;
    let id = guard.next_id;
    guard.next_id = guard.next_id.wrapping_add(1);
    let payload = json!({ "id": id, "op": op, "args": args }).to_string() + "\n";
    let result: anyhow::Result<Value> = async {
        tokio::time::timeout(Duration::from_secs(35), guard.stdin.write_all(payload.as_bytes()))
            .await
            .map_err(|_| anyhow::anyhow!("COMPUTER_AGENT_TIMEOUT: escrita para o agente"))??;
        guard.stdin.flush().await?;
        let line = tokio::time::timeout(Duration::from_secs(35), guard.stdout.next_line())
            .await
            .map_err(|_| anyhow::anyhow!("COMPUTER_AGENT_TIMEOUT: resposta do agente"))??;
        let Some(line) = line else {
            anyhow::bail!(
                "COMPUTER_AGENT_UNAVAILABLE: o agente do desktop não respondeu; atualize a imagem do desktop privado em Configurações → Agentes"
            );
        };
        let value: Value = serde_json::from_str(&line)
            .map_err(|error| anyhow::anyhow!("COMPUTER_AGENT_INVALID: {error}"))?;
        if value.get("ok").and_then(Value::as_bool) != Some(true) {
            let message = value
                .get("error")
                .and_then(Value::as_str)
                .unwrap_or("COMPUTER_AGENT_FAILED");
            anyhow::bail!("{message}");
        }
        Ok(value.get("result").cloned().unwrap_or(Value::Null))
    }
    .await;
    drop(guard);
    if result.is_err() {
        forget(&container);
    }
    result
}
