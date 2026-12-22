import { useEffect, useMemo, useState, type ReactNode } from 'react';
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
import type { LucideIcon } from 'lucide-react';

import { AgentAvatar } from './AgentAvatar';
import { AgentIconTile } from './AgentSurfaces';
import type { AgentTone } from './AgentSurfaces';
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
import { cn } from '@/lib/utils';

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

function OverviewHeader({
  title,
  subtitle,
  refreshLabel,
  loading,
  onRefresh,
}: {
  title: string;
  subtitle: string;
  refreshLabel: string;
  loading: boolean;
  onRefresh: () => void;
}) {
  return (
    <header className="ui-card flex flex-wrap items-center gap-3 rounded-2xl bg-surface px-3.5 py-3">
      <AgentIconTile icon={Sparkles} size="md" className="size-9" />
      <div className="min-w-0 flex-1">
        <h1 className="truncate text-[15px] font-semibold tracking-tight text-foreground">
          {title}
        </h1>
        <p className="mt-0.5 truncate text-[11.5px] leading-4 text-foreground-muted">
          {subtitle}
        </p>
      </div>
      <IconButton
        label={refreshLabel}
        size="sm"
        disabled={loading}
        onClick={onRefresh}
        className="shrink-0"
      >
        <RefreshCw aria-hidden="true" className="size-4" />
      </IconButton>
    </header>
  );
}

function OverviewClockCard({
  label,
  time,
  date,
}: {
  label: string;
  time: string;
  date: string;
}) {
  return (
    <div className="ui-card mt-4 rounded-2xl bg-surface px-4 py-3.5 sm:px-5">
      <div
        role="timer"
        aria-label={label}
        className="flex flex-wrap items-center gap-x-4 gap-y-2"
      >
        <AgentIconTile icon={Clock} size="lg" />
        <span className="text-2xl font-semibold tabular-nums tracking-tight text-foreground sm:text-3xl">
          {time}
        </span>
        <span className="text-[12.5px] text-foreground-muted">{date}</span>
      </div>
    </div>
  );
}

function OverviewStatCard({
  icon: Icon,
  label,
  value,
  detail,
  tone = 'accent',
  delay = 0,
}: {
  icon: LucideIcon;
  label: string;
  value: string;
  detail: string;
  tone?: AgentTone;
  delay?: number;
}) {
  return (
    <article
      style={delay ? { animationDelay: `${delay}ms` } : undefined}
      className="ui-card agent-reveal relative overflow-hidden rounded-2xl bg-surface p-3.5"
    >
      <div className="flex items-start justify-between gap-2">
        <p className="text-[11px] font-medium uppercase tracking-wider text-foreground-subtle">
          {label}
        </p>
        <AgentIconTile icon={Icon} tone={tone} size="sm" />
      </div>
      <p className="mt-2 truncate text-xl font-semibold tracking-tight text-foreground tabular-nums">
        {value}
      </p>
      <p className="mt-1 truncate text-[11px] text-foreground-muted">{detail}</p>
    </article>
  );
}

function OverviewSection({
  titleId,
  title,
  description,
  icon,
  tone = 'accent',
  action,
  className,
  children,
}: {
  titleId: string;
  title: string;
  description?: ReactNode;
  icon: LucideIcon;
  tone?: AgentTone;
  action?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section
      aria-labelledby={titleId}
      className={cn('ui-card overflow-hidden rounded-2xl bg-surface', className)}
    >
      <header className="flex flex-wrap items-start gap-3 px-4 pb-3.5 pt-4 sm:px-5">
        <AgentIconTile icon={icon} tone={tone} />
        <div className="min-w-0 flex-1">
          <h2 id={titleId} className="text-[13px] font-semibold tracking-tight text-foreground">
            {title}
          </h2>
          {description ? (
            <p className="mt-0.5 text-[11.5px] leading-relaxed text-foreground-muted">
              {description}
            </p>
          ) : null}
        </div>
        {action ? <div className="shrink-0">{action}</div> : null}
      </header>
      <div className="border-t border-border/60 px-4 pb-4 pt-4 sm:px-5">{children}</div>
    </section>
  );
}

function OverviewEmptyState({
  icon,
  children,
}: {
  icon: LucideIcon;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 rounded-xl bg-surface/60 px-4 py-6 text-center text-[12px] leading-relaxed text-foreground-muted">
      <AgentIconTile icon={icon} tone="neutral" size="md" />
      <div>{children}</div>
    </div>
  );
}

function OverviewLoadingState({
  label,
  spinnerLabel,
}: {
  label: string;
  spinnerLabel: string;
}) {
  return (
    <div role="status" className="mt-4 flex flex-col gap-3">
      <div className="ui-info-card flex items-center gap-2.5 rounded-2xl bg-surface/80 px-3.5 py-3 text-[12px] text-foreground-muted">
        <Spinner size="sm" className="text-accent" label={spinnerLabel} />
        <span>{label}</span>
      </div>
      <div aria-hidden="true" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }, (_, index) => (
          <div
            key={index}
            className="ui-card flex min-w-0 flex-col gap-2.5 rounded-2xl bg-surface p-3.5"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="agent-skeleton block h-3 w-24 rounded-md" />
              <span className="agent-skeleton block size-6 rounded-md" />
            </div>
            <span className="agent-skeleton block h-6 w-28 rounded-md" />
            <span className="agent-skeleton block h-3 w-3/4 rounded-md" />
          </div>
        ))}
      </div>
    </div>
  );
}

function OverviewRowButton({
  label,
  delay,
  onClick,
  children,
}: {
  label: string;
  delay: number;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      style={{ animationDelay: `${delay}ms` }}
      className="agent-reveal flex w-full items-center gap-3 rounded-xl bg-surface/60 px-3 py-2.5 text-left transition-colors hover:bg-surface-hover/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/40"
    >
      {children}
    </button>
  );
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
    <div className="h-full min-h-0 overflow-hidden bg-background">
      <div className="h-full min-h-0 overflow-y-auto">
        <PageContent className="px-6 py-5">
          <OverviewHeader
            title={t('overview.title')}
            subtitle={t('overview.subtitle')}
            refreshLabel={t('overview.refreshAria')}
            loading={loading}
            onRefresh={refresh}
          />

          <OverviewClockCard
            label={t('overview.clockAria')}
            time={formatTime(now, { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
            date={formatDate(now, {
              weekday: 'long',
              day: 'numeric',
              month: 'long',
              year: 'numeric',
            })}
          />

          {loadError ? (
            <div
              role="alert"
              className="ui-info-card mt-4 flex flex-wrap items-center gap-3 rounded-2xl bg-surface/80 px-3.5 py-3"
            >
              <AgentIconTile icon={AlertCircle} tone="danger" />
              <p className="min-w-0 flex-1 break-words text-[12px] text-danger">
                {t('overview.error', { error: loadError })}
              </p>
              <Button size="sm" variant="secondary" onClick={refresh}>
                {t('overview.retry')}
              </Button>
            </div>
          ) : null}

          {loading && !stats ? (
            <OverviewLoadingState
              label={t('overview.loading')}
              spinnerLabel={t('overview.loadingAria')}
            />
          ) : (
            <>
              <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                <OverviewStatCard
                  icon={Coins}
                  label={t('overview.cards.tokens')}
                  value={formatUsageTokens(totals?.totalTokens ?? 0)}
                  detail={t('overview.cards.tokensDetail', {
                    turns: formatNumber(totals?.turns ?? 0),
                  })}
                />
                <OverviewStatCard
                  icon={CircleDollarSign}
                  tone="neutral"
                  label={t('overview.cards.spend')}
                  value={formatUsageCost(totals?.cost ?? 0)}
                  detail={t('overview.cards.spendDetail')}
                  delay={40}
                />
                <OverviewStatCard
                  icon={Users}
                  tone="neutral"
                  label={t('overview.cards.agents')}
                  value={formatNumber(activeAgentCount)}
                  detail={t('overview.cards.agentsDetail', { count: activeAgentCount })}
                  delay={80}
                />
                <OverviewStatCard
                  icon={BellRing}
                  tone={attentionCount > 0 ? 'warning' : 'neutral'}
                  label={t('overview.cards.attention')}
                  value={formatNumber(attentionCount)}
                  detail={t('overview.cards.attentionDetail', { count: attentionCount })}
                  delay={120}
                />
              </div>

              <OverviewSection
                titleId="overview-agenda-heading"
                title={t('overview.agenda.title')}
                description={t('overview.agenda.subtitle')}
                icon={CalendarClock}
                className="mt-6"
              >
                {agenda.length === 0 ? (
                  <OverviewEmptyState icon={CalendarClock}>
                    {t('overview.agenda.empty')}
                  </OverviewEmptyState>
                ) : (
                  <div className="space-y-1.5">
                    {agenda.map((item, index) => {
                      const agent = item.agentId ? agentsById[item.agentId] : undefined;
                      return (
                        <OverviewRowButton
                          key={item.id}
                          label={t(
                            item.kind === 'routine'
                              ? 'overview.agenda.openRoutine'
                              : 'overview.agenda.openTask',
                            { title: item.title },
                          )}
                          delay={Math.min(index * 30, 210)}
                          onClick={item.onOpen}
                        >
                          <span className="flex w-14 shrink-0 items-center justify-center rounded-lg bg-surface-hover/70 px-1.5 py-1 text-[12px] font-medium tabular-nums text-foreground-muted">
                            {item.timeLabel}
                          </span>
                          <AgentAvatar
                            size="xs"
                            avatar={agent?.avatar ?? DEFAULT_AGENT_AVATAR}
                          />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[13px] font-medium text-foreground">
                              {item.title}
                            </span>
                            <span className="block truncate text-[11px] text-foreground-muted">
                              {agent?.name ?? t('unknownAgent')} ·{' '}
                              {item.kind === 'routine'
                                ? t('overview.agenda.routine')
                                : t('overview.agenda.task')}
                            </span>
                          </span>
                          {item.paused ? (
                            <Badge tone="neutral">{t('overview.agenda.paused')}</Badge>
                          ) : null}
                        </OverviewRowButton>
                      );
                    })}
                  </div>
                )}
              </OverviewSection>

              <div className="mt-6 grid gap-4 lg:grid-cols-2">
                <OverviewSection
                  titleId="overview-recent-heading"
                  title={t('overview.recent.title')}
                  description={t('overview.recent.subtitle')}
                  icon={Users}
                  tone="neutral"
                >
                  {recentAgents.length === 0 ? (
                    <OverviewEmptyState icon={Users}>
                      {t('overview.recent.empty')}
                    </OverviewEmptyState>
                  ) : (
                    <div className="space-y-1.5">
                      {recentAgents.map((usage, index) => {
                        const agent = agentsById[usage.agentId];
                        return (
                          <OverviewRowButton
                            key={usage.agentId}
                            label={t('overview.recent.open', {
                              name: agent?.name ?? usage.agentId,
                            })}
                            delay={Math.min(index * 30, 210)}
                            onClick={() => openAgent(usage.agentId)}
                          >
                            <AgentAvatar
                              size="sm"
                              avatar={agent?.avatar ?? DEFAULT_AGENT_AVATAR}
                            />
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
                          </OverviewRowButton>
                        );
                      })}
                    </div>
                  )}
                </OverviewSection>

                <OverviewSection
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
                </OverviewSection>
              </div>

              <nav
                aria-label={t('overview.title')}
                className="mt-6 flex flex-wrap items-center gap-1.5 border-t border-border/60 pt-4"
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
