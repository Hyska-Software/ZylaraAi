import { useEffect, useMemo, useRef, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import {
  BarChart3,
  Code2,
  CreditCard,
  Database,
  FileText,
  Grid3X3,
  LifeBuoy,
  Mail,
  Megaphone,
  MessageSquare,
  Package,
  Search,
  Settings2,
  Share2,
  Star,
  TrendingUp,
  Zap,
} from 'lucide-react';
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

const FEATURED_CATEGORY = '__featured__';
const FEATURED_TILE_COUNT = 6;

interface ToolkitCategory {
  id: string;
  label: string;
  toolkits: ComposioToolkitSummary[];
}

function categoryId(label: string): string {
  return label.trim().toLocaleLowerCase().replace(/\s+/g, ' ');
}

function groupToolkitsByCategory(
  toolkits: ComposioToolkitSummary[],
  uncategorizedLabel: string,
): ToolkitCategory[] {
  const groups = new Map<string, ToolkitCategory>();
  for (const toolkit of toolkits) {
    const labels = [...new Set((toolkit.categories ?? []).map((value) => value.trim()).filter(Boolean))];
    if (labels.length === 0) labels.push(uncategorizedLabel);
    for (const label of labels) {
      const id = categoryId(label);
      const existing = groups.get(id);
      if (existing) {
        if (!existing.toolkits.some((item) => item.slug === toolkit.slug)) {
          existing.toolkits.push(toolkit);
        }
      } else {
        groups.set(id, { id, label, toolkits: [toolkit] });
      }
    }
  }
  return [...groups.values()].sort((left, right) => {
    if (left.id === categoryId(uncategorizedLabel)) return 1;
    if (right.id === categoryId(uncategorizedLabel)) return -1;
    return left.label.localeCompare(right.label, undefined, { sensitivity: 'base' });
  });
}

function filterByQuery(toolkits: ComposioToolkitSummary[], query: string): ComposioToolkitSummary[] {
  const normalized = query.trim().toLocaleLowerCase();
  if (!normalized) return toolkits;
  return toolkits.filter((toolkit) =>
    [toolkit.slug, toolkit.name, toolkit.description, toolkit.app, ...(toolkit.categories ?? [])]
      .filter((value): value is string => typeof value === 'string')
      .some((value) => value.toLocaleLowerCase().includes(normalized)),
  );
}

function featuredToolkits(toolkits: ComposioToolkitSummary[]): ComposioToolkitSummary[] {
  return [...toolkits]
    .sort((left, right) => {
      const countDifference = (right.toolsCount ?? -1) - (left.toolsCount ?? -1);
      if (countDifference !== 0) return countDifference;
      return (left.name || left.slug).localeCompare(right.name || right.slug, undefined, {
        sensitivity: 'base',
      });
    })
    .slice(0, FEATURED_TILE_COUNT);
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

function CategoryIcon({ category }: { category: string }) {
  const normalized = category.toLocaleLowerCase();
  let Icon = Grid3X3;
  if (/automation|workflow/.test(normalized)) Icon = Zap;
  else if (/data|analytic|database/.test(normalized)) Icon = Database;
  else if (/development|developer|code|engineering/.test(normalized)) Icon = Code2;
  else if (/doc|file|document/.test(normalized)) Icon = FileText;
  else if (/email|mail/.test(normalized)) Icon = Mail;
  else if (/marketing|campaign|publish/.test(normalized)) Icon = Megaphone;
  else if (/messag|communication|chat/.test(normalized)) Icon = MessageSquare;
  else if (/payment|billing|finance/.test(normalized)) Icon = CreditCard;
  else if (/product|project/.test(normalized)) Icon = Package;
  else if (/social|community/.test(normalized)) Icon = Share2;
  else if (/support|help/.test(normalized)) Icon = LifeBuoy;
  else if (/sale|crm/.test(normalized)) Icon = TrendingUp;
  else if (/report/.test(normalized)) Icon = BarChart3;
  return <Icon aria-hidden="true" className="size-4 shrink-0" />;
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
  const [selectedCategory, setSelectedCategory] = useState(FEATURED_CATEGORY);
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
  const categories = useMemo(
    () => groupToolkitsByCategory(available, t('apps.catalogView.otherCategory')),
    [available, t],
  );
  const featured = useMemo(() => featuredToolkits(available), [available]);
  const filtered = useMemo(() => filterByQuery(available, query), [available, query]);
  const filteredSlugs = useMemo(() => new Set(filtered.map((toolkit) => toolkit.slug)), [filtered]);
  const hasSelectedCategory = categories.some((category) => category.id === selectedCategory);
  const activeCategory =
    selectedCategory !== FEATURED_CATEGORY && !hasSelectedCategory
      ? FEATURED_CATEGORY
      : selectedCategory;
  const activeGroup = categories.find((category) => category.id === activeCategory);
  const featuredSlugs = useMemo(() => new Set(featured.map((toolkit) => toolkit.slug)), [featured]);
  const catalogItems = activeGroup
    ? activeGroup.toolkits.filter((toolkit) => filteredSlugs.has(toolkit.slug))
    : filtered;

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

  function renderAvailableTiles(items: ComposioToolkitSummary[]) {
    return items.map((toolkit) => (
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
    ));
  }

  function renderConnectedTiles() {
    return connectedTiles.map((toolkit) => {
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
    });
  }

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
      <CatalogBody
        className="px-5 py-4"
        contentClassName="mx-0 max-w-none gap-4"
      >
        <CatalogSearchRow
          value={query}
          onChange={setQuery}
          label={t('apps.catalogView.search')}
          placeholder={t('apps.catalogView.searchPlaceholder')}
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

        <div className="grid min-h-0 gap-5 lg:grid-cols-[12rem_minmax(0,1fr)]">
          <aside className="min-w-0 lg:sticky lg:top-0 lg:self-start">
            <nav aria-label={t('apps.catalogView.categories')}>
              <p className="mb-2 hidden px-3 text-[10px] font-semibold uppercase tracking-wide text-foreground-subtle lg:block">
                {t('apps.catalogView.categories')}
              </p>
              <ul className="flex gap-1 overflow-x-auto pb-1 lg:flex-col lg:overflow-visible">
                <li className="shrink-0">
                  <button
                    type="button"
                    aria-pressed={activeCategory === FEATURED_CATEGORY}
                    onClick={() => setSelectedCategory(FEATURED_CATEGORY)}
                    className={`flex min-h-9 w-full items-center gap-2 rounded-md px-3 text-left text-[12px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/40 ${
                      activeCategory === FEATURED_CATEGORY
                        ? 'bg-surface-hover text-foreground'
                        : 'text-foreground-muted hover:bg-surface-hover/60 hover:text-foreground'
                    }`}
                  >
                    <Star aria-hidden="true" className="size-4 shrink-0" />
                    {t('apps.catalogView.featured')}
                  </button>
                </li>
                {categories.map((category) => (
                  <li key={category.id} className="shrink-0">
                    <button
                      type="button"
                      aria-pressed={activeCategory === category.id}
                      onClick={() => setSelectedCategory(category.id)}
                      className={`flex min-h-9 w-full items-center gap-2 rounded-md px-3 text-left text-[12px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/40 ${
                        activeCategory === category.id
                          ? 'bg-surface-hover text-foreground'
                          : 'text-foreground-muted hover:bg-surface-hover/60 hover:text-foreground'
                      }`}
                    >
                      <CategoryIcon category={category.label} />
                      <span className="truncate">{category.label}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </nav>
          </aside>

          <main className="min-w-0 space-y-6">
            {!query.trim() && activeCategory === FEATURED_CATEGORY ? (
              <CatalogSection title={t('apps.catalogView.featured')}>
                {featured.length === 0 ? (
                  <CatalogEmptyState
                    icon={<Search aria-hidden="true" className="size-6 text-foreground-subtle" />}
                    title={t('apps.catalogView.emptyAvailable')}
                  />
                ) : (
                  <CatalogGrid className="xl:auto-rows-[8.5rem] xl:grid-cols-4">
                    {featured.map((toolkit, index) => (
                      <AppTile
                        key={toolkit.slug}
                        toolkit={toolkit}
                        pending={pendingToolkit === toolkit.slug}
                        confirming={false}
                        featured
                        featuredCompact={index > 0}
                        className={index === 0 ? 'xl:col-span-2 xl:row-span-2' : undefined}
                        onConnect={(slug) => void connect(slug)}
                        onReconnect={(slug) => void connect(slug)}
                        onRemove={() => {}}
                        onConfirmRemove={() => {}}
                        onCancelRemove={() => {}}
                      />
                    ))}
                  </CatalogGrid>
                )}
              </CatalogSection>
            ) : null}

            {connectedTiles.length > 0 ? (
              <CatalogSection
                title={t('apps.catalogView.connected')}
                count={t('apps.catalogView.count', { count: connectedTiles.length })}
              >
                <CatalogGrid>{renderConnectedTiles()}</CatalogGrid>
              </CatalogSection>
            ) : null}

            {query.trim() ? (
              <CatalogSection
                title={t('apps.catalogView.searchResults')}
                count={t('apps.catalogView.count', { count: catalogItems.length })}
              >
                {catalogItems.length === 0 ? (
                  <CatalogEmptyState
                    icon={<Search aria-hidden="true" className="size-6 text-foreground-subtle" />}
                    title={t('apps.catalogView.emptyAvailable')}
                  />
                ) : (
                  <CatalogGrid>{renderAvailableTiles(catalogItems)}</CatalogGrid>
                )}
              </CatalogSection>
            ) : activeCategory !== FEATURED_CATEGORY ? (
              <CatalogSection
                title={activeGroup?.label ?? t('apps.catalogView.otherCategory')}
                count={t('apps.catalogView.count', { count: catalogItems.length })}
              >
                <CatalogGrid>{renderAvailableTiles(catalogItems)}</CatalogGrid>
              </CatalogSection>
            ) : (
              categories.map((category) => {
                const categoryTiles = category.toolkits.filter(
                  (toolkit) => !featuredSlugs.has(toolkit.slug),
                );
                if (categoryTiles.length === 0) return null;
                return (
                  <CatalogSection
                    key={category.id}
                    title={category.label}
                    count={
                      <span className="flex items-center gap-3">
                        <span>{t('apps.catalogView.count', { count: categoryTiles.length })}</span>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() => setSelectedCategory(category.id)}
                        >
                          {t('apps.catalogView.viewAll')}
                        </Button>
                      </span>
                    }
                  >
                    <CatalogGrid>{renderAvailableTiles(categoryTiles)}</CatalogGrid>
                  </CatalogSection>
                );
              })
            )}
          </main>
        </div>
      </CatalogBody>
    </CatalogPage>
  );
}
