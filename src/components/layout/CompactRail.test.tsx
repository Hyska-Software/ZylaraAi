// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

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
    expect(screen.getByRole('img', { name: 'App' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Toggle sidebar' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'New session' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Plugins' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: 'Skills' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Settings' })).toBeTruthy();
  });

  it('opens settings but leaves the panel toggle in the Code header', () => {
    render(<CompactRail layout="code" />);

    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    expect(useUiStore.getState().settingsOpen).toBe(true);

    expect(screen.queryByRole('button', { name: /file panel/ })).toBeNull();
    expect(useUiStore.getState().codePanelOpen).toBe(false);
  });

  it('shows the Agents navigation without the new conversation button', () => {
    useUiStore.setState({ activeAgentId: null });
    render(<CompactRail layout="agent" />);

    expect(screen.queryByRole('button', { name: 'New conversation' })).toBeNull();
    expect(screen.getByRole('img', { name: 'App' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Toggle sidebar' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Plugins' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Team' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Routines' })).toBeTruthy();
  });

  it('toggles the left sidebar from the rail', () => {
    useUiStore.setState({ sidebarOpen: true });
    render(<CompactRail layout="code" />);

    fireEvent.click(screen.getByRole('button', { name: 'Toggle sidebar' }));
    expect(useUiStore.getState().sidebarOpen).toBe(false);
  });

  it('shows the shared tooltip on rail icons without a native title', async () => {
    const user = userEvent.setup();
    render(<CompactRail layout="code" />);

    const settings = screen.getByRole('button', { name: 'Settings' });
    expect(settings.getAttribute('title')).toBeNull();

    await user.hover(settings);
    const tooltip = await screen.findByRole('tooltip');
    expect(tooltip.textContent).toBe('Settings');
  });

  it('reorders icons with a pointer drag and persists the new order', () => {
    render(<CompactRail layout="code" />);

    const container = document.querySelector<HTMLElement>('[data-rail-container="code"]');
    expect(container).not.toBeNull();
    const ids = normalizeRailOrder('code', []).filter(
      (id) => id !== 'action:settings' && id !== 'action:layout-switch',
    );
    const root = container as HTMLElement;
    root.getBoundingClientRect = () => rect(0, ids.length * 36, 0, 44);
    ids.forEach((id, index) => {
      const item = root.querySelector<HTMLElement>(`[data-rail-item="${id}"]`);
      expect(item).not.toBeNull();
      (item as HTMLElement).getBoundingClientRect = () => rect(index * 36);
    });

    const first = root.querySelector<HTMLElement>('[data-rail-item="action:brand"]');
    fireEvent.pointerDown(first as HTMLElement, { button: 0, clientX: 20, clientY: 18 });
    fireEvent.pointerMove(window, { clientX: 20, clientY: 110 });
    fireEvent.pointerUp(window, { clientX: 20, clientY: 110 });

    const order = useUiStore.getState().railOrder.code;
    expect(order.indexOf('action:brand')).toBeGreaterThan(0);
    expect(new Set(order).size).toBe(order.length);
  });

  it('keeps Settings and the layout selector pinned in the footer', () => {
    render(<CompactRail layout="code" />);

    const footer = document.querySelector<HTMLElement>('[data-rail-footer="code"]');
    expect(footer).not.toBeNull();
    const settings = screen.getByRole('button', { name: 'Settings' });
    const selector = screen.getByRole('group', { name: 'Application mode' });
    expect((footer as HTMLElement).contains(settings)).toBe(true);
    expect((footer as HTMLElement).contains(selector)).toBe(true);
    expect(settings.hasAttribute('data-rail-fixed')).toBe(true);
    expect(selector.hasAttribute('data-rail-fixed')).toBe(true);
    expect(settings.hasAttribute('aria-keyshortcuts')).toBe(false);
    expect(selector.hasAttribute('aria-keyshortcuts')).toBe(false);
    expect(
      document.querySelector('[data-rail-container="code"] [data-rail-fixed]'),
    ).toBeNull();
  });

  it('switches layouts from the pinned selector', async () => {
    const user = userEvent.setup();
    useUiStore.setState({ layoutMode: 'code' });
    render(<CompactRail layout="code" />);

    await user.click(screen.getByRole('button', { name: 'Application mode' }));
    const menu = await screen.findByRole('menu');
    await user.click(within(menu).getByRole('menuitem', { name: 'Chat' }));

    expect(useUiStore.getState().layoutMode).toBe('chat');
  });

  it('switches layouts with the pointerdown sequence used by Radix menus', async () => {
    useUiStore.setState({ layoutMode: 'code' });
    render(<CompactRail layout="code" />);

    fireEvent.pointerDown(screen.getByRole('button', { name: 'Application mode' }), {
      button: 0,
      pointerType: 'mouse',
    });
    const menu = await screen.findByRole('menu');
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Agents' }));

    expect(useUiStore.getState().layoutMode).toBe('agent');
  });
});
