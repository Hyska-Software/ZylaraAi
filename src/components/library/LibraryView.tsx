import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { open } from '@tauri-apps/plugin-dialog';
import { AlertTriangle, Library, SearchX, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { useTranslation } from 'react-i18next';
import { api } from '@/lib/api';
import type { Artifact, LibraryArtifact } from '@/lib/types';
import { useUiStore } from '@/lib/store';
import { Button, Spinner } from '@/components/ui';
import {
  CatalogBody,
  CatalogEmptyState,
  CatalogGrid,
  CatalogPage,
} from '@/components/layout/CatalogPage';
import {
  applyLibraryQuery,
  importResultMessage,
  libraryArtifactCounts,
  type LibraryFilterId,
  type LibrarySortId,
} from './filters';
import { LibraryCard, LibraryCardSkeleton, LibraryRow } from './LibraryCard';
import { LibraryFilters } from './LibraryFilters';
import { LibraryPreviewDialog, type LibraryDialogIntent } from './LibraryPreviewDialog';
import { LibraryControls, type LibraryViewMode } from './LibraryToolbar';

type LibraryState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; artifacts: LibraryArtifact[] };

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Reads `{ paths }`/`{ active }` from the events emitted by App.tsx. */
function eventDetail<T>(event: Event): T | null {
  const detail = (event as CustomEvent<unknown>).detail;
  return detail && typeof detail === 'object' ? (detail as T) : null;
}

/**
 * Biblioteca page (PLAN §4.2): every artifact of the user — from all
 * conversations plus uploaded files — rendered in place of the chat column, in
 * the same pattern as `SkillsView`. Search, category pills, ordering,
 * grid/list, native upload, drag & drop and the preview/management dialog all
 * live here; persistence stays in the backend (no parallel index).
 */
export function LibraryView() {
  const { t, i18n } = useTranslation('library');
  const setActiveView = useUiStore((state) => state.setActiveView);

  const [state, setState] = useState<LibraryState>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<LibraryFilterId>('all');
  const [sort, setSort] = useState<LibrarySortId>('recent');
  const [view, setView] = useState<LibraryViewMode>('grid');
  const [importing, setImporting] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [dialogIntent, setDialogIntent] = useState<LibraryDialogIntent>('preview');
  const importingRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    setState({ status: 'loading' });
    api
      .listLibraryArtifacts()
      .then((artifacts) => {
        if (!cancelled) setState({ status: 'ready', artifacts });
      })
      .catch((error: unknown) => {
        if (!cancelled) setState({ status: 'error', message: describeError(error) });
      });
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  const applyArtifactUpdate = useCallback((updated: Artifact) => {
    setState((previous) => {
      if (previous.status !== 'ready') return previous;
      return {
        ...previous,
        artifacts: previous.artifacts.map((entry) =>
          entry.id === updated.id ? { ...entry, ...updated } : entry,
        ),
      };
    });
  }, []);

  const importFiles = useCallback(
    async (paths: string[]) => {
      if (importingRef.current) return;
      const unique = [...new Set(paths.map((path) => path.trim()).filter(Boolean))];
      if (!unique.length) return;
      importingRef.current = true;
      setImporting(true);
      try {
        const imported = await api.importLibraryFiles(unique);
        if (!imported.length) {
          toast.info(t('library:view.noFiles'));
          return;
        }
        // Re-read from the backend so the origin (conversation title) is exactly
        // what the database returns; fall back to the imported rows if it fails.
        try {
          const fresh = await api.listLibraryArtifacts();
          setState({ status: 'ready', artifacts: fresh });
        } catch {
          setState({ status: 'ready', artifacts: imported });
        }
        toast.success(importResultMessage(imported.length));
      } catch (error) {
        toast.error(t('library:view.importError'), { description: describeError(error) });
      } finally {
        importingRef.current = false;
        setImporting(false);
      }
    },
    [t],
  );

  const pickFiles = useCallback(async () => {
    if (importingRef.current) return;
    try {
      const selection = await open({
        multiple: true,
        title: t('library:view.pickerTitle'),
      });
      const paths = Array.isArray(selection) ? selection : selection ? [selection] : [];
      if (paths.length) await importFiles(paths);
    } catch (error) {
      toast.error(t('library:view.pickerError'), {
        description: describeError(error),
      });
    }
  }, [importFiles, t]);

  /* Global drag & drop (App.tsx) and the palette/hotkey import trigger. */
  useEffect(() => {
    const onDrop = (event: Event) => {
      setDragActive(false);
      const detail = eventDetail<{ paths?: unknown }>(event);
      const paths = Array.isArray(detail?.paths)
        ? detail.paths.filter((path): path is string => typeof path === 'string')
        : [];
      if (paths.length) void importFiles(paths);
    };
    const onDrag = (event: Event) => {
      const detail = eventDetail<{ active?: unknown }>(event);
      setDragActive(detail?.active === true);
    };
    const onImport = () => {
      void pickFiles();
    };

    window.addEventListener('zylara:library-drop', onDrop);
    window.addEventListener('zylara:library-drag', onDrag);
    window.addEventListener('zylara:library-import', onImport);
    return () => {
      window.removeEventListener('zylara:library-drop', onDrop);
      window.removeEventListener('zylara:library-drag', onDrag);
      window.removeEventListener('zylara:library-import', onImport);
    };
  }, [importFiles, pickFiles]);

  const toggleFavorite = (artifact: LibraryArtifact) => {
    const next = artifact.favorite !== true;
    // Optimistic star: the list re-sorts only by creation date, so the flip is
    // safe; a failure reverts to the previous value with a toast.
    applyArtifactUpdate({ ...artifact, favorite: next });
    void api
      .setArtifactFavorite(artifact.id, next)
      .then((updated) => applyArtifactUpdate(updated))
      .catch((error: unknown) => {
        applyArtifactUpdate({ ...artifact, favorite: !next });
        toast.error(
          next ? t('library:view.favoriteError') : t('library:view.unfavoriteError'),
          { description: describeError(error) },
        );
      });
  };

  const renameArtifact = async (artifact: LibraryArtifact, name: string) => {
    const updated = await api.renameArtifact(artifact.id, name);
    applyArtifactUpdate(updated);
    toast.success(t('library:view.renamed'), { description: updated.name });
  };

  const deleteArtifact = async (artifact: LibraryArtifact) => {
    await api.deleteArtifact(artifact.id);
    setState((previous) => {
      if (previous.status !== 'ready') return previous;
      return {
        ...previous,
        artifacts: previous.artifacts.filter((entry) => entry.id !== artifact.id),
      };
    });
    setActiveId(null);
    toast.success(t('library:view.deleted'), { description: artifact.name });
  };

  const saveArtifact = (artifact: LibraryArtifact) => {
    void api
      .saveArtifact(artifact.id, artifact.name)
      .then((path) => {
        if (path) toast.success(t('library:view.saveSuccess'), { description: path });
      })
      .catch((error: unknown) => {
        toast.error(t('library:view.saveError'), { description: describeError(error) });
      });
  };

  const openExternal = (artifact: LibraryArtifact) => {
    void api.openArtifact(artifact.id).catch((error: unknown) => {
      toast.error(t('library:view.openError'), { description: describeError(error) });
    });
  };

  const artifacts = state.status === 'ready' ? state.artifacts : [];
  const counts = useMemo(() => libraryArtifactCounts(artifacts), [artifacts]);
  const visible = useMemo(
    () => applyLibraryQuery(artifacts, { query, filter, sort }),
    [artifacts, query, filter, sort, i18n.language],
  );
  const activeArtifact = activeId
    ? (artifacts.find((artifact) => artifact.id === activeId) ?? null)
    : null;
  const Item = view === 'grid' ? LibraryCard : LibraryRow;
  const filteredEmpty =
    state.status === 'ready' && artifacts.length > 0 && visible.length === 0;
  const libraryEmpty = state.status === 'ready' && artifacts.length === 0;

  const openArtifact = (artifact: LibraryArtifact, intent: LibraryDialogIntent = 'preview') => {
    setDialogIntent(intent);
    setActiveId(artifact.id);
  };

  const clearFilters = () => {
    setQuery('');
    setFilter('all');
  };

  const cardActions = (artifact: LibraryArtifact) => ({
    onOpen: () => openArtifact(artifact),
    onToggleFavorite: () => toggleFavorite(artifact),
    onRename: () => openArtifact(artifact, 'rename'),
    onSave: () => saveArtifact(artifact),
    onOpenExternal: () => openExternal(artifact),
    onDelete: () => openArtifact(artifact, 'delete'),
  });

  return (
    <CatalogPage
      className="relative"
      label={t('library:view.aria')}
      icon={<Library aria-hidden="true" className="size-4 shrink-0 text-accent" />}
      title={t('library:header.title')}
      count={t('library:view.count', { count: artifacts.length })}
      backLabel={t('library:header.back')}
      onBack={() => setActiveView('chat')}
      busy={importing}
    >
      <CatalogBody contentClassName="gap-4">
        <div className="flex flex-col gap-2">
          <p className="text-[12px] leading-relaxed text-foreground-muted">
            {t('library:header.description')}
          </p>
          <LibraryControls
            query={query}
            onQueryChange={setQuery}
            sort={sort}
            onSortChange={setSort}
            view={view}
            onViewChange={setView}
            importing={importing}
            onUpload={() => void pickFiles()}
          />
        </div>

        <LibraryFilters filter={filter} counts={counts} onChange={setFilter} />

        {state.status === 'loading' ? (
          <div className="flex flex-col gap-3">
            <p role="status" className="flex items-center gap-2 text-xs text-foreground-muted">
              <Spinner size="sm" />
              {t('library:view.loading')}
            </p>
            <CatalogGrid aria-hidden>
              {Array.from({ length: 8 }, (_, index) => (
                <LibraryCardSkeleton key={index} />
              ))}
            </CatalogGrid>
          </div>
        ) : null}

        {state.status === 'error' ? (
          <CatalogEmptyState
            className="min-h-[320px] justify-center"
            icon={<AlertTriangle aria-hidden="true" className="size-6 text-danger" />}
            title={t('library:view.loadErrorTitle')}
            body={state.message}
            action={
              <Button size="sm" variant="secondary" onClick={() => setAttempt((value) => value + 1)}>
                {t('library:view.retry')}
              </Button>
            }
          />
        ) : null}

        {libraryEmpty ? (
          <CatalogEmptyState
            className="min-h-[320px] justify-center"
            icon={<Library aria-hidden="true" className="size-6 text-foreground-subtle" />}
            title={t('library:view.emptyTitle')}
            body={t('library:view.emptyDescription')}
            action={
              <Button
                size="sm"
                variant="primary"
                loading={importing}
                leftIcon={<Upload aria-hidden="true" className="size-3.5" />}
                onClick={() => void pickFiles()}
              >
                {importing ? t('library:header.uploading') : t('library:header.upload')}
              </Button>
            }
          />
        ) : null}

        {filteredEmpty ? (
          <CatalogEmptyState
            className="min-h-[280px] justify-center"
            icon={<SearchX aria-hidden="true" className="size-6 text-foreground-subtle" />}
            title={t('library:view.filteredEmptyTitle')}
            body={t('library:view.filteredEmptyDescription')}
            action={
              <Button size="sm" variant="secondary" onClick={clearFilters}>
                {t('library:view.clearFilters')}
              </Button>
            }
          />
        ) : null}

        {state.status === 'ready' && visible.length > 0 ? (
          <>
            <p className="sr-only" role="status" aria-live="polite">
              {visible.length === artifacts.length
                ? t('library:view.count', { count: artifacts.length })
                : t('library:view.visibleCount', {
                    visible: visible.length,
                    count: artifacts.length,
                  })}
            </p>
            {view === 'grid' ? (
              <CatalogGrid aria-label={t('library:view.listAria')}>
                {visible.map((artifact) => (
                  <Item key={artifact.id} artifact={artifact} {...cardActions(artifact)} />
                ))}
              </CatalogGrid>
            ) : (
              <ul aria-label={t('library:view.listAria')} className="flex flex-col gap-2">
                {visible.map((artifact) => (
                  <Item key={artifact.id} artifact={artifact} {...cardActions(artifact)} />
                ))}
              </ul>
            )}
          </>
        ) : null}
      </CatalogBody>

      {dragActive ? (
        <div
          role="status"
          aria-live="polite"
          className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center bg-background/80 p-6 backdrop-blur-sm"
        >
          <div className="flex flex-col items-center gap-2 rounded-2xl border-dashed bg-surface-raised px-10 py-8 text-center shadow-lg">
            <Upload aria-hidden className="size-6 text-accent" />
            <p className="text-[13px] font-medium text-foreground">
              {t('library:view.dropTitle')}
            </p>
          </div>
        </div>
      ) : null}

      {activeArtifact ? (
        <LibraryPreviewDialog
          key={`${activeArtifact.id}:${dialogIntent}`}
          artifact={activeArtifact}
          siblings={visible}
          intent={dialogIntent}
          onClose={() => setActiveId(null)}
          onNavigate={(artifactId) => {
            setDialogIntent('preview');
            setActiveId(artifactId);
          }}
          onToggleFavorite={toggleFavorite}
          onRename={renameArtifact}
          onSave={saveArtifact}
          onOpenExternal={openExternal}
          onDelete={deleteArtifact}
        />
      ) : null}
    </CatalogPage>
  );
}

export default LibraryView;
