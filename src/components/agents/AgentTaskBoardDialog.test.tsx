// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

const mocks = vi.hoisted(() => ({
  listAgentTasks: vi.fn(),
  listAgentChannels: vi.fn(),
  cancelAgentTask: vi.fn(),
}));

vi.mock('@/lib/api', () => ({ api: mocks }));
vi.mock('sonner', () => ({
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), info: vi.fn() }),
}));

import type { AgentTask } from '@/lib/types';
import { AgentTaskBoardDialog } from './AgentTaskBoardDialog';

function task(overrides: Partial<AgentTask>): AgentTask {
  return {
    id: 'task-1',
    channelId: null,
    parentTaskId: null,
    ownerAgentId: 'agent-1',
    createdByAgentId: null,
    createdByUser: true,
    title: 'Revisar o relatório',
    brief: 'Leia e liste riscos.',
    acceptance: '',
    status: 'queued',
    priority: 0,
    maxTurns: 4,
    maxTokens: 20_000,
    maxCost: 0.5,
    deadlineAt: null,
    conversationId: null,
    originConversationId: null,
    result: null,
    resultArtifactIds: [],
    leaseUntil: null,
    handoffCount: 0,
    version: 1,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.listAgentTasks.mockResolvedValue([
    task({ id: 'queued', title: 'Preparar entrega', status: 'queued' }),
    task({ id: 'running', title: 'Analisar contrato', status: 'running' }),
  ]);
  mocks.listAgentChannels.mockResolvedValue([]);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('AgentTaskBoardDialog', () => {
  it('mostra as colunas e os cards por status', async () => {
    render(<AgentTaskBoardDialog open onOpenChange={() => {}} />);

    expect(await screen.findByText('Preparar entrega')).toBeTruthy();
    expect(screen.getByText('Analisar contrato')).toBeTruthy();
    expect(screen.getByText('Em fila')).toBeTruthy();
    expect(screen.getByText('Em andamento')).toBeTruthy();
    expect(screen.getByText('Aguardando')).toBeTruthy();
    expect(screen.getByText('Revisão')).toBeTruthy();
    expect(screen.getByText('Concluídas')).toBeTruthy();
    expect(screen.getByText('Encerradas')).toBeTruthy();
  });

  it('mostra tarefas antigas agrupadas por status com timestamp', async () => {
    mocks.listAgentTasks.mockResolvedValue([
      task({ id: 'recent', title: 'Tarefa recente', status: 'queued' }),
      task({
        id: 'old',
        title: 'Tarefa antiga',
        status: 'queued',
        updatedAt: Date.now() - 25 * 60 * 60 * 1000,
      }),
    ]);
    render(<AgentTaskBoardDialog open onOpenChange={() => {}} />);

    expect(await screen.findByText('Tarefa recente')).toBeTruthy();
    expect(screen.getByText('Tarefa antiga')).toBeTruthy();
    expect(screen.getAllByText(/Atualizado em/)).toHaveLength(2);
    expect(screen.getByText(/2 tarefa\(s\) ·/)).toBeTruthy();
  });

  it('mantém a etapa rolável quando há mais de duas tarefas', async () => {
    mocks.listAgentTasks.mockResolvedValue([
      task({ id: 'a', title: 'Tarefa A', status: 'queued' }),
      task({ id: 'b', title: 'Tarefa B', status: 'queued' }),
      task({ id: 'c', title: 'Tarefa C', status: 'queued' }),
    ]);
    render(<AgentTaskBoardDialog open onOpenChange={() => {}} />);

    const firstCard = (await screen.findByText('Tarefa A')).closest('article');
    const list = firstCard?.parentElement;
    expect(list?.className).toContain('overflow-y-auto');
    expect(list?.className).toContain('min-h-0');
    expect(list?.parentElement?.className).toContain('max-h-');
    expect(screen.getByText('Tarefa B')).toBeTruthy();
    expect(screen.getByText('Tarefa C')).toBeTruthy();
  });

  it('filtra por canal quando recebe channelId', async () => {
    render(<AgentTaskBoardDialog open onOpenChange={() => {}} channelId="channel-1" />);
    await screen.findByText('Preparar entrega');
    expect(mocks.listAgentTasks).toHaveBeenCalledWith({
      channelId: 'channel-1',
      ownerAgentId: undefined,
    });
  });

  it('pede confirmação antes de cancelar e só cancela ao confirmar', async () => {
    mocks.cancelAgentTask.mockResolvedValue(
      task({ id: 'running', title: 'Analisar contrato', status: 'cancelled' }),
    );
    render(<AgentTaskBoardDialog open onOpenChange={() => {}} />);

    const card = (await screen.findByText('Analisar contrato')).closest('article');
    expect(card).not.toBeNull();
    const cancelButton = () =>
      within(card as HTMLElement).getByRole('button', { name: 'Cancelar' });

    fireEvent.click(cancelButton());
    const dialog = screen.getByRole('alertdialog');
    expect(within(dialog).getByText('Cancelar tarefa?')).toBeTruthy();
    expect(
      within(dialog).getByText('Cancelar a tarefa “Analisar contrato”?'),
    ).toBeTruthy();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(mocks.cancelAgentTask).not.toHaveBeenCalled();

    fireEvent.click(cancelButton());
    fireEvent.click(
      within(screen.getByRole('alertdialog')).getByRole('button', {
        name: 'Cancelar tarefa',
      }),
    );
    await waitFor(() => expect(mocks.cancelAgentTask).toHaveBeenCalledWith('running'));
    expect(mocks.listAgentTasks).toHaveBeenCalled();
  });

  it('usa diálogo, pistas tonais e cartões Clesson sem frames legados', async () => {
    const { container } = render(<AgentTaskBoardDialog open onOpenChange={() => {}} />);

    const card = (await screen.findByText('Preparar entrega')).closest('article');
    const dialog = screen.getByRole('dialog');
    expect(dialog.className).toContain('ui-card');

    const header = screen
      .getByRole('heading', { name: 'Tarefas dos agentes' })
      .closest('.border-b');
    expect(header).not.toBeNull();
    expect(header?.querySelector('.bg-accent-soft')).not.toBeNull();

    const column = card?.closest('section');
    expect(column?.className).toContain('max-h-');
    expect(column?.className).toContain('rounded-2xl');
    expect(column?.className).toContain('bg-surface/60');
    expect(column?.className).not.toContain('ui-card');

    const taskCard = card as HTMLElement;
    expect(taskCard.className).toContain('ui-card');
    expect(taskCard.className).toContain('rounded-2xl');
    expect(taskCard.className).toContain('bg-surface');
    expect(taskCard.className).toContain('agent-reveal');
    expect(taskCard.className).not.toContain('agent-frame');
    expect(taskCard.className).not.toContain('agent-lift');

    expect(dialog.querySelector('.font-mono')).toBeNull();
    expect(container.querySelector('.agent-frame')).toBeNull();
  });

  it('mostra loading inicial com status e rótulo sem colunas vazias', async () => {
    mocks.listAgentTasks.mockReturnValue(new Promise(() => {}));

    render(<AgentTaskBoardDialog open onOpenChange={() => {}} />);

    const status = await screen.findByRole('status');
    expect(status.textContent).toContain('Carregando tarefas…');
    expect(status.className).toContain('rounded-2xl');
    expect(status.className).toContain('bg-surface/60');
    expect(screen.queryByText('Em fila')).toBeNull();
  });

  it('mostra erro em alerta com retry e recupera o quadro', async () => {
    mocks.listAgentTasks
      .mockRejectedValueOnce(new Error('falha nas tarefas'))
      .mockResolvedValue([task({ id: 'retry', title: 'Após retry', status: 'queued' })]);

    render(<AgentTaskBoardDialog open onOpenChange={() => {}} />);

    const alert = await screen.findByRole('alert');
    expect(alert.className).toContain('rounded-xl');
    expect(alert.className).toContain('bg-danger-soft/70');
    expect(alert.className).toContain('ring-1');
    expect(alert.textContent).toContain('falha nas tarefas');
    expect(screen.queryByText('Em fila')).toBeNull();

    fireEvent.click(within(alert).getByRole('button', { name: 'Tentar novamente' }));
    expect(await screen.findByText('Após retry')).toBeTruthy();
    expect(screen.getByText('Em fila')).toBeTruthy();
  });

  it('renderiza o formulário de resposta em poço tonal no cartão waiting_input', async () => {
    mocks.listAgentTasks.mockResolvedValue([
      task({ id: 'waiting', title: 'Responder cliente', status: 'waiting_input' }),
    ]);

    render(<AgentTaskBoardDialog open onOpenChange={() => {}} />);

    const card = (await screen.findByText('Responder cliente')).closest('article');
    const textbox = within(card as HTMLElement).getByRole('textbox', {
      name: 'Resposta à tarefa',
    });
    const well = textbox.closest('div.rounded-xl');
    expect(well?.className).toContain('bg-surface/60');
    expect(well?.className).toContain('ring-1');
    expect(well?.className).toContain('ring-border/60');
    const submit = within(card as HTMLElement).getByRole('button', {
      name: 'Enviar resposta',
    });
    expect(submit.className).toContain('ui-btn-primary');
    expect(submit.className).toContain('w-full');
  });
});
