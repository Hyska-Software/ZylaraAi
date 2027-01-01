# Defense in depth

After the root cause is found and fixed, decide whether a second layer should
also reject the bad state — so the same mistake is caught earlier next time.

## Layers to consider

1. **Input boundary**: validate types, ranges, required fields and encodings
   where external data enters (user request, file read, webhook, CLI arg).
2. **Domain/logic boundary**: validate invariants before the operation that
   depends on them (non-empty path, known status, consistent totals).
3. **Storage/transport boundary**: constraints, schema validation, escaping,
   parameterized queries.
4. **Output/display**: escaping, truncation, safe rendering of untrusted text.

## Rules

- Fix the root cause first; validation is an addition, not a substitute.
- Validate with clear, actionable error messages (what was expected, what was
  received — without echoing secrets).
- Do not duplicate the same check in five places: put it at the closest layer
  to the data source and keep domain invariants explicit.
- Add a test per layer you add when it changes observable behavior.

## Environment assumptions

Bugs often come from assumptions about the environment: locale, path separators,
file locks, ports, time zone, missing optional tools, permissions.

- Detect capability before using it; fail with instructions when it is missing.
- Prefer APIs that avoid the assumption (e.g. `pathlib`/`Path` instead of manual
  separators; UTF-8 explicitly when reading files).
- When an assumption cannot be removed, check it early and report it clearly.
