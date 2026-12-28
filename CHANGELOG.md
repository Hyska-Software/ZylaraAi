# Changelog

## 0.22.4 — Unreleased

### FIXED
- **Crash on startup:** Restored the default HTTP client's built-in TLS provider. The app no longer aborts before the main window opens, even with no MCP servers configured.
- **MCP HTTP cancellation:** Tool calls cancelled before dispatch now return `MCP_CANCELLED` without sending a request to the server.