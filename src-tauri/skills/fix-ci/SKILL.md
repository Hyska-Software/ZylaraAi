---
name: fix-ci
description: Use when a GitHub Actions check fails on a PR or branch: inspect failing checks and logs with gh, reproduce locally, fix the root cause and re-check.
---

# Fix failing CI checks

Diagnose failing **GitHub Actions** checks on a pull request, reproduce the
failure locally, fix the root cause and verify. Other CI providers are out of
scope — report their details URL and stop.

## Prerequisites

- Code layout with `run_command` and `run_checks`.
- `gh` installed and authenticated: `gh --version` then `gh auth status`.
  If not authenticated, tell the user to run `gh auth login` (needs `repo` and
  `workflow` scopes).

## 1. Inspect the failing checks

Preferred: run the bundled helper (handles `gh` field drift, job-log fallbacks
and snippet extraction):

```powershell
python "<baseDir>/scripts/inspect_pr_checks.py" --repo . --pr <number-or-url>
```

Useful flags: `--json` for machine-readable output, `--max-lines 200`,
`--context 20`. Omit `--pr` to use the current branch's PR. The helper exits
with code 1 when failures remain and prints the failing check names, run links
and a bounded log snippet.

Manual fallback:

```powershell
gh pr checks <pr> --json name,state,bucket,link,workflow
gh run view <run_id> --log-failed
gh run view <run_id> --log
gh api "repos/<owner>/<repo>/actions/jobs/<job_id>/logs"
```

If `gh` rejects a field, rerun with the fields it lists. If the check link is
not a GitHub Actions run (for example an external provider), report the URL
only — do not guess the cause.

## 2. Summarize the failure

State: failing check name, workflow, run URL, the error snippet and the
command/test that failed. Say explicitly when logs are missing or truncated.

## 3. Reproduce locally

- Find the command from the log (test runner, build, lint) and run it with
  `run_command` from the right `workdir` (or `run_checks` when it matches a
  detected check).
- If it passes locally, compare versions/config: the workflow file
  (`.github/workflows/*.yml`), Node/Python/Rust version, OS, env vars (names
  only — never print values), lockfile.
- If it fails, you have a reproduction — continue with `systematic-debugging`
  instead of guessing.

## 4. Fix the root cause

- Fix the code/test/build config — **never** disable or skip a test, add a
  blanket ignore, or change the workflow only to make the check green.
- Use `test-driven-development`: make the failing case a local test first.
- Keep the change minimal and within the task's scope.

## 5. Verify

- Re-run the failing command plus `run_checks` after the last edit; read the
  exit code.
- Do not push or modify the PR unless the user asked (see `ship-changes`); if
  you do push, suggest `gh pr checks` to confirm the run.
- Report: failing check → root cause → files changed → local verification
  (commands and exit codes) → remaining risks.
