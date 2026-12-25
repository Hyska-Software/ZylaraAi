import { useTranslation } from 'react-i18next';

import { useAgentStore } from '@/lib/store';
import type { MessageReaction } from '@/lib/types';
import { cn } from '@/lib/utils';

export interface AgentMessageReactionsProps {
  reactions?: MessageReaction[];
  /** Extra positioning classes (the pill overlaps the bubble edge like WhatsApp). */
  className?: string;
}

/**
 * WhatsApp-style reaction pills attached to a message bubble. Each pill shows
 * the emoji and exposes the reacting agent (when known) as its accessible name.
 */
export function AgentMessageReactions({ reactions, className }: AgentMessageReactionsProps) {
  const { t } = useTranslation('agents');
  const agentsById = useAgentStore((state) => state.agentsById);
  if (!reactions || reactions.length === 0) return null;

  return (
    <div
      data-agent-reactions="true"
      className={cn('relative z-10 flex max-w-full flex-wrap items-center justify-end gap-1', className)}
    >
      {reactions.map((reaction, index) => {
        const agentName = reaction.agentId
          ? (agentsById[reaction.agentId]?.name ?? t('reactions.unknownAgent'))
          : t('reactions.unknownAgent');
        const label = t('reactions.agentReacted', { name: agentName, emoji: reaction.emoji });
        return (
          <span
            key={`${reaction.agentId ?? 'agent'}-${reaction.createdAt}-${index}`}
            role="img"
            aria-label={label}
            title={label}
            data-agent-reaction={reaction.emoji}
            className="inline-flex h-6 min-w-6 items-center justify-center rounded-full bg-surface-raised px-1.5 text-[13px] leading-none text-foreground shadow-sm"
          >
            <span aria-hidden="true">{reaction.emoji}</span>
          </span>
        );
      })}
    </div>
  );
}
