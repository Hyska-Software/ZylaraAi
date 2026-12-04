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
      { slug: 'gmail', name: 'Gmail' },
      { slug: 'github', name: 'GitHub' },
    ]);
    mocks.composioSetKey.mockResolvedValue(configured);
    mocks.composioLink.mockResolvedValue('https://connect.composio.dev/link/ln_1');
    mocks.composioDisconnect.mockResolvedValue(undefined);
    mocks.openExternal.mockResolvedValue(undefined);
    mocks.watchComposioConnection.mockImplementation(() => vi.fn());
    useAppStore.setState({
      composioStatus: configured,
      composioConnections: [connection],
      composioToolkits: [{ slug: 'gmail', name: 'Gmail' }],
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
    const buttons = screen.getAllByRole('button', {
      name: 'Conectar ou reconectar gmail',
    });
    fireEvent.click(buttons[0]);
    await waitFor(() =>
      expect(mocks.composioLink).toHaveBeenCalledWith('composio:settings', 'gmail'),
    );
    expect(mocks.openExternal).toHaveBeenCalledWith('https://connect.composio.dev/link/ln_1');
    expect(mocks.watchComposioConnection).toHaveBeenCalledWith('gmail');
  });

  it('removes a connection only after confirmation', async () => {
    render(<AppsTab />);
    fireEvent.click(screen.getAllByLabelText('Remover a conexão de gmail')[0]);
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar remoção' }));
    await waitFor(() => expect(mocks.composioDisconnect).toHaveBeenCalledWith('ca_1'));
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
});
