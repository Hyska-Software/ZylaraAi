//! `attach_file` — attach an existing workspace file to the current agent
//! message as a real artifact (the card is rendered inline in the Agents
//! conversation). The source file is copied into the app-owned artifact store;
//! the workspace file is never modified.

use serde_json::{json, Value};

pub const NAME: &str = "attach_file";
/// Matches the largest output artifact accepted by `run_code`.
pub const MAX_ATTACH_BYTES: u64 = 25 * 1024 * 1024;

pub fn schema() -> Value {
    json!({
        "type": "object",
        "properties": {
            "path": {
                "type": "string",
                "description": "Caminho relativo de um arquivo existente dentro do workspace do agente (ex.: \"relatorio.pdf\", \"saida/grafico.png\"). O arquivo é copiado para os artefatos do app e aparece como card na conversa; o workspace não é alterado."
            }
        },
        "required": ["path"],
        "additionalProperties": false
    })
}
