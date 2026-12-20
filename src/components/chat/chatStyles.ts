/**
 * Shared class recipes for the Clesson-derived chat transcript surfaces.
 *
 * Geometry stays in literal Tailwind utilities so each component can adapt the
 * layout; colors, glows and motion live in the token-driven `.ui-chat-*`
 * utilities in `globals.css`.
 */
export type ChatTone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger';
export type ChatTileSize = 'xs' | 'sm' | 'md';

/** Tonal icon tiles (Clesson header/section tile language), borderless. */
export const CHAT_TILE_TONE: Record<ChatTone, string> = {
  neutral: 'bg-surface-hover text-foreground-muted',
  accent: 'bg-accent-soft text-accent',
  success: 'bg-success-soft text-success',
  warning: 'bg-warning-soft text-warning',
  danger: 'bg-danger-soft text-danger',
};

export const CHAT_TILE_SIZE: Record<ChatTileSize, string> = {
  xs: 'size-5 rounded-md',
  sm: 'size-6 rounded-lg',
  md: 'size-8 rounded-xl',
};

/** Borderless action toolbar revealed on message hover/focus-within. */
export const CHAT_ACTION_DOCK_CLASS =
  'inline-flex items-center gap-0.5 rounded-full px-1 py-0.5';

/** Interactive capsule used by thinking blocks, execution rows and tools. */
export const CHAT_CAPSULE_CLASS =
  'ui-chat-capsule flex w-full min-w-0 items-center gap-2.5 rounded-2xl px-2 py-1.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40';

/** Frameless expanded surface for reasoning, tool output and diffs. */
export const CHAT_PANEL_CLASS = 'ui-chat-panel overflow-hidden rounded-2xl';

/** Fading rail and capsule used by transcript event dividers. */
export const CHAT_DIVIDER_LINE_CLASS = 'ui-chat-divider-line min-w-4 flex-1';
export const CHAT_DIVIDER_CAPSULE_CLASS =
  'ui-chat-divider-capsule flex min-w-0 max-w-full items-center gap-2 rounded-2xl';
