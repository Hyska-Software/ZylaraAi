---
name: agent-automation
description: Use in the Agents layout to automate work: save durable memory, create routines, track delegated tasks and coordinate teammates — and know when not to automate.
---

# Agent automation

Use the Agents capabilities deliberately: durable memory for stable facts,
routines for recurring work, tasks and delegation for other agents. Read
`references/routines.md` for schedule fields and prompt templates.

## Durable memory (`memory`)

- `memory({ "action": "list" })` before saving — avoid duplicates.
- `save` with `content` (short, self-contained), `kind`
  (`fact` | `preference` | `procedure` | `note`), optional `pinned`, `scope`
  (`private` default or `shared` when the agent has shared memory).
- `update` (by `id`) and `forget` (with `id`) to keep memory clean.
- Save only stable, reusable knowledge (user preferences, definitions,
  procedures). Never store secrets, tokens, passwords or transient data.
  Limits: 4 KiB per memory, 200 memories per agent.

## Routines (`routine_*`, capability `automation`)

- `routine_list` first; then `routine_create` with `title` (≤ 80), `prompt`
  (≤ 8192), `scheduleKind` `interval` (minutes ≥ 5) or `daily` (hour/minute and
  the `daysOfWeek` bitmask: Mon=1, Tue=2, Wed=4, Thu=8, Fri=16, Sat=32, Sun=64,
  default 127). Event triggers use `triggerKind: "event"` with
  `eventKind` (`channel.message` | `task.status`) and optional `eventFilter`.
- The routine runs unattended in the agent's primary conversation: the prompt
  must be self-contained (what to check, where, what to do when the source is
  missing/stale, the output format, when to stop).
- `routine_update` edits fields (omit what should not change), `routine_delete`
  removes it. Disable with `enabled: false` instead of deleting when the user
  wants to pause.
- Create routines only for recurring work with a clear finish line. Never
  create a routine that performs destructive actions or needs interactive
  approval.

## Delegated tasks (`task_*`)

- `task_list` (filter by status/owner/channel), `task_get` (history),
  `task_cancel` (with a reason though it's not required).
- `task_wait` only when the next step depends on the result; use a short
  timeout (≤ 300 s) and re-inspect instead of blocking for long.
- `accept_task`/`decline_task` (with reason), `handoff_task` (target must
  accept), `finish_task`, `update_task`, `send_message`.

## Teammates and channels

- `agent_directory` → ids of active agents and shared channels.
- `delegate_task({ toAgentId, title, brief, acceptance, maxTurns, maxTokens,
  maxCost, deadlineMinutes })` for owned work with acceptance criteria;
  `agent_message` for short direct questions; `agent_inbox` to read DM history.
- Use `agent_usage` before long autonomous work to check the daily budget.

## When not to automate

- One-off tasks, unclear success criteria, or sources that may not exist.
- Background work cannot ask the user questions — if the task needs a decision
  or approval, do it interactively instead.
- Do not create agents or routines the user did not ask for (creation tools
  require their own capabilities and intent).
- Report what was saved/created (ids, schedule, next run) so the user can
  disable or edit it.
