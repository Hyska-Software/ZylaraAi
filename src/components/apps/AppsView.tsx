import { useEffect, useMemo, useRef, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { Search, Settings2, Zap } from 'lucide-react';
import { openExternal } from '@/lib/genui/open-external';
import { useAppStore, useUiStore } from '@/lib/store';
import type { ComposioConnectionSummary, ComposioToolkitSummary } from '@/lib/types';
import {
  CatalogBody,
  CatalogEmptyState,
  CatalogGrid,
  CatalogNotice,
  CatalogPage,
  CatalogSearchRow,
  CatalogSection,
} from '@/components/layout/CatalogPage';
import { Badge, Button, IconButton } from '@/components/ui';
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
    <CatalogPage
      label={t('apps.catalogView.title')}
      icon={<Zap aria-hidden="true" className="size-4 shrink-0 text-accent" />}
      title={t('apps.catalogView.title')}
      count={t('apps.catalogView.count', { count: available.length })}
      backLabel={backLabel}
      onBack={goBack}
      actions={
        <IconButton
          label={t('apps.catalogView.openSettings')}
          onClick={() => openSettings('apps')}
        >
          <Settings2 aria-hidden="true" className="size-4" />
        </IconButton>
      }
    >
      <CatalogBody>
        <CatalogSearchRow
          value={query}
          onChange={setQuery}
          label={t('apps.catalogView.search')}
          loading={loading}
          status={
            status ? (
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
            ) : null
          }
        />

        {status?.state !== 'configured' ? (
          <CatalogNotice>
            <p className="flex-1 text-xs text-foreground-muted">
              <Trans i18nKey="apps.catalogView.needKey" ns="settings" />
            </p>
            <Button type="button" size="sm" onClick={() => openSettings('apps')}>
              {t('apps.catalogView.openSettings')}
            </Button>
          </CatalogNotice>
        ) : null}

        {backendError ? (
          <CatalogNotice tone="danger">
            <span className="flex-1">{backendError}</span>
            <Button type="button" size="sm" variant="ghost" onClick={() => void refreshComposio()}>
              {t('apps.actions.retry')}
            </Button>
          </CatalogNotice>
        ) : null}

        <CatalogSection title={t('apps.catalogView.connected')}>
          {connectedTiles.length === 0 ? (
            <CatalogEmptyState
              icon={<Zap aria-hidden="true" className="size-6 text-foreground-subtle" />}
              title={t('apps.catalogView.emptyConnected')}
            />
          ) : (
            <CatalogGrid>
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
            </CatalogGrid>
          )}
        </CatalogSection>

        <CatalogSection
          title={t('apps.catalogView.moreApps')}
          count={t('apps.catalogView.count', { count: available.length })}
        >
          {status?.state === 'configured' && filtered.length === 0 ? (
            <CatalogEmptyState
              icon={<Search aria-hidden="true" className="size-6 text-foreground-subtle" />}
              title={t('apps.catalogView.emptyAvailable')}
            />
          ) : (
            <CatalogGrid>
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
            </CatalogGrid>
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
        </CatalogSection>
      </CatalogBody>
    </CatalogPage>
  );
}
