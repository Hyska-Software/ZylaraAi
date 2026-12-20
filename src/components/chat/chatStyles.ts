/**
 * Shared class recipes for the Clesson-derived chat transcript surfaces.
 *
 * Geometry stays in literal Tailwind utilities so each component can adapt the
 * layout; colors, glows, hairlines and motion live in the token-driven
 * `.ui-chat-*` utilities in `globals.css`.
 */
export type ChatTone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger';
export type ChatTileSize = 'xs' | 'sm' | 'md';

/** Tonal icon tiles (Clesson header/section tile language). */
export const CHAT_TILE_TONE: Record<ChatTone, string> = {
  neutral: 'bg-surface-hover text-foreground-muted ring-1 ring-inset ring-border/70',
  accent: 'bg-accent-soft text-accent ring-1 ring-inset ring-accent/25',
  success: 'bg-success-soft text-success ring-1 ring-inset ring-success/25',
  warning: 'bg-warning-soft text-warning ring-1 ring-inset ring-warning/25',
  danger: 'bg-danger-soft text-danger ring-1 ring-inset ring-danger/25',
};

export const CHAT_TILE_SIZE: Record<ChatTileSize, string> = {
  xs: 'size-5 rounded-md',
  sm: 'size-6 rounded-lg',
  md: 'size-8 rounded-xl',
};

/** Floating glass toolbar revealed on message hover/focus-within. */
export const CHAT_ACTION_DOCK_CLASS =
  'ui-chat-action-dock inline-flex items-center gap-0.5 rounded-full px-1 py-0.5';

/** Interactive capsule used by thinking blocks, execution rows and tools. */
export const CHAT_CAPSULE_CLASS =
  'ui-chat-capsule flex w-full min-w-0 items-center gap-2.5 rounded-2xl px-2 py-1.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40';

/** Inset well for expanded reasoning, tool output and diffs. */
export const CHAT_PANEL_CLASS = 'ui-chat-panel overflow-hidden rounded-2xl';

/** Gradient hairline and capsule used by transcript event dividers. */
export const CHAT_DIVIDER_LINE_CLASS = 'ui-chat-divider-line min-w-4 flex-1';
export const CHAT_DIVIDER_CAPSULE_CLASS =
  'ui-chat-divider-capsule flex min-w-0 max-w-full items-center gap-2 rounded-2xl';
