import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/api', () => ({ api: {} }));

import { openPluginPanel, openPluginView } from '@/lib/plugins/host';
import { setPluginSnapshot } from '@/lib/plugins/registry';
import { EMPTY_PREFS, usePluginUiPrefs } from '@/lib/plugins/ui/prefs';
import { pluginUiState, setPluginUiState } from '@/lib/plugins/ui/registry';
import { useUiStore } from '@/lib/store/uiStore';
import type { PluginManifest, PluginRecord, PluginSnapshot } from '@/lib/plugins/types';
import type { PanelTabSpec } from '@/lib/plugins/ui/types';

function plugin(): PluginRecord {
  const manifest: PluginManifest = {
    schemaVersion: 2,
    id: 'com.acme.notes',
    name: 'Notes',
    version: '1.0.0',
    description: '',
    author: 'Acme',
    apiVersion: 2,
    engines: {},
    publisher: { id: 'acme', name: 'Acme' },
    permissions: ['ui.view', 'ui.panel'],
    contributes: {
      ui: {
        slots: [],
        views: [
          {
            id: 'notes',
            title: 'Notes',
            surface: 'chat',
            location: 'sidebar',
            layouts: ['code'],
            entry: 'ui/notes.html',
          },
        ],
        nav: [],
        sidebarTabs: [],
        panels: [
          {
            id: 'notes',
            title: 'Notes',
            dock: 'right',
            layouts: ['code'],
            entry: 'ui/panel.html',
          },
        ],
        commands: [],
        settingsTabs: [],
        themes: [],
        variants: [],
        presets: [],
        css: [],
        genui: { components: [] },
      },
      promptSections: [],
      skills: [],
      locales: [],
      providers: [],
      artifactViewers: [],
    },
    runtime: { ui: 'sandbox' },
    trusted: false,
  };
  return {
    id: manifest.id,
    name: manifest.name,
    version: manifest.version,
    apiVersion: 2,
    description: '',
    author: 'Acme',
    homepage: null,
    icon: null,
    root: 'C:/plugins/notes',
    enabled: true,
    active: true,
    trusted: false,
    source: 'file',
    signatureStatus: 'verified',
    publisherId: 'acme',
    publisherName: 'Acme',
    keyId: null,
    keyFingerprint: null,
    installedAt: 1,
    updatedAt: 1,
    lastUsedAt: null,
    autoUpdate: false,
    previousVersion: null,
    disabledReason: null,
    sizeBytes: 1,
    permissions: [
      { id: 'ui.view', granted: true, risk: 'low', scoped: false, description: '', trustedOnly: false },
      { id: 'ui.panel', granted: true, risk: 'low', scoped: false, description: '', trustedOnly: false },
    ],
    tools: [],
    promptChars: 0,
    prompt: '',
    skillRoots: [],
    locales: [],
    manifest,
    hasBackend: false,
    mainScript: null,
  } as unknown as PluginRecord;
}

function snapshot(plugins: PluginRecord[]): PluginSnapshot {
  return {
    plugins,
    safeMode: false,
    pluginsEnabled: true,
    allowTrusted: false,
    devMode: false,
    configFingerprint: 'test',
  };
}

function panelTab(overrides: Partial<PanelTabSpec> = {}): PanelTabSpec {
  return {
    key: 'com.acme.notes:panel:notes',
    plugin: plugin(),
    pluginId: 'com.acme.notes',
    source: 'manifest',
    order: 100,
    priority: 100,
    layouts: ['code'],
    tabId: 'notes',
    title: 'Notes',
    titleKey: null,
    icon: null,
    entry: 'ui/panel.html',
    component: null,
    takeover: false,
    ...overrides,
  };
}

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
  setPluginSnapshot(snapshot([]));
});

describe('plugin host routing', () => {
  it('validates the page layouts before opening a view', () => {
    const record = plugin();
    setPluginSnapshot(snapshot([record]));

    openPluginView(record, 'notes', 'chat');

    expect(useUiStore.getState().layoutMode).toBe('code');
    expect(useUiStore.getState().pluginPages.code).toEqual({
      pluginId: 'com.acme.notes',
      pageId: 'notes',
    });
    expect(useUiStore.getState().pluginPages.chat).toBeNull();
  });

  it('resolves the canonical dock key and switches to a supported layout', () => {
    const record = plugin();
    const trusted = panelTab({
      key: 'com.acme.notes:ui:panel:notes',
      source: 'trusted',
      component: () => null,
      entry: null,
      order: 300,
    });
    setPluginUiState({
      slots: [],
      replacements: [],
      wraps: [],
      pages: [],
      panelTabs: [panelTab(), trusted],
      nav: [],
      settingsTabs: [],
      artifactViewers: [],
      variants: [],
      presets: [],
      css: [],
      genui: [],
    });
    expect(pluginUiState().panelTabs).toHaveLength(2);

    openPluginPanel(record, 'notes');

    expect(useUiStore.getState().layoutMode).toBe('code');
    expect(useUiStore.getState().pluginDockTab.code).toBe(trusted.key);
  });
});
