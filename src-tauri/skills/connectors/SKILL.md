---
name: connectors
description: Use when a task needs an external app or service: discover and call Composio tools or MCP servers (mcp_manage), check connections, share setup links and never invent tool slugs.
---

# Connectors (Composio apps and MCP servers)

Reach external apps through the tools the user has connected. Read this before
acting on external services; never pretend to call an app that is not connected.

## What is available

- **MCP servers**: tools named `mcp__<server>__<tool>` appear in your catalog
  when a server is enabled; `mcp_manage` configures/tests/removes servers.
- **Composio**: managed app connectors accessed through `composio__search`,
  `composio__schemas`, `composio__multi_execute`, `composio__connections` and
  `composio__wait`.
- If neither covers the task, say so and suggest configuring the app's MCP
  server or connector (see `mcp-builder` to build one).

## Composio flow

1. `composio__connections` with no arguments → which apps are already connected.
2. `composio__search` with atomic queries naming the app and the action, e.g.
   "create a GitHub issue in owner/repo" / "list Slack channels". Omitting
   `session_id` starts a new workflow; keep the `data.session.id` it returns and
   pass it to every later call in the same workflow.
3. `composio__schemas` with the returned `tool_slugs` and that `session_id`
   only. Never invent a slug.
4. If the needed toolkit is not connected, call `composio__connections` with
   `toolkits` (and the `session_id`), show the returned link to the user and
   call `composio__wait` (bounded) instead of polling.
5. `composio__multi_execute` with schema-compliant `arguments`, `tool_slugs` and
   the `session_id`. External systems are changed — confirm destructive or
   costly actions with the user first. If the result contains `inputRequests`,
   repeat the same call with `input_responses` and the unchanged `request_state`.
6. Summarize what changed and include the app's ids/links returned by the tool.

## MCP flow

- `mcp_manage({ "action": "list" })` → servers, status and tools.
- Configure with `mcp_manage({ "action": "configure", ... })`:
  - stdio: `name`, `command`, `args`, optional `cwd`, `env_requirements`
    (`[{key, description, required, secret}]` — **keys only, never values**);
  - http: `name`, `transport: "http"`, `url` (https; http only on loopback),
    `header_requirements` (header names only); OAuth 2.1 is completed by the
    user in the setup card when the server requires it;
  - include `notes` and the official `source_url` (research it with
    `web_search`/`fetch_url` first when unsure).
- Saving opens a setup card for the user to fill secrets/approve. `test` checks
  an existing server, `remove` deletes one (the tool itself asks for
  confirmation).
- After the server is connected, its tools appear in later turns as
  `mcp__<server>__<tool>`; call them directly with schema-compliant arguments.

## Choosing and safety

- Prefer the path the user already has (connected app > configure a server).
  Composio fits common SaaS; MCP fits custom/local servers or a provider's
  official server.
- Least privilege: request only the tools you need; read before write; confirm
  deletions, messages to other people, payments and any irreversible action.
- Never paste secrets into arguments, notes or chat; if a tool result includes
  credentials, do not repeat them.
- Respect the permission policy and the tool result; an error from the app is
  data — report it instead of retrying blindly.
