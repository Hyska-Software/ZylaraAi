import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/api', () => ({ api: {} }));

import {
  getPluginRegistryState,
  registerTrustedPlugin,
  setPluginSnapshot,
  unregisterTrustedPlugin,
  type TrustedRegistration,
} from '@/lib/plugins/registry';
import { pluginUiState } from '@/lib/plugins/ui/registry';
import type { PluginManifest, PluginRecord, PluginSnapshot } from '@/lib/plugins/types';

const PLUGIN_ID = 'com.acme.registry';

function manifest(overrides: Partial<PluginManifest> = {}): PluginManifest {
  return {
    schemaVersion: 2,
    id: PLUGIN_ID,
    name: 'Registry',
    version: '1.0.0',
    description: '',
    author: 'Acme',
    apiVersion: 2,
    engines: {},
    publisher: { id: 'acme', name: 'Acme' },
    permissions: [],
    contributes: {
      ui: {
        slots: [],
        views: [],
        nav: [],
        sidebarTabs: [],
        panels: [],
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
    runtime: { ui: 'trusted', entry: 'main.js' },
    trusted: true,
    ...overrides,
  };
}

function plugin(
  manifestOverrides: Partial<PluginManifest> = {},
  permissionIds: string[] = [],
): PluginRecord {
  const pluginManifest = manifest(manifestOverrides);
  return {
    id: PLUGIN_ID,
    name: 'Registry',
    version: '1.0.0',
    apiVersion: 2,
    description: '',
    author: 'Acme',
    homepage: null,
    icon: null,
    root: 'C:/plugins/registry',
    enabled: true,
    active: true,
    trusted: true,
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
    permissions: permissionIds.map((id) => ({
      id,
      granted: true,
      risk: 'low',
      scoped: false,
      description: '',
      trustedOnly: false,
    })),
    tools: [],
    promptChars: 0,
    prompt: '',
    skillRoots: [],
    locales: [],
    manifest: pluginManifest,
    hasBackend: false,
    mainScript: 'main.js',
  } as unknown as PluginRecord;
}

function snapshot(record: PluginRecord): PluginSnapshot {
  return {
    plugins: [record],
    safeMode: false,
    pluginsEnabled: true,
    allowTrusted: true,
    devMode: false,
    configFingerprint: 'test',
  };
}

function registration(): TrustedRegistration {
  return {
    pluginId: PLUGIN_ID,
    views: new Map(),
    panels: new Map(),
    slots: new Map(),
    settingsTabs: new Map(),
    artifactViewers: new Map(),
    components: new Map([
      ['notes-view', () => null],
      ['side-tab', () => null],
      ['panel-view', () => null],
      ['settings-view', () => null],
      ['csv-view', () => null],
    ]),
    overrides: new Map(),
    wrappers: new Map(),
    shell: null,
    uiSlots: [
      {
        key: `${PLUGIN_ID}:slot:actions`,
        plugin: null as never,
        pluginId: PLUGIN_ID,
        source: 'trusted',
        order: 100,
        priority: 100,
        layouts: ['chat', 'code', 'agent'],
        slot: 'chat.message.actions',
        entryId: 'actions',
        kind: 'list',
        keyMatch: null,
        component: () => null,
        entry: null,
        action: null,
        title: 'Action',
        titleKey: null,
        icon: null,
        when: null,
      },
      {
        key: `${PLUGIN_ID}:slot:ungranted`,
        plugin: null as never,
        pluginId: PLUGIN_ID,
        source: 'trusted',
        order: 100,
        priority: 100,
        layouts: ['chat', 'code', 'agent'],
        slot: 'chat.message.node',
        entryId: 'ungranted',
        kind: 'keyed',
        keyMatch: 'user',
        component: () => null,
        entry: null,
        action: null,
        title: 'Ungranted',
        titleKey: null,
        icon: null,
        when: null,
      },
    ],
    uiPages: [],
    uiPanelTabs: [],
    uiNav: [],
    uiSettingsTabs: [],
    uiArtifactViewers: [],
    uiVariants: [],
    uiPresets: [],
    uiCss: [],
    uiGenui: [],
    uiReplacements: [],
    uiWraps: [],
    uiCommands: [],
    toolHandlers: new Map(),
    commands: new Map(),
    cleanup: [],
  };
}

beforeEach(() => {
  unregisterTrustedPlugin(PLUGIN_ID);
});

describe('plugin registry trusted contributions', () => {
  it('keeps scoped trusted slots without a base ui.slot grant', () => {
    const record = plugin({}, ['ui.slot:chat.message.actions']);
    setPluginSnapshot(snapshot(record));
    registerTrustedPlugin(registration());

    const slots = pluginUiState().slots;
    expect(slots.map((entry) => entry.key)).toContain(`${PLUGIN_ID}:slot:actions`);
    expect(slots.map((entry) => entry.key)).not.toContain(`${PLUGIN_ID}:slot:ungranted`);
  });

  it('drops a trusted slot when its scoped grant is revoked', () => {
    const record = plugin({}, ['ui.slot:chat.message.actions']);
    setPluginSnapshot(snapshot(record));
    registerTrustedPlugin(registration());
    expect(pluginUiState().slots).toHaveLength(1);

    record.permissions[0].granted = false;
    setPluginSnapshot(snapshot(record));

    expect(pluginUiState().slots).toHaveLength(0);
  });

  it('resolves trusted view/sidebar/panel/settings/artifact components by the component field', () => {
    const record = plugin(
      {
        contributes: {
          ui: {
            slots: [],
            views: [
              {
                id: 'notes',
                title: 'Notes',
                component: 'notes-view',
                entry: null,
              },
            ],
            nav: [],
            sidebarTabs: [
              {
                id: 'notes-tab',
                title: 'Notes',
                sidebars: ['chat'],
                component: 'side-tab',
              },
            ],
            panels: [
              {
                id: 'notes-panel',
                title: 'Notes',
                component: 'panel-view',
                dock: 'right',
              },
            ],
            commands: [],
            settingsTabs: [{ id: 'notes-settings', title: 'Notes', component: 'settings-view' }],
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
          artifactViewers: [
            {
              id: 'csv',
              title: 'CSV',
              mimeTypes: ['text/csv'],
              component: 'csv-view',
              priority: 10,
            },
          ],
        },
      },
      ['ui.view', 'ui.sidebar', 'ui.panel', 'ui.settings', 'ui.artifact'],
    );
    setPluginSnapshot(snapshot(record));
    registerTrustedPlugin(registration());

    expect(getPluginRegistryState().views[0]?.component).toBeTypeOf('function');
    expect(getPluginRegistryState().panels[0]?.component).toBeTypeOf('function');
    expect(getPluginRegistryState().settingsTabs[0]?.component).toBeTypeOf('function');
    expect(getPluginRegistryState().artifactViewers[0]?.component).toBeTypeOf('function');
    expect(pluginUiState().sidebarTabs?.[0]?.component).toBeTypeOf('function');
  });

  it('projects layout.shell overrides with the ui.shell permission', () => {
    const record = plugin({}, ['unsafe.renderer', 'ui.shell']);
    const reg = registration();
    reg.overrides.set('layout.shell', () => null);
    setPluginSnapshot(snapshot(record));
    registerTrustedPlugin(reg);

    expect(pluginUiState().replacements).toHaveLength(1);
    expect(pluginUiState().replacements[0]?.component).toBe('layout.shell');
    expect(pluginUiState().replacements[0]?.componentFn).toBeTypeOf('function');
  });
});
