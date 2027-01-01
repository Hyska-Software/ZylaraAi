---
name: ship-changes
description: Use only when the user explicitly asks to commit, push and open or update a pull request; verifies checks, follows repo PR rules and creates a draft PR with gh.
---

# Ship changes (commit, push, PR)

Use this only when the user explicitly asks to commit/push/open a PR. For
ordinary work, stop after verifying the change. Read
`references/pr-and-commit.md` for the full command reference.

## Preconditions

1. `gh --version` and `gh auth status` via `run_command`. If `gh` is missing or
   not authenticated, tell the user what to install or run (`gh auth login`) and
   stop — do not push without an authenticated CLI.
2. `git_status` to see everything that would be committed. Never discard, stash
   or overwrite the user's unrelated changes; stage only what belongs to this
   task. Never commit secrets (`.env`, keys, tokens).
3. Run the checks for every changed ecosystem before committing (`run_checks` /
   `run_command`). If a check fails, fix it or report it — do not push a broken
   tree. Record checks that could not run.

## Branch and commit

- Check the current branch (`git_status` / `git branch --show-current`). Never
  commit or push directly to `main`/`master`/the default branch: create a topic
  branch first, for example `feat/<topic>`, `fix/<topic>`, `docs/<topic>`.
- Review the diff (`git_diff`) and stage explicit paths (`git add <paths>`).
- Commit message: `<type>(<scope>): <subject>` — types `feat`, `fix`, `docs`,
  `refactor`, `test`, `chore`, `style`, `perf`; imperative subject; body explains
  *why*. One logical change per commit. Do not invent attribution or trailers.
- Do not amend/rebase/force-push commits that already exist on the remote.

## Push

`git push -u origin <branch>` (never to the default branch). If the push fails
because the branch is behind, integrate the base branch normally — never
force-push.

## Pull request

1. Discover the template: `.github/PULL_REQUEST_TEMPLATE.md`,
   `.github/pull_request_template.md`, one `*.md` under
   `.github/PULL_REQUEST_TEMPLATE/` or `.github/pull_request_template/`. If
   several exist, ask the user which one; if none, use the fallback body.
2. Check for an existing PR for the branch:
   `gh pr view "$(git branch --show-current)" --json number,isDraft,url`. If it
   exists, update its title/body in place and do not change its draft state.
3. Otherwise create a **draft** PR against the repo's base branch:
   `gh pr create --draft --head <branch> --title "<type>(<scope>): <subject>" --body-file <file>`
   (add `--template <path>` when a template was found). Write the body to a
   temporary file with real newlines; delete it afterwards.
4. Body content: follow the template if present. Otherwise use `## Why`
   (problem and motivation, first), `## What changed` (net diff only, no
   abandoned attempts), and `## Verification` only when there is behavioral
   evidence worth keeping (reproduced bug, before/after, targeted test). Do not
   paste absolute local paths or secrets.

## Repository rules

- Do not edit version files, create `v*` tags, publish releases, dispatch
  release workflows or modify CI/release workflows as part of a normal change.
- Contributions follow the repo's documented flow (topic branch in a fork or the
  official repo, PR to `main`).
- Report at the end: branch, commit hash, PR URL, checks run and skipped, and
  anything left for the user (for example opening the PR ready for review).
