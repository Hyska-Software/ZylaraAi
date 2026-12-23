# Zylara

AI desktop chat built with **Tauri 2 + React 19 + Tailwind CSS 4**, using **OpenCode Go**, **OpenCode Zen**, **OpenAI** (ChatGPT plan via "Sign in with ChatGPT" or API key) and **Anthropic** (official API, API key) as providers.

![status](https://img.shields.io/badge/status-complete-6446fb)

## Features

- **Streaming conversations** in real time, with a thinking space that shows the agent's steps (reasoning, searches, pages read and files created) in a collapsible timeline.
- **Model and thinking mode selection** per model (effort, token budget or off), with a catalog of 160+ models from the OpenCode, OpenAI and Anthropic providers.
- **ChatGPT plan login**: "Continue with ChatGPT" (official OAuth, Sign in with ChatGPT) uses your account's plan for eligible requests — no API key; the model list is your account's, with a "ChatGPT plan" badge and a link to manage usage. The OpenAI API key remains available as an alternative.
- **Document analysis**: PDF, DOCX, XLSX/CSV, PPTX, text/code and images (vision).
- **Web search** with source citations: chips in the message (up to 8) and the full list in the sources side panel, with page reading.
- **File creation** (artifacts) with compact cards in the chat, a full list in the side panel and native "Save as…" — Markdown, HTML, SVG, CSV, JSON and code.
- **Code execution (opt-in)**: the agent writes and runs Python/Node scripts in an isolated workspace (timeout, limits and cancellation) and delivers the generated files as artifacts — PDF, DOCX, XLSX, PPTX, images, audio/video and ZIP.
- **Artifact library for the agent**: the model searches the **user's library (all conversations, including files uploaded through the Library page)** — name, conversation title and textual content, without accents — and reads any file as context in later turns, with text extraction from PDF/DOCX/XLSX/PPTX, image metadata/structure, ZIP and media, and pagination; the timeline shows the search and the read, and each result reports the source conversation.
- **Library page**: sidebar item above Skills that shows **all your files** (created by the agent in any conversation and uploaded by you) in grid or list view, with search, filters (favorites, images, documents, code, media), sorting, image thumbnails, preview by type, favorite, rename, "Save as…", open and delete. Uploaded files are available to the agent as context.
- **Local skills**: Markdown instructions (`SKILL.md`) with ready-made scripts (stdlib) that guide the agent when generating each format; you can add your own skills in the data folder.
- **Detection of skills from other agents**: automatically reads the default repositories — `~/.agents/skills`, `~/.codex/skills`/`CODEX_HOME`, `~/.claude/skills` and `~/.config/opencode/skills`/XDG — read-only, with the origin shown in the UI and an option to disable it.
- **Skills management**: sidebar item opens the panel to view, enable/disable and delete skills (the item can be hidden in Settings → Tools).
- **Generative UI in the chat**: the model writes components (cards, tables, charts, timelines, tabs…) that are rendered safely.
- **Artifacts in a side panel** with **list** (all generated artifacts, in compact cards) and **preview** modes by type: PDF (pdf.js, pages/zoom), DOCX (sandboxed HTML), XLSX (sheets + grid), PPTX (slides), **images** (PNG/JPEG/GIF/WebP/AVIF/BMP/ICO with zoom/pan/transparency and converted TIFF), **audio/video** with the native player, **ZIP** with entry listing, **rendered Markdown**, **JSON as a tree**, **CSV/TSV** with detected delimiter, **code with syntax highlighting** in 30+ languages and **hexdump** for binaries. Above 4 artifacts in one response, the chat shows the first ones and a **+ View all** button that opens the list.
- **Local history** (SQLite), search, pin, rename, export.
- **UI/UX** inspired by ChatGPT: sidebar, floating composer, command palette, light/dark themes, shortcuts.

## Screenshots

| Welcome | Model picker |
| --- | --- |
| ![Welcome](docs/screenshots/01-welcome.png) | ![Model picker](docs/screenshots/02-model-picker.png) |

| Web search with citations | Reasoning + markdown |
| --- | --- |
| ![Web search](docs/screenshots/03-web-search.png) | ![Reasoning](docs/screenshots/04-reasoning.png) |

## Requirements

- Node.js 20+ and pnpm
- Rust (MSVC toolchain on Windows)
- WebView2 (Windows 10/11)
- An API key from the [OpenCode Console](https://opencode.ai/console) (Go or Zen). The existing OpenCode CLI key is detected automatically.
- For OpenAI: an eligible ChatGPT account (the **Continue with ChatGPT** button in Settings → Providers, no API key) **or** an `sk-…` platform API key.
- For Anthropic: an `sk-ant-…` API key from the [Claude Console](https://platform.claude.com/settings/keys) (the official API is pay-as-you-go; it does not use a subscription). The `ANTHROPIC_API_KEY` environment variable is also detected.
- **Optional**: Python 3.9+ (and/or Node) for code execution. Skill helpers use only the stdlib; packages such as `python-docx`, `openpyxl` and `Pillow` improve the result when installed (the Settings → Tools screen shows the detected environment).

## Development

```bash
pnpm install
pnpm app:dev        # Tauri + Vite with HMR
```

Local version (interactive, no build) — all platforms use the same version:

```powershell
.\scripts\bump-version.ps1          # patch/minor/major/custom menu
.\scripts\bump-version.ps1 -Minor   # shortcut
```

Updates `package.json`, `src-tauri/Cargo.toml`, `src-tauri/tauri.conf.json`,
`src/lib/appVersion.ts` and `src-tauri/Cargo.lock`. The cross-platform equivalent
is `pnpm version:set 0.2.0`.

Brand vectors and icons (from `assets/Zylara_Logo.svg`):

```bash
pnpm brand
```

Regenerates `public/brand/*.svg`, the `app-icon.png` master, `src-tauri/icons`
with a transparent background on Windows/Linux and the macOS `icon.icns` with the
light-graphite tile. It also rewrites the typed layers of the symbol used by the
active theme in `src/components/chat/brandMarkArt.ts`
(`node scripts/build-brand.mjs --skip-icons` regenerates only the vectors and that module).

Production build and installer (single script, always with the latest build):

```bash
pnpm installer                 # detects the current platform
pnpm installer --dry-run       # validates version, git and assets without compiling
```

On Windows, `.\scripts\build-windows.ps1` performs the Windows-only release (like the
CI `windows` job): installs from the lockfile, requires a clean tree and generates the
installer in `release/<version>/windows-<arch>/`. Tests are skipped by
default; use `-RunTests` to run the full suite, `-AllowDirty` for an
uncommitted tree and `-DryRun` to validate without compiling.

Output in `release/<version>/`: `Zylara-Setup-<version>-windows-x64.exe` on
Windows; `.dmg` on macOS; `.deb`/`.rpm`/`.AppImage` on Linux, with
`SHA256SUMS.txt` and `release.json`. Linux x64 and macOS arm64 also get
`Zylara-install-<version>-linux-x64.sh`/`Zylara-install-<version>-macos-arm64.sh`,
which install per user into `~/.local/opt/zylara/Zylara.AppImage` and
`~/Applications/Zylara.app`. The Windows installer has its own UI
(dark), per-user or all-users scope, shortcuts, update, uninstall and
optional data removal. The installation also brings the uninstaller
(`Uninstall Zylara.exe`, same UI, English by default) into the app folder,
with an entry in Apps and features and a Start Menu shortcut; macOS and
Linux use the native formats (or the managed script). Details, flags and
signing: [`docs/INSTALLER.md`](docs/INSTALLER.md).

Production release: a push to `main` with a new version in `package.json`
triggers `.github/workflows/installer.yml` automatically. The workflow builds
Windows and Linux, creates the `v<version>` tag and publishes the release (the macOS
release job is temporarily disabled in the workflow). A push without a version bump
compiles nothing (the same version is ignored); a lower version fails.
It can also be run manually in **Actions → Release** (input `draft`,
useful for republishing the same version). Release descriptions are extracted from
the matching version section in the root [`CHANGELOG.md`](CHANGELOG.md).

The installed app automatically checks those releases (on open and every hour
while it is open) and shows a notice in the title bar when there is a newer
stable version. The download is verified by SHA-256 and the installation uses the
platform installer, always with confirmation — on Windows, the app closes and the
Zylara wizard opens to complete the installation. On Linux
x64/macOS arm64, an installation made by the managed script shows **Install and
restart** after the verified download; the app closes, replaces its own
payload and reopens. Closing the app, restarting or downloading without clicking does not install.
Manual installations keep opening the DMG/package. The
manual check lives in **Settings → About → Updates**. Details:
[`docs/INSTALLER.md`](docs/INSTALLER.md) §9.

Executable only (no installer):

```bash
pnpm tauri build --no-bundle   # src-tauri/target/release/zylara.exe
```

## Tests

The project is verified by automated tests (TDD), with no UI automation:

```bash
pnpm test                                     # Vitest: utils, catalog, generative UI, chat store, timeline, artifact previews
cd src-tauri && cargo test --lib              # Rust: providers, harness, tools, documents, db, commands
```

Integration tests that call the real gateway are marked `#[ignore]` and use
`deepseek-v4.1-flash` (OpenCode Go) with maximum effort:

```bash
cd src-tauri
cargo test --lib providers::smoke -- --ignored --nocapture --test-threads=1
# Requires ANTHROPIC_API_KEY in the environment; without the key the test skips without touching the network:
cargo test --lib providers::smoke::anthropic_direct -- --ignored --nocapture
cargo test --lib tools::web_search::tests::live -- --ignored --nocapture
cargo test --lib tools::fetch_url::tests::live -- --ignored --nocapture
```

## Contributing

Contributions are welcome via pull request. Read the [contribution guide](CONTRIBUTING.md) before starting. To report a vulnerability safely, follow the [security policy](SECURITY.md) and do not publish exploitable details in an issue.

## Structure

```
data/catalog.json        model catalog (generated)
scripts/                 catalog generation and provider probes
assets/                  official logo (`Zylara_Logo.svg`) and icon masters (`app-icon.svg`/`app-icon.png`); `pnpm brand` regenerates vectors and src-tauri/icons
public/brand/            brand vectors used in the UI, favicon and installer
src/                     React renderer (components, stores, genui)
src-tauri/src/           Rust core (providers, harness, tools, documents, db)
src-tauri/skills/        embedded skills (SKILL.md + stdlib scripts)
docs/                    architecture, design, models, files/code and screenshots
```

Documentation: [Architecture](docs/ARCHITECTURE.md) · [Installer](docs/INSTALLER.md) · [Files, code and skills](docs/FILES.md) · [Design](docs/DESIGN.md) · [Models & Providers](docs/MODELS.md).

## Privacy

Conversations, attachments and artifacts stay only on your machine. API keys are stored locally (`secrets.json` in the app-data) and are never exposed to the renderer. Requests go straight to the chosen provider (OpenCode gateway, OpenAI API or Anthropic API); nothing passes through a Zylara server.

## Project nature

Zylara is an open-source project, maintained on a non-profit basis. This statement describes the project's purpose and does not restrict the rights granted by the MIT license.

## License

MIT ([LICENSE](LICENSE)).
