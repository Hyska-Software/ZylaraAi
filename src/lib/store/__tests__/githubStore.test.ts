import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  githubAccount: vi.fn(),
  githubSetToken: vi.fn(),
  githubClearToken: vi.fn(),
  githubConnection: vi.fn(),
  githubLabels: vi.fn(),
  githubIssueTimeline: vi.fn(),
}));

vi.mock('@/lib/api', () => ({ api: mocks }));

import type { GitHubAccount, GitHubConnectionView } from '../../types';
import { useGitHubStore } from '../githubStore';

const account: GitHubAccount = {
  authenticated: true,
  login: 'octocat',
  source: 'settings',
  scopes: ['repo'],
};

const connection: GitHubConnectionView = {
  account,
  repo: {
    host: 'github.com',
    owner: 'o',
    name: 'r',
    fullName: 'o/r',
    htmlUrl: 'https://github.com/o/r',
    defaultBranch: 'main',
    canPush: true,
    graphql: true,
  },
  message: null,
};

beforeEach(() => {
  vi.clearAllMocks();
  useGitHubStore.setState({
    account: { data: null, loading: false, error: null },
    accountLoadedAt: null,
    connections: {},
    pullRequests: {},
    pullRequestDetails: {},
    pullRequestFiles: {},
    pullRequestCommits: {},
    issues: {},
    issueDetails: {},
    issueTimelines: {},
    metas: {},
    labels: {},
    cacheEpoch: 0,
  });
});

describe('githubStore', () => {
  it('invalida apenas as listas do workspace alterado', () => {
    useGitHubStore.setState({
      pullRequests: {
        'ws-1\u0000{"page":1}': { data: null, loading: false, error: null },
        'ws-2\u0000{"page":1}': { data: null, loading: false, error: null },
      },
      issues: {
        'ws-1\u0000{"page":1}': { data: null, loading: false, error: null },
        'ws-2\u0000{"page":1}': { data: null, loading: false, error: null },
      },
    });

    useGitHubStore.getState().invalidateLists('ws-1');

    expect(Object.keys(useGitHubStore.getState().pullRequests)).toEqual(['ws-2\u0000{"page":1}']);
    expect(Object.keys(useGitHubStore.getState().issues)).toEqual(['ws-2\u0000{"page":1}']);
  });

  it('sonda a conta uma única vez enquanto a resposta está fresca', async () => {
    mocks.githubAccount.mockResolvedValue(account);

    await useGitHubStore.getState().loadAccount();
    await useGitHubStore.getState().loadAccount();

    expect(mocks.githubAccount).toHaveBeenCalledTimes(1);
    expect(useGitHubStore.getState().account.data).toEqual(account);
  });

  it('refresh força uma nova sondagem mesmo com a conta em cache', async () => {
    mocks.githubAccount.mockResolvedValue(account);

    await useGitHubStore.getState().loadAccount();
    await useGitHubStore.getState().loadAccount({ refresh: true });

    expect(mocks.githubAccount).toHaveBeenCalledTimes(2);
  });

  it('duas sondagens concorrentes compartilham a mesma chamada', async () => {
    mocks.githubAccount.mockResolvedValue(account);

    await Promise.all([
      useGitHubStore.getState().loadAccount(),
      useGitHubStore.getState().loadAccount(),
    ]);

    expect(mocks.githubAccount).toHaveBeenCalledTimes(1);
  });

  it('carrega os labels do repositório uma vez por workspace', async () => {
    const labels = [{ name: 'bug', color: 'd73a4a' }];
    mocks.githubLabels.mockResolvedValue(labels);

    await useGitHubStore.getState().loadLabels('ws-1');
    await useGitHubStore.getState().loadLabels('ws-1');

    expect(mocks.githubLabels).toHaveBeenCalledTimes(1);
    expect(mocks.githubLabels).toHaveBeenCalledWith('ws-1');
    expect(useGitHubStore.getState().labels['ws-1'].data).toEqual(labels);

    await useGitHubStore.getState().loadLabels('ws-1', { refresh: true });
    expect(mocks.githubLabels).toHaveBeenCalledTimes(2);
  });

  it('carrega a timeline da issue uma vez por item', async () => {
    const timeline = { events: [], linkedPulls: [], truncated: false };
    mocks.githubIssueTimeline.mockResolvedValue(timeline);

    await useGitHubStore.getState().loadIssueTimeline('ws-1', 9);
    await useGitHubStore.getState().loadIssueTimeline('ws-1', 9);

    expect(mocks.githubIssueTimeline).toHaveBeenCalledTimes(1);
    expect(mocks.githubIssueTimeline).toHaveBeenCalledWith('ws-1', 9);
    expect(useGitHubStore.getState().issueTimelines['ws-1\u00009'].data).toEqual(timeline);

    await useGitHubStore.getState().loadIssueTimeline('ws-1', 9, { refresh: true });
    expect(mocks.githubIssueTimeline).toHaveBeenCalledTimes(2);
  });

  it('conectar outra conta descarta caches e recarrega as conexões abertas', async () => {
    mocks.githubSetToken.mockResolvedValue(account);
    mocks.githubConnection.mockResolvedValue(connection);
    useGitHubStore.setState({
      connections: {
        'ws-1': { data: connection, loading: false, error: null },
        'ws-2': { data: connection, loading: false, error: null },
      },
      pullRequests: { 'ws-1\u0000{}': { data: null, loading: false, error: null } },
      issueDetails: { 'ws-1\u00000': { data: null, loading: false, error: null } },
      metas: { 'ws-1': { data: null, loading: false, error: null } },
    });

    await useGitHubStore.getState().connect('ghp_token', 'ws-1');

    const state = useGitHubStore.getState();
    expect(mocks.githubSetToken).toHaveBeenCalledWith('ghp_token', 'ws-1');
    expect(state.account.data).toEqual(account);
    expect(state.pullRequests).toEqual({});
    expect(state.issueDetails).toEqual({});
    expect(state.metas).toEqual({});
    expect(mocks.githubConnection).toHaveBeenCalledTimes(2);
    expect(state.connections['ws-1'].data).toEqual(connection);
    expect(state.connections['ws-2'].data).toEqual(connection);
  });
});
