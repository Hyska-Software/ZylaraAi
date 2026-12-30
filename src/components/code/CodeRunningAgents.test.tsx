// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

vi.mock('@/lib/api', () => ({ api: {} }));

import { useAgentStore, useChatStore, useUiStore } from '@/lib/store';
import type { Agent } from '@/lib/types';
import { CodeRunningAgents } from './CodeRunningAgents';

function agent(overrides: Partial<Agent> = {}): Agent {
  return {
    id: 'agent-1',
    name: 'Atlas',
    role: '',
    description: '',
    avatar: { kind: 'emoji', value: '🤖', shape: 'rounded' },
    department: 'Geral',
    pinned: false,
    sortOrder: 0,
    providerId: 'opencode-go',
    modelId: 'deepseek-v4.1-flash',
    reasoning: null,
    instructions: '',
    promptVersion: 1,
    starters: [],
    capabilities: {
      webSearch: true,
      fileAccess: true,
      codeExecution: true,
      skills: null,
      tools: null,
      mcpServers: null,
    },
    memoryEnabled: false,
    memoryRevision: 0,
    workspaceId: null,
    permissionMode: 'edit',
    dockerImage: null,
    computerEnvironment: 'auto',
    archivedAt: null,
    createdAt: 1,
    updatedAt: 1,
    threadCount: 0,
    lastActiveAt: null,
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  useAgentStore.setState({ agentsById: { 'agent-1': agent() }, orderedIds: ['agent-1'] });
  useChatStore.setState({ streamsByConversation: {}, streaming: null });
  useUiStore.setState({
    layoutMode: 'code',
    enabledLayouts: { chat: true, code: true, agent: true },
    activeAgentId: null,
    activeChannelId: null,
    agentView: 'team',
  });
});

afterEach(() => {
  cleanup();
});

describe('CodeRunningAgents', () => {
  it('não renderiza nada sem execuções', () => {
    const { container } = render(<CodeRunningAgents runs={[]} />);
    expect(container.firstChild).toBeNull();
  });

  it('ignora execuções de agentes desconhecidos', () => {
    const { container } = render(
      <CodeRunningAgents runs={[{ agentId: 'agent-missing', conversationId: null }]} />,
    );
    expect(container.firstChild).toBeNull();
  });

  it('mostra só o ícone reduzido e animado, com nome acessível', () => {
    render(
      <CodeRunningAgents runs={[{ agentId: 'agent-1', conversationId: 'conv-agent' }]} />,
    );

    const group = screen.getByRole('group', { name: 'Agentes em execução' });
    const button = screen.getByRole('button', { name: 'Abrir Atlas (em execução)' });
    expect(group.contains(button)).toBe(true);
    expect(button.getAttribute('title')).toBe('Atlas');
    // O nome vive no rótulo/título, não como texto visível: a faixa é só ícone.
    expect(screen.queryByText('Atlas')).toBeNull();

    const avatar = button.querySelector('[data-activity="running"]');
    expect(avatar).not.toBeNull();
    expect(avatar?.className).toContain('agent-avatar-running');
    expect(avatar?.className).toContain('size-7');
  });

  it('clicar abre a execução no layout Agentes e avisa a navegação', () => {
    const openConversation = vi
      .spyOn(useChatStore.getState(), 'openConversation')
      .mockResolvedValue(undefined);
    const onNavigate = vi.fn();
    render(
      <CodeRunningAgents
        runs={[{ agentId: 'agent-1', conversationId: 'conv-agent' }]}
        onNavigate={onNavigate}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Abrir Atlas (em execução)' }));

    expect(useUiStore.getState().layoutMode).toBe('agent');
    expect(useUiStore.getState().activeAgentId).toBe('agent-1');
    expect(useUiStore.getState().activeChannelId).toBeNull();
    expect(useUiStore.getState().agentView).toBe('team');
    expect(openConversation).toHaveBeenCalledWith('conv-agent');
    expect(onNavigate).toHaveBeenCalledTimes(1);
    openConversation.mockRestore();
  });

  it('sem conversa conhecida, abre só o agente', () => {
    const openConversation = vi
      .spyOn(useChatStore.getState(), 'openConversation')
      .mockResolvedValue(undefined);
    render(<CodeRunningAgents runs={[{ agentId: 'agent-1', conversationId: null }]} />);

    fireEvent.click(screen.getByRole('button', { name: 'Abrir Atlas (em execução)' }));

    expect(useUiStore.getState().layoutMode).toBe('agent');
    expect(useUiStore.getState().activeAgentId).toBe('agent-1');
    expect(openConversation).not.toHaveBeenCalled();
    openConversation.mockRestore();
  });
});
