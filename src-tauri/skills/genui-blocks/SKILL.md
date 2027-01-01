---
name: genui-blocks
description: Use when a structured answer benefits from a validated ui block — dashboard, comparison, tutorial, quiz, diagram or metrics — to pick components, follow the design rules and call validate_ui.
---

# Generative UI blocks

Use a `ui` block when the answer has structured, comparable or actionable
content: metrics, steps, timelines, checklists, tables, charts, quizzes,
diagrams, media or next actions. Do not use it for running prose or a tiny
answer, and never repeat the same data in prose and in the block.

The component catalog, props, limits and design rules are defined by the
contract in the session prompt (source of truth: `data/genui-contract.json`).
This skill tells you how to choose and combine components; read
`references/component-recipes.md` for ready structures.

## Non-negotiables

- Emit 1 block per response (maximum 2). With several components, wrap them in
  one root `stack`; a single leaf may be the only root.
- **Always call `validate_ui`** with the complete JSON before emitting; fix
  every error and emit only after `ok: true`. It is always available and does
  not count toward the data-tool budget.
- Props are plain text: no Markdown (`**`, `#`, links) inside props, no HTML or
  scripts; no decorative emojis; no ALL CAPS labels; no trailing period in
  labels or buttons.
- Real data only. Never invent numbers, series or labels to fill a component.

## Pick the component from the data

| The answer is about | Component |
| --- | --- |
| One headline metric with trend | `stat` (grid for 2–4) |
| Numeric series over time / categories | `chart` (`line`, `bar`, `area`, `pie` ≤ 7 slices) |
| Exact rows and values | `table` (columns 2–10, rows match columns) |
| Two-variable relation | `scatter` (2–40 points) |
| Matrix of values | `heatmap` (2–10 columns, ≤ 12 rows) |
| Profile over 3–8 axes | `radar` |
| OHLC price series | `candlestick` |
| Value vs target | `gauge` / `progress` |
| Stage conversion | `funnel` (2–8 stages) |
| Cumulative deltas | `waterfall` (2–12 items) |
| Ordered procedure | `steps` (mark current with `current`) |
| Events over time | `timeline` |
| Requirements / state list | `checklist` |
| Short specs | `keyvalue` |
| Bullet/numbered list, links | `list` |
| Definitions | `glossary` |
| Two options side by side | `comparison` (or `prosCons`) |
| Changes in code/files | `codeDiff`, `fileChanges` |
| Command and its output | `terminal` |
| Test summary | `testRun` |
| Recent actions | `activityFeed` |
| Structure / relations | `mindmap`, `conceptMap`, `diagram` (Mermaid) |
| Teaching | `lesson`, `walkthrough`, `examplePair`, `equation` |
| Media and places | `image`, `gallery`, `videoCard`, `linkPreview`, `productCard`, `entityCard`, `eventCard`, `mapCard`, `carousel` |
| Interactive practice / choice | `quiz`, `flashcards`, `choices` |
| Suggested next prompts | `actions` |
| Grouping / layout | `card` (needs title), `section` (title or eyebrow), `stack`, `grid` (children fill columns, ≤ 3 each), `tabs` (≤ 6), `reveal` |

## Composition rules (from the contract)

- Never nest `card` inside `card`; at most 4 `card`s per block.
- `callout` is deprecated — use plain Markdown for caveats and a `badge` for
  short status.
- Every `chart`, `gauge`, `funnel`, `waterfall`, `heatmap`, `scatter`, `radar`
  and `candlestick` needs a `title`.
- `grid`: the number of children must fill the columns (no empty cells).
- `table`: every row has exactly one cell per column; `≤ 8` columns is the
  comfortable limit.
- `actions`: labels are verb + object, ≤ 40 chars, at most one `primary`;
  `prompt` fills the composer (it does not send), `copy` copies text.
- `choices` needs `submitLabel`; submitting fills the composer — it never sends
  the turn. Use `ask_user` instead when the decision blocks the work.
- Compact: aim for ~60 components and ≤ 6 levels; omit decoration.
- `diagram.kind` matches the Mermaid diagram type (or omit `kind`).

## Validate and deliver

1. Build the JSON in one object `{ "components": [...] }`.
2. Call `validate_ui` with the full block; fix errors (paths point to the exact
   failing prop), then re-validate once.
3. Emit the block in a ```ui fence, with at most a one-line lead-in and a
   short follow-up; the block replaces the equivalent table/list in prose.
4. Offer 1–4 `actions` only when there is a real next step (see the examples in
   `references/component-recipes.md`).
