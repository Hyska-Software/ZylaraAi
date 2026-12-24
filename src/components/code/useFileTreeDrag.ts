/**
 * Pointer-based drag-and-drop for the Files tree.
 *
 * Tauri keeps `dragDropEnabled: true` for external file drops (chat/library/
 * plugins), which blocks HTML5 drag events on Windows — the same constraint
 * documented by `SortableList`. This hook therefore tracks a pointer session
 * directly, renders a floating preview, hit-tests row rects (so auto-scroll
 * keeps working), and calls `onMoveEntries` with the resolved destination.
 */
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from 'react';
import type { WorkspaceFileEntry, WorkspaceMovedEntry } from '@/lib/types';
import {
  collapseNestedPaths,
  resolveDropTarget,
  type FileTreeDropTarget,
} from './fileTreeDnd';

const DRAG_THRESHOLD = 5;
const AUTO_EXPAND_MS = 550;
const SCROLL_EDGE = 28;
const SCROLL_STEP = 12;

export interface FileTreeDragPreview {
  x: number;
  y: number;
  paths: readonly string[];
}

export interface UseFileTreeDragOptions {
  enabled: boolean;
  /** Rows in visual order (already filtered/collapsed), used for hit-testing. */
  visibleEntries: readonly WorkspaceFileEntry[];
  entryByPath: ReadonlyMap<string, WorkspaceFileEntry>;
  selectedPaths: ReadonlySet<string>;
  /** Root element of the Files tree panel; outside it the drop is cancelled. */
  containerRef: RefObject<HTMLDivElement | null>;
  /** Scrollable tree list, used for edge auto-scroll. */
  scrollRef: RefObject<HTMLDivElement | null>;
  rowElements: RefObject<Map<string, HTMLDivElement>>;
  isExpanded: (path: string) => boolean;
  onToggleDir?: (path: string) => void;
  /** Selects only the dragged row when it was not part of the selection. */
  onSelectOnly: (path: string) => void;
  onMoveEntries?: (paths: string[], targetDir: string) => Promise<WorkspaceMovedEntry[]>;
  /** Called after the backend confirms the move, so selection/cut can follow. */
  onMoved?: (moved: WorkspaceMovedEntry[]) => void;
}

export interface FileTreeDragApi {
  draggingPaths: readonly string[] | null;
  dropTarget: FileTreeDropTarget | null;
  preview: FileTreeDragPreview | null;
  moving: boolean;
  startDrag: (event: ReactPointerEvent<HTMLElement>, entry: WorkspaceFileEntry) => void;
  /** Consumed by the next click after a drag so dropping never opens/toggles a row. */
  suppressClickRef: RefObject<boolean>;
}

function scheduleFrame(callback: FrameRequestCallback): number {
  if (typeof window.requestAnimationFrame === 'function') {
    return window.requestAnimationFrame(callback);
  }
  return window.setTimeout(() => callback(Date.now()), 16);
}

function cancelFrame(id: number): void {
  if (typeof window.cancelAnimationFrame === 'function') window.cancelAnimationFrame(id);
  else window.clearTimeout(id);
}

export function useFileTreeDrag(options: UseFileTreeDragOptions): FileTreeDragApi {
  const optionsRef = useRef(options);
  optionsRef.current = options;

  const [draggingPaths, setDraggingPaths] = useState<readonly string[] | null>(null);
  const [dropTarget, setDropTarget] = useState<FileTreeDropTarget | null>(null);
  const [preview, setPreview] = useState<FileTreeDragPreview | null>(null);
  const [moving, setMoving] = useState(false);

  const suppressClickRef = useRef(false);
  const movingRef = useRef(false);
  const mountedRef = useRef(true);
  const cleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      cleanupRef.current?.();
    };
  }, []);

  const startDrag = useCallback(
    (event: ReactPointerEvent<HTMLElement>, entry: WorkspaceFileEntry) => {
      const current = optionsRef.current;
      if (!current.enabled || !current.onMoveEntries || movingRef.current) return;
      if (event.button !== 0 || event.pointerType === 'touch') return;

      const element = event.currentTarget;
      const pointerId = event.pointerId;
      const startX = event.clientX;
      const startY = event.clientY;
      const wasSelected = current.selectedPaths.has(entry.path);
      const activePaths = wasSelected
        ? collapseNestedPaths([...current.selectedPaths])
        : [entry.path];
      if (activePaths.length === 0) return;

      suppressClickRef.current = false;
      try {
        element.setPointerCapture?.(pointerId);
      } catch {
        /* jsdom / detached element */
      }

      let pointerX = startX;
      let pointerY = startY;
      let started = false;
      let frame = 0;
      let hoverKey: string | null = null;
      let autoExpandTimer: number | undefined;
      const autoExpanded = new Set<string>();

      const clearAutoExpand = () => {
        if (autoExpandTimer !== undefined) {
          window.clearTimeout(autoExpandTimer);
          autoExpandTimer = undefined;
        }
      };

      const rowAtPoint = (x: number, y: number): WorkspaceFileEntry | null => {
        const rowMap = optionsRef.current.rowElements.current;
        if (!rowMap) return null;
        for (const candidate of optionsRef.current.visibleEntries) {
          const node = rowMap.get(candidate.path);
          if (!node) continue;
          const rect = node.getBoundingClientRect();
          if (rect.width <= 0 && rect.height <= 0) continue;
          if (y >= rect.top && y <= rect.bottom && x >= rect.left && x <= rect.right) {
            return candidate;
          }
        }
        return null;
      };

      const computeTarget = (): FileTreeDropTarget | null => {
        const root = optionsRef.current.containerRef.current;
        if (!root) return null;
        const bounds = root.getBoundingClientRect();
        const inside =
          bounds.width > 0 &&
          bounds.height > 0 &&
          pointerX >= bounds.left &&
          pointerX <= bounds.right &&
          pointerY >= bounds.top &&
          pointerY <= bounds.bottom;
        if (!inside) return null;
        const hovered = rowAtPoint(pointerX, pointerY);
        const entries = optionsRef.current.entryByPath;
        return resolveDropTarget(
          hovered ? { path: hovered.path, isDir: hovered.isDir } : null,
          activePaths,
          (path) => entries.get(path)?.isDir === true,
        );
      };

      const applyTarget = (next: FileTreeDropTarget | null) => {
        if (mountedRef.current) setDropTarget(next);
        const nextKey = next?.valid ? next.targetDir : null;
        if (nextKey === hoverKey) return;
        hoverKey = nextKey;
        clearAutoExpand();
        if (!next || !next.valid || !next.targetDir) return;
        const dir = next.targetDir;
        const dirEntry = optionsRef.current.entryByPath.get(dir);
        if (
          !dirEntry?.isDir ||
          optionsRef.current.isExpanded(dir) ||
          autoExpanded.has(dir)
        ) {
          return;
        }
        autoExpandTimer = window.setTimeout(() => {
          autoExpandTimer = undefined;
          if (!started || hoverKey !== dir) return;
          autoExpanded.add(dir);
          optionsRef.current.onToggleDir?.(dir);
        }, AUTO_EXPAND_MS);
      };

      const tick = () => {
        if (!started) return;
        const scroller = optionsRef.current.scrollRef.current;
        if (scroller) {
          const rect = scroller.getBoundingClientRect();
          let delta = 0;
          if (
            rect.height > 0 &&
            pointerX >= rect.left &&
            pointerX <= rect.right &&
            pointerY >= rect.top &&
            pointerY <= rect.bottom
          ) {
            if (pointerY <= rect.top + SCROLL_EDGE) delta = -SCROLL_STEP;
            else if (pointerY >= rect.bottom - SCROLL_EDGE) delta = SCROLL_STEP;
          }
          if (delta !== 0) {
            const before = scroller.scrollTop;
            const max = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
            scroller.scrollTop = Math.min(max, Math.max(0, before + delta));
            if (scroller.scrollTop !== before) applyTarget(computeTarget());
          }
        }
        frame = scheduleFrame(tick);
      };

      const cleanup = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onCancel);
        window.removeEventListener('keydown', onWindowKeyDown, true);
        window.removeEventListener('blur', onCancel);
        cancelFrame(frame);
        clearAutoExpand();
        document.body.classList.remove('zylara-file-tree-dragging');
        try {
          if (element.hasPointerCapture?.(pointerId)) element.releasePointerCapture(pointerId);
        } catch {
          /* detached element */
        }
        cleanupRef.current = null;
      };

      const onMove = (moveEvent: PointerEvent) => {
        pointerX = moveEvent.clientX;
        pointerY = moveEvent.clientY;
        if (!started) {
          if (Math.hypot(pointerX - startX, pointerY - startY) < DRAG_THRESHOLD) return;
          started = true;
          suppressClickRef.current = true;
          if (!wasSelected) optionsRef.current.onSelectOnly(entry.path);
          document.body.classList.add('zylara-file-tree-dragging');
          if (mountedRef.current) {
            setDraggingPaths(activePaths);
            setPreview({ x: pointerX, y: pointerY, paths: activePaths });
          }
          frame = scheduleFrame(tick);
        } else if (mountedRef.current) {
          setPreview({ x: pointerX, y: pointerY, paths: activePaths });
        }
        moveEvent.preventDefault();
        applyTarget(computeTarget());
      };

      const onUp = (upEvent: PointerEvent) => {
        pointerX = upEvent.clientX;
        pointerY = upEvent.clientY;
        const wasStarted = started;
        if (wasStarted) suppressClickRef.current = true;
        const finalTarget = wasStarted ? computeTarget() : null;
        cleanup();
        if (mountedRef.current) {
          setDraggingPaths(null);
          setDropTarget(null);
          setPreview(null);
        }
        if (!wasStarted || !finalTarget || !finalTarget.valid || finalTarget.movable.length === 0) {
          return;
        }
        const move = optionsRef.current.onMoveEntries;
        if (!move) return;
        movingRef.current = true;
        if (mountedRef.current) setMoving(true);
        void move(finalTarget.movable, finalTarget.targetDir)
          .then((moved) => {
            if (mountedRef.current) optionsRef.current.onMoved?.(moved ?? []);
          })
          .catch(() => undefined)
          .finally(() => {
            movingRef.current = false;
            if (mountedRef.current) setMoving(false);
          });
      };

      const onCancel = () => {
        if (started) suppressClickRef.current = true;
        cleanup();
        if (mountedRef.current) {
          setDraggingPaths(null);
          setDropTarget(null);
          setPreview(null);
        }
      };

      const onWindowKeyDown = (keyEvent: KeyboardEvent) => {
        if (keyEvent.key !== 'Escape') return;
        keyEvent.preventDefault();
        keyEvent.stopPropagation();
        onCancel();
      };

      window.addEventListener('pointermove', onMove, { passive: false });
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onCancel);
      window.addEventListener('keydown', onWindowKeyDown, true);
      window.addEventListener('blur', onCancel);
      cleanupRef.current = cleanup;
    },
    [],
  );

  return {
    draggingPaths,
    dropTarget,
    preview,
    moving,
    startDrag,
    suppressClickRef,
  };
}

export default useFileTreeDrag;
