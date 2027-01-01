# TypeScript MCP server guide (SDK v2)

## Setup

```
mkdir my-mcp-server && cd my-mcp-server
npm init -y
npm install @modelcontextprotocol/server zod
npm install -D typescript tsx @types/node
npx tsc --init --module nodenext --moduleResolution nodenext --target es2022 --outDir dist --strict
```

Use **v2** (`@modelcontextprotocol/server`) for new servers. If the project
already uses **v1** (`@modelcontextprotocol/sdk`), keep v1 for that project and
do not mix the imports in one server.

`package.json`:

```json
{
  "type": "module",
  "scripts": { "build": "tsc", "start": "node dist/index.js" },
  "bin": { "my-mcp-server": "dist/index.js" }
}
```

## Server shape (stdio)

```ts
import { McpServer } from '@modelcontextprotocol/server';
import { StdioServerTransport } from '@modelcontextprotocol/server/stdio';
import { z } from 'zod';

const apiBase = process.env.MY_SERVICE_URL ?? 'https://api.example.com';
const token = process.env.MY_SERVICE_TOKEN;

const server = new McpServer({ name: 'my-service', version: '1.0.0' });

server.registerTool(
  'list_tickets',
  {
    title: 'List tickets',
    description: 'List open support tickets. Returns id, title, status and updatedAt.',
    inputSchema: {
      status: z.enum(['open', 'pending', 'closed']).default('open'),
      limit: z.number().int().min(1).max(50).default(20),
      cursor: z.string().optional(),
    },
    annotations: { readOnlyHint: true, openWorldHint: true },
  },
  async ({ status, limit, cursor }) => {
    if (!token) {
      return { isError: true, content: [{ type: 'text', text: 'MY_SERVICE_TOKEN is not set. Configure it in the MCP setup card.' }] };
    }
    const url = new URL(`${apiBase}/tickets`);
    url.searchParams.set('status', status);
    url.searchParams.set('limit', String(limit));
    if (cursor) url.searchParams.set('cursor', cursor);
    const response = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
    if (!response.ok) {
      return { isError: true, content: [{ type: 'text', text: `Ticket API error ${response.status}: ${response.statusText}` }] };
    }
    const data = await response.json();
    const tickets = (data.items ?? []).map((t: any) => ({ id: t.id, title: t.title, status: t.status, updatedAt: t.updated_at }));
    return {
      content: [{ type: 'text', text: JSON.stringify({ tickets, nextCursor: data.next_cursor ?? null }) }],
      structuredContent: { tickets, nextCursor: data.next_cursor ?? null },
    };
  },
);

const transport = new StdioServerTransport();
await server.connect(transport);
```

## Remote HTTP (Streamable HTTP)

- Serve `POST /mcp` (and SSE/GET if the SDK requires it) with the SDK's
  Streamable HTTP transport; keep the session stateless when possible.
- Validate the `Authorization` header and return 401 with `WWW-Authenticate`
  when missing; never echo the token.
- Add `GET /health` returning `{ "ok": true }` for the test harness.

## Tests without a framework

- `npm run build` then `node dist/index.js --help` or pipe a JSON-RPC
  `initialize` request into stdin to confirm the server starts.
- Unit-test request builders by extracting pure functions (URL + query +
  headers) and asserting the output.
- Use the MCP Inspector for interactive checks:
  `npx @modelcontextprotocol/inspector node dist/index.js`.

## Connect in Zylara

```json
{"action":"configure","name":"my-service","transport":"stdio","command":"node","args":["C:/tools/my-mcp-server/dist/index.js"],"env_requirements":[{"key":"MY_SERVICE_TOKEN","description":"API token","secret":true,"required":true}],"source_url":"https://docs.example.com"}
```

For HTTP: `"transport":"http","url":"https://mcp.example.com/mcp"` with
`header_requirements` when a static header is required. The user fills secrets
in the setup card.
