import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Bot, ChevronRight } from 'lucide-react';
import { toast } from 'sonner';

import { Spinner } from '@/components/ui';
import { api } from '@/lib/api';
import { useUiStore } from '@/lib/store';
import type { Conversation } from '@/lib/types';
import { cn } from '@/lib/utils';
import {
  subagentDescription,
  subagentTypeLabel,
} from '@/components/agents/agentUtils';
import {
  AGENT_INFO_CARD,
  AGENT_INFO_HEADER_DIVIDER,
  AGENT_INFO_SUBTLE,
  AGENT_INFO_TILE,
  AGENT_INFO_TILE_TONES,
  AGENT_INFO_TITLE,
} from './agentInfoStyles';

export interface SubagentListProps {
  conversationId: string;
  className?: string;
}

/**
 * Audit list of retained child sessions for a parent Code session. Hidden from
 * the sidebar, but all outcomes (done/error/cancelled) remain inspectable.
 * Styled as a Clesson info card with a Bot tile header and actionable rows.
 */
export function SubagentList({ conversationId, className }: SubagentListProps) {
  const { t } = useTranslation('agents');
  const [items, setItems] = useState<Conversation[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    void api
      .listSubagentConversations(conversationId)
      .then((value) => {
        if (!cancelled) setItems(Array.isArray(value) ? value : []);
      })
      .catch(() => {
        if (!cancelled) setItems([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [conversationId]);

  if (loading) {
    return (
      <section
        aria-busy="true"
        className={cn(AGENT_INFO_CARD, className)}
      >
        <div className="flex items-center gap-2.5 px-3.5 py-3 text-[11px] font-medium text-foreground-muted">
          <span
            aria-hidden
            className={cn(AGENT_INFO_TILE, AGENT_INFO_TILE_TONES.accent)}
          >
            <Spinner size="sm" />
          </span>
          <span>{t('subagent.loading')}</span>
        </div>
      </section>
    );
  }

  if (items.length === 0) {
    return (
      <section className={cn(AGENT_INFO_CARD, className)}>
        <div className="flex items-center gap-2.5 px-3.5 py-3 text-[12px] leading-relaxed text-foreground-muted">
          <span
            aria-hidden
            className={cn(AGENT_INFO_TILE, AGENT_INFO_TILE_TONES.neutral)}
          >
            <Bot className="size-4" strokeWidth={1.75} />
          </span>
          <p className="min-w-0">{t('subagent.empty')}</p>
        </div>
      </section>
    );
  }

  return (
    <section className={cn(AGENT_INFO_CARD, className)}>
      <header className={AGENT_INFO_HEADER_DIVIDER}>
        <span
          aria-hidden
          className={cn(AGENT_INFO_TILE, AGENT_INFO_TILE_TONES.accent)}
        >
          <Bot className="size-4" strokeWidth={1.75} />
        </span>
        <h3 className={cn(AGENT_INFO_TITLE, 'flex-1')}>
          {t('subagent.titleCount', { count: items.length })}
        </h3>
      </header>

      <div className="p-2.5">
        <ul className="flex min-w-0 flex-col gap-1.5">
          {items.map((item) => (
            <li key={item.id}>
              <button
                type="button"
                onClick={() => {
                  const result = useUiStore.getState().openCodeSubagent({
                    conversationId: item.id,
                    taskCallId: item.subagentTaskCallId ?? '',
                    subagentType: item.subagentType ?? 'general',
                    description: subagentDescription(item.title),
                    providerId: item.providerId,
                    modelId: item.modelId,
                    effort: null,
                    prompt: null,
                  });
                  if (result === 'exists') {
                    toast.info(t('subagent.alreadyOpen'));
                  }
                }}
                className={cn(
                  'group flex w-full min-w-0 items-center gap-2.5 rounded-xl bg-background/45 px-2.5 py-2 text-left',
                  'ring-1 ring-inset ring-border/60 transition-colors duration-150',
                  'hover:bg-accent-soft/30 hover:ring-accent/25',
                  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
                  'motion-reduce:transition-none',
                )}
              >
                <span
                  aria-hidden
                  className={cn(
                    'flex size-7 shrink-0 items-center justify-center rounded-lg ring-1 ring-inset',
                    AGENT_INFO_TILE_TONES.accent,
                  )}
                >
                  <Bot className="size-3.5" strokeWidth={1.75} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[12px] font-semibold leading-snug text-foreground">
                    {item.title}
                  </span>
                  <span className={cn('mt-0.5 block truncate', AGENT_INFO_SUBTLE)}>
                    {subagentTypeLabel(item.subagentType ?? 'general')}{' '}
                    · {item.providerId}/{item.modelId}
                  </span>
                </span>
                <ChevronRight
                  aria-hidden
                  className="size-3.5 shrink-0 text-foreground-subtle transition-transform duration-150 ease-out-soft group-hover:translate-x-0.5 motion-reduce:transition-none motion-reduce:group-hover:translate-x-0"
                />
              </button>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

export default SubagentList;
