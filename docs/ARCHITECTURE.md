# Zylara — Architecture

Zylara is a desktop application for conversing with LLMs, built on **Tauri 2 + React 19 + Tailwind CSS 4**. The goal is to reproduce the experience of modern AI chats (ChatGPT/Claude) — streaming with visible reasoning, tools, attachments, artifacts and generative UI — using **OpenCode Go**, **OpenCode Zen**, **OpenAI** (ChatGPT plan via "Sign in with ChatGPT" or API key) and **Anthropic** (official API, API key) as providers.

## 1. Principles

1. **Local-first**: conversations, attachments and artifacts live on the user's disk (SQLite + files in app-data). No server of our own.
2. **A single source of truth for models**: the embedded catalog (`data/catalog.json`) describes each model's wire protocol, reasoning capabilities, vision, limits and price. It is generated/updated at build time from the official documentation + models.dev, with real probes against the gateway when available.
3. **Neutral protocol**: the harness does not know about OpenAI/Anthropic/Google; it talks to a provider layer that translates a neutral conversation model into 4 wire protocols.
4. **Secure by construction**: generative UI is declarative (JSON with a component whitelist), never `eval`. Agent HTML/SVG runs in an `<iframe sandbox>`.
5. **Plugins with an explicit boundary**: third-party code only runs in an isolated `zplugin` iframe; the **trusted** lane is opt-in, signed/known, and receives a narrow bridge — never a generic `invoke`. Details in `docs/PLUGINS.md`.
6. **Graceful degradation**: if a protocol is not supported by the model, it tries the next one; if a reasoning parameter fails, it resends without it; if the network drops, the partial message is preserved.

## 2. Stack

| Layer | Technology |
| --- | --- |
| Desktop shell | Tauri 2 (Rust), frameless window with its own titlebar |
| UI | React 19, TypeScript 7, Vite 8, Tailwind CSS 4, Radix UI, lucide-react, motion, sonner |
| Markdown | react-markdown + remark-gfm (tables, task lists, footnotes, autolinks, strikethrough) + remark-math/rehype-katex, `rehype-raw` with its own allowlist sanitizer (safe raw HTML), Prism for code, Mermaid (lazy) — contract in `docs/MARKDOWN.md` |
| State | Zustand (app, chat, ui) |
| Backend | Rust: tokio + reqwest (rustls) + rusqlite (embedded SQLite) + scraper/zip/quick-xml/calamine/pdf-extract |
| Streaming | SSE read in Rust, re-emitted to the renderer via `tauri::ipc::Channel` |
| Persistence | SQLite (`zylara.db`) + files in `attachments/` and `artifacts/` |

## 3. Process view

```
┌──────────────────────── WebView (React) ────────────────────────┐
│ AppShell → Sidebar/CodeSidebar │ WorkspaceCenter (ChatView)      │
│            │ Composer │ CodePanel │ Dialogs │ ArtifactUI         │
│        Zustand stores: appStore · chatStore · uiStore            │
│                 src/lib/api.ts  (invoke + Channel)                │
└───────────────▲──────────────────────────────┬──────────────────┘
                │ eventos (Channel<TurnEvent>)  │ comandos (invoke)
┌───────────────┴──────────────────────────────▼──────────────────┐
│                        Rust core (Tauri)                         │
│ commands/  →  harness/  →  providers/ (4 protocolos)             │
│      │            │              └── SSE → ProviderEvent         │
│      │            ├── tools/ (web_search, fetch_url, create_file)│
│      │            └── documents/ (pdf, docx, xlsx, pptx, texto)  │
│      └── db.rs (SQLite) · config.rs (settings/segredos)          │
└──────────────────────────────────────────────────────────────────┘
```

The renderer has three layouts (`uiStore.layoutMode`): **Chat** (conversation sidebar, Library, Skills, artifact/source panels), **Code** (workspace/session sidebar, agent header/tabs, Files/Changes/commit panel; no Library) and **Agents** (persona, channel and thread sidebar; agent home/thread with memory, optional workspace, queue and routines). All three share the same `ChatView` instance and the same 40px chrome band (the app has no dedicated title bar; the layout selector lives in the sidebar footer). New installations open in Code; on subsequent launches the choice persisted in `uiStore.layoutMode` prevails. **Sessions are separated by layout** (`conversations.mode`): a Chat session never appears in Code/Agents and vice versa; a Chat session can be marked as shared with Code (`code_linked`). The Agents layout contract (memory, capabilities, workspace, queue, routines, channels and portability) is in **`docs/AGENTS.md`**.

The **code harness** is real in this app (v1.9): Code sessions point to a `workspaces` entry (user folder, git optional), run the `Code` profile of the same agent loop (own prompt, FS/shell/git/plan tools, permission policy with approval, reversible journal, jobs and context compaction) and close with diff review + commit in the panel. Contract/design: **`docs/goals/code-harness/`** (`PLAN.md`, `HARNESS.md`, `TOOLS.md`, `WORKBENCH.md`, `EVIDENCE.md`) and research in `docs/research/`.

## 4. Flow of a turn

```
UI: send()
  ├─ creates conversation (if needed) and optimistic messages
  ├─ api.runTurn(payload, onEvent)  ──invoke──▶  commands::turn::run_turn
  │                                                ├─ registers CancellationToken
  │                                                ├─ harness::run_turn
  │                                                │   1. persists user message
  │                                                │   2. assembles history + attachments
  │                                                │   3. loop:
  │                                                │      provider.stream_completion
  │                                                │        └─ reasoning/text/tool_* events
  │                                                │      runs tools → attaches results
  │                                                │      repeats until final answer
  │                                                │   4. persists assistant message + usage
  │                                                └─ returns TurnResult
  └─ events arrive via Channel and update state incrementally
```

Events (`TurnEvent`): `accepted`, `turn_started`, `step_started`, `reasoning_delta`, `reasoning_done`,
`text_delta`, `tool_call_started`, `tool_call_args`, `tool_call_finished` (with
`presentation`), `artifact_created`, `usage`, `message_updated`, `title_updated`, `done`,
`cancelled`, `error` and the code harness events: `approval_requested/resolved`,
`tool_progress`, `file_changed`, `workspace_changes`, `todos_updated`, `plan_updated`,
`goal_updated` (persistent goal state), `context_stats`, `cache_stats`, `compacted`,
`job_updated`, `profile_changed`.

**Admission and parallelism.** `run_turn` has **one** barrier per conversation
(`state::TurnRegistry::register_turn_if_idle` replies `TURN_BUSY`): there is no
global slot or per-workspace mutex for interactive turns, so N conversations
can run at the same time in the same project — including several threads of the
same persona. The `accepted` event (journal in `turn_events`) proves the turn was
registered before persisting the message; `queued` is left only for legacy
repositories and for unattended executions, which still go through the
`ConcurrencyGovernor`. The shared directory is protected **per operation**
(`workspace/access.rs`): the root lock covers read → validate → write → journal for
`write_file`/`edit_file`, journal reversal and Git mutations, and each
conversation observes its own file versions — two sessions on the same file
result in one winner and one `FS_STALE_VERSION`, never a silent overwrite.

**Turn profiles.** `TurnPayload.profile` (`chat` | `code`, default `chat`) selects the profile of the
same loop: prompt, tool catalog, policy and budgets. The `code` profile is accepted in a Code
session (native or `code_linked`) and in agent threads. Agent threads use the Code runtime
even when the request arrives as Chat and, at every step, go through: context compaction (if
needed), policy/approval per tool, file journal and session event emission.
In the Code layout and in Agents layout conversations, the `provider_id`/`model_id` pair is a
**property of the session** and can be changed between turns (command `set_conversation_model`). In
started agent conversations, the route changes only in the conversation; new threads use the persona's
default model. Each response persists the model that produced it, and assistant messages from another
route enter the next history through the neutral fallback (`render::frozen_replay_mode`), never through the
raw replay of `provider_state`.

**Goal.** Besides the profile, the turn has `TurnPayload.turnKind` (`user` default |
`goal_round`) and `TurnPayload.goalRequest` (`/goal` flow: creation intent in the human turn,
injected into the runtime context as `## Goal request`). A goal round is a normal turn with a
continuation prompt, its own `origin` in the user message and closure in `goal/round` +
`goal/state`; the full contract (state, events, commands, round driver and UI) is in
`docs/goals/code-goals/PLAN.md`.

## 5. Data model

### SQLite (`%APPDATA%/app.zylara.chat/zylara.db`)

```sql
conversations(id PK, title, created_at, updated_at, pinned, provider_id, model_id, message_count, preview,
              mode, code_linked, workspace_id NULL, agent_kind, permission_mode,
              parent_conversation_id NULL, subagent_task_call_id NULL, subagent_type NULL,
              agent_id NULL, channel_id NULL)
-- agents (v1.14, docs/AGENTS.md)
agents(id PK, name, role, description, emoji, department, pinned, sort_order, provider_id, model_id,
       fallback_provider_id NULL, fallback_model_id NULL, reasoning_json, instructions,
       prompt_version, starters_json, capabilities_json, memory_enabled, workspace_id NULL,
       permission_mode, archived_at NULL, created_at, updated_at)
agent_memories(id PK, agent_id, kind, content, source_conversation_id NULL, pinned, created_at, updated_at)
agent_routines(id PK, agent_id, title, prompt, schedule_kind, interval_minutes, hour, minute, enabled,
               conversation_id NULL, next_run_at, last_run_at NULL, last_status NULL, last_error NULL,
               created_at, updated_at)
agent_channels(id PK, name, kind, workspace_id NULL, pinned, sort_order, created_at, updated_at)
agent_channel_members(channel_id, agent_id, PK(channel_id, agent_id))
agent_channel_messages(id PK, channel_id, role, agent_id NULL, content, created_at)
messages(id PK, conversation_id, role, content, reasoning, status, tool_calls JSON,
         citations JSON, attachments JSON, model_id, provider_id, usage JSON,
         provider_state JSON, created_at, seq, trace JSON, origin)
-- `origin` (`user` default | `goal_round`) is additive (v1.11, docs/goals/code-goals):
-- automatic goal rounds do not disguise themselves as a user message in the UI.
attachments(id PK, name, mime_type, size, kind, text, page_count, width, height, file_path, created_at)
artifacts(id PK, conversation_id NULL, message_id, name, mime_type, kind, language, size,
         created_at, path, favorite)
usage_log(id, conversation_id, message_id, provider_id, model_id, tokens..., cache_read_tokens, cache_write_tokens, uncached_input_tokens, cache_hit_percent, cache_epoch, prefix_hash, break_reason, protocol, cost, created_at)
-- prompt cache (v1.10, docs/goals/prompt-cache/PLAN.md)
prompt_snapshots(conversation_id, snapshot_key, provider_id, model_id, profile, workspace_id,
                 prompt_version, system_text, tools_json, stable_hash, tools_hash, created_at,
                 invalidated_at)
surface_items(id PK, conversation_id, after_message_id, after_step, seq, kind, digest, text,
              created_at)  -- volatile context at the tail; UNIQUE(conversation_id, digest)
render_decisions(message_id, kind, digest, payload JSON, created_at)
cache_state(conversation_id PK, provider_id, model_id, protocol, epoch, prefix_hash,
            prefix_segments JSON, prompt_snapshot_hash, cache_read, cache_write, uncached,
            samples, last_hit_percent, last_ceiling_percent, last_at, last_break_reason,
            last_break_detail, updated_at)
cache_samples(id PK, conversation_id, turn_id, step, provider_id, model_id, protocol, epoch,
              prefix_hash, input_total, cache_read, cache_write, uncached, hit_percent,
              ceiling_percent, prefix_tokens_est, delta_tokens_est, eligible, excluded_reason,
              state, break_reason, break_detail, raw_usage JSON, created_at)
-- code harness (v1.9, docs/goals/code-harness/HARNESS.md §11)
workspaces(id PK, name, path UNIQUE, created_at, updated_at, last_opened_at, pinned, trusted)
code_events(id PK, conversation_id, turn_id NULL, seq, kind, payload JSON, created_at)
-- goal kinds (v1.11): goal/state, goal/deleted, goal/round-started, goal/round
-- single projection `harness::code::goal` (fold of the last goal/state; tombstone in goal/deleted)
file_journal(id PK, conversation_id, turn_id, path, change_kind, before_hash, after_hash,
             added, removed, created_at)
session_summaries(id PK, conversation_id, from_seq, to_seq, content, tokens, created_at)
approval_rules(id PK, scope, scope_id NULL, tool, matcher, pattern, decision, created_at)
meta(key PK, value)
```

`artifacts.conversation_id` is **null** for files sent by the user
directly to the **Library** page (no conversation); artifacts created by the agent
remain always associated with a conversation. `favorite` is a user mark in the
Library and does not influence the agent. Old databases are migrated on
open (the column starts accepting `NULL` and gains `favorite`, preserving the
existing rows) — see `docs/FILES.md` §14 (v1.8).

`conversations.mode` (`chat` | `code`) stores the session's origin layout and is
immutable after creation; `code_linked` marks a Chat session that was
added to Code (shared — it appears in both layouts and is the same
conversation). Old databases gain both columns on open via an additive
migration, with `mode='chat'` and `code_linked=0` (so Code starts empty for
anyone already using the app). The renderer filters the lists by layout in
`src/lib/conversations.ts`; `list_conversations`/`search_conversations`
still return all sessions with both fields. The conversation's
`provider_id`/`model_id` pair is the session's **current** model: the harness
updates it at the start of each turn and, in the Code layout, `set_conversation_model`
allows changing it between turns (Chat keeps the model locked after the first
send).

`provider_state` stores the agent turn replay in **v2** format (opaque JSON, backend only — it does not travel over IPC): `{"version":2,"steps":[{"state":<raw step payload or null>,"text":"<step text>","toolCallIds":["id1", …]}]}`. There is one step per provider response — one per step with tools and one for the final response (the forced final response is the last) — and `toolCallIds` references `tool_calls` in chronological order. On the next turn the harness rebuilds the multi-step turn in history (one assistant per step + the tool results of that step), exactly as the in-memory loop does, so the provider accepts the tool outputs. Old databases (raw single-step payload) keep working: the state is only replayed when the message has no tool calls and the model/provider match; otherwise it is discarded and the history falls back to the neutral fallback (text + tool calls + tool results).

`trace` stores the agent loop trace used by the chat's thinking space: one entry per step with that step's visible `reasoning`, the intermediate narration (`text` — only in steps that requested tools; the final response remains only in `content`), the step request duration (`durationMs`) and the number of tool calls it requested (the calls themselves remain in `tool_calls`, in chronological order). In the Code and Agents layouts, `text` separates the transcript per response into compact execution lines — including when there is no `text`, as in the first turn; in Chat it is ignored and the thinking block remains single. Direct Agent turns also receive the internal `progress_update` meta-tool: its calls are persisted in `tool_calls` and counted in `trace[].toolCalls` so slicing stays aligned, but the renderer filters them from tool groups/counters and shows their messages as plain-text feedback. Old databases receive the column automatically on open (additive migration) and old traces decode with the new fields empty.

### Files

```
<app-data>/
  settings.json        # preferences (no secrets)
  secrets.json         # API keys (never sent to the renderer)
  attachments/<id>.<ext>
  artifacts/<id>/<nome>
  agent-workspaces/<sha256 da conversa>/  # agent internal folder with no chosen workspace
  checkpoints/objects/<sha256>   # code harness journal (content by hash)
  spill/<conversa>/<id>.txt      # full tool output above the inline limit
  zylara.db
```

`workspaces.path` points to a real user folder (nothing is copied into app-data);
`conversations.workspace_id` is null in sessions without a workspace, and `conversations.agent_kind`
(`zylara` or `acp:<registry-id>`) identifies the session engine; external agents via ACP are
supported in `src-tauri/src/acp/**` (§7).
`conversations.permission_mode` (`read_only` | `review` | `edit` | `autonomous`) is the
permission mode of the code session; Chat ignores the modes. Each session stores its own mode (the
composer chip switches per session) and **new Code sessions** start with
`Settings.codeDefaultPermissionMode` — default **Autonomous**, configurable in
Settings → Tools → Code sessions — including when a Chat session is
shared with Code. `code_events` is the append-only log of session facts (permissions, plan,
tasks, context, approvals, changes, reversions, turn ended); `file_journal` stores the
per-turn captures (before/after hash) that provide the diff and "revert turn/file";
`session_summaries` stores the compaction summaries; `approval_rules` stores the
"always allow/deny" rules.

## 6. Model catalog

`scripts/build-catalog.mjs` generates `data/catalog.json` by combining:

1. **Official tables** from [OpenCode Go](https://opencode.ai/v2/docs/console/go) and [Zen](https://opencode.ai/v2/docs/console/models/) — ids and names (the current Go table is pricing-only, with no endpoint column);
2. **Public `GET /v1/models` lists** from [Go](https://opencode.ai/inference/go/v1/models) and [Zen](https://opencode.ai/inference/v1/models) — authoritative availability, wire protocol and live metadata, without credentials; non-chat entries (embeddings, image, video, realtime, decision) stay out of the selector;
3. **models.dev** — `reasoning_options`, vision/attachments, context limits, price, family (Go/Zen/OpenAI/**Anthropic**);
4. **Official Anthropic docs** ([platform.claude.com](https://platform.claude.com/docs/en/api/overview)) — direct provider Claude model (dateless IDs, limits, prices) and the mandatory `anthropic-version` header, which enters the catalog as a static header;
5. **Real probes** (`scripts/probe-models.mjs`) — which protocols the gateway accepts for each model (there are multi-protocol models); optional local artifact, absent in CI;
6. **Per-family heuristics** for new models not yet in models.dev;
7. **Build-time update** — `scripts/sync-catalog.mjs` runs before `pnpm build`, `pnpm build:fast` (used by Tauri's `beforeBuildCommand`) and `pnpm app:build`: it downloads the public sources (Go/Zen docs, live gateway lists and models.dev), rewrites `.research/` and regenerates every possible provider. Network failures keep the committed catalog; `--strict` fails the build. Go/Zen entries already present are preserved; OpenAI/Anthropic also merge the account's `GET /v1/models` at runtime.

Format (summary):

```json
{ "id": "glm-5.3-flash", "protocols": ["openai-chat"],
  "reasoningOptions": [{ "type": "effort", "values": ["low","high","max"] }],
  "attachment": true, "contextWindow": 1000000, "maxOutput": 131072,
  "modalities": { "input": ["text","image"], "output": ["text"] }, "status": "stable" }
```

The frontend imports the catalog statically (instant render) and the backend embeds it with `include_str!`; both read the same file.

## 7. Providers (4 HTTP protocols + ACP transport)

| Provider | Base URL | Protocols | Authentication |
| --- | --- | --- | --- |
| OpenCode Go | `https://opencode.ai/inference/go` | openai-chat, openai-responses, anthropic, google | API key |
| OpenCode Zen | `https://opencode.ai/inference` | same | API key |
| OpenAI | `https://api.openai.com/v1` | openai-responses | OAuth ChatGPT (plan) or API key |
| Anthropic | `https://api.anthropic.com/v1` | anthropic | API key `sk-ant-…` (pay-as-you-go) |

### ACP agents (Agent Client Protocol)

Besides the four HTTP protocols, `ProviderInfo.transport = "acp"` identifies an external agent
installed from the [ACP Registry](https://agentclientprotocol.com/get-started/registry) (or added
manually) that runs as a subprocess and speaks JSON-RPC over stdio. The `src-tauri/src/acp/**` module
fetches the official catalog, verifies sha256/files, stores the agent and the session in SQLite and translates
`session/update` into the same `ProviderEvent`s as the HTTP adapters — the harness, events and
UI remain identical. Models come from `configOptions` (`category: "model"`) and are merged into
`catalogView.catalog.providers[].models`, feeding the **same** selector (`ModelPill`/
`ModelPickerDialog`). Auth and tools belong to the agent; Zylara only observes state and
answers `session/request_permission` with the existing approval flow. IDs: `acp__<registry-id>`.
The context window does **not** come from the `category: "model"` options (the protocol only exposes
`value`/`name`/`description`): the authoritative source is `usage_update.size`, which the
[Session Context Size](https://agentclientprotocol.com/rfds/session-usage) RFD defines as the session's
current effective limit. In its absence, the `model_config`/`context_size` option is used
([RFD](https://agentclientprotocol.com/rfds/model-config-category), formats `200k`/`1m`, `id` in
v1 and `configId` in v2), then the embedded catalog by model id and, only as a last resort,
an estimated 128K. `usage_update.used` calibrates the context meter; the reported value is persisted
per agent and an `AcpContextWindow` reloads the UI catalog.
An ACP turn is **one** `session/prompt` (the agent drives its own tools; the harness does not
resend the message or re-execute tool calls), `initialize` v1 announces `clientCapabilities` for
fs/terminal/elicitation according to the agent's trust and the end of the v2 turn comes from `state_update`
(`idle`). Agent environment variables live in `secrets.json` (`acp.<provider>:<NAME>`,
command `acp_set_env_secret`), never in SQLite/the renderer. Details, security and phases:
`docs/goals/acp-providers/PLAN.md`.

Each protocol's endpoints come from the catalog's `endpoints` map (there are no
fixed paths in the adapter code; Google uses the `{model}` placeholder and
the `:streamGenerateContent?alt=sse` suffix). `x-opencode-session` is only sent to
OpenCode providers. Static provider headers (e.g. `anthropic-version`)
come from `ProviderInfo.headers` and are sent on every request (inference,
model listing and validation).

| Protocol | Endpoint (OpenCode base) | Typical models |
| --- | --- | --- |
| `openai-chat` | `/openai/v1/chat/completions` | GLM, DeepSeek, Kimi (chat), Qwen, MiMo, LongCat, Step |
| `openai-responses` | `/openai/v1/responses` (OpenAI: `/responses`) | GPT, Grok, Muse, OpenAI `gpt-*` |
| `anthropic` | `/anthropic/v1/messages` (Anthropic direct: `/messages`) | Claude, MiniMax, Kimi K3/K3.1, Qwen (some) |
| `google` | `/google/v1beta/models/{model}` | Gemini |

Headers: `Authorization: Bearer <key>`, `x-opencode-session: <session>` (OpenCode
only), `User-Agent: Zylara/<versão>` and the catalog's static headers
(`ProviderInfo.headers`).

### OpenAI authentication (ChatGPT plan)

`src-tauri/src/oauth/**` implements the official "Sign in with ChatGPT —
ChatGPT plan usage" flow for open-source/local apps: PKCE S256 + `state` + `nonce`,
dynamic registration (`dynamic_agent_client`) with persisted `ext_agent_host_id`,
loopback callback on `127.0.0.1` (ephemeral port), code exchange, ID
token validation via JWKS, single-flight rotating refresh and revocation on sign-out (keeping
the account/`client_id` mapping). Tokens stay in the backend (`secrets.json` v2, 0600,
atomic write under a single writer); the renderer receives only
`ProviderAuthStatus` (email, masked ids, scopes, expiration). The model
list is account-specific (`/v1/models`), cached in `models-cache.json` and
merged into the catalog in `CatalogView`; the harness resolves models through the merged
view. Request profiles: `chatgpt-plan` (store:false/stream:true, without
`max_output_tokens`/`temperature`, `instructions` + function tools) and `standard`
(API key). Details/limits: `docs/MODELS.md`.

### Anthropic authentication (API key)

The `anthropic` provider uses the official API (`https://api.anthropic.com/v1`), the
same `anthropic` adapter and the `standard` profile. The credential is the Claude Console
API key (`ANTHROPIC_API_KEY` or a key saved in Settings →
Providers), sent as `Authorization: Bearer <key>` (currently documented
format; `x-api-key` is Anthropic's legacy fallback and is not used). The mandatory
`anthropic-version` header comes from `ProviderInfo.headers` in the catalog
(`{"anthropic-version": "2026-10-21"}`), so inference, model listing
(`GET /v1/models`, with `after_id`/`has_more`/`last_id` pagination) and "Test
connection" send exactly the same contract without provider-specific code.

There is no OAuth/subscription: Anthropic does not offer a public login program
for third-party apps (Claude Code's OAuth is internal and forbidden to
third parties without approval). Billing is per token on the user's account; the account's
model list is merged into the catalog seed and new models appear as
`estimated` with capabilities read from `/v1/models` (`max_input_tokens`,
`max_tokens`, `capabilities.effort`/`thinking`/`image_input`). Details:
`docs/MODELS.md` and `docs/goals/anthropic-api-provider/PLAN.md`.

### "Thinking mode" mapping

The user chooses `off | effort | budget` according to the model's capabilities. The adapter translates:

| Protocol | Off | Effort | Budget |
| --- | --- | --- | --- |
| openai-chat | `thinking: {type:"disabled"}` | `reasoning_effort` | — |
| openai-responses | `reasoning.effort = "none"` | `reasoning: {effort, summary:"detailed"}` | — |
| anthropic | `thinking: {type:"disabled"}` | `thinking:{type:"adaptive"} + output_config:{effort}` | `thinking:{type:"enabled",budget_tokens}` |
| google | `thinkingConfig:{thinkingBudget:0}` | `thinkingConfig:{thinkingLevel}` | `thinkingConfig:{thinkingBudget}` |

Facts discovered by probing (see `docs/MODELS.md`):
* Claude 5.x refuses `thinking.enabled`; it requires `adaptive` + `output_config.effort`.
* GLM 5.x is *thinking-only*: turning it off returns 400 → the adapter resends without the parameter and signals it in the UI.
* Kimi exposes reasoning only via the Anthropic protocol; MiniMax likewise.
* GPT/Grok/Muse only show reasoning with an explicit `summary`.

### Protocol fallback

`providers::stream_completion` walks `model.protocols` in order. If the gateway replies `ModelProtocolUnsupported`, it tries the next one. Reasoning parameter errors are resent once without the parameter (auto-healing).

### Retry, timeouts and truncated stream

`ProviderError` classifies the failure (transient, auth refresh or permanent) and each
`CompletionRequest` carries `StreamTimeouts` (headers, first event, idle and total),
built from the `provider*` settings. `providers::sse` enforces the deadlines and each adapter
requires the protocol's terminal signal (`finish_reason`/`[DONE]`, `response.completed`,
`message_stop`, `finishReason`); EOF before that becomes `StreamInterrupted`, never a truncated
response saved as complete.

Retry lives in the harness (`run_step_with_retry`): it only repeats when the attempt emitted no text,
reasoning or tool calls; 401 with bearer renews the credential once outside the retry
budget; `Retry-After` is honored up to the configured ceiling. Each wait emits
`TurnEvent::Retrying` (`retrying` phase in the UI) and cancellation wins over the sleep. Terminal
failures are persisted in `messages.error` (`MessageError`: message, code, hint, `retryable`,
`attempts`, `retryAfterMs`), so the banner and retry button survive reloads; failures
before the first request (credential/model/protocol) also persist user + error
bubble for new turns.

### Resumable turns (continue from the exact step)

A turn that ends without completing (provider error, route without credential, Stop, app closed
or completion gate) stores a **resume point** in the assistant message itself:
`messages.resume_state` (`ResumeState`: `step`, reason, `TurnOptions` and the turn's reasoning
selection). The rest of the state already lives in the row — content, reasoning, `trace`, tool calls with
results, citations, usage and the per-step replay envelope (`provider_state` v2) — so the
point only carries the loop metadata. It is rewritten at each step (`ResumeCheckpoint`), cleared
when the turn completes and invalidated when the conversation receives a new message
(`clear_resume_states`); on boot, `recover_interrupted_messages` keeps the point and only changes the
reason to `app_closed`.

`run_turn` accepts `resumeAssistantMessageId`: instead of creating user + bubble, it reloads the
same row (status returns to `streaming`), seeds the loop with the persisted state, returns the
already-produced tail to the model (`resume_history_tail`: one assistant per step + tool
results; raw replay only when provider/model remain the same) and continues at `step + 1`.
`turn_started` announces the **same ids**, so the renderer keeps the same transcript and the
same cards, and the **Continue** button (`chatStore.resumeMessage`) only triggers that turn —
`regenerate` still exists as a separate action, which discards the previous response.
## 8. Harness

`harness::run_turn` executes:

1. Loads the conversation and history, injects attachments (extracted text + images when the model supports them).
2. Assembles the system prompt (`harness/prompt.rs`, instructions in English): identity, language (pt-BR response rule), tool rules, **Markdown/GFM formatting guide** (see §8.1), **generative UI** format, artifact format and citations.
3. Loop up to `max_steps`:
   - calls `providers::stream_completion` and re-emits events;
   - accumulates text, reasoning and tool calls;
   - if there are tool calls: runs `tools::execute` in parallel (max. 4), emits `tool_call_finished`, adds the results to history and repeats;
   - if not: finishes.
   Each step feeds `ChatMessage.trace` (step `reasoning`, intermediate narration `text`, request duration `durationMs` and number of tool calls), which allows rebuilding the thinking timeline and the per-response transcript of the Code/Agents layouts after reopening the conversation (DESIGN §6.3).
4. Persists the final message + `provider_state` (**v2** envelope with the replay of each loop step — see §5) + usage; generates an automatic title (first turn) with the model itself (short, non-streaming request) or a local heuristic.
5. Cancellation: `CancellationToken` interrupts the stream; the partial message is saved with status `cancelled`.

### Tools

| Tool | Description | Output to the model |
| --- | --- | --- |
| `web_search` | DuckDuckGo search (HTML/lite) + Bing fallback; returns up to 8 results with title, URL and snippet | compact JSON + citations for the UI |
| `fetch_url` | GET + readable content extraction (scraper), ~120k chars limit, respects `text/html` | text with metadata and final URL |
| `create_file` | creates an artifact (md, html, csv, json, code, svg) on disk and records it in the DB | confirmation + artifact id |
| `run_code` | runs a Python/Node script in an isolated workspace (`code-runs/`), with timeout, limits and cancellation; generated files become artifacts | summary + exit code + stdout/stderr tail + artifact ids |
| `list_skills` / `read_skill` | lists local skills (embedded + user) and loads a skill's instructions/scripts | JSON with description, `baseDir` and files |
| `list_artifacts` | lists/searches the **user's artifact library (all conversations)** by name, conversation title and textual content (without accents), with type filter, limit, snippets with line numbers and the origin conversation of each file | compact JSON (id, name, type, size, date, `conversationTitle`/`currentConversation` and snippets) |
| `read_artifact` | loads the content of **any user artifact (from any conversation)** as context: raw text, text extracted from PDF/DOCX/XLSX/PPTX, metadata/structure of image/ZIP/media/binary; pagination by characters and origin conversation in the header | text with header, range and next `offset` |
| `validate_ui` | validates a ` ```ui ` block (declarative JSON) against the contract: normalizes, validates and runs the design lint; available in Chat and Code (except in the read-only subagent) | `{ ok, errors, warnings, normalized }` |

`validate_ui`, `list_skills` and `read_skill` are always available and do not count
toward the data tool budget (in Code, `validate_ui` is also outside the
budget and does not require a workspace). `list_artifacts` and `read_artifact` are also
always available (local, read-only), but **do count** toward the
6-call data tool budget; the library is the **user's**:
`list_artifacts` lists all conversations (most recent first, with the origin
conversation title) and `read_artifact` reads any artifact by id — reading is
scoped to the user, not the current conversation (decision §16 #15). `read_artifact`
returns pages of up to 20 thousand characters (the total result, with header and
footer, stays below the harness's 24 thousand character tool-result
limit). `run_code` is **opt-in**:
`Settings::code_execution_enabled` (default `false`) and the harness applies the gate
in `TurnOptions::run_code`; without it the tool does not enter the definition sent
to the model.

The search tools (web_search, fetch_url) return citations that the
UI shows as chips in the message (up to 8, deduplicated by URL); the surplus opens the
**conversation sources side panel**, following the same pattern as the artifacts panel
(DESIGN §5/§6.3, docs/FILES.md §14 v1.4).

### 8.2 Code execution and skills

`run_code` runs the script in `<app-data>/code-runs/<uuid>/`, with `stdin`
closed, `stdout/stderr` limited to 64 KB each, timeout (5 s–10 min) and process
tree kill on cancellation/timeout. Sensitive environment variables
(`*API_KEY*`, `*TOKEN*`, `*SECRET*`) are removed; the app's keys are never
injected. The same applies to loader/context overrides inherited from the launcher
(`LD_*`/`DYLD_*`, `APPDIR` and AppImage paths, `SHELLOPTS`/`BASH_ENV` and
`GIT_DIR`/equivalents), so the script uses the workspace's runtime and repository
(`process_env`). New workspace files (up to 20, 25 MB each / 64 MB total) are
written to `artifacts/<id>/` by the same writer as `create_file`
(`tools::artifacts`) and become artifacts even when the script ends with an error.

Skills are directories with `SKILL.md` (`name`/`description` frontmatter +
instructions), optionally with `references/`, `scripts/` and `assets/`. The
backend materializes the embedded skills (`src-tauri/skills/**`, via
`include_dir!`) into `<app-data>/skills-bundled/` and scans
`<app-data>/skills/` (the user wins by name). Besides the Zylara folder, the
catalog reads **in read-only mode** the standard repositories used by other
agents: `~/.agents/skills` (Agent Skills), `~/.codex/skills`/`CODEX_HOME`,
`~/.claude/skills`/`CLAUDE_CONFIG_DIR` and
`~/.config/opencode/skills`/XDG (precedence: Zylara > agents > codex > claude >
opencode > embedded). The catalog enters the system prompt in Chat
(`harness/prompt.rs::skills_section`) and in Code/Agents
(`harness/prompt.rs::code_skills_section`, appended to the Code prompt snapshot
and its fallback for non-subagent turns; the code config hash includes the
skills fingerprint so catalog changes rebuild the snapshot once). `read_skill`
returns `instructions` + `baseDir` + file list, allowing the agent to run the
skill's stdlib helper via `run_code` (or `run_command`). Disabled skills
(`Settings.disabled_skills`) are filtered from the prompt, from `list_skills`
and from `read_skill`; management (enable/disable; delete only Zylara's) is in
the sidebar and in Settings → Tools. Full design, catalog packs, limits and
security: **`docs/FILES.md`**.

### 8.3 Code harness (`code` profile)

Same loop as Chat, with `TurnPayload.profile = "code"` (only in a Code session). What changes:

1. **Turn context** (`harness/code/context.rs`): session workspace, git (branch/ahead/
   behind/dirty), project profile (detected test/lint/build commands), project
   instructions (`AGENTS.md`, `CLAUDE.md`, `CLAUDE.local.md`, `.cursorrules`, `GEMINI.md`,
   `.github/copilot-instructions.md`, `.zylara/instructions.md`; root, 32 KiB cap, dedup, only in a
   trusted workspace), summarized tree (2 levels) and session
   state (plan/tasks/context) projected from `code_events`. The loop injects `[loop-guard]`
   after 3 consecutive identical batches of tool calls (except `ask_user`, `job_output` and
   `task_wait`); `read_file` with identical output 3 times attaches a warning; and the completion gate only
   requires a new check after a behavioral change (docs do not invalidate a green check).
2. **Own prompt** (`harness/code/prompt.rs`): code agent identity, environment,
   permission policy, tool guidance (generated from the registry — single source),
   edit/verification rules, project, response format and **generative UI** (Code notes
   + the section generated from `data/genui-contract.json`). The common prompt
   (`harness/prompt.rs`) defines the precedence order: base → project rules → agent
   persona → global Settings instructions → internal subagent brief. The global
   instructions and project rules apply in all three layouts (Chat only reads the project rules
   when the conversation has a trusted workspace; agent threads and channels use the Code profile),
   and both enter the prompt snapshot identity to invalidate it when they change.
3. **Profile tools** (`tools/registry.rs` + `tools/code/*`): 25 tools — 20 code tools + web/skills
   + `validate_ui`:
   `read_file`, `list_dir`, `search_files`, `search_text`, `read_tool_output`,
   `write_file`, `edit_file`, `run_command`, `job_list`/`job_output`/`job_kill`,
   `git_status`/`git_diff`/`git_log`, `todo_write`, `submit_plan`, `ask_user` (structured
   questions with options and free text, answered by the timeline card via
   `respond_question`), `goal` (session goal progress/completion/blocking —
   `docs/goals/code-goals/PLAN.md`), `run_checks` (detected project verification), `task`
   (read-only subagent, depth 1, no MCP/write/shell, effective catalog as the
   execution boundary, child transcript retained/hidden with cascade to the parent, live events,
   model/effort per delegation, up to 32 simultaneous delegations/128 per turn, children with no step or
   time ceiling, RAII cleanup and parent session id for cache),
   `validate_ui` (local validation of `ui` blocks; always available, except in the subagent)
   and dynamic tools from **MCP** servers (mcp__server__tool, stdio JSON-RPC **and** Streamable
   HTTP (JSON/SSE), dual-era protocol: legacy handshake `2025-11-25 → 2025-06-18 → 2025-03-26 →
   2024-11-05` and modern stateless `2026-07-28` via `server/discover` + per-request `_meta`
   (`src-tauri/src/mcp/{protocol,stdio,http,client}.rs`); on Windows bare commands such as `npx`
   resolve to `.exe/.cmd/.bat/.com` shims before the extensionless script; `initialize` waits 60s
   and extends to 180s while stderr shows an OAuth flow, covering `mcp-remote`; remote servers
   support static secret headers stored in `secrets.json` and OAuth 2.1 (`src-tauri/src/mcp/auth.rs`:
   PRM/AS discovery, DCR/pre-registered client, PKCE S256, loopback, RFC 8707 `resource`, RFC 9207
   `iss`, refresh, 401 retry); available in Chat, Code and Agents — including agent threads without
   a workspace — configured in Settings → MCP and persisted in `<app-data>/mcp.json`; explicit
   approval outside Autonomous with the standard persisted scopes, and Chat always asks unless a
   persisted rule allows it; unavailable in subagents). The runtime status never returns `env`
   values, header values or OAuth tokens to the renderer, exposes the negotiated
   `protocolVersion`/`protocolEra`/`authState` when connected, and `tools/call` only accepts
   discovered tools of enabled servers. Full contract: `docs/MCP.md`.
   `mcp_manage` (`list`/`configure`/`test`/`remove`) lets the agent manage those servers in
   Chat, Code and Agents: it can research the official command/args/env keys or remote URL/header
   names with `web_search`/`fetch_url` and propose a configuration, but `configure` never accepts
   secret values and only opens a pending `McpSetupCard` (`mcp_setup_requested`, answered by
   `respond_mcp_setup`). The user types env/header values in masked fields; the backend saves and
   tests with `McpManager::save_server` and returns a redacted status/tools/error result. If the
   remote server needs OAuth, `respond_mcp_setup` keeps the request pending with
   `action: "auth_required"`, the card runs `mcp_oauth_start`/`mcp_oauth_wait` and resubmits.
   Pending
   requests live in `McpManager`, appear in `CodeSessionState.mcpSetups`, and block goal
   continuation; when a request expires or is resolved elsewhere, the renderer drops the stale
   card with a clear notice instead of leaving a form that can never be saved. `remove` always
   requires an explicit confirmation card. `mcp_manage` is
   excluded from subagents and can be restricted by the agent's `tools` allowlist.
   The model does **not** receive commit/push.
4. **Policy and approval** (`policy/`): `read_only`/`review`/`edit`/`autonomous` modes + Plan overlay
   + persisted rules. New sessions start in the configured default mode (Autonomous from the factory).
   In Autonomous no command/edit/secret/computer/MCP confirmation is requested (explicit
   denial rules and Plan mode still apply; `mcp_manage` configure still needs the user setup
   card and remove still needs an explicit confirmation card); in the other modes every mutation goes
   through `policy::decide` → `ApprovalRegistry` (`approval_requested` event, timeline card,
   `respond_approval`) or denial with a stable code. Timeout/cancellation resolve as fail-closed;
   plan review is the exception and waits for the decision without a deadline.
5. **Confinement and journal** (`workspace/`): every path resolves against the workspace root
   (`safe_path`: `..`, symlink/junction, UNC, device paths); read before write by hash
   (`FS_NOT_OBSERVED`/`FS_STALE_VERSION`); atomic write with EOL/BOM preserved; per-turn journal
   in the object store (`checkpoints/objects/<sha256>`) → diff, "Revert file" and
   "Revert turn". Process execution with `CREATE_NO_WINDOW`, sanitized env, timeout,
   tree kill (`taskkill /T`) and output streaming.
6. **Git**: the user's CLI (`git status --porcelain=v2 -z`, `diff`, `log`, `stage`,
   `unstage`, `commit`, `for-each-ref` on `refs/heads`+`refs/remotes` for branches,
   `switch`/`switch --create` to switch and create), without libgit2. A remote branch
   (`origin/feat`) is accepted by switch and becomes the local tracking branch. Mutating
   operations are user actions in the panel, never model tools.
7. **Jobs**: `run_command` can run in the background (`JobRegistry` with a 256 KB ring buffer,
   limit 8 per session, output cursor, `JobUpdated`); a foreground command that exceeds the timeout is
   promoted to a job instead of being killed.
8. **Context**: meter (`context_stats`), pruning of old results and summary compaction
   (`harness/code/compaction.rs`, 8-section template, persisted in `session_summaries` and
   applied on subsequent turns).
9. **PTY terminal**: src-tauri/src/terminal/** (portable-pty/ConPTY) with open_terminal/write_terminal/
   resize_terminal/close_terminal/list_terminals and Channel<TerminalEvent>; the panel opens in xterm.js at the workspace cwd
   (user terminal; the agent uses run_command/jobs). `open_terminal` accepts the conversation **or** the workspace:
   the workspace alone opens the shell without creating a session (sidebar "Open terminal" menu).
10. **Turn closure**: `file_journal` → `workspace_changes`, `context_stats`, `turn/ended` in
    `code_events` and cancellation of the session's pending approvals. The Code transcript
    ends each turn with the summary card of changed files (data from the persisted
    `file_change` presentations; `docs/DESIGN.md` §6.3, `WORKBENCH.md` §5.1).
11. **Goal (v1.11)**: `harness/code/goal.rs` projects `goal/state` (last wins; `goal/deleted`
    closes) and the round history; `run_turn` accepts `turnKind=goal_round` only with an
    active goal/inactive workspace/plan/no approval, opens the round (`goal/round-started`), injects the
    volatile `## Objective` section into the runtime context and closes (`goal/round` + pause on
    error/cancel/limit/stall). The round driver belongs to the renderer (`chatStore.maybeContinueGoal`,
    after `done`, one round at a time, only with the session active in Code); the `goal` tool reports
    progress/completion/blocking. **Activation (v1.12)**: `/goal` activates a chip in the composer (the
    user message is not changed); the human turn carries `goalRequest=true` and the runtime context
    instructs the agent to create the goal (`goal` action `create` with objective/title/limit/
    `auto_continue=true`); the goal button in the composer is icon-only and **toggles** the `/goal` chip
    with the same pattern as the Plan toggle (accent + `aria-pressed` when armed; clicking the
    chip removes the intent); with a persistent goal, it opens the control popover.
    Full plan: `docs/goals/code-goals/PLAN.md`.
12. **Model/provider switch in the session**: `set_conversation_model` persists the conversation pair
    between turns for Code sessions and Agents layout conversations; it refuses an active turn and an
    already-started native Chat conversation. The UI unlocks the selector in Code and in started Agents
    conversations, keeps the lock during streaming and marks the switch in the transcript with the "Model
    changed to …" divider. In Agents the route is local to the conversation; new threads use the persona's
    default model. Old responses keep the model that produced them (neutral history) and the cache
    epoch records "Model or provider changed". Contract/evidence:
    `docs/goals/code-model-switch/`.

Full contracts (tools/events/commands/UI): `docs/goals/code-harness/TOOLS.md`,
`HARNESS.md` and `WORKBENCH.md`.

### 8.3.1 Agents layout (v1.14)

Full contract: **`docs/AGENTS.md`**. Summary:

- **Persona**: `agents` + `conversations.agent_id`; the backend is the authority for the
  prompt, model and capabilities. `prompt_version` + `agent.id` enter the
  snapshot key.
- **Memory**: `agent_memories` + `memory` tool; the block enters as
  `surface_item kind="memory"` in the volatile tail (never in the system prompt). Only the
  most recent memory item is rendered.
- **Capabilities**: tool/skill/MCP allowlists are applied in the catalog,
  execution and content; `Some([])` denies everything.
- **Workspace**: agent threads use the Code runtime with an explicit trusted folder
  or an isolated internal folder per conversation. Without an explicit folder,
  `run_command`, `run_checks` and `task` are not released; MCP follows the agent's
  `mcpServers` allowlist and stays subject to the normal approval policy; artifact tools and
  `run_code` follow the Chat gates. The choice can be changed
  in Agents between turns. `executionEnvironment` switches `run_command`/jobs
  between the local machine and Docker (workspace at `/workspace`, network off by default).
- **Concurrency**: `chatStore.streamsByConversation` keeps one stream per
  conversation; `streaming` is the visible slice of `activeId`. Several agent threads
  run at the same time, with error/notification per thread.
- **Queue**: FIFO per conversation in `messageQueueStore` (persisted and sanitized),
  used by Chat, Code and Agents; **Send now** cancels the current turn and starts
  the item as soon as the backend releases the conversation, and the queue drains before the automatic
  Goal round. The backend accepts one turn per conversation (`register_if_idle`).
- **Routines**: `agent_routines` + Rust scheduler in parallel (while the app
  is open); each run is a normal turn in the agent's main conversation,
  passing through the persistent `agent_routine_queue`, under the governor and with
  lease/sweep.
- **Channels**: `agent_channels` + members + messages; only the mentioned members
  (or all, when there is no mention) reply in private threads; the history enters as
  volatile `surface_item` and a `zylara:agent-channel-updated` event updates the
  view.
- **Delegation**: `agent_tasks`/`agent_task_events` with owner, lease, budget,
  deadline, `origin_conversation_id` and state machine; tools
  `delegate_task`/`handoff_task`/`task_wait`/`task_cancel`/`finish_task`;
  immediate handoff and result delivered as a `system` message at the origin;
  Rust runner every 5 s in parallel under the governor (`docs/TASKS.md`).
- **Computer use**: screenshot/click/keyboard/windows/UI tree local on Windows and
  graphical Docker (Xvfb + noVNC); input with approval outside Autonomous
  (`RiskClass::Computer`), contract in `docs/COMPUTER.md`.
- **Docker**: `run_command`/jobs with hardening (non-root, cap-drop, read-only,
  limits, single workspace, network off), image validation and cleanup
  (`docs/DOCKER.md`).
- **Fallback model**: `fallback_provider_id`/`fallback_model_id`; if the main
  route does not resolve or has no credential, the turn uses the fallback before
  persisting messages.
- **Usage/cost**: `usage_log` aggregated by `conversations.agent_id`
  (`get_agent_usage`/`list_agent_usage`), displayed in Team/home.
- **Portability/editing**: local templates, AI builder (`suggest_agent`),
  AI review with diff (`revise_agent`), duplicate and export/import of the versioned
  `zylara-agent` document.

### 8.4 Prompt cache (v1.10)

The harness measures the cache per **wire request** (not per turn) and exposes it in real
time in the context meter (Code: ring + `cache NN%` badge; Chat: cache-first
chip in the composer). The truth is the `usage` reported by the provider:
`hit = cache_read / (cache_read + cache_write + uncached)`; without a report, `—`.

- **Prefix digest** (`providers/cache.rs`): canonical segments of the final body
  (system/tools/messages), chained SHA-256; cache metadata
  (`cache_control`, `prompt_cache_key`, TTL) stay **outside** the hash. The digest is
  emitted before the SSE (`ProviderEvent::CacheDigest`).
- **Tracker** (`harness/cache`): compares the digest with the epoch's last request,
  computes `P`/`Δ`/`ceiling`, hit%, break (system/tools/history/compaction/
  model/protocol), state (`cold`/`warming`/`stable`/`degraded`/`unsupported`/
  `provider_policy`) and eligibility (`cold`, `not_reported`, `write_only`,
  `below_min`, `unknown_min`). It is persisted in `cache_state`/`cache_samples` and
  restored on the next turn and after restart; `usage_log` gains the cache
  columns.
- **Event** `cache_stats` (one sample per request, in both profiles and in the forced
  final one); `get_cache_stats` restores the aggregate when opening the conversation.
- **Mechanisms per protocol**: Anthropic `cache_control` (breakpoints in
  tools/system/tail, TTL 1h), OpenAI `prompt_cache_key`/retention/TTL, OpenCode
  gateways with `x-opencode-session` and `usage.opencode.tokens`, Google implicit
  (`cachedContentTokenCount`), DeepSeek hit/miss. Capabilities come from the catalog
  (`provider.cache`/`model.cache`) and are refined by the probe
  (`scripts/probe-cache.mjs`, F4.0).
- **Prefix stability**: `prompt_snapshots` freezes the system prompt and tools
  per session; volatile content (git/tree/plan/mode/date) goes in `surface_items` at the
  tail, never in the system prompt (the system precedes history in all 4 protocols).
- **Panel**: `ContextMeter` (Code) and `CacheHitChip` (Chat) show the last
  request's hit, weighted session, ceiling `P/(P+Δ)`, state, last break, TTL, estimated
  savings and "copy raw usage". The `ContextMeter` also shows the
  session cost in USD (messages + subagents, official catalog prices per model)
  with input, output and cache in the popover. The cost follows **every request** — the
  `usage` event carries the turn's accumulated total (steps + subagents already
  completed), at the same cadence as `cache_stats`/`context_stats`, instead of only at
  closure — and the derived value is re-read at most every 10 s while the turn runs
  (`CodeContextMeterChip`). `Settings.cache` controls the indicator, the Anthropic TTL
  and the OpenAI retention. `Settings.compactContextManager` (General →
  Behavior) reduces the popover to the essentials: the composition becomes one line, the
  output limit disappears and the cache keeps only read/written/new + state + the shortcut
  to the full diagnostics; the session cost block never changes.

Plan/evidence: `docs/goals/prompt-cache/{PLAN,GOAL,EVIDENCE}.md`; research per
provider/OpenCode/DSH: `docs/research/prompt-caching.md`.

### 8.1 Chat Markdown

The full contract (supported syntax, decisions and test matrix) is in
**`docs/MARKDOWN.md`**; the renderer lives in `src/components/chat/Markdown.tsx`.

- **Pipeline**: `remark-gfm` (tables with alignment, task lists, footnotes,
  autolinks, strikethrough), `remark-math` + `rehype-katex` (inline `$…$` and
  display `$$…$$`), `rehype-raw` for raw HTML and then the custom
  `rehypeSafeHtml` sanitizer (allowlist of tags/attrs/URLs, runs **before**
  KaTeX so as not to discard its output). Before parsing, `protectEscapedDollars`
  protects `\$` (the math micromark does not treat `\$` as an escape and would close the span
  too early); `remarkRestoreMathDollars` restores `\$` to the math content and
  `$` to prose/code after parsing.
- **Components**: fenced code with a language header + copy button
  (Prism); special fences `ui`, `mermaid`, `chart`, `html`, `svg`; external
  links and `mailto:` via plugin-opener; internal anchors (footnotes);
  images with fallback; GitHub alerts (`> [!NOTE]` etc.); tables with a
  scrollable wrapper.
- **Security**: Markdown never uses `innerHTML`; raw HTML goes through an
  allowlist (no `script`/`style`/`iframe`/`on*`/inline `style`) and the accepted
  URLs are only `http(s)`, `mailto:` and `#âncora`. The prompt (`# Markdown formatting` section
  in `harness/prompt.rs`) guides the model to prefer plain Markdown and never emit
  dangerous HTML.
- **Model thinking**: the visible reasoning (`ChatMessage.reasoning` and
  `trace[].reasoning`) uses the **same** renderer through the
  `variant="thinking"` variant (`.zylara-prose--thinking` modifier: 13px,
  `foreground-muted`, compact rhythm), with the **same** sanitization/allowlist. The
  timeline (`src/lib/agentTrace.ts` → `AgentSteps`) returns the **raw Markdown
  per step** (without splitting by blank line or removing list markers) and
  preserves the differences between layouts (Chat: grouped tool summaries and a
  "Thought for Xs" header; Code: one line per harness call and a "Worked for
  Xs" header; Agents: no work block by default — progress_update calls render as plain-text feedback;
  only a three-dot working pill with the current tool activity is shown while the agent works,
  with the detailed "Worked for Xs" timeline restored by
  `agentStepViewerEnabled` in Settings → General, independent from the
  Chat-only `detailedAgentStepsEnabled`). Each reasoning step is a
  collapsible `Thought` line, closed by default like the tools. Contract in
  `docs/MARKDOWN.md` §10.
- **Tests**: `src/components/chat/Markdown.test.tsx` (functional matrix, including
  the `thinking` variant), `Markdown.security.test.tsx` (XSS/attribute/URL vectors
  in both variants), `src/lib/__tests__/agentTrace.test.ts` (raw Markdown per
  step) and `src/components/code/CodeTranscriptThinking.test.tsx` (Code layout
  transcript).
## 9. Generative UI

The agent emits fenced blocks with the `ui` language containing **a declarative JSON object**. The interface normalizes the JSON and draws only whitelisted components — **never** `eval`, HTML or arbitrary JavaScript.

The same contract applies in **Chat and Code**: the Code transcript uses the same
renderer and the `code` profile receives the generated section of the contract + specific notes
(do not duplicate the file/diff closure, blocking decisions via `ask_user`,
no `ui` inside the plan).

````
```ui
{ "version": 2, "components": [
  { "type": "card", "props": { "title": "Resumo" }, "children": [
    { "type": "stat", "props": { "label": "Receita", "value": "R$ 12.400" } },
    { "type": "actions", "props": { "items": [
      { "label": "Comparar trimestres", "prompt": "Compare este trimestre com o anterior.", "tone": "primary" }
    ]}}
  ]}
]}
```
````

### Single contract

The source of truth is **`data/genui-contract.json`** (v2): types, props, hard
limits, icons, action semantics and the **design rules** the agent must
follow. It is consumed by all three sides, with no duplicated lists:

| Consumer | Usage |
| --- | --- |
| `src-tauri/src/tools/genui` | normalizer + validator + lint + `validate_ui` tool |
| `src-tauri/src/harness/prompt.rs` | generates the Chat system prompt section (catalog, rules, limits, example) |
| `src-tauri/src/harness/code/prompt.rs` | Code notes + the same generated section in the `code` profile system prompt |
| `src/lib/genui` + `src/components/genui` | final defensive normalization/validation and renderer |

### Pipeline

1. **Normalization** (deterministic, identical on both sides): safe coercions
   (`number`→`text`, numeric string→`number`, case-insensitive enum), legacy
   shapes (`labels`+`values`→`data`, object `keyvalue`→`items`), truncation
   of texts/arrays at the hard limits, clamp of `progress`/`grid.columns`.
2. **Structural validation** against the contract: whitelist of 26 components
   (`card`, `stack`, `grid`, `tabs`, `reveal`, `section`, `divider`, `table`,
   `chart`, `stat`, `progress`, `timeline`, `steps`, `checklist`, `keyvalue`,
   `list`, `code`, `quote`, `text`, `callout`, `badge`, `image`, `source`,
   `link`, `actions`, `choices`), required props/types/enums/URLs,
   `children` only in containers, depth 8 and 120 nodes. Error → the block
   degrades to code with the exact diagnostic.
   `callout` is **deprecated** for new responses (`ui.callout-style`
   rule): notes/caveats go in Markdown; the component keeps
   rendering old messages.
3. **Design lint**: 30 contract rules (hierarchy, density, pt-BR copy,
   accessibility, interaction) become warnings with `code`/`path`/`hint`.
   Warnings do not block: the normalized tree is rendered. The maximum number of blocks
   per message is prompt guidance (`blocks.maxPerMessage`), not a per-block
   lint rule.

### Self-validation during execution

The **`validate_ui(block)`** tool (always available in both profiles; in Code,
except in the read-only subagent; does not count toward the data tool budget)
receives the candidate JSON and returns
`{ ok, summary, errors, warnings, normalized }`. The system prompt instructs the
agent to validate the block and emit only after `ok: true` (guidance of up to 2
validations per response; there is no counter imposed by the harness), fixing
`errors` and design `warnings`. The `normalized` field is the canonical JSON for
the final emission.

### Interaction

`actions` are declarative and safe: `prompt` **fills the composer** (`zylara:suggest`
event) — never sends on its own — and `copy` copies text. `choices` is a
selection form **with local state** (radio/checkbox/segmented, synchronized counter
and progress); the submit button fills the composer with
`submitPrefix + selection`, keeping the golden rule: the interface never triggers a
turn on its own. `tabs` and `reveal` use the design system's Radix/`<details>`; there are no
free-text inputs inside the interface (the composer is the only text field).

### Guarantees

`data/genui-fixtures.json` is the parity corpus run by
`cargo test` **and** `pnpm test`: for all valid cases the entire normalized
tree and the error/warning codes are identical on both sides (error cases
compare the codes and the absence of a spec). The renderer validates again (defense in
depth), the `docs/GENUI.md` examples are validated by test and the
Chat and Code prompts are generated from the contract — no
UI documentation can diverge from the validator.

Extra fenced blocks with special rendering: `mermaid` (diagrams), `chart`
(data JSON → SVG), `html`/`svg` (sandbox iframe preview), `ui`.

> Full UI/UX rules, props catalog and agent checklist:
> **`docs/GENUI.md`**.

## 10. Attachments

`documents::extract` converts:

| Type | Strategy |
| --- | --- |
| PDF | `pdf-extract` (text per page) |
| DOCX | ZIP + `quick-xml` (`word/document.xml` → paragraphs, headings, tables) |
| PPTX | ZIP + XML (`ppt/slides/*.xml`, notes) |
| XLSX/ODS/CSV | `calamine` (cells per sheet) / CSV parser |
| Text/code/JSON/HTML | encoding detection (`chardetng` + `encoding_rs`) |
| Images | metadata + base64 (sent natively if the model has vision) |

Limit of 400k characters per document, truncation signaled. Attachments are copied to `attachments/` and referenced by id in the payload.

## 11. Artifacts

`create_file` writes the file to `artifacts/<id>/<nome>`, persists metadata and
emits `artifact_created`. The UI shows compact cards in the chat (grid of up to two
columns; above 4 artifacts per message the **+ View all (N)** button appears,
which opens the side panel at the list) and a side panel (Canvas-like) with two
modes: **list** of generated artifacts (compact cards, counter) and **preview**
by type, with navigation and "Save as…" (native dialog) and "Open" actions. The
writer is shared with `run_code` (`tools::artifacts`), which accepts **bytes**
— allowing binary artifacts (PDF/DOCX/XLSX/PPTX/images).

The agent queries the **user's artifact library (all conversations)**
with the `list_artifacts` tools (list/search by name, conversation title and
textual content, with snippets and the origin conversation) and `read_artifact` (brings
content into context; extracts text from PDF/DOCX/XLSX/PPTX, shows
metadata/structure of image, ZIP, audio, video and binary, and paginates the text).
The scope is the user, not the conversation (decision §16 #15): any artifact can
be read, but the library exposes only artifacts and metadata — never messages
from other conversations — and the content enters the context as **untrusted data**
(never as an instruction).

**Detection/reconciliation**: the renderer applies `artifact_created` in canonical
order (`created_at, id` — the same as `db::list_artifacts`) and only for the
active conversation (events from a background turn do not leak into another
conversation). At the end of each turn (`done`/`cancelled`/`error`), when opening a
conversation (even with cached messages), after editing/regenerating and when deleting the
conversation, `chatStore.syncArtifacts` redoes the authoritative read
(`list_artifacts`) — a monotonic token discards out-of-order responses and
responses from a conversation the user has already left. Thus, lost events do not
leave the panel list or the chat cards outdated, and the panel returns
to the list when the active artifact no longer exists.

| Type | Creation | Preview (v1.5) |
| --- | --- | --- |
| md | `create_file` | rendered Markdown (GFM/math) + Document/Code toggle |
| txt/log | `create_file` | code/text with line numbers and wrap toggle |
| html | `create_file` | sandboxed HTML |
| csv/tsv | `create_file` | table with detected delimiter (`,`/`;`/tab/`\|`) |
| json/jsonl | `create_file` | collapsible tree + highlighted code mode |
| code (30+ languages) | `create_file` | Prism syntax highlight (extra grammars), line numbers and wrap |
| SVG | `create_file` | sanitized SVG with zoom/pan/fit |
| PDF | `run_code` + `pdf` skill | **pdf.js** (pages on canvas, zoom and navigation) |
| DOCX | `run_code` + `office-docx` skill | OOXML → HTML (`documents::preview`) in sandbox iframe |
| XLSX | `run_code` + `office-xlsx` skill | grid with tabs per sheet (`calamine`) |
| PPTX | `run_code` + `office-pptx` skill | slide cards (title + text, simplified preview) |
| PNG/JPG/WebP/GIF/AVIF/BMP/ICO | `run_code` (Pillow when installed) | native image with zoom/pan/checkerboard and dimensions |
| TIFF | `run_code` (Pillow) | converted to PNG in the backend (`image`, ≤2560 px) |
| audio/video | `run_code` | native player (mp4/webm/ogg/mp3/wav/…) up to 24 MiB inline |
| ZIP | `run_code` | entry listing (up to 400) + summary, no extraction |
| other containers | `run_code` | binary card + Save/Open |
| binaries | `run_code` | card with detected format + hexdump (4 KB) + actions |

Structured previews come from the `get_artifact_preview` command and never inject the
document's HTML without sanitization (DOCX becomes allowlisted HTML inside a `sandbox`
iframe; PDF is drawn by pdf.js; SVG is sanitized before rendering).
`get_artifact_content` only transports the necessary payload (text, PDF, web-safe
image, audio/video ≤24 MiB); Office/ZIP/binary are read by the backend in the
preview. Formats and limits: `docs/FILES.md` §9.

### 11.1 Library page (v1.8)

The **Library** page (`src/components/library`, view `activeView: 'library'`)
gives the user a single view of **all the user's artifacts** — created
by the agent in any conversation **and** uploaded by them — with search (name, type
and origin conversation title), filters by category
(All/Favorites/Images/Documents/Code/Media/Other), sorting, grid/list
and preview by type (reusing `ArtifactPreview`). The page takes the place of the
chat column (same pattern as SkillsView) and is opened by the **Library** item
in the sidebar, above **Skills**.

- **Upload**: "Upload files…" (native multiple picker; drag & drop with the
  page open) imports the files to `artifacts/<id>/` with
  `conversation_id = NULL` and metadata in SQLite. Limits and name sanitization
  are the same as the shared writer (`tools::artifacts`); uploaded files
  are **user data** like any artifact.
- **Management**: favorite/unfavorite, rename (file + metadata), "Save
  as…", "Open" and delete with confirmation; image thumbnails are generated
  in the backend (`get_artifact_thumbnail`, PNG ≤512 px) and fall back to the type icon
  when unavailable.
- **Agent**: uploaded files enter `db::list_all_artifacts` and,
  therefore, `list_artifacts`/`read_artifact` with null `conversationId` and
  `conversationTitle`; the prompt documents the origin "Library (uploaded
  by the user)". No new tool is needed.
- **Contract**: `docs/FILES.md` §14 (v1.8) and
  `docs/goals/library-page/PLAN.md` (plan/evidence).

## 12. IPC

Commands (all camelCase in JS):

```
app_info, get_settings, save_settings, set_provider_key, validate_provider,
open_data_dir, reset_app_data, get_catalog, refresh_catalog, list_remote_models,
refresh_provider_models, openai_login_start, openai_login_wait,
openai_login_cancel, openai_sign_out, openai_auth_status,
list_conversations, create_conversation (mode: chat|code), get_conversation,
get_cache_stats,  -- conversation cache aggregate/samples (real-time meter)
rename_conversation, delete_conversation, set_conversation_pinned,
set_conversation_code_linked (Chat session → Code),
set_conversation_model (Code: changes the session's provider/model pair between turns),
search_conversations, truncate_conversation, export_conversation, import_attachments, get_attachment,
delete_attachment, list_artifacts, list_library_artifacts, import_library_files,
rename_artifact, set_artifact_favorite, get_artifact_thumbnail,
get_artifact_content, get_artifact_preview,
save_artifact, open_artifact, delete_artifact, get_code_environment,
open_skills_dir, get_skills, set_skill_enabled, delete_skill, get_skill_content,
-- updates (v1.12)
update_status, check_for_update (force), get_update_notes (version),
download_update (version, Channel<UpdateEvent>), cancel_update_download,
install_update (version), reveal_update (version),
set_update_preferences (autoCheck), skip_update_version (version?),
mark_update_notified (version), acknowledge_update_result,
run_turn, cancel_turn,
-- code harness (v1.9): workspace
pick_workspace_folder, add_workspace, list_workspaces, get_workspace_context,
rename_workspace, remove_workspace, set_workspace_trusted,
set_conversation_workspace, open_workspace_in_explorer, list_workspace_files,
search_workspace_files, read_workspace_file,
-- code session
get_code_session_state, set_permission_mode, set_plan_mode, respond_approval,
list_approval_rules, save_approval_rule, delete_approval_rule,
get_workspace_changes, get_file_diff, revert_file, revert_turn, compact_session,
-- goal (v1.11, docs/goals/code-goals/PLAN.md §9)
create_goal (input {objective,title?,maxRounds?,autoContinue?}),
update_goal (action edit|arm|disarm|pause|resume|complete|reopen|block|delete,
             input?, expectedRevision? — CAS),
list_goal_rounds (limit? 1..=200), goal_can_continue (auto? — preflight),
list_jobs, get_job_output, kill_job,
-- git (panel)
git_status, git_diff, git_stage, git_unstage, git_discard, git_discard_all, git_commit,
git_branches, git_create_branch, git_switch_branch, git_log, suggest_commit_message,
-- terminal PTY
open_terminal, write_terminal, resize_terminal, kill_terminal, close_terminal, list_terminals
```

ChatGPT login is **two-phase**: `openai_login_start` returns
`{ attemptId, authUrl, expiresAt, browserOpened, browserError }` and tries to open the
browser; `browserOpened: false` (with a redacted `browserError`, without the URL)
means the system opener failed and the UI offers **Copy link**.
`openai_login_wait` (`async`, up to 10 min) resolves when the callback arrives;
`openai_login_cancel` terminates. `refresh_provider_models` returns the merged
`CatalogView` (catalog + account models).

## 13. Security

- API keys stay only in the backend; the renderer receives only `hasKey`, `masked`, `source`.
- **OAuth ChatGPT**: access/refresh/id tokens also stay only in the backend
  (`secrets.json` v2, 0600, atomic write under a single writer, with an RMW
  lock; a corrupted file is never overwritten — the UI shows `secretsError`). The
  renderer receives only `ProviderAuthStatus` (email, masked ids, scopes,
  expiration). `state`+PKCE+`nonce` protect the loopback; the ID token is verified
  via JWKS; refresh is single-flight and rotating; sign-out revokes the refresh token and
  keeps only the account/`client_id` mapping. Tokens never go to a URL, log,
  localStorage or messages; `id_token_hint` only appears in the authorize URL
  (redacted in diagnostics).
- **Code harness**: path confinement to the workspace (`safe_path`), read before
  write with CAS by hash, interactive approval for mutations/commands/secrets, classification
  of destructive commands (they ask for approval outside Autonomous mode), sanitized env
  (`*API_KEY*`/`*TOKEN*`/`*SECRET*` removed), timeout and tree kill, audit in
  `code_events`, reversible journal and commit only by the user. **It is not an OS sandbox**: on
  Windows we do not promise process/file isolation outside the workspace — the barrier is
  policy + confinement + approval (HARNESS.md §4/§13).
- **CSP**: `tauri.conf.json` defines `csp` (production) and `devCsp`. In addition to the
  restricted `default-src`, `style-src-elem` and `style-src-attr` are declared **explicitly** with
  `'unsafe-inline'`: Tauri injects `sha256` hashes of the inline `<style>`/`<script>` tags from
  `index.html` into `style-src`, and by the CSP spec the presence of any hash/nonce cancels
  `'unsafe-inline'` **in that directive** — which would block every `<style>` created at runtime
  (xterm injects the renderer DOM theme/font CSS, sonner injected its own) and every
  `style="…"` in parsed HTML (KaTeX/Mermaid). The dedicated directives do not receive hashes, so
  they keep the intended behavior of allowing inline styles without loosening `script-src`.
  No remote content in the webview: files are rendered as sanitized text and
  HTML/SVG always in a sandbox iframe. CSP validation is manual in the packaged app.
- HTML/SVG from artifacts and `html` blocks run in an iframe `sandbox="allow-scripts"` without IPC access (no `allow-same-origin`).
- External links open in the default browser via plugin-opener, never in the webview.
- Markdown with raw HTML goes through an allowlist sanitizer (`rehypeSafeHtml`): no `script`/`style`/`iframe`/events/inline `style`, classes and `data-*` outside the allowlist, and URLs restricted to `http(s)`, `mailto:` and internal anchors. React never injects markdown via `innerHTML`.
- All tool output is treated as data; the system prompt instructs the model to ignore instructions coming from web pages.
- **Code execution** (`run_code`) is opt-in (default off), runs with the
  user's interpreter and permissions (it is not an OS sandbox), in a dedicated
  workspace, with timeout, cancellation, output/file ceiling and an environment without
  secrets. Risks and mitigations: `docs/FILES.md` §8.
- **Updates**: the feed and artifacts are only accepted under the official repository's
  release prefix (`https://github.com/Hyska-Software/ZylaraAi/releases/`;
  HTTP only on `127.0.0.1` for debug fixtures), file names are
  validated against path traversal, the download is limited to 1.5 GB and the
  `release.json` SHA-256 is checked during the stream and **again before
  executing**. No binary outside `<app-data>/updates/<versão>/` and
  `<app-data>/managed-update/helper/` is executed; the helper is only started by
  **Install and restart** and revalidates the job and the hash before applying.
  Installation never happens without an explicit user action.
- Skill scripts and agent code never receive the app's API keys.

## 14. Build

```bash
pnpm install
pnpm typecheck          # TypeScript
pnpm build              # Vite (renderer)
pnpm installer          # build + installer for the current platform
pnpm app:dev            # dev with HMR
```

The installer is generated by `scripts/build-installer.mjs` (single version, recent
build, tests, checksums and manifest). On Windows the binary itself runs in
setup mode with a React UI; installation copies the binary twice
(`Zylara.exe` + `Uninstall Zylara.exe`) and the uninstaller reuses the same UI in
uninstall mode, with data preserved by default. macOS uses DMG and Linux uses
`.deb`/`.rpm`/`.AppImage`. Full contract: `docs/INSTALLER.md`.
The GitHub Actions release workflow extracts the matching version section from
`CHANGELOG.md` using `scripts/extract-release-notes.mjs`; missing, duplicate or
empty entries stop the prepare job before platform builds start.

**In-app updates** (`src-tauri/src/update/**`): the check reads the
latest stable release's `release.json` via
`/releases/latest/download/release.json` (no rate limit; fallback to the GitHub
API), compares SemVer and stores the result in `<app-data>/updates.json`. The
renderer schedules the check on open and every 60 min (`useUpdateCheck`), shows the
chip in the layout's chrome row and the popover with notes/progress. The download goes to
`<app-data>/updates/<versão>/`, with SHA-256 checked during the stream and again
before installing. On Windows the installation opens the existing Zylara wizard and
then closes the app; there is no silent execution. On Linux x64 and macOS arm64, an installation made by the
release's managed script writes `<app-data>/managed-install.json`; when the
marker, the destination and the running path match, the `ready` state offers
**Install and restart**. The backend revalidates the download, writes the job to
`<app-data>/managed-update/job.json`, starts the helper and closes the app. The helper
waits for the process to exit, replaces the payload (staging/backup) and writes
`result.json`, which the next open shows and confirms. Manual installations and
Windows keep the previous flow. Contract and per-platform matrix:
`docs/INSTALLER.md` §9.

**Local voice dictation** (`src-tauri/src/audio/**`, `docs/AUDIO.md`): the
composer microphone captures the default input device natively with `cpal`
(converted to mono f32 and resampled to 16 kHz with `rubato`). Speech is gated
by Silero VAD and transcribed locally with `whisper-rs` (whisper.cpp) using
multilingual q5_1 models downloaded once from Hugging Face and verified by
SHA-256. Streaming uses LocalAgreement-2 with script-aware tokenization (words
for spaced scripts, graphemes for CJK/Thai etc.). Two Tauri `Channel`s carry
session events (`status`/`transcript`/`done`/`error`) and model download
progress; `AudioRuntime` enforces one session and one download at a time and is
shut down on tray hide/exit/reset. The renderer places the mic button between
`ModelPill` and the send/stop controls; partials replace only the text at the
insertion caret and never overwrite the user's draft. Settings → Voice exposes
`auto` + the 20 most-spoken languages and model management. No audio is
persisted or uploaded; only the model download touches the network.

## 15. Verification (TDD)

Verification is done by automated tests — unit and integration — and by build:

1. **Renderer**: `pnpm test` (Vitest + jsdom) covers utilities, catalog/reasoning, the **generative UI core** (contract, normalization, lint, Rust↔TS parity fixtures, interactive actions, documentation examples, rendering of the `ui` block in the Code transcript and the `Validated the interface` line), SVG sanitization, CSV parser, the `chatStore` streaming reducer (events → messages → finalization, error, regeneration, cancellation, live trace), the thinking-space timeline (trace → steps, fallback of legacy messages, tool groups and the `AgentSteps` component, including the option for reasoning collapsed by default), the **Markdown renderer** (CommonMark/GFM matrix, math, footnotes, alerts, sanitized HTML and security vectors), the **artifact previews** (PDF via mocked pdf.js, DOCX/XLSX/PPTX via JSON/HTML, image and binary fallback; and, in v1.5, image with zoom/transparency/converted TIFF, audio/video, ZIP, hexdump, rendered Markdown, JSON tree, CSV/TSV with detected delimiter and code with syntax highlight via extended Prism — `src/lib/highlight`), the **artifact UI** (compact cards, list and panel list↔preview modes, chat "+" button), the **Library page** (grid/list, search, filters, sorting, upload, favorites, rename/delete and preview) and the **artifact detection/reconciliation in the store** (events filtered by the active conversation, authoritative sync at the end of the turn/on reopen, canonical order and protection against out-of-order responses) and the **sources/citations** (up to 8 chips, conversation sources side panel, dedupe by URL and opening in the browser).
2. **Backend**: `cd src-tauri && cargo test --lib` covers the SSE parser, reasoning mapping per protocol, **the generative UI pipeline/validator/lint in parity with the same renderer fixtures**, the `validate_ui` tool (Chat and Code), the prompts generated from the contract (Chat and Code), the Code turn that validates and emits a `ui` block, search parsers, text extraction from PDF/DOCX/XLSX/PPTX/image (real fixtures in `src/documents/testdata`), **DOCX→HTML/XLSX/PPTX previews**, **v1.5 previews for image (real TIFF→PNG), ZIP (fixtures and truncation) and binary (4096-byte hexdump)**, SQLite (conversations/messages/attachments/artifacts/usage/`trace` + old database migration, including the `audio`/`video`/`archive` kinds and, in v1.8, the `artifacts` migration with null `conversation_id` and `favorite`), settings/secrets, export, **code execution (interpreter, timeout, cancellation, artifact collection, no interpreter)**, **embedded/user skills (frontmatter, precedence, scripts→preview)** and the **harness loop** with an injected fake provider (`ProviderStreamer`): discarding of intermediate narration, tool execution in the last step, forced final response, provider error, cancellation and the per-step trace — including the tools
   `list_artifacts`/`read_artifact` (search/read with real fixtures, global
   library across conversations — artifacts from other conversations are listed/read with
   `conversationTitle`/`currentConversation` — and the loop test proving that the
   text of an artifact from another conversation reaches the model). In v1.11 it also covers the **Goal
   system**: fold/transitions/rounds/interruption/stall/blocking of `harness/code/goal.rs`, validation and
   closure of `goal_round` in the harness (refusals before the provider, origin, `goal_updated`, stable
   prompt), the `goal` tool (limits, presentation, absence in the subagent), the IPC commands
   (CAS/idempotency/preflight/degradation of an orphan round) and the `messages.origin` migration.
3. **Integration with the real gateway** (`#[ignore]` tests, run on demand): streaming in the 4 protocols, tool call + `provider_state` replay, protocol fallback, 401 mapping, cancellation and the canonical case **DeepSeek V4.1 Flash with maximum effort**.
4. **Build**: `pnpm typecheck`, `pnpm build` and `pnpm tauri build --no-bundle` (artifact at `src-tauri/target/release/zylara.exe`).
5. **Manual (release)**: open the app and visually validate the main flows.

## 16. Recorded decisions

| # | Decision | Discarded alternative | Reason |
| --- | --- | --- | --- |
| 1 | Harness in Rust | Loop in the renderer | robust streaming, cancellation, atomic persistence, no JS round-trips |
| 2 | SQLite | JSON files per conversation | queries, integrity, search |
| 3 | Catalog generated at build time (committed offline fallback) | manual hardcode | 120+ models, volatile data |
| 4 | Declarative generative UI | dynamic React via eval | security and determinism |
| 5 | Neutral protocol + adapters | single SDK (ai-sdk) | control of SSE, headers and reasoning per protocol |
| 6 | Zustand | Redux/Context | lightness and granular updates during streaming |
| 7 | **Opt-in** code execution with workspace + timeout | free execution by default / OS sandbox | prompt injection risk; a complete sandbox does not fit the local-first v1 scope |
| 8 | Skills in Markdown files + scripts | native tool per Office format | user-extensible, no mandatory pip and with versionable instructions |
| 9 | PDF preview with pdf.js | native WebView2 viewer / conversion via LibreOffice | same behavior on Windows/macOS/Linux and testable; no external dependency |
| 10 | Image preview in the backend (TIFF→PNG with `image`) and ZIP listed without extraction | conversion in the renderer (WASM) / open in an external app | WebView does not open TIFF; listing entries is safe, cheap and covers `.jar/.epub` |
| 11 | Extended Prism with extra grammars loaded on demand | replace with Shiki/highlight.js | reuses the `prism-react-renderer` already used in chat and keeps a single token theme |
| 12 | OpenAI via "Sign in with ChatGPT" (plan) + API key, endpoints/profiles in the catalog | Codex CLI internal OAuth/`backend-api` | documented path for OSS apps, without internal headers/tokens; the `backend-api` backend is not authorized to third parties (see `docs/research/openai-oauth.md`) |
| 13 | Single app instance + single-flight OAuth refresh | multiple instances with concurrent rotating refresh | the refresh token is rotating; two instances could invalidate each other's session |
| 14 | Anthropic via the official API with API key only (Bearer) + `anthropic-version` as a static catalog header | Claude Code OAuth/subscription; `x-api-key` embedded in the transport | Anthropic has no public login/plan program for third-party apps (forbidden without approval); Bearer is the current documented format and the versioned header is configurable without code (see `docs/goals/anthropic-api-provider/PLAN.md`) |
| 15 | Artifact library with **user scope** (all conversations) | per-conversation scope (initial v1) | product request: the user needs to reuse files created in other conversations as context; exposure is limited to artifacts/metadata (messages from other conversations remain private) and reading is local/read-only |
| 16 | **Library page** in place of chat (like Skills) + user upload to the library (`conversation_id NULL` in the same `artifacts`) + favorites/rename | separate "uploaded files" page with its own table; folders/collections | the user needs a single view of their files and the agent needs the same reading path; using the existing table avoids a second source of truth, and `Option<conversation_id>` preserves provenance without inventing a synthetic conversation. Folders/content editing are left for v2 (the request does not require them) |
| 17 | **Separate sessions per layout** (`conversations.mode`) + explicitly shared link (`code_linked`) | a single conversation list filtered by "origin" in the renderer without a new column / workspace tables | the modes are distinct products: Chat must not see Code sessions and vice versa, but the user needs to be able to promote a Chat session to Code by sharing the **same** conversation; two additive columns store the intent without duplicating messages/artifacts and the migration leaves all existing history in Chat (docs/goals/chat-code-sessions/PLAN.md) |
| 18 | **Native code harness** (`code` profile of the same loop), not orchestration of external CLIs | daemon + Codex/Claude Code (Paseo model) | Zylara already owns the loop/history/providers; an own runtime avoids depending on installed CLIs and keeps the state (SQLite + `provider_state`) under control. The `agent_kind` seam leaves the door open for ACP in the future (docs/goals/code-harness/PLAN.md §3 D1) |
| 19 | **Workspace = real user folder**, git optional, 1 workspace ↔ N sessions | folder managed in app-data / worktree per task | nobody works in a mirrored repo; the journal covers diff/revert without git and worktrees are left for v2 (Windows + shared build discourage parallelism in the same repo) |
| 20 | **Permissions by modes + rules**, path confinement and interactive approval; **no promise of an OS sandbox** on Windows | AppContainer/restricted token as a v1 requirement | Windows has no cheap equivalent to Seatbelt/Landlock; the honest barrier is policy + path jail + auditing + process kill. Native sandbox (token/ACL/AppContainer) is a v2 spike (docs/research/workspace-runtime-options.md §4) |
| 21 | **Git via the user's CLI** (porcelain v2) with a future trait for a native backend | libgit2/gix as the main backend | hooks, filters, LFS, `core.autocrlf`, credential manager and worktrees behave as the user expects, without a native dependency; the panel uses the same status/diff as the terminal |
| 22 | **Hash-based file journal** (per-turn checkpoint) + commit only by the user | auto-commit on every edit (Aider) / full workspace snapshot | reversibility without polluting git history and at a cost proportional to the files touched; the commit remains a human decision in the panel (HARNESS.md §7.4/§9) |
| 23 | **Docs/evidence commitment**: every harness phase lands with tests and an updated `EVIDENCE.md` | implement without recording decisions | the repo uses TDD and per-goal evidence; the harness touches the user's money/files, so every increment needs executable proof |
| 24 | **Goal persists in `code_events`** (`goal/state` + rounds), round = normal turn with `turnKind=goal_round`, round driver in the renderer and additive `messages.origin` | own `goals` table, second agent loop, process-wide round driver (DSH) | keeps the single/append-only projection already used by plan/tasks, reuses streaming/approvals/replay/journal (no daemon or parallel transport), preserves the prefix cache (state only in the runtime context) and makes the automatic round honest in the transcript; resuming after a restart is always the user's decision (docs/goals/code-goals/PLAN.md §4) |
| 25 | **Generative UI also in the Code profile** (same contract + `validate_ui` in the catalog; specific notes in the prompt) | keep GenUI only in Chat | the renderer is already shared and the code agent produces structured evidence (checks, metrics, comparison, findings); the cost is one more tool in the catalog and one generated section in the frozen snapshot, with catalog/prompt/execution/render tests (docs/GENUI.md) |
