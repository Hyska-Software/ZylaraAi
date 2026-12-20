import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Bot } from 'lucide-react';
import { toast } from 'sonner';

import { subagentTypeLabel } from '@/components/agents/agentUtils';
import { Spinner } from '@/components/ui';
import { api } from '@/lib/api';
import { useChatStore, useUiStore, type CodeSubagentTab } from '@/lib/store';
import type { Conversation } from '@/lib/types';
import { cn } from '@/lib/utils';
import { ConversationRowStatusChip } from './ConversationRowStatusChip';
import {
  conversationSubagentRows,
  type ConversationSubagentRow,
  type ConversationSubagentStatus,
} from './conversationSubagentRows';
import type { ConversationRowStatus, ConversationRowTone } from './conversationRowMeta';

export interface ConversationSubagentsProps {
  conversationId: string;
  className?: string;
}

const STATUS_META: Record<
  ConversationSubagentStatus,
  { key: string; tone: ConversationRowTone; spinner: boolean }
> = {
  starting: { key: 'common:shell.sidebar.rowStatusRunning', tone: 'accent', spinner: true },
  running: { key: 'agents:subagent.status.running', tone: 'accent', spinner: true },
  done: { key: 'agents:subagent.status.done', tone: 'success', spinner: false },
  error: { key: 'agents:subagent.status.error', tone: 'danger', spinner: false },
  cancelled: { key: 'agents:subagent.status.cancelled', tone: 'muted', spinner: false },
};

/**
 * Expandable sub-level of a Chat conversation row: retained child sessions in
 * launch order, overlaid with the live progress of the current turn.
 */
export function ConversationSubagents({ conversationId, className }: ConversationSubagentsProps) {
  const { t } = useTranslation(['common', 'agents', 'chat']);
  const [children, setChildren] = useState<Conversation[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const live = useChatStore((state) => state.streamsByConversation[conversationId]?.subagents ?? null);
  const messages = useChatStore((state) => state.messagesByConversation[conversationId]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(false);
    void api
      .listSubagentConversations(conversationId)
      .then((value) => {
        if (!cancelled) setChildren(Array.isArray(value) ? value : []);
      })
      .catch(() => {
        if (!cancelled) {
          setChildren([]);
          setError(true);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [conversationId]);

  const rows = useMemo(
    () => conversationSubagentRows({ children, live, messages }),
    [children, live, messages],
  );

  const openSubagent = (row: ConversationSubagentRow) => {
    if (!row.conversationId && !row.taskCallId) return;
    const target: CodeSubagentTab = {
      conversationId: row.conversationId ?? '',
      taskCallId: row.taskCallId,
      subagentType: row.subagentType,
      description: row.description || t('chat:tool.subagentDefault'),
      providerId: row.providerId,
      modelId: row.modelId,
      effort: row.effort,
      prompt: row.prompt,
    };
    const ui = useUiStore.getState();
    if (ui.openCodeSubagent(target) === 'exists') {
      toast.info(t('agents:subagent.alreadyOpen'));
    }
    // Subagent tabs render in the Code center; opening from the Chat sidebar
    // would otherwise leave the new tab invisible.
    if (ui.layoutMode !== 'code' && ui.enabledLayouts.code) {
      ui.setLayoutMode('code');
    }
  };

  if (loading) {
    return (
      <div
        role="status"
        className={cn('flex items-center gap-1.5 px-2.5 py-1 text-[11px] text-foreground-subtle', className)}
      >
        <Spinner size="xs" />
        {t('common:shell.sidebar.subagentsLoading')}
      </div>
    );
  }

  if (error) {
    return (
      <p className={cn('px-2.5 py-1 text-[11px] text-danger', className)}>
        {t('common:shell.sidebar.subagentsError')}
      </p>
    );
  }

  if (rows.length === 0) {
    return (
      <p className={cn('px-2.5 py-1 text-[11px] text-foreground-subtle', className)}>
        {t('common:shell.sidebar.subagentsEmpty')}
      </p>
    );
  }

  return (
    <div className={cn('mb-1 mt-0.5 flex flex-col gap-0.5 border-l border-border/80 pl-2', className)}>
      <p className="px-1.5 pt-0.5 text-[10px] font-medium text-foreground-subtle">
        {t('common:shell.sidebar.subagentsTitle', { count: rows.length })}
      </p>
      <ul className="flex flex-col gap-0.5">
        {rows.map((row) => {
          const meta = STATUS_META[row.status];
          const status: ConversationRowStatus = {
            label: t(meta.key),
            tone: meta.tone,
            spinner: meta.spinner,
          };
          const key = row.conversationId || row.taskCallId;
          return (
            <li key={key}>
              <button
                type="button"
                onClick={() => openSubagent(row)}
                aria-label={`${t('chat:tool.openChat')}: ${row.description}`}
                className={cn(
                  'ui-sidebar-row flex w-full min-w-0 items-center gap-1.5 rounded-xl px-1.5 py-1 text-left',
                  'hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
                )}
              >
                <Bot aria-hidden className="size-3.5 shrink-0 text-foreground-subtle" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[11px] font-medium text-foreground">
                    {row.description || row.conversationId}
                  </span>
                  <span className="block truncate text-[10px] text-foreground-subtle">
                    {subagentTypeLabel(row.subagentType)}
                    {row.modelId ? ` · ${row.modelId}` : ''}
                  </span>
                  {row.live && (row.steps > 0 || row.tokens != null) ? (
                    <span className="flex gap-1.5 text-[10px] tabular-nums text-foreground-subtle">
                      {row.steps > 0 ? t('chat:tool.steps', { count: row.steps }) : null}
                      {row.tokens != null ? t('chat:tool.tokens', { tokens: row.tokens }) : null}
                    </span>
                  ) : null}
                </span>
                <ConversationRowStatusChip status={status} />
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export default ConversationSubagents;
