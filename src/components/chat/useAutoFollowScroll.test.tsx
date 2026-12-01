// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useRef } from 'react';

import { useAutoFollowScroll, type AutoFollowScroll } from './useAutoFollowScroll';

interface ScrollerMetrics {
  scrollHeight: number;
  clientHeight: number;
  scrollTop: number;
}

/** jsdom has no layout: the scroller measures exactly what the test controls. */
function stubScroller(element: HTMLElement, initial: Partial<ScrollerMetrics> = {}): ScrollerMetrics {
  const metrics: ScrollerMetrics = {
    scrollHeight: 2_000,
    clientHeight: 600,
    scrollTop: 1_400,
    ...initial,
  };
  Object.defineProperty(element, 'scrollHeight', {
    configurable: true,
    get: () => metrics.scrollHeight,
  });
  Object.defineProperty(element, 'clientHeight', {
    configurable: true,
    get: () => metrics.clientHeight,
  });
  Object.defineProperty(element, 'scrollTop', {
    configurable: true,
    get: () => metrics.scrollTop,
    set: (value: number) => {
      metrics.scrollTop = value;
    },
  });
  element.scrollTo = ((options: ScrollToOptions | number, y?: number) => {
    const top = typeof options === 'number' ? (y ?? 0) : (options.top ?? 0);
    metrics.scrollTop = Math.max(0, Math.min(top, metrics.scrollHeight - metrics.clientHeight));
  }) as HTMLElement['scrollTo'];
  return metrics;
}

interface ApiRef {
  current: AutoFollowScroll;
}

function Harness({ apiRef }: { apiRef: ApiRef }) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const api = useAutoFollowScroll({ containerRef: scrollRef });
  apiRef.current = api;
  return (
    <div ref={scrollRef} data-testid="scroller">
      <div data-testid="content">conteúdo</div>
    </div>
  );
}

function mount(initial?: Partial<ScrollerMetrics>): { api: ApiRef; metrics: ScrollerMetrics; scroller: HTMLElement } {
  const api: ApiRef = { current: null as unknown as AutoFollowScroll };
  render(<Harness apiRef={api} />);
  const scroller = screen.getByTestId('scroller');
  const metrics = stubScroller(scroller, initial);
  return { api, metrics, scroller };
}

/** Flushes the rAF chain the follower schedules after a content change. */
async function settle(): Promise<void> {
  await act(async () => {
    await new Promise<void>((resolve) => {
      window.setTimeout(resolve, 80);
    });
  });
}

/** A wheel towards the top is intent, not just a position: following stops at once. */
function scrollUp(scroller: HTMLElement, api: ApiRef): void {
  fireEvent.wheel(scroller, { deltaY: -140 });
  expect(api.current.following).toBe(false);
}

describe('useAutoFollowScroll', () => {
  afterEach(() => {
    cleanup();
  });

  it('pins to the end when the content grows while following', async () => {
    const { api, metrics } = mount();

    metrics.scrollHeight = 2_400;
    act(() => {
      api.current.notifyContentChanged();
    });
    await settle();

    expect(metrics.scrollTop).toBe(1_800);
  });

  it('stops following as soon as the user scrolls up', async () => {
    const { api, metrics, scroller } = mount();

    scrollUp(scroller, api);
    metrics.scrollTop = 1_200;

    metrics.scrollHeight = 2_600;
    act(() => {
      api.current.notifyContentChanged();
    });
    await settle();

    // The user's position is preserved: late height must not yank the view.
    expect(metrics.scrollTop).toBe(1_200);
    expect(api.current.following).toBe(false);
  });

  it('resumes when the user reaches the end again', async () => {
    const { api, metrics, scroller } = mount();

    scrollUp(scroller, api);
    metrics.scrollTop = 1_800;
    fireEvent.scroll(scroller);
    expect(api.current.following).toBe(true);

    metrics.scrollHeight = 3_000;
    act(() => {
      api.current.notifyContentChanged();
    });
    await settle();

    expect(metrics.scrollTop).toBe(2_400);
  });

  it('re-arms following when scrollToEnd is called', async () => {
    const { api, metrics, scroller } = mount();

    scrollUp(scroller, api);
    metrics.scrollTop = 1_200;

    act(() => {
      api.current.scrollToEnd('auto');
    });

    expect(api.current.following).toBe(true);
    expect(metrics.scrollTop).toBe(1_400);
  });

  it('does not mistake a programmatic smooth scroll for a user scroll', async () => {
    const { api, metrics, scroller } = mount();

    act(() => {
      api.current.scrollToEnd('smooth');
    });
    // Frames of the smooth animation are not intent to stop following.
    metrics.scrollTop = 1_000;
    fireEvent.scroll(scroller);
    expect(api.current.following).toBe(true);

    metrics.scrollHeight = 2_400;
    act(() => {
      api.current.notifyContentChanged();
    });
    await settle();

    // The animation is left alone, but following is still armed.
    expect(metrics.scrollTop).toBe(1_000);
    expect(api.current.following).toBe(true);
  });

  it('ignores containers without overflow', async () => {
    const { api, metrics } = mount({ scrollHeight: 0, clientHeight: 0, scrollTop: 0 });

    metrics.scrollHeight = 0;
    act(() => {
      api.current.notifyContentChanged();
    });
    await settle();

    expect(metrics.scrollTop).toBe(0);
  });

  it('keeps following when a pin scroll event arrives after more content grew', async () => {
    const { api, metrics, scroller } = mount();

    metrics.scrollHeight = 2_400;
    act(() => {
      api.current.notifyContentChanged();
    });
    expect(metrics.scrollTop).toBe(1_800);

    // The browser delivers the scroll event from our own pin only after the
    // next streamed row has already made the content taller.
    metrics.scrollHeight = 2_800;
    fireEvent.scroll(scroller);

    expect(api.current.following).toBe(true);
    await settle();
    expect(metrics.scrollTop).toBe(2_200);
  });

  it('keeps pinning when height grows without a resize notification', async () => {
    const { metrics } = mount();

    // No notifyContentChanged and no ResizeObserver callback: only the frame
    // loop can notice this growth.
    metrics.scrollHeight = 2_600;
    await settle();

    expect(metrics.scrollTop).toBe(2_000);
  });

  it('stops when the user drags the scrollbar up', async () => {
    const { api, metrics, scroller } = mount();

    act(() => {
      api.current.scrollToEnd('auto');
    });
    expect(api.current.following).toBe(true);

    metrics.scrollTop = 1_100;
    fireEvent.scroll(scroller);
    expect(api.current.following).toBe(false);

    metrics.scrollHeight = 3_000;
    await settle();
    expect(metrics.scrollTop).toBe(1_100);
  });

  it('stops on keyboard scrolling towards the top', () => {
    const { api, scroller } = mount();

    fireEvent.keyDown(scroller, { key: 'ArrowUp' });
    expect(api.current.following).toBe(false);
  });

  it('lets an explicit smooth scroll finish without an automatic pin', async () => {
    const { api, metrics, scroller } = mount();
    const scrollTo = vi.spyOn(scroller, 'scrollTo');

    act(() => {
      api.current.scrollToEnd('smooth');
    });
    expect(scrollTo).toHaveBeenCalledWith(expect.objectContaining({ behavior: 'smooth' }));
    scrollTo.mockClear();

    metrics.scrollHeight = 2_400;
    act(() => {
      api.current.notifyContentChanged();
    });
    await settle();

    expect(scrollTo).not.toHaveBeenCalledWith(expect.objectContaining({ behavior: 'auto' }));
    expect(api.current.following).toBe(true);
  });
});
