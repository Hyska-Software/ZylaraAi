# Python MCP server guide (FastMCP)

## Setup

```
mkdir my_mcp_server && cd my_mcp_server
py -m venv .venv
.venv\Scripts\activate        # Unix: source .venv/bin/activate
pip install "mcp[cli]"
```

(Installing packages in the workspace needs the user's agreement; for a pure
local script without dependencies, a stdlib stdio JSON-RPC server is possible
but more code — prefer `mcp`.)

## Server shape (stdio)

```python
import os
from typing import Optional

import httpx
from mcp.server.fastmcp import FastMCP

API_BASE = os.environ.get("MY_SERVICE_URL", "https://api.example.com")
TOKEN = os.environ.get("MY_SERVICE_TOKEN")

mcp = FastMCP("my-service")


@mcp.tool(annotations={"readOnlyHint": True, "openWorldHint": True})
def list_tickets(status: str = "open", limit: int = 20, cursor: Optional[str] = None) -> dict:
    """List support tickets. Returns id, title, status and updatedAt."""
    if limit < 1 or limit > 50:
        raise ValueError("limit must be between 1 and 50")
    if not TOKEN:
        raise ValueError("MY_SERVICE_TOKEN is not set. Configure it in the MCP setup card.")
    params = {"status": status, "limit": limit}
    if cursor:
        params["cursor"] = cursor
    response = httpx.get(
        f"{API_BASE}/tickets",
        params=params,
        headers={"Authorization": f"Bearer {TOKEN}"},
        timeout=20,
    )
    if response.status_code != 200:
        raise ValueError(f"Ticket API error {response.status_code}: {response.text[:200]}")
    data = response.json()
    tickets = [
        {"id": item["id"], "title": item["title"], "status": item["status"], "updatedAt": item.get("updated_at")}
        for item in data.get("items", [])
    ]
    return {"tickets": tickets, "nextCursor": data.get("next_cursor")}


if __name__ == "__main__":
    mcp.run()  # stdio by default; use transport="streamable-http" for remote HTTP
```

Notes:

- Type hints and docstrings become the tool schema and description; keep them
  accurate and concise.
- Secrets come from environment variables; raise a readable `ValueError` when
  missing — never print the token.
- Bound every network call (timeout) and every list (limit) and validate input
  early.
- For remote HTTP, `mcp.run(transport="streamable-http")` and configure
  host/port; add an auth header check for production.

## Test

- `python -m py_compile my_server.py` and run the server once to confirm there
  are no import errors.
- Call the tool functions directly in a test (monkeypatch `httpx.get`) to verify
  request parameters and error mapping.
- Interactive: `mcp dev my_server.py` (MCP Inspector) or connect from Zylara.

## Connect in Zylara

```json
{"action":"configure","name":"my-service","transport":"stdio","command":"python","args":["C:/tools/my_mcp_server/my_server.py"],"env_requirements":[{"key":"MY_SERVICE_TOKEN","description":"API token","secret":true,"required":true}],"source_url":"https://docs.example.com"}
```

For Streamable HTTP: `"transport":"http","url":"https://mcp.example.com/mcp"`
with `header_requirements` when a static header is needed.
