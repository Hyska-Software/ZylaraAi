---
name: webapp-testing
description: Use when testing a local web app in a browser: start the dev server, drive Playwright headless or Zylara browser tools, verify flows, capture screenshots and console logs.
---

# Testing a local web app

Verify a running web application end to end and report real evidence. Read
`references/playwright-recipes.md` for script patterns.

## Pick the driver

1. **Zylara browser tools** (Agents with `browserUse`): use
   `computer_observe` with `target: "browser"` then `computer_act` (see
   `browser-automation`) — best when the capability is on.
2. **Playwright** from the Code layout: write a small script and run it with
   `run_command`. Check availability first:
   `python -c "import playwright, sys; print(playwright.__version__)"` or
   `node -e "require.resolve('playwright')"`. If it is missing, say so — do not
   add dependencies without the user's agreement.
3. If neither is available, run the build/type checks and state clearly that the
   UI was not exercised in a browser.

## Start the server safely

- Use the bundled helper to start servers, wait for the port and clean up when
  the test finishes (`--help` for usage):

```powershell
python "<baseDir>/scripts/with_server.py" --server "npm run dev" --port 5173 -- python test_app.py
```

- Multiple servers: repeat `--server`/`--port` (for example backend 3000 + frontend 5173).
- If the server is already running, skip the helper and point the script at the
  URL. Static HTML can be opened via `file://`.

## Reconnaissance then action

1. Navigate, wait for `networkidle` (or a specific selector/response) — dynamic
   apps are not ready earlier.
2. Capture the rendered state: `page.content()`, role/name queries, screenshot.
3. Act with selectors discovered from the real DOM (role + name, labels, stable
   ids/data-testid; avoid brittle CSS paths and text that changes).
4. Wait for the expected condition (selector/text/URL) — never a fixed sleep
   when a condition can be polled.
5. Collect console messages and failed requests; assert on the user-visible
   outcome.

## Verify and report

- Cover the primary flow plus one error/empty state; viewport at desktop and
  mobile width when layout matters.
- Save screenshots to a temp folder for inspection; delete them when done unless
  the user asked for them.
- Report: server command, test script path, flows checked, assertions and
  results, console errors, screenshots taken, and anything not covered.
