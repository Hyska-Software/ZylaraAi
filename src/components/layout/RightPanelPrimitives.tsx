/**
 * Shared presentational primitives for the right sidebars (Code, Chat and
 * Agents).
 *
 * Centralizes the Clesson chrome — inset header/footer hairlines, tonal icon
 * tiles, and the neutral capsule tab strip with a sliding indicator — while
 * each panel keeps its own data, menus, sorting and plugin slots. Plugin tab
 * hosts and the Code `code.tab.strip` recipe compose these same pieces.
 */
import {
  forwardRef,
  useCallback,
  useRef,
  type ButtonHTMLAttributes,
  type HTMLAttributes,
  type MutableRefObject,
  type ReactNode,
  type Ref,
} from 'react';
import type { LucideIcon } from 'lucide-react';

import { useSlidingIndicator } from '@/components/ui/sliding-indicator';
import { RecipeDiv } from '@/lib/plugins/ui/recipe';
import { cn } from '@/lib/utils';
import { useChromeCornerReserve } from './ChromeCorner';
import {
  RIGHT_PANEL_FOOTER_CLASS,
  RIGHT_PANEL_HEADER_CLASS,
  RIGHT_PANEL_HEADER_FLUSH_CLASS,
  RIGHT_PANEL_SECTION_CLASS,
  RIGHT_PANEL_TAB_CLASS,
  RIGHT_PANEL_TAB_TRACK_CLASS,
  RIGHT_PANEL_TILE_TONE_CLASS,
  type RightPanelTone,
} from './rightPanelStyles';
import { DRAG_ROW_CLASS, useWindowDragProps } from './windowChrome';

export interface RightPanelHeaderProps extends HTMLAttributes<HTMLElement> {
  /** Reserve the window-controls corner when this is the rightmost surface. */
  reserveChrome?: boolean;
  /** Makes the row a Tauri window drag region (Code/Agents docks). */
  draggable?: boolean;
  /** Bottom hairline; disable it for docks whose header blends into the body. */
  hairline?: boolean;
  children: ReactNode;
}

/** 40px top row shared by Code, Chat and Agents right sidebars. */
export function RightPanelHeader({
  reserveChrome = false,
  draggable = false,
  hairline = true,
  className,
  children,
  ...props
}: RightPanelHeaderProps) {
  const cornerReserve = useChromeCornerReserve('dock');
  const dragProps = useWindowDragProps();
  return (
    <header
      {...(draggable ? dragProps : null)}
      {...props}
      className={cn(
        RIGHT_PANEL_HEADER_CLASS,
        !hairline && RIGHT_PANEL_HEADER_FLUSH_CLASS,
        draggable && DRAG_ROW_CLASS,
        reserveChrome && cornerReserve,
        className,
      )}
    >
      {children}
    </header>
  );
}

export interface RightPanelIconTileProps {
  icon: LucideIcon;
  tone?: RightPanelTone;
  className?: string;
  iconClassName?: string;
}

/** 32px tonal icon tile with an inset hairline (decorative). */
export function RightPanelIconTile({
  icon: Icon,
  tone = 'neutral',
  className,
  iconClassName,
}: RightPanelIconTileProps) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'flex size-8 shrink-0 items-center justify-center rounded-xl ring-1 ring-inset',
        RIGHT_PANEL_TILE_TONE_CLASS[tone],
        className,
      )}
    >
      <Icon className={cn('size-4', iconClassName)} strokeWidth={1.75} />
    </span>
  );
}

export interface RightPanelHeadingProps {
  icon: LucideIcon;
  tone?: RightPanelTone;
  title: ReactNode;
  titleId?: string;
  /** Inline pill next to the title (e.g. counters). */
  badge?: ReactNode;
  /** Secondary metadata row below the title (preview type/size/language). */
  meta?: ReactNode;
  /** Trailing action cluster (mode toggle, close, plugin toolbar). */
  actions?: ReactNode;
  className?: string;
  iconClassName?: string;
  /** Extra tile classes (e.g. a kind-toned token pair from artifact metadata). */
  tileClassName?: string;
}

/** Compact header identity: tonal tile, truncated 13px title and actions. */
export function RightPanelHeading({
  icon,
  tone = 'accent',
  title,
  titleId,
  badge,
  meta,
  actions,
  className,
  iconClassName,
  tileClassName,
}: RightPanelHeadingProps) {
  return (
    <div className={cn('flex min-w-0 flex-1 items-center gap-2', className)}>
      <RightPanelIconTile
        icon={icon}
        tone={tone}
        className={cn('ring-border/70', tileClassName)}
        iconClassName={iconClassName}
      />
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 items-center gap-2">
          <h2
            id={titleId}
            className="min-w-0 truncate text-[13px] font-semibold tracking-tight text-foreground"
          >
            {title}
          </h2>
          {badge}
        </div>
        {meta ? (
          <div className="mt-0.5 flex min-w-0 items-center gap-1.5 text-[11px] text-foreground-subtle">
            {meta}
          </div>
        ) : null}
      </div>
      {actions ? <div className="flex min-w-0 shrink-0 items-center gap-0.5">{actions}</div> : null}
    </div>
  );
}

export interface RightPanelTabProps
  extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children' | 'role'> {
  icon: LucideIcon;
  /** Visible label when not compact; also the accessible name fallback. */
  label: string;
  selected?: boolean;
  /** Icon-only trigger for narrow docks; keeps aria-label/title. */
  compact?: boolean;
  badge?: ReactNode;
  iconClassName?: string;
}

/**
 * Shared 32px tab trigger. The sliding capsule paints the active pill; the
 * trigger only owns text/glyph state so themes never get an outer glow.
 */
export const RightPanelTab = forwardRef<HTMLButtonElement, RightPanelTabProps>(
  function RightPanelTab(
    {
      icon: Icon,
      label,
      selected = false,
      compact = false,
      badge,
      iconClassName,
      className,
      title,
      tabIndex,
      type = 'button',
      ...props
    },
    ref,
  ) {
    const ariaLabel = props['aria-label'] ?? label;
    return (
      <button
        {...props}
        ref={ref}
        type={type}
        role="tab"
        aria-selected={selected}
        aria-label={ariaLabel}
        title={title ?? label}
        data-state={selected ? 'active' : 'inactive'}
        tabIndex={tabIndex}
        className={cn(RIGHT_PANEL_TAB_CLASS, compact && 'px-2', className)}
      >
        <Icon aria-hidden className={cn('size-3.5 shrink-0', iconClassName)} strokeWidth={1.75} />
        {compact ? null : <span className="truncate">{label}</span>}
        {badge}
      </button>
    );
  },
);

export interface RightPanelTabStripProps extends HTMLAttributes<HTMLDivElement> {
  /**
   * Active tab key. Changing it re-measures the sliding indicator so it follows
   * host tabs and plugin dock tabs alike.
   */
  activeKey: string | number | null | undefined;
  /**
   * Optional layout signature (tab order/set/compact mode). Any change forces a
   * fresh measurement even when the active key itself did not change.
   */
  layoutKey?: string;
  /** Optional plugin recipe component (CodePanel uses `code.tab.strip`). */
  recipeComponent?: string;
  /** SortableList container ref; receives the track element. */
  containerRef?: Ref<HTMLDivElement>;
  /** Optional external ref to the track element (e.g. responsive measurement). */
  trackRef?: Ref<HTMLDivElement>;
  children: ReactNode;
}

/**
 * Transparent tab strip with one sliding indicator shared by host and plugin
 * tabs. Keyboard/ARIA semantics stay with the tab owners; this component only
 * provides the layout track and the visual indicator.
 */
export function RightPanelTabStrip({
  activeKey,
  layoutKey,
  recipeComponent,
  containerRef,
  trackRef: externalTrackRef,
  className,
  children,
  ...props
}: RightPanelTabStripProps) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const setTrackNode = useCallback(
    (node: HTMLDivElement | null) => {
      trackRef.current = node;
      if (typeof containerRef === 'function') containerRef(node);
      else if (containerRef) {
        (containerRef as MutableRefObject<HTMLDivElement | null>).current = node;
      }
      if (typeof externalTrackRef === 'function') externalTrackRef(node);
      else if (externalTrackRef) {
        (externalTrackRef as MutableRefObject<HTMLDivElement | null>).current = node;
      }
    },
    [containerRef, externalTrackRef],
  );
  const indicatorKey =
    layoutKey === undefined ? activeKey : `${activeKey ?? ''}\u0000${layoutKey}`;
  const indicator = useSlidingIndicator(
    trackRef,
    '[role="tab"][aria-selected="true"]',
    indicatorKey,
    '[role="tab"]',
    true,
  );
  const indicatorStyle = indicator.placed
    ? {
        width: indicator.width,
        height: indicator.height,
        transform: `translate3d(${indicator.left}px, ${indicator.top}px, 0)`,
        borderRadius: indicator.radius || undefined,
        opacity: 1,
      }
    : { opacity: 0 };
  const content = (
    <>
      <span
        aria-hidden="true"
        data-panel-tab-indicator=""
        data-ready={indicator.ready ? 'true' : 'false'}
        className="ui-tabs-indicator"
        style={indicatorStyle}
      />
      {children}
    </>
  );
  const mergedClassName = cn(RIGHT_PANEL_TAB_TRACK_CLASS, className);
  if (recipeComponent) {
    return (
      <RecipeDiv
        {...props}
        component={recipeComponent}
        ref={setTrackNode}
        className={mergedClassName}
      >
        {content}
      </RecipeDiv>
    );
  }
  return (
    <div {...props} ref={setTrackNode} className={mergedClassName}>
      {content}
    </div>
  );
}

export interface RightPanelFooterProps extends HTMLAttributes<HTMLElement> {
  children: ReactNode;
}

/** Bottom status row with an inset top hairline. */
export function RightPanelFooter({ className, children, ...props }: RightPanelFooterProps) {
  return (
    <footer {...props} className={cn(RIGHT_PANEL_FOOTER_CLASS, className)}>
      {children}
    </footer>
  );
}

export interface RightPanelEmptyStateProps {
  icon: LucideIcon;
  title: string;
  description?: ReactNode;
  tone?: 'neutral' | 'accent' | 'danger';
  role?: 'status' | 'alert';
  ariaLabel?: string;
  action?: ReactNode;
  /** Apply the framed `.ui-info-card` + `bg-surface/80` surface (default true). */
  framed?: boolean;
  className?: string;
}

/** Empty/error/loading state; framed by default on `.ui-info-card`. */
export function RightPanelEmptyState({
  icon,
  title,
  description,
  tone = 'neutral',
  role,
  ariaLabel,
  action,
  framed = true,
  className,
}: RightPanelEmptyStateProps) {
  const tileTone: RightPanelTone =
    tone === 'danger' ? 'danger' : tone === 'accent' ? 'accent' : 'neutral';
  return (
    <div
      role={role}
      aria-label={ariaLabel}
      className={cn(
        'flex flex-col items-center justify-center gap-2 px-6 py-8 text-center',
        framed && 'ui-info-card rounded-2xl bg-surface/80',
        className,
      )}
    >
      <RightPanelIconTile icon={icon} tone={tileTone} className="size-9 rounded-xl" />
      <p
        className={cn(
          'text-[13px] font-semibold tracking-tight',
          tone === 'danger' ? 'text-danger' : 'text-foreground',
        )}
      >
        {title}
      </p>
      {description ? (
        <p className="max-w-64 text-xs leading-relaxed text-foreground-muted">{description}</p>
      ) : null}
      {action ? <div className="mt-2 flex flex-wrap items-center justify-center gap-1.5">{action}</div> : null}
    </div>
  );
}

export interface RightPanelSectionProps extends HTMLAttributes<HTMLElement> {
  as?: 'section' | 'div';
  children: ReactNode;
}

/** Shared tonal well for the upcoming per-tab redesigns. */
export function RightPanelSection({
  as = 'section',
  className,
  children,
  ...props
}: RightPanelSectionProps) {
  const Tag = as;
  return (
    <Tag {...props} className={cn(RIGHT_PANEL_SECTION_CLASS, className)}>
      {children}
    </Tag>
  );
}
