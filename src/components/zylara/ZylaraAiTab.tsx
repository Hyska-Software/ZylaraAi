/**
 * Native ZylaraAI settings tab: account (Google/e-mail login via browser),
 * inference API key provisioning, USD credits via Stripe Checkout, active
 * models, monthly quota and usage analytics with filters.
 *
 * Secrets never reach the renderer: login tokens live in the backend session
 * store and newly created API keys are persisted by the backend.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AlertTriangle,
  CreditCard,
  ExternalLink,
  KeyRound,
  List,
  LogIn,
  LogOut,
  Plus,
  RefreshCw,
  Repeat,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import { BrandMark } from '@/components/chat/BrandMark';
import { isAllowedBillingUrl, openExternal } from '@/lib/genui/open-external';
import { formatDate } from '@/lib/i18n/format';
import {
  DEFAULT_LOW_BALANCE_THRESHOLD_MICRO_CREDITS,
  formatCredits,
  formatUsdCents,
  MAX_LIMIT_MICRO_CREDITS,
  microCreditsToInput,
  parseCreditsInputToMicros,
  UPSTREAM_PROVIDER_OPTIONS,
  upstreamProviderLabel,
  usagePresetRange,
  ZYLARA_PROVIDER_ID,
  type UsagePeriodPreset,
} from '@/lib/zylaraAi';
import type { ZylaraUsageParams } from '@/lib/types';
import { useAppStore } from '@/lib/store/appStore';
import { useZylaraAiStore } from '@/lib/store/zylaraAiStore';
import {
  Badge,
  Button,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Spinner,
} from '@/components/ui';
import { SettingRow, SettingsBlock, SettingsSection } from '@/components/settings/shared';
import { ZylaraModelsDialog } from './ZylaraModelsDialog';

function localeOf(language: string | undefined): string {
  if (language?.toLowerCase().startsWith('pt')) return 'pt-BR';
  if (language?.toLowerCase().startsWith('es')) return 'es';
  if (language?.toLowerCase().startsWith('zh')) return 'zh-CN';
  if (language?.toLowerCase().startsWith('fr')) return 'fr';
  if (language?.toLowerCase().startsWith('ru')) return 'ru';
  return 'en-US';
}

function subscriptionStatusKey(status: string): string {
  switch (status) {
    case 'pending':
    case 'active':
    case 'trialing':
    case 'past_due':
    case 'unpaid':
    case 'paused':
    case 'incomplete':
    case 'canceled':
      return `zylaraAi.credits.subscription.status.${status}`;
    default:
      return 'zylaraAi.credits.subscription.status.other';
  }
}

function ledgerKindKey(kind: string): string {
  switch (kind) {
    case 'purchase':
      return 'zylaraAi.credits.kind.purchase';
    case 'subscription_grant':
      return 'zylaraAi.credits.kind.subscription_grant';
    case 'usage':
      return 'zylaraAi.credits.kind.usage';
    case 'refund':
      return 'zylaraAi.credits.kind.refund';
    case 'dispute':
      return 'zylaraAi.credits.kind.dispute';
    case 'dispute_won':
      return 'zylaraAi.credits.kind.dispute_won';
    default:
      return 'zylaraAi.credits.kind.other';
  }
}

export function ZylaraAiTab() {
  const { t, i18n } = useTranslation('settings');
  const locale = localeOf(i18n.language);

  // Store — subscribe to the fields used by this tab.
  const status = useZylaraAiStore((state) => state.status);
  const overview = useZylaraAiStore((state) => state.overview);
  const catalog = useZylaraAiStore((state) => state.catalog);
  const catalogLoading = useZylaraAiStore((state) => state.catalogLoading);
  const packs = catalog?.packs ?? [];
  const plans = catalog?.plans ?? [];
  const apiKeys = useZylaraAiStore((state) => state.apiKeys);
  const ledger = useZylaraAiStore((state) => state.ledger);
  const ledgerCursor = useZylaraAiStore((state) => state.ledgerCursor);
  const ledgerLoading = useZylaraAiStore((state) => state.ledgerLoading);
  const usage = useZylaraAiStore((state) => state.usage);
  const usageCursor = useZylaraAiStore((state) => state.usageCursor);
  const usageSummary = useZylaraAiStore((state) => state.usageSummary);
  const usageLoading = useZylaraAiStore((state) => state.usageLoading);
  const loginPending = useZylaraAiStore((state) => state.loginPending);
  const loginChallenge = useZylaraAiStore((state) => state.loginChallenge);
  const busyAction = useZylaraAiStore((state) => state.busyAction);
  const error = useZylaraAiStore((state) => state.error);
  const init = useZylaraAiStore((state) => state.init);
  const refreshOverview = useZylaraAiStore((state) => state.refreshOverview);
  const startLogin = useZylaraAiStore((state) => state.startLogin);
  const cancelLogin = useZylaraAiStore((state) => state.cancelLogin);
  const signOut = useZylaraAiStore((state) => state.signOut);
  const buyPack = useZylaraAiStore((state) => state.buyPack);
  const subscribePlan = useZylaraAiStore((state) => state.subscribePlan);
  const openBillingPortal = useZylaraAiStore((state) => state.openBillingPortal);
  const saveQuota = useZylaraAiStore((state) => state.saveQuota);
  const createApiKey = useZylaraAiStore((state) => state.createApiKey);
  const revokeApiKey = useZylaraAiStore((state) => state.revokeApiKey);
  const loadLedger = useZylaraAiStore((state) => state.loadLedger);
  const loadUsage = useZylaraAiStore((state) => state.loadUsage);
  const refreshStatus = useZylaraAiStore((state) => state.refreshStatus);
  const clearError = useZylaraAiStore((state) => state.clearError);

  // App store: provider models, picker preferences and provider helpers.
  const providers = useAppStore((state) => state.providers);
  const settings = useAppStore((state) => state.settings);
  const saveSettings = useAppStore((state) => state.saveSettings);
  const refreshProviderModels = useAppStore((state) => state.refreshProviderModels);

  const provider = providers.find((entry) => entry.id === ZYLARA_PROVIDER_ID);
  const models = provider?.models ?? [];
  const disabledModels = useMemo(
    () => [...(settings.zylaraAiDisabledModels ?? [])],
    [settings.zylaraAiDisabledModels],
  );
  // The settings list stores bare model ids (`claude-…`); only the picker
  // filtering helper turns them into `provider:model` keys. The settings list
  // must reflect the real local preference (including the current conversation
  // model); only the model picker keeps the current selection visible when it
  // is disabled; see hiddenZylaraModelKeys callers.
  const disabledSet = useMemo(() => new Set(disabledModels), [disabledModels]);
  const activeModelCount = models.filter((model) => !disabledSet.has(model.id)).length;

  const signedIn = status?.state === 'signed-in';
  const localKeyConfigured = Boolean(status?.apiKeyConfigured);

  // Local UI state.
  const [keyDraft, setKeyDraft] = useState('');
  const [savingKey, setSavingKey] = useState(false);
  const [refreshingModels, setRefreshingModels] = useState(false);
  const [monthlyInput, setMonthlyInput] = useState('');
  const [thresholdInput, setThresholdInput] = useState('');
  const [quotaError, setQuotaError] = useState('');
  const [period, setPeriod] = useState<UsagePeriodPreset>('30d');
  const [modelFilter, setModelFilter] = useState('');
  const [providerFilter, setProviderFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [ledgerOpen, setLedgerOpen] = useState(false);
  const [modelsOpen, setModelsOpen] = useState(false);
  const [planInterval, setPlanInterval] = useState<'month' | 'year'>('month');

  // Load once on mount; the tab is only mounted while open in Settings.
  useEffect(() => {
    void init();
  }, [init]);

  // Refresh balance/usage when the user returns from the browser (Stripe
  // Checkout or site console) and the window regains focus.
  useEffect(() => {
    if (!signedIn) return;
    const onFocus = () => {
      void refreshOverview();
      void refreshStatus();
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') onFocus();
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [signedIn, refreshOverview, refreshStatus]);

  // Keep quota inputs in sync with the server snapshot.
  useEffect(() => {
    if (!overview) return;
    setMonthlyInput(
      overview.quota.monthlyLimitMicroCredits == null
        ? ''
        : microCreditsToInput(overview.quota.monthlyLimitMicroCredits),
    );
    setThresholdInput(microCreditsToInput(overview.credits.lowBalanceThresholdMicroCredits));
  }, [overview]);

  const usageParams = useCallback((): ZylaraUsageParams => {
    const params: ZylaraUsageParams = {
      ...usagePresetRange(period),
      limit: 20,
    };
    if (modelFilter) params.model = modelFilter;
    if (providerFilter) params.provider = providerFilter;
    if (statusFilter) params.status = statusFilter;
    return params;
  }, [period, modelFilter, providerFilter, statusFilter]);

  useEffect(() => {
    if (!signedIn) return;
    void loadUsage(usageParams());
  }, [signedIn, usageParams, loadUsage]);

  const handleLogin = () => {
    void startLogin();
  };

  const handleBuy = async (packId: string) => {
    const res = await buyPack(packId);
    if (!res || !isAllowedBillingUrl(res.url)) return;
    await openExternal(res.url);
    toast.success(t('zylaraAi.credits.checkoutOpened'));
  };

  const handleSubscribe = async (planId: string) => {
    const res = await subscribePlan(planId);
    if (!res || !isAllowedBillingUrl(res.url)) return;
    await openExternal(res.url);
    toast.success(t('zylaraAi.credits.subscriptionCheckoutOpened'));
  };

  const handleOpenPortal = async () => {
    const res = await openBillingPortal();
    if (!res || !isAllowedBillingUrl(res.url)) return;
    await openExternal(res.url);
  };

  const handleSavePastedKey = async () => {
    const value = keyDraft.trim();
    if (!value) return;
    setSavingKey(true);
    try {
      await useAppStore.getState().setProviderKey(ZYLARA_PROVIDER_ID, value);
      setKeyDraft('');
      const validation = await useAppStore
        .getState()
        .validateProvider(ZYLARA_PROVIDER_ID)
        .catch(() => null);
      if (validation?.ok) {
        toast.success(t('zylaraAi.keys.saved'));
      } else {
        toast.error(validation?.message || t('zylaraAi.keys.invalid'));
      }
      await refreshStatus();
    } finally {
      setSavingKey(false);
    }
  };

  const handleCreateKey = async () => {
    const ok = await createApiKey('Zylara Desktop');
    if (ok) toast.success(t('zylaraAi.keys.created'));
  };

  const handleRefreshModels = async () => {
    setRefreshingModels(true);
    try {
      await refreshProviderModels(ZYLARA_PROVIDER_ID);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setRefreshingModels(false);
    }
  };

  const toggleModelActive = (modelId: string, active: boolean) => {
    const next = active
      ? disabledModels.filter((id) => id !== modelId)
      : [...new Set([...disabledModels, modelId])];
    void saveSettings({ zylaraAiDisabledModels: next });
  };

  const enableAllModels = () => {
    void saveSettings({ zylaraAiDisabledModels: [] });
  };

  const handleSaveQuota = async () => {
    setQuotaError('');
    const monthly =
      monthlyInput.trim() === '' ? null : parseCreditsInputToMicros(monthlyInput);
    if (monthlyInput.trim() !== '' && monthly == null) {
      setQuotaError(t('zylaraAi.quota.invalid'));
      return;
    }
    if (monthly != null && monthly > MAX_LIMIT_MICRO_CREDITS) {
      setQuotaError(t('zylaraAi.quota.limitTooHigh'));
      return;
    }
    const threshold =
      thresholdInput.trim() === '' ? null : parseCreditsInputToMicros(thresholdInput);
    if (thresholdInput.trim() !== '' && threshold == null) {
      setQuotaError(t('zylaraAi.quota.invalid'));
      return;
    }
    if (threshold != null && threshold > MAX_LIMIT_MICRO_CREDITS) {
      setQuotaError(t('zylaraAi.quota.limitTooHigh'));
      return;
    }
    const ok = await saveQuota(monthly, threshold);
    if (ok) toast.success(t('zylaraAi.quota.saved'));
  };

  const ledgerLoadMore = () => {
    void loadLedger(false);
  };

  const loadMoreUsage = () => {
    void loadUsage(usageParams(), { append: true });
  };

  const summaryTotals = usageSummary?.totals;
  const chartGroups = usageSummary?.groups ?? [];
  const maxChartCost = Math.max(1, ...chartGroups.map((group) => group.costMicroCredits));
  const chartLabelStep = Math.max(1, Math.ceil(chartGroups.length / 7));
  const totalTokens =
    (summaryTotals?.inputTokens ?? 0) +
    (summaryTotals?.cacheReadTokens ?? 0) +
    (summaryTotals?.cacheWriteTokens ?? 0) +
    (summaryTotals?.outputTokens ?? 0);
  const quotaLimit = overview?.quota.monthlyLimitMicroCredits ?? null;
  const quotaSpent = overview?.quota.monthlySpentMicroCredits ?? 0;
  const quotaRemaining = overview?.quota.monthlyRemainingMicroCredits ?? null;
  const subscription = overview?.subscription ?? null;
  const subscriptionPlan = subscription
    ? plans.find((plan) => plan.id === subscription.planId) ?? null
    : null;
  const team = overview?.team ?? null;
  const activeTeamMember = Boolean(
    team && team.role === 'member' && team.active && team.memberStatus !== 'suspended',
  );
  const quotaPercent =
    quotaLimit && quotaLimit > 0
      ? Math.min(100, Math.round((quotaSpent / quotaLimit) * 100))
      : 0;
  const visiblePlans = plans.filter(
    (plan) => (plan.interval === 'year' ? 'year' : 'month') === planInterval,
  );
  const annualDiscountPercent = (() => {
    let best = 0;
    for (const annual of plans.filter((plan) => plan.interval === 'year')) {
      const monthly = plans.find(
        (plan) =>
          plan.interval !== 'year' &&
          plan.credits === annual.credits &&
          (plan.maxMembers ?? null) === (annual.maxMembers ?? null),
      );
      if (!monthly || monthly.amountCents <= 0) continue;
      const percent = Math.round(
        (1 - annual.amountCents / (monthly.amountCents * 12)) * 100,
      );
      if (percent > best) best = percent;
    }
    return best;
  })();
  const subscriptionPlanLine = (plan: NonNullable<typeof subscriptionPlan>) => {
    const annual = plan.interval === 'year';
    const credits = formatCredits(plan.credits * 1_000_000, locale);
    const price = formatUsdCents(annual ? plan.amountCents / 12 : plan.amountCents, locale);
    if (plan.maxMembers != null) {
      return t(
        annual
          ? 'zylaraAi.credits.subscription.teamPlanLineAnnual'
          : 'zylaraAi.credits.subscription.teamPlanLine',
        { credits, price, seats: plan.maxMembers },
      );
    }
    return t(
      annual
        ? 'zylaraAi.credits.subscription.planLineAnnual'
        : 'zylaraAi.credits.subscription.planLine',
      { credits, price },
    );
  };

  return (
    <div className="flex flex-col gap-5 pb-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-[15px] font-semibold tracking-tight text-foreground">
            <BrandMark size={16} />
            {t('zylaraAi.title')}
          </h2>
          <p className="mt-1 max-w-2xl text-xs leading-relaxed text-foreground-muted">
            {t('zylaraAi.subtitle')}
          </p>
        </div>
        <Badge tone={signedIn ? 'success' : 'neutral'} size="md">
          {signedIn ? t('zylaraAi.account.connected') : t('zylaraAi.account.notConnected')}
        </Badge>
      </div>

      {error ? (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-xl bg-danger-soft px-3 py-2.5 text-[12px] text-danger"
        >
          <AlertTriangle aria-hidden className="mt-0.5 size-4 shrink-0" />
          <p className="min-w-0 flex-1 leading-relaxed">{error}</p>
          <button
            type="button"
            onClick={clearError}
            className="shrink-0 rounded-md px-1.5 py-0.5 text-[11px] font-semibold underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
          >
            {t('zylaraAi.dismissError')}
          </button>
        </div>
      ) : null}

      {/* ------------------------------ Account ------------------------------ */}
      <SettingsSection
        title={t('zylaraAi.account.title')}
        description={t('zylaraAi.account.description')}
      >
        {signedIn ? (
          <>
            <SettingRow
              label={
                <span className="flex flex-wrap items-center gap-2">
                  {overview?.account.email || status?.account?.email || t('zylaraAi.account.signedInAs')}
                  <Badge tone="success">{t('zylaraAi.account.connected')}</Badge>
                </span>
              }
              description={
                overview?.account.name || status?.account?.name || t('zylaraAi.account.noName')
              }
            >
              <div className="flex flex-wrap items-center justify-end gap-2">
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => void refreshOverview()}
                  leftIcon={<RefreshCw className="size-3.5" />}
                >
                  {t('zylaraAi.account.refresh')}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => void signOut()}
                  loading={busyAction === 'signOut'}
                  leftIcon={<LogOut className="size-3.5" />}
                >
                  {t('zylaraAi.account.signOut')}
                </Button>
              </div>
            </SettingRow>
            <p className="pb-3 text-[11px] leading-relaxed text-foreground-subtle">
              {t('zylaraAi.account.hint')}
            </p>
          </>
        ) : (
          <SettingsBlock>
            <p className="text-[13px] leading-relaxed text-foreground-muted">
              {t('zylaraAi.account.loginHint')}
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <Button
                variant="primary"
                size="sm"
                onClick={handleLogin}
                loading={loginPending}
                leftIcon={<LogIn className="size-4" />}
              >
                {loginPending ? t('zylaraAi.account.loggingIn') : t('zylaraAi.account.login')}
              </Button>
              {loginPending ? (
                <Button size="sm" variant="ghost" onClick={() => void cancelLogin()}>
                  {t('zylaraAi.account.cancel')}
                </Button>
              ) : null}
              {loginPending && loginChallenge && !loginChallenge.browserOpened ? (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => void openExternal(loginChallenge.authUrl)}
                  rightIcon={<ExternalLink className="size-3.5" />}
                >
                  {t('zylaraAi.account.openLoginLink')}
                </Button>
              ) : null}
            </div>
            {status?.apiBaseUrl || status?.webBaseUrl ? (
              <p className="mt-2 text-[11px] leading-relaxed text-foreground-subtle">
                {t('zylaraAi.account.browserHint', {
                  host: (status.apiBaseUrl || status.webBaseUrl).replace(/^https?:\/\//, ''),
                })}
              </p>
            ) : null}
          </SettingsBlock>
        )}
      </SettingsSection>

      {/* ---------------------------- API keys ------------------------------- */}
      <SettingsSection
        title={t('zylaraAi.keys.title')}
        description={t('zylaraAi.keys.description')}
      >
        <SettingsBlock>
          <div className="flex items-center">
            <Badge tone={localKeyConfigured ? 'success' : 'warning'}>
              {localKeyConfigured ? t('zylaraAi.keys.configured') : t('zylaraAi.keys.missing')}
            </Badge>
          </div>
          <Label htmlFor="zylara-ai-key-input" className="mt-2 block">
            {t('zylaraAi.keys.pasteLabel')}
          </Label>
          <div className="mt-1.5 flex flex-wrap items-center gap-2">
            <Input
              id="zylara-ai-key-input"
              type="password"
              value={keyDraft}
              onChange={(event) => setKeyDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  void handleSavePastedKey();
                }
              }}
              placeholder={t('zylaraAi.keys.pastePlaceholder')}
              autoComplete="off"
              spellCheck={false}
              className="min-w-[220px] flex-1"
            />
            <Button
              variant="primary"
              size="sm"
              onClick={() => void handleSavePastedKey()}
              loading={savingKey}
              disabled={!keyDraft.trim() || savingKey}
              leftIcon={<KeyRound className="size-3.5" />}
            >
              {savingKey ? t('zylaraAi.keys.saving') : t('zylaraAi.keys.save')}
            </Button>
            {status?.apiKeysUrl ? (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => void openExternal(status.apiKeysUrl)}
                rightIcon={<ExternalLink className="size-3.5" />}
              >
                {t('zylaraAi.keys.manageSite')}
              </Button>
            ) : null}
          </div>
          <p className="mt-2 text-[11px] leading-relaxed text-foreground-subtle">
            {t('zylaraAi.keys.hint')}
          </p>
        </SettingsBlock>

        {signedIn ? (
          <SettingsBlock className="border-t border-border">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-[13px] font-medium text-foreground">
                {t('zylaraAi.keys.listTitle')}
              </p>
              <Button
                variant="outline"
                size="sm"
                onClick={() => void handleCreateKey()}
                loading={busyAction === 'createKey'}
                leftIcon={<Plus className="size-3.5" />}
              >
                {busyAction === 'createKey' ? t('zylaraAi.keys.creating') : t('zylaraAi.keys.create')}
              </Button>
            </div>
            {apiKeys.length === 0 ? (
              <p className="mt-2 text-xs leading-relaxed text-foreground-muted">
                {t('zylaraAi.keys.empty')}
              </p>
            ) : (
              <ul className="mt-2 flex flex-col divide-y divide-border">
                {apiKeys.map((key) => (
                  <li
                    key={key.id}
                    className="flex flex-wrap items-center justify-between gap-2 py-2.5"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-[13px] font-medium text-foreground">{key.name}</p>
                      <p className="mt-0.5 font-mono text-[11px] text-foreground-muted">
                        zyl_sk_{key.keyPrefix}…{key.lastFour}
                      </p>
                      <p className="mt-0.5 text-[11px] text-foreground-subtle">
                        {key.lastUsedAt
                          ? t('zylaraAi.keys.lastUsed', {
                              date: formatDate(new Date(key.lastUsedAt).getTime(), {
                                dateStyle: 'short',
                                timeStyle: 'short',
                              }),
                            })
                          : t('zylaraAi.keys.neverUsed')}
                        {key.expiresAt ? (
                          <>
                            {' · '}
                            {t('zylaraAi.keys.expiresAt', {
                              date: formatDate(new Date(key.expiresAt).getTime(), {
                                dateStyle: 'medium',
                              }),
                            })}
                          </>
                        ) : null}
                      </p>
                    </div>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => void revokeApiKey(key.id)}
                      loading={busyAction === `revoke:${key.id}`}
                      aria-label={t('zylaraAi.keys.revokeAria', { name: key.name })}
                      leftIcon={<Trash2 className="size-3.5" />}
                    >
                      {t('zylaraAi.keys.revoke')}
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </SettingsBlock>
        ) : null}
      </SettingsSection>

      {/* ----------------------------- Credits ------------------------------- */}
      <SettingsSection
        title={t('zylaraAi.credits.title')}
        description={t('zylaraAi.credits.description')}
      >
        <SettingsBlock>
          {!signedIn ? (
            <p className="text-xs leading-relaxed text-foreground-muted">
              {t('zylaraAi.credits.signInRequired')}
            </p>
          ) : (
            <>
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-foreground-subtle">
                    {t('zylaraAi.credits.balance')}
                  </p>
                  <p className="mt-1 text-2xl font-semibold tracking-tight text-foreground">
                    {formatCredits(overview?.credits.balanceMicroCredits, locale)}{' '}
                    <span className="text-sm font-medium text-foreground-muted">
                      {t('zylaraAi.credits.unit')}
                    </span>
                  </p>
                  <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-foreground-muted">
                    <span>
                      {t('zylaraAi.credits.available')}:{' '}
                      {formatCredits(overview?.credits.availableMicroCredits, locale)}
                    </span>
                    <span>
                      {t('zylaraAi.credits.held')}:{' '}
                      {formatCredits(overview?.credits.heldMicroCredits, locale)}
                    </span>
                  </div>
                  {team ? (
                    <p className="mt-1.5 text-[11px] leading-relaxed text-foreground-subtle">
                      {team.role === 'owner'
                        ? t('zylaraAi.credits.teamOwner', {
                            team: team.name,
                            used: team.seatsUsed,
                            max: team.maxMembers,
                          })
                        : activeTeamMember
                          ? t('zylaraAi.credits.teamMember', { team: team.name })
                          : t('zylaraAi.credits.teamInactiveMember', { team: team.name })}
                    </p>
                  ) : null}
                  {overview?.credits.lowBalance ? (
                    <p className="mt-2 flex items-center gap-1.5 text-[12px] font-medium text-warning">
                      <AlertTriangle aria-hidden className="size-3.5" />
                      {t('zylaraAi.credits.lowBalance')}
                    </p>
                  ) : null}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => void refreshOverview()}
                    leftIcon={<RefreshCw className="size-3.5" />}
                  >
                    {t('zylaraAi.credits.refresh')}
                  </Button>
                  {overview?.billingConfigured && !activeTeamMember ? (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => void handleOpenPortal()}
                      loading={busyAction === 'portal'}
                      leftIcon={<CreditCard className="size-3.5" />}
                    >
                      {busyAction === 'portal'
                        ? t('zylaraAi.credits.openingPortal')
                        : t('zylaraAi.credits.portal')}
                    </Button>
                  ) : null}
                </div>
              </div>

              {subscription ? (
                <div className="mt-4 flex flex-wrap items-start justify-between gap-3 rounded-xl bg-surface px-3 py-3">
                  <div className="min-w-0">
                    <p className="flex items-center gap-1.5 text-[13px] font-medium text-foreground">
                      <Repeat aria-hidden className="size-3.5 text-accent" />
                      {t('zylaraAi.credits.subscription.activeTitle')}
                    </p>
                    <p className="mt-1 text-[12px] text-foreground-muted">
                      {subscriptionPlan
                        ? subscriptionPlanLine(subscriptionPlan)
                        : subscription.planId}
                      {' · '}
                      {t(subscriptionStatusKey(subscription.status))}
                    </p>
                    {subscription.cancelAtPeriodEnd ? (
                      <p className="mt-1 text-[11px] text-warning">
                        {subscription.currentPeriodEnd
                          ? t('zylaraAi.credits.subscription.cancelsOn', {
                              date: formatDate(new Date(subscription.currentPeriodEnd).getTime(), {
                                dateStyle: 'medium',
                              }),
                            })
                          : t('zylaraAi.credits.subscription.cancelScheduled')}
                      </p>
                    ) : subscription.currentPeriodEnd ? (
                      <p className="mt-1 text-[11px] text-foreground-subtle">
                        {t('zylaraAi.credits.subscription.renewsOn', {
                          date: formatDate(new Date(subscription.currentPeriodEnd).getTime(), {
                            dateStyle: 'medium',
                          }),
                        })}
                      </p>
                    ) : null}
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => void handleOpenPortal()}
                    loading={busyAction === 'portal'}
                    leftIcon={<CreditCard className="size-3.5" />}
                  >
                    {t('zylaraAi.credits.subscription.manage')}
                  </Button>
                </div>
              ) : null}

              <div className="mt-4 border-t border-border pt-3">
                {activeTeamMember ? (
                  <p className="text-xs leading-relaxed text-foreground-muted">
                    {t('zylaraAi.credits.teamMemberBillingNote')}
                  </p>
                ) : overview && !overview.billingConfigured ? (
                  <p className="text-xs leading-relaxed text-foreground-muted">
                    {t('zylaraAi.credits.billingUnavailable')}
                  </p>
                ) : catalogLoading && !catalog ? (
                  <p className="flex items-center gap-2 text-xs text-foreground-muted">
                    <Spinner size="sm" />
                    {t('zylaraAi.credits.loadingCatalog')}
                  </p>
                ) : (
                  <>
                    <div>
                      <p className="text-[13px] font-medium text-foreground">
                        {t('zylaraAi.credits.packsTitle')}
                      </p>
                      <p className="mt-0.5 text-[11px] leading-relaxed text-foreground-subtle">
                        {t('zylaraAi.credits.packsHint')}
                      </p>
                      {packs.length === 0 ? (
                        <p className="mt-2 text-xs text-foreground-muted">
                          {t('zylaraAi.credits.packsEmpty')}
                        </p>
                      ) : (
                        <div className="mt-2 grid gap-2 sm:grid-cols-2">
                          {packs.map((pack) => (
                            <div
                              key={pack.id}
                              className="flex items-center justify-between gap-3 rounded-xl bg-surface px-3 py-2.5"
                            >
                              <div className="min-w-0">
                                <p className="truncate text-[13px] font-medium text-foreground">
                                  {formatCredits(pack.credits * 1_000_000, locale)}{' '}
                                  {t('zylaraAi.credits.unit')}
                                </p>
                                <p className="truncate text-[11px] text-foreground-muted">
                                  {formatUsdCents(pack.amountCents, locale)}
                                </p>
                              </div>
                              <Button
                                size="sm"
                                variant="primary"
                                onClick={() => void handleBuy(pack.id)}
                                loading={busyAction === `checkout:pack:${pack.id}`}
                                disabled={Boolean(busyAction)}
                                leftIcon={<CreditCard className="size-3.5" />}
                              >
                                {busyAction === `checkout:pack:${pack.id}`
                                  ? t('zylaraAi.credits.buying')
                                  : t('zylaraAi.credits.buy')}
                              </Button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="mt-4 border-t border-border pt-3">
                      <p className="text-[13px] font-medium text-foreground">
                        {t('zylaraAi.credits.plansTitle')}
                      </p>
                      <p className="mt-0.5 text-[11px] leading-relaxed text-foreground-subtle">
                        {t('zylaraAi.credits.plansHint')}
                      </p>
                      {subscription ? (
                        <p className="mt-2 text-xs leading-relaxed text-foreground-muted">
                          {t('zylaraAi.credits.subscription.alreadyActive')}
                        </p>
                      ) : plans.length === 0 ? (
                        <p className="mt-2 text-xs text-foreground-muted">
                          {t('zylaraAi.credits.plansEmpty')}
                        </p>
                      ) : (
                        <>
                          <div
                            role="tablist"
                            aria-label={t('zylaraAi.credits.planIntervalLabel')}
                            className="mt-2 inline-flex items-center gap-0.5 rounded-xl bg-surface p-0.5 ring-1 ring-border ring-inset"
                          >
                            {(['month', 'year'] as const).map((interval) => {
                              const selected = planInterval === interval;
                              return (
                                <button
                                  key={interval}
                                  type="button"
                                  role="tab"
                                  aria-selected={selected}
                                  onClick={() => setPlanInterval(interval)}
                                  className={`inline-flex h-7 items-center gap-1 rounded-lg px-2.5 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 ${
                                    selected
                                      ? 'bg-surface-hover text-foreground'
                                      : 'text-foreground-muted hover:text-foreground'
                                  }`}
                                >
                                  {interval === 'month'
                                    ? t('zylaraAi.credits.intervalMonthly')
                                    : t('zylaraAi.credits.intervalAnnual')}
                                  {interval === 'year' && annualDiscountPercent > 0 ? (
                                    <span className="text-[11px] font-semibold text-success">
                                      -{annualDiscountPercent}%
                                    </span>
                                  ) : null}
                                </button>
                              );
                            })}
                          </div>
                          {visiblePlans.length === 0 ? (
                            <p className="mt-2 text-xs text-foreground-muted">
                              {t('zylaraAi.credits.plansEmpty')}
                            </p>
                          ) : (
                            <div className="mt-2 grid gap-2 sm:grid-cols-2">
                              {visiblePlans.map((plan) => (
                                <div
                                  key={plan.id}
                                  className="flex items-center justify-between gap-3 rounded-xl bg-surface px-3 py-2.5"
                                >
                                  <div className="min-w-0">
                                    <p className="truncate text-[13px] font-medium text-foreground">
                                      {formatCredits(plan.credits * 1_000_000, locale)}{' '}
                                      {t('zylaraAi.credits.unit')}
                                    </p>
                                    <p className="truncate text-[11px] text-foreground-muted">
                                      {plan.interval === 'year'
                                        ? t('zylaraAi.credits.perMonthAnnual', {
                                            price: formatUsdCents(plan.amountCents / 12, locale),
                                            annual: formatUsdCents(plan.amountCents, locale),
                                          })
                                        : t('zylaraAi.credits.perMonth', {
                                            price: formatUsdCents(plan.amountCents, locale),
                                          })}
                                    </p>
                                    {plan.maxMembers != null ? (
                                      <p className="truncate text-[11px] text-foreground-subtle">
                                        {t('zylaraAi.credits.planSeats', {
                                          seats: plan.maxMembers,
                                        })}
                                      </p>
                                    ) : null}
                                  </div>
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    onClick={() => void handleSubscribe(plan.id)}
                                    loading={busyAction === `checkout:plan:${plan.id}`}
                                    disabled={Boolean(busyAction)}
                                    leftIcon={<Repeat className="size-3.5" />}
                                  >
                                    {busyAction === `checkout:plan:${plan.id}`
                                      ? t('zylaraAi.credits.subscribing')
                                      : t('zylaraAi.credits.subscribe')}
                                  </Button>
                                </div>
                              ))}
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  </>
                )}
              </div>

              {activeTeamMember ? null : (
              <div className="mt-4 border-t border-border pt-3">
                <button
                  type="button"
                  onClick={() => setLedgerOpen((open) => !open)}
                  aria-expanded={ledgerOpen}
                  className="flex items-center gap-1.5 text-[13px] font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 rounded-md"
                >
                  {t('zylaraAi.credits.ledgerTitle')}
                </button>
                {ledgerOpen ? (
                  ledger.length === 0 ? (
                    <p className="mt-2 text-xs text-foreground-muted">
                      {t('zylaraAi.credits.ledgerEmpty')}
                    </p>
                  ) : (
                    <>
                      <ul className="mt-2 flex flex-col divide-y divide-border">
                        {ledger.map((entry) => (
                          <li key={entry.id} className="flex items-center justify-between gap-3 py-2">
                            <div className="min-w-0">
                              <p className="text-[12px] font-medium text-foreground">
                                {t(ledgerKindKey(entry.kind))}
                              </p>
                              <p className="text-[11px] text-foreground-subtle">
                                {formatDate(new Date(entry.createdAt).getTime(), {
                                  dateStyle: 'short',
                                  timeStyle: 'short',
                                })}
                                {' · '}
                                {t('zylaraAi.credits.balanceAfter', {
                                  amount: formatCredits(
                                    entry.balanceAfterMicroCredits,
                                    locale,
                                  ),
                                })}
                              </p>
                            </div>
                            <span
                              className={
                                entry.amountMicroCredits >= 0
                                  ? 'shrink-0 text-[12px] font-semibold text-success'
                                  : 'shrink-0 text-[12px] font-semibold text-foreground'
                              }
                            >
                              {formatCredits(entry.amountMicroCredits, locale, { signed: true })}
                            </span>
                          </li>
                        ))}
                      </ul>
                      {ledgerCursor ? (
                        <Button
                          size="sm"
                          variant="ghost"
                          className="mt-2"
                          onClick={ledgerLoadMore}
                          loading={ledgerLoading}
                        >
                          {t('zylaraAi.credits.loadMore')}
                        </Button>
                      ) : null}
                    </>
                  )
                ) : null}
              </div>
              )}
            </>
          )}
        </SettingsBlock>
      </SettingsSection>

      {/* ----------------------------- Models -------------------------------- */}
      <SettingsSection
        title={t('zylaraAi.models.title')}
        description={t('zylaraAi.models.description')}
      >
        <SettingsBlock>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-foreground-muted">
              {t('zylaraAi.models.activeCount', {
                active: activeModelCount,
                total: models.length,
              })}
            </p>
            <Button
              size="sm"
              variant="outline"
              leftIcon={<List aria-hidden className="size-3.5" />}
              onClick={() => setModelsOpen(true)}
            >
              {t('zylaraAi.models.manage')}
            </Button>
          </div>

          {models.length === 0 ? (
            <div className="mt-3 rounded-xl bg-surface px-3 py-3">
              <p className="text-[13px] font-medium text-foreground">
                {t('zylaraAi.models.empty')}
              </p>
              <p className="mt-1 text-xs leading-relaxed text-foreground-muted">
                {t('zylaraAi.models.emptyHint')}
              </p>
            </div>
          ) : null}
        </SettingsBlock>
      </SettingsSection>

      <ZylaraModelsDialog
        open={modelsOpen}
        onOpenChange={setModelsOpen}
        models={models}
        disabledModels={disabledModels}
        refreshing={refreshingModels}
        onToggle={toggleModelActive}
        onEnableAll={enableAllModels}
        onRefresh={() => void handleRefreshModels()}
      />

      {/* ------------------------------ Quota -------------------------------- */}
      <SettingsSection
        title={t('zylaraAi.quota.title')}
        description={t('zylaraAi.quota.description')}
      >
        <SettingsBlock>
          {!signedIn ? (
            <p className="text-xs leading-relaxed text-foreground-muted">
              {t('zylaraAi.quota.signInRequired')}
            </p>
          ) : (
            <>
              {activeTeamMember ? (
                <p className="text-xs leading-relaxed text-foreground-muted">
                  {t('zylaraAi.quota.memberManaged')}
                </p>
              ) : null}
              {activeTeamMember ? null : (
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <Label htmlFor="zylara-quota-monthly">{t('zylaraAi.quota.monthlyLabel')}</Label>
                  <Input
                    id="zylara-quota-monthly"
                    inputMode="decimal"
                    value={monthlyInput}
                    onChange={(event) => setMonthlyInput(event.target.value)}
                    placeholder={t('zylaraAi.quota.monthlyPlaceholder')}
                    className="mt-1.5"
                  />
                  <p className="mt-1 text-[11px] leading-relaxed text-foreground-subtle">
                    {t('zylaraAi.quota.monthlyHint')}
                  </p>
                </div>
                <div>
                  <Label htmlFor="zylara-quota-threshold">{t('zylaraAi.quota.thresholdLabel')}</Label>
                  <Input
                    id="zylara-quota-threshold"
                    inputMode="decimal"
                    value={thresholdInput}
                    onChange={(event) => setThresholdInput(event.target.value)}
                    placeholder={t('zylaraAi.quota.thresholdPlaceholder', {
                      amount: formatCredits(
                        DEFAULT_LOW_BALANCE_THRESHOLD_MICRO_CREDITS,
                        locale,
                      ),
                    })}
                    className="mt-1.5"
                  />
                  <p className="mt-1 text-[11px] leading-relaxed text-foreground-subtle">
                    {t('zylaraAi.quota.thresholdHint')}
                  </p>
                </div>
              </div>
              )}
              {quotaError ? (
                <p role="alert" className="mt-2 text-xs font-medium text-danger">
                  {quotaError}
                </p>
              ) : null}
              <div className="mt-4 rounded-xl bg-surface px-3 py-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-foreground-muted">
                  <span>
                    {t('zylaraAi.quota.spent')}: {formatCredits(quotaSpent, locale)}
                    {quotaLimit != null
                      ? ` / ${formatCredits(quotaLimit, locale)}`
                      : ` · ${t('zylaraAi.quota.unlimited')}`}
                  </span>
                  <span>
                    {t('zylaraAi.quota.remaining')}:{' '}
                    {quotaRemaining == null
                      ? t('zylaraAi.quota.unlimited')
                      : formatCredits(Math.max(0, quotaRemaining), locale)}
                  </span>
                </div>
                {quotaLimit != null ? (
                  <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface-hover">
                    <div
                      className="h-full rounded-full bg-accent"
                      style={{ width: `${quotaPercent}%` }}
                    />
                  </div>
                ) : null}
                {overview?.quota.periodEnd ? (
                  <p className="mt-2 text-[11px] text-foreground-subtle">
                    {t('zylaraAi.quota.resets', {
                      date: formatDate(new Date(overview.quota.periodEnd).getTime(), {
                        dateStyle: 'medium',
                      }),
                    })}
                  </p>
                ) : null}
              </div>
              {activeTeamMember ? null : (
              <div className="mt-3">
                <Button
                  size="sm"
                  variant="primary"
                  onClick={() => void handleSaveQuota()}
                  loading={busyAction === 'quota'}
                >
                  {busyAction === 'quota' ? t('zylaraAi.quota.saving') : t('zylaraAi.quota.save')}
                </Button>
              </div>
              )}
            </>
          )}
        </SettingsBlock>
      </SettingsSection>

      {/* ------------------------------- Usage ------------------------------- */}
      <SettingsSection
        title={t('zylaraAi.usage.title')}
        description={t('zylaraAi.usage.description')}
      >
        <SettingsBlock>
          {!signedIn ? (
            <p className="text-xs leading-relaxed text-foreground-muted">
              {t('zylaraAi.usage.signInRequired')}
            </p>
          ) : (
            <>
              <div
                className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
                role="group"
                aria-label={t('zylaraAi.usage.filtersLabel')}
              >
                <div>
                  <Label htmlFor="zylara-usage-period">{t('zylaraAi.usage.period')}</Label>
                  <Select
                    value={period}
                    onValueChange={(value) => setPeriod(value as UsagePeriodPreset)}
                  >
                    <SelectTrigger id="zylara-usage-period" className="mt-1.5">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="7d">{t('zylaraAi.usage.period7d')}</SelectItem>
                      <SelectItem value="30d">{t('zylaraAi.usage.period30d')}</SelectItem>
                      <SelectItem value="90d">{t('zylaraAi.usage.period90d')}</SelectItem>
                      <SelectItem value="all">{t('zylaraAi.usage.allPeriods')}</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label htmlFor="zylara-usage-model">{t('zylaraAi.usage.model')}</Label>
                  <Select value={modelFilter} onValueChange={(value) => setModelFilter(value)}>
                    <SelectTrigger id="zylara-usage-model" className="mt-1.5">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="">{t('zylaraAi.usage.allModels')}</SelectItem>
                      {models.map((model) => (
                        <SelectItem key={model.id} value={model.id}>
                          {model.name}
                        </SelectItem>
                      ))}
                      {modelFilter && !models.some((model) => model.id === modelFilter) ? (
                        <SelectItem value={modelFilter}>{modelFilter}</SelectItem>
                      ) : null}
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label htmlFor="zylara-usage-provider">{t('zylaraAi.usage.provider')}</Label>
                  <Select
                    value={providerFilter}
                    onValueChange={(value) => setProviderFilter(value)}
                  >
                    <SelectTrigger id="zylara-usage-provider" className="mt-1.5">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="">{t('zylaraAi.usage.allProviders')}</SelectItem>
                      {UPSTREAM_PROVIDER_OPTIONS.map((providerId) => (
                        <SelectItem key={providerId} value={providerId}>
                          {upstreamProviderLabel(providerId)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label htmlFor="zylara-usage-status">{t('zylaraAi.usage.status')}</Label>
                  <Select value={statusFilter} onValueChange={(value) => setStatusFilter(value)}>
                    <SelectTrigger id="zylara-usage-status" className="mt-1.5">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="">{t('zylaraAi.usage.allStatuses')}</SelectItem>
                      <SelectItem value="completed">{t('zylaraAi.usage.statusCompleted')}</SelectItem>
                      <SelectItem value="error">{t('zylaraAi.usage.statusError')}</SelectItem>
                      <SelectItem value="cancelled">
                        {t('zylaraAi.usage.statusCancelled')}
                      </SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-xl bg-surface px-3 py-2.5">
                  <p className="text-[11px] text-foreground-subtle">{t('zylaraAi.usage.spent')}</p>
                  <p className="mt-1 text-[15px] font-semibold text-foreground">
                    {formatCredits(summaryTotals?.costMicroCredits ?? 0, locale)}
                  </p>
                </div>
                <div className="rounded-xl bg-surface px-3 py-2.5">
                  <p className="text-[11px] text-foreground-subtle">{t('zylaraAi.usage.requests')}</p>
                  <p className="mt-1 text-[15px] font-semibold text-foreground">
                    {summaryTotals?.requests ?? 0}
                  </p>
                </div>
                <div className="rounded-xl bg-surface px-3 py-2.5">
                  <p className="text-[11px] text-foreground-subtle">{t('zylaraAi.usage.tokens')}</p>
                  <p className="mt-1 text-[15px] font-semibold text-foreground">
                    {totalTokens.toLocaleString(locale)}
                  </p>
                </div>
                <div className="rounded-xl bg-surface px-3 py-2.5">
                  <p className="text-[11px] text-foreground-subtle">{t('zylaraAi.usage.failed')}</p>
                  <p className="mt-1 text-[15px] font-semibold text-foreground">
                    {summaryTotals?.failedRequests ?? 0}
                  </p>
                </div>
              </div>

              <div className="mt-4">
                <p className="text-[13px] font-medium text-foreground">{t('zylaraAi.usage.chartTitle')}</p>
                {chartGroups.length === 0 ? (
                  <p className="mt-2 text-xs text-foreground-muted">
                    {t('zylaraAi.usage.chartEmpty')}
                  </p>
                ) : (
                  <div className="mt-2 rounded-xl bg-surface px-3 py-3">
                    <div
                      role="img"
                      aria-label={t('zylaraAi.usage.chartAria')}
                      className="flex h-32 items-end gap-1"
                    >
                      {chartGroups.map((group, index) => {
                        const height = Math.max(
                          2,
                          Math.round((group.costMicroCredits / maxChartCost) * 100),
                        );
                        const showLabel =
                          index === 0 ||
                          index === chartGroups.length - 1 ||
                          index % chartLabelStep === 0;
                        return (
                          <div
                            key={group.key}
                            className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1"
                            title={`${group.key}: ${formatCredits(group.costMicroCredits, locale)}`}
                          >
                            <div
                              className="w-full max-w-8 rounded-t bg-accent/70"
                              style={{ height: `${height}%` }}
                            />
                            <span className="h-3 w-full truncate text-center text-[9px] leading-none text-foreground-subtle">
                              {showLabel ? group.key.slice(5) : ''}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              <div className="mt-4 overflow-x-auto">
                <table className="w-full min-w-[620px] border-collapse text-left text-[12px]">
                  <thead>
                    <tr className="border-b border-border text-[11px] uppercase tracking-wide text-foreground-subtle">
                      <th scope="col" className="py-2 pr-3 font-semibold">{t('zylaraAi.usage.date')}</th>
                      <th scope="col" className="py-2 pr-3 font-semibold">{t('zylaraAi.usage.tableModel')}</th>
                      <th scope="col" className="py-2 pr-3 font-semibold">{t('zylaraAi.usage.tableProvider')}</th>
                      <th scope="col" className="py-2 pr-3 font-semibold">{t('zylaraAi.usage.tableStatus')}</th>
                      <th scope="col" className="py-2 pr-3 text-right font-semibold">{t('zylaraAi.usage.tableTokens')}</th>
                      <th scope="col" className="py-2 text-right font-semibold">{t('zylaraAi.usage.tableCost')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {usage.map((item) => {
                      const tokens =
                        item.inputTokens +
                        item.cacheReadTokens +
                        item.cacheWriteTokens +
                        item.outputTokens;
                      return (
                        <tr key={item.id} className="border-b border-border/60">
                          <td className="whitespace-nowrap py-2 pr-3 text-foreground-muted">
                            {formatDate(new Date(item.createdAt).getTime(), {
                              dateStyle: 'short',
                              timeStyle: 'short',
                            })}
                          </td>
                          <td className="max-w-[180px] truncate py-2 pr-3 font-mono text-[11px] text-foreground" title={item.modelId}>
                            {item.modelId}
                          </td>
                          <td className="whitespace-nowrap py-2 pr-3 text-foreground-muted">
                            {upstreamProviderLabel(item.upstreamProvider)}
                          </td>
                          <td className="whitespace-nowrap py-2 pr-3">
                            <Badge tone={item.status === 'completed' ? 'success' : item.status === 'error' ? 'danger' : 'warning'}>
                              {item.status === 'completed'
                                ? t('zylaraAi.usage.statusCompleted')
                                : item.status === 'error'
                                  ? t('zylaraAi.usage.statusError')
                                  : t('zylaraAi.usage.statusCancelled')}
                            </Badge>
                            {item.usageEstimated ? (
                              <span className="ml-1.5 text-[10px] text-foreground-subtle">
                                {t('zylaraAi.usage.estimated')}
                              </span>
                            ) : null}
                          </td>
                          <td className="whitespace-nowrap py-2 pr-3 text-right tabular-nums text-foreground-muted">
                            {tokens.toLocaleString(locale)}
                          </td>
                          <td className="whitespace-nowrap py-2 text-right tabular-nums font-medium text-foreground">
                            {formatCredits(item.costMicroCredits, locale)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                {usage.length === 0 && !usageLoading ? (
                  <p className="mt-3 text-xs text-foreground-muted">{t('zylaraAi.usage.empty')}</p>
                ) : null}
              </div>
              <div className="mt-3 flex items-center gap-2">
                {usageLoading ? <Spinner size="sm" /> : null}
                {usageCursor ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={loadMoreUsage}
                    disabled={usageLoading}
                  >
                    {t('zylaraAi.usage.loadMore')}
                  </Button>
                ) : null}
              </div>
            </>
          )}
        </SettingsBlock>
      </SettingsSection>
    </div>
  );
}

export default ZylaraAiTab;
