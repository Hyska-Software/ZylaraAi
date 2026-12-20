/**
 * Shared class recipes for the Chat and Code sidebars (Clesson list rail).
 *
 * Every recipe uses semantic tokens and the theme radius scale; `.ui-sidebar*`
 * behaviors (active rail, CTA surface, icon motion, reduced motion) live in
 * `src/styles/globals.css`, scoped to `.ui-sidebar`.
 */

/** Sidebar surface: fills the AppShell width and merges with the chrome row. */
export const SIDEBAR_ASIDE_CLASS = 'ui-sidebar flex h-full w-full min-w-0 flex-col bg-surface';

/** Inset of the shared 40px chrome row to match the 12px body gutter. */
export const SIDEBAR_CHROME_CLASS = 'pl-3 pr-2';

/** Padded body below the chrome row; the 12px gutter anchors the active rail. */
export const SIDEBAR_BODY_CLASS = 'flex min-h-0 flex-1 flex-col gap-1 px-3 pb-3 pt-1';

/** Full-width primary action (Chat “New chat”). */
export const SIDEBAR_CTA_CLASS =
  'ui-sidebar-cta h-10 w-full justify-start gap-2.5 rounded-2xl px-2.5 text-[13px] font-medium';

/** Base transition/press class for interactive rows. */
export const SIDEBAR_ROW_CLASS = 'ui-sidebar-row relative min-w-0';

/** Single-line navigation/search/settings row. */
export const SIDEBAR_NAV_CLASS =
  'ui-sidebar-row relative flex h-9 w-full min-w-0 shrink-0 items-center gap-2.5 rounded-2xl px-2.5 text-left text-[13px] font-medium text-foreground-muted hover:bg-surface-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 disabled:pointer-events-none disabled:opacity-50';

export const SIDEBAR_NAV_ICON_CLASS = 'ui-sidebar-nav-icon size-4 shrink-0';

/** Compact icon action in section headers and menus. */
export const SIDEBAR_ICON_BUTTON_CLASS = 'size-7 rounded-xl';

/** Grouped header actions cluster. */
export const SIDEBAR_SECTION_ACTIONS_CLASS =
  'flex shrink-0 items-center gap-0.5 rounded-xl bg-surface-hover/55 p-0.5';

/** Shared scroll surface for the history/workspaces list. */
export const SIDEBAR_SCROLLER_CLASS =
  'min-h-0 flex-1 overflow-y-auto overscroll-contain scrollbar-none pb-2';

/** Two-line session row shell; hover/focus states cover toggle, label and menu. */
export const SIDEBAR_SESSION_ROW_CLASS =
  'ui-sidebar-row relative flex min-w-0 items-center gap-0.5 rounded-2xl px-1.5 py-1 hover:bg-surface-hover/75 focus-within:bg-surface-hover/75 has-[[data-state=open]]:bg-surface-hover/75';

/**
 * Ellipsis trigger: reserves its 28px slot on desktop (no gradient overlay over
 * the row text) and fades in on hover, focus-within or while its menu is open.
 */
export const SIDEBAR_MENU_TRIGGER_CLASS =
  'size-7 shrink-0 rounded-xl opacity-100 lg:opacity-0 lg:group-hover:opacity-100 lg:group-focus-within:opacity-100 lg:group-has-[[data-state=open]]:opacity-100';

/** Footer settings row. */
export const SIDEBAR_FOOTER_ROW_CLASS =
  'ui-sidebar-row flex h-9 min-w-0 flex-1 items-center gap-2.5 rounded-2xl px-2.5 text-left text-[13px] font-medium text-foreground-muted hover:bg-surface-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40';

/** “Show more sessions” row. */
export const SIDEBAR_MORE_CLASS =
  'ui-sidebar-row mt-0.5 flex h-8 w-full items-center gap-1.5 rounded-2xl px-2 text-left text-[11.5px] text-foreground-subtle hover:bg-surface-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40';
