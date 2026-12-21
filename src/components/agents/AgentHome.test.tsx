// @vitest-environment jsdom
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

const mocks = vi.hoisted(() => ({
  getAgentUsage: vi.fn(),
}));

vi.mock('@/lib/api', () => ({ api: mocks }));
vi.mock('@/components/chat/ChatView', () => ({
  ChatView: ({ welcome }: { welcome?: ReactNode }) => <div>{welcome}</div>,
}));

import { useAgentStore, useAppStore, useChatStore, useUiStore } from '@/lib/store';
import type { Agent, Conversation } from '@/lib/types';
import { AgentHome } from './AgentHome';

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
  workspaceId: null,
  permissionMode: 'edit',
  archivedAt: null,
  createdAt: 1,
  updatedAt: 1,
  threadCount: 2,
  lastActiveAt: null,
};

function conversation(overrides: Partial<Conversation> = {}): Conversation {
  return {
    id: 'thread',
    title: 'Conversa',
    createdAt: 1,
    updatedAt: 1,
    pinned: false,
    providerId: 'opencode-go',
    modelId: 'deepseek-v4.1-flash',
    messageCount: 0,
    mode: 'agent',
    agentId: 'agent-1',
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getAgentUsage.mockResolvedValue(null);
  useAgentStore.setState({
    agentsById: { 'agent-1': agent },
    orderedIds: ['agent-1'],
    status: 'ready',
    error: null,
    mutationById: {},
    initialized: true,
  });
  useAppStore.setState({ providers: [] });
  useUiStore.setState({ agentEditor: null, agentAvatarEditor: null });
});

afterEach(() => cleanup());

describe('AgentHome — primary conversation', () => {
  it('renders the Clesson agent welcome with dot grid, unframed hero and ui-card starters', async () => {
    useChatStore.setState({
      conversations: [conversation({ id: 'recent', title: 'Recent conversation' })],
      activeId: null,
      messagesByConversation: {},
      streamsByConversation: {},
      streaming: null,
      openConversation: vi.fn().mockResolvedValue(undefined),
    });

    render(<AgentHome agent={{ ...agent, starters: ['Organize my day'] }} />);

    expect(await screen.findByRole('heading', { level: 1, name: agent.name })).toBeTruthy();
    expect(screen.getByText('Organize my day')).toBeTruthy();
    expect(screen.getByText('Recent conversation')).toBeTruthy();
    expect(screen.getByRole('heading', { name: /Comece com|Start with/i })).toBeTruthy();

    const grid = document.querySelector('.agent-grid');
    expect(grid?.closest('[aria-hidden="true"]')).toBeTruthy();
    expect(document.querySelector('.agent-ambient')).toBeNull();
    expect(document.querySelector('.agent-blob')).toBeNull();
    expect(document.querySelector('.agent-halo')).toBeNull();
    expect(document.querySelector('.agent-frame.rounded-3xl')).toBeNull();

    const avatarMark = document.querySelector<HTMLElement>('[data-avatar-kind]');
    expect(avatarMark?.className).not.toContain('bg-surface-active/70');
    expect(avatarMark?.parentElement?.className).not.toContain('agent-frame');

    const starter = screen.getByRole('button', { name: /Organize my day/ });
    expect(starter.className).toContain('ui-card');
    expect(starter.className).toContain('agent-reveal');
    expect(screen.getByRole('list').children).toHaveLength(1);

    const newConversation = screen.getByRole('button', { name: /Nova conversa|New conversation/i });
    expect(newConversation.className).toContain('ui-btn-primary');
  });

  it('keeps the primary out of recents and opens it from the dedicated button', async () => {
    const openConversation = vi.fn().mockResolvedValue(undefined);
    useChatStore.setState({
      conversations: [
        conversation({ id: 'normal', title: 'Outra', updatedAt: 99 }),
        conversation({ id: 'main', title: 'Principal', isMain: true, pinned: true }),
      ],
      activeId: null,
      messagesByConversation: {},
      streamsByConversation: {},
      streaming: null,
      openConversation,
    });

    render(<AgentHome agent={agent} />);

    expect(await screen.findByText('Outra')).toBeTruthy();
    expect(screen.queryByText('Principal')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Abrir conversa principal' }));
    expect(openConversation).toHaveBeenCalledWith('main');
  });

  it('shows task-owned sessions among recent conversations and opens them', async () => {
    const taskThread = conversation({
      id: 'task-thread',
      title: 'Tarefa delegada',
      taskId: 'task-1',
      updatedAt: 99,
    });
    const openConversation = vi.fn().mockResolvedValue(undefined);
    useChatStore.setState({
      conversations: [taskThread],
      activeId: null,
      messagesByConversation: {},
      streamsByConversation: {},
      streaming: null,
      openConversation,
    });

    render(<AgentHome agent={agent} />);

    fireEvent.click(await screen.findByRole('button', { name: /Tarefa delegada/ }));

    expect(openConversation).toHaveBeenCalledWith(taskThread.id);
  });
});
