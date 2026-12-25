import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from 'react';

/** Subpixel tolerance when deciding whether the labelled tabs overflow. */
const OVERFLOW_TOLERANCE_PX = 1;
/** Extra room required before leaving icon-only mode (prevents boundary flapping). */
const DEFAULT_EXPAND_HYSTERESIS_PX = 8;

const TAB_SLOT_SELECTOR = '[data-panel-tab-slot]';

const useIsomorphicLayoutEffect =
  typeof window !== 'undefined' ? useLayoutEffect : useEffect;

export interface UseResponsiveTabStripCompactOptions {
  /**
   * Signature of everything that changes the natural width of the labelled
   * tabs (tab ids/order, translated labels, badges, plugin tabs). Changing it
   * invalidates the cached wide measurement.
   */
  contentKey: string;
  /** Width-based fallback used when layout is unavailable (jsdom/SSR). */
  fallbackCompact: boolean;
  /** Extra room required before going from icon-only back to labels. */
  expandHysteresis?: number;
}

export interface UseResponsiveTabStripCompactResult {
  /** Effective compact mode for the current render (icon-only tabs). */
  compact: boolean;
  /** Attach to the `RightPanelTabStrip` track element. */
  trackRef: RefObject<HTMLDivElement | null>;
}

function horizontalPadding(element: HTMLElement): number {
  if (typeof window === 'undefined' || typeof window.getComputedStyle !== 'function') {
    return 0;
  }
  const style = window.getComputedStyle(element);
  const left = Number.parseFloat(style.paddingLeft);
  const right = Number.parseFloat(style.paddingRight);
  return (Number.isFinite(left) ? left : 0) + (Number.isFinite(right) ? right : 0);
}

/**
 * Natural horizontal extent of every rendered tab slot (host + plugin tabs +
 * badges), including the gaps between them. Uses visual rects only to get
 * positions; transforms are not expected while measuring.
 */
function measureSlotsExtent(track: HTMLElement): number {
  const slots = track.querySelectorAll<HTMLElement>(TAB_SLOT_SELECTOR);
  if (slots.length === 0) return 0;
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  for (const slot of slots) {
    const rect = slot.getBoundingClientRect();
    if (!(rect.width > 0)) continue;
    if (rect.left < min) min = rect.left;
    if (rect.right > max) max = rect.right;
  }
  if (!Number.isFinite(min) || !Number.isFinite(max)) return 0;
  return Math.max(0, max - min);
}

interface CompactState {
  compact: boolean;
  measuredSignature: string | null;
}

/**
 * Overflow-aware compact mode for the right-panel tab strip.
 *
 * The old heuristic (`panel width < 430`) ignored the real space left for the
 * tab track after the window-control reserve, header actions, plugin tabs and
 * the Changes badge. This hook measures the rendered tab slots against the
 * track's content box instead:
 *
 * - labelled tabs that do not fit become icon-only in the same layout pass;
 * - compact tabs expand back only with a small hysteresis, avoiding flapping;
 * - a content change while compact forces one labelled measurement pass before
 *   paint so the cached wide requirement always matches the current labels.
 *
 * When the track has no layout yet (jsdom/SSR), it falls back to the legacy
 * width threshold supplied by the caller.
 */
export function useResponsiveTabStripCompact({
  contentKey,
  fallbackCompact,
  expandHysteresis = DEFAULT_EXPAND_HYSTERESIS_PX,
}: UseResponsiveTabStripCompactOptions): UseResponsiveTabStripCompactResult {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [state, setState] = useState<CompactState>(() => ({
    compact: fallbackCompact,
    measuredSignature: null,
  }));
  const [fontEpoch, setFontEpoch] = useState(0);
  const wideRequiredRef = useRef(0);

  const signature = `${contentKey}\u0000${fontEpoch}`;
  // Content/font changes invalidate the cached wide width; render a labelled
  // pass so the layout effect can measure it before the browser paints.
  const renderedCompact = state.measuredSignature === signature ? state.compact : false;

  const renderedCompactRef = useRef(renderedCompact);
  renderedCompactRef.current = renderedCompact;
  const signatureRef = useRef(signature);
  signatureRef.current = signature;
  const fallbackRef = useRef(fallbackCompact);
  fallbackRef.current = fallbackCompact;
  const hysteresisRef = useRef(expandHysteresis);
  hysteresisRef.current = expandHysteresis;

  const apply = useCallback((nextCompact: boolean) => {
    const currentSignature = signatureRef.current;
    setState((previous) =>
      previous.compact === nextCompact && previous.measuredSignature === currentSignature
        ? previous
        : { compact: nextCompact, measuredSignature: currentSignature },
    );
  }, []);

  const evaluate = useCallback(() => {
    const track = trackRef.current;
    if (!track) return;
    if (track.clientWidth <= 0) {
      wideRequiredRef.current = 0;
      apply(fallbackRef.current);
      return;
    }
    const available = Math.max(0, track.clientWidth - horizontalPadding(track));
    if (!renderedCompactRef.current) {
      const wideRequired = measureSlotsExtent(track);
      wideRequiredRef.current = wideRequired;
      apply(wideRequired > available + OVERFLOW_TOLERANCE_PX);
      return;
    }
    const wideRequired = wideRequiredRef.current;
    if (wideRequired <= 0) {
      // Compact was chosen while the track had no layout (or before the wide
      // width was known): render one labelled pass to measure it.
      apply(false);
      return;
    }
    if (available >= wideRequired + hysteresisRef.current) {
      apply(false);
      return;
    }
    apply(true);
  }, [apply]);

  useIsomorphicLayoutEffect(() => {
    evaluate();
    if (typeof window === 'undefined') return undefined;
    const handleResize = () => evaluate();
    window.addEventListener('resize', handleResize);
    const track = trackRef.current;
    let observer: ResizeObserver | null = null;
    if (track && typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(() => evaluate());
      observer.observe(track);
    }
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', handleResize);
    };
  }, [evaluate, fallbackCompact, renderedCompact, signature]);

  useEffect(() => {
    if (typeof document === 'undefined' || !document.fonts) return undefined;
    const fonts = document.fonts;
    let cancelled = false;
    const bump = () => {
      if (!cancelled) setFontEpoch((epoch) => epoch + 1);
    };
    if (fonts.status !== 'loaded' && typeof fonts.ready?.then === 'function') {
      void fonts.ready.then(bump);
    }
    if (typeof fonts.addEventListener === 'function') {
      fonts.addEventListener('loadingdone', bump);
      return () => {
        cancelled = true;
        fonts.removeEventListener('loadingdone', bump);
      };
    }
    return () => {
      cancelled = true;
    };
  }, []);

  return { compact: renderedCompact, trackRef };
}
