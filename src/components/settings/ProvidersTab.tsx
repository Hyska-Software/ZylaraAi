import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { TFunction } from 'i18next';
import { Trans, useTranslation } from 'react-i18next';
import {
  AlertCircle,
  AlertTriangle,
  Boxes,
  Check,
  CheckCircle2,
  ChevronRight,
  Copy,
  ExternalLink,
  FolderOpen,
  KeyRound,
  LogIn,
  LogOut,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Settings2,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import {
  CURATED_PROVIDER_IDS,
  providerAuth,
  providerSupportsPlan,
  providers as catalogProviders,
} from '@/lib/catalog';
import { isExperimentalFeatureEnabled } from '@/lib/experiments';
import { openExternal } from '@/lib/genui/open-external';
import { formatDate } from '@/lib/i18n/format';
import { copyText } from '@/lib/utils';
import type {
  CustomProviderInput,
  CustomProviderModelInput,
  LoginChallenge,
  ProviderAuthStatus,
  ProviderInfo,
  ProviderKeyStatus,
  Settings,
} from '@/lib/types';
import { useAppStore, useUiStore } from '@/lib/store';
import { ZylaraAiProviderCard } from '@/components/zylara/ZylaraAiProviderCard';
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Spinner,
  Switch,
  IconButton,
} from '@/components/ui';
import { ProviderGlyph } from './ProviderGlyph';
import { CustomProviderDialog } from './CustomProviderDialog';
import { AcpAgentPanel } from './AcpAgentPanel';
import { CollapsibleSettingsSection, SettingRow, SettingsBlock, SettingsSection } from './shared';

type TestState =
  | { status: 'ok'; latencyMs: number | null; models: number }
  | { status: 'error'; message: string };

/** Patch applied to the settings after a resilience field is committed. */
type SettingsPatch = Partial<Settings>;

/** Numeric inputs of the provider-resilience settings. */
interface ResilienceValues {
  headersTimeout: number;
  firstEventTimeout: number;
  idleTimeout: number;
  totalTimeout: number;
  maxRetries: number;
  baseDelay: number;
  maxDelay: number;
  maxElapsed: number;
  afterCap: number;
}

function resilienceFrom(settings: Settings): ResilienceValues {
  return {
    headersTimeout: settings.providerHeadersTimeoutSecs ?? 120,
    firstEventTimeout: settings.providerFirstEventTimeoutSecs ?? 180,
    idleTimeout: settings.providerIdleTimeoutSecs ?? 120,
    totalTimeout: settings.providerTotalTimeoutSecs ?? 1_800,
    maxRetries: settings.providerMaxRetries ?? 3,
    baseDelay: settings.providerRetryBaseDelayMs ?? 800,
    maxDelay: settings.providerRetryMaxDelayMs ?? 20_000,
    maxElapsed: settings.providerRetryMaxElapsedMs ?? 90_000,
    afterCap: settings.providerRetryAfterCapMs ?? 60_000,
  };
}

/** ChatGPT usage dashboard (also the OpenAI provider console URL). */
const CHATGPT_USAGE_URL = 'https://chatgpt.com/settings/usage';

/** localStorage flag for the one-time "using your plan" notice. */
const PLAN_NOTICE_KEY = 'zylara.openaiPlanNoticeShown';

/**
 * Providers listed under "Popular providers", in display order. Sourced from the
 * catalog so the settings list and the model selector share one curated set;
 * anything else stays in "See more providers" (so a new catalog provider needs
 * no UI change).
 */
const POPULAR_PROVIDER_IDS: readonly string[] = CURATED_PROVIDER_IDS;

/** Provider highlighted with the "Recommended" badge (the app default). */
const RECOMMENDED_PROVIDER_ID = 'opencode-go';

/**
 * Display order of the "See more providers" groups (catalog `category`).
 * Providers without a known category land in the trailing group, so
 * user-defined and plugin entries still show up.
 */
const PROVIDER_CATEGORY_ORDER = ['lab', 'aggregator', 'host', 'other'] as const;

type ProviderCategory = (typeof PROVIDER_CATEGORY_ORDER)[number];

function providerCategoryOf(provider: ProviderInfo): ProviderCategory {
  const category = provider.category ?? '';
  return (PROVIDER_CATEGORY_ORDER as readonly string[]).includes(category)
    ? (category as ProviderCategory)
    : 'other';
}

function readPlanNoticeShown(): boolean {
  try {
    return window.localStorage.getItem(PLAN_NOTICE_KEY) === '1';
  } catch {
    // Storage can be unavailable/blocked; show the notice at most once per mount.
    return false;
  }
}

function persistPlanNoticeShown(): void {
  try {
    window.localStorage.setItem(PLAN_NOTICE_KEY, '1');
  } catch {
    // Ignore: the notice simply shows again next session.
  }
}

function formatExpiry(value?: number | null): string {
  if (!value) return '—';
  return formatDate(value, { dateStyle: 'medium', timeStyle: 'short' });
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Usage dashboard for an OAuth provider (catalog console URL, generic fallback). */
function planUsageUrl(provider: ProviderInfo): string {
  return provider.consoleUrl || CHATGPT_USAGE_URL;
}

/**
 * Provider-aware hint for the API-key input. Direct API-key providers do not
 * share a console, so the placeholder must name the right one (Anthropic keys
 * start with `sk-ant-`); unknown providers fall back to a generic label.
 */
function apiKeyPlaceholder(
  provider: ProviderInfo,
  hasKey: boolean,
  t: TFunction<'settings'>,
): string {
  if (hasKey) return t('providers.keyPlaceholder.replace');
  if (provider.id === 'openai') return t('providers.keyPlaceholder.openai');
  if (provider.id === 'anthropic') return t('providers.keyPlaceholder.anthropic');
  if (provider.id === 'gemini') return t('providers.keyPlaceholder.gemini');
  if (provider.id.startsWith('opencode-')) return t('providers.keyPlaceholder.opencode');
  return t('providers.keyPlaceholder.generic', { name: provider.name });
}

/** Element id of the API-key field (keeps the label/input pair linked). */
function keyInputId(providerId: string): string {
  return `provider-key-${providerId}`;
}

/**
 * One-time confirmation shown after the first successful ChatGPT sign-in.
 * Persisted in localStorage so it never blocks the flow again.
 */
function PlanNoticeDialog({ open, onDismiss }: { open: boolean; onDismiss: () => void }) {
  const { t } = useTranslation('settings');
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onDismiss();
      }}
    >
      <DialogContent showClose={false} size="sm" className="p-0">
        <DialogHeader className="gap-1.5">
          <DialogTitle className="flex items-center gap-2.5">
            <span
              aria-hidden
              className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent shadow-sm"
            >
              <Sparkles className="size-4" strokeWidth={1.75} />
            </span>
            {t('providers.planNotice.title')}
          </DialogTitle>
          <DialogDescription>{t('providers.planNotice.body')}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="primary" onClick={onDismiss} autoFocus>
            {t('providers.planNotice.dismiss')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

interface AccountState {
  auth: ProviderAuthStatus | undefined;
  pending: boolean;
}

/** Badge describing the ChatGPT account state of an OAuth provider. */
function AccountBadge({ auth, pending }: AccountState) {
  const { t } = useTranslation('settings');
  if (pending) {
    return (
      <Badge tone="accent" size="md" className="gap-1.5">
        <Spinner size="xs" />
        {t('providers.account.pending')}
      </Badge>
    );
  }
  switch (auth?.state) {
    case 'signed-in':
      return (
        <Badge tone={auth.planUsage ? 'accent' : 'warning'} size="md">
          {auth.planUsage ? t('providers.account.plan') : t('providers.account.connected')}
        </Badge>
      );
    case 'plan-disabled':
      return (
        <Badge tone="warning" size="md">
          {t('providers.account.planDisabled')}
        </Badge>
      );
    case 'reauth-required':
      return (
        <Badge tone="danger" size="md">
          {t('providers.account.reauth')}
        </Badge>
      );
    default:
      return (
        <Badge tone="warning" size="md">
          {t('providers.account.none')}
        </Badge>
      );
  }
}

/** Connection state shown at the right side of a provider row. */
interface ProviderRowState {
  /** True when the provider already has a credential (key or account). */
  configured: boolean;
  /** Optional status chip (configured/attention states only). */
  status: ReactNode;
}

/**
 * One line of the providers list: brand glyph, name (+ recommended chip),
 * description and the Connect/Manage button that opens the config modal.
 */
function ProviderRow({
  provider,
  description,
  state,
  recommended,
  originLabel,
  extra,
  onOpen,
}: {
  provider: ProviderInfo;
  description: string;
  state: ProviderRowState;
  recommended: boolean;
  /** Origin badge for user-defined and plugin-contributed providers. */
  originLabel?: string | null;
  /** Extra row actions (edit/remove for user-defined providers). */
  extra?: ReactNode;
  onOpen: () => void;
}) {
  const { t } = useTranslation('settings');
  const actionLabel = state.configured
    ? t('providers.connect.manageTitle', { name: provider.name })
    : t('providers.connect.title', { name: provider.name });

  return (
    <li className="flex items-start gap-3 py-3">
      <span
        aria-hidden
        className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-xl bg-surface-hover/80 text-foreground"
      >
        <ProviderGlyph
          providerId={provider.id}
          name={provider.name}
          icon={provider.icon}
          iconSvg={provider.iconSvg}
          size={18}
        />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <p className="truncate text-[13px] font-semibold leading-snug tracking-tight text-foreground">
            {provider.name}
          </p>
          {recommended ? (
            <Badge size="sm" tone="accent">
              {t('providers.list.recommended')}
            </Badge>
          ) : null}
          {originLabel ? <Badge size="sm">{originLabel}</Badge> : null}
        </div>
        <p className="mt-0.5 text-xs leading-relaxed text-foreground-muted">{description}</p>
      </div>
      <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 self-center">
        {state.status}
        {extra}
        <Button
          size="sm"
          variant="secondary"
          onClick={onOpen}
          aria-label={actionLabel}
          leftIcon={
            state.configured ? (
              <Settings2 aria-hidden className="size-3.5" />
            ) : (
              <Plus aria-hidden className="size-3.5" />
            )
          }
        >
          {state.configured ? t('providers.list.manage') : t('providers.list.connect')}
        </Button>
      </div>
    </li>
  );
}

/** Config modal shell: provider title with its glyph and a scrollable body. */
function ProviderConfigDialog({
  title,
  provider,
  onClose,
  children,
}: {
  title: string;
  provider: ProviderInfo | null;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <Dialog
      open={provider != null}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <DialogContent size="md" className="p-0" aria-describedby={undefined}>
        <DialogHeader className="gap-1.5 pr-12">
          <DialogTitle className="flex items-center gap-2.5">
            {provider ? (
              <span
                aria-hidden
                className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-surface-hover text-foreground shadow-sm"
              >
                <ProviderGlyph
                  providerId={provider.id}
                  name={provider.name}
                  icon={provider.icon}
                  iconSvg={provider.iconSvg}
                  size={18}
                />
              </span>
            ) : null}
            {title}
          </DialogTitle>
        </DialogHeader>
        <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-5 pt-1">{children}</div>
      </DialogContent>
    </Dialog>
  );
}

/** "See more providers" modal: grouped, searchable list or the coming-soon state. */
function MoreProvidersDialog({
  open,
  onOpenChange,
  empty,
  query,
  onQueryChange,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** No other provider is bundled at all (shows the coming-soon copy). */
  empty: boolean;
  query: string;
  onQueryChange: (value: string) => void;
  children: ReactNode;
}) {
  const { t } = useTranslation('settings');
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="md" className="p-0">
        <DialogHeader className="gap-1.5 pr-12">
          <DialogTitle>{t('providers.more.title')}</DialogTitle>
          <DialogDescription>{t('providers.more.description')}</DialogDescription>
        </DialogHeader>
        <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-5 pt-1">
          {empty ? (
            <div className="ui-info-card flex flex-col items-center gap-2.5 rounded-2xl bg-surface/80 px-6 py-8 text-center">
              <span
                aria-hidden
                className="flex size-10 items-center justify-center rounded-xl bg-surface-hover text-foreground-muted"
              >
                <Boxes className="size-5" strokeWidth={1.75} />
              </span>
              <p className="text-[13px] font-semibold tracking-tight text-foreground">
                {t('providers.more.empty')}
              </p>
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              <div className="relative">
                <Search
                  aria-hidden
                  className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-foreground-subtle"
                  strokeWidth={1.75}
                />
                <Input
                  type="search"
                  className="pl-9"
                  value={query}
                  onChange={(event) => onQueryChange(event.target.value)}
                  placeholder={t('providers.more.searchPlaceholder')}
                  aria-label={t('providers.more.searchPlaceholder')}
                />
              </div>
              {children}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function ProvidersTab() {
  const { t } = useTranslation('settings');
  const { t: common } = useTranslation('common');
  const storeProviders = useAppStore((state) => state.providers);
  const acpEnabled = useAppStore((state) =>
    isExperimentalFeatureEnabled(state.settings, 'acpAgents'),
  );
  const keys = useAppStore((state) => state.keys);
  const auth = useAppStore((state) => state.auth);
  const secretsError = useAppStore((state) => state.secretsError);
  const storeError = useAppStore((state) => state.error);
  const setStoreError = useAppStore((state) => state.setError);
  const loginChallenge = useAppStore((state) => state.loginChallenge);
  const setProviderKey = useAppStore((state) => state.setProviderKey);
  const validateProvider = useAppStore((state) => state.validateProvider);
  const startChatGptLogin = useAppStore((state) => state.startChatGptLogin);
  const awaitChatGptLogin = useAppStore((state) => state.awaitChatGptLogin);
  const cancelChatGptLogin = useAppStore((state) => state.cancelChatGptLogin);
  const signOutProvider = useAppStore((state) => state.signOutProvider);
  const settings = useAppStore((state) => state.settings);
  const saveSettings = useAppStore((state) => state.saveSettings);
  const refreshCatalog = useAppStore((state) => state.refreshCatalog);
  const catalogRefreshedAt = useAppStore((state) => state.catalogRefreshedAt);
  const [resilience, setResilience] = useState<ResilienceValues>(() =>
    resilienceFrom(settings),
  );
  /** A catalog refresh (all providers) is running. */
  const [refreshing, setRefreshing] = useState(false);
  /** User-defined provider dialog (create when `editingCustom` is null). */
  const [providerDialogOpen, setProviderDialogOpen] = useState(false);
  const [editingCustom, setEditingCustom] = useState<ProviderInfo | null>(null);
  /** Provider awaiting the remove confirmation. */
  const [pendingDelete, setPendingDelete] = useState<ProviderInfo | null>(null);

  useEffect(
    () => setResilience(resilienceFrom(settings)),
    [settings],
  );

  const updateResilience = (
    key: keyof ResilienceValues,
    value: number,
    min: number,
    max: number,
    patch: (clamped: number) => SettingsPatch,
  ) => {
    const clamped = Math.max(min, Math.min(max, Math.round(value) || min));
    setResilience((current) => ({ ...current, [key]: clamped }));
    void saveSettings(patch(clamped));
  };

  /**
   * Re-fetches the live model list of every configured provider. The store
   * keeps the merged view (account models + bundled metadata) and records the
   * failure in `error`, so the toast repeats what the backend reported.
   */
  const runCatalogRefresh = async () => {
    if (refreshing) return;
    setRefreshing(true);
    setStoreError(null);
    try {
      await refreshCatalog();
      const failure = useAppStore.getState().error;
      if (failure) {
        toast.error(t('providers.catalog.failed'), { description: failure });
        return;
      }
      toast.success(t('providers.catalog.updated'));
    } finally {
      setRefreshing(false);
    }
  };

  const providerList: ProviderInfo[] = (storeProviders.length ? storeProviders : catalogProviders()).filter(
    (provider) => provider.transport !== 'acp',
  );

  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [savingId, setSavingId] = useState<string | null>(null);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [tests, setTests] = useState<Record<string, TestState>>({});
  const [keyFormOpen, setKeyFormOpen] = useState<Record<string, boolean>>({});
  const [pendingProviderId, setPendingProviderId] = useState<string | null>(null);
  const [startingId, setStartingId] = useState<string | null>(null);
  const [signingOutId, setSigningOutId] = useState<string | null>(null);
  const [canceling, setCanceling] = useState(false);
  const [loginErrors, setLoginErrors] = useState<Record<string, string>>({});
  const [noticeOpen, setNoticeOpen] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [openProviderId, setOpenProviderId] = useState<string | null>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  /** Free-text filter of the "See more providers" dialog. */
  const [moreQuery, setMoreQuery] = useState('');
  const finishingAttemptRef = useRef<string | null>(null);
  const copiedLinkTimerRef = useRef<number | null>(null);
  /** Attempts cancelled by the user: their rejection is not an error to show. */
  const canceledAttemptsRef = useRef<Set<string>>(new Set());

  const planNoticeShown = useRef(readPlanNoticeShown());

  const authStatusOf = (providerId: string): ProviderAuthStatus | undefined =>
    auth.find((entry) => entry.providerId === providerId);

  const keySourceLabel = (source: ProviderKeyStatus['source']): string => {
    switch (source) {
      case 'settings':
        return t('providers.keySource.settings');
      case 'env':
        return t('providers.keySource.env');
      case 'opencode-cli':
        return t('providers.keySource.opencode-cli');
      case 'chatgpt':
        return t('providers.keySource.chatgpt');
      default:
        return t('providers.keySource.none');
    }
  };

  /**
   * Localized copy of a catalog provider. The catalog `description` is the
   * fallback for providers without shipped copy (user-defined, plugin and any
   * future catalog entry), so a new provider needs no UI change to render.
   */
  const descriptionOf = (provider: ProviderInfo): string =>
    t(`providers.description.${provider.id}`, { defaultValue: provider.description });

  /** Curated catalog notes: unknown providers keep the catalog data as-is. */
  const notesOf = (provider: ProviderInfo): string[] => {
    switch (provider.id) {
      case 'opencode-go':
        return [t('providers.notes.opencode-go.0'), t('providers.notes.opencode-go.1')];
      case 'opencode-zen':
        return [t('providers.notes.opencode-zen.0'), t('providers.notes.opencode-zen.1')];
      case 'openai':
        return [
          t('providers.notes.openai.0'),
          t('providers.notes.openai.1'),
          t('providers.notes.openai.2'),
        ];
      case 'anthropic':
        return [
          t('providers.notes.anthropic.0'),
          t('providers.notes.anthropic.1'),
          t('providers.notes.anthropic.2'),
          t('providers.notes.anthropic.3'),
        ];
      case 'gemini':
        return [
          t('providers.notes.gemini.0'),
          t('providers.notes.gemini.1'),
          t('providers.notes.gemini.2'),
          t('providers.notes.gemini.3'),
        ];
      case 'openrouter':
        return [t('providers.notes.openrouter.0')];
      case 'zai':
        return [t('providers.notes.zai.0')];
      default:
        return provider.notes;
    }
  };

  /** Curated list, in display order; anything else lives in "See more providers". */
  const popularProviders: ProviderInfo[] = POPULAR_PROVIDER_IDS.map((id) =>
    providerList.find((provider) => provider.id === id),
  ).filter((provider): provider is ProviderInfo => Boolean(provider));
  /** User-defined and plugin-contributed providers, managed in their own block. */
  const managedProviders = providerList.filter(
    (provider) => provider.origin === 'custom' || provider.origin === 'plugin',
  );
  const managedIds = new Set(managedProviders.map((provider) => provider.id));
  const otherProviders = providerList.filter(
    (provider) => !POPULAR_PROVIDER_IDS.includes(provider.id) && !managedIds.has(provider.id),
  );
  const normalizedMoreQuery = moreQuery.trim().toLocaleLowerCase();
  const filteredOtherProviders = normalizedMoreQuery
    ? otherProviders.filter((provider) =>
        [provider.name, provider.shortName, provider.id, descriptionOf(provider)].some((value) =>
          value.toLocaleLowerCase().includes(normalizedMoreQuery),
        ),
      )
    : otherProviders;
  /** Non-empty groups of the dialog, in {@link PROVIDER_CATEGORY_ORDER}. */
  const otherGroups = PROVIDER_CATEGORY_ORDER.map((category) => ({
    category,
    providers: filteredOtherProviders.filter(
      (provider) => providerCategoryOf(provider) === category,
    ),
  })).filter((group) => group.providers.length > 0);
  const openProvider = openProviderId
    ? providerList.find((provider) => provider.id === openProviderId) ?? null
    : null;

  // Reopening Settings while a login is in flight must keep showing the pending
  // state (the store keeps the challenge so the URL can be reopened).
  useEffect(() => {
    if (!loginChallenge || pendingProviderId) return;
    const oauthProvider = providerList.find((provider) => providerSupportsPlan(provider));
    if (oauthProvider) setPendingProviderId(oauthProvider.id);
  }, [loginChallenge, pendingProviderId, providerList]);

  // A new attempt (or a finished one) resets the transient "copy" feedback.
  useEffect(() => {
    setCopiedLink(false);
    if (copiedLinkTimerRef.current != null) {
      window.clearTimeout(copiedLinkTimerRef.current);
      copiedLinkTimerRef.current = null;
    }
  }, [loginChallenge?.attemptId]);

  useEffect(
    () => () => {
      if (copiedLinkTimerRef.current != null) {
        window.clearTimeout(copiedLinkTimerRef.current);
      }
    },
    [],
  );

  /** Copies the authorization URL when the desktop opener cannot open a browser. */
  const copyLoginLink = async (url: string) => {
    const copied = await copyText(url);
    if (!copied) {
      toast.error(t('providers.toasts.copyFailed'), {
        description: t('providers.toasts.copyFailedBody'),
      });
      return;
    }
    setCopiedLink(true);
    toast.success(t('providers.toasts.copiedTitle'));
    if (copiedLinkTimerRef.current != null) {
      window.clearTimeout(copiedLinkTimerRef.current);
    }
    copiedLinkTimerRef.current = window.setTimeout(() => {
      copiedLinkTimerRef.current = null;
      setCopiedLink(false);
    }, 2_500);
  };

  /** Removes a user-defined provider after the confirmation dialog. */
  const removeCustomProvider = async () => {
    if (!pendingDelete) return;
    const target = pendingDelete;
    setPendingDelete(null);
    try {
      await api.deleteCustomProvider(target.id);
      await useAppStore.getState().reloadCatalog();
      toast.success(t('providers.custom.removed', { name: target.name }));
    } catch (error) {
      toast.error(errorMessage(error));
    }
  };

  const setLoginError = (providerId: string, message: string | null) => {
    setLoginErrors((current) => {
      const next = { ...current };
      if (message) next[providerId] = message;
      else delete next[providerId];
      return next;
    });
  };

  const showPlanNoticeOnce = () => {
    if (planNoticeShown.current) return;
    planNoticeShown.current = true;
    setNoticeOpen(true);
  };

  /** Waits for the loopback callback, then refreshes auth/models inside the store. */
  const finishLogin = async (attemptId: string, providerId: string) => {
    if (finishingAttemptRef.current === attemptId) return;
    finishingAttemptRef.current = attemptId;
    try {
      const status = await awaitChatGptLogin(attemptId);
      setPendingProviderId(null);
      if (status.state === 'signed-in') {
        showPlanNoticeOnce();
        toast.success(t('providers.toasts.successTitle'), {
          description: status.planUsage
            ? t('providers.toasts.successPlan')
            : t('providers.toasts.successNoPlan'),
        });
      } else if (status.state === 'plan-disabled') {
        setLoginError(providerId, t('providers.toasts.planDisabled'));
      }
    } catch (error) {
      setPendingProviderId(null);
      if (!canceledAttemptsRef.current.has(attemptId)) {
        setLoginError(providerId, errorMessage(error));
      }
      canceledAttemptsRef.current.delete(attemptId);
    } finally {
      finishingAttemptRef.current = null;
    }
  };

  const beginLogin = async (provider: ProviderInfo, forceConsent = false) => {
    if (pendingProviderId || startingId) return;
    setLoginError(provider.id, null);
    setStartingId(provider.id);
    try {
      const challenge: LoginChallenge = await startChatGptLogin(provider.id, forceConsent);
      setPendingProviderId(provider.id);
      // Two-phase flow: the backend already opened the browser; wait for the
      // loopback callback (the URL stays visible for "Open again").
      void finishLogin(challenge.attemptId, provider.id);
    } catch (error) {
      setLoginError(provider.id, errorMessage(error));
    } finally {
      setStartingId(null);
    }
  };

  const cancelLogin = async () => {
    const attemptId = useAppStore.getState().loginChallenge?.attemptId;
    setCanceling(true);
    try {
      if (attemptId) {
        canceledAttemptsRef.current.add(attemptId);
        await cancelChatGptLogin(attemptId);
      }
      setPendingProviderId(null);
    } finally {
      setCanceling(false);
    }
  };

  const signOut = async (providerId: string) => {
    setLoginError(providerId, null);
    setSigningOutId(providerId);
    try {
      await signOutProvider(providerId);
      toast.success(t('providers.toasts.signOutTitle'), {
        description: t('providers.toasts.signOutBody'),
      });
    } catch (error) {
      setLoginError(providerId, errorMessage(error));
    } finally {
      setSigningOutId(null);
    }
  };

  const saveKey = async (providerId: string) => {
    const value = (drafts[providerId] ?? '').trim();
    if (!value) return;
    setSavingId(providerId);
    try {
      await setProviderKey(providerId, value);
      const key = useAppStore.getState().keys.find((entry) => entry.providerId === providerId);
      if (key?.hasKey) {
        setDrafts((current) => ({ ...current, [providerId]: '' }));
        toast.success(t('providers.toasts.keySaved'), {
          description: keySourceLabel(key.source),
        });
      } else {
        toast.error(t('providers.toasts.keySaveFailed'));
      }
    } finally {
      setSavingId(null);
    }
  };

  const removeKey = async (providerId: string) => {
    setSavingId(providerId);
    try {
      await setProviderKey(providerId, null);
      const key = useAppStore.getState().keys.find((entry) => entry.providerId === providerId);
      if (!key?.hasKey) {
        toast.success(t('providers.toasts.keyRemoved'));
      } else {
        toast.info(t('providers.toasts.keyStillDetected'), {
          description: t('providers.toasts.keyStillDetectedBody', {
            source: keySourceLabel(key.source),
          }),
        });
      }
    } finally {
      setSavingId(null);
    }
  };

  const testConnection = async (providerId: string) => {
    setTestingId(providerId);
    setTests((current) => {
      const next = { ...current };
      delete next[providerId];
      return next;
    });
    try {
      // User-defined providers use the dedicated command: same probe, but it
      // refuses ids outside the `custom__` namespace.
      const custom = providerList.find((entry) => entry.id === providerId)?.origin === 'custom';
      const result = custom
        ? await api.testCustomProvider(providerId)
        : await validateProvider(providerId);
      setTests((current) => ({
        ...current,
        [providerId]: result.ok
          ? { status: 'ok', latencyMs: result.latencyMs ?? null, models: result.models }
          : { status: 'error', message: result.message ?? t('providers.testFailed') },
      }));
    } catch (error) {
      setTests((current) => ({
        ...current,
        [providerId]: { status: 'error', message: errorMessage(error) },
      }));
    } finally {
      setTestingId(null);
    }
  };

  const testBadge = (providerId: string) => {
    const test = tests[providerId];
    if (!test) return null;
    if (test.status === 'ok') {
      return (
        <span className="inline-flex items-center gap-1.5 text-[11px] text-success">
          <CheckCircle2 aria-hidden className="size-3.5" />
          {test.latencyMs != null
            ? t('providers.testOkLatency', {
                latency: Math.round(test.latencyMs),
                count: test.models,
              })
            : t('providers.testOkNoLatency', { count: test.models })}
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1.5 text-[11px] text-danger">
        <AlertCircle aria-hidden className="size-3.5" />
        {test.message}
      </span>
    );
  };

  const openUsage = (provider: ProviderInfo) => {
    void openExternal(planUsageUrl(provider));
  };

  const openDataDir = async () => {
    try {
      await api.openDataDir();
    } catch (error) {
      toast.error(t('toasts.openFolderFailed'), { description: errorMessage(error) });
    }
  };

  /** Row status: configured providers show their source/account state. */
  const rowStateOf = (provider: ProviderInfo): ProviderRowState => {
    const key = keys.find((entry) => entry.providerId === provider.id);
    if (providerAuth(provider) === 'oauth') {
      const status = authStatusOf(provider.id);
      const pending = pendingProviderId === provider.id;
      const state = status?.state ?? 'signed-out';
      if (pending) {
        return { configured: true, status: <AccountBadge auth={status} pending /> };
      }
      if (state === 'signed-in' || state === 'plan-disabled' || state === 'reauth-required') {
        return { configured: true, status: <AccountBadge auth={status} pending={false} /> };
      }
      // Signed out: an API key saved as the alternative still counts.
      return {
        configured: Boolean(key?.hasKey),
        status: key?.hasKey ? (
          <Badge tone="success" size="md">
            {keySourceLabel(key.source)}
          </Badge>
        ) : null,
      };
    }
    const hasKey = Boolean(key?.hasKey);
    return {
      configured: hasKey,
      status: hasKey ? (
        <Badge tone="success" size="md">
          {keySourceLabel(key?.source ?? 'none')}
        </Badge>
      ) : null,
    };
  };

  /** Key badge row (source + masked key + env var) used by every card. */
  const renderKeySummary = (provider: ProviderInfo, key: ProviderKeyStatus | undefined) => {
    const hasKey = Boolean(key?.hasKey);
    return (
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={hasKey ? 'success' : 'warning'} size="md">
          {hasKey ? keySourceLabel(key?.source ?? 'none') : t('providers.keyMissing')}
        </Badge>
        {key?.masked ? (
          <code className="rounded-lg bg-surface-hover px-1.5 py-0.5 font-mono text-[11px] text-foreground-muted">
            {key.masked}
          </code>
        ) : null}
        <span className="text-[11px] text-foreground-subtle">
          env:{' '}
          <code className="rounded-md bg-surface-hover px-1 py-0.5 font-mono text-foreground-muted">
            {provider.authEnv}
          </code>
        </span>
      </div>
    );
  };

  /** API-key form shared by every provider card (Go/Zen behavior unchanged). */
  const renderKeyForm = (
    provider: ProviderInfo,
    key: ProviderKeyStatus | undefined,
    submitLabel: string,
  ) => {
    const draft = drafts[provider.id] ?? '';
    const isSaving = savingId === provider.id;
    const label = t('providers.apiKeyAria', { name: provider.name });
    return (
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={keyInputId(provider.id)}>{label}</Label>
        <div className="flex flex-wrap items-center gap-2">
          <Input
            id={keyInputId(provider.id)}
            type="password"
            value={draft}
            onChange={(event) =>
              setDrafts((current) => ({ ...current, [provider.id]: event.target.value }))
            }
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                void saveKey(provider.id);
              }
            }}
            placeholder={apiKeyPlaceholder(provider, Boolean(key?.hasKey), t)}
            aria-label={label}
            autoComplete="off"
            spellCheck={false}
            className="min-w-[200px] flex-1"
          />
          <Button
            variant="primary"
            onClick={() => void saveKey(provider.id)}
            loading={isSaving}
            disabled={!draft.trim() || isSaving}
          >
            {submitLabel}
          </Button>
          {key?.hasKey ? (
            <Button variant="ghost" onClick={() => void removeKey(provider.id)} disabled={isSaving}>
              {common('actions.remove')}
            </Button>
          ) : null}
        </div>
      </div>
    );
  };

  const renderTestRow = (providerId: string) => {
    const badge = testBadge(providerId);
    if (badge) return badge;
    return (
      <Button
        size="sm"
        variant="secondary"
        onClick={() => void testConnection(providerId)}
        loading={testingId === providerId}
        leftIcon={<KeyRound className="size-3.5" />}
      >
        {t('providers.test')}
      </Button>
    );
  };

  const renderNotes = (provider: ProviderInfo) => {
    const notes = notesOf(provider);
    if (!notes.length) return null;
    return (
      <div className="rounded-2xl bg-surface/60 px-3.5 py-3 ring-1 ring-inset ring-border/60">
        <ul className="flex list-disc flex-col gap-1 pl-4 text-[11px] leading-relaxed text-foreground-muted">
          {notes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      </div>
    );
  };

  /** Direct API-key provider body (OpenCode Go/Zen, Anthropic, Gemini). */
  const renderApiKeyBody = (provider: ProviderInfo) => {
    const key = keys.find((entry) => entry.providerId === provider.id);
    return (
      <div className="flex flex-col gap-4">
        <div>
          <p className="text-[13px] leading-relaxed text-foreground-muted">
            {t('providers.connect.keyIntro', { name: provider.name })}
          </p>
          <div className="mt-3">
            {renderKeyForm(provider, key, t('providers.connect.continue'))}
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="ghost"
              onClick={() => void openExternal(provider.consoleUrl)}
              rightIcon={<ExternalLink className="size-3.5" />}
            >
              {t('providers.console')}
            </Button>
          </div>
        </div>

        {key?.hasKey ? (
          <div className="rounded-2xl bg-surface/60 px-3.5 py-3 ring-1 ring-inset ring-border/60">
            <div className="flex flex-wrap items-center justify-between gap-2">
              {renderKeySummary(provider, key)}
            </div>
          </div>
        ) : null}

        <div className="flex flex-wrap items-center gap-3">{renderTestRow(provider.id)}</div>

        {renderNotes(provider)}
      </div>
    );
  };

  /** OAuth (ChatGPT) provider body: account state + API-key alternative. */
  const renderChatGptBody = (provider: ProviderInfo) => {
    const key = keys.find((entry) => entry.providerId === provider.id);
    const authStatus = authStatusOf(provider.id);
    const pending = pendingProviderId === provider.id;
    const challenge = pending ? loginChallenge : null;
    const starting = startingId === provider.id;
    const signingOut = signingOutId === provider.id;
    const state = authStatus?.state ?? 'signed-out';
    const signedIn = state === 'signed-in';
    const error = loginErrors[provider.id];
    const showKeyForm = keyFormOpen[provider.id] ?? Boolean(key?.hasKey && !signedIn);
    const notes = notesOf(provider);

    return (
      <div className="flex flex-col gap-4">
        <div className="rounded-2xl bg-surface/60 px-3.5 py-2 ring-1 ring-inset ring-border/60">
          <SettingRow
            vertical
            label={t('providers.chatgptContext.label')}
            description={t('providers.chatgptContext.description')}
          >
            <Select
              value={String(settings.openaiPlanContextWindow ?? 'default')}
              onValueChange={(value) => {
                void saveSettings({
                  openaiPlanContextWindow:
                    value === '248000' ? 248_000 : value === '512000' ? 512_000 : null,
                });
              }}
            >
              <SelectTrigger aria-label={t('providers.chatgptContext.label')}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="default">{t('providers.chatgptContext.default')}</SelectItem>
                <SelectItem value="248000">{t('providers.chatgptContext.248k')}</SelectItem>
                <SelectItem value="512000">{t('providers.chatgptContext.512k')}</SelectItem>
              </SelectContent>
            </Select>
          </SettingRow>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <AccountBadge auth={authStatus} pending={pending} />
          {authStatus?.accountLabel ? (
            <span className="truncate text-xs font-medium text-foreground">
              {authStatus.accountLabel}
            </span>
          ) : null}
          <Button
            size="sm"
            variant="ghost"
            className="ml-auto"
            onClick={() => openUsage(provider)}
            rightIcon={<ExternalLink className="size-3.5" />}
          >
            {signedIn ? t('providers.manageUsage') : t('providers.console')}
          </Button>
        </div>

        {pending ? (
          <div className="rounded-2xl bg-surface/60 px-3.5 py-3 ring-1 ring-inset ring-border/60">
            <p className="flex items-center gap-2 text-[13px] font-semibold tracking-tight text-foreground">
              <Spinner size="sm" label={t('providers.login.pendingSpinner')} />
              {t('providers.login.pendingTitle')}
            </p>
            <p className="mt-1 text-[11.5px] leading-relaxed text-foreground-muted">
              {t('providers.login.pendingBody')}
            </p>
            <div className="mt-2.5 flex flex-wrap items-center gap-2">
              <Button
                size="sm"
                variant={challenge?.browserOpened === false ? 'primary' : 'secondary'}
                onClick={() => challenge && void copyLoginLink(challenge.authUrl)}
                disabled={!challenge}
                leftIcon={
                  copiedLink ? (
                    <Check className="size-3.5" />
                  ) : (
                    <Copy className="size-3.5" />
                  )
                }
              >
                {copiedLink ? t('providers.login.copiedLink') : t('providers.login.copyLink')}
              </Button>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => challenge && void openExternal(challenge.authUrl)}
                disabled={!challenge}
                rightIcon={<ExternalLink className="size-3.5" />}
              >
                {t('providers.login.openAgain')}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => void cancelLogin()}
                loading={canceling}
              >
                {common('actions.cancel')}
              </Button>
            </div>
            {challenge?.browserOpened === false ? (
              <div className="mt-2.5 flex gap-2.5 rounded-2xl bg-warning-soft/55 px-3.5 py-2.5 text-[11.5px] leading-relaxed text-warning ring-1 ring-inset ring-warning/20">
                <AlertTriangle aria-hidden className="mt-0.5 size-4 shrink-0" strokeWidth={1.75} />
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{t('providers.login.browserNotOpenedTitle')}</p>
                  <p className="mt-0.5 text-foreground-muted">
                    {t('providers.login.browserNotOpenedBody')}
                  </p>
                  {challenge.browserError ? (
                    <details className="mt-1.5 text-[11px] text-foreground-subtle">
                      <summary className="cursor-pointer select-none">
                        {t('providers.login.errorDetails')}
                      </summary>
                      <code className="mt-1 block break-all font-mono">
                        {challenge.browserError}
                      </code>
                    </details>
                  ) : null}
                </div>
              </div>
            ) : null}
            <p className="mt-2 text-[11px] leading-relaxed text-foreground-subtle">
              <Trans ns="settings" i18nKey="providers.login.browserHint" components={{ b: <span className="font-medium" /> }} />
            </p>
            {challenge ? (
              <details className="mt-1.5 text-[11px] text-foreground-subtle">
                <summary className="cursor-pointer select-none">{t('providers.login.showLink')}</summary>
                <code className="mt-1 block max-h-24 select-all overflow-auto break-all rounded-xl bg-surface-hover px-2.5 py-2 font-mono text-[10.5px] leading-relaxed">
                  {challenge.authUrl}
                </code>
              </details>
            ) : null}
          </div>
        ) : null}

        {!pending && state === 'plan-disabled' ? (
          <div className="flex gap-2.5 rounded-2xl bg-warning-soft/55 px-3.5 py-2.5 text-[11.5px] leading-relaxed text-warning ring-1 ring-inset ring-warning/20">
            <AlertTriangle aria-hidden className="mt-0.5 size-4 shrink-0" strokeWidth={1.75} />
            <div className="min-w-0 flex-1">
              <p className="font-medium">{t('providers.planDisabled.title')}</p>
              <p className="mt-0.5 text-foreground-muted">{t('providers.planDisabled.body')}</p>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <Button
                  size="sm"
                  variant="primary"
                  loading={starting}
                  onClick={() => void beginLogin(provider, true)}
                >
                  {t('providers.planDisabled.activate')}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() =>
                    setKeyFormOpen((current) => ({
                      ...current,
                      [provider.id]: !showKeyForm,
                    }))
                  }
                >
                  {showKeyForm
                    ? t('providers.planDisabled.hideKey')
                    : t('providers.planDisabled.useKey')}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  loading={signingOut}
                  onClick={() => void signOut(provider.id)}
                  leftIcon={<LogOut className="size-3.5" />}
                >
                  {t('providers.signedIn.signOut')}
                </Button>
              </div>
            </div>
          </div>
        ) : null}

        {!pending && state === 'reauth-required' ? (
          <div className="flex gap-2.5 rounded-2xl bg-danger-soft/55 px-3.5 py-2.5 text-[11.5px] leading-relaxed text-danger ring-1 ring-inset ring-danger/20">
            <AlertCircle aria-hidden className="mt-0.5 size-4 shrink-0" strokeWidth={1.75} />
            <div className="min-w-0 flex-1">
              <p className="font-medium">{t('providers.reauth.title')}</p>
              <p className="mt-0.5 text-foreground-muted">
                {authStatus?.hint?.trim() || t('providers.reauth.hintFallback')}
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <Button
                  size="sm"
                  variant="primary"
                  loading={starting}
                  onClick={() => void beginLogin(provider)}
                  leftIcon={<LogIn className="size-3.5" />}
                >
                  {t('providers.reauth.reconnect')}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() =>
                    setKeyFormOpen((current) => ({
                      ...current,
                      [provider.id]: !showKeyForm,
                    }))
                  }
                >
                  {showKeyForm
                    ? t('providers.planDisabled.hideKey')
                    : t('providers.planDisabled.useKey')}
                </Button>
              </div>
            </div>
          </div>
        ) : null}

        {!pending && state === 'signed-out' ? (
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                size="sm"
                variant="primary"
                loading={starting}
                onClick={() => void beginLogin(provider)}
                leftIcon={<LogIn className="size-3.5" />}
              >
                {t('providers.signedOut.continue')}
              </Button>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => setKeyFormOpen((current) => ({ ...current, [provider.id]: !showKeyForm }))}
              >
                {showKeyForm
                  ? t('providers.planDisabled.hideKey')
                  : t('providers.planDisabled.useKey')}
              </Button>
            </div>
            <p className="mt-2 text-[11.5px] leading-relaxed text-foreground-muted">
              <Trans
                ns="settings"
                i18nKey="providers.signedOut.body"
                components={{ code: <code className="font-mono" /> }}
              />
            </p>
          </div>
        ) : null}

        {!pending && signedIn ? (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="ghost"
              loading={signingOut}
              onClick={() => void signOut(provider.id)}
              leftIcon={<LogOut className="size-3.5" />}
            >
              {t('providers.signedIn.signOut')}
            </Button>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => setKeyFormOpen((current) => ({ ...current, [provider.id]: !showKeyForm }))}
            >
              {showKeyForm
                ? t('providers.planDisabled.hideKey')
                : t('providers.signedIn.useKeyAlternative')}
            </Button>
          </div>
        ) : null}

        {!pending && signedIn ? (
          <details className="rounded-2xl bg-surface/60 px-3.5 py-2.5 text-[11px] text-foreground-muted ring-1 ring-inset ring-border/60">
            <summary className="cursor-pointer select-none font-medium text-foreground">
              {t('providers.accountDetails.summary')}
            </summary>
            <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
              <dt className="text-foreground-subtle">{t('providers.accountDetails.clientId')}</dt>
              <dd className="truncate font-mono" title={authStatus?.clientIdMasked ?? undefined}>
                {authStatus?.clientIdMasked ?? '—'}
              </dd>
              <dt className="text-foreground-subtle">{t('providers.accountDetails.hostId')}</dt>
              <dd className="truncate font-mono" title={authStatus?.hostIdMasked ?? undefined}>
                {authStatus?.hostIdMasked ?? '—'}
              </dd>
              <dt className="text-foreground-subtle">{t('providers.accountDetails.scopes')}</dt>
              <dd className="break-words font-mono">
                {authStatus?.scopes?.length ? authStatus.scopes.join(', ') : '—'}
              </dd>
              <dt className="text-foreground-subtle">{t('providers.accountDetails.expires')}</dt>
              <dd>{formatExpiry(authStatus?.expiresAt)}</dd>
            </dl>
            <p className="mt-2 text-[10.5px] leading-relaxed text-foreground-subtle">
              {t('providers.accountDetails.tokensNote')}
            </p>
          </details>
        ) : null}

        {error ? (
          <p className="flex items-start gap-1.5 text-[11px] leading-relaxed text-danger">
            <AlertCircle aria-hidden className="mt-0.5 size-3.5 shrink-0" />
            {error}
          </p>
        ) : null}

        {pending ? null : showKeyForm ? (
          <div className="flex flex-col gap-3 rounded-2xl bg-surface/60 px-3.5 py-3 ring-1 ring-inset ring-border/60">
            {renderKeySummary(provider, key)}
            {renderKeyForm(provider, key, common('actions.save'))}
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-3">{renderTestRow(provider.id)}</div>
        )}

        {renderNotes(provider)}
      </div>
    );
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="ui-info-card flex items-start gap-2.5 rounded-2xl bg-surface/80 px-4 py-3">
        <ShieldCheck aria-hidden className="mt-0.5 size-4 shrink-0 text-success" strokeWidth={1.75} />
        <p className="text-[11.5px] leading-relaxed text-foreground-muted">
          <Trans
            ns="settings"
            i18nKey="providers.securityNote"
            components={{ code: <code className="font-mono text-foreground" /> }}
          />
        </p>
      </div>

      {storeError ? (
        <div className="ui-info-card flex flex-wrap items-start gap-3 rounded-2xl bg-danger-soft/45 px-4 py-3">
          <AlertCircle aria-hidden className="mt-0.5 size-4 shrink-0 text-danger" strokeWidth={1.75} />
          <div className="min-w-0 flex-1 text-[11.5px] leading-relaxed">
            <p className="font-semibold text-foreground">{t('providers.storeErrorTitle')}</p>
            <p className="mt-0.5 text-foreground-muted">{storeError}</p>
          </div>
          <Button size="sm" variant="ghost" onClick={() => setStoreError(null)}>
            {t('providers.dismiss')}
          </Button>
        </div>
      ) : null}

      {secretsError ? (
        <div className="ui-info-card flex flex-wrap items-start gap-3 rounded-2xl bg-danger-soft/45 px-4 py-3">
          <AlertTriangle aria-hidden className="mt-0.5 size-4 shrink-0 text-danger" strokeWidth={1.75} />
          <div className="min-w-0 flex-1 text-[11.5px] leading-relaxed">
            <p className="font-semibold text-foreground">{t('providers.secretsErrorTitle')}</p>
            <p className="mt-0.5 text-foreground-muted">
              {t('providers.secretsErrorBody', { error: secretsError })}
            </p>
            <Button
              size="sm"
              variant="secondary"
              className="mt-2"
              onClick={() => void openDataDir()}
              leftIcon={<FolderOpen className="size-3.5" />}
            >
              {t('providers.openDataDir')}
            </Button>
          </div>
        </div>
      ) : null}

      <SettingsSection
        title={t('providers.catalog.title')}
        description={t('providers.catalog.description')}
        action={
          <Button
            size="sm"
            variant="secondary"
            loading={refreshing}
            leftIcon={<RefreshCw aria-hidden className="size-3.5" />}
            onClick={() => void runCatalogRefresh()}
          >
            {t('providers.catalog.refresh')}
          </Button>
        }
      >
        <SettingRow
          label={t('providers.catalog.auto.label')}
          description={t('providers.catalog.auto.description')}
        >
          <Switch
            checked={settings.catalogAutoRefresh ?? true}
            onCheckedChange={(checked) => void saveSettings({ catalogAutoRefresh: checked })}
            aria-label={t('providers.catalog.auto.aria')}
          />
        </SettingRow>
        {catalogRefreshedAt ? (
          <p className="pb-2 text-[11px] text-foreground-subtle">
            {t('providers.catalog.lastUpdated', {
              date: formatDate(catalogRefreshedAt, { dateStyle: 'medium', timeStyle: 'short' }),
            })}
          </p>
        ) : null}
      </SettingsSection>

      <SettingsSection title={t('providers.list.popular')}>
        <ul className="divide-y divide-border">
          {popularProviders.map((provider) => (
            <ProviderRow
              key={provider.id}
              provider={provider}
              description={descriptionOf(provider)}
              state={rowStateOf(provider)}
              recommended={provider.id === RECOMMENDED_PROVIDER_ID}
              onOpen={() => setOpenProviderId(provider.id)}
            />
          ))}
        </ul>
      </SettingsSection>

      <SettingsSection
        title={t('providers.custom.yourProviders')}
        action={
          <Button
            size="sm"
            variant="secondary"
            leftIcon={<Plus aria-hidden className="size-3.5" />}
            onClick={() => {
              setEditingCustom(null);
              setProviderDialogOpen(true);
            }}
          >
            {t('providers.custom.add')}
          </Button>
        }
      >
        {managedProviders.length ? (
          <ul className="divide-y divide-border">
            {managedProviders.map((provider) => (
              <ProviderRow
                key={provider.id}
                provider={provider}
                description={provider.description || t('providers.custom.description')}
                state={rowStateOf(provider)}
                recommended={false}
                originLabel={
                  provider.origin === 'plugin'
                    ? t('providers.custom.originPlugin', {
                        name: provider.originLabel ?? provider.name,
                      })
                    : t('providers.custom.originCustom')
                }
                extra={
                  provider.origin === 'custom' ? (
                    <>
                      <IconButton
                        size="sm"
                        variant="ghost"
                        label={t('providers.custom.edit', { name: provider.name })}
                        onClick={() => {
                          setEditingCustom(provider);
                          setProviderDialogOpen(true);
                        }}
                      >
                        <Pencil aria-hidden className="size-3.5" />
                      </IconButton>
                      <IconButton
                        size="sm"
                        variant="ghost"
                        label={t('providers.custom.remove', { name: provider.name })}
                        className="hover:text-danger"
                        onClick={() => setPendingDelete(provider)}
                      >
                        <Trash2 aria-hidden className="size-3.5" />
                      </IconButton>
                    </>
                  ) : null
                }
                onOpen={() => setOpenProviderId(provider.id)}
              />
            ))}
          </ul>
        ) : (
          <p className="py-3 text-xs leading-relaxed text-foreground-muted">
            {t('providers.custom.empty')}
          </p>
        )}
      </SettingsSection>

      {acpEnabled ? <AcpAgentPanel /> : null}

      <div>
        <Button
          variant="ghost"
          size="sm"
          className="-ml-2.5"
          onClick={() => setMoreOpen(true)}
          rightIcon={<ChevronRight aria-hidden className="size-3.5" />}
        >
          {t('providers.list.more')}
        </Button>
      </div>

      <CustomProviderDialog
        open={providerDialogOpen}
        onOpenChange={(next) => {
          setProviderDialogOpen(next);
          if (!next) setEditingCustom(null);
        }}
        provider={editingCustom}
      />

      <Dialog
        open={pendingDelete != null}
        onOpenChange={(next) => {
          if (!next) setPendingDelete(null);
        }}
      >
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>{t('providers.custom.removeTitle', { name: pendingDelete?.name ?? '' })}</DialogTitle>
            <DialogDescription>{t('providers.custom.removeBody')}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setPendingDelete(null)}>
              {t('providers.custom.cancel')}
            </Button>
            <Button variant="danger" onClick={() => void removeCustomProvider()}>
              {t('providers.custom.removeConfirm')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <CollapsibleSettingsSection
        title={t('providers.resilience.title')}
        description={t('providers.resilience.description')}
      >
        <SettingsBlock>
          <SettingRow
            vertical
            label={t('providers.resilience.headers.label')}
            description={t('providers.resilience.headers.description')}
          >
            <Input
              type="number"
              className="max-w-44"
              min={30}
              max={600}
              value={resilience.headersTimeout}
              aria-label={t('providers.resilience.headers.label')}
              onChange={(event) =>
                setResilience((current) => ({
                  ...current,
                  headersTimeout: Number(event.target.value) || 30,
                }))
              }
              onBlur={() =>
                updateResilience(
                  'headersTimeout',
                  resilience.headersTimeout,
                  30,
                  600,
                  (value) => ({ providerHeadersTimeoutSecs: value }),
                )
              }
            />
          </SettingRow>
          <SettingRow
            vertical
            label={t('providers.resilience.firstEvent.label')}
            description={t('providers.resilience.firstEvent.description')}
          >
            <Input
              type="number"
              className="max-w-44"
              min={30}
              max={900}
              value={resilience.firstEventTimeout}
              aria-label={t('providers.resilience.firstEvent.label')}
              onChange={(event) =>
                setResilience((current) => ({
                  ...current,
                  firstEventTimeout: Number(event.target.value) || 30,
                }))
              }
              onBlur={() =>
                updateResilience(
                  'firstEventTimeout',
                  resilience.firstEventTimeout,
                  30,
                  900,
                  (value) => ({ providerFirstEventTimeoutSecs: value }),
                )
              }
            />
          </SettingRow>
          <SettingRow
            vertical
            label={t('providers.resilience.idle.label')}
            description={t('providers.resilience.idle.description')}
          >
            <Input
              type="number"
              className="max-w-44"
              min={15}
              max={600}
              value={resilience.idleTimeout}
              aria-label={t('providers.resilience.idle.label')}
              onChange={(event) =>
                setResilience((current) => ({
                  ...current,
                  idleTimeout: Number(event.target.value) || 15,
                }))
              }
              onBlur={() =>
                updateResilience(
                  'idleTimeout',
                  resilience.idleTimeout,
                  15,
                  600,
                  (value) => ({ providerIdleTimeoutSecs: value }),
                )
              }
            />
          </SettingRow>
          <SettingRow
            vertical
            label={t('providers.resilience.total.label')}
            description={t('providers.resilience.total.description')}
          >
            <Input
              type="number"
              className="max-w-44"
              min={0}
              max={7200}
              value={resilience.totalTimeout}
              aria-label={t('providers.resilience.total.label')}
              onChange={(event) =>
                setResilience((current) => ({
                  ...current,
                  totalTimeout: Number(event.target.value) || 0,
                }))
              }
              onBlur={() =>
                updateResilience(
                  'totalTimeout',
                  resilience.totalTimeout,
                  0,
                  7_200,
                  (value) => ({ providerTotalTimeoutSecs: value }),
                )
              }
            />
          </SettingRow>
          <SettingRow
            vertical
            label={t('providers.resilience.maxRetries.label')}
            description={t('providers.resilience.maxRetries.description')}
          >
            <Input
              type="number"
              className="max-w-44"
              min={0}
              max={8}
              value={resilience.maxRetries}
              aria-label={t('providers.resilience.maxRetries.label')}
              onChange={(event) =>
                setResilience((current) => ({
                  ...current,
                  maxRetries: Number(event.target.value) || 0,
                }))
              }
              onBlur={() =>
                updateResilience(
                  'maxRetries',
                  resilience.maxRetries,
                  0,
                  8,
                  (value) => ({ providerMaxRetries: value }),
                )
              }
            />
          </SettingRow>
          <SettingRow
            vertical
            label={t('providers.resilience.baseDelay.label')}
            description={t('providers.resilience.baseDelay.description')}
          >
            <Input
              type="number"
              className="max-w-44"
              min={100}
              max={5_000}
              step={100}
              value={resilience.baseDelay}
              aria-label={t('providers.resilience.baseDelay.label')}
              onChange={(event) =>
                setResilience((current) => ({
                  ...current,
                  baseDelay: Number(event.target.value) || 100,
                }))
              }
              onBlur={() =>
                updateResilience(
                  'baseDelay',
                  resilience.baseDelay,
                  100,
                  5_000,
                  (value) => ({ providerRetryBaseDelayMs: value }),
                )
              }
            />
          </SettingRow>
          <SettingRow
            vertical
            label={t('providers.resilience.maxDelay.label')}
            description={t('providers.resilience.maxDelay.description')}
          >
            <Input
              type="number"
              className="max-w-44"
              min={500}
              max={60_000}
              step={500}
              value={resilience.maxDelay}
              aria-label={t('providers.resilience.maxDelay.label')}
              onChange={(event) =>
                setResilience((current) => ({
                  ...current,
                  maxDelay: Number(event.target.value) || 500,
                }))
              }
              onBlur={() =>
                updateResilience(
                  'maxDelay',
                  resilience.maxDelay,
                  500,
                  60_000,
                  (value) => ({ providerRetryMaxDelayMs: value }),
                )
              }
            />
          </SettingRow>
          <SettingRow
            vertical
            label={t('providers.resilience.maxElapsed.label')}
            description={t('providers.resilience.maxElapsed.description')}
          >
            <Input
              type="number"
              className="max-w-44"
              min={0}
              max={600_000}
              step={1_000}
              value={resilience.maxElapsed}
              aria-label={t('providers.resilience.maxElapsed.label')}
              onChange={(event) =>
                setResilience((current) => ({
                  ...current,
                  maxElapsed: Number(event.target.value) || 0,
                }))
              }
              onBlur={() =>
                updateResilience(
                  'maxElapsed',
                  resilience.maxElapsed,
                  0,
                  600_000,
                  (value) => ({ providerRetryMaxElapsedMs: value }),
                )
              }
            />
          </SettingRow>
          <SettingRow
            vertical
            label={t('providers.resilience.afterCap.label')}
            description={t('providers.resilience.afterCap.description')}
          >
            <Input
              type="number"
              className="max-w-44"
              min={1_000}
              max={600_000}
              step={1_000}
              value={resilience.afterCap}
              aria-label={t('providers.resilience.afterCap.label')}
              onChange={(event) =>
                setResilience((current) => ({
                  ...current,
                  afterCap: Number(event.target.value) || 1_000,
                }))
              }
              onBlur={() =>
                updateResilience(
                  'afterCap',
                  resilience.afterCap,
                  1_000,
                  600_000,
                  (value) => ({ providerRetryAfterCapMs: value }),
                )
              }
            />
          </SettingRow>
        </SettingsBlock>
      </CollapsibleSettingsSection>

      <p className="text-[11px] leading-relaxed text-foreground-subtle">
        {t('providers.privacyFooter')}
      </p>

      <ProviderConfigDialog
        provider={openProvider}
        title={
          openProvider
            ? rowStateOf(openProvider).configured
              ? t('providers.connect.manageTitle', { name: openProvider.name })
              : t('providers.connect.title', { name: openProvider.name })
            : ''
        }
        onClose={() => setOpenProviderId(null)}
      >
        {openProvider
          ? openProvider.id === 'zylara-ai'
            ? (
                <ZylaraAiProviderCard
                  onOpenZylaraAi={() => {
                    setOpenProviderId(null);
                    useUiStore.getState().openSettings('zylara-ai');
                  }}
                />
              )
            : providerAuth(openProvider) === 'oauth'
              ? renderChatGptBody(openProvider)
              : renderApiKeyBody(openProvider)
          : null}
      </ProviderConfigDialog>

      <MoreProvidersDialog
        open={moreOpen}
        onOpenChange={(next) => {
          setMoreOpen(next);
          if (!next) setMoreQuery('');
        }}
        empty={otherProviders.length === 0}
        query={moreQuery}
        onQueryChange={setMoreQuery}
      >
        {otherGroups.length === 0 ? (
          <div className="ui-info-card flex flex-col items-center gap-2 rounded-2xl bg-surface/80 px-6 py-8 text-center">
            <span
              aria-hidden
              className="flex size-10 items-center justify-center rounded-xl bg-surface-hover text-foreground-muted"
            >
              <Search className="size-5" strokeWidth={1.75} />
            </span>
            <p className="text-[13px] font-semibold tracking-tight text-foreground">
              {t('providers.more.noResults', { query: moreQuery.trim() })}
            </p>
          </div>
        ) : (
          otherGroups.map((group) => (
            <section key={group.category} aria-label={t(`providers.category.${group.category}`)}>
              <h4 className="mb-1.5 px-1 text-[11px] font-semibold uppercase tracking-wide text-foreground-subtle">
                {t(`providers.category.${group.category}`)}
              </h4>
              <ul className="ui-card divide-y divide-border overflow-hidden rounded-2xl bg-surface px-4 py-2">
                {group.providers.map((provider) => (
                  <ProviderRow
                    key={provider.id}
                    provider={provider}
                    description={descriptionOf(provider)}
                    state={rowStateOf(provider)}
                    recommended={false}
                    onOpen={() => {
                      setMoreOpen(false);
                      setOpenProviderId(provider.id);
                    }}
                  />
                ))}
              </ul>
            </section>
          ))
        )}
      </MoreProvidersDialog>

      <PlanNoticeDialog
        open={noticeOpen}
        onDismiss={() => {
          setNoticeOpen(false);
          persistPlanNoticeShown();
        }}
      />
    </div>
  );
}
