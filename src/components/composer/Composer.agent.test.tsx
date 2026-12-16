// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { Agent, AgentInput } from '@/lib/types';

const mocks = vi.hoisted(() => ({
  searchWorkspaceFiles: vi.fn(),
  compactSession: vi.fn(),
  setPlanMode: vi.fn(),
  setCreatorMode: vi.fn(),
  setPermissionMode: vi.fn(),
  getCodeSessionState: vi.fn(),
  createConversation: vi.fn(),
  listConversations: vi.fn(),
  listArtifacts: vi.fn(),
  updateAgent: vi.fn(),
}));

vi.mock('@/lib/api', () => ({ api: mocks }));
vi.mock('@tauri-apps/plugin-dialog', () => ({ open: vi.fn(async () => null) }));
vi.mock('sonner', () => ({
  toast: {
    error: vi.fn(),
    info: vi.fn(),
    success: vi.fn(),
    warning: vi.fn(),
  },
}));
vi.mock('@/components/models/ModelPill', () => ({
  ModelPill: ({ onClick }: { onClick: () => void }) => (
    <button type="button" onClick={onClick}>
      Modelo
    </button>
  ),
}));

// Imported after the mocks above.
import {
  emptyCodeSession,
  useAgentStore,
  useAppStore,
  useChatStore,
  useCodeStore,
  useUiStore,
} from '@/lib/store';
import { Composer } from './Composer';

const DRAFT_KEY = 'agent-draft:agent-1';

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
    skills: null,
    tools: null,
    mcpServers: null,
  },
  memoryEnabled: false,
  workspaceId: 'ws-1',
  permissionMode: 'edit',
  archivedAt: null,
  createdAt: 1,
  updatedAt: 1,
  threadCount: 0,
  lastActiveAt: null,
};

const permissionTrigger = (): HTMLElement =>
  screen.getByRole('button', { name: /^Modo de permissão:/ });

const planToggle = (): HTMLElement => screen.getByRole('button', { name: /^Modo Plano/ });

beforeEach(() => {
  vi.clearAllMocks();
  mocks.searchWorkspaceFiles.mockResolvedValue([]);
  mocks.updateAgent.mockImplementation(async (id: string, input: AgentInput) => ({
    ...agent,
    id,
    ...input,
  }));
  useAgentStore.setState({
    agentsById: { 'agent-1': agent },
    orderedIds: ['agent-1'],
    status: 'ready',
    error: null,
    mutationById: {},
    initialized: true,
  });
  useAppStore.setState({ providers: [], auth: [], keys: [] });
  useChatStore.setState({
    conversations: [],
    activeId: null,
    streaming: null,
    pendingAttachments: [],
    error: null,
    errorCode: null,
    errorHint: null,
  });
  // The Agentes home has no thread yet: only the draft session may exist.
  useCodeStore.setState({ byConversation: {} });
  useUiStore.setState({
    layoutMode: 'agent',
    activeAgentId: 'agent-1',
    activeWorkspaceId: null,
    settingsOpen: false,
    codeGoalOpen: false,
    goalDialog: null,
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('Composer — controles da sessão na home do Agente', () => {
  it('mostra a faixa completa antes de existir uma thread', () => {
    render(<Composer />);

    expect(screen.getByRole('button', { name: 'Modo de permissão: Editar' })).toBeTruthy();
    expect(planToggle().getAttribute('aria-pressed')).toBe('false');
    expect(screen.getByRole('button', { name: 'Criar objetivo com /goal' })).toBeTruthy();
    expect(
      screen.getByRole('button', { name: 'Plano, tarefas e trabalhos em segundo plano' }),
    ).toBeTruthy();
  });

  it('não mostra os toggles de ferramentas do Chat no lugar dos controles', () => {
    render(<Composer />);

    expect(screen.queryByRole('button', { name: /^Busca web/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Criar arquivos/ })).toBeNull();
  });

  it('arma o Plano no rascunho da persona, sem IPC', () => {
    render(<Composer />);

    fireEvent.click(planToggle());

    expect(planToggle().getAttribute('aria-pressed')).toBe('true');
    expect(useCodeStore.getState().byConversation[DRAFT_KEY]?.pendingPlanMode).toBe(true);
    expect(mocks.setPlanMode).not.toHaveBeenCalled();
  });

  it('o chip de permissão grava o padrão da persona e nenhuma sessão', async () => {
    render(<Composer />);

    fireEvent.pointerDown(permissionTrigger(), { button: 0, pointerType: 'mouse' });
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Autônomo' }));

    await waitFor(() =>
      expect(mocks.updateAgent).toHaveBeenCalledWith(
        'agent-1',
        expect.objectContaining({ permissionMode: 'autonomous', workspaceId: 'ws-1' }),
      ),
    );
    expect(mocks.setPermissionMode).not.toHaveBeenCalled();
    expect(useCodeStore.getState().byConversation[DRAFT_KEY]).toBeUndefined();
    expect(useAgentStore.getState().agentsById['agent-1'].permissionMode).toBe('autonomous');
  });

  it('a thread aberta mantém os controles ligados à sessão real', () => {
    useChatStore.setState({
      conversations: [
        {
          id: 'thread-1',
          title: 'Conversa',
          createdAt: 1,
          updatedAt: 1,
          pinned: false,
          providerId: 'opencode-go',
          modelId: 'deepseek-v4.1-flash',
          messageCount: 2,
          mode: 'agent',
          agentId: 'agent-1',
          workspaceId: 'ws-1',
          permissionMode: 'read_only',
        },
      ],
      activeId: 'thread-1',
    });
    useCodeStore.setState({
      byConversation: {
        'thread-1': { ...emptyCodeSession('thread-1'), permissionMode: 'review' },
      },
    });

    render(<Composer />);

    expect(screen.getByRole('button', { name: 'Modo de permissão: Revisar' })).toBeTruthy();

    fireEvent.click(planToggle());
    expect(useCodeStore.getState().byConversation['thread-1']?.pendingPlanMode).toBe(true);
    expect(useCodeStore.getState().byConversation[DRAFT_KEY]).toBeUndefined();
  });
});
