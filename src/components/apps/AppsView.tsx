import {
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { ReactNode } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import {
  Bot,
  Briefcase,
  CalendarDays,
  ClipboardList,
  Code2,
  CreditCard,
  Database,
  FolderOpen,
  Grid3X3,
  LifeBuoy,
  Mail,
  Megaphone,
  MessageSquare,
  Search,
  Settings2,
  Share2,
  ShoppingCart,
  Star,
  TrendingUp,
  Zap,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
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
const CATEGORY_PREVIEW_COUNT = 8;
const CATALOG_PAGE_SIZE = 24;

interface ToolkitCategory {
  id: string;
  label: string;
  icon: LucideIcon;
  toolkits: ComposioToolkitSummary[];
}

interface CategoryDefinition {
  id: string;
  translationKey: string;
  aliases: readonly string[];
  icon: LucideIcon;
}

const CATEGORY_DEFINITIONS: readonly CategoryDefinition[] = [
  {
    id: 'ai',
    translationKey: 'apps.catalogView.categoryNames.ai',
    aliases: ['AI', 'Artificial Intelligence'],
    icon: Bot,
  },
  {
    id: 'automation',
    translationKey: 'apps.catalogView.categoryNames.automation',
    aliases: ['Automation', 'Workflow', 'Workflows'],
    icon: Zap,
  },
  {
    id: 'calendar',
    translationKey: 'apps.catalogView.categoryNames.calendar',
    aliases: ['Calendar', 'Calendars', 'Scheduling'],
    icon: CalendarDays,
  },
  {
    id: 'communication',
    translationKey: 'apps.catalogView.categoryNames.communication',
    aliases: ['Communication', 'Communications', 'Messaging'],
    icon: MessageSquare,
  },
  {
    id: 'crm',
    translationKey: 'apps.catalogView.categoryNames.crm',
    aliases: ['CRM', 'CRM and Sales', 'Sales', 'Customer Relationship Management'],
    icon: TrendingUp,
  },
  {
    id: 'data-analytics',
    translationKey: 'apps.catalogView.categoryNames.dataAnalytics',
    aliases: ['Data', 'Analytics', 'Data Analytics', 'Data & Analytics'],
    icon: Database,
  },
  {
    id: 'developer-tools',
    translationKey: 'apps.catalogView.categoryNames.developerTools',
    aliases: ['Developer Tools', 'Development', 'Developer', 'Engineering', 'Code'],
    icon: Code2,
  },
  {
    id: 'ecommerce',
    translationKey: 'apps.catalogView.categoryNames.ecommerce',
    aliases: ['E-commerce', 'Ecommerce', 'E Commerce', 'Commerce'],
    icon: ShoppingCart,
  },
  {
    id: 'email',
    translationKey: 'apps.catalogView.categoryNames.email',
    aliases: ['Email', 'E-mail', 'Mail'],
    icon: Mail,
  },
  {
    id: 'file-storage',
    translationKey: 'apps.catalogView.categoryNames.fileStorage',
    aliases: ['File Storage', 'Cloud Storage', 'Storage'],
    icon: FolderOpen,
  },
  {
    id: 'finance',
    translationKey: 'apps.catalogView.categoryNames.finance',
    aliases: ['Finance', 'Payments', 'Payment', 'Billing'],
    icon: CreditCard,
  },
  {
    id: 'marketing',
    translationKey: 'apps.catalogView.categoryNames.marketing',
    aliases: ['Marketing', 'Campaigns', 'Advertising'],
    icon: Megaphone,
  },
  {
    id: 'project-management',
    translationKey: 'apps.catalogView.categoryNames.projectManagement',
    aliases: ['Project Management', 'Projects'],
    icon: ClipboardList,
  },
  {
    id: 'productivity',
    translationKey: 'apps.catalogView.categoryNames.productivity',
    aliases: ['Productivity'],
    icon: Briefcase,
  },
  {
    id: 'social-media',
    translationKey: 'apps.catalogView.categoryNames.socialMedia',
    aliases: ['Social Media', 'Social', 'Community'],
    icon: Share2,
  },
  {
    id: 'support',
    translationKey: 'apps.catalogView.categoryNames.support',
    aliases: ['Customer Support', 'Support', 'Helpdesk', 'Help'],
    icon: LifeBuoy,
  },
];

function normalizeCategoryKey(value: string): string {
  return value
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .replace(/&/g, ' and ')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

const CATEGORY_BY_ALIAS = new Map<string, CategoryDefinition>(
  CATEGORY_DEFINITIONS.flatMap((definition) =>
    definition.aliases.map((alias) => [normalizeCategoryKey(alias), definition] as const),
  ),
);

function humanizeCategoryLabel(value: string): string {
  const spaced = value
    .trim()
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[._-]+/g, ' ')
    .replace(/\s+/g, ' ');
  return spaced.replace(/(^|\s)\p{L}/gu, (letter) => letter.toLocaleUpperCase());
}

function groupToolkitsByCategory(
  toolkits: ComposioToolkitSummary[],
  uncategorizedLabel: string,
  translateCategory: (translationKey: string) => string,
): ToolkitCategory[] {
  const groups = new Map<
    string,
    { category: ToolkitCategory; seen: Set<string> }
  >();
  const uncategorizedId = '__uncategorized__';

  for (const toolkit of toolkits) {
    const rawLabels = [
      ...new Set(
        (toolkit.categories ?? []).map((value) => value.trim()).filter(Boolean),
      ),
    ];
    const categories =
      rawLabels.length > 0
        ? rawLabels.map((rawLabel) => {
            const definition = CATEGORY_BY_ALIAS.get(normalizeCategoryKey(rawLabel));
            return {
              id:
                definition?.id ??
                `custom:${normalizeCategoryKey(rawLabel).replace(/\s+/g, '-')}`,
              label: definition
                ? translateCategory(definition.translationKey)
                : humanizeCategoryLabel(rawLabel),
              icon: definition?.icon ?? Grid3X3,
            };
          })
        : [{ id: uncategorizedId, label: uncategorizedLabel, icon: Grid3X3 }];
    const uniqueCategories = new Map(categories.map((category) => [category.id, category]));

    for (const category of uniqueCategories.values()) {
      const existing = groups.get(category.id);
      if (existing) {
        if (!existing.seen.has(toolkit.slug)) {
          existing.seen.add(toolkit.slug);
          existing.category.toolkits.push(toolkit);
        }
      } else {
        groups.set(category.id, {
          category: { ...category, toolkits: [toolkit] },
          seen: new Set([toolkit.slug]),
        });
      }
    }
  }

  return [...groups.values()]
    .map((entry) => entry.category)
    .sort((left, right) => {
      if (left.id === uncategorizedId) return 1;
      if (right.id === uncategorizedId) return -1;
      return left.label.localeCompare(right.label, undefined, { sensitivity: 'base' });
    });
}

function searchTextFor(toolkit: ComposioToolkitSummary): string {
  return [
    toolkit.slug,
    toolkit.name,
    toolkit.description,
    toolkit.app,
    ...(toolkit.categories ?? []),
  ]
    .filter((value): value is string => typeof value === 'string')
    .join('\n')
    .toLocaleLowerCase();
}

function filterByQuery(
  toolkits: ComposioToolkitSummary[],
  query: string,
  searchIndex: ReadonlyMap<string, string>,
): ComposioToolkitSummary[] {
  const normalized = query.trim().toLocaleLowerCase();
  if (!normalized) return toolkits;
  return toolkits.filter((toolkit) => searchIndex.get(toolkit.slug)?.includes(normalized));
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

function CategoryIcon({ icon: Icon }: { icon: LucideIcon }) {
  return <Icon aria-hidden="true" className="size-4 shrink-0" />;
}

/**
 * Keeps category/search grids small on first paint while still exposing every
 * app through an incremental "More apps" button (and auto-reveal near the end
 * when IntersectionObserver is available).
 */
function useIncrementalReveal(resetKey: string, pageSize: number, totalCount: number) {
  const [reveal, setReveal] = useState({ key: resetKey, count: pageSize });
  const visibleCount = reveal.key === resetKey ? reveal.count : pageSize;
  const hasMore = totalCount > visibleCount;
  const showMore = useCallback(() => {
    setReveal((current) => ({
      key: resetKey,
      count: (current.key === resetKey ? current.count : pageSize) + pageSize,
    }));
  }, [resetKey, pageSize]);
  const sentinelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!hasMore || typeof IntersectionObserver === 'undefined') return;
    const node = sentinelRef.current;
    if (!node) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) showMore();
      },
      { rootMargin: '200px 0px' },
    );
    observer.observe(node);
    return () => observer.disconnect();
    // Re-observe after each page so a visible sentinel keeps revealing pages.
  }, [hasMore, showMore, visibleCount]);

  return { visibleCount, hasMore, showMore, sentinelRef };
}

/**
 * Category previews are cheap to compute but still mount a grid each. Mount
 * them only when the section approaches the viewport so the first paint of a
 * large catalog stays small; environments without IntersectionObserver (tests
 * and older webviews) render eagerly.
 */
function LazyCategoryGrid({ children }: { children: ReactNode }) {
  const [mounted, setMounted] = useState(false);
  const holderRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (mounted) return;
    if (typeof IntersectionObserver === 'undefined') {
      setMounted(true);
      return;
    }
    const node = holderRef.current;
    if (!node) {
      setMounted(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setMounted(true);
          observer.disconnect();
        }
      },
      { rootMargin: '600px 0px' },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [mounted]);

  return (
    <div ref={holderRef} className={mounted ? undefined : 'min-h-24'}>
      {mounted ? children : null}
    </div>
  );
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
  const deferredQuery = useDeferredValue(query);
  const [selectedCategory, setSelectedCategory] = useState(FEATURED_CATEGORY);
  const [pendingToolkit, setPendingToolkit] = useState<string | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const stopWatching = useRef<(() => void) | null>(null);
  const pendingRef = useRef(false);

  useEffect(() => {
    void refreshComposio();
  }, [refreshComposio]);

  useEffect(() => () => stopWatching.current?.(), []);

  const toolkitBySlug = useMemo(
    () => new Map(toolkits.map((toolkit) => [toolkit.slug, toolkit])),
    [toolkits],
  );
  const searchIndex = useMemo(
    () => new Map(toolkits.map((toolkit) => [toolkit.slug, searchTextFor(toolkit)])),
    [toolkits],
  );
  const connectedBySlug = useMemo(() => preferredConnections(connections), [connections]);
  const connectedTiles = useMemo(
    () =>
      Array.from(connectedBySlug.values()).map((connection) => {
        const info = toolkitBySlug.get(connection.toolkit);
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
    [connectedBySlug, toolkitBySlug],
  );
  const available = useMemo(
    () => toolkits.filter((toolkit) => !connectedBySlug.has(toolkit.slug)),
    [toolkits, connectedBySlug],
  );
  const allCategories = useMemo(
    () =>
      groupToolkitsByCategory(
        toolkits,
        t('apps.catalogView.otherCategory'),
        (translationKey) => t(translationKey),
      ),
    [toolkits, t],
  );
  const categories = useMemo(
    () =>
      allCategories
        .map((category) => ({
          ...category,
          toolkits: category.toolkits.filter((toolkit) => !connectedBySlug.has(toolkit.slug)),
        }))
        .filter((category) => category.toolkits.length > 0),
    [allCategories, connectedBySlug],
  );
  const featured = useMemo(() => featuredToolkits(available), [available]);
  const featuredSlugs = useMemo(() => new Set(featured.map((toolkit) => toolkit.slug)), [featured]);
  const categorySections = useMemo(
    () =>
      categories
        .map((category) => ({
          category,
          items: category.toolkits.filter((toolkit) => !featuredSlugs.has(toolkit.slug)),
        }))
        .filter((section) => section.items.length > 0),
    [categories, featuredSlugs],
  );
  const normalizedQuery = deferredQuery.trim();
  const isSearching = normalizedQuery.length > 0;
  const filtered = useMemo(
    () => filterByQuery(available, deferredQuery, searchIndex),
    [available, deferredQuery, searchIndex],
  );
  const filteredSlugs = useMemo(() => new Set(filtered.map((toolkit) => toolkit.slug)), [filtered]);
  const hasSelectedCategory = categories.some((category) => category.id === selectedCategory);
  const activeCategory =
    selectedCategory !== FEATURED_CATEGORY && !hasSelectedCategory
      ? FEATURED_CATEGORY
      : selectedCategory;
  const activeGroup = useMemo(
    () => categories.find((category) => category.id === activeCategory),
    [categories, activeCategory],
  );
  const catalogItems = useMemo(
    () =>
      activeGroup
        ? activeGroup.toolkits.filter((toolkit) => filteredSlugs.has(toolkit.slug))
        : filtered,
    [activeGroup, filtered, filteredSlugs],
  );
  const catalogResetKey = `${activeCategory}\u0000${normalizedQuery}`;
  const {
    visibleCount,
    hasMore: hasMoreCatalogItems,
    showMore: showMoreCatalogItems,
    sentinelRef,
  } = useIncrementalReveal(catalogResetKey, CATALOG_PAGE_SIZE, catalogItems.length);
  const visibleCatalogItems = useMemo(
    () => catalogItems.slice(0, visibleCount),
    [catalogItems, visibleCount],
  );

  const connect = useCallback(
    async (slug: string) => {
      if (pendingRef.current) return;
      pendingRef.current = true;
      setPendingToolkit(slug);
      try {
        const url = await connectComposio(slug);
        if (url) {
          await openExternal(url);
          stopWatching.current?.();
          stopWatching.current = watchComposioConnection(slug);
        }
      } finally {
        pendingRef.current = false;
        setPendingToolkit(null);
      }
    },
    [connectComposio, watchComposioConnection],
  );
  const handleConnect = useCallback((slug: string) => void connect(slug), [connect]);
  const handleRequestRemove = useCallback((connectedAccountId: string) => {
    setConfirmId(connectedAccountId);
  }, []);
  const handleCancelRemove = useCallback(() => setConfirmId(null), []);
  const handleConfirmRemove = useCallback(
    (connectedAccountId: string) => {
      setConfirmId(null);
      void disconnectComposio(connectedAccountId);
    },
    [disconnectComposio],
  );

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
        onConnect={handleConnect}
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
          onConnect={handleConnect}
          onReconnect={handleConnect}
          onRemove={handleRequestRemove}
          onConfirmRemove={handleConfirmRemove}
          onCancelRemove={handleCancelRemove}
        />
      );
    });
  }

  const revealMore = hasMoreCatalogItems ? (
    <div className="flex flex-col items-center gap-2 pt-1">
      <Button type="button" size="sm" variant="secondary" onClick={showMoreCatalogItems}>
        {t('apps.catalogView.moreApps')}
      </Button>
      <div ref={sentinelRef} aria-hidden="true" className="h-px w-full" />
    </div>
  ) : null;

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
        contentClassName="gap-4"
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
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => void refreshComposio(true)}
            >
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
                      <CategoryIcon icon={category.icon} />
                      <span className="truncate">{category.label}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </nav>
          </aside>

          <main className="min-w-0 space-y-6">
            {!isSearching && activeCategory === FEATURED_CATEGORY ? (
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
                        onConnect={handleConnect}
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

            {isSearching ? (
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
                  <>
                    <CatalogGrid>{renderAvailableTiles(visibleCatalogItems)}</CatalogGrid>
                    {revealMore}
                  </>
                )}
              </CatalogSection>
            ) : activeCategory !== FEATURED_CATEGORY ? (
              <CatalogSection
                title={activeGroup?.label ?? t('apps.catalogView.otherCategory')}
                headingExtra={
                  activeGroup ? <CategoryIcon icon={activeGroup.icon} /> : undefined
                }
                count={t('apps.catalogView.count', { count: catalogItems.length })}
              >
                <CatalogGrid>{renderAvailableTiles(visibleCatalogItems)}</CatalogGrid>
                {revealMore}
              </CatalogSection>
            ) : (
              categorySections.map(({ category, items }) => {
                const preview = items.slice(0, CATEGORY_PREVIEW_COUNT);
                const hasMoreItems = items.length > preview.length;
                return (
                  <CatalogSection
                    key={category.id}
                    title={category.label}
                    headingExtra={<CategoryIcon icon={category.icon} />}
                    className="[content-visibility:auto] [contain-intrinsic-size:auto_20rem]"
                    count={
                      <span className="flex items-center gap-3">
                        <span>{t('apps.catalogView.count', { count: items.length })}</span>
                        {hasMoreItems ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            onClick={() => setSelectedCategory(category.id)}
                          >
                            {t('apps.catalogView.viewAll')}
                          </Button>
                        ) : null}
                      </span>
                    }
                  >
                    <LazyCategoryGrid>
                      <CatalogGrid>{renderAvailableTiles(preview)}</CatalogGrid>
                    </LazyCategoryGrid>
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
