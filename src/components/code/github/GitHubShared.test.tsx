// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import {
  GitHubComments,
  GitHubEmptyState,
  GitHubErrorState,
  GitHubLoading,
  GitHubMultiPicker,
} from './GitHubShared';

afterEach(cleanup);

describe('GitHubShared — superfícies Clesson', () => {
  it('renderiza erro, vazio e loading em info-card com skeletons', async () => {
    const user = userEvent.setup();
    const retry = vi.fn();
    const { rerender, container } = render(
      <GitHubErrorState message="Falhou ao carregar" onRetry={retry} />,
    );

    const alert = screen.getByRole('alert');
    expect(alert.className).toContain('ui-info-card');
    await user.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    expect(retry).toHaveBeenCalledOnce();

    rerender(<GitHubEmptyState icon="issue" title="Nenhuma issue" description="Descrição" />);
    expect(screen.getByText('Nenhuma issue').closest('.ui-info-card')).toBeTruthy();

    rerender(<GitHubLoading label="Carregando do GitHub…" />);
    expect(screen.getByRole('status').textContent).toContain('Carregando do GitHub…');
    expect(container.querySelectorAll('.agent-skeleton').length).toBeGreaterThan(0);
  });

  it('seleciona opções no picker e aplica o rascunho', async () => {
    const user = userEvent.setup();
    const onApply = vi.fn();
    render(
      <GitHubMultiPicker
        label="Labels"
        emptyLabel="Sem labels"
        options={[
          { value: 'bug', label: 'bug' },
          { value: 'docs', label: 'docs' },
        ]}
        selected={[]}
        onApply={onApply}
      />,
    );

    await user.click(screen.getByRole('button', { name: 'Sem labels' }));
    await user.click(await screen.findByRole('button', { name: 'bug' }));
    await user.click(screen.getByRole('button', { name: 'Aplicar' }));

    expect(onApply).toHaveBeenCalledWith(['bug']);
  });

  it('exibe comentários e composer nas superfícies Clesson e envia o comentário', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    render(
      <GitHubComments
        comments={[
          {
            id: 1,
            author: { login: 'octocat' },
            body: 'Comentário existente',
            createdAt: '2026-11-03T10:00:00Z',
            htmlUrl: null,
            authorAssociation: 'OWNER',
          },
        ]}
        currentLogin="octocat"
        emptyTitle="Nenhum comentário ainda"
        onSubmit={onSubmit}
      />,
    );

    expect(screen.getByText('Comentário existente').closest('li')?.className).toContain(
      'ui-info-card',
    );
    const textarea = screen.getByLabelText('Escreva um comentário…');
    expect(textarea.closest('.ui-composer-card')).toBeTruthy();

    await user.type(textarea, 'Novo comentário');
    await user.click(screen.getByRole('button', { name: 'Comentar' }));

    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith('Novo comentário'));
  });
});
