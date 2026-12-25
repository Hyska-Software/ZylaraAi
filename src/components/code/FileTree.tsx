import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
} from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import {
  ChevronsDownUp,
  ChevronsUpDown,
  CircleAlert,
  Files,
  Folder,
  FolderOpen,
  Search,
  X,
} from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
  IconButton,
  Input,
  Spinner,
  Tooltip,
} from '@/components/ui';
import { RightPanelIconTile } from '@/components/layout/RightPanelPrimitives';
import { t } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import type { WorkspaceFileEntry, WorkspaceMovedEntry } from '@/lib/types';
import { gitCodePresentation } from './codeGitStatus';
import { FileActionItems, FileActionsMenuButton, type FileAction } from './FileActionsMenu';
import { FileIcon } from './FileIcon';
import {
  baseName,
  collapseNestedPaths,
  isStrictDescendant,
  movablePathsForTarget,
  parentDir,
  rangeSelection,
  remapMovedPath,
} from './fileTreeDnd';
import { useFileTreeDrag } from './useFileTreeDrag';

/** Row of the flattened tree rendered by `FileTree`. */
interface TreeRow {
  entry: WorkspaceFileEntry;
  /** Visual depth (0 = root). */
  depth: number;
  /** Ancestor directory paths (outermost first), used to hide collapsed subtrees. */
  ancestors: string[];
}

export interface FileTreeProps {
  /** Entries returned by `api.listWorkspaceFiles` (files and expanded dirs). */
  entries: WorkspaceFileEntry[];
  loading?: boolean;
  /** Read error shown instead of the list (`null`/omitted = no error). */
  error?: string | null;
  /** Controlled selection; when omitted the tree keeps the last selection itself. */
  selectedPath?: string | null;
  /** Expanded directory paths; an empty set (the default) collapses every folder. */
  expandedPaths?: ReadonlySet<string>;
  /**
   * Total files in the workspace when the backend capped the listing ("mostrando
   * X de Y"). Ignored when smaller than the visible count.
   */
  totalCount?: number;
  /** Backend reported a truncated scan; keeps the count visible even when equal. */
  truncated?: boolean;
  /** Opens a file (double-click or Enter); single-click only selects it. */
  onSelectFile?: (path: string) => void;
  /** Fired when a directory is expanded/collapsed; the container may fetch children. */
  onToggleDir?: (path: string) => void;
  /** Header actions; the container owns the persisted expanded state. */
  onExpandAll?: () => void;
  onCollapseAll?: () => void;
  /** Diretórios com filhos sendo carregados (lazy expansion); mostra spinner no lugar do chevron. */
  loadingPaths?: ReadonlySet<string>;
  /** Files tab action from the header or a row context menu (`null` = root). */
  onAction?: (action: FileAction, entry: WorkspaceFileEntry | null) => void;
  /**
   * Moves entries into `targetDir` (`''` = workspace root) and resolves with the
   * backend-confirmed pairs. Enables drag-and-drop and cut/paste.
   */
  onMoveEntries?: (paths: string[], targetDir: string) => Promise<WorkspaceMovedEntry[]>;
  className?: string;
}

/** Recursively flattens the tree into rows; handles nested `children` and flat depth lists. */
function flatten(
  entries: WorkspaceFileEntry[],
  ancestors: string[] = [],
  parentDepth = -1,
): TreeRow[] {
  const rows: TreeRow[] = [];
  for (const entry of entries) {
    const depth = Math.max(entry.depth ?? 0, parentDepth + 1);
    rows.push({ entry, depth, ancestors });
    if (entry.children?.length) rows.push(...flatten(entry.children, [...ancestors, entry.path], depth));
  }
  return rows;
}

function normalize(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

/** True when any ancestor directory of `row` is not expanded. */
function isHiddenByCollapse(row: TreeRow, expanded: ReadonlySet<string>): boolean {
  return row.ancestors.some((path) => !expanded.has(path));
}

const SKELETON_ROWS = [0, 1, 2, 3, 4, 5];
const EMPTY_EXPANDED_PATHS: ReadonlySet<string> = new Set();

/**
 * Workspace file tree for the Code right panel (WORKBENCH §7.1/§15).
 *
 * Rendering is flattened (one DOM row per visible entry, no recursive markup),
 * which keeps thousands of entries cheap without adding a virtualization
 * dependency. Expansion is controlled by the container through `expandedPaths`
 * + `onToggleDir`; the component tracks roving focus, multi-selection (click,
 * Ctrl/Cmd+click, Shift+click, Ctrl/Cmd+A and Shift+Arrow), cut/paste and the
 * pointer-based drag session (`useFileTreeDrag`). Full a11y contract:
 * `role="tree"`/`treeitem`, `aria-multiselectable`, `aria-expanded`,
 * `aria-selected`, ↑/↓/←/→/Home/End/Enter.
 */
export function FileTree({
  entries,
  loading = false,
  error = null,
  selectedPath,
  expandedPaths,
  totalCount,
  truncated = false,
  onSelectFile,
  onToggleDir,
  onExpandAll,
  onCollapseAll,
  loadingPaths,
  onAction,
  onMoveEntries,
  className,
}: FileTreeProps) {
  const { t } = useTranslation('code');
  const [query, setQuery] = useState('');
  const [focusedPath, setFocusedPath] = useState<string | null>(null);
  const [selectedPaths, setSelectedPaths] = useState<ReadonlySet<string>>(() =>
    selectedPath ? new Set([selectedPath]) : new Set(),
  );
  const [anchorPath, setAnchorPath] = useState<string | null>(selectedPath ?? null);
  const [cutPaths, setCutPaths] = useState<ReadonlySet<string>>(() => new Set());
  const [announcement, setAnnouncement] = useState('');
  const [menuEntry, setMenuEntry] = useState<WorkspaceFileEntry | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const rowRefs = useRef(new Map<string, HTMLDivElement>());
  const containerRef = useRef<HTMLDivElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const previousSelectedPath = useRef<string | null | undefined>(selectedPath);
  const pendingMoveRef = useRef(false);

  const allRows = useMemo(() => flatten(entries), [entries]);
  const hasDirs = useMemo(() => allRows.some((row) => row.entry.isDir), [allRows]);
  const entryByPath = useMemo(
    () => new Map(allRows.map((row) => [row.entry.path, row.entry])),
    [allRows],
  );
  const normalizedQuery = normalize(query.trim());
  const expanded = expandedPaths ?? EMPTY_EXPANDED_PATHS;

  const visibleRows = useMemo(() => {
    // A filter searches the whole loaded tree: matches under collapsed folders
    // stay reachable without changing the persisted expansion state.
    const expandedRows = normalizedQuery
      ? allRows
      : allRows.filter((row) => !isHiddenByCollapse(row, expanded));
    if (!normalizedQuery) return expandedRows;
    return expandedRows.filter(
      (row) =>
        normalize(row.entry.name).includes(normalizedQuery) ||
        normalize(row.entry.path).includes(normalizedQuery),
    );
  }, [allRows, expanded, normalizedQuery]);
  const visibleEntries = useMemo(() => visibleRows.map((row) => row.entry), [visibleRows]);
  const visiblePathSet = useMemo(
    () => new Set(visibleRows.map((row) => row.entry.path)),
    [visibleRows],
  );

  /** Keep the tree highlight in sync when the container opens another file. */
  useEffect(() => {
    if (previousSelectedPath.current === selectedPath) return;
    previousSelectedPath.current = selectedPath;
    if (!selectedPath) return;
    setSelectedPaths((current) => {
      if (current.has(selectedPath)) return current;
      return new Set([selectedPath]);
    });
    setAnchorPath((current) => (current && current !== selectedPath ? selectedPath : current));
  }, [selectedPath]);

  /** Drop selection/cut entries that disappeared from the loaded tree. */
  useEffect(() => {
    if (pendingMoveRef.current) return;
    setSelectedPaths((current) => {
      let changed = false;
      const next = new Set<string>();
      for (const path of current) {
        if (entryByPath.has(path)) next.add(path);
        else changed = true;
      }
      return changed ? next : current;
    });
    setCutPaths((current) => {
      let changed = false;
      const next = new Set<string>();
      for (const path of current) {
        if (entryByPath.has(path)) next.add(path);
        else changed = true;
      }
      return changed ? next : current;
    });
    setAnchorPath((current) => (current && !entryByPath.has(current) ? null : current));
  }, [entryByPath, selectedPaths, cutPaths, anchorPath]);

  const announce = useCallback((message: string) => setAnnouncement(message), []);

  const setFocused = (path: string | null) => {
    setFocusedPath(path);
    if (path) rowRefs.current.get(path)?.focus();
  };

  /** The container owns expansion (and its persistence); a click requests a toggle. */
  const toggleDirectory = (path: string) => {
    onToggleDir?.(path);
  };

  const openFile = (path: string) => {
    onSelectFile?.(path);
  };

  const applyMovedPaths = useCallback((moved: WorkspaceMovedEntry[], clearCut = false) => {
    if (moved.length === 0) return;
    setSelectedPaths((current) => {
      const next = new Set<string>();
      for (const path of current) next.add(remapMovedPath(path, moved));
      return next;
    });
    setAnchorPath((current) => (current ? remapMovedPath(current, moved) : current));
    if (clearCut) {
      setCutPaths(new Set());
    } else {
      setCutPaths((current) => {
        if (current.size === 0) return current;
        const next = new Set<string>();
        for (const path of current) next.add(remapMovedPath(path, moved));
        return next;
      });
    }
  }, []);

  /**
   * Wraps the container callback so the selection follows the moved entries as
   * soon as the backend confirms the move. The pending guard keeps the prune
   * effect from dropping old paths while the parent refreshes the tree.
   */
  const moveEntries = useCallback(
    async (paths: string[], targetDir: string): Promise<WorkspaceMovedEntry[]> => {
      if (!onMoveEntries) return [];
      pendingMoveRef.current = true;
      try {
        const moved = await onMoveEntries(paths, targetDir);
        applyMovedPaths(moved);
        return moved;
      } finally {
        pendingMoveRef.current = false;
      }
    },
    [applyMovedPaths, onMoveEntries],
  );

  const drag = useFileTreeDrag({
    enabled: Boolean(onMoveEntries),
    visibleEntries,
    entryByPath,
    selectedPaths,
    containerRef,
    scrollRef,
    rowElements: rowRefs,
    isExpanded: (path) => expanded.has(path),
    onToggleDir,
    onSelectOnly: (path) => {
      setSelectedPaths(new Set([path]));
      setAnchorPath(path);
      setFocusedPath(path);
    },
    onMoveEntries: onMoveEntries ? moveEntries : undefined,
    onMoved: (moved) => {
      if (moved.length === 0) return;
      const target = baseName(parentDir(moved[0].to)) || t('code:tree.dnd.root');
      announce(t('code:tree.a11y.moved', { count: moved.length, target }));
    },
  });

  const beginCut = useCallback(
    (paths: readonly string[]) => {
      const next = collapseNestedPaths(paths);
      if (next.length === 0) return;
      setCutPaths(new Set(next));
      announce(t('code:tree.a11y.cut', { count: next.length }));
    },
    [announce, t],
  );

  const pasteCutInto = useCallback(
    (targetDir: string) => {
      if (!onMoveEntries || cutPaths.size === 0) return;
      const paths = movablePathsForTarget(
        [...cutPaths],
        targetDir,
        (path) => entryByPath.get(path)?.isDir === true,
      );
      if (paths.length === 0) return;
      pendingMoveRef.current = true;
      void onMoveEntries(paths, targetDir)
        .then((moved) => {
          applyMovedPaths(moved, true);
          if (moved.length > 0) {
            const target = baseName(parentDir(moved[0].to)) || t('code:tree.dnd.root');
            announce(t('code:tree.a11y.moved', { count: moved.length, target }));
          }
        })
        .catch(() => undefined)
        .finally(() => {
          pendingMoveRef.current = false;
        });
    },
    [announce, applyMovedPaths, cutPaths, entryByPath, onMoveEntries, t],
  );

  const openRowMenu = (entry: WorkspaceFileEntry) => {
    setFocusedPath(entry.path);
    if (!selectedPaths.has(entry.path)) {
      setSelectedPaths(new Set([entry.path]));
      setAnchorPath(entry.path);
    }
    setMenuEntry(entry);
    setMenuOpen(true);
  };

  const handleMenuAction = (action: FileAction, entry: WorkspaceFileEntry | null) => {
    if (action === 'cut') {
      if (!entry) return;
      beginCut(selectedPaths.has(entry.path) ? [...selectedPaths] : [entry.path]);
      return;
    }
    if (action === 'paste') {
      pasteCutInto(entry?.isDir ? entry.path : '');
      return;
    }
    onAction?.(action, entry);
  };

  /** Index of the focused row inside `visibleRows` (defaults to the first row). */
  const focusedIndex = () => {
    if (!focusedPath) return -1;
    return visibleRows.findIndex((row) => row.entry.path === focusedPath);
  };

  const handleRowClick = (event: MouseEvent<HTMLDivElement>, row: TreeRow) => {
    // A drag ends with a click on the source row in most browsers; never toggle it.
    if (drag.suppressClickRef.current) {
      drag.suppressClickRef.current = false;
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    // Let the copy/clear buttons inside the header and nested controls win.
    if (event.defaultPrevented) return;
    const path = row.entry.path;
    const modifier = event.metaKey || event.ctrlKey;
    setFocusedPath(path);
    if (event.shiftKey) {
      const ordered = visibleRows.map((entry) => entry.entry.path);
      const base = anchorPath && ordered.includes(anchorPath) ? anchorPath : (focusedPath ?? path);
      setSelectedPaths(new Set(rangeSelection(ordered, base, path)));
      if (!anchorPath || !ordered.includes(anchorPath)) setAnchorPath(base);
      return;
    }
    if (modifier) {
      setSelectedPaths((current) => {
        const next = new Set(current);
        if (next.has(path)) next.delete(path);
        else next.add(path);
        return next;
      });
      setAnchorPath(path);
      return;
    }
    setSelectedPaths(new Set([path]));
    setAnchorPath(path);
    if (row.entry.isDir) toggleDirectory(path);
  };

  /**
   * Selection is a single click; opening is an explicit gesture (double-click
   * or Enter), so selecting files for drag/cut/multi-select never swaps the
   * central editor tab.
   */
  const handleRowDoubleClick = (event: MouseEvent<HTMLDivElement>, row: TreeRow) => {
    if (event.defaultPrevented || row.entry.isDir) return;
    if (drag.suppressClickRef.current) {
      drag.suppressClickRef.current = false;
      event.preventDefault();
      return;
    }
    const path = row.entry.path;
    setFocusedPath(path);
    setSelectedPaths(new Set([path]));
    setAnchorPath(path);
    openFile(path);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!visibleRows.length) {
      if (event.key === 'Escape' && cutPaths.size > 0) {
        setCutPaths(new Set());
        event.preventDefault();
      }
      return;
    }
    let index = focusedIndex();
    const current = index >= 0 ? visibleRows[index] : null;
    const mod = event.metaKey || event.ctrlKey;

    if (mod && !event.altKey) {
      const key = event.key.toLowerCase();
      if (key === 'a') {
        const ordered = visibleRows.map((row) => row.entry.path);
        setSelectedPaths(new Set(ordered));
        setAnchorPath(ordered[0] ?? null);
        event.preventDefault();
        return;
      }
      if (key === 'x') {
        const paths =
          selectedPaths.size > 0
            ? [...selectedPaths]
            : current
              ? [current.entry.path]
              : [];
        if (paths.length > 0) {
          beginCut(paths);
          event.preventDefault();
        }
        return;
      }
      if (key === 'v') {
        if (cutPaths.size === 0) return;
        const targetDir = current
          ? current.entry.isDir
            ? current.entry.path
            : parentDir(current.entry.path)
          : '';
        pasteCutInto(targetDir);
        event.preventDefault();
        return;
      }
    }

    if (event.key === 'Escape' && cutPaths.size > 0) {
      setCutPaths(new Set());
      event.preventDefault();
      return;
    }

    if (event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey)) {
      if (current) openRowMenu(current.entry);
      event.preventDefault();
      return;
    }

    if (event.shiftKey && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
      const step = event.key === 'ArrowDown' ? 1 : -1;
      const nextIndex =
        index < 0
          ? step > 0
            ? 0
            : visibleRows.length - 1
          : Math.max(0, Math.min(visibleRows.length - 1, index + step));
      const nextRow = visibleRows[nextIndex];
      const ordered = visibleRows.map((row) => row.entry.path);
      const base = anchorPath && ordered.includes(anchorPath) ? anchorPath : (current?.entry.path ?? nextRow.entry.path);
      setSelectedPaths(new Set(rangeSelection(ordered, base, nextRow.entry.path)));
      if (!anchorPath || !ordered.includes(anchorPath)) setAnchorPath(base);
      setFocused(nextRow.entry.path);
      event.preventDefault();
      return;
    }

    const focusRow = (nextIndex: number) => {
      const row = visibleRows[Math.max(0, Math.min(visibleRows.length - 1, nextIndex))];
      if (row) setFocused(row.entry.path);
    };

    switch (event.key) {
      case 'ArrowDown':
        if (index < 0) focusRow(0);
        else focusRow(index + 1);
        break;
      case 'ArrowUp':
        if (index < 0) focusRow(visibleRows.length - 1);
        else focusRow(index - 1);
        break;
      case 'Home':
        focusRow(0);
        break;
      case 'End':
        focusRow(visibleRows.length - 1);
        break;
      case 'ArrowRight': {
        if (!current) return;
        if (current.entry.isDir) {
          if (!expanded.has(current.entry.path)) toggleDirectory(current.entry.path);
          else if (index + 1 < visibleRows.length && visibleRows[index + 1].depth > current.depth) {
            focusRow(index + 1);
          }
        }
        break;
      }
      case 'ArrowLeft': {
        if (!current) return;
        if (current.entry.isDir && expanded.has(current.entry.path)) {
          toggleDirectory(current.entry.path);
        } else if (current.depth > 0) {
          /* Focus the nearest ancestor row. */
          for (let cursor = index - 1; cursor >= 0; cursor -= 1) {
            if (visibleRows[cursor].depth < current.depth) {
              focusRow(cursor);
              break;
            }
          }
        }
        break;
      }
      case 'Enter':
      case ' ': {
        if (!current) return;
        if (current.entry.isDir) {
          toggleDirectory(current.entry.path);
        } else {
          setSelectedPaths(new Set([current.entry.path]));
          setAnchorPath(current.entry.path);
          openFile(current.entry.path);
        }
        break;
      }
      default:
        return;
    }
    event.preventDefault();
  };

  const treeTabIndex = (path: string): number => {
    if (focusedPath === path) return 0;
    if (focusedPath === null && visibleRows[0]?.entry.path === path) return 0;
    return -1;
  };

  const visibleFileCount = visibleRows.length;
  // Collapsed folders are not truncation: only show the counter for an active
  // filter or a backend that reported more entries than it returned.
  const total = totalCount != null && totalCount > allRows.length ? totalCount : allRows.length;
  const showCount = normalizedQuery.length > 0 || truncated || total > allRows.length;
  const rootDropActive = drag.dropTarget?.valid === true && drag.dropTarget.root;
  const previewPaths = drag.preview?.paths ?? [];
  const previewEntry = previewPaths.length === 1 ? (entryByPath.get(previewPaths[0]) ?? null) : null;
  const previewTarget =
    drag.dropTarget?.valid === true
      ? drag.dropTarget.targetDir
        ? baseName(drag.dropTarget.targetDir)
        : t('code:tree.dnd.root')
      : '';
  const canPaste = Boolean(onMoveEntries) && cutPaths.size > 0;

  return (
    <div
      ref={containerRef}
      data-root-drop={rootDropActive ? 'true' : undefined}
      className={cn(
        'relative flex h-full min-h-0 flex-col transition-colors duration-150 motion-reduce:transition-none',
        rootDropActive && 'bg-accent-soft/15 ring-2 ring-inset ring-accent/45',
        className,
      )}
    >
      <div className="flex shrink-0 items-center gap-1 border-b border-border/60 bg-surface/60 px-2 py-1.5">
        <div className="relative min-w-0 flex-1">
          <Search
            aria-hidden
            className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-foreground-subtle"
            strokeWidth={1.75}
          />
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t('code:tree.filterPlaceholder')}
            aria-label={t('code:tree.filterAria')}
            className="h-8 pl-7 pr-7 text-[12px]"
          />
          {query ? (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label={t('code:tree.clearFilter')}
              className="ui-btn-capsule-hover absolute inset-y-0 right-1 my-auto flex size-6 items-center justify-center rounded-lg text-foreground-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
            >
              <X aria-hidden className="size-3.5" strokeWidth={2} />
            </button>
          ) : null}
        </div>
        {onExpandAll || onCollapseAll ? (
          <div className="flex shrink-0 items-center gap-0.5">
            {onExpandAll ? (
              <Tooltip content={t('code:tree.expandAll')} side="bottom">
                <IconButton
                  label={t('code:tree.expandAll')}
                  size="sm"
                  disabled={!hasDirs}
                  onClick={onExpandAll}
                >
                  <ChevronsUpDown aria-hidden className="size-3.5" strokeWidth={1.75} />
                </IconButton>
              </Tooltip>
            ) : null}
            {onCollapseAll ? (
              <Tooltip content={t('code:tree.collapseAll')} side="bottom">
                <IconButton
                  label={t('code:tree.collapseAll')}
                  size="sm"
                  disabled={!hasDirs}
                  onClick={onCollapseAll}
                >
                  <ChevronsDownUp aria-hidden className="size-3.5" strokeWidth={1.75} />
                </IconButton>
              </Tooltip>
            ) : null}
          </div>
        ) : null}
        {onAction || onMoveEntries ? (
          <FileActionsMenuButton
            onSelect={(action) => handleMenuAction(action, null)}
            canPaste={canPaste}
          />
        ) : null}
        {loading || drag.moving ? (
          <Spinner size="xs" label={t('code:tree.loading')} />
        ) : null}
      </div>

      {error ? (
        <div
          role="alert"
          className="m-2.5 flex flex-1 flex-col items-center justify-center gap-2 rounded-xl bg-danger-soft/55 px-6 py-8 text-center ring-1 ring-inset ring-danger/20"
        >
          <RightPanelIconTile icon={CircleAlert} tone="danger" className="size-9 rounded-xl" />
          <p className="text-[12.5px] font-medium text-foreground">{t('code:tree.errorTitle')}</p>
          <p className="max-w-64 text-[12px] leading-relaxed text-foreground-muted">{error}</p>
        </div>
      ) : loading && entries.length === 0 ? (
        <div role="status" aria-label={t('code:tree.loadingTree')} className="flex-1 space-y-1.5 p-2">
          {SKELETON_ROWS.map((row) => (
            <div
              key={row}
              className="h-6 animate-pulse rounded-md bg-surface-hover/70 motion-reduce:animate-none"
              style={{ width: `${88 - row * 9}%` }}
            />
          ))}
        </div>
      ) : visibleFileCount === 0 ? (
        <div className="m-2.5 flex flex-1 flex-col items-center justify-center gap-1.5 rounded-xl bg-surface/60 px-6 py-8 text-center ring-1 ring-inset ring-border/50">
          <RightPanelIconTile
            icon={normalizedQuery ? Search : Folder}
            tone="neutral"
            className="size-9 rounded-xl"
          />
          <p className="text-[12.5px] font-medium text-foreground">
            {normalizedQuery ? t('code:tree.emptySearchTitle') : t('code:tree.emptyTitle')}
          </p>
          <p className="max-w-64 text-[12px] leading-relaxed text-foreground-muted">
            {normalizedQuery
              ? t('code:tree.emptySearchDescription')
              : t('code:tree.emptyDescription')}
          </p>
        </div>
      ) : (
        <div
          ref={scrollRef}
          role="tree"
          aria-label={t('code:tree.aria')}
          aria-multiselectable="true"
          aria-busy={loading || drag.moving || undefined}
          onKeyDown={handleKeyDown}
          className="min-h-0 flex-1 overflow-y-auto py-1"
        >
          {visibleRows.map((row) => {
            const { entry, depth } = row;
            const hasChildren = !!entry.children?.length;
            const isExpanded = entry.isDir && hasChildren && expanded.has(entry.path);
            const isActive = !entry.isDir && selectedPath === entry.path;
            // The open file stays highlighted even after selecting a folder;
            // drag/cut operate on `selectedPaths`, not on this active accent.
            const isSelected = isActive || selectedPaths.has(entry.path);
            const isDropTarget =
              drag.dropTarget?.valid === true && drag.dropTarget.rowPath === entry.path;
            const isDragging =
              drag.draggingPaths?.some(
                (path) => entry.path === path || isStrictDescendant(entry.path, path),
              ) ?? false;
            const isCut =
              cutPaths.has(entry.path) ||
              (cutPaths.size > 0 &&
                [...cutPaths].some((path) => isStrictDescendant(entry.path, path)));
            const badge = entry.gitStatus ? gitCodePresentation(entry.gitStatus) : null;
            return (
              <DropdownMenu
                key={entry.path}
                open={menuOpen && menuEntry?.path === entry.path}
                onOpenChange={(open) => {
                  if (!open) {
                    setMenuOpen(false);
                    setMenuEntry(null);
                  }
                }}
              >
                <div
                  ref={(node) => {
                    if (node) rowRefs.current.set(entry.path, node);
                    else rowRefs.current.delete(entry.path);
                  }}
                  role="treeitem"
                  data-tree-path={entry.path}
                  data-tree-dir={entry.isDir ? 'true' : 'false'}
                  data-active={isActive ? 'true' : undefined}
                  data-cut={isCut ? 'true' : undefined}
                  data-dragging={isDragging ? 'true' : undefined}
                  data-drop-target={isDropTarget ? 'true' : undefined}
                  aria-level={depth + 1}
                  aria-selected={isSelected}
                  aria-expanded={entry.isDir ? hasChildren && isExpanded : undefined}
                  tabIndex={treeTabIndex(entry.path)}
                  onClick={(event) => handleRowClick(event, row)}
                  onDoubleClick={(event) => handleRowDoubleClick(event, row)}
                  onPointerDown={(event) => drag.startDrag(event, entry)}
                  onContextMenu={(event) => {
                    event.preventDefault();
                    openRowMenu(entry);
                  }}
                  onFocus={() => setFocusedPath(entry.path)}
                  style={{ paddingLeft: 8 + depth * 12 }}
                  className={cn(
                    'group relative flex h-7 cursor-pointer select-none items-center gap-1.5 pr-2 text-[12.5px] outline-none',
                    'transition-colors duration-150 motion-reduce:transition-none',
                    isSelected
                      ? 'bg-accent-soft/70 text-foreground'
                      : 'text-foreground-muted hover:bg-surface-hover/70 hover:text-foreground',
                    isActive && 'font-medium',
                    isCut && 'opacity-45',
                    isDragging && 'opacity-40',
                    isDropTarget &&
                      'bg-accent-soft text-foreground ring-1 ring-inset ring-accent/50',
                    'focus-visible:bg-surface-hover focus-visible:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/40',
                  )}
                >
                  {entry.isDir ? (
                    loadingPaths?.has(entry.path) ? (
                      <span className="flex size-3.5 shrink-0 items-center justify-center">
                        <Spinner size="xs" label={t('code:tree.loadingDir', { name: entry.name })} />
                      </span>
                    ) : (
                      <span
                        aria-hidden
                        className={cn(
                          'flex size-3.5 shrink-0 items-center justify-center text-foreground-subtle transition-transform duration-150 motion-reduce:transition-none',
                          isExpanded && 'rotate-90',
                        )}
                      >
                        <svg viewBox="0 0 16 16" fill="none" className="size-3">
                          <path d="M6 4l4 4-4 4" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
                        </svg>
                      </span>
                    )
                  ) : (
                    <span aria-hidden className="w-3.5 shrink-0" />
                  )}
                  {entry.isDir ? (
                    isExpanded ? (
                      <FolderOpen aria-hidden className="size-4 shrink-0 text-accent" strokeWidth={1.75} />
                    ) : (
                      <Folder aria-hidden className="size-4 shrink-0 text-accent" strokeWidth={1.75} />
                    )
                  ) : (
                    <FileIcon path={entry.path} className="size-4" />
                  )}
                  <span className="min-w-0 flex-1 truncate">{entry.name}</span>
                  {badge ? (
                    <span
                      aria-label={t('code:tree.gitStatus', { status: t(badge.labelKey) })}
                      title={t('code:tree.gitStatus', { status: t(badge.labelKey) })}
                      className={cn('shrink-0 font-mono text-[11px] font-semibold', badge.className)}
                    >
                      {entry.gitStatus}
                    </span>
                  ) : null}
                  <DropdownMenuTrigger asChild>
                    <span aria-hidden tabIndex={-1} className="pointer-events-none absolute size-0" />
                  </DropdownMenuTrigger>
                </div>
                <DropdownMenuContent align="start" className="min-w-56">
                  <FileActionItems
                    entry={entry}
                    canPaste={canPaste && entry.isDir}
                    onSelect={(action) => {
                      setMenuOpen(false);
                      setMenuEntry(null);
                      handleMenuAction(action, entry);
                    }}
                  />
                </DropdownMenuContent>
              </DropdownMenu>
            );
          })}
        </div>
      )}

      {showCount ? (
        <div
          role="status"
          className="shrink-0 border-t border-border/60 bg-surface/60 px-3 py-1.5 text-[11px] tabular-nums text-foreground-subtle"
        >
          {t('code:tree.count', { visible: visibleFileCount, total })}
        </div>
      ) : null}

      <span aria-live="polite" aria-atomic="true" className="sr-only">
        {announcement}
      </span>

      {drag.preview && previewPaths.length > 0
        ? createPortal(
            <div
              aria-hidden
              data-file-tree-drag-preview="true"
              className={cn(
                'pointer-events-none fixed z-50 flex max-w-64 items-center gap-2 rounded-xl bg-surface-raised px-2.5 py-1.5 text-[12px] font-medium text-foreground shadow-lg ring-1 ring-inset',
                drag.dropTarget?.valid ? 'ring-accent/45' : 'ring-border-strong/60 opacity-80',
              )}
              style={{ left: drag.preview.x + 12, top: drag.preview.y + 12 }}
            >
              {previewEntry ? (
                previewEntry.isDir ? (
                  <Folder aria-hidden className="size-4 shrink-0 text-accent" strokeWidth={1.75} />
                ) : (
                  <FileIcon path={previewEntry.path} className="size-4 shrink-0" />
                )
              ) : (
                <Files aria-hidden className="size-4 shrink-0 text-accent" strokeWidth={1.75} />
              )}
              <span className="min-w-0 truncate">
                {previewEntry
                  ? previewEntry.name
                  : t('code:tree.dnd.many', { count: previewPaths.length })}
              </span>
              {previewTarget ? (
                <span className="shrink-0 rounded-full bg-accent-soft px-1.5 py-0.5 text-[10px] font-semibold text-accent">
                  {previewTarget}
                </span>
              ) : null}
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}

export default FileTree;
