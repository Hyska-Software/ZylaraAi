---
name: plugin-genui
description: Complete Zylara GenUI reference for plugins: the ui block format, every built-in component and prop, design rules, limits, tool presentation and plugin GenUI components (sandboxed or trusted).
---

# Plugin GenUI

Use this skill when a plugin tool returns a `ui` block, when a plugin declares a
GenUI component, or when a plugin renders a `presentation` of kind `genui`.

## Generated GenUI contract

<!-- BEGIN GENERATED:genui -->
### GenUI components

| Type | Kind | Category | Summary | Props |
| --- | --- | --- | --- | --- |
| `card` | container | layout | Surface with a title/subtitle/footer/icon that groups one unit of content. | `title`: text ≤120; `subtitle`: text ≤240; `footer`: text ≤200; `variant`: enum (default/accent/muted); `icon`: icon |
| `stack` | container | layout | Flex container for stacking or aligning components. | `direction`: enum (column/row); `gap`: enum (none/sm/md/lg); `align`: enum (start/center/end/stretch); `justify`: enum (start/center/between/end); `wrap`: boolean; `label`: text ≤80 |
| `grid` | container | layout | Responsive grid for metrics and cards side by side. | `columns`: number; `gap`: enum (none/sm/md/lg) |
| `tabs` | container | layout | Tabs for switching between views of the same subject. | `label`: text ≤80 |
| `reveal` | container | layout | Collapsible section for details that do not need to take up space. | `title`: text ≤120; `open`: boolean |
| `section` | container | layout | Section header (eyebrow, title, icon, description and divider) with content below — no card frame. | `title`: text ≤100; `eyebrow`: text ≤40; `description`: text ≤200; `icon`: icon; `divider`: boolean |
| `divider` | leaf | layout | Horizontal separator with an optional label. | `label`: text ≤60 |
| `table` | leaf | data | Compact data table with a fixed header. | `columns`: array; `rows`: array; `caption`: text ≤200 |
| `chart` | leaf | data | SVG bar, line, area or pie chart for numeric series. | `type`: enum (bar/line/area/pie); `data`: array; `title`: text ≤120; `suffix`: text ≤24 |
| `gauge` | leaf | data | Radial gauge for a single metric against a target. | `title`: text ≤120; `value`: number; `min`: number; `max`: number; `target`: number; `suffix`: text ≤24; `caption`: text ≤200 |
| `funnel` | leaf | data | Stage-by-stage conversion funnel. | `title`: text ≤120; `stages`: array; `suffix`: text ≤24; `caption`: text ≤200 |
| `waterfall` | leaf | data | Waterfall chart for cumulative deltas and totals. | `title`: text ≤120; `items`: array; `suffix`: text ≤24; `caption`: text ≤200 |
| `heatmap` | leaf | data | Matrix heatmap with row and column labels. | `title`: text ≤120; `columns`: array; `rows`: array; `suffix`: text ≤24; `caption`: text ≤200 |
| `scatter` | leaf | data | Scatter plot for correlation between two variables. | `title`: text ≤120; `points`: array; `xLabel`: text ≤60; `yLabel`: text ≤60; `caption`: text ≤200 |
| `radar` | leaf | data | Radar chart for a profile across 3 to 8 axes. | `title`: text ≤120; `axes`: array; `max`: number; `caption`: text ≤200 |
| `candlestick` | leaf | data | Candlestick chart for open, high, low and close series. | `title`: text ≤120; `items`: array; `suffix`: text ≤24; `caption`: text ≤200 |
| `mindmap` | leaf | data | Radial or tree mind map built from parent links. | `title`: text ≤120; `nodes`: array; `root`: text ≤60; `layout`: enum (radial/tree); `caption`: text ≤200 |
| `stat` | leaf | data | Single metric with label, value and trend. | `label`: text ≤60; `value`: text ≤32; `trend`: enum (up/down/flat); `hint`: text ≤200 |
| `progress` | leaf | data | Progress bar for a completed fraction. | `value`: number; `max`: number; `label`: text ≤100; `suffix`: text ≤24 |
| `timeline` | leaf | data | Timeline of events with status. | `items`: array |
| `steps` | leaf | data | Numbered steps with the current step highlighted. | `items`: array; `current`: number |
| `checklist` | leaf | data | List with an icon/state per item (simulations, stages, capabilities). | `items`: array |
| `keyvalue` | leaf | data | Label/value pairs for short specifications. | `items`: array |
| `list` | leaf | data | Bulleted or numbered list with optional descriptions. | `items`: array; `ordered`: boolean |
| `code` | leaf | content | Code block with syntax highlighting and a copy button. | `code`: text ≤20000; `language`: text ≤32; `title`: text ≤120 |
| `quote` | leaf | content | Short quote with attribution. | `text`: text ≤1000; `cite`: text ≤200 |
| `text` | leaf | content | Plain text paragraph inside the generative UI. | `text`: text ≤1200; `variant`: enum (body/muted/lead/strong/small) |
| `callout` | container | content | Colored info/warning highlight — DEPRECATED: do not emit in new responses. | `variant`: enum (info/warning/success/danger); `title`: text ≤120; `text`: text ≤800 |
| `badge` | leaf | content | Short status label. | `label`: text ≤40; `tone`: enum (neutral/accent/success/warning/danger/outline); `icon`: icon |
| `image` | leaf | content | Remote image or data URI with a caption. | `src`: imageSrc; `alt`: text ≤300; `caption`: text ≤200; `size`: enum (full/thumb/avatar); `aspect`: enum (auto/video/square/wide) |
| `source` | leaf | content | External source/link chip with the site name. | `label`: text ≤80; `href`: url; `title`: text ≤120 |
| `link` | leaf | content | External link that opens in the default browser. | `href`: url; `label`: text ≤120 |
| `actions` | leaf | interaction | Row of suggested actions that fill the composer or copy text. | `items`: array; `align`: enum (start/end) |
| `choices` | leaf | interaction | Interactive options group (radio, checkbox or segmented) with a count and a submit that sends the selection to the composer. | `label`: text ≤80; `mode`: enum (single/multiple); `layout`: enum (list/segmented); `options`: array; `default`: array; `countLabel`: text ≤60; `submitLabel`: text ≤40; `submitPrefix`: text ≤300 |
| `videoCard` | leaf | content | Video card with a thumbnail and watch link. | `title`: text ≤80; `thumbnail`: imageSrc; `alt`: text ≤160; `href`: url; `channel`: text ≤80; `duration`: text ≤20; `publishedAt`: text ≤40; `badge`: text ≤40; `aspect`: enum (auto/video/square/wide) |
| `newsFeed` | leaf | data | News feed with thumbnails and links. | `title`: text ≤80; `items`: array |
| `linkPreview` | leaf | content | Link preview with a thumbnail. | `href`: url; `title`: text ≤120; `description`: text ≤200; `domain`: text ≤80; `thumbnail`: imageSrc; `alt`: text ≤160; `kind`: enum (article/video/product/profile) |
| `gallery` | leaf | content | Image grid with alt text and links. | `columns`: number; `aspect`: enum (square/video/wide); `items`: array |
| `productCard` | leaf | content | Product card with image, price and rating. | `name`: text ≤80; `price`: text ≤40; `href`: url; `image`: imageSrc; `alt`: text ≤160; `oldPrice`: text ≤40; `merchant`: text ≤80; `rating`: number; `reviews`: number; `badge`: text ≤40 |
| `entityCard` | leaf | content | Entity card with avatar and facts. | `name`: text ≤120; `avatar`: imageSrc; `alt`: text ≤160; `subtitle`: text ≤80; `description`: text ≤200; `href`: url; `facts`: array |
| `eventCard` | leaf | content | Event card with date, cover and status. | `title`: text ≤120; `start`: text ≤80; `end`: text ≤80; `location`: text ≤120; `description`: text ≤200; `image`: imageSrc; `alt`: text ≤160; `href`: url; `status`: enum (scheduled/ongoing/past/cancelled) |
| `mapCard` | leaf | content | Location card with a map thumbnail. | `label`: text ≤120; `address`: text ≤160; `latitude`: number; `longitude`: number; `image`: imageSrc; `alt`: text ≤160; `href`: url; `badge`: text ≤40 |
| `comparison` | leaf | data | Side-by-side options with highlights. | `title`: text ≤80; `items`: array |
| `codeDiff` | leaf | data | Unified code diff with counts. | `file`: text ≤160; `language`: text ≤40; `additions`: number; `deletions`: number; `href`: url; `lines`: array |
| `terminal` | leaf | data | Command with output and copy button; never runs it. | `command`: text ≤400; `output`: text ≤4000; `exitCode`: number; `duration`: text ≤40; `cwd`: text ≤200 |
| `fileChanges` | leaf | data | Changed files with status and counts. | `title`: text ≤80; `summary`: text ≤200; `href`: url; `files`: array |
| `testRun` | leaf | data | Test summary with failures. | `passed`: number; `failed`: number; `skipped`: number; `duration`: text ≤40; `command`: text ≤200; `href`: url; `failures`: array |
| `agentCard` | container | layout | Agent card with status and child actions. | `name`: text ≤80; `role`: text ≤80; `description`: text ≤200; `avatar`: imageSrc; `alt`: text ≤160; `model`: text ≤80; `queue`: number; `status`: enum (idle/running/waiting/error/offline); `href`: url |
| `activityFeed` | leaf | data | Activity feed with actors and status. | `title`: text ≤80; `items`: array |
| `quiz` | leaf | interaction | Multiple-choice quiz with local answer reveal and explanation. | `title`: text ≤80; `questions`: array; `submitLabel`: text ≤40; `submitPrefix`: text ≤200; `image`: imageSrc; `alt`: text ≤160; `svg`: text ≤4000 |
| `flashcards` | leaf | interaction | Flip cards with local reveal and prev/next navigation. | `title`: text ≤80; `cards`: array; `image`: imageSrc; `alt`: text ≤160; `svg`: text ≤4000 |
| `mindmapExplorer` | leaf | interaction | Collapsible mind map with map/outline views and a details panel. | `title`: text ≤120; `nodes`: array; `root`: text ≤60; `layout`: enum (radial/tree); `defaultDepth`: number; `caption`: text ≤200 |
| `carousel` | leaf | content | Horizontally paged cards with images, captions and optional links. | `title`: text ≤80; `loop`: boolean; `items`: array; `image`: imageSrc; `alt`: text ≤160; `svg`: text ≤4000 |
| `walkthrough` | container | layout | Step-by-step lesson with locally navigated child panels. | `title`: text ≤80; `stepLabel`: text ≤40; `image`: imageSrc; `alt`: text ≤160; `svg`: text ≤4000 |
| `lesson` | leaf | content | Structured lesson with objective, prerequisites, sections and outcomes. | `title`: text ≤120; `objective`: text ≤300; `prerequisites`: array; `sections`: array; `outcomes`: array; `href`: url; `image`: imageSrc; `alt`: text ≤160; `svg`: text ≤4000 |
| `glossary` | leaf | data | Definition list with terms, explanations and optional links. | `title`: text ≤80; `items`: array; `image`: imageSrc; `alt`: text ≤160; `svg`: text ≤4000 |
| `examplePair` | leaf | content | Worked example shown as before/after or input/output panels. | `label`: text ≤80; `beforeTitle`: text ≤80; `before`: text ≤600; `afterTitle`: text ≤80; `after`: text ≤600; `note`: text ≤300; `direction`: enum (to/vs); `image`: imageSrc; `alt`: text ≤160; `svg`: text ≤4000 |
| `prosCons` | leaf | data | Two-column advantages and disadvantages with a short summary. | `title`: text ≤80; `pros`: array; `cons`: array; `summary`: text ≤300; `image`: imageSrc; `alt`: text ≤160; `svg`: text ≤4000 |
| `conceptMap` | leaf | data | Concept nodes grouped by level with an accessible relation list. | `title`: text ≤80; `nodes`: array; `edges`: array; `image`: imageSrc; `alt`: text ≤160; `svg`: text ≤4000 |
| `equation` | leaf | content | KaTeX math expression with an accessible source label. | `latex`: text ≤400; `caption`: text ≤200; `display`: boolean; `image`: imageSrc; `alt`: text ≤160; `svg`: text ≤4000 |
| `diagram` | leaf | content | Sanitized Mermaid diagram (flowchart, sequence, ER, Gantt, mindmap and other kinds). | `source`: text ≤4000; `kind`: enum (flowchart/sequence/class/state/er/gantt/mindmap/timeline/journey/quadrant/sankey/xy/block/packet/architecture/git/pie); `title`: text ≤80; `caption`: text ≤200; `image`: imageSrc; `alt`: text ≤160; `svg`: text ≤4000 |
| `annotatedCode` | leaf | data | Code snippet with line annotations and a copy button. | `code`: text ≤4000; `language`: text ≤40; `annotations`: array; `image`: imageSrc; `alt`: text ≤160; `svg`: text ≤4000 |
| `agentActionCard` | container | agent | Compact agent notice or scheduled-task card with an optional icon and child actions. | `title`: text ≤80; `eyebrow`: text ≤40; `description`: text ≤240; `icon`: icon; `tone`: enum (neutral/accent/success/warning/danger) |
| `taskCard` | container | agent | Compact status card for one agent task, with an optional action slot. | `title`: text ≤120; `taskId`: text ≤80; `status`: enum (queued/accepted/running/waiting_input/waiting_approval/review/handoff_pending/done/cancelled/failed/declined); `owner`: text ≤80; `priority`: number; `brief`: text ≤240; `acceptance`: text ≤240; `due`: text ≤60 |
| `taskBoard` | leaf | agent | Board of agent tasks grouped by status. | `title`: text ≤120; `items`: array |
| `handoffCard` | leaf | agent | Agent-to-agent handoff with the next steps. | `from`: text ≤80; `to`: text ≤80; `task`: text ≤120; `summary`: text ≤240; `nextSteps`: text ≤400; `status`: enum (pending/accepted/done/declined); `at`: text ≤40 |
| `agentMessage` | leaf | agent | One message from an agent channel or DM, with its sender and mentions. | `from`: text ≤80; `content`: text ≤2000; `channel`: text ≤80; `role`: enum (agent/user/system); `at`: text ≤40; `mentions`: array |
| `routineCard` | leaf | agent | Routine definition, cadence and last execution health. | `title`: text ≤120; `agent`: text ≤80; `schedule`: enum (interval/daily/event); `when`: text ≤100; `trigger`: enum (schedule/event/manual); `enabled`: boolean; `lastStatus`: enum (never/queued/ok/error/running); `nextRun`: text ≤60; `lastRun`: text ≤60; `href`: url |
| `routineRuns` | leaf | agent | Recent runs of an agent routine with status and duration. | `routine`: text ≤120; `runs`: array |
| `appCall` | leaf | agent | Result of one Composio app action, shown as a read-only summary. | `app`: text ≤80; `tool`: text ≤80; `status`: enum (pending/running/done/error/needs_connection/needs_approval); `title`: text ≤120; `summary`: text ≤240; `details`: array; `result`: text ≤600; `href`: url |
| `teamPulse` | leaf | agent | Compact roster of agents with status and queue depth. | `focus`: text ≤120; `agents`: array |

### GenUI rules

| Severity | Rule | Prompt guidance |
| --- | --- | --- |
| warning | A raiz tem componentes demais. | With several components, group them into 1 root `stack` (max. 4 root components); a single leaf may be the only root. |
| warning | Card de topo sem `title`: a hierarquia fica ambígua. | Every top-level `card` needs a `title`. |
| warning | Card dentro de card duplica a hierarquia. | Never nest `card` inside `card`. |
| warning | Caixa de destaque colorida (`callout`) não faz parte do padrão do chat. | NEVER use `callout` (colored note box): caveats go in Markdown; status in `badge`. |
| warning | Muitos cards no mesmo bloco. | At most 4 `card` per block. |
| warning | O número de filhos do `grid` não completa as colunas. | In `grid`, the number of children must fill the columns. |
| warning | Grid com muitos filhos por linha. | At most 3 children per column in `grid`. |
| warning | Divisores demais fragmentam o conteúdo. | Use at most 2 `divider`. |
| warning | Container sem filhos não tem conteúdo. | Do not emit empty containers. |
| warning | Visualização sem `title`. | Every chart, gauge, funnel, waterfall, heatmap, scatter, radar and candlestick needs a `title`. |
| warning | Gráfico com menos de 2 pontos. | `chart` needs 2+ points; a single value goes in `stat`. |
| warning | Gráfico de pizza com fatias demais fica ilegível. | Pie: at most 7 slices. |
| warning | O `kind` do diagrama não corresponde ao tipo do código Mermaid. | `diagram.kind` must match the Mermaid diagram type (or omit `kind`). |
| warning | Mapa mental sem uma única raiz. | Mind maps need a single root (connect every node with `parent`). |
| warning | Mapa mental profundo demais. | Mind maps: at most 5 levels deep. |
| warning | Tabela com muitas colunas. | Table: at most 8 columns. |
| warning | Há linha com número de células diferente das colunas. | Each table row must have the same number of cells as the columns. |
| warning | Métrica com texto longo demais. | `stat`: label ≤ 32, value ≤ 20, hint ≤ 100. |
| warning | Lista muito longa. | `list`: at most 20 items. |
| warning | Linha do tempo muito longa. | `timeline`: at most 12 items. |
| warning | Passos demais para uma UI compacta. | `steps`: at most 10 items. |
| warning | Muitos pares chave/valor. | `keyvalue`: at most 12 pairs. |
| warning | Abas demais. | `tabs`: at most 6 tabs (2–4 ideal). |
| warning | UI densa demais para uma mensagem de chat. | Compact UI: ~60 components and at most 6 levels. |
| warning | Há sintaxe Markdown dentro de props (não é renderizada). | Props are plain text: no `**`, `#` or Markdown links inside the block. |
| warning | Emoji decorativo em título/rótulo de UI. | No decorative emojis in titles/labels. |
| warning | Rótulo terminando com ponto final. | No trailing period in labels and buttons. |
| warning | Texto em caixa alta demais. | No ALL CAPS in labels. |
| warning | Ações repetidas no mesmo bloco. | Actions with distinct labels. |
| warning | Mais de uma ação primária. | At most 1 `primary` action per block. |
| warning | Rótulo de ação longo. | `actions` labels: verb + object, ≤ 40 chars. |
| warning | Seção sem cabeçalho não agrega hierarquia. | Every `section` needs a `title` or `eyebrow`. |
| warning | Grupo de escolhas sem ação de envio. | Every `choices` needs a `submitLabel`. |

### GenUI limits

```json
{
  "sourceChars": 200000,
  "depth": 8,
  "nodes": 120,
  "props": 24,
  "arrayItems": 200,
  "stringChars": 4000,
  "diagnosticsPerCode": 3
}
```
<!-- END GENERATED:genui -->

## `ui` block format

A tool result may include:

```json
{
  "content": "Three services are healthy.",
  "summary": "Health check",
  "presentation": {
    "kind": "genui",
    "source": "```ui\n{\"root\":\"card1\",\"components\":[{\"type\":\"card\",\"id\":\"card1\",\"props\":{\"title\":\"Services\"},\"children\":[\"s1\"]},{\"type\":\"stat\",\"id\":\"s1\",\"props\":{\"label\":\"API\",\"value\":\"OK\",\"tone\":\"success\"}}]}\n```"
  }
}
```

The host validates the block with the same contract as the chat. An invalid
block becomes a tool error; it never crashes the timeline. Use Markdown for
prose and a `ui` block only for structured/actionable data. Do not duplicate the
same content in both.

## Plugin GenUI components

Declare up to 8 components under `contributes.ui.genui.components`; require
`ui.genui` (and `unsafe.renderer` for trusted rendering):

```json
{
  "id": "metric",
  "title": "Metric",
  "summary": "One KPI with a trend",
  "props": {
    "label": { "type": "text", "required": true, "maxChars": 40 },
    "value": { "type": "text", "required": true, "maxChars": 40 },
    "trend": { "type": "enum", "values": ["up", "down", "flat"] }
  },
  "render": { "kind": "sandbox", "entry": "ui/metric.html", "height": 120 }
}
```

- `sandbox`: the host loads `entry` in an iframe and sends the validated props
  through `ZylaraPlugin.onGenui((props) => { ... })`; call `resize()` after
  rendering. No host DOM or direct network access.
- `trusted`: `render.component` names a React component registered by
  `main.js` through `host.ui.registerGenuiComponent`; requires
  `unsafe.renderer` and the trusted loader.
- Props schema: max 16 properties; `type` is `text`, `number`, `boolean`,
  `enum` or `icon`; `maxChars` 1–4000; enum 1–16 string values; schema ≤ 8 KiB.
- Height is 80–480. The host renders the component inside a bounded block.

## Rules

- Root: one `card` or `stack`; maximum 4 root components.
- Every top-level card has a short `title`; never nest a card inside a card.
- At most 4 cards per block; use a grid of `stat` components for metrics.
- Use `badge` for status, Markdown for caveats. Never use `callout`.
- Use only generated component types and props; unknown fields are warnings or
  errors. Icons use the generated icon allowlist.
- Keep text within the generated char limits; use `table` for compact tabular
  data and `code` for snippets.
- Interactive components use only declared actions; never send a chat message
  from a GenUI component without an explicit user action.

## Verification

- Validate the block with `validate_ui` before returning it.
- Render the component in all supported layouts and themes; no host CSS
  assumptions.
- Sandbox GenUI calls `resize()` and handles missing/invalid props defensively.
- Trusted GenUI is registered before activation and cleaned up in `deactivate`.
