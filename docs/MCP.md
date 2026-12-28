# MCP client — transports, dual-era protocol and OAuth 2.1

> Source of truth for `src-tauri/src/mcp/**`, `commands/mcp.rs`, Settings → MCP and the
> `mcp_manage` setup card. Keep this file in sync with behavior changes.

## Coverage (2026/2027)

Zylara targets the transports and protocol eras used by current agent-facing MCP servers:

| Area | Supported |
| --- | --- |
| Transports | **stdio** (newline-delimited JSON-RPC over a child process) and **Streamable HTTP** (one POST per JSON-RPC message, JSON or request-scoped SSE response) |
| Legacy protocol | Handshake `initialize` → `notifications/initialized`, versions `2025-11-25`, `2025-06-18`, `2025-03-26`, `2024-11-05` (server-selected downgrade respected); `Mcp-Session-Id` and `MCP-Protocol-Version` on HTTP |
| Modern protocol | `2026-07-28` stateless: no handshake, `server/discover` probe, per-request `_meta.io.modelcontextprotocol/{protocolVersion,clientInfo,clientCapabilities}`, `resultType`, `MCP-Protocol-Version`/`Mcp-Method`/`Mcp-Name`/`Mcp-Param-*` headers |
| Auth | None, static secret headers (API keys/bearer), OAuth 2.1: Protected Resource Metadata (RFC 9728), AS metadata (RFC 8414 / OIDC discovery with exact `issuer` check), pre-registered client or Dynamic Client Registration (`application_type: "native"`), PKCE S256 (required), loopback redirect, RFC 8707 `resource`, RFC 9207 `iss`, refresh tokens, 401 retry once, `insufficient_scope` surfaces auth-required |
| Tools | Pagination, JSON/SSE, `structuredContent` fallback, `isError`, `x-mcp-header` validation/extraction (invalid tools excluded on HTTP), Base64 header encoding sentinel, cancellation (`notifications/cancelled` on stdio; closing the response stream on HTTP), `notifications/tools/list_changed` cache invalidation |
| UI / agent | Settings → MCP: connection summary (active/connected counts, status chips, last refresh), explicit refreshing state, per-server transport/status tiles, error and sign-in callouts with inline actions, disabled/untested hints, inline removal confirmation, config path, and a View tools button on the MCP card that opens a dedicated tools modal grouped by server with filter and contextual empty states; stdio/HTTP, URL, secret headers, OAuth sign-in/sign-out, protocol/auth badges; `mcp_manage` (`transport`, `url`, `header_requirements`); setup card OAuth flow that keeps the pending request until login + save/test succeed |

### Out of scope (first cycle)

- Deprecated HTTP+SSE transport from `2024-11-05` (Streamable HTTP only; legacy servers that only
  expose HTTP+SSE surface a clear `MCP_HTTP` error).
- Experimental `io.modelcontextprotocol/tasks` extension.
- CIMD (Client ID Metadata Documents) — desktop clients would need to host a public HTTPS metadata
  document; DCR and pre-registered clients remain available through the deprecation window.
- `sampling`, `roots`, `logging` (deprecated/removed in 2026-07-28).
- Interactive MRTR/elicitation, native resources/prompts. The client advertises empty
  `clientCapabilities`; servers requiring unsupported capabilities surface
  `MCP_CAPABILITY_REQUIRED` / `MCP_INPUT_REQUIRED` instead of a false success.

## Configuration (`<app-data>/mcp.json`)

```json
{
  "servers": [
    {
      "name": "fs",
      "command": "npx",
      "args": ["-y", "@modelcontextprotocol/server-filesystem", "C:\\work"],
      "enabled": true
    },
    {
      "name": "stripe",
      "transport": "http",
      "url": "https://mcp.stripe.com",
      "headerKeys": ["Authorization"],
      "oauthClientId": null,
      "enabled": true
    }
  ]
}
```

- `transport` defaults to `stdio`; old `mcp.json` files remain valid.
- `command`, `args`, `cwd`, `env` apply to stdio. HTTP requires `url`; **https** is mandatory except
  loopback hosts (`localhost`, `127.0.0.1`, `::1`). URLs with embedded credentials or fragments are
  rejected.
- Header values are **never** written to `mcp.json`: `header_keys` lists names, values live in
  `<app-data>/secrets.json` under `mcp.headers.<server>.<lowercase-name>`. OAuth credentials live in
  `mcp.oauth.<server>.<issuer>` (bound to the issuer; `McpOAuthCredential` is redacted in `Debug`).
- Reserved protocol header names (`Host`, `Content-Length`, `Accept`, `Content-Type`, `Mcp-*`, …)
  are rejected.

## Protocol negotiation

### stdio

1. Spawn the process (Windows resolves bare commands to `.exe/.cmd/.bat/.com` shims first) with stdio piped; on Windows the child console window is hidden (`CREATE_NO_WINDOW`). macOS and Linux spawn it directly in its own process group, with no terminal window.
2. Probe with modern `server/discover` (15 s timeout):
   - `DiscoverResult` → modern `2026-07-28`.
   - `-32022 UnsupportedProtocolVersionError` → modern only; select a mutual modern version from
     `data.supported` or fail with `MCP_PROTOCOL` (no `initialize` fallback).
   - Any other JSON-RPC error or timeout → legacy `initialize`, trying `2025-11-25` down to
     `2024-11-05` and respecting `data.supported`.
3. Legacy: `initialize` waits 60 s, extending to 180 s while stderr suggests an OAuth/browser flow
   (`mcp-remote`). Send `notifications/initialized` after success.
4. Modern requests inject `_meta` per request; no `initialize` is sent.

### Streamable HTTP

1. POST modern `server/discover` with `MCP-Protocol-Version`, `Mcp-Method`, auth and `_meta`.
2. `400` with a recognized modern JSON-RPC error (`-32022/-32021/-32020`) → modern negotiation.
   Other 4xx/5xx bodies (empty, non-modern, `-32601`) → legacy `initialize`.
3. Legacy captures `Mcp-Session-Id` and sends `MCP-Protocol-Version` and `Mcp-Session-Id` on every
   later request; `notifications/initialized` is POSTed; DELETE is attempted on shutdown.
   `2025-11-25` and `2025-06-18` send the protocol header; earlier revisions omit it.
4. Modern responses may be JSON or SSE; notifications on the stream (`notifications/tools/list_changed`)
   invalidate the cached tool list. `resultType: "input_required"` is surfaced as
   `MCP_INPUT_REQUIRED`.
5. A tool call already cancelled before HTTP dispatch returns `MCP_CANCELLED` without posting to
   the server. While reading the response, cancellation takes priority over a ready result.

## OAuth 2.1 flow

1. `mcp_oauth_start(name)` probes the MCP URL for `401 WWW-Authenticate`, discovers PRM
   (`resource_metadata` or well-known path/root), then AS metadata (RFC 8414 + OIDC endpoints in the
   spec order). The document `issuer` must exactly equal the expected issuer.
2. Client registration priority: pre-registered `oauthClientId` (+ optional secret in secrets) →
   existing registration for this server+issuer → DCR with `application_type: "native"`.
   PKCE S256 is mandatory: metadata without `code_challenge_methods_supported: ["S256"]` is rejected.
3. Opens the system browser with `response_type=code`, `client_id`, `redirect_uri` (ephemeral
   `http://127.0.0.1:<port>/callback`), `code_challenge`, `state`, `resource` and optional scope
   (from `WWW-Authenticate` scope, else PRM `scopes_supported`; adds `offline_access` only when the AS
   advertises it).
4. `mcp_oauth_wait(attempt_id)` waits for the loopback callback, validates `state`, `iss` (required
   when the AS advertises `authorization_response_iss_parameter_supported`, and compared exactly when
   present) and exchanges the code with `code_verifier` + `resource`. Tokens are stored in
   `secrets.json`; the command refreshes the server and returns the redacted status.
5. `mcp_oauth_cancel(attempt_id)` cancels; `mcp_oauth_sign_out(name)` clears tokens while keeping
   client registration for the next sign-in.

Static `Authorization` headers take precedence over OAuth. OAuth tokens never appear in status, events,
logs or the model context. The MCP HTTP client disables redirects so bearer tokens cannot leak
cross-origin.

## Setup card and agent flow

- `mcp_manage configure` accepts `transport: "http"`, `url` and `header_requirements`
  (names/descriptions only, never values). The pending setup draft carries `transport`, `url`,
  `headerKeys` and `headerRequirements`.
- The card builds `headers`/`keepHeaders` (same keep semantics as `env`/`keepEnv`).
- When `respond_mcp_setup` saves and tests an HTTP server that returns `auth_required`, it releases
  the claim without resolving the pending request and returns `action: "auth_required"`. The card
  shows “Sign in with OAuth”, calls `mcp_oauth_start`/`mcp_oauth_wait`, then resubmits the same input;
  the second save connects and resolves the setup as `saved`.

## Error codes (stable prefixes)

| Prefix | Meaning |
| --- | --- |
| `MCP_INVALID` / `MCP_SPAWN` / `MCP_HTTP` / `MCP_UNAVAILABLE` / `MCP_TIMEOUT` / `MCP_CANCELLED` | Local validation, process, transport, timeout and cancellation failures |
| `MCP_PROTOCOL` | JSON-RPC error or malformed protocol response (includes `-32020/-32021/-32022` context) |
| `MCP_INIT` | Handshake/negotiation failure (lists tried/supported versions) |
| `MCP_AUTH_REQUIRED` | HTTP 401 (or 403 insufficient scope) without usable credentials; UI shows sign-in |
| `MCP_CAPABILITY_REQUIRED` | Modern `-32021` with `requiredCapabilities` |
| `MCP_INPUT_REQUIRED` | Modern MRTR `InputRequiredResult` (elicitation/sampling/roots not supported yet) |
| `MCP_OAUTH_*` | Discovery, PKCE, registration, callback, issuer/state, token, timeout/cancel failures |

## Limits and security

- HTTP responses: 4 MB body cap; SSE event buffer 4 MB, 10k events; 60 s request timeout; OAuth
  metadata/token responses 512 KB; loopback redirect TTL 10 min.
- No redirects for MCP/OAuth HTTP requests; endpoints other than loopback must be HTTPS.
- Secrets (headers, OAuth tokens/client secrets) are kept in `secrets.json` (atomic write, owner-only
  permissions on Unix, corrupt files preserved) and redacted from `Debug`.
- Tool schemas with invalid `x-mcp-header` annotations are excluded from `tools/list` on HTTP with a
  local warning; stdio ignores annotations.
