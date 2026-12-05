import { useLayoutEffect, useRef, type ReactNode } from 'react';

import { useAutoFollowScroll } from './useAutoFollowScroll';

export interface AutoFollowScrollAreaProps {
  /** Scroll container id (the trigger's `aria-controls` target). */
  id?: string;
  role?: 'region';
  ariaLabel?: string;
  className?: string;
  children: ReactNode;
}

/**
 * Height-capped scroll area for live agent output (the Chat thinking block and
 * the per-stretch execution groups of Code/Agentes).
 *
 * It opens parked on the newest row and keeps following content growth while
 * the user stays at the end — the same intent rules as the transcript
 * (`useAutoFollowScroll`): scrolling up hands the scroll back, reaching the
 * end again resumes the pin.
 */
export function AutoFollowScrollArea({
  id,
  role,
  ariaLabel,
  className,
  children,
}: AutoFollowScrollAreaProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const { scrollToEnd, notifyContentChanged } = useAutoFollowScroll({
    containerRef: scrollRef,
  });

  // Opening the panel must show the current execution, not its first step.
  useLayoutEffect(() => {
    scrollToEnd('auto');
  }, [scrollToEnd]);

  // Streamed rows, reasoning deltas and Markdown highlight land in later
  // commits; the hook re-pins only while the user is parked at the end.
  useLayoutEffect(() => {
    notifyContentChanged();
  });

  return (
    <div
      ref={scrollRef}
      id={id}
      role={role}
      aria-label={ariaLabel}
      className={className}
    >
      {children}
    </div>
  );
}
