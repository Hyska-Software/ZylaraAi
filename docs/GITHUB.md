# GitHub — pull requests and issues in Zylara

A mostly read-only surface plus explicit actions on the active workspace
repository. This document is the contract for the modules that reference
`docs/GITHUB.md` in the code: `src-tauri/src/github/**`,
`src-tauri/src/commands/github.rs` and `src/components/code/github/**`.

## 1. Scope

- The list of pull requests and issues, the detail of each item and day-to-day
  actions (merge, review, comments, labels, assignees, reviewers, draft/ready,
  update branch, checkout).
- The repository is always the active workspace's, resolved from the `git`
  remote; there is no repository selector.
- The token never reaches the renderer: the backend resolves it, uses it and
  discards it.

Out of scope for now: auto-merge, inline review comments, PR timeline (the
issue timeline is covered in section 6), background notifications and
re-running checks.

## 2. Credentials and repository

`resolve_token` (`commands/github.rs`) uses, in this order:

1. `secrets.json` (token saved by the connection dialog);
2. environment variable (`GITHUB_TOKEN`/`GH_TOKEN`);
3. `gh auth token`.

The `gh` probe is cached for 60 s (`GH_CLI_CACHE_TTL`) and never runs when
there is a cheap source — opening a menu must not spawn a process or open a
console on Windows.

`resolve_repo` reads the workspace remote (`workspace::git::remote_url`) and
accepts HTTPS, SSH (`ssh://` and `git@host:owner/repo`) and GHES on any
hostname outside the known forge list (`remote.rs`). `github.com` uses
`api.github.com` and GraphQL; any other host uses `https://{host}/api/v3` and
does **not** have GraphQL (`GitHubRepoRef::graphql_available`).

## 3. IPC commands

All return `Result<T, String>` with a localized message (`github.errors.*`).
Names in `snake_case` in Rust, `camelCase` arguments in the renderer (`api.ts`).

| Group | Commands |
| --- | --- |
| Account | `github_account`, `github_set_token`, `github_clear_token` |
| Connection | `github_connection` |
| Lists | `github_list_pull_requests`, `github_list_issues` |
| Details | `github_pull_request`, `github_pull_request_files`, `github_pull_request_commits`, `github_issue`, `github_issue_timeline` |
| Metadata | `github_labels`, `github_assignable_users`, `github_milestones`, `github_branches` |
| PR | `github_create_pull_request`, `github_update_pull_request`, `github_merge_pull_request`, `github_request_reviewers`, `github_mark_pull_request_ready`, `github_convert_pull_request_to_draft`, `github_update_pull_request_branch`, `github_submit_review`, `github_checkout_pull_request` |
| Issue | `github_create_issue`, `github_update_issue`, `github_set_issue_locked` |
| Common | `github_add_comment`, `github_update_comment`, `github_delete_comment`, `github_set_labels`, `github_set_assignees` |

## 4. Lists

`filters::pull_requests`/`filters::issues` produce a `ListRequest` with path,
sorted query, page and `search`.

- Simple case: `/repos/{owner}/{repo}/pulls` or `/issues`.
- Any combination of `search`, `label`, `author`, `assignee`, `stateReason`
  (issues) and `reviewRequested` (PRs) uses `/search/issues` with qualifiers
  (`is:pr`/`is:issue`, `state:`, `label:"…"`, `author:`, `assignee:`,
  `review-requested:`, `reason:"…"`, `head:`, `base:`, `milestone:"…"`).
- `stateReason` (`completed`/`not_planned`) always queries the search path with
  `state:closed` + `reason:completed` or `reason:"not planned"`, even when the
  state filter is set to `all`.
- `head` in REST carries `owner:`; in search only the branch goes.
- An unknown `state` falls back to `open`; `per_page` is capped at 100 and
  `page` at 1000.
- The response envelope is read from the `Link` header (`hasNext`).

Known limitation: rows coming from `/search/issues` have no refs or diff
statistics (`headRef`/`baseRef` empty, `additions`/`deletions` 0).

## 5. Pull request detail

`github_pull_request` aggregates, in parallel when possible:

- `GET /pulls/{n}` → `GitHubPullRequestDetail.summary` + body + mergeability;
- `GET /commits/{sha}/check-runs` and `GET /commits/{sha}/status` →
  `checks` (counters), `checkRuns` (name, status, conclusion, links) and
  `statuses` (legacy contexts);
- `GET /pulls/{n}/reviews` → `reviews` + `reviewDecision`;
- `GET /issues/{n}/comments` → `comments`.

Review/comment collections are paginated up to 10 pages (100 per page).
A failure in the check calls is silent: the PR still opens with `state: "none"`.

### 5.1 `reviewDecision` (REST heuristic)

Computed in `map::review_decision`, it is not the GraphQL `reviewDecision`:

1. the last non-`COMMENTED`/`PENDING` review from each author wins (`DISMISSED`
   clears a previous approval);
2. any `CHANGES_REQUESTED` → `changes_requested`;
3. otherwise, any `APPROVED` → `approved`;
4. otherwise, if there are pending reviewers → `review_required`;
5. otherwise `null`.

`approvedCount`/`changesRequestedCount` come with the detail. Branch protection
rules remain GitHub's at merge time.

### 5.2 Checks

`checkRuns` maps `WireCheckRun` (includes `detailsUrl`/`htmlUrl` and timestamps);
`statuses` maps `WireCombinedStatus.statuses`. The renderer derives each row's
state: `success|neutral|skipped` → ok, missing conclusion → in progress,
anything else → failure.

## 6. Issues

`github_issue` returns `GitHubIssueDetail` (summary, body, `locked`, `closedAt`,
milestone and comments paginated up to 10 pages). `github_issue_timeline`
aggregates `GET /issues/{n}/timeline` over up to 5 pages (100 events each):

- `map::issue_timeline` normalizes `labeled`/`unlabeled`, `assigned`/`unassigned`,
  `milestoned`/`demilestoned`, `closed`/`reopened`, `renamed`, `referenced`,
  `cross-referenced`, `locked`/`unlocked` and `pinned`/`unpinned`;
- `commented` is discarded (the conversation already renders the comments) and
  unknown events are ignored, so a new GitHub event does not break the tab;
- `cross-referenced` fills `reference` and feeds `linkedPulls` (deduplicated by
  number, with `sameRepository` deciding between internal tab and browser);
- `truncated` signals when the page limit cut off events.

Specific actions:

- **Lock/unlock**: `github_set_issue_locked` uses `POST`/`DELETE
  /issues/{n}/lock` (204; `post_ok` ignores the body). The UI shows the item
  from the detail's `locked` state.
- **Milestone**: picker in the header via `github_update_issue` with
  `milestone`/`clearMilestone`; the creation dialog also sends `milestone`
  to `github_create_issue`.
- **List filters**: `assignee` (assigned to me), `sort`
  (`created`/`updated`/`comments`) and `stateReason`; the reason forces
  `/search/issues` with `state:closed` + `reason:completed` or
  `reason:"not planned"`.

## 7. Mutations and rules

- **Merge**: `PUT /pulls/{n}/merge` with method, `sha` (protection against a
  moved head) and `deleteBranch`; the branch is only deleted when the head
  belongs to the repository. The result carries `branchDeleted: true|false|null`
  for the toast.
- **Reviewers**: the backend computes the delta (add/remove) against the current PR.
- **Draft/ready**: GraphQL only (`markPullRequestReadyForReview`,
  `convertPullRequestToDraft`) and only on `github.com`; on GHES the action is
  hidden in the renderer and rejected by `github.errors.graphqlUnavailable`.
- **Update branch**: `PUT /pulls/{n}/update-branch` with optional
  `expectedHeadSha`; the response may be 202/204, so the client uses `put_ok`
  (only the status matters). Unavailable for the API is reported as
  conflict/validation.
- **Checkout**: `fetch refs/pull/{n}/head` + local branch `pr-{n}`
  (`workspace::git::fetch_pull_request`). The renderer fires
  `zylara:code-workspace-refresh` so the CodePanel reloads the tree and branch.
- **Comments**: any authenticated user; author-only edit/delete is validated
  by GitHub.

## 8. Renderer cache (`githubStore`)

| Cache | Key | Invalidation |
| --- | --- | --- |
| `connections` | `workspaceId` | `loadConnection(refresh)` |
| `pullRequests` / `issues` | `gitHubListKey(workspaceId, filter)` | `invalidateLists(workspaceId)` after mutation |
| `pullRequestDetails` / `pullRequestFiles` / `pullRequestCommits` | `gitHubItemKey(workspaceId, number)` | `load*({ refresh: true })` |
| `issueDetails` / `issueTimelines` | same | `loadIssue`/`loadIssueTimeline({ refresh: true })` |
| `metas` | `workspaceId` | `loadMeta({ refresh: true })` |
| `labels` | `workspaceId` | `loadLabels({ refresh: true })` |
| `account` | — | 60 s TTL (`GITHUB_ACCOUNT_TTL_MS`) |

`connect`/`disconnect` clears the caches and increments `cacheEpoch` (view
effects depend on it to reload). The detail is refreshed silently when the
window gains focus (`useGitHubFocusRefresh`, minimum of 30 s) and mergeability
(`mergeable: null`) is re-queried up to 3 times.

## 9. UI

- `GitHubPullRequestsView`: central list tabs (`openCodePullRequests`),
  state/search/mine/review requested/label/sort filters, pagination, refresh,
  creation.
- `GitHubPullRequestView`: Conversation/Files/Commits/Checks sections, merge box,
  labels/assignees/reviewers, actions (open on GitHub, checkout, update branch,
  ready/draft, edit, close/reopen) and review.
- `GitHubIssuesView`: state/search/author/assignee/label/milestone/close
  reason/sort filters, pagination, creation with milestone.
- `GitHubIssueView`: Conversation/Activity sections, linked PRs, lock/unlock,
  labels/assignees/milestone, editing, closing with reason and comments.
- `GitHubShared`: error/empty/loading states, badges, pickers, connection
  dialog and shared hooks.

All copy comes from `code:github.*` in `src/locales/{en,pt-BR,es,zh-CN,fr,ru}`.

The surfaces follow the Clesson visual system (`docs/DESIGN.md` §3.2): flat
canvas (no ambient glow), `.ui-card` for headers, toolbars, list cards, merge,
files and commit groups, `.ui-info-card` for loading/empty/error notices,
comments and activity, `AgentIconTile` markers and the default Radix `Tabs`
capsule for the detail sections. Compact list filters and dialogs keep
`SegmentedControl`. Queries, cache keys, mutations and i18n keys do not depend
on the presentation layer.

## 10. Errors and limits

`GitHubError` classifies `network`, `timeout`, `unauthorized`, `forbidden`,
`rateLimited` (with reset in ms), `notFound`, `conflict`, `validation`, `server`
and `unsupported`; the message already comes localized from the backend. Reads
time out at 30 s and mutations at 60 s. The renderer does not poll aggressively:
focus refresh is limited to 30 s and the mergeability probe stops after 3 attempts.

## 11. How to extend

When adding a command:

1. domain type in `src-tauri/src/domain.rs` (`#[serde(rename_all = "camelCase")]`);
2. wire shape in `src-tauri/src/github/wire.rs` (fields `#[serde(default)]`);
3. pure mapping + test in `src-tauri/src/github/map.rs`;
4. command in `src-tauri/src/commands/github.rs` and registration in `src-tauri/src/lib.rs`;
5. binding in `src/lib/api.ts` and type in `src/lib/types.ts`;
6. loader in `githubStore` (with `refresh` and invalidation) when it is a read;
7. UI in `src/components/code/github` + keys in `src/locales/{en,pt-BR,es}`;
8. `cargo test --lib github`, `npm run typecheck`, `npx vitest run src/components/code/github`, `node scripts/check-i18n.mjs`.

Rules: never log the token, never build a URL from user input without clamping,
always return localized messages and keep mutations as an explicit user gesture
(the model does not call GitHub commands).
