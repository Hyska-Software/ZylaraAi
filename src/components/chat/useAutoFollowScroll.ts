import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';

/** Distance (px) from the end still treated as "parked at the latest content". */
export const AUTO_FOLLOW_THRESHOLD = 24;

/**
 * Frames the pin keeps running after one size change. A streamed row can grow
 * after the commit that rendered it (Markdown highlight, images, the collapse
 * animation of the execution groups), so one `scrollTo` per content change
 * lands short of the real end.
 */
const SETTLE_FRAMES = 3;

/**
 * Window (ms) in which a programmatic smooth scroll is not read as user
 * intent. Its intermediate frames are far from the end by definition.
 */
const SMOOTH_SCROLL_WINDOW_MS = 600;

export interface AutoFollowScrollOptions {
  /** Element with `overflow-y-auto` that owns the transcript. */
  containerRef: RefObject<HTMLElement | null>;
  /** Distance from the end still considered the end (default `AUTO_FOLLOW_THRESHOLD`). */
  threshold?: number;
}

export interface AutoFollowScroll {
  /** `false` once the user scrolled away from the end. */
  following: boolean;
  /** Scrolls to the latest content and re-arms the follow. */
  scrollToEnd: (behavior?: ScrollBehavior) => void;
  /**
   * Re-evaluates the content size after a change that did not come from a
   * resize (message patch, branch swap). Also the path used where
   * `ResizeObserver` is unavailable (jsdom, older webviews).
   */
  notifyContentChanged: () => void;
}

/**
 * Keeps a transcript pinned to its latest content while a turn streams, and
 * hands the scroll back to the user as soon as they scroll away from the end.
 *
 * `ChatView` used to scroll only inside a layout effect keyed on the `messages`
 * array identity. During a long tool run the transcript grows for reasons that
 * do not touch that array (rows mounting and gaining height in later frames,
 * async Markdown highlighting, images, the live "Working for …" line), so the
 * pin ran before the final height existed and the view drifted away from the
 * bottom. Here the size itself is the trigger: a `ResizeObserver` on the
 * scroller and on its content child, plus a short rAF settle chain.
 */
export function useAutoFollowScroll({
  containerRef,
  threshold = AUTO_FOLLOW_THRESHOLD,
}: AutoFollowScrollOptions): AutoFollowScroll {
  const followingRef = useRef(true);
  const [following, setFollowingState] = useState(true);
  const frameRef = useRef<number | null>(null);
  const observerRef = useRef<ResizeObserver | null>(null);
  const observedRef = useRef<Element | null>(null);
  /** Timestamp until which a scroll event belongs to our own smooth scroll. */
  const programmaticUntilRef = useRef(0);

  const setFollowing = useCallback((next: boolean) => {
    if (followingRef.current === next) return;
    followingRef.current = next;
    setFollowingState(next);
  }, []);

  const pin = useCallback(
    (behavior: ScrollBehavior = 'auto', force = false) => {
      const element = containerRef.current;
      if (!element) return;
      const bottom = element.scrollHeight - element.clientHeight;
      if (!force) {
        // Hidden panels (`display: none`) measure zero; there is nothing to pin.
        if (bottom <= 0) return;
        // Already at the end: skip the write so the settle chain stays cheap.
        if (behavior === 'auto' && element.scrollTop >= bottom - 1) return;
      }
      element.scrollTo({ top: Math.max(0, bottom), behavior });
    },
    [containerRef],
  );

  const schedulePin = useCallback(() => {
    if (typeof window === 'undefined') return;
    if (frameRef.current !== null) return;
    let remaining = SETTLE_FRAMES;
    const step = () => {
      frameRef.current = null;
      if (!followingRef.current) return;
      pin();
      remaining -= 1;
      if (remaining > 0) frameRef.current = window.requestAnimationFrame(step);
    };
    frameRef.current = window.requestAnimationFrame(step);
  }, [pin]);

  /** Observes the current content wrapper (the branch below the scroller). */
  const observeContent = useCallback(() => {
    const observer = observerRef.current;
    const element = containerRef.current;
    if (!observer || !element) return;
    const content = element.firstElementChild;
    if (!content || content === observedRef.current) return;
    if (observedRef.current) observer.unobserve(observedRef.current);
    observedRef.current = content;
    observer.observe(content);
  }, [containerRef]);

  const notifyContentChanged = useCallback(() => {
    observeContent();
    if (!followingRef.current) return;
    // Pin in the same commit that changed the content (no visible gap on
    // streamed deltas) and keep the settle chain for height that lands later.
    pin();
    schedulePin();
  }, [observeContent, pin, schedulePin]);

  const scrollToEnd = useCallback(
    (behavior: ScrollBehavior = 'auto') => {
      setFollowing(true);
      programmaticUntilRef.current =
        behavior === 'smooth' ? Date.now() + SMOOTH_SCROLL_WINDOW_MS : 0;
      // Explicit request: scroll even when the panel measures zero (it is
      // about to be shown), so callers/tests always observe the intent.
      pin(behavior, true);
    },
    [pin, setFollowing],
  );

  /* User intent (wheel towards the top) and position (scroll). */
  useEffect(() => {
    const element = containerRef.current;
    if (!element) return;
    const onScroll = () => {
      const distance = element.scrollHeight - element.clientHeight - element.scrollTop;
      if (distance <= threshold) {
        programmaticUntilRef.current = 0;
        setFollowing(true);
        return;
      }
      if (Date.now() < programmaticUntilRef.current) return;
      setFollowing(false);
    };
    const onWheel = (event: WheelEvent) => {
      // Scrolling down may reach the end and re-arm the follow on its own.
      if (event.deltaY >= 0) return;
      programmaticUntilRef.current = 0;
      setFollowing(false);
    };
    element.addEventListener('scroll', onScroll, { passive: true });
    element.addEventListener('wheel', onWheel, { passive: true });
    return () => {
      element.removeEventListener('scroll', onScroll);
      element.removeEventListener('wheel', onWheel);
    };
  }, [containerRef, setFollowing, threshold]);

  /* Size is the trigger: content growth and viewport resizes both pin. */
  useEffect(() => {
    const element = containerRef.current;
    if (!element || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      if (followingRef.current) schedulePin();
    });
    observerRef.current = observer;
    observedRef.current = null;
    observer.observe(element);
    observeContent();
    return () => {
      observerRef.current = null;
      observedRef.current = null;
      observer.disconnect();
    };
  }, [containerRef, observeContent, schedulePin]);

  useEffect(
    () => () => {
      if (frameRef.current !== null && typeof window !== 'undefined') {
        window.cancelAnimationFrame(frameRef.current);
      }
      frameRef.current = null;
    },
    [],
  );

  return { following, scrollToEnd, notifyContentChanged };
}
