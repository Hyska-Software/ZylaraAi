// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const mocks = vi.hoisted(() => ({
  githubAccount: vi.fn(),
  githubConnection: vi.fn(),
  githubListIssues: vi.fn(),
  githubLabels: vi.fn(),
  githubAssignableUsers: vi.fn(),
  githubMilestones: vi.fn(),
  githubBranches: vi.fn(),
  githubCreateIssue: vi.fn(),
}));

vi.mock('@/lib/api', () => ({ api: mocks }));

import { useGitHubStore, useUiStore } from '@/lib/store';
import type { GitHubIssueSummary } from '@/lib/types';
import { GitHubIssuesView } from './GitHubIssuesView';
import { chooseSelectOption } from '@/components/ui/select.testing';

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

function issue(overrides: Partial<GitHubIssueSummary> = {}): GitHubIssueSummary {
  return {
    number: 9,
    title: 'Crash when opening the Changes tab',
    state: 'open',
    stateReason: null,
    author: { login: 'reporter' },
    createdAt: '2026-11-03T09:00:00Z',
    updatedAt: '2026-11-04T09:00:00Z',
    comments: 1,
    labels: [{ name: 'bug', color: 'd73a4a' }],
    assignees: [{ login: 'octocat' }],
    milestone: 'v1.0',
    htmlUrl: 'https://github.com/o/r/issues/9',
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.githubConnection.mockResolvedValue(connection);
  mocks.githubListIssues.mockResolvedValue({
    items: [issue()],
    page: 1,
    perPage: 30,
    hasNext: false,
  });
  mocks.githubLabels.mockResolvedValue([{ name: 'bug', color: 'd73a4a' }]);
  mocks.githubAssignableUsers.mockResolvedValue([{ login: 'octocat' }]);
  mocks.githubMilestones.mockResolvedValue([
    { number: 1, title: 'v1.0', state: 'open', openIssues: 1, closedIssues: 0 },
  ]);
  mocks.githubBranches.mockResolvedValue(['main']);
  mocks.githubCreateIssue.mockResolvedValue(issue({ number: 10, title: 'New issue' }));

  useUiStore.setState({ codeView: 'session', codeIssueTabs: [], codeIssueTab: null });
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

describe('GitHubIssuesView', () => {
  it('lista as issues e abre a aba do item', async () => {
    const user = userEvent.setup();
    render(<GitHubIssuesView tab={{ workspaceId: 'ws-1' }} />);

    await screen.findByText('Crash when opening the Changes tab');
    await user.click(screen.getByText('Crash when opening the Changes tab'));

    await waitFor(() =>
      expect(useUiStore.getState().codeIssueTab).toEqual({
        workspaceId: 'ws-1',
        number: 9,
        title: 'Crash when opening the Changes tab',
      }),
    );
    expect(useUiStore.getState().codeView).toBe('issue');
  });

  it('ordena e filtra por atribuídas a mim', async () => {
    const user = userEvent.setup();
    render(<GitHubIssuesView tab={{ workspaceId: 'ws-1' }} />);

    await screen.findByText('Crash when opening the Changes tab');
    await chooseSelectOption(
      user,
      screen.getByRole('combobox', { name: 'Ordenar' }),
      'Mais comentados',
    );
    await user.click(screen.getByRole('button', { name: 'Atribuídas a mim' }));

    await waitFor(() =>
      expect(mocks.githubListIssues).toHaveBeenLastCalledWith(
        'ws-1',
        expect.objectContaining({ sort: 'comments', assignee: '@me', page: 1 }),
      ),
    );
  });

  it('filtra pelo motivo do fechamento', async () => {
    const user = userEvent.setup();
    render(<GitHubIssuesView tab={{ workspaceId: 'ws-1' }} />);

    await screen.findByText('Crash when opening the Changes tab');
    await user.click(screen.getByRole('radio', { name: 'Fechados' }));
    await chooseSelectOption(
      user,
      screen.getByRole('combobox', { name: 'Motivo do fechamento' }),
      'Não planejadas',
    );

    await waitFor(() =>
      expect(mocks.githubListIssues).toHaveBeenLastCalledWith(
        'ws-1',
        expect.objectContaining({ state: 'closed', stateReason: 'not_planned', page: 1 }),
      ),
    );
  });

  it('cria a issue com o milestone selecionado', async () => {
    const user = userEvent.setup();
    render(<GitHubIssuesView tab={{ workspaceId: 'ws-1' }} />);

    await screen.findByText('Crash when opening the Changes tab');
    await user.click(screen.getByRole('button', { name: 'Nova issue' }));
    const dialog = await screen.findByRole('dialog', { name: 'Nova issue' });

    await user.type(within(dialog).getByLabelText('Título'), 'New issue');
    await chooseSelectOption(
      user,
      within(dialog).getByRole('combobox', { name: 'Milestone' }),
      'v1.0',
    );
    await user.click(within(dialog).getByRole('button', { name: 'Criar issue' }));

    await waitFor(() =>
      expect(mocks.githubCreateIssue).toHaveBeenCalledWith(
        'ws-1',
        expect.objectContaining({ title: 'New issue', milestone: 1 }),
      ),
    );
  });

  it('renderiza a lista em cartões Clesson e a busca em ui-card', async () => {
    render(<GitHubIssuesView tab={{ workspaceId: 'ws-1' }} />);

    const title = await screen.findByText('Crash when opening the Changes tab');
    const card = title.closest('li');
    expect(card?.className).toContain('ui-card');
    expect(card?.className).toContain('rounded-2xl');
    expect(card?.className).toContain('bg-surface');
    expect(card?.className).toContain('agent-reveal');
    expect(screen.getByLabelText('Buscar por título…').closest('.ui-card')).toBeTruthy();
    expect(document.querySelector('.ui-ambient-canvas')).toBeNull();
  });

  it('mostra vazio e carregamento nas superfícies Clesson', async () => {
    mocks.githubListIssues.mockResolvedValueOnce({
      items: [],
      page: 1,
      perPage: 30,
      hasNext: false,
    });
    const { unmount } = render(<GitHubIssuesView tab={{ workspaceId: 'ws-1' }} />);
    const empty = await screen.findByText('Nenhuma issue');
    expect(empty.closest('.ui-info-card')).toBeTruthy();
    unmount();

    useGitHubStore.setState({ issues: {}, connections: {} });
    mocks.githubListIssues.mockReturnValueOnce(new Promise(() => undefined));
    const { container } = render(<GitHubIssuesView tab={{ workspaceId: 'ws-1' }} />);
    await screen.findByText('Carregando do GitHub…');
    expect(container.querySelectorAll('.agent-skeleton').length).toBeGreaterThan(0);
  });
});
