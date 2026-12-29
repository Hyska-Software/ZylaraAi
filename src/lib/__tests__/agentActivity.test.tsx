// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, renderHook, waitFor } from '@testing-library/react';

const mocks = vi.hoisted(() => ({
  listAgentTasks: vi.fn(),
  listActiveTurns: vi.fn(),
}));

vi.mock('@/lib/api', () => ({ api: mocks }));

import { useActiveAgentRuns } from '@/lib/agentActivity';
import { useAgentStore, useChatStore } from '@/lib/store';
import type { StreamingState } from '@/lib/store';
import type { Agent, AgentTask, Conversation } from '@/lib/types';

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

function conversation(overrides: Partial<Conversation> = {}): Conversation {
  return {
    id: 'conv-agent',
    title: 'Plano trimestral',
    createdAt: 1,
    updatedAt: 1,
    pinned: false,
    providerId: 'opencode-go',
    modelId: 'deepseek-v4.1-flash',
    messageCount: 0,
    mode: 'agent',
    agentId: 'agent-1',
    ...overrides,
  };
}

function stream(conversationId: string): StreamingState {
  return {
    turnId: `turn-${conversationId}`,
    conversationId,
    assistantId: 'assistant-1',
    userMessageId: null,
    phase: 'text',
    step: 1,
    startedAt: 1,
    turnKind: 'user',
  };
}

function task(overrides: Partial<AgentTask> = {}): AgentTask {
  return {
    id: 'task-1',
    channelId: null,
    parentTaskId: null,
    ownerAgentId: 'agent-1',
    createdByAgentId: null,
    createdByUser: true,
    title: 'Revisar o relatório',
    brief: '',
    acceptance: '',
    status: 'running',
    priority: 0,
    maxTurns: 4,
    maxTokens: 20_000,
    maxCost: 0.5,
    deadlineAt: null,
    conversationId: null,
    originConversationId: null,
    result: null,
    resultArtifactIds: [],
    leaseUntil: null,
    handoffCount: 0,
    version: 1,
    createdAt: 1,
    updatedAt: 1,
    ...overrides,
  };
}

function seedAgents(...agents: Agent[]): void {
  useAgentStore.setState({
    agentsById: Object.fromEntries(agents.map((entry) => [entry.id, entry])),
    orderedIds: agents.map((entry) => entry.id),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.listAgentTasks.mockResolvedValue([]);
  mocks.listActiveTurns.mockResolvedValue([]);
  useAgentStore.setState({ agentsById: {}, orderedIds: [] });
  useChatStore.setState({ conversations: [], streamsByConversation: {}, streaming: null });
});

afterEach(() => {
  cleanup();
});

describe('useActiveAgentRuns', () => {
  it('não reporta nada quando nenhum agente está rodando', async () => {
    seedAgents(agent());
    useChatStore.setState({ conversations: [conversation()] });

    const { result } = renderHook(() => useActiveAgentRuns(true));
    await waitFor(() => expect(mocks.listActiveTurns).toHaveBeenCalled());

    expect(result.current).toEqual([]);
  });

  it('marca o agente dono da conversa com stream ativo', () => {
    seedAgents(agent());
    useChatStore.setState({
      conversations: [conversation()],
      streamsByConversation: { 'conv-agent': stream('conv-agent') },
    });

    const { result } = renderHook(() => useActiveAgentRuns(true));

    expect(result.current).toEqual([{ agentId: 'agent-1', conversationId: 'conv-agent' }]);
  });

  it('ignora streams de conversas de Chat/Code sem agente', () => {
    seedAgents(agent());
    useChatStore.setState({
      conversations: [conversation({ id: 'conv-chat', mode: 'chat', agentId: null })],
      streamsByConversation: { 'conv-chat': stream('conv-chat') },
    });

    const { result } = renderHook(() => useActiveAgentRuns(true));

    expect(result.current).toEqual([]);
  });

  it('marca o agente de um turno ativo em segundo plano sem stream', async () => {
    seedAgents(agent());
    useChatStore.setState({ conversations: [conversation()] });
    mocks.listActiveTurns.mockResolvedValue([
      { turnId: 'turn-bg', conversationId: 'conv-agent', startedAt: 1 },
    ]);

    const { result } = renderHook(() => useActiveAgentRuns(true));

    await waitFor(() =>
      expect(result.current).toEqual([{ agentId: 'agent-1', conversationId: 'conv-agent' }]),
    );
  });

  it('marca o agente dono de uma tarefa em execução mesmo sem a conversa em cache', async () => {
    seedAgents(agent(), agent({ id: 'agent-2', name: 'Nova' }));
    mocks.listAgentTasks.mockResolvedValue([
      task({ id: 'task-run', ownerAgentId: 'agent-1', conversationId: 'conv-task' }),
      task({ id: 'task-done', ownerAgentId: 'agent-2', status: 'done' }),
    ]);

    const { result } = renderHook(() => useActiveAgentRuns(true));

    await waitFor(() =>
      expect(result.current).toEqual([{ agentId: 'agent-1', conversationId: 'conv-task' }]),
    );
  });

  it('deduplica stream, turno e tarefa do mesmo agente priorizando o stream', async () => {
    seedAgents(agent());
    useChatStore.setState({
      conversations: [conversation()],
      streamsByConversation: { 'conv-agent': stream('conv-agent') },
    });
    mocks.listActiveTurns.mockResolvedValue([
      { turnId: 'turn-bg', conversationId: 'conv-agent', startedAt: 1 },
    ]);
    mocks.listAgentTasks.mockResolvedValue([
      task({ ownerAgentId: 'agent-1', conversationId: 'conv-task' }),
    ]);

    const { result } = renderHook(() => useActiveAgentRuns(true));

    await waitFor(() => expect(mocks.listAgentTasks).toHaveBeenCalled());
    expect(result.current).toEqual([{ agentId: 'agent-1', conversationId: 'conv-agent' }]);
  });

  it('omite agente arquivado', () => {
    seedAgents(agent({ archivedAt: 5 }));
    useChatStore.setState({
      conversations: [conversation()],
      streamsByConversation: { 'conv-agent': stream('conv-agent') },
    });

    const { result } = renderHook(() => useActiveAgentRuns(true));

    expect(result.current).toEqual([]);
  });

  it('ordena os ícones pela ordem do agentStore', () => {
    seedAgents(agent({ id: 'agent-2', name: 'Nova' }), agent());
    useChatStore.setState({
      conversations: [
        conversation({ id: 'conv-1', agentId: 'agent-1' }),
        conversation({ id: 'conv-2', agentId: 'agent-2' }),
      ],
      streamsByConversation: { 'conv-1': stream('conv-1'), 'conv-2': stream('conv-2') },
    });

    const { result } = renderHook(() => useActiveAgentRuns(true));

    expect(result.current.map((run) => run.agentId)).toEqual(['agent-2', 'agent-1']);
  });

  it('mantém o poll desligado quando inactive ou sem agentes', () => {
    seedAgents(agent());
    useChatStore.setState({
      conversations: [conversation()],
      streamsByConversation: { 'conv-agent': stream('conv-agent') },
    });

    const inactive = renderHook(() => useActiveAgentRuns(false));
    expect(inactive.result.current).toEqual([]);
    expect(mocks.listActiveTurns).not.toHaveBeenCalled();
    inactive.unmount();

    useAgentStore.setState({ agentsById: {}, orderedIds: [] });
    const noAgents = renderHook(() => useActiveAgentRuns(true));
    expect(noAgents.result.current).toEqual([]);
    expect(mocks.listActiveTurns).not.toHaveBeenCalled();
  });
});
