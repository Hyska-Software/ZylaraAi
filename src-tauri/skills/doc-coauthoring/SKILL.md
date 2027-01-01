---
name: doc-coauthoring
description: Use when co-authoring a document, spec, proposal or decision doc with the user: gather context, refine section by section and test it with a fresh reader before delivery.
---

# Document co-authoring

Guide the user through collaborative document creation instead of dumping a
finished draft. Three stages: **context**, **structure and refinement**,
**reader testing**. Offer the workflow in one short paragraph; if the user
prefers freeform, write freeform.

## Stage 1 — Context

Ask for the essentials (the user can answer in shorthand):

1. Document type (spec, proposal, decision doc, RFC, guide, report).
2. Primary audience and what they need to decide or do.
3. Desired impact / success criterion.
4. Template or format constraint (if one exists, read it).
5. Anything non-negotiable.

Then invite a context dump: background, alternatives rejected, constraints,
data, links. Ask 5–10 specific gap questions only after the dump. Pull context
from files/artifacts (`read_file`, `list_artifacts`/`read_artifact`) or the web
when the user points to them. Stop when edge cases can be discussed without
explaining the basics.

## Stage 2 — Structure and refinement

- Propose the outline (3–6 sections) and agree on it before writing.
- Create the scaffold early: Chat `create_file("doc-<slug>.md", "# Title\n\n## Section\n[To be written]\n…")`;
  Code `write_file("docs/<slug>.md", …)`.
- Work section by section, starting with the section with the most unknowns:
  1. ask 3–5 focused questions;
  2. brainstorm 5–12 candidate points quickly;
  3. let the user keep/remove/combine (parse freeform replies);
  4. draft the section into the file with `edit_file` (Code) / a new
     `create_file` version (Chat — or edit re-delivered content), never reprint
     the whole doc in chat unless asked;
  5. iterate on specific feedback until the user accepts it.
- Near the end, re-read the whole document for flow, contradictions, filler and
  consistency; tighten or cut.
- Write in the user's language and voice; concrete over generic; keep headings
  parallel; tables for comparisons; links and sources where relevant.

## Stage 3 — Reader testing

Test the document with a fresh perspective (no conversation context):

- In Code/Agents, delegate `task` (`general` or `explore`) for each reader
  question: pass the document path/content and the question, and ask for the
  answer plus any ambiguity or assumed knowledge. Summarize what the reader got
  right/wrong.
- Without subagents, read the doc cold yourself and answer 5–8 likely reader
  questions; list gaps.

Fix ambiguous or contradictory sections by looping back to refinement. When the
reader answers consistently, finish with a recommendation for the user's own
final read-through and fact check.

## Tips

- Keep the user in control: confirm before writing a section if the answers are
  missing.
- Use `ask_user` for blocking choices (audience, tone, scope); do not ask about
  style trivia.
- No secrets or private data in the document; mark assumptions explicitly.
