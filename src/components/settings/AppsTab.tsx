import { useEffect, useMemo, useRef, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { AlertTriangle, BookOpen, ExternalLink, KeyRound, PlugZap, RotateCw, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { openExternal } from '@/lib/genui/open-external';
import { useAppStore } from '@/lib/store';
import type { ComposioToolkitSummary } from '@/lib/types';
import { Badge, Button, IconButton, Input, Label, Spinner, Switch } from '@/components/ui';
import { cn } from '@/lib/utils';
import { SettingsBlock, SettingsSection } from './shared';
import { AppsGuideDialog } from './AppsGuideDialog';

/** Toolkit slugs are lowercase; keep the filter simple and deterministic. */
function filterToolkits(slugs: string[], query: string): string[] {
  const normalized = query.trim().toLocaleLowerCase();
  return slugs
    .filter((slug) => !normalized || slug.toLocaleLowerCase().includes(normalized))
    .slice(0, 12);
}

function normalizeToolkitSlug(slug: string): string {
  return slug.trim().toLocaleLowerCase().replace(/[^a-z0-9]/g, '');
}

function humanizeToolkitSlug(slug: string): string {
  const words = slug.replace(/[_-]+/g, ' ').trim();
  if (!words) return slug;
  return words.replace(/(^|\s)\S/g, (char) => char.toLocaleUpperCase());
}

function initialsFor(name: string): string {
  const trimmed = name.trim();
  return trimmed ? trimmed.slice(0, 2).toLocaleUpperCase() : '?';
}

function StatusBadge({ status }: { status: string }) {
  const { t } = useTranslation('settings');
  const normalized = status.toUpperCase();
  if (normalized === 'ACTIVE') {
    return <Badge tone="success">{t('apps.status.active')}</Badge>;
  }
  if (normalized === 'FAILED' || normalized === 'EXPIRED') {
    return <Badge tone="danger">{t('apps.status.reconnect')}</Badge>;
  }
  if (normalized === 'INITIATED' || normalized === 'INITIALIZING') {
    return <Badge tone="warning">{t('apps.status.pending')}</Badge>;
  }
  return <Badge tone="neutral">{normalized || t('apps.status.unknown')}</Badge>;
}

function ConnectionAppIcon({
  name,
  logoUrl,
}: {
  name: string;
  logoUrl?: string | null;
}) {
  const [failed, setFailed] = useState(false);
  const url = logoUrl?.trim();
  useEffect(() => setFailed(false), [url]);
  if (url && /^https:\/\//i.test(url) && !failed) {
    return (
      <img
        src={url}
        alt=""
        aria-hidden="true"
        loading="lazy"
        decoding="async"
        onError={() => setFailed(true)}
        className="size-9 shrink-0 rounded-lg bg-surface-hover/70 object-contain p-1 shadow-sm ring-1 ring-inset ring-border/60"
      />
    );
  }
  return (
    <span
      aria-hidden="true"
      className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-[11px] font-semibold text-accent shadow-sm ring-1 ring-inset ring-accent/15"
    >
      {initialsFor(name)}
    </span>
  );
}

export function AppsTab() {
  const { t } = useTranslation('settings');
  const status = useAppStore((state) => state.composioStatus);
  const connections = useAppStore((state) => state.composioConnections);
  const toolkits = useAppStore((state) => state.composioToolkits);
  const loading = useAppStore((state) => state.composioLoading);
  const backendError = useAppStore((state) => state.composioError);
  const refreshComposio = useAppStore((state) => state.refreshComposio);
  const setComposioKey = useAppStore((state) => state.setComposioKey);
  const connectComposio = useAppStore((state) => state.connectComposio);
  const disconnectComposio = useAppStore((state) => state.disconnectComposio);
  const watchComposioConnection = useAppStore((state) => state.watchComposioConnection);

  const [keyDraft, setKeyDraft] = useState('');
  const [savingKey, setSavingKey] = useState(false);
  const [pendingToolkit, setPendingToolkit] = useState<string | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [guideOpen, setGuideOpen] = useState(false);
  const [showAdvancedOptions, setShowAdvancedOptions] = useState(false);
  const stopWatching = useRef<(() => void) | null>(null);

  useEffect(() => {
    void refreshComposio();
  }, [refreshComposio]);

  useEffect(() => () => stopWatching.current?.(), []);

  const connectedToolkits = useMemo(
    () => new Set(connections.map((item) => item.toolkit)),
    [connections],
  );
  const toolkitBySlug = useMemo(() => {
    const map = new Map<string, ComposioToolkitSummary>();
    for (const toolkit of toolkits) {
      const exact = toolkit.slug.trim().toLocaleLowerCase();
      if (exact) map.set(exact, toolkit);
      const normalized = normalizeToolkitSlug(toolkit.slug);
      if (normalized && !map.has(normalized)) map.set(normalized, toolkit);
    }
    return map;
  }, [toolkits]);
  const availableToolkits = useMemo(
    () => filterToolkits(toolkits.map((item) => item.slug), query),
    [toolkits, query],
  );
  const errorText =
    backendError === 'COMPOSIO_INVALID_LINK' ? t('apps.errors.invalidLink') : backendError;

  async function saveKey() {
    const key = keyDraft.trim();
    if (!key || savingKey) return;
    setSavingKey(true);
    await setComposioKey(key);
    setKeyDraft('');
    setSavingKey(false);
    toast.success(t('apps.toasts.keySaved'));
  }

  async function removeKey() {
    if (savingKey) return;
    setSavingKey(true);
    await setComposioKey(null);
    setSavingKey(false);
    toast.success(t('apps.toasts.keyRemoved'));
  }

  async function connect(toolkit: string) {
    if (pendingToolkit) return;
    setPendingToolkit(toolkit);
    try {
      const url = await connectComposio(toolkit);
      if (url) {
        await openExternal(url);
        stopWatching.current?.();
        stopWatching.current = watchComposioConnection(toolkit);
      }
    } finally {
      setPendingToolkit(null);
    }
  }

  async function remove(connectedAccountId: string) {
    setConfirmId(null);
    await disconnectComposio(connectedAccountId);
    toast.success(t('apps.toasts.connectionRemoved'));
  }

  return (
    <div className="flex flex-col gap-6">
      <SettingsSection
        title={t('apps.key.title')}
        description={t('apps.key.description')}
      >
        <SettingsBlock>
          <div className="mb-2 flex justify-end">
            <Button
              type="button"
              size="sm"
              variant="ghost"
              aria-haspopup="dialog"
              aria-expanded={guideOpen}
              onClick={() => setGuideOpen(true)}
            >
              <BookOpen aria-hidden="true" className="size-4" />
              {t('apps.guide.button')}
            </Button>
          </div>
          <div className="flex flex-wrap items-end gap-3">
            <div className="min-w-[260px] flex-1">
              <Label htmlFor="composio-project-key">{t('apps.key.label')}</Label>
              <Input
                id="composio-project-key"
                type="password"
                autoComplete="off"
                spellCheck={false}
                value={keyDraft}
                onChange={(event) => setKeyDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') void saveKey();
                }}
                placeholder={status?.maskedKey ?? t('apps.key.placeholder')}
                aria-label={t('apps.key.label')}
              />
            </div>
            <Button
              type="button"
              onClick={() => void saveKey()}
              disabled={!keyDraft.trim() || savingKey}
            >
              <KeyRound aria-hidden="true" className="size-4" />
              {t('apps.key.save')}
            </Button>
            {status?.maskedKey ? (
              <Button type="button" variant="secondary" onClick={() => void removeKey()} disabled={savingKey}>
                {t('apps.key.remove')}
              </Button>
            ) : null}
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {loading ? <Spinner size="xs" /> : null}
            {status ? (
              <Badge
                tone={
                  status.state === 'configured'
                    ? 'success'
                    : status.state === 'error'
                      ? 'danger'
                      : 'warning'
                }
              >
                {t(`apps.status.${status.state}`)}
              </Badge>
            ) : null}
            {status?.keySource ? (
              <Badge tone="neutral">{t(`apps.keychain.${status.keySource}`)}</Badge>
            ) : null}
            {status?.maskedKey ? (
              <code className="font-mono text-[11px] text-foreground-muted">{status.maskedKey}</code>
            ) : null}
          </div>
          {status?.keychainWarning ? (
            <p role="status" className="mt-2 flex items-start gap-2 text-[11px] leading-relaxed text-warning">
              <AlertTriangle aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
              <span>{status.keychainWarning}</span>
            </p>
          ) : null}
        </SettingsBlock>
      </SettingsSection>

      <SettingsSection title={t('apps.notice.title')}>
        <SettingsBlock>
          <p className="flex items-start gap-2 text-xs leading-relaxed text-foreground-muted">
            <AlertTriangle aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-warning" />
            <Trans i18nKey="apps.notice.body" ns="settings" />
          </p>
          <p className="mt-2 text-xs leading-relaxed text-foreground-muted">
            <Trans i18nKey="apps.notice.cost" ns="settings" />
          </p>
        </SettingsBlock>
      </SettingsSection>

      {errorText ? (
        <div role="alert" className="rounded-xl bg-danger-soft px-4 py-3 text-xs text-foreground">
          <span>{errorText}</span>
          <Button type="button" variant="ghost" size="sm" onClick={() => void refreshComposio(true)}>
            {t('apps.actions.retry')}
          </Button>
        </div>
      ) : null}

      <SettingsSection
        title={t('apps.connections.title')}
        description={t('apps.connections.description')}
      >
        <SettingsBlock>
          {status?.state !== 'configured' ? (
            <p className="py-3 text-xs text-foreground-muted">{t('apps.connections.needKey')}</p>
          ) : connections.length === 0 ? (
            <p className="py-3 text-xs text-foreground-muted">{t('apps.connections.empty')}</p>
          ) : (
            <ul className="divide-y divide-border">
              {connections.map((item) => {
                const toolkit =
                  toolkitBySlug.get(item.toolkit.trim().toLocaleLowerCase()) ??
                  toolkitBySlug.get(normalizeToolkitSlug(item.toolkit));
                const appName =
                  toolkit?.name?.trim() ||
                  toolkit?.app?.trim() ||
                  humanizeToolkitSlug(item.toolkit);
                const accountLabel =
                  [item.alias?.trim(), item.wordId?.trim()].find(
                    (value): value is string =>
                      typeof value === 'string' &&
                      value.length > 0 &&
                      value.toLocaleLowerCase() !== appName.toLocaleLowerCase(),
                  ) ??
                  (item.toolkit.trim().toLocaleLowerCase() === appName.toLocaleLowerCase()
                    ? null
                    : item.toolkit);
                return (
                  <li key={item.connectedAccountId} className="flex flex-wrap items-center gap-3 py-3">
                    <ConnectionAppIcon name={appName} logoUrl={toolkit?.logoUrl} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13px] font-medium text-foreground">{appName}</p>
                      {accountLabel ? (
                        <p className="mt-0.5 truncate text-[11px] text-foreground-muted">
                          {accountLabel}
                        </p>
                      ) : null}
                    </div>
                    <StatusBadge status={item.status} />
                    {confirmId === item.connectedAccountId ? (
                      <div className="flex items-center gap-2">
                        <Button
                          type="button"
                          size="sm"
                          variant="danger"
                          onClick={() => void remove(item.connectedAccountId)}
                        >
                          {t('apps.actions.confirmRemove')}
                        </Button>
                        <Button type="button" size="sm" variant="ghost" onClick={() => setConfirmId(null)}>
                          {t('apps.actions.cancel')}
                        </Button>
                      </div>
                    ) : (
                      <div className="flex items-center gap-2">
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          aria-label={t('apps.actions.connectAria', { toolkit: appName })}
                          disabled={pendingToolkit === item.toolkit}
                          onClick={() => void connect(item.toolkit)}
                        >
                          {item.status.toUpperCase() === 'ACTIVE' ? (
                            <RotateCw aria-hidden="true" className="size-4" />
                          ) : (
                            <ExternalLink aria-hidden="true" className="size-4" />
                          )}
                          {item.status.toUpperCase() === 'ACTIVE'
                            ? t('apps.actions.reconnect')
                            : t('apps.actions.connect')}
                        </Button>
                        <IconButton
                          type="button"
                          variant="ghost"
                          label={t('apps.actions.removeAria', { toolkit: appName })}
                          onClick={() => setConfirmId(item.connectedAccountId)}
                        >
                          <Trash2 aria-hidden="true" className="size-4" />
                        </IconButton>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </SettingsBlock>
        <SettingsBlock className="border-t border-border">
          <Switch
            checked={showAdvancedOptions}
            onCheckedChange={setShowAdvancedOptions}
            aria-label={t('apps.advanced.aria')}
            label={t('apps.advanced.label')}
            description={t('apps.advanced.description')}
          />
        </SettingsBlock>
      </SettingsSection>

      {showAdvancedOptions ? (
        <SettingsSection
          title={t('apps.catalog.title')}
          description={t('apps.catalog.description')}
        >
          <SettingsBlock>
            <Input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t('apps.catalog.search')}
              aria-label={t('apps.catalog.search')}
            />
            <ul className={cn('mt-3 grid gap-2', 'sm:grid-cols-2')}>
              {availableToolkits.map((slug) => (
                <li key={slug} className="flex items-center justify-between gap-2 rounded-lg bg-surface-hover px-3 py-2">
                  <span className="min-w-0 truncate text-xs text-foreground">{slug}</span>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    aria-label={t('apps.actions.connectAria', { toolkit: slug })}
                    disabled={connectedToolkits.has(slug) || pendingToolkit === slug}
                    onClick={() => void connect(slug)}
                  >
                    <PlugZap aria-hidden="true" className="size-4" />
                    {connectedToolkits.has(slug) ? t('apps.status.active') : t('apps.actions.connect')}
                  </Button>
                </li>
              ))}
            </ul>
            {status?.state === 'configured' && availableToolkits.length === 0 ? (
              <p className="mt-3 text-xs text-foreground-muted">{t('apps.catalog.empty')}</p>
            ) : null}
          </SettingsBlock>
        </SettingsSection>
      ) : null}
      <AppsGuideDialog open={guideOpen} onOpenChange={setGuideOpen} />
    </div>
  );
}
