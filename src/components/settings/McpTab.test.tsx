// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

import type { McpStatus } from '@/lib/types';

const mocks = vi.hoisted(() => ({
  mcpStatus: vi.fn(),
  mcpRefresh: vi.fn(),
  mcpSaveServer: vi.fn(),
  mcpSetServerEnabled: vi.fn(),
  mcpRemoveServer: vi.fn(),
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
    expect(screen.getByText('Conectado')).toBeTruthy();
    expect(screen.getByText('1 tool')).toBeTruthy();
    expect(screen.getByText('Protocolo 2025-06-18')).toBeTruthy();
    expect(
      screen.getByText('npx -y @modelcontextprotocol/server-filesystem'),
    ).toBeTruthy();
    expect(screen.getByText('Chaves de ambiente: API_KEY')).toBeTruthy();
    expect(await screen.findByText('read_file')).toBeTruthy();
    expect(screen.getByText('Read a file from disk')).toBeTruthy();
    expect(mocks.mcpRefresh).toHaveBeenCalledTimes(1);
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
        command: 'npx',
        args: ['-y', '@modelcontextprotocol/server-github'],
        cwd: null,
        enabled: true,
        env: { GITHUB_TOKEN: 'secret-value' },
        keepEnv: [],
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
        command: 'npx',
        args: ['-y', '@modelcontextprotocol/server-filesystem'],
        cwd: null,
        enabled: true,
        env: { NEW_KEY: 'new-value' },
        keepEnv: ['API_KEY'],
      }),
    );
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
