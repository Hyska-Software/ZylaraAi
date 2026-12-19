import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Activity,
  AlertCircle,
  ArrowRight,
  BellRing,
  CalendarClock,
  CircleDollarSign,
  Clock,
  Coins,
  RefreshCw,
  Sparkles,
  Users,
} from 'lucide-react';

import { AgentAvatar } from './AgentAvatar';
import {
  AgentAmbientBackdrop,
  AgentEmptyState,
  AgentIconTile,
  AgentSection,
  AgentStatTile,
  AgentSurface,
} from './AgentSurfaces';
import { formatUsageCost, formatUsageTokens, relativeTime } from './agentUtils';
import { PageContent } from '@/components/layout/PageContent';
import { Badge, Button, IconButton, Spinner } from '@/components/ui';
import { AGENT_TASK_TERMINAL_STATUSES, useAgentActivity } from '@/lib/agentActivity';
import { api } from '@/lib/api';
import { DEFAULT_AGENT_AVATAR } from '@/lib/agentAvatar';
import { formatDate, formatNumber, formatTime } from '@/lib/i18n/format';
import { buildRoutineCalendar, singleDay } from '@/lib/routineCalendar';
import { selectActiveAgents, useAgentStore, useChatStore, useUiStore } from '@/lib/store';
import type { AgentRoutine, AgentTask, AgentUsage, UsageStats } from '@/lib/types';

interface AgendaItem {
  id: string;
  at: number;
  timeLabel: string;
  title: string;
  kind: 'routine' | 'task';
  agentId: string | null;
  paused: boolean;
  onOpen: () => void;
}

/**
 * Read-only daily dashboard for the Agentes layout. All numbers come from the
 * same IPC commands used by the Work, Routines and Stats surfaces; the view
 * keeps no persisted state of its own.
 */
export function AgentOverviewView() {
  const { t } = useTranslation('agents');
  const [now, setNow] = useState(() => new Date());
  const [stats, setStats] = useState<UsageStats | null>(null);
  const [routines, setRoutines] = useState<AgentRoutine[]>([]);
  const [recentUsage, setRecentUsage] = useState<AgentUsage[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const agentsById = useAgentStore((state) => state.agentsById);
  const activeAgentCount = useAgentStore((state) => selectActiveAgents(state).length);
  const setActiveAgentId = useUiStore((state) => state.setActiveAgentId);
  const setAgentView = useUiStore((state) => state.setAgentView);
  const openAgentRoutines = useUiStore((state) => state.openAgentRoutines);
  const clearActiveConversation = useChatStore((state) => state.clearActiveConversation);
  const activity = useAgentActivity(true);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    let disposed = false;
    setLoading(true);
    setError(null);
    const today = new Date();
    const startOfDay = new Date(
      today.getFullYear(),
      today.getMonth(),
      today.getDate(),
    ).getTime();

    void (async () => {
      const [usageResult, routinesResult, recentResult] = await Promise.allSettled([
        Promise.resolve().then(() => api.getUsageStats(startOfDay)),
        Promise.resolve().then(() => api.listAllAgentRoutines()),
        Promise.resolve().then(() => api.listAgentUsage()),
      ]);
      if (disposed) return;
      if (usageResult.status === 'fulfilled') setStats(usageResult.value);
      if (routinesResult.status === 'fulfilled') setRoutines(routinesResult.value);
      if (recentResult.status === 'fulfilled') setRecentUsage(recentResult.value);
      const failure = [usageResult, routinesResult, recentResult].find(
        (result) => result.status === 'rejected',
      );
      if (failure && failure.status === 'rejected') setError(String(failure.reason));
      setLoading(false);
    })();

    return () => {
      disposed = true;
    };
  }, [reloadToken]);

  useEffect(() => {
    const refresh = () => setReloadToken((value) => value + 1);
    window.addEventListener('zylara:agent-routine-run', refresh);
    const poll = window.setInterval(refresh, 30_000);
    return () => {
      window.removeEventListener('zylara:agent-routine-run', refresh);
      window.clearInterval(poll);
    };
  }, []);

  const dayKey = `${now.getFullYear()}-${now.getMonth()}-${now.getDate()}`;
  const agenda = useMemo<AgendaItem[]>(() => {
    const today = new Date();
    const day = singleDay(today);
    const start = new Date(
      today.getFullYear(),
      today.getMonth(),
      today.getDate(),
    ).getTime();
    const end = new Date(
      today.getFullYear(),
      today.getMonth(),
      today.getDate() + 1,
    ).getTime();

    const routineItems: AgendaItem[] = (
      buildRoutineCalendar(routines, [day]).get(day.key) ?? []
    ).map((entry) => ({
      id: `routine:${entry.routine.id}:${entry.at}`,
      at: entry.at,
      timeLabel: entry.timeLabel,
      title: entry.routine.title,
      kind: 'routine',
      agentId: entry.routine.agentId,
      paused: !entry.routine.enabled,
      onOpen: () => openAgentRoutines(entry.routine.agentId),
    }));
    const taskItems: AgendaItem[] = activity.tasks
      .filter(
        (task): task is AgentTask & { deadlineAt: number } =>
          task.deadlineAt !== null &&
          task.deadlineAt >= start &&
          task.deadlineAt < end &&
          !AGENT_TASK_TERMINAL_STATUSES.includes(task.status),
      )
      .map((task) => ({
        id: `task:${task.id}`,
        at: task.deadlineAt,
        timeLabel: formatTime(task.deadlineAt),
        title: task.title,
        kind: 'task',
        agentId: task.ownerAgentId,
        paused: false,
        onOpen: () => setAgentView('work'),
      }));
    return [...routineItems, ...taskItems].sort((left, right) => left.at - right.at);
    // The day key changes only at local midnight; the clock itself ticks every second.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routines, activity.tasks, dayKey, openAgentRoutines, setAgentView]);

  const recentAgents = useMemo(
    () =>
      [...recentUsage]
        .filter((usage) => usage.lastUsedAt !== null)
        .sort((left, right) => (right.lastUsedAt ?? 0) - (left.lastUsedAt ?? 0))
        .slice(0, 5),
    [recentUsage],
  );
  const totals = stats?.totals;
  const runningCount = activity.activeTurns.length;
  const attentionCount = activity.attentionTasks.length;
  const loadError = error ?? activity.error;

  const openAgent = (agentId: string) => {
    setActiveAgentId(agentId);
    clearActiveConversation();
  };
  const refresh = () => {
    setReloadToken((value) => value + 1);
    void activity.reload();
  };

  return (
    <div className="relative h-full min-h-0 overflow-hidden">
      <AgentAmbientBackdrop />
      <div className="relative z-10 h-full min-h-0 overflow-y-auto">
        <PageContent className="px-6 py-5">
          <header className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex min-w-0 items-start gap-3">
              <AgentIconTile icon={Sparkles} size="lg" />
              <div className="min-w-0">
                <h1 className="text-lg font-semibold tracking-tight text-foreground">
                  {t('overview.title')}
                </h1>
                <p className="mt-0.5 text-[12px] text-foreground-muted">
                  {t('overview.subtitle')}
                </p>
              </div>
            </div>
            <IconButton
              label={t('overview.refreshAria')}
              size="sm"
              disabled={loading}
              onClick={refresh}
              className="agent-frame rounded-xl bg-surface-raised/70"
            >
              <RefreshCw aria-hidden="true" className="size-4" />
            </IconButton>
          </header>

          <AgentSurface className="mt-4 rounded-2xl px-4 py-3.5 sm:px-5">
            <div
              role="timer"
              aria-label={t('overview.clockAria')}
              className="flex flex-wrap items-center gap-x-4 gap-y-1.5"
            >
              <span className="agent-frame-strong flex size-10 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent">
                <Clock aria-hidden="true" className="size-5" />
              </span>
              <span className="text-2xl font-semibold tabular-nums tracking-tight text-foreground sm:text-3xl">
                {formatTime(now, { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
              </span>
              <span className="text-[13px] text-foreground-muted">
                {formatDate(now, {
                  weekday: 'long',
                  day: 'numeric',
                  month: 'long',
                  year: 'numeric',
                })}
              </span>
            </div>
          </AgentSurface>

          {loadError ? (
            <div
              role="alert"
              className="agent-frame-strong mt-4 flex flex-wrap items-center gap-3 rounded-2xl bg-danger-soft px-4 py-3"
            >
              <AgentIconTile icon={AlertCircle} tone="danger" />
              <p className="min-w-0 flex-1 text-[12px] text-danger">
                {t('overview.error', { error: loadError })}
              </p>
              <Button size="sm" variant="ghost" onClick={refresh}>
                {t('overview.retry')}
              </Button>
            </div>
          ) : null}

          {loading && !stats ? (
            <div role="status" className="mt-4">
              <AgentSurface className="flex min-h-40 flex-col items-center justify-center gap-3 px-4 py-8 text-[13px] text-foreground-muted">
                <Spinner size="sm" label={t('overview.loadingAria')} />
                {t('overview.loading')}
              </AgentSurface>
            </div>
          ) : (
            <>
              <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                <AgentStatTile
                  icon={Coins}
                  label={t('overview.cards.tokens')}
                  value={formatUsageTokens(totals?.totalTokens ?? 0)}
                  detail={t('overview.cards.tokensDetail', {
                    turns: formatNumber(totals?.turns ?? 0),
                  })}
                />
                <AgentStatTile
                  icon={CircleDollarSign}
                  tone="success"
                  label={t('overview.cards.spend')}
                  value={formatUsageCost(totals?.cost ?? 0)}
                  detail={t('overview.cards.spendDetail')}
                  delay={40}
                />
                <AgentStatTile
                  icon={Users}
                  label={t('overview.cards.agents')}
                  value={formatNumber(activeAgentCount)}
                  detail={t('overview.cards.agentsDetail', { count: activeAgentCount })}
                  delay={80}
                />
                <AgentStatTile
                  icon={BellRing}
                  tone={attentionCount > 0 ? 'warning' : 'neutral'}
                  label={t('overview.cards.attention')}
                  value={formatNumber(attentionCount)}
                  detail={t('overview.cards.attentionDetail', { count: attentionCount })}
                  delay={120}
                />
              </div>

              <section aria-labelledby="overview-agenda-heading" className="mt-7">
                <AgentSection
                  titleId="overview-agenda-heading"
                  title={t('overview.agenda.title')}
                  description={t('overview.agenda.subtitle')}
                  icon={CalendarClock}
                >
                  {agenda.length === 0 ? (
                    <AgentEmptyState icon={CalendarClock}>
                      {t('overview.agenda.empty')}
                    </AgentEmptyState>
                  ) : (
                    <div className="space-y-1.5">
                      {agenda.map((item, index) => {
                        const agent = item.agentId ? agentsById[item.agentId] : undefined;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={item.onOpen}
                            aria-label={t(
                              item.kind === 'routine'
                                ? 'overview.agenda.openRoutine'
                                : 'overview.agenda.openTask',
                              { title: item.title },
                            )}
                            style={{ animationDelay: `${Math.min(index * 30, 210)}ms` }}
                            className="agent-frame agent-lift agent-reveal flex w-full items-center gap-3 rounded-xl bg-surface/60 px-3 py-2.5 text-left transition-colors hover:bg-surface-hover/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
                          >
                            <span className="agent-frame w-14 shrink-0 rounded-lg bg-accent-soft/60 px-1.5 py-1 text-center text-[12px] font-medium tabular-nums text-accent">
                              {item.timeLabel}
                            </span>
                            <span className="agent-frame flex size-9 shrink-0 items-center justify-center rounded-xl bg-surface-hover/70">
                              <AgentAvatar
                                size="xs"
                                avatar={agent?.avatar ?? DEFAULT_AGENT_AVATAR}
                              />
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-[13px] font-medium text-foreground">
                                {item.title}
                              </span>
                              <span className="block truncate text-[11px] text-foreground-muted">
                                {agent?.name ?? '—'} ·{' '}
                                {item.kind === 'routine'
                                  ? t('overview.agenda.routine')
                                  : t('overview.agenda.task')}
                              </span>
                            </span>
                            {item.paused ? (
                              <Badge tone="neutral">{t('overview.agenda.paused')}</Badge>
                            ) : null}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </AgentSection>
              </section>

              <div className="mt-7 grid gap-4 lg:grid-cols-2">
                <section aria-labelledby="overview-recent-heading">
                  <AgentSection
                    titleId="overview-recent-heading"
                    title={t('overview.recent.title')}
                    description={t('overview.recent.subtitle')}
                    icon={Users}
                    tone="success"
                  >
                    {recentAgents.length === 0 ? (
                      <AgentEmptyState icon={Users}>
                        {t('overview.recent.empty')}
                      </AgentEmptyState>
                    ) : (
                      <div className="space-y-1.5">
                        {recentAgents.map((usage) => {
                          const agent = agentsById[usage.agentId];
                          return (
                            <button
                              key={usage.agentId}
                              type="button"
                              onClick={() => openAgent(usage.agentId)}
                              aria-label={t('overview.recent.open', {
                                name: agent?.name ?? usage.agentId,
                              })}
                              className="agent-frame agent-lift flex w-full items-center gap-3 rounded-xl bg-surface/60 px-3 py-2.5 text-left transition-colors hover:bg-surface-hover/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
                            >
                              <span className="agent-frame flex size-9 shrink-0 items-center justify-center rounded-xl bg-surface-hover/70">
                                <AgentAvatar
                                  size="sm"
                                  avatar={agent?.avatar ?? DEFAULT_AGENT_AVATAR}
                                />
                              </span>
                              <span className="min-w-0 flex-1">
                                <span className="block truncate text-[13px] font-medium text-foreground">
                                  {agent?.name ?? usage.agentId}
                                </span>
                                <span className="block truncate text-[11px] text-foreground-muted">
                                  {relativeTime(usage.lastUsedAt)} ·{' '}
                                  {t('overview.recent.usage', {
                                    tokens: formatUsageTokens(usage.totalTokens),
                                    turns: formatNumber(usage.turns),
                                  })}
                                </span>
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </AgentSection>
                </section>

                <section aria-labelledby="overview-activity-heading">
                  <AgentSection
                    titleId="overview-activity-heading"
                    title={t('overview.activity.title')}
                    description={
                      runningCount === 0 && attentionCount === 0
                        ? t('overview.activity.empty')
                        : `${t('overview.activity.running', { count: runningCount })} · ${t('overview.activity.attention', { count: attentionCount })}`
                    }
                    icon={Activity}
                    tone={runningCount + attentionCount > 0 ? 'accent' : 'neutral'}
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <Button size="sm" onClick={() => setAgentView('work')}>
                        {t('overview.activity.open')}
                        <ArrowRight aria-hidden="true" className="ml-1.5 size-3.5" />
                      </Button>
                    </div>
                  </AgentSection>
                </section>
              </div>

              <nav
                aria-label={t('overview.title')}
                className="agent-frame mt-7 flex flex-wrap gap-2 rounded-2xl bg-surface-raised/60 px-3 py-2.5 backdrop-blur-sm"
              >
                <Button variant="ghost" size="sm" onClick={() => setAgentView('work')}>
                  {t('overview.links.work')}
                </Button>
                <Button variant="ghost" size="sm" onClick={() => openAgentRoutines(null)}>
                  {t('overview.links.routines')}
                </Button>
                <Button variant="ghost" size="sm" onClick={() => setAgentView('stats')}>
                  {t('overview.links.stats')}
                </Button>
              </nav>
            </>
          )}
        </PageContent>
      </div>
    </div>
  );
}

export default AgentOverviewView;
