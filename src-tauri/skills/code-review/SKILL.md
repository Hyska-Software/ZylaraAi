---
name: code-review
description: Use when reviewing working-tree changes, a branch diff or a pull request for bugs, edge cases, security, tests and conventions; reports findings by severity with file and line.
---

# Code review

Review code changes for real problems, ordered by severity, grounded in the
diff and the surrounding code. Read `references/review-rubric.md` for the full
checklist.

## Scope the review

- **Working tree**: `git_status` then `git_diff` (add `staged: true` for staged
  changes, `paths` to narrow).
- **Branch against base**: `run_command` with `git diff <base>...HEAD` and
  `git_log` for the commit list.
- **Pull request**: `run_command` with `gh pr diff <n>` and `gh pr view <n>`.
- Read the repo instructions (`AGENTS.md`/`CLAUDE.md`) and the files around the
  diff so findings are grounded in context, not only changed lines.

Reviews are read-only: do not edit code during the review unless the user asks
for fixes too.

## Review order (most important first)

1. **Correctness**: logic errors, wrong conditions, off-by-one, null/empty,
   error paths swallowed, race conditions, broken API contracts, data loss,
   backwards compatibility.
2. **Edge cases** the change introduces or misses: boundaries, empty input,
   duplicates, re-entrancy, timeouts, encoding/EOL.
3. **Security**: untrusted input, injection, path traversal, secrets, authz,
   destructive operations, unsafe deserialization.
4. **Tests**: does the change come with tests that would fail without it? Do
   they assert behavior (not mocks)? Were the checks run and do they pass?
5. **Performance** on hot paths or unbounded data (queries in loops, missing
   limits, leaks).
6. **Conventions**: repo rules from `AGENTS.md`, i18n, naming, error style,
   docs/contracts updated when behavior or interfaces changed.
7. **Scope and maintainability**: unrelated churn, dead code, hidden coupling.

## Output format

Findings first, then context:

```
[high] `src/lib/users.ts:42` — `loadUser` reads `result[0]` without checking
for an empty result; an unknown id throws. Return `null` instead and cover the
case with a test.
```

- Severity: `critical` (data loss, security, broken build), `high` (bug in the
  common path), `medium` (edge case, missing test), `low` (clarity, minor
  convention).
- Every finding has `path:line`, what is wrong, why it matters and the concrete
  fix. Verify the line by reading the file — never invent locations.
- Do not list style preferences as bugs; if no real issues exist, say so and
  note what was verified and what was not (for example checks not run).
- Summarize at the end: findings by severity, tests/checks reviewed.

## Delegated review

`task` with `subagent_type: "review"` runs read-only (no shell, no `read_skill`).
Because subagents cannot read this skill, paste the rubric sections that matter
and the exact diff scope into the `prompt`; ask for findings in the format
above. Review the returned findings against the code before reporting them.
