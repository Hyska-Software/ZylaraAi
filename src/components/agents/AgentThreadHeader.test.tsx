// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';

const mocks = vi.hoisted(() => ({
  listActiveComputerSessions: vi.fn(),
  stopComputerSession: vi.fn(),
  getAgentTask: vi.fn(),
}));

vi.mock('@/lib/api', () => ({ api: mocks }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('./AgentConversationWorkspace', () => ({
  AgentConversationWorkspace: () => null,
}));

import { AgentThreadHeader } from './AgentThreadHeader';
import { useAppStore, useChatStore, useUiStore } from '@/lib/store';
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
  threadCount: 1,
  lastActiveAt: 1,
};

const conversation: Conversation = {
  id: 'conv-1',
  title: 'Thread',
  createdAt: 1,
  updatedAt: 1,
  pinned: false,
  providerId: 'opencode-go',
  modelId: 'deepseek-v4.1-flash',
  messageCount: 1,
  mode: 'agent',
  agentId: 'agent-1',
  workspaceId: null,
};

function stream(): StreamingState {
  return {
    turnId: 'turn-1',
    conversationId: 'conv-1',
    assistantId: 'assistant-1',
    userMessageId: null,
    phase: 'tool',
    step: 1,
    startedAt: 1,
    turnKind: 'user',
  };
}

describe('AgentThreadHeader', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.getAgentTask.mockResolvedValue({
      task: { status: 'running' },
      events: [],
    });
    mocks.listActiveComputerSessions.mockResolvedValue([
      {
        id: 'session-1',
        agentId: 'agent-1',
        conversationId: 'conv-1',
        backend: 'local',
        status: 'active',
        startedAt: 1,
        endedAt: null,
      },
    ]);
    mocks.stopComputerSession.mockResolvedValue(undefined);
    useAppStore.setState({ providers: [] });
    useChatStore.setState({ streamsByConversation: {} });
    useUiStore.setState({
      agentPanelOpen: false,
      agentRightPanel: 'agent',
      codePanelOpen: false,
    });
  });
  afterEach(cleanup);

  it('renders the computer-use status inside the agent thread topbar', async () => {
    render(<AgentThreadHeader agent={agent} conversation={conversation} onBack={vi.fn()} />);

    const status = await screen.findByRole('group', { name: 'Computer use ativo' });
    expect(status.closest('header')).not.toBeNull();
    expect(screen.getByText('Irineu')).toBeTruthy();
  });

  it('mantém os controles da topbar somente com ícones e nomes acessíveis', async () => {
    const { container } = render(
      <AgentThreadHeader agent={agent} conversation={conversation} onBack={vi.fn()} />,
    );
    const header = container.querySelector('header');
    expect(header).not.toBeNull();

    const subagentsButton = within(header!).getByRole('button', { name: 'Subagentes' });
    expect(subagentsButton.textContent).toBe('');
    const editButton = within(header!).getByRole('button', { name: /edit agent|editar agente/i });
    expect(editButton.textContent).toBe('');
    const computerGroup = await screen.findByRole('group', { name: 'Computer use ativo' });
    expect(within(computerGroup).getByRole('button').textContent).toBe('');
  });

  it('anima o avatar e mostra o chip Executando durante o turno', () => {
    useChatStore.setState({ streamsByConversation: { 'conv-1': stream() } });
    const { container } = render(
      <AgentThreadHeader agent={agent} conversation={conversation} onBack={vi.fn()} />,
    );
    expect(container.querySelector('[data-activity="running"]')).not.toBeNull();
    expect(screen.getByRole('status', { name: 'Executando' })).toBeTruthy();
    expect(screen.getByText('Executando')).toBeTruthy();
  });

  it('mostra o status da tarefa no header da thread', async () => {
    render(
      <AgentThreadHeader
        agent={agent}
        conversation={{ ...conversation, id: 'conv-task', taskId: 'task-1' }}
        onBack={vi.fn()}
      />,
    );
    const chip = await screen.findByText('Executando');
    expect(chip.closest('header')).not.toBeNull();
    expect(mocks.getAgentTask).toHaveBeenCalledWith('task-1');
  });

  it('mantém o header idle sem turno ativo', () => {
    const { container } = render(
      <AgentThreadHeader agent={agent} conversation={conversation} onBack={vi.fn()} />,
    );
    expect(container.querySelector('[data-activity="running"]')).toBeNull();
    expect(screen.queryByRole('status', { name: 'Executando' })).toBeNull();
  });

  it('mantém o toggle do painel do agente na chrome row única da thread', () => {
    render(<AgentThreadHeader agent={agent} conversation={conversation} onBack={vi.fn()} />);
    const header = screen.getByText('Thread').closest('header');
    expect(header).not.toBeNull();
    const panelToggle = within(header!).getByRole('button', { name: 'Abrir painel do agente' });
    expect(panelToggle.closest('[data-tauri-drag-region]')).not.toBeNull();
    fireEvent.click(panelToggle);
    expect(useUiStore.getState().agentPanelOpen).toBe(true);
  });

  it('usa o cabeçalho plano do layout Code em LayoutTopRow, sem ui-info-card', async () => {
    useChatStore.setState({ streamsByConversation: { 'conv-1': stream() } });
    const { container } = render(
      <AgentThreadHeader agent={agent} conversation={conversation} onBack={vi.fn()} />,
    );
    const header = container.querySelector('header');
    expect(header).not.toBeNull();
    expect(header?.className).toContain('bg-background');
    expect(header?.className).not.toContain('border-b');
    const row = header?.querySelector('[data-tauri-drag-region]');
    expect(row).not.toBeNull();
    expect(row?.className).toContain('h-10');
    expect(header?.querySelector('.ui-info-card')).toBeNull();

    const heading = within(header!).getByRole('heading', { name: 'Thread' });
    expect(heading.classList.contains('text-[13px]')).toBe(true);
    expect(heading.closest('[data-tauri-drag-region]')).toBe(row);
    expect(header?.querySelector('[data-avatar-kind]')?.className).toContain('size-7');
    expect(within(header!).getByText('Irineu')).toBeTruthy();
    expect(within(header!).getByText('Engenheiro · deepseek-v4.1-flash')).toBeTruthy();

    const status = await screen.findByRole('status', { name: 'Executando' });
    const badge = status.closest('.rounded-full');
    expect(badge?.className).toContain('bg-accent-soft');
    expect(badge?.className).toContain('ring-inset');
    expect(within(header!).getByRole('button', { name: 'Abrir painel do agente' })).toBeTruthy();
  });
});
