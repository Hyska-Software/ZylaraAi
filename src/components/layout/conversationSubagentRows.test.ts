// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import type { ChatMessage, Conversation, SubagentLiveState, ToolCallRecord } from '@/lib/types';
import { conversationSubagentRows, runningSubagentCount } from './conversationSubagentRows';

function child(
  id: string,
  taskCallId: string,
  createdAt: number,
  overrides: Partial<Conversation> = {},
): Conversation {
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
    ...overrides,
  };
}

function tool(taskCallId: string, conversationId: string, overrides: Partial<ToolCallRecord> = {}): ToolCallRecord {
  return {
    id: taskCallId,
    name: 'task',
    arguments: '{}',
    status: 'done',
    presentation: {
      kind: 'subagent',
      description: `task ${taskCallId}`,
      subagentType: 'review',
      conversationId,
      providerId: 'opencode-go',
      modelId: 'deepseek-v4.1-flash',
      steps: 4,
      usage: { totalTokens: 120 },
    },
    ...overrides,
  };
}

function message(toolCalls: ToolCallRecord[]): ChatMessage {
  return {
    id: 'assistant-1',
    conversationId: 'parent-1',
    role: 'assistant',
    content: '',
    status: 'complete',
    toolCalls,
    citations: [],
    attachments: [],
    createdAt: 3,
  };
}

function live(
  taskCallId: string,
  conversationId: string,
  overrides: Partial<SubagentLiveState> = {},
): SubagentLiveState {
  return {
    taskCallId,
    conversationId,
    subagentType: 'explore',
    description: 'live task',
    prompt: 'find files',
    providerId: 'opencode-go',
    modelId: 'deepseek-v4.1-flash',
    status: 'running',
    startedAt: 10,
    steps: 7,
    text: '',
    reasoning: '',
    trace: [],
    toolCalls: [],
    usage: { totalTokens: 300 },
    ...overrides,
  };
}

describe('conversationSubagentRows', () => {
  it('falls back to createdAt ascending when the parent transcript is not loaded', () => {
    const rows = conversationSubagentRows({
      children: [child('child-2', 'task-2', 20), child('child-1', 'task-1', 10)],
      live: null,
      messages: undefined,
    });

    expect(rows.map((row) => row.conversationId)).toEqual(['child-1', 'child-2']);
    expect(rows[0].description).toBe('child-1');
    expect(rows[0].status).toBe('done');
  });

  it('uses parent tool-call order as the authoritative launch order', () => {
    const rows = conversationSubagentRows({
      children: [child('child-1', 'task-1', 10), child('child-2', 'task-2', 20)],
      live: null,
      messages: [message([tool('task-2', 'child-2'), tool('task-1', 'child-1')])],
    });

    expect(rows.map((row) => row.conversationId)).toEqual(['child-2', 'child-1']);
    expect(rows[0].steps).toBe(4);
    expect(rows[0].tokens).toBe(120);
  });

  it('merges live progress without duplicating the retained child', () => {
    const rows = conversationSubagentRows({
      children: [child('child-1', 'task-1', 10), child('child-2', 'task-2', 20)],
      live: { 'task-1': live('task-1', 'child-1') },
      messages: undefined,
    });

    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      conversationId: 'child-1',
      status: 'running',
      steps: 7,
      tokens: 300,
      live: true,
      prompt: 'find files',
    });
    expect(rows[1]).toMatchObject({ conversationId: 'child-2', status: 'done', live: false });
  });

  it('keeps a live child that has no retained row yet', () => {
    const rows = conversationSubagentRows({
      children: [],
      live: { 'task-3': live('task-3', 'child-3') },
      messages: undefined,
    });

    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ conversationId: 'child-3', taskCallId: 'task-3' });
  });

  it('preserves terminal child statuses and maps incomplete to error', () => {
    const rows = conversationSubagentRows({
      children: [
        child('child-1', 'task-1', 10, { lastStatus: 'error' }),
        child('child-2', 'task-2', 20, { lastStatus: 'incomplete' }),
        child('child-3', 'task-3', 30, { lastStatus: 'cancelled' }),
        child('child-4', 'task-4', 40, { lastStatus: null }),
      ],
      live: null,
      messages: undefined,
    });

    expect(rows.map((row) => row.status)).toEqual(['error', 'error', 'cancelled', 'done']);
  });
});

describe('runningSubagentCount', () => {
  it('returns zero when there is no live subagent state', () => {
    expect(runningSubagentCount(null)).toBe(0);
    expect(runningSubagentCount(undefined)).toBe(0);
    expect(runningSubagentCount({})).toBe(0);
  });

  it('counts only entries still running', () => {
    const subagents = {
      'task-1': live('task-1', 'child-1'),
      'task-2': live('task-2', 'child-2', { status: 'done' }),
      'task-3': live('task-3', 'child-3', { status: 'error' }),
      'task-4': live('task-4', 'child-4', { status: 'cancelled' }),
    };

    expect(runningSubagentCount(subagents)).toBe(1);
  });

  it('returns zero when every live subagent has finished', () => {
    expect(
      runningSubagentCount({
        'task-1': live('task-1', 'child-1', { status: 'done' }),
        'task-2': live('task-2', 'child-2', { status: 'cancelled' }),
      }),
    ).toBe(0);
  });
});
