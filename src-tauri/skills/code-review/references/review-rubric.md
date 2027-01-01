# Review rubric reference

Use the questions that apply to the change; skip areas the diff does not touch.

## Correctness

- Do the conditions express the intended logic? Any inverted check, `&&` vs
  `||`, missing negation?
- Null/undefined/empty/missing-key paths: what happens when data is absent?
- Boundaries: off-by-one, first/last item, zero, maximum size, timezone/DST.
- Errors: are failures handled or swallowed? Does the caller learn about them?
  Are error messages actionable and free of secrets?
- State: race conditions, stale cache, re-entrancy, partial writes, cleanup on
  failure.
- Concurrency/async: every promised awaited? ordering assumptions? cancellation?
- API contracts: response/field names, status codes, backwards compatibility
  for stored data and existing clients.
- Migrations: data transformation reversible? handles existing rows/old files?

## Edge cases

- Empty collections, single element, duplicates, very long strings, Unicode.
- Missing optional fields, unknown enum values, malformed input.
- Repeated invocation (idempotency), retries after a partial success.
- Path handling: traversal, symlinks, Windows separators/case, hidden files.
- Resource limits: unbounded loops, large files, pagination, memory growth.

## Security

- Untrusted input reaches SQL, shell, HTML, regex, URL fetch or file paths
  without validation/escaping/allowlist.
- Authorization checks on every mutating or reading path; default deny.
- Secrets: not logged, not stored in code, not sent to the model output.
- Destructive operations: confirmed, scoped, reversible.
- Dependencies and scripts: new external code reviewed; no `pip install`/remote
  code execution hidden in the change.

## Tests

- Would the new/changed test fail if the fix/main feature were removed?
- Do tests cover the edge cases above and assert behavior rather than internals?
- Are mocks limited to external boundaries? No sleeps where a condition works.
- Were checks run after the last edit, and did they pass? Which ones were not
  run and why?

## Conventions and docs

- `AGENTS.md` rules: ownership, contracts, TDD, verification, language rules.
- UI text through i18n; no hardcoded strings; accessible names on icon buttons.
- Contracts/docs updated when interfaces, limits or behaviors change.
- No unrelated formatting or renames mixed into the change.
