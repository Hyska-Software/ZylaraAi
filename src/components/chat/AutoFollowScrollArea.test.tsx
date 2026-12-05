// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

import { AutoFollowScrollArea } from './AutoFollowScrollArea';

interface ScrollerMetrics {
  scrollHeight: number;
  clientHeight: number;
  scrollTop: number;
}

/**
 * jsdom has no layout: the prototype stub makes every scroller measure exactly
 * what the test controls, including the one the component creates on mount.
 */
function stubLayout(initial: Partial<ScrollerMetrics> = {}): ScrollerMetrics {
  const metrics: ScrollerMetrics = {
    scrollHeight: 1_200,
    clientHeight: 320,
    scrollTop: 0,
    ...initial,
  };
  Object.defineProperty(HTMLElement.prototype, 'scrollHeight', {
    configurable: true,
    get: () => metrics.scrollHeight,
  });
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', {
    configurable: true,
    get: () => metrics.clientHeight,
  });
  Object.defineProperty(HTMLElement.prototype, 'scrollTop', {
    configurable: true,
    get: () => metrics.scrollTop,
    set: (value: number) => {
      metrics.scrollTop = value;
    },
  });
  return metrics;
}

function restoreLayout(): void {
  Reflect.deleteProperty(HTMLElement.prototype, 'scrollHeight');
  Reflect.deleteProperty(HTMLElement.prototype, 'clientHeight');
  Reflect.deleteProperty(HTMLElement.prototype, 'scrollTop');
}

/** Panel with the same shape the agent trace renders (capped, scrollable). */
function panel(rows: string[]) {
  return (
    <AutoFollowScrollArea
      role="region"
      ariaLabel="Execução"
      className="max-h-80 overflow-y-auto overscroll-contain"
    >
      <ol>
        {rows.map((row) => (
          <li key={row}>{row}</li>
        ))}
      </ol>
    </AutoFollowScrollArea>
  );
}

function scroller(): HTMLElement {
  return screen.getByRole('region', { name: 'Execução' });
}

describe('AutoFollowScrollArea', () => {
  afterEach(() => {
    cleanup();
    restoreLayout();
  });

  it('opens parked on the newest row', () => {
    stubLayout();

    render(panel(['a', 'b']));

    // 1200 (content) - 320 (viewport).
    expect(scroller().scrollTop).toBe(880);
  });

  it('follows content growth while the user stays at the end', () => {
    const metrics = stubLayout();
    const { rerender } = render(panel(['a']));
    expect(scroller().scrollTop).toBe(880);

    metrics.scrollHeight = 1_600;
    rerender(panel(['a', 'b']));

    expect(scroller().scrollTop).toBe(1_280);
  });

  it('stops when the user scrolls up and resumes at the end', () => {
    const metrics = stubLayout();
    const { rerender } = render(panel(['a']));

    fireEvent.wheel(scroller(), { deltaY: -140 });
    metrics.scrollHeight = 1_600;
    rerender(panel(['a', 'b']));
    // The user's position is preserved: late rows must not yank the view.
    expect(scroller().scrollTop).toBe(880);

    metrics.scrollTop = metrics.scrollHeight - metrics.clientHeight;
    fireEvent.scroll(scroller());
    metrics.scrollHeight = 2_000;
    rerender(panel(['a', 'b', 'c']));

    expect(scroller().scrollTop).toBe(1_680);
  });

  it('leaves a panel without overflow untouched', () => {
    stubLayout({ scrollHeight: 0, clientHeight: 0, scrollTop: 0 });

    render(panel([]));

    expect(scroller().scrollTop).toBe(0);
  });
});
