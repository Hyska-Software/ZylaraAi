// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

const mocks = vi.hoisted(() => ({
  listAgents: vi.fn(),
  listAgentChannels: vi.fn(),
  listAgentChannelInboxCounts: vi.fn(),
  listWorkspaces: vi.fn(),
  listConversations: vi.fn(),
  getConversation: vi.fn(),
  listArtifacts: vi.fn(),
  getCacheStats: vi.fn(),
  renameConversation: vi.fn(),
  deleteConversation: vi.fn(),
  clearMainConversation: vi.fn(),
  setConversationPinned: vi.fn(),
  exportConversation: vi.fn(),
  listAgentThreads: vi.fn(),
  reorderAgents: vi.fn(),
  reorderConversations: vi.fn(),
  reorderAgentChannels: vi.fn(),
  setAgentChannelPinned: vi.fn(),
  deleteAgentChannel: vi.fn(),
}));

vi.mock('@/lib/api', () => ({ api: mocks }));
vi.mock('sonner', () => ({
  toast: Object.assign(vi.fn(), {
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
  }),
}));

import {
  emptyCodeSession,
  useAgentStore,
  useAppStore,
  useChatStore,
  useCodeStore,
  useUiStore,
} from '@/lib/store';
import type { StreamingState } from '@/lib/store';
import { DEFAULT_AGENT_AVATAR } from '@/lib/agentAvatar';
import type { Agent, AgentChannel, Conversation } from '@/lib/types';
import { AgentSidebar } from './AgentSidebar';

function agent(overrides: Partial<Agent> = {}): Agent {
  return {
    id: 'agent-1',
    name: 'Irineu',
    role: 'Engenheiro',
    description: 'Backend.',
    avatar: { kind: 'emoji', value: '🛠️', shape: 'rounded' },
    department: 'Engenharia',
    pinned: false,
    sortOrder: 1,
    providerId: 'opencode-go',
    modelId: 'glm-5.3-flash',
    reasoning: null,
    instructions: 'Seja direto.',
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
    memoryEnabled: true,
    workspaceId: null,
    permissionMode: 'edit',
    archivedAt: null,
    createdAt: 1,
    updatedAt: 1,
    threadCount: 1,
    lastActiveAt: 2,
    ...overrides,
  };
}

function thread(overrides: Partial<Conversation> = {}): Conversation {
  return {
    id: 'thread-1',
    title: 'Planejamento',
    createdAt: 1,
    updatedAt: 2,
    pinned: false,
    providerId: 'opencode-go',
    modelId: 'glm-5.3-flash',
    messageCount: 2,
    preview: 'oi',
    mode: 'agent',
    agentId: 'agent-1',
    ...overrides,
  };
}

function channel(overrides: Partial<AgentChannel> = {}): AgentChannel {
  return {
    id: 'channel-1',
    name: 'Lançamento',
    pinned: false,
    memberIds: ['agent-1'],
    createdAt: 1,
    updatedAt: 2,
    lastMessageAt: 2,
    ...overrides,
  };
}

function stream(overrides: Partial<StreamingState> = {}): StreamingState {
  return {
    turnId: 'turn-1',
    conversationId: 'thread-1',
    assistantId: 'assistant-1',
    userMessageId: null,
    phase: 'tool',
    step: 1,
    startedAt: 1,
    turnKind: 'user',
    ...overrides,
  };
}

function openMenu(trigger: HTMLElement): void {
  fireEvent.pointerDown(trigger, { button: 0, pointerType: 'mouse' });
}

/** Conversation lists are collapsed by default; tests opt in explicitly. */
async function expandAgentThreads(name = 'Irineu'): Promise<void> {
  fireEvent.click(await screen.findByRole('button', { name: `Expandir conversas de ${name}` }));
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.listAgentChannels.mockResolvedValue([]);
  mocks.listAgentChannelInboxCounts.mockResolvedValue([]);
  mocks.listWorkspaces.mockResolvedValue([]);
  mocks.listConversations.mockResolvedValue([thread()]);
  mocks.renameConversation.mockResolvedValue(undefined);
  mocks.deleteConversation.mockResolvedValue(undefined);
  mocks.clearMainConversation.mockResolvedValue(undefined);
  mocks.setConversationPinned.mockResolvedValue(undefined);
  mocks.setAgentChannelPinned.mockImplementation(async (channelId: string, pinned: boolean) =>
    channel({ id: channelId, pinned }),
  );
  mocks.deleteAgentChannel.mockResolvedValue(undefined);
  mocks.exportConversation.mockResolvedValue('C:/tmp/thread.md');
  mocks.listAgents.mockResolvedValue([agent()]);
  useAgentStore.setState({
    agentsById: { 'agent-1': agent() },
    orderedIds: ['agent-1'],
    status: 'ready',
    error: null,
    mutationById: {},
    initialized: true,
  });
  useChatStore.setState({
    conversations: [thread()],
    activeId: null,
    messagesByConversation: {},
    streamsByConversation: {},
    streaming: null,
  });
  useCodeStore.setState({ byConversation: {} });
  useAppStore.setState({
    settings: {
      ...useAppStore.getState().settings,
      legacyLayoutEnabled: true,
      enabledExperimentalFeatures: { agentChannels: true },
    },
  });
  useUiStore.setState({
    layoutMode: 'agent',
    activeAgentId: 'agent-1',
    activeChannelId: null,
    agentView: 'team',
    agentRoutinesAgentId: null,
    agentEditor: null,
    agentTaskBoardOpen: false,
    agentDepartmentOrder: [],
  });
});

afterEach(() => {
  cleanup();
});

describe('AgentSidebar — gutter e rail do design system', () => {
  it('uses the shared 12px body gutter and rounded-2xl rows', async () => {
    mocks.listAgentChannels.mockResolvedValue([channel()]);
    render(<AgentSidebar />);

    const aside = screen.getByRole('complementary', { name: 'Agentes' });
    expect(aside.className).toContain('ui-sidebar');

    await expandAgentThreads();
    const label = await screen.findByText('Planejamento');
    const threadRow = label.closest('button');
    expect(threadRow?.className).not.toContain('ui-sidebar-row');
    expect(threadRow?.className).toContain('rounded-2xl');
    expect(threadRow?.className).toContain('px-2.5');
    expect(threadRow?.className).not.toContain('pr-9');
    const threadShell = threadRow?.parentElement as HTMLElement;
    expect(threadShell.className).toContain('ui-menu-item');
    expect(threadShell.className).toContain('ui-agent-row-card');

    const channelRow = await screen.findByRole('button', { name: 'Lançamento' });
    expect(channelRow.className).toContain('ui-sidebar-row');
    expect(channelRow.className).toContain('rounded-2xl');
    expect(channelRow.className).toContain('pr-9');

    // The gutter belongs to SidebarBody (px-3), so the scroller has no lateral
    // padding and the thread cards keep the shared sidebar gutter.
    const scroller = threadRow?.closest('.overflow-y-auto');
    expect(scroller).not.toBeNull();
    expect(scroller?.className).not.toContain('px-3');
    expect(scroller?.className).not.toMatch(/\bpr-2\b/);
    const body = scroller?.parentElement;
    expect(body?.className).toContain('px-3');
    expect(body?.parentElement?.className).toContain('ui-sidebar');
  });
});

describe('AgentSidebar — scrollbar', () => {
  it('hides the sidebar scrollbar without disabling scrolling', async () => {
    render(<AgentSidebar />);

    await expandAgentThreads();
    const label = await screen.findByText('Planejamento');
    const scroller = label.closest('button')?.closest('.overflow-y-auto');
    expect(scroller).not.toBeNull();
    expect(scroller?.classList.contains('scrollbar-none')).toBe(true);
    expect(scroller?.classList.contains('overflow-y-auto')).toBe(true);
  });
});

describe('AgentSidebar — department group reordering', () => {
  function threeDepartments() {
    const data = agent({ id: 'agent-data', name: 'Analyst', department: 'Data', sortOrder: 1 });
    const engineering = agent({
      id: 'agent-eng',
      name: 'Engineer',
      department: 'Engenharia',
      sortOrder: 2,
    });
    const quality = agent({
      id: 'agent-quality',
      name: 'Reviewer',
      department: 'Quality',
      sortOrder: 3,
    });
    useAgentStore.setState({
      agentsById: {
        [data.id]: data,
        [engineering.id]: engineering,
        [quality.id]: quality,
      },
      orderedIds: [data.id, engineering.id, quality.id],
      status: 'ready',
      error: null,
      mutationById: {},
      initialized: true,
    });
    useChatStore.setState({ conversations: [], activeId: null });
  }

  function rect(top: number, height = 28): DOMRect {
    return {
      top,
      bottom: top + height,
      left: 0,
      right: 240,
      width: 240,
      height,
      x: 0,
      y: top,
      toJSON: () => ({}),
    } as DOMRect;
  }

  const groupHeaders = () =>
    screen.getAllByRole('button', { name: /^(Data|Engenharia|Quality)/ });

  it('reorders department groups by keyboard and persists the order', async () => {
    threeDepartments();
    render(<AgentSidebar />);

    const headers = await waitFor(() => {
      const found = groupHeaders();
      expect(found).toHaveLength(3);
      return found;
    });
    expect(headers.map((header) => header.textContent?.trim())).toEqual([
      'Data1',
      'Engenharia1',
      'Quality1',
    ]);

    fireEvent.keyDown(headers[0], { key: 'ArrowDown', altKey: true });

    await waitFor(() =>
      expect(useUiStore.getState().agentDepartmentOrder).toEqual([
        'Engenharia',
        'Data',
        'Quality',
      ]),
    );
    expect(groupHeaders().map((header) => header.textContent?.trim())).toEqual([
      'Engenharia1',
      'Data1',
      'Quality1',
    ]);
  });

  it('reorders department groups with a pointer drag', async () => {
    threeDepartments();
    render(<AgentSidebar />);

    const headers = await waitFor(() => {
      const found = groupHeaders();
      expect(found).toHaveLength(3);
      return found;
    });
    const container = headers[0].closest('section')?.parentElement?.parentElement;
    expect(container).not.toBeNull();
    (container as HTMLElement).getBoundingClientRect = () => ({
      ...rect(0, 180),
      left: 0,
      right: 240,
    } as DOMRect);
    headers.forEach((header, index) => {
      header.getBoundingClientRect = () => rect(index * 60);
    });

    fireEvent.pointerDown(headers[0], { button: 0, clientX: 20, clientY: 14 });
    fireEvent.pointerMove(window, { clientX: 20, clientY: 100 });
    fireEvent.pointerUp(window, { clientX: 20, clientY: 100 });

    await waitFor(() =>
      expect(useUiStore.getState().agentDepartmentOrder).toEqual([
        'Engenharia',
        'Data',
        'Quality',
      ]),
    );
  });

  it('renders groups in the persisted order and appends new groups alphabetically', async () => {
    threeDepartments();
    useUiStore.setState({ agentDepartmentOrder: ['Quality', 'Engenharia'] });
    render(<AgentSidebar />);

    const headers = await waitFor(() => {
      const found = groupHeaders();
      expect(found).toHaveLength(3);
      return found;
    });
    // Stored groups follow the persisted order; Data is not in the stored list
    // and stays in its natural alphabetical slot before the first stored group.
    expect(headers.map((header) => header.textContent?.trim())).toEqual([
      'Data1',
      'Quality1',
      'Engenharia1',
    ]);
  });

  it('opens integrated search from the classic sidebar launcher', async () => {
    render(<AgentSidebar />);

    fireEvent.click(await screen.findByRole('button', { name: 'Buscar agentes ou conversas' }));

    expect(useUiStore.getState().commandPaletteOpen).toBe(true);
    expect(screen.getByText('Irineu')).toBeTruthy();
  });
});

describe('AgentSidebar — thread lifecycle', () => {
  it('opens the main conversation without expanding the list; the list button next to the actions menu toggles it', async () => {
    const main = thread({
      id: 'main-1',
      title: 'Conversa principal',
      isMain: true,
    });
    useChatStore.setState({ conversations: [main], activeId: null });
    useUiStore.setState({ activeAgentId: null, activeChannelId: null });
    mocks.getConversation.mockResolvedValue({ conversation: main, messages: [] });
    mocks.listArtifacts.mockResolvedValue([]);
    mocks.getCacheStats.mockResolvedValue({ conversationId: main.id });

    render(<AgentSidebar />);

    const agentName = await screen.findByText('Irineu');
    fireEvent.click(agentName);

    await waitFor(() => expect(useChatStore.getState().activeId).toBe(main.id));
    expect(mocks.getConversation).toHaveBeenCalledWith(main.id);
    expect(screen.queryByText('Conversa principal')).toBeNull();

    const agentButton = agentName.closest('button');
    const agentRow = agentButton?.parentElement;
    expect(agentButton?.querySelector('[data-avatar-kind]')?.className).toContain('size-9');
    const expandButton = screen.getByRole('button', { name: 'Expandir conversas de Irineu' });
    expect(expandButton.getAttribute('aria-expanded')).toBe('false');
    expect(expandButton.getAttribute('aria-controls')).toBe('agent-sidebar-threads-agent-1');

    fireEvent.click(expandButton);
    expect(await screen.findByText('Conversa principal')).toBeTruthy();
    const collapseButton = screen.getByRole('button', { name: 'Recolher conversas de Irineu' });
    expect(collapseButton.getAttribute('aria-expanded')).toBe('true');

    fireEvent.click(agentName);
    expect(useChatStore.getState().activeId).toBe(main.id);
    expect(screen.getByText('Conversa principal')).toBeTruthy();

    fireEvent.click(collapseButton);
    await waitFor(() => expect(screen.queryByText('Conversa principal')).toBeNull());
    expect(useChatStore.getState().activeId).toBe(main.id);
  });

  it('keeps the active agent conversation list closed by default and opens it from the explicit button', async () => {
    const main = thread({
      id: 'main-1',
      title: 'Conversa principal',
      isMain: true,
    });
    useChatStore.setState({ conversations: [main], activeId: null });
    render(<AgentSidebar />);

    expect(await screen.findByText('Irineu')).toBeTruthy();
    expect(screen.queryByText('Conversa principal')).toBeNull();
    const expandButton = screen.getByRole('button', { name: 'Expandir conversas de Irineu' });
    expect(expandButton.getAttribute('aria-expanded')).toBe('false');

    fireEvent.click(expandButton);
    expect(await screen.findByText('Conversa principal')).toBeTruthy();
  });

  it('shows task-owned threads under the receiving agent and opens them normally', async () => {
    const taskThread = thread({
      id: 'task-thread-1',
      title: 'Tarefa delegada',
      taskId: 'task-1',
      updatedAt: 3,
    });
    const channelThread = thread({
      id: 'channel-thread-1',
      title: 'Thread privada do canal',
      channelId: 'channel-1',
    });
    const openConversation = vi.fn().mockResolvedValue(undefined);
    useChatStore.setState({
      conversations: [taskThread, channelThread],
      activeId: null,
      openConversation,
    });

    render(<AgentSidebar />);

    await expandAgentThreads();
    fireEvent.click(await screen.findByTitle('Tarefa delegada'));

    expect(openConversation).toHaveBeenCalledWith(taskThread.id);
    expect(useUiStore.getState().activeAgentId).toBe('agent-1');
    expect(screen.queryByText('Thread privada do canal')).toBeNull();
  });

  it('renames an agent thread from its menu', async () => {
    render(<AgentSidebar />);
    await expandAgentThreads();
    fireEvent.contextMenu(await screen.findByTitle('Planejamento'));
    fireEvent.click(await screen.findByText('Renomear'));
    const input = await screen.findByLabelText('Título da conversa');
    fireEvent.change(input, { target: { value: 'Planejamento Q4' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    await waitFor(() =>
      expect(mocks.renameConversation).toHaveBeenCalledWith('thread-1', 'Planejamento Q4'),
    );
  });

  it('abre o menu da conversa por clique direito ou teclado, sem botão de opções', async () => {
    render(<AgentSidebar />);
    await expandAgentThreads();
    expect(screen.queryByRole('button', { name: 'Opções de Planejamento' })).toBeNull();
    const row = await screen.findByTitle('Planejamento');
    fireEvent.contextMenu(row, { clientX: 20, clientY: 12 });
    expect(await screen.findByRole('menuitem', { name: 'Renomear' })).toBeTruthy();
    cleanup();

    render(<AgentSidebar />);
    await expandAgentThreads();
    const secondRow = await screen.findByTitle('Planejamento');
    fireEvent.keyDown(secondRow, { key: 'ContextMenu' });
    expect(await screen.findByRole('menuitem', { name: 'Renomear' })).toBeTruthy();
  });

  it('clears the main conversation only after explicit confirmation', async () => {
    const main = thread({
      id: 'main-1',
      title: 'Conversa principal',
      isMain: true,
      messageCount: 2,
    });
    useChatStore.setState({ conversations: [main], activeId: null });
    render(<AgentSidebar />);

    await expandAgentThreads();
    const mainButton = (await screen.findByText('Conversa principal')).closest(
      'button',
    ) as HTMLElement;
    fireEvent.contextMenu(mainButton);
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Limpar' }));
    expect(await screen.findByText('Limpar conversa principal?')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(mocks.clearMainConversation).not.toHaveBeenCalled();

    fireEvent.contextMenu(mainButton);
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Limpar' }));
    fireEvent.click(screen.getByRole('button', { name: 'Limpar' }));
    await waitFor(() => expect(mocks.clearMainConversation).toHaveBeenCalledWith('main-1'));
  });

  it('disables clear while the main conversation is running', async () => {
    const main = thread({
      id: 'main-1',
      title: 'Conversa principal',
      isMain: true,
    });
    useChatStore.setState({
      conversations: [main],
      activeId: null,
      streamsByConversation: { [main.id]: stream({ conversationId: main.id }) },
    });
    render(<AgentSidebar />);

    await expandAgentThreads();
    const mainButton = (await screen.findByText('Conversa principal')).closest(
      'button',
    ) as HTMLElement;
    fireEvent.contextMenu(mainButton);
    const clearItem = await screen.findByRole('menuitem', { name: 'Limpar' });
    expect(clearItem.getAttribute('aria-disabled')).toBe('true');
  });

  it('pins and exports a thread from the same menu', async () => {
    render(<AgentSidebar />);
    await expandAgentThreads();
    fireEvent.contextMenu(await screen.findByTitle('Planejamento'));
    expect(screen.queryByRole('menuitem', { name: 'Limpar' })).toBeNull();
    fireEvent.click(await screen.findByText('Fixar'));
    await waitFor(() => expect(mocks.setConversationPinned).toHaveBeenCalledWith('thread-1', true));

    fireEvent.contextMenu(await screen.findByTitle('Planejamento'));
    fireEvent.click(await screen.findByText('Exportar'));
    await waitFor(() => expect(mocks.exportConversation).toHaveBeenCalledWith('thread-1', 'markdown'));
  });
});

describe('AgentSidebar — thread status', () => {
  it('surfaces the last turn failure on the thread row', async () => {
    useCodeStore.setState({
      byConversation: {
        'thread-1': { ...emptyCodeSession('thread-1'), error: 'falhou' },
      },
    });
    render(<AgentSidebar />);
    await expandAgentThreads();
    expect(await screen.findByLabelText('Último turno falhou')).toBeTruthy();
  });

  it('anima o avatar e mostra os pontos quando uma thread está rodando', async () => {
    useChatStore.setState({ streamsByConversation: { 'thread-1': stream() } });
    const { container } = render(<AgentSidebar />);
    await expandAgentThreads();
    await screen.findByText('Planejamento');
    expect(container.querySelector('[data-activity="running"]')).not.toBeNull();
    expect(
      screen.getAllByRole('status', { name: 'Respondendo' }).length,
    ).toBeGreaterThan(0);
  });

  it('mantém o avatar idle quando nenhuma thread está rodando', async () => {
    const { container } = render(<AgentSidebar />);
    await expandAgentThreads();
    await screen.findByText('Planejamento');
    expect(container.querySelector('[data-activity="running"]')).toBeNull();
    expect(screen.queryAllByRole('status', { name: 'Respondendo' })).toHaveLength(0);
  });
});

describe('AgentSidebar — channels', () => {
  it('mostra as miniaturas dos membros e o excedente no canal', async () => {
    const memberIds = ['agent-1', 'agent-2', 'agent-3', 'agent-4'];
    useAgentStore.setState({
      agentsById: Object.fromEntries(
        memberIds.map((id, index) => [id, agent({ id, name: `Agente ${index + 1}` })]),
      ),
      orderedIds: memberIds,
    });
    mocks.listAgentChannels.mockResolvedValue([channel({ memberIds })]);
    render(<AgentSidebar />);

    const row = await screen.findByRole('button', { name: 'Lançamento' });
    // Two overlapping avatars plus the overflow chip ("+2") replace the # icon.
    expect(row.querySelectorAll('[data-avatar-kind]')).toHaveLength(2);
    expect(within(row).getByText('+2')).toBeTruthy();
  });

  it('shows channels even when a stale experimental override is off', async () => {
    useAppStore.setState({
      settings: {
        ...useAppStore.getState().settings,
        enabledExperimentalFeatures: { agentChannels: false },
      },
    });
    mocks.listAgentChannels.mockResolvedValue([channel()]);
    render(<AgentSidebar />);

    await waitFor(() => expect(mocks.listAgentChannels).toHaveBeenCalled());
    expect((await screen.findAllByRole('button', { name: /Lançamento/ })).length).toBeGreaterThan(0);
  });

  it('selects a channel and exposes it in the sidebar', async () => {
    mocks.listAgentChannels.mockResolvedValue([channel()]);
    render(<AgentSidebar />);
    const rows = await screen.findAllByRole('button', { name: /Lançamento/ });
    fireEvent.click(rows[0]);
    expect(useUiStore.getState().activeChannelId).toBe('channel-1');
    expect(useUiStore.getState().activeAgentId).toBeNull();
  });

  it('offers channel management actions from the context menu', async () => {
    mocks.listAgentChannels.mockResolvedValue([channel()]);
    render(<AgentSidebar />);

    openMenu(await screen.findByRole('button', { name: 'Opções do canal Lançamento' }));
    expect(await screen.findByRole('menuitem', { name: 'Abrir canal' })).toBeTruthy();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Editar canal' }));

    expect(await screen.findByText('Editar canal')).toBeTruthy();
  });

  it('pins and unpins channels, moving them within the section', async () => {
    const launch = channel({ id: 'channel-1', name: 'Lançamento', sortOrder: 0 });
    const operations = channel({ id: 'channel-2', name: 'Operações', sortOrder: 1 });
    mocks.listAgentChannels.mockResolvedValue([launch, operations]);
    mocks.setAgentChannelPinned.mockImplementation(async (channelId: string, pinned: boolean) =>
      channel({
        id: channelId,
        name: channelId === 'channel-2' ? 'Operações' : 'Lançamento',
        sortOrder: channelId === 'channel-2' ? 1 : 0,
        pinned,
      }),
    );
    render(<AgentSidebar />);

    const operationsRow = await screen.findByRole('button', { name: 'Operações' });
    const launchRow = screen.getByRole('button', { name: 'Lançamento' });
    openMenu(screen.getByRole('button', { name: 'Opções do canal Operações' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Fixar' }));
    await waitFor(() => expect(mocks.setAgentChannelPinned).toHaveBeenNthCalledWith(1, 'channel-2', true));
    expect(
      operationsRow.compareDocumentPosition(launchRow) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    openMenu(screen.getByRole('button', { name: 'Opções do canal Operações' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Desafixar' }));
    await waitFor(() => expect(mocks.setAgentChannelPinned).toHaveBeenNthCalledWith(2, 'channel-2', false));
    expect(
      launchRow.compareDocumentPosition(operationsRow) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('confirms channel deletion and clears its active selection', async () => {
    mocks.listAgentChannels.mockResolvedValueOnce([channel()]).mockResolvedValue([]);
    render(<AgentSidebar />);

    fireEvent.click(await screen.findByRole('button', { name: 'Lançamento' }));
    openMenu(screen.getByRole('button', { name: 'Opções do canal Lançamento' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Excluir' }));
    expect(await screen.findByRole('alertdialog')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Excluir' }));

    await waitFor(() => expect(mocks.deleteAgentChannel).toHaveBeenCalledWith('channel-1'));
    await waitFor(() => expect(useUiStore.getState().activeChannelId).toBeNull());
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Lançamento' })).toBeNull());
  });

  it('keeps direct-message options limited to opening and pinning', async () => {
    mocks.listAgentChannels.mockResolvedValue([
      channel({ kind: 'dm', name: 'DM · Irineu', memberIds: [] }),
    ]);
    render(<AgentSidebar />);

    openMenu(await screen.findByRole('button', { name: 'Opções do canal DM · Irineu' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Abrir canal' }));

    expect(useUiStore.getState().activeChannelId).toBe('channel-1');
    expect(screen.queryByRole('menuitem', { name: 'Editar canal' })).toBeNull();
    expect(screen.queryByRole('menuitem', { name: 'Excluir' })).toBeNull();
  });

  it('abre a galeria de templates de canal pela ação da seção Canais', async () => {
    render(<AgentSidebar />);
    await waitFor(() => expect(mocks.listAgentChannels).toHaveBeenCalled());

    fireEvent.click(screen.getByRole('button', { name: 'Novo canal por template' }));

    expect(screen.getByText('Templates de canal')).toBeTruthy();
  });

  it('returns to the team page when Equipe is clicked', async () => {
    useUiStore.setState({ agentView: 'stats' });
    render(<AgentSidebar />);
    fireEvent.click(await screen.findByRole('button', { name: 'Equipe' }));
    expect(useUiStore.getState().agentView).toBe('team');
  });
});

describe('AgentSidebar — primary conversation', () => {
  it('renders it above pinned threads and hides unpin/delete', async () => {
    useChatStore.setState({
      conversations: [
        thread({ id: 'pinned', title: 'Pinned', pinned: true, updatedAt: 9_999 }),
        thread({
          id: 'main',
          title: 'Diário',
          pinned: true,
          isMain: true,
          updatedAt: 1,
        }),
      ],
      activeId: null,
      messagesByConversation: {},
      streamsByConversation: {},
      streaming: null,
    });
    render(<AgentSidebar />);

    await expandAgentThreads();
    const mainRow = await screen.findByTitle('Diário · Conversa principal');
    const pinnedRow = screen.getByTitle('Pinned');
    expect(
      mainRow.compareDocumentPosition(pinnedRow) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    expect(screen.queryByRole('button', { name: 'Opções de Diário' })).toBeNull();
    fireEvent.contextMenu(screen.getByTitle('Diário · Conversa principal'));
    expect(await screen.findByRole('menuitem', { name: 'Renomear' })).toBeTruthy();
    expect(screen.getByRole('menuitem', { name: 'Exportar' })).toBeTruthy();
    expect(screen.queryByRole('menuitem', { name: 'Desafixar' })).toBeNull();
    expect(screen.queryByRole('menuitem', { name: 'Excluir' })).toBeNull();
  });
});

describe('AgentSidebar — routines entry', () => {
  it('opens the routines page from the footer', async () => {
    useUiStore.setState({ activeAgentId: null, activeChannelId: null, agentView: 'team' });
    render(<AgentSidebar />);

    fireEvent.click(await screen.findByRole('button', { name: 'Rotinas' }));

    const state = useUiStore.getState();
    expect(state.agentView).toBe('routines');
    expect(state.agentRoutinesAgentId).toBeNull();
  });

  it('opens the routines page filtered by the agent menu', async () => {
    render(<AgentSidebar />);

    fireEvent.contextMenu(await screen.findByRole('button', { name: /^Irineu/ }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Rotinas' }));

    const state = useUiStore.getState();
    expect(state.agentView).toBe('routines');
    expect(state.agentRoutinesAgentId).toBe('agent-1');
    expect(state.activeAgentId).toBeNull();
  });
});

describe('AgentSidebar — plugins entry', () => {
  it('opens the plugins page from the footer', async () => {
    render(<AgentSidebar />);

    fireEvent.click(await screen.findByRole('button', { name: 'Plugins' }));

    const state = useUiStore.getState();
    expect(state.agentView).toBe('plugins');
    expect(state.activeAgentId).toBeNull();
    expect(state.activeChannelId).toBeNull();
    expect(useChatStore.getState().activeId).toBeNull();
  });

  it('leaves the plugins page when an agent is selected', async () => {
    useUiStore.setState({ agentView: 'plugins', activeAgentId: null, activeChannelId: null });
    render(<AgentSidebar />);

    fireEvent.click(await screen.findByText('Irineu'));

    expect(useUiStore.getState().agentView).toBe('team');
    expect(useUiStore.getState().activeAgentId).toBe('agent-1');
  });
});

describe('AgentSidebar — reordenação por teclado', () => {
  it('move o agente dentro do departamento e persiste a ordem', async () => {
    const first = agent({ id: 'agent-1', name: 'Ana', sortOrder: 1 });
    const second = agent({ id: 'agent-2', name: 'Bia', sortOrder: 2 });
    mocks.listAgents.mockResolvedValue([first, second]);
    mocks.reorderAgents.mockResolvedValue(undefined);
    useAgentStore.setState({
      agentsById: { 'agent-1': first, 'agent-2': second },
      orderedIds: ['agent-1', 'agent-2'],
      status: 'ready',
      error: null,
      mutationById: {},
      initialized: true,
    });
    useChatStore.setState({ conversations: [], activeId: null });

    render(<AgentSidebar />);

    fireEvent.keyDown(screen.getByRole('button', { name: /^Ana/ }), {
      key: 'ArrowDown',
      altKey: true,
    });

    await waitFor(() =>
      expect(mocks.reorderAgents).toHaveBeenCalledWith(['agent-2', 'agent-1']),
    );
  });

  it('move a conversa dentro do agente e preserva as ocultas', async () => {
    const threads = Array.from({ length: 6 }, (_, index) =>
      thread({
        id: `thread-${index + 1}`,
        title: `Conversa ${index + 1}`,
        updatedAt: 100 - index,
      }),
    );
    mocks.reorderConversations.mockResolvedValue(undefined);
    useChatStore.setState({ conversations: threads, activeId: null });
    useUiStore.setState({ layoutMode: 'agent', activeAgentId: 'agent-1', activeChannelId: null });

    render(<AgentSidebar />);

    await expandAgentThreads();
    fireEvent.keyDown(screen.getByRole('button', { name: /^Conversa 1/ }), {
      key: 'ArrowDown',
      altKey: true,
    });

    await waitFor(() =>
      expect(mocks.reorderConversations).toHaveBeenCalledWith([
        'thread-2',
        'thread-1',
        'thread-3',
        'thread-4',
        'thread-5',
        'thread-6',
      ]),
    );
  });
});

describe('AgentSidebar — canais reordenáveis', () => {
  it('move o canal dentro de Canais e persiste a ordem', async () => {
    const first = channel({
      id: 'channel-1',
      name: 'Analises',
      updatedAt: 20,
      sortOrder: 0,
    });
    const second = channel({
      id: 'channel-2',
      name: 'Canal',
      updatedAt: 10,
      sortOrder: 1,
    });
    mocks.listAgentChannels.mockResolvedValue([first, second]);
    mocks.reorderAgentChannels.mockResolvedValue(undefined);

    render(<AgentSidebar />);

    const button = await screen.findByRole('button', { name: /^Analises/ });
    fireEvent.keyDown(button, { key: 'ArrowDown', altKey: true });

    await waitFor(() =>
      expect(mocks.reorderAgentChannels).toHaveBeenCalledWith(['channel-2', 'channel-1']),
    );
  });
});

describe('AgentSidebar — footer layout selector', () => {
  it('places the layout selector after the settings row', () => {
    useUiStore.setState({
      enabledLayouts: { chat: true, code: true, agent: true },
      layoutMode: 'agent',
    });
    render(<AgentSidebar />);

    const settings = screen.getByRole('button', { name: 'Configurações' });
    const selector = screen.getByRole('button', { name: 'Modo do aplicativo' });
    expect(settings.compareDocumentPosition(selector) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(selector.className).toContain('size-9');
  });
});

describe('AgentSidebar — compact activity bar', () => {
  it('hides the controls moved to the rail while the classic layout is off', () => {
    useAppStore.setState({
      settings: { ...useAppStore.getState().settings, legacyLayoutEnabled: false },
    });
    render(<AgentSidebar />);

    // Only the full-width New conversation button remains in the sidebar top area.
    expect(screen.getByRole('button', { name: 'Nova conversa' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Alternar barra lateral' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Configurações' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Modo do aplicativo' })).toBeNull();
    // The masthead cluster and the search row live in the rail now.
    expect(screen.queryByRole('button', { name: /painel do agente/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Quadro de tarefas' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Novo agente' })).toBeNull();
    expect(screen.queryByLabelText('Buscar agentes ou conversas')).toBeNull();
  });

  it('leaves the integrated search launcher to the compact rail', async () => {
    useAppStore.setState({
      settings: { ...useAppStore.getState().settings, legacyLayoutEnabled: false },
    });
    render(<AgentSidebar />);

    expect(screen.queryByRole('button', { name: 'Buscar agentes ou conversas' })).toBeNull();
    await expandAgentThreads();
    expect(screen.getByText('Planejamento')).toBeTruthy();
  });

  it('opens the global task board dialog from the store flag', async () => {
    useUiStore.setState({ agentTaskBoardOpen: true });
    render(<AgentSidebar />);

    expect(await screen.findByRole('dialog')).toBeTruthy();
  });

  it('drops the host pages from the footer while the rail owns the navigation', () => {
    useAppStore.setState({
      settings: { ...useAppStore.getState().settings, legacyLayoutEnabled: false },
    });
    render(<AgentSidebar />);

    // Team, Routines and Plugins live in the compact rail now.
    expect(screen.queryByRole('button', { name: 'Equipe' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Rotinas' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Plugins' })).toBeNull();
  });
});

describe('AgentSidebar — novo desenho', () => {
  it('mostra o cabeçalho com contador de personas e ações agrupadas', async () => {
    render(<AgentSidebar />);
    await screen.findByText('Irineu');

    expect(screen.getByText('Agentes')).toBeTruthy();
    expect(screen.getByTitle('1 agente')).toBeTruthy();
    // The right panel toggle belongs to the layout chrome row (`AgentTabsHeader`/`AgentTopBar`).
    expect(screen.queryByRole('button', { name: /painel do agente/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'Quadro de tarefas' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Novo agente' })).toBeTruthy();
  });

  it('renders a launcher instead of an inline filter input', async () => {
    render(<AgentSidebar />);

    expect(await screen.findByRole('button', { name: 'Buscar agentes ou conversas' })).toBeTruthy();
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(screen.getByText('Irineu')).toBeTruthy();
  });

  it('não mostra a faixa de atividade sem turnos em execução', async () => {
    render(<AgentSidebar />);
    await screen.findByText('Irineu');
    expect(screen.queryByLabelText(/turno\(s\) em andamento/)).toBeNull();
  });

  it('mostra a faixa de atividade com o contador quando há turnos', async () => {
    useChatStore.setState({ streamsByConversation: { 'thread-1': stream() } });
    render(<AgentSidebar />);
    expect(await screen.findByLabelText('Atividade: 1 turno(s) em andamento')).toBeTruthy();
  });

  it('recolhe e expande o grupo do departamento', async () => {
    render(<AgentSidebar />);
    const header = await screen.findByRole('button', { name: /^Engenharia/ });
    expect(header.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByRole('button', { name: /^Irineu/ })).toBeTruthy();

    fireEvent.click(header);
    expect(header.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('button', { name: /^Irineu/ })).toBeNull();

    fireEvent.click(header);
    expect(await screen.findByRole('button', { name: /^Irineu/ })).toBeTruthy();
  });

  it('expõe só o botão de lista e abre o menu do agente com clique direito no card', async () => {
    render(<AgentSidebar />);
    const listButton = await screen.findByRole('button', {
      name: 'Expandir conversas de Irineu',
    });
    expect(screen.queryByRole('button', { name: 'Opções de Irineu' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Nova conversa com Irineu' })).toBeNull();
    const card = listButton.closest('.ui-agent-row-card') as HTMLElement;
    expect(card).not.toBeNull();
    fireEvent.contextMenu(card, { clientX: 24, clientY: 18 });
    expect(await screen.findByRole('menuitem', { name: 'Nova conversa' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Opções de Irineu' })).toBeNull();
  });

  it('abre o menu de contexto do agente pelas teclas ContextMenu e Shift+F10', async () => {
    render(<AgentSidebar />);
    const agentButton = await screen.findByRole('button', { name: /^Irineu/ });
    fireEvent.keyDown(agentButton, { key: 'ContextMenu' });
    expect(await screen.findByRole('menuitem', { name: 'Nova conversa' })).toBeTruthy();
    cleanup();

    render(<AgentSidebar />);
    const secondAgent = await screen.findByRole('button', { name: /^Irineu/ });
    fireEvent.keyDown(secondAgent, { key: 'F10', shiftKey: true });
    expect(await screen.findByRole('menuitem', { name: 'Nova conversa' })).toBeTruthy();
  });

  it('mantém a criação de canal no cabeçalho da seção Canais', async () => {
    mocks.listAgentChannels.mockResolvedValue([channel()]);
    render(<AgentSidebar />);
    await screen.findByRole('button', { name: 'Lançamento' });
    expect(screen.getByText('Canais')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Novo canal' })).toBeTruthy();
  });

  it('mostra o estado vazio com a ação de criar agente', async () => {
    useAgentStore.setState({
      agentsById: {},
      orderedIds: [],
      status: 'ready',
      error: null,
      mutationById: {},
      initialized: true,
    });
    useChatStore.setState({ conversations: [], activeId: null });
    render(<AgentSidebar />);

    expect(await screen.findByText('Nenhum agente ainda.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Criar agente' }));
    expect(useUiStore.getState().agentEditor).toEqual({ mode: 'create' });
  });
});

describe('AgentSidebar — Clesson rail design system', () => {
  it('adopts ui-sidebar, raised CTA, nav search row and the Context-style agent card', async () => {
    render(<AgentSidebar />);
    await screen.findByText('Irineu');

    const aside = screen.getByRole('complementary', { name: 'Agentes' });
    expect(aside.className).toContain('ui-sidebar');

    const cta = screen.getByRole('button', { name: 'Nova conversa' });
    expect(cta.className).toContain('ui-sidebar-cta');
    expect(cta.className).toContain('rounded-2xl');

    const search = screen.getByRole('button', { name: 'Buscar agentes ou conversas' });
    expect(search.className).toContain('ui-sidebar-row');
    expect(search.querySelectorAll('kbd').length).toBeGreaterThanOrEqual(2);

    const agentButton = screen.getByRole('button', { name: /^Irineu/ });
    const shell = agentButton.parentElement as HTMLElement;
    expect(shell.className).toContain('ui-menu-item');
    expect(shell.className).toContain('ui-agent-row-card');
    expect(shell.className).not.toContain('ui-sidebar-row');
    expect(shell.className).toContain('rounded-2xl');
    expect(shell.getAttribute('data-selected')).toBe('true');
    expect(shell.getAttribute('data-active')).toBeNull();
    const agentName = screen.getByText('Irineu');
    expect(agentName.className).toContain('text-white');
  });

  it('tints the selected agent card and thread list with the mascot color instead of a flat accent fill', async () => {
    const colored = agent({ avatar: { ...DEFAULT_AGENT_AVATAR, color: 'blue' } });
    useAgentStore.setState({ agentsById: { 'agent-1': colored } });
    useChatStore.setState({ activeId: 'thread-1' });
    render(<AgentSidebar />);

    const agentButton = await screen.findByRole('button', { name: /^Irineu/ });
    const shell = agentButton.parentElement as HTMLElement;
    expect(shell.style.getPropertyValue('--agent-row-tint')).toBe('#5865F2');
    const scrim = shell.querySelector('span.bg-linear-to-l') as HTMLElement | null;
    expect(scrim?.style.backgroundImage).toContain('var(--agent-row-tint');

    await expandAgentThreads();
    const threadButton = (await screen.findByText('Planejamento')).closest('button') as HTMLElement;
    const threadShell = threadButton.parentElement as HTMLElement;
    expect(threadShell.className).toContain('ui-agent-row-card');
    expect(threadShell.style.getPropertyValue('--agent-row-tint')).toBe('#5865F2');
    expect(threadShell.getAttribute('data-selected')).toBe('true');
    expect(threadButton.className).toContain('text-white');
  });

  it('uses the selected agent capsule on thread shells and keeps the channel rail, separate from the drop container', async () => {
    mocks.listAgentChannels.mockResolvedValue([channel()]);
    useChatStore.setState({ conversations: [thread()], activeId: 'thread-1' });
    useUiStore.setState({ activeChannelId: 'channel-1' });
    render(<AgentSidebar />);

    await expandAgentThreads();
    const label = await screen.findByText('Planejamento');
    const threadButton = label.closest('button') as HTMLElement;
    const threadShell = threadButton.parentElement as HTMLElement;
    expect(threadShell.className).toContain('ui-menu-item');
    expect(threadShell.className).toContain('ui-agent-row-card');
    expect(threadShell.className).not.toContain('ui-sidebar-row');
    expect(threadShell.getAttribute('data-selected')).toBe('true');
    expect(threadShell.getAttribute('data-active')).toBeNull();
    expect(threadButton.className).toContain('text-white');
    const dropContainer = threadShell.parentElement as HTMLElement;
    expect(dropContainer.className).not.toContain('ui-menu-item');
    expect(dropContainer.getAttribute('data-selected')).toBeNull();

    const channelButton = await screen.findByRole('button', { name: 'Lançamento' });
    const channelShell = channelButton.parentElement as HTMLElement;
    expect(channelShell.className).toContain('ui-sidebar-row');
    expect(channelShell.getAttribute('data-active')).toBe('true');
    expect(channelButton.className).toContain('text-accent');
  });

  it('uses the shared footer, grouped section actions and neutral counters', async () => {
    useUiStore.setState({
      enabledLayouts: { chat: true, code: true, agent: true },
      layoutMode: 'agent',
    });
    mocks.listAgentChannels.mockResolvedValue([channel()]);
    render(<AgentSidebar />);
    await screen.findByText('Irineu');

    const settings = screen.getByRole('button', { name: 'Configurações' });
    expect(settings.className).toContain('ui-sidebar-row');
    const footer = settings.closest('.ui-sidebar-footer');
    expect(footer).not.toBeNull();
    expect(footer?.className).not.toContain('border-t');

    const host = screen.getByRole('button', { name: 'Equipe' });
    expect(host.className).toContain('ui-sidebar-row');

    const newChannel = screen.getByRole('button', { name: 'Novo canal' });
    const cluster = newChannel.parentElement as HTMLElement;
    expect(cluster.className).toContain('bg-surface-hover/55');
    expect(cluster.parentElement?.querySelector('h2')?.textContent).toContain('Canais');
  });

  it('shows the shared framed empty state for the empty sidebar', async () => {
    useAgentStore.setState({
      agentsById: {},
      orderedIds: [],
      status: 'ready',
      error: null,
      mutationById: {},
      initialized: true,
    });
    useChatStore.setState({ conversations: [], activeId: null });
    render(<AgentSidebar />);

    const title = await screen.findByText('Nenhum agente ainda.');
    expect(title.closest('.ui-info-card')).not.toBeNull();
  });
});

describe('AgentSidebar — fixados em grade responsiva', () => {
  it('mostra fixados só na grade de tiles, com avatar maior e sem metadados', async () => {
    const pinnedAgent = agent({
      id: 'agent-pinned',
      name: 'Ana',
      role: 'Arquiteta',
      department: 'Engenharia',
      pinned: true,
      avatar: { ...DEFAULT_AGENT_AVATAR, color: 'blue' },
      sortOrder: 1,
    });
    const normalAgent = agent({
      id: 'agent-normal',
      name: 'Bia',
      role: 'Analista',
      department: 'Engenharia',
      pinned: false,
      avatar: { ...DEFAULT_AGENT_AVATAR, color: 'red' },
      sortOrder: 2,
    });
    useAgentStore.setState({
      agentsById: { [pinnedAgent.id]: pinnedAgent, [normalAgent.id]: normalAgent },
      orderedIds: [pinnedAgent.id, normalAgent.id],
      status: 'ready',
      error: null,
      mutationById: {},
      initialized: true,
    });
    useChatStore.setState({ conversations: [], activeId: null });
    render(<AgentSidebar />);

    const pinnedTiles = await screen.findAllByRole('button', { name: /^Ana/ });
    expect(pinnedTiles).toHaveLength(1);
    const pinnedTile = pinnedTiles[0];
    expect(pinnedTile.textContent).toBe('Ana');
    expect(pinnedTile.querySelector('[data-avatar-kind]')?.className).toContain('size-12');
    const pinnedGrid = pinnedTile.closest('[data-pinned-grid]') as HTMLElement;
    expect(pinnedGrid.className).toContain('flex-wrap');
    expect(pinnedGrid.className).toContain('justify-center');
    expect(pinnedGrid.className).toContain('gap-x-1.5');
    expect(pinnedTile.parentElement?.className).toContain('ui-agent-row-card');
    expect(pinnedTile.parentElement?.parentElement?.className).toContain('w-[4.5rem]');
    expect(screen.queryByText('Arquiteta')).toBeNull();

    const normalRow = await screen.findByRole('button', { name: /^Bia/ });
    expect(normalRow.closest('[data-pinned-grid]')).toBeNull();
    expect(screen.getByText('Analista')).toBeTruthy();

    expect(screen.queryByRole('button', { name: 'Opções de Ana' })).toBeNull();
    fireEvent.contextMenu(pinnedTile);
    expect(await screen.findByRole('menuitem', { name: 'Desafixar' })).toBeTruthy();
  });

  it('abre a conversa principal ao clicar no tile fixado', async () => {
    const pinnedAgent = agent({
      id: 'agent-pin',
      name: 'Ana',
      pinned: true,
      avatar: { ...DEFAULT_AGENT_AVATAR, color: 'blue' },
      sortOrder: 1,
    });
    const main = thread({
      id: 'main-pin',
      title: 'Conversa principal',
      isMain: true,
      agentId: 'agent-pin',
    });
    const openConversation = vi.fn().mockResolvedValue(undefined);
    useAgentStore.setState({
      agentsById: { [pinnedAgent.id]: pinnedAgent },
      orderedIds: [pinnedAgent.id],
      status: 'ready',
      error: null,
      mutationById: {},
      initialized: true,
    });
    useChatStore.setState({ conversations: [main], activeId: null, openConversation });
    useUiStore.setState({ layoutMode: 'agent', activeAgentId: null, activeChannelId: null });
    render(<AgentSidebar />);

    fireEvent.click(await screen.findByRole('button', { name: 'Ana' }));

    expect(openConversation).toHaveBeenCalledWith(main.id);
    expect(useUiStore.getState().activeAgentId).toBe('agent-pin');
  });

  it('reordena os fixados arrastando um tile após o outro e persiste a ordem', async () => {
    const first = agent({
      id: 'pin-1',
      name: 'Ana',
      pinned: true,
      avatar: { ...DEFAULT_AGENT_AVATAR, color: 'blue' },
      sortOrder: 1,
    });
    const second = agent({
      id: 'pin-2',
      name: 'Bia',
      pinned: true,
      avatar: { ...DEFAULT_AGENT_AVATAR, color: 'red' },
      sortOrder: 2,
    });
    useAgentStore.setState({
      agentsById: { [first.id]: first, [second.id]: second },
      orderedIds: [first.id, second.id],
      status: 'ready',
      error: null,
      mutationById: {},
      initialized: true,
    });
    useChatStore.setState({ conversations: [], activeId: null });
    mocks.reorderAgents.mockResolvedValue(undefined);
    render(<AgentSidebar />);

    const ana = await screen.findByRole('button', { name: 'Ana' });
    const bia = screen.getByRole('button', { name: 'Bia' });
    const grid = ana.closest('[data-pinned-grid]') as HTMLElement;
    expect(grid).not.toBeNull();
    const box = (left: number, right: number): DOMRect =>
      ({
        top: 0,
        bottom: 78,
        left,
        right,
        width: right - left,
        height: 78,
        x: left,
        y: 0,
        toJSON: () => ({}),
      }) as DOMRect;
    grid.getBoundingClientRect = () => ({
      ...box(0, 240),
      bottom: 80,
      height: 80,
    });
    ana.getBoundingClientRect = () => box(0, 112);
    bia.getBoundingClientRect = () => box(128, 240);
    const biaDropWrapper = bia.parentElement?.parentElement as HTMLElement;

    fireEvent.pointerDown(ana, { button: 0, clientX: 10, clientY: 10 });
    fireEvent.pointerMove(window, { clientX: 210, clientY: 40 });
    expect(biaDropWrapper.getAttribute('data-drop')).toBe('after');
    fireEvent.pointerUp(window, { clientX: 210, clientY: 40 });

    await waitFor(() =>
      expect(mocks.reorderAgents).toHaveBeenCalledWith(['pin-2', 'pin-1']),
    );
    expect(useAgentStore.getState().orderedIds).toEqual(['pin-2', 'pin-1']);
  });
});
