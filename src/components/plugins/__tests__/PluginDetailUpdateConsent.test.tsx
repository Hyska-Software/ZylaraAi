// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  openExternalUrl: vi.fn(async () => true),
}));

vi.mock('@/components/chat/external', () => ({
  openExternalUrl: mocks.openExternalUrl,
}));

import { PluginDetailDialog } from '@/components/plugins/PluginDetailDialog';
import { usePluginStore } from '@/lib/plugins/store';
import type { PluginRecord, PluginUpdateInfo } from '@/lib/plugins/types';

function plugin(): PluginRecord {
  return {
    id: 'com.acme.notes',
    name: 'Acme Notes',
    version: '1.0.0',
    apiVersion: 2,
    description: '',
    author: 'Acme',
    homepage: 'https://acme.example/notes',
    icon: null,
    publisherId: 'acme',
    publisherName: 'Acme Labs',
    keyId: null,
    keyFingerprint: null,
    enabled: true,
    active: true,
    trusted: false,
    source: 'user',
    signatureStatus: 'verified',
    autoUpdate: false,
    previousVersion: null,
    disabledReason: null,
    sizeBytes: 4096,
    hasBackend: false,
    mainScript: null,
    root: 'C:/plugins/acme-notes',
    permissions: [
      {
        id: 'ui.view',
        granted: true,
        risk: 'low',
        scoped: false,
        description: '',
        trustedOnly: false,
      },
      {
        id: 'storage',
        granted: false,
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
      id: 'com.acme.notes',
      name: 'Acme Notes',
      version: '1.0.0',
      description: '',
      author: 'Acme',
      apiVersion: 2,
      engines: {},
      publisher: { id: 'acme', name: 'Acme Labs' },
      permissions: ['ui.view', 'storage'],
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

function update(overrides: Partial<PluginUpdateInfo> = {}): PluginUpdateInfo {
  return {
    pluginId: 'com.acme.notes',
    name: 'Acme Notes',
    currentVersion: '1.0.0',
    latestVersion: '2.0.0',
    packageUrl: 'https://registry.example/pkg.zplugin',
    permissions: ['ui.view', 'storage'],
    newPermissions: [],
    yanked: false,
    channel: 'stable',
    ...overrides,
  };
}

let updatePlugin: ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.clearAllMocks();
  updatePlugin = vi.fn(async () => plugin());
  usePluginStore.setState({
    snapshot: {
      plugins: [plugin()],
      safeMode: false,
      pluginsEnabled: true,
      allowTrusted: false,
      devMode: true,
      configFingerprint: '',
    },
    updates: [update()],
    updatePlugin: updatePlugin as never,
    listSecrets: vi.fn(async () => []),
  });
});

afterEach(() => cleanup());

describe('PluginDetailDialog update consent', () => {
  it('asks for consent before updating when new permissions are required', async () => {
    usePluginStore.setState({
      updates: [
        update({
          permissions: ['ui.view', 'agent.tools'],
          newPermissions: ['agent.tools'],
        }),
      ],
    });
    render(<PluginDetailDialog pluginId="com.acme.notes" onClose={vi.fn()} />);

    screen.getByRole('button', { name: 'Atualizar' }).click();
    expect(updatePlugin).not.toHaveBeenCalled();
    expect(await screen.findByRole('heading', { name: /Atualizar Acme Notes/i })).toBeTruthy();

    const confirmButtons = screen.getAllByRole('button', { name: 'Atualizar' });
    confirmButtons[confirmButtons.length - 1]!.click();
    await waitFor(() =>
      expect(updatePlugin).toHaveBeenCalledWith(
        'com.acme.notes',
        ['ui.view', 'agent.tools'],
        false,
      ),
    );
  });

  it('passes only the currently granted permissions when no new permission is added', async () => {
    render(<PluginDetailDialog pluginId="com.acme.notes" onClose={vi.fn()} />);

    screen.getByRole('button', { name: 'Atualizar' }).click();
    await waitFor(() =>
      expect(updatePlugin).toHaveBeenCalledWith('com.acme.notes', ['ui.view']),
    );
  });

  it('opens consent and passes allowKeyRotation when the publisher key changed without new permissions', async () => {
    const installed = { ...plugin(), keyFingerprint: 'old-fingerprint' };
    usePluginStore.setState({
      snapshot: {
        plugins: [installed],
        safeMode: false,
        pluginsEnabled: true,
        allowTrusted: false,
        devMode: true,
        configFingerprint: '',
      },
      updates: [
        update({
          permissions: ['ui.view'],
          newPermissions: [],
          keyFingerprint: 'new-fingerprint',
        }),
      ],
    });
    render(<PluginDetailDialog pluginId="com.acme.notes" onClose={vi.fn()} />);

    screen.getByRole('button', { name: 'Atualizar' }).click();
    expect(await screen.findByRole('heading', { name: /Atualizar Acme Notes/i })).toBeTruthy();
    expect(screen.getByText('Chave do publisher mudou')).toBeTruthy();
    const phrase = screen.getByPlaceholderText('com.acme.notes');
    fireEvent.change(phrase, { target: { value: 'com.acme.notes' } });
    const confirmButtons = screen.getAllByRole('button', { name: 'Atualizar' });
    confirmButtons[confirmButtons.length - 1]!.click();
    await waitFor(() =>
      expect(updatePlugin).toHaveBeenCalledWith('com.acme.notes', ['ui.view'], true),
    );
  });

  it('opens the homepage through the host external-link helper', async () => {
    render(<PluginDetailDialog pluginId="com.acme.notes" onClose={vi.fn()} />);
    screen.getByRole('button', { name: 'Abrir site' }).click();
    expect(mocks.openExternalUrl).toHaveBeenCalledWith('https://acme.example/notes');
  });
});
