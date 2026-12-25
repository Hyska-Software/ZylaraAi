// @vitest-environment jsdom
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

const mocks = vi.hoisted(() => ({
  listActiveComputerSessions: vi.fn(),
  stopComputerSession: vi.fn(),
  getAgentTask: vi.fn(),
  getConversation: vi.fn(),
  createConversation: vi.fn(),
  listAgents: vi.fn(),
  listArtifacts: vi.fn(),
  getCacheStats: vi.fn(),
}));

vi.mock('@/lib/api', () => ({ api: mocks }));
vi.mock('sonner', () => ({
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), info: vi.fn() }),
}));
vi.mock('./AgentConversationWorkspace', () => ({
  AgentConversationWorkspace: () => null,
}));

import { AgentTabsHeader } from './AgentTabsHeader';
import { useAgentStore, useAppStore, useChatStore, useUiStore } from '@/lib/store';
import type { StreamingState } from '@/lib/store';
import type { Agent, Conversation } from '@/lib/types';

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
    computerUse: true,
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
  threadCount: 3,
  lastActiveAt: 1,
};

function conversation(overrides: Partial<Conversation>): Conversation {
  return {
    id: 'main-1',
    title: 'Conversa principal',
    createdAt: 1,
    updatedAt: 3,
    pinned: true,
    providerId: 'opencode-go',
    modelId: 'deepseek-v4.1-flash',
    messageCount: 1,
    mode: 'agent',
    agentId: agent.id,
    isMain: true,
    ...overrides,
  };
}

const main = conversation({});
const second = conversation({
  id: 'conv-2',
  title: 'Planejamento Q4',
  updatedAt: 2,
  pinned: false,
  isMain: false,
});
const third = conversation({
  id: 'conv-3',
  title: 'Revisão de código',
  updatedAt: 1,
  pinned: false,
  isMain: false,
});

function stream(conversationId = main.id): StreamingState {
  return {
    turnId: 'turn-1',
    conversationId,
    assistantId: 'assistant-1',
    userMessageId: null,
    phase: 'tool',
    step: 1,
    startedAt: 1,
    turnKind: 'user',
  };
}

function Harness({ initialTabs = [] as string[] }: { initialTabs?: string[] }) {
  const conversations = useChatStore((state) => state.conversations);
  const activeId = useChatStore((state) => state.activeId);
  const activeConversation =
    conversations.find((entry) => entry.id === activeId) ?? conversations[0];
  const [openByAgent, setOpenByAgent] = useState<Record<string, string[]>>({
    [agent.id]: initialTabs,
  });
  if (!activeConversation) return null;
  return (
    <AgentTabsHeader
      agent={agent}
      conversation={activeConversation}
      openTabIds={openByAgent[agent.id] ?? []}
      onOpenTabIdsChange={(ids) =>
        setOpenByAgent((previous) => ({ ...previous, [agent.id]: ids }))
      }
    />
  );
}

describe('AgentTabsHeader', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.listActiveComputerSessions.mockResolvedValue([]);
    mocks.stopComputerSession.mockResolvedValue(undefined);
    mocks.getAgentTask.mockResolvedValue({ task: { status: 'running' }, events: [] });
    mocks.listArtifacts.mockResolvedValue([]);
    mocks.getCacheStats.mockResolvedValue({ conversationId: main.id });
    mocks.listAgents.mockResolvedValue([agent]);
    mocks.getConversation.mockImplementation(async (id: string) => ({
      conversation: [main, second, third].find((entry) => entry.id === id) ?? main,
      messages: [],
    }));
    mocks.createConversation.mockResolvedValue(
      conversation({
        id: 'created-1',
        title: 'Nova conversa',
        updatedAt: 4,
        pinned: false,
        isMain: false,
      }),
    );
    useAppStore.setState({ providers: [] });
    useAgentStore.setState({
      agentsById: { [agent.id]: agent },
      orderedIds: [agent.id],
      status: 'ready',
      error: null,
      mutationById: {},
      initialized: true,
    });
    useChatStore.setState({
      conversations: [main, second, third],
      activeId: main.id,
      messagesByConversation: {},
      streamsByConversation: {},
      pendingTurnsByConversation: {},
      streaming: null,
    });
    useUiStore.setState({
      agentPanelOpen: false,
      agentRightPanel: 'agent',
      codePanelOpen: false,
      agentEditor: null,
    });
  });
  afterEach(cleanup);

  it('pins the main conversation first with the agent avatar and only the active tab selected', async () => {
    render(<Harness initialTabs={['main-1', 'conv-2']} />);

    const tablist = await screen.findByRole('tablist', { name: 'Conversas do agente' });
    const tabs = within(tablist).getAllByRole('tab');
    expect(tabs.map((tab) => tab.getAttribute('aria-label'))).toEqual([
      'Conversa principal',
      'Planejamento Q4',
    ]);
    const mainTab = within(tablist).getByRole('tab', { name: 'Conversa principal' });
    expect(mainTab.getAttribute('aria-selected')).toBe('true');
    expect(mainTab.querySelector('[data-avatar-kind]')).not.toBeNull();
    expect(within(tablist).queryByRole('tab', { name: 'Revisão de código' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Fechar Conversa principal' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Fechar Planejamento Q4' })).toBeTruthy();
  });

  it('switches tabs, closes the active secondary tab and returns to the main conversation', async () => {
    render(<Harness initialTabs={['main-1', 'conv-2']} />);

    fireEvent.click(await screen.findByRole('tab', { name: 'Planejamento Q4' }));
    await waitFor(() => expect(useChatStore.getState().activeId).toBe(second.id));
    await waitFor(() =>
      expect(
        screen.getByRole('tab', { name: 'Planejamento Q4' }).getAttribute('aria-selected'),
      ).toBe('true'),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Fechar Planejamento Q4' }));
    await waitFor(() => expect(useChatStore.getState().activeId).toBe(main.id));
    await waitFor(() =>
      expect(screen.queryByRole('tab', { name: 'Planejamento Q4' })).toBeNull(),
    );
    expect(screen.getByRole('tab', { name: 'Conversa principal' }).getAttribute('aria-selected')).toBe(
      'true',
    );
  });

  it('creates another conversation tab from the plus button', async () => {
    render(<Harness />);

    fireEvent.click(await screen.findByRole('button', { name: 'Nova conversa' }));

    await waitFor(() =>
      expect(mocks.createConversation).toHaveBeenCalledWith(
        expect.stringContaining('Nova conversa'),
        expect.any(String),
        expect.any(String),
        'agent',
        agent.id,
      ),
    );
    await waitFor(() => expect(useChatStore.getState().activeId).toBe('created-1'));
    const createdTab = await screen.findByRole('tab', { name: 'Nova conversa' });
    expect(createdTab.getAttribute('aria-selected')).toBe('true');
  });

  it('supports roving focus with the arrow keys and closing with Delete', async () => {
    render(<Harness initialTabs={['main-1', 'conv-2']} />);

    const mainTab = await screen.findByRole('tab', { name: 'Conversa principal' });
    const secondTab = screen.getByRole('tab', { name: 'Planejamento Q4' });
    mainTab.focus();
    fireEvent.keyDown(mainTab, { key: 'ArrowRight' });
    expect(document.activeElement).toBe(secondTab);

    fireEvent.keyDown(secondTab, { key: 'Enter' });
    await waitFor(() => expect(useChatStore.getState().activeId).toBe(second.id));

    fireEvent.keyDown(secondTab, { key: 'Delete' });
    await waitFor(() =>
      expect(screen.queryByRole('tab', { name: 'Planejamento Q4' })).toBeNull(),
    );
    expect(useChatStore.getState().activeId).toBe(main.id);
  });

  it('shows the running state on the tab and task status for the active conversation', async () => {
    useChatStore.setState({ streamsByConversation: { [main.id]: stream() } });
    render(<Harness />);

    expect(await screen.findByRole('status', { name: 'Executando' })).toBeTruthy();
    const mainTab = screen.getByRole('tab', { name: 'Conversa principal' });
    expect(mainTab.querySelector('[data-avatar-kind]')?.getAttribute('data-activity')).toBe(
      'running',
    );
  });

  it('shows the task indicator on the active tab', async () => {
    const taskConversation = conversation({ id: 'conv-task', title: 'Tarefa', taskId: 'task-1', isMain: false });
    useChatStore.setState({
      conversations: [main, taskConversation],
      activeId: taskConversation.id,
    });
    render(<Harness initialTabs={['main-1', 'conv-task']} />);

    await waitFor(() => expect(mocks.getAgentTask).toHaveBeenCalledWith('task-1'));
    const taskTab = screen.getByRole('tab', { name: 'Tarefa' });
    expect(await within(taskTab).findByRole('status', { name: 'Executando' })).toBeTruthy();
  });

  it('keeps the thread actions and the single panel toggle in the chrome row', async () => {
    mocks.listActiveComputerSessions.mockResolvedValue([
      {
        id: 'session-1',
        agentId: agent.id,
        conversationId: main.id,
        backend: 'local',
        status: 'active',
        startedAt: 1,
        endedAt: null,
      },
    ]);
    const { container } = render(<Harness />);

    const status = await screen.findByRole('group', { name: 'Computer use ativo' });
    const header = container.querySelector('header');
    expect(header).not.toBeNull();
    expect(status.closest('header')).toBe(header);
    expect(header?.querySelector('.ui-info-card')).toBeNull();
    const chromeRow = header?.querySelector('[data-tauri-drag-region]');
    expect(chromeRow?.className).toContain('h-10');

    const subagents = within(header!).getByRole('button', { name: 'Subagentes' });
    expect(subagents.textContent).toBe('');
    const edit = within(header!).getByRole('button', { name: /editar agente/i });
    expect(edit.textContent).toBe('');

    const panelToggle = within(header!).getByRole('button', { name: 'Abrir painel do agente' });
    expect(screen.getAllByRole('button', { name: 'Abrir painel do agente' })).toHaveLength(1);
    expect(panelToggle.closest('[data-tauri-drag-region]')).toBe(chromeRow);
    fireEvent.click(panelToggle);
    expect(useUiStore.getState().agentPanelOpen).toBe(true);
  });
});
