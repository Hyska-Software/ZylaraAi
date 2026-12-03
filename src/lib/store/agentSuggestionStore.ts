import { create } from 'zustand';

import { api } from '@/lib/api';
import type { AgentSuggestion } from '@/lib/types';

interface AgentSuggestionState {
  byConversation: Record<string, AgentSuggestion[]>;
  load: (conversationId: string) => Promise<void>;
  upsert: (conversationId: string, suggestion: AgentSuggestion) => void;
  resolve: (conversationId: string, id: string, status: 'accepted' | 'dismissed') => void;
}

function merge(list: AgentSuggestion[], incoming: AgentSuggestion): AgentSuggestion[] {
  const index = list.findIndex((item) => item.id === incoming.id);
  if (index < 0) return [...list, incoming];
  const next = [...list];
  next[index] = incoming;
  return next;
}

export const useAgentSuggestionStore = create<AgentSuggestionState>()((set) => ({
  byConversation: {},
  load: async (conversationId) => {
    try {
      const suggestions = await api.listAgentSuggestions(conversationId, 'pending', 20);
      set((state) => ({
        byConversation: { ...state.byConversation, [conversationId]: suggestions },
      }));
    } catch {
      // A failed refresh keeps the last known suggestions; never invent state.
    }
  },
  upsert: (conversationId, suggestion) =>
    set((state) => ({
      byConversation: {
        ...state.byConversation,
        [conversationId]: merge(state.byConversation[conversationId] ?? [], suggestion),
      },
    })),
  resolve: (conversationId, id, status) =>
    set((state) => ({
      byConversation: {
        ...state.byConversation,
        [conversationId]: (state.byConversation[conversationId] ?? []).map((item) =>
          item.id === id ? { ...item, status } : item,
        ),
      },
    })),
}));
