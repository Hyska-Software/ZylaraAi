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

/** Tolerance when comparing the current position with the last pin. */
const PIN_TOLERANCE_PX = 2;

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
 * The size itself is the trigger for a pin: a `ResizeObserver` on the scroller
 * and its content child, a short rAF settle chain after content changes, and a
 * frame loop that keeps the view parked while `following` is true. That last
 * loop is what catches height added without any notification (late layout,
 * images, expand animation) — and what makes following robust to async growth.
 *
 * Intent is deliberately NOT inferred from "distance from the bottom": the
 * browser dispatches the `scroll` event of our own pin asynchronously, and a
 * streamed row can grow the content before that event is delivered. Measuring
 * distance there made the follower switch itself off without any user input.
 * Only real input (wheel up, keyboard up, scrollbar drag upward) stops it;
 * reaching the end again resumes it.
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
  /** Exact `scrollTop` written by the last pin; content growth cannot forge it. */
  const lastPinnedTopRef = useRef<number | null>(null);

  const setFollowing = useCallback((next: boolean) => {
    if (followingRef.current === next) return;
    followingRef.current = next;
    setFollowingState(next);
  }, []);

  const stopFollowing = useCallback(() => {
    programmaticUntilRef.current = 0;
    setFollowing(false);
  }, [setFollowing]);

  const pin = useCallback(
    (behavior: ScrollBehavior = 'auto', force = false) => {
      const element = containerRef.current;
      if (!element) return;
      const bottom = element.scrollHeight - element.clientHeight;
      if (!force) {
        // Hidden panels (`display: none`) measure zero; there is nothing to pin.
        if (bottom <= 0) return;
        // Let an explicit smooth scroll finish: an automatic pin in the middle
        // of its animation would jump instantly and defeat the animation.
        if (behavior === 'auto' && Date.now() < programmaticUntilRef.current) return;
        // Already at the end: skip the write so the settle chain stays cheap.
        if (behavior === 'auto' && element.scrollTop >= bottom - 1) return;
      }
      const top = Math.max(0, bottom);
      lastPinnedTopRef.current = top;
      // jsdom and a few older engines expose no `Element.scrollTo`; the plain
      // `scrollTop` write keeps the pin (and the tests) working there.
      if (typeof element.scrollTo === 'function') {
        element.scrollTo({ top, behavior });
      } else {
        element.scrollTop = top;
      }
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

  /* User intent (wheel/keyboard towards the top) and position (scroll). */
  useEffect(() => {
    const element = containerRef.current;
    if (!element) return;
    const onScroll = () => {
      const distance = element.scrollHeight - element.clientHeight - element.scrollTop;
      // At the end: re-arm, including after a drag of the scrollbar thumb.
      if (distance <= threshold) {
        programmaticUntilRef.current = 0;
        setFollowing(true);
        return;
      }
      // Frames of our own smooth scroll are not user intent.
      if (Date.now() < programmaticUntilRef.current) return;
      // A scroll event from our own pin keeps scrollTop at lastPinnedTop;
      // content growth changes only the distance. Moving above that position
      // means the user dragged the thumb / paged up and took the scroll back.
      const lastPinned = lastPinnedTopRef.current;
      if (lastPinned !== null && element.scrollTop < lastPinned - PIN_TOLERANCE_PX) {
        stopFollowing();
      }
    };
    const onWheel = (event: WheelEvent) => {
      // Scrolling down may reach the end and re-arm the follow on its own.
      if (event.deltaY >= 0) return;
      stopFollowing();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        event.key === 'ArrowUp' ||
        event.key === 'PageUp' ||
        event.key === 'Home' ||
        (event.key === ' ' && event.shiftKey)
      ) {
        stopFollowing();
      }
    };
    element.addEventListener('scroll', onScroll, { passive: true });
    element.addEventListener('wheel', onWheel, { passive: true });
    element.addEventListener('keydown', onKeyDown);
    return () => {
      element.removeEventListener('scroll', onScroll);
      element.removeEventListener('wheel', onWheel);
      element.removeEventListener('keydown', onKeyDown);
    };
  }, [containerRef, setFollowing, stopFollowing, threshold]);

  /* Size is a low-latency trigger: content growth and viewport resizes pin. */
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

  /**
   * Stick-to-bottom loop. While following, no height change can leave the
   * view behind, regardless of which commit or layout pass produced it.
   * The work per frame is one measurement; the write is skipped at the end.
   */
  useEffect(() => {
    if (!following || typeof window === 'undefined') return;
    let handle = 0;
    const tick = () => {
      const element = containerRef.current;
      if (element && followingRef.current) {
        const bottom = element.scrollHeight - element.clientHeight;
        if (bottom > 0 && element.scrollTop < bottom - 1) {
          pin();
        } else if (bottom > 0) {
          lastPinnedTopRef.current = Math.max(
            lastPinnedTopRef.current ?? 0,
            element.scrollTop,
          );
        }
      }
      handle = window.requestAnimationFrame(tick);
    };
    handle = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(handle);
  }, [containerRef, following, pin]);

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
