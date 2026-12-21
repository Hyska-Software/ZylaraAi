# Markdown in chat — audit, contract and plan

> Status: **completed and verified** (checklist and record in §7/§9).
> Extension: **Markdown in Thinking (model reasoning)** — contract in §10,
> plan in `docs/goals/thinking-markdown/PLAN.md`.
> Owners: `ui-core` (renderer `src/components/chat/**` + CSS), `harness-dev`
> (agent prompt in `src-tauri/src/harness/prompt.rs`), Lead (docs, deps,
> final review and independent verification via `verifier`). References:
> `docs/ARCHITECTURE.md`, `docs/DESIGN.md` §6.3, `docs/GENUI.md`.

## 1. Goal

Zylara's chat must render **everything Markdown/GFM offers** correctly, safely,
accessibly and consistently with the design system — and the agent must be
**instructed to use these features correctly**.

## 2. Audit of the current state

Pipeline today (`src/components/chat/Markdown.tsx`):

- `react-markdown@10` + `remark-gfm@4` + `remark-math@6` + `rehype-katex@7`.
- Custom components: `<pre>` removed (lets the cards flow), `<code>`
  (Prism/copy or delegated fences `ui`, `mermaid`, `chart`, `html`, `svg`),
  `<a>` (opens in the browser via the opener plugin), `<table>` (wrapper with scroll),
  `<img>` (`loading="lazy"`).
- Styles in `.zylara-prose` (`src/styles/globals.css`) + KaTeX CSS.
- Lazy `MermaidBlock` with `securityLevel: 'strict'` + SVG sanitization; the shared viewer offers zoom (wheel anchored at the cursor and buttons), drag-to-pan, keyboard shortcuts and an expanded modal with optional fullscreen — the same controls for the `mermaid` fence and for the GenUI `diagram` block in every layout. Exports the sanitized SVG or a 2x PNG with the diagram title as the file name.
- Tests: **none** dedicated to Markdown/CodeBlock (418 existing tests).

### Gaps found

| # | Feature | Today | Problem |
| --- | --- | --- | --- |
| 1 | Raw HTML (CommonMark) | shows up as literal text (`<br>`, `<kbd>`, `<details>` become `&lt;br&gt;`) | `rehype-raw` missing; HTML leaks as ugly text |
| 2 | h5/h6 headings | render unstyled (CSS only covers h1–h4) | inconsistent hierarchy |
| 3 | GFM task lists | `<input type=checkbox disabled>` unstyled; duplicated list marker | breaks the visual rhythm |
| 4 | GFM footnotes | parse ok, render unstyled; `<h2 class="sr-only">Footnotes</h2>` stays **visible** (the class comes from a generated string, Tailwind does not emit it) | raw section + a11y label in English |
| 5 | GitHub alerts (`> [!NOTE]`…) | become a blockquote with a literal `[!NOTE]` | common feature in LLM responses |
| 6 | Tables | alignment via inline `style` works; scroll wrapper exists | `caption`/wide tables and `nowrap` need review + tests |
| 7 | Extra emphasis | `<del>`, `<mark>`, `<kbd>`, `<sup>/<sub>`, `<abbr>`, `<details>/<summary>` unstyled | raw appearance |
| 8 | Images | `loading="lazy"`; no fallback | broken image stays as a broken icon; empty/unsafe `src` unhandled |
| 9 | Links | external http(s) open in the browser; `mailto:`/`tel:`/internal anchors fall into `target=_blank` without a handler; unsafe URL becomes `href=""` | broken/inconsistent navigation |
| 10 | `<pre>` of raw HTML | the unconditional unwrap drops the block when there is no `<code>` child | legitimate HTML loses formatting |
| 11 | KaTeX | CSS imported, render ok | LaTeX error without `.katex-error` styling; no test |
| 12 | Streaming | caret via pseudo-element on the last child | in table/code/genui the caret appears loose after the block |
| 13 | Tests | none | no safety net for regressions |
| 14 | Agent prompt | teaches basic Markdown + mermaid + `ui` fences; does not document full GFM (tasks, footnotes, alerts, alignment), math, `chart`/`html`/`svg` fences or the safe HTML subset | model underuses the renderer |
| 15 | Docs | `DESIGN.md`/`ARCHITECTURE.md` say "full Markdown" without detail | implicit contract |

## 3. Design decisions

1. **Sanitized raw HTML (allowlist).** `rehype-raw` parses the HTML; a custom
   rehype plugin (`rehypeSafeHtml`) runs **before** KaTeX and:
   - allowlist of harmless tags (`a`, `abbr`, `b`, `br`, `code`, `del`,
     `details`, `div`, `em`, `h1–h6`, `hr`, `i`, `img`, `ins`, `kbd`, `li`,
     `mark`, `ol`, `p`, `pre`, `s`, `section`, `small`, `span`, `strong`,
     `sub`, `summary`, `sup`, `table/tbody/td/tfoot/th/thead/tr/caption`,
     `u`, `ul`, `var`, `wbr`…);
   - **removes the subtree** of dangerous tags (`script`, `style`, `iframe`,
     `object`, `embed`, `link`, `meta`, `base`, `form`, `button`, `input`
     outside task list checkboxes, `svg`, raw `math`, `video`, `audio`,
     `template`, `canvas`, `dialog`, `marquee`…);
   - discards `on*`, `style` (except `text-align` on `th/td`), `class` outside
     the allowlist, arbitrary `data-*`, `target`, `srcset`; URLs only `http(s)`,
     `mailto:` and `#anchor` (images: only `http(s)`);
   - unknown tags are **unwrapped** (keep the text, lose the attrs).
   - Security by construction: React never uses `innerHTML` here; the default
     URL transform of react-markdown remains active as defense in depth.
2. **Footnotes** use `remark-gfm`'s native support; custom CSS,
   refs/backrefs navigate by anchor and the hidden label becomes "Notes" (pt-BR).
3. **GitHub alerts** (`NOTE`, `TIP`, `IMPORTANT`, `WARNING`, `CAUTION`) become
   a neutral block with a Lucide icon + localized label (`Note`, `Tip`,
   `Important`, `Warning`, `Caution`), **without a box, colored background or border**.
   Product rule: content blocks use no frame or asymmetric border
   (see `docs/DESIGN.md` §15); the emphasis is purely typographic.
4. **A single line break remains a softbreak** (CommonMark). No turning every break into `<br>` — the model's lists/paragraphs would break.
5. **Prose × GenUI isolation**: Markdown element styles live in
   `@layer components` and `ui` blocks render inside
   `.zylara-genui` with scoped resets (`p`, `ol`/`ul`/`li`, headings,
   `details`, `blockquote`, table). This way generative UI Tailwind utilities
   always win and Markdown margins/padding/borders do not leak into
   the components (`docs/GENUI.md` §10).
6. **Responsive tables**: Markdown and GenUI share `tableColumnLayout`
   (`src/lib/tableLayout.ts`). Each table gets a `<colgroup>` with
   content-derived widths (capped weight, per-column floor and per-column
   ceiling) and `table-layout: fixed`; the wrapper scrolls horizontally below
   the minimum width `--zylara-table-min-col`. Raw HTML `colspan` is expanded
   into logical columns; GFM alignment and the caption stay intact.
7. **User message** remains plain text (bubble with edit/copy) — out of scope.
8. **Markdown artifact preview** (`ArtifactPreview`) remains text/code mode —
   out of chat scope.
9. **No non-Markdown syntaxes**: emoji shortcode, MDX, frontmatter,
   definition lists, wiki links.
10. **Special fences unchanged** (`ui`, `mermaid`, `chart`, `html`, `svg`)
    and without duplicating the generative UI catalog/limits (single source:
    `data/genui-contract.json`).
11. **Escaped dollar in math (`\$`).** `remark-math`/micromark does not treat
    `\$` as an escape: the `$` right after the backslash closes the math span,
    truncates the formula and the following text becomes math (cascade). The
    renderer does a round-trip: `protectEscapedDollars` swaps every `\$` for a
    sentinel (U+E000) **before** parsing and `remarkRestoreMathDollars`
    restores by mdast node type — `math`/`inlineMath` → `\$` (including in
    `node.data.hChildren`, the `mdast-util-math` cache), `text` → `$`,
    `code`/`inlineCode`/`html` → `\$`, links/images/definitions → `$`.
    See `src/components/chat/markdown/mathDollars.ts`.

## 4. Supported syntax contract (source for prompt, docs and tests)

**Blocks:** paragraphs; ATX and setext headings (`#`…`######`); nested
blockquotes; GitHub alerts (5 types); unordered/ordered lists (with `start`) and
nested lists (tight/loose); task lists (`- [ ]` / `- [x]`); fenced and
indented code; GFM tables with alignment (`:---`, `:---:`, `---:`); horizontal
rule; footnotes; raw HTML **from the safe subset**.

**Inline:** emphasis `*`/`_`, strong `**`/`__`, strikethrough `~~`, inline code,
inline/reference links/GFM autolinks (`www.`, `https://`, e-mail),
images, hard break (2 spaces or `\` at the end of the line), entities/escapes,
safe inline HTML, footnote references, inline math `$…$` (with an escaped
dollar sign `\$` inside the formula, e.g. `$\delta(q, \$, \$)$`).

**App extensions:** display math `$$…$$` (KaTeX); `ui` fences (generative UI,
contract v2), `mermaid` (diagram), `chart` (JSON → SVG), `html`/`svg` (preview
in a sandboxed iframe); code with a language header + copy button (Prism);
external links and `mailto:` opened in the browser/default app; internal anchors
(footnotes) with scroll; external images with fallback.

## 5. Implementation plan

| Phase | Deliverable | Area |
| --- | --- | --- |
| F0 | `rehype-raw@7` + `@types/hast` installed; contract frozen in this doc | Lead |
| F1 | Renderer: h5/h6 headings, task lists, footnotes, alerts, `del/mark/kbd/sup/sub/abbr/details`, tables (alignment/caption), images with fallback, links (`mailto:`, anchors, unsafe URLs), `<pre>` of raw HTML, `.katex-error`, streaming caret; complete `.zylara-prose` CSS | ui-core |
| F2 | `rehypeSafeHtml` sanitizer + security tests (XSS/attributes/URLs) | ui-core |
| F3 | System prompt: Markdown formatting section (contract §4 + usage rules) and Rust tests | harness-dev |
| F4 | Docs (`DESIGN.md` §6.3, `ARCHITECTURE.md` pipeline) + this status | Lead |
| F5 | Independent verification (matrix below), `pnpm typecheck`, `pnpm test`, `pnpm build`, `cargo test --lib` | verifier + Lead |
| F6 | Fix for `\$` in math (sentinel + per-node restoration), agent guidance and re-verification | ui-core + harness-dev + verifier |

## 6. Test and verification matrix

**`src/components/chat/Markdown.test.tsx`** (render + DOM):
headings; emphasis/strong/strikethrough; inline code; lists (nested, `start`);
task lists (tight and loose, item with multiple paragraphs; checkbox disabled +
checked + localized labels); table (scroll wrapper, inline alignment,
header, balanced `colgroup` in the default/thinking variants, raw HTML
`colspan`); blockquote + alerts (5 types, localized
label, marker removed, `[!FOO]` remains a blockquote); links (external opens via
mocked opener, `mailto:`, anchor does not open the browser); images (alt, lazy,
fallback on error); fenced code (header + copy, delegated fences
`ui/mermaid/chart/html/svg` keep rendering); indented code and without an
info string; hard break; GFM autolinks; inline/display math (including
`\$` inside math: `$\$$`, `\Gamma` with `\$`, `\delta(q, \$, \$)`,
table cell with `\$`, FOLLOW paragraph cascade, prose `custa \$5`,
literal `\$` in inline code/fence, no sentinel leakage); footnotes
(section, ref, backref, hidden localized label); safe HTML (`kbd`, `mark`, `sup`,
`br`, `details/summary`) rendered; `<pre>` of raw HTML preserved.

**`src/lib/tableLayout.test.ts`** (shared with GenUI): sum of widths,
per-column floor/ceiling, long column without monopolizing the table, fallback for an
empty table and explicit column count.

**`src/components/chat/Markdown.security.test.tsx`** (vectors):
`<script>`, `<style>`, `<iframe>`, `<object>`, `<embed>`, `<svg onload>`,
`<img onerror>`, `<a href="javascript:">`, `data:text/html`, `vbscript:`,
`<div style="position:fixed">`, malicious `class`/`id`, `<form>`,
arbitrary `<input>`, `<meta http-equiv>`, HTML comments, entities.

**Prompt (Rust):** `prompt_documents_markdown_formatting`,
`prompt_documents_special_fences`, `prompt_documents_safe_html_rules`,
`prompt_documents_math_dollar_escape` (guidance on `\$` inside/outside math),
`prompt_does_not_duplicate_genui_contract` (ensure it remains derived from the
contract) + existing tests.

**Verification commands:**
`pnpm typecheck` · `pnpm test` · `pnpm build` · `cd src-tauri && cargo test --lib`
· Lead diff review.

## 7. Acceptance criteria

- [x] Every item in §4 renders correctly and without unsafe HTML.
- [x] `pnpm typecheck` clean, `pnpm test` green (no regressions in the current 418;
      final suite with 23 files/766 tests, including the parallel genui/icons
      line; the Markdown chat slice has 97 tests).
- [x] `pnpm build` ok; `cargo test --lib` green (160 tests).
- [x] No `any`/`@ts-ignore`, no new `dangerouslySetInnerHTML`, pt-BR UI copy,
      colors/spacing only via tokens, accessibility preserved.
- [x] Agent prompt documents the §4 contract and does not duplicate the genui contract.
- [x] `docs/DESIGN.md` and `docs/ARCHITECTURE.md` updated.
- [x] Independent verification executed (matrix + 3,696 security vectors,
      0 security failures; 1 known limitation documented in §8.1).
- [x] Visual layer restyled on the Clesson design system (§11): inset-hairline
      surfaces, tonal alert glyphs, borderless code/table, reduced-motion
      neutralization and GenUI isolation kept green.

## 8. Risks and mitigation

| Risk | Mitigation |
| --- | --- |
| Sanitizer letting XSS through | allowlist + per-vector tests + Lead review; React without `innerHTML` |
| `rehype-raw` increases bundle (parse5) | acceptable in a desktop app; `pnpm build` measures it |
| KaTeX/Mermaid in jsdom | tests focus on static DOM; mermaid is already lazy and tested outside Markdown |
| False positive in escaping tests | assertions on `textContent`/`querySelector`, not snapshots |
| Duplication of language/fence lists | reuse existing helpers (`normalizeLanguage`, `DELEGATED_LANGUAGES`) |

### 8.1 Known limitations (accepted, low impact)

- `> \[!NOTE]` with the **escaped** marker is still detected as an alert:
  detection happens in the component (text already unescaped by the parser). Rare
  and cosmetic case; a real alert uses the unescaped marker.
- `<noscript>` HTML with inner blocks: the parser (`rehype-raw`/parse5) may
  promote the fallback content to regular paragraphs; the content keeps
  going through the sanitizer (no `script`/`on*`/iframe/dangerous URL), so it is
  cosmetic, with no XSS.
- Footnote ids (`user-content-fn-*`, `footnote-label`) repeat
  across messages in the same conversation. Anchor navigation is scoped to the
  message (`.zylara-prose`), but the document accumulates duplicate ids —
  a future accessibility improvement, it does not block chat.
- Links and images with a relative URL are discarded (only `http(s)`, `mailto:` and
  `#anchor`): a security decision, not a bug.
- The **artifact** preview of Markdown (side panel) remains in
  text/code mode — out of chat scope.
- The private-use character `U+E000` is used as the internal sentinel of the
  `\$` round-trip; if it appears literally in the model's text, it is
  restored as `$` (impractical in practice).

## 9. Execution record

**Final status: completed and verified.**

### Deliverables

- **Renderer** (`ui-core`): `[rehypeRaw, rehypeSafeHtml, rehypeKatex]` pipeline;
  custom allowlist sanitizer (`src/components/chat/markdown/rehypeSafeHtml.ts`);
  GitHub alerts (`GitHubAlert.tsx`), links (`MarkdownLink.tsx`, http(s)/mailto
  via opener, anchors with scoped scroll, unsafe URL becomes text), images
  (`MarkdownImage.tsx`, lazy + accessible fallback), localized footnotes,
  tight **and** loose task lists, tables with caption/wrapper, safe raw HTML,
  `<pre>` preserved, class-based streaming caret; complete `.zylara-prose` CSS
  (h5/h6, alerts, footnotes, task lists, `details`, `.katex-error`) and
  `external.ts` with `mailto:`.
- **Prompt** (`harness-dev`): `# Markdown formatting` section (English text)
  hand-written from the §4 contract (blocks, inline, math, special fences, usage
  rules), explicit Markdown table × `ui` block boundary, allowed safe HTML and
  prohibitions; contract Rust tests (`prompt_documents_markdown_formatting`,
  `prompt_documents_special_fences`, `prompt_documents_safe_html_rules`,
  `prompt_does_not_duplicate_genui_contract`).
- **Docs/deps** (Lead): `rehype-raw@7` + `@types/hast`, this contract,
  `DESIGN.md` §6.3 and `ARCHITECTURE.md` §2/§8.1/§13/§15.
- **Post-verification fixes**: loose task list now accepts the checkbox in
  any `li.task-list-item` ancestor (regression covered); dead
  `zylara-task-item` class removed; `html`/`svg` sandbox text in the prompt
  corrected ("sandbox isolated from the app, without IPC access").
- **Round 2 — `\$` in math** (`ui-core` + `harness-dev` + Lead): new
  `src/components/chat/markdown/mathDollars.ts` (sentinel + per-node
  restoration), integration in `Markdown.tsx` (`useMemo` + plugin), `@types/mdast` (dev),
  `\$` guidance in the agent prompt and +9 regression tests in chat. See
  details below.

### Final verification (Lead, after the fixes)

| Command | Result |
| --- | --- |
| `pnpm typecheck` | 0 errors |
| `pnpm test` | **19 files / 496 tests green** (418 previous + 78 new) |
| `pnpm build` | OK; generated CSS contains `.zylara-alert*`, `.zylara-footnotes`, `.zylara-task-checkbox`, `.zylara-prose--streaming`, `.sr-only`, `.katex-error` and h5/h6 |
| `cd src-tauri && cargo test --lib` | **154 passed / 0 failed / 8 ignored** (20 from prompt) |
| Independent harness (`verifier`, re-run after the fixes) | matrix **223 checks / 1 known failure** (escaped marker, §8.1); security **3,696 checks / 0 failures** |

Independent verification findings: 1 medium (loose task list) and 4 low; the
medium and one low (prompt text) were fixed, the rest are limitations
documented in §8.1. No blockers and no security failures.

### Round 2 — `\$` math fix (user images)

**Reported symptom:** formulas with an escaped dollar sign (e.g. a stack-trace
marker) appeared as raw source in red (`.katex-error`) and the following text
turned into math in a cascade (broken bold).

**Root cause:** `micromark-extension-math`/`remark-math` does **not** treat `\$`
as an escape — the `$` right after the backslash closes the math span. The user's
real message had **18 `.katex-error`**.

**Fix:** sentinel round-trip (`mathDollars.ts`) — protects `\$` before
parsing and restores by mdast node type (`math`/`inlineMath` → `\$`, including
in the `node.data.hChildren` cache of `mdast-util-math`; `text` → `$`; code/HTML →
`\$`; links/images/definitions → `$`). The prompt now teaches
`\$` inside/outside math (`prompt_documents_math_dollar_escape`).

**Independent verification (`verifier`, task-9): APPROVED, 0 failures.**

| Evidence | Result |
| --- | --- |
| Real fixture (8,073 chars) | **18 → 0** `.katex-error`; 115 correct MathML annotations (`\Gamma...`, `(q,\ accb\$,\ S\$)`, `\delta(q,\$,\$)=...`) |
| U+E000 sentinel | absent from textContent, innerHTML, attributes and annotations |
| Own adversarial cases (22) | **197 checks / 0 failures** (math only, several `\$`, prose, literal code/fence, `\\$`, multiline display, math in table/list/heading, multiple spans, unclosed math, URL/alt/HTML) |
| Security | **3,696 checks / 0 failures** + 14 checks combining the sentinel with XSS |
| Regressions | functional matrix **223 checks / 0 failures** (loose task list, alerts, footnotes, genui fences, HTML, tables, caret) |
| Commands | `pnpm typecheck` 0; `pnpm test` 23 files/**766**; `pnpm build` OK; `cargo test --lib` **160** passed |

**Optional follow-up:** `$$...$$` on the same line is treated as inline math by
`remark-math` (no error, it just does not become a display block); if the team
wants guaranteed display, instruct in the prompt to put the delimiters on their own lines.

### Suggested follow-ups (non-blocking)

- Footnote ids unique per message (a11y/valid HTML).
- GitHub alert detection in the parser (mdast) to handle a literal `> \[!NOTE]`.
- Enable the Markdown renderer in the Markdown artifact preview (out of chat
  scope).

## 10. Model thinking (compact variant)

> Requirement: **full Markdown support for the model's Thinking fields
> in chat**, applied in the **Chat** and **Code** layouts, keeping the differences of
> each layout. Plan and record in `docs/goals/thinking-markdown/PLAN.md`.

Thinking is the model's visible reasoning trace: `ChatMessage.reasoning`
(total) and `ChatMessage.trace[].reasoning` (per agent-loop step), displayed
in the collapsible "Thinking/Thought" timeline (`AgentSteps`). It uses the **same
syntax contract as §4** — there is no reduced dialect in Thinking.

- **Renderer**: `src/components/chat/Markdown.tsx` accepts
  `variant?: 'default' | 'thinking'`. Both variants share plugins
  (`remark-gfm`, `remark-math`, `rehype-raw`, `rehypeSafeHtml`, `rehype-katex`) and
  component overrides; the `thinking` variant only applies the
  `.zylara-prose--thinking` modifier (13px, `foreground-muted`, compact vertical
  rhythm, scaled headings, smaller tables/lists/footnotes — tokens only).
- **Timeline model**: `buildAgentTrace` returns **one reasoning entry
  per step** with the **raw** Markdown (only `trim` at the edges); it does not split
  by blank line or remove list markers. Legacy messages (without `trace`)
  become a single reasoning block + the tool groups.
- **Detail on demand**: each reasoning block is its own collapsible row
  (`Thought` + chevron), **closed by default** like the tool rows. Expanding
  renders that step's Markdown; collapsing returns to the summary, without losing
  the turn content.
- **Security**: reasoning goes through the same sanitizer and the same URL
  allowlist (`http(s)`, `mailto:`, `#anchor`); there is never `innerHTML`. No
  new XSS surface: the §6 vectors apply to both variants.
- **Streaming**: the outer timeline opens during the turn; the reasoning row
  stays collapsed by default (spinner in the header) and, when expanded, the last
  block gets the caret (`zylara-prose--streaming`) while the phase is `reasoning`;
  a not-yet-closed fence renders as a partial code card. Once the answer is
  ready the timeline collapses (or stays collapsed, with the **Reasoning
  collapsed by default** option).
- **Preserved layout differences**: Chat shows web/skills/artifact tools
  as grouped summaries (domains, pages, file chips) and the aggregate header
  **"Thought for Xs"**; Code shows one row per harness call (`ToolCallRow`:
  verb + target + status/exit/duration + diff/output) and the aggregate header
  **"Worked for Xs"** (turn time includes the tools). Shimmer, counter,
  auto-collapse, composer variant, welcome and Code chrome do not change.
- **Tests**: `Markdown.test.tsx` (thinking variant + streaming + className),
  `Markdown.security.test.tsx` (same vectors in both variants),
  `src/lib/__tests__/agentTrace.test.ts` (raw Markdown per step),
  `AgentSteps.test.tsx` (rendering, Chat × Code differences, inert XSS) and
  `src/components/code/CodeTranscriptThinking.test.tsx` (real Code layout
  transcript).

## 11. Visual design — Clesson surfaces

The renderer's presentation layer follows the Clesson-derived design system
(`docs/DESIGN.md` §3, §6.3, §15, §16; token recipes in `docs/new_design.md`
§4.3/§5). Parsing, sanitization, DOM semantics, class hooks and the syntax
contract (§4) are unchanged — only `.zylara-prose` CSS and the presentational
Markdown components changed.

**Rules**

- **Tokens only**: every color/radius/shadow comes from semantic tokens
  (`var(--border)`, `var(--accent)`, `var(--surface)`, `var(--code-bg)`,
  `--theme-radius-*`, `hsl(var(--shadow-color) / …)`) or
  `color-mix(in oklab, var(--token) N%, transparent)`. No loose hex/rgb/hsl.
- **No closed borders**: surfaces draw their 1px hairline with an inset
  `box-shadow` (`--md-hairline` = `border` at 88%, plus a 6% top highlight and
  `--md-elevation`), like `.genui-card`/`.ui-card`. 1px content dividers
  (`border-bottom` in `th/td`, `border-top` in footnotes, the open `summary`
  divider) stay. Quotes and GitHub alerts stay unframed.
- **Local tokens**: `.zylara-prose` defines `--md-hairline`, `--md-surface-top`,
  `--md-surface-bottom`, `--md-inset-bg` and `--md-elevation`; the thinking
  variant inherits them.
- **Motion is feedback only**: no entry animation on prose (it streams token by
  token). `summary` chevron (180ms `--ease-out-soft`), `summary`/link/task
  checkbox/table-row transitions are ≤180ms and neutralized under both
  `prefers-reduced-motion` and `html.reduce-motion` (including the streaming
  caret).

**Per-element recipes**

| Element | Treatment |
| --- | --- |
| Headings | 600 weight, `-0.011em` tracking, `text-wrap: balance`; h6 is an 11px-class uppercase micro-label in `foreground-subtle`. |
| Strong / del / mark | `strong` in `foreground` 600; `del` muted; `mark` on `warning-soft` with an inset `warning` underline (theme radius `xs`). |
| Inline code | Borderless tonal chip: `--md-inset-bg` fill, inset hairline (`border` 72%), `--theme-radius-md`, mono `.86em`. |
| `kbd` | Keycap on `surface-raised` with inset hairline (`border-strong`), bottom inset line and 1px token depth; `--theme-radius-md`. |
| Lists / task lists | Subtle markers, tabular ordered markers; task checkbox mirrors the app checkbox recipe (tokenized ring, accent gradient when checked, `::after` check) while keeping `.zylara-task-checkbox` exempt from the global rule. |
| `details` / `summary` | Inset surface (tonal gradient + hairline + elevation, `--theme-radius-xl`), custom chevron via `::before` `clip-path` rotating 90° on open, tonal hover, 1px divider when open, `focus-visible` accent outline. |
| Links | Accent with a 40% underline mix that fills on hover, `focus-visible` accent outline; footnote refs are `accent-soft` pills with an accent hairline. |
| Blockquotes | Unframed italic `foreground-muted`; nested quotes `foreground-subtle` (never an asymmetric border). |
| GitHub alerts | Neutral block without box/background/border; fill-free Lucide glyph tinted by kind (`note` muted, `tip` success, `important` accent, `warning` warning, `caution` danger), label in `foreground` (the label stays the accessible signal). |
| Footnotes | 1px `border`-80% top divider, muted `0.875em`, `accent-soft` `:target` highlight, accent backrefs. |
| `hr` | 1px fading gradient hairline with an accent glint (same recipe as `.ui-chat-divider-line`), no `border-top`. |
| Tables | Surface lives on `.zylara-table-wrap` (tonal gradient + inset hairline + elevation, `--theme-radius-xl`, scrolls via `overflow-x-auto`); `table` is borderless/transparent; `thead` tonal band; `th` 1px divider; `td` `border`-72% dividers, `surface-hover` hover tint; caption muted below. GenUI tables (`.genui-card`) no longer inherit prose table styles. |
| Images / fallback | Image: `--theme-radius-xl` + outer 1px `--md-hairline` ring (`box-shadow`), `surface` backing. Fallback: `.zylara-md-fallback` tonal inset surface, fill-free `ImageOff` glyph, no dashed border. |
| Raw `<pre>` | Same borderless code surface as `CodeBlock`: transparent, `rounded-2xl`, mono 12.5px/1.5rem. |
| Math | KaTeX display scrolls horizontally; `.katex-error` forced to `danger` mono. |
| Streaming caret | Rounded `accent` bar; animation disabled under reduced motion. |

**GenUI isolation**: `.zylara-prose .zylara-genui` resets now also neutralize
`details` `box-shadow`/`background-image`, `summary` `display`/`gap` and its
`::before` chevron, `hr` background image, `img` shadow and inline-code shadow,
keeping the declarative UI unaffected by the prose surfaces.

**Tests**: `Markdown.test.tsx` "design system (Clesson)" (CSS surface guards,
alert tones, image/fallback/pre classes, reduced-motion rules, GenUI resets) and
`src/lib/theme/__tests__/design-system.test.ts` (prose section uses tokens only,
no raw colors and no closed borders).
