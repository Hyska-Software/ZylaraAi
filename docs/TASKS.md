# Delegated tasks — contract

> State: schema, state machine, tools, background scheduler, multiple
> turns with budget, real cancellation, lease heartbeat, immediate handoff,
> resume and global kanban board. Tasks are durable work with an owner,
> budget and their own thread.

## Model

`agent_tasks`:

- `owner_agent_id`, `created_by_agent_id`, `created_by_user`;
- `channel_id`, `parent_task_id` (maximum depth 2);
- `title`, `brief`, `acceptance`;
- `status`: `queued | accepted | running | waiting_input | waiting_approval |
  review | handoff_pending | done | cancelled | failed | declined`;
- `max_turns`, `max_tokens`, `max_cost`, `deadline_at`;
- `conversation_id` (agent-owned task conversation; once created, visible under
  the owner in Agents and usable as a normal conversation),
  `origin_conversation_id` (who delegated), `result`, `result_artifact_ids`;
- `lease_until`, `handoff_count`, `version`.

`agent_task_events` records every transition (from/to, actor, JSON payload) for
auditing. `conversations.task_id` links the thread to the task.

## Transitions

- `queued → accepted | running | declined | cancelled | failed`
- `accepted → running | review | done | declined | handoff_pending | cancelled |
  failed`
- `running → waiting_input | waiting_approval | review | done | handoff_pending |
  queued | accepted | declined | failed | cancelled`
- `waiting_* → queued | running | accepted | handoff_pending | cancelled |
  failed`
- `review → queued | running | accepted | done | handoff_pending | failed |
  cancelled`
- `handoff_pending → accepted | running | queued | declined | cancelled |
  failed` (legacy rows; new transfers already enter `accepted`)

`version`/`lease_until` prevent two runners on the same task. The claim uses CAS;
the lease expires after 30 min, the runner renews it every 5 min and the sweep recovers
`running` with an expired lease. `queued`/`accepted` with an expired deadline become
`failed` (`AGENT_TASK_DEADLINE`).

## Tools

Creation/transfer (capability `delegation`): `delegate_task`,
`handoff_task`, `send_message`.
Owner (always available): `task_list`, `task_get`, `task_wait`, `task_cancel`,
`accept_task`, `decline_task`, `update_task`, `finish_task`.

- `delegate_task` — creates a task for another agent; rejects self-delegation,
  inherits the channel (including from a task thread) and the parent task. A channel
  leader can use the tool even with the `delegation` capability off; other
  members still require the capability.
- `task_list` / `task_get` — scoped to the caller's owner/creator/channel.
- `task_wait` — waits up to 300 s for a stable state (`done`, `failed`,
  `cancelled`, `declined`, `review`, `waiting_input`, `waiting_approval`);
  returns `waitTimedOut` without changing the task.
- `task_cancel` — owner or creator ends a non-terminal task; the transition
  is audited in `agent_task_events`. The running turn observes the new status
  on the next step (cooperative cancellation); the UI command remains the
  path to stop immediately.
- `accept_task` / `decline_task` — accept/decline by the owner.
- `handoff_task` — transfers immediately (max 3), clears `conversation_id` and
  requires the target to be a channel member; declining on the first turn is possible.
- `update_task` — progress (`running`, `waiting_input`, `waiting_approval`,
  `review`).
- `finish_task` — validated result + artifacts; owner only.
- `send_message` — posts to the channel if the agent is a member (16k chars).

Limits:

- 3 open tasks per agent;
- delegation depth 2;
- 3 handoffs per task;
- per-task budget (turns/tokens/cost), deadline and local daily limit
  per agent;
- tasks outside a run execute with `approvals: None`/`questions: None`.
  Coordinated tasks use the interactive approval and question records.
  The answer to `waiting_input` is recorded before re-enqueueing the task.

## Runner

`commands/tasks.rs`:

- ticks every 5 s in parallel; sweeps deadline/lease and does not wait for a
  task to finish before picking up the next ones;
- picks up `queued`/`accepted` and acquires a `ConcurrencyGovernor` slot per turn;
- CAS `claim` + lease heartbeat per owner; never reuses another owner's
  thread (handoff creates a new thread);
- creates/reuses the task thread (`mode=agent`, `task_id`) and emits a task update
  after a new conversation is linked, so the Agents sidebar refreshes while it runs;
- runs up to `max_turns` (16 steps per turn), checking deadline/cost/tokens
  before each continuation; `TurnResult.error` becomes a failure, not success;
- stops at `waiting_input`/`waiting_approval`/`review`; `resume_agent_task`
  returns it to `queued`;
- `run_agent_task_now` starts in the background and returns without blocking;
- `cancel_agent_task` cancels the turn/conversation before changing the status and the
  runner does not write a terminal transition after cancellation;
- terminals deliver a `system` message at `origin_conversation_id`
  (result as data, not instruction) and post to the channel when applicable;
  when the owner finishes via the `finish_task` tool, the runner observes `done` and
  posts the result to the channel even without transitioning the task again;
- each task turn persists `turn_events` and emits `zylara:turn-event`, so
  opening the task thread during execution shows streaming/steps instead of
  an empty transcript;
- tasks created from a channel leader's thread are held while
  the leader's turn is active; its reply is posted first and the next
  scheduler tick starts the tasks;
- emits `zylara:agent-task-updated` (with `originConversationId`) on claim, on
  each relevant transition and at the end.

## UI

- Agent menu → **Tasks** (`AgentTasksDialog`): lists, creates, runs now,
  resumes, cancels and shows budget/result/deadline.
- **Task board** button at the top of the sidebar (`AgentTaskBoardDialog`):
  columns Queued / In progress / Waiting / Review / Completed /
  Closed, cards with owner/budget/status, open thread, resume,
  reassign and cancel. The board shows only tasks with activity in the
  last 24h and each column scrolls independently when it has more than two
  tasks. It renders as a Clesson `.ui-card` Dialog with a tonal toolbar,
  horizontally scrollable tonal lane wells hosting `.ui-card` cards, a tonal
  `AgentTaskResponseForm` and loading/error wells.
- **Activity** dialog lists renderer turns and background turns recorded
  in the backend, pending approvals/questions and tasks waiting for the user.
- Channel: task messages use the same history; the result is posted
  as an agent message and emits `zylara:agent-channel-updated`.
- Events update the renderer via `zylara:agent-task-updated`.

## Current limitations

- The board is global (sidebar), not embedded per channel.
- Background task approvals rely on the card/notification; there is no
  automatic reassignment on failure.
- The scheduler only runs while the app is open (local-first).
