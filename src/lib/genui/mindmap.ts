/**
 * Mind map tree model shared by the renderer and the design linter.
 *
 * The GenUI contract cannot express recursive objects, so a mind map is a flat
 * `nodes` list with `parent` links. This module resolves those links into a
 * forest with deterministic rules (mirrored by `mindmap_stats` in
 * `src-tauri/src/tools/genui/lint.rs`):
 *
 * - the first occurrence of an id wins; later duplicates are ignored;
 * - a link to an unknown parent (or to the node itself) makes the node a root;
 * - a link that would close a cycle is rejected and the node becomes a root;
 * - an explicit `root` id wins over the inferred parent links.
 */
import { propObjectArray, propString } from './props';
import type { GenUIValue } from './types';

export interface MindmapNodeInput {
  id: string;
  label: string;
  parent?: string;
  description?: string;
}

export interface MindmapTreeNode {
  id: string;
  label: string;
  description: string;
  /** Index of the parent node (`null` for roots). */
  parent: number | null;
  /** Depth from the root (0-based). */
  depth: number;
  children: number[];
}

export interface MindmapTree {
  nodes: MindmapTreeNode[];
  roots: number[];
  index: Map<string, number>;
  maxDepth: number;
}

/** Reads the normalized `nodes` prop into the input shape used by the builder. */
export function readMindmapNodes(props: Record<string, GenUIValue> | undefined): MindmapNodeInput[] {
  return propObjectArray(props, 'nodes').flatMap((node) => {
    const id = propString(node, 'id').trim();
    const label = propString(node, 'label').trim();
    if (!id || !label) return [];
    const parent = propString(node, 'parent').trim();
    const description = propString(node, 'description').trim();
    return [{ id, label, parent: parent || undefined, description: description || undefined }];
  });
}

/** Builds the resolved forest from a flat node list. */
export function buildMindmap(nodes: MindmapNodeInput[], rootId?: string): MindmapTree {
  const index = new Map<string, number>();
  const records: MindmapNodeInput[] = [];
  for (const node of nodes) {
    const id = node.id.trim();
    if (!id || index.has(id)) continue;
    index.set(id, records.length);
    records.push({ id, label: node.label, parent: node.parent, description: node.description });
  }

  const parentOf: (number | null)[] = [];
  for (let position = 0; position < records.length; position += 1) {
    const parentId = (records[position].parent ?? '').trim();
    let parent = parentId ? index.get(parentId) ?? null : null;
    if (parent === position) parent = null;
    if (parent !== null) {
      // Reject a link that would close a cycle through already resolved links.
      let cursor: number | null = parent;
      let guard = 0;
      while (cursor !== null && guard <= records.length) {
        if (cursor === position) {
          parent = null;
          break;
        }
        cursor = parentOf[cursor] ?? null;
        guard += 1;
      }
    }
    parentOf.push(parent);
  }

  const explicitRoot = rootId?.trim() ? index.get(rootId.trim()) : undefined;
  if (explicitRoot !== undefined) parentOf[explicitRoot] = null;

  const children: number[][] = records.map(() => []);
  const roots: number[] = [];
  for (let position = 0; position < records.length; position += 1) {
    const parent = parentOf[position];
    if (parent === null) roots.push(position);
    else children[parent].push(position);
  }

  const depth = records.map(() => -1);
  const queue: number[] = [];
  for (const root of roots) {
    depth[root] = 0;
    queue.push(root);
  }
  let maxDepth = 0;
  for (let cursor = 0; cursor < queue.length; cursor += 1) {
    const current = queue[cursor];
    for (const child of children[current]) {
      depth[child] = depth[current] + 1;
      maxDepth = Math.max(maxDepth, depth[child]);
      queue.push(child);
    }
  }

  // Defensive: a node that ended up unreachable is promoted to root.
  for (let position = 0; position < records.length; position += 1) {
    if (depth[position] >= 0) continue;
    parentOf[position] = null;
    depth[position] = 0;
    roots.push(position);
  }

  return {
    index,
    roots,
    maxDepth,
    nodes: records.map((record, position) => ({
      id: record.id,
      label: record.label,
      description: record.description ?? '',
      parent: parentOf[position],
      depth: depth[position],
      children: children[position],
    })),
  };
}
