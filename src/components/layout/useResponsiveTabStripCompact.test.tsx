// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useResponsiveTabStripCompact } from './useResponsiveTabStripCompact';

interface TabSpec {
  label: string;
  wideWidth: number;
}

const COMPACT_WIDTH = 32;
const SLOT_GAP = 2;
const TRACK_CLASS = 'ui-panel-tabs';

interface HarnessProps {
  trackWidth: number;
  tabs: TabSpec[];
  contentKey: string;
  fallbackCompact?: boolean;
}

function TestStrip({ trackWidth, tabs, contentKey, fallbackCompact = false }: HarnessProps) {
  const { compact, trackRef } = useResponsiveTabStripCompact({
    contentKey,
    fallbackCompact,
  });
  return (
    <div
      ref={trackRef}
      className={TRACK_CLASS}
      role="tablist"
      data-track-width={trackWidth}
      data-compact={compact ? 'true' : 'false'}
    >
      {tabs.map((tab, index) => (
        <div
          key={`${tab.label}-${index}`}
          data-panel-tab-slot=""
          data-label={tab.label}
          data-wide-width={tab.wideWidth}
          data-compact={compact ? 'true' : 'false'}
        >
          <button type="button" role="tab" aria-label={tab.label}>
            {compact ? null : tab.label}
          </button>
        </div>
      ))}
    </div>
  );
}

function slotWidth(slot: HTMLElement): number {
  return slot.dataset.compact === 'true'
    ? COMPACT_WIDTH
    : Number(slot.dataset.wideWidth ?? 0);
}

function slotRect(slot: HTMLElement): DOMRect {
  const track = slot.closest(`.${TRACK_CLASS}`);
  const slots = track
    ? Array.from(track.querySelectorAll<HTMLElement>('[data-panel-tab-slot]'))
    : [slot];
  let left = 0;
  for (const candidate of slots) {
    const width = slotWidth(candidate);
    if (candidate === slot) {
      return {
        x: left,
        y: 0,
        left,
        top: 0,
        right: left + width,
        bottom: 32,
        width,
        height: 32,
        toJSON: () => ({}),
      } as DOMRect;
    }
    left += width + SLOT_GAP;
  }
  return {
    x: 0,
    y: 0,
    left: 0,
    top: 0,
    right: 0,
    bottom: 0,
    width: 0,
    height: 0,
    toJSON: () => ({}),
  } as DOMRect;
}

const resizeObservers: Array<{ callback: ResizeObserverCallback }> = [];

function fireResize(): void {
  act(() => {
    for (const observer of resizeObservers) {
      observer.callback([], observer as unknown as ResizeObserver);
    }
  });
}

describe('useResponsiveTabStripCompact', () => {
  const originalClientWidth = Object.getOwnPropertyDescriptor(
    HTMLElement.prototype,
    'clientWidth',
  );
  let trackWidth = 0;

  beforeEach(() => {
    resizeObservers.length = 0;
    trackWidth = 0;
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: ResizeObserverCallback) {
          resizeObservers.push({ callback });
        }
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
      configurable: true,
      get(this: HTMLElement) {
        return this.classList.contains(TRACK_CLASS) ? trackWidth : 0;
      },
    });
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLElement,
    ) {
      if (this.hasAttribute('data-panel-tab-slot')) return slotRect(this);
      return {
        x: 0,
        y: 0,
        left: 0,
        top: 0,
        right: 0,
        bottom: 0,
        width: 0,
        height: 0,
        toJSON: () => ({}),
      } as DOMRect;
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    if (originalClientWidth) {
      Object.defineProperty(HTMLElement.prototype, 'clientWidth', originalClientWidth);
    } else {
      delete (HTMLElement.prototype as { clientWidth?: unknown }).clientWidth;
    }
  });

  it('collapses labelled tabs that do not fit and expands only past the hysteresis', () => {
    trackWidth = 300;
    const tabs: TabSpec[] = [
      { label: 'Arquivos', wideWidth: 90 },
      { label: 'Alterações', wideWidth: 130 },
      { label: 'Terminal', wideWidth: 85 },
    ];
    // Extent = 90 + 2 + 130 + 2 + 85 = 309.
    render(<TestStrip trackWidth={trackWidth} tabs={tabs} contentKey="v1" />);

    expect(screen.queryByText('Arquivos')).toBeNull();
    expect(screen.getByRole('tab', { name: 'Arquivos' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Alterações' })).toBeTruthy();

    // 315 > required (309) but < required + hysteresis (317): stays compact.
    trackWidth = 315;
    fireResize();
    expect(screen.queryByText('Arquivos')).toBeNull();

    // Enough room with hysteresis: labels come back.
    trackWidth = 317;
    fireResize();
    expect(screen.getByText('Arquivos')).toBeTruthy();
    expect(screen.getByText('Alterações')).toBeTruthy();
    expect(screen.getByText('Terminal')).toBeTruthy();

    // Shrinking below the real requirement collapses again immediately.
    trackWidth = 307;
    fireResize();
    expect(screen.queryByText('Arquivos')).toBeNull();
  });

  it('re-measures when the content key changes while compact', () => {
    trackWidth = 300;
    const shorter: TabSpec[] = [
      { label: 'Files', wideWidth: 70 },
      { label: 'Changes', wideWidth: 90 },
      { label: 'Terminal', wideWidth: 80 },
    ];
    const longer: TabSpec[] = [
      { label: 'Files', wideWidth: 90 },
      { label: 'Changes', wideWidth: 130 },
      { label: 'Terminal', wideWidth: 150 },
    ];
    // Longer extent = 374, shorter extent = 244.
    const { rerender } = render(
      <TestStrip trackWidth={trackWidth} tabs={shorter} contentKey="locale-a" />,
    );
    // 244 fits in 300: starts labelled.
    expect(screen.getByText('Files')).toBeTruthy();

    rerender(<TestStrip trackWidth={trackWidth} tabs={longer} contentKey="locale-b" />);
    // 374 does not fit: compact, and the new wide requirement is cached.
    expect(screen.queryByText('Files')).toBeNull();

    // Would fit the old shorter content, but not the new one: stays compact.
    trackWidth = 320;
    fireResize();
    expect(screen.queryByText('Files')).toBeNull();

    // Requires 374 + 8 = 382.
    trackWidth = 382;
    fireResize();
    expect(screen.getByText('Files')).toBeTruthy();
    expect(screen.getByText('Terminal')).toBeTruthy();
  });

  it('expands after a content change when the new labels fit', () => {
    trackWidth = 300;
    const longer: TabSpec[] = [
      { label: 'Arquivos', wideWidth: 90 },
      { label: 'Alterações', wideWidth: 130 },
      { label: 'Terminal', wideWidth: 150 },
    ];
    const shorter: TabSpec[] = [
      { label: 'Arquivos', wideWidth: 70 },
      { label: 'Alterações', wideWidth: 80 },
      { label: 'Terminal', wideWidth: 70 },
    ];
    const { rerender } = render(
      <TestStrip trackWidth={trackWidth} tabs={longer} contentKey="wide-labels" />,
    );
    expect(screen.queryByText('Arquivos')).toBeNull();

    rerender(<TestStrip trackWidth={trackWidth} tabs={shorter} contentKey="short-labels" />);
    expect(screen.getByText('Arquivos')).toBeTruthy();
  });

  it('falls back without layout and recovers once the track is measurable', () => {
    trackWidth = 0;
    const tabs: TabSpec[] = [
      { label: 'Arquivos', wideWidth: 90 },
      { label: 'Alterações', wideWidth: 130 },
      { label: 'Terminal', wideWidth: 85 },
    ];
    const { rerender } = render(
      <TestStrip trackWidth={0} tabs={tabs} contentKey="v1" fallbackCompact />,
    );
    expect(screen.queryByText('Arquivos')).toBeNull();

    // Track gains layout (e.g. panel open animation finished): measure and
    // expand when the labels fit.
    trackWidth = 500;
    fireResize();
    expect(screen.getByText('Arquivos')).toBeTruthy();

    rerender(<TestStrip trackWidth={0} tabs={tabs} contentKey="v1" fallbackCompact={false} />);
    expect(screen.getByText('Arquivos')).toBeTruthy();
  });
});
