// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  listPlugins: vi.fn(),
  setPluginPermissions: vi.fn(),
  setPluginEnabled: vi.fn(),
  checkPluginUpdates: vi.fn(),
  storeRefresh: vi.fn(),
  openPluginsDir: vi.fn(),
  getPluginLocales: vi.fn(async () => ({ entries: {} })),
  getCatalog: vi.fn(async () => ({
    catalog: { providers: [], models: [] },
    keys: [],
    auth: [],
  })),
}));

vi.mock('@/lib/api', () => ({ api: mocks }));
vi.mock('sonner', () => ({
  toast: Object.assign(vi.fn(), {
    error: vi.fn(),
    info: vi.fn(),
    success: vi.fn(),
    warning: vi.fn(),
  }),
}));
vi.mock('@tauri-apps/plugin-dialog', () => ({ open: vi.fn() }));

import { PluginsView } from '@/components/plugins/PluginsView';
import { usePluginStore } from '@/lib/plugins/store';
import type { PluginRecord } from '@/lib/plugins/types';

function plugin(granted = false): PluginRecord {
  return {
    id: 'com.acme.staged',
    name: 'Acme Staged',
    version: '1.0.0',
    apiVersion: 2,
    description: '',
    author: 'Acme',
    homepage: null,
    icon: null,
    publisherId: 'acme',
    publisherName: 'Acme Labs',
    keyId: null,
    keyFingerprint: null,
    enabled: false,
    active: false,
    trusted: false,
    source: 'agent',
    signatureStatus: 'verified',
    autoUpdate: false,
    previousVersion: null,
    disabledReason: 'activation_required',
    sizeBytes: 4096,
    hasBackend: false,
    mainScript: null,
    root: 'C:/plugins/staged',
    permissions: [
      {
        id: 'ui.view',
        granted,
        risk: 'low',
        scoped: false,
        description: '',
        trustedOnly: false,
      },
    ],
    tools: [],
    prompt: '',
    promptChars: 0,
    skillRoots: [],
    locales: [],
    manifest: {
      schemaVersion: 2,
      id: 'com.acme.staged',
      name: 'Acme Staged',
      version: '1.0.0',
      description: '',
      author: 'Acme',
      apiVersion: 2,
      engines: {},
      publisher: { id: 'acme', name: 'Acme Labs' },
      permissions: ['ui.view'],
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
      runtime: { ui: 'sandbox' },
      trusted: false,
    },
  } as unknown as PluginRecord;
}

function snapshot(record: PluginRecord) {
  return {
    plugins: [record],
    safeMode: false,
    pluginsEnabled: true,
    allowTrusted: false,
    devMode: false,
    configFingerprint: '',
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  const initial = plugin(false);
  const granted = plugin(true);
  mocks.listPlugins.mockResolvedValue(snapshot(granted));
  mocks.setPluginPermissions.mockResolvedValue(granted);
  mocks.setPluginEnabled.mockResolvedValue({ ...granted, enabled: true, active: true });
  mocks.checkPluginUpdates.mockResolvedValue([]);
  mocks.storeRefresh.mockResolvedValue({
    plugins: [],
    revoked: [],
    sourceUrl: '',
    fetchedAt: 0,
    registryName: '',
  });
  usePluginStore.setState({
    snapshot: snapshot(initial),
    error: null,
    store: null,
    storeLoading: false,
    storeError: null,
    updates: [],
    updatesLoading: false,
    busyPluginId: null,
  });
});

afterEach(() => cleanup());

describe('PluginsView enable consent', () => {
  it('opens consent for missing grants and enables only after granting them', async () => {
    render(<PluginsView />);

    fireEvent.click(
      screen.getByRole('switch', { name: 'Ativar ou desativar Acme Staged' }),
    );

    expect(mocks.setPluginEnabled).not.toHaveBeenCalled();
    expect(await screen.findByRole('heading', { name: /Instalar Acme Staged/i })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Instalar' }));

    await waitFor(() => {
      expect(mocks.setPluginPermissions).toHaveBeenCalledWith('com.acme.staged', ['ui.view']);
    });
    await waitFor(() => {
      expect(mocks.setPluginEnabled).toHaveBeenCalledWith('com.acme.staged', true);
    });
  });
});
