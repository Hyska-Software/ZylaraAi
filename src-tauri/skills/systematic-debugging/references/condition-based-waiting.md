# Condition-based waiting

Replace fixed sleeps and arbitrary timeouts in tests and scripts with polling
until a condition is true (or a bounded timeout expires).

## Pattern

```
deadline = now + timeout
while now < deadline:
    if condition(): return success
    sleep(small interval, e.g. 25–100 ms, growing mildly)
raise TimeoutError("expected <condition> after <timeout>")
```

Example (settings.ts, tests/helpers):

```ts
async function waitFor(predicate: () => boolean | Promise<boolean>, timeoutMs = 5000, label = 'condition') {
  const deadline = Date.now() + timeoutMs;
  let lastError: unknown;
  while (Date.now() < deadline) {
    try {
      if (await predicate()) return;
    } catch (error) {
      lastError = error;
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`timed out after ${timeoutMs}ms waiting for ${label}${lastError ? `: ${String(lastError)}` : ''}`);
}
```

## Rules

- The condition is observable (file exists, element visible, port accepting,
  log line present, job status terminal) — not "enough time passed".
- Always bound the wait and include what you were waiting for in the timeout
  message.
- Keep the polling interval small for fast operations and back off for slow
  ones; avoid busy loops.
- For flaky tests: identify the real race (shared state, ordering, missing
  await, uncontrolled timer) before adding a wait.
- For servers: wait until the port answers a request/HTTP health check, not a
  fixed delay after spawning.
- Clean up timers and child processes in `finally`.
