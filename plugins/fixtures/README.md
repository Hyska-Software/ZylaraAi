# Plugin fixtures

All fixture manifests use schema v2 / API v2 and are signed with the test keys
under `*/META-INF/publisher.pem` (`keyId: acme-fixture-2026`, publisher `acme`).

- `sandbox-demo/` → `sandbox-demo-1.2.0.zplugin`: slots, view, right panel,
  commands (including `mod+shift+n`), declarative theme, tools
  (`list_notes`/`save_note`), prompt section, skill, artifact viewer, locales and
  hidden backend iframe.
- `trusted-demo/` → `trusted-demo-1.0.0.zplugin` (manifest version 1.1.0):
  main-webview React view/panel, `chat.welcome` override, `layout.shell` wrapper,
  global CSS, tool handler, `ping` command handler (`commands` +
  `ui.command`), `host.on('layout/changed', …)` listener and declarative
  provider (`trusted-gateway`).
- `provider-demo/` → `provider-demo-1.0.0.zplugin`: declarative OpenAI-compatible
  provider (`plugin__com_acme_gateway__gateway`, schema v2).
- `modes-demo/` → `modes-demo-1.0.0.zplugin`: harness modes and an agent
  template (`agent.modes`, `agent.templates`).
- `surfaces-demo/` → `surfaces-demo-1.0.0.zplugin`: trusted `code.workbench`
  wrapper, `settings.page` replacement and declarative `palette.actions` slot.
- `registry.json`: signed local registry pointing at all five packages with
  relative URLs. Each entry derives `minAppVersion` from `engines.zylara`
  (`0.10.0` for sandbox/trusted/provider, `0.12.0` for modes/surfaces). Use it in
  developer mode (Settings → Plugins → registry URL = this file path) to
  exercise Discover/Updates.
- `registry-fixture.pem`, `*/META-INF/publisher.pem`: **test-only** signing keys.
  They are excluded from packages and must never be reused for a real publisher.
  Every package is verified with `node scripts/plugin/cli.mjs verify <file>` and
  reviewed with `node scripts/plugin/review.mjs <file>` (use
  `--allow-high-risk` only after manual review of trusted/high-risk fixtures).

Rebuild everything:

```bash
pnpm plugin:fixtures
```

Verify the committed packages/registry without rewriting them (used in CI):

```bash
node scripts/plugin/build-fixtures.mjs --check
```

Install manually from Zylara → Plugins → Install file. For the trusted fixture,
also enable Settings → Plugins → Allow trusted plugins and leave safe mode.
