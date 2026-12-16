# Model selector — redesign plan (UI/UX)

> Status: **implemented and verified** (2026-10-24). Working document; the
> final result is incorporated into `docs/DESIGN.md` §7 and §8.
>
> **v1.6 update (2026-10-26):** third provider **OpenAI (ChatGPT)**.
> Where this document says "Go/Zen" / "two providers", read "Go/Zen/OpenAI":
> the dialog tabs and the pill switcher gain `OpenAI (ChatGPT)`, the global
> search covers all three, favorites become per `providerId:modelId` pair
> (legacy ids remain valid), account-only models get the `estimated` badge,
> and with the ChatGPT plan active the price per token becomes "Included in
> your ChatGPT plan" + "Manage usage". A disconnected account shows the CTA
> "Connect ChatGPT account" (Settings → Providers).

## 1. Goal and scope

Completely redo Zylara's **model selector** — the composer's compact pill
(the titlebar no longer mounts the pill) and the full dialog ("View all
models…") — raising
UI/UX quality, consistency, accessibility and performance, **without changing
the current usage flow**:

1. pill in two parts: model and thinking mode;
2. dropdown in two steps: choose model → choose thinking mode;
3. "View all models…" in the footer opens the advanced dialog;
4. dialog: search, switch provider, view details, choose thinking mode
   and confirm with "Use this model".

Decisions confirmed with the user:

- **Scope:** pill + full dialog. Settings › Model and context stays as is.
- **Providers:** the pill dropdown now switches Go/Zen (optional step;
  the main flow stays the same).
- **Details in the pill:** floating bubble next to the popover, like a tooltip —
  appears on hover/keyboard, does not push the layout and keeps the selector compact.

Out of scope: backend, generated catalog, Settings tab, new global
shortcuts, virtualization (the catalog has ≤ 82 models per provider; the list is
light and grouping/filtering in memory is enough).

## 2. Diagnosis of the current state

Problems found in the audit of the current code (`ModelPill.tsx`,
`ModelPickerDialog.tsx`, `modelMenu.ts`):

### Pill / dropdown

| # | Problem | Impact |
| --- | --- | --- |
| 1 | No search in the list (38 models in Go, 82 in Zen) | long scrolling; hard to find a model |
| 2 | Dropdown width toggles (`w-64` ↔ `w-[35rem]`) on hover | layout jump, feeling of instability |
| 3 | Details only on item hover/focus; keyboard does not explore the panel | inaccessible/unstable content |
| 4 | Radix `DropdownMenu` (role=menu) used as a list with search/state | wrong semantics; impossible to type to filter |
| 5 | No provider switch in the pill | forces opening the dialog to use Zen |
| 6 | No favoriting in the dropdown | the action only exists in the dialog |
| 7 | "No control" label for models without reasoning | jargon and visual noise |
| 8 | No empty state/clear search; no keyboard hints | lost user |
| 9 | Menu items without a thinking mode description | effort without meaning |

### Dialog

| # | Problem | Impact |
| --- | --- | --- |
| 10 | Groups show the raw family ("DEFAULT") and sort "Others" to the top | visible bug, wrong hierarchy |
| 11 | Search only in the active provider | the user cannot find a model from the other provider |
| 12 | Details panel clipped at the footer (ThinkingSelector clipped) | layout bug |
| 13 | State synced during render (`wasOpen`) | fragile; implicit reset |
| 14 | No filters (favorites, vision, reasoning, free) | 82 models with no narrowing |
| 15 | No keyboard-accessible favoriting; star always visible on every row | noise |
| 16 | Count, dot and "Key OK" badge redundant in the header | clutter |
| 17 | No keyboard hints, double-click/Enter, no shortcut to configure a key | slow flow |
| 18 | Detail without "knowledge up to"/status; inconsistent labels/formatting (1.0M × 1M) | incomplete information |
| 19 | Open/close remounts without a clean reset; ambiguous initial focus | accessibility |

### Data/helpers layer

- `modelMenu.ts` is only used by the pill; it duplicates protocol/modality
  labels and details; `buildModelMenu` does not support search, filters, provider or
  availability.
- `formatContextWindow` rounds badly (1048576 → "1.0M"), `formatPrice` shows
  "free / free".
- `groupByFamily` sorts "default" alphabetically before the real families.

## 3. Design direction

Keeps Zylara's language (`docs/DESIGN.md`): neutral surfaces, 1px border,
soft shadows, accent only on selection/focus, 150–260ms motion, pt-BR, tokens
only. The selector must feel like **part of the product** — not a third-party
component.

Specific principles:

- **Fast choice, depth on demand.** The pill solves the common case in
  two clicks; the dialog solves the advanced case (global search, filters,
  capability comparison, provider).
- **Nothing moves without a reason.** Stable widths and heights; details appear
  always in the same place; lists do not "jump" when filtering.
- **A single interaction grammar.** Both modes use the same combobox/listbox
  pattern: search → navigate with arrows → Enter confirms; Esc exits.
- **Calm density.** 40–46px rows, separators per group (not per row),
  hierarchy by weight and text color, not by boxes.
- **State always visible.** Selected (check), highlighted (hover/keyboard),
  favorite (star), unavailable (reason), no key (notice + shortcut).

## 4. Preserved flows (and improvements)

### 4.1 Pill — step 1 (models)

```
[avatar Modelo ▾] | [✦ Alto ▾]
        │
        ▼
┌──────────────────────────────┐      ╭──────────────────────────╮
│ [🔍 Buscar modelo…          ]│      │ GLM-5.3-Flash         ★  │
│ [Go ●][Zen ●]    38 modelos  │      │ OpenCode Go · glm…       │
├──────────────────────────────┤      │ [Visão][Raciocínio]      │
│ Favoritos                    │      │ GLM nativo…              │
│  ★ GLM-5.3-Flash        ✓    │ ←──→ │ Contexto          1M     │
│ Claude                       │      │ Saída máx.      131K     │
│  C Claude Haiku 5.5          │      │ Custo   $0.15/$0.50      │
│ DeepSeek                     │      │ Protocolo  OpenAI…       │
│  …                           │      │ [★ Favoritar]            │
│ ──────────────────────────   │      ╰──────────────────────────╯
│ ⚙ Ver todos os modelos…      │       bolha flutuante (hover/teclado)
└──────────────────────────────┘
```

- The popover is compact (~22rem); the list takes the full width.
- The model details are a **floating bubble** next to the popover
  (tooltip-like), aligned with the active row: it appears on hover or keyboard
  navigation, disappears on leave/close and never pushes the layout.
- Opens with focus on the search and the current model highlighted (no bubble until interaction).
- Typing filters **both providers** (the provider chips give way to the
  "Go + Zen" label while there is a search).
- ↑/↓ navigates, Enter selects, Esc closes.
- Clicking/Enter on a model applies the selection and **switches to step 2** when the
  model has reasoning control; otherwise it closes.
- "View all models…" in the footer opens the full dialog (current flow).

### 4.2 Pill — step 2 (thinking mode)

The thinking menu is **compact and sized by its content**: it does not inherit the
two-column width of the model step. Width ~15–19rem (`w-auto` with
`min-w`/`max-w`), automatic height limited by the viewport; the list only scrolls if the
model has many options (efforts + budget).

```
┌──────────────────────────────────┐
│ ←  Modo de pensamento       ✦    │
│    GLM-5.3-Flash · sempre pensa  │
├──────────────────────────────────┤
│  Baixo   Rápido, para tarefas…   │
│  Alto    Mais tempo em problemas…│
│  Máximo ✓ Maior esforço…         │
├──────────────────────────────────┤
│ ↑↓ navegar · ↵ aplicar · Esc     │
└──────────────────────────────────┘
```

- List with a **label and description** for each mode (off/effort/budget).
- "Off" only appears when the model allows turning it off; *thinking-only*
  models show the note "This model always thinks".
- Applying closes the dropdown. The "←" button returns to the model list without closing.
- The pill's ✦ segment opens this step directly (current flow).

### 4.3 Full dialog

```
┌───────────────────────────────────────────────────────────────────┐
│ Selecionar modelo                                            [×]  │
│ Busque por nome, família, identificador ou capacidade.            │
│ [🔍 Buscar modelos…                                           ]   │
│ [Favoritos][Visão][Raciocínio][Grátis]            38 modelos       │
├──────────────────────────────────────────────┬────────────────────┤
│ [Go ●] [Zen ●]                               │ GLM-5.3-Flash   ★  │
│ ──────────────────────────────────────────── │ OpenCode Go · id   │
│ CLAUDE                                       │ [Visão][Racioc.]   │
│  C Claude Haiku 5.5 … 1M · $0.10/$0.50   ★  │ Descrição…         │
│ DEEPSEEK                                     │ Contexto      1M   │
│  DS DeepSeek V4.1 Flash …                ✓  │ Saída máx.  131K   │
│  …                                           │ Custo  $0.15/$0.50 │
│ OUTROS                                       │ Protocolo  OpenAI  │
│  …                                           │ ┌────────────────┐ │
│                                              │ │ Modo de pensam.│ │
│                                              │ │ [Baixo|Alto|Max]│ │
│                                              │ └────────────────┘ │
├──────────────────────────────────────────────┴────────────────────┤
│ ↑↓ navegar · ↵ usar · duplo-clique usar   [Em uso] [Usar modelo]  │
└───────────────────────────────────────────────────────────────────┘
```

- 760×580px, `max-w/ max-h` for small windows (min. window: 900×620).
- **Global** search (Go + Zen); with an active search, results are grouped by
  provider + family and the row shows the provider.
- Quick filters: Favorites, Vision, Reasoning, Free (`aria-pressed`).
- Provider tabs with a key dot + tooltip; single count in the header.
- Click = preview in the panel; double-click/Enter/"Use this model" = confirms.
- Arrows navigate and update the preview; stable details, fixed footer, no clipping.
- Missing key: notice in the panel + "Configure" opens Settings › Providers.
- Unavailable models appear disabled with a reason (tooltip/aria).
- State reset on every open (content remounted by Radix Dialog).
## 5. Architecture

### 5.1 Pure layer — `src/lib/modelMenu.ts` (contract)

A single source of truth for search, grouping, filters, thinking options,
labels and details. No JSX; 100% testable.

```ts
modelKey(providerId, modelId): string            // "opencode-go:glm-5.3-flash"
parseModelKey(key): { providerId, modelId } | null

familyLabel(family): string                      // 'default'/'' → 'Others'
modelFilterOptions(): { value, label, title }[]  // favorites|vision|reasoning|free
modelMatchesFilters(model, filters, favorites): boolean
normalizeSearch(value): string                   // lowercase, no accents
modelMatchesQuery(model, provider, query): boolean

interface ModelListEntry { providerId; providerName; model; favorite }
interface ModelListGroup { key; label; providerId; items }
buildModelGroups(providers, {
  providerId?, query?, filters?, favorites?, includeUnavailable?
}): ModelListGroup[]
flattenGroups(groups): ModelListEntry[]
firstSelectable(groups, preferredKey?): ModelListEntry | null

interface ThinkingOption { id; kind: 'off'|'effort'|'budget'; label; description; effort?; budget?; current }
thinkingOptions(model, selection): ThinkingOption[]
thinkingSelectionFor(option): ReasoningSelection
effortSegmentLabel(model, selection): string     // short pill label
thinkingHeadline(model, selection): string       // summary in step 2
reasoningForModel(model, previous): ReasoningSelection | null

interface ModelDetail { id; name; providerName; description; badges; lines; statusNote }
modelDetails(model, providerName?): ModelDetail | null
keyStatusFor(keys, providerId): ProviderKeyStatus | undefined
keyStatusLabel(key?): string
```

Changes in `src/lib/catalog.ts` (Lead contract, shared use):
`formatContextWindow` (1048576 → "1M"), `formatPrice` (0/0 → "Free") and
`groupByFamily` now accepts a label/order for "Others" at the end — keeping the
current public signature.

### 5.2 UI primitive — `src/components/ui/popover.tsx`

Radix Popover wrapper following the same pattern as `dropdown-menu.tsx`/`dialog.tsx`:
`Popover`, `PopoverTrigger`, `PopoverAnchor`, `PopoverContent` (z-65, border,
`bg-surface-raised`, `shadow-xl`, 150–180ms animation, `motion-reduce`), exported
in `src/components/ui/index.ts`.

### 5.3 Shared components — `src/components/models/`

| File | Responsibility |
| --- | --- |
| `ModelSearchField.tsx` | search input with icon, clear, `role=combobox`, listbox ARIA |
| `ModelRow.tsx` | row (avatar, name, badges, meta, check, star) compact/dialog |
| `ModelList.tsx` | groups, sticky headers, listbox, empty state, scroll |
| `ModelDetailPanel.tsx` | header, badges, description, specifications, notices, favorite, thinking/footer slot |
| `ThinkingOptions.tsx` | thinking mode listbox with descriptions, keyboard, back |
| `ModelPill.tsx` | trigger + two-step Popover (rewritten) |
| `ModelPickerDialog.tsx` | full dialog (rewritten) |
| `index.ts` | public surface (unchanged for external consumers) |

Main contracts:

```ts
ModelRow:        { entry, id, active, selected, disabled?, variant?, showProvider?,
                   onActivate, onPick, onCommit?, onFavoriteToggle? }
ModelList:       { groups, listId, ariaLabel, activeKey, selectedKey, favorites,
                   onActivate, onPick, onCommit?, onFavoriteToggle, variant?,
                   showProvider?, emptyState?, className? }
ModelDetailPanel:{ entry, favorite, onFavoriteToggle, variant?,
                   reasoning?, onReasoningChange?, keyStatus?, onConfigureProvider?,
                   footer?, className? }
ThinkingOptions: { model, value, activeId, onActiveChange, onSelect, listId, onBack }
```

### 5.4 Unchanged consumers

`Composer` keeps using `<ModelPill onClick={() => setModelPickerOpen(true)} />`
and `CommandPalette`/`App` keep opening the full dialog. `TitleBar` no longer
mounts the pill (the model and thinking selector lives only in the composer). No
store/IPC change is required.

## 6. Accessibility

- Combobox + listbox with `aria-activedescendant`, `aria-expanded`,
  `aria-controls`, `aria-autocomplete="list"`; options with `role="option"`,
  `aria-selected` (selected) and `aria-disabled` (unavailable).
- Groups with `role="group"` + `aria-label`; headers `aria-hidden`.
- Favoriting: `aria-pressed` + full `aria-label`; row star outside the
  tab order (`tabIndex=-1`), with a keyboard alternative in the details
  panel.
- Popover: `role="dialog"` + `aria-label`; initial focus on the search; Esc closes and
  returns focus to the trigger; Tab is not trapped.
- Dialog: Radix Dialog (title/description, focus trap, focus restoration),
  `autoFocus` on the search; Esc clears the search before closing.
- Thinking modes: `role="listbox"`/`option` with description linked via
  `aria-describedby`; arrows/Home/End/Enter.
- Targets ≥ 32px, visible focus (`accent` ring), AA contrast, pt-BR text.
- `prefers-reduced-motion`/`reduceMotion`: no transformations; fade only.

## 7. States and microcopy

| State | Pill | Dialog |
| --- | --- | --- |
| Empty (no results) | "No models found" + "Clear search" | same + "Clear filters" |
| No reasoning | ✦ segment disabled "Default" (tooltip) | "This model does not expose reasoning control" |
| Thinking-only | note "This model always thinks" | same |
| No key | — | warning notice + "Configure" |
| Unavailable | hidden | disabled row + reason |
| In use | check on the row | "In use" badge + CTA disabled? no: CTA active (idempotent) |
| Preview | — | "Preview" badge in the panel? no: visual selection on the row |

New microcopy: "Search models…", "Clear search", "Filters", "All
providers", "Thinking", "Use this model", "Configure", "Key missing",
"This model always thinks", "No models found".

## 8. Test plan (TDD)

- `src/lib/__tests__/modelMenu.test.ts` (rewritten): keys, accent-insensitive
  multi-token search, filters, groups (favorites first, "Others" at the end), global
  search by provider, thinking options (off/effort/budget/thinking-only),
  `reasoningForModel`, details and status.
- `src/lib/__tests__/catalog.test.ts`: corrected formatting.
- `src/components/models/ModelPill.test.tsx` (rewritten): closed state, search,
  provider, stable details, two steps, back, thinking shortcut,
  favoriting, "View all models…", keyboard, model without reasoning.
- `src/components/models/ModelPickerDialog.test.tsx` (new): open/reset,
  global search, filters, provider tabs, preview, commit via button/double-click/
  Enter, unavailable, key notice, Esc.
- `*.edge.test.tsx` (independent verification): long names, large catalog,
  hostile searches, keyboard-only flow, empty groups.

## 9. Work division (disjoint scopes)

| Owner | Files |
| --- | --- |
| Lead | `src/lib/modelMenu.ts`, `src/lib/catalog.ts`, `src/lib` tests, `src/components/models/{ModelSearchField,ModelRow,ModelList,ModelDetailPanel,ThinkingOptions}.tsx`, `src/components/ui/popover.tsx`, `src/components/ui/index.ts`, `docs/**` |
| ui-pill | `src/components/models/ModelPill.tsx`, `ModelPill.test.tsx` |
| ui-dialog | `src/components/models/ModelPickerDialog.tsx`, `ModelPickerDialog.test.tsx` |
| verifier | new `src/components/models/*.edge.test.tsx`; review without editing production |

Dependencies: ui-pill/ui-dialog depend on the helpers + shared
components; verifier depends on both. Integration, docs and final verification
belong to the Lead.

## 10. Acceptance criteria

- Current flow preserved (two-step pill, "View all models…", dialog
  with confirmation).
- `pnpm typecheck` and `pnpm test` green; `pnpm build` green.
- No implicit `any`, no loose hex, no `@ts-ignore`.
- ARIA/keyboard as in §6; no regression in Settings (which reuses
  `CapabilityBadges`/`ThinkingSelector`).
- Impeccable mechanical detector run once at the end, with no blocking
  findings.
- `docs/DESIGN.md` §7/§8/§11/§12 updated with the new selector.

## 11. Implementation result

- **Pure layer** (`src/lib/modelMenu.ts`): provider:model keys, normalized
  multi-token global search, filters, grouping (favorites → families, "Others"
  at the end), thinking options with descriptions, details/status and provider
  key.
- **Shared components**: `ModelSearchField`, `ModelRow`, `ModelList`,
  `ModelDetailPanel`, `ThinkingOptions` + `ui/popover.tsx` primitive (with fixed
  Tab escape: the Radix FocusScope no longer traps focus).
- **Pill**: compact popover (22rem) in two steps, global search, Go/Zen switch,
  favorites and a **floating details bubble** (hover/keyboard, 120ms tolerance);
  compact thinking step (15–19rem), sized by content.
- **Dialog**: 760×580, global search, capability filters, provider tabs with
  tabpanel, preview synced with the highlight (Enter and CTA agree), missing
  key with a shortcut to Settings, keyboard hints and reset per open.
- **Post-independent-review fixes**: trapped Tab (A1), highlight≠preview in the
  dialog (A2), budget-only budget shown≠sent (B1), tabs without tabpanel (B2)
  and accessibility/target adjustments (C1–C8).
- **Final verification**: `pnpm typecheck`, `pnpm test` (204 tests, 9 files),
  `pnpm build` and Impeccable mechanical detector (`[]`, no findings).
  Bubble positioning is validated visually in `pnpm app:dev` (jsdom has no
  layout).

## 12. Model locking (later requirement)

After the first send the conversation model becomes locked: switching mid-way
would mix answers from different models and invalidate the `provider_state`
replay. The thinking mode remains adjustable (same model).

Contract:
- `selectModelLocked(state)` (`src/lib/store/chatStore.ts`): locked with
  active streaming or when the active conversation has messages / `messageCount > 0`.
- `useAppStore.setActiveSelection(selection)`: aligns the selection with the
  conversation without changing the persisted defaults (used when opening a
  conversation and in "New chat").
- When opening a started conversation, the selection is synced with
  `conversation.providerId/modelId` (the backend already keeps that pair updated on
  every turn).
- Defense in depth: `send`/`regenerate` in `chatStore` use the conversation
  model when it is locked, even if some surface changes the global
  selection.
- "New chat" leaving a started conversation returns to the configured default model.

Surfaces:
- `ModelPill`: model segment with a padlock (`aria-disabled`, not `disabled`),
  click explains and does not open; ✦ remains functional.
- `ModelPickerDialog`: compact "Model locked in this conversation" state with the
  model in use, no list/CTA.
- Command palette: "Change model" becomes an explanatory action when locked.
- Settings › Model and context: changes only the defaults (new conversations),
  never the ongoing conversation.

### 12.1 Update: mid-conversation switching in the Code layout (2026-10-30)

Locking is now **per layout** (see `docs/goals/code-model-switch/`):

- **Chat**: keeps the behavior above (model locked after the first send).
- **Code**: Code sessions (native or `codeLinked`) release model and provider
  between turns. The choice is persisted in the session via `set_conversation_model`
  without touching the default model; the next turn and the goal rounds use the
  new pair, and older answers are re-read through the neutral fallback.
- **Streaming**: remains locked in both layouts, with its own copy
  ("Wait for the current answer to finish").
- **UI**: `ModelPill`/`ModelPickerDialog`/palette consult
  `modelLockReason(state, layoutMode)` (no longer a global boolean) and commit
  via `chatStore.chooseModel(...)`; the transcript gains the divider "Model
  changed to …". `ModelTab` uses `selectActiveConversationStarted` to never
  change a started session (in any layout).
