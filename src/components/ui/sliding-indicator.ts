import * as React from 'react';

export interface SlidingIndicatorRect {
  left: number;
  top: number;
  width: number;
  height: number;
  radius: string;
}

export interface SlidingIndicatorState extends SlidingIndicatorRect {
  /** True once an active item was located and its geometry applied. */
  placed: boolean;
  /** True one frame after first placement, enabling opacity + slide transitions. */
  ready: boolean;
}

const EMPTY_RECT: SlidingIndicatorRect = {
  left: 0,
  top: 0,
  width: 0,
  height: 0,
  radius: '',
};

const useIsomorphicLayoutEffect =
  typeof window !== 'undefined' ? React.useLayoutEffect : React.useEffect;

function sameRect(a: SlidingIndicatorRect, b: SlidingIndicatorRect): boolean {
  return (
    Math.abs(a.left - b.left) < 0.5 &&
    Math.abs(a.top - b.top) < 0.5 &&
    Math.abs(a.width - b.width) < 0.5 &&
    Math.abs(a.height - b.height) < 0.5 &&
    a.radius === b.radius
  );
}

function scheduleFrame(callback: () => void): () => void {
  if (typeof requestAnimationFrame === 'function') {
    const id = requestAnimationFrame(callback);
    return () => cancelAnimationFrame(id);
  }
  const id = setTimeout(callback, 0);
  return () => clearTimeout(id);
}

/**
 * Measures the active item inside a positioned track so a decorative indicator
 * can slide between tabs / segmented options (Clesson UI motion).
 *
 * Placement happens without a transition; transitions are enabled one frame
 * later so the indicator fades in at rest instead of flying from 0,0. The hook
 * is purely visual — keyboard/ARIA semantics remain owned by Radix.
 *
 * `observeSelector` optionally widens the ResizeObserver to sibling items (e.g.
 * all tabs) so a resize anywhere in the strip re-measures the active geometry.
 */
export function useSlidingIndicator<T extends HTMLElement>(
  containerRef: React.RefObject<T | null>,
  activeSelector: string,
  activeKey: string | number | null | undefined,
  observeSelector: string = activeSelector,
): SlidingIndicatorState {
  const [rect, setRect] = React.useState<SlidingIndicatorRect>(EMPTY_RECT);
  const [placed, setPlaced] = React.useState(false);
  const [ready, setReady] = React.useState(false);

  const measure = React.useCallback(() => {
    const container = containerRef.current;
    if (!container) return;
    const active = container.querySelector<HTMLElement>(activeSelector);
    if (!active) {
      setPlaced(false);
      return;
    }
    const containerRect = container.getBoundingClientRect();
    const activeRect = active.getBoundingClientRect();
    const computed = window.getComputedStyle(active);
    const radius = computed.borderTopLeftRadius || computed.borderRadius || '';
    const next: SlidingIndicatorRect = {
      left: activeRect.left - containerRect.left + container.scrollLeft,
      top: activeRect.top - containerRect.top + container.scrollTop,
      width: activeRect.width,
      height: activeRect.height,
      radius,
    };
    setRect((previous) => (sameRect(previous, next) ? previous : next));
    setPlaced(true);
  }, [activeSelector, containerRef]);

  useIsomorphicLayoutEffect(() => {
    measure();
    const container = containerRef.current;
    if (!container) return undefined;

    let cancelled = false;
    const observer =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => measure())
        : null;
    observer?.observe(container);
    container
      .querySelectorAll<HTMLElement>(observeSelector)
      .forEach((item) => observer?.observe(item));

    window.addEventListener('resize', measure);
    const fonts = typeof document !== 'undefined' ? document.fonts : undefined;
    if (fonts?.ready && typeof fonts.ready.then === 'function') {
      void fonts.ready.then(() => {
        if (!cancelled) measure();
      });
    }

    return () => {
      cancelled = true;
      observer?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [activeKey, activeSelector, observeSelector, containerRef, measure]);

  React.useEffect(() => {
    if (!placed || ready) return undefined;
    return scheduleFrame(() => setReady(true));
  }, [placed, ready]);

  return { ...rect, placed, ready };
}
