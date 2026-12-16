# AGENTS.md — how to work in this repository

> Read `docs/ARCHITECTURE.md` (technical overview), `docs/AGENTS.md` (Agents layout: memory, workspace, queue, routines and channels), `docs/FILES.md` (files, code execution and skills), `docs/DESIGN.md` (UI/UX), `docs/GENUI.md` (agent generative/interactive UI), `docs/MODELS.md` (providers/reasoning) and `docs/PLUGINS.md` (plugin platform, permissions, SDK, store and trusted/sandboxed lanes) before implementing.

## Commands

```bash
pnpm install                 # renderer dependencies
pnpm typecheck               # TypeScript (tsc --noEmit)
pnpm test                    # Vitest (renderer TDD)
pnpm build                   # renderer build (Vite)
pnpm app:dev                 # Tauri dev (window + HMR)
pnpm app:build               # binary + installer
.\scripts\bump-version.ps1    # interactive local version bump (no build)
.\scripts\build-windows.ps1   # Windows-only release + installer (local)
cd src-tauri && cargo check  # backend
cd src-tauri && cargo test --lib   # Rust tests (TDD)
cd src-tauri && cargo build  # debug binary
node scripts/build-catalog.mjs
pnpm catalog:sync            # downloads Go/Zen docs + models.dev and regenerates all providers
```

Note: `cargo` uses a shared target dir. If `Blocking waiting for file lock` shows up, wait for the other compilation to finish — **do not** delete `src-tauri/target`.

## Structure & ownership

| Area | Files | Owner |
| --- | --- | --- |
| Shared contracts | `src/lib/types.ts`, `src/lib/api.ts`, `src/lib/catalog.ts`, `src/lib/modelMenu.ts`, `src/lib/utils.ts`, `src/lib/store/**`, `src/lib/genui/**`, `data/catalog.json`, **`data/genui-contract.json`**, **`data/genui-fixtures.json`**, `scripts/**`, `src-tauri/src/{domain,catalog,events,state,http}.rs`, `src-tauri/src/lib.rs`, `src-tauri/src/commands/{mod,turn,models}.rs`, **`src-tauri/src/oauth/**`**, **`src-tauri/src/commands/oauth.rs`**, `src-tauri/Cargo.toml`, `src-tauri/tauri.conf.json`, `src/App.tsx` | Lead |
| Providers | `src-tauri/src/providers/**` | provider-dev |
| Harness/tools/docs | `src-tauri/src/harness/**`, `src-tauri/src/tools/**`, `src-tauri/src/policy/**`, `src-tauri/src/documents/**`, `src-tauri/src/jobs/**` | harness-dev |
| Workspace runtime (code) | `src-tauri/src/workspace/**`, `src-tauri/src/terminal/**`, `src-tauri/src/commands/{workspace,code,git,terminal}.rs` | code-runtime-dev |
| Embedded skills | `src-tauri/skills/**` | formats-dev |
| Plugin platform | `src-tauri/src/plugins/**`, `src-tauri/src/commands/plugins.rs`, `src/lib/plugins/**`, `src/components/plugins/**`, `packages/plugin-sdk/**`, `packages/create-zylara-plugin/**`, `plugins/fixtures/**`, `data/plugin-contract.json`, `data/plugin-manifest.schema.json`, `scripts/plugin/**` | Lead |
| Persistence/config/commands | `src-tauri/src/db.rs`, `src-tauri/src/config.rs`, `src-tauri/src/commands/{conversations,settings,attachments,artifacts}.rs` | storage-dev |
| Core UI | `src/components/layout/**`, `src/components/chat/**`, `src/components/composer/**` | ui-core |
| Code workbench | `src/components/code/**` | ui-code |
| Agent cards (harness) | `src/components/agent/**` | ui-agent |
| Agents layout | `src/components/agents/**`, `src/lib/store/agentStore.ts`, `src/lib/store/agentQueueStore.ts`, `src-tauri/src/agents/**`, `src-tauri/src/commands/{agents,routines,channels}.rs`, `docs/AGENTS.md` | ui-agent + Lead |
| UI systems | `src/components/ui/**`, `src/components/models/**`, `src/components/settings/**`, `src/components/artifacts/**`, `src/components/skills/**`, `src/components/genui/**`, `src/components/palette/**` | ui-systems |
| Updates | `src-tauri/src/update/**`, `src-tauri/src/commands/update.rs`, `src/lib/store/updateStore.ts` | Lead |

**Never edit files from another area.** If you need a contract change, send the Lead a message with the exact signature you want.

> **Generative UI**: `data/genui-contract.json` is the single source of truth (components, props, limits, design rules, actions). Changed the contract? Update `data/genui-fixtures.json` and **both implementations** (`src/lib/genui` and `src-tauri/src/tools/genui`), then run `pnpm test` and `cargo test --lib` — the parity test fails on purpose if they diverge. Do not duplicate component/limit/rule lists in other files.

## Krypton skills — only when requested

The **Krypton** workflow skills (`krypton-planning`, `krypton-execution`, `krypton-vps-codex-app`) are **explicit opt-in**:

- Use them **only** when the user explicitly asks, for example: "use the krypton-planning skill", "plan in the Krypton flow", "execute this plan with krypton-execution".
- **Do not** load/run a Krypton skill on your own initiative, by inference ("the task looks big") or because the task involves multi-step planning/execution.
- When in doubt about the intent, **ask the user** before loading the skill; do not assume.
- Without an explicit request, follow this `AGENTS.md`'s normal flow (reading the docs, TDD, verification and delivery described below).
- When authorized, load the skill with the skills tool and follow its instructions in full, without replacing them with approximations.

> Do not confuse these with the **product's embedded skills** in `src-tauri/skills/**` (the skills the app itself loads and runs at runtime): those are app functionality and are not affected by this rule.

## Tests (TDD)

- Every new feature comes with an automated test **before/during** implementation.
- Renderer: Vitest (`src/**/*.test.ts`, jsdom when DOM is needed); mock `@/lib/api` for stores.
- Backend: `#[cfg(test)]` in modules; real fixtures in `src-tauri/src/documents/testdata/`.
- Tests that depend on Python/Node on the PATH (code execution and skill scripts) must **skip conditionally** when the interpreter is missing, without breaking the suite; skill helpers use only the stdlib (no pip).
- Gateway integrations use `#[ignore]` + `deepseek-v4.1-flash` (Go) with maximum effort.
- **Do not** use UI/browser automation (screenshots, SendKeys, CDP) as a verification criterion.

## Conventions

### TypeScript/React
- `strict` enabled; no implicit `any`, no `@ts-ignore`.
- Import aliases: `@/` → `src/`, `@data/` → `data/`.
- Style: functional components, hooks at the top, no classes; `cn()` for conditional classes.
- Colors/spacing **only** via Tailwind tokens defined in `src/styles/globals.css` (`bg-background`, `text-foreground-muted`, `border-border`, `bg-accent-soft`, …). No loose hex values.
- Icons: `lucide-react` (stroke 1.75–2), size 16/18/20. Exception: **colored** file-type glyphs of the Code workbench (`src/lib/fileIconAssets.ts`, Material Icon Theme MIT, no tint/`text-*`, rendered by `FileIcon`) — map in `docs/FILE_ICONS.md`.
- UI text always through i18n (`src/locales/{en,pt-BR,es}`), never hardcoded; **English is the default** (procedure in `docs/I18N.md`).
- Accessibility is mandatory: `aria-label` on icon buttons, visible focus, correct roles.

### Rust
- Module errors: `anyhow::Result`; Tauri commands return `Result<T, String>`.
- No `unwrap()`/`expect()` on user data paths (use `?` + context).
- Async: tokio; HTTP: `reqwest` with the shared client (`AppState::http`).
- IPC serialization always `#[serde(rename_all = "camelCase")]`.
- Streaming: emit `ProviderEvent`/`TurnEvent` incrementally; never accumulate everything to emit at the end.
- Preserve the public signatures defined in the contract files; replace only the `todo!()` and internal bodies.

## Workflow

1. Read the contract files for your area + `docs/`.
2. Implement in compilable increments; run `cargo check` / `pnpm typecheck` often.
3. When done: run your area's verification, update the shared task (`complete`) and send the Lead a summary with: what you implemented, commands run, risks/open items.
4. If you are blocked by a contract/ambiguity, message the Lead instead of changing other people's files.

## Git contribution workflow (official repository vs fork)

The official repository is `Hyska-Software/ZylaraAi` (`https://github.com/Hyska-Software/ZylaraAi.git`). Before making Git changes, inspect `git status --short --branch`, `git branch --show-current`, and `git remote -v`. Classify the checkout from its remote URLs, not its folder name or branch name. If the remotes are ambiguous, ask the user rather than changing them.

Do not discard, reset, stash, or overwrite existing work. Do not switch branches while the worktree is dirty unless the user's changes are safely preserved and the user requested the operation. An agent may edit and verify locally; only push a branch or open a pull request when the task explicitly asks for remote submission. Never merge a pull request or change repository permissions, branch rules, or release settings on the user's behalf.

### When working in a fork

- Keep `origin` pointing to the contributor's fork. If `upstream` is missing, add the official repository as `upstream`; if it already exists, inspect its URL and do not replace it automatically.
- Fetch from `upstream` and base a new topic branch on `upstream/main`, using a focused name such as `feat/<topic>`, `fix/<topic>`, or `docs/<topic>`. Do not develop on `main`.
- If remote submission is explicitly requested, push the topic branch only to `origin` and open a pull request with base `Hyska-Software/ZylaraAi:main`. Never push a contributor branch directly to the official repository.

### When working in the official repository

- Keep `origin` pointing to `Hyska-Software/ZylaraAi`. Fetch `origin` and create a focused topic branch from `origin/main`; do not commit or push directly to `main`.
- If remote submission is explicitly requested and the agent has permission, push only the topic branch to `origin` and open a pull request targeting `main`. If it lacks permission, leave the work on the local topic branch and report that a maintainer must publish it. Never attempt to bypass branch protection.

### Rules for every contribution

- Community and agent changes go through pull requests, whether the checkout is a fork or the official repository. Run the checks required by the existing CI and report any skipped checks.
- Do not change version files, create `v*` tags, publish or edit releases, or manually dispatch release workflows. The repository owner controls version bumps and releases.
- Do not modify CI or release workflows as part of an ordinary contribution. Request explicit owner approval before proposing workflow changes.

## Definition of done

- `cargo check` with no errors (warnings are acceptable).
- `pnpm typecheck` with no errors in your area's files.
- No `todo!()`/`unimplemented!()` left in your area.
- Real functionality (no mocks/fakes) using the APIs described in `docs/`.
