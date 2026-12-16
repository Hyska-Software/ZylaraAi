import { describe, expect, it } from 'vitest';

import type {
  ChatMessage,
  Conversation,
  SubagentLiveState,
  ToolCallRecord,
} from '@/lib/types';
import { agentSubagentCards } from './agentSubagentCards';

function child(overrides: Partial<Conversation> = {}): Conversation {
  return {
    id: 'child-1',
    title: 'Subagente: Revisar o diff',
    createdAt: 100,
    updatedAt: 200,
    pinned: false,
    providerId: 'opencode-go',
    modelId: 'deepseek-v4.1-flash',
    messageCount: 2,
    lastStatus: 'complete',
    parentConversationId: 'parent-1',
    subagentTaskCallId: 'task-1',
    subagentType: 'review',
    ...overrides,
  };
}

function parentMessage(toolCalls: ToolCallRecord[]): ChatMessage {
  return {
    id: 'message-1',
    conversationId: 'parent-1',
    role: 'assistant',
    content: '',
    status: 'complete',
    toolCalls,
    citations: [],
    attachments: [],
    createdAt: 1,
  };
}

function subagentTool(
  overrides: Partial<ToolCallRecord> & Pick<ToolCallRecord, 'id'>,
): ToolCallRecord {
  return {
    name: 'task',
    arguments: '{}',
    status: 'done',
    result: null,
    ...overrides,
  };
}

function liveState(overrides: Partial<SubagentLiveState> = {}): SubagentLiveState {
  return {
    taskCallId: 'task-1',
    conversationId: 'child-1',
    subagentType: 'review',
    description: 'Revisar o diff',
    prompt: 'Revise o diff atual',
    providerId: 'opencode-go',
    modelId: 'deepseek-v4.1-flash',
    status: 'running',
    startedAt: 100,
    steps: 1,
    text: '',
    reasoning: '',
    trace: [],
    toolCalls: [],
    ...overrides,
  };
}

describe('agentSubagentCards', () => {
  it('merges children, persisted task tools and live state in launch order', () => {
    const liveUsage = { totalTokens: 900, durationMs: 2500 };
    const cards = agentSubagentCards({
      children: [
        child({
          id: 'child-1',
          title: 'Subagente: Primeira',
          preview: 'prompt guardado',
          subagentTaskCallId: 'task-1',
          createdAt: 100,
          updatedAt: 500,
        }),
        child({
          id: 'child-2',
          title: 'Subagente: Segunda',
          preview: null,
          subagentTaskCallId: 'task-2',
          subagentType: 'explore',
          createdAt: 200,
          updatedAt: 600,
        }),
      ],
      messages: [
        parentMessage([
          subagentTool({
            id: 'task-2',
            status: 'done',
            startedAt: 1000,
            finishedAt: 2500,
            arguments: JSON.stringify({ prompt: 'Prompt 2' }),
            presentation: {
              kind: 'subagent',
              description: 'Segunda tarefa',
              subagentType: 'explore',
              conversationId: 'child-2',
              providerId: 'opencode-go',
              modelId: 'deepseek-v4.1-flash',
              effort: 'low',
              steps: 2,
              durationMs: 1500,
              usage: { totalTokens: 400 },
            },
          }),
          subagentTool({
            id: 'task-1',
            status: 'done',
            startedAt: 100,
            finishedAt: 4100,
            arguments: 'not-json',
            presentation: {
              kind: 'subagent',
              description: 'Primeira',
              subagentType: 'review',
              conversationId: 'child-1',
              providerId: 'opencode-go',
              modelId: 'deepseek-v4.1-flash',
              effort: 'high',
              steps: 5,
              durationMs: 4000,
              usage: { inputTokens: 100, outputTokens: 50 },
            },
          }),
        ]),
      ],
      live: {
        'task-2': liveState({
          taskCallId: 'task-2',
          conversationId: 'child-2',
          subagentType: 'explore',
          description: 'Segunda ao vivo',
          prompt: 'Prompt vivo',
          effort: 'medium',
          status: 'running',
          startedAt: 2000,
          steps: 4,
          text: '  Texto ao vivo  ',
          usage: liveUsage,
          durationMs: 2500,
        }),
      },
    });

    expect(cards.map((card) => card.taskCallId)).toEqual(['task-2', 'task-1']);

    expect(cards[0]).toMatchObject({
      conversationId: 'child-2',
      description: 'Segunda ao vivo',
      subagentType: 'explore',
      status: 'running',
      live: true,
      steps: 4,
      tokens: 900,
      durationMs: 2500,
      effort: 'medium',
      prompt: 'Prompt vivo',
      text: 'Texto ao vivo',
      error: null,
      startedAt: 2000,
      updatedAt: 2500,
      usage: liveUsage,
    });

    expect(cards[1]).toMatchObject({
      conversationId: 'child-1',
      description: 'Primeira',
      subagentType: 'review',
      status: 'done',
      live: false,
      steps: 5,
      tokens: 150,
      durationMs: 4000,
      effort: 'high',
      prompt: 'prompt guardado',
      text: null,
      error: null,
      startedAt: 100,
      updatedAt: 4100,
      usage: { inputTokens: 100, outputTokens: 50 },
    });
  });

  it('prefers live error, text and duration over persisted data', () => {
    const cards = agentSubagentCards({
      children: [child()],
      messages: [
        parentMessage([
          subagentTool({
            id: 'task-1',
            status: 'done',
            result: 'ok',
            startedAt: 5,
            finishedAt: 1005,
            presentation: {
              kind: 'subagent',
              description: 'Revisar o diff',
              subagentType: 'review',
              conversationId: 'child-1',
              steps: 3,
              durationMs: 1000,
              usage: { totalTokens: 10 },
            },
          }),
        ]),
      ],
      live: {
        'task-1': liveState({
          status: 'error',
          error: '  Taxa limite atingida  ',
          text: 'texto parcial',
          durationMs: 700,
          usage: { inputTokens: 20, outputTokens: 30 },
        }),
      },
    });

    expect(cards).toHaveLength(1);
    expect(cards[0]).toMatchObject({
      status: 'error',
      error: 'Taxa limite atingida',
      text: 'texto parcial',
      durationMs: 700,
      tokens: 50,
      updatedAt: 800,
    });
  });

  it('falls back to persisted tool errors and child fields', () => {
    const cards = agentSubagentCards({
      children: [
        child({
          lastStatus: 'error',
          createdAt: 10,
          updatedAt: 20,
          preview: 'Investigar a falha',
        }),
      ],
      messages: [
        parentMessage([
          subagentTool({
            id: 'task-1',
            status: 'error',
            result: '  Falha persistida  ',
            startedAt: 100,
            finishedAt: 400,
            presentation: {
              kind: 'subagent',
              description: 'Revisar o diff',
              subagentType: 'review',
              conversationId: 'child-1',
            },
          }),
          subagentTool({
            id: 'read-1',
            name: 'read_file',
            status: 'done',
          }),
        ]),
      ],
      live: null,
    });

    expect(cards).toHaveLength(1);
    expect(cards[0]).toMatchObject({
      status: 'error',
      error: 'Falha persistida',
      prompt: 'Investigar a falha',
      durationMs: 300,
      tokens: null,
      text: null,
      startedAt: 100,
      updatedAt: 400,
    });
  });

  it('keeps a child-only subagent with no metrics or messages', () => {
    const cards = agentSubagentCards({
      children: [
        child({
          id: 'child-only',
          title: 'Subagente:',
          subagentTaskCallId: null,
          createdAt: 50,
          updatedAt: 75,
          preview: null,
        }),
      ],
      messages: undefined,
      live: undefined,
    });

    expect(cards).toEqual([
      expect.objectContaining({
        taskCallId: '',
        conversationId: 'child-only',
        description: '',
        status: 'done',
        steps: 0,
        tokens: null,
        durationMs: null,
        usage: null,
        prompt: null,
        error: null,
        text: null,
        startedAt: 50,
        updatedAt: 75,
      }),
    ]);
  });
});
