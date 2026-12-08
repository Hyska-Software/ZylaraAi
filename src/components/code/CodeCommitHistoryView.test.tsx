// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { WorkspaceCommitDetail, WorkspaceGitGraphCommit } from '@/lib/types';

const mocks = vi.hoisted(() => ({
  gitLogGraph: vi.fn(),
  gitCommitDetail: vi.fn(),
  gitBranches: vi.fn(),
  gitCreateBranch: vi.fn(),
}));
vi.mock('@/lib/api', () => ({ api: mocks }));

import { CodeCommitHistoryView } from './CodeCommitHistoryView';

const FULL_HASH = 'abcdef1234567890abcdef1234567890abcdef12';

function commit(overrides: Partial<WorkspaceGitGraphCommit> = {}): WorkspaceGitGraphCommit {
  return {
    hash: FULL_HASH,
    parents: [],
    refs: [],
    subject: 'Corrige a listagem do workspace',
    author: 'Zylara Agent',
    date: '2026-10-27T17:00:00-03:00',
    ...overrides,
  };
}

function detail(overrides: Partial<WorkspaceCommitDetail> = {}): WorkspaceCommitDetail {
  return {
    hash: FULL_HASH,
    author: 'Zylara Agent',
    email: 'agent@zylara.local',
    date: '2026-10-27T17:00:00-03:00',
    subject: 'Corrige a listagem do workspace',
    body: 'Corpo do commit.',
    files: [
      {
        path: 'src/app.ts',
        status: 'M',
        added: 2,
        removed: 1,
        binary: false,
        diff: '@@ -1,2 +1,3 @@\n-const a = 1;\n+const a = 2;\n+export {};',
      },
      {
        path: 'novo.txt',
        status: 'A',
        added: 1,
        removed: 0,
        binary: false,
        diff: '@@ -0,0 +1 @@\n+ola',
      },
    ],
    truncated: false,
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.gitLogGraph.mockResolvedValue([commit()]);
  mocks.gitCommitDetail.mockResolvedValue(detail());
  mocks.gitBranches.mockResolvedValue({
    current: 'main',
    branches: ['main'],
    all: [{ name: 'main', local: true, current: true, ahead: 0, behind: 0 }],
  });
  mocks.gitCreateBranch.mockResolvedValue({ isRepo: true, staged: [], unstaged: [], untracked: [], conflicted: [] });
});

afterEach(cleanup);

describe('CodeCommitHistoryView', () => {
  it('lista os commits e abre um commit ao clicar', async () => {
    const onSelect = vi.fn();
    render(<CodeCommitHistoryView target={{ workspaceId: 'ws-1', revision: null }} onSelect={onSelect} />);

    expect(await screen.findByText('Corrige a listagem do workspace')).toBeTruthy();
    expect(mocks.gitLogGraph).toHaveBeenCalledWith('ws-1', '__all__', 100);
    expect(screen.getByText('abcdef1')).toBeTruthy();
    fireEvent.click(screen.getByText('Corrige a listagem do workspace'));

    expect(onSelect).toHaveBeenCalledWith(FULL_HASH);
  });

  it('mostra estado vazio quando não há commits', async () => {
    mocks.gitLogGraph.mockResolvedValue([]);
    render(<CodeCommitHistoryView target={{ workspaceId: 'ws-1', revision: null }} onSelect={() => undefined} />);

    expect(await screen.findByText('Nenhum commit ainda')).toBeTruthy();
  });

  it('filtra por texto e alterna para a visualização em grafo', async () => {
    mocks.gitLogGraph.mockResolvedValue([
      commit({ hash: FULL_HASH, subject: 'Add feature', author: 'Ana', parents: ['1111111111111111'] }),
      commit({ hash: '1111111111111111', subject: 'Fix bug', author: 'Bob' }),
    ]);
    render(<CodeCommitHistoryView target={{ workspaceId: 'ws-1', revision: null }} onSelect={() => undefined} />);

    expect(await screen.findByText('Add feature')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Buscar commits'), { target: { value: 'bug' } });
    expect(screen.queryByText('Add feature')).toBeNull();
    expect(screen.getByText('Fix bug')).toBeTruthy();

    fireEvent.click(screen.getByRole('radio', { name: 'Grafo' }));
    expect(screen.getByRole('list', { name: 'Grafo de commits do workspace' })).toBeTruthy();
    expect(screen.getByText('Fix bug')).toBeTruthy();
  });

  it('carrega todas as branches por padrão e mostra no grafo commits de outras branches', async () => {
    mocks.gitLogGraph.mockResolvedValue([
      commit({ hash: FULL_HASH, subject: 'Main commit', refs: ['HEAD', 'main'] }),
      commit({ hash: '1111111111111111', subject: 'Feature commit', refs: ['feature'] }),
    ]);
    render(<CodeCommitHistoryView target={{ workspaceId: 'ws-1', revision: null }} onSelect={() => undefined} />);

    expect(await screen.findByText('Main commit')).toBeTruthy();
    expect(mocks.gitLogGraph).toHaveBeenCalledWith('ws-1', '__all__', 100);
    expect(within(screen.getByRole('button', { name: 'Revisão' })).getByText('Todas as branches')).toBeTruthy();
    expect(screen.queryByText('__all__')).toBeNull();

    fireEvent.click(screen.getByRole('radio', { name: 'Grafo' }));
    const graph = screen.getByRole('list', { name: 'Grafo de commits do workspace' });
    expect(within(graph).getByText('Main commit')).toBeTruthy();
    expect(within(graph).getByText('Feature commit')).toBeTruthy();
    expect(within(graph).getByText('feature')).toBeTruthy();
  });

  it('respeita a escolha explícita de HEAD ou de uma branch ao filtrar o histórico', async () => {
    mocks.gitBranches.mockResolvedValue({
      current: 'main',
      branches: ['main', 'feature'],
      all: [
        { name: 'main', local: true, current: true, ahead: 0, behind: 0 },
        { name: 'feature', local: true, current: false, ahead: 0, behind: 0 },
      ],
    });
    const user = userEvent.setup();
    render(<CodeCommitHistoryView target={{ workspaceId: 'ws-1', revision: null }} onSelect={() => undefined} />);
    expect(await screen.findByText('Corrige a listagem do workspace')).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Revisão' }));
    await user.click(await screen.findByRole('menuitemradio', { name: 'Branch atual (HEAD)' }));
    await waitFor(() => expect(mocks.gitLogGraph).toHaveBeenLastCalledWith('ws-1', null, 100));

    await user.click(screen.getByRole('button', { name: 'Revisão' }));
    await user.click(await screen.findByRole('menuitemradio', { name: 'feature' }));
    await waitFor(() => expect(mocks.gitLogGraph).toHaveBeenLastCalledWith('ws-1', 'feature', 100));
  });

  it('filtra por autor e recarrega a lista', async () => {
    mocks.gitLogGraph.mockResolvedValue([
      commit({ subject: 'Add feature', author: 'Ana' }),
      commit({ hash: '1111111111111111', subject: 'Fix bug', author: 'Bob' }),
    ]);
    render(<CodeCommitHistoryView target={{ workspaceId: 'ws-1', revision: null }} onSelect={() => undefined} />);

    expect(await screen.findByText('Add feature')).toBeTruthy();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Filtrar commits' }));
    await user.click(await screen.findByRole('menuitemcheckbox', { name: 'Bob' }));
    expect(screen.queryByText('Add feature')).toBeNull();
    expect(screen.getByText('Fix bug')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Atualizar commits' }));
    await waitFor(() => expect(mocks.gitLogGraph).toHaveBeenCalledTimes(2));
  });

  it('abre um commit com metadados, arquivos e diff completo', async () => {
    const onSelect = vi.fn();
    render(
      <CodeCommitHistoryView
        target={{ workspaceId: 'ws-1', revision: FULL_HASH }}
        onSelect={onSelect}
      />,
    );

    expect(await screen.findByText('Corrige a listagem do workspace')).toBeTruthy();
    expect(mocks.gitCommitDetail).toHaveBeenCalledWith('ws-1', FULL_HASH);
    expect(screen.getByText(/Zylara Agent · agent@zylara\.local/)).toBeTruthy();
    expect(screen.getByText('Corpo do commit.')).toBeTruthy();

    expect(screen.getByRole('group', { name: 'Diff de src/app.ts' })).toBeTruthy();

    fireEvent.click(screen.getByText('novo.txt'));
    await waitFor(() =>
      expect(screen.getByRole('group', { name: 'Diff de novo.txt' })).toBeTruthy(),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Recolher diffs' }));
    expect(screen.queryByRole('group', { name: 'Diff de src/app.ts' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Abrir diff' }));
    expect(screen.getByRole('group', { name: 'Diff de src/app.ts' })).toBeTruthy();
    expect(screen.getByRole('group', { name: 'Diff de novo.txt' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Voltar aos commits' }));
    expect(onSelect).toHaveBeenCalledWith(null);
  });

  it('cria uma branch no commit sem reescrever o histórico', async () => {
    render(
      <CodeCommitHistoryView
        target={{ workspaceId: 'ws-1', revision: FULL_HASH }}
        onSelect={() => undefined}
      />,
    );

    expect(await screen.findByText('Corpo do commit.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Criar branch a partir do commit' }));
    fireEvent.change(await screen.findByLabelText('Nome da branch'), { target: { value: 'feat/minha-branch' } });
    fireEvent.click(screen.getByRole('button', { name: 'Criar e alternar' }));

    await waitFor(() =>
      expect(mocks.gitCreateBranch).toHaveBeenCalledWith('ws-1', 'feat/minha-branch', FULL_HASH),
    );
  });

  it('mostra erro honesto ao falhar o carregamento do commit', async () => {
    mocks.gitCommitDetail.mockRejectedValueOnce('revisão inválida');
    render(
      <CodeCommitHistoryView
        target={{ workspaceId: 'ws-1', revision: FULL_HASH }}
        onSelect={() => undefined}
      />,
    );

    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByText(/revisão inválida/)).toBeTruthy();
  });
});

describe('CodeCommitHistoryView — commit longo rolável', () => {
  it('mantém metadados e arquivos no mesmo contêiner rolável (mensagem longa não trava)', async () => {
    const longBody = Array.from({ length: 80 }, (_, index) => `linha ${index + 1} da mensagem`).join('\n');
    const files = Array.from({ length: 12 }, (_, index) => ({
      path: `src/arquivo-${index}.ts`,
      status: 'M',
      added: 1,
      removed: 1,
      binary: false,
      diff: '@@ -1 +1 @@\n-antigo\n+novo',
    }));
    mocks.gitCommitDetail.mockResolvedValue(
      detail({ body: longBody, files }),
    );

    render(
      <CodeCommitHistoryView
        target={{ workspaceId: 'ws-1', revision: FULL_HASH }}
        onSelect={() => undefined}
      />,
    );

    const scrollArea = await screen.findByRole('region', { name: 'Detalhes do commit' });
    expect(scrollArea.className).toContain('overflow-y-auto');
    expect(scrollArea.textContent).toContain('Corrige a listagem do workspace');
    expect(scrollArea.textContent).toContain('linha 80 da mensagem');
    const fileRow = within(scrollArea).getByText('src/arquivo-5.ts');
    expect(fileRow.closest('section')).toBeTruthy();

    const body = within(scrollArea).getByText(/linha 80 da mensagem/);
    expect(body.className).toContain('max-h-40');
    expect(body.className).toContain('overflow-y-auto');
    expect(body.className).not.toContain('bg-');
  });
});
