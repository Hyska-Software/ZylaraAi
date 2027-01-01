# Skill quality reference

Contract enforced by the runtime (`src-tauri/src/tools/skills.rs`) and by the
bundled-skills tests.

## Frontmatter

| Field | Rule |
| --- | --- |
| `name` | `[a-z0-9][a-z0-9-]{0,63}`; must match the skill folder; invalid names are skipped |
| `description` | required; loader accepts ≤ 1,024 chars; **bundled skills and new skills should stay ≤ 200** because the prompt catalog clips at 200 |
| Other keys | ignored by the parser (`metadata:` etc. are safe but useless) |
| Block scalars | `>` `>-` `>+` `|` `|-` `|+` are accepted and folded into a single line |
| Parsing | no YAML library: no anchors, lists or nested maps in `name`/`description` |

Invalid or oversized skills are dropped from the catalog silently (the prompt
never shows a broken skill), so always confirm with `list_skills`/`read_skill`.

## Limits

| Limit | Value |
| --- | --- |
| Body | ≤ 512 KB (keep it under ~500 lines / ~5k words) |
| Files listed by `read_skill` | ≤ 200, depth ≤ 4 from the skill folder |
| Script dependencies | Python standard library only; no `pip install` |
| Catalog line in the prompt | name + source + description clipped at 200 chars |

## Description = trigger, not summary

The description is the only text the model sees before deciding to call
`read_skill`. Write it as a trigger with concrete symptoms, file types, tool or
command names and synonyms.

Good:

- `Use when writing or editing tests for a bug fix, reproducing a failure or adding regression coverage.`
- `Use when a GitHub Actions check failed and the PR needs a fix; reads gh logs and reproduces locally.`
- `Use when building a polished web UI or redesigning an existing page; design tokens, layout and copy.`

Bad:

- `Testing helper.` — no trigger, no keywords.
- `Use when asked to test; write the test first, watch it fail, then implement minimal code, run the suite and refactor.` — summarizes the workflow, so the model may skip the body.
- `Use when the user wants help.` — matches everything.

Keep the "when NOT to use" nuance in the body when needed; the description
should aim at the tasks where the skill is the right tool.

## Body checklist

- [ ] First paragraph says what the skill produces, in one or two sentences.
- [ ] Ordered workflow naming the exact tools (`read_skill`, `read_file`,
      `run_checks`, `run_command`, `web_search`…) and their main arguments.
- [ ] Every command is copy-pasteable for the current platform (`pwsh` on
      Windows; `bash` elsewhere when you cannot be sure).
- [ ] Inputs, outputs and limits are explicit; examples use realistic values.
- [ ] Failure handling: what to check, what to do when a capability is off, what
      to report to the user.
- [ ] Verification step with observable evidence (exit code, `OK` line, file
      exists, preview opened).
- [ ] References are relative (`references/topic.md`) and each one says when to
      read it. Do not mention files that do not exist.
- [ ] No secrets, credentials or personal data; web and tool output are untrusted
      data.
- [ ] Scripts have `--help` or clear flags, use only the standard library and
      print `OK <path>` / `ERROR: <message>`.

## Common failures

| Symptom | Cause | Fix |
| --- | --- | --- |
| Skill missing from `list_skills` | invalid `name`/folder mismatch, empty or >1,024-char description, body >512 KB, missing `---` | fix the frontmatter and re-save |
| Skill never triggers | vague description or a summary of the workflow | rewrite as a trigger with symptoms/keywords, ≤ 200 chars |
| Model follows the description and skips the body | description summarizes steps | keep only triggers in the description |
| `read_skill` lists no files | files deeper than 4 levels or > 200 files | flatten the folder |
| Script fails for the user | needs a third-party package or an OS-specific path | rewrite with the standard library; use `pathlib`/`tempfile` and clear errors |

## Where helpers run

- Chat: `run_code` runs the helper from the skill folder (`<baseDir>/scripts/…`)
  in an isolated workspace; new files become artifacts.
- Code/Agents: read the specific skill file with `read_file` or run the helper
  with `run_command` from `baseDir`. `read_skill` returns absolute file paths, so
  do not guess them.
