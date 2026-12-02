/**
 * Pure lane layout for the commit-history graph.
 *
 * Commits arrive newest-first from `git_log_graph`. The layout assigns one
 * lane per line of history: the first parent inherits the commit's lane,
 * additional parents (merge edges) take the next free lane. A commit that is
 * reached by several children keeps the first lane assigned to it, so lines
 * converge like in VS Code's git graph.
 */

import type { WorkspaceGitGraphCommit } from './types';

/** Colors are Tailwind text tokens; the graph renders SVG with `currentColor`. */
export const GIT_GRAPH_LANE_COLORS = [
  'text-accent',
  'text-success',
  'text-warning',
  'text-danger',
  'text-foreground-muted',
] as const;

/** Bounds the gutter: very long/busy histories fold extra edges into the last lane. */
export const GIT_GRAPH_MAX_LANES = 6;

export interface GitGraphRow {
  commit: WorkspaceGitGraphCommit;
  lane: number;
  /** Lane of each parent, in the same order as `commit.parents`. */
  parentLanes: number[];
  colorIndex: number;
}

export interface GitGraphLayout {
  rows: GitGraphRow[];
  laneCount: number;
}

/** Computes lanes and parent connectors for a newest-first commit list. */
export function buildGitGraph(commits: WorkspaceGitGraphCommit[]): GitGraphLayout {
  const incoming = new Map<string, number>();
  const occupied = new Set<number>();
  const rows: GitGraphRow[] = [];
  let laneCount = 0;

  const freeLane = (): number | null => {
    for (let lane = 0; lane < GIT_GRAPH_MAX_LANES; lane += 1) {
      if (!occupied.has(lane)) return lane;
    }
    return null;
  };

  for (const commit of commits) {
    const assigned = incoming.get(commit.hash);
    const lane = assigned ?? freeLane() ?? 0;
    incoming.delete(commit.hash);
    if (assigned !== undefined) occupied.delete(assigned);
    laneCount = Math.max(laneCount, lane + 1);

    const parentLanes: number[] = [];
    commit.parents.forEach((parent, index) => {
      const existing = incoming.get(parent);
      if (existing !== undefined) {
        parentLanes.push(existing);
        return;
      }
      const next = index === 0 ? lane : freeLane() ?? lane;
      incoming.set(parent, next);
      occupied.add(next);
      laneCount = Math.max(laneCount, next + 1);
      parentLanes.push(next);
    });

    rows.push({
      commit,
      lane,
      parentLanes,
      colorIndex: lane % GIT_GRAPH_LANE_COLORS.length,
    });
  }

  return { rows, laneCount };
}
