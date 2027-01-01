# Plan format reference

Template expected by Zylara Plan mode (`submit_plan`). Write in the user's
response language. Merge sections only for trivial changes.

## Template

```markdown
# <Short title>

## Objective
<One sentence: what will be true when done.>

## Current context
- Exact files/symbols involved (`path/to/file.ts:42 fnName`), current behavior.
- Constraints and assumptions (runtime, compatibility, data, dependencies).

## Scope
**In:** <bullets>
**Out:** <bullets>

## Changes per file
| File | Symbol/area | Change | Why |
| --- | --- | --- | --- |
| `src/app.ts` | `loadUser()` | validate empty id | prevents crash |

## Steps (ordered)
1. **<step>** — files/symbols; observable completion criterion.
2. …

## Tests and verification
- Commands and cases, expected results (exit code, test names, manual check).
- Nested ecosystems need their own check (e.g. `src-tauri/Cargo.toml`).

## Risks, edge cases and rollback
- Risk → mitigation.
- Compatibility/migration notes.
- Rollback: how to undo (revert commit, remove files, toggle flag).

## Acceptance checklist
- [ ] criterion 1
- [ ] criterion 2
```

## Limits and validation

- Minimum 300 characters (`PLAN_TOO_BRIEF` below that); target 2–6k, maximum 20k.
- Exact paths and symbols from files you read — never guessed.
- Code blocks only for ambiguous interfaces (≤ 10 lines).
- Each step has a completion criterion that can be observed (command output,
  file, test result), not "done" or "implemented".
- The plan is the contract for the implementation turn; after approval, execute
  it step by step and verify with the stated checks.

## Review outcomes

| Decision | What happens next |
| --- | --- |
| Approve and run | Execute the plan with the current permission mode. |
| Approve and review each edit | Execute; every write still asks for approval. |
| Keep planning | The feedback is persisted; revise the plan answering every point and submit again. |
| Run as goal | The plan becomes the session objective and the first round starts. |

## Plan-mode investigation tips

- `read_file` (with `offset`/`limit`) for the target code and its callers; check
  the nearest test for the current behavior.
- `search_text` to find the symbol's uses; `git_log`/`git_diff` for recent intent.
- `task` with `explore` only when a broad area is genuinely unmapped; inline the
  exact question.
- Do not run the full test suite during planning; name the checks the
  implementation will run.
- If a decision only the user can make blocks the design, call `ask_user` with
  short options instead of guessing.
