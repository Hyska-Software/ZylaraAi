# Changelog

## 0.19.4 — New Release

### ADDED
- **Per-agent connected-app access:** Choose which connected apps each agent persona can use, rather than granting every agent access to all active connections.
- **Agent departments:** Assign an agent to an existing department or create a custom department directly in the agent editor.

### IMPROVED
- **Agent conversation navigation:** Select an agent to open its main conversation, and open a delegated subagent’s read-only transcript in the Agents dialog directly from its tool call.
- **Channel coordination details:** Inspect task status and agent exchanges in a clearer, keyboard-accessible expandable section.
- **Consistent workspaces for channel runs:** Channel members and delegated tasks use the channel’s selected shared workspace. When none is selected, they use the internal scope instead of inheriting a member’s personal workspace.

### CHANGED
- **File access without a selected project workspace:** Agent file tools can read, list, search, create, and edit absolute paths accessible to the app. Relative paths continue to use the agent’s internal workspace; selecting a project workspace keeps built-in file operations confined to that workspace.
