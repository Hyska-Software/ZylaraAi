//! Decisions derived from the durable tasks of a channel run.

#[derive(Debug, PartialEq, Eq)]
pub enum TaskReadiness {
    Pending,
    NeedsHuman,
    Ready,
}

/// Bound autonomous work across all turns of a channel run.
pub fn check_budget(
    tokens: i64,
    cost: f64,
    turns: i64,
    created_at: i64,
    now: i64,
) -> anyhow::Result<()> {
    if tokens >= 2_000_000
        || cost >= 10.0
        || turns >= 64
        || now.saturating_sub(created_at) >= 86_400_000
    {
        anyhow::bail!("AGENT_CHANNEL_RUN_BUDGET: channel run limit reached");
    }
    Ok(())
}

/// Unknown statuses remain pending so that new states cannot complete a run.
pub fn task_readiness<'a>(statuses: impl IntoIterator<Item = &'a str>) -> TaskReadiness {
    let mut pending = false;
    let mut human = false;
    for status in statuses {
        match status {
            "done" | "failed" | "cancelled" | "declined" => {}
            "waiting_input" | "waiting_approval" | "review" => human = true,
            _ => pending = true,
        }
    }
    if human {
        TaskReadiness::NeedsHuman
    } else if pending {
        TaskReadiness::Pending
    } else {
        TaskReadiness::Ready
    }
}

/// Review a settled blocker once, then wait for a change or a human response.
pub fn next_waiting_status(
    current: &str,
    statuses: &[&str],
    active_turn: bool,
    changed_since_review: bool,
) -> &'static str {
    match task_readiness(statuses.iter().copied()) {
        TaskReadiness::Ready if !active_turn => "synthesis_queued",
        TaskReadiness::Ready | TaskReadiness::Pending => "waiting_tasks",
        TaskReadiness::NeedsHuman => {
            let settled = !active_turn
                && statuses.iter().all(|status| {
                    matches!(
                        *status,
                        "done"
                            | "failed"
                            | "cancelled"
                            | "declined"
                            | "waiting_input"
                            | "waiting_approval"
                            | "review"
                    )
                });
            if settled && (current == "waiting_tasks" || changed_since_review) {
                "synthesis_queued"
            } else if settled {
                "waiting_human"
            } else {
                "waiting_tasks"
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn readiness_includes_all_descendants_and_terminal_failures() {
        assert_eq!(
            task_readiness(["done", "failed", "declined"]),
            TaskReadiness::Ready
        );
        assert_eq!(task_readiness(["done", "queued"]), TaskReadiness::Pending);
        assert_eq!(
            task_readiness(["running", "waiting_input"]),
            TaskReadiness::NeedsHuman
        );
        assert_eq!(task_readiness(["future_state"]), TaskReadiness::Pending);
        assert_eq!(task_readiness([]), TaskReadiness::Ready);
    }

    #[test]
    fn budget_checks_all_limits() {
        assert!(check_budget(1, 0.1, 1, 0, 100).is_ok());
        assert!(check_budget(2_000_000, 0.0, 0, 0, 0).is_err());
        assert!(check_budget(0, 10.0, 0, 0, 0).is_err());
        assert!(check_budget(0, 0.0, 64, 0, 0).is_err());
        assert!(check_budget(0, 0.0, 0, 0, 86_400_000).is_err());
    }

    #[test]
    fn leader_reviews_a_blocker_without_repeatedly_waking() {
        assert_eq!(
            next_waiting_status("waiting_tasks", &["waiting_input", "running"], false, false),
            "waiting_tasks"
        );
        assert_eq!(
            next_waiting_status("waiting_tasks", &["waiting_input", "done"], false, false),
            "synthesis_queued"
        );
        assert_eq!(
            next_waiting_status("waiting_tasks", &["waiting_input"], true, false),
            "waiting_tasks"
        );
        assert_eq!(
            next_waiting_status("waiting_human", &["waiting_input"], false, false),
            "waiting_human"
        );
        assert_eq!(
            next_waiting_status("waiting_human", &["waiting_input"], false, true),
            "synthesis_queued"
        );
        assert_eq!(
            next_waiting_status("waiting_human", &["queued"], false, true),
            "waiting_tasks"
        );
        assert_eq!(
            next_waiting_status("waiting_human", &["done"], false, true),
            "synthesis_queued"
        );
    }
}
