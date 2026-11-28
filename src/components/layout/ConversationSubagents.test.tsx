// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { Conversation, SubagentLiveState } from '@/lib/types';

const mocks = vi.hoisted(() => ({
  listSubagentConversations: vi.fn(),
  toastInfo: vi.fn(),
}));

vi.mock('@/lib/api', () => ({ api: mocks }));
vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: mocks.toastInfo },
}));

import { useChatStore, useUiStore } from '@/lib/store';
import { ConversationSubagents } from './ConversationSubagents';

function child(id: string, taskCallId: string, createdAt: number): Conversation {
  return {
    id,
    title: `Subagente: ${id}`,
    createdAt,
    updatedAt: createdAt,
    pinned: false,
    providerId: 'opencode-go',
    modelId: 'deepseek-v4.1-flash',
    messageCount: 2,
    lastStatus: 'complete',
    parentConversationId: 'parent-1',
    subagentTaskCallId: taskCallId,
    subagentType: 'review',
    mode: 'code',
  };
}

function liveState(taskCallId: string, conversationId: string): SubagentLiveState {
  return {
    taskCallId,
    conversationId,
    subagentType: 'explore',
    description: 'explorar arquivos',
    prompt: 'list files',
    providerId: 'opencode-go',
    modelId: 'deepseek-v4.1-flash',
    status: 'running',
    startedAt: 10,
    steps: 5,
    text: '',
    reasoning: '',
    trace: [],
    toolCalls: [],
    usage: { totalTokens: 240 },
  };
}

describe('ConversationSubagents', () => {
  beforeEach(() => {
    mocks.listSubagentConversations.mockResolvedValue([]);
    useChatStore.setState({
      streamsByConversation: {},
      messagesByConversation: {},
    });
    useUiStore.setState({
      layoutMode: 'chat',
      enabledLayouts: { chat: true, code: true, agent: true },
      codeSubagentTabs: [],
      codeSubagentTab: null,
      codeView: 'session',
    });
  });

  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('loads children on expand and shows them in launch order', async () => {
    mocks.listSubagentConversations.mockResolvedValue([
      child('child-2', 'task-2', 20),
      child('child-1', 'task-1', 10),
    ]);

    render(<ConversationSubagents conversationId="parent-1" />);

    expect(await screen.findByText('Subagentes · 2')).toBeTruthy();
    const items = screen.getAllByRole('button', { name: /Abrir chat:/ });
    expect(items).toHaveLength(2);
    expect(items[0].textContent).toContain('child-1');
    expect(items[1].textContent).toContain('child-2');
    expect(mocks.listSubagentConversations).toHaveBeenCalledWith('parent-1');
  });

  it('shows live steps and tokens over the retained child', async () => {
    mocks.listSubagentConversations.mockResolvedValue([child('child-1', 'task-1', 10)]);
    useChatStore.setState({
      streamsByConversation: {
        'parent-1': {
          turnId: 'turn-1',
          conversationId: 'parent-1',
          assistantId: 'assistant-1',
          userMessageId: null,
          phase: 'tool',
          step: 1,
          startedAt: 10,
          turnKind: 'user',
          subagents: { 'task-1': liveState('task-1', 'child-1') },
        },
      },
    });

    render(<ConversationSubagents conversationId="parent-1" />);

    const row = await screen.findByRole('button', { name: /Abrir chat: explorar arquivos/ });
    await waitFor(() => expect(row.textContent).toContain('5'));
    expect(row.textContent).toContain('240');
    expect(row.textContent).toContain('em execução');
  });

  it('opens a retained child as a Code subagent tab', async () => {
    mocks.listSubagentConversations.mockResolvedValue([child('child-1', 'task-1', 10)]);

    render(<ConversationSubagents conversationId="parent-1" />);
    fireEvent.click(await screen.findByRole('button', { name: /Abrir chat: child-1/ }));

    const state = useUiStore.getState();
    expect(state.codeView).toBe('subagent');
    expect(state.layoutMode).toBe('code');
    expect(state.codeSubagentTabs).toHaveLength(1);
    expect(state.codeSubagentTab).toMatchObject({
      conversationId: 'child-1',
      taskCallId: 'task-1',
      subagentType: 'review',
    });
  });

  it('warns when the subagent tab is already open', async () => {
    mocks.listSubagentConversations.mockResolvedValue([child('child-1', 'task-1', 10)]);

    render(<ConversationSubagents conversationId="parent-1" />);
    const row = await screen.findByRole('button', { name: /Abrir chat: child-1/ });
    fireEvent.click(row);
    fireEvent.click(row);

    expect(mocks.toastInfo).toHaveBeenCalledTimes(1);
    expect(useUiStore.getState().codeSubagentTabs).toHaveLength(1);
  });

  it('shows an empty state and a load failure', async () => {
    const view = render(<ConversationSubagents conversationId="parent-1" />);
    expect(await screen.findByText('Nenhum subagente nesta conversa.')).toBeTruthy();

    view.unmount();
    mocks.listSubagentConversations.mockRejectedValueOnce(new Error('offline'));
    render(<ConversationSubagents conversationId="parent-1" />);
    expect(await screen.findByText('Não foi possível carregar os subagentes.')).toBeTruthy();
  });
});
