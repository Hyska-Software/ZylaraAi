// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  loadTrustedPlugin: vi.fn(() => Promise.resolve()),
  unloadTrustedPlugin: vi.fn(),
  loadedTrustedPluginIds: vi.fn((): string[] => []),
  pendingTrustedPluginIds: vi.fn((): string[] => []),
  emitTrustedEvent: vi.fn(() => false),
  startPluginEventBridge: vi.fn(() => () => {}),
  pluginRuntimeReady: vi.fn(() => Promise.resolve()),
  takePluginDeepLink: vi.fn(() => Promise.resolve(null)),
  setPluginGenuiComponents: vi.fn(),
}));

vi.mock('@/lib/api', () => ({
  api: {
    pluginRuntimeReady: mocks.pluginRuntimeReady,
    takePluginDeepLink: mocks.takePluginDeepLink,
    pluginCallResult: vi.fn(async () => {}),
  },
}));

vi.mock('@/lib/plugins/trusted', () => ({
  loadTrustedPlugin: mocks.loadTrustedPlugin,
  unloadTrustedPlugin: mocks.unloadTrustedPlugin,
  loadedTrustedPluginIds: mocks.loadedTrustedPluginIds,
  pendingTrustedPluginIds: mocks.pendingTrustedPluginIds,
  emitTrustedEvent: mocks.emitTrustedEvent,
}));

vi.mock('@/lib/plugins/frame', () => ({
  hasBackendFrame: vi.fn(() => false),
  invokeBackendTool: vi.fn(),
  sendToBackendFrames: vi.fn(() => false),
  PluginBackendFrame: () => null,
}));

vi.mock('@/lib/plugins/ui/events', () => ({
  startPluginEventBridge: mocks.startPluginEventBridge,
}));

vi.mock('@/lib/plugins/ui/registry', () => ({
  pluginUiState: () => ({ genui: [] }),
  subscribePluginUi: () => () => {},
}));

vi.mock('@/lib/genui/extension', () => ({
  setPluginGenuiComponents: mocks.setPluginGenuiComponents,
}));

vi.mock('sonner', () => ({
  toast: Object.assign(vi.fn(), { error: vi.fn(), info: vi.fn(), success: vi.fn() }),
}));

import { PluginRuntime, requestBackend } from '@/lib/plugins/runtime';
import { usePluginStore } from '@/lib/plugins/store';
import type { PluginRecord, PluginSnapshot } from '@/lib/plugins/types';

function trustedPlugin(): PluginRecord {
  return {
    id: 'com.acme.trusted',
    name: 'Trusted',
    version: '1.0.0',
    apiVersion: 2,
    description: '',
    author: 'Acme',
    root: 'C:/plugins/trusted',
    enabled: true,
    active: true,
    trusted: true,
    source: 'file',
    signatureStatus: 'verified',
    publisherId: 'acme',
    publisherName: 'Acme',
    installedAt: 1,
    updatedAt: 1,
    autoUpdate: false,
    sizeBytes: 1,
    permissions: [
      {
        id: 'unsafe.renderer',
        granted: true,
        risk: 'critical',
        scoped: false,
        description: '',
        trustedOnly: true,
      },
    ],
    tools: [],
    promptChars: 0,
    prompt: '',
    skillRoots: [],
    locales: [],
    hasBackend: false,
    mainScript: 'main.js',
    manifest: {
      schemaVersion: 2,
      id: 'com.acme.trusted',
      name: 'Trusted',
      version: '1.0.0',
      description: '',
      author: 'Acme',
      apiVersion: 2,
      engines: {},
      publisher: { id: 'acme', name: 'Acme' },
      permissions: ['unsafe.renderer'],
      contributes: {
        ui: {
          slots: [],
          views: [],
          nav: [],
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
    },
  } as unknown as PluginRecord;
}

function snapshot(plugin: PluginRecord, allowTrusted: boolean): PluginSnapshot {
  return {
    plugins: [plugin],
    safeMode: false,
    pluginsEnabled: true,
    allowTrusted,
    devMode: false,
    configFingerprint: 'test',
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.loadedTrustedPluginIds.mockReturnValue([]);
  usePluginStore.setState({ snapshot: snapshot(trustedPlugin(), false), initialized: true });
});

afterEach(() => cleanup());

describe('PluginRuntime trusted gate', () => {
  it('does not load trusted code and unloads it when allowTrusted is off', () => {
    const plugin = trustedPlugin();
    mocks.loadedTrustedPluginIds.mockReturnValue([plugin.id]);
    usePluginStore.setState({ snapshot: snapshot(plugin, false), initialized: true });

    render(<PluginRuntime />);

    expect(mocks.loadTrustedPlugin).not.toHaveBeenCalled();
    expect(mocks.unloadTrustedPlugin).toHaveBeenCalledWith(plugin.id);
  });

  it('loads trusted code only when allowTrusted is true', () => {
    const plugin = trustedPlugin();
    mocks.loadedTrustedPluginIds.mockReturnValue([plugin.id]);
    usePluginStore.setState({ snapshot: snapshot(plugin, true), initialized: true });

    render(<PluginRuntime />);

    expect(mocks.loadTrustedPlugin).toHaveBeenCalledWith(plugin);
    expect(mocks.unloadTrustedPlugin).not.toHaveBeenCalled();
  });

  it('unloads immediately when allowTrusted flips off', () => {
    const plugin = trustedPlugin();
    usePluginStore.setState({ snapshot: snapshot(plugin, true), initialized: true });
    render(<PluginRuntime />);
    mocks.loadTrustedPlugin.mockClear();
    mocks.loadedTrustedPluginIds.mockReturnValue([plugin.id]);

    act(() => {
      usePluginStore.setState({ snapshot: snapshot(plugin, false) });
    });

    expect(mocks.unloadTrustedPlugin).toHaveBeenCalledWith(plugin.id);
  });

  it('does not request a backend when pluginsEnabled is false', async () => {
    const plugin = trustedPlugin();
    plugin.hasBackend = true;
    usePluginStore.setState({
      snapshot: { ...snapshot(plugin, false), pluginsEnabled: false },
      initialized: true,
    });
    const listener = vi.fn();
    window.addEventListener('zylara:plugin-backend-requested', listener);

    await requestBackend(plugin.id);
    render(<PluginRuntime />);

    expect(listener).not.toHaveBeenCalled();
    window.removeEventListener('zylara:plugin-backend-requested', listener);
  });
});
