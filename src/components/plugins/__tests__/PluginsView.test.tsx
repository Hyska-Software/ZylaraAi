// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

const mocks = vi.hoisted(() => ({
  openPluginsDir: vi.fn(),
  storeRefresh: vi.fn(),
  rotatePluginRegistryKey: vi.fn(),
  checkPluginUpdates: vi.fn(),
}));

vi.mock('@/lib/api', () => ({
  api: {
    openPluginsDir: mocks.openPluginsDir,
    storeRefresh: mocks.storeRefresh,
    rotatePluginRegistryKey: mocks.rotatePluginRegistryKey,
    checkPluginUpdates: mocks.checkPluginUpdates,
  },
}));

import { PluginsView } from '@/components/plugins/PluginsView';
import { usePluginStore } from '@/lib/plugins/store';
import { useAppStore, useUiStore } from '@/lib/store';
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

function installedPlugin(overrides: Partial<PluginRecord> = {}): PluginRecord {
  return {
    id: 'com.acme.notes',
    name: 'Acme Notes',
    version: '1.2.0',
    apiVersion: 2,
    description: 'Notas rápidas para o dia a dia',
    author: 'Acme',
    homepage: null,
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
        id: 'ui.sidebar',
        granted: true,
        risk: 'low',
        scoped: false,
        description: '',
        trustedOnly: false,
      },
      {
        id: 'storage.read',
        granted: true,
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
      version: '1.2.0',
      description: '',
      author: '',
      apiVersion: 2,
      engines: {},
      publisher: { id: 'acme', name: 'Acme Labs' },
      permissions: ['ui.sidebar', 'storage.read'],
      contributes: { ui: emptyUi, promptSections: [], skills: [], locales: [], providers: [], artifactViewers: [] },
      runtime: { ui: 'sandbox' },
      trusted: false,
    },
    ...overrides,
  } as unknown as PluginRecord;
}

afterEach(() => cleanup());

describe('PluginsView — linha de chrome', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.storeRefresh.mockReturnValue(new Promise(() => {}));
    mocks.checkPluginUpdates.mockResolvedValue([]);
    usePluginStore.setState({
      snapshot: {
        plugins: [],
        safeMode: false,
        pluginsEnabled: true,
        allowTrusted: false,
        devMode: false,
        configFingerprint: '',
      },
      error: null,
      store: null,
      storeLoading: false,
      storeError: null,
      updates: [],
      updatesLoading: false,
      busyPluginId: null,
    });
    useUiStore.setState({ activeView: 'plugins', settingsOpen: false });
  });

  it('owns one non-empty chrome row with the page identity', () => {
    render(<PluginsView />);

    const chromeRows = document.querySelectorAll('[data-tauri-drag-region].h-10');
    expect(chromeRows).toHaveLength(1);
    expect(chromeRows[0].textContent).toContain('Plugins');
    expect(chromeRows[0].textContent).toContain('0 instalados');
    expect(screen.getByRole('heading', { level: 1, name: 'Plugins' })).toBeTruthy();
    expect(screen.getByRole('searchbox', { name: 'Buscar plugins' })).toBeTruthy();
    const pageContent = document.querySelector('[data-page-content]');
    expect(pageContent?.className).toContain('w-full');
    expect(pageContent?.className).toContain('min-w-0');
    expect(pageContent?.className).not.toContain('max-w-');
  });

  it('uses the provided back action and label in the chrome row', () => {
    const onBack = vi.fn();
    render(<PluginsView onBack={onBack} backLabel="Voltar à sessão" />);

    const back = screen.getByRole('button', { name: /voltar à sessão/i });
    expect(back).toBeTruthy();
    back.click();
    expect(onBack).toHaveBeenCalledOnce();
  });

  it('keeps the tab strip separated from the plugin cards', () => {
    render(<PluginsView />);

    const tablist = screen.getByRole('tablist');
    expect(tablist.className).toContain('mb-4');
    expect(tablist.className).toContain('ui-tabs-list');
  });

  it('uses the Clesson page surfaces without ambient glow', () => {
    render(<PluginsView />);

    const region = screen.getByRole('region', { name: 'Plugins' });
    expect(region.className).not.toContain('ui-ambient-canvas');
    expect(screen.getByLabelText('Buscar plugins').closest('.ui-card')).toBeTruthy();
    expect(screen.getByRole('note', { name: 'Experimental' }).className).toContain(
      'ui-info-card',
    );

    const empty = screen.getByText('Nenhum plugin instalado').closest('.ui-info-card');
    expect(empty).toBeTruthy();
    expect(
      within(empty as HTMLElement).getByRole('button', { name: 'Instalar arquivo' }).className,
    ).toContain('ui-btn-primary');
  });

  it('renders installed plugins as app-style cards with identity and switch', () => {
    usePluginStore.setState({
      snapshot: {
        plugins: [installedPlugin()],
        safeMode: false,
        pluginsEnabled: true,
        allowTrusted: false,
        devMode: false,
        configFingerprint: '',
      },
    });
    render(<PluginsView />);

    const card = screen.getByText('Acme Notes').closest('li');
    expect(card?.className).toContain('ui-card');
    expect(card?.className).toContain('rounded-2xl');
    expect(card?.className).toContain('bg-surface');
    const scope = within(card as HTMLElement);
    expect(scope.getByText('Assinado')).toBeTruthy();
    expect(scope.getByText('2 permissões')).toBeTruthy();
    expect(scope.getByRole('switch', { name: 'Ativar ou desativar Acme Notes' })).toBeTruthy();
    expect(screen.queryByText('Nenhum plugin instalado')).toBeNull();
  });

  it('renders backend load failures on an alert info surface', () => {
    usePluginStore.setState({ error: 'Falha ao ler plugins' });
    render(<PluginsView />);

    const alert = screen.getByRole('alert');
    expect(alert.className).toContain('ui-info-card');
    expect(within(alert).getByText('Falha ao ler plugins')).toBeTruthy();
  });

  it('shows skeleton cards while the registry loads', () => {
    usePluginStore.setState({ storeLoading: true, store: null, storeError: null });
    const { container } = render(<PluginsView />);

    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Descobrir' }), { button: 0 });
    expect(container.querySelectorAll('.agent-skeleton').length).toBeGreaterThan(0);
    expect(screen.queryByText('Registry indisponível')).toBeNull();
  });

  it('does not treat another plugin from the same publisher as the installed plugin', async () => {
    useAppStore.setState({
      settings: {
        ...useAppStore.getState().settings,
        pluginRegistryUrl: 'https://registry.example/index.json',
      },
    });
    const installed = installedPlugin({
      id: 'com.acme.alpha',
      name: 'Alpha',
      publisherId: 'acme',
      publisherName: 'Acme Labs',
      keyFingerprint: 'acme-publisher-key',
    });
    usePluginStore.setState({
      snapshot: {
        plugins: [installed],
        safeMode: false,
        pluginsEnabled: true,
        allowTrusted: false,
        devMode: false,
        configFingerprint: '',
      },
      store: {
        plugins: [
          {
            id: 'com.acme.beta',
            name: 'Beta',
            version: '1.0.0',
            apiVersion: 2,
            publisher: {
              id: 'acme',
              name: 'Acme Labs',
              keyId: 'acme-key',
              publicKey: 'acme-publisher-key',
            },
            summary: 'Another plugin from Acme',
            description: '',
            packageUrl: 'https://registry.example/beta.zplugin',
            packageSha256: null,
            packageSize: null,
            minAppVersion: null,
            channel: 'stable',
            permissions: ['ui.view'],
            yanked: false,
            publishedAt: null,
            registryUrl: 'https://registry.example/index.json',
            keyFingerprint: 'acme-publisher-key',
          },
        ],
        revoked: [],
        sourceUrl: 'https://registry.example/index.json',
        fetchedAt: 1,
        registryName: 'Test',
        signatureKeyId: 'registry-key',
      },
      storeLoading: false,
      storeError: null,
    });

    render(<PluginsView />);
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Descobrir' }), { button: 0 });
    const card = (await screen.findByText('Beta')).closest('li') as HTMLElement;

    expect(within(card).getByRole('button', { name: 'Instalar' })).toBeTruthy();
    expect(within(card).queryByText('Instalado')).toBeNull();
  });

  it('offers typed registry key rotation after PLUGIN_REGISTRY_KEY_CHANGED', async () => {
    const registryUrl = 'https://registry.example/index.json';
    useAppStore.setState({
      settings: { ...useAppStore.getState().settings, pluginRegistryUrl: registryUrl },
    });
    const emptyView = {
      plugins: [],
      revoked: [],
      sourceUrl: registryUrl,
      fetchedAt: 1,
      registryName: 'Test',
      signatureKeyId: 'registry-key',
    };
    mocks.rotatePluginRegistryKey.mockResolvedValue(emptyView);
    mocks.storeRefresh.mockResolvedValue(emptyView);
    mocks.checkPluginUpdates.mockResolvedValue([]);
    usePluginStore.setState({
      store: emptyView,
      storeLoading: false,
      storeError: 'PLUGIN_REGISTRY_KEY_CHANGED: registry key is not the pinned key',
    });

    render(<PluginsView />);
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Descobrir' }), { button: 0 });
    expect(await screen.findByRole('button', { name: 'Rotacionar chave' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Rotacionar chave' }));

    const input = await screen.findByPlaceholderText('Digite a URL do registry');
    fireEvent.change(input, { target: { value: 'https://other.example/index.json' } });
    const buttons = screen.getAllByRole('button', { name: 'Rotacionar chave' });
    const confirm = buttons[buttons.length - 1] as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
    fireEvent.change(input, { target: { value: registryUrl } });
    expect(confirm.disabled).toBe(false);
    fireEvent.click(confirm);

    await waitFor(() =>
      expect(mocks.rotatePluginRegistryKey).toHaveBeenCalledWith(registryUrl, registryUrl),
    );
  });
});
