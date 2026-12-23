# Zylara — installer and distribution

> Single source of truth for the packaging design. Changed the installer? Update this
> document, `README.md` (Development section) and `docs/ARCHITECTURE.md` §14.

## 1. Decisions

| Platform | Installer | Format |
| --- | --- | --- |
| Windows | **Yes**, a custom React wizard inside the binary | `Zylara-Setup-<version>-x64.exe` |
| macOS | **No wizard needed** | `.dmg` with the `.app` + Applications shortcut |
| Linux | **No wizard needed** | `.deb`, `.rpm` and `.AppImage` |

Windows uses the **Zylara executable itself** in setup mode. This keeps the visual
identity (tokens, Inter, buttons, cards, icons and app motion) without a second
frontend and without maintaining an NSIS template. The setup copies the binary to
the destination; the installed app is the same file.

macOS and Linux follow each system's conventions: DMG (drag to Applications) and
system-managed packages/AppImage. Creating a custom wizard on those platforms would
duplicate the package manager, require root to install system-wide and add a
WebKitGTK dependency to the installer.

## 2. Windows — setup mode

### 2.1 Mode detection

> The setup uses the same binary as the app, but does **not** initialize the chat.
> The installer's WebView2 profile lives in `%TEMP%\ZylaraSetup`, separate from the
> app data, so that uninstall with purge does not try to delete a directory in use.

The binary enters setup/uninstall mode when:

- it receives `--setup` or `--uninstall`; or
- the file name contains `setup`/`uninstall` — this is how the
  `Zylara-Setup-<version>-x64.exe` artifact and the installed uninstaller
  `Uninstall Zylara.exe` identify themselves, without needing a flag; or
- `ZYLARA_SETUP=1` in the environment (development only).

Name detection lives in `mode_from_name()` (`src-tauri/src/installer/mod.rs`)
and `uninstall` takes precedence over `setup`. Without these conditions, the binary opens the
normal app. Setup mode **does not initialize** `AppState`, SQLite, harness, OAuth or
terminals.

### 2.2 Flow

1. **Welcome** — version, app summary and update status.
2. **Scope** — "Only for me" (default, no UAC) or "For all users"
   (UAC; `Program Files`, public shortcuts and `HKLM`).
3. **Destination** — folder, free space and local path validation.
4. **Options** — desktop shortcut, Start Menu and open when finished.
5. **Progress** — steps, expandable log, cancellation and rollback.
6. **Done** — open the app/folder or close.

Updates keep conversations, files, settings and API keys. The scope is locked after
installation; to change scope you must uninstall first.

### 2.2.1 Uninstaller

The same binary is copied twice into the installation folder:

| File | Role |
| --- | --- |
| `Zylara.exe` | application |
| `Uninstall Zylara.exe` | uninstaller (same payload, no flag) |
| `.zylara-install` | installation marker (`app.zylara.chat` + version) |

The uninstaller opens the installer's **same UI** (`src/installer/**`), in English
by default, with the language selector in the header. Flow:

1. **Welcome** — installed version, scope, folder, disk size and the data paths;
   what is **kept by default** (conversations, attachments, artifacts, settings,
   API keys) and what is **always removed** (app files, shortcuts and the
   Apps & features entry).
2. **Remove** — confirmation with "Remove my data too" (opt-in, in two
   steps when checked), the list of data folders labeled kept/deleted and a
   warning that the open app will be closed.
3. **Progress** — steps in the engine's real order: validate, close the app,
   remove data (if requested), remove files, remove registry/shortcuts, finish.
4. **Done** — closes the window.

Because the uninstaller lives inside the folder it deletes, it copies itself to
`%TEMP%` and runs from there (`relaunch_from_temp_uninstall`), deleting the copy on exit
(`schedule_self_delete`). The registry points to it:

```text
UninstallString      = "<install-dir>\Uninstall Zylara.exe"
QuietUninstallString = "<install-dir>\Uninstall Zylara.exe" --silent
```

`Zylara.exe --uninstall` keeps working: old installations that pointed to it are
migrated on the next update, when the Registry and the `Uninstall Zylara.lnk` shortcut
(in the Start Menu) are rewritten and the legacy `Desinstalar Zylara.lnk` shortcut
is removed.

### 2.3 Scopes

| | Per user | All users |
| --- | --- | --- |
| Default folder | `%LOCALAPPDATA%\Programs\Zylara` | `%ProgramFiles%\Zylara` |
| UAC | No | Yes, at the start of the installation |
| Registry | `HKCU\...\Uninstall\Zylara` | `HKLM\...\Uninstall\Zylara` (64-bit view) |
| Shortcuts | User Desktop/Menu | Public Desktop/Common Menu |
| Uninstallation | `Uninstall Zylara.exe` in the folder, no elevation | Relaunches elevated |
| Data | `%APPDATA%\app.zylara.chat` + `%LOCALAPPDATA%\app.zylara.chat` | same, per user |

In a per-machine installation, the uninstaller removes only the data of the user
running the removal; other profiles keep their own data. Data removal is always
opt-in and asks for confirmation.

### 2.4 Engine

- Payload: `Zylara.exe` **and** `Uninstall Zylara.exe` (the uninstaller is the same
  binary; the file name selects the mode). Atomic copy per file:
  `<name>.new` → `ReplaceFileW`/rename; removes the `Zone.Identifier` so the installed
  app does not inherit Mark-of-the-Web.
- Closes the running app (`taskkill` without `/F`, with a timeout), never the setup.
- Shortcuts via `IShellLinkW`: `Zylara.lnk` points to the app and
  `Uninstall Zylara.lnk` points to the uninstaller (no arguments).
- Apps & Features registration with `DisplayName`, `DisplayVersion`, `Publisher`,
  `InstallLocation`, `DisplayIcon`, `UninstallString`, `QuietUninstallString`,
  `EstimatedSize` (two copies of the binary), `NoModify` and `NoRepair`.
- Uninstallation runs from a copy in `%TEMP%` so it can delete the original folder;
  the temporary copy removes itself on exit.
- WebView2: registry check; if absent, downloads Microsoft's official bootstrapper
  and runs `/silent /install` before opening the window. The first run on a machine
  without WebView2 shows a native message.
- Log in `%TEMP%\Zylara-Setup-<data>.log`, without API keys.

### 2.5 Flags

Installation:

```text
--setup
--silent
--scope user|machine
--dir <caminho>
--desktop | --no-desktop
--start-menu | --no-start-menu
--launch | --no-launch
```

Uninstallation:

```text
--uninstall
--silent
--purge              # also removes the current user's data
--elevated           # internal use of the UAC relaunch
--from-temp          # internal use of the temporary copy
```

The installed uninstaller does not need `--uninstall` (the file name already selects
the mode); the flags remain accepted for scripts and for `Zylara.exe --uninstall`.

`--silent` does not open the app, even with `--launch`, to keep tests and CI
deterministic.

## 3. Build

```bash
pnpm installer                    # current host, current version
pnpm installer --platform windows --allow-dirty
pnpm installer --platform macos
pnpm installer --platform linux
pnpm installer --dry-run
pnpm installer --ci --skip-tests
pnpm installer --platform windows --require-clean
```

On Windows, `scripts/build-windows.ps1` wraps the workflow's `windows` job
for local use: it validates Node/pnpm/cargo, installs from the lockfile and calls
`pnpm installer --platform windows` — it never tries macOS/Linux. By default it requires
a clean tree and **skips the test suite** (fast rebuild); use `-RunTests` to
run typecheck, Vitest, script tests and `cargo test` before compiling. CI uses
`--skip-tests` directly.

```powershell
.\scripts\build-windows.ps1                    # production build + installer (no tests)
.\scripts\build-windows.ps1 -RunTests          # with the full suite
.\scripts\build-windows.ps1 -DryRun            # validates version, git and assets
.\scripts\build-windows.ps1 -AllowDirty        # uncommitted tree
.\scripts\build-windows.ps1 -CertThumbprint <thumbprint> [-TimestampUrl <url>]
.\scripts\build-windows.ps1 -Version 0.9.1     # bump + build
```

`-SkipTests` is still accepted, but it became a no-op (skipping tests is already the default).

It also accepts `-Arch host|x64|arm64`, `-Channel <channel>`, `-NoSign` and
`-SkipInstall`. The artifact goes to `release/<version>/windows-<arch>/` with
`release.json` and `SHA256SUMS.txt`; at the end the script prints the folder, the signing
status and the installer's SHA-256.

The script:

1. Requires Node 20+, pnpm and cargo.
2. Validates that `package.json`, `src-tauri/Cargo.toml`,
   `src-tauri/tauri.conf.json`, `src/lib/appVersion.ts` and
   `src-tauri/Cargo.lock` all have the same version.
3. Records commit/branch and marks `dirty` in the manifest. `--require-clean` fails
   if there are uncommitted changes (use it in release CI); `--allow-dirty`
   only silences the warning in local builds.
4. Runs `pnpm typecheck`, `pnpm test` and `cargo test --lib` by default.
5. Compiles the latest build with `tauri build` and collects the artifacts.
6. Generates `SHA256SUMS.txt` and `release.json` per platform.

Output:

```text
release/<version>/
  windows-x64/Zylara-Setup-<version>-windows-x64.exe
  macos-arm64/Zylara-<version>-macos-arm64.dmg
  linux-x64/Zylara-<version>-linux-x64.deb
  linux-x64/Zylara-<version>-linux-x64.rpm
  linux-x64/Zylara-<version>-linux-x64.AppImage
  linux-x64/release.json
  SHA256SUMS.txt
```

The script does **not** delete `src-tauri/target`; it only cleans the platform folder in
`release/<version>/`.

### 3.1 Version

Interactive local bump (Windows/PowerShell), **no build**:

```powershell
.\scripts\bump-version.ps1                 # menu: patch/minor/major/custom
.\scripts\bump-version.ps1 -Minor          # shortcut
.\scripts\bump-version.ps1 0.2.0           # explicit version
.\scripts\bump-version.ps1 0.2.0 -WhatIf   # preview, does not write
```

The script shows the five sources, lets you choose/lower the version (with
confirmation), applies it to all files and verifies the result. It does **not**
compile, run tests or generate an installer.

The cross-platform equivalent is:

```bash
pnpm version:set 0.2.0
pnpm version:set --bump minor
```

Files kept in sync:

| File | Use |
| --- | --- |
| `package.json` | release workflow and artifact names |
| `src-tauri/Cargo.toml` | `CARGO_PKG_VERSION` (`app_info`, updater, wizard and `DisplayVersion`) |
| `src-tauri/tauri.conf.json` | bundle metadata |
| `src/lib/appVersion.ts` | version fallback in the interface |
| `src-tauri/Cargo.lock` | `zylara` package entry |

All platforms use the same version; there is no per-app version. The sidebar, About
and the installer wizard read the compiled version, so a future build already uses
the new version. The `scripts/installer/__tests__/shared.test.mjs` test covers
divergence between the five sources.

The script does not commit. Review with `git diff`, commit and push to `main`; the
workflow creates the `v<version>` tag and publishes the release automatically when
the version is new. If the version is the same as the last release, nothing is
compiled. The release build requires a clean tree (`--require-clean`).

### 3.2 Signing

Without certificates, the build is **unsigned** and the manifest records
`signed: false`:

- **Windows:** SmartScreen may warn. `Zylara-Setup.exe` is the same binary as the
  app; signing the executable covers setup, installed app and uninstaller.
  Configure `ZYLARA_WINDOWS_CERT_THUMBPRINT` (and optionally
  `ZYLARA_TIMESTAMP_URL`) or use `tauri.conf`/`signCommand`.
- **macOS:** without an identity, the script uses an **ad-hoc** signature (`-`),
  required on Apple Silicon, but Gatekeeper still warns. For public distribution:
  Developer ID Application + notarization (`APPLE_SIGNING_IDENTITY`,
  `APPLE_CERTIFICATE`, `APPLE_CERTIFICATE_PASSWORD`, `APPLE_API_ISSUER`,
  `APPLE_API_KEY`, `APPLE_API_KEY_PATH`) and staple.
- **Linux:** SHA-256 checksums; GPG signing can be added later.

## 4. macOS

- `src-tauri/tauri.macos.conf.json` defines `app` + `dmg`, dark background
  (`installer/macos/dmg-background.png`), 660×400, app at (180,190) and
  Applications at (480,190).
- Minimum version: macOS 11. The release build (temporarily disabled in CI; see §7) is
  **arm64 (Apple Silicon)**, generated on the `macos-26` image; there is no more Intel or
  universal DMG. `--universal` remains available for on-demand local builds (requires the
  Rust targets `x86_64-apple-darwin` and `aarch64-apple-darwin`).
- The user drags Zylara to Applications. There is no wizard; removal is dragging to the Trash.
- Data: `~/Library/Application Support/app.zylara.chat`,
  `~/Library/Caches/app.zylara.chat` and WebKit data. The app has "clear data"
  in Settings.

## 5. Linux

- `src-tauri/tauri.linux.conf.json` generates `.deb`, `.rpm` and `.AppImage`.
- `.AppImage` uses `bundleMediaFramework: true` for audio/video previews.
- `.deb`/`.rpm` install the binary, `.desktop` and icons; removal is done by the
  package manager.
- Build on Ubuntu 22.04 (glibc 2.35) for compatibility; do not build on
  Windows/macOS. Build dependencies include `libwebkit2gtk-4.1-dev`,
  `libgtk-3-dev`, `librsvg2-dev`, `patchelf`, `rpm`, `libasound2-dev`,
  `pkg-config`, `cmake`, `libclang-dev` (the last four for local voice dictation:
  `cpal`/ALSA, whisper.cpp via CMake and bindgen) and, because of the media
  previews, the GStreamer runtime libraries
  (`libgstreamer1.0-0`, `libgstreamer-plugins-base1.0-0` and plugins).
  See `docs/AUDIO.md` for the dictation architecture.
- Data: `~/.local/share/app.zylara.chat`; the package does not delete user data.

## 6. Tests and validation

```bash
pnpm typecheck
pnpm test
pnpm test:installer
cd src-tauri && cargo test --lib
```

Specific coverage:

- `src/installer/state.test.ts`: wizard flow (including the uninstaller flow
  `welcome → confirmUninstall → progress → finish`), uninstall step order,
  scopes, path validation, progress/error/success events and options.
- `src/installer/InstallerApp.test.tsx`: uninstaller navigation from the
  welcome screen, data preserved by default and initial language in English.
- `src-tauri/src/installer/mod.rs`: `mode_from_name` — `Uninstall Zylara.exe`,
  `Zylara-Setup-<version>-windows-x64.exe` and `Zylara.exe`.
- `src-tauri/src/installer/windows.rs`: version comparison, quoting,
  humanized size, `UninstallString`/`QuietUninstallString` pointing to
  `Uninstall Zylara.exe` and installed size counting both copies.
  Real install/uninstall is verified by a silent smoke test in isolated
  directory/registry, without UI automation.
- `scripts/installer/__tests__/shared.test.mjs`: semver, artifact names,
  manifest/checksums and sync of the five version sources.
- `scripts/installer/__tests__/version.test.mjs`: bump patch/minor/major,
  custom version, dry-run, explicit downgrade, divergent sources and
  failure without partial writes.

Manual smoke test on Windows:

```powershell
$dir = Join-Path (Get-Location) '.tmp-install'
.\src-tauri\target\debug\zylara.exe --setup --silent --scope user --dir $dir --no-desktop --no-start-menu --no-launch
Get-ChildItem $dir            # Zylara.exe, Uninstall Zylara.exe, .zylara-install
reg query "HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall\Zylara" /v UninstallString
& "$dir\Uninstall Zylara.exe" --silent
```

The uninstaller does not need `--uninstall` and can be run straight from the folder. Do not
run the smoke test on a machine with a real installation: it rewrites the
`HKCU\...\Uninstall\Zylara` registry entry.

## 7. Release via GitHub Actions

The production workflow is `.github/workflows/installer.yml` (`Release`) and runs:

- **push to `main`** — if the `package.json` version is greater than the last
  published release, it compiles the enabled platforms (currently Windows and Linux;
  the macOS release is temporarily disabled, see below) and creates the `v<version>`
  tag and the release automatically. If the version is the same, the workflow ends
  without compiling anything (docs/code push without a bump); if it is lower, it fails.
- **workflow_dispatch** — creates/updates the release for the current version; the
  `draft` input allows generating a draft. This is the path to republish the same version
  (update assets with `--clobber`).

For every version, the workflow extracts the matching section from the root
`CHANGELOG.md` with `scripts/extract-release-notes.mjs` and uses it as the GitHub
release description. Missing, empty or duplicate sections fail in the `Version` job
before platform builds begin; republishing also refreshes the release description.

The tag is created by the workflow itself pointing at the commit that triggered the run
(`gh release create --target "$GITHUB_SHA"`); there is no need to create/push a tag
manually. Drafts and prereleases do not enter the "last release" calculation
(`gh release list --exclude-drafts`).

Each job runs the native platform (there is no cross-build):

```yaml
strategy:
  matrix:
    include:
      - os: windows-latest
        platform: windows
      # macOS release is temporarily disabled.
      # - os: macos-26
      #   platform: macos
      #   args: --arch arm64
      - os: ubuntu-22.04
        platform: linux
```

> **macOS release temporarily disabled.** The workflow does not build or publish
> macOS artifacts for now; the Apple signing secrets are commented out with the
> matrix entry. Local macOS builds still work with `pnpm installer --platform macos`
> on a Mac. To publish the DMG again, uncomment the matrix entry and those secrets
> in the `Build release` step.

When re-enabling macOS, use image labels **supported** by GitHub: `macos-14` was
retired on 02/11/2026 and, during deprecation *brownouts*, the job is terminated with
"This job was cancelled" without running any step. The macOS release publishes only
**Apple Silicon** (`macos-26`, arm64): the artifact is
`Zylara-<v>-macos-arm64.dmg`, with no Intel DMG and no `--universal` (no cross-compile
in CI).

The workflow **does not run tests** by release decision: it installs dependencies,
runs `pnpm installer --platform <...> --skip-tests --ci --require-clean`, downloads
the platform artifacts and combines everything with `scripts/combine-release.mjs`
(necessary because `release.json`/`SHA256SUMS.txt` would have the same name per
platform). While macOS is disabled, the release receives the Windows and Linux
installers plus the aggregated `release.json` and `SHA256SUMS.txt`.

### Version rule

The source is `package.json` (synced with `Cargo.toml`, `tauri.conf.json`,
`appVersion.ts` and `Cargo.lock` by the local bump):

| Situation | Action |
| --- | --- |
| app version **greater** than the last release | push to `main` compiles and creates the release/tag automatically |
| app version **equal** to the existing release | push to `main`: no build (skip); `workflow_dispatch`: updates the assets |
| app version **lower** than the last release | fails before the build |
| divergent version sources | fails in the `Version` job before the build |

`DRAFT=true` (`workflow_dispatch` only) keeps/creates the release as a draft;
a push to `main` publishes. The workflow needs `contents: write`
(`GITHUB_TOKEN`). Certificates remain optional via secrets; without them the build
is unsigned/ad-hoc.

## 8. Troubleshooting

| Symptom | Cause/action |
| --- | --- |
| SmartScreen "unrecognized app" | Unsigned build; sign with Authenticode. Do not disable protections. |
| Gatekeeper blocks the `.app` | Unsigned/ad-hoc build; use "Open anyway" or notarize. |
| Setup does not open | WebView2 missing and download failed; install the WebView2 Runtime. |
| "Zylara did not close" | Close the app manually; the setup does not force-kill to avoid losing data. |
| Folder locked during update | The app is open or an antivirus is holding the exe; close it and try again. |
| `Uninstall Zylara.exe` missing from the folder | Installation made by a version before 0.7.1; run the new setup over it or use `Zylara.exe --uninstall`. |
| Uninstaller closes by itself when opened | It reopens from `%TEMP%` so it can delete its own folder; the new window is the one that matters. |
| `pnpm installer` warns about a dirty tree | Normal in development; use `--require-clean` in CI and commit before the release. |
| Linux does not open on an old distro | The build was made on a newer glibc; use Ubuntu 22.04 as baseline. |
| AppImage does not open | Missing FUSE or WebKitGTK; use `--appimage-extract-and-run` or the `.deb`. |
| `macos` job cancelled in 0s ("This job was cancelled") | Runner image in deprecation/brownout; use `macos-26` (current arm64 image). |
| Intel Mac does not receive updates | The release publishes only `macos-arm64`; x86_64 apps are no longer supported. |
| Other jobs cancelled along with it | Someone cancelled the run; `fail-fast: false` prevents one failure from bringing down the other platforms. |

## 9. In-app update

Zylara queries the releases published in `Hyska-Software/ZylaraAi` and notifies the
user when there is a newer stable version. **Checking is automatic;
downloading and installing are always explicit decisions.**

### 9.1 Source

1. `https://github.com/Hyska-Software/ZylaraAi/releases/latest/download/release.json`
   — GitHub's alias for the latest stable release. It is the primary source:
   it does not go through the API's 60 req/h limit and already carries `version`, size and
   SHA-256 of each artifact.
2. `/repos/.../releases/latest` — fallback for old releases without
   `release.json`; uses the asset `digest` (or discards the artifact without a hash).
3. `/repos/.../releases/tags/v<version>` — only for the **notes**, loaded
   when the popover opens. A notes failure does not block the download.

Drafts and prereleases are never offered. If the repository has no release yet, the state is
"everything up to date" (no error toast).

### 9.2 Cadence

- On app open (the first check of the session always runs) and then every
  60 minutes while it stays open; returning focus to the window reuses
  the same 60-minute window.
- Manual in **Settings → Updates → Check now**.
- The notice appears once per version (toast) and remains as a chip in the title bar
  until installing or **Skip this version**. A newer version overrides the
  "skip".
- A failed automatic check is silent: the last result remains in the chip
  marked as "no connection" and the Settings screen shows the error with
  "Check now". A manual failure shows a toast + inline error.

### 9.3 UI

- **Title bar** (`src/components/layout/UpdateChip.tsx`): 28px pill right
  after the brand. States: available (accent), downloading (percentage + 2px
  bar), checking, ready (success), error (danger). Below `lg` it shows
  only the icon. It disappears when there is no update or the version was skipped.
- **Popover** (`UpdatePanel.tsx`): notes, platform/size/SHA-256, download
  with byte progress and speed, verification, "Install now",
  "Open folder", cancel and "Not now"/"Skip this version".
- **Settings → Updates** (`UpdateSection.tsx`): current version,
  automatic check switch, status, manual check, actions and link to
  the release. Both surfaces share the same state
  (`src/lib/store/updateStore.ts`) and the same actions.

### 9.4 Download and verification

- Writes to `<app-data>/updates/<version>/<name>.partial`, with incremental
  progress (~120ms) via `Channel<UpdateEvent>` and cancellation.
- Checks `Content-Length` and the declared size, with a 1.5 GB ceiling.
- Computes SHA-256 during the stream; on divergence it removes the partial file and never
  promotes the file.
- Only renames to the final name (atomic) after verification.
- Before running, it **recomputes the SHA-256**; a file modified on disk is
  refused. Old downloaded versions are cleaned up; partials from an ended
  session too.

### 9.5 Installation per platform

| Platform | File | Action |
| --- | --- | --- |
| Windows | `Zylara-Setup-<v>-windows-x64.exe` | The app opens the wizard and then exits; the wizard detects the installation, skips scope/folder and preserves the data |
| macOS | `Zylara-<v>-macos-arm64.dmg` | Opens the DMG; drag to Applications |
| Linux | `.AppImage` (preferred), `.deb`, `.rpm` | Opens the package in the system or reveals the AppImage in the folder |

#### 9.5.1 Managed installation (Linux x64/macOS arm64)

The release also publishes `Zylara-install-<v>-linux-x64.sh` and
`Zylara-install-<v>-macos-arm64.sh`. The script embeds the payload's version, name, size and
SHA-256, downloads the exact artifact from that release, verifies size and
hash and installs per user:

- Linux: `~/.local/opt/zylara/Zylara.AppImage` and
  `${XDG_DATA_HOME:-~/.local/share}/applications/zylara-managed.desktop`.
- macOS: `~/Applications/Zylara.app` (the DMG is mounted and the `.app` copied with
  `ditto`).

The script writes `<app-data>/managed-install.json` with `schemaVersion`, `method:
"managed-script"`, platform, architecture, `installPath` and version. The app only
considers the installation managed when the marker, the expected destination and the
real running path (`APPIMAGE` on Linux; bundle derived from `current_exe`
on macOS) match. A missing/invalid marker, a divergent path or an unsupported
platform fail closed to manual mode.

With a managed installation, the `ready` state shows **Install and restart**.
The backend revalidates the hash, writes the job to `<app-data>/managed-update/job.json`,
starts a helper with the same executable, waits for the `ready` handshake and shuts down
the app. The helper waits for the process to end, replaces the payload (with staging and
backup on macOS), writes the marker and `<app-data>/managed-update/result.json` and
reopens the app. On the next open the result is shown and confirmed. A staging/promotion
failure keeps or restores the previous version. No step happens
without the explicit click.

Manual installations (DMG in `/Applications`, standalone AppImage, DEB/RPM) and
Windows keep using the previous actions. The script does not remove other
installations or migrate data automatically.

Installation is not silent in v1. Signing/Authenticode remains
what removes the SmartScreen/Gatekeeper warning (§3.2).

### 9.6 Preferences and cache

`<app-data>/updates.json` (atomic write, versioned schema):

```json
{
  "schemaVersion": 1,
  "preferences": {
    "autoCheck": true,
    "lastCheckAt": 1767225600000,
    "skippedVersion": null,
    "notifiedVersion": "0.2.0"
  },
  "cached": { "latestVersion": "0.2.0", "asset": { "…": "…" } }
}
```

`cached` lets the chip appear immediately on open and stay visible offline.
Notes are not persisted. A missing/corrupt file falls back to the defaults
(`autoCheck: true`) without blocking the app.

### 9.7 Local feed test

In **debug** builds it is possible to point the feed at a local server:

```powershell
$env:ZYLARA_UPDATE_BASE_URL = "http://127.0.0.1:8787"
```

The server must respond to `/releases/latest/download/release.json` and
`/releases/download/v<version>/<artifact>`. The variable is ignored in
release builds. The pure tests for artifact selection, version, hashes and download
use an ephemeral TCP server, without depending on the network.

### 9.8 Tests

```bash
pnpm test:installer
(cd src-tauri && cargo test --lib update)
pnpm test
```

Coverage: SemVer comparison (including prerelease), `release.json` and API
fallback parse/validation, selection by platform/architecture,
URL allow-list, SHA-256 and partial, ready-download detection, skip,
local cache and the chip/popover/Settings states. `pnpm test:installer`
covers the generation/verification of the managed scripts and installation in a
temporary `HOME` (Linux/macOS). The test
`update::feed::tests::fetches_the_live_release_feed` is `#[ignore]` and queries real
GitHub on demand.

## 10. Out of scope (for now)

- `tauri-plugin-updater` (the app uses its own manifest and the Zylara installer).
- Delta updates, silent background installation and beta channel.
- Automatic replacement outside the managed flow (the script and **Install and
  restart** are the only paths).
- Custom wizard on macOS/Linux; the managed script is a POSIX bootstrap,
  not a wizard.
- Linux repository signing (APT/RPM) and command-line installation
  on macOS/Linux outside the managed script.
