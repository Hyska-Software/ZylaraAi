# Plugin SDK

The reference SDK lives in `packages/plugin-sdk`. The contract is generated from
`data/plugin-contract.json` by `pnpm plugin:contract`; the host runtime is the
source of truth for slots, permissions and limits.

`pnpm plugin:create <folder> <plugin.id>` generates a complete sandboxed plugin
(manifest, view, slot, backend, skill, locale and Ed25519 test key) from
`packages/create-zylara-plugin`. The resulting package installs in the app after
`pnpm plugin:build`/`pnpm plugin:sign` and `pnpm plugin:verify`.

## Lifecycle of a sandboxed plugin

1. The iframe loads a page from the package at `zplugin`/`zplugin.localhost`.
2. `<script src="/@zylara/sdk.js"></script>` installs `window.ZylaraPlugin`.
3. The host sends `init` with the theme, locale, translation bundle and context.
4. The plugin calls `onTool` to expose tools and `rpc` for mediated capabilities.

```js
ZylaraPlugin.on('init', ({ context }) => {
  console.log(context.conversationId);
  ZylaraPlugin.resize();
});

ZylaraPlugin.onTool(async ({ tool, arguments: args }) => {
  if (tool === 'lookup') {
    const response = await ZylaraPlugin.rpc('net.request', {
      url: `https://api.example.com/items?q=${encodeURIComponent(args.query)}`,
    });
    return { content: response.body, summary: `${response.status}` };
  }
  throw new Error(`unknown tool: ${tool}`);
});
```

`onTool` receives all of the plugin's tools; the local name is in `tool`. The hidden
backend starts on demand. Use `ZylaraPlugin.rpc('storage.set', …)` to
persist state and `ZylaraPlugin.t('key', 'fallback')` for i18n. To navigate
between the plugin's own contributions use `ZylaraPlugin.openView(id)`,
`openPanel(id)` and `closeOverlays()` (there is no API to open another plugin's views).

`PluginUiApi` (the sandbox `ZylaraPlugin.ui` surface) exposes `openPage`,
`openPanelTab`, `closePanelTab`, `toast` and `setBadge`. `setLayout` and
`openSettings` are **not** part of the sandbox API: `runPluginHostAction`
rejects them with `PLUGIN_HOST_ACTION_DENIED` even though the virtual SDK
script contains the methods. Trusted main-webview code uses
`PluginTrustedUiApi` / `PluginTrustedHost` (adds `setLayout`, `openSettings`,
`inspect` and registration methods).

A tool can return `presentation` with `{ kind: 'genui', source }`. The host
validates `source` with the same GenUI contract as the Chat before rendering; an
invalid block becomes a tool error and does not break the timeline.

## Themes in the iframe

The host sends CSS tokens (`--background`, `--surface`, `--foreground`,
`--foreground-muted`, `--border`, `--accent`, `--radius-*`, `--font-*`) in
`init` and on every theme change. Use them directly; do not assume host colors.
`prefers-reduced-motion` is reflected in `html[data-reduce-motion="true"]`.

## Trusted

Trusted does not use an iframe. `runtime.entry` is evaluated in the main webview with a
`host` object; register React components/tools/handlers and clean everything up in
`deactivate`. See `plugins/fixtures/trusted-demo/main.js`.

```js
host.registerPlugin({
  activate(host) {
    host.registerView('lab', function Lab() {
      return host.react.createElement('div', null, 'Hello');
    });
    host.registerToolHandler('echo', ({ arguments: args }) => ({
      content: String(args.text ?? ''),
    }));
    host.addGlobalCss('.my-plugin { color: var(--accent); }');
  },
  deactivate() {},
});
```

Errors from a trusted plugin isolate the contribution and disable the plugin after 3
failures. Shared React avoids two copies of React and invalid hooks.
The `host.stores.{ui,app,chat}` bridge exposes `getState/setState/subscribe` only
to the trusted lane; sandboxed code never receives these objects. The typed
`PluginTrustedHost` covers the documented subset (`host.ui`, registrations,
`host.on`, `host.rpc`, `host.notify`, `host.log`). Listeners use
`host.on('layout/changed', …)`; there is no `host.events` namespace.

## Types

`packages/plugin-sdk/src/contract.generated.ts` contains `PLUGIN_API_VERSION`,
`SLOT_IDS`, `COMPONENT_IDS`, `PERMISSION_IDS`, `UNSCOPED_PERMISSION_IDS`,
`SCOPED_PERMISSION_IDS`, `RESERVED_PERMISSION_IDS` and `PLUGIN_LIMITS`. Keep the
manifest in sync with the contract; the backend rejects unknown ids/slots/
permissions.

`packages/plugin-sdk/src/index.ts` types the contributions:

| Type | `contributes` | Notes |
|---|---|---|
| `ModeContribution` | `modes` | `prompt`/`promptFile`, `profiles`, `tools.add/remove`, `writes`, `defaultOn`; permission `agent.modes` |
| `AgentTemplateContribution` | `agentTemplates` | deny-only capabilities, `permissionMode`; permission `agent.templates` |
| `SidebarTabContribution` | `ui.sidebarTabs` | `sidebars`, `entry`/`component`, `order`, `badge`; permission `ui.sidebar` |
| `ProviderContribution` | `providers` | `icon`, `authHeader`, `authPrefix`, `headers` (no credentials); permission `providers` |

`PluginPermission` is derived from `UNSCOPED_PERMISSION_IDS` (the contract
permissions with `scoped: false`) plus the scoped templates `ui.slot:<slot>`,
`ui.override:<component>`, `events:<scope>`, `net:<host>`, `fs.read:<glob>` and
`fs.write:<glob>`. Bare scoped bases (`ui.slot`, `ui.override`, `fs.read`,
`fs.write`, `net`, `events`) are not assignable: Rust rejects them and validates
the scope (existing non-reserved id, host, absolute glob or declared event
scope). `--allow-high-risk`/`--allow-binaries`/`--allow-suspicious` are review
flags, not SDK permissions. `ReservedPermission` lists what the host publishes but **does not**
implement (`process.spawn`, `dialog`) — declaring one of those fails with
`PLUGIN_PERMISSION_RESERVED`.

`Manifest` includes the official fields `description`, `author`, `homepage`,
`icon`, `engines`, `trusted`, `publisher.keyId`/`homepage`, `contributes` and
`runtime` (`entry` accepts `string | null`; a trusted runtime requires a string
entry and `trusted: true`).

`PluginInit` mirrors the `init` message the frame receives: `type`, `pluginId`,
`locale`, `theme`, `localeBundle`, `context`, `kind` and optional `slot` /
`layout` context (the host sends `slot` and `layout` in the same message).

`plugins/fixtures/modes-demo` is the runnable example: two modes (`review` with
`promptFile` + `writes: "blocked"`, `deep-dive` inline) and an agent template
`reviewer` with `permissionMode: "read_only"`. Each mode also appears as a slash
command (`/<modeId>`, or `/<plugin-slug>-<modeId>` in case of collision), and the
template sent to the backend carries `template: { pluginId, templateId }`, audited
as `agent.template`.

`plugins/fixtures/surfaces-demo` covers the UI layer: wraps `code.workbench`,
replaces `settings.page` and injects a row into `palette.actions` — the acceptance
script for "any UI change".
