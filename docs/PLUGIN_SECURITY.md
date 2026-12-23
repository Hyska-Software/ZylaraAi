# Plugin security model

## Boundaries

- **Declarative**: manifest only; nothing executes in the host.
- **Sandboxed**: iframe `sandbox="allow-scripts"` without `allow-same-origin`,
  `allow-popups`, `allow-forms` or `allow-top-navigation`. Separate origin via
  the `zplugin` protocol; per-response CSP; no directory listing; assets only from
  the active version.
- **Trusted**: JavaScript in the main webview, by definition with the app's
  privileges. Requires `pluginAllowTrusted`, the `unsafe.renderer` permission and
  extra consent. It is not a sandbox; the signature identifies the publisher, it
  does not prove security.

No generic `invoke` is exposed. The iframe only talks to `plugin_rpc`, which
checks grants persisted in Rust and audits each capability.

## Packages

- ZIP without symlinks, `..`, absolute paths, ADS (`:`), Windows reserved names,
  case-insensitive collisions or special entries.
- Package/file/uncompressed-bytes/prompt/KV/network/RPC/tool limits defined in
  the contract; compression ratio (100:1) and per-file size (20 MiB) are checked
  **before** inflating, so a ZIP bomb fails without a memory spike.
- Extraction in staging and atomic swap with the live version (`.old` kept until
  the DB confirms); rollback on failure.
- Ed25519 signature over the canonical digest of the files (not the ZIP bytes);
  rollback re-verifies the previous version's signature and boot compares the
  digest of active packages against the recorded hash.
- Pinned publisher/registry keys; the **registry** key is pinned by URL
  (`keyId` or key material change rejected with `PLUGIN_REGISTRY_KEY_CHANGED` on
  normal refreshes; explicit rotation requires the `rotate_plugin_registry_key`
  confirmation and full validation; a revoked key blocks).
  Publisher rotation requires typed consent and revokes the previous key after
  installing.
- Package reader limits: 50 MiB package / 200 MiB trusted, 20 MiB single file,
  100:1 compression ratio, 2000 files; package/unpacked limits are enforced
  before extraction (ratio and declared size checked before inflating). Signing
  material (`*.key`, `publisher.pem`) is rejected.
- Fail-closed consent: without an explicit permission list the plugin installs
  disabled with zero grants; `fs.*:*`, `ui.slot:*` and `ui.override:*` are not
  valid grants.

## Network

`net.request` requires a `net:<host>` grant (exact host; `net:*.domain.com` unlocks the
declared subdomain family), HTTPS (HTTP only in developer mode),
blocks localhost/loopback/private/link-local/metadata, resolves DNS and revalidates
each redirect (max 3), applies a timeout, limits the body and strips `set-cookie`,
`authorization` and `www-authenticate` from the response. Credentials only enter via
mediated `secretRef`; the value never returns to the plugin.

## Files

`fs.read/write/list` require globs `fs.read:<glob>`/`fs.write:<glob>`, reject
relative paths, canonicalize the path (symlink/`..`) and only then compare
it with the glob. Read 10 MiB, write 2 MiB, listing 500 entries.

## Secrets

`secrets.json` stores `plugin:<id>:<key>`. The renderer never receives the value;
`secrets.has/names` only expose existence/names. `secrets.use` injects the secret
into a `net.request` header; `secrets.read` is trusted-only, returns the value
only to trusted plugins with the granted permission and goes through normal
auditing (`plugin_audit`, params digest — never the value).

## Reserved permissions

`reservedPermissions` lists capabilities published in the contract that this host
**does not** implement (`process.spawn`, `dialog`). A manifest that declares them is
rejected with `PLUGIN_PERMISSION_RESERVED`, instead of receiving a permission without an
API. The renderer also only applies contributions whose permission is granted
(`pluginHasPermission`), so revoking a permission turns off the surface.

## New surfaces

- `ui.sidebar` (content tabs in the sidebar) and `ui.genui` (generative UI
  components) are low/medium: they never execute code in the host without a sandbox or
  trusted lane.
- `agent.modes` can inject instructions and change the turn's tool catalog;
  a mode with `writes: "blocked"` hides mutating tools in the catalog **and** in the
  prompt. Mode state lives in the backend (`code_events`), never in the renderer
  payload.
- `agent.templates` can only **restrict** capabilities (deny-only); creating the
  agent remains an explicit act in the editor.
- `providers` does not accept declarative credentials: headers `authorization`,
  `cookie` and `host` are rejected in the manifest; the key enters through the
  normal form and stays in `secrets.json`.
- `chat.write` is mediated by `chat.draft` (the backend emits the text and the host
  applies it to the composer); the plugin never writes to the DOM. `chat.read`,
  `chat.list` and `chat.draft` are bound to the conversation currently selected
  in the host, so a plugin cannot enumerate or read other conversations.

## Safe mode and crash loop

Before loading contributions, the manager writes `plugin-boot.json`. The renderer
calls `plugin_runtime_ready` after mounting the host; if the marker survives, the
next boot enters safe mode. `--safe-mode`/`--disable-plugins` also turn off third-party.
Safe mode never erases plugins, data or secrets.

## Audit

Every privileged capability generates `plugin_audit` (decision + params digest) and
tool calls generate `plugin_tool_calls`. Logs go through a per-plugin limit and
are redacted when they contain known secrets.

Uninstalling erases the plugin's logs, settings and KV, but **preserves `plugin_audit`**:
it stores only decision + digest (never values), and is the trail needed to
explain what the plugin did while it was installed.

## Revoked versions

The signed registry can revoke a version (`revoked[]`). The revocation is
persisted in `plugin_revocations` on the first refresh that sees it, even when the
plugin is not installed; as a result `set_enabled` and `rollback` respond
`PLUGIN_REVOKED` and the version cannot come back by user action. Updating to a
non-revoked version continues normally.
