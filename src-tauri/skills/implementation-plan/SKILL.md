---
name: implementation-plan
description: Use when planning a change before editing, including Zylara Plan mode (submit_plan); produces an implementation-ready plan with exact files, ordered steps, verification and acceptance.
---

# Implementation plan

Produce a plan another engineer can execute without re-deciding the design.
Read `references/plan-format.md` for the exact template and limits.

## In Zylara Plan mode

Plan mode restricts edits and mutating commands; only read-only inspection is
allowed. Sequence:

1. **Investigate just enough**: read the entry points, modules, tests and docs
   the change needs (`read_file`, `list_dir`, `search_text`, `git_status`,
   `git_diff`). Use `task` with `subagent_type: "explore"` only for genuinely
   unmapped areas. Stop once the evidence is enough to name exact files and
   symbols.
2. **Write the plan** in the user's response language, following the eight
   sections in `references/plan-format.md`. Typical size: 2–6k characters
   (minimum 300 — shorter plans are rejected with `PLAN_TOO_BRIEF`; maximum 20k).
3. **Call `submit_plan({ "plan": "<markdown>" })`.** The turn pauses for the
   user's decision:
   - **Approve and run** → execute the plan.
   - **Approve and review each edit** → execute with more approvals.
   - **Keep planning** (with feedback) → address every point, keep accepted
     decisions and resubmit. Do not restart from scratch.
   - **Run as goal** → the approved plan becomes the objective; start the first
     round.
4. **After approval**, follow the plan; when reality diverges, say so and adjust
   the plan explicitly instead of improvising silently.

## Outside Plan mode

Use the same eight-part structure in a response or a file:

- Chat: offer the plan inline (or `create_file("plan-<slug>.md", …)` for long
  plans).
- Code: if the user wants tracking, keep the task list with `todo_write` (one
  `in_progress` at a time; update after verifying each step; clear with `[]` at
  the end) and break the work into steps of 2–5 minutes with exact files and a
  verification command per step.

## Rules

- Never invent paths, symbols, commands or counts — cite what you read.
- Steps are ordered and each has an observable completion criterion ("check X
  exits 0", "file Y exists with Z", "test A passes").
- Cover the edge cases that the implementation must handle; say what is out of
  scope.
- Code only for ambiguous interfaces (≤ 10 lines); no full implementation or
  diff in the plan.
- Verification names the real checks of every ecosystem touched, including
  nested manifests (e.g. `src-tauri/Cargo.toml` needs its own check).
- Risks include rollback (delete files, revert commit, disable flag).
- Acceptance criteria are a short checklist the user can verify.
