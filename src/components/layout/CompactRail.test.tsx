// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

import { CompactRail } from '@/components/layout/CompactRail';
import { setLanguage } from '@/lib/i18n';
import { normalizeRailOrder, useUiStore } from '@/lib/store';

function rect(top: number, height = 36, left = 0, right = 44): DOMRect {
  return {
    top,
    bottom: top + height,
    left,
    right,
    width: right - left,
    height,
    x: left,
    y: top,
    toJSON: () => ({}),
  } as DOMRect;
}

beforeEach(async () => {
  await setLanguage('en', { persist: false });
  Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 1400 });
  useUiStore.setState({
    settingsOpen: false,
    codeView: 'session',
    agentView: 'team',
    activeAgentId: 'agent-1',
    activeChannelId: null,
    pluginPages: { chat: null, code: null, agent: null },
    codePanelOpen: false,
    agentPanelOpen: false,
    agentRightPanel: 'agent',
    enabledLayouts: { chat: true, code: true, agent: true },
    railOrder: {
      code: normalizeRailOrder('code', []),
      agent: normalizeRailOrder('agent', []),
    },
  });
});

afterEach(async () => {
  cleanup();
  vi.restoreAllMocks();
  await setLanguage('pt-BR', { persist: false });
});

describe('CompactRail', () => {
  it('shows the Code actions and marks the active navigation item', () => {
    useUiStore.setState({ codeView: 'plugins' });
    render(<CompactRail layout="code" />);

    expect(screen.getByRole('navigation', { name: 'Activity bar' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'New session' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Plugins' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: 'Skills' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Settings' })).toBeTruthy();
  });

  it('opens settings and toggles the Code panel', () => {
    render(<CompactRail layout="code" />);

    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    expect(useUiStore.getState().settingsOpen).toBe(true);

    const panel = screen.getByRole('button', { name: 'Show file panel' });
    fireEvent.click(panel);
    expect(useUiStore.getState().codePanelOpen).toBe(true);
    expect(screen.getByRole('button', { name: 'Hide file panel' })).toBeTruthy();
  });

  it('shows the Agents navigation and disables new session without an agent', () => {
    useUiStore.setState({ activeAgentId: null });
    render(<CompactRail layout="agent" />);

    expect((screen.getByRole('button', { name: 'New conversation' }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    expect(screen.getByRole('button', { name: 'Plugins' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Team' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Routines' })).toBeTruthy();
  });

  it('reorders icons with a pointer drag and persists the new order', () => {
    render(<CompactRail layout="code" />);

    const container = document.querySelector<HTMLElement>('[data-rail-container="code"]');
    expect(container).not.toBeNull();
    const ids = normalizeRailOrder('code', []);
    const root = container as HTMLElement;
    root.getBoundingClientRect = () => rect(0, ids.length * 36, 0, 44);
    ids.forEach((id, index) => {
      const item = root.querySelector<HTMLElement>(`[data-rail-item="${id}"]`);
      expect(item).not.toBeNull();
      (item as HTMLElement).getBoundingClientRect = () => rect(index * 36);
    });

    const first = root.querySelector<HTMLElement>('[data-rail-item="action:new-session"]');
    fireEvent.pointerDown(first as HTMLElement, { button: 0, clientX: 20, clientY: 18 });
    fireEvent.pointerMove(window, { clientX: 20, clientY: 110 });
    fireEvent.pointerUp(window, { clientX: 20, clientY: 110 });

    const order = useUiStore.getState().railOrder.code;
    expect(order.indexOf('action:new-session')).toBeGreaterThan(0);
    expect(new Set(order).size).toBe(order.length);
  });
});
