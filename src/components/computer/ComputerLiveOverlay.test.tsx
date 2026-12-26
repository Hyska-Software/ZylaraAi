// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

const mocks = vi.hoisted(() => ({
  listActiveComputerSessions: vi.fn(),
  stopComputerSession: vi.fn(),
  computerControlStatus: vi.fn(),
  computerLiveState: vi.fn(),
  setComputerPaused: vi.fn(),
  computerTakeControl: vi.fn(),
  browserTakeControl: vi.fn(),
  releaseComputerControl: vi.fn(),
}));

vi.mock('@/lib/api', () => ({ api: mocks }));
vi.mock('@/components/agents/useComputerControlEvents', () => ({
  useComputerControlEvents: () => undefined,
}));
vi.mock('@/components/computer/ComputerLiveSurface', () => ({
  ComputerLiveSurface: ({ target }: { target: string }) => (
    <div data-testid="live-surface" data-target={target} />
  ),
}));
vi.mock('sonner', () => ({
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), info: vi.fn() }),
}));

import { useAgentStore, useChatStore, useUiStore } from '@/lib/store';
import type { Agent, ComputerControlStatus } from '@/lib/types';
import { ComputerLiveOverlay } from './ComputerLiveOverlay';

const session = {
  id: 'session-1',
  agentId: 'agent-1',
  conversationId: 'conv-1',
  backend: 'local',
  status: 'active',
  startedAt: 1,
  endedAt: null,
};

const conversation = {
  id: 'conv-1',
  title: 'Thread',
  mode: 'agent',
  agentId: 'agent-1',
  channelId: null,
  workspaceId: 'workspace-1',
  permissionMode: 'edit',
} as never;

function makeAgent(overrides: Partial<Agent> = {}): Agent {
  return {
    id: 'agent-1',
    name: 'Irineu',
    role: 'Engenheiro',
    description: '',
    avatar: { kind: 'emoji', value: '🛠️', shape: 'rounded' },
    department: 'Engenharia',
    pinned: false,
    sortOrder: 1,
    providerId: 'provider',
    modelId: 'model',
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
    workspaceId: 'workspace-1',
    permissionMode: 'edit',
    dockerImage: null,
    computerEnvironment: 'auto',
    archivedAt: null,
    createdAt: 1,
    updatedAt: 1,
    threadCount: 1,
    lastActiveAt: null,
    ...overrides,
  };
}

function status(overrides: Partial<ComputerControlStatus> = {}): ComputerControlStatus {
  return {
    conversationId: 'conv-1',
    paused: false,
    takenOver: false,
    target: '',
    generation: null,
    mode: 'ask',
    modeExplicit: false,
    ...overrides,
  };
}

function seed(options: { agent?: Partial<Agent>; sessions?: typeof session[]; liveOpen?: boolean } = {}) {
  const agent = makeAgent(options.agent);
  useAgentStore.setState({
    agentsById: { [agent.id]: agent },
    orderedIds: [agent.id],
    status: 'ready',
    initialized: true,
  });
  useChatStore.setState({
    activeId: 'conv-1',
    conversations: [conversation],
  });
  const ui = useUiStore.getState();
  useUiStore.setState({
    layoutMode: 'agent',
    activeAgentId: 'agent-1',
    activeChannelId: null,
    agentPanelOpen: false,
    agentPanelTab: 'screen',
    agentRightPanel: 'agent',
    computerLiveOpen: options.liveOpen ?? true,
    pluginDockTab: { ...ui.pluginDockTab, agent: null },
    pluginPages: { ...ui.pluginPages, agent: null },
    pluginDockClosed: { ...ui.pluginDockClosed, agent: false },
  });
  mocks.listActiveComputerSessions.mockResolvedValue(options.sessions ?? [session]);
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.computerControlStatus.mockResolvedValue(status());
  mocks.computerLiveState.mockResolvedValue(null);
  mocks.setComputerPaused.mockResolvedValue(undefined);
  mocks.computerTakeControl.mockResolvedValue({ kind: 'local', url: null, generation: null });
  mocks.browserTakeControl.mockResolvedValue({ kind: 'browser', url: null, generation: 'gen-1' });
  mocks.releaseComputerControl.mockResolvedValue(undefined);
  mocks.stopComputerSession.mockResolvedValue(undefined);
  seed();
});

afterEach(() => cleanup());

describe('ComputerLiveOverlay', () => {
  it('auto-shows for the active session, yields when covered, and returns when uncovered', async () => {
    const { rerender } = render(<ComputerLiveOverlay enabled covered={false} />);

    const overlay = await screen.findByTestId('computer-live-overlay');
    const region = screen.getByRole('region', { name: /Sessão ao vivo do computador de Irineu/ });
    expect(overlay.textContent).toContain('Sessão ao vivo');
    expect(overlay.textContent).toContain('Irineu · Perguntar a cada ação');
    expect(within(region).getByTestId('live-surface').getAttribute('data-target')).toBe('desktop');

    rerender(<ComputerLiveOverlay enabled covered />);
    await waitFor(() => expect(screen.queryByTestId('computer-live-overlay')).toBeNull());

    rerender(<ComputerLiveOverlay enabled covered={false} />);
    expect(await screen.findByTestId('computer-live-overlay')).toBeTruthy();
  });

  it('stays hidden when disabled, hidden by the user, or without an active session', async () => {
    const { rerender } = render(<ComputerLiveOverlay enabled={false} covered={false} />);
    await waitFor(() => expect(mocks.listActiveComputerSessions).toHaveBeenCalled());
    expect(screen.queryByTestId('computer-live-overlay')).toBeNull();

    rerender(<ComputerLiveOverlay enabled covered={false} />);
    expect(await screen.findByTestId('computer-live-overlay')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Ocultar visualização ao vivo' }));
    expect(useUiStore.getState().computerLiveOpen).toBe(false);
    await waitFor(() => expect(screen.queryByTestId('computer-live-overlay')).toBeNull());

    cleanup();
    seed({ sessions: [] });
    render(<ComputerLiveOverlay enabled covered={false} />);
    await waitFor(() => expect(mocks.listActiveComputerSessions).toHaveBeenCalled());
    expect(screen.queryByTestId('computer-live-overlay')).toBeNull();
  });

  it('pauses and resumes the agent through the authoritative control API', async () => {
    render(<ComputerLiveOverlay enabled covered={false} />);
    await screen.findByTestId('computer-live-overlay');

    mocks.setComputerPaused.mockImplementation(async (_id: string, paused: boolean) => {
      mocks.computerControlStatus.mockResolvedValue(status({ paused }));
    });
    fireEvent.click(screen.getByRole('button', { name: 'Pausar agente' }));
    await waitFor(() => expect(mocks.setComputerPaused).toHaveBeenCalledWith('conv-1', true));
    const resume = await screen.findByRole('button', { name: 'Retomar agente' });
    await waitFor(() => expect(screen.getByTestId('computer-live-overlay').textContent).toContain('Pausado'));

    fireEvent.click(resume);
    await waitFor(() => expect(mocks.setComputerPaused).toHaveBeenLastCalledWith('conv-1', false));
    await screen.findByRole('button', { name: 'Pausar agente' });
  });

  it('takes desktop control and opens the Screen panel tab', async () => {
    render(<ComputerLiveOverlay enabled covered={false} />);
    await screen.findByTestId('computer-live-overlay');

    fireEvent.click(screen.getByRole('button', { name: 'Assumir o controle' }));
    await waitFor(() => expect(mocks.computerTakeControl).toHaveBeenCalledWith('conv-1'));
    await waitFor(() => {
      const ui = useUiStore.getState();
      expect(ui.agentPanelOpen).toBe(true);
      expect(ui.agentRightPanel).toBe('agent');
      expect(ui.agentPanelTab).toBe('screen');
    });
  });

  it('uses the browser surface and browser takeover for browser environments', async () => {
    cleanup();
    seed({
      agent: {
        computerEnvironment: 'browser',
        capabilities: { ...makeAgent().capabilities, computerUse: false, browserUse: true },
      },
    });
    render(<ComputerLiveOverlay enabled covered={false} />);

    const surface = await screen.findByTestId('live-surface');
    await waitFor(() => expect(surface.getAttribute('data-target')).toBe('browser'));
    fireEvent.click(screen.getByRole('button', { name: 'Assumir o controle' }));
    await waitFor(() => expect(mocks.browserTakeControl).toHaveBeenCalledWith('conv-1'));
    await waitFor(() => expect(useUiStore.getState().agentPanelTab).toBe('browser'));
    expect(mocks.computerTakeControl).not.toHaveBeenCalled();
  });

  it('switches to the browser surface when the live activity targets the browser', async () => {
    mocks.computerLiveState.mockResolvedValue({
      conversationId: 'conv-1',
      actionId: 'a1',
      turnId: 't1',
      tool: 'browser_click',
      target: 'browser',
      op: 'click',
      phase: 'acting',
      startedAt: 1,
      updatedAt: 2,
    });
    render(<ComputerLiveOverlay enabled covered={false} />);

    const surface = await screen.findByTestId('live-surface');
    await waitFor(() => expect(surface.getAttribute('data-target')).toBe('browser'));
  });

  it('returns control with the current target and generation after a browser takeover', async () => {
    mocks.computerControlStatus.mockResolvedValue(
      status({ paused: true, takenOver: true, target: 'browser', generation: 'gen-7' }),
    );
    render(<ComputerLiveOverlay enabled covered={false} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Devolver ao agente' }));
    await waitFor(() =>
      expect(mocks.releaseComputerControl).toHaveBeenCalledWith('conv-1', 'browser', 'gen-7'),
    );
  });

  it('returns desktop control without a browser generation', async () => {
    mocks.computerControlStatus.mockResolvedValue(
      status({ paused: true, takenOver: true, target: 'desktop' }),
    );
    render(<ComputerLiveOverlay enabled covered={false} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Devolver ao agente' }));
    await waitFor(() =>
      expect(mocks.releaseComputerControl).toHaveBeenCalledWith('conv-1', 'desktop', null),
    );
  });

  it('shows the awaiting-approval badge from live activity and stops the session', async () => {
    mocks.computerLiveState.mockResolvedValue({
      conversationId: 'conv-1',
      actionId: 'a1',
      turnId: 't1',
      tool: 'computer_act',
      target: 'desktop',
      op: 'click',
      phase: 'awaiting_approval',
      x: 10,
      y: 20,
      startedAt: 1,
      updatedAt: 2,
    });
    mocks.stopComputerSession.mockImplementation(async () => {
      mocks.listActiveComputerSessions.mockResolvedValue([]);
    });
    render(<ComputerLiveOverlay enabled covered={false} />);

    const overlay = await screen.findByTestId('computer-live-overlay');
    await waitFor(() => expect(overlay.textContent).toContain('Aguardando aprovação'));

    fireEvent.click(screen.getByRole('button', { name: 'Encerrar sessão' }));
    await waitFor(() => expect(mocks.stopComputerSession).toHaveBeenCalledWith('conv-1'));
    await waitFor(() => expect(screen.queryByTestId('computer-live-overlay')).toBeNull());
  });
});
