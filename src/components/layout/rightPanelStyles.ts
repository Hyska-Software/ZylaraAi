/**
 * Shared class recipes for the right sidebars (Code, Chat and Agents).
 *
 * Geometry stays in Tailwind utilities while the tokenized `.ui-panel-*`
 * utilities and `.ui-tabs-*` motion live in `globals.css`. Every recipe derives
 * its colors/radii from semantic tokens so Light, Dark and installed themes
 * recolor the dock without a parallel palette.
 */
export type RightPanelTone = 'accent' | 'neutral' | 'success' | 'warning' | 'danger';

/** Continuous chrome surface (Code / Agents): merges with the sidebar. */
export const RIGHT_PANEL_CONTINUOUS_SURFACE_CLASS =
  'relative z-10 flex h-full shrink-0 flex-col bg-surface outline-none';

/** Raised, framed dock used by Chat artifacts/sources and plugin panels. */
export function rightPanelRaisedSurfaceClass(overlay: boolean): string {
  return overlay
    ? 'ui-panel-surface absolute inset-y-0 right-0 z-40 flex max-w-[92vw] flex-col bg-surface-raised shadow-2xl outline-none'
    : 'ui-panel-surface relative z-10 flex h-full shrink-0 flex-col bg-surface-raised outline-none';
}

/** Top chrome row shared by every right sidebar header. */
export const RIGHT_PANEL_HEADER_CLASS =
  'ui-panel-header flex min-h-10 shrink-0 items-center gap-1.5 px-2.5';

/** Header variant without the bottom hairline (Code/Agents docks). */
export const RIGHT_PANEL_HEADER_FLUSH_CLASS = 'ui-panel-header-flush';

/** Bottom status row with an inset top hairline. */
export const RIGHT_PANEL_FOOTER_CLASS =
  'ui-panel-footer flex shrink-0 items-center justify-between gap-3 px-3 py-2 text-[11px] text-foreground-subtle';

/**
 * Transparent tab strip: layout only (no capsule surface, padding, ring or
 * separators). Plugin recipes can still opt into a track surface/padding
 * through `cn` (tailwind-merge), e.g. the `code.tab.strip` segmented variant.
 */
export const RIGHT_PANEL_TAB_TRACK_CLASS =
  'ui-panel-tabs relative flex h-10 min-w-0 flex-1 items-center gap-0.5 overflow-x-auto';

/** Shared 32px tab trigger; matches the legacy tab size/radius. */
export const RIGHT_PANEL_TAB_CLASS =
  'ui-tab-trigger ui-tab-trigger-animated relative z-[1] flex h-8 shrink-0 select-none items-center gap-1.5 rounded-lg px-2.5 text-[12px] font-medium text-foreground-muted outline-none transition-colors duration-150 hover:text-foreground focus-visible:ring-2 focus-visible:ring-accent/40 data-[state=active]:text-foreground data-[state=active]:[&_svg]:text-accent motion-reduce:transition-none';

/** 32px tonal icon tile used in panel headers and empty states. */
export const RIGHT_PANEL_TILE_TONE_CLASS: Record<RightPanelTone, string> = {
  accent: 'bg-accent-soft text-accent ring-accent/20',
  neutral: 'bg-surface-hover/70 text-foreground-muted ring-border/80',
  success: 'bg-success-soft text-success ring-success/25',
  warning: 'bg-warning-soft text-warning ring-warning/25',
  danger: 'bg-danger-soft text-danger ring-danger/25',
};

/** Shared content well for upcoming tab migrations. */
export const RIGHT_PANEL_SECTION_CLASS = 'ui-info-card min-w-0 rounded-2xl bg-surface/80 p-2.5 @min-[28rem]:p-3';
