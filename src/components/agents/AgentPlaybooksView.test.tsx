// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const mocks = vi.hoisted(() => ({
  listAgentPlaybooks: vi.fn(),
  listAgentPlaybookRuns: vi.fn(),
  createAgentPlaybook: vi.fn(),
  startAgentPlaybook: vi.fn(),
  deleteAgentPlaybook: vi.fn(),
}));

vi.mock('@/lib/api', () => ({ api: mocks }));
vi.mock('sonner', () => ({
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() }),
}));

import { AgentPlaybooksView } from './AgentPlaybooksView';

beforeEach(() => {
  vi.clearAllMocks();
  mocks.listAgentPlaybooks.mockResolvedValue([
    {
      id: 'pb-1',
      ownerAgentId: 'agent-1',
      title: 'Entrega trimestral',
      description: '',
      stepsJson: JSON.stringify([
        { id: 's1', prompt: 'Pesquisar', gate: false },
        { id: 's2', prompt: 'Revisar', gate: true },
      ]),
      createdAt: 1,
      updatedAt: 1,
    },
  ]);
  mocks.listAgentPlaybookRuns.mockResolvedValue([]);
  mocks.createAgentPlaybook.mockResolvedValue({ id: 'pb-2' });
  mocks.startAgentPlaybook.mockResolvedValue({ id: 'run-1' });
  mocks.deleteAgentPlaybook.mockResolvedValue(undefined);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('AgentPlaybooksView', () => {
  it('lists playbooks and starts a run', async () => {
    render(<AgentPlaybooksView agentId="agent-1" />);
    expect(await screen.findByText('Entrega trimestral')).toBeTruthy();
    expect(screen.getByText('2 etapas')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Executar' }));
    await waitFor(() => expect(mocks.startAgentPlaybook).toHaveBeenCalledWith('pb-1'));
  });

  it('usa seção Clesson, linha tonal e exclusão acessível', async () => {
    render(<AgentPlaybooksView agentId="agent-1" />);

    expect(await screen.findByText('Entrega trimestral')).toBeTruthy();
    const section = screen.getByRole('heading', { name: 'Playbooks' }).closest('section');
    expect(section?.className).toContain('ui-card');
    expect(section?.className).toContain('rounded-2xl');
    expect(section?.className).toContain('bg-surface');

    const row = screen.getByText('Entrega trimestral').closest('li');
    expect(row?.className).toContain('rounded-xl');
    expect(row?.className).toContain('bg-surface/60');
    expect(row?.className).not.toContain('agent-frame');
    expect(screen.getByRole('button', { name: 'Excluir' })).toBeTruthy();
  });

  it('mostra estado vazio quando o agente não tem playbooks', async () => {
    mocks.listAgentPlaybooks.mockResolvedValue([]);

    render(<AgentPlaybooksView agentId="agent-1" />);

    const empty = await screen.findByText('Nenhum playbook para este agente ainda.');
    expect(empty.className).toContain('rounded-xl');
    expect(empty.className).toContain('bg-surface/60');
  });

  it('mostra erro de carga em poço de perigo', async () => {
    mocks.listAgentPlaybooks.mockRejectedValue(new Error('backend offline'));

    render(<AgentPlaybooksView agentId="agent-1" />);

    const alert = await screen.findByRole('alert');
    expect(alert.className).toContain('rounded-xl');
    expect(alert.className).toContain('bg-danger-soft/70');
    expect(alert.className).toContain('ring-1');
    expect(alert.textContent).toContain('backend offline');
  });

  it('creates a playbook from one step per line, with ! gates', async () => {
    render(<AgentPlaybooksView agentId="agent-1" />);
    fireEvent.click(screen.getByRole('button', { name: /Novo playbook/ }));
    expect(screen.getByRole('dialog', { name: 'Novo playbook' })).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Título'), { target: { value: 'Novo fluxo' } });
    fireEvent.change(screen.getByLabelText('Etapas'), {
      target: { value: 'Pesquisar\n!Revisar' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar playbook' }));
    await waitFor(() =>
      expect(mocks.createAgentPlaybook).toHaveBeenCalledWith('agent-1', {
        title: 'Novo fluxo',
        description: '',
        stepsJson: JSON.stringify([
          { id: 'step-1', prompt: 'Pesquisar', gate: false },
          { id: 'step-2', prompt: 'Revisar', gate: true },
        ]),
      }),
    );
  });
});
