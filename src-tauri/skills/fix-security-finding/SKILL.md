---
name: fix-security-finding
description: Use when a security scan, report or reviewer reported a vulnerability in the code: confirm reachability, reproduce safely, apply a minimal fix, add a regression test and verify.
---

# Fix a security finding

Triage and fix one reported vulnerability (SAST/SCA alert, audit report, bug
bounty, reviewer comment) without guessing and without breaking the product.

## 1. Understand the finding

- Read the full report: rule/class, severity, file, line, data flow/source and
  sink, linked advisory.
- Read the cited code and its callers (`read_file`, `search_text`) and the
  middleware/validation around it.

## 2. Confirm reachability

Answer in writing:

- What is the **source** of the untrusted input and who controls it?
- What is the **sink** and what can it do (query, execute, write, leak)?
- Which **preconditions** are required (role, configuration, feature flag,
  local access)? Is there an existing control that already blocks it?
- Is the finding **real**, **partially real** (different trigger) or **not
  applicable** (dead code, not reachable, test-only)? Show the evidence.

## 3. Reproduce safely

- Use a local, minimal reproduction (unit test or small local script) that
  demonstrates the impact without touching real systems or data.
- Never run payloads against production, shared services or third-party
  systems; never print secrets.
- If a reproduction is impossible, say why and proceed with the structural fix.

## 4. Fix the root cause

- The minimal change at the root: validate/encode/parameterize the input, add the
  missing authorization/ownership check, restrict the path/URL, remove the secret
  (and tell the user to rotate it), update the dependency, etc.
- Prefer standard helpers already used in the codebase; keep error messages
  actionable but free of details that help an attacker.
- Do not "fix" by blocking a single payload or disabling a security control.

## 5. Regression test and verification

- Add a test that fails before the fix and passes after (attack input rejected,
  authorization enforced, path outside the root refused).
- Run the narrowest checks for the touched code and the project checks
  (`run_checks` after the last edit); report real exit codes.
- If the finding involves a dependency or config outside the code, state it and
  what the user must do.

## 6. Report

Finding (id/rule) → confirmation (real / partial / not applicable) → root cause
→ fix (`path:line`) → regression test → checks run → residual risk or
recommended hardening. Keep the report concise and evidence-based.
