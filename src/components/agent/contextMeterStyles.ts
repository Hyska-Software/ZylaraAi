/**
 * Clesson UI class recipes shared by the context manager, prompt-cache
 * diagnostics and the full cache diagnostic dialog.
 *
 * Visual surfaces (trigger, popover, sections, bars) live in
 * `src/styles/globals.css`; these recipes only compose semantic tokens and
 * theme radii so Light/Dark and installed themes recolor every element.
 */

export type ContextTone = 'success' | 'accent' | 'warning' | 'danger' | 'muted';

/** Popover shell: 22rem wide, internally scrollable on short windows. */
export const CONTEXT_POPOVER_CLASS =
  'ui-context-popover w-[min(22rem,calc(100vw-1.5rem))] max-h-[min(76vh,44rem)] overflow-y-auto overscroll-contain scrollbar-none p-0';

export const CONTEXT_POPOVER_BODY_CLASS = 'flex flex-col gap-2.5 p-3.5';

/** Grouped context trigger used by Chat, Code and Agents. */
export const CONTEXT_TRIGGER_CLASS =
  'ui-context-trigger flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-2xl px-2.5 text-[11px] font-medium tabular-nums text-foreground-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 disabled:pointer-events-none disabled:opacity-50';

/** Chat composer cache-first trigger (`Zap + cache label + %`). */
export const CONTEXT_CACHE_TRIGGER_CLASS =
  'ui-context-trigger flex h-8 min-w-[5.5rem] shrink-0 items-center justify-center gap-1 rounded-2xl px-2.5 text-[11px] font-medium tabular-nums text-foreground-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40';

/** Hero block of the context popover (uses the Clesson info-card frame). */
export const CONTEXT_HERO_CLASS = 'ui-info-card rounded-2xl p-3';

/** Inset tonal card used for cost, cache and status sections. */
export const CONTEXT_SECTION_CLASS = 'ui-context-section rounded-2xl p-2.5';

export const CONTEXT_SECTION_TITLE_CLASS =
  'min-w-0 truncate text-[12.5px] font-semibold leading-4 text-foreground';

export const CONTEXT_SECTION_META_CLASS =
  'shrink-0 text-[11px] leading-4 tabular-nums text-foreground-muted';

/** Progress track (context composition, cache hit). */
export const CONTEXT_BAR_CLASS = 'ui-context-bar flex w-full overflow-hidden rounded-full';

/** Generic label/value row. */
export const CONTEXT_ROW_CLASS =
  'flex min-w-0 items-baseline justify-between gap-3 text-[11.5px] leading-snug';

export const CONTEXT_ROW_LABEL_CLASS = 'min-w-0 truncate text-foreground-muted';
export const CONTEXT_ROW_VALUE_CLASS = 'shrink-0 tabular-nums text-foreground-muted';

/** Primary cache KPI tiles (read / written / uncached). */
export const CONTEXT_KPI_GRID_CLASS = 'grid grid-cols-3 gap-1.5';

export const CONTEXT_KPI_TILE_CLASS =
  'min-w-0 rounded-xl bg-background/35 px-2 py-1.5 ring-1 ring-inset ring-border/55';

export const CONTEXT_KPI_LABEL_CLASS =
  'block truncate text-[9.5px] font-medium leading-3 text-foreground-subtle';

export const CONTEXT_KPI_VALUE_CLASS =
  'mt-0.5 block truncate text-[12px] font-semibold leading-4 tabular-nums text-foreground';

/** Secondary metric group and the highlighted state row. */
export const CONTEXT_SECONDARY_LIST_CLASS =
  'flex flex-col gap-1 rounded-xl bg-background/35 px-2 py-1.5 ring-1 ring-inset ring-border/55';

export const CONTEXT_STATUS_ROW_CLASS =
  'flex min-w-0 items-center justify-between gap-3 rounded-xl bg-background/35 px-2 py-1.5 text-[11.5px] leading-snug ring-1 ring-inset ring-border/55';

export const CONTEXT_NOTE_CLASS = 'text-[10.5px] leading-relaxed text-foreground-subtle';

/** Soft semantic pill (hit percentage, tier, state summaries). */
export const CONTEXT_PILL_CLASS =
  'inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium leading-3';

export const CONTEXT_PILL_TONE_CLASS: Record<ContextTone, string> = {
  success: 'bg-success-soft/85 text-success ring-1 ring-inset ring-success/20',
  accent: 'bg-accent-soft/85 text-accent ring-1 ring-inset ring-accent/20',
  warning: 'bg-warning-soft text-warning ring-1 ring-inset ring-warning/20',
  danger: 'bg-danger-soft text-danger ring-1 ring-inset ring-danger/20',
  muted: 'bg-surface-hover/80 text-foreground-subtle ring-1 ring-inset ring-border/60',
};

export const CONTEXT_DOT_TONE_CLASS: Record<ContextTone, string> = {
  success: 'bg-success',
  accent: 'bg-accent',
  warning: 'bg-warning',
  danger: 'bg-danger',
  muted: 'bg-foreground-subtle',
};

/** Context composition legend rows (full vs compact one-line variant). */
export const CONTEXT_LEGEND_LIST_CLASS = 'flex flex-col gap-1';
export const CONTEXT_LEGEND_LIST_COMPACT_CLASS = 'flex flex-wrap items-center gap-x-2 gap-y-1';

export const CONTEXT_LEGEND_ROW_CLASS =
  'flex min-w-0 items-center gap-2 rounded-xl bg-background/35 px-2 py-1.5 text-[11.5px] leading-snug ring-1 ring-inset ring-border/55';

export const CONTEXT_LEGEND_ROW_COMPACT_CLASS =
  'flex min-w-0 items-center gap-1.5 text-[11.5px] leading-snug';

/** Footer text button (copy raw usage) and primary accent-soft CTA. */
export const CONTEXT_GHOST_BUTTON_CLASS =
  'rounded-lg px-1.5 py-0.5 text-[11px] font-medium text-foreground-muted transition-colors duration-150 hover:bg-surface-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 motion-reduce:transition-none';

export const CONTEXT_CTA_CLASS =
  'inline-flex items-center gap-1 self-start rounded-xl bg-accent-soft px-2.5 py-1 text-[11px] font-medium text-accent transition-colors duration-150 hover:bg-accent-soft/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 motion-reduce:transition-none';
