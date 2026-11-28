// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, renderHook, waitFor } from '@testing-library/react';
import type { ChatMessage, Conversation, SubagentLiveState } from '@/lib/types';

const mocks = vi.hoisted(() => ({ listSubagentConversations: vi.fn() }));

vi.mock('@/lib/api', () => ({ api: mocks }));

import { useChatStore } from '@/lib/store';
import { useConversationSubagentCount } from './useConversationSubagentCount';

function child(id: string): Conversation {
  return {
    id,
    title: `Subagente: ${id}`,
    createdAt: 2,
    updatedAt: 2,
    pinned: false,
    providerId: 'opencode-go',
    modelId: 'deepseek-v4.1-flash',
    messageCount: 2,
    lastStatus: 'complete',
    parentConversationId: 'parent-1',
    subagentTaskCallId: `task-${id}`,
    subagentType: 'review',
    mode: 'code',
  };
}

function live(): SubagentLiveState {
  return {
    taskCallId: 'task-live',
    conversationId: 'child-live',
    subagentType: 'explore',
    description: 'explorar arquivos',
    prompt: 'list files',
    providerId: 'opencode-go',
    modelId: 'deepseek-v4.1-flash',
    status: 'running',
    startedAt: 10,
    steps: 0,
    text: '',
    reasoning: '',
    trace: [],
    toolCalls: [],
  };
}

function messageWithSubagentTool(
  conversationId = 'child-tool',
  taskCallId = 'task-tool',
): ChatMessage {
  return {
    id: 'assistant-1',
    conversationId: 'parent-1',
    role: 'assistant',
    content: '',
    status: 'complete',
    toolCalls: [
      {
        id: taskCallId,
        name: 'task',
        arguments: '{}',
        status: 'done',
        presentation: {
          kind: 'subagent',
          description: 'revisar diff',
          subagentType: 'review',
          conversationId,
        },
      },
    ],
    citations: [],
    attachments: [],
    createdAt: 3,
  };
}

beforeEach(() => {
  mocks.listSubagentConversations.mockReset();
  mocks.listSubagentConversations.mockResolvedValue([]);
  useChatStore.setState({ streamsByConversation: {}, messagesByConversation: {} });
});

afterEach(cleanup);

describe('useConversationSubagentCount', () => {
  it('returns zero when the conversation has no subagents', async () => {
    const { result } = renderHook(() => useConversationSubagentCount('parent-1'));
    await waitFor(() => expect(mocks.listSubagentConversations).toHaveBeenCalledWith('parent-1'));
    expect(result.current).toBe(0);
  });

  it('counts retained children', async () => {
    mocks.listSubagentConversations.mockResolvedValue([child('child-1'), child('child-2')]);
    const { result } = renderHook(() => useConversationSubagentCount('parent-1'));
    await waitFor(() => expect(result.current).toBe(2));
  });

  it('counts a live subagent even before its child is retained', async () => {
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
          subagents: { 'task-live': live() },
        },
      },
    });
    const { result } = renderHook(() => useConversationSubagentCount('parent-1'));
    await waitFor(() => expect(result.current).toBe(1));
  });

  it('counts persisted task presentations from the parent transcript', async () => {
    useChatStore.setState({ messagesByConversation: { 'parent-1': [messageWithSubagentTool()] } });
    const { result } = renderHook(() => useConversationSubagentCount('parent-1'));
    await waitFor(() => expect(result.current).toBe(1));
  });

  it('deduplicates a retained child, a live state and a tool call for the same subagent', async () => {
    mocks.listSubagentConversations.mockResolvedValue([child('child-1')]);
    const running = live();
    running.conversationId = 'child-1';
    running.taskCallId = 'task-child-1';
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
          subagents: { 'task-child-1': running },
        },
      },
      messagesByConversation: {
        'parent-1': [messageWithSubagentTool('child-1', 'task-child-1')],
      },
    });
    const { result } = renderHook(() => useConversationSubagentCount('parent-1'));
    await waitFor(() => expect(result.current).toBe(1));
  });

  it('reloads children when the parent conversation is updated', async () => {
    mocks.listSubagentConversations.mockResolvedValueOnce([]).mockResolvedValueOnce([child('child-1')]);
    const { result, rerender } = renderHook(
      ({ updatedAt }) => useConversationSubagentCount('parent-1', updatedAt),
      { initialProps: { updatedAt: 1 } },
    );
    await waitFor(() => expect(mocks.listSubagentConversations).toHaveBeenCalledTimes(1));
    expect(result.current).toBe(0);

    rerender({ updatedAt: 2 });
    await waitFor(() => expect(result.current).toBe(1));
    expect(mocks.listSubagentConversations).toHaveBeenCalledTimes(2);
  });

  it('reloads children when a live turn finishes', async () => {
    const running = live();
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
          subagents: { 'task-live': running },
        },
      },
    });
    mocks.listSubagentConversations.mockResolvedValueOnce([]).mockResolvedValueOnce([child('child-1')]);
    const { result } = renderHook(() => useConversationSubagentCount('parent-1'));
    await waitFor(() => expect(result.current).toBe(1));
    await waitFor(() => expect(mocks.listSubagentConversations).toHaveBeenCalledTimes(1));

    useChatStore.setState({
      streamsByConversation: {
        'parent-1': {
          turnId: 'turn-1',
          conversationId: 'parent-1',
          assistantId: 'assistant-1',
          userMessageId: null,
          phase: 'text',
          step: 1,
          startedAt: 10,
          turnKind: 'user',
          subagents: { 'task-live': { ...running, status: 'done' } },
        },
      },
    });

    await waitFor(() => expect(mocks.listSubagentConversations).toHaveBeenCalledTimes(2));
    expect(result.current).toBe(2);
  });

  it('hides the toggle when the child listing fails', async () => {
    mocks.listSubagentConversations.mockRejectedValueOnce(new Error('offline'));
    const { result } = renderHook(() => useConversationSubagentCount('parent-1'));
    await waitFor(() => expect(mocks.listSubagentConversations).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(result.current).toBe(0));
  });
});
