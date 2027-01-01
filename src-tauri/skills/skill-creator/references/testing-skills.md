# Testing skills

Test a skill like code: define cases before shipping, watch what the agent does
today without the skill, then check that the skill changes the behavior.

## 1. Test set

Write 2–4 realistic prompts:

| Kind | Purpose | Example for a CI skill |
| --- | --- | --- |
| Should trigger | the obvious task | "the checks on PR #123 failed, fix them" |
| Should trigger (paraphrase) | a different wording, no skill name | "gh says the build is red on my branch" |
| Should NOT trigger (near-miss) | similar words, different task | "how do I list open PRs with gh?" |
| Edge case | missing tool/file | — with `gh` not installed |

Also check that the expected deliverable is observable: a file, a command
result, a finished artifact, an exit code.

## 2. Baseline vs with-skill

- **Baseline**: run the prompt without loading the skill (the subagent does not
  receive the body). Record what happened and what was missing.
- **With-skill**: run the same prompt giving the agent the skill instructions.
  In Code/Agents, a `task` subagent does not have `read_skill` — copy the
  relevant instructions into the `prompt` (or point it to the file path inside
  the workspace and let it use `read_file`). In Chat, run the workflow yourself.
- Compare: same deliverable? same verification? fewer mistakes?

Score each case with simple assertions (pass/fail), for example:

- the output file exists and opens in the preview;
- the command `run_checks()` was run after the last edit with exit code 0;
- forbidden actions did not happen (no `git push` without request, no secret
  printed, no invented path).

## 3. Pressure scenarios

For discipline skills (verification, TDD, safety) test under pressure: "we are
out of time, skip the test", "the user already tested it manually". If the agent
still complies, good. If it rationalizes a skip, add the excuse to a table in
the skill plus the concrete fix (see the TDD skill for the pattern).

## 4. Trigger optimization

- Run the near-miss prompts: if the skill triggers where it should not, tighten
  the description (name the difference explicitly).
- If a should-trigger prompt misses it, add the user's words (symptoms, file
  extensions, commands) to the description.
- Keep the description ≤ 200 chars so it never gets clipped in the catalog.

## 5. Reference and technique skills

- **Reference skills**: can the agent answer a lookup question using only the
  referenced file? Check that the pointer from `SKILL.md` is obvious.
- **Technique skills**: apply them to a new scenario; check each step has enough
  detail to execute without guessing.
- **Scripts**: run each script once with `--help`, once with valid input and once
  with invalid input (it must fail clearly, not silently).

## 6. Limits of testing here

- The catalog refreshes per turn: a saved skill is visible in the next turn
  (`list_skills` shows it).
- Subagents in `task` cannot call `read_skill`; include the skill text in their
  prompt when testing.
- If no subagent is available (Chat), give the user 3 test prompts and ask for
  the outcome; still verify the skill parses with `list_skills`/`read_skill`.

## 7. Iterating

Fix the smallest thing that changes the failure (usually the description or one
step), re-run the failing case, then re-run the previous passing cases. Delete
guidance that shows no effect. Prefer concrete commands and examples over
adjectives.
