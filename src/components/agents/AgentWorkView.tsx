import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AlertTriangle,
  CheckCircle2,
  ListChecks,
  MessageSquare,
  RefreshCw,
  Server,
  Sparkles,
  Square,
  Timer,
} from 'lucide-react';

import { AgentAvatar } from './AgentAvatar';
import {
  AgentAmbientBackdrop,
  AgentEmptyState,
  AgentIconTile,
  AgentSurface,
} from './AgentSurfaces';
import { AgentSuggestionCard } from './AgentSuggestionCard';
import { TASK_RESUMABLE_STATUSES, taskStatusMeta } from './agentTaskStatus';
import { PageContent } from '@/components/layout/PageContent';
import { Badge, Button, Spinner } from '@/components/ui';
import { api } from '@/lib/api';
import {
  activityConversationLabel,
  AGENT_TASK_TERMINAL_STATUSES,
  useAgentActivity,
} from '@/lib/agentActivity';
import {
  useAgentStore,
  useAgentSuggestionStore,
  useChatStore,
  useCodeStore,
  useUiStore,
} from '@/lib/store';
import { useMessageQueueStore } from '@/lib/store/messageQueueStore';
import type { AgentTask } from '@/lib/types';
import { cn } from '@/lib/utils';

type WorkFilter = 'all' | 'attention' | 'running' | 'queued' | 'done';

const FILTERS: WorkFilter[] = ['all', 'attention', 'running', 'queued', 'done'];

function elapsedLabel(startedAt: number): string {
  const seconds = Math.max(0, Math.round((Date.now() - startedAt) / 1000));
  if (seconds < 60) return `${seconds}s`;
  return `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}

function Row({
  icon,
  title,
  meta,
  agentId,
  badge,
  action,
  delay = 0,
}: {
  icon: React.ReactNode;
  title: string;
  meta?: string;
  agentId?: string | null;
  badge?: { label: string; tone: 'warning' | 'accent' | 'neutral' | 'success' | 'danger' };
  action?: React.ReactNode;
  delay?: number;
}) {
  const agents = useAgentStore((state) => state.agentsById);
  const agent = agentId ? agents[agentId] : undefined;
  return (
    <article
      style={{ animationDelay: `${Math.min(delay, 210)}ms` }}
      className="agent-frame agent-lift agent-reveal flex items-center gap-3 rounded-xl bg-surface-raised/70 p-3 backdrop-blur-sm transition-colors hover:bg-surface-hover/60"
    >
      {agent ? (
        <AgentAvatar avatar={agent.avatar} size="sm" />
      ) : (
        <span aria-hidden="true" className="agent-frame flex size-9 shrink-0 items-center justify-center rounded-xl bg-accent-soft/60 text-accent">
          {icon}
        </span>
      )}
      <div className="min-w-0 flex-1">
        <p className="truncate text-[13px] font-medium text-foreground">{title}</p>
        {meta ? (
          <p className="flex items-center gap-1.5 truncate text-[11px] text-foreground-muted">
            <Timer aria-hidden="true" className="size-3 shrink-0" />
            {meta}
          </p>
        ) : null}
      </div>
      {badge ? <Badge tone={badge.tone}>{badge.label}</Badge> : null}
      {action}
    </article>
  );
}

/**
 * Task-centric center surface. The Activity dialog answers "what is happening
 * right now"; this view answers "what needs me next", across threads, tasks,
 * routines and channels, following the OpenBot/Grok work-first model.
 */
export function AgentWorkView() {
  const { t } = useTranslation('agents');
  const [filter, setFilter] = useState<WorkFilter>('all');
  const streams = useChatStore((state) => state.streamsByConversation);
  const conversations = useChatStore((state) => state.conversations);
  const openConversation = useChatStore((state) => state.openConversation);
  const stopConversation = useChatStore((state) => state.stopConversation);
  const agents = useAgentStore((state) => state.agentsById);
  const codeSessions = useCodeStore((state) => state.byConversation);
  const queueByConversation = useMessageQueueStore((state) => state.byConversation);
  const setAgentTaskBoardOpen = useUiStore((state) => state.setAgentTaskBoardOpen);
  const { tasks, attentionTasks, activeTurns, error, isLoading, reload } = useAgentActivity(true);
  const suggestionsByConversation = useAgentSuggestionStore((state) => state.byConversation);
  const loadSuggestions = useAgentSuggestionStore((state) => state.load);
  const agentConversationIds = useMemo(
    () =>
      conversations
        .filter((conversation) => conversation.mode === 'agent')
        .map((conversation) => conversation.id),
    [conversations],
  );
  useEffect(() => {
    for (const id of agentConversationIds) void loadSuggestions(id);
  }, [agentConversationIds, loadSuggestions]);
  const suggestions = useMemo(
    () =>
      Object.values(suggestionsByConversation)
        .flat()
        .filter((suggestion) => suggestion.status === 'pending'),
    [suggestionsByConversation],
  );

  const approvals = useMemo(
    () =>
      Object.values(codeSessions).flatMap((session) =>
        session.approvals.map((approval) => ({ conversationId: session.conversationId, approval })),
      ),
    [codeSessions],
  );
  const questions = useMemo(
    () =>
      Object.values(codeSessions).flatMap((session) =>
        session.questions.map((question) => ({ conversationId: session.conversationId, question })),
      ),
    [codeSessions],
  );
  const mcpSetups = useMemo(
    () =>
      Object.values(codeSessions).flatMap((session) =>
        (session.mcpSetups ?? []).map((setup) => ({
          conversationId: session.conversationId,
          setup,
        })),
      ),
    [codeSessions],
  );
  const runningStreams = Object.values(streams);
  const backgroundTurns = activeTurns.filter((turn) => !streams[turn.conversationId]);
  const queued = Object.entries(queueByConversation).filter(([, items]) => items.length > 0);
  const recentDone = useMemo(
    () =>
      tasks
        .filter((task) => AGENT_TASK_TERMINAL_STATUSES.includes(task.status))
        .sort((left, right) => right.updatedAt - left.updatedAt)
        .slice(0, 10),
    [tasks],
  );

  const focus = (conversationId: string) => {
    const conversation = conversations.find((entry) => entry.id === conversationId);
    const ui = useUiStore.getState();
    if (conversation?.mode === 'agent') {
      ui.setLayoutMode('agent');
      if (conversation.agentId) ui.setActiveAgentId(conversation.agentId);
      ui.setActiveChannelId(null);
    } else if (conversation?.mode === 'code') ui.setLayoutMode('code');
    else ui.setLayoutMode('chat');
    void openConversation(conversationId);
  };

  const show = (section: Exclude<WorkFilter, 'all' | 'done'>) =>
    filter === 'all' || filter === section;

  const taskRow = (task: AgentTask, index: number) => {
    const meta = taskStatusMeta(task.status);
    const conversationId = task.originConversationId ?? task.conversationId;
    return (
      <Row
        key={task.id}
        icon={<ListChecks className="size-4" />}
        title={t('workView.task', { title: task.title })}
        meta={conversationId ? activityConversationLabel(conversations, agents, conversationId) : undefined}
        agentId={task.ownerAgentId}
        delay={index * 30}
        badge={{ label: t(meta.labelKey as never), tone: meta.badge }}
        action={
          TASK_RESUMABLE_STATUSES.includes(task.status) ? (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => void api.resumeAgentTask(task.id).then(() => reload())}
              aria-label={t('workView.resume')}
            >
              <RefreshCw aria-hidden="true" className="mr-1.5 size-3.5" />
              {t('workView.resume')}
            </Button>
          ) : undefined
        }
      />
    );
  };

  return (
    <div className="relative h-full min-h-0 overflow-hidden">
      <AgentAmbientBackdrop />
      <div className="relative z-10 h-full min-h-0 overflow-y-auto">
      <PageContent className="flex flex-col gap-5 px-6 py-5">
        <header className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex min-w-0 items-start gap-3">
            <AgentIconTile icon={Sparkles} size="lg" />
            <div className="min-w-0">
              <h1 className="text-lg font-semibold tracking-tight text-foreground">
                {t('workView.title')}
              </h1>
              <p className="mt-0.5 text-[12px] text-foreground-muted">{t('workView.subtitle')}</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="secondary"
              className="agent-frame rounded-xl bg-surface-raised/70"
              onClick={() => void reload()}
            >
              <RefreshCw aria-hidden="true" className="mr-1.5 size-3.5" />
              {t('workView.refresh')}
            </Button>
            <Button size="sm" variant="secondary" onClick={() => setAgentTaskBoardOpen(true)}>
              <ListChecks aria-hidden="true" className="mr-1.5 size-3.5" />
              {t('workView.board')}
            </Button>
          </div>
        </header>

        <div
          role="group"
          aria-label={t('workView.filtersAria')}
          className="agent-frame flex w-fit max-w-full flex-wrap gap-1 rounded-xl bg-surface-raised/70 p-1 backdrop-blur-sm"
        >
          {FILTERS.map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={filter === value}
              onClick={() => setFilter(value)}
              className={cn(
                'ui-btn-capsule-hover h-8 rounded-lg px-2.5 text-[12px] font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
                filter === value
                  ? 'agent-frame-strong bg-accent-soft/60 text-accent'
                  : 'text-foreground-muted',
              )}
            >
              {t(`workView.filters.${value}` as never)}
            </button>
          ))}
        </div>

        {isLoading ? (
          <AgentSurface
            role="status"
            className="flex min-h-40 flex-col items-center justify-center gap-3 px-4 py-8 text-[13px] text-foreground-muted"
          >
            <Spinner size="sm" />
            <p>{t('workView.loading')}</p>
          </AgentSurface>
        ) : (
          <>
        {error ? (
          <p
            role="alert"
            className="agent-frame-strong flex items-start gap-2 rounded-xl bg-danger-soft px-3 py-2 text-[12px] text-danger"
          >
            <AlertTriangle aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
            <span>{t('workView.error', { error })}</span>
          </p>
        ) : null}

        {(filter === 'all' || filter === 'attention') && (
          <section aria-label={t('workView.sections.attention')} className="space-y-2">
            <h2 className="text-[11px] font-semibold uppercase tracking-wide text-foreground-subtle">
              {t('workView.sections.attention')}
            </h2>
            {approvals.map(({ conversationId, approval }, index) => (
              <Row
                key={approval.id}
                icon={<AlertTriangle className="size-4" />}
                title={t('workView.approval', { title: approval.title })}
                meta={activityConversationLabel(conversations, agents, conversationId)}
                delay={index * 30}
                badge={{ label: t('workView.review'), tone: 'warning' }}
                action={
                  <Button size="sm" onClick={() => focus(conversationId)}>
                    {t('workView.open')}
                  </Button>
                }
              />
            ))}
            {questions.map(({ conversationId, question }, index) => (
              <Row
                key={question.id}
                icon={<MessageSquare className="size-4" />}
                title={t('workView.question', { text: question.questions[0]?.question ?? '' })}
                meta={activityConversationLabel(conversations, agents, conversationId)}
                delay={(approvals.length + index) * 30}
                badge={{ label: t('workView.answer'), tone: 'accent' }}
                action={
                  <Button size="sm" onClick={() => focus(conversationId)}>
                    {t('workView.open')}
                  </Button>
                }
              />
            ))}
            {mcpSetups.map(({ conversationId, setup }, index) => (
              <Row
                key={setup.id}
                icon={<Server className="size-4" />}
                title={t('workView.mcpSetup', { name: setup.server.name })}
                meta={activityConversationLabel(conversations, agents, conversationId)}
                delay={(approvals.length + questions.length + index) * 30}
                badge={{ label: t('workView.configure'), tone: 'accent' }}
                action={
                  <Button size="sm" onClick={() => focus(conversationId)}>
                    {t('workView.open')}
                  </Button>
                }
              />
            ))}
            {attentionTasks.map(taskRow)}
            {suggestions.map((suggestion) => (
              <AgentSuggestionCard key={suggestion.id} suggestion={suggestion} />
            ))}
            {approvals.length +
              questions.length +
              mcpSetups.length +
              attentionTasks.length +
              suggestions.length ===
            0 ? (
              <AgentEmptyState icon={CheckCircle2}>{t('workView.empty')}</AgentEmptyState>
            ) : null}
          </section>
        )}

        {show('running') && (
          <section aria-label={t('workView.sections.running')} className="space-y-2">
            <h2 className="text-[11px] font-semibold uppercase tracking-wide text-foreground-subtle">
              {t('workView.sections.running')}
            </h2>
            {runningStreams.map((stream, index) => (
              <Row
                key={stream.turnId}
                icon={<Timer className="size-4" />}
                title={t('workView.stream', {
                  conversation: activityConversationLabel(conversations, agents, stream.conversationId),
                })}
                meta={t('workView.elapsed', { elapsed: elapsedLabel(stream.startedAt) })}
                agentId={conversations.find((entry) => entry.id === stream.conversationId)?.agentId}
                delay={index * 30}
                action={
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => void stopConversation(stream.conversationId)}
                  >
                    <Square aria-hidden="true" className="mr-1.5 size-3.5" />
                    {t('common:actions.stop')}
                  </Button>
                }
              />
            ))}
            {backgroundTurns.map((turn, index) => (
              <Row
                key={turn.turnId}
                icon={<Timer className="size-4" />}
                title={t('workView.background', {
                  conversation: activityConversationLabel(conversations, agents, turn.conversationId),
                })}
                meta={t('workView.elapsed', { elapsed: elapsedLabel(turn.startedAt) })}
                agentId={conversations.find((entry) => entry.id === turn.conversationId)?.agentId}
                delay={(runningStreams.length + index) * 30}
                action={
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => void stopConversation(turn.conversationId)}
                  >
                    <Square aria-hidden="true" className="mr-1.5 size-3.5" />
                    {t('common:actions.stop')}
                  </Button>
                }
              />
            ))}
            {runningStreams.length + backgroundTurns.length === 0 ? (
              <AgentEmptyState icon={Timer}>{t('workView.empty')}</AgentEmptyState>
            ) : null}
          </section>
        )}

        {show('queued') && (
          <section aria-label={t('workView.sections.queued')} className="space-y-2">
            <h2 className="text-[11px] font-semibold uppercase tracking-wide text-foreground-subtle">
              {t('workView.sections.queued')}
            </h2>
            {queued.map(([conversationId, items], index) => (
              <Row
                key={conversationId}
                icon={<MessageSquare className="size-4" />}
                title={t('workView.queued', {
                  count: items.length,
                  conversation: activityConversationLabel(conversations, agents, conversationId),
                })}
                meta={items[0]?.content}
                agentId={conversations.find((entry) => entry.id === conversationId)?.agentId}
                delay={index * 30}
                action={
                  <Button size="sm" onClick={() => focus(conversationId)}>
                    {t('workView.open')}
                  </Button>
                }
              />
            ))}
            {queued.length === 0 ? (
              <AgentEmptyState icon={MessageSquare}>{t('workView.empty')}</AgentEmptyState>
            ) : null}
          </section>
        )}

        {(filter === 'all' || filter === 'done') && (
          <section aria-label={t('workView.sections.done')} className="space-y-2">
            <h2 className="text-[11px] font-semibold uppercase tracking-wide text-foreground-subtle">
              {t('workView.sections.done')}
            </h2>
            {recentDone.map((task, index) => (
              <Row
                key={task.id}
                icon={<CheckCircle2 className="size-4" />}
                title={t('workView.task', { title: task.title })}
                agentId={task.ownerAgentId}
                delay={index * 30}
                badge={{
                  label: t(taskStatusMeta(task.status).labelKey as never),
                  tone: taskStatusMeta(task.status).badge,
                }}
              />
            ))}
            {recentDone.length === 0 ? (
              <AgentEmptyState icon={CheckCircle2}>{t('workView.empty')}</AgentEmptyState>
            ) : null}
          </section>
        )}
          </>
        )}
      </PageContent>
      </div>
    </div>
  );
}
