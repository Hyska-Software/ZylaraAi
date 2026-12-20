/**
 * Shared token-based classes for the Clesson-style composer toolbar.
 *
 * Geometry stays in Tailwind utilities so each control can opt into compact or
 * icon-only sizing; colors, hover/active states, press scale and reduced-motion
 * neutralization live in the `.ui-composer-*` utilities in `globals.css`.
 */
export const COMPOSER_TOOL_CLASS =
  'ui-composer-tool inline-flex h-8 shrink-0 items-center justify-center gap-2 rounded-lg px-2.5 text-[13px] font-semibold leading-none text-foreground-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 disabled:pointer-events-none disabled:opacity-50';

export const COMPOSER_TOOL_ICON_CLASS = 'w-8 px-0';

export const COMPOSER_TOOL_ACTIVE_CLASS = 'bg-accent-soft text-accent';

export const COMPOSER_CHIP_CLASS =
  'ui-composer-chip inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-[12px] font-semibold leading-none text-foreground-muted ring-1 ring-inset ring-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 disabled:pointer-events-none disabled:opacity-50';

export const COMPOSER_CHIP_ACTIVE_CLASS = 'bg-accent-soft text-accent ring-accent/40';

export const COMPOSER_SEND_CLASS = 'ui-composer-send size-[34px] rounded-full';
