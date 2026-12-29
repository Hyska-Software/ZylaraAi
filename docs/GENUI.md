# Zylara — generative UI (interfaces the agent creates in chat, Code and Agents)

> Normative document for Zylara's **generative/interactive UI** system.
> Single source of truth in code: **`data/genui-contract.json`** (components,
> props, limits, icons, design rules and action semantics). This doc
> explains the contract in product language; if the two diverge, the contract
> wins and the doc must be fixed (`pnpm test` validates the examples here).
>
> Contract consumers: **system prompt** (`src-tauri/src/harness/prompt.rs`
> in Chat and `src-tauri/src/harness/code/prompt.rs` in Code and Agents),
> **agent validator/tool** (`src-tauri/src/tools/genui`), **renderer**
> (`src/lib/genui`, `src/components/genui`) and **parity fixtures**
> (`data/genui-fixtures.json`).

## 1. What it is

During a turn, the agent can emit fenced blocks with the `ui` language
containing **one declarative JSON object**. The interface validates/normalizes the JSON and
renders only whitelisted components — **never** `eval`, HTML or arbitrary
JS. It is how the agent delivers structured data (metrics,
comparisons, tables, steps) and **clickable next steps** (`actions`), instead of
dumping everything into Markdown.

The same contract applies in the **three layouts**: Chat, Code and Agents (the
threads and channels of the Agents layout use the Code profile). Chat, Code and the
legacy `agent` surface keep the full catalog below. The Agents layout has a
fourth, generation-only surface, **`agent_bubble`**, for its compact
conversation format: threads, channels and agent runs validate against exactly
seven components — `stack`, `actions`, `choices`, `checklist`, `progress`,
`stat` and `agentActionCard`. Everything else is rejected with
`ui.surface-unavailable` by `validate_ui` in those turns (the prompt only
documents the compact catalog and one canonical example). The renderer keeps
using the legacy `agent` parser so messages saved before this restriction still
render when the visual format is toggled.

The eight **Agents-only** legacy components (`taskCard`, `taskBoard`,
`handoffCard`, `agentMessage`, `routineCard`, `routineRuns`, `appCall` and
`teamPulse`) keep `"surfaces": ["agent"]` and remain available in the legacy
Agents catalog; `agentActionCard` is available in both `agent` and
`agent_bubble`. In practice, Agents threads and channels use the Code profile,
but receive the `agent_bubble` prompt/validation surface when they generate UI.
Real files are delivered through artifacts (`create_file`, `run_code`,
`attach_file`), never as GenUI media cards.

````markdown
```ui
{
  "version": 2,
  "components": [
    { "type": "card", "props": { "title": "Receita do trimestre" }, "children": [
      { "type": "stat", "props": { "label": "Receita", "value": "R$ 12,4 mi", "trend": "up" } },
      { "type": "actions", "props": { "items": [
        { "label": "Comparar com o trimestre anterior", "prompt": "Compare a receita deste trimestre com a anterior.", "tone": "primary" }
      ]}}
    ]}
  ]
}
```
````

The block is rendered inline in the message flow, with its own space
(`my-3`), with no visual “card inside card” and with the same typography as the chat.
For a response that is only a Mermaid diagram, emit a `ui` block with a
single `diagram` component (`source` and optional `kind`) as root — without an extra
`card`; the viewer already provides its own frame, controls and export.

## 2. Design principles

1. **Content first**: the interface serves the data; no superfluous frame.
   A root `card` with a `title`; no decorative UI.
2. **One idea per block**: 1 `ui` block per response is the default; 2 is the maximum.
   Flowing text stays in Markdown — generative UI is for what is
   structured, comparable or actionable.
3. **No duplication**: do not repeat in Markdown what is already in the block (and
   vice versa).
4. **Design system tokens**: the agent **does not choose colors, fonts, radii or
   shadows**. The renderer uses the tokenized `.genui-*` utilities (semantic
   colors, inset hairlines, surface gradients and motion derived from
   `--accent`, `--surface`, `--border` etc.). Style props do not exist in the
   contract.
5. **Compact and scannable**: clear hierarchy (title → metrics → detail),
   controlled density, tabular numbers, short labels.
6. **Interactive, but safe**: buttons only **suggest** (fill the composer)
   or **copy**. No action sends a message on its own, runs a command or changes
   app state.
7. **Accessible by construction**: `image.alt`, labels on `tabs`/`actions`/`link`
   are mandatory and checked by the validator; visible focus and keyboard handling are
   the design system's job.
8. **Graceful degradation**: invalid JSON or a component outside the whitelist →
   the block becomes code with the exact diagnosis; the rest of the response remains
   readable.
9. **pt-BR**: titles, labels and microcopy in Brazilian Portuguese, sentence
   case, no exclamation marks, no decorative emojis.
10. **Determinism**: the same JSON produces the same normalized tree on both
    sides (Rust and TypeScript) — guaranteed by the parity fixtures.
11. **No colored note boxes**: `callout` is **deprecated** for
    new responses (rule `ui.callout-style`). Notes, caveats and reminders
    are normal text or a blockquote in Markdown; `callout` only appears in old
    messages (render compatibility).

### 2.1 Visual system (Clesson UI, three layouts)

GenUI has its own tokenized layer in `src/styles/globals.css` (`.genui-root`,
`.genui-card`, `.genui-tile`, `.genui-inset`, `.genui-icon-tile`, `.genui-chip`,
`.genui-option`, `.genui-segmented`, `.genui-reveal`, `.genui-lift` and
keyframes `genui-*`). Like the rest of the product it draws frames with inset
hairlines (no closed `border` utility) and derives every color, radius, shadow
and glow from the semantic theme tokens, so Light, Dark and installed themes
recolor it automatically. Icons are **fill-free** (`.genui-icon-tile` applies
only the tonal glyph color — no background, tile or hairline); only numeric or
initial markers that are not icons (steps, lesson sections, app initials) use
`.genui-marker-tile`.

- **One renderer, three surface profiles (plus one generation catalog).**
  `GenUIRenderer` sets `data-genui-surface="chat|code|agent"` on `.genui-root`
  from the active `layoutMode` used by `GenUIBlock`. `agent_bubble` is a
  validation/prompt surface, not a fourth visual profile: bubble-format cards
  use the renderer's `agent` profile and the legacy parser stays permissive
  for stored history.
  - **Chat** — reading-first: balanced spacing, neutral hairline, soft top
    glint, low elevation, quiet hover lift and 260ms/8px reveal.
  - **Code** — workbench: compact padding/radii, crisp hairline, minimal
    elevation, mono-accented meta, stronger `code-bg` wells, 190ms/4px reveal
    and press-only feedback.
  - **Agents** — ambient instrument panel: translucent blurred cards,
    accent-tinted hairline, stronger glint and ambient wash, 300ms/10px reveal
    with stagger, accent rails and live dots on running/waiting states.
- **Intelligent, deterministic style variations.** Derived only from existing
  contract props/data: card role (`data-genui-role`: `kpi`, `data`,
  `actionable`, `agent`), unified tones (`genuiTone.ts`) for statuses, trends,
  `testRun`, file and event state, numeric table columns right-aligned with
  `tabular-nums`, chart peak/negative emphasis, `comparison` recommended in the
  accent variant, `progress` completion tone and live status dots. `.genui-grid`
  adapts to the transcript width with container queries (not viewport
  breakpoints).
- **Abas (`tabs`)**: rail compacto no padrão do context trigger/CompactRail —
  uma única pílula com `surface-hover` translúcido, hairline inset, brilho
  superior e separadores finos entre os itens (que desaparecem ao lado do item
  ativo). O `.ui-tabs-indicator` continua deslizando por baixo dos rótulos com
  a mesma transição fluida das abas atuais (420ms `--ease-swift`, geometria
  medida por `useSlidingIndicator`) e o painel entra pela direção da troca
  (`tab-panel-enter`), com o mesmo anel de foco e alvo de 32px.
- **Motion.** Staggered entrance reveal, one-shot card glint, hover/press,
  option check pop, sliding segmented indicator (`useSlidingIndicator`),
  animated `<details>` reveal, 3D flashcard flip, direction-aware
  quiz/carousel/walkthrough panels, one-shot SVG chart draw/grow/pop
  (`data-genui-anim`, staggered with `--genui-index`) and a softly pulsing live
  dot. Every animation/transform is disabled by `prefers-reduced-motion` and the
  in-app `html.reduce-motion`, keeping the final static state.

## 3. When to use (and when not to)

**Default**: use a `ui` block whenever you judge it viable and the response has data
or structure that the contract represents — the block replaces the equivalent
table/list. Markdown is for flowing text, explanations and simple lists;
do not duplicate the same content in both formats.

| Situation | Use |
| --- | --- |
| Compare metrics/indicators | `card` + `grid` of `stat` (+ `chart`) |
| Numeric series (month over month, categories) | `chart` `bar`/`line`/`area`/`pie` |
| Single metric against a target (SLA, quota, score) | `gauge` |
| Stage-by-stage conversion (sales funnel, onboarding) | `funnel` |
| Cumulative variation (revenue, costs, balance) | `waterfall` |
| Matrix by row and column (time × region) | `heatmap` |
| Correlation between two variables | `scatter` |
| Multi-dimensional profile (skills, attributes) | `radar` |
| OHLC financial series (open, high, low, close) | `candlestick` |
| Hierarchy of ideas (mind map) | `mindmap` (radial or tree) or `mindmapExplorer` (collapsible, with outline and details) |
| Short tabular data | `table` (up to 8 columns) |
| Schedule/steps | `timeline` or `steps` |
| Short specifications | `keyvalue` |
| News feed/cards with image, status and source | `section` + `stack` row + `image` (`size: thumb`) + `source`, or `newsFeed` with `items` (up to 6) |
| Video, product, event, place or profile with thumbnail and link | `videoCard`, `productCard`, `eventCard`, `mapCard` or `entityCard` |
| Link preview, image gallery or option comparison | `linkPreview`, `gallery` or `comparison` (2–4 options) |
| Diff, executed command, changed files or test results | `codeDiff`, `terminal`, `fileChanges` or `testRun` (Code and Agents layouts) |
| Agent identity and activity, with suggested actions | `agentCard` (container) + `actions`; `activityFeed` for history |
| Single task, task board or transfer between agents | `taskCard`, `taskBoard`, `handoffCard` (**Agents only**) |
| Channel/DM message, team and queues | `agentMessage`, `teamPulse` (**Agents only**) |
| Routine definition, run history and connected app result | `routineCard`, `routineRuns`, `appCall` (legacy **Agents only**) |
| Scheduled task or notice in the Agents bubble format | `agentActionCard` (+ `actions`) |
| Compact progress, steps or choices in the Agents bubble format | `checklist`, `progress`, `stat`, `choices`, `actions` inside `stack` |
| File attachment shown in the conversation | real artifact (`create_file`, `run_code` or `attach_file`) — not a GenUI card |
| Teaching with question and answer, cards or steps | `quiz`, `flashcards` or `walkthrough` (container) |
| Structured explanation (objective, sections, terms, example) | `lesson`, `glossary`, `examplePair` or `prosCons` |
| Concept map, formula, diagram or annotated code | `conceptMap`, `equation`, `diagram` (Mermaid with `kind`) or `annotatedCode` |
| Carousel of visual options with local pagination | `carousel` (2–8 items, no autoplay) |
| Note/caveat/reminder in the middle of a result | **Normal Markdown** (text or `>` blockquote) — never `callout` |
| Configuration/choice form | `choices` (radio/checkbox/segmented + submit) |
| Concrete next steps | `actions` (1–4 buttons) |
| Detail that can stay collapsed | `reveal` |
| Switch views of the same subject | `tabs` (2–4 tabs) |
| Flowing text, explanation, simple list, code | **Normal Markdown** |
| Long deliverable (document, CSV, HTML) | `create_file` tool (artifact) |
| Verification summary of a Code turn (tests/lint/build) | `card` + `grid` of `stat`/`checklist` (+ `actions`) |
| Compare approaches/libraries before implementing | `table` or `chart` + `actions` |
| Decision blocking implementation | `ask_user` (question card) — **not** `choices` |
| Implementation plan | `submit_plan` (Markdown in the plan card) — **never** `ui` inside the plan |
| Simple user question | text only (no UI) |

## 4. Structure and layout grammar

- Root: `{ "version"?: 2, "components": [...] }`. A raw array of components
  is also accepted and normalized. A missing `version` is valid.
- Each component: `{ "type": string, "props"?: object, "children"?: array }`.
- `children` **only** on containers: `card`, `stack`, `grid`, `tabs`, `reveal`,
  `section` (and on the deprecated legacy `callout`).
- Maximum depth: **8** levels (recommended ≤ 6); maximum of **120**
  components per block (recommended ≤ 60).
- Recommended hierarchy: **1 root `card`** (short title) → `grid` of
  `stat`/`chart`/`table` → `actions` at the end. Notes/caveats go in Markdown,
  outside the block (never in a colored box).
- `grid`: choose `columns` and fill the rows (2/4 children for 2 columns;
  3 children for 3 columns). Maximum 4 columns.
- `tabs`: each panel is a component (usually `stack`) with a short `props.label`
  (≤ 40 recommended; hard limit 80). 2–4 tabs with distinct purposes.
- No empty containers; no excess `divider` (max 2); no nested cards.

## 5. Component catalog

Per-component limits combine a **hard ceiling** (exceeded → truncation
with a `ui.text-truncated` warning) and, when a corresponding rule exists in §6, a
**recommended limit** that generates a design warning. Unknown props are
dropped with a warning — use exactly these names.

> **Universal visuals:** all didactic/interactive components accept
> `image?` (`imageSrc`), `alt?` and optional `svg?` — the same applies to items in
> `quiz`, `flashcards`, `carousel`, `glossary`, `conceptMap` and `lesson.sections`.
> `svg` takes precedence over `image`. Accepted sources for `image`: `http(s)`,
> `data:image/png|jpeg|webp|gif|svg+xml` and `asset://...` (local app
> resources). Inline or data-URI SVGs are sanitized; never accept arbitrary
> workspace paths. Interactions are **local**: revealing, flipping, paginating
> and advancing steps never send a turn on their own.

### 5.1 Layout (containers)

| Type | Props | Notes |
| --- | --- | --- |
| `card` | `title?` (≤ 80), `subtitle?` (≤ 160), `footer?` (≤ 120), `variant?` (`default\|accent\|muted`), `icon?` | Groups one unit. Every top-level card needs a `title`. Never nest a card inside a card. |
| `stack` | `direction?` (`column\|row`), `gap?` (`none\|sm\|md\|lg`), `align?`, `justify?`, `wrap?`, `label?` | Stacks/aligns children. `label?` identifies panels in `tabs`/`walkthrough`. |
| `grid` | `columns?` (1–4, default 2), `gap?` | Side-by-side metrics/cards. Fill the columns. |
| `tabs` | — (children = panels) | Each panel needs a short `props.label`. 2–4 tabs (max 6). |
| `reveal` | `title` (required), `open?` | Collapsible section for methodology/detail. |
| `section` | `title?` (≤ 100), `eyebrow?` (≤ 40), `description?` (≤ 200), `icon?`, `divider?` | Section header + content, **without** a card frame. Use for feeds, themed lists and numbered blocks. |
| `agentCard` | `name` (required), `role?`, `description?`, `avatar?`, `alt?`, `model?`, `queue?`, `status?` (`idle\|running\|waiting\|error\|offline`), `href?` | Agent identity card; accepts `children` (usually `actions`). |
| `walkthrough` | `title?`, `stepLabel?`, `image?`, `alt?`, `svg?` | Locally navigable steps; each `children` entry is a panel with `label?`. No automatic submission. |
| `divider` | `label?` (≤ 40) | Max 2 per block. |

### 5.2 Data

| Type | Props | Notes |
| --- | --- | --- |
| `table` | `columns` (2–10), `rows` (1–200), `caption?` | Each row with the same number of columns. Up to 8 recommended columns. Widths balanced by content with a floor/ceiling per column; narrow tables scroll horizontally. For many rows, deliver a CSV via `create_file`. |
| `chart` | `type` (`bar\|line\|area\|pie`), `data` (2–60 `{label, value}`), `title?`, `suffix?` | Title recommended (metric + unit). Pie ≤ 7 slices. A single value goes in `stat`. |
| `gauge` | `value` (required), `min?` (0), `max?` (100), `target?`, `suffix?`, `title?`, `caption?` | Single metric against a target; 240° arc with a `target` marker. |
| `funnel` | `stages` (2–8 `{label, value}`), `suffix?`, `title?`, `caption?` | Stage-by-stage conversion, relative to the previous stage. |
| `waterfall` | `items` (2–12 `{label, value, kind?}`, `kind` = `delta\|total`), `suffix?`, `title?`, `caption?` | Cumulative bars with connectors; `total` restarts from zero. |
| `heatmap` | `columns` (2–10), `rows` (1–12 `{label, values}`), `suffix?`, `title?`, `caption?` | Matrix with sequential scale and min/max legend. |
| `scatter` | `points` (2–40 `{x, y, label?}`), `xLabel?`, `yLabel?`, `title?`, `caption?` | Correlation between two variables; per-point labels up to 12 points. |
| `radar` | `axes` (3–8 `{label, value}`), `max?`, `title?`, `caption?` | Multi-dimensional profile with reference rings. |
| `candlestick` | `items` (2–30 `{label, open, high, low, close}`), `suffix?`, `title?`, `caption?` | OHLC financial series; up/down with color and an accessible table. |
| `mindmap` | `nodes` (3–60 `{id, label, parent?, description?}`), `root?`, `layout?` (`radial\|tree`), `title?`, `caption?` | One root; `parent` links nodes (duplicate/unknown parent/cycle are normalized). |
| `stat` | `label` (≤ 32), `value` (≤ 20), `trend?` (`up\|down\|flat`), `hint?` (≤ 100) | Tabular numbers; `hint` for the variation. |
| `progress` | `value` (0–`max`), `max?` (default 100), `label?`, `suffix?` | Completed fraction. |
| `timeline` | `items` (2–20 `{title, time?, description?, status?}`) | Status `done\|active\|pending\|error`; max 12 items. |
| `steps` | `items` (2–16 `{title, description?}`), `current?` | `current` is 1-based (0 = none). Max 10 steps; short `description` — long traces/formulas go in `table`/`code`. |
| `checklist` | `items` (1–20 `{label, description?, status?, icon?}`) | Status `done\|active\|pending\|disabled\|error` with icon + accessible text. Ideal for simulations and capabilities. |
| `keyvalue` | `items` (1–20 `{label, value}`) | Short pairs; > 12 use `table`. |
| `list` | `items` (1–40 strings or `{text, description?, href?, icon?, status?}`), `ordered?` | With `href` it becomes an external link; max 20 items. |
| `newsFeed` | `title?`, `items` (1–6 `{title, href, source?, publishedAt?, summary?, thumbnail?, alt?}`) | Thumbnails with `imageSrc`; each `href` opens in the default browser. |
| `comparison` | `title?`, `items` (2–4 `{name, price?, summary?, image?, alt?, highlights?, href?, recommended?, badge?}`) | `highlights` accepts up to 4 short texts; one option can be `recommended`. |
| `codeDiff` | `file` (required), `language?`, `additions?`, `deletions?`, `href?`, `lines` (1–40 `{kind, text, oldLine?, newLine?}`) | `kind` = `context\|add\|remove`; added/removed lines with accessible contrast. |
| `terminal` | `command` (required), `output?`, `exitCode?` (0–255), `duration?`, `cwd?` | Button copies the command; never executes anything. |
| `fileChanges` | `title?`, `summary?`, `href?`, `files` (1–30 `{path, status, additions?, deletions?}`) | `status` = `added\|modified\|deleted\|renamed\|untracked`. |
| `testRun` | `passed` (required), `failed` (required), `skipped?`, `duration?`, `command?`, `href?`, `failures?` (1–10 `{name, message?, file?}`) | Test summary with failures highlighted. |
| `activityFeed` | `title?`, `items` (1–12 `{actor, action, avatar?, alt?, target?, time?, href?, status?}`) | `status` = `done\|active\|pending\|error`; use for agent and channel history. |
| `glossary` | `title?`, `items` (1–12 `{term, definition, href?, image?, alt?, svg?}`) | List of definitions; each item accepts its own visual. |
| `prosCons` | `title?`, `pros` (1–6), `cons` (1–6), `summary?`, `image?`, `alt?`, `svg?` | Two columns with status text, not just color. |
| `conceptMap` | `title?`, `nodes` (2–8 `{id, label, description?, level?}`), `edges` (1–10 `{from, to, label?}`), visuals per node | Nodes grouped by `level` (0–3) + accessible textual list of relationships. |
| `annotatedCode` | `code`, `language?`, `annotations` (1–12 `{line, note}`), `image?`, `alt?`, `svg?` | Per-line notes with a copy button; never executes the code. |

### 5.3 Content

| Type | Props | Notes |
| --- | --- | --- |
| `callout` | `variant?` (`info\|warning\|success\|danger`), `title?`, `text?` | **Deprecated — do not emit.** Colored note box; only renders old messages (rule `ui.callout-style`). |
| `code` | `code`, `language?`, `title?` | Short snippet; long files become an artifact. |
| `quote` | `text` (≤ 600), `cite?` | Short quote with attribution — **no frame/border** (uniform borders rule). |
| `text` | `text` (required, ≤ 1200), `variant?` (`body\|muted\|lead\|strong\|small`) | Plain text paragraph (Markdown is not rendered inside props). |
| `badge` | `label` (≤ 24), `tone?`, `icon?` | Short status/label tag. |
| `image` | `src`, `alt` (required), `caption?`, `size?` (`full\|thumb\|avatar`), `aspect?` (`auto\|video\|square\|wide`) | `http(s)`, `data:image/png\|jpeg\|webp\|gif\|svg+xml` or `asset://...`; inline/data SVG is sanitized. In a `stack` row use `size: thumb`. |
| `source` | `label` (≤ 80), `href` (http(s)), `title?` (≤ 120) | Source/external link chip (site name); opens in the default browser. |
| `link` | `href`, `label` | Opens in the default browser. |
| `videoCard` | `title`, `thumbnail`, `alt`, `href` (required), `channel?`, `duration?`, `publishedAt?`, `badge?`, `aspect?` (`auto\|video\|square\|wide`) | Thumbnail with a visual play button and view link. |
| `linkPreview` | `href`, `title` (required), `description?`, `domain?`, `thumbnail?`, `alt?`, `kind?` (`article\|video\|product\|profile`) | Rich link preview; domain inferred from `href` when missing. |
| `gallery` | `columns?` (1–4), `aspect?` (`square\|video\|wide`), `items` (1–8 `{src, alt, caption?, href?}`) | `src` uses `imageSrc`; `alt` required per image. |
| `productCard` | `name`, `price`, `href` (required), `image?`, `alt?`, `oldPrice?`, `merchant?`, `rating?` (0–5), `reviews?`, `badge?` | Stars are SVG; rating and price in text. |
| `entityCard` | `name` (required), `avatar?`, `alt?`, `subtitle?`, `description?`, `href?`, `facts?` (1–6 `{label, value}`) | Person, company or place with short facts. |
| `eventCard` | `title`, `start` (required), `end?`, `location?`, `description?`, `image?`, `alt?`, `href?`, `status?` (`scheduled\|ongoing\|past\|cancelled`) | Date and location with cover image and textual status. |
| `mapCard` | `label`, `href` (required), `address?`, `latitude?`, `longitude?`, `image?`, `alt?`, `badge?` | Static thumbnail + link to open in maps; numeric coordinates. |
| `lesson` | `title`, `objective` (required), `prerequisites?`, `sections` (1–8 `{title, summary?, duration?}`), `outcomes?`, `href?`, visuals | Objective, numbered sections and learning outcomes. |
| `examplePair` | `before`, `after` (required), `beforeTitle?`, `afterTitle?`, `note?`, `direction?` (`to\|vs`), visuals | Two panels for a worked example or input/output. |
| `equation` | `latex` (required), `caption?`, `display?`, visuals | Sanitized KaTeX; failure falls back to readable LaTeX code. |
| `diagram` | `source` (required), `kind?` (`flowchart\|sequence\|class\|state\|er\|gantt\|mindmap\|timeline\|journey\|quadrant\|sankey\|xy\|block\|packet\|architecture\|git\|pie`), `title?`, `caption?`, visuals | Mermaid with `securityLevel: strict` + sanitized SVG; `kind` must match the `source` header (rule `ui.diagram-kind`); failure falls back to code. The shared viewer has zoom (wheel and buttons), drag pan, keyboard shortcuts, an expanded modal with optional fullscreen and export of the sanitized SVG or 2x PNG; `title` names the canvas, the modal and the exported file. It can be emitted alone as the block's single root component. |

### 5.4 Interaction

| Type | Props | Notes |
| --- | --- | --- |
| `actions` | `items` (1–4 {`label`, `prompt?` **or** `copy?`, `tone?` (`primary\|secondary\|ghost`), `icon?`}), `align?` (`start\|end`) | Each action must have **exactly one** of `prompt` or `copy`. At most one action can be `primary`. A label is a short verb + object, with no period. |
| `choices` | `options` (2–12 {`label`, `description?`, `icon?`}), `mode?` (`single\|multiple`), `layout?` (`list\|segmented`), `label?` (≤ 80), `default?` (labels), `countLabel?` (≤ 60), `submitLabel?` (≤ 40), `submitPrefix?` (≤ 300) | Selection form with local state (radio, checkbox, or segmented). With `countLabel`, it shows a synchronized counter and progress bar. The `submitLabel` button fills the composer with `submitPrefix + selection` — it never submits on its own. |
| `quiz` | `questions` (1–8 {`prompt`, `options`: 2–4 strings, `answer`, `explanation?`, `hint?`}), `title?`, `submitLabel?`, `submitPrefix?`, visuals | Reveals the answer and explanation locally; optional `submitLabel` fills the composer with the score. |
| `flashcards` | `cards` (1–12 {`front`, `back`}), `title?`, per-card visuals | Local flipping and navigation; no automatic submission. |
| `carousel` | `items` (2–8 {`title`, `description?`, `href?`, `image?`, `alt?`, `svg?`}), `title?`, `loop?`, `image?`, `alt?`, `svg?` | Local pagination with buttons and dots; no autoplay. Each item accepts at most one external link. |
| `mindmapExplorer` | `nodes` (3–60 {`id`, `label`, `parent?`, `description?`}), `root?`, `layout?` (`radial\|tree`), `defaultDepth?` (1–4), `title?`, `caption?` | Collapsible map with Map/Outline views, expand/collapse all, and a topic panel; all interactions are local and never submit a turn. |

Semantics:

- `prompt`: **fills the composer** with the text (the `zylara:suggest` event) for
  the user to review and send. It never submits on its own; it replaces the current
  composer draft, like the welcome-screen suggestions.
- `copy`: copies the text to the clipboard (with a discreet toast).
- `choices`: selection is **local**; submitting builds
  `submitPrefix + labels.join(', ')` and also fills the composer (the user
  reviews and sends it). Every `choices` needs `submitLabel` (the
  `ui.choices-submit` rule). The interface has no free-text inputs — the
  composer remains the only text field.
- `actions` should end the response with real next steps (e.g., “Compare
  scenarios” or “Generate a margin plan”); do not use them when there is no next step.
- `icon?` (in `actions`, `choices`, `checklist`, `section`, `badge`, `card` and
  `list`) accepts only the contract whitelist (25 names): `arrow-right`,
  `atom`, `book-open`, `calendar`, `check`, `chevron-right`, `clock`, `copy`,
  `database`, `download`, `external-link`, `file-text`, `flame`, `globe`,
  `layers`, `lightbulb`, `list-checks`, `plus`, `refresh-cw`, `search`,
  `settings`, `shield-check`, `sparkles`, `target`, `wrench`. An icon outside
  this list is omitted with a `ui.icon-unknown` warning.

### 5.6 Agents (Agents layout only)

These types have `"surfaces": ["agent"]` in the contract. They let the agent
describe tasks, delegations, routines, channels, teams, and actions in apps
connected through Composio. They are **not** accepted in Chat or Code: the block
falls back with `ui.surface-unavailable`. None of them runs an action, approval,
or tool — they are declarative summaries, with optional `actions` that only
fill the composer.

| Type | Props | Notes |
| --- | --- | --- |
| `taskCard` | `title?`, `taskId?`, `status` (required; `AgentTaskStatus` states), `owner?`, `priority?`, `brief?`, `acceptance?`, `due?` | Container: accepts `actions`/`choices` as children. |
| `taskBoard` | `title?`, `items` (1–12 {`title`, `status`, `id?`, `owner?`, `note?`}) | Groups items by status; use when there is more than one task. |
| `handoffCard` | `from`, `to`, `task?`, `summary?`, `nextSteps?`, `status?` (`pending\|accepted\|done\|declined`), `at?` | Result of `handoff_task`/delegation. |
| `agentMessage` | `from`, `content`, `channel?`, `role?` (`agent\|user\|system`), `at?`, `mentions?` | Excerpt from a channel message or DM. |
| `routineCard` | `title`, `agent?`, `schedule` (`interval\|daily\|event`), `when?`, `trigger?` (`schedule\|event\|manual`), `enabled?`, `lastStatus` (`never\|queued\|ok\|error\|running`), `nextRun?`, `lastRun?`, `href?` | Routine health. |
| `routineRuns` | `routine?`, `runs` (2–10 {`at`, `status`, `duration?`, `summary?`}; status `ok\|error\|queued\|blocked\|running\|retry`) | Recent execution history. |
| `appCall` | `app`, `tool?`, `status` (`pending\|running\|done\|error\|needs_connection\|needs_approval`), `title?`, `summary?`, `details?` (≤ 8 {`label`, `value`}), `result?`, `href?` | Summary of a Composio action; never include secrets. |
| `teamPulse` | `focus?`, `agents` (2–8 {`name`, `role?`, `status?`, `queue?`}; status `idle\|running\|waiting\|error\|offline`) | Compact view of the team and its queues. |

Canonical example (valid only on the `agent` surface; the same JSON is in
`data/genui-example-agents.json`):

<!-- surface: agent -->
```ui
{
  "components": [
    {
      "type": "card",
      "props": { "title": "Fila do time", "subtitle": "Tarefas e rotinas dos agentes" },
      "children": [
        {
          "type": "taskBoard",
          "props": {
            "title": "Quadro de tarefas",
            "items": [
              { "title": "Revisar relatório", "status": "review", "owner": "Revisor", "note": "Aguardando revisão final" },
              { "title": "Resumo diário", "status": "running", "owner": "Líder" }
            ]
          }
        },
        {
          "type": "routineCard",
          "props": {
            "title": "Resumo diário",
            "agent": "Líder",
            "schedule": "daily",
            "when": "09:00",
            "lastStatus": "ok",
            "nextRun": "Amanhã, 09:00"
          }
        },
        {
          "type": "actions",
          "props": {
            "items": [
              {
                "label": "Abrir quadro de tarefas",
                "prompt": "Mostre o quadro de tarefas do time com status e responsáveis.",
                "tone": "primary"
              }
            ]
          }
        }
      ]
    }
  ]
}
```

### 5.7 Agents bubble format (`agent_bubble` catalog)

The Agents-layout conversation format (default; `agentBubbleMessagesEnabled`)
uses a **compact generation/validation surface** named `agent_bubble`. Its
allowlist is exactly:

| Type | Role |
| --- | --- |
| `stack` | Invisible grouping for up to 4 root components (no page/card chrome). |
| `actions` | 1–4 next-step buttons that only fill the composer. |
| `choices` | Local option picker with `submitLabel`. |
| `checklist` | Short execution/status list with normalized statuses. |
| `progress` | One progress bar with label/value. |
| `stat` | One compact metric. |
| `agentActionCard` | New container for a scheduled task or notice: `title` (required, ≤ 80), `eyebrow?` (≤ 40), `description?` (≤ 240), `icon?`, `tone?` (`neutral\|accent\|success\|warning\|danger`), plus children (normally `actions`). Available in `agent` and `agent_bubble`. |

Everything else in this document is **outside** the Agents bubble allowlist:
`validate_ui` in an Agents-layout turn rejects it with `ui.surface-unavailable`
and the prompt does not advertise it. The renderer keeps using the legacy
`agent` parser, so existing messages that contain other components continue to
render; changing the visual format does not rewrite stored messages. The
canonical bubble example lives in `data/genui-example-agent-bubble.json`, and
the `agent_bubble` rules are filtered by each rule's optional `surfaces` list.
Text, tables, lists and code stay in Markdown; real files use artifacts
(`create_file`, `run_code`, `attach_file`) and never a GenUI media card.

## 6. UI/UX rules (design lint)

Every rule emits a **warning** (`warning`) with `code`, `path`, and `hint`. Warnings
do not block rendering, but the agent should fix them before emitting (the
`validate_ui` tool returns them). Source: `data/genui-contract.json → rules`.

### 6.1 Structure

| ID | Rule |
| --- | --- |
| `ui.root-count` | At most 4 root components; when there are several, group them in one `card`/`stack`. A single `diagram` may be the only root. |
| `ui.card-title` | Every top-level `card` needs a `title`. |
| `ui.card-nested` | Never nest a `card` inside a `card` (use `stack`/`divider`). |
| `ui.cards-count` | At most 4 cards per block. |
| `ui.grid-orphans` | `grid` children must fill the columns. |
| `ui.grid-crowded` | At most 3 children per column. |
| `ui.divider-count` | At most 2 dividers. |
| `ui.empty-container` | No empty containers. |
| `ui.callout-style` | **Never emit `callout`** (a colored note box): put caveats in Markdown and status in a `badge`. |
| `ui.section-header` | Every `section` needs a `title` or `eyebrow`. |

> Block limit: the guidance to use 1 block (at most 2) per response comes from
> `blocks.maxPerMessage` in the contract and is reinforced by the system prompt.
> It is not a per-block lint rule (the renderer sees one block at a time). In
> development, the harness logs when the limit is exceeded.

### 6.2 Data

| ID | Rule |
| --- | --- |
| `ui.chart-title` | Every visualization (`chart`, `gauge`, `funnel`, `waterfall`, `heatmap`, `scatter`, `radar`, `candlestick`) needs a `title` with a metric and unit. |
| `ui.chart-points-min` | At least 2 points; a single value should use `stat`. |
| `ui.chart-pie-slices` | Pie charts: at most 7 slices (group the rest under “Other”). |
| `ui.diagram-kind` | The `diagram` `kind` must match the Mermaid type in `source` (or be omitted). |
| `ui.mindmap-roots` | Every mind map needs one root (set `root` or connect all nodes with `parent`). |
| `ui.mindmap-depth` | At most 5 levels; split larger maps. |
| `ui.table-columns` | At most 8 visible columns. |
| `ui.table-arity` | Every row must have the same number of cells as the columns. |
| `ui.stat-long` | `label` ≤ 32, `value` ≤ 20, `hint` ≤ 100. |
| `ui.list-long` | At most 20 items; above that, split the list or use `table`. |
| `ui.timeline-long` | At most 12 events. |
| `ui.steps-long` | At most 10 steps. |
| `ui.keyvalue-long` | At most 12 pairs. |
| `ui.tabs-count` | At most 6 tabs (ideally 2–4). |
| `ui.density` | At most about 60 components and 6 levels per block. |

### 6.3 Copy (pt-BR)

| ID | Rule |
| --- | --- |
| `ui.markdown-in-props` | Props must be plain text: no `**bold**`, `# heading`, backticks, or Markdown links inside the block. |
| `ui.emoji` | No decorative emoji in titles or labels. |
| `ui.label-period` | Labels and buttons must not end with a period. |
| `ui.shouting` | Do not use ALL CAPS in labels. |

### 6.4 Interaction

| ID | Rule |
| --- | --- |
| `ui.action-primary` | At most one `primary` action. |
| `ui.action-label-long` | Action label ≤ 40 characters (verb + object). |
| `ui.duplicate-action` | Use distinct action labels. |
| `ui.choices-submit` | Every `choices` needs `submitLabel` (interactive selections must have a submit action). |

## 7. Accessibility (required rules)

- `image.src` and `image.alt` are required (with descriptive alternative text).
- Every `tabs` panel needs `props.label`.
- `actions[*].label` and `link.label` are required.
- Contrast, visible focus, targets ≥ 32px, keyboard support, and
  `prefers-reduced-motion` are the renderer/design system's responsibility. The
  interface exposes no style props, specifically to avoid breaking them.
- Never use color as the only indicator of meaning; use a `badge` with text
  (or the text itself in Markdown).
- The renderer marks action groups with `role="group"` and an accessible label;
  `choices` uses `radiogroup`/`group` with `aria-checked` per option and a
  segmented panel with visible focus; `checklist` announces status as text
  (`sr-only`) as well as with an icon. Charts have `<title>`/`aria-label`, and
  the visualization family (`chart`, `gauge`, `funnel`, `waterfall`,
  `heatmap`, `scatter`, `radar`, `candlestick`) repeats the data in an
  `sr-only` table. The validator rejects images without `alt`.
- `mindmap` exposes the tree in an `sr-only` list; `mindmapExplorer` uses
  `role="tree"`/`treeitem` with `aria-expanded`, `aria-selected`, accessible
  button labels, and an `aria-live` details panel. Its interactions (collapse,
  expand, change view, select a topic) are local.
- `source` and `list` items with `href` are buttons with an `aria-label`
  (“Open <site> in a new tab”) and never navigate inside the webview.
- Educational components use explicit roles: `quiz` = `radiogroup` with
  `aria-checked` and feedback in `aria-live`; `flashcards` = button with
  `aria-pressed` and an announced back side; `carousel` = `region` with
  `aria-roledescription="carousel"`, labeled dots, and no autoplay;
  `walkthrough` = steps with `aria-current="step"`.
- Every visual (`image`, `data:image/svg+xml`, inline `svg`) needs descriptive
  `alt` text. SVG is sanitized before injection; scripts, handlers, and
  `javascript:` URLs are removed. `equation` exposes the LaTeX in `aria-label`,
  and `diagram` falls back to code if Mermaid rendering fails.

## 8. Limits: hard vs. recommended

| Item | Hard (error → block falls back) | Recommended (warning → lint) |
| --- | --- | --- |
| Block source | 200,000 chars | — |
| Components | 120 | 60 (`ui.density`) |
| Depth | 8 | 6 (`ui.density`) |
| Text per prop | The prop's `maxChars` (e.g., `quote.text` 1,000) | `6 limits |
| Arrays | The prop's `maxItems` (e.g., `list.items` 40) | `6 limits |
| `table.columns` | 2–10 | 8 (`ui.table-columns`) |
| `chart.data` | 1–60 points | 2+ (`ui.chart-points-min`), pie ≤ 7 |
| `gauge` | Numeric `value` | `min` < `max`; title with unit (`ui.chart-title`) |
| `funnel.stages` | 2–8 | Conversion calculated from the previous stage |
| `waterfall.items` | 2–12 | `kind` = `delta`/`total` |
| `heatmap` | `columns` 2–10, `rows` 1–12 | Columns without values are left blank |
| `scatter.points` | 2–40 | Point labels for up to 12 points |
| `radar.axes` | 3–8 | `max` optional (default: highest value, rounded) |
| `candlestick.items` | 2–30 | Every item has `open`/`high`/`low`/`close` |
| `diagram.kind` | Contract enum | Must match `source` (`ui.diagram-kind`) |
| `mindmap.nodes` | 3–60 | One root; ≤ 5 levels (`ui.mindmap-depth`) |
| `mindmapExplorer.defaultDepth` | 1–4 | Branches open on mount |
| `actions.items` | 1–4 | One `primary`; label ≤ 40 |
| `choices.options` | 2–12 | `submitLabel` required (`ui.choices-submit`) |
| `checklist.items` | 1–20 | Use standardized statuses |
| `text.text` | 1,200 chars | Avoid long paragraphs inside the UI |
| `tabs` (panel label) | 80 chars | 40 (`props.label` should be short) |
| Unknown props | Discarded | `ui.unknown-prop` warning |
| Components outside the current surface or its `catalogs` allowlist (e.g., an Agents-only component in Chat/Code, or a dashboard/chart in `agent_bubble`) | `ui.surface-unavailable` error | The prompt filters the catalog and rules by surface; legacy render surfaces have no catalog |
| Invalid JSON | `ui.invalid-json` error | — |

Text over a hard limit is **truncated** with a `ui.text-truncated` warning;
numeric values outside the allowed range are **clamped** (`ui.clamped`); legacy
shapes are **normalized** (`ui.legacy-shape`). A block only falls back when
there is an **error** — warnings render with the normalized tree.

## 9. Diagnostics

### 9.1 Errors (block falls back to code)

| Code | Typical cause |
| --- | --- |
| `ui.invalid-json` | Malformed or empty JSON, a trailing comma, or a comment. |
| `ui.source-too-large` | The block is larger than 200,000 characters. |
| `ui.invalid-root` | Root is missing `components` (array). |
| `ui.empty` | `components: []`. |
| `ui.invalid-component` | A list item is not an object. |
| `ui.missing-type` | A component has no string `type`. |
| `ui.unknown-type` | Type is outside the whitelist (e.g., `iframe`). |
| `ui.surface-unavailable` | A component is not allowed in the current surface: an Agents-only legacy component in Chat/Code, or anything outside the seven-type `agent_bubble` catalog in the Agents bubble format. |
| `ui.invalid-props` | `props` is not an object. |
| `ui.invalid-children` | `children` is not an array. |
| `ui.children-not-allowed` | A leaf component has `children`. |
| `ui.missing-prop` | A required prop is missing or empty. |
| `ui.prop-type` | Invalid type/value (e.g., an unknown `enum` without a default). |
| `ui.invalid-url` | URL is outside `http(s)`/`data:image/...`. |
| `ui.array-size` | Array is below the minimum (e.g., `table.columns` has 1 item). |
| `ui.too-deep` / `ui.too-many-nodes` | Exceeds the limits in `8. |
| `ui.action-invalid` | An action does not have exactly one of `prompt`/`copy`. |
| `ui.tabs-empty` / `ui.tabs-label` | `tabs` has no panels or a panel is missing `label`. |

### 9.2 Warnings (renders normalized)

`ui.version-mismatch`, `ui.unknown-prop`, `ui.coerced`,
`ui.enum-default`, `ui.text-truncated`, `ui.array-truncated`, `ui.clamped`,
`ui.icon-unknown`, `ui.legacy-shape`, plus all `ui.*` rules in `6.

## 10. How correct output is ensured

1. **Single contract** (`data/genui-contract.json`): the prompt, Rust validator,
   TS renderer, and fixtures read the same file. No component list or rule is
   duplicated by hand.
2. **Prompt generated from the contract**: Chat and Code system prompts build
   the catalog, rules, and limits from the JSON. The prompt cannot document
   something the validator rejects (tests in `harness/prompt.rs` and
   `harness/code/prompt.rs` check every type and rule).
3. **Self-validation during execution** — the `validate_ui(block)` tool: the
   agent submits candidate JSON and receives `{ ok, errors, warnings, normalized }`
   with `code`, `path`, message, and hint. The workflow is draft → validate →
   fix → emit: emit the block only after `ok: true`. The prompt recommends
   **ideally no more than 2 validations** per response — the harness does not
   enforce a count. The `normalized` field can be used as the final JSON.
   The tool is available in both profiles (except to read-only Code subagents).
4. **Deterministic normalization before validation**: safe coercions and legacy
   shapes are resolved identically on both sides, so acceptable blocks do not
   fall back because of cosmetic differences.
5. **Double validation**: the **renderer revalidates everything** before
   rendering. This protects users: invalid JSON falls back to code with a visible
   diagnostic, never a broken screen. In development builds, the harness also
   logs diagnostics from the final text to stderr (there is no such release log,
   and the message is neither blocked nor altered).
6. **Rust↔TS parity through fixtures** (`data/genui-fixtures.json`): the same
   corpus runs in `cargo test` and `pnpm test`. For **all valid cases**, the
   entire normalized tree is compared (deep equal), along with error/warning
   codes (as a multiset, so duplicates count). Error cases compare codes and
   ensure no spec is produced. Individual `path` values and messages are not
   compared. Any divergence fails CI.
7. **UI tests**: renderer jsdom covers component rendering, actions
   (`prompt`/`copy`), fallback behavior, and accessibility contracts (action
   groups, `aria-current` on `steps`, textual `timeline` status). Prompt and
   `docs/GENUI.md` examples are validated by a test; an invalid doc example
   fails the test. The Code transcript also has a dedicated test for rendering
   the `ui` block and the “Validou a interface” line.
8. **Development feedback**: the renderer does **not** show design warnings in
   the interface. In DEV, they appear only in the **DevTools console** (with
   `code`/`path`/message), while the user sees the normalized tree. The harness
   logs invalid blocks under `debug_assertions`. In production, the renderer
   validation in item 5 applies.
9. **Structural accessibility**: required `alt`, `label`, and `title` fields
   are validator errors, not recommendations.
10. **Visual isolation**: `GenUIBlock` uses the `.zylara-genui` scope, and
    Markdown element styles live in `@layer components` (Tailwind utilities
    take precedence). This prevents Markdown margins on `p`, list padding/markers,
    and `details` borders from leaking into generative UI; alignment and spacing
    always follow the design system.

## 11. Agent checklist before emitting

- [ ] Is UI better than Markdown? (structured/actionable data)
- [ ] Use 1 block (at most 2); do not repeat the Markdown text.
- [ ] One root `card`/`stack`; top-level `card` has a `title`; no nested cards
      or empty containers.
- [ ] `grid` columns are filled; `table` rows align.
- [ ] `chart` has a `title` and unit (`suffix`), with at least 2 points.
- [ ] At most 4 `actions`; verb + object labels; one `primary`; end the response
      with real next steps.
- [ ] Keep text short and in pt-BR; no Markdown/HTML in props, decorative emoji,
      or periods in labels.
- [ ] All text fits the recommended limits (`6).
- [ ] URLs use `http(s)`; `image` has `alt`.
- [ ] In **Code**: the block complements the file/diff close-out (does not
      duplicate it), does not go inside the plan, and blocking decisions use
      `ask_user`.
- [ ] JSON has no comments or trailing commas; validate with `validate_ui` and
      emit only after `ok: true` (ideally no more than 2 validations per response).

## 12. Examples

### 12.1 Good — metrics + chart + next steps

```ui
{
  "version": 2,
  "components": [
    {
      "type": "card",
      "props": { "title": "Receita do trimestre", "subtitle": "Consolidado por mês" },
      "children": [
        {
          "type": "grid",
          "props": { "columns": 2 },
          "children": [
            { "type": "stat", "props": { "label": "Receita", "value": "R$ 12,4 mi", "trend": "up", "hint": "+12% vs. trimestre anterior" } },
            { "type": "stat", "props": { "label": "Churn", "value": "3,1%", "trend": "down", "hint": "Menor valor em 12 meses" } }
          ]
        },
        {
          "type": "chart",
          "props": {
            "type": "bar",
            "title": "Receita mensal (R$ milhões)",
            "suffix": " mi",
            "data": [
              { "label": "Jul", "value": 3.8 },
              { "label": "Ago", "value": 4.1 },
              { "label": "Set", "value": 4.5 }
            ]
          }
        },
        { "type": "quote", "props": { "text": "A margem bruta caiu 2 pontos por causa do desconto no marketplace.", "cite": "Relatório financeiro" } },
        {
          "type": "actions",
          "props": {
            "items": [
              { "label": "Comparar com o trimestre anterior", "prompt": "Compare a receita deste trimestre com a do trimestre anterior, canal por canal.", "tone": "primary", "icon": "arrow-right" },
              { "label": "Gerar plano de margem", "prompt": "Monte um plano de ações para recuperar 2 pontos de margem no próximo trimestre.", "icon": "lightbulb" }
            ]
          }
        }
      ]
    }
  ]
}
```

### 12.2 Good — tabs, collapsible details, and specifications

```ui
{
  "components": [
    {
      "type": "tabs",
      "children": [
        {
          "type": "stack",
          "props": { "label": "Resumo" },
          "children": [
            { "type": "keyvalue", "props": { "items": [
              { "label": "Receita", "value": "R$ 12,4 mi" },
              { "label": "Margem", "value": "38%" }
            ] } }
          ]
        },
        {
          "type": "stack",
          "props": { "label": "Metodologia" },
          "children": [
            { "type": "reveal", "props": { "title": "Como calculamos" }, "children": [
              { "type": "list", "props": { "items": [
                { "text": "Base: notas fiscais emitidas" },
                { "text": "Período: julho a setembro" }
              ] } }
            ] }
          ]
        }
      ]
    }
  ]
}
```

### 12.3 Good — table with a copy action

```ui
{
  "components": [
    {
      "type": "card",
      "props": { "title": "Receita por canal" },
      "children": [
        { "type": "table", "props": {
          "columns": ["Canal", "Receita", "Crescimento"],
          "caption": "Crescimento compara com o trimestre anterior.",
          "rows": [
            ["Direto", "R$ 6,2 mi", "+9%"],
            ["Parceiros", "R$ 4,1 mi", "+15%"],
            ["Marketplace", "R$ 2,1 mi", "+6%"]
          ]
        } },
        { "type": "actions", "props": { "items": [
          { "label": "Copiar tabela", "copy": "Direto;R$ 6,2 mi;+9%\nParceiros;R$ 4,1 mi;+15%\nMarketplace;R$ 2,1 mi;+6%" }
        ] } }
      ]
    }
  ]
}
```

### 12.4 Good — news feed with thumbnails, status, and sources

```ui
{
  "components": [
    {
      "type": "section",
      "props": { "eyebrow": "VCT Américas", "icon": "flame", "title": "Principais notícias" },
      "children": [
        {
          "type": "stack",
          "props": { "direction": "row", "gap": "md", "align": "start" },
          "children": [
            { "type": "image", "props": { "src": "https://example.com/mibr.png", "alt": "Equipe da MIBR no palco", "size": "thumb" } },
            { "type": "stack", "props": { "gap": "sm" }, "children": [
              { "type": "stack", "props": { "direction": "row", "gap": "sm", "align": "center" }, "children": [
                { "type": "badge", "props": { "label": "Confirmado", "tone": "success", "icon": "check" } },
                { "type": "text", "props": { "text": "23 de outubro", "variant": "small" } }
              ] },
              { "type": "text", "props": { "text": "MIBR coloca todo o elenco no banco", "variant": "strong" } },
              { "type": "text", "props": { "text": "Aspeas, zekken, Verno, Mazino e tex estão disponíveis para negociações. Os contratos continuam válidos, portanto isso não significa que todos serão vendidos." } },
              { "type": "source", "props": { "label": "strafe.com", "href": "https://strafe.com" } }
            ] }
          ]
        },
        { "type": "divider" },
        {
          "type": "stack",
          "props": { "direction": "row", "gap": "md", "align": "start" },
          "children": [
            { "type": "image", "props": { "src": "https://example.com/loud.png", "alt": "Equipe da LOUD em campeonato", "size": "thumb" } },
            { "type": "stack", "props": { "gap": "sm" }, "children": [
              { "type": "stack", "props": { "direction": "row", "gap": "sm", "align": "center" }, "children": [
                { "type": "badge", "props": { "label": "Mercado em aberto", "tone": "warning", "icon": "clock" } },
                { "type": "text", "props": { "text": "19 de outubro", "variant": "small" } }
              ] },
              { "type": "text", "props": { "text": "FURIA perde a vaga de parceira no VCT", "variant": "strong" } },
              { "type": "text", "props": { "text": "A organização ainda pode competir pelos classificatórios abertos de 2027." } },
              { "type": "source", "props": { "label": "sheesports.com", "href": "https://sheesports.com" } }
            ] }
          ]
        }
      ]
    }
  ]
}
```

### 12.5 Good — interactive lab (choices + checklist)

```ui
{
  "components": [
    {
      "type": "section",
      "props": {
        "eyebrow": "Laboratório interativo",
        "icon": "sparkles",
        "title": "Configure seu agente",
        "description": "Ajuste a missão e as capacidades; a simulação mostra o que muda."
      },
      "children": [
        {
          "type": "choices",
          "props": {
            "label": "Missão",
            "mode": "single",
            "layout": "list",
            "default": ["Agente pesquisador"],
            "options": [
              { "label": "Agente de CRM e captação de leads", "description": "Qualifica leads e organiza o funil comercial." },
              { "label": "Agente programador", "description": "Implementa, revisa e testa código." },
              { "label": "Agente pesquisador", "description": "Busca, compara e consolida fontes." }
            ],
            "submitLabel": "Enviar missão",
            "submitPrefix": "Configurar agente com a missão: "
          }
        },
        {
          "type": "choices",
          "props": {
            "label": "Capacidades",
            "mode": "multiple",
            "layout": "list",
            "countLabel": "Capacidades habilitadas",
            "default": ["RAG e contexto", "Memória persistente"],
            "options": [
              { "label": "Planejamento", "description": "Divide objetivos complexos em tarefas menores." },
              { "label": "RAG e contexto", "description": "Recupera informações relevantes quando necessário." },
              { "label": "Ferramentas", "description": "Executa ações reais com APIs, código e serviços." },
              { "label": "Memória persistente", "description": "Guarda informações úteis entre sessões e tarefas." },
              { "label": "Verificação e autocorreção", "description": "Testa resultados e corrige erros detectados." }
            ],
            "submitLabel": "Enviar capacidades",
            "submitPrefix": "Configurar agente com as capacidades: "
          }
        },
        {
          "type": "checklist",
          "props": { "items": [
            { "label": "Receber objetivo", "description": "Encontrar e qualificar 20 clínicas para prospecção comercial.", "status": "done" },
            { "label": "Planejamento", "description": "Etapa desabilitada", "status": "disabled" },
            { "label": "Buscar contexto", "description": "Consultar dados e critérios comerciais atualizados", "status": "done" },
            { "label": "Verificar execução", "description": "Etapa desabilitada", "status": "disabled" }
          ] }
        }
      ]
    }
  ]
}
```

### 12.6 Good — turn close-out in the Code layout

```ui
{
  "components": [
    {
      "type": "card",
      "props": { "title": "Verificação do turno", "subtitle": "pnpm test · 3 arquivos alterados" },
      "children": [
        {
          "type": "grid",
          "props": { "columns": 2 },
          "children": [
            { "type": "stat", "props": { "label": "Testes", "value": "42/42", "trend": "up", "hint": "12,4 s" } },
            { "type": "stat", "props": { "label": "Cobertura", "value": "86%", "trend": "up" } }
          ]
        },
        {
          "type": "checklist",
          "props": { "items": [
            { "label": "Testes", "description": "pnpm test", "status": "done" },
            { "label": "Lint", "description": "pnpm lint", "status": "done" },
            { "label": "Build", "description": "pnpm build", "status": "pending" }
          ] }
        },
        {
          "type": "actions",
          "props": { "items": [
            { "label": "Rodar o build", "prompt": "Rode pnpm build e corrija o que falhar.", "tone": "primary", "icon": "wrench" }
          ] }
        }
      ]
    }
  ]
}
```

### 12.7 Good — media, news, and places (Chat, Code, and Agents)

```ui
{
  "components": [
    {
      "type": "card",
      "props": { "title": "Pesquisa sobre transporte", "subtitle": "Vídeo, notícias e local" },
      "children": [
        {
          "type": "videoCard",
          "props": {
            "title": "Como funciona o metrô",
            "thumbnail": "https://example.com/metro-thumb.jpg",
            "alt": "Prévia do vídeo sobre o metrô",
            "href": "https://example.com/videos/metro",
            "channel": "Canal da cidade",
            "duration": "04:12"
          }
        },
        {
          "type": "newsFeed",
          "props": { "items": [
            { "title": "Nova linha começa a operar", "href": "https://example.com/noticias/nova-linha", "source": "Jornal da cidade", "publishedAt": "Hoje", "thumbnail": "https://example.com/noticias/nova-linha.jpg", "alt": "Trem na estação" }
          ] }
        },
        {
          "type": "mapCard",
          "props": {
            "label": "Estação central",
            "address": "Praça Principal",
            "href": "https://example.com/mapa/estacao-central",
            "image": "https://example.com/mapa/estacao-central.png",
            "alt": "Mapa da estação central"
          }
        }
      ]
    }
  ]
}
```

### 12.8 Good — command, tests, and files in the Code layout

```ui
{
  "components": [
    {
      "type": "card",
      "props": { "title": "Verificação do turno" },
      "children": [
        { "type": "terminal", "props": { "command": "pnpm test", "output": "42 passed", "exitCode": 0, "duration": "12,4 s" } },
        { "type": "testRun", "props": { "passed": 42, "failed": 0, "skipped": 1, "duration": "12,4 s" } },
        { "type": "fileChanges", "props": { "title": "Arquivos alterados", "files": [
          { "path": "src/lib/genui/index.ts", "status": "modified", "additions": 12, "deletions": 3 }
        ] } },
        { "type": "actions", "props": { "items": [
          { "label": "Rodar o build", "prompt": "Rode pnpm build e corrija o que falhar.", "tone": "primary" }
        ] } }
      ]
    }
  ]
}
```

### 12.9 Good — quiz and image carousel

```ui
{
  "components": [
    {
      "type": "card",
      "props": { "title": "Revisão de biologia" },
      "children": [
        {
          "type": "quiz",
          "props": {
            "title": "Organelas",
            "questions": [
              {
                "prompt": "Onde ocorre a fotossíntese?",
                "options": ["Cloroplasto", "Mitocôndria"],
                "answer": "Cloroplasto",
                "explanation": "O cloroplasto contém clorofila",
                "image": "https://example.com/cloroplasto.jpg",
                "alt": "Cloroplasto ao microscópio"
              }
            ]
          }
        },
        {
          "type": "carousel",
          "props": {
            "title": "Compare as organelas",
            "items": [
              { "title": "Cloroplasto", "description": "Converte luz em energia", "image": "https://example.com/cloro.jpg", "alt": "Cloroplasto" },
              { "title": "Mitocôndria", "description": "Produz ATP", "image": "data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%3E%3Ccircle%20r%3D%224%22%2F%3E%3C%2Fsvg%3E", "alt": "Mitocôndria vetorial" }
            ]
          }
        }
      ]
    }
  ]
}
```

### 12.10 Good — worked steps with a formula and annotated code

```ui
{
  "components": [
    {
      "type": "walkthrough",
      "props": { "title": "Como resolver a equação" },
      "children": [
        {
          "type": "stack",
          "props": { "label": "Identificar" },
          "children": [
            { "type": "equation", "props": { "latex": "a^2+b^2=c^2", "caption": "Teorema de Pitágoras" } }
          ]
        },
        {
          "type": "stack",
          "props": { "label": "Aplicar" },
          "children": [
            {
              "type": "annotatedCode",
              "props": {
                "code": "const hipotenusa = Math.sqrt(a * a + b * b);",
                "language": "javascript",
                "annotations": [{ "line": 1, "note": "Eleva os catetos ao quadrado e soma" }]
              }
            }
          ]
        }
      ]
    }
  ]
}
```

### 12.11 Good — chart dashboard and diagram

```ui
{
  "components": [
    {
      "type": "card",
      "props": { "title": "Saúde do serviço", "subtitle": "Disponibilidade, latência e fluxo" },
      "children": [
        {
          "type": "gauge",
          "props": { "title": "Disponibilidade", "value": 99.4, "max": 100, "target": 99.9, "suffix": "%" }
        },
        {
          "type": "heatmap",
          "props": {
            "title": "Latência por região",
            "columns": ["00h", "06h", "12h", "18h"],
            "rows": [
              { "label": "SP", "values": [120, 140, 180, 150] },
              { "label": "RJ", "values": [130, 150, 170, 160] }
            ],
            "suffix": " ms"
          }
        },
        {
          "type": "diagram",
          "props": {
            "kind": "flowchart",
            "title": "Fluxo de requisição",
            "source": "flowchart LR\nA[Cliente]-->B[API]\nB-->C[Banco]"
          }
        }
      ]
    }
  ]
}
```

### 12.12 Good — mind map and interactive explorer

```ui
{
  "components": [
    {
      "type": "card",
      "props": { "title": "Plano de descoberta", "subtitle": "Mapa mental e exploração por tópico" },
      "children": [
        {
          "type": "mindmap",
          "props": {
            "title": "Descoberta do produto",
            "layout": "tree",
            "nodes": [
              { "id": "raiz", "label": "Descoberta" },
              { "id": "mkt", "label": "Marketing", "parent": "raiz" },
              { "id": "prod", "label": "Produto", "parent": "raiz", "description": "Escopo do MVP" },
              { "id": "site", "label": "Site", "parent": "mkt" }
            ]
          }
        },
        {
          "type": "mindmapExplorer",
          "props": {
            "title": "Explorar descoberta",
            "defaultDepth": 2,
            "nodes": [
              { "id": "r", "label": "Descoberta", "description": "Objetivo do trimestre" },
              { "id": "a", "label": "Marketing", "parent": "r", "description": "Campanhas" },
              { "id": "b", "label": "Produto", "parent": "r" },
              { "id": "c", "label": "Site", "parent": "a" }
            ]
          }
        }
      ]
    }
  ]
}
```

### 12.13 Bad (do not emit)

```json
{
  "components": [
    { "type": "card", "props": { "title": "**Resumo**" } },
    { "type": "card", "props": {}, "children": [] },
    { "type": "grid", "props": { "columns": 4 }, "children": [{ "type": "stat", "props": { "label": "Receita", "value": "R$ 1" } }] },
    { "type": "actions", "props": { "items": [
      { "label": "Clique aqui.", "tone": "primary" },
      { "label": "Saiba mais", "tone": "primary", "copy": "x" }
    ] } }
  ]
}
```

Problems: Markdown in the title; an empty card and a root card with no title; a
four-column grid with one child; two invalid buttons (one without `prompt`/`copy`,
the other with both) and two `primary` actions; and a label ending in a period.
Note boxes (`callout`) are also forbidden (`ui.callout-style`). Because there is a
structural error (`ui.action-invalid`), the validator stops there and the design
lint does not run. After those errors are fixed, the lint would report
`ui.markdown-in-props`, `ui.empty-container`, `ui.card-title`,
`ui.grid-orphans`, `ui.action-primary`, and `ui.label-period`.

## 13. Versioning and maintenance

1. Change components, limits, and rules **first** in `data/genui-contract.json`.
2. Update `data/genui-fixtures.json` (new cases and expected `normalized` output)
   and both implementations (`src/lib/genui` and `src-tauri/src/tools/genui`).
3. Run `pnpm typecheck`, `pnpm test`, and `cd src-tauri && cargo test --lib`.
   The parity test intentionally fails if the implementations diverge.
4. Update this document and run the tests: its `ui` examples are validated
   automatically.
5. Changes to the Chat or Code/Agents prompt text also require a bump to
   `harness::prompt::PROMPT_VERSION` (Chat) and
   `harness::code::prompt::PROMPT_VERSION` (Code/Agents); the per-session
   frozen snapshot is rebuilt in the next message.
6. A new component with `surfaces` requires an explicit `"surface"` parity case,
   a case in the `GenUIRenderer` switch, a TS component in
   `src/components/genui/components/`, and a translation in `genui.json`
   (en/pt-BR/es/zh-CN/fr/ru). Prompts filter the catalog by surface; `validate_ui` receives
   the surface resolved by the backend (it is not a model argument).
7. A breaking change (removing a component/prop or changing action semantics):
   increment the contract `version`, accept reads of the previous version for
   one cycle (`ui.version-mismatch`), and record the change in
   `docs/ARCHITECTURE.md`.
