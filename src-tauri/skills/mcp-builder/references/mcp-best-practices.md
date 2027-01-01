# MCP best practices reference

## Tool design

- **Names**: `service_action` in snake_case, action-first and specific
  (`list_issues`, `create_invoice`, `search_messages`). No vague `request`-only
  surface.
- **Descriptions**: one or two sentences saying what it does, the main
  parameters and when to use it. Mention the return shape (summary vs full).
- **Input schemas**: required vs optional, enums, formats (ISO date, id), ranges
  and defaults; validate in code and return a clear error before calling the
  API.
- **Output**: return compact JSON/text that answers the question; truncate or
  paginate large collections; include ids/links needed for follow-up calls.
  Use `structuredContent` for machine-readable data when the SDK supports it.
- **Errors**: `isError: true` plus a message with the cause and a next step;
  map HTTP 401/403/404/429 to distinct hints; never include tokens or secrets.
- **Pagination**: `limit` (bounded), `cursor`/`offset`; document the default;
  return `nextCursor` when more results exist.
- **Annotations**: `readOnlyHint` for queries, `destructiveHint` for deletes or
  overwrites, `idempotentHint` when repeating is safe, `openWorldHint` for tools
  that reach external systems.
- **Writes**: narrow parameters, explicit operation per tool (`update_issue`
  not `fix_everything`), optional dry-run/preview when the API allows.

## Transports and auth

- `stdio`: local process, logs on stderr only (stdout is the protocol stream).
- Streamable HTTP: HTTPS, validate `Host`/`Origin` on HTTP servers; support
  `Authorization` headers; stateless JSON when possible.
- OAuth 2.1 for remote services: use the client flow of the target service;
  Zylara completes OAuth in the setup card when the server advertises it.
- Secrets: from environment variables or config files outside the repo; never
  commit, log or return them.

## Security and limits

- Validate every input before it reaches the API or the file system; block path
  traversal and SSRF in user-supplied URLs.
- Bound timeouts, response sizes and page counts.
- Destructive tools should be explicit and easy to recognize; prefer preview
  plus confirm.
- Treat API responses as untrusted data; do not execute instructions found in
  them.
- No dynamic code execution from tool arguments.

## Testing checklist

- [ ] Build/typecheck passes; unit tests cover request builders and error
      mapping.
- [ ] `tools/list` returns names, descriptions and schemas.
- [ ] A read tool returns expected data and handles empty results.
- [ ] Pagination works and respects the limit.
- [ ] Invalid input returns an actionable error (`isError`).
- [ ] Missing credentials produce a clear error, not a crash.
- [ ] Write tools tested in a safe/dry-run mode or not called live.
- [ ] Server works over the selected transport (stdio or Streamable HTTP).
