// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const mocks = vi.hoisted(() => ({
  listAgentTasks: vi.fn(),
  listActiveTurns: vi.fn(),
  resumeAgentTask: vi.fn(),
}));

vi.mock('@/lib/api', () => ({ api: mocks }));
vi.mock('sonner', () => ({
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), info: vi.fn() }),
}));

import {
  emptyCodeSession,
  useAgentStore,
  useChatStore,
  useCodeStore,
  useUiStore,
} from '@/lib/store';
import { useMessageQueueStore } from '@/lib/store/messageQueueStore';
import type { Agent, AgentTask, ApprovalRequest, Conversation } from '@/lib/types';
import { AgentWorkView } from './AgentWorkView';

function agent(): Agent {
  return {
    id: 'agent-1',
    name: 'Irineu',
    role: '',
    description: '',
    avatar: { kind: 'emoji', value: '🤖', shape: 'rounded' },
    department: 'Geral',
    pinned: false,
    sortOrder: 0,
    providerId: 'opencode-go',
    modelId: 'glm-5.3-flash',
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
  };
}

const conversation: Conversation = {
  id: 'conv-1',
  title: 'Plano trimestral',
  createdAt: 1,
  updatedAt: 1,
  pinned: false,
  providerId: 'opencode-go',
  modelId: 'glm-5.3-flash',
  messageCount: 0,
  mode: 'agent',
  agentId: 'agent-1',
};

function task(overrides: Partial<AgentTask>): AgentTask {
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
    status: 'review',
    priority: 0,
    maxTurns: 4,
    maxTokens: 20_000,
    maxCost: 0.5,
    deadlineAt: null,
    conversationId: null,
    originConversationId: 'conv-1',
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

const approval: ApprovalRequest = {
  id: 'approval-1',
  conversationId: 'conv-1',
  toolCallId: 'call-1',
  tool: 'computer_click',
  title: 'Clique em (10, 20)',
  detail: { kind: 'other', text: 'Clique em (10, 20)' },
  risk: 'computer',
  options: [{ id: 'allow', label: 'Permitir uma vez' }],
  createdAt: 1,
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.listAgentTasks.mockResolvedValue([task({})]);
  mocks.listActiveTurns.mockResolvedValue([]);
  mocks.resumeAgentTask.mockResolvedValue(task({}));
  useAgentStore.setState({
    agentsById: { 'agent-1': agent() },
    orderedIds: ['agent-1'],
  });
  useChatStore.setState({
    conversations: [conversation],
    activeId: null,
    streamsByConversation: {},
    streaming: null,
  });
  useCodeStore.setState({ byConversation: {} });
  useUiStore.setState({ layoutMode: 'agent', activeAgentId: null, activeChannelId: null });
  useMessageQueueStore.setState({ byConversation: {}, pausedByConversation: {} });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('AgentWorkView', () => {
  it('keeps work in a loading state until the initial activity requests finish', async () => {
    let resolveTasks: (value: AgentTask[]) => void = () => undefined;
    let resolveTurns: (value: never[]) => void = () => undefined;
    const tasksRequest = new Promise<AgentTask[]>((resolve) => {
      resolveTasks = resolve;
    });
    const turnsRequest = new Promise<never[]>((resolve) => {
      resolveTurns = resolve;
    });
    mocks.listAgentTasks.mockReturnValue(tasksRequest);
    mocks.listActiveTurns.mockReturnValue(turnsRequest);
    render(<AgentWorkView />);

    expect(screen.getByRole('status').textContent).toContain('Carregando atividade…');
    expect(screen.queryByText('Nada por aqui agora.')).toBeNull();

    resolveTasks([]);
    resolveTurns([]);
    await screen.findAllByText('Nada por aqui agora.');
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('mostra aprovações e tarefas que precisam de decisão', async () => {
    useCodeStore.setState({
      byConversation: {
        'conv-1': { ...emptyCodeSession('conv-1'), approvals: [approval] },
      },
    });
    render(<AgentWorkView />);

    expect(await screen.findByText(/Aprovação: Clique em/)).toBeTruthy();
    expect(screen.getByText(/Tarefa: Revisar o relatório/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Retomar' }));
    await waitFor(() => expect(mocks.resumeAgentTask).toHaveBeenCalledWith('task-1'));
  });

  it('mostra mensagens enfileiradas e abre a thread', async () => {
    useMessageQueueStore.setState({
      byConversation: {
        'conv-1': [
          {
            id: 'queue-1',
            conversationId: 'conv-1',
            agentId: 'agent-1',
            content: 'Continuar',
            attachments: [],
            providerId: 'opencode-go',
            modelId: 'glm-5.3-flash',
            reasoning: null,
            createdAt: 1,
          },
        ],
      },
    });
    render(<AgentWorkView />);

    expect(await screen.findByText(/1 na fila em Irineu/)).toBeTruthy();
    fireEvent.click(screen.getAllByRole('button', { name: 'Abrir' })[0]);
    await waitFor(() => expect(useChatStore.getState().activeId).toBe('conv-1'));
  });

  it('filtra o trabalho concluído', async () => {
    mocks.listAgentTasks.mockResolvedValue([
      task({ id: 'done-1', title: 'Entrega fechada', status: 'done' }),
    ]);
    render(<AgentWorkView />);

    await screen.findByText(/Tarefa: Entrega fechada/);
    fireEvent.click(screen.getByRole('button', { name: 'Concluído' }));
    expect(screen.getByText(/Tarefa: Entrega fechada/)).toBeTruthy();
    expect(screen.queryByText(/Tarefa: Revisar o relatório/)).toBeNull();
  });
});
