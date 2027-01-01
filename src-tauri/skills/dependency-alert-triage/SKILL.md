---
name: dependency-alert-triage
description: Use when a dependency vulnerability alert (Dependabot, SCA, audit) needs triage: check affected usage, update or patch, verify builds and tests, and document the decision.
---

# Triage a dependency vulnerability alert

Decide whether a vulnerable dependency alert affects this project and resolve
it with evidence. Use the Code layout (`run_command`, `run_checks`) with the
repository's package manager.

## 1. Read the alert

- Package, current version, patched minimum version, vulnerable version range,
  severity, advisory link/CVE/GHSA, and the vulnerable function/feature if
  listed.
- Check the actual installed version in the lockfile (`package-lock.json`,
  `pnpm-lock.yaml`, `Cargo.lock`, `uv.lock`, `poetry.lock`, `go.sum`…) — the
  alert may already be fixed or refer to a transitive package.

## 2. Check whether the vulnerable code is used

- Search the repo for the package's affected API (`search_text`), direct and
  indirect usage, and exposed entry points.
- Determine: **affected** (the vulnerable path is reachable), **not affected**
  (the package is absent, the function is unused, or a mitigation blocks it),
  or **unknown** (need more evidence).
- Record the evidence (paths, lockfile line, why not reachable). Do not simply
  assume "not affected".

## 3. Resolve

**If affected:**

1. Update the dependency to a patched version (`npm install pkg@version`,
   `pnpm update`, `cargo update -p pkg`, `uv lock --upgrade-package`, etc. —
   the repo's package manager only; do not mix lockfiles).
2. If the vulnerable package is transitive, use the package manager's override
   mechanism or update the parent that depends on it.
3. If no fixed version exists, apply the narrowest mitigation: disable the
   vulnerable feature, validate input at the boundary, or pin to a patched fork
   only with the user's agreement.
4. Re-generate the lockfile and review the diff (`git_diff`) for unexpected
   upgrades.
5. Run the build/tests (`run_checks` or the project's commands) and verify the
   installed version is no longer in the vulnerable range.

**If not affected:** document why (evidence) and tell the user how to dismiss
the alert in the platform (for example Dependabot "dismiss with reason").

## 4. Report

| Field | Content |
| --- | --- |
| Alert | package, current → fixed version, severity |
| Verdict | affected / not affected / unknown + evidence |
| Change | files/lockfile updated, commands run |
| Verification | checks and results (exit codes) |
| Follow-up | breaking changes, user actions (dismiss, rotate, deploy) |
