// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

import type { McpStatus } from '@/lib/types';

const mocks = vi.hoisted(() => ({
  mcpStatus: vi.fn(),
  mcpRefresh: vi.fn(),
  mcpSaveServer: vi.fn(),
  mcpSetServerEnabled: vi.fn(),
  mcpRemoveServer: vi.fn(),
  mcpOauthStart: vi.fn(),
  mcpOauthWait: vi.fn(),
  mcpOauthCancel: vi.fn(),
  mcpOauthSignOut: vi.fn(),
}));

vi.mock('@/lib/api', () => ({ api: mocks }));
vi.mock('sonner', () => ({
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), info: vi.fn() }),
}));

import { McpTab } from '@/components/settings/McpTab';

function status(overrides: Partial<McpStatus> = {}): McpStatus {
  return {
    servers: [],
    tools: [],
    configPath: 'C:\\data\\mcp.json',
    configError: null,
    ...overrides,
  };
}

const fsServer: McpStatus['servers'][number] = {
  name: 'fs',
  enabled: true,
  command: 'npx',
  args: ['-y', '@modelcontextprotocol/server-filesystem'],
  cwd: null,
  envKeys: ['API_KEY'],
  status: 'connected',
  toolsCount: 1,
  error: null,
  protocolVersion: '2025-06-18',
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.mcpStatus.mockResolvedValue(status());
  mocks.mcpRefresh.mockResolvedValue(status());
  mocks.mcpSaveServer.mockImplementation(async (input: { name: string }) =>
    status({
      servers: [
        {
          ...fsServer,
          name: input.name,
          enabled: true,
          args: [],
          envKeys: ['TOKEN'],
          toolsCount: 0,
          status: 'idle',
        },
      ],
    }),
  );
  mocks.mcpSetServerEnabled.mockResolvedValue(status({ servers: [fsServer] }));
  mocks.mcpRemoveServer.mockResolvedValue(status());
});

afterEach(() => cleanup());

describe('McpTab', () => {
  it('lista servidores, status e tools descobertas sem exibir segredos', async () => {
    const full = status({
      servers: [fsServer],
      tools: [
        {
          server: 'fs',
          name: 'read_file',
          wireName: 'mcp__fs__read_file',
          description: 'Read a file from disk',
        },
      ],
    });
    mocks.mcpStatus.mockResolvedValue(full);
    mocks.mcpRefresh.mockResolvedValue(full);

    render(<McpTab />);

    expect(await screen.findByText('Servidores MCP')).toBeTruthy();
    expect((await screen.findAllByText('fs')).length).toBeGreaterThan(0);
    expect(screen.getByText('Todos os servidores ativos estão conectados')).toBeTruthy();
    expect(screen.getByText('Conectado · 1')).toBeTruthy();
    expect(
      screen.getByText(/1 servidor configurado · 1 tool disponível · Atualizado às/),
    ).toBeTruthy();
    expect(screen.getByText('Conectado')).toBeTruthy();
    expect(screen.getAllByText('1 tool')).toHaveLength(1);
    expect(screen.getByText('Protocolo 2025-06-18')).toBeTruthy();
    expect(
      screen.getByText('npx -y @modelcontextprotocol/server-filesystem'),
    ).toBeTruthy();
    expect(screen.getByText('Chaves de ambiente: API_KEY')).toBeTruthy();
    expect(screen.queryByText('read_file')).toBeNull();

    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Ver tools disponíveis dos servidores MCP (1)',
      }),
    );
    const dialog = await screen.findByRole('dialog');
    const panel = within(dialog);
    expect(panel.getByText('Tools disponíveis')).toBeTruthy();
    expect(panel.getByText('read_file')).toBeTruthy();
    expect(panel.getByText('Read a file from disk')).toBeTruthy();
    expect(mocks.mcpRefresh).toHaveBeenCalledTimes(1);
  });

  it('resume o estado geral e destaca servidores com erro, login e desativados', async () => {
    const errorServer: McpStatus['servers'][number] = {
      ...fsServer,
      name: 'broken',
      envKeys: [],
      toolsCount: 0,
      status: 'error',
      error: 'MCP_SPAWN: server `broken` (node): not found',
    };
    const authServer: McpStatus['servers'][number] = {
      ...fsServer,
      name: 'stripe',
      transport: 'http',
      url: 'https://mcp.stripe.com/mcp',
      command: '',
      args: [],
      envKeys: [],
      headerKeys: ['Authorization'],
      status: 'auth_required',
      authState: 'signed-out',
      toolsCount: 0,
    };
    const disabledServer: McpStatus['servers'][number] = {
      ...fsServer,
      name: 'off',
      envKeys: [],
      toolsCount: 0,
      enabled: false,
      status: 'disabled',
    };
    const full = status({
      servers: [fsServer, errorServer, authServer, disabledServer],
    });
    mocks.mcpStatus.mockResolvedValue(full);
    mocks.mcpRefresh.mockResolvedValue(full);

    render(<McpTab />);

    expect(await screen.findByText('1 de 3 servidores ativos conectados')).toBeTruthy();
    expect(screen.getByText('Conectado · 1')).toBeTruthy();
    expect(screen.getByText('Login necessário · 1')).toBeTruthy();
    expect(screen.getByText('Erro · 1')).toBeTruthy();
    expect(screen.getByText('Desativado · 1')).toBeTruthy();
    expect(screen.getByText('Falha ao conectar')).toBeTruthy();
    expect(
      screen.getByText('MCP_SPAWN: server `broken` (node): not found'),
    ).toBeTruthy();
    expect(
      screen.getByText('Faça login para autorizar este servidor e descobrir as tools.'),
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Entrar com OAuth' })).toBeTruthy();
    expect(
      screen.getByText('Desativado: não é iniciado e não expõe tools.'),
    ).toBeTruthy();
  });

  it('mostra progresso enquanto atualiza as conexões e libera os status ao terminar', async () => {
    let resolveRefresh!: (value: McpStatus) => void;
    const pending = new Promise<McpStatus>((resolve) => {
      resolveRefresh = resolve;
    });
    const full = status({ servers: [fsServer] });
    mocks.mcpStatus.mockResolvedValue(full);
    mocks.mcpRefresh.mockReturnValue(pending);

    render(<McpTab />);

    expect(await screen.findByText('Atualizando conexões…')).toBeTruthy();
    expect(screen.getByText('Atualizando…')).toBeTruthy();
    expect(
      screen.getByText(
        'Verificando processos locais e endpoints remotos. Pode levar alguns segundos.',
      ),
    ).toBeTruthy();
    expect(screen.queryByText('Conectado')).toBeNull();

    await act(async () => {
      resolveRefresh(full);
    });

    expect(await screen.findByText('Conectado')).toBeTruthy();
    expect(screen.getByText('Conectado · 1')).toBeTruthy();
    expect(screen.queryByText('Atualizando conexões…')).toBeNull();
  });

  it('agrupa e filtra tools disponíveis por servidor no modal', async () => {
    const full = status({
      servers: [fsServer, { ...fsServer, name: 'github' }],
      tools: [
        {
          server: 'fs',
          name: 'read_file',
          wireName: 'mcp__fs__read_file',
          description: 'Read a file from disk',
        },
        {
          server: 'github',
          name: 'create_issue',
          wireName: 'mcp__github__create_issue',
          description: 'Create an issue in a repository',
        },
      ],
    });
    mocks.mcpStatus.mockResolvedValue(full);
    mocks.mcpRefresh.mockResolvedValue(full);

    render(<McpTab />);

    expect(await screen.findByText('Todos os servidores ativos estão conectados')).toBeTruthy();
    expect(screen.queryByText('read_file')).toBeNull();

    fireEvent.click(
      screen.getByRole('button', { name: 'Ver tools disponíveis dos servidores MCP (2)' }),
    );
    const panel = within(await screen.findByRole('dialog'));
    expect(panel.getByText('Tools disponíveis')).toBeTruthy();
    expect(panel.getByText('read_file')).toBeTruthy();
    expect(panel.getByText('create_issue')).toBeTruthy();
    expect(panel.getByRole('heading', { name: 'fs' })).toBeTruthy();
    expect(panel.getByRole('heading', { name: 'github' })).toBeTruthy();
    expect(panel.getByText('2 tools')).toBeTruthy();

    const filter = panel.getByLabelText('Filtrar tools descobertas');
    fireEvent.change(filter, { target: { value: 'issue' } });
    expect(panel.getByText('create_issue')).toBeTruthy();
    expect(panel.queryByText('read_file')).toBeNull();
    expect(panel.queryByRole('heading', { name: 'fs' })).toBeNull();
    expect(panel.getByText('1 de 2 tools')).toBeTruthy();

    fireEvent.change(filter, { target: { value: 'nothing-here' } });
    expect(
      panel.getByText('Nenhuma tool corresponde a "nothing-here".'),
    ).toBeTruthy();
  });

  it('abre o modal de tools com estado vazio quando não há servidores', async () => {
    render(<McpTab />);
    await screen.findByText(/Nenhum servidor MCP configurado/);
    expect(
      screen.queryByText('Adicione um servidor MCP para descobrir e usar tools.'),
    ).toBeNull();

    fireEvent.click(
      screen.getByRole('button', { name: 'Ver tools disponíveis dos servidores MCP (0)' }),
    );
    const panel = within(await screen.findByRole('dialog'));
    expect(panel.getByText('Tools disponíveis')).toBeTruthy();
    expect(
      panel.getByText('Adicione um servidor MCP para descobrir e usar tools.'),
    ).toBeTruthy();
    expect(panel.queryByLabelText('Filtrar tools descobertas')).toBeNull();
  });

  it('cria servidor com argumentos por linha e variáveis de ambiente', async () => {
    render(<McpTab />);
    await screen.findByText(/Nenhum servidor MCP configurado/);

    fireEvent.click(screen.getByRole('button', { name: 'Adicionar servidor' }));
    fireEvent.change(screen.getByLabelText('Nome'), { target: { value: 'github' } });
    fireEvent.change(screen.getByLabelText('Comando'), { target: { value: 'npx' } });
    fireEvent.change(screen.getByLabelText('Argumentos'), {
      target: { value: '-y\n@modelcontextprotocol/server-github' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar variável' }));
    fireEvent.change(screen.getByLabelText('Chave da variável de ambiente 1'), {
      target: { value: 'GITHUB_TOKEN' },
    });
    fireEvent.change(screen.getByLabelText('Valor da variável de ambiente 1'), {
      target: { value: 'secret-value' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Criar' }));

    await waitFor(() =>
      expect(mocks.mcpSaveServer).toHaveBeenCalledWith({
        name: 'github',
        transport: 'stdio',
        url: null,
        command: 'npx',
        args: ['-y', '@modelcontextprotocol/server-github'],
        cwd: null,
        enabled: true,
        env: { GITHUB_TOKEN: 'secret-value' },
        keepEnv: [],
        headers: {},
        keepHeaders: [],
      }),
    );
  });

  it('edita mantendo as chaves salvas sem conhecer os valores', async () => {
    mocks.mcpStatus.mockResolvedValue(status({ servers: [fsServer] }));
    mocks.mcpRefresh.mockResolvedValue(status({ servers: [fsServer] }));

    render(<McpTab />);
    fireEvent.click(await screen.findByRole('button', { name: 'Editar servidor MCP fs' }));

    expect((screen.getByLabelText('Nome') as HTMLInputElement).disabled).toBe(true);
    expect(screen.getByText('API_KEY')).toBeTruthy();
    expect(screen.queryByDisplayValue('super-secret')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Adicionar variável' }));
    fireEvent.change(screen.getByLabelText('Chave da variável de ambiente 1'), {
      target: { value: 'NEW_KEY' },
    });
    fireEvent.change(screen.getByLabelText('Valor da variável de ambiente 1'), {
      target: { value: 'new-value' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));

    await waitFor(() =>
      expect(mocks.mcpSaveServer).toHaveBeenCalledWith({
        name: 'fs',
        transport: 'stdio',
        url: null,
        command: 'npx',
        args: ['-y', '@modelcontextprotocol/server-filesystem'],
        cwd: null,
        enabled: true,
        env: { NEW_KEY: 'new-value' },
        keepEnv: ['API_KEY'],
        headers: {},
        keepHeaders: [],
      }),
    );
  });

  it('cria servidor HTTP remoto com header secreto e conclui o login OAuth', async () => {
    const remoteServer: McpStatus['servers'][number] = {
      ...fsServer,
      name: 'stripe',
      transport: 'http',
      url: 'https://mcp.stripe.com/mcp',
      command: '',
      args: [],
      envKeys: [],
      headerKeys: ['Authorization'],
      status: 'auth_required',
      authState: 'signed-out',
      toolsCount: 0,
    };
    const connectedServer: McpStatus['servers'][number] = {
      ...remoteServer,
      status: 'connected',
      authState: 'signed-in',
      protocolVersion: '2026-07-28',
      protocolEra: 'modern',
    };
    mocks.mcpSaveServer.mockResolvedValue(status({ servers: [remoteServer] }));
    mocks.mcpOauthStart.mockResolvedValue({
      attemptId: 'attempt-1',
      authUrl: 'https://auth.example.com/authorize?state=1',
      expiresAt: 999,
      browserOpened: true,
      browserError: null,
    });
    mocks.mcpOauthWait.mockResolvedValue(status({ servers: [connectedServer] }));

    render(<McpTab />);
    await screen.findByText(/Nenhum servidor MCP configurado/);
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar servidor' }));
    fireEvent.change(screen.getByLabelText('Nome'), { target: { value: 'stripe' } });
    fireEvent.click(screen.getByRole('button', { name: 'Remoto (HTTP)' }));
    fireEvent.change(screen.getByLabelText('URL do endpoint'), {
      target: { value: 'https://mcp.stripe.com/mcp' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar header' }));
    fireEvent.change(screen.getByLabelText('Nome do header 1'), {
      target: { value: 'Authorization' },
    });
    fireEvent.change(screen.getByLabelText('Valor do header 1'), {
      target: { value: 'Bearer sk-test' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Criar' }));

    await waitFor(() =>
      expect(mocks.mcpSaveServer).toHaveBeenCalledWith({
        name: 'stripe',
        transport: 'http',
        url: 'https://mcp.stripe.com/mcp',
        command: '',
        args: [],
        cwd: null,
        enabled: true,
        env: {},
        keepEnv: [],
        headers: { Authorization: 'Bearer sk-test' },
        keepHeaders: [],
      }),
    );

    const signIn = await screen.findByRole('button', { name: 'Entrar com OAuth' });
    fireEvent.click(signIn);
    await waitFor(() => expect(mocks.mcpOauthWait).toHaveBeenCalledWith('attempt-1'));
    expect(await screen.findByText('Autenticado')).toBeTruthy();
  });

  it('atualiza conexões, alterna habilitação e confirma a remoção', async () => {
    const full = status({ servers: [fsServer] });
    mocks.mcpStatus.mockResolvedValue(full);
    mocks.mcpRefresh.mockResolvedValue(full);

    render(<McpTab />);
    await screen.findAllByText('fs');
    fireEvent.click(screen.getByRole('button', { name: 'Atualizar conexões dos servidores MCP' }));
    await waitFor(() => expect(mocks.mcpRefresh).toHaveBeenCalledTimes(2));

    fireEvent.click(screen.getByRole('switch', { name: 'Ativar servidor MCP fs' }));
    await waitFor(() =>
      expect(mocks.mcpSetServerEnabled).toHaveBeenCalledWith('fs', false),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Remover servidor MCP fs' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar remoção' }));
    await waitFor(() => expect(mocks.mcpRemoveServer).toHaveBeenCalledWith('fs'));
  });
});
