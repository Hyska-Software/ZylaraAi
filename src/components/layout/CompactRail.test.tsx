// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { CompactRail } from '@/components/layout/CompactRail';
import { setLanguage } from '@/lib/i18n';
import {
  initialUpdateState,
  normalizeRailOrder,
  useChatStore,
  useUiStore,
  useUpdateStore,
  useZylaraAiStore,
} from '@/lib/store';
import type { Conversation, ZylaraAuthStatus, ZylaraOverview } from '@/lib/types';

function conversation(overrides: Partial<Conversation> = {}): Conversation {
  return {
    id: 'c-1',
    title: 'Session',
    createdAt: 1,
    updatedAt: 1,
    pinned: false,
    providerId: 'opencode-go',
    modelId: 'deepseek-v4.1-flash',
    messageCount: 0,
    preview: null,
    mode: 'code',
    ...overrides,
  };
}

const zylaraSignedOut: ZylaraAuthStatus = {
  state: 'signed-out',
  account: null,
  accessExpiresAt: null,
  hasRefreshToken: false,
  apiKeyConfigured: false,
  webBaseUrl: 'https://zylara.dev',
  apiBaseUrl: 'https://api.zylara.dev',
  billingUrl: 'https://zylara.dev/billing',
  apiKeysUrl: 'https://zylara.dev/api-keys',
};

const zylaraSignedIn: ZylaraAuthStatus = {
  ...zylaraSignedOut,
  state: 'signed-in',
  account: { email: 'user@example.com', name: 'User' },
  hasRefreshToken: true,
};

const zylaraOverview: ZylaraOverview = {
  account: {
    id: 'user-1',
    email: 'user@example.com',
    name: 'User',
    emailVerified: true,
    createdAt: '2026-12-01T00:00:00Z',
  },
  credits: {
    balanceMicroCredits: 8_000_000_000,
    heldMicroCredits: 0,
    availableMicroCredits: 8_000_000_000,
    lowBalance: false,
    lowBalanceThresholdMicroCredits: 1_000_000_000,
    creditValueMicroUsd: 930,
  },
  quota: {
    monthlyLimitMicroCredits: null,
    monthlySpentMicroCredits: 200,
    monthlyHeldMicroCredits: 0,
    monthlyRemainingMicroCredits: null,
    periodStart: '2026-12-01T00:00:00Z',
    periodEnd: '2027-01-01T00:00:00Z',
  },
  subscription: null,
  apiKeyConfigured: false,
  billingConfigured: true,
};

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
  useChatStore.setState({ activeId: null, conversations: [] });
  useUpdateStore.setState(initialUpdateState());
  useZylaraAiStore.setState({
    status: zylaraSignedOut,
    statusLoading: false,
    overview: null,
    overviewLoading: false,
    error: null,
  });
  useUiStore.setState({
    settingsOpen: false,
    codeView: 'session',
    activeWorkspaceId: null,
    agentView: 'team',
    activeAgentId: 'agent-1',
    activeChannelId: null,
    pluginPages: { chat: null, code: null, agent: null },
    codePanelOpen: false,
    agentPanelOpen: false,
    agentRightPanel: 'agent',
    agentTaskBoardOpen: false,
    agentEditor: null,
    sidebarOpen: true,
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

    const rail = screen.getByRole('navigation', { name: 'Activity bar' });
    expect(rail.className).toContain('bg-background');
    expect(rail.className).not.toContain('bg-surface');
    expect(rail.className).not.toContain('border-r');
    expect(screen.getByRole('img', { name: 'App' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Toggle sidebar' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'New session' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Plugins' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: 'Skills' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Settings' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Apps' })).toBeTruthy();
  });

  it('opens the apps catalog from the Code and Agents rail', () => {
    const code = render(<CompactRail layout="code" />);
    fireEvent.click(screen.getByRole('button', { name: 'Apps' }));
    expect(useUiStore.getState().codeView).toBe('apps');
    code.unmount();

    useUiStore.setState({ layoutMode: 'agent', agentView: 'team' });
    render(<CompactRail layout="agent" />);
    fireEvent.click(screen.getByRole('button', { name: 'Open apps' }));
    expect(useUiStore.getState().agentView).toBe('apps');
  });

  it('opens Pull requests and Issues for the current Code workspace', () => {
    useChatStore.setState({
      activeId: 'c-1',
      conversations: [conversation({ workspaceId: 'ws-1' })],
    });
    useUiStore.setState({ activeWorkspaceId: 'ws-fallback' });
    render(<CompactRail layout="code" />);

    fireEvent.click(screen.getByRole('button', { name: 'Pull requests' }));
    expect(useUiStore.getState().codePullRequestsTab).toEqual({ workspaceId: 'ws-1' });
    expect(useUiStore.getState().codeView).toBe('prs');

    fireEvent.click(screen.getByRole('button', { name: 'Issues' }));
    expect(useUiStore.getState().codeIssuesTab).toEqual({ workspaceId: 'ws-1' });
    expect(useUiStore.getState().codeView).toBe('issues');
  });

  it('falls back to the selected workspace and disables both buttons without one', () => {
    useChatStore.setState({ activeId: null, conversations: [] });
    useUiStore.setState({ activeWorkspaceId: 'ws-selected' });
    const view = render(<CompactRail layout="code" />);

    fireEvent.click(screen.getByRole('button', { name: 'Pull requests' }));
    expect(useUiStore.getState().codePullRequestsTab).toEqual({ workspaceId: 'ws-selected' });

    view.unmount();
    useUiStore.setState({ activeWorkspaceId: null });
    render(<CompactRail layout="code" />);
    expect(
      (screen.getByRole('button', { name: 'Pull requests' }) as HTMLButtonElement).disabled,
    ).toBe(true);
    expect((screen.getByRole('button', { name: 'Issues' }) as HTMLButtonElement).disabled).toBe(
      true,
    );
  });

  it('does not show the GitHub buttons in Agents', () => {
    render(<CompactRail layout="agent" />);

    expect(screen.queryByRole('button', { name: 'Pull requests' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Issues' })).toBeNull();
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

  it('shows Overview as the first movable Agents icon', () => {
    render(<CompactRail layout="agent" />);

    const container = document.querySelector<HTMLElement>('[data-rail-container="agent"]');
    expect(container).not.toBeNull();
    const firstMovable = container?.querySelector<HTMLElement>('[data-rail-item]');
    expect(firstMovable?.getAttribute('data-rail-item')).toBe('host:overview-agent');
  });

  it('opens the overview from the Agents rail', () => {
    useUiStore.setState({ activeAgentId: null, agentView: 'team' });
    render(<CompactRail layout="agent" />);

    const overview = screen.getByRole('button', { name: 'Overview' });
    expect(overview).toBeTruthy();
    fireEvent.click(overview);
    expect(useUiStore.getState().agentView).toBe('overview');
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
    expect(tooltip.getAttribute('data-side')).toBe('right');

    fireEvent.pointerMove(settings, { pointerType: 'mouse', clientX: 20, clientY: 20 });
    fireEvent.pointerLeave(settings, { pointerType: 'mouse', clientX: 20, clientY: 20 });
    await waitFor(() => expect(screen.queryByRole('tooltip')).toBeNull());
  });

  it('reorders icons with a pointer drag and persists the new order', () => {
    render(<CompactRail layout="code" />);

    const container = document.querySelector<HTMLElement>('[data-rail-container="code"]');
    expect(container).not.toBeNull();
    const ids = normalizeRailOrder('code', []).filter(
      (id) =>
        id !== 'action:brand' &&
        id !== 'action:sidebar-toggle' &&
        id !== 'action:settings' &&
        id !== 'action:layout-switch',
    );
    const root = container as HTMLElement;
    root.getBoundingClientRect = () => rect(0, ids.length * 36, 0, 44);
    ids.forEach((id, index) => {
      const item = root.querySelector<HTMLElement>(`[data-rail-item="${id}"]`);
      expect(item).not.toBeNull();
      (item as HTMLElement).getBoundingClientRect = () => rect(index * 36);
    });

    const first = root.querySelector<HTMLElement>('[data-rail-item="host:plugins-code"]');
    fireEvent.pointerDown(first as HTMLElement, { button: 0, clientX: 20, clientY: 18 });
    fireEvent.pointerMove(window, { clientX: 20, clientY: 110 });
    fireEvent.pointerUp(window, { clientX: 20, clientY: 110 });

    const order = useUiStore.getState().railOrder.code;
    expect(order.indexOf('host:plugins-code')).toBeGreaterThan(0);
    expect(new Set(order).size).toBe(order.length);
  });

  it('pins the app mark and sidebar toggle as the first two controls without an active state', () => {
    render(<CompactRail layout="code" />);

    const top = document.querySelector<HTMLElement>('[data-rail-top="code"]');
    expect(top).not.toBeNull();
    const brand = screen.getByRole('img', { name: 'App' });
    const toggle = screen.getByRole('button', { name: 'Toggle sidebar' });
    expect((top as HTMLElement).children).toHaveLength(2);
    expect((top as HTMLElement).children[0].contains(brand)).toBe(true);
    expect((top as HTMLElement).children[1].contains(toggle)).toBe(true);
    expect(brand.hasAttribute('data-rail-fixed')).toBe(true);
    expect(toggle.hasAttribute('data-rail-fixed')).toBe(true);
    expect(toggle.getAttribute('aria-pressed')).toBeNull();
    expect(toggle.getAttribute('aria-keyshortcuts')).toBeNull();
    expect(
      document.querySelector('[data-rail-container="code"] [data-rail-fixed]'),
    ).toBeNull();
  });

  it('keeps Settings and the layout selector pinned in the footer', () => {
    render(<CompactRail layout="code" />);

    const footer = document.querySelector<HTMLElement>('[data-rail-footer="code"]');
    expect(footer).not.toBeNull();
    expect((footer as HTMLElement).className).not.toContain('border-t');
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

describe('CompactRail — selected item', () => {
  it('marks the active item with the context-style selected state instead of a sliding indicator', () => {
    useUiStore.setState({ codeView: 'plugins' });
    render(<CompactRail layout="code" />);

    const container = document.querySelector<HTMLElement>('[data-rail-container="code"]');
    expect(container).not.toBeNull();
    expect(container?.querySelector('[data-rail-indicator]')).toBeNull();

    const plugins = screen.getByRole('button', { name: 'Plugins' });
    expect(plugins.className).toContain('ui-rail-item');
    expect(plugins.getAttribute('aria-pressed')).toBe('true');
    const tokens = plugins.className.split(/\s+/);
    expect(tokens).not.toContain('bg-accent-soft');
    expect(tokens).not.toContain('shadow-glow-sm');

    expect(screen.getByRole('button', { name: 'Skills' }).getAttribute('aria-pressed')).toBeNull();
  });

  it('leaves every movable item unpressed when no page is active', () => {
    render(<CompactRail layout="code" />);

    expect(document.querySelector('[data-rail-item][aria-pressed="true"]')).toBeNull();
  });

  it('applies the rail item motion class to fixed and movable controls', () => {
    render(<CompactRail layout="code" />);

    for (const name of ['Toggle sidebar', 'Settings', 'Application mode']) {
      expect(screen.getByRole('button', { name }).className).toContain('ui-rail-item');
    }
    expect(screen.getByRole('button', { name: 'Plugins' }).className).toContain('ui-rail-item');
  });
});

describe('CompactRail — Agents sidebar actions', () => {
  it('shows the search, task board and new agent controls', () => {
    render(<CompactRail layout="agent" />);

    expect(screen.getByRole('button', { name: 'Search agents or conversations' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Task board' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'New agent' })).toBeTruthy();
    // The right panel toggle lives in the Agentes chrome row (AgentTopBar).
    expect(screen.queryByRole('button', { name: 'Open agent panel' })).toBeNull();
  });

  it('keeps the new conversation action out of the rail', () => {
    render(<CompactRail layout="agent" />);

    expect(screen.queryByRole('button', { name: 'New conversation' })).toBeNull();
  });

  it('opens the integrated palette without expanding the collapsed sidebar', () => {
    useUiStore.setState({ sidebarOpen: false, commandPaletteOpen: false });
    render(<CompactRail layout="agent" />);

    fireEvent.click(screen.getByRole('button', { name: 'Search agents or conversations' }));

    expect(useUiStore.getState().commandPaletteOpen).toBe(true);
    expect(useUiStore.getState().sidebarOpen).toBe(false);
  });

  it('opens the task board and the new agent editor', () => {
    render(<CompactRail layout="agent" />);

    fireEvent.click(screen.getByRole('button', { name: 'Task board' }));
    expect(useUiStore.getState().agentTaskBoardOpen).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'New agent' }));
    expect(useUiStore.getState().agentEditor).toEqual({ mode: 'create' });
  });

  it('keeps the Agents actions out of the Code rail', () => {
    render(<CompactRail layout="code" />);

    expect(screen.queryByRole('button', { name: 'Search agents or conversations' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Task board' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'New agent' })).toBeNull();
  });

  it('persists drags of host pages that were missing from the factory order', () => {
    const fixed = new Set([
      'action:brand',
      'action:sidebar-toggle',
      'action:settings',
      'action:layout-switch',
    ]);
    render(<CompactRail layout="agent" />);

    const stubLayout = () => {
      const root = document.querySelector<HTMLElement>('[data-rail-container="agent"]');
      expect(root).not.toBeNull();
      const container = root as HTMLElement;
      const order = useUiStore
        .getState()
        .railOrder.agent.filter((id) => !fixed.has(id));
      container.getBoundingClientRect = () => rect(0, order.length * 36, 0, 44);
      order.forEach((id, index) => {
        const item = container.querySelector<HTMLElement>(`[data-rail-item="${id}"]`);
        expect(item).not.toBeNull();
        (item as HTMLElement).getBoundingClientRect = () => rect(index * 36);
      });
      return order;
    };
    const dragTo = (id: string, targetIndex: number) => {
      const order = stubLayout();
      const item = document.querySelector<HTMLElement>(`[data-rail-item="${id}"]`);
      const sourceY = order.indexOf(id) * 36 + 18;
      const targetY = targetIndex * 36 + 18;
      fireEvent.pointerDown(item as HTMLElement, { button: 0, clientX: 20, clientY: sourceY });
      fireEvent.pointerMove(window, { clientX: 20, clientY: targetY });
      fireEvent.pointerUp(window, { clientX: 20, clientY: targetY });
    };

    const initialOrder = stubLayout();
    dragTo('host:overview-agent', initialOrder.length - 1);
    const afterFirst = useUiStore.getState().railOrder.agent;
    expect(afterFirst.indexOf('host:overview-agent')).toBeGreaterThan(
      initialOrder.indexOf('host:overview-agent'),
    );

    const secondOrder = stubLayout();
    dragTo('host:work-agent', 0);
    const afterSecond = useUiStore.getState().railOrder.agent;
    expect(afterSecond.indexOf('host:work-agent')).toBeLessThan(
      secondOrder.indexOf('host:work-agent'),
    );
    expect(new Set(afterSecond).size).toBe(afterSecond.length);
  });
});

describe('CompactRail — update indicator', () => {
  function availableUpdate() {
    return {
      currentVersion: '0.1.0',
      latestVersion: '0.2.0',
      available: true,
      releaseName: 'Zylara v0.2.0',
      htmlUrl: 'https://github.com/Hyska-Software/ZylaraAi/releases/tag/v0.2.0',
      checkedAt: 1,
      stale: false,
    };
  }

  it('pins a circular update button above Settings in Code and Agents', () => {
    useUpdateStore.setState({ info: availableUpdate(), phase: 'available' });

    for (const layout of ['code', 'agent'] as const) {
      const view = render(<CompactRail layout={layout} />);
      const footer = document.querySelector<HTMLElement>(`[data-rail-footer="${layout}"]`);
      expect(footer).not.toBeNull();

      const update = screen.getByRole('button', { name: 'Update v0.2.0 available' });
      const settings = screen.getByRole('button', { name: 'Settings' });
      expect((footer as HTMLElement).firstElementChild).toBe(update);
      expect((footer as HTMLElement).contains(settings)).toBe(true);
      expect(update.hasAttribute('data-rail-fixed')).toBe(true);
      expect(update.className).toContain('rounded-full');
      expect(update.getAttribute('title')).toBeNull();
      expect(
        document.querySelector(`[data-rail-container="${layout}"] [data-rail-fixed="action:update"]`),
      ).toBeNull();

      view.unmount();
    }
  });

  it('leaves the footer unchanged when there is no update', () => {
    render(<CompactRail layout="code" />);

    const footer = document.querySelector<HTMLElement>('[data-rail-footer="code"]');
    expect(footer?.children).toHaveLength(2);
    expect(document.querySelector('[data-rail-fixed="action:update"]')).toBeNull();
  });
});

describe('CompactRail — ZylaraAI account menu', () => {
  it('hides the account button while signed out', () => {
    for (const layout of ['code', 'agent'] as const) {
      const view = render(<CompactRail layout={layout} />);
      expect(screen.queryByRole('button', { name: 'ZylaraAI account' })).toBeNull();
      view.unmount();
    }
  });

  it('shows the account button directly above Settings when signed in', () => {
    useZylaraAiStore.setState({ status: zylaraSignedIn, overview: zylaraOverview });

    for (const layout of ['code', 'agent'] as const) {
      const view = render(<CompactRail layout={layout} />);
      const footer = document.querySelector<HTMLElement>(`[data-rail-footer="${layout}"]`);
      expect(footer).not.toBeNull();
      const account = screen.getByRole('button', { name: 'ZylaraAI account' });
      const settings = screen.getByRole('button', { name: 'Settings' });
      expect(account.closest('[data-rail-fixed="action:zylara-account"]')).not.toBeNull();
      expect((footer as HTMLElement).contains(account)).toBe(true);
      expect((footer as HTMLElement).contains(settings)).toBe(true);

      const children = Array.from((footer as HTMLElement).children);
      const accountIndex = children.findIndex((child) => child.contains(account));
      const settingsIndex = children.findIndex((child) => child.contains(settings));
      expect(accountIndex).toBeGreaterThanOrEqual(0);
      expect(accountIndex).toBe(settingsIndex - 1);
      view.unmount();
    }
  });
});
