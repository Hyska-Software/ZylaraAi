import { describe, expect, it } from 'vitest';

import { buildGitGraph, GIT_GRAPH_MAX_LANES } from './gitGraph';
import type { WorkspaceGitGraphCommit } from './types';

function commit(
  hash: string,
  parents: string[] = [],
  refs: string[] = [],
): WorkspaceGitGraphCommit {
  return { hash, parents, refs, subject: hash, author: 'Test', date: '2026-01-01T00:00:00Z' };
}

describe('buildGitGraph', () => {
  it('keeps a linear history in one lane', () => {
    const { rows, laneCount } = buildGitGraph([
      commit('c', ['b']),
      commit('b', ['a']),
      commit('a'),
    ]);

    expect(laneCount).toBe(1);
    expect(rows.map((row) => row.lane)).toEqual([0, 0, 0]);
    expect(rows.map((row) => row.parentLanes)).toEqual([[0], [0], []]);
  });

  it('opens a second lane for a merged branch and converges on the shared ancestor', () => {
    const { rows, laneCount } = buildGitGraph([
      commit('merge', ['main2', 'feature2'], ['HEAD', 'main']),
      commit('main2', ['root']),
      commit('feature2', ['feature1']),
      commit('feature1', ['root']),
      commit('root'),
    ]);

    expect(laneCount).toBe(2);
    expect(rows.map((row) => row.lane)).toEqual([0, 0, 1, 1, 0]);
    expect(rows[0].parentLanes).toEqual([0, 1]);
    expect(rows[2].parentLanes).toEqual([1]);
    expect(rows[3].parentLanes).toEqual([0]);
    expect(rows[4].parentLanes).toEqual([]);
  });

  it('handles multiple roots and truncated parents without throwing', () => {
    const { rows, laneCount } = buildGitGraph([
      commit('b2', ['missing']),
      commit('b1'),
      commit('a1', ['older']),
    ]);

    expect(laneCount).toBe(2);
    expect(rows[0].parentLanes).toEqual([0]);
    expect(rows[1].parentLanes).toEqual([]);
    expect(rows[2].lane).toBe(1);
  });

  it('bounds the number of lanes for a wide history', () => {
    const commits = [commit('tip', Array.from({ length: 12 }, (_, i) => `p${i}`))];
    const { laneCount } = buildGitGraph(commits);

    expect(laneCount).toBeLessThanOrEqual(GIT_GRAPH_MAX_LANES);
  });
});
