// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';

vi.mock('@/lib/api', () => ({ api: {} }));

// Imported after the mock.
import { useUiStore } from '@/lib/store';
import { CHROME_CORNER_PX, ChromeCornerProvider } from './ChromeCorner';
import { LayoutTopRow } from './LayoutTopRow';

/** jsdom has no media queries: the desktop row is the default under test. */
function stubMatchMedia(): void {
  window.matchMedia = vi.fn((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(() => false),
  })) as unknown as typeof window.matchMedia;
}

function renderRow(docked: boolean): { row: HTMLElement; container: HTMLElement } {
  const { container } = render(
    <ChromeCornerProvider docked={docked}>
      <LayoutTopRow leading={<span data-testid="leading">Sessão</span>}>
        <span data-testid="trailing">controles</span>
      </LayoutTopRow>
    </ChromeCornerProvider>,
  );
  const row = container.firstElementChild;
  if (!(row instanceof HTMLElement)) throw new Error('LayoutTopRow root not rendered');
  return { row, container };
}

beforeEach(() => {
  stubMatchMedia();
  cleanup();
  // Desktop sidebar open: the row does not duplicate the brand/sidebar toggle.
  useUiStore.setState({ sidebarOpen: true });
});

describe('LayoutTopRow — chrome corner reserve', () => {
  it('reserves the corner as right padding, never as a spacer child', () => {
    const { row } = renderRow(false);

    // The row's own horizontal padding stays on the left; the controls footprint
    // is added on the right only, exactly like the dock headers do.
    expect(row.style.paddingRight).toBe(`${CHROME_CORNER_PX}px`);
    // No spacer element: the last flex child is the chrome-actions wrapper.
    expect(row.lastElementChild?.hasAttribute('data-chrome-actions')).toBe(true);
  });

  it('keeps both sides symmetric while a dock owns the corner', () => {
    const { row } = renderRow(true);

    expect(row.style.paddingRight).toBe('');
    expect(row.lastElementChild?.hasAttribute('data-chrome-actions')).toBe(true);
  });

  it('drops the empty global-actions wrapper from the row flow', () => {
    const { container } = renderRow(false);

    const actions = container.querySelector('[data-chrome-actions]');
    expect(actions).toBeTruthy();
    // No plugin title-bar actions: the wrapper must be `:empty` + `empty:hidden`,
    // otherwise it would still add the row's flex `gap` after the layout controls.
    expect(actions?.children).toHaveLength(0);
    expect(actions?.className).toContain('empty:hidden');
    expect(screen.getByTestId('leading')).toBeTruthy();
    expect(screen.getByTestId('trailing')).toBeTruthy();
  });
});
