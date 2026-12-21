import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Bot, ChevronLeft, ChevronRight, RefreshCw, TriangleAlert } from 'lucide-react';

import { SubagentChatView } from '@/components/agent/SubagentChatView';
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  IconButton,
  Spinner,
} from '@/components/ui';
import { api } from '@/lib/api';
import { useChatStore, type CodeSubagentTab } from '@/lib/store';
import type { ChatMessage, Conversation } from '@/lib/types';
import { formatDuration, formatTokens } from '@/lib/utils';
import { AgentDialogBody } from './AgentDialogBody';
import { AgentIconTile } from './AgentSurfaces';
import type { AgentTone } from './AgentSurfaces';
import { agentSubagentCards, type AgentSubagentCard } from './agentSubagentCards';
import { listenForAgentSubagentOpenRequest } from './agentSubagentOpenRequest';
import { relativeTime, subagentTypeLabel } from './agentUtils';

const STATUS_META: Record<
  AgentSubagentCard['status'],
  { key: string; tone: AgentTone; spinner: boolean }
> = {
  starting: { key: 'subagent.status.starting', tone: 'accent', spinner: true },
  running: { key: 'subagent.status.running', tone: 'accent', spinner: true },
  done: { key: 'subagent.status.done', tone: 'success', spinner: false },
  error: { key: 'subagent.status.error', tone: 'danger', spinner: false },
  cancelled: { key: 'subagent.status.cancelled', tone: 'warning', spinner: false },
};

function SubagentCardView({
  card,
  delay,
  onOpen,
}: {
  card: AgentSubagentCard;
  delay: number;
  onOpen: (card: AgentSubagentCard) => void;
}) {
  const { t } = useTranslation('agents');
  const status = STATUS_META[card.status];
  const description = card.description.trim() || t('subagent.untitled');
  const canOpen = Boolean(card.conversationId);
  const model = card.modelId
    ? card.providerId
      ? `${card.providerId}/${card.modelId}`
      : card.modelId
    : null;
  const started = relativeTime(card.startedAt);
  const metrics: Array<{ key: string; node: ReactNode }> = [];
  if (card.steps > 0) {
    metrics.push({
      key: 'steps',
      node: t('presentation.subagent.steps', { count: card.steps }),
    });
  }
  if (card.tokens != null) {
    metrics.push({
      key: 'tokens',
      node: t('presentation.subagent.tokens', { tokens: formatTokens(card.tokens) }),
    });
  }
  if (card.durationMs != null) {
    metrics.push({ key: 'duration', node: formatDuration(card.durationMs) });
  }
  if (model) {
    metrics.push({
      key: 'model',
      node: (
        <code className="min-w-0 truncate font-mono text-[10.5px] text-foreground-subtle">
          {model}
        </code>
      ),
    });
  }
  if (card.effort) {
    metrics.push({
      key: 'effort',
      node: t('presentation.subagent.effort', { effort: card.effort }),
    });
  }

  return (
    <button
      type="button"
      disabled={!canOpen}
      onClick={() => {
        if (canOpen) onOpen(card);
      }}
      aria-label={t('subagent.openTranscriptAria', { description })}
      style={delay ? { animationDelay: `${delay}ms` } : undefined}
      className="ui-card agent-reveal group w-full min-w-0 rounded-2xl bg-surface p-3 text-left transition-colors enabled:hover:bg-surface-hover/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 disabled:cursor-default"
    >
      <span className="flex min-w-0 items-start gap-2.5">
        <AgentIconTile icon={Bot} tone={status.tone} size="sm" className="mt-0.5" />
        <span className="min-w-0 flex-1">
          <span className="flex min-w-0 flex-wrap items-center gap-1.5">
            <span className="min-w-0 flex-1 truncate text-[13px] font-semibold tracking-tight text-foreground transition-colors group-hover:text-accent">
              {description}
            </span>
            <Badge tone="neutral" size="sm">
              {subagentTypeLabel(card.subagentType)}
            </Badge>
            <Badge tone={status.tone} size="sm">
              {status.spinner ? <Spinner size="xs" /> : null}
              {t(status.key)}
            </Badge>
          </span>
          {metrics.length > 0 || started ? (
            <span className="mt-1.5 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] tabular-nums text-foreground-muted">
              {metrics.map((metric, index) => (
                <span key={metric.key} className="inline-flex min-w-0 items-center gap-2">
                  {index > 0 ? (
                    <span aria-hidden className="text-foreground-subtle">
                      ·
                    </span>
                  ) : null}
                  {metric.node}
                </span>
              ))}
              {started ? (
                <span className="ml-auto shrink-0 text-[10.5px] text-foreground-subtle">
                  {started}
                </span>
              ) : null}
            </span>
          ) : null}
          {card.error ? (
            <span className="mt-1.5 flex items-start gap-1.5 rounded-xl bg-danger-soft/70 px-2.5 py-2 text-[11px] leading-relaxed text-danger ring-1 ring-inset ring-danger/20">
              <TriangleAlert
                aria-hidden
                strokeWidth={1.75}
                className="mt-0.5 size-3.5 shrink-0"
              />
              <span className="line-clamp-2 min-w-0 flex-1 break-words">{card.error}</span>
            </span>
          ) : card.text ? (
            <span className="mt-1.5 line-clamp-2 break-words text-[11px] leading-relaxed text-foreground-muted">
              {card.text}
            </span>
          ) : null}
        </span>
        {canOpen ? (
          <ChevronRight
            aria-hidden
            strokeWidth={1.75}
            className="mt-0.5 size-4 shrink-0 text-foreground-subtle transition-transform group-hover:translate-x-0.5 group-hover:text-accent motion-reduce:transition-none"
          />
        ) : null}
      </span>
    </button>
  );
}

export function AgentSubagentsDialog({ conversationId, iconOnly = false }: {
  conversationId: string;
  iconOnly?: boolean;
}) {
  const { t } = useTranslation('agents');
  const [open, setOpen] = useState(false);
  const [children, setChildren] = useState<Conversation[]>([]);
  const [parentMessages, setParentMessages] = useState<ChatMessage[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const [target, setTarget] = useState<CodeSubagentTab | null>(null);
  const live = useChatStore(
    (state) => state.streamsByConversation[conversationId]?.subagents ?? null,
  );
  const storeMessages = useChatStore(
    (state) => state.messagesByConversation[conversationId],
  );

  useEffect(
    () =>
      listenForAgentSubagentOpenRequest((request) => {
        if (request.parentConversationId !== conversationId) return;
        setTarget(request.target);
        setOpen(true);
      }),
    [conversationId],
  );

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    void api
      .listSubagentConversations(conversationId)
      .then((items) => {
        if (!cancelled) setChildren(Array.isArray(items) ? items : []);
      })
      .catch((caught: unknown) => {
        if (!cancelled) {
          setChildren([]);
          setError(caught instanceof Error ? caught.message : String(caught));
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, conversationId, reloadToken]);

  // Best-effort read of the parent transcript so the dialog can show the
  // persisted task presentations even when the thread is not open anywhere.
  useEffect(() => {
    if (!open) return;
    if (storeMessages !== undefined) {
      setParentMessages(null);
      return;
    }
    let cancelled = false;
    setParentMessages(null);
    void api
      .getConversation(conversationId)
      .then((detail) => {
        if (!cancelled) setParentMessages(detail?.messages ?? []);
      })
      .catch(() => {
        if (!cancelled) setParentMessages([]);
      });
    return () => {
      cancelled = true;
    };
  }, [open, conversationId, reloadToken, storeMessages]);

  const cards = useMemo(
    () =>
      agentSubagentCards({
        children,
        live,
        messages: storeMessages ?? parentMessages ?? undefined,
      }),
    [children, live, storeMessages, parentMessages],
  );

  const refresh = () => setReloadToken((value) => value + 1);
  const openDialog = () => {
    setTarget(null);
    setOpen(true);
  };

  const openTranscript = (card: AgentSubagentCard) => {
    if (!card.conversationId) return;
    setTarget({
      conversationId: card.conversationId,
      taskCallId: card.taskCallId,
      subagentType: card.subagentType,
      description: card.description.trim() || t('subagent.untitled'),
      providerId: card.providerId,
      modelId: card.modelId,
      effort: card.effort,
      prompt: card.prompt,
    });
  };

  const handleOpenChange = (next: boolean) => {
    setOpen(next);
    if (!next) setTarget(null);
  };

  return (
    <>
      {iconOnly ? (
        <IconButton
          label={t('tasks.subagents')}
          title={t('tasks.subagents')}
          size="sm"
          className="rounded-xl"
          aria-haspopup="dialog"
          aria-expanded={open}
          onClick={openDialog}
        >
          <Bot aria-hidden className="size-4" strokeWidth={1.75} />
        </IconButton>
      ) : (
        <Button
          size="sm"
          variant="ghost"
          aria-haspopup="dialog"
          aria-expanded={open}
          onClick={openDialog}
        >
          <Bot aria-hidden className="mr-1 size-4" strokeWidth={1.75} /> {t('tasks.subagents')}
        </Button>
      )}
      <Dialog open={open} onOpenChange={handleOpenChange}>
        <DialogContent
          size="xl"
          className={
            target ? 'h-[min(78vh,46rem)]' : 'max-h-[min(80vh,calc(100dvh-2rem))]'
          }
        >
          <DialogHeader className="border-b border-border/70 pb-4 pr-12">
            <div className="flex items-start gap-3">
              <AgentIconTile icon={Bot} tone="accent" size="md" />
              <div className="min-w-0 flex-1">
                <DialogTitle className="flex min-w-0 items-center gap-2 text-[16px]">
                  <span className="min-w-0 flex-1 truncate">{t('tasks.subagents')}</span>
                  {!target && !loading && !error && cards.length > 0 ? (
                    <Badge tone="neutral" size="md">
                      {cards.length}
                    </Badge>
                  ) : null}
                </DialogTitle>
                <DialogDescription className="mt-1 text-[12px] leading-relaxed">
                  {target ? t('subagent.transcriptDescription') : t('subagent.description')}
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>

          <AgentDialogBody
            className={
              target
                ? 'flex min-h-0 flex-1 flex-col overflow-hidden py-4'
                : 'space-y-3 py-4'
            }
          >
            {target ? (
              <>
                <div className="shrink-0 pb-3">
                  <Button
                    size="sm"
                    variant="ghost"
                    className="-ml-2"
                    leftIcon={<ChevronLeft aria-hidden className="size-4" />}
                    onClick={() => setTarget(null)}
                  >
                    {t('common:actions.back')}
                  </Button>
                </div>
                <div className="min-h-0 flex-1 overflow-hidden rounded-2xl bg-surface/60 ring-1 ring-inset ring-border/60">
                  <SubagentChatView target={target} />
                </div>
              </>
            ) : loading ? (
              <div
                role="status"
                className="flex min-h-40 flex-col items-center justify-center gap-2 rounded-2xl bg-surface/60 px-4 py-8 text-[12px] text-foreground-muted"
              >
                <Spinner size="sm" className="text-accent" />
                <span>{t('subagent.loading')}</span>
              </div>
            ) : error ? (
              <div
                role="alert"
                className="rounded-xl bg-danger-soft/70 px-3.5 py-3 text-[12px] leading-relaxed text-danger ring-1 ring-inset ring-danger/20"
              >
                <div className="flex items-start gap-2.5">
                  <TriangleAlert
                    aria-hidden
                    strokeWidth={1.75}
                    className="mt-0.5 size-4 shrink-0"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">{t('tasks.subagentsError')}</p>
                    {error ? (
                      <p className="mt-1 break-words text-[11px] text-foreground-muted">
                        {error}
                      </p>
                    ) : null}
                  </div>
                </div>
                <Button
                  size="sm"
                  variant="secondary"
                  className="mt-2.5"
                  leftIcon={<RefreshCw aria-hidden className="size-3.5" />}
                  onClick={refresh}
                >
                  {t('common:actions.retry')}
                </Button>
              </div>
            ) : cards.length === 0 ? (
              <div className="flex flex-col items-center justify-center gap-2 rounded-xl bg-surface/60 px-4 py-8 text-center">
                <AgentIconTile icon={Bot} tone="neutral" size="md" />
                <p className="text-[12px] leading-relaxed text-foreground-muted">
                  {t('subagent.empty')}
                </p>
              </div>
            ) : (
              <ul className="space-y-2.5" aria-label={t('tasks.subagents')}>
                {cards.map((card, index) => (
                  <li key={`${card.conversationId ?? ''}:${card.taskCallId}`}>
                    <SubagentCardView
                      card={card}
                      delay={Math.min(index * 24, 180)}
                      onOpen={openTranscript}
                    />
                  </li>
                ))}
              </ul>
            )}
          </AgentDialogBody>

          <DialogFooter className="justify-between">
            <Button
              size="sm"
              variant="secondary"
              loading={loading}
              leftIcon={<RefreshCw aria-hidden className="size-3.5" />}
              onClick={refresh}
            >
              {t('subagent.refresh')}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>
              {t('common:actions.close')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
