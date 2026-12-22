// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const mocks = vi.hoisted(() => ({
  githubAccount: vi.fn(),
  githubConnection: vi.fn(),
  githubPullRequest: vi.fn(),
  githubPullRequestFiles: vi.fn(),
  githubPullRequestCommits: vi.fn(),
  githubLabels: vi.fn(),
  githubAssignableUsers: vi.fn(),
  githubMilestones: vi.fn(),
  githubBranches: vi.fn(),
  githubUpdatePullRequestBranch: vi.fn(),
  githubConvertPullRequestToDraft: vi.fn(),
}));
const externalMocks = vi.hoisted(() => ({ openExternalUrl: vi.fn() }));

vi.mock('@/lib/api', () => ({ api: mocks }));
vi.mock('@/components/chat/external', () => externalMocks);

import { useGitHubStore } from '@/lib/store';
import type { GitHubPullRequestDetail } from '@/lib/types';
import { GitHubPullRequestView } from './GitHubPullRequestView';

const connection = {
  account: { authenticated: true, login: 'octocat', source: 'settings', scopes: ['repo'] },
  repo: {
    host: 'github.com',
    owner: 'Hyska-Software',
    name: 'ZylaraAi',
    fullName: 'Hyska-Software/ZylaraAi',
    htmlUrl: 'https://github.com/Hyska-Software/ZylaraAi',
    defaultBranch: 'main',
    canPush: true,
    graphql: true,
  },
  message: null,
};

function detail(overrides: Partial<GitHubPullRequestDetail> = {}): GitHubPullRequestDetail {
  return {
    summary: {
      number: 42,
      title: 'Add GitHub tabs',
      state: 'open',
      draft: false,
      merged: false,
      author: { login: 'octocat' },
      headRef: 'feat/github',
      headSha: 'abc123',
      baseRef: 'main',
      createdAt: '2026-11-01T10:00:00Z',
      updatedAt: '2026-11-02T10:00:00Z',
      comments: 0,
      additions: 10,
      deletions: 2,
      changedFiles: 1,
      labels: [],
      htmlUrl: 'https://github.com/o/r/pull/42',
      crossRepository: false,
    },
    body: '',
    mergeable: true,
    mergeableState: 'clean',
    mergedAt: null,
    mergedBy: null,
    requestedReviewers: [],
    assignees: [],
    milestone: null,
    nodeId: 'PR_1',
    checks: { state: 'failure', total: 2, passed: 1, failed: 1, pending: 0 },
    checkRuns: [
      {
        name: 'build',
        status: 'completed',
        conclusion: 'success',
        detailsUrl: 'https://example.com/build',
        htmlUrl: null,
      },
      {
        name: 'lint',
        status: 'completed',
        conclusion: 'failure',
        detailsUrl: null,
        htmlUrl: null,
      },
    ],
    statuses: [
      { context: 'ci/verify', state: 'success', targetUrl: 'https://example.com/verify' },
    ],
    reviewDecision: 'changes_requested',
    approvedCount: 1,
    changesRequestedCount: 1,
    reviews: [
      { id: 1, author: { login: 'ana' }, state: 'APPROVED', body: '', submittedAt: null },
    ],
    comments: [],
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.githubConnection.mockResolvedValue(connection);
  mocks.githubPullRequest.mockResolvedValue(detail());
  mocks.githubPullRequestFiles.mockResolvedValue({ files: [], truncated: false });
  mocks.githubPullRequestCommits.mockResolvedValue([]);
  mocks.githubLabels.mockResolvedValue([]);
  mocks.githubAssignableUsers.mockResolvedValue([]);
  mocks.githubMilestones.mockResolvedValue([]);
  mocks.githubBranches.mockResolvedValue(['main']);
  mocks.githubUpdatePullRequestBranch.mockResolvedValue(undefined);
  mocks.githubConvertPullRequestToDraft.mockResolvedValue(undefined);

  useGitHubStore.setState({
    account: { data: connection.account, loading: false, error: null },
    connections: {},
    pullRequests: {},
    pullRequestDetails: {},
    pullRequestFiles: {},
    pullRequestCommits: {},
    issues: {},
    issueDetails: {},
    metas: {},
    labels: {},
    cacheEpoch: 0,
  });
});

afterEach(cleanup);

function renderView() {
  return render(
    <GitHubPullRequestView tab={{ workspaceId: 'ws-1', number: 42, title: 'Add GitHub tabs' }} />,
  );
}

describe('GitHubPullRequestView', () => {
  it('lists each check run and status context with its state and details link', async () => {
    const user = userEvent.setup();
    renderView();

    await screen.findByRole('heading', { name: /Add GitHub tabs/ });
    await user.click(screen.getByRole('tab', { name: 'Verificações' }));

    expect(screen.getByText('build')).toBeTruthy();
    expect(screen.getByText('lint')).toBeTruthy();
    expect(screen.getByText('ci/verify')).toBeTruthy();
    // Two rows carry a link (build + ci/verify); the failed run has none.
    const links = screen.getAllByRole('button', { name: 'Detalhes' });
    expect(links).toHaveLength(2);

    await user.click(links[0]);
    expect(externalMocks.openExternalUrl).toHaveBeenCalledWith('https://example.com/build');
  });

  it('shows the review decision with the approval counters', async () => {
    renderView();

    await screen.findByRole('heading', { name: /Add GitHub tabs/ });
    expect(await screen.findByTitle('1 aprovadas · 1 alterações solicitadas')).toBeTruthy();
  });

  it('offers update branch only when the head is behind the base', async () => {
    renderView();
    await screen.findByRole('heading', { name: /Add GitHub tabs/ });
    expect(screen.queryByRole('button', { name: 'Atualizar branch' })).toBeNull();

    cleanup();
    // Drop the cached detail so the second render loads the behind state.
    useGitHubStore.setState({ pullRequestDetails: {} });
    mocks.githubPullRequest.mockResolvedValue(detail({ mergeableState: 'behind' }));
    const user = userEvent.setup();
    renderView();

    const update = await screen.findByRole('button', { name: 'Atualizar branch' });
    await user.click(update);

    await waitFor(() =>
      expect(mocks.githubUpdatePullRequestBranch).toHaveBeenCalledWith('ws-1', 42, 'abc123'),
    );
  });

  it('converts an open pull request to draft through the actions menu', async () => {
    const user = userEvent.setup();
    renderView();

    await screen.findByRole('heading', { name: /Add GitHub tabs/ });
    await user.click(screen.getByRole('button', { name: 'Ações' }));
    const menu = await screen.findByRole('menu');
    await user.click(within(menu).getByRole('menuitem', { name: 'Converter em rascunho' }));

    await waitFor(() =>
      expect(mocks.githubConvertPullRequestToDraft).toHaveBeenCalledWith('ws-1', 'PR_1'),
    );
  });

  it('hides the draft action when the host has no GraphQL', async () => {
    mocks.githubConnection.mockResolvedValue({
      ...connection,
      repo: { ...connection.repo, graphql: false },
    });
    const user = userEvent.setup();
    renderView();

    await screen.findByRole('heading', { name: /Add GitHub tabs/ });
    await user.click(screen.getByRole('button', { name: 'Ações' }));
    const menu = await screen.findByRole('menu');

    expect(within(menu).queryByRole('menuitem', { name: 'Converter em rascunho' })).toBeNull();
  });

  it('aplica as superfícies Clesson no cabeçalho, abas, merge e checks', async () => {
    const user = userEvent.setup();
    renderView();

    const heading = await screen.findByRole('heading', { name: /Add GitHub tabs/ });
    expect(heading.closest('.ui-card')).toBeTruthy();

    const tablist = screen.getByRole('tablist');
    expect(tablist.className).toContain('ui-tabs-list');
    expect(screen.getByRole('tab', { name: 'Conversa' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Arquivos' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Commits' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Verificações' })).toBeTruthy();

    expect(screen.getByRole('button', { name: 'Fazer merge' }).closest('.ui-card')).toBeTruthy();
    expect(screen.getByText('Sem descrição').closest('.ui-card')).toBeTruthy();

    await user.click(screen.getByRole('tab', { name: 'Verificações' }));
    const summary = await screen.findByText('1 ok · 1 falhas · 0 pendentes');
    expect(summary.closest('.ui-info-card')).toBeTruthy();
    expect(document.querySelector('.ui-ambient-canvas')).toBeNull();
  });
});
