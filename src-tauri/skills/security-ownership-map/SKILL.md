---
name: security-ownership-map
description: Use when asked for security ownership or bus-factor analysis of a repository from git history: sensitive files, owners, orphaned code and hidden owners (JSON/CSV).
---

# Security ownership map

Build a people-to-file ownership graph from git history and flag security risks:
sensitive files with a low bus factor, orphaned sensitive code and people who
control most of a sensitive area. Works in the Code layout with `run_command`.

## Requirements

- A git repository and Python 3 (standard library only).

## Run the helper

```powershell
python "<baseDir>/scripts/ownership_map.py" --repo . --out ownership-map --since "12 months ago"
```

Options: `--since`/`--until` (git date range), `--stale-days 365`,
`--owner-share 0.5`, `--sensitive-config "<baseDir>/references/sensitive-patterns.csv"`
(default patterns cover auth, crypto, security, oauth, jwt, `*.pem`, `*.key`,
`*secret*`, `*token*`, `*password*`). The helper prints
`OK <out> <commits> <authors> <files> <sensitive>` and exits 0.

It writes into `--out`:

| File | Content |
| --- | --- |
| `summary.json` | totals, sensitive files, `bus_factor_hotspots`, `orphaned_sensitive_code`, `hidden_owners` |
| `files.csv` | path, touches, authors, bus factor, last touch, sensitive tags |
| `people.csv` | person, email, commits, files touched, sensitive touches |
| `edges.csv` | person → file touches (import into a graph tool if needed) |

## Answer the question

Read `summary.json` (it is bounded; if it is large, read `totals` plus one
section, or filter `files.csv` with `search_text`):

- **Orphaned sensitive code**: sensitive files untouched for longer than
  `stale-days`; combine with `bus_factor == 1` for the riskiest spots.
- **Bus-factor hotspots**: sensitive files where one person covers ≥ 50% of the
  history.
- **Hidden owners**: people controlling ≥ `owner-share` of a sensitive tag
  (for example most of the `auth` or `secrets` area).
- Compare against `CODEOWNERS` when present (`search_files` for it) to show
  ownership drift: paths whose history owner differs from the declared owner.

## Report

Give a short summary (range, commits, authors), then a table of the top
findings (`path`/`person`, tag, bus factor, last touch, why it matters) and
recommended actions: add a secondary maintainer, review isolated modules, fix
stale CODEOWNERS entries. Mention the exact command used and the output
directory. Do not commit the generated map unless the user asks.
