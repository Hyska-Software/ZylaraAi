// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  composioStatus: vi.fn(),
  composioSetKey: vi.fn(),
  composioConnections: vi.fn(),
  composioToolkits: vi.fn(),
  composioLink: vi.fn(),
  composioDisconnect: vi.fn(),
  watchComposioConnection: vi.fn(),
  openExternal: vi.fn(),
}));

vi.mock('@/lib/api', () => ({ api: mocks }));
vi.mock('@/lib/genui/open-external', () => ({ openExternal: mocks.openExternal }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { useAppStore } from '@/lib/store';
import type { ComposioStatus } from '@/lib/types';
import { AppsTab } from './AppsTab';

const configured: ComposioStatus = {
  state: 'configured',
  userId: 'user-1',
  source: 'settings',
  maskedKey: 'ckey_••••1234',
};
const notConfigured: ComposioStatus = {
  state: 'not_configured',
  userId: 'user-1',
  source: 'none',
};
const connection = {
  toolkit: 'gmail',
  status: 'ACTIVE',
  connectedAccountId: 'ca_1',
  alias: 'work',
  wordId: 'gmail_work',
};

describe('AppsTab', () => {
  afterEach(() => cleanup());

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.composioStatus.mockResolvedValue(configured);
    mocks.composioConnections.mockResolvedValue({ items: [connection], nextCursor: null });
    mocks.composioToolkits.mockResolvedValue([
      { slug: 'gmail', name: 'Gmail', logoUrl: 'https://logos.test/gmail.svg' },
      { slug: 'github', name: 'GitHub', logoUrl: 'https://logos.test/github.svg' },
    ]);
    mocks.composioSetKey.mockResolvedValue(configured);
    mocks.composioLink.mockResolvedValue('https://connect.composio.dev/link/ln_1');
    mocks.composioDisconnect.mockResolvedValue(undefined);
    mocks.openExternal.mockResolvedValue(undefined);
    mocks.watchComposioConnection.mockImplementation(() => vi.fn());
    useAppStore.setState({
      composioStatus: configured,
      composioConnections: [connection],
      composioToolkits: [
        { slug: 'gmail', name: 'Gmail', logoUrl: 'https://logos.test/gmail.svg' },
      ],
      composioLoading: false,
      composioError: null,
      watchComposioConnection: mocks.watchComposioConnection,
    });
  });

  it('hides connections and asks for a key when the backend is not configured', async () => {
    mocks.composioStatus.mockResolvedValue(notConfigured);
    useAppStore.setState({
      composioStatus: notConfigured,
      composioConnections: [],
      composioToolkits: [],
    });
    const { container } = render(<AppsTab />);
    expect(container.querySelector('#composio-project-key')).toBeTruthy();
    expect(await screen.findByText(/Adicione uma chave de projeto acima/)).toBeTruthy();
    expect(screen.queryByText('work')).toBeNull();
  });

  it('saves a project key and refreshes the cached status', async () => {
    const { container } = render(<AppsTab />);
    fireEvent.change(container.querySelector('#composio-project-key') as HTMLInputElement, {
      target: { value: 'ckey_1234567890abcdefghij' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar chave' }));
    await waitFor(() =>
      expect(mocks.composioSetKey).toHaveBeenCalledWith('ckey_1234567890abcdefghij'),
    );
    expect(mocks.composioStatus).toHaveBeenCalled();
  });

  it('opens the connect link returned for a toolkit', async () => {
    render(<AppsTab />);
    const button = screen.getByRole('button', {
      name: 'Conectar ou reconectar Gmail',
    });
    fireEvent.click(button);
    await waitFor(() =>
      expect(mocks.composioLink).toHaveBeenCalledWith('composio:settings', 'gmail'),
    );
    expect(mocks.openExternal).toHaveBeenCalledWith('https://connect.composio.dev/link/ln_1');
    expect(mocks.watchComposioConnection).toHaveBeenCalledWith('gmail');
  });

  it('removes a connection only after confirmation', async () => {
    render(<AppsTab />);
    fireEvent.click(screen.getByLabelText('Remover a conexão de Gmail'));
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar remoção' }));
    await waitFor(() => expect(mocks.composioDisconnect).toHaveBeenCalledWith('ca_1'));
  });

  it('shows the resolved app name, logo and account actions', async () => {
    const { container } = render(<AppsTab />);
    expect(await screen.findByText('Gmail')).toBeTruthy();
    expect(screen.getByText('work')).toBeTruthy();
    const logo = container.querySelector('img[src="https://logos.test/gmail.svg"]');
    expect(logo).toBeTruthy();
    expect(logo?.getAttribute('alt')).toBe('');
    expect(logo?.getAttribute('aria-hidden')).toBe('true');
    expect(
      screen.getByRole('button', { name: 'Conectar ou reconectar Gmail' }).textContent,
    ).toContain('Reconectar');
    expect(screen.getByLabelText('Remover a conexão de Gmail')).toBeTruthy();
  });

  it('falls back to a readable name and initials when toolkit metadata is missing', async () => {
    const fallbackConnection = {
      toolkit: 'google-calendar',
      status: 'ACTIVE',
      connectedAccountId: 'ca_2',
      alias: null,
      wordId: null,
    };
    mocks.composioConnections.mockResolvedValue({ items: [fallbackConnection], nextCursor: null });
    mocks.composioToolkits.mockResolvedValue([]);
    useAppStore.setState({
      composioConnections: [fallbackConnection],
      composioToolkits: [],
    });
    const { container } = render(<AppsTab />);
    expect(await screen.findByText('Google Calendar')).toBeTruthy();
    expect(screen.getByText('google-calendar')).toBeTruthy();
    expect(container.querySelector('img')).toBeNull();
    expect(screen.getByText('GO')).toBeTruthy();
    expect(
      screen.getByRole('button', { name: 'Conectar ou reconectar Google Calendar' }),
    ).toBeTruthy();
    expect(screen.getByLabelText('Remover a conexão de Google Calendar')).toBeTruthy();
  });

  it('ignores non-HTTPS logos and falls back to the logo error state', async () => {
    mocks.composioToolkits.mockResolvedValue([
      { slug: 'gmail', name: 'Gmail', logoUrl: 'http://insecure.test/gmail.svg' },
    ]);
    useAppStore.setState({
      composioToolkits: [
        { slug: 'gmail', name: 'Gmail', logoUrl: 'http://insecure.test/gmail.svg' },
      ],
    });
    const { container, unmount } = render(<AppsTab />);
    expect(await screen.findByText('Gmail')).toBeTruthy();
    expect(container.querySelector('img')).toBeNull();
    expect(screen.getByText('GM')).toBeTruthy();
    unmount();

    mocks.composioToolkits.mockResolvedValue([
      { slug: 'gmail', name: 'Gmail', logoUrl: 'https://broken.test/gmail.svg' },
    ]);
    useAppStore.setState({
      composioToolkits: [
        { slug: 'gmail', name: 'Gmail', logoUrl: 'https://broken.test/gmail.svg' },
      ],
    });
    const broken = render(<AppsTab />);
    const brokenLogo = broken.container.querySelector('img');
    expect(brokenLogo).toBeTruthy();
    fireEvent.error(brokenLogo as HTMLImageElement);
    expect(broken.container.querySelector('img')).toBeNull();
    expect(screen.getByText('GM')).toBeTruthy();
  });

  it('shows the backend error inside an alert', async () => {
    mocks.composioStatus.mockRejectedValueOnce(new Error('backend offline'));
    render(<AppsTab />);
    expect((await screen.findByRole('alert')).textContent).toContain('backend offline');
  });

  it('shows where the key is stored and a keychain fallback warning', async () => {
    mocks.composioStatus.mockResolvedValue({
      ...configured,
      keySource: 'file',
      keychainWarning: 'Aviso de teste',
    });
    render(<AppsTab />);
    expect(await screen.findByText('Arquivo local de segredos')).toBeTruthy();
    expect(screen.getByRole('status').textContent).toContain('Aviso de teste');
  });

  it('opens the setup guide even when no key is configured', async () => {
    mocks.composioStatus.mockResolvedValue(notConfigured);
    useAppStore.setState({
      composioStatus: notConfigured,
      composioConnections: [],
      composioToolkits: [],
    });
    render(<AppsTab />);

    const guideButton = screen.getByRole('button', { name: 'Abrir guia de configuração' });
    expect(guideButton.getAttribute('aria-haspopup')).toBe('dialog');
    fireEvent.click(guideButton);

    expect(await screen.findByText('Guia de apps do Composio')).toBeTruthy();
    expect(screen.getByRole('tab', { name: '1. Configurar a chave' })).toBeTruthy();
  });

  it('hides the toolkits catalog until advanced options are enabled, without persisting', async () => {
    const { unmount } = render(<AppsTab />);
    const toggle = screen.getByRole('switch', { name: 'Mostrar opções avançadas' });
    expect(toggle.getAttribute('aria-checked')).toBe('false');
    expect(screen.queryByText('Toolkits disponíveis')).toBeNull();
    expect(screen.queryByRole('searchbox', { name: 'Buscar toolkits' })).toBeNull();

    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-checked')).toBe('true');
    expect(screen.getByText('Toolkits disponíveis')).toBeTruthy();
    expect(screen.getByRole('searchbox', { name: 'Buscar toolkits' })).toBeTruthy();
    expect(await screen.findByText('github')).toBeTruthy();
    expect(mocks.composioLink).not.toHaveBeenCalled();
    expect(mocks.composioDisconnect).not.toHaveBeenCalled();
    expect(mocks.composioSetKey).not.toHaveBeenCalled();

    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-checked')).toBe('false');
    expect(screen.queryByText('Toolkits disponíveis')).toBeNull();

    fireEvent.click(toggle);
    expect(screen.getByText('Toolkits disponíveis')).toBeTruthy();
    unmount();

    render(<AppsTab />);
    expect(
      screen.getByRole('switch', { name: 'Mostrar opções avançadas' }).getAttribute('aria-checked'),
    ).toBe('false');
    expect(screen.queryByText('Toolkits disponíveis')).toBeNull();
  });
});
