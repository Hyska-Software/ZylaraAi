---
name: mcp-builder
description: Use when building an MCP server (TypeScript SDK or Python) to expose a service to Zylara: design tools, schemas, pagination, errors, test it and connect it with mcp_manage.
---

# Building an MCP server

Create a Model Context Protocol server that lets Zylara (and other MCP clients)
use a service through well-designed tools. Read
`references/mcp-best-practices.md`, then the language guide
(`references/typescript-server.md` or `references/python-server.md`).

## 1. Research and design

- Read the target API documentation (`web_search`/`fetch_url`), note auth,
  pagination, rate limits, ids, write operations and error shapes.
- Decide the tool surface: prefer comprehensive coverage of the API's main
  resources plus a few workflow tools for frequent multi-step jobs. Name tools
  `service_action` (for example `github_list_issues`, `calendar_create_event`).
- Design each tool:
  - JSON Schema inputs with types, enums, descriptions and examples; validate
    ranges and require ids for writes.
  - concise description of what it does and **when to use it**;
  - structured output (JSON `structuredContent` when the SDK supports it) plus a
    short text summary; never return unbounded dumps;
  - pagination (`limit`, cursor/offset) with bounded defaults;
  - actionable errors: what failed, why and what to try next (no secrets);
  - annotations: `readOnlyHint`, `destructiveHint`, `idempotentHint`,
    `openWorldHint`;
  - confirmation/dry-run for destructive or costly operations when possible.

## 2. Implement

- **TypeScript** (recommended for new servers): current SDK
  `@modelcontextprotocol/server` (v2) with Zod schemas. Use the legacy
  `@modelcontextprotocol/sdk` (v1) only if the project already depends on it;
  do not mix the two.
- **Python**: `mcp` SDK with `FastMCP` (`@mcp.tool()`); type hints/Pydantic for
  schemas.
- Transport: `stdio` for local servers, **Streamable HTTP** for remote ones
  (stateless JSON where possible); bind a health endpoint when HTTP.
- Keep auth outside the tools: read tokens from env/config; never log them.
  Respect a dry-run/read-only mode when the user asks for it.

## 3. Test

- Build/typecheck and run the project's tests (`run_checks` / `run_command`).
- Smoke test the server: start it over stdio and list/call a tool with the MCP
  Inspector (`npx @modelcontextprotocol/inspector`) or a tiny stdlib client
  script that sends `initialize` + `tools/list` + `tools/call`. Add fixture
  tests for request builders and error mapping.
- Test one read tool against real data and one write tool in a safe/dry-run
  mode; verify pagination and an invalid input.

## 4. Connect it to Zylara

Use `mcp_manage` (never edit secret files directly):

```json
{"action":"configure","name":"my-service","transport":"stdio","command":"node","args":["C:/tools/my-service/dist/index.js"],"env_requirements":[{"key":"MY_SERVICE_TOKEN","description":"API token","secret":true,"required":true}],"notes":"Local MCP server for My Service","source_url":"https://docs.example.com/mcp"}
```

- For remote servers use `"transport":"http","url":"https://…/mcp"` with
  `header_requirements` (header names only, e.g. `Authorization`) — OAuth 2.1
  is completed by the user in the setup card when the server supports it.
- Never pass secret values through `mcp_manage`; the user fills them in the
  card. `configure` saves and tests the connection; `test` re-checks an existing
  server; `list` shows status and tools; `remove` deletes a server.
- After the user fills the card, the server tools appear in the catalog as
  `mcp__<server>__<tool>` and can be called directly.

## 5. Report

Server name, transport, tools exposed, how it was tested, how to configure it
in Zylara (the `mcp_manage` call used), and any manual step left for the user
(credentials, OAuth). Never claim the connection works before `mcp_manage`
reports it connected.
