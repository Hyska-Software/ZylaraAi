# Changelog

## 0.21.0 — New Release

### ADDED
- **MCP server management:** Settings → MCP now manages stdio Model Context Protocol servers: add, edit, enable or disable and remove servers with a command, arguments, working directory and environment variables, refresh connections, and inspect each server’s status and discovered tools. Servers are saved in `mcp.json`; environment values never return to the interface or the model, and each server’s tools are available to Chat, Code and Agents as `mcp__<server>__<tool>`.
- **Agent-driven MCP setup:** A new `mcp_manage` tool lets agents list, configure, test and remove MCP servers. Configuration proposals open a setup card where you review the command and type environment values in masked fields; the model receives only the redacted status, tools and error. Removing a server always requires explicit confirmation, and pending setups block goal continuation and appear in the Agents Work view.
- **Bulk discard in Changes:** The Code Changes panel can discard all staged or all unstaged changes at once, with a confirmation dialog. Discarding staged changes returns them to `HEAD` without touching unstaged-only or untracked files; discarding unstaged changes restores tracked files from the index and removes untracked files while preserving staged content and ignored files. Merge conflicts block the action.
- **Plugin registry key rotation:** When a configured registry changes its signing key, Plugins offers a key rotation dialog that requires typing the full registry URL before the new key is pinned. The new index is fully validated first, and revoked keys still block.
- **Plugin consent on enable and update:** Enabling a plugin with ungranted permissions or updating to a version with new permissions or a publisher key change now opens the permission consent dialog, both from the Plugins view and the plugin detail dialog.

### IMPROVED
- **Plugin store and updates:** Install and update lookups merge every configured registry and pick the highest eligible version (non-yanked, non-revoked, matching channel and engine range). Hard registry errors surface instead of being hidden, and fallback to another registry only happens on transport download failures.
- **Plugin UI hosts:** Plugin pages, sidebar tabs, dock panels, settings tabs and artifact viewers resolve to the layouts declared in the manifest and receive layout-aware host actions. Dock header slots are available, contributions refresh when a plugin updates, error boundaries reset after an update, stale dock and sidebar selections heal automatically, and turning plugin UI off preserves the selected tab.
- **Plugin security and integrity:** Package integrity checks revalidate declared permissions, provider namespace and tools against the recorded state. Plugin `chat.*` RPCs are scoped to the conversation currently selected by the user, package and registry downloads enforce HTTPS, DNS pinning per hop, redirect and size limits, and plugin audit rows are pruned by the retention limit.
- **Plugin packaging:** Manifests now enforce schema v2 and API v2 rules: `schemaVersion: 2` with `apiVersion: 2`, a required `runtime.ui`, explicit `layouts` on views and panels, trusted runtime agreement, and permission scopes validated against the contract; declarative `execute` actions require `commands` and `openExternal` requires `opener`. The plugin CLI shares one package-format implementation that validates manifests before signing, rejects signing material, binds the publisher id and key id in signatures, and enforces size and compression limits before inflating; `pnpm plugin:fixtures:check` verifies the bundled fixtures without rewriting them.
- **Agent templates from plugins:** Plugin-provided agent templates accept both snake_case and camelCase capability names, ignore unknown keys and cannot grant shell execution.
- **Token counts:** Large token totals now format with B, T and Q suffixes.

### CHANGED
- **MCP availability and access:** MCP tools are now available in Chat, Code and Agents (including agent threads without a workspace), follow each agent’s `mcpServers` allowlist and plugin-mode filters, and remain unavailable in subagents. Chat asks for approval unless a persisted rule allows the call, matching the existing approval scopes.
- **Agent plugin installs:** Plugins staged through `install_plugin` start with every declared permission ungranted until you review and grant them in the consent flow.
- **Provider credentials:** Plugin, custom and ACP providers no longer inherit the shared `OPENCODE_API_KEY` fallback; their credentials come only from their per-provider secrets entry or an explicit catalog `auth_env`.

### FIXED
- **Agent templates:** Editing an agent now keeps its template, and template capability validation maps snake_case manifest keys to camelCase agent fields, rejects unknown keys and refuses attempts to re-enable a capability the template narrowed.
- **Plugin runtime state:** Permission revocations, plugin disable or uninstall, and safe-mode changes now cancel or revalidate in-flight trusted loads and unload stale registrations; slot-frame budgets are reserved after commit; duplicate deep links delivered on startup are suppressed.
- **Plugin provider cache:** Dynamic model cache entries for unknown providers are pruned after plugin install, update, enable, uninstall and rollback.
- **Clearing app data:** Clearing local data now reloads the plugin manager so the interface and later turns see a consistent snapshot, and removes the plugin-studio directory.
