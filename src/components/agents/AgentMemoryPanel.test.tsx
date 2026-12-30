// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const mocks = vi.hoisted(() => ({
  listAgentMemories: vi.fn(),
  createAgentMemory: vi.fn(),
  updateAgentMemory: vi.fn(),
  deleteAgentMemory: vi.fn(),
  clearAgentMemories: vi.fn(),
  listSharedAgentMemories: vi.fn(),
  deleteSharedAgentMemory: vi.fn(),
}));

vi.mock('@/lib/api', () => ({ api: mocks }));
vi.mock('sonner', () => ({
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), info: vi.fn() }),
}));

import { AgentMemoryPanel } from './AgentMemoryPanel';
import { chooseSelectOption } from '@/components/ui/select.testing';

const memory = {
  id: 'm1',
  agentId: 'agent-1',
  kind: 'preference' as const,
  content: 'Prefere respostas curtas.',
  sourceConversationId: null,
  pinned: false,
  createdAt: 1,
  updatedAt: 1,
};

afterEach(() => {
  cleanup();
});

beforeEach(() => {
  vi.clearAllMocks();
  mocks.listAgentMemories.mockResolvedValue([memory]);
  mocks.createAgentMemory.mockResolvedValue({
    ...memory,
    id: 'm2',
    content: 'Trabalha com Rust.',
  });
  mocks.updateAgentMemory.mockResolvedValue({ ...memory, pinned: true });
  mocks.deleteAgentMemory.mockResolvedValue(undefined);
  mocks.clearAgentMemories.mockResolvedValue(1);
  mocks.listSharedAgentMemories.mockResolvedValue([]);
  mocks.deleteSharedAgentMemory.mockResolvedValue(undefined);
});

describe('AgentMemoryPanel', () => {
  it('loads stored memories and creates a new one', async () => {
    render(<AgentMemoryPanel agentId="agent-1" memoryEnabled />);
    expect(await screen.findByText('Prefere respostas curtas.')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Nova memória'), {
      target: { value: 'Trabalha com Rust.' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Adicionar/ }));
    await waitFor(() =>
      expect(mocks.createAgentMemory).toHaveBeenCalledWith('agent-1', {
        kind: 'fact',
        content: 'Trabalha com Rust.',
      }),
    );
    expect(await screen.findByText('Trabalha com Rust.')).toBeTruthy();
  });

  it('toggles a memory pin and removes another', async () => {
    render(<AgentMemoryPanel agentId="agent-1" memoryEnabled />);
    await screen.findByText('Prefere respostas curtas.');
    fireEvent.click(screen.getByRole('button', { name: 'Fixar memória' }));
    await waitFor(() =>
      expect(mocks.updateAgentMemory).toHaveBeenCalledWith('agent-1', 'm1', {
        kind: 'preference',
        content: 'Prefere respostas curtas.',
        pinned: true,
      }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Excluir memória' }));
    await waitFor(() => expect(mocks.deleteAgentMemory).toHaveBeenCalledWith('agent-1', 'm1'));
  });

  it('apaga todas as memórias somente após confirmar no diálogo', async () => {
    render(<AgentMemoryPanel agentId="agent-1" memoryEnabled />);
    await screen.findByText('Prefere respostas curtas.');

    fireEvent.click(screen.getByRole('button', { name: 'Limpar' }));
    const dialog = screen.getByRole('alertdialog');
    expect(within(dialog).getByText('Apagar memórias?')).toBeTruthy();
    expect(within(dialog).getByText('Apagar a memória deste agente?')).toBeTruthy();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(mocks.clearAgentMemories).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Limpar' }));
    fireEvent.click(
      within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Excluir' }),
    );
    await waitFor(() =>
      expect(mocks.clearAgentMemories).toHaveBeenCalledWith('agent-1'),
    );
    expect(await screen.findByText('Nenhuma memória ainda.')).toBeTruthy();
  });

  it('filtra memórias por texto e tipo', async () => {
    mocks.listAgentMemories.mockResolvedValue([
      memory,
      { ...memory, id: 'm2', kind: 'fact', content: 'Trabalha com Rust.' },
    ]);
    render(<AgentMemoryPanel agentId="agent-1" memoryEnabled />);
    await screen.findByText('Prefere respostas curtas.');

    fireEvent.change(screen.getByLabelText('Buscar memórias'), {
      target: { value: 'rust' },
    });
    await waitFor(() => expect(screen.queryByText('Prefere respostas curtas.')).toBeNull());
    expect(screen.getByText('Trabalha com Rust.')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Buscar memórias'), { target: { value: '' } });
    await chooseSelectOption(
      userEvent.setup(),
      screen.getByRole('combobox', { name: 'Filtrar por tipo de memória' }),
      'Preferência',
    );
    expect(screen.getByText('Prefere respostas curtas.')).toBeTruthy();
    expect(screen.queryByText('Trabalha com Rust.')).toBeNull();
  });

  it('explains that memories are preserved while the feature is off', async () => {
    render(<AgentMemoryPanel agentId="agent-1" memoryEnabled={false} />);
    await screen.findByText('Prefere respostas curtas.');
    expect(screen.getByText(/As memórias ficam preservadas/)).toBeTruthy();
  });

  it('keeps the surfaces container and custom class when the agent is unsaved', () => {
    const { container } = render(
      <AgentMemoryPanel agentId={null} memoryEnabled className="memory-panel-extra" />,
    );
    expect(screen.getByText(/Salve o agente primeiro/)).toBeTruthy();
    const root = container.firstElementChild as HTMLElement;
    expect(root.className).toContain('@container');
    expect(root.className).toContain('memory-panel-extra');
  });

  it('announces memory-load errors as an alert', async () => {
    mocks.listAgentMemories.mockRejectedValue(new Error('offline'));
    render(<AgentMemoryPanel agentId="agent-1" memoryEnabled />);
    expect(await screen.findByRole('alert')).toBeTruthy();
  });

  it('keeps the classic chrome for the right side panel', async () => {
    render(<AgentMemoryPanel agentId="agent-1" memoryEnabled appearance="classic" />);
    await screen.findByText('Prefere respostas curtas.');
    const tablist = screen.getByRole('tablist');
    expect(tablist.className).toContain('rounded-lg');
    expect(tablist.className).not.toContain('agent-frame');
    expect(document.querySelector('.agent-frame')).toBeNull();
  });
});
