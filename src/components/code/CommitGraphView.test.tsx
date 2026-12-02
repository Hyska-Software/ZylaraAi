// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

import { buildGitGraph } from '@/lib/gitGraph';
import type { WorkspaceGitGraphCommit } from '@/lib/types';
import { CommitGraphView } from './CommitGraphView';

function commit(
  hash: string,
  parents: string[],
  refs: string[] = [],
  subject = `Commit ${hash}`,
): WorkspaceGitGraphCommit {
  return { hash, parents, refs, subject, author: 'Ana', date: '2026-10-27T17:00:00-03:00' };
}

const commits = [
  commit('abcdef1234567890', ['1111111111111111'], ['HEAD', 'main'], 'Merge feature'),
  commit('1111111111111111', ['2222222222222222'], [], 'Base'),
];

afterEach(cleanup);

describe('CommitGraphView', () => {
  it('renders lanes, connectors, ref badges and selects a commit', () => {
    const onSelect = vi.fn();
    const layout = buildGitGraph(commits);
    const { container } = render(
      <CommitGraphView rows={layout.rows} laneCount={layout.laneCount} onSelect={onSelect} />,
    );

    expect(screen.getByRole('list', { name: 'Grafo de commits do workspace' })).toBeTruthy();
    expect(screen.getByText('Merge feature')).toBeTruthy();
    expect(screen.getByText('HEAD')).toBeTruthy();
    expect(screen.getByText('main')).toBeTruthy();
    // Rails are decorative and carry the lane color as a Tailwind token.
    const svg = container.querySelector('svg');
    expect(svg?.getAttribute('aria-hidden')).toBeNull();
    expect(svg?.parentElement?.getAttribute('aria-hidden')).toBe('true');
    expect(container.querySelectorAll('svg path').length).toBe(4);
    expect(svg?.querySelector('circle')).toBeTruthy();

    fireEvent.click(screen.getByText('Merge feature'));
    expect(onSelect).toHaveBeenCalledWith('abcdef1234567890');
  });

  it('marks the selected commit', () => {
    const { container } = render(
      <CommitGraphView
        rows={buildGitGraph(commits).rows}
        laneCount={1}
        onSelect={() => undefined}
        selectedHash="1111111111111111"
      />,
    );

    expect(container.querySelectorAll('[aria-current="true"]').length).toBe(1);
  });
});
