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
