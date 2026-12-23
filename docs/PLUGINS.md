# Plugins

Zylara plugin platform: signed installation, sandboxed UI in an iframe,
agent tools/prompt/skills, declarative providers and the **trusted** lane that
runs in the main webview and can replace components, wrappers, the shell and
global CSS.

The single source of truth for the contract is [`data/plugin-contract.json`](../data/plugin-contract.json);
the manifest JSON Schema lives in
[`data/plugin-manifest.schema.json`](../data/plugin-manifest.schema.json).
Generated mirrors live in `src-tauri/src/plugins/contract_generated.rs` and
`packages/plugin-sdk`; `src/lib/plugins/contract.ts` projects the JSON into types
with parity guards at compile time. Run `pnpm plugin:contract` after
editing the JSON.

## 1. Plugin levels

| Level | Runtime | Can change | Code runs in |
|---|---|---|---|
| **Declarative** | manifest | buttons in slots, views, panels, commands, settings tabs, themes, i18n | nothing executes on the host |
| **Sandboxed** | `sandbox="allow-scripts"` iframe + hidden JS backend | its own UI, logic, tools | isolated `zplugin` origin |
| **Trusted** | JS in the main webview + shared React | contract override components, wrappers, shell, global CSS, stores via bridge, tools | main webview |

Untrusted code **never** runs in the main webview. Trusted is an explicit
opt-in (`pluginAllowTrusted` + the `unsafe.renderer` permission).

## 1.1 Trust invariants

Rules the host guarantees today and that a plugin cannot bypass:

- **Fail-closed consent.** Every user installation sends the list of approved
  permissions (`grantedPermissions`). Without the list, a new plugin is
  installed with zero grants (`permissions_incomplete`, disabled) and the
  renderer installation commands respond `PLUGIN_PERMISSIONS_REQUIRED`.
- **Explicit scope.** `fs.read:*`, `fs.write:*`, `ui.slot:*`, `ui.override:*`
  and `events:*` are not valid grants: only `net:*` declares a wildcard in the
  contract. Scopes are validated at installation (syntactic `host`, absolute
  path without `..` and glob only in the last segment, existing and
  non-reserved slot/component id, declared event scope).
- **Tool response identity.** `plugin_call_result` requires `pluginId` and the
  `nonce` drawn in the pending call; the backend compares both against the owner
  of the call (`PLUGIN_CALL_MISMATCH`) and a plugin cannot answer another's call;
  results with more than 4 images, a mime outside the allowlist or a payload
  above the limit are refused without destroying the pending call.
- **Host ready.** `dispatch_tool` refuses immediately
  (`PLUGIN_RUNTIME_UNAVAILABLE`) while the renderer has not called
  `plugin_runtime_ready`; it never waits the whole timeout for a missing
  listener.
- **Permission holds at render time.** Trusted contributions (override, shell,
  global CSS, pages, tabs) are revalidated on every `build()`; revoking a
  permission unmounts the surface and reloads the trusted plugin.
- **Global CSS costs `ui.css.global`.** `preset.css` is not a shortcut: without
  the critical permission the stylesheet is ignored.
- **Package integrity.** Installation writes files and DB in one transaction
  (with a `.old`/`.new` swap on disk), rollback re-verifies the signature of the
  previous version and revalidates declared permissions, provider namespace and
  tools against the recorded state, and boot compares the files' digest with the
  recorded hash (`integrity_failed` when it diverges).
- **Store.** Registry key pinning is per URL (changing `keyId` requires
  consent), `packageSha256` is mandatory and the default channel is `stable`
  (`beta` only in developer mode).

## 2. Structure of a `.zplugin` package

```
com.acme.notes-1.2.0.zplugin (ZIP)
  manifest.json
  META-INF/signature.json          # optional signature (mandatory in the store)
  ui/page.html
  ui/panel.html
  backend/index.html
  prompt.md
  skills/acme-notes/SKILL.md
  locales/en.json, pt-BR.json, es.json
```

The ZIP is validated before any extraction: no `..`, absolute path,
symlink, ADS, reserved Windows names, case-insensitive collision, ZIP bomb
(limits in `data/plugin-contract.json`) or special entries.

### Manifest

```json
{
  "schemaVersion": 2,
  "id": "com.acme.notes",
  "name": "Acme Notes",
  "version": "1.2.0",
  "description": "Notes panel",
  "homepage": "https://acme.example/notes",
  "icon": "assets/icon.svg",
  "apiVersion": 2,
  "engines": { "zylara": ">=0.12.0 <1.0.0" },
  "publisher": { "id": "acme", "name": "Acme", "keyId": "acme-2026" },
  "permissions": [
    "ui.slot:chat.composer.toolbar",
    "ui.view",
    "ui.panel",
    "ui.command",
    "ui.sidebar",
    "ui.settings",
    "ui.artifact",
    "agent.tools",
    "agent.prompt",
    "agent.skills",
    "agent.modes",
    "agent.templates",
    "providers",
    "storage",
    "net:api.example.com"
  ],
  "contributes": {
    "ui": {
      "slots": [{ "slot": "chat.composer.toolbar", "entry": "ui/toolbar.html" }],
      "views": [{
        "id": "notes",
        "title": "Notes",
        "surface": "chat",
        "location": "sidebar",
        "layouts": ["chat", "code"],
        "entry": "ui/page.html"
      }],
      "panels": [{
        "id": "notes-panel",
        "title": "Notes",
        "entry": "ui/panel.html",
        "dock": "right",
        "layouts": ["chat", "code"]
      }],
      "commands": [{
        "id": "open",
        "title": "Open notes",
        "command": "notes",
        "action": { "kind": "openView", "target": "notes" }
      }],
      "settingsTabs": [{ "id": "config", "title": "Notes", "entry": "ui/settings.html" }],
      "sidebarTabs": [{
        "id": "notes-tab",
        "title": "Notes",
        "icon": "Library",
        "sidebars": ["chat", "code"],
        "entry": "ui/notes-tab.html",
        "order": 10
      }],
      "themes": [{
        "id": "paper",
        "name": "Paper",
        "light": { "accent": "#8b5cf6" },
        "dark": { "accent": "#a78bfa" }
      }]
    },
    "tools": [{
      "name": "save_note",
      "description": "Save a note.",
      "risk": "write",
      "parameters": {
        "type": "object",
        "properties": { "title": { "type": "string" }, "body": { "type": "string" } },
        "required": ["title", "body"]
      }
    }],
    "promptSections": [{ "id": "rules", "title": "Notes", "file": "prompt.md" }],
    "skills": ["skills"],
    "locales": ["locales"],
    "artifactViewers": [{
      "id": "csv",
      "title": "CSV",
      "mimeTypes": ["text/csv"],
      "entry": "ui/csv.html",
      "priority": 50
    }],
    "providers": [{
      "id": "gateway",
      "name": "Acme Gateway",
      "baseUrl": "https://api.acme.example/v1",
      "icon": "ui/acme.svg",
      "authHeader": "authorization",
      "authPrefix": "Bearer ",
      "headers": { "x-acme-tenant": "public" },
      "models": [{ "id": "acme-chat-1", "name": "Acme Chat 1" }]
    }],
    "modes": [{
      "id": "review",
      "title": "Review",
      "icon": "ListChecks",
      "description": "Review every change before answering",
      "profiles": ["chat", "code"],
      "promptFile": "modes/review.md",
      "tools": { "add": ["web_search"], "remove": ["install_plugin"] },
      "writes": "blocked"
    }],
    "agentTemplates": [{
      "id": "reviewer",
      "name": "Reviewer",
      "role": "Code reviewer",
      "instructionsFile": "templates/reviewer.md",
      "starters": ["Review this pull request"],
      "capabilities": { "code_execution": false },
      "permissionMode": "read_only"
    }]
  },
  "runtime": {
    "ui": "sandbox",
    "backend": { "kind": "js", "entry": "backend/index.html" }
  }
}
```

`runtime` is required and `runtime.ui` must be named (`none`, `declarative`,
`sandbox` or `trusted`); `runtime.entry` may be omitted or `null` outside the
trusted lane. Trusted plugins use `"runtime": { "ui": "trusted", "entry": "main.js" }`
and `"trusted": true` (both must agree), plus `unsafe.renderer`. Every
`schemaVersion: 2` manifest uses explicit `layouts` for views; an `execute`
action requires the `commands` permission and `openExternal` requires `opener`.

## 3. Slots and components

Available slots (catalog in `data/plugin-contract.json`):
`titlebar.actions`, `chat.sidebar.header`, `chat.sidebar.footer`,
`chat.header.actions`, `chat.composer.toolbar`, `chat.welcome.actions`,
`chat.message.actions`, `code.header.actions`, `code.panel.header`,
`agent.sidebar.footer`, `right.panel.header`, `settings.plugins.header`,
`plugins.detail.actions`, `artifact.preview.toolbar`, plus
`sidebar.nav.before`/`sidebar.nav.after` in the three layouts.

`titlebar.actions` and `app.titlebar.brand` remain mounted, but the app no
longer has a dedicated title bar: `titlebar.actions` appears at the end of each
layout's chrome row (next to the update pill) and `app.titlebar.brand` is only
the **icon** in the sidebar chrome row (or in the center row, when the sidebar
is collapsed/compact). The `layout.titlebar` component has been retired and is in
`reservedComponents`.

### How to enable a reserved surface

`reservedSlots` and `reservedComponents` list the declared surfaces that this
host **does not yet** mount; `scripts/check-plugin-surfaces.mjs` fails if a
"live" id is not mounted or if a reserved id is mounted. Enabling a surface is
always the same pair of steps, in the same commit:

1. mount `<Slot name="<id>" …/>`, `<PluginSlot slot="<id>" …/>` or
   `<ComponentSlot name="<id>">…</ComponentSlot>` in the host component;
2. remove the id from `reservedSlots`/`reservedComponents` in
   `data/plugin-contract.json` and run `pnpm plugin:contract`.

`reservedPermissions` works the same way for permissions without an API
(`process.spawn`, `dialog`): the manifest is refused with
`PLUGIN_PERMISSION_RESERVED`.

Some ids stay reserved on purpose because the host still **does not have** the
corresponding surface (it is not just a missing mount): `agent.tabs` and
`right.panel.tabs` describe generic tab strips that do not exist today in the
Agents center or in the right dock — each panel has its own strip
(`code.panel.tabs`, `agent.panel.tabs`). Enabling them requires designing the
strip, not just mounting a slot.

The components below stay in `reservedComponents` by explicit decision —
the region is already **wrappable** by the equivalent hoc slot, so a trusted
plugin can replace it by rendering its own UI in place of `children`:

| Component | Equivalent surface | Why it has no ComponentSlot |
|---|---|---|
| `chat.composer.input` | `chat.composer.input.frame` | the textarea depends on ref, IME and the combobox `aria-activedescendant` |
| `chat.message.tool-group` | `chat.message.tool.group.frame` | same (group inside the `<ol>` of steps) |
| `chat.message.tool-row` | `chat.message.tool` (keyed by tool) | the per-tool renderer is already the keyed slot |
| `code.tab.strip` | `code.tab.strip.frame` | the strip is a `RecipeDiv` with sortable/drag refs |
| `agent.tab.strip` | `agent.tabs` | nonexistent strip (see above) |
| `agent.channel.view` | `agent.channel.view.frame` | — |
| `agent.channel.message` | `agent.channel.message.before/after/body.frame` | — |
| `agent.channel.composer` | `agent.channel.composer.frame` | — |

`code.workbench`, `settings.page` and `settings.rail` **left** that list: they now
have a real `ComponentSlot` (`WorkspaceCenter` and `SettingsDialog`), with an
identity fallback that forwards the host tree as `children` (the rail receives
`pluginTabs`, the page receives `tab`). The trusted fixture
`plugins/fixtures/surfaces-demo` demonstrates all three: it wraps the workbench,
replaces the settings page and injects a declarative row into `palette.actions`.

*Dock takeover* is rendered too: `App.tsx` computes `takeoverDock` from the
panels with `takeover` and shows it in place of the host dock until the user
dismisses it (`dismissPluginDockTakeover`).

### Panels in the right dock (`ui.panel`)

The panel is a **dock tab**, not a page: the host keeps the tab strip and
renders only the body (`PluginDockTabHost`), with no page header and no repeated
"back" button.

- **Code and Agents**: the tab enters the `CodePanel`/`AgentPanel` strip, next to
  Files/Changes/Terminal and the agent tabs; going back to a host tab clears
  `pluginDockTab` for that layout. In Code the body renders full-bleed on
  `bg-surface`, matching the host tabs; in Agents it renders through
  `PluginDockTabHost appearance="panel"` (padded `.ui-card` frame on `bg-surface`,
  matching the Screen/Routines/Browser/Data tabs).
- **Chat**: the dock has no strip of its own, so `PluginDockPanel` wraps the
  panel with the same shell as the Artifacts/Sources panels (persisted width,
  divider, `bg-surface-raised`; overlaid below 1120px) and mounts a strip with
  the **Artifacts** tab (back to the host dock) followed by the plugin tabs.
- **Takeover** (`tab: false`): replaces the whole dock inside the same shell,
  with the page header and the "back" that dismisses the takeover.
- **One panel per `(pluginId, tabId)`**: `dockTabsForLayout`
  (`src/lib/plugins/ui/dock.ts`) deduplicates repeated declarations (manifest +
  `registerPanelTab`) and prefers the *trusted* version. Declarative shortcuts in
  `code.panel.tabs`/`agent.panel.tabs` that only reopen a tab already present in
  the strip are discarded (`isRedundantDockTabAction`), avoiding two identical
  tabs.

## 3.1 Content tabs in the sidebars (`ui.sidebarTabs`)

`contributes.ui.sidebarTabs[]` adds content tabs **inside** the sidebar of any
layout (`sidebars: ["chat"|"code"|"agent"]`), without taking the center:

- `entry` (sandboxed, iframe) or `component` (trusted, exported by `main.js`);
- `order` (default 300) and `badge` (up to 24 characters);
- permission `ui.sidebar`; limit `uiLimits.sidebarTabsPerPlugin`.

The active tab is per-layout UI state (`uiStore.pluginSidebarTab`); the body is
rendered by `PluginSidebarTabHost`, which applies the `PluginBoundary` and
respects "disable plugin UI" (prefs). All three layouts (Chat, Code and Agents)
use the `inset` track and `.ui-info-card` host frame, matching the Clesson
sidebar recipe.

## 3.2 Harness modes (`contributes.modes`)

A mode is a persistent per-conversation switch that injects instructions into
the plugins block of the system prompt and can adjust the tool catalog:

| Field | Effect |
|---|---|
| `profiles` | `chat` and/or `code` (empty = both) |
| `prompt` / `promptFile` | injected text (one of the two, ≤ `limits.modePromptChars`) |
| `tools.add` | re-exposes catalog tools (`web_search`, `create_file`, …) |
| `tools.remove` | hides tools by name (`install_plugin`, …) |
| `writes: "blocked"` | hides mutating tools; reinforced by prompt |
| `defaultOn` | active by default until the user turns it off |

Permission `agent.modes`. The state lives in `code_events` (`plugin/modes`,
append-only, last wins), is read in the backend on every turn
(`harness::plugin_modes`) and never comes from the renderer. The composer chips
(`PluginModeChips`) and the `set_plugin_mode` command are the interface;
declarative commands use `{ "kind": "toggleMode", "target": "<pluginId>:<modeId>" }`.
The active set enters the plugins fingerprint, so toggling a mode invalidates
the prompt snapshot (`break_reason=plugin_config_changed`).

Each mode of the active layout also becomes a slash command (`pluginModeCommands`
in `src/components/composer/commands.ts`): `/<modeId>` or, when the name is
already taken by a builtin/command, `/<plugin-slug>-<modeId>`. Executing it
toggles the mode of the open conversation and emits
`zylara:plugin-mode-changed`, which the chips listen to.

## 3.3 Agent templates (`contributes.agentTemplates`)

Templates appear in the creation gallery of the Agents layout with a plugin
badge. `instructions`/`instructionsFile` (≤ `limits.templateInstructionsChars`),
`starters`, `role`, `icon`, `permissionMode` (`read_only|edit|autonomous|review`)
and `capabilities` — **deny-only**: they only restrict the defaults, like the
built-in templates. Permission `agent.templates`. Creating the agent is still
explicit consent in the editor.

When the agent is born from a plugin template, the renderer sends
`template: { pluginId, templateId }` together with `AgentInput`. The backend
revalidates (`validate_template`): the template must exist in an active plugin,
the agent cannot re-enable a capability the template disabled
(`AGENT_TEMPLATE_INVALID`), nor use `null` ("all") where the template reduced
the list, and `permissionMode` is deny-only (the template cannot start the agent
in a more autonomous mode than the one chosen in the editor). The origin is
recorded in `plugin_audit` (`capability = agent.template`, `decision = applied`)
**and persisted in the `agents.template_json` column**: the `Agent` returned to
the UI carries `template`, so the gallery shows which plugin the persona came
from and the reference survives updates (the editor does not resend the field).
An audit failure only logs and never blocks creation.

## 3.4 Providers

Besides `contributes.providers` (plugins), the user can create providers in
Settings → Providers → "Add provider" (id `custom__<slug>`), with
baseUrl, auth header/prefix, static headers and a manual model list. Both
paths enter the same catalog (`AppState::catalog_with_plugins`), so Chat,
Code and Agents resolve model/credential through the same path; the UI marks the
origin (`origin: custom|plugin`). Only `openai-chat` is supported; `http://` only
on localhost (Ollama/LM Studio/vLLM). Credentials are never declarative:
`authorization`/`cookie`/`host` headers are refused in the manifest.

The "Test connection" button uses `validate_provider` for catalog providers and
`test_custom_provider` (same probe, restricted to `custom__…` ids) for
user-defined ones. An `icon` declared in the provider is resolved by
`ProviderGlyph` before the initials fallback.

Components that trusted can replace/wrap:
`layout.shell`, `layout.center`, `chat.welcome`, `settings.dialog`, `plugins.view`
and the other ids listed in `components` in the contract.
Views/panels, sidebar tabs and slots cover the rest of the UI without exposing
internal IDs.

Declarative contributions in slots can be a button (`action` + `title`) or
an iframe (`entry`). Views and panels appear in the sidebar/right panel; settings
tabs use the existing dialog. All labels go through i18n
(`plugin.<id>.<key>` or an explicit `namespace:key` key).

## 4. Sandboxed runtime

- Iframe without `allow-same-origin`, loaded from `zplugin` (`zplugin.localhost` on
  Windows), with its own CSP.
- Virtual SDK at `zplugin…/@zylara/sdk.js`; available as `window.ZylaraPlugin`.
- Mandatory handshake: the frame must send `ready` before `rpc`,
  `tool-result` or `host-action`; the parent validates `event.source` on every
  message and `ready` is idempotent (replay resends the `init`, without repeating
  the callback).
- The hidden backend is mounted on demand on the first tool/command.
- Tool results limited to 120k chars and to 4 PNG/JPEG/WebP/GIF images;
  the result must carry the `pluginId` that answered.

```js
ZylaraPlugin.on('init', () => {
  document.body.textContent = ZylaraPlugin.t('welcome', 'Hello');
});
ZylaraPlugin.onTool(async ({ tool, arguments: args }) => {
  if (tool === 'save_note') {
    await ZylaraPlugin.rpc('storage.set', { key: 'last', value: args });
    return { content: 'saved', summary: 'Note saved' };
  }
  throw new Error('unknown tool');
});
```

## 5. Trusted runtime

`main.js` is evaluated with a narrow `host` that shares React/ReactDOM and
exposes:

```js
host.registerPlugin({ activate(host) {}, deactivate() {} });
host.registerView(id, Component);
host.registerPanel(id, Component);
host.registerSlot(slotId, Component);
host.registerSettingsTab(id, Component);
host.registerArtifactViewer(id, Component);
host.replaceComponent(id, Component);
host.wrapComponent(id, Wrapper);
host.replaceShell(Component);
host.addGlobalCss(css);
host.registerToolHandler(toolName, fn);
host.registerCommandHandler(method, fn);
host.on(event, handler);
host.rpc(method, params);
```

Replacements require `ui.override:<component>`; shell requires `ui.shell`; CSS
requires `ui.css.global`. Wrappers receive `Host` + `children`. The loader
validates `unsafe.renderer`, isolates errors, disables after 3 failures and calls
`deactivate` when disabling.

Fixtures: `plugins/fixtures/sandbox-demo`, `trusted-demo` and `provider-demo`.
The trusted fixture demonstrates overriding `chat.welcome`, wrapping
`layout.shell`, a React view/panel, global CSS and a tool handler. The provider
fixture demonstrates a declarative OpenAI-compatible provider.

## 6. Tools, prompt and skills

- Wire name: `plugin__<slug>__<tool>` (≤64 chars).
- Profiles `chat`/`code`; subagents do not receive plugin tools/prompt by default.
- Wire name collision rejects the tool and records a log.
- Execution: Rust emits `zylara:plugin-tool-call`, the renderer calls the
  trusted handler or the iframe backend and responds via `plugin_call_result`.
- Prompt sections: 4k chars per plugin, 12k total, delimited and marked as
  configuration (not authority). The fingerprint enters `config_hash`; changes
  enable a new epoch with `break_reason=plugin_config_changed`.
- Skills: source `plugin:<id>`, enter the normal catalog, scripts go through the
  existing code tools.
- Audit: `plugin_audit` and `plugin_tool_calls`; secrets never appear.

## 7. Permissions and broker

Catalog and risk in `data/plugin-contract.json`. Scopes:

- `ui.slot:<slot>`, `ui.override:<component>` — the id must exist in the contract
  and not be reserved; **always exact** (no `:*`).
- `ui.view`, `ui.nav`, `ui.sidebar`, `ui.panel`, `ui.settings`, `ui.command`,
  `ui.artifact`, `ui.variant`, `ui.preset`, `ui.genui`, `ui.shell`,
  `ui.css.global`, `ui.theme`
- `agent.tools`, `agent.prompt`, `agent.skills`, `agent.modes`, `agent.templates`
- `providers`, `chat.read`, `chat.write`, `commands`, `hotkeys`, `events:<scope>`
  (the scope must be a declared event scope), `notifications`, `opener`,
  `clipboard.read`, `settings`, `storage`
- Declarative `execute` actions require `commands` (the handler is registered
  with `registerCommandHandler`); `openExternal` requires `opener`; `notify`
  requires `notifications`.
- `ui.slot:<slot>` and `ui.override:<component>` must name an existing,
  non-reserved contract id; `ui.override` requires the trusted lane.
- `net:<host>` (HTTPS, **exact** host — subdomains require `net:*.domain.com`;
  allowlist, redirects revalidated by origin, DNS pinned per hop and bounded by
  timeout; loopback/private blocked — including IPv4 mapped in IPv6 and
  multicast; IPv6 literals accepted as `net:[2001:db8::1]` or canonical
  `net:2001:db8::1`). `net:*` is the **only** wildcard
  accepted without a family scope.
- `fs.read:<glob>`, `fs.write:<glob>` (absolute path, no `..`, glob only in the
  last segment; `fs.read:*` is not a grant)

The Rust broker exposes: `storage.*`, `settings.*`, `secrets.has/names`,
`net.request` (with secret injection), `chat.read`, `chat.list`, `log`,
`notify`, `opener.open`, `clipboard.read`, `fs.read/write/list` and `ping`.
`chat.read`, `chat.list` and `chat.draft` are scoped to the conversation the
user currently has selected (`plugin_set_active_conversation`): another
conversation id is refused with `PLUGIN_PERMISSION_DENIED` (or
`PLUGIN_NO_ACTIVE_CONVERSATION` when none is selected), and `chat.list` only
returns that conversation.
No generic `invoke`. Denial always becomes `PLUGIN_PERMISSION_DENIED` and is
audited.

Secrets use `secrets.json` with the namespace `plugin:<id>:<key>`; `hasSecret`
does not return the value; `net.request.secret` injects the header in the backend.

## 8. Lifecycle and data

Additive tables: `plugins`, `plugin_permissions`, `plugin_settings`,
`plugin_state`, `plugin_logs`, `plugin_audit`, `plugin_tool_calls`,
`plugin_store_cache`, `plugin_publisher_keys`, `plugin_publishers`,
`plugin_cache_state`.

Installation:
1. staging in `<app-data>/plugins/.staging/<uuid>`;
2. ZIP/manifest/limits/signature verified (compression ratio and size
   per file are checked **before** inflating);
3. extraction to staging and atomic swap with the live version (`<version>.old`
   keeps the previous one until the DB confirms);
4. DB + permissions + publisher key pin in **one transaction**;
5. reload of the contribution registry.

Updates preserve the previous version for rollback; rollback re-reads the
previous version from disk, verifies the signature (`META-INF/signature.json`)
and refuses promotion when the files changed after install. On startup, the host
compares the digest of active packages with the recorded hash (once per process)
and disables with `integrity_failed` when it diverges. Uninstall with `keepData`
preserves KV/settings/secrets. Revocation disables without deleting data. Safe
mode (`--safe-mode`/`--disable-plugins`, crash marker or setting) does not load
third parties and allows recovering one by one.

## 9. Store and signatures

The registry is signed JSON (Ed25519); the signature covers the canonical JSON
without the `signature` field. The registry key is pinned **by the registry URL**:
an index signed by another `keyId` or different key material is refused with
`PLUGIN_REGISTRY_KEY_CHANGED`. Rotation is never silent: it requires
`rotate_plugin_registry_key(url, confirmation)` with the exact URL as typed
confirmation, and the new index must pass full validation before the pin
changes; a revoked key still blocks. Publisher keys are also pinned; a change requires explicit
confirmation of the plugin id (`PLUGIN_KEY_CHANGED`) and the old key is revoked
after installation. A revoked key blocks updates.

The client downloads over HTTPS/limit, requires `packageSha256` (an index
without a hash is invalid), validates the manifest id/version and the publisher
signature against the index key **before** extracting. Channels: only `stable`
is offered by default — `beta` candidates require developer mode
(`PLUGIN_CHANNEL_BLOCKED` outside it). `yanked`, `minAppVersion`, revocations
and HTTP cache (ETag) are in the index. The local registry (`file://` or path)
only works in developer mode. Multiple registries (official + company) can be
configured separated by comma/line; each index has an independent pinned key.
The merged view/updates/install use the highest eligible version (non-yanked,
non-revoked, channel/engine valid) across registries; install only falls back on
a transport download failure, never on signature/revocation/consent errors, and
hard registry errors (including `PLUGIN_REGISTRY_KEY_CHANGED`) surface instead of
being hidden. The UI offers typed-URL key rotation when the pinned registry key
changes, and the UI shows each candidate's channel/origin.

Local fixtures: `plugins/fixtures/registry.json` (sign/regenerate with the CLI).

## 10. UI

Sidebar → **Plugins** (Installed / Discover / Updates), detail with publisher,
signature, permissions, tools, prompt, skills, logs/audit, secrets, themes,
auto-update, rollback and uninstall. Settings → Plugins: registry,
auto-update, developer mode, trusted, safe mode and "disable all".

Themes contributed by plugins (`ui.themes`) appear in the normal
Settings → Themes selector, with a plugin badge, and are persisted in
`settings.themeId` like any installed theme. There is no separate selector for
plugin themes; disabling or uninstalling the plugin removes the theme and returns
the selector to the default active theme.

The plugin panel/views occupy the center/right panel; slots appear in the
layout chrome row, sidebar, composer and detail. Templates/shapes are the design
system components (no loose CSS in the host UI). In the Agents layout, plugin
pages use the Clesson `PluginPageHeader` and the center body wraps plugin content
in a padded `.ui-card` frame (`PluginPageHost` with `layout="agent"`); sidebar
tabs use the `inset` Clesson track/frame; dock panels use `PluginDockTabHost
appearance="panel"`; takeovers use `PluginPageHeader`; declarative slot actions
render as tokenized inset chips.

Installation by file (`.zplugin`, picker or drag & drop), inspected URL and
deep link (`zylara://plugin/install?url=https%3A%2F%2F…` or
`zylara://plugin/https%3A%2F%2F…`) always go through inspection + consent.

The agent can also install a plugin through the `install_plugin` tool:

- Code: `.zplugin` path inside the workspace or HTTPS URL.
- Chat: HTTPS URL only.
- The package is validated, the declared permissions are recorded and the plugin
  is stored **disabled** (`activation_required`); no plugin code runs.
- The tool never replaces an already installed plugin. The user reviews the
  permissions and activates the plugin in Settings → Plugins; activation is the
  consent.
- Outside developer mode the package must be signed.

## 11. CLI and fixtures

```bash
node scripts/plugin/cli.mjs init my-plugin com.example.my-plugin
node scripts/plugin/cli.mjs pack my-plugin my-plugin.zplugin \
  --key my-plugin/META-INF/publisher.pem
node scripts/plugin/cli.mjs dev my-plugin
node scripts/plugin/cli.mjs build my-plugin my-plugin.zplugin \
  --key my-plugin/META-INF/publisher.pem
node scripts/plugin/cli.mjs sign package.zplugin --key publisher.pem --out package.signed.zplugin
node scripts/plugin/cli.mjs pack plugins/fixtures/sandbox-demo plugins/fixtures/sandbox-demo-1.2.0.zplugin \
  --key plugins/fixtures/sandbox-demo/META-INF/publisher.pem \
  --key-id acme-fixture-2026 --publisher acme
node scripts/plugin/cli.mjs verify plugins/fixtures/sandbox-demo-1.2.0.zplugin
node scripts/plugin/cli.mjs publish package.signed.zplugin --registry plugins/fixtures \
  --key plugins/fixtures/registry-fixture.pem --channel stable
node scripts/plugin/cli.mjs registry plugins/fixtures --base-url "" \
  --key plugins/fixtures/registry-fixture.pem --key-id registry-fixture-2026 \
  --name "Zylara fixtures" --out plugins/fixtures/registry.json
```

`init` refuses to overwrite a non-empty directory and generates a schema v2 /
API v2 manifest (slot, view with explicit `layouts`, command, backend, skill,
locale, `.gitignore` and an Ed25519 fixture pair). `pack`/`build` validate the
manifest, reject signing material and require the signature to bind
`publisherId` and, when present, `publisher.keyId`; `verify` refuses unsigned
packages. `registry` derives each entry's `minAppVersion` from
`engines.zylara` (`*`/empty → `0.1.0`) and records `packageSha256` from the
package bytes. `publish` validates the package before copying it into the
registry directory and rewriting `registry.json` (never copying a file onto
itself). Never reuse the fixture keys for a real publisher; the registry key is
pinned per URL and rotation requires the explicit URL confirmation (see §9).

## 12. Plugin Creator mode (`/creator`)

`/creator` works in **Chat** conversations (no workspace) and **Code**
conversations (in any folder). It activates a persistent conversation mode
(`creator/mode` event, independent of Plan mode), injects the plugin creation
workflow and exposes the `plugin_studio` tool; `validate_plugin` remains
available in Code for workspace packages and folders, and `install_plugin`
remains for Code URLs/paths.

The plugin source lives in `<app-data>/plugin-studio/<conversation>/<slug>` in
Chat, or in `<workspace>/plugins/<slug>` in Code with a trusted workspace
(`target=studio` uses app-data in any layout). `plugin_studio` does
`init` → `write` → `validate` → `pack` (Ed25519 signature) → `install`
(always disabled). The studio key and `studio.json` never enter the
`.zplugin`; `write`/`read`/`remove` reject `META-INF/**`.

The knowledge is self-contained in the embedded skills `plugin-authoring`,
`plugin-manifest`, `plugin-ui`, `plugin-genui`, `plugin-agent`,
`plugin-trusted` and `plugin-package`; the agent does not read the repository
contract/schema/docs/fixtures nor ask the user for a guide. The factual tables
are generated by `scripts/build-plugin-skills.mjs` from the contract and the
schema, with `--check` in the parity test.

The agent never activates the plugin nor grants permissions: the package
installed by the studio stays `activation_required`; the user reviews and
activates it in Settings → Plugins. Trusted requires `allowTrusted`,
`unsafe.renderer`, signature and consent.

`/creator off` (or the composer chip) disables the mode. The mode does not
replace Plan mode: with both active, the agent first plans and only implements
after approval.

## 13. Verification

- `pnpm typecheck`
- `pnpm test`
- `pnpm test:scripts`
- `pnpm i18n:check`
- `pnpm plugin:check` (contract, skills and mounted surfaces)
- `pnpm plugin:fixtures:check` (verifies every `.zplugin` and `registry.json`
  without rewriting fixtures; `pnpm plugin:fixtures` regenerates them)
- `cd src-tauri && cargo check`
- `cd src-tauri && cargo test --lib plugins::`
- Manual smoke: install `.zplugin`, open view/panel/sidebar tab, grant/revoke
  permission, see tool in Chat/Code, toggle a plugin mode, create agent from
  plugin template, enable plugin and check `plugin_config_changed`, safe
  mode, update/rollback.

Out of v1 (issue): Rust dylibs, OS/sidecar sandbox for public packages,
WASM, OAuth broker, payments, telemetry and plugin→plugin dependencies.
`process.spawn` stays in `reservedPermissions` until a process sandbox exists.
