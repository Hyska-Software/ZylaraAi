//! Reusable multi-step workflows for the Agentes layout.
//!
//! A playbook stores an ordered list of steps; a run materializes each step as
//! an ordinary `AgentTask`, so the existing scheduler, governor, lease and
//! budget machinery does the actual work. A `gate` step is simply a task put
//! into `waiting_approval`, which the Work view already knows how to resume.

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, State};
use tokio::time::{sleep, Duration};

use crate::agents::{AgentPlaybook, AgentPlaybookRun, AgentPlaybookStep, AgentTaskInput};
use crate::db::Db;
use crate::domain::now_ms;
use crate::state::AppState;

fn to_error(error: impl std::fmt::Display) -> String {
    format!("{error:#}")
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentPlaybookInput {
    pub title: String,
    pub description: String,
    pub steps_json: String,
}

fn normalize_input(input: &AgentPlaybookInput) -> Result<(String, String, String), String> {
    let title = input.title.trim();
    let description = input.description.trim();
    if title.is_empty() || title.chars().count() > 120 {
        return Err(crate::i18n::t("playbooks.errors.titleInvalid"));
    }
    if description.chars().count() > 2_000 {
        return Err(crate::i18n::t("playbooks.errors.descriptionInvalid"));
    }
    let steps: Vec<AgentPlaybookStep> = serde_json::from_str(&input.steps_json)
        .map_err(|_| crate::i18n::t("playbooks.errors.stepsInvalid"))?;
    if steps.is_empty() || steps.len() > 20 {
        return Err(crate::i18n::t("playbooks.errors.stepsCount"));
    }
    let mut ids = std::collections::HashSet::new();
    for step in &steps {
        if step.id.trim().is_empty()
            || !ids.insert(step.id.trim())
            || step.prompt.trim().is_empty()
            || step.prompt.chars().count() > 8_192
        {
            return Err(crate::i18n::t("playbooks.errors.stepsInvalid"));
        }
    }
    Ok((
        title.to_string(),
        description.to_string(),
        serde_json::to_string(&steps).map_err(to_error)?,
    ))
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct PlaybookRunEvent {
    run_id: String,
    playbook_id: String,
    status: String,
    current_step: usize,
}

fn emit_run(app: &AppHandle, run: &AgentPlaybookRun) {
    let _ = app.emit(
        "zylara:agent-playbook-run",
        PlaybookRunEvent {
            run_id: run.id.clone(),
            playbook_id: run.playbook_id.clone(),
            status: run.status.clone(),
            current_step: run.current_step,
        },
    );
}

fn update_run(
    app: &AppHandle,
    db: &Db,
    id: &str,
    status: &str,
    current_step: usize,
    last_result: Option<&str>,
    error: Option<&str>,
    task_ids_json: &str,
) {
    let now = now_ms();
    if db
        .update_agent_playbook_run(
            id,
            status,
            current_step,
            last_result,
            error,
            task_ids_json,
            now,
        )
        .is_ok()
    {
        if let Ok(Some(run)) = db.get_agent_playbook_run(id) {
            emit_run(app, &run);
        }
    }
}

fn create_step_task(
    db: &Db,
    playbook: &AgentPlaybook,
    steps: &[AgentPlaybookStep],
    run: &AgentPlaybookRun,
    task_ids: &[String],
) -> Result<crate::agents::AgentTask, String> {
    let step = &steps[run.current_step];
    let input = AgentTaskInput {
        to_agent_id: step
            .to_agent_id
            .clone()
            .unwrap_or_else(|| playbook.owner_agent_id.clone()),
        title: format!(
            "{} · {}/{}",
            playbook.title,
            run.current_step + 1,
            steps.len()
        ),
        brief: match run.last_result.as_deref() {
            Some(previous) if !previous.trim().is_empty() => {
                format!("Previous step result:\n{previous}\n\n{}", step.prompt)
            }
            _ => step.prompt.clone(),
        },
        parent_task_id: task_ids.last().cloned(),
        ..Default::default()
    }
    .normalize()?;
    db.create_agent_task(&input, None, None, true, now_ms())
        .map_err(to_error)
}

async fn run_playbook(app: AppHandle, run_id: String) {
    let state = app.state::<AppState>();
    let db = &state.db;
    loop {
        let Some(run) = db.get_agent_playbook_run(&run_id).ok().flatten() else {
            return;
        };
        if matches!(run.status.as_str(), "done" | "failed" | "cancelled") {
            return;
        }
        let Some(playbook) = db.get_agent_playbook(&run.playbook_id).ok().flatten() else {
            update_run(&app, db, &run_id, "failed", run.current_step, None, Some("playbook deleted"), &run.task_ids_json);
            return;
        };
        let steps: Vec<AgentPlaybookStep> = match serde_json::from_str(&playbook.steps_json) {
            Ok(steps) => steps,
            Err(_) => {
                update_run(&app, db, &run_id, "failed", run.current_step, None, Some("invalid steps"), &run.task_ids_json);
                return;
            }
        };
        if run.current_step >= steps.len() {
            update_run(&app, db, &run_id, "done", run.current_step, run.last_result.as_deref(), None, &run.task_ids_json);
            return;
        }
        let step = &steps[run.current_step];
        let mut task_ids: Vec<String> = serde_json::from_str(&run.task_ids_json).unwrap_or_default();
        let existing = task_ids
            .get(run.current_step)
            .and_then(|id| db.get_agent_task(id).ok().flatten());
        let task = match existing {
            Some(task) => task,
            None => match create_step_task(db, &playbook, &steps, &run, &task_ids) {
                Ok(task) => {
                    if step.gate {
                        // A gate is a normal task paused before execution. The
                        // user resumes it from the Work view; no approval card
                        // is needed in an unattended runner.
                        if db
                            .transition_agent_task(
                                &task.id,
                                None,
                                None,
                                "waiting_approval",
                                "user",
                                serde_json::json!({ "playbook_run_id": run_id }),
                                None,
                                None,
                                now_ms(),
                            )
                            .is_err()
                        {
                            update_run(&app, db, &run_id, "failed", run.current_step, None, Some("gate transition failed"), &run.task_ids_json);
                            return;
                        }
                    }
                    task_ids.push(task.id.clone());
                    let json = serde_json::to_string(&task_ids).unwrap_or_else(|_| "[]".to_string());
                    update_run(&app, db, &run_id, "running", run.current_step, None, None, &json);
                    sleep(Duration::from_millis(1_000)).await;
                    continue;
                }
                Err(error) => {
                    update_run(&app, db, &run_id, "failed", run.current_step, None, Some(&error), &run.task_ids_json);
                    return;
                }
            },
        };
        if step.gate && task.status == "waiting_approval" {
            sleep(Duration::from_millis(1_000)).await;
            continue;
        }
        if matches!(
            task.status.as_str(),
            "done" | "failed" | "cancelled" | "declined"
        ) {
            if task.status == "done" {
                let next = run.current_step + 1;
                update_run(
                    &app,
                    db,
                    &run_id,
                    "running",
                    next,
                    task.result.as_deref(),
                    None,
                    &run.task_ids_json,
                );
                sleep(Duration::from_millis(500)).await;
                continue;
            }
            update_run(&app, db, &run_id, "failed", run.current_step, None, Some(&task.status), &run.task_ids_json);
            return;
        }
        sleep(Duration::from_millis(1_000)).await;
    }
}

#[tauri::command]
pub fn list_agent_playbooks(
    state: State<'_, AppState>,
    agent_id: String,
) -> Result<Vec<AgentPlaybook>, String> {
    state.db.list_agent_playbooks(&agent_id).map_err(to_error)
}

#[tauri::command]
pub fn create_agent_playbook(
    state: State<'_, AppState>,
    agent_id: String,
    input: AgentPlaybookInput,
) -> Result<AgentPlaybook, String> {
    let agent = state
        .db
        .get_agent(&agent_id)
        .map_err(to_error)?
        .ok_or_else(|| crate::i18n::t("agents.errors.boundaryAgentMissing"))?;
    if !agent.capabilities.automation {
        return Err(crate::i18n::t("playbooks.errors.automationRequired"));
    }
    let (title, description, steps_json) = normalize_input(&input)?;
    let now = now_ms();
    state
        .db
        .create_agent_playbook(&AgentPlaybook {
            id: uuid::Uuid::new_v4().to_string(),
            owner_agent_id: agent_id,
            title,
            description,
            steps_json,
            created_at: now,
            updated_at: now,
        })
        .map_err(to_error)
}

#[tauri::command]
pub fn update_agent_playbook(
    state: State<'_, AppState>,
    id: String,
    input: AgentPlaybookInput,
) -> Result<AgentPlaybook, String> {
    let (title, description, steps_json) = normalize_input(&input)?;
    state
        .db
        .update_agent_playbook(&id, &title, &description, &steps_json, now_ms())
        .map_err(to_error)?;
    state
        .db
        .get_agent_playbook(&id)
        .map_err(to_error)?
        .ok_or_else(|| crate::i18n::t("playbooks.errors.notFound"))
}

#[tauri::command]
pub fn delete_agent_playbook(
    state: State<'_, AppState>,
    id: String,
) -> Result<(), String> {
    if !state.db.delete_agent_playbook(&id).map_err(to_error)? {
        return Err(crate::i18n::t("playbooks.errors.notFound"));
    }
    Ok(())
}

#[tauri::command]
pub fn start_agent_playbook(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
) -> Result<AgentPlaybookRun, String> {
    let playbook = state
        .db
        .get_agent_playbook(&id)
        .map_err(to_error)?
        .ok_or_else(|| crate::i18n::t("playbooks.errors.notFound"))?;
    let agent = state
        .db
        .get_agent(&playbook.owner_agent_id)
        .map_err(to_error)?
        .ok_or_else(|| crate::i18n::t("playbooks.errors.notFound"))?;
    if !agent.capabilities.automation {
        return Err(crate::i18n::t("playbooks.errors.automationRequired"));
    }
    let now = now_ms();
    let run = state
        .db
        .create_agent_playbook_run(&AgentPlaybookRun {
            id: uuid::Uuid::new_v4().to_string(),
            playbook_id: playbook.id.clone(),
            owner_agent_id: playbook.owner_agent_id.clone(),
            status: "queued".to_string(),
            current_step: 0,
            last_result: None,
            error: None,
            task_ids_json: "[]".to_string(),
            created_at: now,
            updated_at: now,
        })
        .map_err(to_error)?;
    emit_run(&app, &run);
    let run_id = run.id.clone();
    tauri::async_runtime::spawn(async move {
        run_playbook(app, run_id).await;
    });
    Ok(run)
}

#[tauri::command]
pub fn list_agent_playbook_runs(
    state: State<'_, AppState>,
    playbook_id: Option<String>,
    limit: Option<i64>,
) -> Result<Vec<AgentPlaybookRun>, String> {
    state
        .db
        .list_agent_playbook_runs(playbook_id.as_deref(), limit.unwrap_or(20).clamp(1, 100))
        .map_err(to_error)
}

#[tauri::command]
pub fn get_agent_playbook_run(
    state: State<'_, AppState>,
    id: String,
) -> Result<Option<AgentPlaybookRun>, String> {
    state.db.get_agent_playbook_run(&id).map_err(to_error)
}
