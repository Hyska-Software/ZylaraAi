import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/api', () => ({
  api: { pluginModesState: vi.fn(), setPluginMode: vi.fn(), pluginRpc: vi.fn() },
}));

import { runPluginHostAction } from '@/lib/plugins/ui/hostActions';
import { pluginUiState, setPluginUiState } from '@/lib/plugins/ui/registry';
import { EMPTY_PREFS, usePluginUiPrefs } from '@/lib/plugins/ui/prefs';
import { useUiStore } from '@/lib/store/uiStore';
import type { NavEntry, PageSpec, PanelTabSpec } from '@/lib/plugins/ui/types';

const plugin = {
  id: 'com.acme.notes',
  name: 'Notes',
  permissions: [{ id: 'ui.nav', granted: true }],
} as never;

const viewPlugin = {
  id: 'com.acme.notes',
  name: 'Notes',
  permissions: [
    { id: 'ui.view', granted: true },
    { id: 'ui.panel', granted: true },
  ],
} as never;

function pageSpec(overrides: Partial<PageSpec> = {}): PageSpec {
  return {
    key: 'com.acme.notes:page:notes',
    plugin: viewPlugin as never,
    pluginId: 'com.acme.notes',
    source: 'manifest',
    order: 100,
    priority: 100,
    layouts: ['chat'],
    pageId: 'notes',
    title: 'Notes',
    titleKey: null,
    icon: null,
    entry: null,
    component: null,
    ...overrides,
  };
}

function panelTab(overrides: Partial<PanelTabSpec> = {}): PanelTabSpec {
  return {
    key: 'com.acme.notes:panel:notes',
    plugin: viewPlugin as never,
    pluginId: 'com.acme.notes',
    source: 'manifest',
    order: 100,
    priority: 100,
    layouts: ['chat'],
    tabId: 'notes',
    title: 'Notes',
    titleKey: null,
    icon: null,
    entry: null,
    component: null,
    takeover: false,
    ...overrides,
  };
}

const nav: NavEntry = {
  key: 'com.acme.notes:nav:notes',
  source: 'plugin',
  pluginId: 'com.acme.notes',
  plugin,
  id: 'notes',
  title: 'Notes',
  titleKey: null,
  icon: 'Puzzle',
  page: 'notes',
  layouts: ['chat'],
  order: 100,
  badge: null,
};

beforeEach(() => {
  usePluginUiPrefs.setState({ ...EMPTY_PREFS });
  useUiStore.setState({
    layoutMode: 'chat',
    activeView: 'chat',
    codeView: 'session',
    agentView: 'team',
    pluginPages: { chat: null, code: null, agent: null },
    pluginDockTab: { chat: null, code: null, agent: null },
    pluginDockClosed: { chat: false, code: false, agent: false },
  });
  setPluginUiState({
    slots: [],
    replacements: [],
    wraps: [],
    pages: [],
    panelTabs: [],
    nav: [{ ...nav }],
    settingsTabs: [],
    artifactViewers: [],
    variants: [],
    presets: [],
    css: [],
    genui: [],
  });
});

describe('plugin host actions', () => {
  it('updates a nav badge and republishes the UI revision', () => {
    const before = pluginUiState().revision;
    runPluginHostAction(plugin, 'setBadge', { id: 'notes', badge: '3' });

    expect(pluginUiState().nav[0].badge).toBe('3');
    expect(pluginUiState().revision).toBeGreaterThan(before);
  });

  it('rejects a badge change without ui.nav', () => {
    expect(() =>
      runPluginHostAction(
        { id: 'com.acme.notes', name: 'Notes', permissions: [] } as never,
        'setBadge',
        { id: 'notes', badge: '3' },
      ),
    ).toThrow('PLUGIN_PERMISSION_DENIED');
  });

  it('switches to a layout the page supports when opening a page', () => {
    setPluginUiState({
      ...pluginUiState(),
      pages: [pageSpec({ layouts: ['code'] })],
    });
    const result = runPluginHostAction(viewPlugin, 'openPage', { page: 'notes' });
    expect(result).toEqual({ ok: true, layout: 'code' });
    expect(useUiStore.getState().layoutMode).toBe('code');
    expect(useUiStore.getState().pluginPages.code).toEqual({
      pluginId: 'com.acme.notes',
      pageId: 'notes',
    });
    expect(useUiStore.getState().pluginPages.chat).toBeNull();
  });

  it('ignores a requested layout the page does not support', () => {
    setPluginUiState({
      ...pluginUiState(),
      pages: [pageSpec({ layouts: ['chat'] })],
    });
    const result = runPluginHostAction(viewPlugin, 'openPage', {
      page: 'notes',
      layout: 'agent',
    });
    expect(result).toEqual({ ok: true, layout: 'chat' });
    expect(useUiStore.getState().layoutMode).toBe('chat');
    expect(useUiStore.getState().pluginPages.chat).toEqual({
      pluginId: 'com.acme.notes',
      pageId: 'notes',
    });
  });

  it('opens a panel tab with the canonical trusted key and picks a valid layout', () => {
    const manifestTab = panelTab({
      key: 'com.acme.notes:panel:notes',
      layouts: ['code'],
    });
    const trustedTab = panelTab({
      key: 'com.acme.notes:ui:panel:notes',
      source: 'trusted',
      layouts: ['code'],
      order: 300,
    });
    setPluginUiState({
      ...pluginUiState(),
      panelTabs: [manifestTab, trustedTab],
    });

    const result = runPluginHostAction(viewPlugin, 'openPanelTab', {
      tab: 'notes',
    });
    expect(result).toMatchObject({ ok: true, layout: 'code' });
    expect(useUiStore.getState().layoutMode).toBe('code');
    expect(useUiStore.getState().pluginDockTab.code).toBe(trustedTab.key);
  });

  it('closes page and dock with closeOverlays without requiring ui.panel', () => {
    setPluginUiState({
      ...pluginUiState(),
      pages: [pageSpec()],
      panelTabs: [panelTab()],
    });
    useUiStore.setState({
      layoutMode: 'chat',
      pluginPages: {
        chat: { pluginId: 'com.acme.notes', pageId: 'notes' },
        code: null,
        agent: null,
      },
      pluginDockTab: { chat: 'com.acme.notes:panel:notes', code: null, agent: null },
    });
    const noPanelPlugin = {
      id: 'com.acme.notes',
      name: 'Notes',
      permissions: [],
    } as never;

    expect(runPluginHostAction(noPanelPlugin, 'closeOverlays', {})).toEqual({ ok: true });
    expect(useUiStore.getState().pluginPages.chat).toBeNull();
    expect(useUiStore.getState().pluginDockTab.chat).toBeNull();
  });

  it('keeps setLayout and openSettings denied for sandbox frames', () => {
    expect(() => runPluginHostAction(viewPlugin, 'setLayout', {})).toThrow(
      'PLUGIN_HOST_ACTION_DENIED',
    );
    expect(() => runPluginHostAction(viewPlugin, 'openSettings', {})).toThrow(
      'PLUGIN_HOST_ACTION_DENIED',
    );
    expect(() => runPluginHostAction(viewPlugin, 'unknownAction', {})).toThrow(
      'PLUGIN_HOST_ACTION_UNKNOWN',
    );
  });
});
