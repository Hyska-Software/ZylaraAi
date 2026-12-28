// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

import type { McpSetupRequest } from '@/lib/types';

const oauthMocks = vi.hoisted(() => ({
  mcpOauthStart: vi.fn(),
  mcpOauthWait: vi.fn(),
}));
vi.mock('@/lib/api', () => ({
  api: {
    mcpOauthStart: oauthMocks.mcpOauthStart,
    mcpOauthWait: oauthMocks.mcpOauthWait,
  },
}));

import { McpSetupCard } from './McpSetupCard';

function request(overrides: Partial<McpSetupRequest['server']> = {}): McpSetupRequest {
  return {
    id: 'setup-1',
    conversationId: 'conv-1',
    toolCallId: 'call-1',
    createdAt: 1,
    server: {
      name: 'github',
      existing: false,
      command: 'npx',
      args: ['-y', '@modelcontextprotocol/server-github'],
      cwd: null,
      enabled: true,
      envKeys: [],
      envRequirements: [
        {
          key: 'GITHUB_TOKEN',
          description: 'Token de acesso pessoal',
          required: true,
          secret: true,
        },
      ],
      notes: 'Servidor oficial de exemplo',
      sourceUrl: 'https://example.com/mcp',
      ...overrides,
    },
  };
}

afterEach(cleanup);

describe('McpSetupCard', () => {
  it('renderiza campos, requisitos, aviso e fonte http(s)', () => {
    render(
      <McpSetupCard
        request={request()}
        onSubmit={vi.fn().mockResolvedValue({ ok: true })}
        onCancel={vi.fn()}
      />,
    );

    expect(screen.getByRole('region', { name: 'Configurar servidor MCP github' })).toBeTruthy();
    expect(screen.getByLabelText('Comando')).toHaveProperty('value', 'npx');
    expect(screen.getByLabelText('Argumentos')).toHaveProperty(
      'value',
      '-y\n@modelcontextprotocol/server-github',
    );
    expect(screen.getByText('Servidor oficial de exemplo')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Fonte: https:\/\/example.com\/mcp/ })).toBeTruthy();
    const input = screen.getByLabelText('Valor para GITHUB_TOKEN');
    expect(input).toHaveProperty('type', 'password');
    expect(screen.getByText(/processo local/)).toBeTruthy();
  });

  it('bloqueia requisito obrigatório vazio e envia o input correto', async () => {
    const onSubmit = vi.fn().mockResolvedValue({ ok: true });
    render(<McpSetupCard request={request()} onSubmit={onSubmit} onCancel={vi.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: 'Salvar e testar' }));
    expect(await screen.findByRole('alert')).toHaveProperty(
      'textContent',
      'Informe um valor para GITHUB_TOKEN.',
    );
    expect(onSubmit).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText('Valor para GITHUB_TOKEN'), {
      target: { value: 'ghp_very-secret' },
    });
    fireEvent.change(screen.getByLabelText('Diretório de trabalho'), {
      target: { value: 'C:/projetos/mcp' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar e testar' }));

    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit).toHaveBeenCalledWith({
      name: 'github',
      transport: 'stdio',
      url: null,
      command: 'npx',
      args: ['-y', '@modelcontextprotocol/server-github'],
      cwd: 'C:/projetos/mcp',
      enabled: true,
      env: { GITHUB_TOKEN: 'ghp_very-secret' },
      keepEnv: [],
      headers: {},
      keepHeaders: [],
    });
  });

  it('mantém chaves existentes via keepEnv e permite remover', async () => {
    const onSubmit = vi.fn().mockResolvedValue({ ok: true });
    const existing = request({
      existing: true,
      envKeys: ['TOKEN'],
      envRequirements: [{ key: 'TOKEN', description: 'Token salvo', required: true, secret: true }],
    });
    const { unmount } = render(
      <McpSetupCard request={existing} onSubmit={onSubmit} onCancel={vi.fn()} />,
    );

    expect(screen.getByLabelText('Nome do servidor')).toHaveProperty('disabled', true);
    fireEvent.click(screen.getByRole('button', { name: 'Salvar e testar' }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit.mock.calls[0][0]).toMatchObject({ keepEnv: ['TOKEN'], env: {} });
    unmount();

    const onSubmitRemoved = vi.fn().mockResolvedValue({ ok: true });
    render(<McpSetupCard request={existing} onSubmit={onSubmitRemoved} onCancel={vi.fn()} />);
    fireEvent.click(screen.getByRole('switch', { name: 'Manter valor salvo de TOKEN' }));
    expect(screen.getByText('TOKEN será removida ao salvar.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Salvar e testar' }));
    await waitFor(() => expect(onSubmitRemoved).toHaveBeenCalledTimes(1));
    expect(onSubmitRemoved.mock.calls[0][0]).toMatchObject({ keepEnv: [], env: {} });
  });

  it('mostra erro do backend e mantém o card aberto para corrigir', async () => {
    const onSubmit = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, error: 'MCP_FALHOU: comando inválido' })
      .mockResolvedValueOnce({ ok: true });
    render(<McpSetupCard request={request()} onSubmit={onSubmit} onCancel={vi.fn()} />);
    fireEvent.change(screen.getByLabelText('Valor para GITHUB_TOKEN'), {
      target: { value: 'token' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar e testar' }));

    expect(await screen.findByRole('alert')).toHaveProperty(
      'textContent',
      'MCP_FALHOU: comando inválido',
    );
    expect(screen.getByRole('region', { name: 'Configurar servidor MCP github' })).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Comando'), { target: { value: 'node' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar e testar' }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(2));
    expect(onSubmit.mock.calls[1][0]).toMatchObject({ command: 'node' });
  });

  it('valida nome/comando, chaves extras e ignora source_url não http(s)', async () => {
    const onSubmit = vi.fn().mockResolvedValue({ ok: true });
    render(
      <McpSetupCard
        request={request({
          sourceUrl: 'javascript:alert(1)',
          envRequirements: [],
        })}
        onSubmit={onSubmit}
        onCancel={vi.fn()}
      />,
    );
    expect(screen.queryByRole('button', { name: /Fonte:/ })).toBeNull();

    fireEvent.change(screen.getByLabelText('Nome do servidor'), { target: { value: ' ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar e testar' }));
    expect(await screen.findByRole('alert')).toHaveProperty(
      'textContent',
      'Informe o nome do servidor.',
    );

    fireEvent.change(screen.getByLabelText('Nome do servidor'), { target: { value: 'meu' } });
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar variável' }));
    fireEvent.change(screen.getByLabelText('Nome da variável 1'), { target: { value: 'bad-key' } });
    fireEvent.change(screen.getByLabelText('Valor da variável 1'), { target: { value: 'x' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar e testar' }));
    expect(await screen.findByRole('alert')).toHaveProperty(
      'textContent',
      'Use um nome válido para variável de ambiente (letras, números e sublinhado; não pode começar com número).',
    );
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('cancela o pedido', async () => {
    const onCancel = vi.fn().mockResolvedValue({ ok: true });
    render(
      <McpSetupCard request={request()} onSubmit={vi.fn()} onCancel={onCancel} />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    await waitFor(() => expect(onCancel).toHaveBeenCalledTimes(1));
  });

  it('salva servidor HTTP, mantém o card para OAuth e reenvia após o login', async () => {
    oauthMocks.mcpOauthStart.mockResolvedValue({
      attemptId: 'att-1',
      authUrl: 'https://auth.example.com/login',
      expiresAt: 1,
      browserOpened: true,
      browserError: null,
    });
    oauthMocks.mcpOauthWait.mockResolvedValue({});
    const onSubmit = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, authRequired: true, serverName: 'remote' })
      .mockResolvedValueOnce({ ok: true });
    render(
      <McpSetupCard
        request={request({
          name: 'remote',
          existing: false,
          transport: 'http',
          url: 'https://mcp.example.com/mcp',
          command: '',
          args: [],
          envKeys: [],
          envRequirements: [],
          headerKeys: [],
          headerRequirements: [
            { key: 'X-API-Key', description: 'Chave da API', required: true, secret: true },
          ],
        })}
        onSubmit={onSubmit}
        onCancel={vi.fn()}
      />,
    );

    expect(screen.getByText(/conecta o app ao endpoint remoto/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Valor para X-API-Key'), {
      target: { value: 'key-123' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar e testar' }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit.mock.calls[0][0]).toMatchObject({
      name: 'remote',
      transport: 'http',
      url: 'https://mcp.example.com/mcp',
      headers: { 'X-API-Key': 'key-123' },
      keepHeaders: [],
    });

    fireEvent.click(await screen.findByRole('button', { name: 'Entrar com OAuth' }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(2));
    expect(oauthMocks.mcpOauthStart).toHaveBeenCalledWith('remote');
    expect(oauthMocks.mcpOauthWait).toHaveBeenCalledWith('att-1');
  });
});
