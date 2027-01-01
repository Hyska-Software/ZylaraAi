---
name: systematic-debugging
description: Use for any bug, failing test, build failure, unexpected behavior or performance regression; finds the root cause before proposing or applying fixes.
---

# Systematic debugging

Always find the root cause before attempting fixes. A symptom fix is a failure.

No fix until phase 1 is complete — even when the issue looks simple, the user is
in a hurry, or you have already tried something.

## Phase 1 — Root cause investigation

1. **Read the error carefully**: full stack trace, file paths, line numbers,
   error codes, warnings right before the failure. They often name the cause.
2. **Reproduce consistently**: find the exact command/steps and whether it
   fails every time. If it is not reproducible, gather more evidence — do not
   guess. Check whether it is environment-specific.
3. **Check recent changes**: `git_status`, `git_diff`, `git_log` — new code,
   dependencies, config, environment differences.
4. **Instrument component boundaries** (multi-component systems: UI → API →
   DB, or build → sign → install): log what enters and leaves each layer, verify
   config propagation and state, run once, then look at *where* it breaks.
5. **Trace data flow backward** to where the bad value originates — fix at the
   source, not at the symptom. Use `references/root-cause-tracing.md` for deep
   stacks.

## Phase 2 — Pattern analysis

Find working examples next to the broken code and compare. Read the reference
implementation completely before adapting it. List every difference (config,
dependencies, assumptions) — do not dismiss one as "that can't matter".

## Phase 3 — Hypothesis and minimal test

- State one hypothesis: "I think X is the root cause because Y".
- Make the smallest change or probe that tests it; one variable at a time.
- If it works, go to phase 4. If not, form a *new* hypothesis — never stack
  fixes on top of an unverified one.
- If you do not understand something, say so and gather evidence; do not
  pretend.

## Phase 4 — Implement the fix

1. Reproduce the bug with a failing test first (use `test-driven-development`
   for the test itself). If no test runner exists, keep the smallest script.
2. Fix the root cause with a single, minimal change; no opportunistic
   refactors.
3. Verify: the test passes, the original command/repro passes, nothing else
   broke (`run_checks` / narrowest check after the last edit).
4. **If the fix does not work**: count attempts. Under 3, return to phase 1 with
   the new information. At 3 failures, stop and question the architecture
   (coupling, shared state, wrong assumption) and discuss with the user via
   `ask_user` before trying a fourth fix.

## Special cases

- **Timing / flaky behavior**: replace arbitrary sleeps with condition polling —
  `references/condition-based-waiting.md`.
- **Validation gaps**: after fixing the root cause, add validation at the other
  layers that made the bug reachable — `references/defense-in-depth.md`.
- **No root cause found**: document exactly what you checked and what remains;
  add defensive handling (retry, timeout, clear error) and say the investigation
  was inconclusive.

## Red flags — stop and go back to phase 1

- "Quick fix now, investigate later", "just try changing X and see".
- Multiple changes at once, or a fix that revealed a new problem elsewhere.
- Proposing fixes before tracing the data or reading the error.
- "One more attempt" after two failed fixes.
- A fix that requires a large refactor to stick.

## Quick reference

| Phase | Key activities | Done when |
| --- | --- | --- |
| 1 Root cause | read error, reproduce, recent changes, instrument | you can state what fails and why |
| 2 Pattern | find working example, compare | differences listed |
| 3 Hypothesis | one theory, minimal test | confirmed or replaced |
| 4 Implementation | failing test, single fix, verify | test passes, repro is gone |
