# Contributing to Zylara

Thank you for wanting to improve Zylara. Issues and pull requests are welcome in Portuguese or English. Because the app combines React/TypeScript, Tauri/Rust, shared contracts and plugins, small changes accompanied by the right tests are easier to review.

## Before you start

- For small fixes, open an issue or look for an existing one before starting. For larger or behavioral changes, align the proposal with the maintainer in an issue.
- For vulnerabilities, do not open a public issue: follow [`SECURITY.md`](SECURITY.md).
- Do not include API keys, tokens, credentials, personal data, local databases, user configuration files or unsanitized logs in issues and pull requests.
- You do not need to sign a CLA. Only submit contributions you have the right to submit; accepted contributions are distributed under the project's MIT terms.

## Contribution flow

1. Fork the repository and create a branch based on `main`. Suggested prefixes: `feat/`, `fix/`, `docs/` or `refactor/`. There is no mandatory commit message format.
2. Keep each pull request focused on one change and explain the problem it solves. Avoid mixing in unrelated refactors.
3. Run the relevant tests and checks described below. Report in the PR what was run and what could not be run.
4. Open the pull request against `main`, fill in the template and link the related issue, if any. The existing CI runs automatically; a maintainer reviews and decides on the merge.
5. External contributors should work through forks. Write permission on the repository is neither required nor expected.

There is no mandatory commit convention or promise that every request will be accepted. Broad-scope changes, shared contracts and security behavior must be discussed before implementation.

## Development and checks

Prerequisites and local setup are described in [`README.md`](README.md). To reproduce the current CI gates:

```bash
pnpm install --frozen-lockfile
pnpm plugin:check
pnpm i18n:check
pnpm typecheck
pnpm test
pnpm test:scripts
```

On the backend, with the native Tauri dependencies installed for your platform:

```bash
cd src-tauri
cargo test --lib plugins::
cargo check --lib
```

The `Checks` workflow requires the renderer and backend checks. The `Plugin package review` workflow runs only for PRs that change `*.zplugin` packages; it is not a global gate for every PR. The installer build is not part of each PR's checks.

## Important project conventions

- New code and comments must be written in English. Texts displayed in the UI must use i18n and keep translations in `src/locales/en`, `src/locales/pt-BR` and `src/locales/es`.
- For UI changes, preserve accessibility and the patterns in `docs/DESIGN.md`.
- For generative UI changes, `data/genui-contract.json` is the single source: also update `data/genui-fixtures.json` and the TypeScript and Rust implementations. See `docs/GENUI.md` and run the corresponding tests; parity divergences are intentionally detected.
- For plugin changes, `data/plugin-contract.json` and `data/plugin-manifest.schema.json` are central contracts. Regenerate the mirrors with `pnpm plugin:contract`, validate with `pnpm plugin:check` and review permissions and execution surfaces in `docs/PLUGINS.md`. Trusted plugins have broader privileges and require explicit maintainer review.
- For provider/model changes, see `docs/MODELS.md`; for files, code execution and skills, see `docs/FILES.md`.
- Do not include local build artifacts, dumps, logs or personal environment files, unless the change explicitly requires a versioned fixture.

## Releases and repository control

Releases are the sole responsibility of the repository owner. Contribution PRs must not:

- change the version in `package.json`, `src-tauri/Cargo.toml`, `src-tauri/tauri.conf.json`, `src/lib/appVersion.ts` or `src-tauri/Cargo.lock`;
- create `v*` tags, publish/edit releases or change release/CI workflows without the owner's explicit approval.

The current workflow publishes automatically when a new version lands on `main`; it can also be started manually. `v*` tags also trigger publishing of the computer use image. After accepting a contribution, the owner decides whether and when to bump the version (for example, with `pnpm version:set <version>`) and start the release. Do not include a version bump in a normal PR.

### Initial GitHub setup (owner)

1. In **Settings → Branches → Add branch protection rule**, apply the rule to the `main` branch.
2. Enable **Require a pull request before merging**, require one approval and dismiss stale approvals when new commits are pushed.
3. Enable **Require status checks to pass before merging** and select `Checks / renderer` and `Checks / backend`. Require the branch to be up to date with `main` before merging. Do not require `Plugin package review` globally: that workflow only runs when a PR changes `*.zplugin`.
4. Block force-push and deletion of `main`. If the **Restrict who can push to matching branches** option is available, limit it to accounts under your control.
5. Decide whether the rule should also apply to administrators. If **Include administrators** is enabled, a release bump you make will also need to pass the rule (including approval from another authorized account). If disabled, all administrators can bypass the protection; keep that permission only with accounts under your control.
6. In **Settings → Collaborators and teams**, keep `write`, `maintain` and `admin` permissions only for trusted accounts under your control. Any account with write permission can manually start the `Release` workflow; external accounts should contribute through forks.
7. In **Settings → Code security and analysis**, enable **Private vulnerability reporting** to activate the channel described in [`SECURITY.md`](SECURITY.md).

Branch rules, permissions and security are GitHub settings; this repository cannot enforce them through local files. The existing workflows are not changed by this guide.
