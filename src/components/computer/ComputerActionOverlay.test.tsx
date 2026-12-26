// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';

import type { ComputerLiveActivity } from '@/lib/types';
import { ComputerActionOverlay } from './ComputerActionOverlay';

const frame = { width: 1600, height: 900 };

function activity(overrides: Partial<ComputerLiveActivity> = {}): ComputerLiveActivity {
  return {
    conversationId: 'conv-1',
    actionId: 'action-1',
    turnId: 'turn-1',
    tool: 'computer_act',
    target: 'desktop',
    op: 'click',
    phase: 'acting',
    x: 800,
    y: 450,
    fromX: null,
    fromY: null,
    toX: null,
    toY: null,
    reference: null,
    textLength: null,
    errorCode: null,
    result: null,
    startedAt: 1,
    updatedAt: 2,
    ...overrides,
  };
}

let originalGetBoundingClientRect: typeof HTMLElement.prototype.getBoundingClientRect;

beforeEach(() => {
  originalGetBoundingClientRect = HTMLElement.prototype.getBoundingClientRect;
  HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    return {
      x: 0,
      y: 0,
      top: 0,
      left: 0,
      right: 800,
      bottom: 600,
      width: 800,
      height: 600,
      toJSON: () => ({}),
    } as DOMRect;
  };
});

afterEach(() => {
  HTMLElement.prototype.getBoundingClientRect = originalGetBoundingClientRect;
  cleanup();
});

describe('ComputerActionOverlay', () => {
  it('draws a click ring at the contained frame point and never captures pointer events', () => {
    render(<ComputerActionOverlay activity={activity()} target="desktop" frame={frame} />);

    const overlay = screen.getByTestId('computer-action-overlay');
    expect(overlay.getAttribute('aria-hidden')).toBe('true');
    expect(overlay.className).toContain('pointer-events-none');
    expect(overlay.getAttribute('data-phase')).toBe('acting');

    const point = screen.getByTestId('computer-action-point') as HTMLElement;
    // Frame 1600x900 inside 800x600 is letterboxed vertically (75px top/bottom).
    expect(point.style.left).toBe('400px');
    expect(point.style.top).toBe('300px');
    expect(point.innerHTML).toContain('motion-safe:animate-ping');
    expect(screen.queryByTestId('computer-action-chip')).toBeNull();
  });

  it('draws a dashed drag line between the mapped endpoints', () => {
    render(
      <ComputerActionOverlay
        activity={activity({ op: 'drag', x: null, y: null, fromX: 0, fromY: 0, toX: 1600, toY: 900 })}
        target="desktop"
        frame={frame}
      />,
    );

    const line = document.querySelector('line');
    expect(line?.getAttribute('x1')).toBe('0');
    expect(line?.getAttribute('y1')).toBe('75');
    expect(line?.getAttribute('x2')).toBe('800');
    expect(line?.getAttribute('y2')).toBe('525');
    expect(line?.getAttribute('stroke-dasharray')).toBe('5 4');
    expect(screen.queryByTestId('computer-action-point')).toBeNull();
  });

  it('shows a ref chip for browser ref actions without inventing a cursor position', () => {
    render(
      <ComputerActionOverlay
        activity={activity({ target: 'browser', tool: 'browser_click', op: 'click', x: null, y: null, reference: 'e3' })}
        target="browser"
        frame={frame}
      />,
    );

    expect(screen.getByTestId('computer-action-chip').textContent).toContain('Clicou na página · e3');
    expect(screen.queryByTestId('computer-action-point')).toBeNull();
  });

  it('shows observing and awaiting-approval chips without coordinates', () => {
    const { rerender } = render(
      <ComputerActionOverlay
        activity={activity({ tool: 'computer_observe', op: 'observe', phase: 'observing', x: null, y: null })}
        target="desktop"
        frame={frame}
      />,
    );
    expect(screen.getByTestId('computer-action-chip').textContent).toContain('Observando a tela');

    rerender(
      <ComputerActionOverlay
        activity={activity({ phase: 'awaiting_approval', op: 'click', x: 100, y: 100 })}
        target="desktop"
        frame={frame}
      />,
    );
    expect(screen.getByTestId('computer-action-chip').textContent).toContain('Aguardando sua aprovação');
  });

  it('hides markers for finished/error phases and mismatched targets', () => {
    const { rerender } = render(
      <ComputerActionOverlay activity={activity({ phase: 'done' })} target="desktop" frame={frame} />,
    );
    expect(screen.getByTestId('computer-action-overlay').getAttribute('data-phase')).toBe('idle');
    expect(screen.queryByTestId('computer-action-point')).toBeNull();
    expect(screen.queryByTestId('computer-action-chip')).toBeNull();

    rerender(<ComputerActionOverlay activity={activity()} target="browser" frame={frame} />);
    expect(screen.queryByTestId('computer-action-point')).toBeNull();

    rerender(<ComputerActionOverlay activity={activity({ phase: 'error' })} target="desktop" frame={frame} />);
    expect(screen.queryByTestId('computer-action-point')).toBeNull();
  });

  it('does not render visible markers without a frame but still shows an acting chip', () => {
    render(<ComputerActionOverlay activity={activity()} target="desktop" frame={null} />);
    expect(screen.queryByTestId('computer-action-point')).toBeNull();
    expect(screen.getByTestId('computer-action-chip').textContent).toContain('Clicou no desktop');
  });

  it('never renders typed text, error codes or markup from the activity', () => {
    const hostile = {
      ...activity({ op: 'type', x: null, y: null, textLength: 12, errorCode: 'SOME_ERROR' }),
      text: 'segredo-digitado',
    } as ComputerLiveActivity;
    const { container } = render(
      <ComputerActionOverlay activity={hostile} target="desktop" frame={frame} />,
    );
    expect(container.textContent).not.toContain('segredo-digitado');
    expect(container.textContent).not.toContain('SOME_ERROR');
    expect(container.textContent).toContain('Digitou no desktop');

    cleanup();
    render(
      <ComputerActionOverlay
        activity={activity({ x: null, y: null, reference: '<b>not html</b>' })}
        target="desktop"
        frame={frame}
      />,
    );
    const chip = screen.getByTestId('computer-action-chip');
    expect(chip.querySelector('b')).toBeNull();
    expect(chip.textContent).toContain('<b>not html</b>');
  });
});
