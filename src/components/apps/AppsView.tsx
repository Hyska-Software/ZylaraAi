import { useEffect, useMemo, useRef, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { ArrowLeft, Search, Settings2, Zap } from 'lucide-react';
import { openExternal } from '@/lib/genui/open-external';
import { useAppStore, useUiStore } from '@/lib/store';
import type { ComposioConnectionSummary, ComposioToolkitSummary } from '@/lib/types';
import { LayoutTopRow } from '@/components/layout/LayoutTopRow';
import { Badge, Button, IconButton, Input, Spinner } from '@/components/ui';
import { cn } from '@/lib/utils';
import { AppTile } from './AppTile';

const INITIAL_TILE_COUNT = 12;

function filterByQuery(toolkits: ComposioToolkitSummary[], query: string): ComposioToolkitSummary[] {
  const normalized = query.trim().toLocaleLowerCase();
  if (!normalized) return toolkits;
  return toolkits.filter((toolkit) =>
    [toolkit.slug, toolkit.name, toolkit.description, toolkit.app]
      .filter(Boolean)
      .some((value) => value!.toLocaleLowerCase().includes(normalized)),
  );
}

/** Composio can return several accounts for one toolkit; show one card per slug. */
export function preferredConnections(
  connections: ComposioConnectionSummary[],
): Map<string, ComposioConnectionSummary> {
  const rank = (status: string): number => {
    const normalized = status.toUpperCase();
    if (normalized === 'ACTIVE') return 3;
    if (normalized === 'INITIATED' || normalized === 'INITIALIZING') return 2;
    return 1;
  };
  const bySlug = new Map<string, ComposioConnectionSummary>();
  for (const connection of connections) {
    const current = bySlug.get(connection.toolkit);
    if (!current || rank(connection.status) > rank(current.status)) {
      bySlug.set(connection.toolkit, connection);
    }
  }
  return bySlug;
}

export function AppsView() {
  const { t } = useTranslation('settings');
  const status = useAppStore((state) => state.composioStatus);
  const connections = useAppStore((state) => state.composioConnections);
  const toolkits = useAppStore((state) => state.composioToolkits);
  const loading = useAppStore((state) => state.composioLoading);
  const backendError = useAppStore((state) => state.composioError);
  const refreshComposio = useAppStore((state) => state.refreshComposio);
  const connectComposio = useAppStore((state) => state.connectComposio);
  const disconnectComposio = useAppStore((state) => state.disconnectComposio);
  const watchComposioConnection = useAppStore((state) => state.watchComposioConnection);

  const layoutMode = useUiStore((state) => state.layoutMode);
  const setActiveView = useUiStore((state) => state.setActiveView);
  const setCodeView = useUiStore((state) => state.setCodeView);
  const setAgentView = useUiStore((state) => state.setAgentView);
  const openSettings = useUiStore((state) => state.openSettings);

  const [query, setQuery] = useState('');
  const [showAll, setShowAll] = useState(false);
  const [pendingToolkit, setPendingToolkit] = useState<string | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const stopWatching = useRef<(() => void) | null>(null);

  useEffect(() => {
    void refreshComposio();
  }, [refreshComposio]);

  useEffect(() => () => stopWatching.current?.(), []);

  const connectedBySlug = useMemo(() => preferredConnections(connections), [connections]);
  const connectedTiles = useMemo(
    () =>
      Array.from(connectedBySlug.values()).map((connection) => {
        const info = toolkits.find((toolkit) => toolkit.slug === connection.toolkit);
        return (
          info ?? {
            slug: connection.toolkit,
            name: connection.alias || connection.wordId || connection.toolkit,
            description: null,
            app: null,
            logoUrl: null,
            categories: [],
            toolsCount: null,
          }
        );
      }),
    [connectedBySlug, toolkits],
  );
  const available = useMemo(
    () => toolkits.filter((toolkit) => !connectedBySlug.has(toolkit.slug)),
    [toolkits, connectedBySlug],
  );
  const filtered = useMemo(() => filterByQuery(available, query), [available, query]);
  const visible = showAll || query.trim().length > 0 ? filtered : filtered.slice(0, INITIAL_TILE_COUNT);

  async function connect(slug: string) {
    if (pendingToolkit) return;
    setPendingToolkit(slug);
    try {
      const url = await connectComposio(slug);
      if (url) {
        await openExternal(url);
        stopWatching.current?.();
        stopWatching.current = watchComposioConnection(slug);
      }
    } finally {
      setPendingToolkit(null);
    }
  }

  async function remove(id: string) {
    setConfirmId(null);
    await disconnectComposio(id);
  }

  function goBack() {
    if (layoutMode === 'code') setCodeView('session');
    else if (layoutMode === 'agent') setAgentView('team');
    else setActiveView('chat');
  }

  const backLabel =
    layoutMode === 'code'
      ? t('apps.catalogView.backToSession')
      : layoutMode === 'agent'
        ? t('apps.catalogView.backToTeam')
        : t('apps.catalogView.backToChat');

  return (
    <div className="flex h-full min-h-0 flex-col bg-background">
      <LayoutTopRow
        className="border-b border-border px-3"
        leading={
          <div className="flex min-w-0 items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={goBack}
              aria-label={backLabel}
            >
              <ArrowLeft aria-hidden="true" className="size-4" />
              {backLabel}
            </Button>
            <Zap aria-hidden="true" className="size-4 shrink-0 text-accent" />
            <h1 className="min-w-0 truncate text-[13px] font-semibold text-foreground">
              {t('apps.catalogView.title')}
            </h1>
            <span className="shrink-0 rounded-full bg-surface-active px-2 py-0.5 text-[10.5px] text-foreground-muted">
              {t('apps.catalogView.count', { count: available.length })}
            </span>
          </div>
        }
      >
        <IconButton
          label={t('apps.catalogView.openSettings')}
          onClick={() => openSettings('apps')}
        >
          <Settings2 aria-hidden="true" className="size-4" />
        </IconButton>
      </LayoutTopRow>

      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
        <div className="mx-auto flex max-w-4xl flex-col gap-6">
          <div className="flex items-center gap-3">
            <div className="relative min-w-0 flex-1">
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-foreground-muted"
              />
              <Input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={t('apps.catalogView.search')}
                aria-label={t('apps.catalogView.search')}
                className="pl-9"
              />
            </div>
            {loading ? <Spinner size="sm" /> : null}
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
          </div>

          {status?.state !== 'configured' ? (
            <div className="flex flex-wrap items-center gap-3 rounded-xl bg-surface px-4 py-3">
              <p className="flex-1 text-xs text-foreground-muted">
                <Trans i18nKey="apps.catalogView.needKey" ns="settings" />
              </p>
              <Button type="button" size="sm" onClick={() => openSettings('apps')}>
                {t('apps.catalogView.openSettings')}
              </Button>
            </div>
          ) : null}

          {backendError ? (
            <div role="alert" className="rounded-xl bg-danger-soft px-4 py-3 text-xs text-foreground">
              <span>{backendError}</span>
              <Button type="button" size="sm" variant="ghost" onClick={() => void refreshComposio()}>
                {t('apps.actions.retry')}
              </Button>
            </div>
          ) : null}

          <section className="flex flex-col gap-2">
            <h2 className="text-[13px] font-semibold text-foreground">
              {t('apps.catalogView.connected')}
            </h2>
            <div className="h-px bg-border" />
            {connectedTiles.length === 0 ? (
              <p className="py-2 text-xs text-foreground-muted">
                {t('apps.catalogView.emptyConnected')}
              </p>
            ) : (
              <ul className={cn('grid gap-2', 'md:grid-cols-2')}>
                {connectedTiles.map((toolkit) => {
                  const connection = connectedBySlug.get(toolkit.slug)!;
                  return (
                    <AppTile
                      key={toolkit.slug}
                      toolkit={toolkit}
                      connection={connection}
                      pending={pendingToolkit === toolkit.slug}
                      confirming={confirmId === connection.connectedAccountId}
                      onConnect={(slug) => void connect(slug)}
                      onReconnect={(slug) => void connect(slug)}
                      onRemove={() => setConfirmId(connection.connectedAccountId)}
                      onConfirmRemove={() => void remove(connection.connectedAccountId)}
                      onCancelRemove={() => setConfirmId(null)}
                    />
                  );
                })}
              </ul>
            )}
          </section>

          <section className="flex flex-col gap-2">
            <div className="flex items-baseline justify-between gap-3">
              <h2 className="text-[13px] font-semibold text-foreground">
                {t('apps.catalogView.moreApps')}
              </h2>
              <span className="text-[11px] text-foreground-muted">
                {t('apps.catalogView.count', { count: available.length })}
              </span>
            </div>
            <div className="h-px bg-border" />
            {status?.state === 'configured' && filtered.length === 0 ? (
              <p className="py-2 text-xs text-foreground-muted">
                {t('apps.catalogView.emptyAvailable')}
              </p>
            ) : (
              <ul className={cn('grid gap-2', 'md:grid-cols-2')}>
                {visible.map((toolkit) => (
                  <AppTile
                    key={toolkit.slug}
                    toolkit={toolkit}
                    pending={pendingToolkit === toolkit.slug}
                    confirming={false}
                    onConnect={(slug) => void connect(slug)}
                    onReconnect={(slug) => void connect(slug)}
                    onRemove={() => {}}
                    onConfirmRemove={() => {}}
                    onCancelRemove={() => {}}
                  />
                ))}
              </ul>
            )}
            {!query.trim() && filtered.length > INITIAL_TILE_COUNT ? (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => setShowAll((current) => !current)}
              >
                {showAll
                  ? t('apps.catalogView.showLess')
                  : t('apps.catalogView.count', { count: filtered.length })}
              </Button>
            ) : null}
          </section>
        </div>
      </div>
    </div>
  );
}
