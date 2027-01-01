# Testing patterns reference

## Structure

- **Arrange → Act → Assert**: build input, execute the one thing, assert the
  observable outcome. One Act per test.
- **Given/When/Then** naming or comments when it helps readability.
- Avoid shared mutable state between tests; create fresh fixtures per test
  (temp directory, in-memory database, fresh server).
- Deterministic time/randomness: pass a clock or seed; never depend on the real
  date.

## Naming

- Describe behavior, not implementation: `rejects empty email`,
  `retries failed operations 3 times`, `returns 404 for unknown artifact`.
- If the name needs "and", split the test.

## Table-driven and parametrized tests

Use them for the same behavior with different inputs (boundaries, invalid
values, encodings). Include one failing and one passing case so the table is
not vacuous.

## Edge cases to consider

- Empty / null / missing fields; whitespace and Unicode (non-ASCII names).
- Boundaries: 0, 1, max length, max size, timeout at exactly the limit.
- Duplicates, ordering, concurrent access, retries.
- Error paths: invalid input, missing file, permission denied, network error.
- Backwards compatibility: existing data formats and legacy rows.

## Async and time

- Wait on conditions (poll until a predicate or timeout), never fixed sleeps
  longer than necessary; see the `systematic-debugging` skill's
  `references/condition-based-waiting.md`.
- Bound every wait with a timeout and fail with a useful message.
- Clean up servers, ports and subprocesses in the test teardown.

## Mocks, fakes and fixtures

- Prefer real code and real temporary files; fake only external boundaries.
- Never assert on mock call counts when an observable outcome exists.
- Verify that a fake behaves like the real dependency for the property under
  test (errors, pagination, empty results).
- Understand a dependency's side effects before mocking it.

## Integration tests and scripts

- A script that reproduces a bug is a temporary test: keep it only until a real
  test covers the case.
- For CLI tools: assert exit code, stdout/stderr and produced files.
- For HTTP: bind an ephemeral port, wait for readiness, clean up.

## When the project has no test runner

1. Check the project profile and README for a command first (the `run_checks`
   tool lists detected checks).
2. If there is a manifest (`package.json`, `Cargo.toml`, `pyproject.toml`),
   use the framework already implied by the repo; adding one new dev dependency
   needs the user's agreement.
3. Otherwise write a small stdlib smoke script under `scripts/` and tell the
   user its limits.
