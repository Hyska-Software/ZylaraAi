---
name: test-driven-development
description: Use when implementing a feature, bug fix or refactor in code; write the failing test first, verify it fails for the right reason, implement the minimal fix and refactor.
---

# Test-driven development

Write the test first. Watch it fail. Write only enough code to pass. Refactor.
If you did not watch the test fail, you do not know it tests the right thing.

## When to use

New features, bug fixes, refactors and behavior changes in any codebase with a
test runner. Exceptions: throwaway prototypes and config-only edits — say when
you are skipping it and why.

## The cycle

### 1. RED — write one failing test

- One behavior per test, clear name describing the behavior (not "test1"), real
  code paths; mock only unavoidable boundaries (network, clock, subprocess).
- Bug fix: reproduce the bug with the smallest failing test before touching the
  code.
- Look at the nearest existing test in the repo to match the framework and
  helpers; put the test where the project keeps its tests.

### 2. Verify RED — watch it fail for the right reason

Run the narrowest command that runs that test (`run_checks` for the detected
project check, or `run_command` with the runner and the specific file). Confirm:

- it fails (not a syntax/import error);
- the failure message is the expected missing behavior;
- if it passes immediately, you are testing existing behavior — fix the test.

### 3. GREEN — minimal code

Write the simplest code that makes the test pass. Do not add features, extra
options or "while I'm here" refactors that no test requires. Run again: the new
test passes and the other tests still pass.

### 4. REFACTOR — clean up while green

Remove duplication, improve names, extract helpers. No behavior change; keep
tests passing.

### 5. Repeat

Next failing test for the next slice. Update the plan/todo list as you go.

## Good tests

- **Minimal**: one thing. If the name contains "and", split it.
- **Behavioral**: assert on observable results and errors, not on private calls.
- **Honest**: before writing an assertion, name the production change that would
  make it fail. If nothing would, the test proves nothing.
- **Complete enough**: the edge cases the change introduces (empty, null,
  boundary, duplicate, error path, concurrency/timeout when relevant).
- Test-only code stays in tests or test helpers.

See `references/testing-patterns.md` for structure, naming, async and fixture
patterns.

## Rationalizations — none are valid

| Excuse | Reality |
| --- | --- |
| "Too simple to test" | Simple code breaks; the test takes seconds. |
| "I'll add tests after" | Tests written after pass immediately and prove nothing. |
| "I already tested manually" | Manual checks leave no regression guard. |
| "Keep the code as reference, write tests first" | You will adapt it; delete it and start from the test. |
| "The repo has no tests" | Add a test with the repo's runner (or the minimal runner it implies) and tell the user. |

If you wrote production code before the test by mistake, delete it and start
from the failing test — do not keep a copy.

## Verification before claiming done

After the last edit, run the narrowest check that exercises the change
(`run_checks`, or `run_command` with `workdir` for a nested manifest) and read
the exit code. Report the real result: passing, failing or skipped and why.
