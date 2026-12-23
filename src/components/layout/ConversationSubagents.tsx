import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, Bot, Loader2, Sparkles } from 'lucide-react';
import { toast } from 'sonner';

import { subagentTypeLabel } from '@/components/agents/agentUtils';
import { Spinner } from '@/components/ui';
import { api } from '@/lib/api';
import { effortLabel, modelDisplayName } from '@/lib/catalog';
import { useChatStore, useUiStore, type CodeSubagentTab } from '@/lib/store';
import type { Conversation } from '@/lib/types';
import { cn, formatTokens } from '@/lib/utils';
import {
  conversationSubagentRows,
  type ConversationSubagentRow,
  type ConversationSubagentStatus,
} from './conversationSubagentRows';

export interface ConversationSubagentsProps {
  conversationId: string;
  className?: string;
}

const STATUS_META: Record<ConversationSubagentStatus, { key: string; spinner: boolean }> = {
  starting: { key: 'common:shell.sidebar.rowStatusRunning', spinner: true },
  running: { key: 'agents:subagent.status.running', spinner: true },
  done: { key: 'agents:subagent.status.done', spinner: false },
  error: { key: 'agents:subagent.status.error', spinner: false },
  cancelled: { key: 'agents:subagent.status.cancelled', spinner: false },
};

/** Soft semantic pills (Clesson badges) for the subagent status column. */
const STATUS_TONE_CLASS: Record<ConversationSubagentStatus, string> = {
  starting: 'bg-accent-soft/80 text-accent',
  running: 'bg-accent-soft/80 text-accent',
  done: 'bg-success-soft/80 text-success',
  error: 'bg-danger-soft text-danger',
  cancelled: 'bg-surface-hover/80 text-foreground-subtle',
};

/** Tonal 24px icon tiles matching the Clesson info-card recipe. */
const ICON_TONE_CLASS: Record<ConversationSubagentStatus, string> = {
  starting: 'bg-accent-soft text-accent ring-accent/20',
  running: 'bg-accent-soft text-accent ring-accent/20',
  done: 'bg-surface-hover/70 text-foreground-muted ring-border/60',
  error: 'bg-danger-soft text-danger ring-danger/20',
  cancelled: 'bg-surface-hover/55 text-foreground-subtle ring-border/50',
};

const PANEL_CLASS = 'mb-1.5 ml-1.5 mr-0.5 mt-0.5 rounded-2xl';

/**
 * Expandable sub-level of a Chat/Code conversation row: retained child sessions
 * in launch order, overlaid with the live progress of the current turn.
 *
 * Presented as an inset, frameless list below the parent row: a quiet header,
 * tonal icon tiles, a two-line title/type+model body and a soft semantic status
 * pill (spinner while running). No card background, header rail or guide border.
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
        aria-busy="true"
        className={cn(
          PANEL_CLASS,
          'flex items-center gap-2 px-2.5 py-2 text-[10.5px] text-foreground-subtle',
          className,
        )}
      >
        <Spinner size="xs" />
        <span className="min-w-0 truncate">{t('common:shell.sidebar.subagentsLoading')}</span>
      </div>
    );
  }

  if (error) {
    return (
      <div
        role="alert"
        className={cn(
          PANEL_CLASS,
          'flex items-center gap-2 px-2.5 py-2 text-[10.5px] leading-relaxed text-danger',
          className,
        )}
      >
        <span
          aria-hidden
          className="flex size-6 shrink-0 items-center justify-center rounded-lg bg-danger-soft text-danger ring-1 ring-inset ring-danger/20"
        >
          <AlertTriangle className="size-3" strokeWidth={1.75} />
        </span>
        <span className="min-w-0 break-words">
          {t('common:shell.sidebar.subagentsError')}
        </span>
      </div>
    );
  }

  if (rows.length === 0) {
    return (
      <div
        className={cn(
          PANEL_CLASS,
          'flex items-center gap-2 px-2.5 py-2 text-[10.5px] leading-relaxed text-foreground-subtle',
          className,
        )}
      >
        <span
          aria-hidden
          className="flex size-6 shrink-0 items-center justify-center rounded-lg bg-surface-hover/70 text-foreground-subtle ring-1 ring-inset ring-border/60"
        >
          <Bot className="size-3.5" strokeWidth={1.75} />
        </span>
        <span className="min-w-0 break-words">
          {t('common:shell.sidebar.subagentsEmpty')}
        </span>
      </div>
    );
  }

  return (
    <div
      className={cn(
        PANEL_CLASS,
        'animate-fade-in p-1 motion-reduce:animate-none',
        className,
      )}
    >
      <div className="flex items-center px-1.5 pb-1 pt-1">
        <p className="min-w-0 flex-1 truncate text-[10.5px] font-semibold tracking-[0.01em] text-foreground-subtle">
          {t('common:shell.sidebar.subagentsTitle', { count: rows.length })}
        </p>
      </div>
      <ul className="flex flex-col gap-0.5">
        {rows.map((row) => {
          const meta = STATUS_META[row.status];
          const key = row.conversationId || row.taskCallId;
          const label = row.description || row.conversationId || '';
          const modelName = modelDisplayName(row.providerId, row.modelId);
          const modelRoute = row.modelId
            ? row.providerId
              ? `${row.providerId}/${row.modelId}`
              : row.modelId
            : undefined;
          const effort = row.effort ? effortLabel(row.effort) : null;
          const showLiveMetrics = row.live && (row.steps > 0 || row.tokens != null);
          return (
            <li key={key}>
              <button
                type="button"
                onClick={() => openSubagent(row)}
                aria-label={`${t('chat:tool.openChat')}: ${row.description}`}
                title={label}
                className={cn(
                  'ui-sidebar-row flex w-full min-w-0 items-center gap-2 rounded-xl px-1.5 py-1.5 text-left',
                  'hover:bg-surface-hover/75 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
                )}
              >
                <span
                  aria-hidden
                  className={cn(
                    'flex size-6 shrink-0 items-center justify-center rounded-lg ring-1 ring-inset transition-colors',
                    ICON_TONE_CLASS[row.status],
                  )}
                >
                  <Bot className="size-3.5" strokeWidth={1.75} />
                </span>
                <span className="flex min-w-0 flex-1 flex-col justify-center">
                  <span className="truncate text-[11.5px] font-medium leading-4 text-foreground">
                    {label}
                  </span>
                  <span className="mt-0.5 flex min-w-0 items-center gap-1 text-[10px] leading-3 text-foreground-subtle">
                    <span className="shrink-0">{subagentTypeLabel(row.subagentType)}</span>
                    {modelName ? (
                      <>
                        <span aria-hidden className="shrink-0 opacity-60">
                          ·
                        </span>
                        <span
                          title={modelRoute}
                          className="min-w-0 flex-1 truncate text-[10px] font-medium text-foreground-muted"
                        >
                          {modelName}
                        </span>
                      </>
                    ) : null}
                  </span>
                  {effort || showLiveMetrics ? (
                    <span className="mt-1 flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[9.5px] leading-3 tabular-nums text-foreground-subtle">
                      {effort ? (
                        <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-surface-active/70 px-1.5 py-0.5 text-[10px] font-medium leading-none text-foreground-muted ring-1 ring-inset ring-border/60">
                          <Sparkles aria-hidden className="size-2.5 text-accent" strokeWidth={1.9} />
                          {t('chat:tool.effort', { effort })}
                        </span>
                      ) : null}
                      {showLiveMetrics && row.steps > 0 ? (
                        <span>{t('chat:tool.steps', { count: row.steps })}</span>
                      ) : null}
                      {showLiveMetrics && row.tokens != null ? (
                        <span>
                          {t('chat:tool.tokens', { tokens: formatTokens(row.tokens) })}
                        </span>
                      ) : null}
                    </span>
                  ) : null}
                </span>
                <span
                  className={cn(
                    'inline-flex shrink-0 items-center gap-1 rounded-full px-1.5 py-0.5 text-[9.5px] font-medium leading-3',
                    STATUS_TONE_CLASS[row.status],
                  )}
                >
                  {meta.spinner ? (
                    <Loader2
                      aria-hidden
                      className="size-2.5 animate-spin motion-reduce:animate-none"
                      strokeWidth={2}
                    />
                  ) : (
                    <span aria-hidden className="size-1.5 rounded-full bg-current" />
                  )}
                  <span className="whitespace-nowrap">{t(meta.key)}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export default ConversationSubagents;
