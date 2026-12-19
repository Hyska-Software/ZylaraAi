import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Activity,
  ArrowLeft,
  CircleDollarSign,
  Coins,
  Cpu,
  RefreshCw,
  Sparkles,
} from 'lucide-react';

import {
  AgentAmbientBackdrop,
  AgentEmptyState,
  AgentIconTile,
  AgentSection,
  AgentSkeleton,
  AgentStatTile,
  AgentSurface,
} from './AgentSurfaces';
import { ChartSvg } from '@/components/genui';
import { PageContent } from '@/components/layout/PageContent';
import { Button, IconButton, Spinner } from '@/components/ui';
import { api } from '@/lib/api';
import { formatNumber, formatPercent } from '@/lib/i18n/format';
import { useAppStore, useUiStore } from '@/lib/store';
import type { UsageStats } from '@/lib/types';
import { cn } from '@/lib/utils';

import { formatUsageCost, formatUsageTokens, modelLabel, relativeTime } from './agentUtils';

type UsagePeriod = '7d' | '30d' | '90d' | 'all';

const PERIODS: Array<{ id: UsagePeriod; labelKey: string }> = [
  { id: '7d', labelKey: 'stats.periods.7d' },
  { id: '30d', labelKey: 'stats.periods.30d' },
  { id: '90d', labelKey: 'stats.periods.90d' },
  { id: 'all', labelKey: 'stats.periods.all' },
];

const PERIOD_LABELS: Record<UsagePeriod, string> = {
  '7d': 'stats.periods.long.7d',
  '30d': 'stats.periods.long.30d',
  '90d': 'stats.periods.long.90d',
  all: 'stats.periods.long.all',
};

const DAY_MS = 86_400_000;

function sinceForPeriod(period: UsagePeriod): number | null {
  if (period === 'all') return null;
  const days = period === '7d' ? 7 : period === '30d' ? 30 : 90;
  return Date.now() - days * DAY_MS;
}

function dayLabel(day: string): string {
  const [, month, date] = day.split('-');
  return month && date ? `${date}/${month}` : day;
}

export function AgentStatsView() {
  const { t } = useTranslation('agents');
  const [period, setPeriod] = useState<UsagePeriod>('all');
  const [stats, setStats] = useState<UsageStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const providers = useAppStore((state) => state.providers);
  const setAgentView = useUiStore((state) => state.setAgentView);

  useEffect(() => {
    let disposed = false;
    setError(null);
    setStats(null);
    setLoading(true);
    api
      .getUsageStats(sinceForPeriod(period))
      .then((next) => {
        if (disposed) return;
        setStats(next);
        setLoading(false);
      })
      .catch((nextError) => {
        if (disposed) return;
        setError(String(nextError));
        setLoading(false);
      });
    return () => {
      disposed = true;
    };
  }, [period, reloadToken]);

  const topModel = stats?.byModel[0];
  const providerName = (providerId: string): string =>
    providers.find((provider) => provider.id === providerId)?.name ??
    (providerId || t('stats.unknownProvider'));
  const topModelLabel = topModel
    ? modelLabel(providers, topModel.providerId, topModel.modelId) || t('stats.unknownModel')
    : '—';

  return (
    <div className="relative flex h-full min-h-0 flex-col overflow-hidden">
      <AgentAmbientBackdrop />
      <header className="relative z-10 shrink-0 border-b border-border bg-surface/80 backdrop-blur-sm">
        <PageContent className="flex flex-col gap-3 px-6 py-5">
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="ghost"
              size="sm"
              className="agent-frame rounded-xl bg-surface-raised/60"
              leftIcon={<ArrowLeft aria-hidden="true" className="size-4" />}
              onClick={() => setAgentView('team')}
            >
              {t('stats.back')}
            </Button>
            <AgentIconTile icon={Sparkles} size="lg" />
            <div className="min-w-0 flex-1">
              <h1 className="text-xl font-semibold tracking-tight">{t('stats.title')}</h1>
              <p className="mt-0.5 text-[12px] text-foreground-muted">
                {t('stats.subtitle', { period: t(PERIOD_LABELS[period] as never) })}
              </p>
            </div>
            <IconButton
              label={t('stats.refreshAria')}
              size="sm"
              disabled={loading}
              onClick={() => setReloadToken((value) => value + 1)}
              className="agent-frame rounded-xl bg-surface-raised/70"
            >
              <RefreshCw aria-hidden="true" className="size-4" />
            </IconButton>
          </div>
          <div
            role="group"
            aria-label={t('stats.periodAria')}
            className="agent-frame flex w-fit max-w-full flex-wrap items-center gap-1 rounded-xl bg-surface-raised/70 p-1 backdrop-blur-sm"
          >
            {PERIODS.map((item) => (
              <button
                key={item.id}
                type="button"
                aria-pressed={period === item.id}
                onClick={() => setPeriod(item.id)}
                className={cn(
                  'h-8 rounded-lg px-2.5 text-[12px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
                  period === item.id
                    ? 'agent-frame-strong bg-accent-soft/60 text-accent'
                    : 'text-foreground-muted hover:bg-surface-hover/70 hover:text-foreground',
                )}
              >
                {t(item.labelKey as never)}
              </button>
            ))}
          </div>
        </PageContent>
      </header>

      <main className="relative z-10 min-h-0 flex-1 overflow-y-auto">
        <PageContent className="px-6 py-5">
          {error ? (
            <div
              role="alert"
              className="agent-frame-strong flex flex-col items-center gap-1 rounded-2xl bg-danger-soft px-4 py-8 text-center"
            >
              <AgentIconTile icon={Activity} tone="danger" />
              <p className="mt-2 text-[13px] font-medium text-foreground">
                {t('stats.loadError')}
              </p>
              <p className="mt-1 text-[11px] text-foreground-subtle">{error}</p>
              <Button className="mt-4" size="sm" onClick={() => setReloadToken((value) => value + 1)}>
                {t('common:actions.retry')}
              </Button>
            </div>
          ) : !stats ? (
            <AgentSurface className="px-4 py-6">
              <div
                role="status"
                className="flex min-h-32 items-center justify-center gap-2 text-[13px] text-foreground-muted"
              >
                <Spinner size="sm" label={t('stats.loadingAria')} />
                {t('stats.loading')}
              </div>
              <AgentSkeleton rows={3} className="mt-4" />
            </AgentSurface>
          ) : stats.totals.turns === 0 ? (
            <AgentEmptyState icon={Activity} className="rounded-2xl px-4 py-10">
              <p className="text-[13px] font-medium text-foreground">{t('stats.noUsage')}</p>
              <p className="mt-1 text-[12px] text-foreground-muted">{t('stats.noUsageHint')}</p>
            </AgentEmptyState>
          ) : (
            <>
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                <AgentStatTile
                  icon={Coins}
                  label={t('stats.cards.tokens')}
                  value={formatUsageTokens(stats.totals.totalTokens)}
                  detail={t('stats.cards.tokensDetail', {
                    input: formatUsageTokens(stats.totals.inputTokens),
                    output: formatUsageTokens(stats.totals.outputTokens),
                    reasoning: formatUsageTokens(stats.totals.reasoningTokens),
                  })}
                />
                <AgentStatTile
                  icon={CircleDollarSign}
                  tone="success"
                  label={t('stats.cards.spend')}
                  value={formatUsageCost(stats.totals.cost)}
                  detail={
                    stats.totals.lastUsedAt
                      ? t('stats.cards.lastActivity', {
                          time: relativeTime(stats.totals.lastUsedAt),
                        })
                      : t('stats.cards.noActivity')
                  }
                  delay={40}
                />
                <AgentStatTile
                  icon={Activity}
                  label={t('stats.cards.turns')}
                  value={formatNumber(stats.totals.turns)}
                  detail={t('stats.cards.averageTokens', {
                    tokens: formatUsageTokens(
                      Math.round(stats.totals.totalTokens / Math.max(stats.totals.turns, 1)),
                    ),
                  })}
                  delay={80}
                />
                <AgentStatTile
                  icon={Cpu}
                  tone="neutral"
                  label={t('stats.cards.topModel')}
                  value={topModelLabel}
                  detail={
                    topModel
                      ? t('stats.cards.modelTurns', {
                          provider: providerName(topModel.providerId),
                          count: topModel.turns,
                        })
                      : t('stats.cards.noUsageInPeriod')
                  }
                  delay={120}
                />
              </div>

              <section aria-labelledby="stats-daily-heading" className="mt-8">
                <AgentSection titleId="stats-daily-heading" title={t('stats.daily')} icon={Activity}>
                  {stats.byDay.length > 0 ? (
                    <ChartSvg
                      spec={{
                        type: 'bar',
                        title: t('stats.tokensPerDay'),
                        data: stats.byDay.map((row) => ({
                          label: dayLabel(row.day),
                          value: row.totalTokens,
                        })),
                      }}
                      height={200}
                    />
                  ) : (
                    <p className="py-6 text-center text-[12px] text-foreground-subtle">
                      {t('stats.noDailyUsage')}
                    </p>
                  )}
                </AgentSection>
              </section>

              <section aria-labelledby="stats-models-heading" className="mt-8">
                <AgentSection
                  titleId="stats-models-heading"
                  title={t('stats.byModel')}
                  icon={Cpu}
                  tone="neutral"
                  action={
                    <span className="agent-frame rounded-full bg-surface/70 px-2.5 py-0.5 text-[11px] tabular-nums text-foreground-muted">
                      {t('stats.modelCount', { count: stats.byModel.length })}
                    </span>
                  }
                  contentClassName="px-0 pb-0 pt-2 sm:px-0 sm:pb-0"
                >
                  {stats.byModel.length === 0 ? (
                    <AgentEmptyState icon={Cpu} className="mx-4 my-4 sm:mx-5">
                      {t('stats.noModels')}
                    </AgentEmptyState>
                  ) : (
                    <div className="overflow-x-auto">
                      <table
                        aria-label={t('stats.byModelAria')}
                        className="w-full border-collapse text-left text-[12.5px]"
                      >
                        <thead className="bg-surface/50">
                          <tr>
                            <th
                              scope="col"
                              className="whitespace-nowrap border-b border-border px-4 py-2.5 font-semibold text-foreground sm:px-5"
                            >
                              {t('stats.columns.model')}
                            </th>
                            <th
                              scope="col"
                              className="whitespace-nowrap border-b border-border px-3 py-2.5 text-right font-semibold text-foreground"
                            >
                              {t('stats.columns.turns')}
                            </th>
                            <th
                              scope="col"
                              className="whitespace-nowrap border-b border-border px-3 py-2.5 text-right font-semibold text-foreground"
                            >
                              {t('stats.columns.tokens')}
                            </th>
                            <th
                              scope="col"
                              className="whitespace-nowrap border-b border-border px-3 py-2.5 text-right font-semibold text-foreground"
                            >
                              {t('stats.columns.share')}
                            </th>
                            <th
                              scope="col"
                              className="whitespace-nowrap border-b border-border px-4 py-2.5 text-right font-semibold text-foreground sm:px-5"
                            >
                              {t('stats.columns.cost')}
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {stats.byModel.map((row) => {
                            const share =
                              stats.totals.totalTokens > 0
                                ? row.totalTokens / stats.totals.totalTokens
                                : null;
                            return (
                              <tr
                                key={`${row.providerId}:${row.modelId}`}
                                className="border-b border-border/60 transition-colors hover:bg-surface-hover/40 last:border-b-0"
                              >
                                <td className="min-w-40 px-4 py-2.5 align-top sm:px-5">
                                  <span className="block truncate font-medium text-foreground">
                                    {modelLabel(providers, row.providerId, row.modelId) ||
                                      t('stats.unknownModel')}
                                  </span>
                                  <span className="block truncate text-[11px] text-foreground-subtle">
                                    {providerName(row.providerId)}
                                  </span>
                                </td>
                                <td className="px-3 py-2.5 text-right align-top tabular-nums text-foreground-muted">
                                  {formatNumber(row.turns)}
                                </td>
                                <td className="px-3 py-2.5 text-right align-top tabular-nums text-foreground-muted">
                                  {formatUsageTokens(row.totalTokens)}
                                </td>
                                <td className="px-3 py-2.5 text-right align-top tabular-nums text-foreground-muted">
                                  {share === null ? '-' : formatPercent(share, 1)}
                                </td>
                                <td className="px-4 py-2.5 text-right align-top tabular-nums text-foreground-muted sm:px-5">
                                  {formatUsageCost(row.cost)}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </AgentSection>
              </section>

              <p className="mt-8 text-[11px] text-foreground-subtle">{t('stats.footnote')}</p>
            </>
          )}
        </PageContent>
      </main>
    </div>
  );
}
