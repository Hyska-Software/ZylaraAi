---
name: plugin-manifest
description: Complete Zylara plugin manifest reference: v1/v2 fields, contribution types, permissions, ids, limits, validation rules, action kinds and the exact contract tables. Read before writing or changing manifest.json.
---

# Plugin manifest

The manifest is `manifest.json` at the root of the package. It is parsed and
validated before extraction; every error names the field and value. This skill
contains the entire contract. Do not read application documentation.

## Shape

```json
{
  "schemaVersion": 2,
  "id": "com.acme.notes",
  "name": "Acme Notes",
  "version": "1.0.0",
  "description": "Notes for the current conversation.",
  "author": "Acme",
  "homepage": "https://acme.example",
  "icon": "assets/icon.svg",
  "apiVersion": 2,
  "engines": { "zylara": ">=0.10.0 <1.0.0" },
  "publisher": { "id": "acme", "name": "Acme", "keyId": "studio-notes" },
  "permissions": ["ui.view", "ui.nav", "ui.slot:chat.message.actions"],
  "contributes": {
    "ui": {},
    "tools": [],
    "promptSections": [],
    "skills": [],
    "locales": [],
    "providers": [],
    "artifactViewers": []
  },
  "runtime": { "ui": "sandbox", "backend": { "kind": "js", "entry": "backend/index.html" } }
}
```

`contributes` is optional as a whole and each child is optional. `runtime` is
required, and `runtime.ui` must be one of `none`, `declarative`, `sandbox` or
`trusted`; a trusted runtime also requires `trusted: true`, `runtime.entry` and
the `unsafe.renderer` permission. Every declared contribution requires its
permission; a contribution without its permission is rejected.

## Generated contract tables

<!-- BEGIN GENERATED:contract -->
### Layouts

`chat`, `code`, `agent`

### Host pages

`chat`, `skills`, `library`, `plugins`, `team`, `stats`, `routines`, `apps`, `overview`, `work`, `session`

### Slots

Slots marked `reserved` are not mounted by this host version; a manifest that targets one is rejected.

| Slot | Kind | Scope | Layouts | Modes | Props | Status | Description |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `titlebar.actions` | list | root | chat, code, agent | declarative, sandbox, trusted | — | available | Actions at the end of the layout's top chrome row. |
| `app.titlebar.brand` | single | root | chat, code, agent | trusted | — | available | App icon in the chrome (icon only, no wordmark). |
| `app.overlay` | list | root | chat, code, agent | declarative, sandbox, trusted | — | available | Floating layer above the shell. |
| `chat.sidebar.header` | list | layout | chat | declarative, sandbox, trusted | — | available | Header of the chat sidebar. |
| `chat.sidebar.footer` | list | layout | chat | declarative, sandbox, trusted | — | available | Footer of the chat sidebar. |
| `sidebar.nav.before` | list | layout | chat, code, agent | declarative, sandbox, trusted | — | available | Content before the navigation items. |
| `sidebar.nav.after` | list | layout | chat, code, agent | declarative, sandbox, trusted | — | available | Content after the navigation items. |
| `sidebar.conversation.row.frame` | hoc | layout | chat, code | trusted | conversation, active | available | Wraps each conversation row. |
| `code.sidebar.header` | list | layout | code | declarative, sandbox, trusted | — | available | Header of the code sidebar. |
| `code.sidebar.footer` | list | layout | code | declarative, sandbox, trusted | — | available | Footer of the code sidebar. |
| `agent.sidebar.header` | list | layout | agent | declarative, sandbox, trusted | — | available | Header of the agents sidebar. |
| `agent.sidebar.footer` | list | layout | agent | declarative, sandbox, trusted | — | available | Footer of the agents sidebar. |
| `agent.thread.row.frame` | hoc | layout | agent | trusted | conversation, active | available | Wraps each agent thread row. |
| `agent.channel.row.frame` | hoc | layout | agent | trusted | channel, active | available | Wraps each agent channel row. |
| `chat.header.actions` | list | conversation | chat, code | declarative, sandbox, trusted | — | available | Actions in the chat header. |
| `chat.header.leading` | list | conversation | chat, code | declarative, sandbox, trusted | — | available | Content before the chat header title. |
| `chat.header.trailing` | list | conversation | chat, code | declarative, sandbox, trusted | — | available | Content after the chat header actions. |
| `chat.view.frame` | hoc | layout | chat, code | trusted | — | available | Wraps the whole chat column. |
| `chat.messages.before` | list | conversation | chat, code | declarative, sandbox, trusted | — | available | Content above the message list. |
| `chat.messages.after` | list | conversation | chat, code | declarative, sandbox, trusted | — | available | Content below the message list. |
| `chat.message.list.frame` | hoc | conversation | chat, code | trusted | messages, streaming | available | Wraps the message list. |
| `chat.message.before` | chain | message | chat, code | declarative, sandbox, trusted | — | available | Chain before each message. |
| `chat.message.after` | chain | message | chat, code | declarative, sandbox, trusted | — | available | Chain after each message. |
| `chat.message.node` | keyed | message | chat, code | declarative, sandbox, trusted | message, role | available | Role-specific message takeover (user, assistant, system, goal-round). |
| `chat.message.body.frame` | hoc | message | chat, code | trusted | — | available | Wraps the message body. |
| `chat.reasoning.body.frame` | hoc | message | chat, code | trusted | — | available | Wraps the reasoning body. |
| `chat.message.tool` | keyed | message | chat, code | trusted | tool | available | Per-tool renderer keyed by tool name. |
| `chat.message.tool.group.frame` | hoc | message | chat, code | trusted | — | available | Wraps each tool group. |
| `chat.message.usage` | single | message | chat, code | trusted | — | available | Token/usage footer of a message. |
| `chat.message.usage.actions` | list | message | chat, code | declarative, sandbox, trusted | — | available | Actions next to the usage footer. |
| `chat.message.attachments.frame` | hoc | message | chat, code | trusted | attachments | available | Wraps message attachment chips. |
| `chat.message.artifacts.frame` | hoc | message | chat, code | trusted | artifacts | available | Wraps message artifact cards. |
| `chat.message.citations.frame` | hoc | message | chat, code | trusted | citations | available | Wraps message citations. |
| `chat.message.actions` | list | message | chat, code | declarative, sandbox, trusted | — | available | Actions after each message. |
| `chat.markdown.fence` | keyed | message | chat, code | trusted | language, code | available | Fence renderer keyed by language. |
| `chat.turn.error.frame` | hoc | conversation | chat, code | trusted | — | available | Wraps the turn error banner. |
| `chat.queue.frame` | hoc | conversation | chat, code | trusted | — | available | Wraps the queued message bar. |
| `chat.scroll.jump` | single | conversation | chat, code | trusted | — | available | Jump-to-latest control. |
| `chat.composer.frame` | hoc | composer | chat, code | trusted | — | available | Wraps the composer card. |
| `chat.composer.input.frame` | hoc | composer | chat, code | trusted | — | available | Wraps the composer input. |
| `chat.composer.toolbar` | list | composer | chat, code | declarative, sandbox, trusted | draft | available | Composer toolbar items. |
| `chat.composer.actions` | list | composer | chat, code | declarative, sandbox, trusted | streaming, canSend | available | Actions next to send/stop. |
| `chat.composer.attachments` | list | composer | chat, code | declarative, sandbox, trusted | — | available | Content above the composer input. |
| `chat.composer.notice` | list | composer | chat, code | declarative, sandbox, trusted | — | available | Notice row above the composer. |
| `chat.composer.slash` | list | composer | chat, code | declarative, sandbox, trusted | query | available | Extra slash-command rows. |
| `chat.welcome.actions` | list | layout | chat, code | declarative, sandbox, trusted | — | available | Actions on the welcome screen. |
| `chat.welcome.suggestions` | list | layout | chat, code | declarative, sandbox, trusted | — | available | Suggestion chips on the welcome screen. |
| `code.header.actions` | list | conversation | code | declarative, sandbox, trusted | workspaceId | available | Actions in the code session header. |
| `code.session.header.frame` | hoc | layout | code | trusted | — | available | Wraps the code session header. |
| `code.tabs.before` | list | layout | code | declarative, sandbox, trusted | — | available | Content before the code tab strip. |
| `code.tabs.after` | list | layout | code | declarative, sandbox, trusted | — | available | Content after the code tab strip. |
| `code.tab.strip.frame` | hoc | layout | code | trusted | — | available | Wraps the code tab strip. |
| `code.panel.header` | list | layout | code | declarative, sandbox, trusted | — | available | Header of the code right panel. |
| `code.panel.tabs` | list | layout | code | declarative, sandbox, trusted | — | available | Extra tabs in the code right panel. |
| `code.panel.body.frame` | hoc | layout | code | trusted | — | available | Wraps the code right panel body. |
| `code.terminal.toolbar` | list | layout | code | declarative, sandbox, trusted | — | available | Actions in the terminal toolbar. |
| `code.diff.toolbar` | list | layout | code | declarative, sandbox, trusted | — | available | Actions in the diff toolbar. |
| `code.welcome.actions` | list | layout | code | declarative, sandbox, trusted | — | available | Actions on the code welcome screen. |
| `agent.header.actions` | list | layout | agent | declarative, sandbox, trusted | — | available | Actions in the agent thread header. |
| `agent.tabs` | list | layout | agent | declarative, sandbox, trusted | — | reserved | Extra tabs in the agents center. |
| `agent.panel.tabs` | list | layout | agent | declarative, sandbox, trusted | — | available | Extra tabs in the agent right panel. |
| `agent.panel.header` | list | layout | agent | declarative, sandbox, trusted | — | available | Header of the agent right panel. |
| `right.panel.header` | list | layout | chat, agent | declarative, sandbox, trusted | — | available | Header of the right dock (the Code layout uses code.panel.header). |
| `right.panel.tabs` | list | layout | chat, agent | declarative, sandbox, trusted | — | reserved | Extra tabs in the right dock. |
| `right.panel.body.frame` | hoc | layout | chat, agent | trusted | — | available | Wraps the active right dock panel (the Code layout uses code.panel.body.frame). |
| `settings.plugins.header` | list | root | chat, code, agent | declarative, sandbox, trusted | — | available | Header of the plugins settings tab. |
| `settings.rail.before` | list | root | chat, code, agent | declarative, sandbox, trusted | — | available | Content before the settings rail items. |
| `settings.rail.after` | list | root | chat, code, agent | declarative, sandbox, trusted | — | available | Content after the settings rail items. |
| `settings.page.header` | list | root | chat, code, agent | declarative, sandbox, trusted | — | available | Header of the active settings page. |
| `palette.actions` | list | root | chat, code, agent | declarative, trusted | query | available | Extra rows in the command palette. |
| `palette.footer` | list | root | chat, code, agent | declarative, sandbox, trusted | — | available | Footer of the command palette. |
| `plugins.detail.actions` | list | root | chat, code, agent | declarative, sandbox, trusted | pluginId | available | Actions in the plugin detail dialog. |
| `plugins.view.header` | list | root | chat, code, agent | declarative, sandbox, trusted | — | available | Header of the plugins page. |
| `artifact.preview.toolbar` | list | root | chat, code, agent | declarative, sandbox, trusted | artifactId, artifactKind, mimeType | available | Toolbar of the artifact preview. |
| `artifact.card.actions` | list | root | chat, code, agent | declarative, sandbox, trusted | artifactId, artifactKind | available | Actions on an artifact card. |
| `agent.thread.view.frame` | hoc | layout | agent | trusted | agentId, conversationId | available | Wraps the agent thread view. |
| `agent.channel.view.frame` | hoc | layout | agent | trusted | channelId | available | Wraps the agent channel view. |
| `agent.channel.message.before` | chain | message | agent | declarative, sandbox, trusted | agentId, channelId, message | available | Chain before each channel message. |
| `agent.channel.message.after` | chain | message | agent | declarative, sandbox, trusted | agentId, channelId, message | available | Chain after each channel message. |
| `agent.channel.message.body.frame` | hoc | message | agent | trusted | agentId, channelId, message | available | Wraps the channel message body. |
| `agent.channel.composer.frame` | hoc | composer | agent | trusted | agentId, channelId | available | Wraps the channel composer. |
| `agent.channel.composer.actions` | list | composer | agent | declarative, sandbox, trusted | agentId, channelId | available | Actions next to the channel composer. |

### Components

Components marked `reserved` still support variants/presets but cannot be replaced or wrapped in this host version.

| Component | Override | Layouts | Variants | Props | Built-in recipes |
| --- | --- | --- | --- | --- | --- |
| `layout.shell` | available | chat, code, agent | — | children, sidebar, sidebarLabel, rightPanel, rightPanelOpen | — |
| `layout.titlebar` | reserved | chat, code, agent | — | — | — |
| `layout.sidebar` | available | chat, code, agent | — | layout, onClose | — |
| `layout.center` | available | chat, code, agent | — | — | — |
| `layout.right-panel` | available | chat, code, agent | default, flush, card | layout | default, flush, card |
| `chat.view` | available | chat, code | — | conversationId, layout, welcome | — |
| `chat.header` | available | chat, code | default, minimal, floating | conversationId | default, minimal, floating |
| `chat.welcome` | available | chat, code | default, hero, compact | — | default, hero, compact |
| `chat.message.list` | available | chat, code | — | messages, streaming, readOnly | — |
| `chat.message.item` | available | chat, code | — | message, isStreaming, isGroupStart, readOnly | — |
| `chat.message.user` | available | chat, code | bubble, plain, card, compact | message, conversationId | bubble, plain, card, compact |
| `chat.message.assistant` | available | chat, code | plain, card, framed, compact | message, conversationId, isStreaming | plain, card, framed, compact |
| `chat.message.system` | available | chat, code | — | message | — |
| `chat.message.goal-round` | available | chat, code | — | message | — |
| `chat.message.avatar` | available | chat, code | — | role, message | — |
| `chat.message.markdown` | available | chat, code | — | content, streaming | — |
| `chat.message.reasoning` | available | chat, code | — | message | — |
| `chat.message.tool-group` | reserved | chat, code | — | message | — |
| `chat.message.tool-row` | reserved | chat, code | — | tool | — |
| `chat.turn.error` | available | chat, code | — | code, hint, planProvider, usageUrl | — |
| `chat.queue.bar` | available | chat, code | — | conversationId | — |
| `chat.composer` | available | chat, code | card, flat, outline, dock | — | card, flat, outline, dock |
| `chat.composer.input` | reserved | chat, code | — | — | — |
| `sidebar.nav.item` | available | chat, code, agent | default, pill, underline | icon, label, active, badge, onSelect | default, pill, underline |
| `sidebar.conversation.row` | available | chat, code | default, compact, card | conversation, active | default, compact, card |
| `code.workbench` | available | code | — | — | — |
| `code.session.header` | available | code | — | — | — |
| `code.tab.strip` | reserved | code | default, segmented, underline | — | default, segmented, underline |
| `code.panel` | available | code | — | — | — |
| `code.welcome` | available | code | — | — | — |
| `agent.workspace` | available | agent | — | — | — |
| `agent.sidebar` | available | agent | — | — | — |
| `agent.tab.strip` | reserved | agent | default, segmented, underline | — | default, segmented, underline |
| `agent.thread.view` | available | agent | — | agentId, conversationId | — |
| `agent.channel.view` | reserved | agent | — | channelId | — |
| `agent.channel.message` | reserved | agent | — | message, channelId | — |
| `agent.channel.composer` | reserved | agent | — | channelId | — |
| `agent.panel` | available | agent | — | — | — |
| `settings.dialog` | available | chat, code, agent | default, wide, compact | — | default, wide, compact |
| `settings.page` | available | chat, code, agent | — | tab | — |
| `settings.rail` | available | chat, code, agent | — | — | — |
| `plugins.view` | available | chat, code, agent | — | — | — |
| `plugins.detail` | available | chat, code, agent | — | pluginId | — |
| `artifact.panel` | available | chat, code, agent | — | — | — |
| `artifact.preview` | available | chat, code, agent | — | artifactId | — |
| `palette.dialog` | available | chat, code, agent | — | — | — |

### Style recipe enums

| Recipe key | Allowed values |
| --- | --- |
| `surface` | `background`, `surface`, `surface-raised`, `surface-hover`, `surface-active`, `accent-soft`, `user-bubble`, `assistant-bubble`, `code-bg`, `transparent` |
| `foreground` | `foreground`, `foreground-muted`, `foreground-subtle`, `accent-foreground` |
| `radius` | `none`, `sm`, `md`, `lg`, `xl`, `2xl`, `full` |
| `padding` | `0`, `1`, `2`, `3`, `4`, `5`, `6` |
| `gap` | `0`, `1`, `2`, `3`, `4` |
| `shadow` | `none`, `sm`, `md`, `lg` |
| `width` | `auto`, `full`, `prose`, `wide` |
| `align` | `start`, `center`, `end` |
| `density` | `compact`, `comfortable`, `spacious` |
| `text` | `xs`, `sm`, `base`, `lg` |
| `avatar` | `show`, `hide` |
| `motion` | `none`, `fade`, `slide` |
### Icons accepted by declarative contributions

`Plug`, `Puzzle`, `Sparkles`, `GitBranch`, `Globe`, `Database`, `Terminal`, `PanelRight`, `LayoutGrid`, `Wand2`, `Bot`, `Zap`, `ListChecks`, `Library`, `Activity`. Unknown icons fall back to `Puzzle`.
### Permissions

| Permission | Scoped | Trusted only | Risk | Description |
| --- | --- | --- | --- | --- |
| `ui.slot` | yes | no | low | Add host-rendered content to a named UI slot. |
| `ui.view` | no | no | low | Register a page in a layout sidebar or center. |
| `ui.nav` | no | no | low | Register sidebar navigation entries. |
| `ui.panel` | no | no | low | Register a dockable side panel tab. |
| `ui.settings` | no | no | low | Register a settings tab. |
| `ui.command` | no | no | low | Register command palette and slash commands. |
| `ui.artifact` | no | no | low | Register a viewer for artifact MIME types. |
| `ui.sidebar` | no | no | low | Register content tabs inside a layout sidebar. |
| `ui.variant` | no | no | low | Contribute declarative style variants for host components. |
| `ui.preset` | no | no | medium | Contribute declarative design presets. |
| `ui.genui` | no | no | medium | Expose UI components to generative UI blocks. |
| `ui.override` | yes | yes | critical | Replace or wrap a host component. Trusted plugins only. |
| `ui.css.global` | no | no | critical | Inject sanitized CSS into the main webview. Every lane; requires consent. |
| `ui.shell` | no | yes | critical | Replace the application shell. Trusted plugins only. |
| `ui.theme` | no | no | low | Contribute declarative color themes. |
| `commands` | no | no | low | Execute declarative commands registered by the plugin. |
| `hotkeys` | no | no | medium | Register keyboard shortcuts. |
| `settings` | no | no | low | Store plugin settings validated against its schema. |
| `agent.tools` | no | no | high | Expose tools to the agent. |
| `agent.prompt` | no | no | high | Inject instructions into the agent system prompt. |
| `agent.skills` | no | no | high | Ship skills and scripts used by the agent. |
| `agent.modes` | no | no | high | Define harness modes that inject instructions and adjust the tool catalog. |
| `agent.templates` | no | no | high | Ship agent templates for the creation gallery. |
| `chat.read` | no | no | high | Read conversations selected by the user. |
| `chat.write` | no | no | high | Insert text into the composer draft. |
| `fs.read` | yes | no | high | Read files granted by a glob scope. |
| `fs.write` | yes | no | high | Write files granted by a glob scope. |
| `net` | yes | no | high | Perform HTTP requests to allowlisted hosts. |
| `secrets.use` | no | no | medium | Use a namespaced secret through mediated HTTP without reading it. |
| `secrets.read` | no | yes | critical | Read a namespaced secret. Trusted plugins only. |
| `storage` | no | no | low | Use plugin-scoped key/value storage. |
| `events` | yes | no | medium | Subscribe to normalized host events. |
| `clipboard.read` | no | no | high | Read the system clipboard. |
| `notifications` | no | no | low | Show desktop and in-app notifications. |
| `opener` | no | no | medium | Open external links and folders. |
| `providers` | no | no | high | Contribute an OpenAI-compatible model provider. |
| `unsafe.renderer` | no | yes | critical | Run JavaScript in the main webview. Trusted plugins only. |

### Events

| Event | Props | Description |
| --- | --- | --- |
| `layout/changed` | layout | The active layout changed. |
| `page/changed` | layout, page | The active center page changed. |
| `theme/changed` | mode, preset | Theme or plugin preset changed. |
| `dock/changed` | layout, tab, open | The right dock changed. |
| `conversation/selected` | conversationId, layout | The selected conversation changed. |
| `conversation/updated` | conversationId | A conversation was updated. |
| `message/appended` | conversationId, messageId, role | A message was appended. |
| `turn/started` | conversationId, turnId | A turn started. |
| `turn/finished` | conversationId, turnId, status | A turn finished. |
| `mode/changed` | conversationId, mode, active | A harness mode (built-in or plugin) was toggled. |

### Limits

| Limit | Value |
| --- | --- |
| `packageBytes` | 52428800 |
| `trustedPackageBytes` | 209715200 |
| `files` | 2000 |
| `unpackedBytes` | 209715200 |
| `promptCharsPerPlugin` | 4000 |
| `promptCharsTotal` | 12000 |
| `kvBytes` | 5242880 |
| `dataBytes` | 104857600 |
| `logBytes` | 5242880 |
| `networkBytes` | 10485760 |
| `compressionRatio` | 100 |
| `singleFileBytes` | 20971520 |
| `rpcBytes` | 1048576 |
| `toolResultChars` | 120000 |
| `toolTimeoutSecs` | 60 |
| `modesPerPlugin` | 8 |
| `modePromptChars` | 8000 |
| `agentTemplatesPerPlugin` | 8 |
| `templateInstructionsChars` | 8000 |
| `customProviders` | 64 |
| `rpcCallsPerMinute` | 600 |
| `auditRetentionDays` | 30 |

### UI limits

| UI limit | Value |
| --- | --- |
| `slotEntriesPerPlugin` | 64 |
| `navEntriesPerPlugin` | 16 |
| `pagesPerPlugin` | 16 |
| `panelTabsPerPlugin` | 16 |
| `sidebarTabsPerPlugin` | 16 |
| `variantsPerPlugin` | 32 |
| `presetsPerPlugin` | 8 |
| `cssCharsPerPlugin` | 200000 |
| `genuiComponentsPerPlugin` | 8 |
| `genuiSchemaChars` | 8192 |
| `genuiPromptCharsPerPlugin` | 2000 |
<!-- END GENERATED:contract -->

## Full JSON Schema

<!-- BEGIN GENERATED:manifest-schema -->
```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "https://zylara.app/schemas/plugin-manifest.schema.json",
  "title": "Zylara plugin manifest",
  "description": "Canonical manifest.json shipped inside a .zplugin package. The Rust validator in src-tauri/src/plugins/manifest.rs is authoritative; this schema mirrors it for editors and CI.",
  "type": "object",
  "required": [
    "schemaVersion",
    "id",
    "name",
    "version",
    "apiVersion",
    "publisher",
    "runtime"
  ],
  "allOf": [
    {
      "if": {
        "properties": {
          "apiVersion": {
            "const": 2
          }
        },
        "required": [
          "apiVersion"
        ]
      },
      "then": {
        "properties": {
          "schemaVersion": {
            "const": 2
          }
        }
      }
    },
    {
      "if": {
        "required": [
          "runtime"
        ],
        "properties": {
          "runtime": {
            "required": [
              "ui"
            ],
            "properties": {
              "ui": {
                "const": "trusted"
              }
            }
          }
        }
      },
      "then": {
        "required": [
          "trusted"
        ],
        "properties": {
          "trusted": {
            "const": true
          },
          "runtime": {
            "required": [
              "entry"
            ],
            "properties": {
              "entry": {
                "type": "string"
              }
            }
          }
        }
      },
      "else": {
        "properties": {
          "trusted": {
            "const": false
          }
        }
      }
    }
  ],
  "properties": {
    "schemaVersion": {
      "enum": [
        1,
        2
      ]
    },
    "id": {
      "type": "string",
      "pattern": "^(?!.*(?:^|[._-])(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:$|[._-]))(?!(?:zylara|core|app|system|builtin|official|tauri|com\\.zylara|app\\.zylara)(?:$|\\.))(?=.{1,128}$)(?=.*[.-])(?!.*\\.\\.)[a-z0-9](?:[a-z0-9._-]*[a-z0-9])?$",
      "maxLength": 128
    },
    "name": {
      "type": "string",
      "minLength": 1,
      "maxLength": 80
    },
    "version": {
      "type": "string",
      "pattern": "^(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)(?:-((?:0|[1-9][0-9]*|[0-9]*[A-Za-z-][0-9A-Za-z-]*)(?:\\.(?:0|[1-9][0-9]*|[0-9]*[A-Za-z-][0-9A-Za-z-]*))*))?(?:\\+([0-9A-Za-z-]+(?:\\.[0-9A-Za-z-]+)*))?$"
    },
    "apiVersion": {
      "enum": [
        1,
        2
      ]
    },
    "description": {
      "type": "string",
      "maxLength": 4000
    },
    "author": {
      "type": "string",
      "maxLength": 200
    },
    "homepage": {
      "type": "string",
      "format": "uri"
    },
    "icon": {
      "type": "string",
      "maxLength": 256
    },
    "trusted": {
      "type": "boolean",
      "default": false
    },
    "engines": {
      "type": "object",
      "properties": {
        "zylara": {
          "type": "string",
          "maxLength": 128
        }
      },
      "additionalProperties": true
    },
    "publisher": {
      "type": "object",
      "required": [
        "id",
        "name"
      ],
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^[A-Za-z0-9._-]+$",
          "maxLength": 64
        },
        "name": {
          "type": "string",
          "minLength": 1,
          "maxLength": 120
        },
        "keyId": {
          "type": "string",
          "maxLength": 120
        },
        "homepage": {
          "type": "string",
          "format": "uri"
        }
      },
      "additionalProperties": false
    },
    "permissions": {
      "type": "array",
      "uniqueItems": true,
      "maxItems": 64,
      "items": {
        "type": "string",
        "pattern": "^(unsafe\\.renderer|ui\\.slot:[a-z0-9.]+|ui\\.override:[a-z0-9.-]+|ui\\.view|ui\\.nav|ui\\.panel|ui\\.sidebar|ui\\.command|ui\\.settings|ui\\.theme|ui\\.variant|ui\\.preset|ui\\.genui|ui\\.artifact|ui\\.shell|ui\\.css\\.global|commands|hotkeys|chat\\.read|chat\\.write|opener|agent\\.tools|agent\\.prompt|agent\\.skills|agent\\.modes|agent\\.templates|providers|storage|settings|secrets\\.use|secrets\\.read|clipboard\\.read|notifications|events:[a-z]+|fs\\.read:.+|fs\\.write:.+|net:.+)$"
      }
    },
    "runtime": {
      "type": "object",
      "required": [
        "ui"
      ],
      "properties": {
        "ui": {
          "enum": [
            "none",
            "declarative",
            "sandbox",
            "trusted"
          ]
        },
        "entry": {
          "type": [
            "string",
            "null"
          ]
        },
        "backend": {
          "type": [
            "object",
            "null"
          ],
          "required": [
            "kind",
            "entry"
          ],
          "properties": {
            "kind": {
              "const": "js"
            },
            "entry": {
              "type": "string"
            }
          },
          "additionalProperties": false
        }
      },
      "additionalProperties": false
    },
    "contributes": {
      "type": "object",
      "properties": {
        "ui": {
          "type": "object",
          "properties": {
            "slots": {
              "type": "array",
              "items": {
                "$ref": "#/$defs/slot"
              }
            },
            "views": {
              "type": "array",
              "items": {
                "$ref": "#/$defs/view"
              }
            },
            "nav": {
              "type": "array",
              "items": {
                "$ref": "#/$defs/nav"
              }
            },
            "sidebarTabs": {
              "type": "array",
              "items": {
                "$ref": "#/$defs/sidebarTab"
              }
            },
            "panels": {
              "type": "array",
              "items": {
                "$ref": "#/$defs/panel"
              }
            },
            "commands": {
              "type": "array",
              "items": {
                "$ref": "#/$defs/command"
              }
            },
            "settingsTabs": {
              "type": "array",
              "items": {
                "$ref": "#/$defs/settingsTab"
              }
            },
            "themes": {
              "type": "array",
              "items": {
                "$ref": "#/$defs/theme"
              }
            },
            "variants": {
              "type": "array",
              "items": {
                "$ref": "#/$defs/variant"
              }
            },
            "presets": {
              "type": "array",
              "items": {
                "$ref": "#/$defs/preset"
              }
            },
            "css": {
              "type": "array",
              "items": {
                "$ref": "#/$defs/css"
              }
            },
            "genui": {
              "$ref": "#/$defs/genui"
            }
          },
          "additionalProperties": false
        },
        "tools": {
          "oneOf": [
            {
              "type": "string"
            },
            {
              "type": "array",
              "items": {
                "$ref": "#/$defs/tool"
              }
            }
          ]
        },
        "promptSections": {
          "type": "array",
          "items": {
            "$ref": "#/$defs/promptSection"
          }
        },
        "skills": {
          "type": "array",
          "items": {
            "type": "string"
          }
        },
        "locales": {
          "type": "array",
          "items": {
            "type": "string"
          }
        },
        "providers": {
          "type": "array",
          "items": {
            "$ref": "#/$defs/provider"
          }
        },
        "artifactViewers": {
          "type": "array",
          "items": {
            "$ref": "#/$defs/artifactViewer"
          }
        },
        "modes": {
          "type": "array",
          "items": {
            "$ref": "#/$defs/mode"
          }
        },
        "agentTemplates": {
          "type": "array",
          "items": {
            "$ref": "#/$defs/agentTemplate"
          }
        }
      },
      "additionalProperties": false
    }
  },
  "additionalProperties": false,
  "$defs": {
    "action": {
      "oneOf": [
        {
          "type": "object",
          "required": [
            "kind",
            "target"
          ],
          "properties": {
            "kind": {
              "const": "openView"
            },
            "target": {
              "type": "string",
              "maxLength": 128
            }
          },
          "additionalProperties": false
        },
        {
          "type": "object",
          "required": [
            "kind",
            "target"
          ],
          "properties": {
            "kind": {
              "const": "openPage"
            },
            "target": {
              "type": "string",
              "maxLength": 128
            },
            "layout": {
              "enum": [
                "chat",
                "code",
                "agent"
              ]
            }
          },
          "additionalProperties": false
        },
        {
          "type": "object",
          "required": [
            "kind",
            "target"
          ],
          "properties": {
            "kind": {
              "const": "openPanel"
            },
            "target": {
              "type": "string",
              "maxLength": 128
            }
          },
          "additionalProperties": false
        },
        {
          "type": "object",
          "required": [
            "kind",
            "target"
          ],
          "properties": {
            "kind": {
              "const": "openPanelTab"
            },
            "target": {
              "type": "string",
              "maxLength": 128
            },
            "layout": {
              "enum": [
                "chat",
                "code",
                "agent"
              ]
            }
          },
          "additionalProperties": false
        },
        {
          "type": "object",
          "required": [
            "kind",
            "target"
          ],
          "properties": {
            "kind": {
              "const": "setLayout"
            },
            "target": {
              "enum": [
                "chat",
                "code",
                "agent"
              ]
            }
          },
          "additionalProperties": false
        },
        {
          "type": "object",
          "required": [
            "kind"
          ],
          "properties": {
            "kind": {
              "const": "openSettings"
            },
            "target": {
              "type": "string",
              "maxLength": 128
            }
          },
          "additionalProperties": false
        },
        {
          "type": "object",
          "required": [
            "kind",
            "component",
            "target"
          ],
          "properties": {
            "kind": {
              "const": "setVariant"
            },
            "component": {
              "type": "string",
              "maxLength": 64
            },
            "target": {
              "type": "string",
              "maxLength": 64
            }
          },
          "additionalProperties": false
        },
        {
          "type": "object",
          "required": [
            "kind",
            "target"
          ],
          "properties": {
            "kind": {
              "const": "setPreset"
            },
            "target": {
              "type": "string",
              "maxLength": 128
            },
            "layout": {
              "enum": [
                "chat",
                "code",
                "agent"
              ]
            }
          },
          "additionalProperties": false
        },
        {
          "type": "object",
          "required": [
            "kind",
            "target"
          ],
          "properties": {
            "kind": {
              "const": "toggleMode"
            },
            "target": {
              "type": "string",
              "maxLength": 160
            }
          },
          "additionalProperties": false
        },
        {
          "type": "object",
          "required": [
            "kind",
            "text"
          ],
          "properties": {
            "kind": {
              "const": "insertDraft"
            },
            "text": {
              "type": "string",
              "maxLength": 16000
            }
          },
          "additionalProperties": false
        },
        {
          "type": "object",
          "required": [
            "kind",
            "url"
          ],
          "properties": {
            "kind": {
              "const": "openExternal"
            },
            "url": {
              "type": "string",
              "format": "uri",
              "pattern": "^[Hh][Tt][Tt][Pp][Ss]?://"
            }
          },
          "additionalProperties": false
        },
        {
          "type": "object",
          "required": [
            "kind",
            "method"
          ],
          "properties": {
            "kind": {
              "const": "execute"
            },
            "method": {
              "type": "string"
            },
            "params": {}
          },
          "additionalProperties": false
        },
        {
          "type": "object",
          "required": [
            "kind"
          ],
          "properties": {
            "kind": {
              "const": "closeOverlays"
            }
          },
          "additionalProperties": false
        }
      ]
    },
    "slot": {
      "type": "object",
      "required": [
        "slot"
      ],
      "anyOf": [
        {
          "required": [
            "entry"
          ]
        },
        {
          "required": [
            "component"
          ]
        },
        {
          "required": [
            "action"
          ]
        }
      ],
      "allOf": [
        {
          "if": {
            "required": [
              "action"
            ]
          },
          "then": {
            "not": {
              "anyOf": [
                {
                  "required": [
                    "entry"
                  ]
                },
                {
                  "required": [
                    "component"
                  ]
                }
              ]
            }
          }
        }
      ],
      "properties": {
        "slot": {
          "type": "string"
        },
        "id": {
          "type": "string",
          "pattern": "^[a-z][a-z0-9-]{0,63}$"
        },
        "entry": {
          "type": "string"
        },
        "component": {
          "type": "string"
        },
        "title": {
          "type": "string"
        },
        "titleKey": {
          "type": "string"
        },
        "icon": {
          "type": "string"
        },
        "action": {
          "$ref": "#/$defs/action"
        },
        "declarative": {
          "type": "boolean"
        },
        "layouts": {
          "type": "array",
          "minItems": 1,
          "uniqueItems": true,
          "items": {
            "enum": [
              "chat",
              "code",
              "agent"
            ]
          }
        },
        "order": {
          "type": "integer",
          "minimum": 0,
          "maximum": 1000
        },
        "priority": {
          "type": "integer",
          "minimum": 0,
          "maximum": 1000
        },
        "key": {
          "type": "string",
          "maxLength": 64
        },
        "when": {
          "type": "object",
          "additionalProperties": {
            "type": [
              "string",
              "number",
              "boolean"
            ]
          }
        }
      },
      "additionalProperties": false
    },
    "view": {
      "type": "object",
      "required": [
        "id",
        "title"
      ],
      "anyOf": [
        {
          "required": [
            "entry"
          ]
        },
        {
          "required": [
            "component"
          ]
        }
      ],
      "properties": {
        "id": {
          "type": "string",
          "maxLength": 64
        },
        "title": {
          "type": "string",
          "maxLength": 120
        },
        "titleKey": {
          "type": "string"
        },
        "description": {
          "type": "string",
          "maxLength": 2000
        },
        "descriptionKey": {
          "type": "string"
        },
        "icon": {
          "type": "string"
        },
        "surface": {
          "enum": [
            "chat",
            "code",
            "agent",
            "global"
          ]
        },
        "location": {
          "enum": [
            "main",
            "sidebar"
          ]
        },
        "layouts": {
          "type": "array",
          "minItems": 1,
          "uniqueItems": true,
          "items": {
            "enum": [
              "chat",
              "code",
              "agent"
            ]
          }
        },
        "order": {
          "type": "integer",
          "minimum": 0,
          "maximum": 1000
        },
        "entry": {
          "type": "string"
        },
        "component": {
          "type": "string"
        }
      },
      "additionalProperties": false
    },
    "nav": {
      "type": "object",
      "required": [
        "id",
        "title",
        "icon",
        "page"
      ],
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^[a-z][a-z0-9-]{0,63}$"
        },
        "title": {
          "type": "string",
          "maxLength": 120
        },
        "titleKey": {
          "type": "string"
        },
        "icon": {
          "type": "string"
        },
        "page": {
          "type": "string",
          "maxLength": 64
        },
        "layouts": {
          "type": "array",
          "minItems": 1,
          "uniqueItems": true,
          "items": {
            "enum": [
              "chat",
              "code",
              "agent"
            ]
          }
        },
        "order": {
          "type": "integer",
          "minimum": 0,
          "maximum": 1000
        },
        "badge": {
          "type": [
            "string",
            "null"
          ],
          "maxLength": 24
        }
      },
      "additionalProperties": false
    },
    "variant": {
      "type": "object",
      "required": [
        "component",
        "id",
        "title",
        "recipe"
      ],
      "properties": {
        "component": {
          "type": "string",
          "maxLength": 64
        },
        "id": {
          "type": "string",
          "pattern": "^[a-z][a-z0-9-]{0,63}$"
        },
        "title": {
          "type": "string",
          "maxLength": 120
        },
        "layouts": {
          "type": "array",
          "minItems": 1,
          "uniqueItems": true,
          "items": {
            "enum": [
              "chat",
              "code",
              "agent"
            ]
          }
        },
        "recipe": {
          "type": "object",
          "additionalProperties": {
            "type": "string"
          }
        }
      },
      "additionalProperties": false
    },
    "preset": {
      "type": "object",
      "required": [
        "id",
        "title"
      ],
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^[a-z][a-z0-9-]{0,63}$"
        },
        "title": {
          "type": "string",
          "maxLength": 120
        },
        "layouts": {
          "type": "array",
          "minItems": 1,
          "uniqueItems": true,
          "items": {
            "enum": [
              "chat",
              "code",
              "agent"
            ]
          }
        },
        "tokens": {
          "type": "object",
          "properties": {
            "light": {
              "type": "object",
              "additionalProperties": {
                "type": "string",
                "maxLength": 300
              }
            },
            "dark": {
              "type": "object",
              "additionalProperties": {
                "type": "string",
                "maxLength": 300
              }
            }
          },
          "additionalProperties": false
        },
        "density": {
          "enum": [
            "compact",
            "comfortable",
            "spacious"
          ]
        },
        "variants": {
          "type": "object",
          "additionalProperties": {
            "type": "string"
          }
        },
        "css": {
          "type": [
            "string",
            "null"
          ],
          "maxLength": 200000
        }
      },
      "additionalProperties": false
    },
    "css": {
      "type": "object",
      "required": [
        "id",
        "file"
      ],
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^[a-z][a-z0-9-]{0,63}$"
        },
        "file": {
          "type": "string"
        },
        "layouts": {
          "type": "array",
          "minItems": 1,
          "uniqueItems": true,
          "items": {
            "enum": [
              "chat",
              "code",
              "agent"
            ]
          }
        },
        "order": {
          "type": "integer",
          "minimum": 0,
          "maximum": 1000
        }
      },
      "additionalProperties": false
    },
    "genui": {
      "type": "object",
      "properties": {
        "components": {
          "type": "array",
          "maxItems": 8,
          "items": {
            "$ref": "#/$defs/genuiComponent"
          }
        }
      },
      "additionalProperties": false
    },
    "genuiComponent": {
      "type": "object",
      "required": [
        "id",
        "title",
        "summary",
        "props",
        "render"
      ],
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^[a-z][a-z0-9-]{0,63}$"
        },
        "title": {
          "type": "string",
          "maxLength": 80
        },
        "summary": {
          "type": "string",
          "maxLength": 160
        },
        "props": {
          "type": "object",
          "maxProperties": 16,
          "additionalProperties": {
            "type": "object"
          }
        },
        "render": {
          "type": "object",
          "required": [
            "kind"
          ],
          "properties": {
            "kind": {
              "enum": [
                "trusted",
                "sandbox"
              ]
            },
            "component": {
              "type": "string",
              "maxLength": 64
            },
            "entry": {
              "type": "string"
            },
            "height": {
              "type": "integer",
              "minimum": 80,
              "maximum": 480
            }
          },
          "additionalProperties": false
        }
      },
      "additionalProperties": false
    },
    "panel": {
      "type": "object",
      "required": [
        "id",
        "title"
      ],
      "properties": {
        "id": {
          "type": "string",
          "maxLength": 64
        },
        "title": {
          "type": "string",
          "maxLength": 120
        },
        "titleKey": {
          "type": "string"
        },
        "icon": {
          "type": "string"
        },
        "entry": {
          "type": "string"
        },
        "component": {
          "type": "string"
        },
        "dock": {
          "enum": [
            "right"
          ]
        },
        "tab": {
          "type": "boolean"
        },
        "layouts": {
          "type": "array",
          "minItems": 1,
          "uniqueItems": true,
          "items": {
            "enum": [
              "chat",
              "code",
              "agent"
            ]
          }
        },
        "order": {
          "type": "integer",
          "minimum": 0,
          "maximum": 1000
        }
      },
      "additionalProperties": false
    },
    "command": {
      "type": "object",
      "required": [
        "id",
        "title",
        "action"
      ],
      "properties": {
        "id": {
          "type": "string",
          "maxLength": 64
        },
        "title": {
          "type": "string",
          "maxLength": 120
        },
        "titleKey": {
          "type": "string"
        },
        "description": {
          "type": "string",
          "maxLength": 500
        },
        "descriptionKey": {
          "type": "string"
        },
        "command": {
          "type": "string",
          "pattern": "^[a-z0-9][a-z0-9-]{0,31}$"
        },
        "keywords": {
          "type": "string",
          "maxLength": 500
        },
        "icon": {
          "type": "string"
        },
        "hotkey": {
          "type": "string",
          "maxLength": 80
        },
        "action": {
          "$ref": "#/$defs/action"
        }
      },
      "additionalProperties": false
    },
    "settingsTab": {
      "type": "object",
      "required": [
        "id",
        "title"
      ],
      "anyOf": [
        {
          "required": [
            "entry"
          ]
        },
        {
          "required": [
            "component"
          ]
        }
      ],
      "properties": {
        "id": {
          "type": "string",
          "maxLength": 64
        },
        "title": {
          "type": "string",
          "maxLength": 120
        },
        "titleKey": {
          "type": "string"
        },
        "icon": {
          "type": "string"
        },
        "order": {
          "type": "integer",
          "minimum": 0,
          "maximum": 1000
        },
        "entry": {
          "type": "string"
        },
        "component": {
          "type": "string"
        }
      },
      "additionalProperties": false
    },
    "theme": {
      "type": "object",
      "required": [
        "id",
        "name",
        "light",
        "dark"
      ],
      "properties": {
        "id": {
          "type": "string",
          "maxLength": 64
        },
        "name": {
          "type": "string",
          "maxLength": 120
        },
        "light": {
          "type": "object",
          "maxProperties": 64,
          "propertyNames": {
            "pattern": "^(--)?[a-z0-9-]+$"
          },
          "additionalProperties": {
            "type": "string",
            "maxLength": 64
          }
        },
        "dark": {
          "type": "object",
          "maxProperties": 64,
          "propertyNames": {
            "pattern": "^(--)?[a-z0-9-]+$"
          },
          "additionalProperties": {
            "type": "string",
            "maxLength": 64
          }
        }
      },
      "additionalProperties": false
    },
    "tool": {
      "type": "object",
      "required": [
        "name",
        "description"
      ],
      "properties": {
        "name": {
          "type": "string",
          "pattern": "^[a-z0-9][a-z0-9_]{0,31}$"
        },
        "description": {
          "type": "string",
          "minLength": 1,
          "maxLength": 2000
        },
        "parameters": {
          "type": "object",
          "required": [
            "type"
          ],
          "properties": {
            "type": {
              "const": "object"
            }
          }
        },
        "risk": {
          "enum": [
            "read",
            "network",
            "write",
            "shell"
          ]
        },
        "profiles": {
          "type": "array",
          "items": {
            "enum": [
              "chat",
              "code"
            ]
          },
          "minItems": 1
        },
        "timeoutSecs": {
          "type": "integer",
          "minimum": 1,
          "maximum": 600
        }
      },
      "additionalProperties": false
    },
    "promptSection": {
      "type": "object",
      "required": [
        "id",
        "file"
      ],
      "properties": {
        "id": {
          "type": "string",
          "maxLength": 64
        },
        "title": {
          "type": "string",
          "maxLength": 120
        },
        "file": {
          "type": "string"
        }
      },
      "additionalProperties": false
    },
    "provider": {
      "type": "object",
      "required": [
        "id",
        "name",
        "baseUrl",
        "models"
      ],
      "properties": {
        "id": {
          "type": "string",
          "maxLength": 64
        },
        "name": {
          "type": "string",
          "maxLength": 120
        },
        "shortName": {
          "type": "string",
          "maxLength": 40
        },
        "description": {
          "type": "string",
          "maxLength": 2000
        },
        "baseUrl": {
          "type": "string",
          "pattern": "^https://"
        },
        "consoleUrl": {
          "type": "string",
          "format": "uri"
        },
        "icon": {
          "type": "string",
          "maxLength": 256
        },
        "authHeader": {
          "type": "string",
          "maxLength": 64
        },
        "authPrefix": {
          "type": "string",
          "maxLength": 32
        },
        "headers": {
          "type": "object",
          "maxProperties": 16,
          "additionalProperties": {
            "type": "string",
            "maxLength": 256
          }
        },
        "endpoints": {
          "type": "object",
          "additionalProperties": {
            "type": "string"
          }
        },
        "models": {
          "type": "array",
          "minItems": 1,
          "items": {
            "type": "object",
            "required": [
              "id",
              "name"
            ],
            "properties": {
              "id": {
                "type": "string",
                "maxLength": 128
              },
              "name": {
                "type": "string",
                "maxLength": 120
              },
              "protocols": {
                "type": "array",
                "items": {
                  "const": "openai-chat"
                }
              },
              "contextWindow": {
                "type": "integer",
                "minimum": 1024
              },
              "maxOutput": {
                "type": "integer",
                "minimum": 1
              },
              "reasoning": {
                "type": "boolean"
              },
              "attachment": {
                "type": "boolean"
              }
            },
            "additionalProperties": false
          }
        }
      },
      "additionalProperties": false
    },
    "mode": {
      "type": "object",
      "required": [
        "id",
        "title"
      ],
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^[a-z][a-z0-9-]{0,31}$"
        },
        "title": {
          "type": "string",
          "maxLength": 80
        },
        "titleKey": {
          "type": "string",
          "maxLength": 160
        },
        "description": {
          "type": "string",
          "maxLength": 300
        },
        "descriptionKey": {
          "type": "string",
          "maxLength": 160
        },
        "icon": {
          "type": "string",
          "maxLength": 64
        },
        "profiles": {
          "type": "array",
          "minItems": 1,
          "items": {
            "enum": [
              "chat",
              "code"
            ]
          }
        },
        "prompt": {
          "type": "string",
          "maxLength": 8000
        },
        "promptFile": {
          "type": "string",
          "maxLength": 200
        },
        "tools": {
          "type": "object",
          "properties": {
            "add": {
              "type": "array",
              "maxItems": 32,
              "items": {
                "type": "string",
                "maxLength": 80
              }
            },
            "remove": {
              "type": "array",
              "maxItems": 32,
              "items": {
                "type": "string",
                "maxLength": 80
              }
            }
          },
          "additionalProperties": false
        },
        "writes": {
          "enum": [
            "allowed",
            "blocked"
          ]
        },
        "defaultOn": {
          "type": "boolean"
        }
      },
      "additionalProperties": false
    },
    "agentTemplate": {
      "type": "object",
      "required": [
        "id",
        "name"
      ],
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^[a-z][a-z0-9-]{0,31}$"
        },
        "name": {
          "type": "string",
          "maxLength": 80
        },
        "nameKey": {
          "type": "string",
          "maxLength": 160
        },
        "description": {
          "type": "string",
          "maxLength": 300
        },
        "descriptionKey": {
          "type": "string",
          "maxLength": 160
        },
        "role": {
          "type": "string",
          "maxLength": 80
        },
        "icon": {
          "type": "string",
          "maxLength": 64
        },
        "instructions": {
          "type": "string",
          "maxLength": 8000
        },
        "instructionsFile": {
          "type": "string",
          "maxLength": 200
        },
        "starters": {
          "type": "array",
          "maxItems": 8,
          "items": {
            "type": "string",
            "maxLength": 300
          }
        },
        "capabilities": {
          "type": "object",
          "properties": {
            "web_search": {
              "type": "boolean"
            },
            "webSearch": {
              "type": "boolean"
            },
            "file_access": {
              "type": "boolean"
            },
            "fileAccess": {
              "type": "boolean"
            },
            "code_execution": {
              "type": "boolean"
            },
            "codeExecution": {
              "type": "boolean"
            },
            "shell_execution": {
              "type": "boolean"
            },
            "shellExecution": {
              "type": "boolean"
            },
            "delegation": {
              "type": "boolean"
            },
            "automation": {
              "type": "boolean"
            },
            "shared_memory": {
              "type": "boolean"
            },
            "sharedMemory": {
              "type": "boolean"
            },
            "skills_write": {
              "type": "boolean"
            },
            "skillsWrite": {
              "type": "boolean"
            },
            "create_agents": {
              "type": "boolean"
            },
            "createAgents": {
              "type": "boolean"
            },
            "computer_use": {
              "type": "boolean"
            },
            "computerUse": {
              "type": "boolean"
            },
            "screen_capture": {
              "type": "boolean"
            },
            "screenCapture": {
              "type": "boolean"
            },
            "browser_use": {
              "type": "boolean"
            },
            "browserUse": {
              "type": "boolean"
            },
            "docker_execution": {
              "type": "boolean"
            },
            "dockerExecution": {
              "type": "boolean"
            },
            "skills": {
              "type": [
                "array",
                "null"
              ],
              "items": {
                "type": "string"
              }
            },
            "tools": {
              "type": [
                "array",
                "null"
              ],
              "items": {
                "type": "string"
              }
            },
            "mcp_servers": {
              "type": [
                "array",
                "null"
              ],
              "items": {
                "type": "string"
              }
            },
            "mcpServers": {
              "type": [
                "array",
                "null"
              ],
              "items": {
                "type": "string"
              }
            },
            "composio": {
              "type": "boolean"
            }
          },
          "additionalProperties": false
        },
        "permissionMode": {
          "enum": [
            "read_only",
            "edit",
            "autonomous",
            "review"
          ]
        }
      },
      "additionalProperties": false
    },
    "sidebarTab": {
      "type": "object",
      "required": [
        "id",
        "title",
        "sidebars"
      ],
      "anyOf": [
        {
          "required": [
            "entry"
          ]
        },
        {
          "required": [
            "component"
          ]
        }
      ],
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^[a-z][a-z0-9-]{0,63}$"
        },
        "title": {
          "type": "string",
          "maxLength": 80
        },
        "titleKey": {
          "type": "string",
          "maxLength": 160
        },
        "icon": {
          "type": "string",
          "maxLength": 64
        },
        "sidebars": {
          "type": "array",
          "minItems": 1,
          "items": {
            "enum": [
              "chat",
              "code",
              "agent"
            ]
          }
        },
        "entry": {
          "type": "string",
          "maxLength": 200
        },
        "component": {
          "type": "string",
          "maxLength": 64
        },
        "order": {
          "type": "integer",
          "minimum": 0,
          "maximum": 1000
        },
        "badge": {
          "type": "string",
          "maxLength": 24
        }
      },
      "additionalProperties": false
    },
    "artifactViewer": {
      "type": "object",
      "required": [
        "id",
        "title",
        "mimeTypes"
      ],
      "anyOf": [
        {
          "required": [
            "entry"
          ]
        },
        {
          "required": [
            "component"
          ]
        }
      ],
      "properties": {
        "id": {
          "type": "string",
          "maxLength": 64
        },
        "title": {
          "type": "string",
          "maxLength": 120
        },
        "titleKey": {
          "type": "string"
        },
        "priority": {
          "type": "integer",
          "minimum": 0,
          "maximum": 1000
        },
        "mimeTypes": {
          "type": "array",
          "minItems": 1,
          "items": {
            "type": "string",
            "maxLength": 120
          }
        },
        "entry": {
          "type": "string"
        },
        "component": {
          "type": "string"
        }
      },
      "additionalProperties": false
    }
  }
}
```
<!-- END GENERATED:manifest-schema -->

## Validation rules

- `schemaVersion` and `apiVersion` are `1` or `2`. `apiVersion: 2` requires
  `schemaVersion: 2`. Prefer v2 for everything new.
- `id` is lowercase ASCII, at least two segments separated by `.` or `-`, at
  most 128 characters. Reserved namespaces are rejected. Use a reverse-domain
  or publisher-product id (`com.acme.notes`).
- `name` is 1–80 characters. `description` is at most 4,000 characters.
  `version` is SemVer. `engines.zylara` is a semver range; `>=0.10.0 <1.0.0` is
  the safe default.
- `publisher.id` matches `^[A-Za-z0-9._-]+$` (max 64); `publisher.name` is
  1–120; `publisher.keyId` is at most 120 and must match the studio signature.
  Do not edit the publisher block created by `plugin_studio init`.
- `permissions` is unique, at most 64 entries. Scoped permissions require a
  scope: `ui.slot:<slot>`, `ui.override:<component>`, `net:<host>`,
  `fs.read:<glob>`, `fs.write:<glob>`, `events:<scope>`. Unknown permissions are
  rejected. Trusted-only permissions require `runtime.ui: "trusted"` and
  `"trusted": true`.
- `runtime.ui` is `none`, `declarative`, `sandbox` or `trusted`.
  `runtime.backend.kind` is only `js`; its `entry` is package-relative.
  `runtime.entry` is the trusted `main.js` evaluated by the host.
- In v2, `layouts` is required on views, nav, panels, slots, variants, presets and
  CSS; use a non-empty subset of `chat`, `code`, `agent`. Omit it only for
  contributions that explicitly allow all layouts.
- Slots: `slot` must exist in the contract and accept the chosen mode. A slot
  needs exactly one of `entry`, `component` or `action` (except declarative flag
  rules). `key` is required for keyed slots and forbidden otherwise. `when`
  only uses props declared by the slot. `component` is trusted-only; sandbox
  entries are package-relative HTML.
- `views`: `surface` is `chat`, `code`, `agent` or `global`; `location` is
  `main` or `sidebar`; v2 uses `layouts`. A view needs `entry` (sandbox) or
  `component` (trusted).
- `nav`: requires `id`, `title`, `icon`, `page`; `page` must be a view id in the
  manifest or a host page from the generated table. `badge` is at most 24
  characters.
- `panels`: `dock` is `right`; `tab: true` adds a dock tab, `tab: false` takes
  over the dock. A panel needs `entry` or `component`.
- `commands`: `command` is optional and matches
  `^[a-z0-9][a-z0-9-]{0,31}$`; ids are unique. `hotkey` requires the `hotkeys`
  permission and has 1–64 characters, at least one modifier and a supported key.
- `settingsTabs`: needs `entry` or `component`; `ui.settings` permission.
- `themes`: light/dark token maps; only allowlisted theme tokens. Invalid token
  names or values are rejected. `ui.theme` permission.
- `variants`: `component` must be a component id in the generated table with
  variants; `recipe` keys/values must use the style recipe enums. `ui.variant`.
- `presets`: `density` is `compact`, `comfortable` or `spacious`; tokens use
  the theme allowlist; `variants` only references components with variants;
  `css` requires `ui.css.global` and is limited to 200,000 characters.
  `ui.preset`.
- `css`: `file` is package-relative; `ui.css.global`; `order` 0–1000.
- `genui.components`: max 8, unique ids, props max 16, schema max 8 KiB,
  `render.kind` is `sandbox` (entry) or `trusted` (component +
  `unsafe.renderer`), height 80–480.
- `tools`: inline array or package-relative JSON file (max 256 KiB). Tool names
  match `^[a-z0-9][a-z0-9_]{0,31}$`; `risk` is `read`, `network`, `write` or
  `shell`; `profiles` is a non-empty subset of `chat`, `code`; timeout 1–600 s.
  Requires `agent.tools`.
- `promptSections`: package-relative `file`; requires `agent.prompt`; each
  section is capped by the contract prompt limits.
- `skills`: package-relative skill directories; requires `agent.skills`.
- `locales`: package-relative locale directories; `locales/{en,pt-BR,es,zh-CN,fr,ru}.json`.
- `providers`: `baseUrl` must be HTTPS; at least one model; model ids/names
  non-empty; only `openai-chat` protocol; `providers` permission.
- `artifactViewers`: unique ids, non-empty MIME types, `entry` (sandbox) or
  `component` (trusted); `ui.artifact`.
- Paths are relative, use `/`, max 240 characters, no `..`, absolute paths,
  drive letters, ADS, symlinks or reserved Windows names.
- Limits are enforced by the generated table and the package reader: package
  bytes, trusted bytes, file count, unpacked bytes, UI contributions, prompt,
  KV, data, logs, network, RPC and tool results.

## Action kinds

Every action has `kind`; the host rejects unknown fields:

| Kind | Required fields | Notes |
|---|---|---|
| `openView` | `target` | View id in this plugin |
| `openPage` | `target` | Optional `layout` |
| `openPanel` | `target` | Panel id |
| `openPanelTab` | `target` | Optional `layout` |
| `setLayout` | `target` | `chat`, `code`, `agent` |
| `openSettings` | none | Optional `target` settings tab |
| `setVariant` | `component`, `target` | Component must exist with variants |
| `setPreset` | `target` | Optional `layout` |
| `insertDraft` | `text` | Requires `chat.write`; max 20,000 chars |
| `openExternal` | `url` | Must be `http(s)` |
| `execute` | `method` | Optional `params`; max 64 KiB |

A slot may mix `action` with neither `entry` nor `component`. Do not combine
`action` with UI entries.

## Validation errors

`PLUGIN_INVALID: ...`, `PLUGIN_UNSIGNED`, `PLUGIN_ALREADY_INSTALLED`,
`PLUGIN_VERSION_CONFLICT`, `PLUGIN_PERMISSION_DENIED`, `PLUGIN_NOT_ACTIVE`,
`PLUGIN_QUOTA_*`, `PLUGIN_PACKAGE_*`, `PLUGIN_STUDIO_*`. Use the exact error as
feedback, reload this skill and fix the manifest; never invent a workaround.
