// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type {
  Agent,
  AppInfo,
  ChatMessage,
  Conversation,
  Settings,
  SubagentLiveState,
  Workspace,
} from '@/lib/types';

const mocks = vi.hoisted(() => ({
  listWorkspaces: vi.fn(),
  pickWorkspaceFolder: vi.fn(),
  addWorkspace: vi.fn(),
  setWorkspaceTrusted: vi.fn(),
  setPermissionMode: vi.fn(),
  removeWorkspace: vi.fn(),
  renameWorkspace: vi.fn(),
  pickWorkspaceIcon: vi.fn(),
  updateWorkspace: vi.fn(),
  getWorkspace: vi.fn(),
  setConversationWorkspace: vi.fn(),
  openWorkspaceInExplorer: vi.fn(),
  createConversation: vi.fn(),
  listSubagentConversations: vi.fn(),
  listConversations: vi.fn(),
  getConversation: vi.fn(),
  listArtifacts: vi.fn(),
  setConversationCodeLinked: vi.fn(),
  renameConversation: vi.fn(),
  deleteConversation: vi.fn(),
  exportConversation: vi.fn(),
  setConversationPinned: vi.fn(),
  reorderWorkspaces: vi.fn(),
  reorderConversations: vi.fn(),
  listAgentTasks: vi.fn(),
  listActiveTurns: vi.fn(),
}));

vi.mock('@/lib/api', () => ({ api: mocks }));

/** Terminal flows live behind their own module (the sidebar itself never spawns a PTY). */
const terminalOpen = vi.hoisted(() => ({ openWorkspaceTerminal: vi.fn() }));

vi.mock('./terminalOpen', () => ({
  openWorkspaceTerminal: terminalOpen.openWorkspaceTerminal,
  openTerminal: vi.fn(),
}));

// Imported after the API mock.
import { useAgentStore, useAppStore, useChatStore, useUiStore } from '@/lib/store';
import type { StreamingState } from '@/lib/store';
import { __resetWorkspacesForTests } from './useWorkspaces';
import { CodeSidebar } from './CodeSidebar';

const originalMatchMedia = window.matchMedia;

/** jsdom setup returns `matches: false`; tests may force the compact drawer. */
function matchMediaReturning(matches: boolean): typeof window.matchMedia {
  return vi.fn((query: string) => ({
    matches,
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(() => false),
  })) as unknown as typeof window.matchMedia;
}

function settings(overrides: Partial<Settings> = {}): Settings {
  return {
    theme: 'system',
    themeId: 'zylara',
    borderRadiusEnabled: true,
    chatExecutionAnimationEnabled: true,
    locale: 'pt-BR',
    defaultProvider: 'opencode-go',
    defaultModel: 'deepseek-v4.1-flash',
    reasoningDefault: 'max',
    systemPrompt: '',
    webSearchEnabled: true,
    fileCreationEnabled: true,
    genuiEnabled: true,
    sendKey: 'enter',
    showTokenUsage: true,
    reduceMotion: false,
    thinkingCollapsedByDefault: false,
    legacyLayoutEnabled: true,
    fontScale: 1,
    includeAttachments: true,
    autoTitle: true,
    codeExecutionEnabled: false,
    codeTimeoutSecs: 120,
    codePythonPath: '',
    codeNodePath: '',
    skillsPanelEnabled: true,
    disabledSkills: [],
    ...overrides,
  };
}

function workspace(overrides: Partial<Workspace> = {}): Workspace {
  return {
    id: 'ws-1',
    name: 'zylara-core',
    path: 'C:/dev/zylara',
    createdAt: 1,
    updatedAt: 2,
    trusted: true,
    git: { root: 'C:/dev/zylara', branch: 'main', dirty: true },
    ...overrides,
  };
}

function conversation(overrides: Partial<Conversation> = {}): Conversation {
  return {
    id: 'c-new',
    title: 'Nova conversa',
    createdAt: 1,
    updatedAt: 1,
    pinned: false,
    providerId: 'opencode-go',
    modelId: 'deepseek-v4.1-flash',
    messageCount: 0,
    preview: null,
    // Session fixtures here are Code sessions unless the test says otherwise.
    mode: 'code',
    ...overrides,
  };
}

function streamingState(overrides: Partial<StreamingState> = {}): StreamingState {
  return {
    turnId: 'turn-1',
    conversationId: 'c-2',
    assistantId: 'assistant-1',
    userMessageId: 'user-1',
    phase: 'text',
    step: 1,
    startedAt: 1,
    turnKind: 'user',
    ...overrides,
  };
}

function liveSubagent(taskCallId: string, status: SubagentLiveState['status']): SubagentLiveState {
  return {
    taskCallId,
    conversationId: `child-${taskCallId}`,
    subagentType: 'explore',
    description: `task ${taskCallId}`,
    prompt: 'work',
    providerId: 'opencode-go',
    modelId: 'deepseek-v4.1-flash',
    status,
    startedAt: 10,
    steps: 0,
    text: '',
    reasoning: '',
    trace: [],
    toolCalls: [],
  };
}

function appInfo(): AppInfo {
  return {
    name: 'Zylara',
    version: '0.1.0',
    tauriVersion: '2.0.0',
    platform: 'windows',
    startedAt: 1,
    dataDir: 'C:/zylara',
  };
}

function renderSidebar(onClose?: () => void) {
  return render(onClose ? <CodeSidebar onClose={onClose} /> : <CodeSidebar />);
}

/** `count` Code sessions of one workspace, in a deterministic manual order. */
function codeSessions(count: number, workspaceId = 'ws-1'): Conversation[] {
  return Array.from({ length: count }, (_, index) =>
    conversation({
      id: `c-${index + 1}`,
      title: `Sessão ${index + 1}`,
      workspaceId,
      sortOrder: index,
      updatedAt: index + 1,
    }),
  );
}

/** Radix DropdownMenu opens on pointerdown, not click (see other tests). */
function openMenu(trigger: HTMLElement): void {
  fireEvent.pointerDown(trigger, { button: 0, pointerType: 'mouse' });
}

beforeEach(() => {
  vi.clearAllMocks();
  __resetWorkspacesForTests();
  window.matchMedia = matchMediaReturning(false);
  mocks.listWorkspaces.mockResolvedValue([]);
  mocks.listConversations.mockResolvedValue([]);
  mocks.listArtifacts.mockResolvedValue([]);
  mocks.listAgentTasks.mockResolvedValue([]);
  mocks.listActiveTurns.mockResolvedValue([]);
  mocks.createConversation.mockResolvedValue(conversation());
  mocks.listSubagentConversations.mockResolvedValue([]);
  mocks.getConversation.mockImplementation(async (id: string) => ({
    // Mirror the backend: the stored conversation keeps its mode/codeLinked.
    conversation:
      useChatStore.getState().conversations.find((entry) => entry.id === id) ??
      conversation({ id }),
    messages: [],
  }));
  mocks.setConversationCodeLinked.mockImplementation(async (id: string, linked: boolean) =>
    conversation({ id, mode: 'chat', codeLinked: linked }),
  );
  mocks.setConversationWorkspace.mockImplementation(async (id: string, workspaceId: string | null) =>
    conversation({ id, workspaceId }),
  );
  mocks.setWorkspaceTrusted.mockResolvedValue(workspace({ trusted: true }));
  mocks.setPermissionMode.mockResolvedValue({
    conversationId: 'c-new',
    permissionMode: 'edit',
    planMode: false,
    todos: [],
    jobs: [],
    approvals: [],
  });
  useAppStore.setState({ settings: settings(), appInfo: appInfo() });
  useAgentStore.setState({ agentsById: {}, orderedIds: [] });
  useChatStore.setState({
    conversations: [],
    conversationsLoading: false,
    activeId: null,
    activeIdByLayout: { chat: null, code: null, agent: null },
    streamsByConversation: {},
    streaming: null,
    messagesByConversation: {},
    pendingTurnsByConversation: {},
  });
  useUiStore.setState({
    layoutMode: 'code',
    enabledLayouts: { chat: true, code: true, agent: true },
    activeAgentId: null,
    activeChannelId: null,
    codeView: 'session',
    codePanelOpen: true,
    codePanelTab: 'changes',
    activeWorkspaceId: null,
    openSessionsByWorkspace: {},
    codeWorkspaceCollapsedById: {},
    codeUnassignedCollapsed: false,
    codeSessionPagesByWorkspace: {},
    commandPaletteOpen: false,
    settingsOpen: false,
  });
});

afterEach(() => {
  cleanup();
  window.matchMedia = originalMatchMedia;
});

describe('CodeSidebar — chrome e ações', () => {
  it('é a sidebar de Sessões sobre a superfície do chrome, sem borda divisória', () => {
    renderSidebar();

    const aside = screen.getByRole('complementary', { name: 'Sessões' });
    expect(aside.className).toContain('bg-surface');
    expect(aside.className).toContain('w-full');
    expect(aside.className).not.toContain('border-r');
  });

  it('hides the workspaces list scrollbar without disabling scrolling', () => {
    renderSidebar();

    const workspaces = screen.getByRole('region', { name: 'Workspaces' });
    const scroller = workspaces.querySelector('.overflow-y-auto');
    expect(scroller).not.toBeNull();
    expect(scroller?.classList.contains('scrollbar-none')).toBe(true);
    expect(scroller?.classList.contains('overflow-y-auto')).toBe(true);
  });

  it('hides the unassigned sessions list scrollbar without disabling scrolling', () => {
    useChatStore.setState({ conversations: [conversation()] });
    renderSidebar();

    const scroller = document.getElementById('code-unassigned-sessions');
    expect(scroller).not.toBeNull();
    expect(scroller?.classList.contains('scrollbar-none')).toBe(true);
    expect(scroller?.classList.contains('overflow-y-auto')).toBe(true);
  });

  it('keeps the unassigned group without a top divider bar', () => {
    useChatStore.setState({ conversations: [conversation()] });
    renderSidebar();

    const section = document.getElementById('code-unassigned-sessions')?.closest('section');
    expect(section).not.toBeNull();
    expect(section?.classList.contains('border-t')).toBe(false);
    expect(screen.getByRole('region', { name: 'Sem workspace' })).toBe(section);
  });

  it('move o novo agente para o cabeçalho de Workspaces, antes da busca', async () => {
    renderSidebar();

    const plugins = screen.getByRole('button', { name: 'Plugins' });
    const skills = screen.getByRole('button', { name: 'Skills' });
    const workspaces = screen.getByRole('region', { name: 'Workspaces' });
    const newAgent = within(workspaces).getByRole('button', { name: 'Nova sessão' });
    const search = within(workspaces).getByRole('button', { name: 'Pesquisar workspaces' });

    // The action is now an icon in the section header, immediately before search.
    expect(
      newAgent.compareDocumentPosition(search) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(newAgent.className).toContain('size-7');
    expect(newAgent.className).not.toContain('w-full');
    expect(plugins.compareDocumentPosition(skills) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Abrir pasta' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Adicionar sessão do Chat' })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Buscar$/ })).toBeNull();
    await waitFor(() => expect(mocks.listWorkspaces).toHaveBeenCalled());
  });

  it('+ Novo agente no workspace ativo cria a sessão vinculada', async () => {
    mocks.listWorkspaces.mockResolvedValue([workspace()]);
    useUiStore.setState({ activeWorkspaceId: 'ws-1', codeView: 'skills' });
    renderSidebar();

    fireEvent.click(screen.getByRole('button', { name: 'Nova sessão' }));

    // O centro volta para a sessão imediatamente.
    expect(useUiStore.getState().codeView).toBe('session');
    await waitFor(() => expect(mocks.createConversation).toHaveBeenCalledTimes(1));
    expect(mocks.createConversation.mock.calls[0]?.[3]).toBe('code');
    await waitFor(() =>
      expect(mocks.setConversationWorkspace).toHaveBeenCalledWith('c-new', 'ws-1'),
    );
    await waitFor(() => expect(useChatStore.getState().activeId).toBe('c-new'));
    expect(useUiStore.getState().openSessionsByWorkspace['ws-1']).toEqual(['c-new']);
  });

  it('+ Novo agente sem workspace ativo pede uma pasta', async () => {
    const ws = workspace();
    mocks.pickWorkspaceFolder.mockResolvedValue('C:/dev/zylara');
    mocks.addWorkspace.mockResolvedValue(ws);
    mocks.listWorkspaces.mockResolvedValue([ws]);
    renderSidebar();

    fireEvent.click(screen.getByRole('button', { name: 'Nova sessão' }));

    await waitFor(() => expect(mocks.pickWorkspaceFolder).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(useUiStore.getState().activeWorkspaceId).toBe('ws-1'));
  });

  it('Skills abre a página de Skills e marca o item como atual', () => {
    renderSidebar();

    const skills = screen.getByRole('button', { name: 'Skills' });
    expect(skills.getAttribute('aria-current')).toBeNull();

    fireEvent.click(skills);

    expect(useUiStore.getState().codeView).toBe('skills');
    expect(screen.getByRole('button', { name: 'Skills' }).getAttribute('aria-current')).toBe('page');
  });

  it('Plugins abre a página de Plugins no Code e marca o item como atual', () => {
    renderSidebar();

    const plugins = screen.getByRole('button', { name: 'Plugins' });
    expect(plugins.getAttribute('aria-current')).toBeNull();

    fireEvent.click(plugins);

    expect(useUiStore.getState().codeView).toBe('plugins');
    expect(screen.getByRole('button', { name: 'Plugins' }).getAttribute('aria-current')).toBe('page');
  });

  it('esconde Skills quando o painel de skills está desativado nas configurações', () => {
    useAppStore.setState({ settings: settings({ skillsPanelEnabled: false }) });
    renderSidebar();

    expect(screen.queryByRole('button', { name: 'Skills' })).toBeNull();
    // O resto das ações continua disponível.
    expect(screen.getByRole('button', { name: 'Nova sessão' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Plugins' })).toBeTruthy();
  });

});

describe('CodeSidebar — linhas alinhadas à borda esquerda', () => {
  it('keeps workspaces and sessions on the same 12px gutter with inset rows', async () => {
    mocks.listWorkspaces.mockResolvedValue([workspace()]);
    useChatStore.setState({
      conversations: [
        conversation({ id: 'c-1', title: 'Corrigir o build', workspaceId: 'ws-1' }),
      ],
    });
    renderSidebar();
    await screen.findByRole('button', { name: 'zylara-core' });

    const row = screen.getByRole('button', { name: 'Corrigir o build' });
    expect(row.className).toContain('min-w-0');
    expect(row.className).toContain('px-1.5');
    const shell = row.parentElement;
    expect(shell?.className).toContain('ui-sidebar-row');
    expect(shell?.className).toContain('rounded-2xl');
    expect(shell?.className).not.toContain('ml-2');

    const workspaces = screen.getByRole('region', { name: 'Workspaces' });
    expect(workspaces.className).not.toMatch(/(^|\s)(px|pl)-\d/);
    const scroller = workspaces.querySelector('.overflow-y-auto');
    expect(scroller?.classList.contains('scrollbar-none')).toBe(true);
    expect(scroller?.className).not.toMatch(/(^|\s)(px|pl|pr)-\d/);
    expect(workspaces.querySelector('.ml-4')).toBeNull();
    expect(workspaces.querySelector('.pl-1\\.5')).toBeNull();

    const aside = screen.getByRole('complementary', { name: 'Sessões' });
    expect(aside.className).toContain('ui-sidebar');
    expect(row.closest('.px-3')).not.toBeNull();
  });

  it('highlights the active workspace with a soft current tone and the active session with the rail', async () => {
    mocks.listWorkspaces.mockResolvedValue([workspace()]);
    useChatStore.setState({
      conversations: [conversation({ id: 'c-1', title: 'Sessão ativa', workspaceId: 'ws-1' })],
      activeId: 'c-1',
    });
    useUiStore.setState({ activeWorkspaceId: 'ws-1' });
    renderSidebar();

    const workspaceButton = await screen.findByRole('button', { name: 'zylara-core' });
    expect(workspaceButton.getAttribute('aria-current')).toBe('true');
    const workspaceShell = workspaceButton.parentElement;
    expect(workspaceShell?.className).toContain('ui-sidebar-workspace-current');
    // Compact one-line project item with a plain glyph (no tile background/hairline).
    expect(workspaceShell?.className).toContain('h-9');
    expect(workspaceButton.className).toContain('h-8');
    const glyphHost = workspaceButton.querySelector('svg')?.parentElement;
    expect(glyphHost?.className).not.toMatch(/(^|\s)bg-/);
    expect(glyphHost?.className).not.toContain('ring-');
    expect(glyphHost?.className).not.toContain('rounded-');

    // Project card uses the same right-edge hover/focus overlay + scrim as sessions.
    const scrim = workspaceShell?.querySelector('.ui-sidebar-workspace-scrim');
    expect(scrim).not.toBeNull();
    expect(scrim?.getAttribute('aria-hidden')).toBe('true');
    expect(scrim?.className).toContain('pointer-events-none');
    expect(scrim?.className).toContain('w-11');
    expect(scrim?.className).toContain('lg:opacity-0');
    expect(scrim?.className).toContain('lg:group-hover:opacity-100');
    const menuTrigger = screen.getByRole('button', { name: 'Opções do workspace zylara-core' });
    expect(workspaceShell?.contains(menuTrigger)).toBe(true);
    expect(menuTrigger.parentElement?.className).toContain('absolute');
    expect(menuTrigger.className).toContain('lg:opacity-0');
    expect(menuTrigger.className).toContain('lg:group-hover:opacity-100');

    const session = screen.getByRole('button', { name: 'Sessão ativa' });
    expect(session.parentElement?.getAttribute('data-active')).toBe('true');
    expect(session.parentElement?.querySelector('.ui-sidebar-nav-icon')).toBeNull();
  });
});

describe('CodeSidebar — Workspaces reais', () => {
  it('mostra o estado vazio honesto com CTA de abrir pasta', async () => {
    renderSidebar();

    expect(screen.getByRole('heading', { name: 'Workspaces' })).toBeTruthy();
    expect(await screen.findByText('Nenhum workspace aberto')).toBeTruthy();
    expect(
      screen.getByText('Abra uma pasta para o agente ler, editar e rodar comandos.'),
    ).toBeTruthy();

    const cta = screen.getByRole('button', { name: 'Abrir pasta…' });
    mocks.pickWorkspaceFolder.mockResolvedValue('C:/dev/zylara');
    mocks.addWorkspace.mockResolvedValue(workspace());
    mocks.listWorkspaces.mockResolvedValue([workspace()]);
    fireEvent.click(cta);

    await waitFor(() => expect(mocks.pickWorkspaceFolder).toHaveBeenCalledTimes(1));
  });

  it('lista workspaces com nome/branch/estado sujo e contador de sessões', async () => {
    mocks.listWorkspaces.mockResolvedValue([
      workspace(),
      workspace({ id: 'ws-2', name: 'site-institucional', path: 'C:/dev/site', git: null }),
    ]);
    useChatStore.setState({
      conversations: [
        conversation({ id: 'c-1', title: 'Corrigir o build', workspaceId: 'ws-1' }),
        conversation({ id: 'c-2', title: 'Revisar o diff', workspaceId: 'ws-1' }),
      ],
    });

    renderSidebar();

    const core = await screen.findByRole('button', { name: 'zylara-core' });
    expect(core.textContent).toContain('main');
    expect(core.textContent).toContain('2');
    const site = screen.getByRole('button', { name: 'site-institucional' });
    expect(site.textContent).toContain('0');

    // As sessões do workspace aparecem agrupadas sob ele.
    expect(screen.getByRole('button', { name: 'Corrigir o build' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Revisar o diff' })).toBeTruthy();
  });

  it('expande/recolhe as sessões do workspace', async () => {
    mocks.listWorkspaces.mockResolvedValue([workspace()]);
    useChatStore.setState({
      conversations: [conversation({ id: 'c-1', title: 'Corrigir o build', workspaceId: 'ws-1' })],
    });
    renderSidebar();

    expect(await screen.findByRole('button', { name: 'Corrigir o build' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Recolher sessões de zylara-core' }));

    expect(screen.queryByRole('button', { name: 'Corrigir o build' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Expandir sessões de zylara-core' }));
    expect(screen.getByRole('button', { name: 'Corrigir o build' })).toBeTruthy();
  });

  it('mostra o status Em execução na sessão em andamento', async () => {
    mocks.listWorkspaces.mockResolvedValue([workspace()]);
    useChatStore.setState({
      conversations: [
        conversation({ id: 'c-1', title: 'Sessão ativa', workspaceId: 'ws-1' }),
        conversation({ id: 'c-2', title: 'Sessão em execução', workspaceId: 'ws-1' }),
      ],
      activeId: 'c-1',
      streamsByConversation: { 'c-2': streamingState() },
      streaming: null,
    });
    renderSidebar();

    const idle = await screen.findByRole('button', { name: 'Sessão ativa' });
    const running = screen.getByRole('button', { name: 'Sessão em execução' });

    expect(within(idle).queryByText('Em execução')).toBeNull();
    expect(within(running).getByText('Em execução')).toBeTruthy();
    expect(within(running).getByText('Sem mensagens ainda')).toBeTruthy();
  });

  it('mostra prévia, hora e status concluído nas sessões do Code', async () => {
    const today = new Date();
    today.setHours(0, 1, 0, 0);
    mocks.listWorkspaces.mockResolvedValue([workspace()]);
    useChatStore.setState({
      conversations: [
        conversation({
          id: 'c-done',
          title: 'Visão geral do projeto',
          preview: 'App desktop local-first (Tauri 2 +...)',
          lastStatus: 'complete',
          updatedAt: today.getTime(),
          workspaceId: 'ws-1',
        }),
      ],
      activeId: 'c-done',
    });
    renderSidebar();
    await screen.findByRole('button', { name: 'zylara-core' });

    const row = screen.getByRole('button', { name: 'Visão geral do projeto' });
    expect(within(row).getByText('App desktop local-first (Tauri 2 +...)')).toBeTruthy();
    expect(within(row).getByText('Concluída')).toBeTruthy();
    expect(within(row).getByText('00:01')).toBeTruthy();
    expect(within(row).getByTitle('DeepSeek V4.1 Flash')).toBeTruthy();
    expect(row.className).not.toContain('pr-8');
    const shell = row.parentElement;
    const scrim = shell?.querySelector('.bg-linear-to-l');
    expect(scrim).not.toBeNull();
    expect(scrim?.className).toContain('pointer-events-none');
    expect(scrim?.className).toContain('lg:opacity-0');
    expect(scrim?.className).toContain('lg:group-hover:opacity-100');
    const trigger = screen.getByRole('button', { name: 'Opções de Visão geral do projeto' });
    expect(shell?.contains(trigger)).toBe(true);
    expect(trigger.parentElement?.className).toContain('absolute');
    expect(trigger.className).toContain('lg:opacity-0');
    expect(trigger.className).toContain('lg:group-hover:opacity-100');
  });

  it('mostra a ferramenta ativa na linha de atividade da sessão', async () => {
    const assistant: ChatMessage = {
      id: 'assistant-1',
      conversationId: 'c-live',
      role: 'assistant',
      content: '',
      status: 'streaming',
      toolCalls: [
        {
          id: 'tool-1',
          name: 'read_file',
          arguments: JSON.stringify({ path: 'docs/AGENTS.md' }),
          status: 'running',
        },
      ],
      citations: [],
      attachments: [],
      createdAt: 1,
    };
    mocks.listWorkspaces.mockResolvedValue([workspace()]);
    useChatStore.setState({
      conversations: [
        conversation({
          id: 'c-live',
          title: 'Analisando o projeto',
          preview: 'analisa o projeto e me da um r...',
          workspaceId: 'ws-1',
        }),
      ],
      activeId: 'c-live',
      streamsByConversation: {
        'c-live': streamingState({ conversationId: 'c-live', phase: 'tool' }),
      },
      messagesByConversation: { 'c-live': [assistant] },
    });
    renderSidebar();

    const row = await screen.findByRole('button', { name: 'Analisando o projeto' });
    expect(within(row).getByText(/docs\/AGENTS\.md/)).toBeTruthy();
    expect(within(row).queryByText('analisa o projeto e me da um r...')).toBeNull();
    expect(within(row).getByText('Em execução')).toBeTruthy();
  });

  it('destaca o workspace ativo e marca pasta não confiável como Leitura', async () => {
    mocks.listWorkspaces.mockResolvedValue([workspace({ trusted: false })]);
    useUiStore.setState({ activeWorkspaceId: 'ws-1' });
    renderSidebar();

    const row = await screen.findByRole('button', { name: 'zylara-core' });
    expect(row.getAttribute('aria-current')).toBe('true');
    expect(row.textContent).toContain('Leitura');
  });

  it('sessões sem workspace ficam no grupo "Sem workspace"', async () => {
    mocks.listWorkspaces.mockResolvedValue([workspace()]);
    useChatStore.setState({
      conversations: [conversation({ id: 'c-1', title: 'Sessão órfã', workspaceId: null })],
    });
    renderSidebar();

    expect(await screen.findByRole('heading', { name: 'Sem workspace' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Sessão órfã' })).toBeTruthy();
  });

  it('cria uma sessão no grupo "Sem workspace" pelo botão +', async () => {
    mocks.listWorkspaces.mockResolvedValue([workspace()]);
    useUiStore.setState({ activeWorkspaceId: 'ws-1', codeView: 'skills' });
    useChatStore.setState({
      conversations: [conversation({ id: 'c-1', title: 'Sessão órfã', workspaceId: null })],
    });
    renderSidebar();

    fireEvent.click(await screen.findByRole('button', { name: 'Nova sessão sem workspace' }));

    await waitFor(() => expect(mocks.createConversation).toHaveBeenCalledTimes(1));
    expect(mocks.createConversation.mock.calls[0]?.[3]).toBe('code');
    expect(mocks.setConversationWorkspace).not.toHaveBeenCalled();
    await waitFor(() => expect(useChatStore.getState().activeId).toBe('c-new'));
    expect(useUiStore.getState().activeWorkspaceId).toBeNull();
    expect(useUiStore.getState().codeView).toBe('session');
    expect(useUiStore.getState().openSessionsByWorkspace.__sem_workspace__).toEqual(['c-new']);
  });

  it('recolhe e expande o grupo "Sem workspace"', async () => {
    mocks.listWorkspaces.mockResolvedValue([workspace()]);
    useChatStore.setState({
      conversations: [conversation({ id: 'c-1', title: 'Sessão órfã', workspaceId: null })],
    });
    renderSidebar();

    expect(await screen.findByRole('heading', { name: 'Sem workspace' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Sessão órfã' })).toBeTruthy();

    const collapse = screen.getByRole('button', { name: 'Recolher sessões sem workspace' });
    expect(collapse.getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(collapse);

    expect(screen.queryByRole('button', { name: 'Sessão órfã' })).toBeNull();
    const expand = screen.getByRole('button', { name: 'Expandir sessões sem workspace' });
    expect(expand.getAttribute('aria-expanded')).toBe('false');

    fireEvent.click(expand);
    expect(screen.getByRole('button', { name: 'Sessão órfã' })).toBeTruthy();
  });

  it('esconde o grupo "Sem workspace" quando não há sessões órfãs', async () => {
    mocks.listWorkspaces.mockResolvedValue([workspace()]);
    useChatStore.setState({
      conversations: [conversation({ id: 'c-1', title: 'Sessão do workspace', workspaceId: 'ws-1' })],
    });
    renderSidebar();

    await screen.findByRole('button', { name: 'Sessão do workspace' });
    expect(screen.queryByRole('heading', { name: 'Sem workspace' })).toBeNull();
    expect(screen.queryByText(/Nenhuma sessão sem workspace/)).toBeNull();
  });

  it('pesquisa workspaces por nome/caminho e sessão com filtro real', async () => {
    mocks.listWorkspaces.mockResolvedValue([
      workspace(),
      workspace({ id: 'ws-2', name: 'Site Hyska', path: 'C:/dev/hyska', git: null }),
    ]);
    renderSidebar();
    await screen.findByRole('button', { name: 'zylara-core' });

    fireEvent.click(screen.getByRole('button', { name: 'Pesquisar workspaces' }));
    fireEvent.change(screen.getByRole('textbox', { name: /Pesquisar workspaces/ }), {
      target: { value: 'hyska' },
    });

    expect(screen.queryByRole('button', { name: 'zylara-core' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Site Hyska' })).toBeTruthy();
    expect(screen.getByText('1 de 2 workspaces')).toBeTruthy();
  });

  it('filtra por "Com git" e limpa os filtros depois', async () => {
    mocks.listWorkspaces.mockResolvedValue([
      workspace(),
      workspace({ id: 'ws-2', name: 'Site Hyska', path: 'C:/dev/hyska', git: null }),
    ]);
    renderSidebar();
    await screen.findByRole('button', { name: 'zylara-core' });

    openMenu(screen.getByRole('button', { name: 'Filtrar workspaces' }));
    fireEvent.click(await screen.findByRole('menuitemradio', { name: 'Com git' }));

    expect(screen.getByRole('button', { name: 'zylara-core' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Site Hyska' })).toBeNull();

    openMenu(screen.getByRole('button', { name: 'Filtrar workspaces' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Limpar filtros' }));
    expect(await screen.findByRole('button', { name: 'Site Hyska' })).toBeTruthy();
  });

  it('"Adicionar workspace" abre o seletor nativo de pasta', async () => {
    mocks.pickWorkspaceFolder.mockResolvedValue(null);
    renderSidebar();

    fireEvent.click(screen.getByRole('button', { name: 'Adicionar workspace' }));
    await waitFor(() => expect(mocks.pickWorkspaceFolder).toHaveBeenCalledTimes(1));
  });

  it('abre a conversa ao clicar na sessão e registra a aba do workspace', async () => {
    mocks.listWorkspaces.mockResolvedValue([workspace()]);
    useChatStore.setState({
      conversations: [conversation({ id: 'c-1', title: 'Corrigir o build', workspaceId: 'ws-1' })],
    });
    useUiStore.setState({ codeView: 'skills', activeWorkspaceId: 'ws-1' });

    renderSidebar();
    await screen.findByRole('button', { name: 'Corrigir o build' });
    fireEvent.click(screen.getByRole('button', { name: 'Corrigir o build' }));

    expect(useUiStore.getState().codeView).toBe('session');
    await waitFor(() => expect(mocks.getConversation).toHaveBeenCalledWith('c-1'));
    await waitFor(() => expect(useChatStore.getState().activeId).toBe('c-1'));
    expect(useUiStore.getState().openSessionsByWorkspace['ws-1']).toEqual(['c-1']);
  });

  it('shows the subagent control and live count on a Code session row', async () => {
    mocks.listWorkspaces.mockResolvedValue([workspace()]);
    const subagents = Object.fromEntries(
      [1, 2, 3, 4].map((index) => [
        `task-${index}`,
        {
          taskCallId: `task-${index}`,
          conversationId: `child-${index}`,
          subagentType: 'general',
          description: `task ${index}`,
          prompt: 'work',
          providerId: 'opencode-go',
          modelId: 'deepseek-v4.1-flash',
          status: 'running',
          startedAt: index,
          steps: index,
          text: '',
          reasoning: '',
          trace: [],
          toolCalls: [],
        },
      ]),
    ) as StreamingState['subagents'];
    useChatStore.setState({
      conversations: [
        conversation({ id: 'c-1', title: 'Sessão com subagentes', workspaceId: 'ws-1' }),
      ],
      streamsByConversation: { 'c-1': streamingState({ conversationId: 'c-1', subagents }) },
    });
    useUiStore.setState({ activeWorkspaceId: 'ws-1', codeView: 'session' });

    renderSidebar();
    const toggle = await screen.findByRole('button', { name: 'Mostrar subagentes' });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(toggle.parentElement?.firstElementChild).toBe(toggle);
    expect(toggle.className).toContain('shrink-0');
    expect(toggle.className).not.toContain('absolute');
    expect(
      within(toggle.parentElement as HTMLElement).getByTitle('Subagentes em execução · 4')
        .textContent,
    ).toBe('4');
  });

  it('counts only running subagents in the Code session badge', async () => {
    mocks.listWorkspaces.mockResolvedValue([workspace()]);
    useChatStore.setState({
      conversations: [
        conversation({ id: 'c-1', title: 'Sessão com subagentes', workspaceId: 'ws-1' }),
      ],
      streamsByConversation: {
        'c-1': streamingState({
          conversationId: 'c-1',
          subagents: {
            'task-1': liveSubagent('task-1', 'running'),
            'task-2': liveSubagent('task-2', 'done'),
            'task-3': liveSubagent('task-3', 'error'),
            'task-4': liveSubagent('task-4', 'cancelled'),
          },
        }),
      },
    });
    useUiStore.setState({ activeWorkspaceId: 'ws-1', codeView: 'session' });

    renderSidebar();
    const toggle = await screen.findByRole('button', { name: 'Mostrar subagentes' });
    expect(
      within(toggle.parentElement as HTMLElement).getByTitle('Subagentes em execução · 1')
        .textContent,
    ).toBe('1');
  });

  it('hides the badge when no Code subagent is running but keeps the toggle', async () => {
    mocks.listWorkspaces.mockResolvedValue([workspace()]);
    useChatStore.setState({
      conversations: [
        conversation({ id: 'c-1', title: 'Sessão com subagentes', workspaceId: 'ws-1' }),
      ],
      streamsByConversation: {
        'c-1': streamingState({
          conversationId: 'c-1',
          subagents: {
            'task-1': liveSubagent('task-1', 'done'),
            'task-2': liveSubagent('task-2', 'cancelled'),
          },
        }),
      },
    });
    useUiStore.setState({ activeWorkspaceId: 'ws-1', codeView: 'session' });

    renderSidebar();
    const toggle = await screen.findByRole('button', { name: 'Mostrar subagentes' });
    expect(
      within(toggle.parentElement as HTMLElement).queryByTitle(/Subagentes em execução/),
    ).toBeNull();
  });

  it('hides the subagent control when the Code session has no subagents', async () => {
    mocks.listWorkspaces.mockResolvedValue([workspace()]);
    useChatStore.setState({
      conversations: [
        conversation({ id: 'c-1', title: 'Sessão sem subagentes', workspaceId: 'ws-1' }),
      ],
    });
    useUiStore.setState({ activeWorkspaceId: 'ws-1', codeView: 'session' });

    renderSidebar();

    await screen.findByRole('button', { name: 'Sessão sem subagentes' });
    await waitFor(() => expect(mocks.listSubagentConversations).toHaveBeenCalledWith('c-1'));
    expect(screen.queryByRole('button', { name: 'Mostrar subagentes' })).toBeNull();
    expect(document.querySelector('[aria-controls^="code-session-subagents-"]')).toBeNull();
  });

  it('mostra erro de listagem com ação de tentar novamente', async () => {
    mocks.listWorkspaces.mockRejectedValueOnce(new Error('backend offline'));
    renderSidebar();

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Não foi possível carregar os workspaces');
    expect(alert.textContent).toContain('backend offline');

    mocks.listWorkspaces.mockResolvedValue([workspace()]);
    fireEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }));

    await waitFor(() => expect(screen.getByRole('button', { name: 'zylara-core' })).toBeTruthy());
  });
});

describe('CodeSidebar — limite de sessões por workspace', () => {
  it('mostra 10 sessões e carrega o restante pelo botão do grupo', async () => {
    mocks.listWorkspaces.mockResolvedValue([workspace()]);
    useChatStore.setState({ conversations: codeSessions(14) });
    renderSidebar();

    expect(await screen.findByRole('button', { name: 'Sessão 1' })).toBeTruthy();
    expect(screen.queryAllByRole('button', { name: /^Sessão \d+$/ })).toHaveLength(10);
    expect(screen.queryByRole('button', { name: 'Sessão 11' })).toBeNull();
    // The header badge keeps showing the whole workspace count.
    expect(screen.getByRole('button', { name: 'zylara-core' }).textContent).toContain('14');

    fireEvent.click(screen.getByRole('button', { name: 'Mostrar mais 4 sessões' }));

    expect(screen.queryAllByRole('button', { name: /^Sessão \d+$/ })).toHaveLength(14);
    expect(screen.getByRole('button', { name: 'Sessão 14' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Mostrar mais/ })).toBeNull();
    // The control unmounts on the last page, so focus stays inside the group.
    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: 'Recolher sessões de zylara-core' }),
    );
  });

  it('revela a sessão ativa mesmo quando ela está fora da primeira página', async () => {
    mocks.listWorkspaces.mockResolvedValue([workspace()]);
    useChatStore.setState({ conversations: codeSessions(16), activeId: 'c-13' });
    renderSidebar();

    const active = await screen.findByRole('button', { name: 'Sessão 13' });
    expect(active.getAttribute('aria-current')).toBe('true');
    expect(screen.queryAllByRole('button', { name: /^Sessão \d+$/ })).toHaveLength(13);

    fireEvent.click(screen.getByRole('button', { name: 'Mostrar mais 3 sessões' }));

    expect(screen.queryAllByRole('button', { name: /^Sessão \d+$/ })).toHaveLength(16);
  });

  it('a busca mostra todas as sessões do workspace, sem o limite de 10', async () => {
    mocks.listWorkspaces.mockResolvedValue([workspace()]);
    useChatStore.setState({ conversations: codeSessions(14) });
    renderSidebar();
    await screen.findByRole('button', { name: 'Sessão 1' });

    fireEvent.click(screen.getByRole('button', { name: 'Pesquisar workspaces' }));
    fireEvent.change(screen.getByRole('textbox', { name: /Pesquisar workspaces/ }), {
      target: { value: 'zylara' },
    });

    expect(screen.queryAllByRole('button', { name: /^Sessão \d+$/ })).toHaveLength(14);
    expect(screen.queryByRole('button', { name: /Mostrar mais/ })).toBeNull();
  });

  it('reordenar com o limite ativo persiste a ordem completa do grupo', async () => {
    mocks.listWorkspaces.mockResolvedValue([workspace()]);
    useChatStore.setState({ conversations: codeSessions(12) });
    renderSidebar();

    await screen.findByRole('button', { name: 'Sessão 1' });
    // The sidebar remounts once while the workspaces finish loading: re-query the live row.
    const first = screen.getByRole('button', { name: 'Sessão 1' });
    fireEvent.keyDown(first, { key: 'ArrowDown', altKey: true });

    await waitFor(() => expect(mocks.reorderConversations).toHaveBeenCalledTimes(1));
    const ids = mocks.reorderConversations.mock.calls[0]?.[0] as string[];
    expect(ids).toHaveLength(12);
    expect(ids.slice(0, 3)).toEqual(['c-2', 'c-1', 'c-3']);
  });
});

describe('CodeSidebar — menu do workspace', () => {
  async function renderWithWorkspace(): Promise<Workspace> {
    const ws = workspace();
    mocks.listWorkspaces.mockResolvedValue([ws]);
    renderSidebar();
    await screen.findByRole('button', { name: 'zylara-core' });
    return ws;
  }

  it('cria uma sessão no workspace pelo menu', async () => {
    await renderWithWorkspace();

    openMenu(screen.getByRole('button', { name: 'Opções do workspace zylara-core' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Nova sessão' }));

    await waitFor(() => expect(mocks.createConversation).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(mocks.setConversationWorkspace).toHaveBeenCalledWith('c-new', 'ws-1'),
    );
  });

  it('abre um terminal no workspace sem abrir uma sessão', async () => {
    await renderWithWorkspace();

    openMenu(screen.getByRole('button', { name: 'Opções do workspace zylara-core' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Abrir terminal' }));

    await waitFor(() => expect(terminalOpen.openWorkspaceTerminal).toHaveBeenCalledWith('ws-1'));
    expect(mocks.createConversation).not.toHaveBeenCalled();
  });

  it('abre a pasta no Explorer', async () => {
    await renderWithWorkspace();

    openMenu(screen.getByRole('button', { name: 'Opções do workspace zylara-core' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Abrir no Explorer' }));

    await waitFor(() => expect(mocks.openWorkspaceInExplorer).toHaveBeenCalledWith('ws-1'));
  });

  it('copia o caminho do workspace', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });
    await renderWithWorkspace();

    openMenu(screen.getByRole('button', { name: 'Opções do workspace zylara-core' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Copiar caminho' }));

    await waitFor(() => expect(writeText).toHaveBeenCalledWith('C:/dev/zylara'));
  });

  it('edits the project name and icon from the context menu dialog', async () => {
    const icon = 'data:image/png;base64,iVBORw0KGgo=';
    mocks.pickWorkspaceIcon.mockResolvedValue(icon);
    mocks.updateWorkspace.mockResolvedValue(workspace({ name: 'core', icon }));
    await renderWithWorkspace();

    openMenu(screen.getByRole('button', { name: 'Opções do workspace zylara-core' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Editar projeto' }));

    const dialog = await screen.findByRole('dialog', { name: 'Editar projeto' });
    const input = within(dialog).getByRole('textbox', { name: 'Nome do projeto' });
    fireEvent.change(input, { target: { value: 'core' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Escolher imagem' }));
    await waitFor(() => expect(mocks.pickWorkspaceIcon).toHaveBeenCalledTimes(1));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Salvar' }));

    await waitFor(() => expect(mocks.updateWorkspace).toHaveBeenCalledWith('ws-1', 'core', icon));
  });

  it('renders the stored project icon before the workspace name', async () => {
    const icon = 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=';
    mocks.listWorkspaces.mockResolvedValue([workspace({ icon })]);
    renderSidebar();

    const row = await screen.findByRole('button', { name: 'zylara-core' });
    expect(row.querySelector('img')?.getAttribute('src')).toBe(icon);
  });

  it('removes the project icon and saves the name', async () => {
    const icon = 'data:image/png;base64,iVBORw0KGgo=';
    mocks.listWorkspaces.mockResolvedValue([workspace({ icon })]);
    mocks.updateWorkspace.mockResolvedValue(workspace({ icon: null }));
    renderSidebar();
    await screen.findByRole('button', { name: 'zylara-core' });

    openMenu(screen.getByRole('button', { name: 'Opções do workspace zylara-core' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Editar projeto' }));
    const dialog = await screen.findByRole('dialog', { name: 'Editar projeto' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remover ícone' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Salvar' }));

    await waitFor(() =>
      expect(mocks.updateWorkspace).toHaveBeenCalledWith('ws-1', 'zylara-core', null),
    );
  });

  it('remove do Zylara com confirmação, avisando que a pasta não é apagada', async () => {
    mocks.removeWorkspace.mockResolvedValue(undefined);
    await renderWithWorkspace();

    openMenu(screen.getByRole('button', { name: 'Opções do workspace zylara-core' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Remover do Zylara' }));

    const dialog = await screen.findByRole('dialog', { name: 'Remover workspace do Zylara?' });
    expect(dialog.textContent).toContain('não será apagada');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remover' }));

    await waitFor(() => expect(mocks.removeWorkspace).toHaveBeenCalledWith('ws-1'));
  });
});

describe('CodeSidebar — rodapé', () => {
  it('abre Configurações sem exibir a versão no rodapé', () => {
    renderSidebar();

    expect(screen.getByRole('button', { name: 'Modo do aplicativo' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Configurações/ }));

    expect(useUiStore.getState().settingsOpen).toBe(true);
  });

  it('fecha o drawer compacto depois das ações', async () => {
    window.matchMedia = matchMediaReturning(true);
    const onClose = vi.fn();
    mocks.listWorkspaces.mockResolvedValue([workspace()]);
    useChatStore.setState({
      conversations: [conversation({ id: 'c-1', title: 'Sessão compacta', workspaceId: 'ws-1' })],
    });

    renderSidebar(onClose);

    fireEvent.click(screen.getByRole('button', { name: 'Sessão compacta' }));
    expect(onClose).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Skills' }));
    expect(onClose).toHaveBeenCalledTimes(2);

    fireEvent.click(screen.getByRole('button', { name: /Configurações/ }));
    expect(onClose).toHaveBeenCalledTimes(3);

    // O drawer só existe quando o AppShell passa onClose.
    expect(screen.getByRole('button', { name: 'Fechar barra lateral' })).toBeTruthy();
  });
});

describe('CodeSidebar — ações da sessão', () => {
  function seedSession(overrides: Partial<Conversation> = {}): Conversation {
    const item = conversation({ id: 'c-1', title: 'Sessão antiga', workspaceId: 'ws-1', ...overrides });
    useChatStore.setState({ conversations: [item], activeId: 'c-1' });
    mocks.listWorkspaces.mockResolvedValue([workspace()]);
    return item;
  }

  it('fixa a sessão pelo menu de ações', async () => {
    seedSession();
    mocks.setConversationPinned.mockResolvedValue(conversation({ id: 'c-1', pinned: true }));
    renderSidebar();
    await screen.findByRole('button', { name: 'zylara-core' });

    openMenu(await screen.findByRole('button', { name: 'Opções de Sessão antiga' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Fixar' }));

    await waitFor(() => expect(mocks.setConversationPinned).toHaveBeenCalledWith('c-1', true));
  });

  it('renomeia a sessão pelo menu de ações', async () => {
    seedSession();
    mocks.renameConversation.mockResolvedValue(conversation({ id: 'c-1', title: 'Sessão nova' }));
    renderSidebar();
    await screen.findByRole('button', { name: 'zylara-core' });

    openMenu(await screen.findByRole('button', { name: 'Opções de Sessão antiga' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Renomear' }));

    const input = await screen.findByRole('textbox', { name: 'Renomear sessão' });
    fireEvent.change(input, { target: { value: 'Sessão nova' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));

    await waitFor(() => expect(mocks.renameConversation).toHaveBeenCalledWith('c-1', 'Sessão nova'));
  });

  it('exporta a conversa pelo menu de ações', async () => {
    seedSession();
    mocks.exportConversation.mockResolvedValue('C:/exports/sessao.md');
    renderSidebar();
    await screen.findByRole('button', { name: 'zylara-core' });

    openMenu(await screen.findByRole('button', { name: 'Opções de Sessão antiga' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Exportar' }));

    await waitFor(() =>
      expect(mocks.exportConversation).toHaveBeenCalledWith('c-1', 'markdown'),
    );
  });

  it('remove uma sessão compartilhada do Code pelo menu', async () => {
    seedSession({ codeLinked: true });
    renderSidebar();
    await screen.findByRole('button', { name: 'zylara-core' });

    openMenu(await screen.findByRole('button', { name: 'Opções de Sessão antiga' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Remover do Code' }));

    await waitFor(() =>
      expect(mocks.setConversationCodeLinked).toHaveBeenCalledWith('c-1', false),
    );
  });

  it('exclui a conversa com confirmação', async () => {
    seedSession();
    mocks.deleteConversation.mockResolvedValue(undefined);
    renderSidebar();
    await screen.findByRole('button', { name: 'zylara-core' });

    openMenu(await screen.findByRole('button', { name: 'Opções de Sessão antiga' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Excluir' }));

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Excluir conversa')).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Excluir' }));

    await waitFor(() => expect(mocks.deleteConversation).toHaveBeenCalledWith('c-1'));
  });
});

describe('CodeSidebar — reordenação por teclado', () => {
  it('move o workspace e persiste a ordem', async () => {
    mocks.listWorkspaces.mockResolvedValue([
      workspace({ id: 'ws-1', name: 'zylara-core', path: 'C:/dev/zylara', lastOpenedAt: 20 }),
      workspace({
        id: 'ws-2',
        name: 'site',
        path: 'C:/dev/site',
        lastOpenedAt: 10,
        git: null,
      }),
    ]);
    mocks.reorderWorkspaces.mockResolvedValue(undefined);
    renderSidebar();

    const button = await screen.findByRole('button', { name: 'zylara-core' });
    fireEvent.keyDown(button, { key: 'ArrowDown', altKey: true });

    await waitFor(() =>
      expect(mocks.reorderWorkspaces).toHaveBeenCalledWith(['ws-2', 'ws-1']),
    );
  });

  it('não reordena enquanto a busca de workspaces está ativa', async () => {
    mocks.listWorkspaces.mockResolvedValue([
      workspace({ id: 'ws-1', name: 'zylara-core', path: 'C:/dev/zylara', lastOpenedAt: 20 }),
      workspace({ id: 'ws-2', name: 'site', path: 'C:/dev/site', lastOpenedAt: 10, git: null }),
    ]);
    renderSidebar();
    await screen.findByRole('button', { name: 'zylara-core' });

    fireEvent.click(screen.getByRole('button', { name: 'Pesquisar workspaces' }));
    fireEvent.change(screen.getByRole('textbox', { name: /Pesquisar workspaces/ }), {
      target: { value: 'C:/dev' },
    });

    fireEvent.keyDown(screen.getByRole('button', { name: 'zylara-core' }), {
      key: 'ArrowDown',
      altKey: true,
    });

    expect(mocks.reorderWorkspaces).not.toHaveBeenCalled();
  });
});

describe('CodeSidebar — estado de expansão persistido', () => {
  it('mantém o grupo do workspace recolhido depois de reabrir o app', async () => {
    mocks.listWorkspaces.mockResolvedValue([workspace()]);
    useChatStore.setState({
      conversations: [conversation({ id: 'c-1', title: 'Corrigir o build', workspaceId: 'ws-1' })],
    });
    const view = renderSidebar();

    expect(await screen.findByRole('button', { name: 'Corrigir o build' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Recolher sessões de zylara-core' }));

    const stored = JSON.parse(window.localStorage.getItem('zylara.ui') ?? '{}') as {
      state?: { codeWorkspaceCollapsedById?: Record<string, boolean> };
    };
    expect(stored.state?.codeWorkspaceCollapsedById?.['ws-1']).toBe(true);

    await useUiStore.persist.rehydrate();
    view.unmount();
    renderSidebar();

    expect(
      await screen.findByRole('button', { name: 'Expandir sessões de zylara-core' }),
    ).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Corrigir o build' })).toBeNull();
  });

  it('mantém o grupo "Sem workspace" recolhido depois de reabrir o app', async () => {
    mocks.listWorkspaces.mockResolvedValue([workspace()]);
    useChatStore.setState({
      conversations: [conversation({ id: 'c-1', title: 'Sessão órfã', workspaceId: null })],
    });
    const view = renderSidebar();

    expect(await screen.findByRole('button', { name: 'Sessão órfã' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Recolher sessões sem workspace' }));

    await useUiStore.persist.rehydrate();
    view.unmount();
    renderSidebar();

    const expand = await screen.findByRole('button', {
      name: 'Expandir sessões sem workspace',
    });
    expect(expand.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('button', { name: 'Sessão órfã' })).toBeNull();
  });

  it('restaura as sessões reveladas pelo "mostrar mais" depois de reabrir o app', async () => {
    mocks.listWorkspaces.mockResolvedValue([workspace()]);
    useChatStore.setState({ conversations: codeSessions(14) });
    const view = renderSidebar();

    expect(await screen.findByRole('button', { name: 'Sessão 1' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Mostrar mais 4 sessões' }));
    expect(screen.queryAllByRole('button', { name: /^Sessão \d+$/ })).toHaveLength(14);

    await useUiStore.persist.rehydrate();
    view.unmount();
    renderSidebar();

    expect(await screen.findByRole('button', { name: 'Sessão 14' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Mostrar mais/ })).toBeNull();
  });
});

describe('CodeSidebar — footer layout selector', () => {
  it('replaces the version indicator with the layout selector on the settings row', () => {
    useAppStore.setState({ appInfo: { ...appInfo(), version: '9.9.9' } });
    useUiStore.setState({ enabledLayouts: { chat: true, code: true, agent: true } });
    renderSidebar();

    const settings = screen.getByRole('button', { name: 'Configurações' });
    const selector = screen.getByRole('button', { name: 'Modo do aplicativo' });
    expect(settings.compareDocumentPosition(selector) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(document.body.textContent).not.toContain('v9.9.9');
  });
});

describe('CodeSidebar — compact activity bar', () => {
  it('hides the controls moved to the rail while the classic layout is off', () => {
    useAppStore.setState({ settings: settings({ legacyLayoutEnabled: false }) });
    renderSidebar();

    // Only the compact New session icon remains in the sidebar header area.
    expect(screen.getByRole('button', { name: 'Nova sessão' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Alternar barra lateral' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Plugins' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Skills' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Configurações' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Modo do aplicativo' })).toBeNull();
  });

  it('keeps the workspaces section without a divider above it when the rail owns the top', () => {
    useAppStore.setState({ settings: settings({ legacyLayoutEnabled: false }) });
    renderSidebar();

    const workspaces = screen.getByRole('region', { name: 'Workspaces' });
    expect(workspaces.className).not.toContain('border-t');
    expect(workspaces.parentElement?.className).not.toContain('mt-1.5');
    expect(workspaces.closest('.px-3')).not.toBeNull();
  });

  it('adds breathing space above the workspaces section in the classic layout', () => {
    useAppStore.setState({ settings: settings({ legacyLayoutEnabled: true }) });
    renderSidebar();

    const workspaces = screen.getByRole('region', { name: 'Workspaces' });
    expect(workspaces.className).not.toContain('border-t');
    expect(workspaces.parentElement?.className).toContain('mt-1.5');
    // The settings row still owns the footer in the classic layout.
    expect(screen.getByRole('button', { name: /Configurações/ })).toBeTruthy();
  });

  it('does not render an empty footer box when the rail owns the settings controls', () => {
    useAppStore.setState({ settings: settings({ legacyLayoutEnabled: false }) });
    renderSidebar();

    const aside = screen.getByRole('complementary', { name: 'Sessões' });
    expect(aside.querySelector('.ui-sidebar-footer')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Configurações' })).toBeNull();
  });
});

describe('CodeSidebar — agentes em execução', () => {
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

  function agentConversation(overrides: Partial<Conversation> = {}): Conversation {
    return conversation({
      id: 'conv-agent',
      title: 'Plano trimestral',
      mode: 'agent',
      agentId: 'agent-1',
      ...overrides,
    });
  }

  function seedRunningAgent(overrides: Partial<Agent> = {}): Agent {
    const seeded = agent(overrides);
    useAgentStore.setState({ agentsById: { [seeded.id]: seeded }, orderedIds: [seeded.id] });
    return seeded;
  }

  function agentStream(conversationId = 'conv-agent'): StreamingState {
    return streamingState({ conversationId });
  }

  it('mostra apenas o ícone animado do agente abaixo do título Workspaces', async () => {
    mocks.listWorkspaces.mockResolvedValue([workspace()]);
    seedRunningAgent();
    useChatStore.setState({
      conversations: [agentConversation()],
      streamsByConversation: { 'conv-agent': agentStream() },
    });
    renderSidebar();

    const button = await screen.findByRole('button', { name: 'Abrir Atlas (em execução)' });
    // A faixa é só ícone: o nome fica no rótulo/título, não como texto visível.
    expect(screen.queryByText('Atlas')).toBeNull();
    expect(button.getAttribute('title')).toBe('Atlas');
    const avatar = button.querySelector('[data-activity="running"]');
    expect(avatar?.className).toContain('agent-avatar-running');
    expect(avatar?.className).toContain('size-7');

    const group = screen.getByRole('group', { name: 'Agentes em execução' });
    const heading = document.getElementById('code-workspaces-heading');
    expect(heading).not.toBeNull();
    expect(
      (heading as HTMLElement).compareDocumentPosition(group) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(group.closest('section')?.getAttribute('aria-labelledby')).toBe(
      'code-workspaces-heading',
    );
    const firstWorkspace = await screen.findByRole('button', { name: 'zylara-core' });
    expect(
      group.compareDocumentPosition(firstWorkspace) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('não mostra a faixa quando nenhum agente está rodando', async () => {
    seedRunningAgent();
    useChatStore.setState({ conversations: [agentConversation()] });
    renderSidebar();

    await waitFor(() => expect(mocks.listActiveTurns).toHaveBeenCalled());
    expect(screen.queryByRole('group', { name: 'Agentes em execução' })).toBeNull();
  });

  it('mostra o agente com turno em segundo plano vindo de listActiveTurns', async () => {
    seedRunningAgent();
    useChatStore.setState({ conversations: [agentConversation()] });
    mocks.listActiveTurns.mockResolvedValue([
      { turnId: 'turn-bg', conversationId: 'conv-agent', startedAt: 1 },
    ]);
    renderSidebar();

    expect(
      await screen.findByRole('button', { name: 'Abrir Atlas (em execução)' }),
    ).toBeTruthy();
  });

  it('clicar no ícone abre o agente no layout Agentes', async () => {
    seedRunningAgent();
    useChatStore.setState({
      conversations: [agentConversation()],
      streamsByConversation: { 'conv-agent': agentStream() },
    });
    const openConversation = vi
      .spyOn(useChatStore.getState(), 'openConversation')
      .mockResolvedValue(undefined);
    renderSidebar();

    fireEvent.click(await screen.findByRole('button', { name: 'Abrir Atlas (em execução)' }));

    expect(useUiStore.getState().layoutMode).toBe('agent');
    expect(useUiStore.getState().activeAgentId).toBe('agent-1');
    expect(useUiStore.getState().activeChannelId).toBeNull();
    expect(openConversation).toHaveBeenCalledWith('conv-agent');
    openConversation.mockRestore();
  });

  it('oculta a faixa quando o layout Agentes está desativado', () => {
    seedRunningAgent();
    useChatStore.setState({
      conversations: [agentConversation()],
      streamsByConversation: { 'conv-agent': agentStream() },
    });
    useUiStore.setState({ enabledLayouts: { chat: true, code: true, agent: false } });
    renderSidebar();

    expect(screen.queryByRole('group', { name: 'Agentes em execução' })).toBeNull();
  });

  it('fecha o drawer compacto ao abrir o agente pelo ícone', async () => {
    window.matchMedia = matchMediaReturning(true);
    seedRunningAgent();
    useChatStore.setState({
      conversations: [agentConversation()],
      streamsByConversation: { 'conv-agent': agentStream() },
    });
    const openConversation = vi
      .spyOn(useChatStore.getState(), 'openConversation')
      .mockResolvedValue(undefined);
    const onClose = vi.fn();
    renderSidebar(onClose);

    fireEvent.click(await screen.findByRole('button', { name: 'Abrir Atlas (em execução)' }));

    expect(onClose).toHaveBeenCalledTimes(1);
    openConversation.mockRestore();
  });
});
