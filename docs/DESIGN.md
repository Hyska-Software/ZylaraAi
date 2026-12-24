# Zylara — Design & UI/UX

## 1. Direction

Zylara is a calm, precise desktop assistant with an **ambient violet identity**, the restrained glow and crisp component states of the Clesson UI reference, and Zylara's own visual grammar. The reference is a source of patterns, not a stylesheet to copy: its purple role maps to the active theme's `accent`, its green role to `success`, and its neutral layers to the Zylara surface tokens. Never paste its raw CSS colors, exact gradient definitions, or mascot into the product.

Principles:
- **Content first, flat surfaces**: use tonal surface depth only; never add background glow, ambient washes or decorative radial light behind pages, catalogs, tabs or cards. Keep conversation and work surfaces quiet, avoid decorative frames, and preserve the 768px reading measure.
- **Theme-aware by default**: every visual effect must work in Light, Dark, System, and installed themes through semantic tokens. The Clesson sample is dark-first, but Zylara does not force a dark palette.
- **Hierarchy through tone and state**: use surface contrast for grouping, accent for active/primary states, and success/warning/danger only for their semantic feedback.
- **Discreet motion**: most transitions are 150–260ms ease-out; compact hover feedback may be 120ms. Use subtle lift or fade only where useful, never exaggerated bounce. Respect both `prefers-reduced-motion` and the in-app `reduceMotion` preference.
- **Comfortable density**: 1.7 text line height, 12–20px breathing blocks, compact controls and a maximum reading width of 768px.
- **Immediate, accessible feedback**: every action has hover, pressed, focus, loading, streaming, disabled and error states as applicable; keyboard navigation, ARIA and AA contrast are mandatory.

## 2. Identity

| Token | Value |
| --- | --- |
| Name | Zylara |
| Symbol | stylized rodent mascot in violet `#5E34FB`, with rounded ears, dark eye, lilac snout `#EADFFC` with a Y-shaped nose and a lilac paw on the belly |
| Icon | Windows/Linux: the symbol cut out on a **transparent background**, with ~7% breathing room on the sides; macOS, favicon and installer: the same symbol on a light-graphite tile `#EBEBEB` (rounded corners, transparent edges) |
| Files | `assets/Zylara_Logo.svg` (original); vectors used by the app in `public/brand/zylara-tile.svg` and `public/brand/zylara-mark.svg`; `assets/app-icon.svg` (transparent square master) generates `app-icon.png` (1024×1024) and `src-tauri/icons` with `pnpm brand`, which also regenerates the typed layers of the symbol in `src/components/chat/brandMarkArt.ts` |
| Usage | tile → favicon, installer UI and macOS icon; mark without background → titlebar, assistant avatar, welcome, splash, About and Windows/Linux icons |
| Theme | in the built-in **Zylara** theme (light and dark) the symbol keeps the official colors; in any other theme it takes the primary color (`accent` on the body, `background` in the snout/ears/paw cutouts and `foreground` on the eye). The tile, the favicon and the OS icons are never recolored |
| Voice | Brazilian Portuguese, direct, without excess exclamation marks; technical terms in English when established |

The Clesson sample's separate pixel-art character is **not** the Zylara logo. Agent avatars may use Zylara's existing pixel-art avatar system (`AgentAvatar`/`agentAvatar.ts`), but remain distinct from the official `BrandMark`, transparent by default, and governed by `docs/AGENTS.md` and `docs/new_design.md`.

## 3. Palette (tokens in `src/styles/globals.css`)

| Token | Light | Dark |
| --- | --- | --- |
| `background` | `#ffffff` | `#17171a` |
| `surface` | `#f7f7f8` | `#101012` |
| `surface-raised` | `#ffffff` | `#1e1e22` |
| `surface-hover` | `#f0f0f2` | `#242429` |
| `surface-active` | `#e9e9ed` | `#2b2b31` |
| `foreground` | `#0e0e11` | `#ececf1` |
| `foreground-muted` | `#5f6066` | `#a1a1ab` |
| `foreground-subtle` | `#8b8c93` | `#6f6f7a` |
| `border` / `border-strong` | `#e8e8ec` / `#d9d9e0` | `#28282e` / `#3a3a43` |
| `accent` / `accent-hover` | `#6b4eff` / `#5a3df0` | `#8b7bff` / `#9b8dff` |
| `accent-foreground` / `accent-soft` | `#ffffff` / `#f1edff` | `#121016` / `#221d3a` |
| `success` / `success-soft` | `#16a34a` / `#eafaf0` | `#4ade80` / `#10231a` |
| `warning` / `warning-soft` | `#b45309` / `#fff7e6` | `#fbbf24` / `#2a2110` |
| `danger` / `danger-soft` | `#dc2626` / `#fef2f2` | `#f87171` / `#2b1313` |
| `user-bubble` / `code-bg` | `#f2f2f4` / `#f7f7f8` | `#242429` / `#1c1c20` |

These are the built-in Zylara values, not a palette to duplicate in components. `data/theme-tokens.json` and `docs/THEMES.md` define the complete token contract, including optional context and terminal colors, radii, and `ui-font`. Installed themes may override them. Map the reference's violet to `accent`/`accent-soft`, green to `success`/`success-soft`, and status yellow/red to `warning`/`danger` pairs; don't add Clesson-specific tokens or hard-code `#8b5cf6`, `#34d399`, or `rgba()` values.

Rules: use semantic utilities such as `bg-background`, `text-foreground-muted`, `divide-border`, `bg-accent-soft` and `text-success`; do not use loose hex values in components. **Closed CSS `border` utilities stay forbidden** (`design-borders.test.ts` enforces it): hierarchy comes from tonal surfaces plus tokenized inset hairlines (`ring-1 ring-inset`, `.ui-card`/`.agent-frame` box-shadows built from `--border`/`--accent`), replacing the reference's four-sided strokes. `border`/`border-strong` remain for 1px dividers (`border-t|b|l|r|x|y`, `divide-*`, `hr`, `Separator`), scrollbars, slider tracks and calendar grids. Transient `:focus-visible` rings, the composer's animated track and existing Markdown frames are also allowed; GenUI follows the same borderless rule through its `.genui-*` inset hairlines. All Clesson-derived helpers (`--ui-*`, `.ui-card`, `.ui-info-card`, `.ui-composer-card`, `.ui-btn-primary`, `.ui-btn-capsule`, `.ui-btn-capsule-hover`, `.ui-composer-tool`, `.ui-composer-chip`, `.ui-composer-send`, `.ui-nav-active`, `.ui-user-bubble`, `.ui-switch`, `.genui-*`) reference semantic tokens with `var()`/`color-mix`, so Light/Dark and installed themes recolor them automatically. The brand is served by vector assets (`public/brand/`, §2): `BrandMark tint="theme"` follows tokens; `tint="brand"` forces official artwork. The active send and thinking states use the accent palette (`accent`, `accent-soft`, and `accent-foreground` where contrast requires).

### 3.1 Button system

`Button` and `IconButton` share one product-wide visual language across Chat,
Code, Agents, Settings and the installer. The neutral default is the Clesson
context-trigger capsule (`.ui-btn-capsule`): translucent `surface-hover` track,
top highlight, inset `border` hairline, muted label/glyph, `accent-soft`/`accent`
hover and 0.98 press. Semantic variants keep the token-derived primary gradient,
tinted danger and quiet ghost — never hard-coded colors. Do not fork the
primitive; the variant's surface and state still establish hierarchy.

| Variant | Treatment | Role |
| --- | --- | --- |
| `primary` | `.ui-btn-primary`: `accent` → `accent-hover` gradient with `accent-foreground` text, token glow, background-position hover, no hover zoom and 0.98 press (disabled/reduced-motion neutralize the motion) | Main action |
| `secondary` | `.ui-btn-capsule`: neutral context-trigger capsule — translucent `surface-hover` track, top highlight, inset `border` hairline; hover `accent-soft` + `accent` text and accent hairline; 0.98 press | Default neutral action |
| `subtle` | `accent-soft` + `accent` text + inset `accent/20` hairline | Low-emphasis, accent-related action |
| `ghost` | Transparent muted text; on hover reveals the default capsule (`.ui-btn-capsule-hover`) with surface/hairline only (no hover zoom); press uses `accent-soft` + `accent` and 0.98 scale | Quiet borderless action, especially in dense toolbars |
| `outline` | Transparent foreground text + inset `border` hairline; hover switches to the default capsule surface with the same surface/hairline and no hover zoom | Neutral action without a permanent filled surface |
| `danger` | Tinted `danger/10` fill + `danger` text + inset `danger/30` hairline; hover/press deepen the tint without hover zoom | Destructive or dangerous action |

The legacy `button-primary*` theme variables stay defined for compatibility, but
the primary variant uses `.ui-btn-primary`: every stop and glow is derived from
the active theme's `accent`/`accent-hover`/`accent-foreground`, so Light, Dark
and installed themes recolor it automatically. `IconButton` uses the same
variants and defaults to the `secondary` capsule; pass `variant="ghost"` for a
borderless toolbar action, and `active` adds `accent-soft`/`accent` plus a small
token glow. Focus keeps the transient accent ring; loading remains a spinner +
`aria-busy`; disabled controls remain visibly disabled. Existing target sizes
stay at 32/36px for text buttons and 32/36/40px for icon buttons; all button
sizes use `rounded-2xl` so the capsule shape is consistent across variants.
Reduced motion removes the primary hover/press movement while preserving its
gradient and glow, and neutralizes the capsule, capsule-hover and full-width
(`data-no-scale`) press scales. The same capsule and capsule-hover recipes apply
to the custom button families (`.ui-composer-tool`, `.ui-composer-chip`,
`.ui-composer-send`, `button.ui-chat-capsule`, `.ui-chat-source-chip`,
`.ui-chat-jump`, `.ui-sidebar-cta`, `.ui-context-*` CTAs, `genui-chip` and
`genui-step-pill`), preserving each control's geometry. Hover/highlight only
changes surface, color and hairline — there is no hover zoom; press keeps the
0.98 scale. Dropdown, context-menu, listbox and palette options use
`.ui-menu-item`: transparent at rest, the same capsule surface/hairline on
hover/highlight/keyboard focus (no hover zoom), `accent-soft`/`accent` for
selected items and press, danger tokens for `data-variant="danger"`,
`data-no-scale="true"` for full-width rows and reduced-motion neutralization.

### 3.2 Clesson UI patterns, adapted to Zylara

Use the following mapping as the component-level design reference. It adopts the
library's clear states, compact controls and rounded surfaces without importing
its standalone HTML/CSS or changing shared APIs.

| Reference pattern | Zylara adaptation |
| --- | --- |
| Flat canvas, no background glow | Pages sit on flat `background`/`surface` layers. **Do not add ambient/radial background washes, blurred glow blobs, accent light behind content or `.ui-ambient-canvas`** (retired); hierarchy comes from tonal surfaces and hairline frames (`.ui-card`, `.ui-info-card`, `.agent-frame`). The scoped Agents ambient backdrop in `AgentSurfaces`/`docs/new_design.md` is the only exception and must not be reused outside agent identity surfaces. |
| Layered cards, 16–18px radii, fine strokes and top glint | Use `.ui-card`/`.ui-composer-card`: tokenized surface gradient, top accent glint, inset `border` hairline and theme-aware elevation, paired with existing theme radii. No closed `border` utility; avoid stacking framed cards. |
| Inter labels/headings and JetBrains Mono code | Keep the existing Inter Variable / JetBrains Mono Variable stack and type scale (§4). Use `tabular-nums` for metrics and `text-foreground-subtle` for secondary metadata; reserve mono for code, paths and technical values. |
| Gradient CTA, icon buttons, hover elevation and pressed scaling | Use the shared `Button`/`IconButton` variants (§3.1), 32–40px targets and transient states. `.ui-btn-primary` carries the token-derived gradient, glow and 0.98 press (no hover zoom); active icon buttons get `accent-soft` plus a small token glow. No pointer-tracking spotlights or raw gradient definitions. |
| Pill badges, status dots and semantic colors | Use existing `Badge`/status components as compact pills (`rounded-full`) with `accent`, `success`, `warning` and `danger` semantics plus inset semantic hairlines. Motion in a status dot is optional decoration and must have a static equivalent; color is never the sole status signal. |
| Inputs, selects, textarea, checkbox/radio, switch and range | Shared `Input`/`Textarea`/`NativeSelect` use 40px controls, `surface-hover` fill and transparent → `border` hover → accent focus hairline; `Label` is semibold. Native checkboxes/radios use the token gradient check (Markdown task-list boxes keep their class), `Switch` uses `.ui-switch` (40×23, gradient checked track) and `Slider` uses an accent thumb ring. Labels stay visible; checked/on, disabled, invalid and help states stay explicit. |
| Sliding tabs, segmented control, filters and selection cards | Use Radix `Tabs`/`ToggleGroup` and the existing selectable-row patterns. **Default tab lists use the neutral context-trigger capsule (image-2 style):** translucent `surface-hover` track, inset border hairline, top highlight, thin separators between items (hidden next to the active one) and one neutral raised `.ui-tabs-indicator` pill sliding between triggers (420ms `--ease-swift`, **no accent wash, radial gradient or glow**). This capsule is the default for all new tab components; only the sidebar variant (`.ui-nav-item`) and the icon-only vertical `rail` variant (`TabsList`/`TabsTrigger variant="rail"`, 36px `size-9` boxes, no sliding indicator, `.ui-rail-item` selected surface) differ. Active tabs pop their icon (`.ui-tab-trigger-animated`, `tab-icon-pop`) with **no glow**, hovered icons nudge up 1px, and the active `TabsContent` enters from the swap side (±28px, 6px rise, 5px blur; `.ui-tab-panel`). `SegmentedControl` uses a matching raised `.ui-segmented-indicator` (380ms slide); both indicators are `aria-hidden` and resolve measured geometry so keyboard/ARIA behavior stays with Radix. Compact option cards/rows in panels and forms select with the `accent-soft` wash, inset accent hairline/ring and a check/radio indicator — **never a left-edge accent bar/rail**. |
| Pixel-art mascot picker | Use the app's agent avatar model and `AgentAvatarPicker`; transparent avatar art stays unframed outside actual selection controls. Keep upload size/type constraints and localized names from the existing contract. Never use the Clesson sprite as Zylara branding. |
| Alerts, toast, modal, tooltip and dropdown | Use shared alert/notice styles, Sonner, Radix Dialog/Popover/Tooltip and existing menu primitives. Dialogs use `.ui-card` + blurred backdrop; the Task Board dialog adds an inset `AgentIconTile` header, a tonal toolbar, horizontally scrollable lane wells (`bg-surface/60`) holding `.ui-card` task cards, independent per-lane vertical scroll and a tonal response form (`AgentTaskResponseForm`); the Activity and Subagents dialogs share the same `.ui-card` Dialog recipe with inset `AgentIconTile` headers, tonal `bg-surface/60` rows/wells for running turns, attention, tasks, loading/empty/error states, semantic warning/danger wells, and `.ui-card` subagent cards with status-toned icon tiles and spinner badges; menus/popovers/tooltips use inset hairlines + `shadow-popover`/`shadow-elevated`; highlighted menu/dropdown/context-menu/listbox items use `.ui-menu-item` with the default button capsule surface/hairline and no hover zoom, selected items use `accent-soft`/`accent`, danger items use `danger-soft`/`danger`, and reduced motion neutralizes the press scale. Sonner toasts use the Clesson notification recipe (`.zylara-toaster` via `AppToaster`): tokenized surface gradient, 1px tone glint, inset hairline and elevation; a 28px semantic soft icon tile with Lucide icons (stroke 1.75); 13px semibold title, 12px muted description; 32px accent-gradient action, tonal cancel, hairline close button with visible focus rings; motion is neutralized by `prefers-reduced-motion` and `html.reduce-motion`. Keyboard dismissal and focus return remain mandatory. |
| Progress, spinner and skeleton | Reuse shared progress/loading primitives. Accent progress uses a token gradient with motion-safe shimmer; pair progress with a label/value, keep skeleton dimensions representative, and provide reduced-motion/static states. |
| Sortable table, search, selection and pagination | Keep compact table typography, a fixed/clear header, row hover/selected tones, sortable header affordance, accessible bulk selection and pagination. Put overflow on the table wrapper, not the app window; do not force `white-space: nowrap` where it harms narrow layouts. |
| Collapsible sidebar, navigation rail and dashboard cards | Preserve the single 40px Tauri chrome row and current Chat/Code/Agents navigation. Chat, Code and Agents share the Clesson rail (`.ui-sidebar`): 12px body gutter, 36–38px single-line rows with theme radius (`rounded-2xl`), a raised `.ui-sidebar-cta` for “New chat”/“New conversation”, and an active state that combines an accent wash with a 3px active-row `::before` rail flush to the left edge and token glow; shared primitives live in `sidebarStyles.ts`, `SidebarPrimitives.tsx`, `SidebarSessionRow.tsx` and `SidebarNavItem.tsx`. Agents adds its own 32px masthead, 46px two-line agent rows, 32px nested thread rows and 36px channel rows on the same rail; collapse/resizing has visible focus and drag states. Dashboard cards (welcome suggestions, settings sections, theme cards) use `.ui-card`; layout width rules stay unchanged. The Code/Agents `CompactRail` keeps its 44px width, 36px item boxes and gaps: the selected `.ui-rail-item` reuses the `.ui-context-trigger` surface (translucent `surface-hover` fill, top highlight, inset border hairline; `accent-soft` hover with an accent-mixed hairline) with the glyph in accent + `tab-icon-pop`, 1px hover nudge and 0.9 press — no sliding indicator or side bar; the icon-only vertical `Tabs` rail variant shares this selected surface. |
| Accordion, dropdown menus, drag reorder and file drop | Use Radix disclosure/menu where available; expose expanded/selected state. Dragging has a visible source and target, and file-drop targets announce supported formats, limits, hover, rejection and completion. Provide keyboard/non-drag alternatives for reordering and uploads. |
| Chat bubbles, tool activity, code blocks and task composer | Keep Zylara's assistant transcript hierarchy and streaming semantics (§6–7). User messages use `.ui-user-bubble` (flat `user-bubble` fill with the Composer's neutral inset border hairline, top highlight and elevation — no accent gradient, accent hairline or glow; asymmetric top corner); assistant text stays unframed. Composer uses `.ui-composer-card` with no accent perimeter on focus, `.ui-composer-tool`/`.ui-composer-chip` toolbar controls and a 34px `.ui-composer-send`; the grouped model+effort switcher uses a borderless `background` `.tkm`-style track with accent active states; code uses `code-bg` and JetBrains Mono. |
| Context manager and prompt cache | Chat, Code and Agents share one Clesson `.ui-context-trigger` pill (`.ui-context-trigger`: inset hairline, tinted `data-tier=ok|warning|critical` variants, ring + cache `%` + session cost in fixed tabular widths, no layout shift). It opens a responsive 22rem `.ui-context-popover` (internally scrollable on short windows): `.ui-info-card` hero with the used-percentage title (no trailing tier badge), `~used / window`, segmented `.ui-context-bar` and composition legend; inset `.ui-context-section` cards for **Custo da sessão** and **Cache de prompt** (soft semantic pills, 3 KPI tiles for lido/gravado/novo, secondary metric rows, segmented bar, notes and CTA “Ver diagnóstico completo”); the Chat composer cache chip uses the same trigger/section recipes and the full diagnostic dialog reuses the tokenized cards/table/breaks. The popover stays icon-free (no SVG inside the dialog panel; only trigger glyphs); compact mode keeps the legend on one line and only the essentials; all colors/radii derive from semantic tokens and motion neutralizes under reduced motion. |

The sample includes browser safe-area insets and a sticky documentation navigation;
these are not copied into the desktop shell. Use the app's Tauri chrome, window
constraints and responsive drawer rules (§5, §13). All visible copy remains
localized through the existing locale files; the reference's uppercase eyebrow
labels become concise sentence-case labels in the product.

## 4. Typography

- Family: **Inter Variable** (`--font-sans`), Segoe UI fallback; monospace **JetBrains Mono Variable**.
- The theme can switch the interface family with the `ui-font: mono` token (**Phosphor** theme): `<html>` receives `data-ui-font="mono"`, `--theme-ui-font` starts pointing to `--font-mono` and Inter's stylistic features (`cv11`/`ss01`/`ss03`) are turned off. The px scale does not change; without the token the UI stays in Inter.
- Scale: 12 (meta) / 13 (labels) / 14.5 (UI) / 15 (chat body) / 17 (dialog title) / 20–24 (screen titles) / 32 (hero). The Clesson sample's 11px uppercase overlines and 14px body are references for density, not new global sizes or copy casing.
- Titles with `tracking-tight` (-0.011em); body 1.7; tables 13px.
- Tabular numbers in metrics (`tabular-nums`).

## 5. Layout

```
┌──────────────────────────────── window (1320×860) ────────────────────────────────┐
│ chrome band 40px — sidebar: [logo] [☰] · center: session/tabs · [update] [— □ ×]    │
│               ╭──────────────────────── chat panel     ────────────────────────────│
│ Sidebar 272px │  Chat (max-w-3xl centered)                    │ Artifact panel    │
│  new chat     │  messages…                                    │ 360–900px, dock   │
│  search       │                                               │                   │
│  groups       │  ┌─ Composer (sticky, 2xl, shadow) ─────────┐ │                   │
│ config/profile│  │ attach · textarea · tools · model · send  │ │                   │
└───────────────┴──┴──────────────────────────────────────────┴─┴───────────────────┘
```

- **Continuous chrome**: the chrome rows of each layout, the sidebar and the Code right panel form a single surface (`bg-surface`), with no divider lines between them. The chat is a `bg-background` panel with **only the top corners rounded** (`rounded-tl-lg` always; `rounded-tr-lg` when the Code right panel is open), flush against the areas — the division is made only by surface contrast, with no 1px `border`. The left corner follows the sidebar edge when it opens/closes/resizes; the Chat's Artifacts/Sources panels keep their own frame.
- **Chrome without a topbar (40px)**: `decorations: false` and no dedicated title row. Each layout paints **one** 40px chrome row at the top of the center column (`LayoutTopRow`): in Chat it shows the conversation title; in Code it is the session header row (title, badges, workspace chip, context meter, panel button); in Agents it is the `AgentTopBar` on non-conversation surfaces (agent/view name plus the single right-panel toggle) and, on an active agent conversation, the `AgentTabsHeader` itself — a single `LayoutTopRow` with the Code-style conversation tab strip (main tab with the agent avatar, secondary tabs, `+`), tab-scoped running/task indicators and the thread actions/context meter/workspace toggle/panel toggle on the right, with no second identity bar below. The sidebar starts with the same row (`SidebarChromeRow`: **app icon without the name** + sidebar button; in the compact drawer, the icon + close). When the sidebar is collapsed or compact, the icon and button move to the center row — they never disappear or duplicate. All rows are draggable (`data-tauri-drag-region`; double click maximizes, ignoring buttons, tabs and text fields). To the right of the center row are the **global actions** (slot `titlebar.actions`) and, in the top-right corner of the window, the `ChromeCorner` with the custom native controls (minimize/maximize-restore/close; hover `surface-hover`, close in red). The corner takes a fixed 100px (three 32px targets + 4px of slack): the chrome rows and the right panel headers reserve that space (`useChromeCornerReserve`), so the controls are never covered — not with the panel docked, not over an overlay panel, not at the minimum width (900px). The "ChatGPT plan" indicator was removed from the interface; the plan state remains in Settings › Providers, in the model picker and in the usage limit banner.
- **Agent headers**: `AgentTopBar` is the borderless 40px chrome row on non-conversation Agents surfaces (13px semibold/tracking-tight agent/view title; global actions and the single right-panel toggle stay on the row). On an active agent conversation, `AgentTabsHeader` is the layout's only 40px chrome row and follows the Code `CodeSessionHeader` tab pattern: a flat `bg-background` `LayoutTopRow` whose leading area is a `role="tablist"` strip with the Code `.ui-code-tab-indicator`/`ui-code-tab-trigger` treatment (`h-8` tabs, sliding pill, hover/focus close overlay on secondary tabs, keyboard navigation, horizontal wheel scroll and a `+` button that creates a new agent conversation). The main conversation is pinned first with the transparent `AgentAvatar` (`xs`, activity-aware) and no close button; other tabs use `MessagesSquare`, and running turns/tasks show compact indicators on the tab. The main tab tooltip keeps `agent.name · role · model`; on the right, the row keeps computer control, subagents, `agent.header.actions`, conversation workspace picker, `CodeContextMeterChip`, workspace panel toggle, edit and the single panel toggle. Tabs are stored per agent in `AgentWorkspace` memory for the session. The header has no `.ui-info-card`, rounded frame, backdrop blur, divider or bottom border. The `AgentChannelView` header and `AgentCodeViewHeader` keep their inset `.ui-info-card` identity bar (`min-h-12`, `rounded-2xl`, `bg-surface/70`, `px-3` gutter, no bottom divider): avatar/stack where the surface has a persona, 13px semibold name, 11px muted meta (role · model or member summary), shared `Badge` pills for running/task/leader states and 32px icon-only actions (`rounded-xl`, 1.75 stroke).
- **Update available**: when there is a newer stable release, the sidebar chrome row shows a **28px pill** (`UpdateChip`) in the right slot, before the drawer close button: `ArrowUpCircle` icon + `v<version> available` (accent-soft, accent text; below 1024px only the icon) + chevron. It is both the persistent notice and the feedback: `Downloading 42%` with a 2px bar at the base, `Checking…`, `Install vX` (success-soft) and `Update failed` (danger-soft). Clicking opens a 360px popover with **What's new** (plain text, scrollable, link to GitHub), platform/size/SHA-256, progress in bytes/speed with Cancel, "Download verified", **Install now** / **Open folder**, "Not now" and "Skip this version". The button disappears when there is no update, when the version was skipped or during the silent automatic check; the manual check shows `Checking…`. Installation is never silent: on Windows it opens the existing installer wizard, on macOS it opens the DMG and on Linux it opens the package/AppImage. The same state and the same actions appear in **Settings → Updates**.
- **Sidebar**: 272px (default), `bg-surface` (no divider border on the right), collapsible (⌘/Ctrl+B) and **resizable** by dragging the right edge (220–480px, persisted width; double click restores 272px; focus on the divider + ←/→ move 16px, Home/End go to the limits). Contains: raised `.ui-sidebar-cta` “New chat” button (`.ui-sidebar-row` rhythm, 36–38px navigation/search rows, 10px theme radius, icon nudge + glow on active), **"Library"** item (opens the files page in place of the chat; always visible), **"Skills"** item right **below** Library (opens the management view in place of the chat; hidden when the panel is disabled in settings), search row with shortcut `Kbd`, grouped history (Pinned, Today, Yesterday, 7 days, 30 days, Older), footer with a settings shortcut and the layout selector (button with only the current mode icon that opens a simple list with icon and text).
- **Sidebar system (Chat, Code and Agents)**: `SidebarBody`/`SidebarSectionHeader`/`SidebarEmptyState`/`SidebarFooter` (`SidebarPrimitives.tsx`), `SidebarSessionRow.tsx` and `SidebarNavItem.tsx` share one Clesson list rail across the three layouts. Agents composes `SidebarBody`, `SidebarEmptyState` and `SidebarFooter`, uses `SidebarNavItem` in the footer and mirrors the section-header recipes locally for collapsible/reorderable department groups: 32px masthead/section rows, the raised “New conversation” CTA, 46px two-line agent rows, 32px nested thread rows and 36px channel rows, all with active `data-active` shells (kept separate from SortableList drop containers so the `::before` rail and drop markers never collide), hover-only `IconButton` actions over a tokenized right-edge scrim and `.ui-info-card` empty/error states. The body sits on a 12px gutter (`px-3`) so an active navigation item or session draws its accent rail in the sidebar edge; session rows are ~46px two-line entries (pin, title, shared badge, time / model, activity, semantic status chip) that keep their full width at rest; the options `…` button sits in a 28px absolute overlay at the right edge and appears on row hover/focus-within or while its menu is open (always visible below `lg`), above a `w-11` tokenized opacity scrim (`from-surface` → transparent, switching to `surface-hover` with the row hover) that hides the time/status behind it, exactly like the original sidebar interaction. Loading/empty/error states remain framed by `.ui-info-card` (retaining `status`/`alert` roles). An expanded conversation renders its subagents as an inset, frameless list (`ConversationSubagents`) under the parent row — no card background, header rail or left guide border — with tonal 24px icon tiles per status, a title plus subagent type and catalog model name, an explicit localized effort chip, compact live steps/tokens for running rows and compact soft semantic status pills. Plugin tab strips and hosts use an optional `appearance="inset"` track/frame in Chat/Code while Agents keeps the default compact chrome. In Code, each workspace is a group headed by a compact 36px single-line row (24px chevron, plain 14px repo/folder glyph with no tile background/hairline, name + inline branch/dirty + read-only badge + session count) that uses the same right-edge interaction as sessions: the `…` action is an absolute overlay revealed on row hover/focus-within or while the menu is open (always visible below `lg`) over a `w-11` tokenized scrim (`.ui-sidebar-workspace-scrim`, matching the active workspace tint at rest and `surface-hover` on hover) so branch/count stay readable at rest and are hidden behind the button. The Workspaces header holds a grouped 28px action cluster (new session, search, filter, add folder), and sessions align with the same gutter under their workspace. The active workspace uses a soft accent tint; the active session owns the bright rail. “No workspace” has no top divider, and the footer remains shared with the layout selector.
- **Right sidebar system (Code, Chat and Agents)**: `RightPanelPrimitives.tsx` / `rightPanelStyles.ts` share the Clesson chrome across the three layouts' right docks: a 40px `RightPanelHeader` with an inset bottom hairline (`ui-panel-header`, optional drag region and window-controls reserve), a transparent 40px tab strip (`ui-panel-tabs`, no capsule background, padding or separators) where 32px `RightPanelTab` triggers keep the legacy tab size (`h-8`, `px-2.5`, `gap-1.5`, `rounded-lg`, `text-[12px]`, compact `px-2`) and one neutral `.ui-tabs-indicator` pill slides behind the active tab (`ui-tab-trigger-animated`, active glyph accent + `tab-icon-pop`, no accent wash or glow), re-measured on tab switch, resize/compact mode and reorder (`layoutKey` + ResizeObserver on all tabs), tonal 32px `RightPanelIconTile` / `RightPanelHeading` identity rows, and a `RightPanelFooter` with an inset top hairline (`ui-panel-footer`). Chat Artifacts/Sources and plugin docks use the raised `ui-panel-surface` frame instead of a left divider; Code/Agents keep the continuous `bg-surface` column. Host tabs and `PluginDockTabStrip` share the triggers, with the active plugin tab taking the indicator while host tabs stay unselected; the Code strip still runs through `RecipeDiv` (`code.tab.strip` variants) and every slot (`code.panel.*`, `agent.panel.*`, `right.panel.*`, `artifact.preview.toolbar`), tab reorder and takeover behavior stays intact. `RightPanelEmptyState` (`.ui-info-card`) and `RightPanelSection` are the shared state/well building blocks for the per-tab migrations. All four Agents tabs now follow the compact Clesson panel recipe: **Screen** (`AgentPanelScreen`) — `.ui-card` console/workspace/activity cards, `RightPanelHeading`/`RightPanelIconTile` identity rows, tonal `bg-surface/60` rows/wells, a `bg-background` preview stage and a footer control bar; **Routines** (`AgentPanelRoutines`) — `.ui-card` summary/logs/routine cards with tonal meta rows and `RightPanelEmptyState`; **Browser** (`AgentPanelBrowser`) — `.ui-card` browser/preview cards, tonal toolbar, `RightPanelEmptyState` states and footer controls; **Data** (`AgentPanelData`) — six `.ui-card` sections with `RightPanelIconTile` headers, tonal tiles/rows and the classic `AgentMemoryPanel` inside its card. Plugin support in the Agents layout uses the same language: sidebar plugin tabs use the `inset` Clesson track/`.ui-info-card` host, plugin dock bodies use the padded `.ui-card` `panel` appearance, plugin pages/takeovers share the Clesson `PluginPageHeader`, and declarative slot actions are tokenized inset chips.
- **Chat**: `bg-background` panel (`rounded-tl-lg`) that hosts the `max-w-3xl` center column (768px), 24px padding, 28px spacing between messages.
- **Composer**: sticky at the footer with a fade gradient; `rounded-3xl` container using `.ui-composer-card` (`surface-raised` gradient, top glint, neutral inset hairline and token elevation) with **no accent perimeter on focus** (focus is expressed on the active field/control instead of drawing a purple outline around the whole element); grows up to 10 lines. The toolbar stays compact with clear control states.
- **Artifact panel**: side panel on the right, **resizable** by dragging the left edge (360–900px, default 480px; persisted width; double click restores 480px; focusable divider + ←/→/Home/End) and with **two modes** toggled by the header button (persisted preference): **overlay** (default — floats over the chat, 240ms slide-in, width limited to `92vw`) and **fixed/docked** (shares the row with the chat, which reflows and keeps at least 480px; available in windows ≥1120px — below that it automatically falls back to overlay; no shadow/slide). In both modes the width is re-clamped to the available space when the window resizes. With two content modes controlled by `uiStore`: **list** — "Artifacts" header with a counter, compact cards per artifact (type, name and size) and a discreet empty state — and **preview** — header with name, type, actions (View list, previous/next, Save as…, Open, Delete, Close) and scrollable content. The chat "+" button opens the panel on the list; clicking a card ("Open") opens the preview; "View list" returns to the list. The preview is type-specific (v1.5): **image/SVG** with a format bar + dimensions, zoom (−/+, fit to window, actual size), checkerboard background for transparency and pan by dragging; **PDF** with page navigation and zoom; **audio/video** with a native player and discreet metadata; **ZIP** with a summary and entry list (icon, name, size); **binary** with detected format and a collapsible hexdump (offset + ASCII); **Markdown** with a Document/Code toggle; **JSON** with a Tree/Code toggle (collapsible tree); **CSV/TSV** in a grid with a fixed header; **code/text** with syntax highlight, line numbers, line count and a line-wrap toggle. The panel header shows type (badge), size and language. Loading/error states have a spinner and "Try again"; unsupported formats fall back to the card with "Save as…"/"Open" and the reason.
- **Sources panel**: the same side panel (same resizable width and same overlay/fixed modes, toggled by the same header button), opened by the **+ N sources** button on the citation chips; "Sources" header with a counter, a list of all sources used in the conversation (domain letter/initial, domain and truncated title) that open in the default browser, an empty state and a footer with the count. It is mutually exclusive with the artifact panel (opening one closes the other).
- **Library page** (`activeView: 'library'`, in place of the chat column, opened by the sidebar "Library" item): header with "Back to chat", **Library** title and a short description; on the right, **search** (pill with icon and clear button), **sorting** (Recent/Oldest/Name/Size), **grid/list** toggle and primary **Upload files** button (multiple native picker; drag & drop with the page open). Below, the **pill filters** row: All · Favorites · Images · Documents · Code · Media · Others, with counts. The content is a **grid** of cards (`auto-fill`, 180px minimum) or a **list** of rows: card with the type tile in design system colors, truncated name (up to 2 lines), favorite star, actions menu (Rename, Favorite, Save as…, Open, Delete), **thumbnail** for images (PNG ≤512 px generated in the backend) or large type icon, and footer with `type · size`, date and origin ("Library" or conversation title). Clicking opens the **preview in a dialog** (same renderers as the artifact panel) with previous/next navigation, favorite, inline rename, save/open/delete and an "X of N" footer. States: loading (skeleton), error with "Try again", empty library (Upload files CTA) and filter with no results ("Clear filters"). No heavy frames, no bureaucratic table; same visual system and tokens as the rest of the app.
- **Application modes (Chat | Code | Agents)**: the selector lives in the footer of all three sidebars: a button with only the current mode icon opens a simple list with the icon and name of the enabled layouts (the active one highlighted), with names also in `aria-label`/`title`; the choice is persisted in `uiStore.layoutMode` and also reachable from the palette ("Go to Chat/Code/Agents mode"). New installations open in Code; on subsequent launches the persisted choice prevails. Layout visibility remains in Settings → General → Layouts. **Sessions are separated by layout**: a conversation is born in Chat (`mode: 'chat'`, default for old data) or in Code (`mode: 'code'`) and only appears in its origin layout; each layout remembers its **own active session** when switching. A Chat session can be **added to Code** (`codeLinked: true`) and becomes shared (same conversation, appears in both layouts, can be removed from Code). **Chat mode** is the conversation layout described above. **Code mode** is the coding workbench inspired by Paseo (the agent harness arrives in the next stage; for now what depends on it is an honest empty state), with the same continuous chrome (`bg-surface`) and the `bg-background rounded-tl-lg` center panel:
  - **Code sidebar** (same width/resizing/compact drawer as the Chat sidebar, `aria-label` "Sessions"): compact actions **Open folder**, **New agent** (compact 28px icon in the **Workspaces** header action cluster, immediately before search; creates a `mode: 'code'` session in the active workspace, asks for a folder when there is no active workspace and shows a spinner while creating — there is no longer a full-width button at the top), **Add Chat session**, **Search** (palette) and **Skills**, all as `.ui-sidebar-row` items; a real **Workspaces** section with a `SidebarSectionHeader` and grouped 28px action cluster (new session, search, filter, add folder), search field on the 36px rhythm, filter count, and compact 36px single-line workspace rows (plain repo/folder glyph without tile/background, name, inline `branch` + dirty, read-only badge, session count pill, expand/collapse chevron, active workspace in soft accent tint; menu **New session / Rename / Open in Explorer / Copy path / Remove from Zylara** — removing does not delete the folder) and the **"Trust this folder?"** dialog (Trust / Open Read-only / Cancel); **Sessions** grouped by workspace (no workspace → "No workspace" header with a chevron to collapse/expand the group and `+` to create a session without a folder, no top divider; Chat shared ones with the **From Chat** badge; the running session shows a loading spinner; idle sessions show no indicator; each group shows at most **10 sessions** and, when there are more, a **Show N more sessions** row reveals the next page (the active session is always revealed, search ignores the limit and reordering persists the order of the whole group); each session uses `SidebarSessionRow` with its **…** trigger in the right-edge hover/focus overlay above a tokenized scrim and menu **Pin/Unpin, Rename, Export, Remove from Code** (shared) and **Delete** with confirmation, as in the Chat layout); loading skeletons, honest empty/error/no-results states in `.ui-info-card` (`SidebarEmptyState`) and the shared Settings footer + layout selector. **No Library** — the page only exists in Chat mode.
  - **Center**: frameless session header (h≈40px, no bottom divider) with the title, **workspace chip** (name/branch/dirty; menu Refresh/Switch workspace/Open in Explorer/Copy path/Trust; "No workspace" with CTA) using the standard ghost `Button` (borderless, accent-soft hover), pending-approval and goal status pills built with the shared `Badge`, and **real-time context meter** (grouped Clesson `.ui-context-trigger` pill with `data-tier=ok|warning|critical` variants, progress ring and cache/session-cost segments; clicking opens a 22rem `.ui-context-popover` with scroll on short windows, a `.ui-info-card` hero with `X% of context used` (no trailing tier badge), `~used / window`, segmented bar and **System prompt / Tool definitions / Messages** legend, plus `.ui-context-section` cost and prompt-cache cards; next to the ring is the **prompt cache badge** (`cache NN%`; the cache card brings read/written/new KPI tiles, cap `P/(P+Δ)`, session/steady/ceiling, state, last sample/break, TTL, savings, samples, raw copy and “Ver diagnóstico completo” — `docs/goals/prompt-cache/PLAN.md` §7; with the **Compact context manager** enabled in Settings → General → Behavior the legend wraps on one line, the output limit and secondary cache metrics are hidden, and only read/written/new, state and "Ver diagnóstico completo" remain — the session cost does not change)), plus the right panel button (`PanelRight`, `aria-pressed`) as a shared ghost `IconButton` in both states (no accent fill or color when open, no glow); below, **session tabs** (`role="tablist"`, h≈40px, tabs persisted per workspace) with open/close/activate, `+` and keyboard — one quiet tonal sliding indicator (`.ui-code-tab-indicator`, 380ms `--ease-swift`, no gradient/glow) sits behind the active tab, session tabs are text-only (no conversation glyph; “Nova sessão” keeps `SquarePen`), inactive glyphs nudge 1px on hover while the active glyph takes accent + `tab-icon-pop` (`.ui-code-tab-trigger`), close buttons stay hidden on desktop until the tab is hovered/focused (always visible below `lg`, following the sidebar action trigger) and, when revealed, overlay the title end over a right-edge `surface-hover` scrim so the full-width tonal pill stays filled at rest; very short labels (≤10 visible characters) fall back to the in-flow close slot beside the title (old layout, same pill and reveal) so the button never covers the whole label, new tabs enter with `animate-fade-in`, and indicator/animations neutralize under reduced motion; **all tabs open in the center** (sessions, terminals, files, diff, commits, subagents, plan, goal, PRs and issues) are reorderable by dragging (Alt+←/→ from the keyboard), with the order persisted in `uiStore.codeTabOrder`. The conversation is the **same `ChatView`** as Chat (draft/attachments/scroll preserved); the empty screen uses the **Code welcome** (no workspace: "Start with a folder" + Open folder + recents; with workspace: path/branch + suggestions). The composer is the **task console**: `@` searches workspace files (chips + `[arquivo: path]`), `/` opens the command catalog (`/plan`, `/plan off`, `/permissoes`, `/compact`, `/commit`, `/test`, `/review`, `/init`, `/novo`, `/limpar`), placeholder "Describe the task… @ for files, / for commands", `Ctrl/Cmd+L` focuses; next to the attachment are the **session controls** — **permission mode chip** (`Read-only`/`Edit`/`Review`/`Autonomous`, menu with the description of each mode, optimistic update with rollback), **icon-only Plan toggle** (`aria-pressed`, accent-soft when active; with Plan on the field shows an **accent badge with the icon and the "Plan" label** in the chip area, next to `/goal`, which disables the mode on click), **icon-only goal button** (`Target`; toggles the `/goal` chip with the same logic — accent + `aria-pressed` when armed, clicking the chip disables the intent; with a persistent goal it opens the popover) and **Plan, tasks and background work popover** — in place of the global `Web search`/`Create files` pills, which remain only in the Chat composer (and in Settings › Tools).
  - **Code right panel** (same `bg-surface` surface as the sidebar and no vertical border against the chat, in both themes; Files | Changes; 360–900px, shared persisted width, accessible divider, closes below 1120px to keep ≥480px of conversation): the three tabs (**Files | Changes | Terminal**) are reorderable by dragging (Alt+←/→ from the keyboard) and the order lives in `uiStore.codePanelTabOrder`; the terminal's inner tabs use the same interaction and update the global `terminalManager` order; bar with the workspace and the **branch selector** (only in the **Changes** tab; the Files/Terminal tabs do not repeat the context) and refresh. The three host tabs stay full-bleed on the same flat `bg-surface` as the strip above (no outer gutter or card frame), using tonal `bg-surface/60` toolbars/footers/wells, `RightPanelIconTile`/`RightPanelEmptyState` states and accent-soft selection wash; plugin dock tabs render full-bleed on `bg-surface` too, keeping `code.tab.strip`, `code.panel.*` slots, reordering and the compact icon-only strip. The branch selector is a popover: search field (accent/case-insensitive, matches name, name without the remote prefix, upstream and commit subject), list grouped into **Locals** (current branch at the top, with `↑N`/`↓N`) and **one section per remote**, current branch marker, `removed` badge for a missing upstream, **New branch** button (creates from the current HEAD and switches right away) and **fetch** to update the remotes. Choosing a remote row (`origin/feat`) checks out by creating the local tracking branch; every mutation goes through `git_switch_branch`/`git_create_branch` and, when done, the panel reloads tree/status/commits and the workspace context (the header chip and the sidebar stop showing the old branch). Shortcuts: `↑`/`↓` move the highlight, `Enter` switches, `Esc` clears the search. **Files** = real tree with an actions menu (right click on the row or the "…" button in the header: create file/folder, open beside in split editor, copy absolute/relative path, show in Explorer, download, rename, duplicate and delete with confirmation) (`role="tree"`, git badges `M/A/D/U/?`, filter, keyboard) with **real colored icons per file type** (Material Icon Theme, MIT — map and license in `docs/FILE_ICONS.md`; folders remain the lucide `Folder`/`FolderOpen` pair tinted by `accent`). **Opening a file now opens a center tab** (same session tab strip, type icon + truncated name + X, with a **dirty dot** on the label): **each open file gets its own tab** in opening order — clicking an already open file only activates its tab, and closing the active tab activates the neighbor (closing the last one returns to the conversation; closing a tab with unsaved edits opens the **Save / Discard / Cancel** dialog). **Text is editable**: UTF-8 files up to 512 KiB open in the app's **own editor** (`CodeEditor` — transparent native textarea over a Prism layer, no CodeMirror/Monaco): typing, selection, undo/redo with coalescing, Tab/Shift+Tab, auto-indent, bracket/quote closing, comment line (`Ctrl+/`), move/duplicate/delete line (`Alt+↑/↓`, `Shift+Alt+↓`, `Ctrl+Shift+K`), find/replace (`Ctrl+F`/`Ctrl+H`, case/word/regex), go to line (`Ctrl+G`), save (`Ctrl+S`), save as (`Ctrl+Shift+S`) and save all (header menu), reload from disk and discard. The buffer (text, selection, scroll and history) lives in `editorStore` per `workspace+path` and survives tab switching and the split editor; the dirty dot appears on the tab and in the header. Saving is **CAS by sha256 hash** (`write_workspace_file`): if the file changed on disk (agent or another window) the write is refused and the header shows the **File changed on disk** banner with *Reload from disk* / *Keep my version*; external changes in a clean buffer are adopted silently. `Save as` creates the file in the workspace and the tab starts pointing to it; renaming saves before moving and deleting discards the buffer. Configurable autosave queue (off / after pause / on blur), trailing whitespace removal and final newline on save. **read-only** content remains in `FilePreview`: **code/text** with Prism, line numbers, count and **inline diff marks** (gutter with the same `--background` as the code), **Markdown** with a Document toggle (rendered by the chat's GFM/KaTeX pipeline, default) ⇄ Code, **image** with zoom/fit to window, **PDF** via pdf.js (pages + zoom), and honest cards for binary/truncated/encoding and for image/PDF above the inline limit (24 MiB); header with the type icon, **line wrap** button (global, persisted and applied to all files), "Reload", copy path and "Open in Explorer". The panel's old inline preview was removed: the tree fills the whole panel and the active file is highlighted; clicking the session tab returns to the conversation; **Changes** = Staged/Unstaged/New/From session groups, `+N −M`, each row with the file type icon, per-file diff (unified, hunks, copy patch), stage/unstage and revert file/turn with confirmation, **commit** footer (target, message, AI suggestion, history). **Commit history** (Zed style): the Changes tab gains **History**, which opens a center tab with the workspace commit list; clicking a commit shows author/email/date, copyable SHA, files with status/`+N −M` and the expandable **full diff per file** (all at once with "Expand diffs"). **Diff with syntax highlight**: diff lines use the shared Prism/theme (`SYNTAX_THEME`, tokens in CSS variables) — the colors follow the light/dark theme and the lines keep the addition/removal background; above 4,000 lines the diff falls back to plain text so it does not freeze. **Opening a diff** for a file opens by default a **center tab** next to the session tabs (`FileDiff` icon, closable; `Settings.diffOpenMode` toggles between "In a chat tab" (default) and "In the side panel", configurable in Settings → Tools → Code workbench). No workspace: honest empty states ("No workspace open"); no git: a clear notice and the session Changes continue through the journal.
  - **Chat sidebar**: lists only Chat sessions (shared ones remain in it); the conversation menu gains **"Use in Code"** / **"Remove from Code"**.
  - **Skills** remains accessible in Code mode (sidebar item; the page opens in the center with "Back to session"). **Library** is not rendered in Code nor offered by the palette; the Chat artifact/source commands are also absent in this mode (the palette never offers a dead end). **Palette search** lists sessions of the current layout; in Agents it also searches personas and public threads of all personas, including by message content.
  - **Agents mode (v1.14)**: third segment of the pill (`Agents`). The sidebar (272 px, `bg-surface`, no frame) has a **masthead** with the `Agents` title, persona counter and (without `CompactRail`) an action cluster (task board and new agent) and the integrated search trigger — with the rail active those three controls move to it and the sidebar keeps the **New conversation** button, the **activity strip** (`accent-soft`) visible only with running turns and sections in the order **Pinned → collapsible departments → Channels** (department groups are reorderable by dragging the header and Alt+↑/↓, with the order persisted in `uiStore.agentDepartmentOrder`), with 11 px headers in sentence case (counter and channel `+` action); the agent row has two lines (avatar, name, role, capabilities and conversation total) and quick actions on hover (**+** new conversation and **…** menu), nested threads are 28 px with time/status/queue and the footer gathers Team/Routines/Plugins, Settings and the layout selector (with `CompactRail` active the footer keeps only plugin-contributed pages, because the rail takes over the host ones); departments use disclosure (`aria-expanded`/`aria-controls`); the integrated search does not change their expansion or filter the sidebar; the agent menu opens **New conversation, View all conversations, Routines, Edit, Customize avatar, Duplicate, Export, Pin, Archive and Delete**. Each thread has its own menu (**Pin, Rename, Export, Delete**), queue counter, activity indicator while responding and an attention icon when it awaits approval/reply or the last turn failed. The center is the persona home (avatar, role, model, starters, recent conversations) or the thread; each persona has a **main conversation** pinned above the history, opened by a dedicated button on the home, and all routines run in it (with a persistent queue when a turn is already active); with a workspace, the header gains the Files/Changes panel and the center diff/file/plan/commits/goal tabs. The agent panel tabs and the plugin-contributed tabs (dock and sidebar, in the Chat, Code and Agents layouts) are also reorderable by dragging, with the order persisted per layout in `uiStore`. The composer shows the queue (`Queued · N`, pause/resume, remove, clear), the persona model/reasoning selector (without the Chat cache chip) and, in the workspace, the Code session controls. The editor has **Identity / Avatar / Model / Behavior / Capabilities / Boundaries / Memory** tabs (Boundaries edits allow/deny rules per tool and pattern, applied to the persona in the backend); the Agents mode navigation also offers the **Work** center view, with attention/running/queue/completions; "Create with AI" returns a reviewable draft, "Edit with AI" shows a field-by-field diff before applying, and Templates/Import/Export live in Team; Team itself lists **Archived** with Restore/Delete and offers **Archive** on each active agent card. Several threads can respond at the same time: each keeps its activity indicator in the sidebar, the queue drains in its own thread and the visible thread controls the composer/Stop. Team and the home show tokens/cost per agent. Contract: `docs/AGENTS.md`.

  - **Agent avatar**: clicking the home avatar (or using **Customize avatar** in the sidebar menu) opens the **Avatar** dialog, with preview, image upload (PNG/JPEG/GIF/WebP up to 10 MB) and, for mascots, **Shape** (10 bodies), **Color** (12 presets + custom color as hex/native picker) and **Face** (10 expressions) tabs. The mascot is a 12×12 pixel-art sprite **without frame or background**, with automatic shading from the color and eyes/mouth in the color with the highest contrast against the body (no pupil and no separate eye color control). The format only appears for image/emoji; for mascot it is always `mascot`. The agent editor repeats the same selector in the **Avatar** tab; there the changes are applied on Save, while the quick dialog persists immediately.
  - **Agent execution**: while `streamsByConversation`/`isStreaming` indicates an active turn, the persona avatar does a soft distortion (squash/stretch with bob) and blinks in the sidebar, the thread header and the streaming message; a three-dot indicator appears on the agent/thread row and in the header **Running** chip. `reduceMotion` turns off the movement and keeps the ring and dots static. In the Agents transcript with **Agent step viewer** off, the live work state is a compact pill with three neutral dots and, while a tool is running, its localized activity label and target; agent-authored feedback from `progress_update` appears above as a plain-text feed while the agent keeps executing. In channels, the active responder avatars sit next to the same dots while the assistant message avatar remains for identity.

### 5.1 Catalog and management pages

The Apps page is the design reference for every catalog/management surface shown in the center column: Apps, Plugins, Skills, Library and the agent roster, in all three layouts. These pages use the full width left after the sidebar and chrome, with local width limits only for reading-focused content. `src/components/layout/CatalogPage.tsx` is the shared implementation of this pattern:

- One 40px `LayoutTopRow` per page: layout-aware back action, accent icon, `text-[13px] font-semibold` title and a compact count pill; page actions sit before the global chrome cluster. No page adds a second header row.
- Scrollable body with `px-6 py-5` and a full-width, `min-w-0` content wrapper (`gap-4` or `gap-6`).
- One full-width search input (`pl-9`, 16px icon) plus optional spinner, status badge and page tools (refresh, sort, grid/list toggle, upload, install). No separate toolbar header.
- Titled sections with an 11px count and a 1px `bg-border` divider; tabs stay inside the content column.
- `grid gap-2 md:grid-cols-2` lists of compact tiles: `rounded-lg bg-surface px-3 py-2.5`, 32px `rounded-md` glyph, 13px medium title, 11px muted description, Badge status and trailing actions, with `hover:bg-surface-hover/60` and a visible focus ring.
- Shared notice and empty-state panels (`bg-surface`, `danger-soft`, `warning-soft`) replace ad-hoc banners; recovery CTAs keep their existing i18n labels.

Chat, Code and Agents mount the same shared views (Library exists only in Chat). Agent-specific catalog/management pages keep `AgentTopBar` as their only chrome row and follow the same padding, width, radius and typography tokens for cards and lists. The Equipe page (`TeamView`), its template gallery (`AgentTemplateGallery`) and the templates/AI builder dialogs follow the same Clesson catalog recipe: flat `background` canvas, `.ui-card` header/roster/template cards, `.ui-info-card` loading/error/empty/notice states, and accent wash plus left rail (no persistent `ring`) for pinned or selected items. The Overview dashboard (`AgentOverviewView`) joins the same Clesson surface language: flat `background` canvas, `.ui-card` header/clock/stat/section cards and `.ui-info-card` loading/error panels; inline empty states are tonal wells inside the sections. The Routines page (`AgentRoutinesView`), its hosted Playbooks section (`AgentPlaybooksView`) and the routine runs dialog follow the same dashboard recipe: flat canvas, `.ui-card` header/calendar/list/playbooks cards, tonal rows and wells, and `.ui-info-card` loading/error states. Working surfaces (conversation, diffs, files, terminal, GitHub lists) keep their own compact tool layout.
## 6. Conversation states

### 6.1 Welcome (empty)

- Centered `max-w-2xl` column over a subtle masked dot grid (`.agent-grid`, `aria-hidden`, non-interactive) — no ambient radial washes, blobs or glow layers; it fills the empty chat pane and disappears once the conversation starts.
- Unframed hero: 64px brand mark, 32px title “Como posso ajudar?” and a muted subtitle (no halo or glow).
- Labelled “Sugestões” section (small accent `AgentIconTile` + 11px uppercase label) with a 2×2 grid of `.ui-card` suggestion buttons (accent `AgentIconTile`, title, short description, trailing `ArrowUpRight` that nudges on hover) that fill the composer; entry uses staggered `.agent-reveal` and hover uses `.agent-lift`, neutralized under reduced motion.
- Quiet shortcut pills below (`⌘K` commands, `⌘B` sidebar, `Enter` send) using the framed pill recipe.
- Plugin slots (`chat.welcome.suggestions`, `chat.welcome.actions`) and the `chat.welcome` style recipe keep their positions.
- The Agents empty-conversation / home welcome (`AgentWelcome`) shares the same flat recipe: full-width masked dot grid only (no ambient backdrop, blobs or halo), centered `max-w-2xl` column, unframed 64px transparent `AgentAvatar` button, 32px name, `role · department` and description, neutral model/usage pills plus optional accent workspace/permission pill, the primary gradient **New conversation** CTA with secondary **Main conversation** and ghost **Edit agent**, and a 2-up grid of `.ui-card` starter cards; recent threads keep the `AgentSurface` list.
- The Code layout empty state (`CodeWelcomeScreen`) shares the same dot-grid backdrop (no glow) and centered `max-w-2xl` column: unframed hero with the neutral-framed workspace tile, workspace/branch/dirty and path pills, a labelled 3-up grid of `.ui-card` suggestion cards, and the recent-workspace list in an `AgentSurface` with divider rows; the no-workspace state uses the shared primary CTA, a framed danger alert, and neutral notes.

### 6.2 User message

- Right-aligned `.ui-user-bubble` bubble (flat `user-bubble` fill, neutral inset border hairline, top highlight and theme elevation matching the Composer card — no accent gradient, accent hairline or glow) with `rounded-3xl rounded-tr-lg` and `px-4 py-2.5`, up to 80% wide.
- Attachments appear as chips above the text (type icon, truncated name, size).
- The inline editor uses `.ui-chat-edit-card` (surface with an accent focus ring). Hover actions live in a **borderless action dock** (`ChatActionDock`) with copy/edit, revealed on hover or `focus-within` and kept visible on coarse pointers; reduced motion keeps only the fade.

### 6.3 Assistant message

- Left-aligned, with no bubble (transparent background) and a 24px avatar (Zylara mark) at the upper left. In **Code** layout, the app avatar is omitted to keep the workbench focused on the task. While streaming, the assistant body has no vertical rail or outline; awaiting/retry states use a live capsule (`.ui-chat-capsule[data-live='true']`) with the standard circular spinner (`Spinner`) plus the existing status copy. In the **Agents** layout with the **Agent step viewer** off, those live capsules are suppressed in favor of the three-dot working pill and its plain-text `progress_update` feedback feed.
- **Full Markdown** (contract in `docs/MARKDOWN.md`): CommonMark (ATX/setext h1–h6 headings, paragraphs, nested block quotes, ordered/unordered/nested lists, fenced and indented code, thematic breaks, links, images, hard line breaks, escapes) + GFM (aligned tables in a scrollable wrapper, read-only task lists, strikethrough, autolinks, footnotes) + app extensions (inline/display KaTeX, Mermaid, `chart`/`html`/`svg` fences, `ui` blocks, code with a language header and copy button). GitHub alerts (`> [!NOTE]` etc.) use theme color tokens, a Lucide icon, and pt-BR labels. Raw HTML is allowed only in the safe subset (e.g., `br`, `kbd`, `mark`, `sup`, `sub`, `details`/`summary`, `abbr`) and is always sanitized — no scripts, inline styles, iframes, or handlers. The prose follows the Clesson visual language (`docs/MARKDOWN.md` §11): tonal surfaces with inset hairlines for tables and `details`, borderless inline code, gradient `hr`, tonal alert glyphs without boxes, and reduced-motion-safe feedback transitions.
- **Markdown safety and resilience**: external links and `mailto:` open in the default browser/app (never in the webview); internal footnote anchors scroll within the message; images use `alt` and show “Imagem indisponível” when loading fails or the source is unsafe; unsafe URLs are not clickable.
- **Agent steps (thinking space)**: one collapsible block above the response, replacing the old tool cards. In the **Agents** layout this detailed timeline is opt-in through **Settings → General → Agent step viewer** (off by default); when off, no step/work block is rendered and the transcript shows only progress feedback, narration and the working dots described below. The `progress_update` meta-tool is separate from this timeline: its calls stay in `toolCalls` for replay but are filtered from work groups, counts and rows, and their messages render as plain-text feedback. Its header is a `.ui-chat-capsule` with a fill-free icon slot (`ChatIconTile`, glyph tinted by tone without any background tile), a live pulse + standard circular spinner while the agent works (localized labels such as “Pensando…” and “Executando ferramentas…”), a live timer, and the total when complete (“Pensou por 10s”; in **Code**, “Trabalhou por 10s”, because turn time includes tools there; if reasoning is not exposed, “N passos”). Expanded, a timeline interleaves reasoning blocks (each is a collapsible “Pensou” row, closed by default like tool rows; expanding reveals that step's Markdown) with one row per activity, in chronological order: “Encontrou 8 páginas web” (plus source-domain avatars), “Leu 3 páginas” (plus `.ui-chat-source-chip` page pills that open in the browser), “Criou 2 arquivos” (plus filename chips), “Encontrou 3 artefatos” (library search), “Leu o artefato `relatorio.pdf`” (plus chips for files read), and “Validou a interface”. Each row shows a spinner while running, the tool icon when complete, and a `danger` message on errors. The panel opens automatically during streaming and collapses when the response starts arriving. When **Raciocínio recolhido por padrão** (Settings → General) is enabled, it starts closed and does not open automatically; the user controls expansion. In **Chat**, the default view is compact: the header summarizes actions by family (“Executou N comandos, leu N arquivos, pesquisou N vezes e usou N outras ferramentas”) and the body is a scrollable list with one row per action (collapsible reasoning and one row per tool call), capped at `max-h-80` during streaming too. The list opens at the latest step and follows execution at the bottom while the user stays there; scrolling up stops following, and returning to the bottom resumes it. The detailed timeline described above — grouped summaries, domains, pages, file chips, and per-call details — is available by enabling **Agent step viewer** in Settings → General (it controls the detailed timeline in Chat and restores it in Agents). Model reasoning renders as **full Markdown** (the same contract and sanitization as `docs/MARKDOWN.md` `4): each step arrives as Markdown and uses a compact, subdued renderer (13px, `foreground-muted`, tighter vertical rhythm). Headings, lists, tables, copyable code, math, links, and alerts also work in Thinking. Layout differences remain: in **Chat**, web/skill/artifact tools appear as grouped summaries (domains, pages, file chips); in **Code**, each harness call has one row (verb + target + status/exit/duration + on-demand diff/output), with the same Markdown reasoning in both.
- **Intermediate responses (Code and Agents layouts)**: when the model narrates between steps (`trace[].text`), the transcript no longer has a single block. Each intermediate narration appears as normal Markdown in the message body, and the following work (reasoning + calls until the next narration) becomes a collapsible **activity row**. While running, the row uses the same compact format: **“Trabalhando por X”** with the turn clock and a one-line preview of what the agent is doing — “<comando>”, “<path>”, or “<trecho do raciocínio>” — with the activity icon/spinner, live pulse + circular spinner, and truncated snippet. When complete, it becomes **“Trabalhou por X”** — the segment duration, and on the final segment the total turn duration, formatted in seconds/minutes/hours (`2 min 5s`, `1 h 30 min`). Segment time adds model time from every step (including reasoning) to tool execution time. The final segment never shows less than the sum of its parts; while the final response is still arriving (backend `usage` closes only at the end of the turn), it uses the turn clock — the total never drops to tool time alone. Rows inside it include `Raciocínio Ns` (collapsible, with step Markdown) and the same `ToolCallRow` tool rows. All execution rows, including the current one, start closed during streaming and after the turn; expansion is manual and persists until the turn ends. Expanded details are capped at `max-h-80` and scroll during streaming, as in compact Chat view. They open at the latest step and follow execution at the bottom while the user remains there; scrolling up stops following, and returning to the bottom resumes it. The final response remains below the timeline. Turns without intermediate narration and older messages (`trace` without `text`) also use this compact row, including the first turn action, which previously opened the detailed timeline. **Chat** always keeps a single block. In the **Agents** layout, when **Agent step viewer** is off (default), neither the activity row nor its expanded rows are rendered: each narration remains as normal Markdown, `progress_update` messages appear as a muted plain-text feed (no tool row, counter or Markdown export), and while the agent is working without answer text streaming a compact pill with three neutral `md` dots (`AgentActivityDots`, status `Trabalhando…`, static under reduced motion) is shown together with the current running tool label/target. The prompt requires `progress_update` in the same tool batch as the next work call and forbids normal assistant text as an interim update; the harness acknowledges it first and continues the loop. In **Code** (and in Agents with the step viewer on), the activity-row behavior above applies while `progress_update` stays filtered from the technical rows; in channels, the shared dots sit beside the active responder avatars.
- **Citations**: inline source chips (`.ui-chat-source-chip`: tonal domain tile, truncated title, borderless, 32px target) open in the browser. Up to 2 chips are visible; additional sources become a **+ N fontes** button that opens the side panel with the full conversation source list (no inline expansion). The panel header uses a `ChatIconTile`, each row is a `.ui-chat-source-card`, and the empty state is an inset `.ui-chat-panel`. This is available in **Chat** and **Agents**; **Code** shows neither chips nor the source panel.
- **Artifacts**: compact cards (type tile — including audio, video, and compressed files in v1.5 —, truncated name, “type · size”, and the existing **Abrir** and **Salvar como…** buttons), in a grid of up to two columns. When a turn creates more than 4 files, Chat shows the first 4 and a **+ Ver todos (N)** button that opens the side panel with the complete list of generated artifacts; clicking a card opens its preview in the panel. The list updates live from `artifact_created` events and is reconciled with the backend at the end of the turn/on conversation reopen (canonical creation order), with no orphaned or duplicated cards.
- **Turn close-out (Code layout only)**: after each turn, the response ends with a summary card. It has the title **N arquivos alterados**, totals `+N −M` (success/danger, `tabular-nums`), one row per file (colored type icon, truncated path, and `+N −M`), and, above 4 files, a **Todos os N arquivos** / **Mostrar menos** button (`aria-expanded`/`aria-controls`, 150ms chevron). Clicking a row opens that file's diff in a central tab, as in the Changes panel. It uses the patch persisted from the turn's last edit; if missing, the tab fetches the file diff. The card is derived from file edits already persisted for the turn (the `file_change` presentations from `write_file`/`edit_file`), so it remains visible when reopening the conversation; it does not appear during streaming or in Chat. Turn time/tokens remain in the “Thinking” header (“Trabalhou por Xs”). Contract and data: `docs/goals/code-harness/WORKBENCH.md` `5.1. Visually it follows the chat transcript pattern: a transparent, borderless `.ui-chat-panel` entry with a fill-free `ChatIconTile` (`FileDiff`), flat rows with accent-soft hover tint and `focus-visible` ring, no fill/divider/shadow, and the same borderless expand control.
- **Generative UI**: rendered inline in the Markdown flow in the three layouts (Chat, Code and Agents), using the Clesson-derived GenUI visual system (tokens, typography, and chat radii; §16). Interactive blocks (`actions`, `tabs`, `reveal`) follow their own UI/UX rules — see `docs/GENUI.md` and `16.
- Message footer (`ChatActionDock`, hover/focus): copy, regenerate, feedback (visual like/dislike), model used, and tokens (when `showTokenUsage` is enabled).
- Streaming: an `accent` caret blinks after the final character.
- **Fenced code**: transparent, borderless code card with a tonal language tile, mono label, pill copy action with check feedback, and `aria-hidden` line numbers; copying always sends only the source. Raw literal `<pre>` HTML from Markdown uses the same borderless surface.
- **Transcript events**: compaction, goal rounds and model switches share `TranscriptDivider` (`ChatPrimitives.tsx`) — fading rail lines (`.ui-chat-divider-line`) around a borderless capsule (`.ui-chat-divider-capsule`) with a tonal tile, optional spinner, semantic tone and full accessible label/title. **Queue tray** above the composer uses `.ui-chat-queue-tray` with numbered item cards and a 2px `ui-progress-accent` bar while a turn is running; the jump-to-latest button uses `.ui-chat-jump`; loading uses the `.ui-chat-skeleton` shimmer matching the message anatomy.

### 6.4 Errors

- A `.ui-chat-alert` `danger` card with a fill-free `ChatIconTile`, the title “Não foi possível concluir”, a short technical message, and a “Tentar novamente” button. Turn-level warnings (`.ui-chat-alert`, warning tone; credential errors use danger) reuse the same frame with their existing CTAs/dismiss.
- Key errors include a CTA to open Settings → Providers.
- Sonner toasts show asynchronous failures in the bottom-right corner.

### 6.5 Cancellation

- During streaming, a running orbit surrounds the entire composer (continuous accent track + long-tailed light comet). With reduced motion, the perimeter becomes a static accent line; the send button becomes a square “parar” control.
- The partial message remains with the “Cancelado” badge inside a compact capsule; incomplete turns use the same capsule with the warning badge and the resume action.

### 6.6 Chat transcript surfaces (Clesson)

- **Reusable primitives** (`src/components/chat/ChatPrimitives.tsx`, recipes in `chatStyles.ts`): `ChatIconTile` (xs/sm/md fill-free icon slots: only the glyph is tinted by tone, with no background tile or border; decorative by default, `decorative={false}` for meaningful media such as connected app logos), `ChatActionDock` (borderless action dock under messages) and `TranscriptDivider` (shared separator/status frame). Live/running indicators use the standard circular `Spinner` (`LoaderCircle` with `animate-spin`). Geometry stays in Tailwind utilities; colors, glows and keyframes live in token-driven `.ui-chat-*` utilities in `src/styles/globals.css`.
- **Thinking, tools and execution**: thinking headers and tool/activity rows use `.ui-chat-capsule` (`data-live='true'` for running, `data-tone='danger'` for errors); expanded reasoning, command output, diffs and subagent summaries use `.ui-chat-panel` (borderless and transparent; nested content inside a panel never adds another card surface). A delegated subagent row wraps its capsule header, summary panel and expanded details in `.ui-chat-subagent-card`: the default button-capsule surface (translucent `surface-hover`, top highlight and inset hairline) with `data-state` tones — `running` uses accent wash/hairline/glow (`accent`, `accent-soft`, `ui-accent-shadow-strong`), `done`/`cancelled` keep the neutral button recipe, and `error` uses danger wash/hairline/glow (`danger`, `danger-soft`). The summary meta shows compact token counts, the catalog model name and a localized effort chip. There is no vertical streaming rail beside the assistant turn.
- **Transparent, borderless transcript surfaces**: capsules, panels, dividers, code cards, the queue tray, source chips/cards, system notes and the action dock have **no background fill and no border/hairline at rest** (the framed `.ui-chat-subagent-card` row is the scoped exception), so the chat canvas shows through as before. Hierarchy and the current look come from tone-tinted glyphs, spacing, radii, typography and motion; only hover/focus states add transient tint (a live capsule uses an accent-colored icon and spinner, with no fill, border, tile background or shadow). Semantic or floating surfaces (alerts, inline editor, jump button, skeletons) keep their own fill without an inset outline; the user bubble keeps its own fill with the neutral Composer-style hairline and elevation.
- **Reading column**: prose remains unframed (`Markdown` contract unchanged); animated live labels use a subtle opacity pulse (`chat-live-pulse`), never gradient text. Headers, messages and meta keep the existing copy, roles, plugin slots and i18n keys.
- **Guardrails**: every `.ui-chat-*` utility derives colors from semantic tokens (`var()`/`color-mix`), avoids pointer-tracking spotlights, and is covered by the design-system test and `design-borders.test.ts`. Transient `focus-visible` rings remain for keyboard accessibility. `reduceMotion`/`prefers-reduced-motion` remove transforms, live pulses, divider/panel entries and skeleton shimmer, keeping static color states and layout.

## 7. Composer (detail)

```
┌──────────────────────────────────────────────────────────────┐
│ [attachment chip ×] [mention chip ×]                         │
│ Textarea “Ask me anything…”                                  │
│ attach  [permission ▾]  [Plano] [Objetivo] [tarefas]         │
│                         [modelo ▾ | ✦ effort ▾]  [→]         │
└──────────────────────────────────────────────────────────────┘
```

- The card uses `.ui-composer-card`: tokenized surface gradient, top accent glint, theme radius, neutral inset hairline and elevation, with **no accent border/ring/glow around the card on `:focus-within`**. The textarea is 15px/1.5 with a 48px minimum, 200px maximum and `foreground-muted` placeholder. The toolbar splits into a left tool group (0.5 gap) and a right actions group (8px gap, wrap).
- Enter sends / Shift+Enter inserts a line break (configurable; Ctrl+Enter is an alternative).
- Send button: 34px circle using `ui-composer-send` + the shared primary variant (`.ui-btn-primary`: token-derived `accent` → `accent-hover` gradient, `accent-foreground` icon, token glow) when enabled; when disabled it uses only `accent` mixed with `surface-hover`, a muted foreground icon and no glow. `ArrowUp` is 18px; it is disabled when empty and changes to `Square` (stop) during streaming. Hover lifts 1px and scales to 1.06; press scales to 0.92; disabled and reduced-motion states remove transform/background movement.
- **Composer controls** (`.ui-composer-tool`): 32px high, 8px theme radius, 13px semibold muted text; hover becomes `accent-soft` + `foreground`, active/`aria-pressed` becomes `accent-soft` + `accent`, press scales to 0.94 with a 150ms ease-out-soft transition; focus-visible gets the accent ring; disabled fades; reduced motion removes the press transform. Icon-only controls are 32px wide (`w-8 px-0`). Mode chips (`.ui-composer-chip`) are 32px pills with inset border, `accent-soft`/`accent` when active and hover accent; attachment/mention chips use an inset border hairline and accent hover hairline.
- Attach: native file picker (`@tauri-apps/plugin-dialog`), with drag and drop on the window too; the 32px `.ui-composer-tool` icon button shows a spinner while picking.
- **Chat tool toggles**: `Busca web` and `Criar arquivos` on/off (accent-soft + accent when on), **icon only**; `aria-label`/`title` keep the full label. In Code layout, these controls give way to the **session controls** (below).
- **Code variant**: the same control row replaces tool toggles with **session controls** — a **permission-mode chip** (`Leitura`/`Revisar`/`Editar`/`Autônomo`; new sessions inherit the default from Settings → Tools → Code sessions, initially **Autônomo**; menu explains each mode and updates optimistically with rollback) and an **icon-only Plan toggle** (`aria-pressed`; accent-soft when active). With Plan enabled, the field shows an **accent chip with an icon and “Plano” label** (`aria-label="Desativar modo Plano"` and tooltip) in the chip area beside `/goal`; clicking it disables the mode. The **goal button** follows the same pattern: toggles the `/goal` chip (accent and `aria-pressed` when armed; clicking the chip disables the intent) and opens the goal popover when a persistent goal exists. The goal status pill uses semantic `warning-soft`/`danger-soft`/`success-soft`/`accent-soft` tones with inset tone styling. These controls sit beside the attachment button, before the model picker. `Busca web`/`Criar arquivos` remain in the Chat composer and Settings → Tools.
- **In Agents layout**, the composer pill shows the persona/thread route and opens the same popover. Before the first message, it edits the persona's model and syncs the empty thread; after the first send, a lock freezes the model (`✦` still adjusts reasoning). Chat cache indicators do not appear in this layout (in the composer or the header context meter). **Session controls are also available on the home page before a thread exists**, as in Code: the permission chip sets the persona default (inherited by the new thread), and the Plan toggle arms intent in the home draft, applied on first send. The goal button and Plan/tasks popover are available, but no plan or tasks appear until the thread exists.
- **Model selector** (in the chat composer): a single grouped Clesson `.tkm` switcher — **borderless** container with `background` fill, theme radius and 3px padding, no focus ring and **no divider** — holding two 30px segments (28px in compact): ① 22px model brand glyph (LobeHub, monochrome, tinted by tokens, subtle inset ring) + **bold** model name; ② `Sparkles` in accent + medium reasoning label (e.g., “Alto”). Hover/open segments become `accent-soft` + `accent` and the chevron rotates 180° on the open stage. The name truncates at **144px** (`max-w-36`; 96px compact), and the reasoning label at **128px** (`max-w-32`); full text stays in `aria-label`/`title`. The composer control row is a **container query**: below **42rem** composer width, both labels disappear and the switcher shows only icons (glyph + ✦, with lock/chevrons); the Code **permission chip** follows the same rule (shield only). The switcher opens a **two-step popover** upward, right-aligned (8px offset): the model list (auto-focused `.in`-style search field, provider selector with hairline, Favorites + families, rows with rounded-xl accent-soft active/selected states and accent check), then, after choosing a model, the same surface switches to **reasoning modes** (Off / effort / budget), with a description for each, accent-soft active rows and a back button; the optional level slider uses a compact token-colored track/thumb card with inset hairline and focus ring. **Model details** (context, cost, protocol, capabilities, favorite action) appear in a **floating bubble beside the popover**, like a tooltip, with `shadow-popover`, inset hairline and theme radius. It appears on hover or keyboard navigation and never shifts the layout. Segment ② opens directly to the reasoning step; models without reasoning controls show a disabled segment (“Padrão”). The popover search queries both providers. The **“Ver todos os modelos…”** item in the footer opens the **full model picker** (dialog); there is no extra button in the chat UI.
- **Brand icons**: each model avatar (pill, popover list, details bubble, and dialog) uses official [LobeHub Icons](https://icons.lobehub.com) glyphs (`@lobehub/icons-static-svg`, MIT) in monochrome, tinted by the family color token. Families without an official brand use the name's initials. Mapping, decision, and license: `docs/MODEL_ICONS.md`.
- **Model locking**: in **Chat**, the model locks after the first send (lock on the pill with an explanation when clicked); switching mid-conversation would mix answers from different models and invalidate reasoning replay. In **Code** layout, native or shared Code sessions can change model/provider **between turns**: the choice is a session property and is persisted immediately (`set_conversation_model`) without changing the default model for new conversations. Older answers keep the model that produced them (neutral history), and the transcript marks the point with the “Modelo alterado para …” divider. During streaming, the selector remains locked in both layouts (“Aguarde a resposta atual terminar”). The **reasoning mode remains adjustable** through segment ✦ in every case. “Novo chat”/“Novo agente” return to the configured default model; when opening an existing conversation, the selector reflects the pair persisted for that session.
- **Execution indicator**: while a turn is running, the entire composer perimeter becomes a subtle accent track traveled by a long-tailed light comet (a 1px line close to the edge that does not interfere with the text field). Both layouts use the same track; with reduced motion, the perimeter becomes a static accent line.
- Footer hint: “Zylara pode cometer erros. Verifique informações importantes.” (11–12px, muted).

## 8. Model Picker (full dialog)

> The default path is the pill with the two-step popover (DESIGN `7). This
> dialog is the advanced mode, opened by “Ver todos os modelos…” at the bottom of the list.

- 760px wide, 580px tall, `rounded-2xl`, with `max-w`/`max-h` for small windows (minimum window: 900×620).
- Header: “Selecionar modelo” title, short description, global search across providers (40px `.in`-style field with transparent → border hover → accent focus hairline), and filter chips — Favorites, Vision, Reasoning, Free (`aria-pressed`) — with the model count. Filter chips follow the `.fc` pattern: 32px pills with inset border hairline; active chips use `accent-soft`, `accent` text and an accent ring.
- Provider selector `OpenCode Go` / `OpenCode Zen` / `OpenAI (ChatGPT)` / `Anthropic` (dropdown `.in.dds`-style with hairline and accent hover) with status dots (key or connected account; tooltip shows origin/state). With an active search, it becomes “Todos os provedores” and groups become “Go · Claude”, “Zen · Claude”, “ChatGPT · GPT”, “Anthropic · Claude”, etc. `estimated` models (account-only) have their own badge; with an active ChatGPT plan, per-token pricing becomes “Incluído no seu plano ChatGPT” + “Gerenciar uso”.
- Model list grouped by family (favorites first, “Outros” last) with compact uppercase group headers. Each row is `rounded-xl` with accent-soft active/selected states and an accent check: brand glyph (LobeHub, monochrome, token-tinted), name, badges (Free/Vision/Reasoning/Preview), context, price, a check on the current model, and a favorite star (visible on hover/focus).
- Right column (300px): model identity (name, provider, id), badges, description, specifications (context, max output, cost, protocol, input, knowledge, release), status note (unavailable/preview/free) as token pills with inset semantic rings, missing-key/account notices with semantic soft fill + inset hairline and “Configurar”, and a **reasoning-mode selector** (segmented Off + effort; compact token-colored slider + inset card for `budget_tokens`, with focus ring on the card and reduced-motion-aware transitions).
- Interaction: click = preview; double-click, Enter in search, or “Usar este modelo” = confirm. Arrow keys/Home/End navigate and update the preview. Esc clears search before closing.
- Fixed footer with keyboard hints (↑↓, ↵, Esc), an “Em uso” badge, and an “Usar este modelo” button.
- Unavailable models are disabled with a reason; state is remounted on every open.
- When the model is locked, the dialog shows a compact notice with the active model and a hint to adjust reasoning with ✦ instead of showing the selector. Copy follows the reason: in Chat with an existing conversation, the lock is permanent; during streaming (any layout, including a Code session), show “Aguarde a resposta atual terminar” — a permanent lock takes precedence when both apply.

## 9. Settings (dialog)

A 224px vertical rail with four labeled groups and scrollable content on the right. The rail follows the shared Clesson sidebar recipe (`.ui-sidebar`): 12px gutter, 36px `rounded-2xl` rows (`TabsTrigger variant="sidebar"` with `ui-sidebar-row`), the active `ui-nav-active` tab using the accent wash without the left-edge rail indicator, `ui-sidebar-nav-icon` icons with hover nudge/active glow, sentence-case 11px group labels and a `.ui-sidebar-footer` hairline above the Close button. Order and labels are in `src/lib/settingsTabs.ts` (`SETTINGS_TAB_GROUPS`); plugin tabs go under Extensions:

- **Appearance and language**: General, Themes, Terminal, Editor.
- **Assistant and agents**: Providers, Model & context, Instructions, Tools, Agents.
- **Extensions**: Plugins, Plugin interface, plugin-contributed tabs.
- **System and data**: Data, Updates, Experimental, About.

Option groups are named within dense pages (`SettingsGroupLabel`) without hiding controls. Editor and Providers keep their content unchanged.

1. **General**: language, font size, visible layouts, send with Enter/Ctrl+Enter, show token usage, collapse reasoning by default, agent step viewer, and, under **App behavior**, reduce motion and keep the app in the tray.
2. **Themes**: installed-theme manager (gallery with color previews, apply, install a `.zip` package, reload, open folder, and remove) plus Light/Dark/System selection. Includes built-in Zylara, Aurora, Cursor, Ember, Grove, Nebula, Nocturne, and Phosphor themes; built-in themes cannot be removed.
   - **Editor** (under Appearance and language; unchanged): preferences for the editor and Code layout viewer. **Appearance**: palette (follow app or force light/dark), font family, size, ligatures, syntax highlighting. **Reading**: line height, tab width, line numbers, and wrapping (wrapping remains in `uiStore` and can also be toggled in the editor bar). **Indentation**: spaces instead of tabs, detect file indentation, auto-indent on Enter, auto-close brackets/quotes. **Saving**: autosave (off / after a pause with 200ms–10s delay / on blur), trim trailing whitespace, ensure final newline. Ends with **Restore editor defaults**. Preferences live in `settings.json` (clamping/normalization mirrored in `src/lib/editorSettings.ts` and `config.rs`).
3. **Providers**: a single **Popular providers** card with dividers. Each row has a brand glyph (LobeHub monochrome from the already-used `@lobehub/icons-static-svg` package — MIT — with initials as fallback), name + **Recommended** badge on the default provider (OpenCode Go), short catalog description, status badge (Configured/environment variable/OpenCode CLI/ChatGPT plan/Pending/Session expired), and a **Connect** (`+`) or **Manage** (settings icon) button that opens the setup modal. Below the list, **See more providers** opens a modal for providers outside the popular group — currently the catalog's 21 API-key providers, grouped by category with search at the top. New providers appear there automatically, with the same Connect button. The `Connect/Manage <provider>` modal: API-key providers show a masked field (provider label + placeholder), **Continue**, console link, saved-key summary (origin, masked value, `env`), **Remove**, **Test connection**, and catalog notes. OpenAI shows **Continue with ChatGPT** (official OAuth without an API key), states (pending/cancel/open again/copy link), an explicit notice with details when the system opener cannot launch the browser, and the connected account with email + **ChatGPT plan** badge + **Manage usage** + **Sign out** + details (masked client/host, scopes, 1h expiration), **Enable plan usage** if the scope was not granted, and `sk-…` API key as an alternative. Anthropic (`sk-ant-…`, console `platform.claude.com/settings/keys`) and Google Gemini (`AIza…`, `aistudio.google.com/apikey`) use API keys only, without OAuth. Corrupted secrets show a banner with “Open data folder”.
4. **Model & context**: provider + model + default reasoning mode (while a conversation is in progress, changes here apply only to new conversations); under **Context**, the automatic compaction threshold (50–90%, default 85%).
5. **System instructions**: custom prompt textarea (placeholder shows the default), character counter.
6. **Tools**: under **Assistant capabilities**, web search (on/off), file creation (on/off), maximum agent steps (1–1000, default 64); under **Execution and cache**, code execution (opt-in + timeout), prompt cache, and command sandbox; under **Code workbench**, **Code sessions** (default permission mode for new Code sessions — Read-only/Review/Edit/Autonomous, default **Autonomous** — and where file diffs open), code environment, and skills. Agents uses **Global settings** and **Access and security** groups.
7. **Data**: open data folder, export all conversations, clear all data (double confirmation).
8. **Updates**: current version, automatic check, status, manual check, verified download, and install (same state as the title-bar chip).
9. **About**: version, Tauri, catalog commits, project links.
10. **Experimental**: notice that these features are under development and switches for features with `stage: 'experimental'` in `src/lib/experiments.ts` (plugin platform, reasoning slider, ACP agents, and agent channels in the first batch). This is the only place to enable/disable the plugin platform; Plugins only links here. Each switch saves through `saveSettings` in `Settings.enabledExperimentalFeatures`, preserving legacy fields when present. To promote a feature to `stable`, change its `stage` in the registry and remove the consumer gate; the entry disappears from the tab and old overrides are ignored.

## 10. Command palette (⌘K / Ctrl+K)

> Full contract (audit, catalog, and decisions): `docs/COMMAND_PALETTE.md`.

- 640px overlay, top at about 9vh, scrollable list (max 420px), `surface-raised`
  background and the same design-system tokens.
- **Integrated sources**: local commands (capability-aware) and historical
  conversations (backend search by title/content, 160ms debounce, minimum 2
  characters, up to 5 results, normalized local fallback). In Agents, the same
  modal also includes personas (name/role/description/department) and threads
  for every persona. With an empty query, Chat/Code keep “Conversas recentes” →
  “Sugestões” → groups; Agents shows “Chats” → “Ações”. With a query, Agents
  combines personas and conversation/message results under “Chats”, with actions
  under “Ações”.
- **Tolerant search**: accent/case-insensitive, multi-token (AND), and fuzzy
  subsequence matching; matched text is highlighted with `<mark>`
  (`bg-accent-soft text-accent`). Results that match only in content show the
  “Conteúdo” badge.
- **Scopes**: `>` shows only actions/commands; `#` shows only conversations.
  In Agents, `#` includes agent personas and threads. The prefix is optional.
- **Keyboard**: ↑/↓ with wrap, Ctrl+N/P, Home/End, PageUp/PageDown, Enter executes,
  ⌘/Ctrl+Enter pins/unpins the active conversation (and keeps the palette open),
  Esc clears search first and then closes; ⌘K closes. No other global shortcut
  acts in the background while the palette is open. IME never triggers Enter.
- **Actions** that open another surface close the palette and schedule the effect
  for the next tick (return focus before opening the destination dialog). The
  footer shows contextual hints and a count (“N comandos · M conversas”, or, in
  Agents, “N chats · M ações”). Opening another persona's thread activates its
  owner first.
- **Accessibility**: combobox with `aria-activedescendant`, listbox groups with
  `role="group"`/`aria-labelledby`, options with `aria-selected`/`aria-label`,
  an `aria-live` region with the count, visible focus, and initial focus in the
  input.
- **Displayed shortcuts**: new chat (⌘N), settings (⌘,), sidebar (⌘B), focus the
  composer (⌘J). Contextual actions: stop/regenerate (streaming), clear
  attachments (pending), export/copy/pin (active conversation), skills (when
  enabled). In Agents layout, both the classic sidebar trigger and CompactRail
  action open this same modal without expanding or filtering the sidebar; Ctrl+K
  remains available.

## 11. Motion

| Element | Animation |
| --- | --- |
| New message | rise + fade 340ms (`--ease-swift`), matching the Clesson `up` entrance |
| Dialogs | fade + rise/scale 0.96→1 on entry (200ms `--ease-swift`), fade + scale 1→0.97 on exit (150ms) |
| Model-picker popover | fade + rise/scale 0.96→1 on entry (200ms `--ease-swift`), scale-out on exit (150ms) |
| Dropdown menus and tooltips | menus rise/scale in (200ms) and out (140ms); tooltips rise + fade in (180ms) and fade out (160ms) |
| Central views (Library, Skills, Code diff/file/terminal, etc.) | fade + 6px vertical shift on entry (180ms), fade on exit; the conversation stays mounted |
| Sidebar | width/translate 220ms ease-out-soft |
| Chat/Code/Agents sidebar rows | hover/press transitions 150–170ms; active rail enters with a 260ms `--ease-swift` scaleY fade and token glow; hovered navigation icons nudge up 1px; `reduceMotion` / `prefers-reduced-motion` removes the rail animation and transforms |
| Chat/Code selector | active pill slides between segments in 180ms ease-out-soft; with `reduceMotion`, only the color changes |
| Sidebar resizing | no transition while dragging (width follows the cursor); open/collapse takes 220ms |
| Artifact panel | 240ms slide-in when overlaid; Chat reflows immediately when docked |
| Sources panel | 240ms slide-in when overlaid (same motion as the artifact panel) |
| Side-panel resizing | no width transition while dragging; overlay slide-in/out takes 240ms |
| Thinking | text shimmer + brand pulse |
| Agent steps | header shimmer during streaming; timeline expands/collapses |
| Agent execution (composer) | a light comet orbits the composer perimeter over 5.6s to draw attention to the active state; with `reduceMotion`, the perimeter stays a static accent line |
| Step timeline | activity row fades in, spinner while running |
| Drag reordering (lists and tabs) | lifted item (scale 1.03) follows the cursor; destination line fades in; neighbors and dropped item interpolate to the new position in 180ms ease-out-soft |
| Agent surfaces | ambient backdrop blobs drift slowly (20–24s), cards/rows reveal with a 10px rise + fade (260ms), avatar halos pulse (4.8s), lift on hover (1px, 180ms); `prefers-reduced-motion` disables drift, reveal, halo and skeleton shimmer, keeping the static layout |
| Streaming caret | blink 1.1s |
| Tabs and segmented controls | `.ui-tabs-indicator` (420ms, neutral context-trigger pill — no accent wash or glow) and `.ui-segmented-indicator` (380ms) slide between triggers with measured geometry and `--ease-swift`; active tab icons pop (520ms) with no radial glow and hover icons lift 1px; the active panel enters from the swap direction (28px horizontal + 6px vertical + 5px blur, 380ms). Initial placement skips the slide transition; `reduceMotion`/`prefers-reduced-motion` disable the indicator, icon and panel animations, keeping state/color changes instant, and Radix keyboard behavior is unchanged |
| CompactRail items and rail tabs | the selected item paints the context-trigger surface (no sliding indicator) and its glyph takes accent + `tab-icon-pop` (520ms); hovered glyphs lift 1px and pressed glyphs scale to 0.9 while item boxes keep their size. `reduceMotion`/`prefers-reduced-motion` disable the pop and transforms |
| Selectable cards and dashboard tiles | tokenized hairline/elevation transitions; no cursor-following spotlight |
| Toggle and slider state | 150–200ms visual transition; value updates remain immediate and accessible |
| Cards | static surface gradient/glint only; **no background glow washes, radial light or blurred glow layers**; no continuous background animation |
| Progress | accent gradient shimmer while active; `reduceMotion`/`prefers-reduced-motion` keep a static gradient |
| Button hover | 120–150ms; non-primary buttons use `.ui-btn-motion` for a 1px lift and 0.97 press; the primary action also animates gradient background-position (450ms) with the same lift/press, both removed when disabled or under reduced motion |
| Composer tools and send | `.ui-composer-tool`/`.ui-composer-chip` transition color/background in 160ms and press to 0.94 in 150ms; the 34px send button lifts 1px + scales to 1.06 on hover and 0.92 on press; chevrons rotate 180° in 150ms; the slider thumb/track transition in 150ms. `html.reduce-motion` and `prefers-reduced-motion` neutralize every transform while keeping the color states |
| Chat transcript surfaces | Message entry uses the shared 340ms rise/scale (`--ease-swift`); action docks fade + rise 4px in 200ms on hover/focus-within; `.ui-chat-capsule` hover/press transitions run 160–200ms; expanded `.ui-chat-panel` enters in 180ms; `TranscriptDivider` enters in 260ms; live states use the standard circular `Spinner` (`animate-spin`), a 1.8s label opacity pulse, 1.7s skeleton shimmer and a 2px queue progress shimmer. `reduceMotion`/`prefers-reduced-motion` disable transforms, pulses, divider/panel entries and shimmer while keeping color states and layout |
| Generative UI (`.genui-*`) | Surface-specific entrance reveal (Chat 260ms/8px, Code 190ms/4px, Agents 300ms/10px with stagger), one-shot card glint (680ms), hover lift/press (180ms), option check pop (240ms), segmented indicator slide (380ms), reveal body (220ms) and 3D flashcard flip (280ms); quiz/carousel/walkthrough panels enter direction-aware (220ms); SVG charts draw/grow/pop once on mount (320–560ms, staggered via `--genui-index`); live status dots pulse softly (2.2s) with a static equivalent. `html.reduce-motion` and `prefers-reduced-motion` remove every animation, transform and loop while keeping final states |

With `reduceMotion` (setting or media query), remove transforms and shimmer; keep
only fades. The setting adds `html.reduce-motion`, which also disables CSS
animations. Together with `prefers-reduced-motion`, it covers dialogs, panels,
and reordering.

## 12. Accessibility

- Every icon button has an `aria-label`; tooltips appear on hover/focus.
- Radix dialogs (focus trap, Escape, `aria-labelledby`).
- Messages use `aria-live="polite"` during streaming (log role).
- Minimum contrast 4.5:1 for normal text; placeholders ≥3:1.
- Touch targets ≥32px; visible focus with an `accent` ring.
- Full keyboard navigation: composer, list, sidebar, dialogs.
- Resizable sidebar: focusable divider (`role="separator"`, `aria-orientation="vertical"`, `aria-valuenow/min/max`); ←/→ move by 16px, Home/End go to limits, double-click restores 272px; `col-resize` cursor and visible hover/focus/drag feedback.
- Resizable right panels (artifacts/sources): same accessible divider on the left edge (360–900px, ←/→ move by 16px, Home/End go to limits, double-click restores 480px), sharing a persisted width between both panels. The mode button (dock/undock panel) uses `aria-pressed` and is disabled when the window cannot fit docked mode.
- Model selector: combobox + listbox with `aria-activedescendant`; search receives focus on open; arrows/Home/End/Enter/Esc; groups have `aria-label`; favorites have `aria-pressed`; unavailable models have `aria-disabled`; focus returns to the pill on close.
- Library page: each card is a button with an accessible name (name + type + source); icon buttons have `aria-label` (favorite, action menu, upload files, clear search, grid/list); filter pills form a radio group (`role`/`aria-checked`) with visible focus. The preview dialog uses Radix (focus trap, Esc), deletion asks for inline confirmation, and Esc returns to chat.

## 13. Responsive

- < 1024px: sidebar becomes an overlay drawer with a backdrop.
- < 768px: more compact composer; tool toggles are icon-only at every width.
- Composer uses **container queries** (the control row's own width, not the
  window width): below **42rem**, the model name and reasoning label disappear
  (glyph + ✦ remain), and the Code permission chip shows only the shield.
  While the queue/send-now actions are on the row (`data-composer-queue`, draft
  during streaming), they add ~5rem to the right group, so the labels collapse
  below **52rem** instead to keep the toolbar on a single line.
  `aria-label`/`title` preserve the full text. This also responds when the
  right panel or artifact panel narrows the conversation.
- Artifact panel: in overlay mode it occupies up to `92vw` on small screens
  (sheet); docked mode is available only in windows ≥1120px.
- Right panel: maximum width is reclamped in real time (overlay ≤ `92vw`;
  docked ≤ window − sidebar − 480px for chat). Below 1120px window width,
  docked mode automatically falls back to overlay (the preference is saved and
  takes effect again when the window grows). The resize handle uses this
  dynamic limit, and the window can be resized while the panel is open without
  overflow.
- Code mode: sidebar becomes the same drawer below 1024px; the Files/Changes
  panel renders only from 1120px upward (the header button is disabled with the
  hint “Aumente a janela…” and conversation width stays ≥480px). The layout
  selector stays in the sidebar footer, never in the chrome band. In the 40px
  band, below 1024px the app icon and sidebar button move to the center chrome
  row (the drawer uses the close button), `UpdateChip` becomes icon-only, and
  plugin actions are limited to `28vw`. Titles truncate before global actions,
  and window controls never shrink (100px reserved in every row occupying the
  corner, with or without a docked right panel).
- Update chip: full text from 1024px; below that, icon + chevron only
  (`aria-label`/tooltip retains the version and stage). The 360px popover uses
  `collisionPadding` so it stays inside 900px windows.

## 14. Microcopy (pt-BR)

The following are literal pt-BR interface strings; they are kept as product copy.

- Novo chat, Buscar conversas, Configurações, Modelo padrão, Modo de pensamento, Buscar modelos…, Limpar busca, Usar este modelo, Configurar, Modelo bloqueado nesta conversa, Aguarde a resposta atual terminar, A troca de modelo fica disponível quando a resposta atual terminar, Troca de modelo indisponível durante a resposta, Modelo da sessão alterado, As próximas respostas usarão {nome}., Modelo alterado para {nome}., A conversa atual já foi iniciada. As alterações abaixo valem apenas para as próximas conversas., Anexar arquivos, Busca web, Criar arquivos, Pensando…, Executando ferramentas…, Pensou por 10s, Encontrou 8 páginas web, Leu 3 páginas, Criou 2 arquivos, Pesquisando nos artefatos…, Encontrou 3 artefatos, Nenhum artefato encontrado, Lendo o artefato relatorio.pdf…, Leu o artefato relatorio.pdf, Não foi possível ler o artefato, Validou a interface, Parar, Copiar, Regenerar, Artefatos, Ver lista de artefatos, Ver todos (N), Nenhum artefato nesta conversa, Fontes, Nenhuma fonte nesta conversa, Abre no navegador padrão, Salvar como…, Abrir, Excluir, Fixar, Renomear, Exportar, Limpar dados.
- Prévia de artefatos (v1.5): Controles da imagem, Ajustar à janela, Tamanho real, Aumentar/Diminuir zoom, Documento, Código, Árvore, Quebrar linhas, Rolagem horizontal, Primeiros N bytes, Mostrando X de Y entradas, Carregando prévia…, Tentar novamente, “Arquivo grande demais para reprodução inline; use Abrir/Salvar”, “Formato sem prévia no visualizador”.
- Prévia de skill (dialog da gestão de skills): Visualizar skill, Carregando conteúdo da skill…, Não foi possível carregar o conteúdo da skill, Tentar novamente, “Esta skill não tem instruções.”, Documento, Código.
- Painel lateral direito: Fixar painel ao lado do chat, Soltar painel sobre o chat, Aumente a janela para fixar o painel, Redimensionar painel de artefatos/fontes.
- Biblioteca: Biblioteca, Voltar ao chat, Pesquisar na biblioteca, Limpar busca, Enviar arquivos, Enviando arquivos…, N arquivo(s) enviado(s), Nenhum arquivo enviado, Solte para enviar à biblioteca, Tudo, Favoritos, Imagens, Documentos, Código, Mídia, Outros, Recentes, Mais antigos, Nome (A–Z), Tamanho, Grade, Lista, Sua biblioteca está vazia, Nenhum artefato encontrado, Limpar filtros, Favoritar, Desfavoritar, Renomear, Renomear arquivo, Salvar como…, Abrir, Excluir, Excluir arquivo, Esta ação não pode ser desfeita, arquivo(s), Carregando biblioteca…, Não foi possível carregar a biblioteca, Tentar novamente, Arquivo enviado, Biblioteca (enviado pelo usuário), Originado de “título da conversa”.
- Command palette: Buscar conversas ou comandos…, Conversas recentes, Sugestões, Conversas encontradas, Buscando conversas…, Nenhum resultado para “x”, Busca no histórico indisponível; mostrando título e prévia, Conteúdo, navegar, executar, fixar/desafixar, limpar busca, fechar.
- Code mode (v1.9): Chat, Code, Abrir pasta, Novo agente, Nova sessão, Fechar <sessão>, Sessões, Workspaces, Nenhum workspace aberto, Abra uma pasta na barra lateral para o agente ler, editar e rodar comandos aqui., Pesquisar workspaces, Filtrar workspaces, Adicionar workspace, Pesquisar workspaces…, Todos, Com git, Sem git, Não confiáveis, Com sessões, Sem sessões, Nenhum workspace encontrado, Ajuste a pesquisa ou os filtros para ver outros workspaces., Limpar filtros, Limpar pesquisa, X de Y workspaces., Confiar nesta pasta?, Abrir em Leitura, Remover do Zylara, Do Chat, Buscar, Skills, Sem workspace, Nova sessão sem workspace, Mostrar mais N sessões, Mostrar mais N sessão, Arquivos, Alterações, Nenhuma alteração pendente, Preparados, Não preparados, Novos, Da sessão, Reverter arquivo, Reverter turno, Sugerir mensagem, Commit, Sem commits ainda, Descreva a tarefa… @ para arquivos, / para comandos, Modo Plano, Leitura, Editar, Revisar, Autônomo, Plano, Contexto, Contexto usado, Prompt de sistema, Definições de ferramentas, Mensagens, Limite de saída, Compactar agora, Trabalhou por …, Ver alterações, Permitir, Negar, Sempre permitir, Executar comando?, Gravar alteração?, Aprovar e executar, Aprovar e revisar cada edição, Continuar planejando, Voltar à sessão, Ir para o modo Code, Ir para o modo Chat, Recolher painel, Redimensionar painel de arquivos, Aumente a janela para ver o painel de arquivos., Resumo do turno, N arquivos alterados, 1 arquivo alterado, Todos os N arquivos, Mostrar menos, Abrir diff de ….
- Harness cards: risk-based approval (read/command/destructive/secret/outside workspace) and questions with options, inline in the transcript (block the turn). The transcript **does not** render tool cards (diff, tasks, plan, jobs, responses): “Thinking” summarizes activity, and the composer popover groups **plan, tasks, and background work** (status, command, time, stop), along with the real-time context meter (ok/attention/compacting; breakdown for System prompt/Tool definitions/Messages and **cache hit** % with cap/state/last break). Denial does not cancel the turn: the reason is returned to the agent.
- Separate sessions (v1.10): Adicionar sessão do Chat, Buscar sessão do Chat…, Nenhuma sessão do Chat disponível, Adicionar ao Code, Do Chat, Sessão compartilhada do Chat, Usar no Code, Remover do Code, Sessão adicionada ao Code, Sessão removida do Code, “Agora ela aparece nos dois layouts.”, “Ela continua disponível no Chat.”, Nenhuma sessão ainda., Comece um novo agente ou adicione uma sessão do Chat.
- Errors: “Não foi possível concluir”, “Chave de API ausente”, “Limite de uso atingido”, “Tente novamente em instantes”.

## 15. Forbidden anti-patterns

- Copying the Clesson sample's literal hex/rgba or exact gradient definitions, applying a fixed radial wallpaper to every view, gradients on **text**, pointer-tracking spotlights, or neon borders. The token-derived `.ui-card`/`.ui-composer-card` glints and `.ui-btn-primary` gradient/glow are the sanctioned recipes; every stop/shadow must come from semantic tokens (`var()`/`color-mix`) so Light, Dark and installed themes recolor them.
- **Background glow**: no ambient/radial background washes, blurred glow blobs behind content, accent light halos on pages, catalogs, tabs or cards, or `.ui-ambient-canvas` (retired). Pages and catalogs sit on flat `background`/`surface` layers and hierarchy comes from `.ui-card`/`.ui-info-card` tonal surfaces. The scoped Agents ambient backdrop in `AgentSurfaces` (`docs/new_design.md` §2/§4) is the only legacy exception and must not be reused outside agent identity surfaces. Guarded by `design-system.test.ts` and `apps/AppsView.test.tsx`; new tab components use the neutral capsule without glow.
- Excessive decorative emoji (only where the model's content includes them).
- Cards inside cards without hierarchy.
- Animations longer than 300ms for interactions.
- Light gray text on a light background, or `opacity` as a substitute for color.
- **Closed CSS `border` utilities**: no TSX class list may draw a four-sided
  `border` (the guard in `design-borders.test.ts` enforces it). Tokenized inset
  hairlines/elevation are allowed as the Clesson surface recipe (`ring-1
  ring-inset` or box-shadow utilities such as `.ui-card`, `.ui-btn-primary` and
  `.agent-frame`), replacing the reference's four-sided strokes.
  **Asymmetric dividers** remain uniform 1px content lines (`divide-y`,
  `border-b`, `hr`), never a partial frame on one side.
- **Left-edge selection bars on compact option cards**: option cards/rows in
  panels and forms (e.g., the Screen tab's "Works in" environment options in
  `AgentPanelScreen`) must not draw a vertical accent bar/rail pinned to the left
  edge. Selected state uses the `accent-soft` wash, an inset accent hairline/ring
  and the check/radio indicator instead. The sidebar's active navigation rail
  (`.ui-sidebar` `::before`) is structural chrome, not an option-card treatment,
  and stays scoped to the sidebar.
- **Markdown alert/tip boxes** (`> [!TIP]`, etc.): alerts render as neutral
  blocks (icon + label + text, without a box/background/border). Quotes are
  also unframed text.
- **Generative UI**: style props (colors, fonts, radii, shadows); the agent uses
  only design-system components and tokens; no nested cards, empty containers,
  incomplete `grid` rows, untitled tables/charts, buttons that submit before the
  user reviews, multiple `primary` actions, **colored note boxes
  (`callout`, deprecated)**, emoji, or Markdown in props. Details and limits:
  `docs/GENUI.md`.

## 15.1 Agent surfaces

The Agents layout (editor, home/profile, stats/work dashboards, editor
memory and avatar panels and Settings → Agents) shares one visual language built
on `src/components/agents/AgentSurfaces.tsx` and the token-driven utilities in
`src/styles/globals.css`. The right side panel (`AgentPanel` tabs) keeps its compact chrome; all four tabs follow the Clesson panel recipe — **Screen** (`AgentPanelScreen`) with `.ui-card` console/workspace/activity cards, `RightPanelHeading`/`RightPanelIconTile` identity rows, tonal `bg-surface/60` rows/wells, a `bg-background` preview stage and a footer control bar; **Routines** (`AgentPanelRoutines`) with `.ui-card` summary/logs/routine cards and tonal meta rows; **Browser** (`AgentPanelBrowser`) with `.ui-card` browser/preview cards, tonal toolbar, `RightPanelEmptyState` states and footer controls; **Data** (`AgentPanelData`) with six `.ui-card` sections, `RightPanelIconTile` headers, tonal tiles/rows and `AgentMemoryPanel` kept in `appearance="classic"` inside its card. Its environment option cards select with the `accent-soft` wash + check indicator, never a left accent bar. Plugin surfaces in the Agents layout use the `inset` sidebar tabs, the padded `.ui-card` dock host, the Clesson `PluginPageHeader` for pages/takeovers and tokenized slot action chips.

**Clesson catalog and dashboard exception**: the Equipe page (`TeamView`),
`AgentTemplateGallery`, the templates/AI builder dialogs, the Overview
dashboard (`AgentOverviewView`) and the Routines page (`AgentRoutinesView`)
with its hosted `AgentPlaybooksView` and `AgentRoutineRunsDialog`, plus the
Task Board (`AgentTaskBoardDialog`, `AgentTaskResponseForm`) and the Activity
and Subagents dialogs (`AgentActivityDialog`, `AgentSubagentsDialog`), no
longer use the ambient backdrop or `.agent-frame`. Catalog surfaces sit on a flat
`background` canvas with a `.ui-card` content header, `.ui-card`
roster/template/archived cards and `.ui-info-card` loading/error/empty/notice
panels; pinned agents and the selected template get an `accent-soft` wash, a
left accent rail and a badge/accent title. The Overview dashboard sits on the
same flat canvas with `.ui-card` header, clock, non-interactive stat tiles and
section cards, `.ui-info-card` loading/error panels and tonal wells
(`bg-surface/60`) for inline empty states; its stacked rows stay unframed and
do not lift on hover. The Routines page uses `.ui-card` for the header band,
calendar, list section and Playbooks section, tonal `bg-surface/60` wells for
calendar cells, rows, inline empty/error states and run history, and
`.ui-info-card` only for page loading/error. The Task Board shares the
`.ui-card` Dialog with a header `AgentIconTile`, a tonal toolbar and
horizontally scrollable lane wells (`bg-surface/60`) that host independent
`.ui-card` task cards, a tonal response form (`AgentTaskResponseForm`) and
tonal loading/danger states; each lane keeps its own vertical scroll. The
Activity dialog (`AgentActivityDialog`) uses the same Dialog chrome with
`bg-surface/60` tonal rows for running turns and tasks, warning/danger wells
for approvals and errors, neutral empty well and section count pills; the
Subagents dialog (`AgentSubagentsDialog`) renders `.ui-card` list cards with
status-toned `AgentIconTile`s, tonal loading/empty/error wells and a tonal
transcript well. `AgentTopBar` remains the only chrome row. The rest of this
section documents the surfaces that still use `AgentSurfaces`.

- **Ambient backdrop**: `AgentAmbientBackdrop` layers `.agent-ambient` (accent +
  success radials over the background), `.agent-grid` (masked dot grid) and two
  slow `.agent-blob` glows, all `aria-hidden` and non-interactive.
- **Agent welcome empty state**: `AgentWelcome` intentionally does **not** use the
  ambient backdrop; it follows the flat Clesson empty-state recipe above — only
  `.agent-grid`, an unframed 64px transparent avatar (no halo), 32px name and
  neutral status pills, with recent threads in an `AgentSurface`. The
  New conversation / Main conversation / Edit agent shortcut row and the
  starters section were removed from this surface: creating and switching
  conversations live in the agent tab header and sidebar, and editing lives in
  the header/sidebar actions.
- **Framed surfaces**: `AgentSurface` / `AgentSection` / `AgentStatTile` use
  `.agent-frame` (and `.agent-frame-strong` for selected or accent states). The
  frame is an inset `box-shadow` built from `--border`/`--accent`, not a closed
  `border` utility: the design guard in `design-borders.test.ts` still forbids
  four-sided borders, while agent cards keep a visible hairline. Top hairline
  gradients and card headers are decorative.
- **Tabs**: `AgentTab` wraps the shared Radix trigger (pill variant) and lets
  the shared neutral `.ui-tabs-indicator` pill slide behind it, with an icon pop
  and **no radial glow** on activation; its icon stays decorative (`aria-hidden`)
  so the accessible name stays the exact locale label. The editor's section tab bar
  and the avatar picker use `AgentTab` (panels enter from the swap direction via
  `.ui-tab-panel`); the editor memory Private/Shared tablist uses the same frame
  + active accent treatment, and selected items use `agent-frame-strong`.
- **Cards and rows**: selectable/toggleable items use `.agent-frame` +
  `.agent-lift` with an accent-tinted `AgentIconTile`; pinned items and active
  capabilities gain the strong frame; empty/loading states use
  `AgentEmptyState` and the shimmering `AgentSkeleton`.
- **Agent avatars**: `AgentAvatar` has no default background; image and legacy
  emoji shapes clip the artwork but do not add a surface fill. Surrounding
  backgrounds are reserved for actual controls such as selectable avatar
  swatches, not for avatar marks in rows, headers or profiles.
- **Motion**: `.agent-reveal` staggers entry with an `animationDelay`; all motion
  is disabled under `prefers-reduced-motion` and the `reduceMotion` setting.
- **Session info cards** (`PlanCard`, `TodoCard`, `JobsBar`, `SubagentList`,
  `GoalCard` and empty states): use `.ui-info-card` (tokenized surface gradient,
  top accent glint, inset hairline, no host-level elevation) with the shared
  `agentInfoStyles.ts` header tiles, 13px semibold titles, 11–12px muted body,
  semantic soft notices and inset semantic rings, and status rows with rounded
  status markers and tabular metrics. Plan approval uses a success tile; tasks
  use a 6px accent progress track and completion tiles; jobs collapse from a
  header toggle and keep command/time/actions in bounded rows; subagents show a
  Bot tile header with actionable rows; goals keep compact/full variants and
  their read-only rules. The composer popovers own the single scroll surface
  (cards pass `scrollable={false}` and carry `shrink-0` so the flex-column
  scroller overflows and scrolls instead of clipping its cards), and all motion
  is reduced-motion-safe.
- **Tokens only**: colors, radii and shadows come from design tokens; no loose
  hex values. Sibling `Settings → Agents` reuses the frame/icon treatment for
  its intro and warning blocks without changing shared settings primitives.

## 16. Generative UI in conversation (Chat, Code, and Agents)

Presentation rules for interfaces that the agent creates during execution
(full contract and rules in `docs/GENUI.md`):

- **Default use**: the agent should prefer a `ui` block whenever feasible and
  the response contains structured data; use Markdown for prose, explanations,
  and simple lists.
- **Clesson visual system across the three layouts**: every GenUI block renders
  through `GenUIRenderer` with `data-genui-surface="chat|code|agent"` on
  `.genui-root`; the agent **does not choose colors, sizes, radii or motion** —
  there are no style props in the contract. Surfaces use the tokenized
  `.genui-*` utilities (inset hairlines with `.genui-card`, `.genui-tile`,
  `.genui-inset`, `.genui-chip` and fill-free `.genui-icon-tile` icons; no
  closed `border` utility), so Light, Dark and installed themes recolor every
  surface automatically without a parallel palette.
- **Surface profiles** (CSS variables under `.genui-root[data-genui-surface]`):
  - **Chat** — reading-first: balanced padding, neutral hairline, soft top
    glint and low elevation, 260ms/8px entry reveal and a quiet 1px hover lift.
  - **Code** — workbench: compact padding and radii, crisp hairline, minimal
    elevation, mono-accented metadata, 190ms/4px entry, no hover lift (0.985
    press only), stronger `code-bg` wells for terminal/diff/code.
  - **Agents** — ambient instrument panel: translucent cards with
    `backdrop-blur`, accent-mixed hairline, stronger top glint and ambient wash,
    300ms/10px entry with stagger, accent rail + live pulse on running/waiting
    states and hover lift with glow.
- **Intelligent, deterministic variations**: derived only from existing props
  and data (never from new style fields) — card role (`data-genui-role`:
  `kpi`/`data`/`actionable`/`agent`), unified semantic tones
  (`genuiTone.ts`: status, trend, `testRun`, file/event state), automatic
  right-alignment of numeric table columns, chart peak/negative emphasis,
  recommended `comparison` cards in the accent variant, `progress` completion
  tone and live status dots. `.genui-grid` responds to the transcript width via
  container queries instead of viewport breakpoints.
- **Tabs in GenUI**: uses the default Tabs capsule (context-trigger/CompactRail
  recipe — translucent `surface-hover`, inset hairline, top highlight, slim
  separators between items hidden next to the active one, and the neutral
  sliding `.ui-tabs-indicator`, 420ms `--ease-swift`, **no glow**) with
  direction-aware panel entry; active items stay at the 32px target with the
  standard focus ring.
- **Motion**: one staggered rise-and-fade entrance (`.genui-reveal` +
  `.genui-stagger`), one-shot card glint sweep, hover/press lift
  (`.genui-lift`), option check pop, sliding segmented indicator
  (`useSlidingIndicator`), `<details>` reveal body, 3D flashcard flip,
  direction-aware quiz/carousel/walkthrough panels, SVG chart draw/grow/pop
  hooks (`data-genui-anim`) and a static-equivalent pulsing live dot. Every
  animation and transform is neutralized by both `prefers-reduced-motion` and
  the in-app `html.reduce-motion`, keeping final states readable.
- **Hierarchy**: one root `card` with a `title` (or `section` for feeds/lists);
  inside it, `grid`/`chart`/`table`/`text`/`source`; put
  `actions`/`choices` last. No nested card, empty container, or decorative
  divider.
- **Density**: 1 block per response (at most 2), about 60 components (maximum
  120), up to 6 levels; keep lines comfortable to read; move long content to
  Markdown/artifacts.
- **Interaction**: `actions` are design-system buttons (sm, 32px) in an
  accessible group; use one `primary` and `secondary`/`ghost` for the rest.
  Clicking `prompt` fills the composer (the user reviews and sends); `copy`
  copies with a discreet toast. `choices` is a local selection form
  (radio/checkbox/segmented, the segmented layout with a sliding indicator)
  with synchronized count and progress; its submit button fills the composer
  with `submitPrefix + selection` and never submits on its own. `reveal` uses
  native `<details>` with an animated chevron and body; `tabs` uses Radix with
  the shared sliding indicator and direction-aware panel.
- **Feed/rich content**: `section` + `stack` with `direction: row` + `image`
  (`size: thumb`) + `badge` + `text` + `source` builds news cards like the
  feed. `source` and `list` items with `href` open in the default browser;
  `checklist` shows steps/capabilities with an icon and status.
- **States**: invalid blocks fall back to code + a discreet diagnostic (never a
  broken screen); design warnings go only to the DevTools console in DEV, never
  into the message; images have a loading fallback; empty tables/invalid charts
  show a muted message.
- **Accessibility**: AA contrast, visible focus (`ring-accent`), targets ≥32px,
  full keyboard support, `aria-label` on icons and groups, required `alt` on
  images, and `prefers-reduced-motion` support.
- **Copy**: short titles and labels in pt-BR, sentence case, no period at the
  end of buttons, no decorative emoji, and no repetition of what Markdown says.
- **In Code and Agents layouts**: the block renders inline in the transcript
  (same renderer). Use it for structured evidence (tests, metrics, comparisons,
  findings) and next steps; do not repeat the changed-files card or the diff in
  the Changes panel. Blocking decisions use `ask_user`; the plan remains
  Markdown in the plan card.
