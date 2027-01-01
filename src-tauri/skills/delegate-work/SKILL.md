---
name: delegate-work
description: Use when splitting work across task subagents (explore, review, general, worker) or delegating to other Agents; covers briefs, parallel batches, limits and reviewing results.
---

# Delegating work

Delegate when it saves context or time, not to look busy. Reading a file or
answering a small question yourself takes a few calls — do it directly.

## `task` subagents (Code and Agents)

| `subagent_type` | Use for | Can do |
| --- | --- | --- |
| `explore` | map an unknown area, answer a search question | read/search/git read only |
| `review` | critique a diff or proposal | read/search/git read only |
| `general` | other read-only analysis | read/search/git read only |
| `worker` | a well-scoped implementation slice | read + write/edit + `run_command`/`run_checks` + `todo_write` |

Limits to plan around:

- **Depth 1**: a subagent cannot delegate further. Each `task` returns a final
  summary; the child conversation is kept for audit.
- **Workers** require the parent in **Autonomous** mode and Plan mode off; they
  get no MCP, `ask_user`, `task`, `goal`, plan, GenUI, computer/browser or
  background jobs. Their file edits land in the parent's changes.
- **No `read_skill` in subagents**: paste the instructions or rubric they need
  directly into the `prompt` (or point to a file path inside the workspace).
- Independent `task` calls can be sent in the same batch and run in parallel;
  workers run in parallel in Code — do not point two workers at the same files.

### Brief template

```
Goal: <one sentence>
Context: <repo paths, files, what the user asked; constraints>
Do: <concrete steps, files to inspect/change, commands to run>
Do not: <out of scope, files to leave alone>
Verify: <commands and expected result>
Report: <files changed, check output/exit codes, blockers, unresolved questions>
```

Keep the brief self-contained: the child sees only the brief, the workspace and
the read-only project context — not this conversation. For `review`, include
the diff scope and the finding format (severity, `path:line`, fix).

## Reviewing delegated results

- Read the returned evidence; check the diff (`git_diff`) for worker changes.
- Re-run the narrowest check when the worker's report is the only evidence of
  success.
- Do not forward a child's claim as your own until you have checked it.
- Close the loop: what was done, what was verified, what remains.

## Agents layout: teammates and channels

- `agent_directory` lists active agents and shared channels you belong to
  (ids only; other agents' instructions and memories are not exposed).
- `delegate_task` assigns owned work with acceptance criteria and optional
  budgets (`maxTurns`, `maxTokens`, `maxCost`, `deadlineMinutes`). Use it for
  work another agent should own; use `task` for subagents of your own turn.
- `task_list`/`task_get`/`task_wait`/`task_cancel` track delegated tasks;
  `accept_task`, `decline_task`, `handoff_task`, `finish_task` move them.
- `agent_message` sends a short direct message (no immediate turn), `agent_inbox`
  reads the DM history; use channels for team coordination.
- Use `task_wait` only when the next step depends on the result (short timeout,
  then inspect).

## Stop conditions

Report back instead of retrying: budget exhausted (`DELEGATION_DEPTH`,
`SUBAGENT_MODE_REQUIRED`), the child failed twice for the same reason, or the
decision needs the user (`ask_user` in the parent).
