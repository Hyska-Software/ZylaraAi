// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';

const mocks = vi.hoisted(() => ({
  getAgentUsage: vi.fn(),
  getSkills: vi.fn(),
  listWorkspaces: vi.fn(),
  getUsageStats: vi.fn(),
  listAllAgentRoutines: vi.fn(),
  listAgentUsage: vi.fn(),
  listAgentTasks: vi.fn(),
  listActiveTurns: vi.fn(),
  listActiveComputerSessions: vi.fn(),
  stopComputerSession: vi.fn(),
}));

vi.mock('@/lib/api', () => ({ api: mocks }));
vi.mock('@/components/chat/ChatView', () => ({
  ChatView: () => <div data-testid="chat-view" />,
}));

import { useAgentStore, useAppStore, useChatStore, useUiStore } from '@/lib/store';
import type { Agent, Conversation, UsageStats } from '@/lib/types';
import { AgentWorkspace } from './AgentWorkspace';

const agent: Agent = {
  id: 'agent-1',
  name: 'Irineu',
  role: 'Engenheiro',
  description: '',
  avatar: { kind: 'emoji', value: '🛠️', shape: 'rounded' },
  department: 'Engenharia',
  pinned: false,
  sortOrder: 1,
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
    delegation: false,
    computerUse: false,
    screenCapture: false,
    browserUse: false,
    dockerExecution: false,
    skills: null,
    tools: null,
    mcpServers: null,
  },
  memoryEnabled: false,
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

const emptyStats: UsageStats = {
  totals: {
    turns: 0,
    inputTokens: 0,
    outputTokens: 0,
    reasoningTokens: 0,
    totalTokens: 0,
    cost: 0,
    lastUsedAt: null,
  },
  byModel: [],
  byDay: [],
};

beforeEach(() => {
  vi.clearAllMocks();
  useAppStore.setState({
    settings: { ...useAppStore.getState().settings, legacyLayoutEnabled: false },
  });
  mocks.getAgentUsage.mockResolvedValue(null);
  mocks.getSkills.mockResolvedValue([]);
  mocks.listWorkspaces.mockResolvedValue([]);
  mocks.getUsageStats.mockResolvedValue(emptyStats);
  mocks.listAllAgentRoutines.mockResolvedValue([]);
  mocks.listAgentUsage.mockResolvedValue([]);
  mocks.listAgentTasks.mockResolvedValue([]);
  mocks.listActiveTurns.mockResolvedValue([]);
  mocks.listActiveComputerSessions.mockResolvedValue([]);
  mocks.stopComputerSession.mockResolvedValue(undefined);
  useAgentStore.setState({
    agentsById: { [agent.id]: agent },
    orderedIds: [agent.id],
    status: 'ready',
    error: null,
    mutationById: {},
    initialized: true,
  });
  useChatStore.setState({
    conversations: [],
    activeId: null,
    messagesByConversation: {},
    streaming: null,
  });
  useUiStore.setState({
    layoutMode: 'agent',
    activeAgentId: agent.id,
    activeChannelId: null,
    agentView: 'team',
    agentEditor: null,
    agentPanelOpen: false,
    agentRightPanel: 'agent',
  });
});

afterEach(() => cleanup());

function expectFullWidthPageContent(): void {
  const pageContents = Array.from(
    document.querySelectorAll<HTMLElement>('[data-page-content]'),
  );
  expect(pageContents.length).toBeGreaterThan(0);
  for (const pageContent of pageContents) {
    expect(pageContent.className).toContain('w-full');
    expect(pageContent.className).toContain('min-w-0');
    expect(pageContent.className).not.toContain('max-w-');
  }
}

describe('AgentWorkspace — right panel', () => {
  it('offers a single panel control in the layout chrome row', async () => {
    render(<AgentWorkspace />);

    expect(await screen.findByTestId('chat-view')).toBeTruthy();
    const controls = screen.getAllByRole('button', { name: 'Abrir painel do agente' });
    expect(controls).toHaveLength(1);
    expect(controls[0].closest('[data-tauri-drag-region]')).not.toBeNull();
  });

  it('opens the panel from the chrome row and keeps it closed once collapsed', async () => {
    render(<AgentWorkspace />);

    fireEvent.click(await screen.findByRole('button', { name: 'Abrir painel do agente' }));
    expect(useUiStore.getState().agentPanelOpen).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'Recolher painel do agente' }));
    expect(useUiStore.getState().agentPanelOpen).toBe(false);
  });

  it('keeps the panel control on an archived agent home', async () => {
    useAgentStore.setState({
      agentsById: { [agent.id]: { ...agent, archivedAt: 2 } },
      orderedIds: [agent.id],
    });
    render(<AgentWorkspace />);

    expect(await screen.findByRole('button', { name: /Restaurar agente/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Abrir painel do agente' })).toBeTruthy();
  });
});

describe('AgentWorkspace — thread chrome row', () => {
  it('uses one Code-style chrome row for the thread with conversation title and agent identity', async () => {
    const conversation: Conversation = {
      id: 'conv-1',
      title: 'Planejamento Q4',
      createdAt: 1,
      updatedAt: 2,
      pinned: false,
      providerId: 'opencode-go',
      modelId: 'deepseek-v4.1-flash',
      messageCount: 1,
      mode: 'agent',
      agentId: agent.id,
      workspaceId: null,
    };
    useChatStore.setState({ conversations: [conversation], activeId: conversation.id });
    render(<AgentWorkspace />);

    const title = await screen.findByRole('heading', { name: 'Planejamento Q4' });
    const header = title.closest('header');
    expect(header).not.toBeNull();
    expect(header?.querySelector('.ui-info-card')).toBeNull();
    expect(header?.querySelector('.ui-card')).toBeNull();
    const chromeRow = header?.querySelector('[data-tauri-drag-region]');
    expect(chromeRow).not.toBeNull();
    expect(chromeRow?.className).toContain('h-10');
    expect(chromeRow?.textContent).toContain('Irineu');
    expect(chromeRow?.textContent).toContain('Engenheiro · deepseek-v4.1-flash');
    expect(within(header as HTMLElement).getByRole('button', { name: 'Voltar para o agente' })).toBeTruthy();

    const panelButtons = screen.getAllByRole('button', { name: 'Abrir painel do agente' });
    expect(panelButtons).toHaveLength(1);
    expect(panelButtons[0].closest('[data-tauri-drag-region]')).toBe(chromeRow);
    expect(screen.getByTestId('chat-view')).toBeTruthy();
  });
});

describe('AgentWorkspace — agent editor page', () => {
  it('replaces the current surface and returns to it from edit mode', async () => {
    useUiStore.setState({ agentEditor: { mode: 'edit', agentId: agent.id } });
    render(<AgentWorkspace />);

    expect(await screen.findByRole('heading', { name: 'Irineu' })).toBeTruthy();
    expect(screen.queryByTestId('chat-view')).toBeNull();
    expect(screen.getByRole('button', { name: 'Abrir painel do agente' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Voltar' }));
    expect(useUiStore.getState().agentEditor).toBeNull();
    expect(await screen.findByTestId('chat-view')).toBeTruthy();
  });

  it('opens creation as a page and returns to the team view', async () => {
    useUiStore.setState({
      activeAgentId: null,
      agentEditor: { mode: 'create' },
      agentView: 'team',
    });
    render(<AgentWorkspace />);

    expect(await screen.findByRole('heading', { name: 'Criar agente' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Equipe' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Voltar' }));
    expect(await screen.findByRole('heading', { name: 'Equipe' })).toBeTruthy();
  });
});

describe('AgentWorkspace — overview page', () => {
  it('renders the overview surface when no agent is selected', async () => {
    useUiStore.setState({ activeAgentId: null, activeChannelId: null, agentView: 'overview' });
    render(<AgentWorkspace />);

    expect(await screen.findByRole('heading', { name: 'Visão Geral' })).toBeTruthy();
    expect(screen.getByRole('timer')).toBeTruthy();
    expectFullWidthPageContent();
  });
});

describe('AgentWorkspace — stats page', () => {
  it('renders the stats surface when no agent is selected', async () => {
    useUiStore.setState({ activeAgentId: null, activeChannelId: null, agentView: 'stats' });
    render(<AgentWorkspace />);

    expect(await screen.findByRole('heading', { name: 'Estatísticas' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Voltar à Equipe' })).toBeTruthy();
    expectFullWidthPageContent();
  });
});

describe('AgentWorkspace — routines page', () => {
  it('renders the central routines surface when no agent is selected', async () => {
    useUiStore.setState({
      activeAgentId: null,
      activeChannelId: null,
      agentView: 'routines',
      agentRoutinesAgentId: null,
    });
    render(<AgentWorkspace />);

    expect(await screen.findByRole('heading', { name: 'Rotinas' })).toBeTruthy();
    expect(await screen.findByText('Nenhuma rotina para este filtro.')).toBeTruthy();
    expect(mocks.listAllAgentRoutines).toHaveBeenCalled();
    expectFullWidthPageContent();
  });
});

describe('AgentWorkspace — other host pages', () => {
  it.each([
    ['team', 'Equipe'],
    ['work', 'Trabalho'],
  ] as const)('renders the full-width %s page', async (agentView, heading) => {
    useUiStore.setState({ activeAgentId: null, activeChannelId: null, agentView });
    render(<AgentWorkspace />);

    expect(await screen.findByRole('heading', { name: heading })).toBeTruthy();
    expectFullWidthPageContent();
  });
});
