import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useSlidingIndicator } from '@/components/ui/sliding-indicator';
import { propNumber, propString, type GenUIValue } from '@/lib/genui/schema';
import { buildMindmap, readMindmapNodes, type MindmapTree } from '@/lib/genui/mindmap';
import { truncateLabel } from '../chartPrimitives';
import {
  layoutMindmap,
  mindmapBranchColor,
  mindmapBranches,
  type MindmapLayout,
  type MindmapLayoutKind,
} from '../mindmapLayout';
import type { GenUINodeProps } from './GenUILayout';

const CHIP_BUTTON =
  'genui-chip inline-flex min-h-7 items-center justify-center gap-1 rounded-lg px-2 text-[11px] font-medium text-foreground-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 motion-reduce:transition-none';

/* ------------------------------------------------------------------ */
/* Shared rendering                                                    */
/* ------------------------------------------------------------------ */

function MindmapFrame({ title, caption, children }: { title: string; caption: string; children: ReactNode }) {
  return (
    <figure className="genui-card genui-reveal genui-viz flex w-full min-w-0 flex-col gap-2.5">
      <div className="genui-card-body flex min-w-0 flex-col gap-2.5">
        {title ? <h4 className="text-[12.5px] font-semibold tracking-tight text-foreground">{title}</h4> : null}
        {children}
        {caption ? <figcaption className="text-[11px] leading-relaxed text-foreground-subtle">{caption}</figcaption> : null}
      </div>
    </figure>
  );
}

function MindmapSvg({
  tree,
  layout,
  label,
  selected,
}: {
  tree: MindmapTree;
  layout: MindmapLayout;
  label: string;
  selected?: number;
}) {
  return (
    <svg
      role="img"
      aria-label={label}
      viewBox={`0 0 ${layout.width} ${layout.height}`}
      className="h-auto w-full"
      preserveAspectRatio="xMidYMid meet"
    >
      <title>{label}</title>
      {layout.edges.map((edge, edgeIndex) => (
        <path
          key={`${edge.from}-${edge.to}`}
          d={edge.path}
          fill="none"
          stroke={mindmapBranchColor(edge.branch)}
          strokeWidth={1.5}
          strokeOpacity={0.55}
          strokeLinecap="round"
          pathLength={1}
          data-genui-anim="draw"
          style={{ '--genui-index': Math.min(edgeIndex, 24) } as CSSProperties}
        />
      ))}
      {layout.boxes.map((box, boxIndex) => {
        const node = tree.nodes[box.index];
        const isRoot = box.depth === 0;
        const isSelected = selected === box.index;
        const color = mindmapBranchColor(box.branch);
        return (
          <g
            key={node.id}
            data-genui-anim="pop"
            style={{ '--genui-index': Math.min(boxIndex, 24) } as CSSProperties}
          >
            <rect
              x={box.x - box.width / 2}
              y={box.y - box.height / 2}
              width={box.width}
              height={box.height}
              rx={9}
              fill={isRoot ? 'var(--accent)' : 'var(--surface)'}
              fillOpacity={isRoot ? 0.16 : 1}
              stroke={isRoot || isSelected ? 'var(--accent)' : 'var(--border)'}
              strokeWidth={isRoot || isSelected ? 1.6 : 1}
            />
            {isRoot ? null : (
              <rect x={box.x - box.width / 2} y={box.y - 7} width={3} height={14} rx={1.5} fill={color} />
            )}
            <text
              x={box.x}
              y={box.y + 3.6}
              textAnchor="middle"
              fontSize={isRoot ? 11.5 : 10.5}
              fontWeight={isRoot ? 600 : 500}
              fill="var(--foreground)"
            >
              {truncateLabel(node.label, Math.max(4, Math.floor((box.width - 14) / 6.2)))}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

/** Nested list used by screen readers (the SVG itself is a single image). */
function MindmapTextTree({ tree, label }: { tree: MindmapTree; label: string }) {
  const render = (index: number): ReactNode => {
    const node = tree.nodes[index];
    return (
      <li key={node.id}>
        <span>{node.label}</span>
        {node.description ? <span> — {node.description}</span> : null}
        {node.children.length ? <ul>{node.children.map(render)}</ul> : null}
      </li>
    );
  };
  return (
    <div className="sr-only">
      <p>{label}</p>
      <ul>{tree.roots.map(render)}</ul>
    </div>
  );
}

function mindmapLayoutKind(props: Record<string, GenUIValue> | undefined): MindmapLayoutKind {
  return propString(props, 'layout', 'radial') === 'tree' ? 'tree' : 'radial';
}

/* ------------------------------------------------------------------ */
/* mindmap                                                            */
/* ------------------------------------------------------------------ */

export function GenUIMindmap({ props }: GenUINodeProps) {
  const { t } = useTranslation('genui');
  const tree = useMemo(() => buildMindmap(readMindmapNodes(props), propString(props, 'root') || undefined), [props]);
  const layoutKind = mindmapLayoutKind(props);
  const title = propString(props, 'title');
  const caption = propString(props, 'caption');
  const label = title || t('mindmap.aria');
  const layout = useMemo(() => layoutMindmap(tree, { layout: layoutKind }), [tree, layoutKind]);

  if (!tree.nodes.length) {
    return (
      <p className="genui-empty genui-reveal px-3 py-2.5 text-xs">
        {t('mindmap.empty')}
      </p>
    );
  }

  return (
    <MindmapFrame title={title} caption={caption}>
      <MindmapSvg tree={tree} layout={layout} label={label} />
      <MindmapTextTree tree={tree} label={label} />
    </MindmapFrame>
  );
}

/* ------------------------------------------------------------------ */
/* mindmapExplorer                                                     */
/* ------------------------------------------------------------------ */

type ExplorerView = 'map' | 'outline';

export function GenUIMindmapExplorer({ props }: GenUINodeProps) {
  const { t } = useTranslation('genui');
  const tree = useMemo(() => buildMindmap(readMindmapNodes(props), propString(props, 'root') || undefined), [props]);
  const layoutKind = mindmapLayoutKind(props);
  const title = propString(props, 'title');
  const caption = propString(props, 'caption');
  const label = title || t('mindmapExplorer.aria');
  const defaultDepth = Math.min(4, Math.max(1, Math.round(propNumber(props, 'defaultDepth', 2) ?? 2)));

  const defaultCollapsed = useMemo(() => {
    const next = new Set<number>();
    tree.nodes.forEach((node, index) => {
      if (node.children.length && node.depth >= defaultDepth) next.add(index);
    });
    return next;
  }, [tree, defaultDepth]);

  const [collapsed, setCollapsed] = useState<ReadonlySet<number>>(defaultCollapsed);
  const [selected, setSelected] = useState<number>(tree.roots[0] ?? 0);
  const [view, setView] = useState<ExplorerView>('map');
  const viewTrackRef = useRef<HTMLDivElement>(null);
  const viewIndicator = useSlidingIndicator(viewTrackRef, '[aria-pressed="true"]', view);

  const signature = `${tree.nodes.map((node) => `${node.id}:${node.parent ?? '-'}`).join('|')}#${defaultDepth}`;
  useEffect(() => {
    setCollapsed(defaultCollapsed);
    setSelected(tree.roots[0] ?? 0);
    setView('map');
  }, [signature, defaultCollapsed, tree]);

  const branches = useMemo(() => mindmapBranches(tree), [tree]);
  const layout = useMemo(
    () => layoutMindmap(tree, { layout: layoutKind, collapsed }),
    [tree, layoutKind, collapsed],
  );

  if (!tree.nodes.length) {
    return (
      <p className="genui-empty genui-reveal px-3 py-2.5 text-xs">
        {t('mindmap.empty')}
      </p>
    );
  }

  const selectedIndex = tree.nodes[selected] ? selected : tree.roots[0] ?? 0;
  const selectedNode = tree.nodes[selectedIndex];
  const path: string[] = [];
  let cursor: number | null = selectedIndex;
  let guard = 0;
  while (cursor !== null && guard <= tree.nodes.length) {
    path.unshift(tree.nodes[cursor].label);
    cursor = tree.nodes[cursor].parent;
    guard += 1;
  }

  const toggle = (index: number): void => {
    setCollapsed((previous) => {
      const next = new Set(previous);
      if (next.has(index)) next.delete(index);
      else next.add(index);
      return next;
    });
  };
  const expandAll = (): void => setCollapsed(new Set());
  const collapseAll = (): void =>
    setCollapsed(new Set(tree.nodes.flatMap((node, index) => (node.children.length && node.depth > 0 ? [index] : []))));

  const renderRow = (index: number): ReactNode => {
    const node = tree.nodes[index];
    const hasChildren = node.children.length > 0;
    const isCollapsed = collapsed.has(index);
    const isSelected = selectedIndex === index;
    const color = mindmapBranchColor(branches.get(index) ?? -1);
    return (
      <li
        key={node.id}
        role="treeitem"
        aria-level={node.depth + 1}
        aria-expanded={hasChildren ? !isCollapsed : undefined}
        aria-selected={isSelected}
      >
        <div className="flex min-w-0 items-center gap-1" style={{ paddingLeft: node.depth * 14 }}>
          {hasChildren ? (
            <button
              type="button"
              onClick={() => toggle(index)}
              aria-label={
                isCollapsed
                  ? t('mindmap.toggleExpand', { label: node.label })
                  : t('mindmap.toggleCollapse', { label: node.label })
              }
              className="inline-flex size-6 shrink-0 items-center justify-center rounded-md text-foreground-subtle hover:bg-surface-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
            >
              {isCollapsed ? <ChevronRight aria-hidden className="size-3.5" /> : <ChevronDown aria-hidden className="size-3.5" />}
            </button>
          ) : (
            <span aria-hidden className="inline-block size-6 shrink-0" />
          )}
          <span aria-hidden className="size-1.5 shrink-0 rounded-full" style={{ backgroundColor: color }} />
          <button
            type="button"
            onClick={() => setSelected(index)}
            aria-current={isSelected ? 'true' : undefined}
            aria-label={t('mindmap.select', { label: node.label })}
            className={cn(
              'min-w-0 flex-1 truncate rounded-md px-1 py-0.5 text-left text-[11.5px] hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
              isSelected ? 'font-medium text-foreground' : 'text-foreground-muted',
            )}
          >
            {node.label}
          </button>
        </div>
        {hasChildren && !isCollapsed ? (
          <ul role="group" className="flex flex-col gap-0.5">
            {node.children.map(renderRow)}
          </ul>
        ) : null}
      </li>
    );
  };

  return (
    <section
      className="genui-card genui-reveal genui-pad flex min-w-0 flex-col gap-2.5"
      aria-label={label}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="min-w-0 text-[12.5px] font-semibold tracking-tight text-foreground">{label}</h4>
        <div
          ref={viewTrackRef}
          role="group"
          aria-label={t('mindmap.views')}
          className="genui-segmented"
        >
          <span
            aria-hidden
            data-genui-indicator=""
            data-ready={viewIndicator.ready ? 'true' : 'false'}
            className="genui-segmented-indicator"
            style={
              viewIndicator.placed
                ? {
                    width: viewIndicator.width,
                    height: viewIndicator.height,
                    transform: `translate3d(${viewIndicator.left}px, ${viewIndicator.top}px, 0)`,
                    borderRadius: viewIndicator.radius || undefined,
                    opacity: 1,
                  }
                : { opacity: 0 }
            }
          />
          {(['map', 'outline'] as const).map((kind) => (
            <button
              key={kind}
              type="button"
              aria-pressed={view === kind}
              onClick={() => setView(kind)}
              className={cn(
                'genui-segmented-item min-h-7 rounded-md px-2 text-[11px] font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 motion-reduce:transition-none',
                view === kind ? 'text-foreground' : 'text-foreground-muted hover:text-foreground',
              )}
            >
              {kind === 'map' ? t('mindmap.viewMap') : t('mindmap.viewOutline')}
            </button>
          ))}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <button type="button" onClick={expandAll} className={CHIP_BUTTON}>
          {t('mindmap.expandAll')}
        </button>
        <button type="button" onClick={collapseAll} className={CHIP_BUTTON}>
          {t('mindmap.collapseAll')}
        </button>
      </div>
      {view === 'map' ? (
        <>
          <MindmapSvg tree={tree} layout={layout} label={label} selected={selectedIndex} />
          <MindmapTextTree tree={tree} label={label} />
        </>
      ) : (
        <ul role="tree" aria-label={label} className="flex min-w-0 flex-col gap-0.5">
          {tree.roots.map(renderRow)}
        </ul>
      )}
      <div className="genui-inset p-2.5" aria-live="polite">
        <div key={selectedIndex} className="genui-panel-enter">
          <p className="text-[10px] uppercase tracking-[0.08em] text-foreground-subtle">{t('mindmap.selected')}</p>
          <p className="mt-0.5 text-[12.5px] font-semibold text-foreground">{selectedNode.label}</p>
          <p className="mt-0.5 text-[10.5px] text-foreground-subtle">{path.join(' › ')}</p>
          <p className="mt-1 text-[11.5px] leading-relaxed text-foreground-muted">
            {selectedNode.description || t('mindmap.noDescription')}
          </p>
        </div>
      </div>
      {caption ? <p className="text-[11px] leading-relaxed text-foreground-subtle">{caption}</p> : null}
    </section>
  );
}
