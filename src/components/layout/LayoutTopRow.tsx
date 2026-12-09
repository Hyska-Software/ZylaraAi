/**
 * 40px chrome row shared by the three layouts (DESIGN §5).
 *
 * It replaces the old 56px title bar: the row is the layout's own header, so it
 * carries the layout identity on the left and the app chrome (global actions +
 * the reserved window-controls corner) on the right. The brand and the sidebar
 * toggle appear here only when the sidebar itself is not visible (collapsed or
 * compact drawer), so the app icon is never lost and never duplicated.
 */
import type { ReactNode } from 'react';
import { useUiStore } from '@/lib/store';
import { cn } from '@/lib/utils';
import { ChromeBrand, DragSpacer, SidebarToggle } from './ChromeBrand';
import { GlobalActions } from './ChromeActions';
import { useChromeCornerReservePx } from './ChromeCorner';
import { useCompactRailEnabled, useIsCompact } from './hooks';
import { DRAG_ROW_CLASS, useWindowDragProps } from './windowChrome';

export interface LayoutTopRowProps {
  /** Layout identity: title, tabs context, chips. */
  leading?: ReactNode;
  /** Layout-specific controls, placed before the global chrome cluster. */
  children?: ReactNode;
  /** Overrides the automatic "sidebar is hidden" detection. */
  showBrand?: boolean;
  /** Which surface owns the window-controls corner (see `useChromeCornerReserve`). */
  reserveRole?: 'center' | 'dock';
  className?: string;
}

export function LayoutTopRow({
  leading,
  children,
  showBrand,
  reserveRole = 'center',
  className,
}: LayoutTopRowProps) {
  const isCompact = useIsCompact();
  const sidebarOpen = useUiStore((state) => state.sidebarOpen);
  const layoutMode = useUiStore((state) => state.layoutMode);
  const compactRailEnabled = useCompactRailEnabled();
  /* The compact rail (Code/Agents) already carries the app brand, so the
     center chrome must not mount `app.titlebar.brand` a second time. */
  const railVisible =
    compactRailEnabled && (layoutMode === 'code' || layoutMode === 'agent');
  const showSidebarChrome = showBrand ?? ((isCompact || !sidebarOpen) && !railVisible);
  const reserve = useChromeCornerReservePx(reserveRole);
  const drag = useWindowDragProps();

  return (
    <div
      {...drag}
      /* The corner is reserved as the row's own right padding, never as a
         spacer child: the row uses a flex `gap`, so a trailing spacer would add
         `gap` on both sides of it and leave the right cluster further from the
         edge than the left one. */
      style={reserve > 0 ? { paddingRight: reserve } : undefined}
      className={cn(
        'relative flex h-10 shrink-0 items-center gap-2 px-2',
        DRAG_ROW_CLASS,
        className,
      )}
    >
      {showSidebarChrome ? (
        <>
          <ChromeBrand />
          <SidebarToggle />
        </>
      ) : null}

      {leading}
      <DragSpacer />
      {children}
      <GlobalActions />
    </div>
  );
}
