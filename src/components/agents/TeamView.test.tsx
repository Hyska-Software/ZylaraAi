// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

const mocks = vi.hoisted(() => ({
  listAgentUsage: vi.fn(),
  archiveAgent: vi.fn(),
  restoreAgent: vi.fn(),
  deleteAgent: vi.fn(),
  importAgent: vi.fn(),
  listAgents: vi.fn(),
  listConversations: vi.fn(),
}));

vi.mock('@/lib/api', () => ({ api: mocks }));
vi.mock('sonner', () => ({
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), info: vi.fn() }),
}));

import { useAgentStore, useAppStore, useChatStore, useUiStore } from '@/lib/store';
import type { Agent, Conversation } from '@/lib/types';
import { TeamView } from './TeamView';

function conversation(overrides: Partial<Conversation> = {}): Conversation {
  return {
    id: 'conv-1',
    title: 'Conversa',
    createdAt: 1,
    updatedAt: 1,
    pinned: false,
    providerId: 'opencode-go',
    modelId: 'glm-5.3-flash',
    messageCount: 0,
    mode: 'agent',
    agentId: 'agent-old',
    ...overrides,
  };
}

const agent: Agent = {
  id: 'agent-1',
  name: 'Irineu',
  role: 'Engenheiro',
  description: 'Cuida do backend.',
  avatar: { kind: 'emoji', value: '🛠️', shape: 'rounded' },
  department: 'Engenharia',
  pinned: false,
  sortOrder: 1,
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
  workspaceId: null,
  permissionMode: 'edit',
  archivedAt: null,
  createdAt: 1,
  updatedAt: 1,
  threadCount: 2,
  lastActiveAt: Date.now(),
};

afterEach(() => {
  cleanup();
});

beforeEach(() => {
  vi.clearAllMocks();
  mocks.listConversations.mockResolvedValue([]);
  mocks.listAgentUsage.mockResolvedValue([
    {
      agentId: 'agent-1',
      turns: 3,
      inputTokens: 10_000,
      outputTokens: 2_000,
      reasoningTokens: 345,
      totalTokens: 12_345,
      cost: 0.5,
      lastUsedAt: 1,
    },
  ]);
  useAgentStore.setState({
    agentsById: { 'agent-1': agent },
    orderedIds: ['agent-1'],
    status: 'ready',
    error: null,
    mutationById: {},
    initialized: true,
  });
  useAppStore.setState({ providers: [], selection: { providerId: '', modelId: '', reasoning: null } });
  useChatStore.setState({ conversations: [], activeId: null, streaming: null });
  useUiStore.setState({
    layoutMode: 'agent',
    activeAgentId: 'agent-1',
    activeChannelId: null,
    agentView: 'team',
    agentEditor: null,
  });
});

describe('TeamView — per-agent usage', () => {
  it('shows tokens and cost aggregated for each agent', async () => {
    render(<TeamView />);
    expect(await screen.findByText(/12,3 mil tokens/)).toBeTruthy();
    expect(screen.getByText(/US\$ 0,50/)).toBeTruthy();
    expect(mocks.listAgentUsage).toHaveBeenCalled();
  });

  it('opens the stats page from the team header', async () => {
    render(<TeamView />);
    fireEvent.click(await screen.findByRole('button', { name: 'Estatísticas' }));
    expect(useUiStore.getState().agentView).toBe('stats');
  });

  it('uses Clesson roster cards and keeps the container-driven responsive grid', async () => {
    render(<TeamView />);
    const open = await screen.findByRole('button', { name: 'Abrir agente Irineu' });
    const card = open.closest('article');
    expect(card).not.toBeNull();
    expect(card?.className).toContain('ui-card');
    expect(card?.className).toContain('rounded-2xl');
    expect(card?.className).toContain('bg-surface');
    expect(card?.className).toContain('agent-reveal');
    expect(card?.className).not.toContain('agent-frame');
    expect(card?.className).not.toContain('min-h-44');

    const header = screen.getByRole('heading', { level: 1, name: 'Equipe' }).closest('header');
    expect(header?.className).toContain('ui-card');
    expect(header?.className).toContain('rounded-2xl');
    expect(document.querySelector('.agent-ambient')).toBeNull();
    expect(document.querySelector('.agent-blob')).toBeNull();
    expect(document.querySelector('.agent-frame')).toBeNull();

    const grid = card?.parentElement;
    expect(grid?.className).toContain('grid');
    expect(grid?.className).toContain('gap-2');
    expect(grid?.className).toContain('@min-[36rem]:grid-cols-2');
    expect(grid?.className).toContain('@min-[60rem]:grid-cols-3');
    expect(grid?.className).toContain('@min-[84rem]:grid-cols-4');
    expect(grid?.parentElement?.className).toContain('@container');
    expect(grid?.parentElement?.className).toContain('mt-6');
    expect(card?.closest('[data-page-content]')?.className).toContain('px-6 py-5');
  });
});

describe('TeamView — Clesson states and dialogs', () => {
  function archivedAgent(overrides: Partial<Agent> = {}): Agent {
    return {
      ...agent,
      id: 'agent-old',
      name: 'Antigo',
      archivedAt: 9,
      threadCount: 0,
      ...overrides,
    };
  }

  function addArchived(next: Agent) {
    useAgentStore.setState((state) => ({
      agentsById: { ...state.agentsById, [next.id]: next },
      orderedIds: [...state.orderedIds, next.id],
    }));
  }

  it('renders the empty roster on a Clesson info card with tonal template previews', () => {
    useAgentStore.setState({
      agentsById: {},
      orderedIds: [],
      status: 'ready',
      error: null,
    });
    render(<TeamView />);

    const title = screen.getByRole('heading', { level: 1, name: 'Monte sua equipe' });
    const empty = title.closest('.ui-info-card');
    expect(empty).toBeTruthy();
    expect(document.querySelector('.agent-frame')).toBeNull();
    expect(document.querySelector('.agent-ambient')).toBeNull();

    const create = screen.getByRole('button', { name: 'Criar meu primeiro agente' });
    expect(create.className).toContain('ui-btn-primary');
    const preview = within(empty as HTMLElement).getByRole('button', { name: /Assistente/ });
    expect(preview.className).toContain('rounded-xl');
    expect(preview.className).not.toContain('ui-card');
  });

  it('renders the loading state with a Clesson status strip and skeleton cards', () => {
    useAgentStore.setState({
      agentsById: {},
      orderedIds: [],
      status: 'loading',
      error: null,
    });
    const { container } = render(<TeamView />);

    const status = container.querySelector<HTMLElement>('div[role="status"]');
    expect(status?.querySelector('.ui-info-card')).not.toBeNull();
    expect(container.querySelectorAll('.agent-skeleton').length).toBeGreaterThan(0);
    expect(container.querySelector('.ui-card.bg-surface')).not.toBeNull();
    expect(container.querySelector('.agent-frame')).toBeNull();
    expect(container.querySelector('.agent-ambient')).toBeNull();
  });

  it('renders load failures as a Clesson alert with retry', () => {
    useAgentStore.setState({
      agentsById: {},
      orderedIds: [],
      status: 'error',
      error: 'falha ao listar',
    });
    render(<TeamView />);

    const alert = screen.getByRole('alert');
    expect(alert.className).toContain('ui-info-card');
    expect(within(alert).getByText('falha ao listar')).toBeTruthy();
    expect(within(alert).getByRole('button', { name: 'Tentar novamente' })).toBeTruthy();
    expect(document.querySelector('.agent-frame')).toBeNull();
  });

  it('renders archived rows on Clesson cards', () => {
    addArchived(archivedAgent({ threadCount: 1 }));
    useChatStore.setState({
      conversations: [conversation({ id: 'old-main', isMain: true, pinned: true })],
      activeId: null,
      streaming: null,
    });
    render(<TeamView />);

    const row = screen.getByText('Antigo').closest('.ui-card');
    expect(row).not.toBeNull();
    expect(row?.className).toContain('rounded-2xl');
    expect(row?.className).not.toContain('agent-frame');
  });

  it('opens the templates dialog on Clesson surfaces', async () => {
    render(<TeamView />);
    fireEvent.click(await screen.findByRole('button', { name: 'Templates' }));

    const dialog = await screen.findByRole('dialog');
    expect(dialog.className).toContain('ui-card');
    const title = within(dialog).getByRole('heading', { name: 'Templates de agentes' });
    expect(title.closest('.border-b')).not.toBeNull();

    const template = within(dialog).getByRole('button', { name: /^Pesquisador/ });
    expect(template.className).toContain('ui-card');
    expect(template.className).toContain('rounded-2xl');
    expect(template.className).not.toContain('agent-frame');
    expect(dialog.querySelector('.agent-frame')).toBeNull();
  });
});

describe('TeamView — agent lifecycle', () => {
  function archivedAgent(overrides: Partial<Agent> = {}): Agent {
    return {
      ...agent,
      id: 'agent-old',
      name: 'Antigo',
      archivedAt: 9,
      threadCount: 0,
      ...overrides,
    };
  }

  function addArchived(next: Agent) {
    useAgentStore.setState((state) => ({
      agentsById: { ...state.agentsById, [next.id]: next },
      orderedIds: [...state.orderedIds, next.id],
    }));
  }

  it('arquiva um agente pelo card com opção de desfazer', async () => {
    mocks.archiveAgent.mockResolvedValue({ ...agent, archivedAt: 9 });
    render(<TeamView />);
    fireEvent.click(await screen.findByRole('button', { name: 'Arquivar agente Irineu' }));
    await waitFor(() => expect(mocks.archiveAgent).toHaveBeenCalledWith('agent-1'));
    expect(await screen.findByText('Arquivados')).toBeTruthy();
  });

  it('restaura um agente arquivado', async () => {
    const archived = archivedAgent();
    addArchived(archived);
    mocks.restoreAgent.mockResolvedValue({ ...archived, archivedAt: null });
    render(<TeamView />);
    fireEvent.click(await screen.findByRole('button', { name: 'Restaurar' }));
    await waitFor(() => expect(mocks.restoreAgent).toHaveBeenCalledWith('agent-old'));
  });

  it('exclui um agente arquivado sem conversas após confirmação', async () => {
    addArchived(archivedAgent({ threadCount: 1 }));
    useChatStore.setState({
      conversations: [conversation({ id: 'old-main', isMain: true, pinned: true })],
      activeId: null,
      streaming: null,
    });
    mocks.deleteAgent.mockResolvedValue(undefined);
    render(<TeamView />);
    fireEvent.click(await screen.findByRole('button', { name: 'Excluir' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/será removido permanentemente/)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Excluir' }));
    await waitFor(() => expect(mocks.deleteAgent).toHaveBeenCalledWith('agent-old'));
  });

  it('exclui um agente arquivado com conversas e avisa que tudo será apagado', async () => {
    addArchived(archivedAgent({ threadCount: 3 }));
    useChatStore.setState({
      conversations: [
        conversation({ id: 'old-main', isMain: true, pinned: true }),
        conversation({ id: 'old-extra-1' }),
        conversation({ id: 'old-extra-2' }),
      ],
      activeId: null,
      streaming: null,
    });
    mocks.deleteAgent.mockResolvedValue(undefined);
    render(<TeamView />);
    fireEvent.click(await screen.findByRole('button', { name: 'Excluir' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/junto com 2 outra\(s\) conversa\(s\)/)).toBeTruthy();
    const button = within(dialog).getByRole('button', { name: 'Excluir' });
    expect(button.hasAttribute('disabled')).toBe(false);
    fireEvent.click(button);
    await waitFor(() => expect(mocks.deleteAgent).toHaveBeenCalledWith('agent-old'));
  });

  it('importa um agente pela página da Equipe', async () => {
    mocks.importAgent.mockResolvedValue({ ...agent, id: 'agent-new', name: 'Importado' });
    mocks.listAgents.mockResolvedValue([agent]);
    render(<TeamView />);
    fireEvent.click(await screen.findByRole('button', { name: 'Importar' }));
    await waitFor(() => expect(mocks.importAgent).toHaveBeenCalled());
    await waitFor(() => expect(useUiStore.getState().activeAgentId).toBe('agent-new'));
  });

  it('mantém os arquivados acessíveis quando não há agentes ativos', async () => {
    useAgentStore.setState({
      agentsById: { 'agent-old': archivedAgent() },
      orderedIds: ['agent-old'],
    });
    render(<TeamView />);
    expect(screen.getByText('Monte sua equipe')).toBeTruthy();
    expect(screen.getByText('Arquivados')).toBeTruthy();
    expect(screen.getByText('Antigo')).toBeTruthy();
  });
});
