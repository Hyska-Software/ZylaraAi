---
name: address-pr-comments
description: Use when a pull request has review comments to address: fetch every thread with gh, triage each one, implement the accepted changes, verify and reply or resolve.
---

# Address PR review comments

Work through every comment on a pull request, not only the first one. Use the
Code layout with `run_command` (the `gh` CLI must be installed and
authenticated: `gh auth status`).

## 1. Fetch all feedback

```powershell
gh pr view <pr> --json number,url,title,headRefName,baseRefName,reviewDecision
gh api "repos/{owner}/{repo}/pulls/<pr>/comments" --paginate      # inline review comments
gh api "repos/{owner}/{repo}/pulls/<pr>/reviews" --paginate      # review bodies (summary comments)
gh api "repos/{owner}/{repo}/issues/<pr>/comments" --paginate    # conversation comments
```

`{owner}`/`{repo}` come from `gh repo view --json nameWithOwner -q .nameWithOwner`
or `git remote get-url origin`. For unresolved-thread state use GraphQL:

```powershell
gh api graphql -f query='query($owner:String!,$name:String!,$pr:Int!){repository(owner:$owner,name:$name){pullRequest(number:$pr){reviewThreads(first:100){nodes{id isResolved isOutdated path line comments(first:20){nodes{databaseId author{login} body}}}}}}}' -F owner=<owner> -F name=<repo> -F pr=<number>
```

## 2. Triage every comment

Make a list with one row per comment/thread: id, path/line, author, summary,
decision.

| Decision | When |
| --- | --- |
| **Change** | the request is valid and in scope of this PR |
| **Already fixed** | the thread is outdated or the code already does it (cite the line) |
| **Push back** | the suggestion is wrong, conflicts with the spec or repo rules — reply with evidence |
| **Question** | needs the reviewer's answer before changing code |

Do not silently skip a comment. If a request needs a product decision, ask the
user (`ask_user`) or reply in the thread.

## 3. Implement and verify

- Read the files at the cited lines (`read_file`) before editing; make minimal
  `edit_file` changes per point.
- After a batch of changes, run the narrowest checks (`run_checks` /
  `run_command`); add a regression test when a comment reveals a missing case
  (`test-driven-development`).
- Commit and push to the PR branch per the repo rules (topic branch, never
  `main`): see `ship-changes`.

## 4. Reply and resolve

- Inline reply: `gh api "repos/{owner}/{repo}/pulls/<pr>/comments/<comment-id>/replies" -f body="<reply>"`.
- General comment: `gh pr comment <pr> --body "<reply>"`.
- Reply per point with what changed (`path:line` or commit) or why not (with
  evidence). Keep replies short and factual.
- Resolve the thread only after the reply/push:
  `gh api graphql -f query='mutation($id:ID!){resolveReviewThread(input:{threadId:$id}){thread{isResolved}}}' -F id=<thread-id>`.
  Leave threads that still need a reviewer decision unresolved.

## 5. Report

Finish with a short table: comment → decision → file/commit → status, the checks
run (exit codes), the pushed commit/branch and any threads still open.
