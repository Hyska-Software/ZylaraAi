# Agents — layout contract, memory, workspace and collaboration

> This document describes the **Agents** layout (v1.14): persistent personas,
> durable memory, optional workspace, queue, routines, channels, templates and
> import/export. It complements `docs/ARCHITECTURE.md` (technical overview),
> `docs/DESIGN.md` (UI/UX) and `docs/goals/code-harness/` (code harness).

## 1. Layout

The app has three layouts, persisted in `uiStore.layoutMode`:

| Layout | Sessions | Sidebar | Center |
| --- | --- | --- | --- |
| `chat` | `conversations.mode = 'chat'` | conversations, Library, Skills | `ChatView` |
| `code` | `mode = 'code'` + Chat sessions with `code_linked` | workspaces/sessions | code workbench |
| `agent` | `mode = 'agent'` of a persona | agents, Work, channels, threads | **Work** view, agent home/thread or channel + `AgentPanel` on the right |

A session is born in one layout and does not leak into the others. The only
exception is `code_linked` (a Chat session added to Code). Channel threads have
`channel_id` and are **hidden** from agent lists; they belong to the channel.

The **Work** view (`AgentView='work'`) is the initial task-oriented surface:
approvals/questions, tasks awaiting a decision, local and background turns,
queued messages and recent completions. It and the **Activity** dialog share
`src/lib/agentActivity.ts`; the `work` host navigation is in
`src/lib/plugins/ui/nav.ts`.

The **Overview** view (`AgentView='overview'`) is the day's read-only dashboard:
local date/time, tokens and cost for the day, routines and tasks with deadlines
scheduled for today, agents run recently and work that needs attention. It reuses
the existing usage, routine and task APIs — it adds no commands or persisted
state, and the initial view remains `team`.

The **Agents chrome and headers** follow the Clesson design system: `AgentTopBar`
is the borderless 40px chrome row on non-conversation surfaces (title 13px
semibold/tracking-tight; agent/view name; global actions and the single
right-panel toggle stay on this row). An active agent conversation replaces it
with `AgentTabsHeader` as the layout's only 40px `LayoutTopRow`, following the
Code `CodeSessionHeader` tab strip (flat `bg-background`, no `.ui-info-card`,
rounded frame, blur, divider or bottom border): the selected agent's open
conversations are tabs (`role="tablist"`, `.ui-code-tab-indicator`, sliding
indicator, `h-8` triggers, close overlay on secondary tabs, keyboard and
horizontal wheel support). The main conversation is pinned first with the
transparent `AgentAvatar` (`xs`, activity-aware) and is not closable; other tabs
use `MessagesSquare`; `+` creates another conversation of the agent. Running
turns/tasks show compact indicators on the tab, and the main tab tooltip keeps
`agent.name · role · model`. On the right, the row keeps computer control,
subagents, `agent.header.actions`, conversation workspace picker,
`CodeContextMeterChip`, workspace panel toggle, edit and the single panel
toggle. Tabs are kept per agent in `AgentWorkspace` (in memory for the
session), so switching agents swaps the visible tab set. `AgentChannelView` and `AgentCodeViewHeader` keep their
inset `.ui-info-card` identity bar (`min-h-12`, `rounded-2xl`, `bg-surface/70`,
`px-3` gutter, no bottom divider): avatar/stack where the surface has a
persona, 13px semibold name, 11px muted meta (role · model or member summary),
shared `Badge` pills for running/task/leader states and 32px icon-only actions
(`rounded-xl`, 1.75 stroke).

Main files:

- `src-tauri/src/acp/**` — runtime for external ACP agents (Registry + JSON-RPC subprocess);
  a persona points to an ACP agent by choosing `provider_id = 'acp__<registry-id>'` in the
  normal selector, and the thread records `conversations.agent_kind = 'acp:<registry-id>'`. The
  agent's model is chosen in the **same** composer selector — there is no separate ACP
  selector (details in `docs/goals/acp-providers/PLAN.md` D13).
- `src/components/agents/**` — sidebar, home, Work view, editor, memory,
  routines, channels, templates and AI builder.
- `src/lib/agentActivity.ts` — shared source (turns, tasks, attention) for the
  Activity dialog and the Work view.
- `src/lib/store/agentStore.ts` — persona catalog.
- `src/lib/store/messageQueueStore.ts` — FIFO message queue per conversation
  (localStorage), shared by Chat, Code and Agents.
- `src-tauri/src/agents/mod.rs` — domain, validation, prompt, memory, routines,
  channels and export document.
- `src-tauri/src/commands/agents.rs`, `routines.rs`, `channels.rs` — commands.
- `src-tauri/src/harness/mod.rs` — prompt/tools composition, volatile memory,
  agent tool runtime with explicit or internal workspace.
- `src-tauri/src/tools/memory.rs` — `memory` tool (Chat and Code).
- `src-tauri/src/tools/registry.rs` + `harness/code/tools.rs` — execution of
  Code-profile tools and the execution boundary.

## 2. Data model

### `agents`

Identity (`name`, `role`, `description`, `avatar_json`, `department`), model
(`provider_id`, `model_id`, `reasoning_json`), optional fallback model
(`fallback_provider_id`, `fallback_model_id`), instructions, `prompt_version`,
starters, `capabilities_json`, `memory_enabled`, `workspace_id`,
`permission_mode`, `docker_image`, pin/order and archiving.

- `avatar_json` stores the persona avatar from three sources: `mascot` (12×12
  pixel-art sprite without a frame, with body, expression and color defined in
  `src/lib/agentAvatar.ts`; the color can be one of the 24 presets or a custom
  hex in `colorCustom`, and eyes/mouth/accessories use the highest-contrast
  color against the body by default, with no pupil; an optional `faceColor` hex
  overrides that ink for every face feature), `image` (normalized data URL) and
  `emoji` (legacy avatars). The shape is
  `mascot | circle | rounded | square`; it controls clipping for images and
  legacy emoji without adding a surface fill. For the `mascot` avatar, the saved
  shape is always `mascot`, with no frame or background. Avatar rendering is
  transparent by default; backgrounds belong to surrounding controls (such as
  selectable avatar swatches), not the avatar itself. The "Avatar" dialog
  (clicking the avatar on the home or the sidebar menu) persists immediately;
  the editor page's Overview section persists avatar changes on Save. Changing
  the avatar does **not** bump `prompt_version`.
- Images: PNG/JPEG are center-cropped and resized to 256×256; animated GIF/WebP
  up to 512 KB preserve the animation; input accepts up to 10 MB.

- `prompt_version` bumps when a field that changes the prompt changes (name,
  role, description, instructions, memory). The Chat/Code snapshot key includes
  `agent.id` + `prompt_version`, so editing the prompt causes **exactly one**
  cache miss and never reuses another persona's prompt.
- `workspace_id` is optional; without it, each Agent conversation keeps its own
  internal folder for relative paths and default saves; built-in file tools can
  use any accessible absolute path. A selected workspace confines those tools.
- `permission_mode` is inherited by the created conversation and can be changed in the session
  via the Code chip. On the agent home (with no active thread) the session controls
  also appear: the chip writes the persona default and Plan mode stays armed
  in a draft (`agent-draft:<id>`) adopted by the first thread created
  (`ensureConversation`/`startNewConversation`).
- The Agents layout composer's model selector uses the active conversation's
  route and keeps the reasoning configured on the persona. In an empty conversation,
  choosing a provider/model updates the persona's default route and syncs the
  thread. After the first message, switching changes only that
  conversation's route; new threads keep using the persona's default model. The
  ✦ segment keeps adjusting the persona's reasoning.

### `conversations` — main conversation

Each agent has exactly one main conversation (`conversations.is_main = 1`,
partial unique index by `agent_id`), created in the same transaction as the agent and
recreated by the backfill for old databases and by `reset`. It is born with
`pinned = 1` and the title **Main conversation**, appears above any pinned thread
in the agent's history and is the destination of all routine runs.
The main conversation cannot be unpinned or deleted on its own; it is removed together
with the agent when there are no other conversations. Clicking an agent in the sidebar
opens its main conversation automatically (the main tab is pinned first) and no
longer expands its conversation list; the list opens only from the list button next
to the agent's actions menu. The tabs show the selected agent's open conversations;
`+` starts another conversation tab, and secondary tabs can be closed back to their
neighbor or the main tab. Editing the persona
syncs the main conversation's route/workspace/permission while it is empty; after
the first message the normal thread freeze applies. `list_agent_threads`
keeps sorting by recency; Sidebar/Home apply main-first ordering. Task-owned
conversations (`conversations.task_id`) appear under their owner like regular
threads as soon as the runner creates and links them; the conversation tabs and Task
Board continue to expose the task status and controls. Channel-owned threads stay
hidden from agent lists.

### `agent_memories`

One row per memory: `kind` (`fact`/`preference`/`procedure`/`note`),
`content`, origin (`source_conversation_id`), `pinned`, timestamps. Limits:
4 KiB per memory and 200 memories per agent.

### `agent_routines`

`title`, `prompt`, `schedule_kind` (`interval`/`daily`), `interval_minutes`,
`hour`/`minute`, `enabled`, `conversation_id` (id of the agent's main conversation),
`next_run_at`, `last_run_at`, `last_status` (`queued` included),
`last_error`. Runs wait in `agent_routine_queue` (persistent FIFO per
main conversation, with `source` schedule/event/manual, `scheduled_for`,
`status` pending/running and recovery `error`).

### `agent_channels` / `agent_channel_members` / `agent_channel_messages`

A channel has a name, members (up to 6), and an optional shared `workspace_id`
  that confines file tools for every member. It also has a
`pinned` state and manual order (`sort_order`); pinned channels appear first,
keeping the manual order within each group. With no shared workspace, member
threads use the global file scope and their private internal folders for relative
paths; member-specific workspaces are not inherited. The history is chronological
`user`/`agent`; each message stores
`attachments` (JSON `[]` in old ones). Each member has a hidden private thread
(`conversations.channel_id`) used for the real turn. The renderer shows a transient
chat-style typing indicator with the avatar(s) of the active responder(s) beside the
shared three-dot working pill from local reply targets, channel tasks in `running`,
and channel runs in `leader_turn`/`synthesizing`; existing task/run events update it
without polling or persisted presence. The channel header's Tasks button opens the
channel-filtered task board, while run coordination details stay collapsible below
the transcript.

`messages.reactions` and `agent_channel_messages.reactions` store emoji reactions as a JSON
list (`[{ emoji, agentId, createdAt }]`, default `[]`; additive migration). The optional
`react_message` meta-tool attaches one emoji to the most recent user message (threads also
require `origin = user`) or to an explicit `messageId` in the same channel, replacing the
same agent's previous reaction. In threads it emits `TurnEvent::MessageUpdated`; in channels
it calls `channel_updated` so the view reloads. The renderer draws a WhatsApp-style pill
overlapping the bottom edge of the user bubble (`AgentMessageReactions`).

## 3. Capabilities — enforced in the backend

`AgentCapabilities` only **removes** access:

- `webSearch` → gate for `web_search`;
- `fileAccess` → gate for `create_file` and `attach_file`;
- `codeExecution` → gate for `run_code` (in addition to the global gate);
- `shellExecution` (default off) → per-agent gate for `run_command`, `run_checks` and job tools; it is separate from `codeExecution` and also requires the global `Settings.shellEnabled` gate plus an explicit trusted workspace;
- `delegation` → gate for `delegate_task`/`handoff_task`/`send_message`; the owner
  tools (`task_list`, `task_get`, `task_wait`, `task_cancel`, `accept_task`,
  `decline_task`, `update_task`, `finish_task`) remain available to any
  agent to complete or close assigned work;
- `automation` → gate for `routine_list`/`routine_create`/`routine_update`/
  `routine_delete`; `agent_directory` and `agent_usage` are read-only and
  remain available to any agent;
- `computerUse`/`screenCapture` → gate for the computer use tools;
- `dockerExecution` → allows `agents.docker_image` as an image override;
- `skills: null` inherits all; `Some([...])` is an allowlist (`Some([])` denies all);
- `tools: null` inherits all; `Some([...])` is an allowlist. `mcp_manage` (agent management
  of MCP servers) is a regular tool governed by this list, not by `mcpServers`;
- `mcpServers: null` inherits all MCP servers; `Some([...])` is an allowlist. MCP is
  available in Chat, Code and Agents (including threads with the app-owned workspace) and
  is configured in Settings → MCP. `mcp_manage` never receives stored env values: `configure`
  opens the user setup card, the user types secrets in masked fields, and the model only
  sees the redacted status/tools/error result. `remove` always needs explicit confirmation;
  subagents never receive `mcp_manage`.

### Per-agent boundaries

In addition to capabilities (which only remove access), each persona can have persistent
action rules in `approval_rules` with `scope = agent` and
`scope_id = agent.id`. The editor page's **Advanced** section creates and deletes
`allow`/`deny` rules per tool (`*` matches all), with an `exact`,
`prefix` or `glob` comparator. The absence of a rule keeps the normal confirmation
policy. Rules travel with the persona across sessions/workspaces and are
loaded by the harness, by the ACP gates and by the MCP path; they are never
trusted to the renderer. `deny` beats `allow`, and an agent rule never
applies to another persona.

Enforcement happens in three layers:

1. **Catalog**: `tools::definitions` / `chat_tool_definitions` (Chat) and
   `code_tool_definitions_with_mcp` (Code) are filtered before the wire and the prompt;
   `effective_mcp_tools` applies the server allowlist and plugin-mode filters for both.
2. **Execution**: `tools::execute` refuses tools outside the allowlist and dispatches
   `mcp__*` through the shared `mcp::exec` runner; Code also uses
   `ToolCtx::is_tool_enabled` as the execution boundary.
3. **Content**: `list_skills`/`read_skill` hide unauthorized skills;
   the prompt's skill catalog is filtered; MCP tools from unauthorized
   servers do not enter the catalog.

### Tools exclusive to the Agents layout

They do not enter the catalog of a normal Chat/Code session; the harness resolves
the persona from the conversation, never from the model:

- `agent_directory` — active roster (id, name, role, model, capabilities,
  workspace, threads) and channels the caller participates in. Other agents'
  instructions and memories are not exposed.
- `agent_usage` — all-time usage, local-day usage, daily limit and balance.
- `routine_list`/`routine_create`/`routine_update`/`routine_delete` — only
  with `automation`; the agent only sees/changes its own routines and the backend
  limits 50 routines per agent.
- `update_agent` — edits another agent's full profile (name, avatar, role,
  description, model, fallback, reasoning, instructions, starters, capabilities,
  memory, permission, workspace, Docker and environment) with the same validations as
  the UI's `update_agent` command. Requires `createAgents` and the tool in the
  `capabilities.tools` allowlist. The `patch` is partial: missing keys are preserved;
  `capabilities` and the mascot avatar traits (`body`, `expression`, `color`,
  `colorCustom`, `faceColor`, `face`) merge with the current state; choosing
  `color` without `colorCustom` (or `colorCustom: null`) clears the custom body
  color, and `faceColor: null` restores automatic face contrast. The target
  is resolved by id via `agent_directory`; archived agents are refused. In
  Plan mode the call is denied; in the Code profile it goes through `policy_check` with
  write risk. A `zylara:agent-updated` event refreshes the UI catalog.
  The edit applies to the target's next turns, not to the current conversation.

The task tools (`task_wait`, `task_cancel`) are shared with the Code
layout and described in `docs/TASKS.md`.

The renderer never sends the allowlist: the harness resolves the
capabilities of the persona bound to the conversation. `TurnOptions` carries these fields with
`#[serde(skip)]`.

## 4. Durable memory

- Enabled by `agents.memory_enabled`.
- The `memory` tool (`list`/`save`/`update`/`forget`) writes to
  `agent_memories`. It exists in Chat and in the agents' Code profile; in Code it
  resolves the agent from the conversation and fails closed if memory is off.
- At the start of the turn, the harness loads the memories and injects a
  `surface_item kind="memory"` block into the **volatile tail** of the history. It never enters the
  frozen system prompt.
- The block carries a monotonic revision (`agents.memory_revision`) generated by
  any create/update/delete/clear; a change in the set produces a new
  item even when the deleted memory was the most recent one. Only the most recent
  memory item is rendered (`load_surface_items`), so deleted facts do not
  survive in old blocks. Turning memory off removes the old
  `surface_items` from the agent's threads.
- Context budget: 8 KiB (5 KiB private + 3 KiB shared); pinned
  memories first, then the most relevant to the current message (shared
  words), ties broken by recency; duplicates with the same normalized content
  appear only once. The block revision stays stable when the set
  does not change, and relevance ordering applies only to the volatile tail.
  The agent is instructed not to store secrets, credentials, transient state
  or transcripts. The memory UI allows searching and filtering by type; memories
  with a known origin show the prefix of the origin conversation.

## 5. Workspace and Code profile

Agent threads use the **Code** tool runtime, even when
the renderer sends the Chat profile and the conversation has no folder selected:

- Without an explicit workspace, the backend creates and reuses
  `<app-data>/agent-workspaces/<sha256 of the conversation id>`, without registering that
  folder as a visible workspace in Code. Different conversations use different
  folders. The prompt identifies the folder as the **Agent folder**, states that
  it persists across turns and no longer prints "No workspace is open".
- Without a selected **project folder**, the read-only tools
  (`read_file`, `list_dir`, `search_files`, `search_text`) accept absolute paths
  anywhere on the PC; the internal directory serves as the base for
  relative paths. Writes/edits remain confined to that folder. When
  selecting an explicit workspace, all tools are confined to the project
  again.
- The agent editor and the conversation header allow choosing a folder without
  opening Code; an external folder must be marked as trusted. Changing
  the conversation's folder is refused while any of its turns is active.
- A normal agent thread keeps the workspace it was created with: changing the persona's
  default workspace later does not change existing threads. Selecting the internal folder
  again does not move or delete files.
- The conversation inherits `workspace_id` and `permission_mode` from the agent on creation.
- A selected channel workspace (`agent_channels.workspace_id`) overrides each
  member's workspace for hidden channel turns, run-scoped inbox replies and tasks
  created in that channel. Clearing it restores each member's fixed workspace
  (or internal folder). Turns bind the effective folder before starting; tasks
  keep the workspace snapshot assigned when they were created.
- The Code prompt receives the `# Agent profile` block (identity/instructions/
  memory) and the snapshot key includes `agent.id` + `prompt_version`.
- In direct Agents conversations — including the main conversation used by
  routines — the prompt forbids interim updates as normal assistant text and
  asks the agent to keep working. When it deems an update important, it calls
  the `progress_update` meta-tool (1–400 chars) in the same tool batch as its
  next work tool; the call is persisted in `tool_calls` for replay and renders
  as feedback (bubble-format: its own Markdown bubble, never a tool row or work
  block; legacy format: plain-text feed). Simple requests can get a direct answer.
  Channels, internal tasks and subagents do not receive `progress_update`; the
  model loop continues after a progress call even if the model sends it alone.
- `react_message` — optional (never required) WhatsApp-style emoji reaction on a
  user-authored message of the current agent thread or channel. Args: `emoji` (a
  single emoji or emoji sequence, validated in the backend) and optional
  `messageId` (a user message of the same channel); omitting it targets the most
  recent user message. Calling it again replaces the same agent's previous
  reaction; it never asks for approval (explicit `deny` rules still apply), is
  offered only in agent threads and channel threads (not Chat/Code, task-owned
  threads or subagents) and is hidden from the work timeline and Markdown export.
- The global Settings instructions and the trusted repository rules also reach
  threads and channels: precedence base → project → persona → global
  instructions. Changing them produces a new snapshot; the persona remains
  configuration, not authorization.
- **Conversation format (Agents layout):** the default bubble format is controlled
  by Settings → General → **Agent message bubbles**
  (`agentBubbleMessagesEnabled`, default `true`). Agent replies render in
  left-aligned bounded bubbles (`w-fit max-w-[80%]`, real Markdown); 1:1 threads
  hide the agent avatar in this format while channels keep the responding agent's
  avatar and name. Turning the setting off restores the previous full-width
  unframed format; Chat and Code are unchanged. Top-level `ui` fences and real
  artifacts render as standalone cards in the same left column, never inside a
  text bubble. `progress_update` feedback and trace narration render as separate
  bubbles before the answer; the three-dot working pill sits below them while
  the agent works. When the agent reacts with `react_message`, the emoji pill
  (`AgentMessageReactions`) overlaps the bottom edge of the user bubble in
  threads and channels, persists across reloads, and stays out of the step
  viewer and Markdown export. In both formats, the detailed per-response work timeline is
  opt-in through Settings → General → **Agent step viewer**
  (`agentStepViewerEnabled`, off by default and independent from the Chat-only
  `detailedAgentStepsEnabled`); when off, execution/work blocks and
  awaiting/retry capsules are hidden. Turning it on restores the
  “Trabalhou por…” timeline; `progress_update` stays filtered from technical
  rows and Markdown export. Multi-agent channels keep the active responder
  avatar(s) next to the shared dots; one-agent rooms show only the dots.
  In the Agents layout the transcript and channel run panel use a wider fluid
  column (`max-w-7xl` with `px-3 sm:px-6` horizontal padding) so bubbles use the
  available horizontal space and shrink responsively with the center pane; the
  composer/queue keeps its previous centered `max-w-3xl` column with `px-4`
  padding (it does not follow the wider transcript), as in Chat and Code.
- **GenUI in Agents:** all Agents-layout generation (threads, channels and agent
  runs) validates and prompts against the compact `agent_bubble` surface: only
  `stack`, `actions`, `choices`, `checklist`, `progress`, `stat` and the new
  `agentActionCard` are allowed; other components return
  `ui.surface-unavailable`. Chat, Code and the legacy `agent`/renderer parser
  keep the full catalog for compatibility and stored history. Files are never
  GenUI cards.
- **Agent attachments:** artifacts created by `create_file`/`run_code` stay
  linked to the assistant message via `message_id`. `attach_file(path)` copies
  an existing trusted-workspace file into the app-owned artifact store (linked
  to the current conversation/message, no workspace mutation; relative path,
  traversal/symlink-safe, 25 MB cap) so it appears as an inline attachment card
  in 1:1 agent threads with image thumbnail or lazy first-PDF-page preview, kind
  icon fallback and open/save actions. Channel messages do not carry artifact
  links yet, so inline agent attachments remain a 1:1-thread feature. The tool
  is gated by `fileAccess` and appears in the Code catalog (Agents with a
  workspace share that profile).
- With an explicit folder, FS/shell/git/jobs/plan/goal/subagent tools,
  approval policy, journal/diff and jobs follow Code, subject to `shellExecution`,
  the global `Settings.shellEnabled` gate and normal permission/approval rules.
  The interactive PTY terminal remains user-facing; agents use `run_command` and jobs.
- The Agents layout shows the Files/Changes panel and the central
  diff/file/plan/commits/goal tabs; approvals remain inline.
- The internal folder does not grant `run_command`, `run_checks`, `job_list`,
  `job_output`, `job_kill` or `task`. MCP remains available when the agent's
  `mcpServers` allowlist permits it, under the same approval rules as the other profiles.
  `mcp_manage` remains available when the `tools` allowlist permits it (setup card always
  required for configure; remove requires confirmation) and is never exposed to subagents.
  Chat artifacts and `run_code` remain available according to their options and
  capabilities; `run_code` remains subject to the global opt-in and is not a sandbox.
  Browser and desktop depend on their own capabilities and approvals.

**Local computer use**: the agent can use the user's computer when the
`computerUse`/`screenCapture` capability is on: screenshot, click,
keyboard, windows, focus and UI tree, with per-action approval outside Autonomous and auditing. The
details (Windows/Docker backend, denylist, rate limit and images for
vision models) are in `docs/COMPUTER.md`.

**Docker execution**: `Settings.executionEnvironment` (`local` | `docker`)
chooses where `run_command`/`run_checks`/jobs, `run_code` and the interactive terminal
run. In Docker mode the workspace is mounted at `/workspace`, the network is
off by default (`--network none`) and the image comes from `dockerImage`
(default `node:22-bookworm`) or from `agents.docker_image` when the
`dockerExecution` capability is on. CPU/memory/pids/rootfs limits are
configurable. Details are in `docs/DOCKER.md`.

Permissions: `read_only`, `review`, `edit`, `autonomous`. The composer chip
changes the session mode; every mutation goes through `policy::decide`. In Autonomous there is
no confirmation for commands/edits/secrets/computer/MCP; explicit deny
rules and Plan mode still apply.

**Fallback model** (optional): when the primary route does not resolve
(provider/model unavailable) or has no usable credential, the harness tries
the fallback route before persisting the turn. The conversation stays the same and the
reasoning mode goes as `Auto`, because the primary model's effort may
not exist in the fallback. The harness emits `TurnEvent::ModelFallback`; the renderer
shows a system note in the thread (`chat:system.fallback`), without duplicates.
Quota failures mid-stream still end the turn with an error — the fallback is
route-level, not an infinite retry.

## 6. Concurrency and queue (FIFO per thread)

- `chatStore.streamsByConversation` holds **one stream per conversation** (active
  turn). `streaming` is only the visible slice of `activeId`; switching
  threads reattaches that conversation's stream and never erases another's. While a
  local stream exists, in-memory messages are the source of truth when reopening the
  thread: the database checkpoint may be stale (or still be the empty
  placeholder), so `openConversation` does not re-read `get_conversation` in that case — the
  execution details (reasoning/steps/tools) do not disappear when switching
  conversations.
- Several agent threads run at the same time. The backend accepts **one turn
  per conversation** (`register_if_idle`); the renderer queues only the busy thread.
- `messageQueueStore` persists the queue in `localStorage` (`zylara.agent-queue.v1`,
  legacy key) and each item carries text, attachments, route and `turnOptions`/`goalRequest`.
  The composer offers **Queue message** (Enter default) in **all
  layouts** while streaming; **Send now** (⚡ button and toast action)
  queues and interrupts the current turn. The item only leaves the queue when the new turn
  starts; `settleTurn` reconciles the Code snapshot, delivers preemption, drains
  the FIFO and only then decides Goal auto-continuation (`processQueue` before
  `maybeContinueGoal`). `cancelled` pauses the queue only on Stop (without preemption).
  Persisted queues are sanitized on rehydration and resumed after
  `reattachTurns` (`drainMessageQueues`, in any layout).
- Interrupting a Goal round with **Send now** resumes the goal after
  the new message (the cancelled round still counts). Cancelling a
  `submit_plan` gate/question resolves the gate as cancelled: the plan returns to
  `planning` with the review-cancelled feedback and the new message runs in Plan
  mode. `waitForIdleTurn` waits for the backend to release the conversation before starting
  the next turn (`cancelled` arrives before `finish_turn`).
- The sidebar shows the queue counter and a spinner per thread/agent that is
  responding (read from the map, not from the visible stream); threads with a pending approval,
  pending question or last turn with an error show an attention
  icon in place of the time.
- When an agent turn completes while the user is in another layout or
  thread, an in-app toast notifies them (respects `notificationsEnabled`).
- The visible error (`error`/`errorCode`/`errorHint`) belongs to the active thread: a background
  failure does not paint the banner over another conversation.
- **Parallel sessions.** Interactive turns (send, regenerate, resume and goal round
  via `run_turn`) **have no slot limit**: any number of
  conversations runs at the same time in the same workspace, including several threads of the
  same persona. The only barrier is per conversation: `register_turn_if_idle` refuses
  a second turn on the same thread with `TURN_BUSY`, and the message queue is FIFO
  per conversation. The backend emits `accepted` (not `queued`) on admission, so the
  UI never shows slot waiting for an interactive turn.
- Concurrent writes in the same workspace are coordinated **per operation**
  (`src-tauri/src/workspace/access.rs`): `write_file`/`edit_file` hold the
  root lock only during read → validate → write → journal, and the same lock covers
  revert and Git mutations (stage/commit/discard). The observed version of each
  file is **per conversation**, so two sessions do not authorize each other's
  write: whoever arrives later receives `FS_STALE_VERSION` and re-reads.
- The backend applies `ConcurrencyGovernor` only to **unattended runs**:
  global `maxConcurrentTurns` (default 10, range 1–32) and
  per-agent `maxConcurrentTurnsPerAgent` (default 1, range 1–4) in tasks,
  channels, inbox and routines. Runs beyond the limit wait with the
  cancellation token (Stop/Cancel releases); conversations do not go through this gate.
- `agentDailyCostLimitUsd` is applied in the harness per **local day** (all of the
  agent's threads) and blocks new turns with `BUDGET_EXCEEDED`; channels and
  routines go through the same gate.
- The sidebar has Stop per thread; the **Activity** dialog lists the renderer
  streams **and** task/routine/channel turns registered in the backend, plus
  approvals/questions and tasks waiting for the user, and offers "Stop all"
  (with `cancel_all_turns`).
- An approval/question in a background thread produces a toast + OS notification via
  `notify_desktop`; completion/failure of a non-active thread also notifies. The toast
  has an **Open** action and there is a 5 s dedupe per conversation/category.
- `notificationsApprovals`, `notificationsQuestions`, `notificationsCompletions`,
  `notificationsTasks` and `notificationsDnd` control the categories; DND keeps
  the notices only in the Activity dialog.
- Each turn event is persisted in `turn_events` with `seq` and mirrored in
  `zylara:turn-event`. When the webview reloads, `reattachTurns()` rebuilds the
  active stream without duplicating messages; turns from another instance are applied
  by the global bus. An admitted turn that has not yet persisted a message
  appears as `accepted`: it creates no bubble or phantom stream, but keeps the
  conversation busy (sending queues, Stop cancels by id).

## 7. Routines

- Central page `AgentRoutinesView` (sidebar footer → **Routines** and agent
  menu → **Routines**): **Day/Week/Month** calendar with the planned agenda
  (past and future), filter by agent, **Today**, month/year selector and the
  **All routines** list. The agent menu opens the page already filtered by that agent.
- CRUD in the shared `AgentRoutineEditorDialog` (page, **Routines** tab of the
  right panel and panel editor); deleting preserves the agent's main
  conversation. **Runs** lists `agent_routine_runs` in its own dialog.
- `list_all_agent_routines` feeds the page; the list reloads on mount,
  on the `zylara:agent-routine-run` event, on window focus and on the
  reload button.
- With the `automation` capability, the agent itself can list, create, edit and
  delete routines through the `routine_*` tools; each agent has at most 50 routines
  and only accesses its own.
- The scheduler runs in Rust while the app is open (30 s tick). It is not
  a cloud service and does not promise execution with the app closed. On reopening, missed slots
  are queued with the original `scheduledFor`, limited to 3 per
  routine (`AGENT_ROUTINE_MAX_CATCH_UP`); `next_run_at` advances from now
  so as not to repeat the queue. Routines with a transient failure are requeued up to
  2 times (`AGENT_ROUTINE_MAX_RETRIES`) with a 30 s and 60 s wait; validation,
  budget and cancellation errors are not retried. The history stores
  `attempt` and `scheduledFor`, and the `zylara:agent-routine-run` event uses the `retry` status
  when a new attempt enters the queue.
- Each routine runs a normal turn in the agent's **main conversation**, with its
  model, instructions, memory and workspace. The result appears there. When
  the main conversation already has an active turn, the run stays `queued` in
  `agent_routine_queue` and a worker starts it when the conversation becomes free (FIFO
  per conversation; items from different agents can run in parallel).
- Frequency: minimum interval of 5 min (max 7 days) or local daily time.
  Daily routines have `days_of_week` (bitmask Monday=1 … Sunday=64; default
  127 = every day); intervals are continuous. The `routine_create`/
  `routine_update` tools accept `daysOfWeek`.
- Status/error stay on the routine; the `zylara:agent-routine-run` event refreshes the
  conversation list and shows a toast.
- Each run writes a row in `agent_routine_runs` (status, start/end,
  error, conversation); the agent panel lists this history under **Routines →
  Run logs**.
- Unattended runs have no approval/question card: tools that require
  interaction fail closed immediately (without waiting for the timeout).

## 8. Channels (agents in the same thread)

- Created in the sidebar (Channels → +) with up to 6 agents, or by **template** (Channels
  → stars icon): `src/lib/channelTemplates.ts` defines 4 ready-made teams
  (launch, code review, support and data briefing), each with 3 to
  5 roles and a leader. Choosing a template creates new agents from the role
  profiles, creates the channel with those members and opens the conversation; existing
  agents are never reused. `src/lib/channelTemplateApply.ts` uses the
  current provider/model and undoes the created agents if channel creation
  fails. The channel personas receive the task/delegation tools in the
  allowlist and the leader uses `edit` mode so it can delegate. The channel row shows
  the members' avatars (two visible + `+N` chip) in place of the `#` icon.
- Optional leader (`agent_channels.leader_agent_id`): with an active leader, **only
  it** responds to the user's post, always first. The leader can create tasks
  for other members with `delegate_task` even without the `delegation` capability
  (the role grants only that tool, respecting the persona allowlist). Its
  response is published and the delegated tasks run afterwards: the scheduler
  keeps tasks whose origin thread is the leader's in `queued` while its turn
  is active. `task_wait` does not enter the leader's catalog in that turn.
  `@name` mentions become hints for the leader; without a leader, the old routing
  (mentions or everyone) continues. Archiving/deleting the leader clears the field.
- Optional channel workspace (`agent_channels.workspace_id`) is set in the channel
  editor; a new folder must be explicitly trusted. It overrides the members'
  individual folders only inside this channel. With no override, each member uses
  its own fixed workspace; removing the override restores that behavior.
- The `agent_channel_messages` schema stores `attachments` (JSON with
  `AttachmentInfo` metadata; additive column, old messages have `[]`).
- The channel view mirrors the agents' standard chat (same column, messages,
  smart scrolling and composer shell), **without a model selector**: each
  member already has its own route. The header shows the member avatar stack,
  the count and the group names; `@` navigates members by keyboard and sending
  follows the chat's `sendKey` preference. The composer accepts **attachments** via the
  `+` button, `Ctrl+V` (clipboard) and drag & drop routed by `App.tsx`
  (`zylara:channel-drop`): chips show type/size, image thumbnails and
  a preview on click; removing the chip deletes the imported file.
- Publishing a message: writes the `user` message (text can be empty when there are
  attachments), and each **mentioned** member (or everyone, when there is no
  `@name`/`@everyone`) runs a turn in its hidden private thread. The post's attachments
  enter the turn payload (`attachment_ids`): extracted text is
  always injected and images are sent when the member's model has vision. The
  shared history enters as a `surface_item` `kind="channel"` (volatile,
  last 24 messages/12 KiB, delimited and marked as untrusted, with the
  attachment names of each message), not as a duplicated `user` message. The
  response is published in the channel and a `zylara:agent-channel-updated` event
  refreshes the view; since turns are sequential, the second agent sees the first's
  response.
- Channel threads are hidden from lists/palette (`channelId`) but preserved
  when leaving the channel; deleting the channel removes the derived threads. Member
  thread creation is serialized to avoid duplicating history in concurrent
  posts.
- One agent's errors do not bring down the others: they come in `errors` and appear in the
  channel panel. Channel responses are unattended: approvals/questions
  fail closed instead of blocking the channel.
- An explicit mention that matches no member does not trigger everyone: the
  backend publishes a `system` hint in the channel and no turn starts. The
  `zylara:agent-channel-updated` event carries `messageId`, and the view reloads on
  event (with a slow reload only while a post is in progress), without
  3 s polling. `@everyone` remains an explicit broadcast. Channels
  are stable: they no longer depend on the experimental `agentChannels` flag.

## 9. Templates, builder and portability

- `src/lib/agentTemplates.ts` contains 8 local templates (assistant,
  researcher, engineer, reviewer, writer, operations, analyst, support).
  Each is a **role profile**: instructions and starters aligned with an explicit
  tool list (`TEMPLATE_TOOLS`), capabilities reduced to the role's minimum
  (no computer use, delegation, agent creation or Docker) and its own permission
  mode (`read_only` for research, review, analysis and support;
  `edit` for assistant, engineer, writing and operations). Durable memory is
  enabled in roles that depend on context across conversations.
- `src/lib/channelTemplates.ts` gathers the 4 channel templates: each references
  roles from `AGENT_TEMPLATES` and a leader. The gallery
  (`AgentChannelTemplateDialog`) calls `createChannelFromTemplate` to create the
  team and the channel in one action (details in §8).
- The same gallery (`AgentTemplateGallery`) is the first tab — **Templates** — of the
  editor in creation mode: choosing a card fills identity, instructions,
  starters, capabilities, permission mode and memory, and returns to the Identity
  tab. Model, fallback, workspace and Docker remain with the user. The
  modal stays in the Team shortcuts, where the template creates the agent directly.
- "Create with AI" (`suggest_agent`) uses the selected model to return a
  JSON draft; the editor opens with the draft and **nothing is saved without review**.
- "Edit with AI" (`revise_agent`) receives a request in natural language,
  returns a JSON patch, normalizes/validates it in the backend and opens a dialog with the
  **field-by-field diff** (before/after). Only `name`, `role`, `description`,
  `department`, `instructions`, `starters` and `memoryEnabled` are revisable;
  avatar, route, fallback, workspace, permissions and capabilities remain in the
  structured editor. Applying calls the same `update_agent` as the editor.
- Duplicating an agent copies configuration (not conversations or memories), including the
  avatar.
- Usage per agent: `get_agent_usage`/`list_agent_usage` aggregate `usage_log` by
  `conversations.agent_id` (turns, input/output/reasoning tokens, total,
  cost and last activity). The Team and the agent home show these numbers;
  routine/channel threads enter the same aggregate.
- Export generates a `zylara-agent` **version 2** document (JSON) with configuration
  + memories; import still reads version 1 documents by converting the old `emoji`
  into an avatar. Import validates version, model/workspace and recreates the agent.
- Archive/restore/delete live in **Team** (central page): each active card
  archives; the **Archived** section restores or deletes. Deleting an active
  agent requires it to have no other conversations (archiving preserves the
  history); deleting an **archived** agent permanently removes the persona,
  the main conversation and all other conversations, with an explicit warning in the
  dialog.
- Skills/tools/MCP and workspace are chosen in the editor; permissions remain
  limited by the backend.

## 9.1 Agent↔agent delegation

Full contract: `docs/TASKS.md`.

- `agent_tasks` + `agent_task_events`; single owner, brief, acceptance, budget,
  deadline, lease/version, `origin_conversation_id` and maximum depth 2.
- Creation/transfer tools (capability `delegation`): `delegate_task`,
  `handoff_task`, `send_message`. Owner tools, always available:
  `task_list`, `task_get`, `task_wait`, `task_cancel`, `accept_task`,
  `decline_task`, `update_task`, `finish_task` (scope by owner/creator/channel).
- The Rust scheduler runs tasks every 5 s in parallel under the governor,
  recovers expired leases, applies the deadline, creates/reuses a hidden thread with
  `task_id`, runs multiple turns with a budget and publishes the result in the channel.
- Handoff is **immediate**: it changes the owner, clears `conversation_id` (the new owner gets
  its own thread; the old one is unlinked) and the destination can refuse on the first
  turn with `decline_task`. On completion, the result is delivered as a `system`
  message in the origin conversation; it does not start an automatic turn.
- `waiting_input`/`waiting_approval`/`review` stop the runner; **Resume**
  (`resume_agent_task`) returns the task to the queue. `run_agent_task_now` starts
  in the background and returns without blocking; `cancel_agent_task` ends the real turn.
- UI: agent menu → **Tasks**; **Task board** button in the sidebar with
  columns (including closed ones), resume, reassign and cancel; the **Activity**
  dialog centralizes pending items and background turns.

### Leader and subagent coordination

Each post in a channel with a leader creates an `agent_channel_runs` in `queued`.
The scheduler admits one run per channel and publishes the leader's first response
before starting the delegated work. Tasks and direct exchanges are
linked to the run. When they finish, the leader receives the results and decides
whether to conclude or request another round. The interface shows the run and allows
cancelling its descendants.

When the remaining work is blocked, the leader receives the reasons
to decide whether to wait for the person or cancel and delegate a replacement.
The backend records the reviewed versions and only resumes the decision when the
task state changes. The leader can cancel descendants of its own run.

The backend limits it to four synthesis rounds, 32 tasks, 64 direct messages
started in the run and 24 hours of duration. The aggregate budget uses the tokens and
costs reported by providers, with limits of 2 million tokens,
US$ 10 and 64 turns. Turns already in progress can exceed the limit before
reporting usage. Direct messages accept up to four additional replies.
Channel-linked exchanges validate the members and are delivered after the
leader's response. The direct conversation outside a run keeps the previous
behavior when `replyTurns` is omitted.

The leader claim uses a version and a renewable lease. When the app restarts,
interrupted turns are closed with an error for review of possible
effects already performed. Runs in the queue or waiting for tasks can continue.
Cancellation prevents new publications from the run.

Agents with delegation and the `task` tool authorized can call Code
subagents. Children inherit the persona's tool list and rules. The private
directory allows read exploration. Workers with write require a trusted explicit
workspace, Autonomous mode and Plan inactive. Transcripts are available in the
layout's subagents dialog.

Approval requests and questions from coordinated tasks appear in
Activity. A response to `waiting_input` is sent through the task form.
Tasks without a run still have no interactive approval channel.

## 9.2 Computer use

Full contract: `docs/COMPUTER.md`.

- Capabilities `computerUse`, `screenCapture`, `browserUse`.
- Local Windows: screenshot, click, keyboard, windows, focus and accessibility
  tree; graphical Docker via `docker/computer/` (Xvfb + noVNC).
- `browserUse` uses the local browser controlled by CDP (tabs, address,
  snapshot with refs, click/type, wait, extract and download) in an isolated profile
  per conversation; http/https only. Chromium/Edge runs headless and the page is
  displayed inside the Browser panel, without an external system window.
- `RiskClass::Computer` asks for approval outside Autonomous; the card
  shows the screenshot/target and only offers allow once/deny; without an approval
  channel the tool fails closed.
- Per-conversation computer mode in `computer_control.mode`
  (`observe`/`ask`/`auto`; empty inherits, with `Autonomous → auto` and
  screen-only personas → `observe`): `observe` rejects input with
  `COMPUTER_OBSERVE_ONLY`, `ask` forces the approval card even in an Autonomous
  thread (scoped grants still apply), `auto` skips the prompt but keeps explicit
  deny rules, app/host policy, sensitive-window guard, pause/takeover, limits
  and Plan/`read_only` blocks. Changing the mode cancels a pending approval with
  `COMPUTER_MODE_CHANGED`; `setComputerMode` audits `computer.mode_changed` only
  when a session already exists.
- Pause/resume (`setComputerPaused`) is exposed in the Screen panel and PiP and
  audited as `computer.paused`/`computer.resumed` (only with an active session).
- Ephemeral live telemetry (`computer/live.rs`, event
  `zylara:computer-activity`, snapshot `computer_live_state`) drives
  `ComputerActionOverlay`: click rings, drag lines and phase/ref chips with no
  text, clipboard, select values or URLs. Desktop points are normalized by the
  virtual-screen origin; phases `done`/`error` hide markers.
- `ComputerLiveOverlay` (PiP in `App.tsx`, `uiStore.computerLiveOpen` default
  true) shows the active thread's live desktop local/Docker or browser surface
  view-only, hides when the panel already shows the live surface, and exposes
  pause/resume, takeover/return, stop and hide. RFB there is always
  `interactive=false`; takeover opens the matching panel tab.
- Screen/browser/UI-tree observations are wrapped as untrusted content with a
  random boundary (`<untrusted-content>`); tool descriptions and harness
  guidance forbid following instructions found in screens/pages.
- Every action has a session/record in `computer_sessions`/`computer_actions`, without
  typed text or screenshot bytes; rate limit per turn/hour.
- `computer_screenshot` becomes an image for vision models (max 2/turn,
  1280 px) and text/UI tree for models without vision.
- macOS/Linux local not yet implemented; the sensitive-app denylist is
  active. The CDP browser in this phase is local (Windows); in Docker the graphical browser
  continues via screenshot/xdotool.

## 9.3 Production Docker

Full contract: `docs/DOCKER.md`.

- `executionEnvironment` local/docker; image, network, CPU, memory, pids and
  rootfs configurable; per-agent image override with `dockerExecution`.
- `run_command`/`run_checks`/jobs use `docker run` with the workspace at
  `/workspace`, non-root, cap-drop, no-new-privileges, read-only, tmpfs,
  limits and network off.
- `run_code` and the interactive terminal also run in Docker, with container
  cleanup on timeout/cancellation/tab close and the `zylara.owner=zylara` label
  for cleanup at boot.
- `docker_status`, `docker_pull_image`, `docker_validate_image`,
  `docker_cleanup`; the computer use image is separate.
- Per-workspace profile, compose/devcontainer and per-session graphical containers
  not yet implemented.

## 9.4 Agent right panel

- Settings → **Agents** gathers the layout's global preferences:
  concurrency/queue, daily budget, thread notifications, browser policy,
  desktop apps and private Desktop image/limits. Model,
  instructions, workspace, permissions and capabilities remain per persona in the
  agent editor; the composer also offers quick model and
  reasoning switching (the same route as the editor). The Chat composer's cache chip and the
  context meter's cache segment do not appear in the Agents layout, but
  the **context meter** appears in the header of every thread (the Code profile is
  always used, including with an internal workspace).
- `AgentPanel` is the Agents layout's right sidebar, with **Screen**,
  **Routines**, **Browser** and **Data** tabs. Docked above 1120 px; overlay with
  backdrop/Escape below that. With an active channel, the panel shows the real channel
  (name, member and leader avatars) obtained via `list_agent_channels`, instead
  of a fallback object; the Screen/Routines/Browser tabs remain available
  only in a member's thread.
- The `CodePanel` (Files/Changes/Terminal) remains **separate**: the header
  buttons switch which panel occupies the dock; there is no "Code" tab inside
  `AgentPanel`.
- Reopening: the `PanelRight` toggle in the left sidebar, the layout chrome row
  on the active conversation (`AgentTabsHeader`) and on the channel (`AgentTopBar`),
  and the floating button (`AgentPanelOpener`) on surfaces without a header (home and
  archived agent) bring the panel back; collapsing it never leaves the screen
  without a control to reopen it.
- State in `uiStore` (`agentPanelOpen`, `agentPanelTab`, `agentRightPanel`) and
  width in `sidePanelWidth`.
- Screen: private desktop integrated via RFB with read-only and control modes;
  continuous local capture on Windows; `computer_preview` is the initial capture without
  model/DB. `computer_take_control`/`release_computer_control` serialize the
  transfer and the pause blocks tools in the backend (`COMPUTER_PAUSED`).
  Pause/Resume and the per-conversation **Computer mode** selector
  (`ComputerModeControl`: Observar / Perguntar a cada ação / Automático, with
  confirmation for Automático) live in the Screen card and also work for
  browser-only personas; the live activity overlay (click ring/drag/ref chip)
  is drawn above the preview.
- PiP: `ComputerLiveOverlay` (mounted in `App.tsx`) renders a view-only live
  surface for the active agent session unless the panel is already showing the
  live Tela/Navegador tab; header **Watch live** reopens it after hiding. It
  never creates a second interactive RFB connection; takeover routes to the
  panel.
- Every action writes `computer_actions` as `pending` before executing and closes as
  `ok`/`error`; boot marks pending ones as `interrupted`.
- Graphical container per conversation (not global), with no published graphical port;
  the local bridge uses a single-use token and `docker exec`, even with no network in the
  container. Cleanup on Stop/boot.
- CUA actions: drag, scroll, move, wait and clipboard read/write.
- App policy (`computerAllowedApps`/`BlockedApps`) and hosts
  (`browserAllowedDomains`/`BlockedDomains`, private hosts and metadata).
- Browser: real click/typing via `Input.dispatchMouseEvent`/
  `Input.insertText`, scroll/hover/select/upload and interactive takeover in the
  preview (click + keyboard when the human takes over).
- `computerAllowUnattendedBrowser` allows the browser in routines without a card;
  desktop remains fail-closed.
- Routines/Tasks: runs in `agent_routine_runs`; unattended browser is
  opt-in and remains subject to the host policy.
- Per-agent environment in `agents.computer_environment` (`auto`,
  `private_desktop`, `this_computer`, `browser`, `off`). "Cloud desktop" is
  disabled as **Coming soon**.
- Browser: local CDP session, tabs/address/back/forward/reload, live
  frame, "Take control" and shutdown. Downloads go to
  `<workspace>/downloads` (or the app folder).
- Data: identity/model/capabilities, usage, memory, tasks, queue, conversation and
  recent computer use audit.

## 9.5 Agent left sidebar

- `AgentSidebar` (`src/components/agents/**`) sits on the shared Clesson rail
  (`.ui-sidebar` via `SIDEBAR_ASIDE_CLASS`): `SidebarChromeRow` with the 12px inset
  (when the compact rail does not take over the chrome) and a `SidebarBody`
  (`px-3`) composing, from top to bottom: compact 32px masthead with the
  **Agents** title, neutral persona counter and grouped action cluster (task board,
  new agent; hidden when the compact rail owns them); raised `.ui-sidebar-cta`
  **New conversation** button (disabled without an active persona); `agent.sidebar.header`
  slot; integrated search trigger (shared `ui-sidebar-row` with `Kbd` shortcut;
  hidden with the compact rail); accent activity strip shown only with streams; the
  scrollable sections (`SIDEBAR_SCROLLER_CLASS`, no lateral padding); and the shared
  `SidebarFooter` (inset `.ui-sidebar-footer` hairline) with `SidebarNavItem` host
  pages (Team/Routines/Plugins), plugin-contributed pages, Settings and the layout
  switcher. The button to collapse/open the right panel does **not** live
  here: it is in the layout's chrome row (`AgentTopBar`), present on every surface
  (thread, home, team, routines, statistics and channel) and the single toggle point.
- Sections in the order **Pinned → departments → Channels**; each 32px header has
  a semantic `<h2>` with an 11px semibold sentence-case label, neutral counter pill
  and grouped 28px `IconButton` actions (the channels' `+` and template action).
  Loading uses 46px pulsing rows; the empty and error states use the shared
  `SidebarEmptyState` (`.ui-info-card`, error with `role="alert"` and retry).
  Departments are disclosure (`aria-expanded`/`aria-controls`) and remain
  collapsible during search. Search is done in the integrated modal; it does not
  filter the sidebar or change reordering, channels or expansion.
  Department groups are also reorderable by dragging the header
  (and Alt+↑/↓), with the order persisted in `uiStore.agentDepartmentOrder`; new
  groups enter the natural alphabetical position.
- **Pinned agents** (`AgentSidebarPinnedGrid`/`AgentSidebarPinnedTile`) render only
  in the **Pinned** section, as a centered wrapping row (`flex flex-wrap
  justify-center`) of fixed 4.5rem-wide tile columns: every row stays centered,
  including a partial last row, and tiles reflow to the middle as more agents are
  pinned or the sidebar is resized. Each tile shows a 48px
  `AgentAvatar size="tile"` plus the truncated name centered below,
  with no role, counter, status dots or nested inline conversation list. The active
  tile keeps the same `.ui-menu-item.ui-agent-row-card` selected capsule
  (mascot tint darkened into `surface`, sheen/hairline, white name); inactive tiles
  stay transparent with muted names that brighten on hover/focus. Pinned agents are
  excluded from department groups, so they never appear twice; their full agent
  context menu (`AgentSidebarAgentMenu`, shared with the normal row) opens on
  right-click anywhere on the tile (or via the ContextMenu key / Shift+F10) with
  no visible ellipsis button and retains **Unpin**, **View all conversations**,
  routines, edit, avatar, duplicate, export, archive and delete. Pinned tiles
  reorder by dragging across the grid or Alt+←/→/↑/↓ through
  `SortableList orientation="grid"` (`sortableDropClassGrid` insertion bar), and
  persist their order with `reorderAgents`/`sortOrder`; a single pinned agent
  disables dragging.
- The agent row and its nested conversation list are the only pieces in the
  Context-view capsule language: the 46px two-line `.ui-menu-item.ui-agent-row-card`
  shell with `data-selected="true"` for the active persona uses the mascot color
  darkened into `surface` via `--agent-row-tint` plus capsule sheen/hairline and a
  slightly stronger tint on hover/focus/open menu — never a flat `accent-soft`
  fill, 3px `.ui-sidebar-row` rail or glow — an inset conversation count pill and
  the selected agent name in white (avatar, name, role, capabilities), with a
  hover-only 28px `IconButton` **conversation list** toggle over a `w-16`
  tokenized scrim; the agent context menu opens on right-click on the row/card
  (or via the ContextMenu key / Shift+F10) instead of an ellipsis button.
  Clicking the row opens the main conversation; it never expands the list
  automatically. The list toggle carries
  `aria-expanded`/`aria-controls` and its panel stays collapsed by default. Nested
  threads reuse the same 32px `rounded-2xl` `.ui-menu-item.ui-agent-row-card`
  capsule with `data-selected="true"` and the same `--agent-row-tint` (darkened
  mascot color, capsule sheen/hairline, stronger tint on hover/focus/open menu,
  white selected title, no rail or glow; shells stay separate from the
  SortableList drop container), keeping time/status and queue badge; their
  context menu (Stop, Pin/Unpin, Rename, Export, Clear/Delete) opens on
  right-click on the row (or via ContextMenu / Shift+F10) with no ellipsis
  button and no right-edge scrim. Channels remain 36px single-line `rounded-2xl`
  `.ui-sidebar-row` rows with the member avatar stack, pin, unread accent badge,
  `w-11` scrim and hover menu.
- Reordering by drag and Alt+↑/↓ continues in pinned tiles, agents, threads and
  channels; the `agent.sidebar.header`, `agent.thread.row.frame`,
  `agent.channel.row.frame`, `agent.sidebar.footer` and
  `sidebar.nav.before|after` slots are preserved.
- With `CompactRail` active (`legacyLayoutEnabled: false`) the chrome, masthead
  actions, search and footer controls leave the sidebar: the rail takes over the
  host pages, the layout switcher and Settings, and the footer keeps only the
  plugin pages. The masthead keeps only the title and counter, and **New
  conversation** stays in the sidebar.
- Integrated search uses the `CommandPalette` modal: the classic sidebar shows a
  trigger and `Ctrl+K`/`⌘K` remains available in all layouts. In the Agents
  layout, "Chats" gathers personas and thread/message results from all
  personas; private channel and task threads are excluded. Opening a thread
  first sets the owning persona.
- The rail takes over the masthead actions: `action:agent-search` opens the same modal via
  `commandPaletteOpen`, without expanding the sidebar; `action:agent-task-board`
  (`agentTaskBoardOpen`) opens the global board with a kanban icon, and `action:agent-new`
  opens the persona editor. The masthead keeps only the title and counter, and **New
  conversation** stays in the sidebar. The three actions are reorderable and persisted
  in `railOrder.agent` like the other rail icons. **Overview**
  (`host:overview-agent`) is born as the first movable icon, right after the brand and
  sidebar toggle, and remains reorderable by drag.
- The right panel toggle is exclusive to the layout's chrome row (`AgentPanelButton`):
  `AgentTopBar` on non-conversation surfaces and `AgentTabsHeader` (the active
  conversation's single `LayoutTopRow`) on a thread. It does not appear as a second control in the rail,
  masthead, channel header, overlay or floating shortcut — one action, one control.

### Playbooks, suggestions and file sharing

- **Playbooks** (`agent_playbooks`/`agent_playbook_runs`, `commands/playbooks.rs`)
  are reusable flows: each step becomes a chained `AgentTask` and runs in the
  existing scheduler/governor. A step prefixed with `!` in the UI becomes a gate
  `waiting_approval`, resumable from the **Work** view. No parallelism, loops
  or step mutation by the agent. The Routines page hosts editing and
  execution; `zylara:agent-playbook-run` refreshes the UI.
- **Suggestions** are opt-in (`agent_suggestions_enabled`, default off). Deterministic
  rules in the harness emit `TurnEvent::Suggestion` **before**
  `Done` (events after the terminal are discarded by the renderer). The
  `agent_suggestions` row stores the state; `accept`/`dismiss` are explicit.
  Accepting only prepares the prompt in the composer — it never creates a routine, memory or
  task without another confirmation. The card appears in the thread and in the Work view.
- **File sharing** is human and local: `share_agent_artifact`
  receives ids and a relative path, re-resolves both conversations in the backend,
  requires a trusted workspace, holds the destination conversation's gate, confines the
  destination with `safe_path` and records `artifact_shares`. The copied file becomes
  a new app-owned artifact; deleting it never removes a workspace file.

## 10. Cache and security

- The agent prompt is frozen per session; memory and routine/
  channel state enter as volatile `surface_items`.
- Capability changes alter the tool catalog and therefore the
  `tools_hash`/snapshot key.
- Agent instructions are configuration, not authorization; the base security
  prompt comes first.
- The tools/skills/MCP allowlist is enforced in the backend; the renderer is not the
  authority.
- `update_agent` reapplies the editor's validations, but not the restrictions of a
  plugin template: the template origin is not persisted in the `Agent`, so the
  tool can widen the capabilities of a persona created from a template.
- Secrets never enter the agent's memory or workspace. The Code agent
  remains subject to path confinement, journal and approval.

## 11. Verification

- `pnpm typecheck`
- `pnpm test`
- `cd src-tauri && cargo test --lib` (or `agent`, `memory` filters)
- `cd src-tauri && cargo check`

Tests specific to this contract:

- `src/lib/store/__tests__/messageQueueStore.test.ts`
- `src/components/chat/MessageQueueBar.test.tsx`
- `src/lib/__tests__/chatStore.test.ts` (simultaneous streams, background
  queue, Send now and notifications)
- `src/components/agents/AgentSidebar.test.tsx`
- `src/components/agents/AgentWorkView.test.tsx`
- `src/lib/__tests__/agentFallbackNote.test.ts`
- `src/components/agents/AgentMemoryPanel.test.tsx`
- `src/components/agents/AgentSurfaces.test.tsx`
- `src/components/agents/AgentRevisionDialog.test.tsx`
- `src/components/agents/TeamView.test.tsx`
- `src-tauri/src/agents/mod.rs` (prompt, memory, routines, capabilities,
  export, fallback and revision)
- `src-tauri/src/db.rs` (agent CRUD, threads, channels, routines)
- `src-tauri/src/tools/memory.rs` and `src-tauri/src/tools/mod.rs` (allowlist)
- `src-tauri/src/workspace/exec.rs` (Docker argv/hardening)
- `src/components/settings/ToolsTab.test.tsx` (Docker environment)
- `src-tauri/src/concurrency.rs` (global/per-agent governor)
- `src-tauri/src/tools/tasks.rs` (delegation/ownership/pending handoff)
- `src-tauri/src/db.rs` (main conversation/backfill, routine queue; tasks:
  claim/transitions/handoff/lease; computer use audit; `turn_events`)
- `src-tauri/src/commands/tasks.rs` (multi-turn runner/cancellation/heartbeat)
- `src-tauri/src/commands/turn.rs` (persisted events/reattach)
- `src-tauri/src/computer/mod.rs` (local/Docker backend and per-agent environment)
- `src-tauri/src/computer/browser.rs` (local CDP, URL policy, profile/refs)
- `src-tauri/src/commands/routines.rs` (routine runs/logs)
- `src-tauri/src/tools/code/computer.rs` (browser tools/audit)
- `src-tauri/src/tools/code_exec.rs` (`run_code` Docker, `#[ignore]` test)
- `src-tauri/src/terminal/mod.rs` (Docker terminal hardening)
- `src-tauri/src/harness/mod.rs` (tool images for vision models)
- `src/lib/__tests__/chatStore.test.ts` (reattach and notifications)
- `src/components/agents/AgentPanel.test.tsx` (Screen/Browser)
- `src/components/agents/AgentHome.test.tsx` (main conversation)
- `src/components/composer/Composer.agent.test.tsx` (session controls on the
  agent home, Plan mode draft and persona permission chip)
- `src/components/settings/AgentsTab.test.tsx` (concurrency, notifications, browser and computer use)
- `src/components/agents/AgentTaskBoardDialog.test.tsx`
- `src/components/agents/AgentActivityDialog.test.tsx`
- `src-tauri/src/commands/routines.rs` (retryable errors, backoff) and
  `src-tauri/src/db.rs` (queue with `attempt`, history with `scheduledFor`)
- `src-tauri/src/agents/mod.rs` (`routine_missed_slots`, memory recall by
  relevance and deduplication)
- `src-tauri/src/commands/channels.rs` (`channel_targets`, event payload)
- `src/components/agents/AgentChannelView.test.tsx` (reload on event),
  `AgentPanel.test.tsx` (real channel), `AgentMemoryPanel.test.tsx` (filter) and
  `agentUtils.test.ts`
- `docs/TASKS.md`, `docs/COMPUTER.md`, `docs/DOCKER.md`
