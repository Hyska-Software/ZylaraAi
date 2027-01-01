---
name: receiving-code-review
description: Use when the user or a reviewer gives feedback on code you wrote; verify each point, fix what is right, push back with evidence when needed, re-test and summarize.
---

# Receiving code review

Treat review feedback as a list of claims to verify, not as orders to obey
blindly and not as criticism to argue with.

## Workflow

1. **List every point.** Number the comments so nothing is silently dropped,
   including questions and small nits.
2. **Verify each claim against the code.** Read the cited lines and their
   callers; reproduce the behavior when practical. Decide for each point:
   - **Valid → change it** (minimal fix, no unrelated refactor);
   - **Already handled** — show the line/test that covers it;
   - **Incorrect or conflicts with the requirements** — reply with concrete
     evidence (code path, test, spec or repo rule) and propose an alternative.
3. **Implement the accepted fixes** one point at a time. If a fix reveals a gap
   in tests, add the regression test first (`test-driven-development`).
4. **Re-verify** with the narrowest checks covering the touched code;
   report real exit codes and results.
5. **Reply per point** (in chat or PR thread): what changed with `path:line`, or
   why not with evidence. Keep it concise and factual.
6. **Ask only when it blocks**: if the feedback contradicts the user's
   requirements or repo rules, use `ask_user`/the thread before guessing.

## Rules

- Do not blindly comply with a suggestion that breaks behavior, tests or repo
  rules.
- Do not disagree without evidence. "Works on my machine" is not evidence.
- Do not resolve a review thread until the change is pushed/replied — see
  `address-pr-comments` for GitHub threads.
- Summarize at the end: accepted / rejected / needs decision, with the files
  changed and the checks run.
