import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/api', () => ({ api: {} }));
vi.mock('sonner', () => ({
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() }),
}));

import { useChatStore } from '@/lib/store/chatStore';
import type { ChatMessage, Conversation } from '@/lib/types';

const conversation: Conversation = {
  id: 'conv-1',
  title: 'Plano',
  createdAt: 1,
  updatedAt: 1,
  pinned: false,
  providerId: 'opencode-go',
  modelId: 'glm-5.3-flash',
  messageCount: 1,
  mode: 'agent',
  agentId: 'agent-1',
};

const userMessage: ChatMessage = {
  id: 'user-1',
  conversationId: 'conv-1',
  role: 'user',
  content: 'oi',
  status: 'complete',
  toolCalls: [],
  citations: [],
  attachments: [],
  createdAt: 1,
};

beforeEach(() => {
  useChatStore.setState({
    conversations: [conversation],
    messagesByConversation: { 'conv-1': [userMessage] },
    streamsByConversation: {},
    activeId: 'conv-1',
  });
});

describe('model fallback note', () => {
  it('appends one system note and never duplicates it', async () => {
    const event = {
      type: 'model_fallback' as const,
      fromProvider: 'openai',
      fromModel: 'gpt-x',
      toProvider: 'opencode-go',
      toModel: 'glm-5.3-flash',
    };
    await useChatStore.getState().applyExternalTurnEvent({
      turnId: 'turn-1',
      conversationId: 'conv-1',
      seq: 1,
      event,
    });
    const first = useChatStore.getState().messagesByConversation['conv-1'];
    const note = first.find((message) => message.role === 'system');
    expect(note?.content).toContain('glm-5.3-flash');

    await useChatStore.getState().applyExternalTurnEvent({
      turnId: 'turn-1',
      conversationId: 'conv-1',
      seq: 2,
      event,
    });
    expect(useChatStore.getState().messagesByConversation['conv-1']).toHaveLength(2);
  });
});
