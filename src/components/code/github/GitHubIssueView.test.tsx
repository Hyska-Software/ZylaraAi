// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const mocks = vi.hoisted(() => ({
  githubAccount: vi.fn(),
  githubConnection: vi.fn(),
  githubIssue: vi.fn(),
  githubIssueTimeline: vi.fn(),
  githubLabels: vi.fn(),
  githubAssignableUsers: vi.fn(),
  githubMilestones: vi.fn(),
  githubBranches: vi.fn(),
  githubSetIssueLocked: vi.fn(),
  githubUpdateIssue: vi.fn(),
}));
const externalMocks = vi.hoisted(() => ({ openExternalUrl: vi.fn() }));

vi.mock('@/lib/api', () => ({ api: mocks }));
vi.mock('@/components/chat/external', () => externalMocks);

import { useGitHubStore, useUiStore } from '@/lib/store';
import type { GitHubIssueDetail, GitHubIssueTimeline } from '@/lib/types';
import { GitHubIssueView } from './GitHubIssueView';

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

function detail(overrides: Partial<GitHubIssueDetail> = {}): GitHubIssueDetail {
  return {
    summary: {
      number: 9,
      title: 'Crash when opening the Changes tab',
      state: 'open',
      stateReason: null,
      author: { login: 'reporter' },
      createdAt: '2026-11-03T09:00:00Z',
      updatedAt: '2026-11-04T09:00:00Z',
      comments: 0,
      labels: [],
      assignees: [],
      milestone: null,
      htmlUrl: 'https://github.com/o/r/issues/9',
    },
    body: '',
    locked: false,
    closedAt: null,
    milestone: null,
    comments: [],
    ...overrides,
  };
}

function timeline(overrides: Partial<GitHubIssueTimeline> = {}): GitHubIssueTimeline {
  return {
    events: [
      {
        id: '1',
        kind: 'labeled',
        actor: { login: 'maintainer' },
        createdAt: '2026-11-03T10:00:00Z',
        label: 'bug',
      },
      {
        id: '2',
        kind: 'assigned',
        actor: { login: 'maintainer' },
        createdAt: '2026-11-03T10:10:00Z',
        assignee: 'octocat',
      },
      {
        id: '3',
        kind: 'cross-referenced',
        actor: { login: 'octocat' },
        createdAt: '2026-11-03T11:00:00Z',
        reference: {
          number: 42,
          title: 'Fix crash on startup',
          state: 'open',
          draft: false,
          merged: false,
          pullRequest: true,
          htmlUrl: 'https://github.com/Hyska-Software/ZylaraAi/pull/42',
          sameRepository: true,
        },
      },
      {
        id: '4',
        kind: 'referenced',
        actor: { login: 'octocat' },
        createdAt: '2026-11-03T12:00:00Z',
        commitSha: 'abc123def',
      },
      {
        id: '5',
        kind: 'renamed',
        actor: { login: 'maintainer' },
        createdAt: '2026-11-03T13:00:00Z',
        renameFrom: 'Crash',
        renameTo: 'Crash when opening the Changes tab',
      },
    ],
    linkedPulls: [
      {
        number: 42,
        title: 'Fix crash on startup',
        state: 'open',
        draft: false,
        merged: false,
        pullRequest: true,
        htmlUrl: 'https://github.com/Hyska-Software/ZylaraAi/pull/42',
        sameRepository: true,
      },
    ],
    truncated: true,
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.githubConnection.mockResolvedValue(connection);
  mocks.githubIssue.mockResolvedValue(detail());
  mocks.githubIssueTimeline.mockResolvedValue(timeline());
  mocks.githubLabels.mockResolvedValue([{ name: 'bug', color: 'd73a4a' }]);
  mocks.githubAssignableUsers.mockResolvedValue([{ login: 'octocat' }]);
  mocks.githubMilestones.mockResolvedValue([
    { number: 1, title: 'v1.0', state: 'open', openIssues: 1, closedIssues: 0 },
  ]);
  mocks.githubBranches.mockResolvedValue(['main']);
  mocks.githubSetIssueLocked.mockResolvedValue(undefined);
  mocks.githubUpdateIssue.mockResolvedValue(detail().summary);

  useUiStore.setState({
    codeView: 'session',
    codeIssueTabs: [],
    codeIssueTab: null,
    codePullRequestTabs: [],
    codePullRequestTab: null,
  });
  useGitHubStore.setState({
    account: { data: connection.account, loading: false, error: null },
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

afterEach(cleanup);

function renderView() {
  return render(
    <GitHubIssueView tab={{ workspaceId: 'ws-1', number: 9, title: 'Crash' }} />,
  );
}

describe('GitHubIssueView', () => {
  it('mostra pull requests vinculados e abre a aba do PR', async () => {
    const user = userEvent.setup();
    renderView();

    await screen.findByRole('heading', { name: /Crash when opening the Changes tab/ });
    expect(screen.getByText('Pull requests vinculados')).toBeTruthy();

    await user.click(screen.getByRole('button', { name: /#42 Fix crash on startup/ }));

    await waitFor(() =>
      expect(useUiStore.getState().codePullRequestTab).toEqual({
        workspaceId: 'ws-1',
        number: 42,
        title: 'Fix crash on startup',
      }),
    );
    expect(useUiStore.getState().codeView).toBe('pr');
  });

  it('lista a atividade sem duplicar comentários', async () => {
    const user = userEvent.setup();
    renderView();

    await screen.findByRole('heading', { name: /Crash when opening the Changes tab/ });
    await user.click(screen.getByRole('tab', { name: 'Atividade' }));

    expect(await screen.findByText(/adicionou a label bug/)).toBeTruthy();
    expect(screen.getByText(/atribuiu a octocat/)).toBeTruthy();
    expect(screen.getByText(/mencionou em/)).toBeTruthy();
    expect(screen.getByText(/renomeou a issue/)).toBeTruthy();
    expect(screen.getByText('Atividades mais antigas estão ocultas (limite de páginas)')).toBeTruthy();
  });

  it('bloqueia e desbloqueia a conversa pelo menu', async () => {
    const user = userEvent.setup();
    renderView();

    await screen.findByRole('heading', { name: /Crash when opening the Changes tab/ });
    await user.click(screen.getByRole('button', { name: 'Ações' }));
    const menu = await screen.findByRole('menu');
    await user.click(screen.getByRole('menuitem', { name: 'Bloquear conversa' }));
    void menu;

    await waitFor(() =>
      expect(mocks.githubSetIssueLocked).toHaveBeenCalledWith('ws-1', 9, true),
    );
  });

  it('troca o milestone pelo picker do cabeçalho', async () => {
    const user = userEvent.setup();
    renderView();

    await screen.findByRole('heading', { name: /Crash when opening the Changes tab/ });
    await user.click(await screen.findByRole('button', { name: 'Sem milestone' }));
    await user.click(await screen.findByRole('button', { name: 'v1.0' }));

    await waitFor(() =>
      expect(mocks.githubUpdateIssue).toHaveBeenCalledWith('ws-1', 9, {
        milestone: 1,
        clearMilestone: false,
      }),
    );
  });

  it('aplica as superfícies Clesson no cabeçalho, abas e conversa', async () => {
    renderView();

    const heading = await screen.findByRole('heading', {
      name: /Crash when opening the Changes tab/,
    });
    expect(heading.closest('.ui-card')).toBeTruthy();

    const tablist = screen.getByRole('tablist');
    expect(tablist.className).toContain('ui-tabs-list');
    expect(screen.getByRole('tab', { name: 'Conversa' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Atividade' })).toBeTruthy();

    expect(screen.getByText('Sem descrição').closest('.ui-card')).toBeTruthy();
    expect(document.querySelector('.ui-ambient-canvas')).toBeNull();
  });

  it('mostra a atividade em uma lista Clesson com truncamento em info-card', async () => {
    const user = userEvent.setup();
    renderView();

    await screen.findByRole('heading', { name: /Crash when opening the Changes tab/ });
    await user.click(screen.getByRole('tab', { name: 'Atividade' }));

    const event = await screen.findByText(/adicionou a label bug/);
    expect(event.closest('ul')?.className).toContain('ui-info-card');
    expect(screen.getByText('Atividades mais antigas estão ocultas (limite de páginas)').closest('.ui-info-card')).toBeTruthy();
  });

  it('renderiza falhas de carregamento no alerta info-card', async () => {
    mocks.githubIssue.mockRejectedValue(new Error('falhou ao carregar'));
    renderView();

    const alert = await screen.findByRole('alert');
    expect(alert.className).toContain('ui-info-card');
    expect(within(alert).getByText(/falhou ao carregar/)).toBeTruthy();
  });
});
