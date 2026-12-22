# Zylara — Agent Surfaces Design Language

> Companion to `docs/DESIGN.md` (§15.1) and `docs/AGENTS.md`. This document is
> the complete guideline for the **new Agent surfaces** visual language: concept,
> tokens, utilities, component APIs, screen recipes, motion, accessibility,
> guardrails and verification. Where this document and `docs/DESIGN.md` overlap,
> `docs/DESIGN.md` remains the product-wide contract and this file is the
> authoritative detail for the Agents layout surfaces described in §2.

## 1. Concept & direction

**Ambient instrument panel.** The Agents layout looks at personas as small,
living systems: a soft ambient backdrop with a barely-there dot grid, framed
"glass" cards floating above it, an accent hairline tracing each surface, tinted
icon tiles marking sections, and a quiet rise-and-fade when content arrives. The
mood is calm, precise and premium — closer to a high-end control room dashboard
than a settings form — while the chat transcript, sidebar and right panel stay
exactly the calm, frameless Zylara the rest of the app uses.

Direction keywords:

- **Ambient, not loud** — color enters as low-opacity accent/success washes
  (`color-mix` + blur), never as saturated fills or heavy frames.
- **Framed, not bordered** — surfaces get a 1px hairline drawn by an inset
  `box-shadow` (`.agent-frame`) instead of a four-sided `border`, preserving the
  product-wide "no closed outlines" rule (`docs/DESIGN.md` §3, §15).
- **Tonal, not decorative** — the accent tone marks identity, active state,
  selection and the primary metric; success/warning/danger carry only status
  meaning.
- **Alive on entry, still on demand** — staggered reveals, slow drifting blobs
  and a gentle lift on hover; all of it disappears under reduced motion without
  changing layout.
- **Dense but breathable** — 12–13px working text inside 10–14px radii cards,
  1.5–3px gaps between compact rows, 4px unit rhythm between sections.

Relationship to `docs/DESIGN.md`:

| `docs/DESIGN.md` rule | How Agent surfaces honor it |
| --- | --- |
| No closed `border`/ring/outline frames (§3, §15) | `.agent-frame` / `.agent-frame-strong` draw the hairline as inset shadows from `--border` / `--accent`; enforced by `src/lib/__tests__/design-borders.test.ts`. |
| Tokens only, no loose hex (§3) | All colors/radii/shadows use theme tokens or `color-mix(in oklab, var(--token) N%, transparent)`. Data values (mascot color swatches) are the only hex, owned by `src/lib/agentAvatar.ts`. |
| Discreet motion 150–260ms ease-out, respect reduced motion (§1, §11) | Interactions run 180–200ms with `--ease-out-soft`; entry reveal 260ms; ambient loops are slow and decorative; reduced-motion rules are built in. |
| Accessibility mandatory (§12) | Decorative layers are `aria-hidden`, focus rings are visible, names stay exact locale labels, headings/landmarks are semantic. |
| UI text via i18n (§AGENTS.md) | Every visible/announced string comes from `agents` locale namespaces (`en`, `pt-BR`, `es`). |

## 2. Scope & exceptions

### 2.1 Included surfaces

The new language applies to the Agents layout's working surfaces and the Agents
preferences page:

| Surface | File(s) | Notes |
| --- | --- | --- |
| Agent editor page | `src/components/agents/AgentEditorPage.tsx` | Dedicated full-height form with ambient backdrop, responsive hero, 7-tab `AgentTab` strip, scrollable tab body, persistent save footer, `AgentSection`s, capability lists, memory/avatar/boundary panels. See §7.3 for the page-specific composition. |
| Agent home / profile welcome | `src/components/agents/AgentHome.tsx` | Flat dot-grid welcome (no ambient glow/halo), unframed 64px avatar hero, status pills, `ui-card` starters, recent-thread surface. |
| Overview dashboard | `src/components/agents/AgentOverviewView.tsx` | **Migrated to Clesson** (`docs/DESIGN.md` §5.1/§15.1): flat canvas, `.ui-card` header/clock/stat/section cards, `.ui-info-card` loading/error panels, tonal empty-state wells inside sections. |
| Routines page & playbooks | `src/components/agents/AgentRoutinesView.tsx`, `AgentPlaybooksView.tsx`, `AgentRoutineRunsDialog.tsx` | **Migrated to Clesson**: flat canvas, `.ui-card` header/calendar/list/playbooks cards, tonal rows and wells for calendar cells/empty/inline errors/run history, `.ui-info-card` page loading/error. |
| Task board dialog | `src/components/agents/AgentTaskBoardDialog.tsx`, `AgentTaskResponseForm.tsx` | **Migrated to Clesson**: shared `.ui-card` Dialog with inset header tile, tonal toolbar, horizontal lane wells (`bg-surface/60`), `.ui-card` task cards, tonal response form and loading/error wells; per-lane vertical scroll. |
| Activity dialog | `src/components/agents/AgentActivityDialog.tsx` | **Migrated to Clesson**: shared `.ui-card` Dialog with inset header tile, section count pills, tonal `bg-surface/60` rows, warning/danger wells, tonal empty state and semantic action buttons. |
| Subagents dialog | `src/components/agents/AgentSubagentsDialog.tsx` | **Migrated to Clesson**: shared `.ui-card` Dialog with inset tile header, `.ui-card` subagent cards with status-toned icon tiles and badges, tonal loading/empty/error wells, tonal transcript well and secondary footer actions. |
| Statistics page | `src/components/agents/AgentStatsView.tsx` | Ambient shell, period pill group, stat tiles, chart/table sections. |
| Work view | `src/components/agents/AgentWorkView.tsx` | Ambient shell, filter pill group, section rows (`Row`). |
| Team / roster + archived | `src/components/agents/TeamView.tsx` | **Migrated to Clesson** (`docs/DESIGN.md` §5.1): flat canvas, `.ui-card` header/roster/archived cards, `.ui-info-card` loading/error/empty states, accent wash + rail for pinned agents; `AgentTopBar` remains the only chrome row. |
| Memory panel (embedded/default) | `src/components/agents/AgentMemoryPanel.tsx` | `appearance="surfaces"` (default) — used in the editor Memory tab. |
| Avatar picker | `src/components/agents/AgentAvatarPicker.tsx` | Preview surface with ambient/grid, `AgentTab` tabs, swatch tiles. |
| Template gallery | `src/components/agents/AgentTemplateGallery.tsx` | **Migrated to Clesson**: selectable `.ui-card rounded-2xl bg-surface` tiles with accent wash + left rail when selected. |
| Templates & AI builder dialogs | `src/components/agents/AgentTemplatesDialog.tsx`, `AgentBuilderDialog.tsx` | **Migrated to Clesson**: shared `Dialog` (`.ui-card`) with inset header tile + 1px divider, `.ui-info-card` hint and primary loading CTA. |
| Action boundaries | `src/components/agents/AgentBoundaryRules.tsx` | `AgentSection`, form surface, decision rows with status rail. |
| Settings → Agents intro/warning | `src/components/settings/AgentsTab.tsx` | Only the intro card and the computer-use warning frame; shared `Settings*` primitives are unchanged. |

### 2.2 Explicit exclusion: the right sidebar

The Agents layout's right side panel **keeps its original compact chrome** and
must not receive `agent-*` utilities:

- `src/components/agents/AgentPanel.tsx` — tab strip (Screen / Routines /
  Browser / Data) is identical to the previous release.
- `src/components/agents/AgentPanelScreen.tsx`,
  `AgentPanelRoutines.tsx`, `AgentPanelBrowser.tsx`, `AgentPanelData.tsx` —
  migrated to the compact Clesson panel recipe: `.ui-card` console/workspace/activity
  cards on Screen, `.ui-card` summary/logs/routine cards on Routines, `.ui-card`
  browser/preview cards and `RightPanelEmptyState` states on Browser, and six
  `.ui-card` sections on Data; all use the `RightPanelHeading` /
  `RightPanelIconTile` identity rows and tonal `bg-surface/60` rows/wells. Screen's
  selected environment option cards use the `accent-soft` wash plus check indicator
  and never a left-edge accent rail. No `agent-*` utilities, ambient backdrop or
  editorial reveal motion are used.
- `src/components/agents/sidebar/AgentSidebarFooter.tsx` — plugin sidebar tabs use
  `appearance="inset"` (`PluginSidebarTabStrip`/`PluginSidebarTabHost`), matching
  the Clesson Chat/Code sidebars.
- Agent plugin surfaces use the Clesson hosts: `PluginDockTabHost` `appearance="panel"`
  (padded `.ui-card` body in `AgentPanel`/`PluginDockPanel`), the Clesson
  `PluginPageHeader`/`Badge` for plugin pages and takeovers, and tokenized inset
  chips for declarative `Slot` actions.
- `src/components/agents/AgentPanel.tsx` — tab strip (Screen / Routines /
  Browser / Data) is identical to the previous release.
- The Data tab's embedded memory section renders
  `<AgentMemoryPanel … appearance="classic" />` inside its `.ui-card` section.

Why: the right panel is a narrow, dense, always-on companion dock shared with the
Screen/Routines/Browser tabs and overlays. Even on the migrated tabs the editorial
framing, ambient backdrop blobs and staggered entry of `AgentSurfaces` would add
noise and vertical cost, so the panel uses only the compact Clesson cards and
shared right-panel primitives. The exception is deliberately narrow and is
asserted in `AgentMemoryPanel.test.tsx` ("keeps the classic chrome for the right
side panel": tablist has `rounded-lg`, no `agent-frame` anywhere in the DOM).

### 2.3 The `AgentMemoryPanel` appearance contract

```ts
export function AgentMemoryPanel(props: {
  agentId: string | null;
  memoryEnabled: boolean;
  className?: string;
  /** `classic` keeps the original compact chrome used by the right side panel. */
  appearance?: 'surfaces' | 'classic'; // default: 'surfaces'
}): JSX.Element;
```

- `surfaces` (default): full new language — framed icon tablist, top-hairline
  composer surface, reveal rows, pinned `agent-frame-strong` + accent rail,
  toned kind pills, `AgentEmptyState`/`AgentSkeleton`, framed error/notes.
- `classic`: byte-for-byte behavior of the previous panel — unframed
  `rounded-lg bg-surface p-1` tablist with `rounded-md px-2 py-1 text-[11px]`
  tabs (`bg-surface-active text-foreground` when active), `rounded-xl bg-surface`
  section blocks, plain muted paragraphs for empty/loading states and errors, no
  icons, rails, reveal, or `agent-frame`.
- Both branches share state, API calls and i18n keys; only class structure and
  presentational wrappers differ.

### 2.4 Allowed exceptions inside included surfaces

- **1px content dividers** remain `border-t` / `border-b` (e.g. the divider under
  an `AgentSection` header: `border-t border-border/60`; the separator between
  recent threads: `border-b border-border/60 last:border-b-0`; the stats header
  bottom divider `border-b border-border`). Never a four-sided border.
- **Shared primitives keep their own styling**: `Button`, `IconButton`,
  `Input`, `Label`, `NativeSelect`, `Textarea`, `Switch`, `Badge`, `Spinner`,
  `Tabs`/`TabsList` container, and the `Settings*` components. Agent surfaces
  wrap or position them; they do not fork them.
- **Themed borders on controls** remain the primitive's responsibility; do not
  re-frame inputs or buttons with `agent-frame` unless a specific recipe below
  calls for it (e.g. back button, refresh button, pills).
- **Data-driven colors** (mascot swatches from `AGENT_AVATAR_COLORS`, the custom
  color picker, Composio logo URLs) are user/catalog data, not design tokens.

## 3. Design principles

1. **Hierarchy from tones and depth.** A page is `background` → ambient wash;
   content groups are `surface` / `surface-raised` at 60–85% opacity with
   `backdrop-blur-sm`; interactive rows use `surface/60`; hover uses
   `surface-hover`; selected/pinned/active use `accent-soft` plus
   `.agent-frame-strong`.
2. **One accent per surface.** An active tab, a selected card, a pinned row or
   an enabled memory toggle gets the accent frame/wash. Status tones are for
   status only (approval → warning, success → connected/approved, danger →
   denied/error, neutral → inherit/off).
3. **Frame once, nest lightly.** Do not put `agent-frame` cards inside
   `agent-frame` cards without a surface shift. Nested content inside a section
   uses `bg-surface/50–60` or `bg-surface-hover/70` with `rounded-xl`, and only
   uses a frame when it is an independent control group or list item.
4. **Every state is visible.** Loading (`AgentSkeleton` + status text), empty
   (`AgentEmptyState`), filtered-empty (distinct icon/copy), error (danger-soft
   framed alert with `role="alert"` and a retry control), disabled/off
   (neutral tile, footnote), active/focused (accent ring) are all part of the
   recipe — never an unstyled blank.
5. **Motion is entry + feedback only.** Reveal and lift never delay reading;
   loops (blobs, halo, skeleton shimmer) are decorative and stop under reduced
   motion. Text and controls never spin or bounce.
6. **Copy is interface copy.** Labels, descriptions, empty states and ARIA names
   come from i18n; sentence case for labels/buttons/descriptions, uppercase
   micro-labels only via CSS (`uppercase tracking-wider`), no decorative emoji.

## 4. Foundations

### 4.1 Palette & tokens

Agent surfaces introduce **no new color tokens**. They reuse the semantic tokens
from `docs/DESIGN.md` §3 (`src/styles/globals.css`), mixed at low percentages:

| Role in agent surfaces | Tokens used |
| --- | --- |
| Page canvas | `background`; ambient wash adds `surface`, `accent`, `success` at 7–12%. |
| Section/card fill | `surface-raised/70–85` over the page; nested rows `surface/50–75`, `surface-hover` for hover/neutral tiles. |
| Frame hairline | `--border` at 88% + top `--foreground` at 6% highlight + `--shadow-color` (see `.agent-frame`). |
| Accent / selected / focus | `accent`, `accent-soft`; active pills `bg-accent-soft/60 text-accent`; focus `ring-accent/40`. |
| Status tones | `success`/`success-soft`, `warning`/`warning-soft`, `danger`/`danger-soft`. |
| Text | `foreground` (titles/values), `foreground-muted` (descriptions/meta), `foreground-subtle` (overline/footnotes/timestamps). |
| Grid dots | `border-strong` at 55% via `color-mix`. |
| Skeleton | `surface-hover` ↔ `surface-active` gradient. |

**Tone map (`AgentTone`)** — used by `AgentIconTile` and memory kind pills:

| Tone | Icon tile classes | Meaning examples |
| --- | --- | --- |
| `accent` | `bg-accent-soft text-accent` | Identity, primary stat, enabled/selected, active section |
| `neutral` | `bg-surface-hover text-foreground-muted` | Inherited, off, generic section, non-status counters |
| `success` | `bg-success-soft text-success` | Cost/spend, approved rules, completed |
| `warning` | `bg-warning-soft text-warning` | Attention needed, procedures |
| `danger` | `bg-danger-soft text-danger` | Errors, load failures, denied rules |

Memory kind pills in `AgentMemoryPanel` (default surfaces) map directly:

| Kind | Classes |
| --- | --- |
| `fact` | `bg-accent-soft text-accent` |
| `preference` | `bg-success-soft text-success` |
| `procedure` | `bg-warning-soft text-warning` |
| `note` | `bg-surface-hover text-foreground-muted` |

Rules:

- **Never hardcode hex/rgb/hsl** in components. Use Tailwind semantic token
  utilities (`bg-surface-raised/70`, `text-foreground-muted`, `bg-accent-soft`)
  or, inside CSS utilities/keyframes, `color-mix(in oklab, var(--token) N%, transparent)`.
- **No opacity on text** to fake a tone — use the matching `foreground-*` or
  status token.
- **Translucency is part of the look** (`/60`–`/85` fills + `backdrop-blur-sm`),
  but keep enough contrast on `background` and over the ambient gradient; the
  ambient layer sits below `z-10` content and never behind body copy without a
  surface.
- Theme-aware by construction: every class resolves from CSS variables, so
  light, dark and installed themes recolor automatically.

### 4.2 Typography

Agent surfaces stay within the global Inter/JetBrains stack (`docs/DESIGN.md`
§4) and use this local scale:

| Role | Classes |
| --- | --- |
| Page title (Clesson header: overview/team) | `text-[15px] font-semibold tracking-tight text-foreground` |
| Page title (legacy `AgentSurface` dashboard: work) | `text-lg font-semibold tracking-tight text-foreground` |
| Page title (stats, editor, home) | `text-xl`/`text-2xl font-semibold tracking-tight` |
| Editor kicker overline | `text-[10.5px] font-semibold uppercase tracking-[0.16em] text-accent` |
| Section title (`AgentSection`) | `text-sm font-semibold tracking-tight text-foreground` (`h2`) |
| Section description | `mt-0.5 text-[12px] leading-relaxed text-foreground-muted` |
| Sub-section label (memory list, work sections) | `text-[11px] font-semibold uppercase tracking-wide text-foreground-subtle` |
| Stat label | `text-[11px] font-medium uppercase tracking-wider text-foreground-subtle` |
| Stat value | `mt-2 truncate text-xl font-semibold tracking-tight tabular-nums` |
| Stat detail | `mt-1 truncate text-[11px] text-foreground-muted` |
| Body / form text | `text-[12px]`–`text-[13px] leading-relaxed` |
| Meta / helper / footnote | `text-[10px]`–`text-[11px] leading-relaxed text-foreground-subtle` or `-muted` |
| Tab label (`AgentTab`) | `text-[12.5px] font-medium` |
| Pills / counters | `text-[11px] tabular-nums` (`text-[10px]` for kind/file badges) |
| Callout / hint copy | `text-[11px]`–`text-[12px] leading-relaxed` |

Iconography: Lucide only. `strokeWidth={1.75}` in `AgentIconTile` and
`AgentTab`; sizes 3 / 3.5 / 4 / 5 inside tiles (`sm` 3.5, `md` 4, `lg` 5).
Truncate single-line names, values and meta with `truncate` + `min-w-0 flex-1`;
use `line-clamp-1/2` for starter/template text.

### 4.3 Radii & elevation

Radii come from theme variables (`rounded-md` … `rounded-2xl`); because installed
themes may override `--theme-radius-*`, never assume pixel values — keep the
relative hierarchy:

| Element | Radius |
| --- | --- |
| Tabs, compact buttons, swatch cells, pills inside surfaces | `rounded-lg`, `rounded-xl` |
| Count badges / status pills | `rounded-full` |
| Rows, callouts, list items, empty states | `rounded-xl` |
| Primary cards, stat tiles, sections, page cards, tab bar container | `rounded-2xl` |
| Small icon tiles (`sm`) | `rounded-md` |
| Icon tiles (`md`, `lg`) | `rounded-lg`, `rounded-xl` |
| Skeleton rows | `rounded-lg` |

**Frame utilities (the elevation system):**

```css
/* src/styles/globals.css — @layer utilities */
.agent-frame {
  box-shadow:
    inset 0 0 0 1px color-mix(in oklab, var(--border) 88%, transparent),
    inset 0 1px 0 0 color-mix(in oklab, var(--foreground) 6%, transparent),
    0 16px 36px -28px hsl(var(--shadow-color) / 0.3);
}
.agent-frame-strong {
  box-shadow:
    inset 0 0 0 1px color-mix(in oklab, var(--accent) 46%, var(--border)),
    inset 0 1px 0 0 color-mix(in oklab, var(--foreground) 7%, transparent),
    0 18px 38px -28px hsl(var(--shadow-color) / 0.42);
}
```

- `.agent-frame` = neutral hairline (border token mixed 88%) + soft top highlight
  + a low, wide drop shadow.
- `.agent-frame-strong` = accent-tinted hairline (accent mixed 46% with border) +
  slightly larger shadow; applied to selected/pinned/active cards, enabled
  memory surface, error/warning alerts, accent preview tiles.
- Because the hairline is a shadow, **the design-border guard stays green**: no
  four-sided `border` utility is introduced. Never replace `.agent-frame` with
  `border border-border`.
- Hairline gradient accents (`inset-x-6 top-0 h-px bg-linear-to-r from-transparent via-accent/45 to-transparent`)
  are decorative inner highlights on top of the frame; they are `aria-hidden`.

### 4.4 Spacing, layout & density

- Page shells wrap content in `PageContent` (`w-full min-w-0`) with
  `px-6 py-5` (editor header `px-6 pb-2 pt-4`, tabs `px-6 pb-3`; stats header
  `px-6 py-5`; home `max-w-2xl px-6 pb-8 pt-10 sm:pt-12`).
- Scroll shells: `relative h-full min-h-0 overflow-hidden` → backdrop →
  `relative z-10 h-full min-h-0 overflow-y-auto`; flex pages (editor, stats) use
  the same pattern with `flex flex-col` and an internal scroll region.
- Section internals: header `flex flex-wrap items-start gap-3 px-4 pb-3.5 pt-4 sm:px-5`;
  content `border-t border-border/60 px-4 pb-4 pt-4 sm:px-5`.
- Card padding: `p-3` (rows/cards), `p-3.5` (stat tiles, form wells), `px-4 py-3.5`
  (intro banner), `px-3 py-2`/`px-3 py-2.5` (notes/inputs-in-frame).
- Gaps: `gap-2` inside control rows, `gap-3` card grids/tile grids, `space-y-4`
  between sections inside a tab, `mt-4`/`mt-7`/`mt-8` between dashboards blocks.
- Responsive grids:
  - Stat tiles: `grid gap-3 sm:grid-cols-2 xl:grid-cols-4` (with `mt-4` on overview).
  - Capabilities: `grid gap-2 lg:grid-cols-2`; capability lists
    `grid gap-1.5 sm:grid-cols-2 2xl:grid-cols-3`.
  - Editor overview: `xl:grid-cols-[minmax(0,21rem)_minmax(0,1fr)]`.
  - Team roster uses container queries: `@container` wrapper (inside the page)
    with `grid gap-2 @min-[36rem]:grid-cols-2 @min-[60rem]:grid-cols-3 @min-[84rem]:grid-cols-4`
    so columns adapt to the center column width, not the window.
  - Memory panel is `@container space-y-3`; inline controls stack below
    `@min-[24rem]` (search/filter, composer kind/add button).
  - Editor header model/permission pills hide below `md` (`hidden md:flex`).
- Text fields in dense rows stay at `h-8` (`text-[12px]`); tab triggers are
  `h-9`; icon buttons remain ≥32px targets; pills `h-8`.
- Long horizontal lists scroll (`overflow-x-auto scrollbar-none`) rather than
  wrapping (editor tab bar).

## 5. CSS utilities & keyframes (`src/styles/globals.css`)

All utilities live in `@layer utilities` after the core design utilities, so
they compose with Tailwind classes (`agent-frame agent-lift …`).

| Utility | Definition summary | Usage |
| --- | --- | --- |
| `.agent-frame` | Inset 1px border-token hairline + top foreground highlight + `0 16px 36px -28px` shadow (`--shadow-color` / 0.3). | Every framed card, section, row, tab bar, pill, note, preview frame. |
| `.agent-frame-strong` | Inset accent/border mix hairline + deeper `0 18px 38px -28px` shadow. | Active/selected/pinned surfaces, enabled memory toggle, danger/warning banners, active preview frame. |
| `.agent-ambient` | Layered background: radial accent 11% top-left, radial success 7% top-right, vertical `surface` 62%→`background` gradient. | `AgentAmbientBackdrop` base layer. |
| `.agent-grid` | 22px dot grid from `border-strong` at 55%, masked radially from top center, `opacity: 0.55`. | `AgentAmbientBackdrop` middle layer. |
| `.agent-blob` | 9999px blurred (`blur(52px)`) circle, `opacity: 0.4`, `agent-ambient-drift 20s ease-in-out infinite alternate`, `will-change: transform`. | Backdrop blobs. |
| `.agent-blob-a` | 28rem at `top:-13rem; left:-8rem`, `accent` 24%. | First glow. |
| `.agent-blob-b` | 24rem at `top:-11rem; right:-9rem`, `success` 17%, 24s duration, −9s delay. | Second glow. |
| `.agent-reveal` | `animation: agent-reveal 260ms var(--ease-out-soft) backwards`. | Entry motion for surfaces, cards, rows, template tiles. |
| `.agent-halo` | `animation: agent-pulse-halo 4.8s ease-in-out infinite`. | Soft pulse behind hero avatar, editor avatar, avatar-picker preview. |
| `.agent-lift` | Transition `transform/box-shadow 180ms var(--ease-out-soft)`, colors 180ms ease; `:hover { transform: translateY(-1px) }`. | Cards/rows/templates/swatches that are clickable. |
| `.agent-skeleton` | `surface-hover` → `surface-active` → `surface-hover` shimmer gradient, 200% background, `shimmer 1.6s linear infinite`. | `AgentSkeleton` bars. |

Keyframes:

```css
@keyframes agent-ambient-drift {
  0%   { transform: translate3d(0, 0, 0) scale(1); }
  50%  { transform: translate3d(20px, 16px, 0) scale(1.07); }
  100% { transform: translate3d(-14px, 22px, 0) scale(0.97); }
}
@keyframes agent-reveal {
  from { opacity: 0; transform: translateY(10px) scale(0.992); }
  to   { opacity: 1; transform: translateY(0) scale(1); }
}
@keyframes agent-pulse-halo {
  0%, 100% { opacity: 0.45; transform: scale(1); }
  50%      { opacity: 0.8;  transform: scale(1.06); }
}
```

> **Keep `backwards` on `.agent-reveal`.** It holds the start state during a
> stagger `animationDelay`, then releases `transform` at the end so
> `.agent-lift:hover` can still lift the card. Changing it to `both` blocks the
> hover lift after the reveal.

Reduced-motion CSS block:

```css
@media (prefers-reduced-motion: reduce) {
  .agent-blob, .agent-halo, .agent-reveal, .agent-skeleton { animation: none; }
  .agent-lift:hover { transform: none; }
}
```

Additionally the app setting `reduceMotion` toggles `html.reduce-motion`
(`src/App.tsx`), which clamps all CSS animation/transition durations to
`0.01ms` in `globals.css`, so both the OS preference and the in-app toggle
neutralize the new motion. Because `.agent-reveal`'s resting state is the normal
layout, disabling the animation never hides content.

## 6. Component library (`src/components/agents/AgentSurfaces.tsx`)

Import from `./AgentSurfaces` inside `src/components/agents/**` (or
`@/components/agents/AgentSurfaces` from Settings). Everything exported is
presentational; data fetching, state and labels stay in the screen.

### 6.1 `AgentTone`

```ts
type AgentTone = 'accent' | 'neutral' | 'success' | 'warning' | 'danger';
```

Single source for the icon-tile tone classes (`ICON_TONE`). Pass a tone, never
raw color classes, to `AgentIconTile`, `AgentSection`, and `AgentStatTile`.

### 6.2 `AgentAmbientBackdrop`

```tsx
<AgentAmbientBackdrop className?: string />
```

- Renders `<div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">`
  containing `.agent-ambient`, `.agent-grid`, `.agent-blob.agent-blob-a` and
  `.agent-blob.agent-blob-b`.
- Non-interactive, hidden from assistive tech, fills the nearest positioned
  ancestor (`relative`). Content must sit above it (`relative z-10`) when the
  backdrop is a direct sibling of interactive UI.
- Used on full-page shells: editor, stats, work; on the full
  available width of the `AgentWelcome` center panel (content remains
  `max-w-3xl`); and on the avatar-picker preview (`agent-ambient` + `agent-grid`
  inline, without blobs).
- Do **not** place it inside the right sidebar dock or inside small cards.

### 6.3 `AgentIconTile`

```tsx
<AgentIconTile icon={LucideIcon} tone?: AgentTone = 'accent'
  size?: 'sm' | 'md' | 'lg' = 'md' className?: string />
```

| Size | Box | Glyph | Character |
| --- | --- | --- | --- |
| `sm` | `size-6 rounded-md` | `size-3.5` | Row/counter tile, stat-tile corner, memory kind/decision icon |
| `md` | `size-8 rounded-lg` | `size-4` | Section header tile (default), notes, intro cards |
| `lg` | `size-10 rounded-xl` | `size-5` | Large section/header icon tile (not an avatar backing tile) |

- Always `aria-hidden="true"`, `flex shrink-0 items-center justify-center
  shadow-sm`, icon `strokeWidth={1.75}`.
- The tile is purely decorative; the accessible name belongs to the heading or
  control beside it.

### 6.4 `AgentSurface`

```tsx
<AgentSurface
  accent?: boolean = false
  delay?: number = 0          // ms, applied as style.animationDelay
  className?: string
  {...rest}                   // HTMLAttributes<HTMLDivElement>
/>
```

- Base classes: `agent-frame agent-reveal relative overflow-hidden rounded-2xl bg-surface-raised/80 backdrop-blur-sm`;
  `accent` adds `agent-frame-strong`.
- Renders a decorative top gradient hairline:
  `pointer-events-none absolute inset-x-6 top-0 h-px bg-linear-to-r from-transparent via-accent/45 to-transparent`.
- `delay` maps to `animationDelay` only when non-zero.
- Use as the generic framed panel; use `AgentSection` when you need the
  icon/title/description/action header + divider.

### 6.5 `AgentSection`

```tsx
<AgentSection
  title: ReactNode
  description?: ReactNode
  icon?: LucideIcon = Sparkles
  tone?: AgentTone = 'accent'
  action?: ReactNode
  delay?: number = 0
  titleId?: string
  accent?: boolean = false
  className?: string          // forwarded to AgentSurface
  contentClassName?: string   // merged onto the divider content wrapper
>
  {children}
</AgentSection>
```

Anatomy:

```tsx
<AgentSurface accent={accent} delay={delay} className={className}>
  <header className="flex flex-wrap items-start gap-3 px-4 pb-3.5 pt-4 sm:px-5">
    <AgentIconTile icon={icon} tone={tone} />
    <div className="min-w-0 flex-1">
      <h2 id={titleId} className="text-sm font-semibold tracking-tight text-foreground">{title}</h2>
      {description ? <p className="mt-0.5 text-[12px] leading-relaxed text-foreground-muted">{description}</p> : null}
    </div>
    {action ? <div className="shrink-0">{action}</div> : null}
  </header>
  <div className={cn('border-t border-border/60 px-4 pb-4 pt-4 sm:px-5', contentClassName)}>
    {children}
  </div>
</AgentSurface>
```

- `titleId` is how the surrounding `<section aria-labelledby="…">` links to the
  `h2` (see Stats daily/models; Overview now uses its own Clesson section card).
- `action` hosts compact trailing controls or count pills:
  - accent count pill: `agent-frame rounded-full bg-accent-soft/60 px-2.5 py-1 text-[11px] font-medium tabular-nums text-accent`
  - neutral count pill: `agent-frame rounded-full bg-surface/70 px-2.5 py-0.5 text-[11px] tabular-nums text-foreground-muted`
- `contentClassName` overrides padding for edge-to-edge content, e.g. the Stats
  model table uses `px-0 pb-0 pt-2 sm:px-0 sm:pb-0`, keeping internal table
  cells at `px-4 sm:px-5`.
- For custom headers with switches (Memory tab root, `CapabilityList`), compose
  `AgentSurface` directly instead of `AgentSection`: icon tile + `Switch` row +
  `border-t border-border/60` content.

### 6.6 `AgentTab`

```tsx
<AgentTab value="overview" icon={LayoutDashboard}>Overview</AgentTab>
```

Props: `value: string`, `icon?: LucideIcon`, `children: ReactNode` (the label),
`className?: string`. Renders the shared Radix `TabsTrigger` (`variant="pill"`)
with:

- Base: `group relative h-9 shrink-0 gap-1.5 overflow-hidden rounded-lg bg-transparent px-3 text-[12.5px] font-medium [&_svg]:size-3.5`;
  hover `bg-surface-hover/60`; active overrides to transparent background,
  `text-foreground`, `shadow-none`.
- Layer 1 — accent wash:
  `absolute inset-0 -z-0 scale-95 rounded-lg bg-linear-to-b from-accent/12 via-accent/5 to-transparent opacity-0 transition-[opacity,transform] duration-200 ease-out-soft`,
  becomes `scale-100 opacity-100` on `group-data-[state=active]`.
- Layer 2 — icon: `aria-hidden="true"`, `strokeWidth={1.75}`, transitions
  `duration-200 ease-out-soft`, shifts `-translate-y-px` + `text-accent` when
  active.
- Layer 3 — underline indicator:
  `absolute inset-x-2 bottom-0.5 h-0.5 origin-center scale-x-0 rounded-full bg-accent transition-transform duration-200 ease-out-soft`,
  becomes `scale-x-100` when active.
- All three layers are `aria-hidden`; the accessible name is **exactly** the
  label text (keeps tests/locale names stable).
- Use inside `<Tabs><TabsList>…</TabsList><TabsContent …/></Tabs>` from
  `@/components/ui`. The list container supplies the frame and layout:
  - full-width editor strip:
    `agent-frame h-auto w-full justify-start gap-1 overflow-x-auto rounded-2xl bg-surface-raised/70 p-1 backdrop-blur-sm scrollbar-none`
  - equal segments (avatar picker):
    `agent-frame flex w-full gap-1 rounded-xl bg-surface/60 p-1` + `className="flex-1"` on each `AgentTab`.
- Do not use `AgentTab` outside Radix `Tabs`. For lightweight pressed-state
  filters (not tab panels), use the pill button recipe in §7.6.

### 6.7 `AgentEmptyState`

```tsx
<AgentEmptyState icon?: LucideIcon className?: string>{children}</AgentEmptyState>
```

- Frame: `agent-frame flex flex-col items-center justify-center gap-2 rounded-xl bg-surface/60 px-4 py-6 text-center text-[12px] leading-relaxed text-foreground-subtle`.
- Optional icon sits in a circular `size-9 rounded-full bg-surface-hover text-foreground-muted`
  container with a `size-4` `strokeWidth={1.75}` glyph; `aria-hidden`.
- `children` can be a plain string or richer copy:
  ```tsx
  <AgentEmptyState icon={Activity} className="rounded-2xl px-4 py-10">
    <p className="text-[13px] font-medium text-foreground">{t('stats.noUsage')}</p>
    <p className="mt-1 text-[12px] text-foreground-muted">{t('stats.noUsageHint')}</p>
  </AgentEmptyState>
  ```
- Inside a Stats section with edge-to-edge content, offset with
  `className="mx-4 my-4 sm:mx-5"`.

### 6.8 `AgentSkeleton`

```tsx
<AgentSkeleton rows?: number = 3 className?: string />
```

- Root: `aria-hidden="true"` + `space-y-2`; each row is
  `agent-skeleton h-9 rounded-lg` with width `max(52, 100 - index * 14)%`
  (so rows narrow progressively: 100%, 86%, 72%, 58%, then 52%).
- Hidden from assistive tech; pair with a visible status label
  (`role="status"` / text `…loading…`) or a `Spinner` when the block is a page
  state.

### 6.9 `AgentStatTile`

```tsx
<AgentStatTile
  icon={LucideIcon}
  label: string
  value: string
  detail: string
  tone?: AgentTone = 'accent'
  delay?: number = 0
/>
```

- Semantic `<article>` with `agent-frame agent-reveal agent-lift group relative overflow-hidden rounded-2xl bg-surface-raised/80 p-3.5 backdrop-blur-sm`
  and `animationDelay` from `delay`.
- Decorative top hairline `via-accent/40 opacity-70`.
- Top row: uppercase `label` (11px) + `AgentIconTile size="sm"` on the right.
- Value: `mt-2 truncate text-xl font-semibold tracking-tight text-foreground tabular-nums`.
- Detail: `mt-1 truncate text-[11px] text-foreground-muted`.
- Use in 4-up grids (`gap-3 sm:grid-cols-2 xl:grid-cols-4`); stagger with
  `delay` 0/40/80/120. Format numbers/cost via `formatNumber`,
  `formatUsageTokens`, `formatUsageCost`, `formatPercent` so values stay
  localized and compact.

### 6.10 `AgentAvatar` — transparent identity mark

`src/components/agents/AgentAvatar.tsx` is shared across Agent surfaces and
other layouts. It renders the avatar without a default background:

- Mascots remain transparent pixel-art sprites.
- Image and legacy emoji `shape` values (`circle`, `rounded`, `square`) control
  clipping only. Images use `object-cover` for shaped crops and
  `object-contain` for `shape="mascot"`; emoji keeps its requested clipping
  shape. No surface fill is added.
- Do not wrap an avatar in a framed/filled icon tile merely to give it a
  background. Use `AgentAvatar` directly in profile heroes, editor headers,
  rows, cards and lists.
- A background is appropriate when it belongs to an actual control or option,
  such as the selectable cells in `AgentAvatarPicker`, not as decoration behind
  the rendered avatar.
- The component is decorative (`aria-hidden`); callers own the accessible
  label. Running-state and reduced-motion behavior are unchanged.

## 7. Recipes & patterns

### 7.1 Page shell with ambient backdrop

```tsx
<div className="relative h-full min-h-0 overflow-hidden">
  <AgentAmbientBackdrop />
  <div className="relative z-10 h-full min-h-0 overflow-y-auto">
    <PageContent className="px-6 py-5">
      {/* header + content */}
    </PageContent>
  </div>
</div>
```

- For flex pages (editor, stats): outer `flex h-full min-h-0 flex-col`, Tabs or
  `<header className="relative z-10 shrink-0 …">` above a scrollable
  `min-h-0 flex-1 overflow-y-auto` region; keep content `relative z-10`.
- The backdrop is fixed behind the scroll area (`absolute inset-0`); content
  scrolls over it.
- `AgentWelcome` shares the flat empty-state recipe of Chat/Code (no ambient
  backdrop): a full-width decorative layer holding **only** `.agent-grid`
  (masked dot grid), above the constrained `max-w-2xl` content column:
  ```tsx
  <div className="relative isolate flex min-h-full w-full flex-col items-center justify-center self-stretch overflow-hidden">
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
      <div className="agent-grid absolute inset-0" />
    </div>
    <div className="relative z-10 mx-auto flex w-full max-w-2xl flex-col items-center px-5 pb-10 pt-6 text-center sm:px-6 sm:pt-10">
      {/* hero, starters and recent conversations */}
    </div>
  </div>
  ```
  The dot grid spans the entire available center panel width; only the content is
  constrained.

### 7.2 Page headers

**Legacy dashboard header (Work / Stats):**

```tsx
<header className="flex flex-wrap items-start justify-between gap-3">
  <div className="flex min-w-0 items-start gap-3">
    <AgentIconTile icon={Sparkles} size="lg" />
    <div className="min-w-0">
      <h1 className="text-lg font-semibold tracking-tight text-foreground">{title}</h1>
      <p className="mt-0.5 text-[12px] text-foreground-muted">{subtitle}</p>
    </div>
  </div>
  <div className="flex flex-wrap items-center gap-2">{/* actions */}</div>
</header>
```

- Refresh icon buttons and framed secondary actions use
  `agent-frame rounded-xl bg-surface-raised/70` (e.g. `IconButton` with
  `className="agent-frame rounded-xl bg-surface-raised/70"`).
- Stats puts the header in a sticky-feeling band:
  `header.border-b.border-border.bg-surface/80.backdrop-blur-sm` with
  `PageContent.flex.flex-col.gap-3.px-6.py-5`.
- Back buttons are framed ghost controls:
  `agent-frame h-8 rounded-xl bg-surface-raised/60 px-2.5 text-foreground-muted hover:bg-surface-hover/80 hover:text-foreground`.
- Overview and Team use the Clesson header band instead: `.ui-card rounded-2xl
  bg-surface` with an `AgentIconTile`, 15px semibold title, 11.5px muted
  subtitle and borderless ghost actions (no framed refresh button).

**Editor hero header:**

- Back button (framed ghost, icon + label hidden on `<sm`).
- Avatar preview: relative wrapper with `.agent-halo` accent blur behind
  `<AgentAvatar size="lg" />`, with no frame or filled tile behind the mark.
- Kicker overline (`Sparkles` 3 + uppercase accent 10.5px), `h1` 2xl
  semibold tracking-tight with truncated name, subtitle line
  (`role · department` or fallback description).
- Trailing status pills (hidden below `md`):
  `agent-frame flex max-w-[17rem] items-center gap-1.5 rounded-full bg-surface-raised/70 px-2.5 py-1 text-[11px] font-medium text-foreground-muted`
  with a `size-3.5` accent icon (`Cpu` for model, `ShieldCheck` for permission).

**Home / empty-conversation welcome (`AgentWelcome`):**

- Centered column `w-full max-w-2xl`, padded `px-5 pb-10 pt-6 sm:px-6 sm:pt-10`,
  over a full-width decorative layer holding **only** the masked dot grid
  (`.agent-grid`); no `.agent-ambient`, blobs, avatar halo or glow layers. This
  matches the flat Clesson empty-state recipe of `WelcomeScreen` and
  `CodeWelcomeScreen` (`docs/DESIGN.md` §6.1). Content sits at `relative z-10`.
- The identity/actions hero is deliberately unframed:
  `agent-reveal flex w-full flex-col items-center`. Do not add a card behind the
  avatar, identity, metadata or action buttons.
- Centered avatar button with no backing tile or halo: `AgentAvatar size="lg"`
  rendered at 64px (`className="size-16 text-[34px]"`) with a hover/focus-visible
  pencil badge (`size-7 rounded-xl bg-surface-raised text-foreground-muted ring-1 ring-inset ring-border`),
  then the agent name (`text-[32px] font-semibold leading-tight tracking-tight`,
  `break-words`), a `role · department` line (omitted when both are empty) and the
  optional description (`max-w-xl`, `text-[15px] leading-relaxed`).
- Status pills: model and usage use the neutral framed pill
  (`agent-frame ... rounded-full bg-surface-raised/70 px-3 py-1.5 text-[11px] font-medium text-foreground-muted backdrop-blur-sm`)
  with accent `Cpu`/`Gauge` icons (`strokeWidth={1.75}`); workspace/permission
  uses `agent-frame-strong bg-accent-soft/70 text-accent` with `Pin`; each wraps,
  truncates long labels and keeps tabular numbers on usage.
- Actions follow the hero with 24px separation and `size="md"` (36px) buttons via
  `leftIcon`: the primary gradient **New conversation** (`variant="primary"`),
  secondary **Main conversation** (only when a main thread exists) and ghost
  **Edit agent**.
- Starters are a separate section (`mt-8`, `aria-labelledby`): centered label with
  a small accent `AgentIconTile` (`Sparkles`, `size="sm"`) + 11px uppercase title,
  then a `grid w-full grid-cols-1 gap-3 text-left sm:grid-cols-2` of
  `.ui-card agent-reveal group rounded-2xl bg-surface px-4 py-3.5` cards with an
  accent `AgentIconTile`, 13.5px medium text (`line-clamp-2`) and a trailing
  `ArrowUpRight` that nudges/colorizes on hover. Stagger header at 70ms and cards
  at `110 + index * 45ms`; hover uses `.agent-lift` and icon scale only when
  `reduceMotion` is off.
- Recent conversations are another section (`mt-8`, `aria-labelledby`): neutral
  `MessageSquare` icon tile + uppercase section title + neutral count pill, then
  an `AgentSurface className="overflow-hidden rounded-2xl"` containing semantic
  `<ul>/<li>` full-width rows separated by
  `border-b border-border/60 last:border-b-0`, `min-h-14`, muted preview,
  `hover:bg-surface-hover/70`, time hidden below `sm`, and trailing
  `ArrowUpRight` nudging/colorizing on hover. Show the 4 most recent non-main
  threads; the main conversation stays a dedicated hero action.

### 7.3 Editor tab strip

```tsx
<TabsList
  aria-label={t('editor.tabsLabel')}
  className="agent-frame h-auto w-full justify-start gap-1 overflow-x-auto rounded-2xl bg-surface-raised/70 p-1 backdrop-blur-sm scrollbar-none"
>
  <AgentTab value="overview" icon={LayoutDashboard}>{t('editor.tabs.overview')}</AgentTab>
  <AgentTab value="instructions" icon={ScrollText}>{t('editor.tabs.instructions')}</AgentTab>
  <AgentTab value="skills" icon={Puzzle}>{t('editor.tabs.skills')}</AgentTab>
  <AgentTab value="memory" icon={Brain}>{t('editor.tabs.memory')}</AgentTab>
  <AgentTab value="access" icon={ShieldCheck}>{t('editor.tabs.access')}</AgentTab>
  <AgentTab value="settings" icon={SlidersHorizontal}>{t('editor.tabs.settings')}</AgentTab>
  <AgentTab value="advanced" icon={Wrench}>{t('editor.tabs.advanced')}</AgentTab>
</TabsList>
```

- The strip is one framed container; active state lives inside `AgentTab`
  (wash + accent underline + lifted accent icon).
- Tab bodies: `<TabsContent value="…" className="space-y-4">` inside
  `PageContent px-6 py-5`; the editor footer (Save/Cancel) stays a separate
  `shrink-0` footer with a `border-t border-border/70` divider below the scroll
  region.
- Creating mode prepends an accent `AgentSection` with the template gallery
  (`accent` → strong frame).

#### Editor page shell and save footer

The editor is a full-height working surface in the Agents center column, not a
dialog and not a narrow reading column:

```tsx
<div className="relative flex h-full min-h-0 flex-col overflow-hidden">
  <AgentAmbientBackdrop />
  <Tabs className="relative z-10 flex min-h-0 flex-1 flex-col">
    <header className="shrink-0">{/* hero + tab strip */}</header>
    <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
      <PageContent className="px-6 py-5">{/* active tab */}</PageContent>
    </div>
    <footer className="relative z-10 shrink-0 border-t border-border/70 bg-background/90 backdrop-blur-sm">
      {/* state messages + actions */}
    </footer>
  </Tabs>
</div>
```

- Keep the ambient backdrop behind the complete page. Header, body and footer
  sit above it (`z-10`); only the tab body scrolls. Switching tabs returns that
  shared scroll region to the top.
- Header spacing is split into two compact bands: hero
  `PageContent px-6 pb-2 pt-4`, then tabs `PageContent px-6 pb-3`. The body
  uses `px-6 py-5`; the footer uses `px-6 py-3`. Preserve the full center-column
  width rather than adding a second max-width wrapper.
- The footer remains visible while the active tab scrolls. It stacks state
  messages above a right-aligned action row (`gap-2`): asynchronous/validation
  errors use the strong danger frame and `role="alert"`; the autonomous-mode
  notice uses the neutral warning frame and `role="status"`; Cancel is ghost
  and Save is the sole primary action. The shared button shows a save glyph or
  spinner and is disabled while saving/submitting.
- Use the actual state treatment, not a generic banner: the autonomous warning
  appears only for the autonomous permission mode, while errors can coexist
  above the footer actions.

#### Tab-specific editor layouts

The seven tabs share the same scrolling surface and `space-y-4` section rhythm;
their content changes density, not the page chrome:

| Tab | Composition |
| --- | --- |
| Overview | In create mode only, the selectable template gallery with the strong accent frame comes first. Below it, avatar and identity sections form `xl:grid-cols-[minmax(0,21rem)_minmax(0,1fr)]`; stack them before `xl`. Identity fields use full-width name/description, with role and department paired at `sm`. |
| Instructions | System-instructions textarea and starters are separate `AgentSection`s. Put character / item counts in each section's trailing `action`; instructions use a resizable, monospace `Textarea` (`min-h-56`, `text-[12.5px]`, `bg-background/50`), while starters use a shorter resizable field and a separated, wrapping preview of up to three starter pills. |
| Skills | Use the `CapabilityList` inherit/allowlist recipe in §7.5. |
| Memory | One root `AgentSurface`; its strong frame and `Brain` tile turn accent only when memory is enabled, otherwise remaining neutral. Keep the switch header separate from the `border-t border-border/60` content and embed `AgentMemoryPanel` with its default `surfaces` appearance (§7.13). |
| Access | Basic capability switches are framed, staggered rows in a two-column `lg` grid. Connected apps use a separate section and a two-column `sm` grid, with a framed logo-or-initials tile and an accessible switch. |
| Settings | Model/provider and fallback selectors use paired `sm` columns; reasoning is separated by a subtle top divider. Workspace and permission selectors are paired, followed by the full-width computer-environment selector and its explanatory note. |
| Advanced | Capability inheritance lists use §7.5; Docker settings remain a regular `AgentSection`; action boundaries use the dedicated form/list pattern below. |

The normal form rhythm is `space-y-1.5` between a label and its shared field,
`gap-3` between paired fields, and `space-y-4` between field groups. At small
widths paired fields collapse to one column. `Input`, `NativeSelect`, `Textarea`,
`Label`, `Switch`, `Button` and `Badge` keep the shared UI primitive's own
visual states; the editor only supplies layout and narrowly scoped textarea
classes. Do not redraw their borders or wrap every field in another frame.

#### Boundary rules in the editor

`AgentBoundaryRules` is an independent `AgentSection`, not another card nested
inside a framed section. Its explanatory hint is a soft neutral frame; the
rule-creation form is a nested `agent-frame` well (`rounded-2xl`, `bg-surface/50`,
`p-3.5`) with tool/matcher paired at `sm` and pattern/decision spanning both
columns. The Add control is a compact shared button. Under a content divider,
rules are compact `bg-surface/60` rows with a left status rail (success for
allow, danger for deny), matching icon tile and semantic `Badge`; long tool and
pattern values truncate rather than stretching the row. Loading uses visible
status copy plus `AgentSkeleton`; empty state uses the boundary icon; errors use
the strong danger treatment and `role="alert"`. Before an agent exists, show
the save-first message in a neutral `AgentSurface` instead of rendering an
inactive rule form.

### 7.4 Sections & forms

```tsx
<AgentSection
  title={t('editor.sections.identity')}
  description={optionalDescription}
  icon={UserRound}
  delay={80}
  action={optionalCounterPill}
>
  <div className="space-y-4">
    <div className="space-y-1.5">
      <Label htmlFor="agent-name">{t('editor.name')}</Label>
      <Input id="agent-name" value={form.name} onChange={…} />
    </div>
    <div className="grid gap-3 sm:grid-cols-2">{/* fields */}</div>
  </div>
</AgentSection>
```

- Field groups use `space-y-1.5`; vertical rhythm inside a section is `space-y-4`
  or `grid gap-3 sm:grid-cols-2`.
- Hint note under a textarea:
  ```tsx
  <p className="flex items-start gap-2 text-[11px] leading-relaxed text-foreground-subtle">
    <Info aria-hidden="true" className="mt-0.5 size-3.5 shrink-0 text-accent" />
    <span>{t('editor.instructionsNote')}</span>
  </p>
  ```
- Framed note block (full-width, soft):
  `agent-frame flex items-start gap-2.5 rounded-xl bg-surface/60 px-3 py-2.5 text-[11px] leading-relaxed text-foreground-subtle`.
- Nested form well (list of fields + submit, e.g. boundary rule form, memory
  composer):
  `agent-frame relative overflow-hidden rounded-2xl bg-surface/50 p-3.5` (optionally
  with a decorative top hairline `via-accent/40`). Use `grid gap-3 sm:grid-cols-2`
  and `sm:col-span-2` for full-width fields; submit buttons `size="sm"` with
  `Plus`/`Loader2` icons and `mr-1.5`.
- Counters/badges in `action`: accent pill for enabled counts
  (`agent-frame rounded-full bg-accent-soft/60 px-2.5 py-1 text-[11px] font-medium tabular-nums text-accent`),
  neutral pill for counts/limits.
- `AgentSurface` with a header switch (Memory tab root, `CapabilityList`):
  ```tsx
  <AgentSurface accent={form.memoryEnabled}>
    <div className="flex items-start gap-3 px-4 py-4 sm:px-5">
      <AgentIconTile icon={Brain} tone={form.memoryEnabled ? 'accent' : 'neutral'} size="lg" />
      <Switch checked={form.memoryEnabled} onCheckedChange={…}
        label={t('editor.memory.label')} description={t('editor.memory.description')}
        align="start" className="min-w-0 flex-1 gap-3" />
    </div>
    <div className="border-t border-border/60 px-4 pb-4 pt-4 sm:px-5">{children}</div>
  </AgentSurface>
  ```

### 7.5 Capability lists (inherit + allowlist)

`CapabilityList` (editor Skills/Advanced) uses one `AgentSurface` per list:

- Header: `AgentIconTile tone={inherit ? 'neutral' : 'accent'}` + `Switch` for
  inheritance (label = list title, description = explanation).
- Content (under `border-t border-border/60`):
  - Inherit on: framed note `agent-frame flex items-center gap-2 rounded-xl bg-surface/60 px-3 py-2 text-[11px] leading-relaxed text-foreground-subtle`
    with accent `Sparkles` and the inherited copy.
  - Loading: muted text + `AgentSkeleton rows={3}`.
  - Empty: `AgentEmptyState` (no icon when plain).
  - Items: `grid gap-1.5 sm:grid-cols-2 2xl:grid-cols-3` of `<label>`
    checkboxes:
    `cn('agent-frame agent-lift flex min-w-0 cursor-pointer items-center gap-2.5 rounded-xl px-2.5 py-2 text-[12px] transition-colors',
    active ? 'bg-accent-soft/50 text-foreground' : 'bg-surface/60 text-foreground-muted hover:bg-surface-hover/70')`.
    Native checkbox `size-3.5 shrink-0 accent-accent`; label truncates; optional
    hint `text-[10px] text-foreground-subtle`.
  - None selected warning: `text-warning` line with `AlertCircle size-3.5`.

Basic capabilities (Access tab) are toggle cards:
`agent-frame agent-lift agent-reveal flex items-start gap-3 rounded-xl p-3` with
`checked ? 'bg-surface/75' : 'bg-surface/45'`, `AgentIconTile
tone={checked ? 'accent' : 'neutral'}`, stagger `min(index * 24, 240)ms`, and the
shared `Switch` (label + description, `align="start"`).

Connected apps grid uses the same card (`agent-frame agent-lift` + checked
surface) with `ComposioAppIcon` (`size-10 rounded-xl` frame, logo or initials
fallback) and a compact `Switch` with `aria-label`.

### 7.6 Segmented filters & pressed pills (non-tab navigation)

When switching filters/periods without Radix tab panels, use a pressed-button
group:

```tsx
<div role="group" aria-label={t('stats.periodAria')}
  className="agent-frame flex w-fit max-w-full flex-wrap items-center gap-1 rounded-xl bg-surface-raised/70 p-1 backdrop-blur-sm">
  {items.map((item) => (
    <button key={item.id} type="button" aria-pressed={active === item.id} onClick={…}
      className={cn(
        'h-8 rounded-lg px-2.5 text-[12px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
        active === item.id
          ? 'agent-frame-strong bg-accent-soft/60 text-accent'
          : 'text-foreground-muted hover:bg-surface-hover/70 hover:text-foreground',
      )}>
      {item.label}
    </button>
  ))}
</div>
```

- Active pill = `.agent-frame-strong` + `bg-accent-soft/60 text-accent`; inactive
  = muted text over transparent with soft hover.
- Used by Stats period selector (7d/30d/90d/all) and Work view filters.
- For tab panels (editor sections, avatar picker) use Radix `Tabs` + `AgentTab`.
  For a compact in-panel tablist without Radix (Memory private/shared), follow
  the same visual grammar on `role="tablist"` buttons with `aria-selected`:

```tsx
<div className="agent-frame flex gap-1 rounded-xl bg-surface/60 p-1" role="tablist">
  <button type="button" role="tab" aria-selected={tab === 'private'} onClick={…}
    className={cn(
      'flex flex-1 items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11.5px] font-medium transition-colors',
      tab === 'private' ? 'agent-frame-strong bg-accent-soft/60 text-accent'
        : 'text-foreground-muted hover:bg-surface-hover/60 hover:text-foreground',
    )}>
    <Lock aria-hidden="true" className="size-3" />
    {t('memory.tabs.private')}
  </button>
  {/* shared, Users icon */}
</div>
```

### 7.7 Cards, selectable cards & list rows

**Standard card / row** (Work rows, boundary rules, memory rows):

```tsx
<article className="agent-frame agent-lift agent-reveal flex items-center gap-3 rounded-xl bg-surface-raised/70 p-3 backdrop-blur-sm transition-colors hover:bg-surface-hover/60">
  {/* either a transparent AgentAvatar or an AgentIconTile */}
  <div className="min-w-0 flex-1">…title / meta…</div>
  <Badge tone={tone}>{label}</Badge>
  {action}
</article>
```

- Leading slot conventions:
  - Agent-owned row: render `<AgentAvatar avatar={agent.avatar} size="sm" />` directly; don't put a surface tile behind it.
  - Generic row: `<span className="agent-frame flex size-9 shrink-0 items-center justify-center rounded-xl bg-accent-soft/60 text-accent">{icon}</span>`.
- Hover only changes background (`hover:bg-surface-hover/60`); `.agent-lift`
  adds the 1px rise. Rows inside a bordered `AgentSurface` list (home recent
  threads) use `hover:bg-surface-hover/70` and stay still (no lift on full-width
  stacked rows).
- **Selectable card** (avatar swatches and pickers still on the agent surfaces):
  ```tsx
  <button type="button" aria-pressed={selected}
    className={cn(
      'agent-frame agent-lift agent-reveal group relative overflow-hidden rounded-xl p-3 text-left transition-colors hover:bg-surface-hover/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
      selected ? 'agent-frame-strong bg-accent-soft/40' : 'bg-surface/60',
    )}>
    <span aria-hidden="true" className={cn(
      'pointer-events-none absolute inset-x-4 top-0 h-px bg-linear-to-r from-transparent via-accent/50 to-transparent transition-opacity',
      selected ? 'opacity-100' : 'opacity-0 group-hover:opacity-100',
    )} />
    …
  </button>
  ```
  - Selected state = strong frame + accent-soft fill + visible top hairline.
- **Clesson catalog cards** (Equipe roster, templates, archived rows) follow
  `docs/DESIGN.md` §5.1 instead of the ambient recipe:
  - Agent and template cards use `.ui-card agent-reveal agent-lift rounded-2xl
    bg-surface` (`hover:bg-surface-hover/80`, `focus-within:bg-surface-hover/60`)
    with no `.agent-frame`, backdrop blur or ambient backdrop.
  - Pinned agents and the selected template use a subtle `bg-accent-soft/30`
    wash, a 0.5px accent left rail and a pin badge/accent title. Do not add a
    persistent `ring-1` to `.ui-card` (the utility replaces the card shadow).
  - Template cards keep the footer hint (`Bot` + "Use template" in accent 11px)
    with an `ArrowUpRight` that nudges on hover (200ms `ease-out-soft`).
  - Team agent cards contain a primary button (avatar + name + role/description/
    capability badges) and footer actions (Talk secondary, Edit ghost, Archive
    icon), plus model/thread/activity meta and usage line.
- Archived rows: `.ui-card agent-reveal agent-lift flex flex-wrap items-center gap-3 rounded-2xl bg-surface p-3`
  with avatar, name/role meta, Restore secondary and Delete ghost (danger hover).
- Team empty roster: `.ui-info-card rounded-2xl bg-surface/80` with a centered
  `AgentIconTile`, xl title, muted description, 3 tonal template preview buttons
  (`rounded-xl bg-surface/90 ring-1 ring-inset ring-border`) and the CTA row
  (create, create with AI, templates, stats, import). Loading/error use
  `.ui-info-card`; loading also renders `.agent-skeleton` tiles inside `.ui-card`
  tiles. The content header uses `.ui-card rounded-2xl bg-surface` with the
  title, subtitle and page actions (Stats/Import ghost, Templates ghost, Create
  with AI secondary, Create agent primary).
- Use `Badge` from `@/components/ui` with the matching semantic tone for
  statuses; don't invent custom badge fills.

### 7.8 Pinned & decision rows with a status rail

Memory items (default surfaces) and boundary rules share the "rail" pattern:

```tsx
<li className={cn(
  'agent-frame agent-reveal relative overflow-hidden rounded-xl bg-surface/60 p-3',
  memory.pinned && 'agent-frame-strong',
)} style={{ animationDelay: `${Math.min(index * 26, 200)}ms` }}>
  <span aria-hidden="true" className={cn(
    'absolute inset-y-2 left-0 w-0.5 rounded-full',
    memory.pinned ? 'bg-accent' : 'bg-transparent',
  )} />
  {/* kind pill + content + pin/delete IconButtons */}
</li>
```

- Rail color: accent (pinned memory), success (approved boundary rule),
  danger (denied boundary rule), accent/70 (shared memory).
- Kind pill: `rounded-full px-2 py-0.5 text-[10px] font-medium` + tone classes
  from the memory kind map (§4.1).
- Content is click-to-edit: button with `whitespace-pre-wrap` text
  `text-[12px] leading-relaxed`, hover `hover:bg-surface-hover/50 hover:text-accent`
  (in-panel variant) or `hover:text-accent` (editor variant); inline editing
  swaps in a `Textarea` + Cancel/Save buttons.
- Action buttons remain shared ghost `IconButton`s with explicit `label`
  (`aria-label`), e.g. pin/unpin and delete.
- On editor cards, the reveal delay should be capped (`min(index * 26, 200)ms`
  for memory, `min(index * 30, 210)ms` for agenda rows, `min(index * 35, 210)ms`
  for starters, `min(index * 24, 240)ms` for capabilities, `min(index * 30, 240)ms`
  for templates).

### 7.9 Dashboards (Overview & Stats)

- **Overview** (`AgentOverviewView`, migrated to Clesson — `docs/DESIGN.md` §15.1):
  - Flat `background` canvas (no ambient backdrop, dot grid or blur); header
    band `.ui-card rounded-2xl bg-surface` with a `size-9` `AgentIconTile`,
    15px title, 11.5px subtitle and a ghost refresh `IconButton` (no
    `agent-frame`).
  - Clock card `.ui-card mt-4 rounded-2xl bg-surface` with `role="timer"` and
    `aria-label`, `AgentIconTile icon={Clock} size="lg"`, 2xl/3xl tabular time
    and muted date.
  - Load error: `.ui-info-card mt-4 ... rounded-2xl bg-surface/80` with
    `role="alert"`, danger `AgentIconTile`, wrap-safe danger message and a
    secondary Retry button.
  - First load: `role="status"` wrapper with a `.ui-info-card bg-surface/80`
    strip (`Spinner size="sm"` + loading label) and an `aria-hidden` grid of
    four `.ui-card bg-surface` metric skeletons using `.agent-skeleton`.
  - Stat grid `grid gap-3 sm:grid-cols-2 xl:grid-cols-4`: four non-interactive
    `.ui-card agent-reveal rounded-2xl bg-surface` tiles (delays 0/40/80/120,
    no `agent-lift`); tokens `accent`, spend/agents `neutral`, attention
    `warning` only when count > 0, else `neutral`.
  - Agenda / recent / activity are `.ui-card overflow-hidden rounded-2xl
    bg-surface` sections with a 13px heading linked via `aria-labelledby`, a
    `border-t border-border/60` body divider and empty states as tonal wells
    (`rounded-xl bg-surface/60`) with a neutral `AgentIconTile` — never a
    nested card/frame. Rows are full-width tonal buttons (`rounded-xl
    bg-surface/60 px-3 py-2.5 hover:bg-surface-hover/70`), `agent-reveal`
    staggered up to 210ms, with no `agent-frame`/`agent-lift`; agenda time
    chips are neutral (`bg-surface-hover/70`).
  - Activity uses a primary `Button` (`Abrir Trabalho`); footer shortcuts sit
    on an unframed `nav` separated by a 1px top divider
    (`border-t border-border/60 pt-4`).
- **Stats** (`AgentStatsView`):
  - Ambient page with visible `header` band (`border-b border-border
    bg-surface/80 backdrop-blur-sm`) containing back button, lg tile, title,
    subtitle with period, refresh icon, and the period pill group.
  - Error page:
    `role="alert" agent-frame-strong flex-col items-center gap-1 rounded-2xl bg-danger-soft px-4 py-8 text-center`
    with danger tile, message, detail, retry button.
  - First-load: `AgentSurface px-4 py-6` with `role="status"` spinner + loading
    copy, followed by `AgentSkeleton rows={3} className="mt-4"`.
  - No usage: `AgentEmptyState icon={Activity} className="rounded-2xl px-4 py-10"`
    with a `13px` foreground title + muted hint.
  - 4 stat tiles (tokens, spend success, turns, top model neutral).
  - Daily chart section: `AgentSection` with `ChartSvg` (GenUI chart contract).
  - Model table section: `AgentSection` with neutral `Cpu` icon, `contentClassName="px-0 pb-0 pt-2 sm:px-0 sm:pb-0"`,
    action count pill; empty offset `AgentEmptyState className="mx-4 my-5 sm:mx-5"`;
    table wrapper `overflow-x-auto`, `table.w-full border-collapse text-left
    text-[12.5px]`, head `bg-surface/50`, header cells with `border-b border-border px-4 py-2.5 sm:px-5`
    and body rows separated by `border-b border-border/60` (1px dividers only).

### 7.9.1 Routines and playbooks (`AgentRoutinesView`, `AgentPlaybooksView`, `AgentRoutineRunsDialog`)

- Flat `background` canvas with a single scroll surface (`min-h-0 flex-1 overflow-y-auto`) and `PageContent px-6 py-5`, matching Overview/Team; no ambient backdrop or `.agent-frame`.
- Header `.ui-card overflow-hidden rounded-2xl bg-surface` in two bands separated by `border-t border-border/60`: the top band has a `size-9` `AgentIconTile` (`CalendarDays`), 15px semibold title, 11.5px muted summary, compact agent filter (`NativeSelect` `h-8 rounded-lg text-[12px]`), `SegmentedControl size="sm"` (Dia/Semana/Mês), reload `IconButton` and primary `Button size="sm"` Nova rotina; the period band has Hoje ghost button, previous/next `IconButton`, month selector dropdown or range label in 15px semibold with `aria-live="polite"`.
- Calendar section (month/week/day) is `.ui-card overflow-hidden rounded-2xl bg-surface`; grid separators use `gap-px bg-border/60`, header cells `bg-surface-hover/45`, cells `bg-background/50` (outside month `bg-surface-hover/30`). Day buttons use a 32px `size-8` target (today `bg-accent text-accent-foreground`), “more” uses `h-8`, and week day-header buttons have `min-h-8`. Day view rows are tonal `rounded-xl bg-surface/60 px-3 py-2.5 hover:bg-surface-hover/70` buttons with badges, time, avatar and meta; paused rows use a neutral Pausada badge instead of `opacity-60`.
- `RoutineChip`: compact `rounded-lg ring-1 ring-inset`; active `bg-accent-soft/70 text-accent ring-accent/15`, paused `bg-surface-hover/65 text-foreground-muted ring-border/60`, with the same `aria-label`/`title` and inset focus ring.
- All routines section is `.ui-card rounded-2xl bg-surface` with `AgentIconTile` (`ListChecks`), 13px heading, count pill and `border-t border-border/60` body; rows are tonal `rounded-xl bg-surface/60` articles (not nested cards), `agent-reveal` up to 240ms and no `agent-lift`. Empty/list-empty and playbooks empty use tonal wells `rounded-xl bg-surface/60`; page load error uses `.ui-info-card bg-surface/80` with danger tile and secondary retry; first load uses `role="status"` with a `.ui-info-card` strip plus `.ui-card` `.agent-skeleton` blocks.
- Playbooks section (`AgentPlaybooksView`) is `.ui-card rounded-2xl bg-surface` with `AgentIconTile` (`Route`), 13px heading, description, secondary Novo playbook button, tonal rows, tonal danger well for errors, status/loading copy, empty well using `playbooks.empty`, secondary Executar and labeled ghost-danger delete `IconButton`. `AgentRoutineRunsDialog` keeps the shared `.ui-card` Dialog and uses `rounded-xl bg-surface/60` wells/rows, tonal danger error well, and no dashed border.
- **No new CSS utilities:** reuse `.ui-card`, `.ui-info-card`, `.agent-reveal`, `.agent-skeleton`; only single-sided `border-t border-border/60` dividers and token `ring-1 ring-inset` hairlines.

### 7.9.2 Task board (`AgentTaskBoardDialog`, `AgentTaskResponseForm`)

- `DialogContent` remains the shared `.ui-card` with a wide viewport-limited width (`max-w-[min(88rem,calc(100vw-2rem))]`); the header uses `border-b border-border/70 pb-4 pr-12`, an inset `AgentIconTile icon={ListChecks}` accent tile, 16px `DialogTitle` and 12px `DialogDescription`; `AgentDialogBody` uses `space-y-3 py-4` and the footer keeps the ghost Close button.
- Toolbar is a tonal strip `rounded-xl bg-surface/60 px-3.5 py-2.5` with the 12px muted summary and a secondary `Button size="sm"` Refresh (`loading`, `aria-label={t('tasks.reloadAria')}`); initial loading is a `role="status"` tonal panel `bg-surface/60` with `Spinner size="sm" text-accent` and `t('tasks.loading')` (no empty columns); errors are a `role="alert"` danger well `rounded-xl bg-danger-soft/70 text-danger ring-1 ring-inset ring-danger/20` with `AlertCircle`, wrap-safe message and secondary Retry. Error with cached tasks keeps the board below; initial error shows only toolbar + alert.
- Board scrolls horizontally (`-mx-1 overflow-x-auto px-1 pb-1`) over `grid auto-cols-[minmax(13rem,1fr)] grid-flow-col gap-3`. Each column is a tonal lane `section` `max-h-[min(30rem,58vh)] min-h-40 rounded-2xl bg-surface/60 p-2.5` (no `.ui-card`), with an 11px uppercase heading, count pill `rounded-full bg-surface-hover/70 ... tabular-nums`, and an inner `min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-contain` list for independent lane scroll. Empty lanes use a `rounded-xl bg-surface/50` well with `tasks.empty`.
- Task cards are independent `.ui-card agent-reveal min-w-0 rounded-2xl bg-surface p-3` articles inside the tonal lane (never `agent-frame`/`agent-lift`), delay capped at 180ms. The open-thread button shows the status `Badge` at top, 13px semibold `line-clamp-2` title (accent on hover), owner avatar `xs` + 11px muted name, and 11px `tabular-nums` turns · cost; timestamp is 10.5px subtle. Actions keep the existing behavior: `waiting_input` renders `AgentTaskResponseForm`; resumable statuses show a full-width secondary Retry/Resume button with `Play`; reassignable statuses show a compact `h-8 rounded-lg text-[11px]` `NativeSelect` plus full-width ghost-danger Cancel; cancellable-only statuses show Cancel; cancellation still opens `AgentConfirmDialog`.
- `AgentTaskResponseForm` is a tonal inset well `mt-2.5 space-y-2 rounded-xl bg-surface/60 p-2.5 ring-1 ring-inset ring-border/60` inside the card with a compact resizable `Textarea` (`min-h-16 text-[12px]`) and a full-width primary `Button size="sm"`; API, accessible names and toast error handling stay unchanged for `AgentTasksDialog` and `AgentChannelRunPanel`.
- No new CSS utilities or loose colors: reuse `.ui-card`, `.agent-reveal`, token `ring-1 ring-inset`, `bg-surface/60` and `bg-danger-soft/70`.

### 7.9.3 Activity and subagents dialogs (`AgentActivityDialog`, `AgentSubagentsDialog`)

- Both dialogs keep the shared `.ui-card` `DialogContent` and adopt the Clesson header: `DialogHeader className="border-b border-border/70 pb-4 pr-12"` with an inset `AgentIconTile` (`Activity` accent for activity, `Bot` accent plus optional count badge inside the `DialogTitle` for subagents), 16px title and 12px `DialogDescription`; body uses `AgentDialogBody` with `py-4` and the footer keeps ghost/secondary actions.
- **Activity**: sections use local `ActivitySection` with an 11px uppercase `tracking-wider` heading and neutral count pill (`rounded-full bg-surface-hover/70 ... tabular-nums`). Running/background rows are tonal `rounded-xl bg-surface/60 px-3 py-2.5 ring-1 ring-inset ring-border/50` with avatar or neutral `AgentIconTile`, 13px title, 11px muted meta with accent `Timer` icon and a compact ghost Stop button with danger hover. Approval rows use `rounded-xl bg-warning-soft/55 ring-1 ring-inset ring-warning/20` with `AlertTriangle` and warning `Badge`; question and task rows use tonal `bg-surface/60 ring-border/50` wells with accent icons and badges; disabled task rows avoid opacity. Task errors use a `role="alert"` danger well `rounded-xl bg-danger-soft/70 text-danger ring-1 ring-inset ring-danger/20`. Empty state is a neutral tonal well with `AgentIconTile icon={Activity} tone="neutral"` and muted text. Footer keeps danger Stop all and ghost Close.
- **Subagents**: trigger is the existing ghost `Button`/`IconButton`; card list uses `space-y-2.5` and `SubagentCardView` becomes an independent `.ui-card agent-reveal group rounded-2xl bg-surface p-3` button (`enabled:hover:bg-surface-hover/80`, no `agent-frame`/`agent-lift`, reveal up to 180ms), with status-toned `AgentIconTile` (`accent` starting/running, `success` done, `danger` error, `warning` cancelled), 13px semibold title turning accent on hover, neutral type and semantic status `Badge`s with the existing spinner, metrics row `tabular-nums`, tonal danger error line (`bg-danger-soft/70 ring-danger/20`) and accent chevron. Loading (`role="status"`) and empty states are tonal `bg-surface/60` wells (no dashed border); error (`role="alert"`) uses a danger well with `TriangleAlert`, wrap-safe muted error text and secondary Retry; the transcript view sits in a tonal `rounded-2xl bg-surface/60 ring-1 ring-inset ring-border/60` well with the existing Back button.

### 7.10 Callouts, alerts & Settings blocks

| Purpose | Pattern |
| --- | --- |
| Inline hint (neutral) | `agent-frame flex items-start gap-2.5 rounded-xl bg-surface/60 px-3 py-2.5 text-[11px] leading-relaxed text-foreground-subtle` + accent `Info` `size-3.5 mt-0.5 shrink-0` |
| Danger alert | `agent-frame-strong flex items-start gap-2 rounded-xl bg-danger-soft px-3 py-2 text-[12px] text-danger` + `AlertCircle`/`AlertTriangle` `size-3.5 mt-0.5 shrink-0`, `role="alert"` when async/live |
| Warning block | `agent-frame flex gap-2.5 rounded-xl bg-warning-soft p-3` + `AlertTriangle` `size-4 mt-0.5 shrink-0 text-warning` + `text-[11px] leading-relaxed text-warning` |
| Disabled footnote (memory off) | `agent-frame rounded-xl bg-surface-hover/70 px-3 py-2 text-[11px] text-foreground-muted` |
| Paused/neutral status | shared `Badge tone="neutral"`; warning/attention = `Badge tone="warning"` |

`Settings → Agents` reuses the visual grammar without touching the shared
settings primitives:

```tsx
{/* Intro */}
<div className="agent-frame agent-reveal relative flex items-start gap-3 overflow-hidden rounded-2xl bg-surface-raised/70 px-4 py-3.5 backdrop-blur-sm">
  <span aria-hidden="true" className="pointer-events-none absolute inset-x-6 top-0 h-px bg-linear-to-r from-transparent via-accent/45 to-transparent" />
  <AgentIconTile icon={Bot} />
  <p className="min-w-0 flex-1 pt-1 text-[12px] leading-relaxed text-foreground-muted">{t('agents.intro')}</p>
</div>

{/* Warning inside SettingsBlock */}
<div className="agent-frame flex gap-2.5 rounded-xl bg-warning-soft p-3">
  <AlertTriangle aria-hidden className="mt-0.5 size-4 shrink-0 text-warning" />
  <p className="text-[11px] leading-relaxed text-warning">{t('agents.computer.warning')}</p>
</div>
```

Keep `SettingsGroupLabel`, `SettingsSection`, `SettingsBlock` and `SettingRow`
as they are; only the intro and warning wrappers adopt `agent-frame`.

### 7.11 Loading, empty & error matrix

| Situation | Pattern | Semantics |
| --- | --- | --- |
| Block is loading inside a section | `<p className="text-[11px]/[12px] text-foreground-muted">{t('…loading')}</p>` + `<AgentSkeleton rows={2–3} />` | Skeleton `aria-hidden`; text is the live readable cue |
| Page first load | `AgentSurface` centered `Spinner size="sm"` + label (+ `AgentSkeleton` when useful) | `role="status"` on the wrapper; `Spinner` has `label` |
| Empty list | `<AgentEmptyState icon={…}>{copy}</AgentEmptyState>` | Reads as plain text; icon decorative |
| Empty search/filter result | `AgentEmptyState icon={Search}` with the distinct "no matches" copy | Same |
| Async/action error | danger alert frame (see §7.10) with optional Retry button (`variant="ghost"`, `px-0` inside inline alert) | `role="alert"` when it announces live failure |
| Page load error | inline `.ui-info-card bg-surface/80` alert with danger `AgentIconTile` + secondary retry (`Overview`) or centered strong-framed danger panel + retry button (`Stats`) | `role="alert"` |
| Disabled/off state | neutral icon tile + explanatory footnote | No color-only meaning |

Never show a spinner without text/label; never leave a section blank while
loading; never reuse the generic empty icon when a domain icon exists.

### 7.12 Avatar picker

- Container: `space-y-4`.
- Preview surface:
  `agent-frame relative overflow-hidden rounded-2xl bg-surface/40 px-3 pb-3 pt-9`
  with an inner decorative layer:
  `<div aria-hidden="true" className="pointer-events-none absolute inset-0"><div className="agent-ambient absolute inset-0 opacity-80" /><div className="agent-grid absolute inset-0" /></div>`.
  Reserve the top-right area for the Reset ghost button (`absolute right-2 top-2
  z-10 h-7 rounded-lg px-2 text-[11px]`).
- Preview center: `.agent-halo` blur behind `<AgentAvatar size="xl" />` directly,
  without a tile or fill behind the avatar. The larger preview panel remains a
  separate picker surface.
- Upload: full-width secondary `Button` with `ImagePlus`, loading state, plus an
  `11px` subtle hint.
- Mascot tabs: `Tabs defaultValue="body" className="space-y-4"` with
  `TabsList className="agent-frame flex w-full gap-1 rounded-xl bg-surface/60 p-1"` +
  three `AgentTab className="flex-1"` (body/color/face), each body wrapped with
  the shared `TabsContent`.
- Swatch grids: `grid grid-cols-5 gap-2` for bodies/faces, `grid grid-cols-6 gap-2`
  for colors. Every swatch button uses:
  ```ts
  cn(
    'agent-frame agent-lift flex aspect-square items-center justify-center rounded-xl p-1.5 transition-colors',
    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
    selected ? 'agent-frame-strong bg-accent-soft/60' : 'bg-surface/60 hover:bg-surface-hover/70',
  )
  ```
  plus `aria-label`, `aria-pressed`, and `role="group"` + `aria-label` on the
  grid. Color swatches render an inner `<span className="size-full rounded-lg" style={{ background: spec.hex }} />`.
- Custom color: framed swatch label (`agent-frame relative flex size-9 … rounded-lg p-1`,
  `focus-within:ring-2 focus-within:ring-accent/40`, selected strong frame +
  accent-soft) with a hidden native `<input type="color">` overlay and a
  `Pipette` badge; beside it the hex `Input` (`font-mono uppercase`, `invalid`
  state + error text `text-[11px] text-danger`).
- Image/emoji avatars instead show a framed shape section:
  `agent-frame space-y-2 rounded-xl bg-surface/50 p-3` + `SegmentedControl`.
- Section labels inside the picker: `text-[11px] font-semibold uppercase
  tracking-wider text-foreground-subtle`.

### 7.13 Memory panel (default `surfaces` appearance)

- Root: `@container space-y-3` (plus forwarded `className`).
- Tablist as in §7.6 with `Lock`/`Users` icons (`size-3`, `aria-hidden`).
- Shared tab: description note (`agent-frame rounded-xl bg-surface/50 px-3 py-2
  text-[12px] leading-relaxed text-foreground-muted`), then either
  `AgentEmptyState icon={Users}` or shared rows
  (`agent-frame agent-reveal relative flex items-start gap-2.5 overflow-hidden
  rounded-xl bg-surface/60 p-2.5`) with the accent/70 rail, `sm` users icon tile,
  content, meta (`kind · agent name`, `10px` subtle), and delete `IconButton`.
- Private tab:
  - Status line: status dot (`size-1.5`; `bg-success` when enabled, else
    `bg-foreground-subtle`) + 12px muted description; Clear ghost button with
    `text-danger` when memories exist.
  - Composer: `agent-frame relative overflow-hidden rounded-2xl bg-surface/50 p-3`
    with top hairline `via-accent/40`; `Textarea` (`min-h-16 resize-y
    bg-background/50 text-[12px]`) with `aria-label` and `Ctrl/Cmd+Enter` submit;
    footer row (`mt-2`, stacks below `@min-[24rem]`) with kind `NativeSelect`
    (`h-8 w-full text-[12px] @min-[24rem]:w-36`) and Add `Button size="sm"`
    (`Plus`/`Loader2`).
  - Search/filter row: icon-prefixed `Search` input (`pl-8`, `h-8`, `text-[12px]`)
    + kind `NativeSelect` (`h-8 @min-[24rem]:w-28`).
  - States: loading text + `AgentSkeleton rows={3}`; error alert
    (`agent-frame-strong … bg-danger-soft … text-danger`) with inline Retry;
    empty `AgentEmptyState icon={Brain}`; filtered-empty
    `AgentEmptyState icon={Search}`; list with reveal delays `min(index * 26, 200)ms`.
  - Memory rows as in §7.8; kind pills via the kind-tone map.
  - Disabled footnote at the bottom.
- All dialogs (clear memory confirmation) stay the shared `AgentConfirmDialog`.
- `appearance="classic"` bypasses every `agent-frame`/`Agent*` wrapper (see
  §2.3).

## 8. Motion system

| Motion | Duration / easing | Where |
| --- | --- | --- |
| Entry reveal | 260ms `--ease-out-soft` (`backwards`), from `opacity 0, translateY(10px) scale(.992)` to rest | `.agent-reveal` on `AgentSurface`, `AgentSection`, `AgentStatTile`, cards/rows/templates (`Agent*` apply it automatically) |
| Hover lift + frame/shadow/color transition | 180ms `--ease-out-soft` (colors 180ms ease) | `.agent-lift` on cards, rows, swatches, templates |
| Tab wash / icon / indicator | 200ms ease-out-soft | `AgentTab` (three coordinated layers) |
| Hover color transitions | 120–200ms (Tailwind `transition-colors` or explicit) | Buttons, rows, template arrow (`duration-200 ease-out-soft`) |
| Avatar halo pulse | 4.8s ease-in-out infinite (`opacity .45→.8`, `scale 1→1.06`) | `.agent-halo` |
| Ambient blobs | 20s / 24s ease-in-out alternate drift (~±20px, scale 0.97–1.07), blob-b offset −9s | `.agent-blob-a/b` |
| Skeleton shimmer | 1.6s linear infinite, 200% gradient sweep | `.agent-skeleton` |
| Decorative dividers/rail/hairline | static (no animation) | Top hairlines, frame rails |

Stagger rules:

- Pass `delay` in **milliseconds** to `AgentSurface`/`AgentSection`/`AgentStatTile`
  (maps to `style.animationDelay`).
- Grid staggering: 0 / 40 / 80 / 120ms for 4 tiles; 40–80ms between sections.
- List staggering: index × 24–35ms, capped at 200–240ms so long lists never
  cascade forever.
- Never delay user feedback (hover, focus, active press, loading spinner) and
  never stagger inside scroll-virtualized or huge lists.

Reduced motion (two layers, both required):

1. OS / CSS: `@media (prefers-reduced-motion: reduce)` disables
   `.agent-blob`, `.agent-halo`, `.agent-reveal`, `.agent-skeleton` animations
   and `.agent-lift:hover` transform; layout stays identical.
2. App setting: `Settings → General → Reduce motion` adds `html.reduce-motion`
   (`src/App.tsx`), and `globals.css` clamps every animation/transition duration
   to `0.01ms` and disables smooth scrolling. `AgentAvatar` and the composer read
   `useReduceMotion()` for JS-driven behavior. Agent surfaces need no extra JS:
   they are disabled by the global rule and remain fully legible.

> When adding a new `.agent-*` animation, add it to the reduced-motion block at
> the end of the agent utilities section and verify no end state depends on the
> animation completing.

## 9. Accessibility

- **Decorative layers are hidden.** `AgentAmbientBackdrop` root, blob/grid/
  ambient divs, icon tiles, top hairlines, reveal rails, top gradient highlight,
  tab wash/icon/indicator, `AgentEmptyState` icon circle, and `AgentSkeleton`
  are all `aria-hidden="true"` (or inherit it from a hidden root) and
  `pointer-events-none` where overlaid. Tests assert this for backdrop, tile,
  skeleton and tab icon.
- **Names come from labels, not icons.** `AgentTab` keeps its icon decorative so
  the tab's accessible name equals the locale label. Icon buttons use
  `IconButton label={…}`; switches pass `label`/`description`; avatar swatches
  pass descriptive `aria-label` + `aria-pressed`; grouped swatches are
  `role="group"` with `aria-label`.
- **Focus is always visible.** Interactive framed controls explicitly include
  `focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40`
  (cards, rows, filter pills, swatches, home avatar button). Radix tabs and
  shared primitives keep their own visible focus styles, and the global
  `:focus-visible` outline uses `--accent`. Custom-color swatch uses
  `focus-within:ring-2 focus-within:ring-accent/40` because the real control is
  an invisible `<input type="color">`.
- **Semantics & landmarks.**
  - One `h1` per page (title), `AgentSection` renders `h2` (connect with
    `<section aria-labelledby>` via `titleId`), list/section subheads use `h3`
    or labeled `<section aria-label>`.
  - `AgentStatTile` is an `<article>`; rows are `<article>` or `<li>` inside a
    `<ul>`; selectable things are real `<button>` elements (`aria-pressed`
    when toggle-like, Radix tab semantics when panels switch).
  - Loading regions use `role="status"`, error regions `role="alert"`, the
    Overview clock uses `role="timer"` with `aria-label`.
- **Contrast.** Tone pairs are tokenized soft-background + strong-text
  combinations designed for AA; never reduce text contrast with `opacity` or
  lay text directly over the ambient blobs (content always sits on a surface or
  the page background above the decorative layer). Meta text stays at
  `foreground-muted`/`foreground-subtle` only for non-essential secondary info,
  matching `docs/DESIGN.md` §12.
- **Keyboard.** Native buttons/inputs, Radix tabs (arrow keys within the tab
  list, Home/End, automatic activation), native checkboxes and switches;
  dialogs (clear memory, confirm delete) use shared Radix dialogs (focus trap,
  Escape, labelled title). No hover-only action is required to complete a task:
  hover reveals affordances that are also reachable via focus/tab order.
- **Target size.** Keep controls at ≥32px: `h-8` filter pills/inputs, `size-9`
  tile controls, `h-9` tabs, `size-6` icon tiles are decorations only (never the
  click target by themselves; the wrapping row/card/button is). Swatches fill
  their `aspect-square` cell.
- **Reduced motion.** See §8; no motion is required to perceive state (selected
  cards keep frame/fill; tabs keep wash + indicator static end state; halo/blobs
  are decorative only).
- **Dynamic content & i18n.** All copies, counters, aria-labels, placeholders
  and toast messages come from i18n keys (new keys added in `en`, `pt-BR`, `es`
  under `src/locales/*/agents.json`, including `boundaries.title`,
  `editor.sections.*`, confirmation/status strings). Pluralized counts use the
  existing i18n plural forms; don't concatenate translated sentence fragments
  where a parameterized string exists.

## 10. Do & don't

### Do

- Compose from `AgentSurfaces.tsx` (`AgentSurface`, `AgentSection`,
  `AgentStatTile`, `AgentTab`, `AgentIconTile`, `AgentEmptyState`,
  `AgentSkeleton`, `AgentAmbientBackdrop`) and the `.agent-*` utilities before
  writing new class strings.
- Frame cards/sections with `agent-frame` (and `agent-frame-strong` only for
  selected/pinned/active/enabled/alert states).
- Use `bg-surface-raised/70–85` + `backdrop-blur-sm` for floating cards and
  `bg-surface/50–60` for nested wells/rows on top of the page ambient.
- Keep accent for primary/active/identity, status tones for status only, and
  neutral for off/inherited/generic.
- Keep 1px `border-t`/`border-b` content dividers, including `border-border/60`
  subtle ones, inside sections and lists.
- Stagger with `delay` props or capped `animationDelay`, and include
  `agent-reveal` on surfaces/lists; include `agent-lift` only when the element
  is interactive.
- Keep the right sidebar (`AgentPanel*`, Data tab sections) on the classic
  chrome and pass `appearance="classic"` to `AgentMemoryPanel` there.
- Add i18n keys to all three locales and update tests when extending the
  component API.
- Keep `titleId` wiring for labeled sections and `aria-label`/`role` on custom
  tab lists, groups and live regions.
- Run `pnpm typecheck` and `pnpm test` (at minimum the agent/design suites) after
  changes.

### Don't

- **No closed frames**: never add `border`, `border-2`, four-sided ring
  outlines, or static `outline` to build a card frame. Use `.agent-frame` /
  `.agent-frame-strong`; the guard `src/lib/__tests__/design-borders.test.ts`
  fails on new closed `border` utilities. (Transient focus rings and resets are
  allowed.)
- **No loose hex/colors**: no `#…`, `rgb()`, `hsl()` inside agent components;
  use tokens and `color-mix` in CSS. Data-driven swatches/logo URLs are the
  only exception.
- **No ambient/framed chrome in the right sidebar**: do not use `agent-*`
  utilities, ambient backdrop or editorial reveal in `AgentPanel*` tabs; all four
  tabs (`AgentPanelScreen`, `AgentPanelRoutines`, `AgentPanelBrowser`,
  `AgentPanelData`) use only the compact Clesson panel primitives (`.ui-card`,
  `RightPanelHeading`/`RightPanelIconTile`, tonal wells, `RightPanelEmptyState`),
  and the Data tab keeps the `AgentMemoryPanel appearance="classic"` call. The
  Agents plugin hosts follow the same compact language (`inset` sidebar tabs,
  `.ui-card` dock `panel` appearance, Clesson `PluginPageHeader`, tokenized slot
  action chips).
- **No left-edge selection bar/rail on compact option cards**: option cards or
  rows in panels and forms (e.g., Screen's "Works in" environment options) never
  draw a vertical accent bar pinned to the left edge. Selected state uses the
  `accent-soft` wash, inset accent hairline/ring and a check/radio indicator; the
  sidebar active navigation rail is structural chrome and stays scoped there.
- **No nested framed cards without hierarchy**; don't stack `AgentSurface`
  inside `AgentSurface` just for padding — use a `bg-surface/50–60` well.
- **No gradient fills or decorative gradients on regular buttons/text**. The
  only allowed gradients are the low-opacity ambient/backdrop washes, the active
  tab wash, top hairline highlights and skeleton shimmer.
- **No opacity as a color substitute** for text; use `foreground-*`/status
  tokens.
- **No long interaction animations**: keep interactive transitions ≤300ms;
  the only long loops are decorative blobs/halo/skeleton and they must stop
  under reduced motion.
- **Don't change `.agent-reveal` from `backwards` to `both`/`forwards`** — it
  breaks `.agent-lift:hover` after the reveal.
- **No infinite/unbounded stagger delays**; cap list delays and never delay
  focus/hover feedback.
- **No `AgentTab` outside Radix `Tabs`**, and don't put text/icons inside the
  decorative tab layers. For filters use pressed buttons (`aria-pressed`) or
  for simple panels custom `role="tablist"` buttons per §7.6.
- **No skeleton/empty/loading without copy or semantics**; don't announce
  skeletons to screen readers.
- **No hardcoded UI strings** in components — all copy through `t('…')` and the
  `agents` namespace (plus `common` for shared actions).
- **Don't edit shared primitives** (`ui/*`, `Settings*`) to achieve an agent
  look; wrap and compose instead.

## 11. Implementation map

| File | Role |
| --- | --- |
| `src/components/agents/AgentSurfaces.tsx` | Source of truth for `AgentTone`, `AgentAmbientBackdrop`, `AgentIconTile`, `AgentSurface`, `AgentSection`, `AgentTab`, `AgentEmptyState`, `AgentSkeleton`, `AgentStatTile`. |
| `src/styles/globals.css` | `.agent-frame`, `.agent-frame-strong`, `.agent-ambient`, `.agent-grid`, `.agent-blob*`, `.agent-reveal`, `.agent-halo`, `.agent-lift`, `.agent-skeleton`; keyframes `agent-ambient-drift`, `agent-reveal`, `agent-pulse-halo`; reduced-motion rules. |
| `src/components/agents/AgentEditorPage.tsx` | Editor hero, ambient backdrop, `AgentSection`s, 7-tab `AgentTab` strip, capability lists, memory/access/settings/advanced tabs. |
| `src/components/agents/AgentHome.tsx` | Flat dot-grid agent welcome (unframed 64px avatar hero, status pills, primary CTA, `ui-card` starters) and recent threads `AgentSurface`. |
| `src/components/agents/AgentOverviewView.tsx` | Clesson Overview dashboard: flat canvas, `.ui-card` header/clock/stat/section cards, `.ui-info-card` loading/error panels, tonal empty-state wells and page-local components (`OverviewHeader`, `OverviewClockCard`, `OverviewStatCard`, `OverviewSection`, `OverviewEmptyState`, `OverviewLoadingState`, `OverviewRowButton`). |
| `src/components/agents/AgentRoutinesView.tsx` | Clesson Routines page: flat canvas, `.ui-card` header/calendar/list section, tonal `RoutineChip`/`RoutineRow`, `RoutinesHeader`/`RoutinesSection`/`RoutinesEmptyState`/`RoutinesLoadingState`. |
| `src/components/agents/AgentPlaybooksView.tsx` | Clesson Playbooks section hosted in Routines: `.ui-card` header/rows, tonal empty/error wells, labeled delete action. |
| `src/components/agents/AgentRoutineRunsDialog.tsx` | Shared `.ui-card` Dialog with tonal run rows/wells and danger error well. |
| `src/components/agents/AgentTaskBoardDialog.tsx` | Clesson Task Board Dialog: inset header tile, tonal toolbar, horizontal lane wells, `.ui-card` task cards, loading/error wells and local `TaskBoardColumn`/`TaskBoardCard`. |
| `src/components/agents/AgentTaskResponseForm.tsx` | Clesson tonal response well inside task cards (`bg-surface/60` + inset ring) with primary full-width send action, shared by the board and task dialogs. |
| `src/components/agents/AgentActivityDialog.tsx` | Clesson Activity Dialog: inset header tile, `ActivitySection` headings with count pills, tonal running/attention/task rows, danger/warning wells and neutral empty state. |
| `src/components/agents/AgentSubagentsDialog.tsx` | Clesson Subagents Dialog: inset tile header + count, `.ui-card` subagent cards with status-toned icon tiles, tonal loading/empty/error wells and transcript well. |
| `src/components/agents/AgentStatsView.tsx` | Stats dashboard: header band, period pills, tiles, chart/table sections. |
| `src/components/agents/AgentWorkView.tsx` | Work dashboard: ambient shell, filter pills, `Row` components, sections. |
| `src/components/agents/TeamView.tsx` | Clesson roster: flat canvas, `.ui-card` header/agent/archived cards, `.ui-info-card` loading/error/empty states, accent wash + rail for pinned agents. |
| `src/components/agents/AgentMemoryPanel.tsx` | Default `surfaces` implementation + classic branch (`appearance="classic"`). |
| `src/components/agents/AgentAvatarPicker.tsx` | Preview surface with ambient/grid, `AgentTab` tabs, swatch tiles. |
| `src/components/agents/AgentAvatar.tsx` | Shared transparent avatar mark; shape clips images/legacy emoji without applying a background fill. |
| `src/components/agents/AgentTemplateGallery.tsx` | Clesson selectable template cards: `.ui-card rounded-2xl bg-surface`, accent wash + left rail when selected. |
| `src/components/agents/AgentTemplatesDialog.tsx`, `AgentBuilderDialog.tsx` | Clesson dialogs: shared `.ui-card` Dialog, inset header tile + divider, `.ui-info-card` hint and primary loading CTA. |
| `src/components/agents/AgentBoundaryRules.tsx` | Boundaries section, form well, decision rows with rails. |
| `src/components/settings/AgentsTab.tsx` | Settings → Agents intro card and warning frame only; shared settings primitives unchanged. |
| `src/components/agents/AgentPanelData.tsx` | Right sidebar Data tab — six `.ui-card` Clesson sections (identity, usage, conversation, tasks, audit, memory) with tonal tiles/rows and `AgentMemoryPanel appearance="classic"`. |
| `src/components/agents/AgentPanel.tsx`, `AgentPanelScreen.tsx`, `AgentPanelRoutines.tsx`, `AgentPanelBrowser.tsx` | Shared right-sidebar chrome; all four tabs use compact Clesson cards (Screen console/workspace/activity, Routines summary/logs/list, Browser header/preview/states). |
| `src/components/plugins/ui/PluginDockTabHost.tsx`, `PluginDockPanel.tsx`, `PluginPageHost.tsx`, `PluginSidebarTabHost.tsx`, `PluginHosts.tsx`, `Slot.tsx` | Agents plugin hosts: `panel` `.ui-card` dock body, Clesson `PluginPageHeader`/`Badge`, agent layout center page card, `inset` sidebar plugin tabs and tokenized slot action chips. |
| `src/components/agents/AgentSurfaces.test.tsx` | Unit tests for all exports (aria-hidden, frame classes, delay, section heading/divider/action, tab name/selected/icon hidden, empty/skeleton/stat tile). |
| `src/components/agents/AgentMemoryPanel.test.tsx` | Behavior tests + classic-chrome assertion (`rounded-lg`, no `agent-frame`). |
| `src/lib/__tests__/design-borders.test.ts` | Global guard rejecting closed `border` frames; `.agent-frame` is the sanctioned workaround. |
| `src/locales/{en,pt-BR,es}/agents.json` | New keys for labels/descriptions used by redesigned screens; keep all three in sync. |
| `docs/DESIGN.md` §15.1 | Product-wide summary of the Agent surfaces and the right-panel classic exception. |
| `docs/AGENTS.md` | Agents layout contract; test list includes `AgentSurfaces.test.tsx` and `AgentMemoryPanel.test.tsx`. |

## 12. Verification & maintenance checklist

Commands:

```bash
pnpm typecheck
pnpm test -- src/components/agents/AgentSurfaces.test.tsx \
  src/components/agents/AgentMemoryPanel.test.tsx \
  src/components/agents/AgentPanel.test.tsx \
  src/lib/__tests__/design-borders.test.ts
pnpm test   # full renderer suite before delivery
```

When adding or changing an agent surface:

- [ ] Use existing `AgentSurfaces` components/utilities; extend the library
      rather than duplicating class strings.
- [ ] No closed `border`/ring frame; hairline via `agent-frame`; only
      `border-t`/`border-b` dividers.
- [ ] No loose hex/rgb/hsl; tones via `AgentTone`; text via `foreground-*`.
- [ ] Decorative elements (`aria-hidden`, `pointer-events-none`), correct
      headings/labels, visible focus ring, ≥32px controls.
- [ ] Empty, loading, error and disabled states covered (see §7.11).
- [ ] New strings added to `en`, `pt-BR`, `es` `agents.json`; no hardcoded copy.
- [ ] Motion capped/staggered and covered by reduced motion; no content hidden
      when animations are disabled.
- [ ] Right sidebar untouched (`AgentPanel*` original chrome; Data tab memory
      remains `appearance="classic"`).
- [ ] Tests updated (renderer/unit and, if the guard is affected, the border
      suite); `pnpm typecheck` and `pnpm test` green.
- [ ] If the shared contract changes (new component/utility/tone/exception),
      update `docs/DESIGN.md` §15.1 and this document together.
