# __PLUGIN_NAME__

Generated sandboxed plugin.

1. Edit `manifest.json`, `ui/page.html`, `backend/index.html` and
   `skills/example/SKILL.md`.
2. Enable **Settings → Plugins → Developer mode** and use **Load unpacked**
   (or `node ../../scripts/plugin/cli.mjs dev .`).
3. Build a signed package:
   `node ../../scripts/plugin/cli.mjs build . __PLUGIN_ID__.zplugin --key META-INF/publisher.pem --publisher __PUBLISHER_ID__`
4. Verify it with `node ../../scripts/plugin/cli.mjs verify __PLUGIN_ID__.zplugin`.

Plugins (schema v2 / API v2) are scaffolded with `node scripts/plugin/cli.mjs init <dir> <id>`
(which refuses to overwrite a non-empty folder, generates the manifest, UI,
backend, skill, `.gitignore` and a fixture key pair), then packed/verified:

```bash
pnpm plugin:create <folder> <plugin.id>
node ../../scripts/plugin/cli.mjs dev .
node ../../scripts/plugin/cli.mjs build . __PLUGIN_ID__.zplugin --key META-INF/publisher.pem --publisher __PUBLISHER_ID__
node ../../scripts/plugin/cli.mjs verify __PLUGIN_ID__.zplugin
```

`.gitignore` excludes `META-INF/publisher.pem`, `META-INF/*.pub` and `*.zplugin`.
`META-INF/publisher.pem` is a local test key. Never publish or commit it for a
real plugin; rotate keys with the publisher flow before using the public store.
