import { useEffect, useMemo, useState } from 'react';

import { api } from '@/lib/api';
import { useChatStore } from '@/lib/store';
import type { Conversation } from '@/lib/types';

import { conversationSubagentRows } from './conversationSubagentRows';

interface LoadedChildren {
  conversationId: string;
  children: Conversation[];
}

/**
 * Number of subagents a sidebar row would show when expanded.
 *
 * Uses the same sources as `ConversationSubagents` (retained children, live turn
 * state and persisted `task` presentations) so a row only offers the toggle
 * when there is something to list. Retained children are hidden from the normal
 * conversation list, so they have to be loaded per parent.
 */
export function useConversationSubagentCount(
  conversationId: string,
  updatedAt?: number,
): number {
  const [loaded, setLoaded] = useState<LoadedChildren | null>(null);
  const live = useChatStore(
    (state) => state.streamsByConversation[conversationId]?.subagents ?? null,
  );
  const messages = useChatStore((state) => state.messagesByConversation[conversationId]);
  const liveActive = useMemo(
    () => Object.values(live ?? {}).some((entry) => entry.status === 'running'),
    [live],
  );

  useEffect(() => {
    let cancelled = false;
    void api
      .listSubagentConversations(conversationId)
      .then((value) => {
        if (!cancelled) {
          setLoaded({ conversationId, children: Array.isArray(value) ? value : [] });
        }
      })
      .catch(() => {
        if (!cancelled) setLoaded({ conversationId, children: [] });
      });
    return () => {
      cancelled = true;
    };
    // A finished live turn persists its child; `updatedAt` changes when the
    // parent is written. Re-run only on those boundaries, not on every delta.
  }, [conversationId, updatedAt, liveActive]);

  const children = loaded?.conversationId === conversationId ? loaded.children : [];
  return useMemo(
    () => conversationSubagentRows({ children, live, messages }).length,
    [children, live, messages],
  );
}

export default useConversationSubagentCount;
