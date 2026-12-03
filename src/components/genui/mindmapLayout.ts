/**
 * Deterministic mind map layout (tree and radial) for the SVG renderer.
 *
 * Positions are computed from the resolved `MindmapTree`: tree mode lays the
 * nodes in depth columns with stacked subtrees, radial mode distributes leaves
 * around the root. Collapsed branches are simply not laid out, so the same
 * function powers the static map and the interactive explorer.
 */
import type { MindmapTree } from '@/lib/genui/mindmap';
import { VIZ_COLORS } from './chartPrimitives';

export type MindmapLayoutKind = 'radial' | 'tree';

export const MINDMAP_NODE_HEIGHT = 28;

const TREE_LEVEL_GAP = 52;
const TREE_PADDING = 16;
const RADIAL_RING = 104;
const RADIAL_INNER = 56;

export interface MindmapBox {
  index: number;
  /** Center of the node box. */
  x: number;
  y: number;
  width: number;
  height: number;
  depth: number;
  /** Top-level branch ordinal (`-1` for a root node). */
  branch: number;
}

export interface MindmapEdge {
  from: number;
  to: number;
  path: string;
  branch: number;
}

export interface MindmapLayout {
  width: number;
  height: number;
  boxes: MindmapBox[];
  edges: MindmapEdge[];
}

export function mindmapNodeWidth(label: string): number {
  return Math.min(176, Math.max(56, Math.round(label.length * 6.2) + 18));
}

export function mindmapBranchColor(branch: number): string {
  return branch < 0 ? 'var(--accent)' : VIZ_COLORS[branch % VIZ_COLORS.length];
}

/**
 * Assigns a stable branch ordinal to every node: root children get sequential
 * ordinals and the whole subtree inherits the branch color.
 */
export function mindmapBranches(tree: MindmapTree): Map<number, number> {
  const branches = new Map<number, number>();
  let counter = 0;
  const walk = (index: number, branch: number): void => {
    branches.set(index, branch);
    for (const child of tree.nodes[index].children) {
      walk(child, branch < 0 ? counter++ : branch);
    }
  };
  for (const root of tree.roots) walk(root, -1);
  return branches;
}

export function layoutMindmap(
  tree: MindmapTree,
  options: { layout?: MindmapLayoutKind; collapsed?: ReadonlySet<number> } = {},
): MindmapLayout {
  const collapsed = options.collapsed ?? new Set<number>();
  const branches = mindmapBranches(tree);
  const visible = new Set<number>();

  const walk = (index: number): void => {
    if (visible.has(index)) return;
    visible.add(index);
    if (collapsed.has(index)) return;
    for (const child of tree.nodes[index].children) walk(child);
  };
  for (const root of tree.roots) walk(root);

  const childrenOf = (index: number): number[] =>
    collapsed.has(index) ? [] : tree.nodes[index].children;

  if (options.layout === 'tree') {
    return layoutTree(tree, visible, childrenOf, branches);
  }
  return layoutRadial(tree, visible, childrenOf, branches);
}

function layoutTree(
  tree: MindmapTree,
  visible: Set<number>,
  childrenOf: (index: number) => number[],
  branches: Map<number, number>,
): MindmapLayout {
  const maxWidth: number[] = [];
  let maxDepth = 0;
  for (const index of visible) {
    const node = tree.nodes[index];
    maxDepth = Math.max(maxDepth, node.depth);
    const width = mindmapNodeWidth(node.label);
    maxWidth[node.depth] = Math.max(maxWidth[node.depth] ?? 0, width);
  }

  const xAt: number[] = [];
  let cursorX = TREE_PADDING;
  for (let depth = 0; depth <= maxDepth; depth += 1) {
    xAt[depth] = cursorX;
    cursorX += (maxWidth[depth] ?? 56) + TREE_LEVEL_GAP;
  }
  const width = cursorX - TREE_LEVEL_GAP + TREE_PADDING;

  const heights = new Map<number, number>();
  const blockHeight = (index: number): number => {
    const cached = heights.get(index);
    if (cached !== undefined) return cached;
    const children = childrenOf(index);
    const value = children.length
      ? children.reduce((sum, child) => sum + blockHeight(child), 0)
      : MINDMAP_NODE_HEIGHT + 12;
    heights.set(index, value);
    return value;
  };

  const boxes = new Map<number, MindmapBox>();
  const place = (index: number, top: number): void => {
    const node = tree.nodes[index];
    const nodeWidth = mindmapNodeWidth(node.label);
    const height = blockHeight(index);
    boxes.set(index, {
      index,
      x: xAt[node.depth] + nodeWidth / 2,
      y: top + height / 2,
      width: nodeWidth,
      height: MINDMAP_NODE_HEIGHT,
      depth: node.depth,
      branch: branches.get(index) ?? -1,
    });
    let childTop = top;
    for (const child of childrenOf(index)) {
      place(child, childTop);
      childTop += blockHeight(child);
    }
  };

  let cursorY = 14;
  for (const root of tree.roots) {
    if (!visible.has(root)) continue;
    place(root, cursorY);
    cursorY += blockHeight(root);
  }

  const edges: MindmapEdge[] = [];
  for (const box of boxes.values()) {
    for (const child of childrenOf(box.index)) {
      const childBox = boxes.get(child);
      if (!childBox) continue;
      const x1 = box.x + box.width / 2;
      const x2 = childBox.x - childBox.width / 2;
      const bend = Math.max(18, (x2 - x1) / 2);
      edges.push({
        from: box.index,
        to: child,
        branch: branches.get(child) ?? -1,
        path: `M${x1},${box.y} C${x1 + bend},${box.y} ${x2 - bend},${childBox.y} ${x2},${childBox.y}`,
      });
    }
  }

  return {
    width: Math.max(320, width),
    height: Math.max(160, cursorY + 14),
    boxes: [...boxes.values()],
    edges,
  };
}

function layoutRadial(
  tree: MindmapTree,
  visible: Set<number>,
  childrenOf: (index: number) => number[],
  branches: Map<number, number>,
): MindmapLayout {
  const roots = tree.roots.filter((root) => visible.has(root));
  const leaves = new Map<number, number>();
  const countLeaves = (index: number): number => {
    const cached = leaves.get(index);
    if (cached !== undefined) return cached;
    const children = childrenOf(index);
    const value = children.length
      ? children.reduce((sum, child) => sum + countLeaves(child), 0)
      : 1;
    leaves.set(index, value);
    return value;
  };

  let maxDepth = 0;
  for (const index of visible) maxDepth = Math.max(maxDepth, tree.nodes[index].depth);
  const maxRadius = RADIAL_INNER + RADIAL_RING * Math.max(1, maxDepth);
  const size = Math.max(360, 2 * (maxRadius + 130));
  const cx = size / 2;
  const cy = size / 2;

  const totalLeaves = roots.reduce((sum, root) => sum + countLeaves(root), 0) || 1;
  const boxes = new Map<number, MindmapBox>();
  const angles = new Map<number, number>();
  const radii = new Map<number, number>();

  const place = (index: number, start: number, end: number): void => {
    const node = tree.nodes[index];
    const mid = (start + end) / 2;
    const radius = node.depth === 0 ? (roots.length > 1 ? RADIAL_INNER : 0) : RADIAL_INNER + RADIAL_RING * node.depth;
    const x = cx + radius * Math.cos(mid);
    const y = cy + radius * Math.sin(mid);
    const width = mindmapNodeWidth(node.label);
    boxes.set(index, {
      index,
      x,
      y,
      width: Math.min(width, 156),
      height: MINDMAP_NODE_HEIGHT,
      depth: node.depth,
      branch: branches.get(index) ?? -1,
    });
    angles.set(index, mid);
    radii.set(index, radius);
    const children = childrenOf(index);
    if (!children.length) return;
    const total = children.reduce((sum, child) => sum + countLeaves(child), 0) || 1;
    let cursor = start;
    for (const child of children) {
      const share = ((end - start) * countLeaves(child)) / total;
      place(child, cursor, cursor + share);
      cursor += share;
    }
  };

  let angle = -Math.PI / 2;
  for (const root of roots) {
    const share = (Math.PI * 2 * countLeaves(root)) / totalLeaves;
    place(root, angle, angle + share);
    angle += share;
  }

  const edges: MindmapEdge[] = [];
  for (const box of boxes.values()) {
    for (const child of childrenOf(box.index)) {
      const childBox = boxes.get(child);
      const parentAngle = angles.get(box.index);
      const childAngle = angles.get(child);
      const parentRadius = radii.get(box.index);
      const childRadius = radii.get(child);
      if (!childBox || parentAngle === undefined || childAngle === undefined || parentRadius === undefined || childRadius === undefined) {
        continue;
      }
      let delta = childAngle - parentAngle;
      while (delta > Math.PI) delta -= Math.PI * 2;
      while (delta < -Math.PI) delta += Math.PI * 2;
      const controlAngle = parentAngle + delta / 2;
      const controlRadius = (parentRadius + childRadius) / 2;
      const controlX = cx + controlRadius * Math.cos(controlAngle);
      const controlY = cy + controlRadius * Math.sin(controlAngle);
      edges.push({
        from: box.index,
        to: child,
        branch: branches.get(child) ?? -1,
        path: `M${box.x},${box.y} Q${controlX},${controlY} ${childBox.x},${childBox.y}`,
      });
    }
  }

  return {
    width: size,
    height: size,
    boxes: [...boxes.values()],
    edges,
  };
}
