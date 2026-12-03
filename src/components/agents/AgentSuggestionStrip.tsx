import { useEffect } from 'react';

import { AgentSuggestionCard } from './AgentSuggestionCard';
import { useAgentSuggestionStore } from '@/lib/store';

/** Inline, out-of-band suggestions above the transcript of one thread. */
export function AgentSuggestionStrip({ conversationId }: { conversationId: string }) {
  const byConversation = useAgentSuggestionStore((state) => state.byConversation);
  const load = useAgentSuggestionStore((state) => state.load);
  useEffect(() => {
    void load(conversationId);
  }, [conversationId, load]);
  const suggestions = (byConversation[conversationId] ?? []).filter(
    (suggestion) => suggestion.status === 'pending',
  );
  if (suggestions.length === 0) return null;
  return (
    <div className="shrink-0 space-y-2 border-b border-border/70 px-3 py-2">
      {suggestions.map((suggestion) => (
        <AgentSuggestionCard key={suggestion.id} suggestion={suggestion} />
      ))}
    </div>
  );
}
