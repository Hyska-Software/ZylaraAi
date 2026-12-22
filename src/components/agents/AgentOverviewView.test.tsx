// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

const mocks = vi.hoisted(() => ({
  getUsageStats: vi.fn(),
  listAllAgentRoutines: vi.fn(),
  listAgentUsage: vi.fn(),
  listAgentTasks: vi.fn(),
  listActiveTurns: vi.fn(),
}));

vi.mock('@/lib/api', () => ({ api: mocks }));

import { useAgentStore, useChatStore, useUiStore } from '@/lib/store';
import type { Agent, AgentRoutine, AgentTask, AgentUsage, UsageStats } from '@/lib/types';
import { AgentOverviewView } from './AgentOverviewView';

function at(hour: number, minute: number, date = new Date()): number {
  return new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate(),
    hour,
    minute,
  ).getTime();
}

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

function stats(): UsageStats {
  return {
    totals: {
      turns: 3,
      inputTokens: 10_000,
      outputTokens: 2_000,
      reasoningTokens: 345,
      totalTokens: 12_345,
      cost: 0.5,
      lastUsedAt: Date.now(),
    },
    byModel: [],
    byDay: [],
  };
}

function routine(overrides: Partial<AgentRoutine> = {}): AgentRoutine {
  return {
    id: 'routine-1',
    agentId: 'agent-1',
    title: 'Rotina da manhã',
    prompt: '',
    scheduleKind: 'daily',
    intervalMinutes: 60,
    hour: 9,
    minute: 0,
    daysOfWeek: 127,
    enabled: true,
    conversationId: null,
    nextRunAt: at(9, 0),
    lastRunAt: null,
    lastStatus: null,
    lastError: null,
    triggerKind: 'schedule',
    eventKind: '',
    eventFilterJson: '',
    leaseUntil: null,
    createdAt: 1,
    updatedAt: 1,
    ...overrides,
  };
}

function task(overrides: Partial<AgentTask>): AgentTask {
  return {
    id: 'task-1',
    channelId: null,
    parentTaskId: null,
    ownerAgentId: 'agent-1',
    createdByAgentId: null,
    createdByUser: true,
    title: 'Tarefa pendente',
    brief: '',
    acceptance: '',
    status: 'queued',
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

function usage(agentId: string, lastUsedAt: number | null): AgentUsage {
  return {
    agentId,
    turns: 4,
    inputTokens: 1_000,
    outputTokens: 500,
    reasoningTokens: 0,
    totalTokens: 1_500,
    cost: 0.1,
    lastUsedAt,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getUsageStats.mockResolvedValue(stats());
  mocks.listAllAgentRoutines.mockResolvedValue([]);
  mocks.listAgentUsage.mockResolvedValue([]);
  mocks.listAgentTasks.mockResolvedValue([]);
  mocks.listActiveTurns.mockResolvedValue([]);
  useAgentStore.setState({
    agentsById: { 'agent-1': agent() },
    orderedIds: ['agent-1'],
    status: 'ready',
    error: null,
    mutationById: {},
    initialized: true,
  });
  useChatStore.setState({ conversations: [], activeId: null, streaming: null });
  useUiStore.setState({
    layoutMode: 'agent',
    activeAgentId: null,
    activeChannelId: null,
    agentView: 'overview',
    agentRoutinesAgentId: null,
    pluginPages: { chat: null, code: null, agent: null },
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('AgentOverviewView', () => {
  it('mostra relógio, uso do dia e contadores em cartões', async () => {
    render(<AgentOverviewView />);

    expect(await screen.findByRole('heading', { name: 'Visão Geral' })).toBeTruthy();
    expect(screen.getByRole('timer')).toBeTruthy();
    expect(screen.getByText('Tokens hoje')).toBeTruthy();
    expect(screen.getByText('12,3 mil')).toBeTruthy();
    expect(screen.getByText('Gasto hoje')).toBeTruthy();
    expect(screen.getByText('US$ 0,50')).toBeTruthy();
    const today = new Date();
    const start = new Date(
      today.getFullYear(),
      today.getMonth(),
      today.getDate(),
    ).getTime();
    expect(mocks.getUsageStats).toHaveBeenCalledWith(start);
  });

  it('usa canvas plano e cartões Clesson sem frames legados', async () => {
    const { container } = render(<AgentOverviewView />);

    expect(await screen.findByText('Tokens hoje')).toBeTruthy();
    const root = container.firstElementChild as HTMLElement;
    expect(root.className).toContain('bg-background');
    expect(container.querySelector('.agent-ambient')).toBeNull();
    expect(container.querySelector('.agent-blob')).toBeNull();
    expect(container.querySelector('.agent-grid')).toBeNull();
    expect(container.querySelector('.agent-frame')).toBeNull();
    expect(container.querySelector('.agent-lift')).toBeNull();

    const header = screen
      .getByRole('heading', { level: 1, name: 'Visão Geral' })
      .closest('header');
    expect(header?.className).toContain('ui-card');
    expect(header?.className).toContain('rounded-2xl');
    expect(header?.className).toContain('bg-surface');

    expect(screen.getByRole('timer').closest('.ui-card')).not.toBeNull();

    const stat = screen.getByText('Tokens hoje').closest('article');
    expect(stat?.className).toContain('ui-card');
    expect(stat?.className).toContain('rounded-2xl');
    expect(stat?.className).toContain('bg-surface');
    expect(stat?.className).toContain('agent-reveal');
    expect(stat?.className).not.toContain('agent-frame');

    const agendaSection = screen
      .getByRole('heading', { name: 'Agendado para hoje' })
      .closest('section');
    expect(agendaSection?.className).toContain('ui-card');
    expect(agendaSection?.className).toContain('rounded-2xl');
    expect(agendaSection?.className).toContain('bg-surface');
    expect(agendaSection?.className).not.toContain('agent-frame');
  });

  it('lista rotinas e prazos de hoje em ordem cronológica e abre cada origem', async () => {
    mocks.listAllAgentRoutines.mockResolvedValue([
      routine(),
      routine({ id: 'routine-2', title: 'Rotina pausada', hour: 10, minute: 0, enabled: false }),
    ]);
    mocks.listAgentTasks.mockResolvedValue([
      task({ id: 'task-due', title: 'Entregar relatório', status: 'review', deadlineAt: at(11, 0) }),
      task({ id: 'task-done', title: 'Já entregue', status: 'done', deadlineAt: at(12, 0) }),
      task({
        id: 'task-tomorrow',
        title: 'Amanhã',
        deadlineAt: at(8, 0, new Date(Date.now() + 86_400_000)),
      }),
    ]);

    render(<AgentOverviewView />);

    const section = (await screen.findByRole('heading', { name: 'Agendado para hoje' })).closest(
      'section',
    ) as HTMLElement;
    const rows = within(section).getAllByRole('button');
    expect(rows.map((row) => row.getAttribute('aria-label'))).toEqual([
      'Abrir rotina Rotina da manhã',
      'Abrir rotina Rotina pausada',
      'Abrir tarefa Entregar relatório',
    ]);
    expect(within(section).getByText('Pausada')).toBeTruthy();
    expect(within(section).queryByText('Já entregue')).toBeNull();
    expect(rows[0].className).toContain('agent-reveal');
    expect(rows[0].className).not.toContain('agent-frame');
    expect(rows[0].className).not.toContain('agent-lift');

    fireEvent.click(rows[0]);
    expect(useUiStore.getState().agentView).toBe('routines');
    expect(useUiStore.getState().agentRoutinesAgentId).toBe('agent-1');
    fireEvent.click(rows[2]);
    expect(useUiStore.getState().agentView).toBe('work');
  });

  it('mostra os agentes executados mais recentes e abre o agente', async () => {
    mocks.listAgentUsage.mockResolvedValue([
      usage('agent-2', Date.now() - 3_600_000),
      usage('agent-1', Date.now() - 60_000),
      { ...usage('agent-3', null), agentId: 'agent-3' },
    ]);

    render(<AgentOverviewView />);

    const recentButtons = await screen.findAllByRole('button', { name: /Abrir agente/ });
    expect(recentButtons.map((row) => row.getAttribute('aria-label'))).toEqual([
      'Abrir agente Irineu',
      'Abrir agente agent-2',
    ]);
    expect(recentButtons[0].className).toContain('agent-reveal');
    expect(recentButtons[0].className).not.toContain('agent-frame');
    expect(recentButtons[0].className).not.toContain('agent-lift');
    fireEvent.click(recentButtons[0]);
    expect(useUiStore.getState().activeAgentId).toBe('agent-1');
    expect(useUiStore.getState().agentView).toBe('team');
  });

  it('mostra estados vazios em poços tonais dentro das seções', async () => {
    render(<AgentOverviewView />);

    const emptyAgenda = (await screen.findByText('Nada agendado para hoje.')).closest(
      'div.rounded-xl',
    );
    expect(emptyAgenda?.className).toContain('bg-surface/60');
    expect(emptyAgenda?.className).not.toContain('agent-frame');

    const emptyRecent = screen
      .getByText('Nenhum agente foi executado ainda.')
      .closest('div.rounded-xl');
    expect(emptyRecent?.className).toContain('bg-surface/60');
    expect(emptyRecent?.className).not.toContain('agent-frame');
  });

  it('mostra loading Clesson com status e skeleton de métricas', () => {
    mocks.getUsageStats.mockReturnValue(new Promise(() => {}));
    mocks.listAllAgentRoutines.mockReturnValue(new Promise(() => {}));
    mocks.listAgentUsage.mockReturnValue(new Promise(() => {}));

    const { container } = render(<AgentOverviewView />);
    const status = container.querySelector<HTMLElement>('div[role="status"]');
    expect(status).not.toBeNull();
    expect(status?.querySelector('.ui-info-card')).not.toBeNull();
    expect(within(status as HTMLElement).getByText('Carregando visão geral…')).toBeTruthy();
    expect(status?.querySelectorAll('.agent-skeleton').length).toBeGreaterThan(0);
    expect(container.querySelector('.agent-frame')).toBeNull();
    expect(container.querySelector('.agent-ambient')).toBeNull();
  });

  it('resume atividade em tempo real e abre a visão Trabalho', async () => {
    mocks.listActiveTurns.mockResolvedValue([
      { turnId: 'turn-1', conversationId: 'conv-1', startedAt: Date.now() },
    ]);
    mocks.listAgentTasks.mockResolvedValue([task({ status: 'review' })]);

    render(<AgentOverviewView />);

    expect(await screen.findByText(/1 em execução/)).toBeTruthy();
    expect(screen.getByText(/1 precisam de você/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Abrir Trabalho' }));
    expect(useUiStore.getState().agentView).toBe('work');
  });

  it('recarrega os dados quando solicitado', async () => {
    render(<AgentOverviewView />);
    await screen.findByRole('heading', { name: 'Visão Geral' });
    await waitFor(() => expect(mocks.getUsageStats).toHaveBeenCalledTimes(1));

    fireEvent.click(screen.getByRole('button', { name: 'Atualizar visão geral' }));
    await waitFor(() => expect(mocks.getUsageStats).toHaveBeenCalledTimes(2));
  });

  it('mostra erro de carregamento com nova tentativa', async () => {
    mocks.getUsageStats.mockRejectedValue(new Error('boom'));

    render(<AgentOverviewView />);

    const alert = await screen.findByRole('alert');
    expect(alert.className).toContain('ui-info-card');
    expect(alert.className).not.toContain('agent-frame');
    expect(alert.querySelector('.agent-frame')).toBeNull();
    expect(screen.getByText(/Não foi possível carregar a visão geral/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Tentar novamente' })).toBeTruthy();
  });
});
