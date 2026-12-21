// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { PluginDetailDialog } from '@/components/plugins/PluginDetailDialog';
import { usePluginStore } from '@/lib/plugins/store';
import type { PluginRecord } from '@/lib/plugins/types';

const emptyUi = {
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
};

function plugin(): PluginRecord {
  return {
    id: 'com.acme.notes',
    name: 'Acme Notes',
    version: '1.2.0',
    apiVersion: 2,
    description: 'Notas rápidas para o dia a dia',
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
        id: 'storage.read',
        granted: true,
        risk: 'low',
        scoped: false,
        description: 'Ler dados do plugin',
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
      version: '1.2.0',
      description: '',
      author: '',
      apiVersion: 2,
      engines: {},
      publisher: { id: 'acme', name: 'Acme Labs' },
      permissions: ['storage.read'],
      contributes: {
        ui: emptyUi,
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

beforeEach(() => {
  usePluginStore.setState({
    snapshot: {
      plugins: [plugin()],
      safeMode: false,
      pluginsEnabled: true,
      allowTrusted: false,
      devMode: false,
      configFingerprint: '',
    },
    updates: [],
    listSecrets: vi.fn().mockResolvedValue([]),
  });
});

afterEach(() => cleanup());

describe('PluginDetailDialog', () => {
  it('renders the detail overview on Clesson surfaces with the shared Tabs default', () => {
    render(<PluginDetailDialog pluginId="com.acme.notes" onClose={vi.fn()} />);

    expect(screen.getByRole('heading', { name: 'Acme Notes' })).toBeTruthy();
    expect(screen.getAllByText('Assinado').length).toBeGreaterThan(0);
    expect(document.querySelector('.ui-info-card')).toBeTruthy();
    expect(screen.getByRole('tablist').className).toContain('ui-tabs-list');
    expect(screen.getByRole('tab', { name: 'Visão geral' }).getAttribute('aria-selected')).toBe(
      'true',
    );
  });
});
