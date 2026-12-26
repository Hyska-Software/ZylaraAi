// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

const mocks = vi.hoisted(() => ({
  listAgentRoutines: vi.fn(),
  listAgentRoutineRuns: vi.fn(),
  listAgentChannels: vi.fn(),
  updateAgent: vi.fn(),
  computerPreview: vi.fn(),
  dockerPullImage: vi.fn(),
  dockerStartDaemon: vi.fn(),
  browserSessionStatus: vi.fn(),
  browserFrame: vi.fn(),
  browserStartStream: vi.fn(),
  browserStopStream: vi.fn(),
  browserHumanInput: vi.fn(),
  computerControlStatus: vi.fn(),
  computerLiveState: vi.fn(),
  computerStartLocalStream: vi.fn(),
  computerStopLocalStream: vi.fn(),
  computerTakeControl: vi.fn(),
  setComputerPaused: vi.fn(),
  setComputerMode: vi.fn(),
  browserTakeControl: vi.fn(),
  browserClickAt: vi.fn(),
  browserPressKey: vi.fn(),
  browserInsertText: vi.fn(),
  releaseComputerControl: vi.fn(),
  getAgentUsage: vi.fn(),
  listAgentTasks: vi.fn(),
  listComputerActions: vi.fn(),
  listAgentMemories: vi.fn(),
  controlEvent: null as null | ((event: { conversationId: string; paused: boolean; takenOver: boolean; target: string; generation: string | null }) => void),
}));

vi.mock('@/lib/api', () => ({ api: mocks }));
vi.mock('./useComputerControlEvents', () => ({
  useComputerControlEvents: (_conversation: string | null, callback: typeof mocks.controlEvent) => { mocks.controlEvent = callback; },
}));
vi.mock('sonner', () => ({
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), info: vi.fn() }),
}));

import { useAgentStore, useAppStore, useUiStore, SIDE_PANEL_WIDTH_DEFAULT } from '@/lib/store';
import type { Agent, AgentInput, AgentRoutine } from '@/lib/types';
import { AgentPanel } from './AgentPanel';
import { AgentPanelBrowser } from './AgentPanelBrowser';
import { AgentPanelData } from './AgentPanelData';
import { AgentPanelRoutines } from './AgentPanelRoutines';
import { AgentPanelScreen } from './AgentPanelScreen';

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
  threadCount: 0,
  lastActiveAt: null,
};

const context = {
  agent,
  conversation: null,
  openThread: vi.fn(),
  onEdit: vi.fn(),
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.computerPreview.mockReset().mockResolvedValue(null);
  mocks.computerControlStatus.mockReset();
  mocks.setComputerPaused.mockReset();
  mocks.setComputerMode.mockReset();
  mocks.listAgentRoutines.mockResolvedValue([]);
  mocks.listAgentRoutineRuns.mockResolvedValue([]);
  mocks.listAgentChannels.mockResolvedValue([]);
  mocks.getAgentUsage.mockResolvedValue(null);
  mocks.listAgentTasks.mockResolvedValue([]);
  mocks.listComputerActions.mockResolvedValue([]);
  mocks.listAgentMemories.mockResolvedValue([]);
  mocks.browserSessionStatus.mockResolvedValue({
    running: false,
    port: null,
    executable: null,
    profileDir: null,
    downloadDir: null,
    tabs: [],
    activeTab: null,
  });
  mocks.browserFrame.mockResolvedValue(null);
  mocks.browserStartStream.mockResolvedValue(undefined);
  mocks.browserStopStream.mockResolvedValue(undefined);
  mocks.browserHumanInput.mockResolvedValue(undefined);
  mocks.computerControlStatus.mockResolvedValue({
    conversationId: 'conv-1',
    paused: false,
    takenOver: false,
    target: '',
    generation: null,
    mode: 'ask',
    modeExplicit: false,
  });
  mocks.computerLiveState.mockResolvedValue(null);
  mocks.computerStartLocalStream.mockResolvedValue(undefined);
  mocks.computerStopLocalStream.mockResolvedValue(undefined);
  mocks.computerTakeControl.mockResolvedValue({ kind: 'local', url: null, generation: null });
  mocks.setComputerPaused.mockResolvedValue(undefined);
  mocks.setComputerMode.mockImplementation(async (conversationId: string, mode: 'observe' | 'ask' | 'auto') => ({
    conversationId,
    paused: false,
    takenOver: false,
    target: '',
    generation: null,
    mode,
    modeExplicit: true,
  }));
  mocks.browserTakeControl.mockResolvedValue({ kind: 'browser', url: null, generation: 'generation-1' });
  mocks.browserClickAt.mockResolvedValue(undefined);
  mocks.browserPressKey.mockResolvedValue(undefined);
  mocks.browserInsertText.mockResolvedValue(undefined);
  mocks.releaseComputerControl.mockResolvedValue(undefined);
  mocks.dockerPullImage.mockResolvedValue('ghcr.io/hyska-software/zylara-computer:latest');
  mocks.dockerStartDaemon.mockResolvedValue({
    running: true,
    started: true,
    serverVersion: '27.0.0',
  });
  mocks.updateAgent.mockImplementation(async (_id: string, input: AgentInput) => ({
    ...agent,
    ...input,
    capabilities: input.capabilities,
    computerEnvironment: input.computerEnvironment ?? 'auto',
  }));
  useAgentStore.setState({
    agentsById: { [agent.id]: agent },
    orderedIds: [agent.id],
    status: 'ready',
    initialized: true,
  });
});

afterEach(() => cleanup());

describe('AgentPanel — Tela', () => {
  it('shows the app workspace when the conversation has no selected folder', () => {
    const agentWithWorkspace = { ...agent, workspaceId: 'new-default' };
    const { rerender } = render(<AgentPanelScreen context={{ ...context, agent: agentWithWorkspace, conversation: { id: 'conv-1', workspaceId: null } as never }} />);
    expect(screen.getByText(/pasta interna do aplicativo/i)).toBeTruthy();

    rerender(<AgentPanelScreen context={{ ...context, agent, conversation: { id: 'conv-1', workspaceId: 'existing' } as never }} />);
    expect(screen.queryByText(/pasta interna do aplicativo/i)).toBeNull();
  });
  it('mostra apenas os ambientes locais disponíveis', async () => {
    render(<AgentPanelScreen context={context} />);

    expect(await screen.findByText('Tela de Irineu')).toBeTruthy();
    expect(screen.getByText('Trabalha em')).toBeTruthy();
    expect(screen.getAllByText('Automático').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Este computador').length).toBeGreaterThan(0);
    expect(screen.queryByText('Desktop na nuvem')).toBeNull();
    expect(screen.getByText('Abra uma conversa com Irineu para ver o desktop.')).toBeTruthy();
  });

  it('organiza a Tela em cartões Clesson com ambientes acessíveis e atalho de rotinas', async () => {
    useUiStore.setState({ agentPanelTab: 'screen' });
    render(<AgentPanelScreen context={context} />);

    const heading = await screen.findByRole('heading', { name: 'Tela de Irineu' });
    expect(heading.closest('.ui-card')).not.toBeNull();

    const worksIn = screen.getByRole('heading', { name: 'Trabalha em' }).closest('section');
    expect(worksIn?.className).toContain('ui-card');
    const selectedEnvironment = within(worksIn as HTMLElement).getByRole('button', {
      pressed: true,
      name: /Automático/,
    });
    expect(selectedEnvironment.className).toContain('bg-accent-soft/55');
    expect(selectedEnvironment.querySelector('.absolute')).toBeNull();
    expect(
      within(worksIn as HTMLElement).getByRole('button', {
        pressed: false,
        name: /Este computador/,
      }),
    ).toBeTruthy();

    const routines = screen.getByRole('button', { name: /Rotinas/ });
    expect(routines.closest('.ui-card')).not.toBeNull();
    fireEvent.click(routines);
    expect(useUiStore.getState().agentPanelTab).toBe('routines');
  });

  it('salva o ambiente e liga a capability somente após confirmação', async () => {
    const incapableAgent: Agent = {
      ...agent,
      capabilities: { ...agent.capabilities, computerUse: false, screenCapture: false },
    };
    useAgentStore.setState({
      agentsById: { [incapableAgent.id]: incapableAgent },
      orderedIds: [incapableAgent.id],
    });
    render(<AgentPanelScreen context={{ ...context, agent: incapableAgent }} />);

    const chooseThisComputer = () =>
      fireEvent.click(screen.getByText('Este computador').closest('button')!);

    chooseThisComputer();
    const dialog = screen.getByRole('alertdialog');
    expect(within(dialog).getByText('Alterar ambiente?')).toBeTruthy();
    expect(
      within(dialog).getByText(/Ativar o controle do computador para Irineu/),
    ).toBeTruthy();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(mocks.updateAgent).not.toHaveBeenCalled();

    chooseThisComputer();
    fireEvent.click(
      within(screen.getByRole('alertdialog')).getByRole('button', {
        name: 'Confirmar',
      }),
    );
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    await waitFor(() =>
      expect(mocks.updateAgent).toHaveBeenCalledWith(
        'agent-1',
        expect.objectContaining({
          computerEnvironment: 'this_computer',
          capabilities: expect.objectContaining({ computerUse: true }),
        }),
      ),
    );
  });

  it('mostra a confirmação específica ao liberar o navegador', async () => {
    render(<AgentPanelScreen context={context} />);

    fireEvent.click(screen.getByText('Navegador').closest('button')!);
    const dialog = screen.getByRole('alertdialog');
    expect(
      within(dialog).getByText(/Permitir que Irineu use um navegador controlado/),
    ).toBeTruthy();
    expect(mocks.updateAgent).not.toHaveBeenCalled();
  });

  it('explica como configurar o Docker quando a imagem do desktop privado falha', async () => {
    const dockerAgent: Agent = {
      ...agent,
      workspaceId: 'ws-1',
      computerEnvironment: 'private_desktop',
    };
    useAgentStore.setState({
      agentsById: { [dockerAgent.id]: dockerAgent },
      orderedIds: [dockerAgent.id],
    });
    mocks.computerPreview.mockRejectedValue(
      'COMPUTER_DOCKER_FAILED: não foi possível iniciar `ghcr.io/hyska-software/zylara-computer:latest` — pull access denied',
    );
    useUiStore.setState({ settingsOpen: false, settingsTab: 'general' });

    render(
      <AgentPanelScreen
        context={{
          ...context,
          agent: dockerAgent,
          conversation: { id: 'conv-1', workspaceId: 'ws-1' } as never,
        }}
      />,
    );

    expect(
      await screen.findByText('Imagem do Desktop privado não está disponível'),
    ).toBeTruthy();
    expect(screen.getByText(/docker pull ghcr\.io\/hyska-software\/zylara-computer:latest/)).toBeTruthy();
    expect(
      (screen.getByRole('button', { name: 'Assumir o controle' }) as HTMLButtonElement).disabled,
    ).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'Configurar Docker' }));
    expect(useUiStore.getState().settingsOpen).toBe(true);
    expect(useUiStore.getState().settingsTab).toBe('agents');

    fireEvent.click(screen.getByRole('button', { name: 'Baixar imagem' }));
    await waitFor(() =>
      expect(mocks.dockerPullImage).toHaveBeenCalledWith(
        'ghcr.io/hyska-software/zylara-computer:latest',
      ),
    );
  });

  it('oferece iniciar o Docker quando o motor não está respondendo', async () => {
    const dockerAgent: Agent = {
      ...agent,
      workspaceId: 'ws-1',
      computerEnvironment: 'private_desktop',
    };
    useAgentStore.setState({
      agentsById: { [dockerAgent.id]: dockerAgent },
      orderedIds: [dockerAgent.id],
    });
    mocks.computerPreview.mockRejectedValue(
      'COMPUTER_DOCKER_DAEMON_DOWN: o motor do Docker não está respondendo — inicie o Docker Desktop e tente de novo',
    );

    render(
      <AgentPanelScreen
        context={{
          ...context,
          agent: dockerAgent,
          conversation: { id: 'conv-1', workspaceId: 'ws-1' } as never,
        }}
      />,
    );

    expect(await screen.findByText('O Docker Engine não está em execução')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Iniciar Docker' }));
    await waitFor(() => expect(mocks.dockerStartDaemon).toHaveBeenCalled());
  });
});

describe('AgentPanel — Rotinas', () => {
  const routine: AgentRoutine = {
    id: 'routine-1',
    agentId: agent.id,
    title: 'Revisar pendências',
    prompt: 'Revise as pendências.',
    scheduleKind: 'daily',
    intervalMinutes: 60,
    hour: 9,
    minute: 0,
    daysOfWeek: 127,
    enabled: true,
    conversationId: null,
    nextRunAt: Date.now() + 60_000,
    lastRunAt: Date.now() - 60_000,
    lastStatus: 'ok',
    lastError: null,
    triggerKind: 'schedule',
    eventKind: '',
    eventFilterJson: '',
    leaseUntil: null,
    createdAt: 1,
    updatedAt: 1,
  };

  it('renderiza resumo, rotina e registros em cartões Clesson', async () => {
    mocks.listAgentRoutines.mockResolvedValue([routine]);
    render(<AgentPanelRoutines context={context} />);

    const heading = await screen.findByRole('heading', { name: 'Rotinas' });
    expect(heading.closest('.ui-card')).not.toBeNull();
    expect(await screen.findByText('1 agendamento para Irineu')).toBeTruthy();
    const routineCard = screen.getByText('Revisar pendências').closest('.ui-card');
    expect(routineCard).not.toBeNull();
    expect(screen.getByRole('button', { name: 'Nova rotina' }).closest('.ui-card')).not.toBeNull();
    expect(
      screen.getByRole('button', { name: 'Registros de execução' }).getAttribute('aria-pressed'),
    ).toBe('false');
  });

  it('usa o estado vazio Clesson quando não há rotinas', async () => {
    render(<AgentPanelRoutines context={context} />);

    const empty = await screen.findByText(/Nenhuma rotina\. Crie um agendamento/);
    expect(empty.closest('.ui-info-card')).not.toBeNull();
  });
});

describe('AgentPanel — Navegador', () => {
  it('organiza o Navegador em cartões Clesson com estados vazios em ui-info-card', async () => {
    render(<AgentPanelBrowser context={{ ...context, conversation: { id: 'conv-1' } as never }} />);

    const heading = await screen.findByRole('heading', { name: 'Navegador' });
    expect(heading.closest('.ui-card')).not.toBeNull();
    const disabled = await screen.findByText('O navegador está desligado para este agente.');
    expect(disabled.closest('.ui-info-card')).not.toBeNull();
    expect(screen.getByRole('button', { name: 'Ativar navegador' })).toBeTruthy();
  });

  it('shows the app workspace for browser sessions without a selected folder', () => {
    const agentWithWorkspace = { ...agent, workspaceId: 'new-default' };
    const { rerender } = render(<AgentPanelBrowser context={{ ...context, agent: agentWithWorkspace, conversation: { id: 'conv-1', workspaceId: null } as never }} />);
    expect(screen.getByText(/pasta interna do aplicativo/i)).toBeTruthy();

    rerender(<AgentPanelBrowser context={{ ...context, agent, conversation: { id: 'conv-1', workspaceId: 'existing' } as never }} />);
    expect(screen.queryByText(/pasta interna do aplicativo/i)).toBeNull();
  });
  it('ativa browserUse pelo switch', async () => {
    render(<AgentPanelBrowser context={context} />);

    const toggle = await screen.findByLabelText('Deixar Irineu usar um navegador');
    fireEvent.click(toggle);

    await waitFor(() =>
      expect(mocks.updateAgent).toHaveBeenCalledWith(
        'agent-1',
        expect.objectContaining({
          capabilities: expect.objectContaining({ browserUse: true }),
        }),
      ),
    );
  });

  it('encaminha clique do preview quando o humano assume o controle', async () => {
    const browserAgent: Agent = {
      ...agent,
      capabilities: { ...agent.capabilities, browserUse: true },
    };
    useAgentStore.setState({
      agentsById: { [browserAgent.id]: browserAgent },
      orderedIds: [browserAgent.id],
    });
    mocks.browserSessionStatus.mockResolvedValue({
      running: true,
      port: 9222,
      executable: 'msedge.exe',
      profileDir: 'C:/app/browser/conv-1',
      downloadDir: 'C:/app/downloads',
      tabs: [{ id: 'tab-1', title: 'Exemplo', url: 'https://example.com', active: true }],
      activeTab: 'tab-1',
    });
    mocks.browserFrame.mockResolvedValue({
      dataUrl: 'data:image/jpeg;base64,abc',
      url: 'https://example.com',
      title: 'Exemplo',
      width: 1280,
      height: 820,
      capturedAt: 1,
    });
    mocks.browserTakeControl.mockResolvedValue({ kind: 'browser', url: null, generation: 'generation-1' });
    render(
      <AgentPanelBrowser
        context={{ ...context, agent: browserAgent, conversation: { id: 'conv-1' } as never }}
      />,
    );

    fireEvent.click(await screen.findByRole('button', { name: /Assumir o controle/i }));
    await waitFor(() => expect(mocks.browserTakeControl).toHaveBeenCalledWith('conv-1'));
    const image = await screen.findByAltText(/Página controlada por Irineu/);
    Object.defineProperty(image, 'getBoundingClientRect', {
      value: () => ({
        x: 0,
        y: 0,
        left: 0,
        top: 0,
        right: 1280,
        bottom: 820,
        width: 1280,
        height: 820,
        toJSON: () => ({}),
      }),
    });
    fireEvent.pointerDown(image, { clientX: 100, clientY: 120, button: 0, buttons: 1 });
    await waitFor(() =>
      expect(mocks.browserHumanInput).toHaveBeenCalledWith('conv-1', 'tab-1', 'mouse', expect.objectContaining({ type: 'mousePressed', x: 100, y: 120 }), 'generation-1'),
    );

    let resolveInput: () => void = () => {};
    mocks.browserHumanInput.mockImplementationOnce(() => new Promise<void>((resolve) => { resolveInput = resolve; }));
    fireEvent.pointerDown(image, { clientX: 110, clientY: 120, button: 0, buttons: 1 });
    await waitFor(() => expect(mocks.browserHumanInput).toHaveBeenCalledTimes(2));
    fireEvent.pointerDown(image, { clientX: 120, clientY: 120, button: 0, buttons: 1 });
    act(() => mocks.controlEvent?.({ conversationId: 'conv-1', paused: true, takenOver: true, target: 'browser', generation: 'generation-2' }));
    await act(async () => { resolveInput(); });
    await waitFor(() => expect(mocks.browserHumanInput).toHaveBeenCalledTimes(3));
    expect(mocks.browserHumanInput.mock.calls[2]?.[4]).toBe('generation-1');
  });

  it('mostra atividade recente da conversa sem expor os dados digitados', async () => {
    mocks.listComputerActions.mockResolvedValue([{
      id: 'a1', tool: 'computer_type', action: 'computer_type', result: 'ok',
      target: { textLength: 12 }, createdAt: 1,
    }]);
    const browserAgent: Agent = { ...agent, capabilities: { ...agent.capabilities, browserUse: true } };
    mocks.browserSessionStatus.mockResolvedValue({ running: true, tabs: [], activeTab: null });
    render(<AgentPanelBrowser context={{ ...context, agent: browserAgent, conversation: { id: 'conv-1' } as never }} />);
    expect(await screen.findByText('Digitou no desktop')).toBeTruthy();
    expect(screen.queryByText('12')).toBeNull();
  });

  it('não oferece controle do navegador enquanto o desktop está nas mãos do usuário', async () => {
    const browserAgent: Agent = { ...agent, capabilities: { ...agent.capabilities, browserUse: true } };
    mocks.browserSessionStatus.mockResolvedValue({ running: true, tabs: [], activeTab: null });
    mocks.computerControlStatus.mockResolvedValue({ paused: true, takenOver: true, target: 'desktop' });
    render(<AgentPanelBrowser context={{ ...context, agent: browserAgent, conversation: { id: 'conv-1' } as never }} />);
    const button = await screen.findByRole('button', { name: 'Assumir o controle' });
    await waitFor(() => expect((button as HTMLButtonElement).disabled).toBe(true));
  });
});

describe('AgentPanel — Dados', () => {
  it('mostra uso, tarefas e capacidades do agente', async () => {
    mocks.getAgentUsage.mockResolvedValue({
      agentId: 'agent-1',
      turns: 4,
      inputTokens: 1000,
      outputTokens: 500,
      reasoningTokens: 0,
      totalTokens: 1500,
      cost: 0.25,
      lastUsedAt: Date.now(),
    });
    mocks.listAgentTasks.mockResolvedValue([
      {
        id: 'task-1',
        channelId: null,
        parentTaskId: null,
        ownerAgentId: 'agent-1',
        createdByAgentId: null,
        createdByUser: true,
        title: 'Revisar',
        brief: 'Leia.',
        acceptance: '',
        status: 'waiting_input',
        priority: 0,
        maxTurns: 4,
        maxTokens: 1000,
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
      },
    ]);
    render(<AgentPanelData context={context} />);

    expect(await screen.findByText('Uso')).toBeTruthy();
    expect(screen.getAllByText('Tarefas').length).toBeGreaterThan(0);
    expect(await screen.findByText('1 aberta(s) de 1')).toBeTruthy();
    expect(screen.getByText('Computador')).toBeTruthy();
    expect(screen.getByTitle('Terminal: desligado')).toBeTruthy();
  });

  it('keeps the data dashboard scrollable and adapts its memory controls', async () => {
    const { container } = render(<AgentPanelData context={context} />);
    const scrollArea = container.firstElementChild as HTMLElement;
    const content = scrollArea.firstElementChild as HTMLElement;

    expect(scrollArea.className).toContain('@container');
    expect(scrollArea.className).toContain('overflow-y-auto');
    expect(content.className).toContain('@min-[28rem]:gap-4');
    expect(content.className).toContain('@min-[28rem]:p-3');
    const sections = [...content.querySelectorAll('section')];
    expect(sections).toHaveLength(6);
    for (const section of sections) {
      expect(section.className).toContain('ui-card');
    }

    const memory = screen.getByText('Memória', { exact: true }).closest('section');
    expect(memory).not.toBeNull();
    const memoryPanel = within(memory as HTMLElement).getByRole('tablist').parentElement;
    expect(memoryPanel?.className).toContain('@container');
    expect(memoryPanel?.className).not.toContain('max-h-64');
  });
});

describe('AgentPanel — canais', () => {
  it('mostra o canal real com membros e líder', async () => {
    mocks.listAgentChannels.mockResolvedValue([
      {
        id: 'channel-1',
        name: 'Lançamento',
        kind: 'channel',
        memberIds: [agent.id],
        leaderAgentId: agent.id,
        createdAt: 1,
        updatedAt: 1,
        lastMessageAt: null,
      },
    ]);
    useUiStore.setState({
      activeAgentId: agent.id,
      activeChannelId: 'channel-1',
      agentPanelOpen: true,
      agentRightPanel: 'agent',
      pluginDockTab: { chat: null, code: null, agent: null },
    });
    render(<AgentPanel />);

    expect(await screen.findByText('Lançamento')).toBeTruthy();
    expect(screen.getByText(new RegExp(`Membros: ${agent.name}`))).toBeTruthy();
    expect(screen.getByText(new RegExp(`Líder: ${agent.name}`))).toBeTruthy();
  });
});

describe('AgentPanel — animação do painel lateral', () => {
  const originalInnerWidth = window.innerWidth;
  const panel = () => screen.queryByRole('complementary', { name: 'Painel do agente' });
  const backdrop = () => document.querySelector('[data-side-panel="backdrop"]');

  function setViewport(width: number): void {
    Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: width });
    window.dispatchEvent(new Event('resize'));
  }

  beforeEach(() => {
    useAppStore.setState((state) => ({ settings: { ...state.settings, reduceMotion: false } }));
    setViewport(1440);
    useUiStore.setState({
      activeAgentId: agent.id,
      activeChannelId: 'channel-1',
      agentPanelOpen: true,
      agentRightPanel: 'agent',
      sidebarOpen: true,
      sidebarWidth: 272,
      sidePanelWidth: SIDE_PANEL_WIDTH_DEFAULT,
      pluginDockTab: { chat: null, code: null, agent: null },
    });
  });

  afterEach(() => {
    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      writable: true,
      value: originalInnerWidth,
    });
  });

  it('recolhe o painel fixo com animação de saída', async () => {
    render(<AgentPanel />);
    expect(panel()).toBeTruthy();
    expect(backdrop()).toBeNull();
    expect(screen.queryByRole('button', { name: 'Recolher painel' })).toBeNull();

    act(() => useUiStore.getState().setAgentPanelOpen(false));

    await waitFor(() => expect(panel()).toBeNull());
  });

  it('usa o drawer sobreposto com backdrop em janelas estreitas', async () => {
    setViewport(800);
    render(<AgentPanel />);
    expect(panel()).toBeTruthy();
    expect(backdrop()).toBeTruthy();

    fireEvent.click(backdrop() as Element);

    await waitFor(() => {
      expect(panel()).toBeNull();
      expect(backdrop()).toBeNull();
    });
  });
});

describe('AgentPanel — ordem das abas', () => {
  beforeEach(() => {
    useUiStore.setState({
      activeAgentId: agent.id,
      activeChannelId: null,
      agentPanelOpen: true,
      agentRightPanel: 'agent',
      agentPanelTab: 'screen',
      agentPanelTabOrder: ['screen', 'routines', 'browser', 'data'],
    });
  });

  it('uses the shared right-panel header and transparent tab strip', () => {
    render(<AgentPanel />);
    const aside = screen.getByRole('complementary', { name: 'Painel do agente' });
    const header = aside.querySelector('header');
    expect(header?.className).toContain('ui-panel-header');
    expect(header?.className).toContain('ui-panel-header-flush');
    const track = header?.querySelector('.ui-panel-tabs');
    expect(track).not.toBeNull();
    expect(track?.className).not.toContain('bg-surface-hover');
    expect(track?.querySelector('[data-panel-tab-indicator]')).not.toBeNull();
    const active = screenGetTab('Tela');
    expect(active.className).toContain('ui-tab-trigger');
    expect(active.getAttribute('data-state')).toBe('active');
  });

  it('remeasures the sliding indicator to the active tab after reordering', async () => {
    const rect = (left: number, right: number, top = 0, height = 32): DOMRect =>
      ({
        x: left,
        y: top,
        left,
        top,
        right,
        bottom: top + height,
        width: right - left,
        height,
        toJSON: () => ({}),
      }) as DOMRect;
    const spy = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLElement,
    ) {
      if (this.classList.contains('ui-panel-tabs')) return rect(0, 400, 0, 40);
      if (this.getAttribute('data-panel-tab-indicator') !== null) return rect(0, 0, 0, 0);
      if (this.getAttribute('role') === 'tab') {
        const tabs = Array.from(document.querySelectorAll<HTMLElement>('[role="tab"]'));
        const index = tabs.indexOf(this);
        if (index >= 0) return rect(index * 90, index * 90 + 80);
      }
      return rect(0, 0, 0, 0);
    });
    try {
      render(<AgentPanel />);
      const indicator = screen
        .getByRole('complementary', { name: 'Painel do agente' })
        .querySelector<HTMLElement>('[data-panel-tab-indicator]');
      expect(indicator?.style.width).toBe('80px');
      expect(indicator?.style.transform).toMatch(/translate3d\(0px, 0px, 0(?:px)?\)/);

      fireEvent.keyDown(screenGetTab('Tela'), { key: 'ArrowRight', altKey: true });

      await waitFor(() =>
        expect(indicator?.style.transform).toMatch(/translate3d\(90px, 0px, 0(?:px)?\)/),
      );
      expect(indicator?.style.width).toBe('80px');
    } finally {
      spy.mockRestore();
    }
  });

  it('reordena as abas com Alt+Arrow e persiste a ordem', () => {
    render(<AgentPanel />);
    const screenTab = screenGetTab('Tela');

    fireEvent.keyDown(screenTab, { key: 'ArrowRight', altKey: true });

    expect(screenGetAllTabs().map((node) => node.textContent)).toEqual([
      'Rotinas',
      'Tela',
      'Navegador',
      'Dados',
    ]);
    expect(useUiStore.getState().agentPanelTabOrder).toEqual([
      'routines',
      'screen',
      'browser',
      'data',
    ]);
  });

  it('troca para ícone quando o track não comporta as abas rotuladas e volta ao alargar', () => {
    let trackWidth = 280;
    const callbacks: ResizeObserverCallback[] = [];
    const previousResizeObserver = globalThis.ResizeObserver;
    const originalClientWidth = Object.getOwnPropertyDescriptor(
      HTMLElement.prototype,
      'clientWidth',
    );
    const wideWidths: Record<string, number> = {
      'agent-panel-tab-screen': 70,
      'agent-panel-tab-routines': 85,
      'agent-panel-tab-browser': 110,
      'agent-panel-tab-data': 78,
    };
    const toRect = (left: number, right: number, top = 0, height = 32): DOMRect =>
      ({
        x: left,
        y: top,
        left,
        top,
        right,
        bottom: top + height,
        width: right - left,
        height,
        toJSON: () => ({}),
      }) as DOMRect;
    const slotWidth = (slot: HTMLElement): number => {
      const button = slot.querySelector<HTMLElement>('[role="tab"]');
      if (!button) return 0;
      return button.classList.contains('px-2') ? 32 : (wideWidths[button.id] ?? 0);
    };
    const slotRect = (slot: HTMLElement): DOMRect => {
      const slots = Array.from(
        document.querySelectorAll<HTMLElement>('[data-panel-tab-slot]'),
      );
      let left = 0;
      for (const candidate of slots) {
        const width = slotWidth(candidate);
        if (candidate === slot) return toRect(left, left + width);
        left += width + 2;
      }
      return toRect(0, 0);
    };
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
      configurable: true,
      get(this: HTMLElement) {
        return this.classList.contains('ui-panel-tabs') ? trackWidth : 0;
      },
    });
    const rectSpy = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(
      function (this: HTMLElement) {
        if (this.classList.contains('ui-panel-tabs')) return toRect(0, trackWidth, 0, 40);
        if (this.hasAttribute('data-panel-tab-slot')) return slotRect(this);
        if (this.getAttribute('role') === 'tab') {
          const slot = this.closest<HTMLElement>('[data-panel-tab-slot]');
          return slot ? slotRect(slot) : toRect(0, 0);
        }
        return toRect(0, 0);
      },
    );
    globalThis.ResizeObserver = class {
      constructor(callback: ResizeObserverCallback) {
        callbacks.push(callback);
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver;
    const fireResize = () => {
      act(() => {
        for (const callback of callbacks) callback([], {} as ResizeObserver);
      });
    };
    try {
      render(<AgentPanel />);
      const tab = (name: string) => screen.getByRole('tab', { name });
      // 4 labelled tabs need 70 + 85 + 110 + 78 + 3*2 = 349px.
      expect(tab('Tela').textContent).toBe('');
      expect(tab('Rotinas').textContent).toBe('');
      expect(tab('Navegador').textContent).toBe('');
      expect(tab('Dados').textContent).toBe('');

      trackWidth = 350;
      fireResize();
      expect(tab('Tela').textContent).toBe('');

      trackWidth = 349 + 8;
      fireResize();
      expect(tab('Tela').textContent).toContain('Tela');
      expect(tab('Rotinas').textContent).toContain('Rotinas');
      expect(tab('Navegador').textContent).toContain('Navegador');
      expect(tab('Dados').textContent).toContain('Dados');

      trackWidth = 300;
      fireResize();
      expect(tab('Tela').textContent).toBe('');
    } finally {
      rectSpy.mockRestore();
      globalThis.ResizeObserver = previousResizeObserver;
      if (originalClientWidth) {
        Object.defineProperty(HTMLElement.prototype, 'clientWidth', originalClientWidth);
      } else {
        delete (HTMLElement.prototype as { clientWidth?: unknown }).clientWidth;
      }
    }
  });

  it('keeps labels visible when the rendered overlay is wider than the compact breakpoint', () => {
    const previousWidth = window.innerWidth;
    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      writable: true,
      value: 460,
    });

    try {
      render(<AgentPanel />);
      expect(screen.getByRole('tab', { name: 'Dados' }).textContent).toContain('Dados');
    } finally {
      Object.defineProperty(window, 'innerWidth', {
        configurable: true,
        writable: true,
        value: previousWidth,
      });
    }
  });
});

describe('AgentPanel — modos e pausa', () => {
  const conversation = {
    id: 'conv-1',
    workspaceId: 'existing',
    permissionMode: 'edit',
    mode: 'agent',
    agentId: agent.id,
  };
  const control = (overrides: Record<string, unknown> = {}) => ({
    conversationId: 'conv-1',
    paused: false,
    takenOver: false,
    target: '',
    generation: null,
    mode: 'ask',
    modeExplicit: false,
    ...overrides,
  });

  it('shows the per-conversation mode selector and persists Observe immediately', async () => {
    mocks.setComputerMode.mockImplementation(async (_id: string, mode: string) => {
      const next = control({ mode, modeExplicit: true });
      mocks.computerControlStatus.mockResolvedValue(next);
      return next;
    });
    render(<AgentPanelScreen context={{ ...context, conversation: conversation as never }} />);

    const group = await screen.findByRole('radiogroup', { name: 'Modo do computador' });
    await waitFor(() =>
      expect(
        within(group).getByRole('radio', { name: 'Perguntar a cada ação' }).getAttribute('aria-checked'),
      ).toBe('true'),
    );
    expect(screen.getByText('Herdado')).toBeTruthy();

    fireEvent.click(within(group).getByRole('radio', { name: 'Observar' }));
    await waitFor(() => expect(mocks.setComputerMode).toHaveBeenCalledWith('conv-1', 'observe'));
    await waitFor(() =>
      expect(within(group).getByRole('radio', { name: 'Observar' }).getAttribute('aria-checked')).toBe('true'),
    );
    expect(screen.getByText('Definido nesta conversa')).toBeTruthy();
  });

  it('requires confirmation before enabling Automatic in the Screen panel', async () => {
    render(<AgentPanelScreen context={{ ...context, conversation: conversation as never }} />);

    const group = await screen.findByRole('radiogroup', { name: 'Modo do computador' });
    fireEvent.click(within(group).getByRole('radio', { name: 'Automático' }));
    expect(mocks.setComputerMode).not.toHaveBeenCalled();
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(mocks.setComputerMode).not.toHaveBeenCalled();

    fireEvent.click(within(group).getByRole('radio', { name: 'Automático' }));
    fireEvent.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Ativar automático' }),
    );
    await waitFor(() => expect(mocks.setComputerMode).toHaveBeenCalledWith('conv-1', 'auto'));
  });

  it('pauses and resumes the agent from the desktop controls', async () => {
    mocks.setComputerPaused.mockImplementation(async (_id: string, paused: boolean) => {
      mocks.computerControlStatus.mockResolvedValue(control({ paused }));
    });
    render(<AgentPanelScreen context={{ ...context, conversation: conversation as never }} />);

    const pause = await screen.findByRole('button', { name: 'Pausar agente' });
    fireEvent.click(pause);
    await waitFor(() => expect(mocks.setComputerPaused).toHaveBeenCalledWith('conv-1', true));

    const resume = await screen.findByRole('button', { name: 'Retomar agente' });
    fireEvent.click(resume);
    await waitFor(() => expect(mocks.setComputerPaused).toHaveBeenLastCalledWith('conv-1', false));
  });
});

function screenGetTab(name: string): HTMLElement {
  return screen.getByRole('tab', { name });
}

function screenGetAllTabs(): HTMLElement[] {
  return screen.getAllByRole('tab');
}
