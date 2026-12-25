/**
 * Pure path helpers for the Files tree drag-and-drop, multi-selection and
 * cut/paste flows. Keeping them outside React makes the hierarchy rules easy to
 * test without jsdom or pointer events.
 */
import type { WorkspaceMovedEntry } from '@/lib/types';

/** Workspace-relative parent (`''` for root-level entries). */
export function parentDir(path: string): string {
  const index = path.lastIndexOf('/');
  return index > 0 ? path.slice(0, index) : '';
}

/** Last segment of a workspace-relative path. */
export function baseName(path: string): string {
  const index = path.lastIndexOf('/');
  return index >= 0 ? path.slice(index + 1) : path;
}

/** True when `path` is inside `ancestor` (never true for the ancestor itself). */
export function isStrictDescendant(path: string, ancestor: string): boolean {
  if (!ancestor) return false;
  return (
    path.length > ancestor.length + 1 &&
    path.startsWith(ancestor) &&
    path.charAt(ancestor.length) === '/'
  );
}

/**
 * Drops selected entries whose ancestor directory is also selected: moving the
 * ancestor already carries them, so the backend only needs the top-level paths.
 */
export function collapseNestedPaths(paths: readonly string[]): string[] {
  const unique = [...new Set(paths.filter((path) => path.length > 0))];
  const selected = new Set(unique);
  return unique.filter((path) => {
    let cursor = path;
    while (cursor.includes('/')) {
      cursor = parentDir(cursor);
      if (selected.has(cursor)) return false;
    }
    return true;
  });
}

/** Paths that actually change directory for `targetDir`. */
export function movablePathsForTarget(
  paths: readonly string[],
  targetDir: string,
  isDirectory: (path: string) => boolean,
): string[] {
  return collapseNestedPaths(paths).filter((path) => {
    if (parentDir(path) === targetDir) return false;
    if (isDirectory(path) && (targetDir === path || isStrictDescendant(targetDir, path))) {
      return false;
    }
    return true;
  });
}

export type HoveredTreeRow = { path: string; isDir: boolean } | null;

export interface FileTreeDropTarget {
  /** Destination directory (`''` = workspace root). */
  targetDir: string;
  /** Directory row to highlight; `null` means the root drop surface. */
  rowPath: string | null;
  root: boolean;
  valid: boolean;
  /** Top-level entries the backend should move (empty when the drop is a no-op). */
  movable: string[];
}

/**
 * Resolves a hovered row to its destination directory: folders receive the
 * drop, files forward it to their parent directory, and empty space targets the
 * workspace root. Self/descendant/same-parent drops are filtered as no-ops.
 */
export function resolveDropTarget(
  hovered: HoveredTreeRow,
  draggedPaths: readonly string[],
  isDirectory: (path: string) => boolean,
): FileTreeDropTarget {
  const targetDir = hovered ? (hovered.isDir ? hovered.path : parentDir(hovered.path)) : '';
  const movable = movablePathsForTarget(draggedPaths, targetDir, isDirectory);
  const root = targetDir === '';
  return {
    targetDir,
    rowPath: hovered && !root ? targetDir : null,
    root,
    valid: movable.length > 0,
    movable,
  };
}

/** Inclusive range of visible paths between the anchor and the clicked row. */
export function rangeSelection(
  orderedPaths: readonly string[],
  from: string,
  to: string,
): string[] {
  const start = orderedPaths.indexOf(from);
  const end = orderedPaths.indexOf(to);
  if (start < 0 || end < 0) return orderedPaths.includes(to) ? [to] : [];
  const [low, high] = start <= end ? [start, end] : [end, start];
  return orderedPaths.slice(low, high + 1);
}

/** Maps a path (or anything under a moved directory) to its post-move path. */
export function remapMovedPath(
  path: string,
  moved: readonly WorkspaceMovedEntry[],
): string {
  let best: WorkspaceMovedEntry | null = null;
  for (const entry of moved) {
    if (path !== entry.from && !isStrictDescendant(path, entry.from)) continue;
    if (!best || entry.from.length > best.from.length) best = entry;
  }
  if (!best) return path;
  return path === best.from ? best.to : `${best.to}${path.slice(best.from.length)}`;
}

/**
 * Remaps persisted expanded directories after a move and ensures `ensure`
 * (the drop destination) stays open so the moved entries are visible.
 */
export function remapExpandedPaths(
  paths: readonly string[],
  moved: readonly WorkspaceMovedEntry[],
  ensure = '',
): string[] {
  const next = new Set<string>();
  for (const path of paths) {
    if (path) next.add(remapMovedPath(path, moved));
  }
  if (ensure) next.add(ensure);
  return [...next];
}
