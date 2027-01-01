# Root cause tracing

When the error appears deep in the call stack, trace the bad value backward to
its source instead of patching the place where it surfaces.

## Method

1. **Start where it breaks.** Copy the exact failing operation, its inputs
   (`args`, `props`, `body`, `headers`, SQL parameters) and its result.
2. **Find the caller.** Use `search_text` for the function name, or read the
   stack trace frames. Ask: what did the caller pass, where did that value come
   from, and what did the caller expect?
3. **Repeat upward** until the origin: user input, config/env, database row,
   parsed file, network response, type coercion, cache, default value or
   concurrency ordering. The origin is where the fix belongs.
4. **Record the chain** briefly:
   `user input → normalize() → cache key → query() → 500`.
   If you cannot name the link where the value changes, gather evidence at
   that boundary (log or breakpoint in a test).

## Logging at boundaries

In multi-component flows, add a single temporary log per boundary showing the
data shape (never secrets): function, key fields, length/type, and whether the
call was reached. Run once, read which boundary is the last correct one, then
remove the logs.

## Common origins

- Missing default or `None`/`null` reaching code that assumed a value.
- Off-by-one or wrong units (ms vs s, bytes vs chars).
- Encoding/EOL differences (CRLF, BOM, UTF-8 vs latin-1).
- Time zone or clock differences; stale cache.
- Race or ordering: shared mutable state, missing await.
- Path normalization differences (Windows `\`, case-insensitive FS, symlinks).

## Verify the fix at the origin

Add the regression test at the origin boundary (the input that was wrong), not
only at the symptom. Then re-run the original reproduction.
