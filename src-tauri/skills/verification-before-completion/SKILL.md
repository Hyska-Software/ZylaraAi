---
name: verification-before-completion
description: Use before claiming work is done, fixed or passing; runs the narrowest fresh check after the last edit and reports real exit codes, skipped checks and failures.
---

# Verification before completion

Evidence before claims. Never claim a command, test or build passed unless you
ran it in this turn and saw the exit code.

## Checklist

1. **Identify the checks for every ecosystem changed.** Root manifests
   (`package.json`, `Cargo.toml`, `pyproject.toml`…) and nested manifests (e.g.
   `src-tauri/Cargo.toml`) each have their own check; a check for one language
   does not cover another.
2. **Run the narrowest check that exercises the change after the last
   behavioral edit**: `run_checks` (project-detected checks) or `run_command`
   with `workdir` for nested manifests and targeted test files. Read the exit
   code and the output tail.
3. **If it fails**: fix it or report exactly what failed. Do not re-run a check
   hoping for a different result, and do not report success from partial output.
4. **Re-run only when code changed again** after the last passing run. A passing
   check stays valid through documentation-only edits.
5. **Report honestly**: passed/failed counts, exit codes, durations when useful,
   and which checks were skipped or not run and why. State what remains
   unverified instead of hiding it.
6. **Clean up**: stop background jobs you no longer need (`job_list`,
   `job_kill`), remove temporary QA files, clear the task list with
   `todo_write([])` when the work is finished.

## Avoid

- Running the full suite for a localized change when the narrowest check covers
  it (unless the repository's gate requires the full suite).
- Re-running the same passing check to confirm what the tool already showed.
- "It should work", "I already ran it earlier" (before the last edit), or
  claiming success without reading the result.
- Re-formatting unrelated code to make a check pass.

## When a check cannot run

If the environment blocks it (missing interpreter, no test runner, no network),
say which check is missing and what you attempted. A hard failure that blocks
progress is an honest final answer; a false "done" is not.

## Before the final response

- The user's requested change is implemented and verified, or
- a decision only the user can make blocks it — ask with `ask_user`, or
- the blocker is stated with the exact missing piece and evidence.

Do not end with a report that the work is partial while executable work
remains.
