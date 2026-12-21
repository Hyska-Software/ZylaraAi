// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  composioStatus: vi.fn(),
  composioConnections: vi.fn(),
  composioToolkits: vi.fn(),
  composioLink: vi.fn(),
  composioDisconnect: vi.fn(),
  refreshComposio: vi.fn(),
  connectComposio: vi.fn(),
  disconnectComposio: vi.fn(),
  watchComposioConnection: vi.fn(),
  openExternal: vi.fn(),
}));

vi.mock('@/lib/api', () => ({ api: mocks }));
vi.mock('@/lib/genui/open-external', () => ({ openExternal: mocks.openExternal }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { useAppStore, useUiStore } from '@/lib/store';
import type { ComposioToolkitSummary } from '@/lib/types';
import { AppsView } from './AppsView';

const status = {
  state: 'configured' as const,
  userId: 'user-1',
  source: 'settings' as const,
  keySource: 'keychain' as const,
  maskedKey: 'ckey_••••1234',
};
const connected = [
  {
    toolkit: 'github',
    status: 'ACTIVE',
    connectedAccountId: 'ca_1',
    alias: null,
    wordId: 'github_work',
  },
  {
    toolkit: 'gmail',
    status: 'INITIATED',
    connectedAccountId: 'ca_2',
    alias: null,
    wordId: 'gmail_work',
  },
  {
    toolkit: 'outlook',
    status: 'ACTIVE',
    connectedAccountId: 'ca_3',
    alias: null,
    wordId: 'outlook_work',
  },
  {
    toolkit: 'outlook',
    status: 'INITIATED',
    connectedAccountId: 'ca_4',
    alias: null,
    wordId: 'outlook_personal',
  },
];
const available: ComposioToolkitSummary[] = Array.from({ length: 52 }, (_, index) => ({
  slug: `app-${index}`,
  name: `App ${index}`,
  description: `Descrição do app ${index}`,
  app: `App ${index}`,
  logoUrl: index === 0 ? 'http://insecure.test/logo.svg' : null,
  categories:
    index === 0
      ? ['Automation', 'workflow', 'Development']
      : index === 1
        ? ['Communication', 'Email']
        : index === 2
          ? []
          : index < 25
            ? ['Automation']
            : ['Productivity'],
  toolsCount: 10,
}));
const allToolkits: ComposioToolkitSummary[] = [
  {
    slug: 'github',
    name: 'GitHub',
    description: 'Issues, pull requests, code',
    app: 'GitHub',
    logoUrl: null,
    categories: [],
    toolsCount: 42,
  },
  {
    slug: 'gmail',
    name: 'Gmail',
    description: 'Send and read mail',
    app: 'Gmail',
    logoUrl: null,
    categories: [],
    toolsCount: 30,
  },
  {
    slug: 'outlook',
    name: 'Outlook',
    description: "Outlook is Microsoft's email and calendar",
    app: 'Outlook',
    logoUrl: null,
    categories: [],
    toolsCount: 20,
  },
  {
    slug: 'slack',
    name: 'Slack',
    categories: [],
    toolsCount: 500,
  },
  {
    slug: 'notion',
    name: 'Notion',
    categories: [],
    toolsCount: 1000,
  },
  {
    slug: 'GOOGLE_CALENDAR',
    name: 'Google Calendar',
    categories: [],
    toolsCount: 2,
  },
  {
    slug: 'google-drive',
    name: 'Google Drive',
    categories: [],
    toolsCount: 1,
  },
  {
    slug: 'whatsapp',
    name: 'WhatsApp',
    categories: [],
    toolsCount: 2000,
  },
  ...available,
];

describe('AppsView', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.composioStatus.mockResolvedValue(status);
    mocks.composioConnections.mockResolvedValue({ items: connected, nextCursor: null });
    mocks.composioToolkits.mockResolvedValue(allToolkits);
    mocks.composioLink.mockResolvedValue('https://connect.composio.dev/link/ln_1');
    mocks.composioDisconnect.mockResolvedValue(undefined);
    mocks.refreshComposio.mockResolvedValue(undefined);
    mocks.connectComposio.mockImplementation(async (slug: string) => {
      const url = await mocks.composioLink('composio:settings', slug);
      return url;
    });
    mocks.disconnectComposio.mockImplementation(async (id: string) => {
      await mocks.composioDisconnect(id);
    });
    mocks.openExternal.mockResolvedValue(undefined);
    mocks.watchComposioConnection.mockImplementation(() => vi.fn());
    useAppStore.setState({
      composioStatus: status,
      composioConnections: connected,
      composioToolkits: allToolkits,
      composioLoading: false,
      composioError: null,
      refreshComposio: mocks.refreshComposio,
      connectComposio: mocks.connectComposio,
      disconnectComposio: mocks.disconnectComposio,
      watchComposioConnection: mocks.watchComposioConnection,
    });
    useUiStore.setState({ layoutMode: 'chat', activeView: 'apps' });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    cleanup();
  });

  it('shows connected apps and the dynamic available count', () => {
    render(<AppsView />);
    expect(screen.getAllByText('Conectado').length).toBeGreaterThan(0);
    expect(screen.getByRole('heading', { name: 'Destaques' })).toBeTruthy();
    expect(screen.getByText('App 6')).toBeTruthy();
    expect(screen.getAllByText('57 apps').length).toBeGreaterThan(0);
    expect(screen.getByText('GitHub')).toBeTruthy();
    expect(screen.getByText('Gmail')).toBeTruthy();

    const featured = within(screen.getByRole('region', { name: 'Destaques' }));
    expect(featured.queryByText('Gmail')).toBeNull();
    expect(featured.queryByText('GitHub')).toBeNull();
    expect(featured.queryByText('Outlook')).toBeNull();
    expect(featured.getByText('Slack')).toBeTruthy();
    expect(featured.getByText('WhatsApp')).toBeTruthy();
  });

  it('prioritizes popular apps in a stable order regardless of tool count', () => {
    useAppStore.setState({ composioConnections: [] });
    render(<AppsView />);

    const tiles = Array.from(
      screen.getByRole('region', { name: 'Destaques' }).querySelectorAll('li'),
    );
    const popularNames = [
      'Gmail',
      'Slack',
      'GitHub',
      'Notion',
      'Google Calendar',
      'Google Drive',
      'Outlook',
      'WhatsApp',
    ];
    const positions = popularNames.map((name) =>
      tiles.findIndex((tile) => tile.textContent?.includes(name)),
    );

    expect(positions).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
  });

  it('does not fill featured apps with integrations outside the popular list', () => {
    useAppStore.setState({ composioConnections: [], composioToolkits: available });
    render(<AppsView />);

    const featured = within(screen.getByRole('region', { name: 'Destaques' }));
    expect(featured.queryAllByRole('listitem')).toHaveLength(0);
    expect(featured.queryByText('App 0')).toBeNull();
  });

  it('filters the catalog by name, description, and category', async () => {
    render(<AppsView />);
    fireEvent.change(screen.getByLabelText('Buscar apps'), {
      target: { value: 'app 7' },
    });
    await waitFor(() => expect(screen.getByText('App 7')).toBeTruthy());
    expect(screen.queryByText('App 1')).toBeNull();

    fireEvent.change(screen.getByLabelText('Buscar apps'), {
      target: { value: 'Productivity' },
    });
    await waitFor(() => expect(screen.getByText('App 25')).toBeTruthy());
    expect(screen.queryByText('App 7')).toBeNull();
  });

  it('uses canonical category names and icons while grouping aliases', () => {
    render(<AppsView />);
    const automation = screen.getByRole('tab', { name: 'Automação' });
    const development = screen.getByRole('tab', { name: 'Ferramentas de desenvolvimento' });
    const communication = screen.getByRole('tab', { name: 'Comunicação' });
    const email = screen.getByRole('tab', { name: 'E-mail' });
    const uncategorized = screen.getByRole('tab', { name: 'Outros' });

    expect(automation.querySelector('svg')?.classList.contains('lucide-zap')).toBe(true);
    expect(development.querySelector('svg')?.classList.contains('lucide-code-2')).toBe(true);
    expect(communication.querySelector('svg')?.classList.contains('lucide-message-square')).toBe(true);
    expect(email.querySelector('svg')?.classList.contains('lucide-mail')).toBe(true);
    expect(uncategorized.querySelector('svg')?.classList.contains('lucide-grid-3x3')).toBe(true);

    fireEvent.mouseDown(automation, { button: 0 });
    expect(screen.getByRole('heading', { name: 'Automação' })).toBeTruthy();
    expect(screen.getAllByText('App 0')).toHaveLength(1);
    expect(screen.queryByText('App 26')).toBeNull();
    expect(
      screen.getByRole('region', { name: 'Automação' }).querySelector('svg.lucide-zap'),
    ).toBeTruthy();
  });

  it('localizes supported category aliases with a distinct semantic icon', () => {
    const categoryCases = [
      ['artificial_intelligence', 'IA', 'lucide-bot'],
      ['workflow', 'Automação', 'lucide-zap'],
      ['calendar', 'Calendário', 'lucide-calendar-days'],
      ['communication', 'Comunicação', 'lucide-message-square'],
      ['crm', 'CRM e vendas', 'lucide-trending-up'],
      ['data_analytics', 'Dados e análises', 'lucide-database'],
      ['developer_tools', 'Ferramentas de desenvolvimento', 'lucide-code-2'],
      ['e-commerce', 'Comércio eletrônico', 'lucide-shopping-cart'],
      ['email', 'E-mail', 'lucide-mail'],
      ['file_storage', 'Armazenamento de arquivos', 'lucide-folder-open'],
      ['finance', 'Finanças', 'lucide-credit-card'],
      ['marketing', 'Marketing', 'lucide-megaphone'],
      ['project_management', 'Gerenciamento de projetos', 'lucide-clipboard-list'],
      ['productivity', 'Produtividade', 'lucide-briefcase'],
      ['social_media', 'Redes sociais', 'lucide-share-2'],
      ['customer_support', 'Suporte ao cliente', 'lucide-life-buoy'],
    ] as const;
    const categoryToolkits: ComposioToolkitSummary[] = categoryCases.map(
      ([category], index) => ({
        slug: `category-${index}`,
        name: `Category ${index}`,
        categories: [category],
        toolsCount: 1,
      }),
    );
    useAppStore.setState({
      composioToolkits: [
        ...allToolkits,
        ...categoryToolkits,
        {
          slug: 'custom-category',
          name: 'Custom category',
          categories: ['custom_integration_tools'],
          toolsCount: 1,
        },
      ],
    });
    render(<AppsView />);

    const iconClasses: string[] = [];
    for (const [, label, iconClass] of categoryCases) {
      const tab = screen.getByRole('tab', { name: label });
      const icon = tab.querySelector('svg');
      expect(icon?.classList.contains(iconClass)).toBe(true);
      iconClasses.push(iconClass);
    }
    expect(new Set(iconClasses).size).toBe(categoryCases.length);

    expect(screen.queryByRole('tab', { name: 'Custom Integration Tools' })).toBeNull();
    const otherCategory = screen.getByRole('tab', { name: 'Outros' });
    expect(otherCategory.querySelector('svg')?.classList.contains('lucide-grid-3x3')).toBe(true);
    fireEvent.mouseDown(otherCategory, { button: 0 });
    expect(screen.getByText('Custom category')).toBeTruthy();
  });

  it('renders category previews and reveals every available app on demand', () => {
    render(<AppsView />);
    expect(screen.queryByText('App 51')).toBeNull();

    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Produtividade' }), { button: 0 });
    expect(screen.getByText('App 25')).toBeTruthy();
    expect(screen.queryByText('App 51')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Mais apps' }));
    expect(screen.getByText('App 51')).toBeTruthy();
  });

  it('defers category previews until their section intersects the viewport', () => {
    const callbacks: IntersectionObserverCallback[] = [];
    class FakeIntersectionObserver implements IntersectionObserver {
      readonly root = null;
      readonly rootMargin = '';
      readonly scrollMargin = '';
      readonly thresholds: readonly number[] = [];
      constructor(callback: IntersectionObserverCallback) {
        callbacks.push(callback);
      }
      observe() {}
      unobserve() {}
      disconnect() {}
      takeRecords(): IntersectionObserverEntry[] {
        return [];
      }
    }
    vi.stubGlobal('IntersectionObserver', FakeIntersectionObserver);
    render(<AppsView />);

    expect(screen.queryByText('App 6')).toBeNull();

    act(() => {
      for (const callback of [...callbacks]) {
        callback(
          [{ isIntersecting: true } as IntersectionObserverEntry],
          {} as IntersectionObserver,
        );
      }
    });

    expect(screen.getByText('App 6')).toBeTruthy();
  });

  it('searches the whole catalog even when matches are outside the initial chunk', async () => {
    render(<AppsView />);
    expect(screen.queryByText('App 51')).toBeNull();

    fireEvent.change(screen.getByLabelText('Buscar apps'), {
      target: { value: 'App 51' },
    });

    await waitFor(() => expect(screen.getByText('App 51')).toBeTruthy());
  });

  it('lazy-loads catalog logos while keeping featured logos eager', () => {
    useAppStore.setState({
      composioToolkits: allToolkits.map((toolkit) =>
        toolkit.slug === 'app-7' || toolkit.slug === 'slack'
          ? { ...toolkit, logoUrl: `https://logos.test/${toolkit.slug}.svg` }
          : toolkit,
      ),
    });
    render(<AppsView />);

    const featured = screen.getByText('Slack').closest('li');
    expect(featured?.querySelector('img')?.getAttribute('loading')).toBe('eager');
    expect(featured?.querySelector('img')?.getAttribute('decoding')).toBe('async');

    const catalogTile = screen.getByText('App 7').closest('li');
    expect(catalogTile?.querySelector('img')?.getAttribute('loading')).toBe('lazy');
    expect(catalogTile?.querySelector('img')?.getAttribute('decoding')).toBe('async');
  });

  it('opens a complete category from its storefront section', () => {
    render(<AppsView />);
    const automationSection = screen.getByRole('region', { name: 'Automação' });
    fireEvent.click(within(automationSection).getByRole('button', { name: 'Ver todos' }));
    expect(screen.getByText('App 0')).toBeTruthy();
    expect(screen.getByText('App 24')).toBeTruthy();
    expect(screen.queryByText('App 25')).toBeNull();
  });

  it('opens a connect link for an available app', async () => {
    render(<AppsView />);
    fireEvent.click(screen.getByRole('button', { name: 'Conectar Slack' }));
    await vi.waitFor(() =>
      expect(mocks.composioLink).toHaveBeenCalledWith('composio:settings', 'slack'),
    );
    await vi.waitFor(() =>
      expect(mocks.openExternal).toHaveBeenCalledWith('https://connect.composio.dev/link/ln_1'),
    );
  });

  it('removes a connected account after confirmation', async () => {
    render(<AppsView />);
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Ações de GitHub' }), {
      button: 0,
      pointerType: 'mouse',
    });
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Remover' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar remoção' }));
    await vi.waitFor(() => expect(mocks.composioDisconnect).toHaveBeenCalledWith('ca_1'));
  });

  it('falls back to initials when the logo URL is not https', () => {
    useAppStore.setState({
      composioToolkits: allToolkits.map((toolkit) =>
        toolkit.slug === 'slack' ? { ...toolkit, logoUrl: 'http://insecure.test/logo.svg' } : toolkit,
      ),
    });
    render(<AppsView />);
    const tile = screen.getByText('Slack').closest('li');
    expect(tile?.querySelector('img')).toBeNull();
    expect(tile?.textContent).toContain('SL');
  });

  it('shows one tile per connected toolkit and prefers the active account', () => {
    render(<AppsView />);
    const outlookTiles = screen.getAllByText('Outlook').map((node) => node.closest('li'));
    expect(outlookTiles).toHaveLength(1);
    expect(outlookTiles[0]?.textContent).toContain('Conectado');
    expect(screen.getAllByText('57 apps').length).toBeGreaterThan(0);
  });

  it('shows a connected app automatically after the watched link completes', async () => {
    mocks.watchComposioConnection.mockImplementation((slug: string) => {
      useAppStore.setState((state) => ({
        composioConnections: [
          ...state.composioConnections,
          {
            toolkit: slug,
            status: 'ACTIVE',
            connectedAccountId: 'ca_new',
            alias: null,
            wordId: null,
          },
        ],
      }));
      return vi.fn();
    });
    render(<AppsView />);
    fireEvent.click(screen.getByRole('button', { name: 'Conectar Slack' }));

    await waitFor(() => {
      const tile = screen.getAllByText('Slack')[0].closest('li');
      expect(tile?.textContent).toContain('Conectado');
    });
    expect(mocks.watchComposioConnection).toHaveBeenCalledWith('slack');
  });

  it('uses the default Tabs track and sliding indicator for the category sidebar', () => {
    render(<AppsView />);
    const tablist = screen.getByRole('tablist', { name: 'Categorias' });
    expect(tablist.className).toContain('relative');
    expect(tablist.className).toContain('ui-tabs-list');
    expect(tablist.className).toContain('bg-transparent');
    expect(tablist.className).toContain('ring-0');
    expect(tablist.closest('.ui-card')?.className).toContain('rounded-2xl');
    expect(tablist.closest('.ui-card')?.className).toContain('bg-surface');
    expect(tablist.getAttribute('data-orientation')).toBe('vertical');
    const indicator = tablist.querySelector<HTMLElement>('[data-tabs-indicator]');
    expect(indicator?.className).toContain('ui-tabs-indicator');
    expect(indicator?.getAttribute('aria-hidden')).toBe('true');

    const featured = screen.getByRole('tab', { name: 'Destaques' });
    expect(featured.getAttribute('aria-selected')).toBe('true');
    expect(featured.getAttribute('data-state')).toBe('active');
    expect(featured.className).toContain('ui-tab-trigger-animated');
    expect(featured.querySelector('svg.lucide-star')).toBeTruthy();

    const automation = screen.getByRole('tab', { name: 'Automação' });
    expect(automation.getAttribute('aria-selected')).toBe('false');
    fireEvent.mouseDown(automation, { button: 0 });
    expect(automation.getAttribute('aria-selected')).toBe('true');
    expect(automation.getAttribute('data-state')).toBe('active');
    expect(featured.getAttribute('aria-selected')).toBe('false');
    expect(screen.getByRole('tabpanel')).toBeTruthy();
  });

  it('renders the missing-key notice on the Clesson info surface', () => {
    useAppStore.setState({
      composioStatus: { ...status, state: 'not_configured', source: 'none' },
    });
    render(<AppsView />);
    const notice = screen
      .getByText('Adicione a chave do seu projeto Composio para conectar apps no Chat, Code e Agentes.')
      .closest('.ui-info-card');
    expect(notice).toBeTruthy();
    fireEvent.click(
      within(notice as HTMLElement).getByRole('button', {
        name: 'Configurar chave do Composio',
      }),
    );
    expect(useUiStore.getState().settingsOpen).toBe(true);
    expect(useUiStore.getState().settingsTab).toBe('apps');
  });

  it('renders backend errors as an alert with retry', async () => {
    useAppStore.setState({ composioError: 'Falha ao carregar apps' });
    render(<AppsView />);
    const alert = screen.getByRole('alert');
    expect(alert.className).toContain('ui-info-card');
    expect(within(alert).getByText('Falha ao carregar apps')).toBeTruthy();
    fireEvent.click(within(alert).getByRole('button', { name: 'Tentar novamente' }));
    await waitFor(() => expect(mocks.refreshComposio).toHaveBeenCalledWith(true));
  });

  it('shows a skeleton while the catalog loads for the first time', () => {
    useAppStore.setState({
      composioLoading: true,
      composioToolkits: [],
      composioConnections: [],
      composioError: null,
    });
    const { container } = render(<AppsView />);
    expect(container.querySelectorAll('.agent-skeleton').length).toBeGreaterThan(0);
    expect(screen.queryByText('Nenhum app corresponde a esta busca.')).toBeNull();
  });

  it('uses the shared catalog shell with a single chrome row', () => {
    const { container } = render(<AppsView />);

    expect(container.querySelectorAll('[data-tauri-drag-region].h-10')).toHaveLength(1);
    const region = screen.getByRole('region', { name: 'Apps' });
    expect(document.activeElement).toBe(region);
    expect(region.className).not.toContain('ui-ambient-canvas');
    const pageContent = container.querySelector('[data-page-content]');
    expect(pageContent?.className).toContain('w-full');
    expect(pageContent?.className).toContain('min-w-0');
    expect(pageContent?.className).toContain('gap-4');
    expect(screen.getByLabelText('Buscar apps').closest('.ui-card')).toBeTruthy();
    const tile = screen.getByText('App 6').closest('li');
    expect(tile?.className).toContain('ui-card');
    expect(tile?.className).toContain('rounded-2xl');
    expect(tile?.className).toContain('bg-surface');
    expect(tile?.className).toContain('hover:bg-surface-hover/80');

    const featured = within(screen.getByRole('region', { name: 'Destaques' }));
    const hero = featured.getByText('Slack').closest('li');
    expect(hero?.className).toContain('ui-card');
    expect(hero?.querySelector('[class*="blur-"]')).toBeNull();
    expect(
      within(hero as HTMLElement).getByRole('button', { name: 'Conectar Slack' }).className,
    ).toContain('ui-btn-primary');
  });
});
