# Commit and PR reference

## Commands (PowerShell; use the equivalent bash on Unix)

```powershell
gh --version
gh auth status

git status -sb
git branch --show-current
git diff
git add path/to/file1 path/to/file2
git commit -m "fix(parser): handle empty input without crashing"

git push -u origin feat/my-topic

# Existing PR for this branch?
gh pr view (git branch --show-current) --json number,isDraft,url

# Create a draft PR from a body file
gh pr create --draft --head feat/my-topic --title "fix(parser): handle empty input without crashing" --body-file pr-body.md
Remove-Item pr-body.md
```

## Finding the PR template

```powershell
git rev-parse --show-toplevel
Get-ChildItem .github -Recurse -File -Include *.md |
  Where-Object { $_.FullName -match 'pull_request_template' }
```

Candidates in order: `.github/pull_request_template.md`,
`.github/PULL_REQUEST_TEMPLATE.md`, one `*.md` under
`.github/pull_request_template/` or `.github/PULL_REQUEST_TEMPLATE/`. Multiple
templates → ask the user. Use the repo-relative path with `--template`.

## Commit message types

| Type | Use for |
| --- | --- |
| `feat` | new user-facing capability |
| `fix` | bug fix for the user |
| `docs` | documentation only |
| `refactor` | internal code change without behavior change |
| `test` | tests only |
| `chore` | build, tooling, dependencies |
| `style` | formatting only |
| `perf` | performance improvement |

## Fallback PR body

```markdown
## Why

<The problem or need, with cause and effect where useful.>

## What Changed

<The net implementation change in concise prose.>

## Verification

<Only when there is behavioral evidence worth preserving: reproduced bug,
before/after, targeted test or manual scenario with input and observed outcome.>
```

## Rules checklist

- [ ] Explicit user request to commit/push/open a PR.
- [ ] Never commit to `main`/`master`; topic branch pushed to the remote.
- [ ] Only the task's files staged; no secrets, no unrelated user changes.
- [ ] Checks run for every changed ecosystem; failures fixed or reported.
- [ ] PR is created as draft; an existing PR is updated without flipping its
      draft/ready state.
- [ ] PR body follows the repository template when one exists; explains *why*
      first; references only net changes; no absolute local paths.
- [ ] No version bumps, tags, releases, or workflow edits.
