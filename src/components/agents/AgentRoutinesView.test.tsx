// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const mocks = vi.hoisted(() => ({
  listAllAgentRoutines: vi.fn(),
  createAgentRoutine: vi.fn(),
  updateAgentRoutine: vi.fn(),
  setAgentRoutineEnabled: vi.fn(),
  deleteAgentRoutine: vi.fn(),
  runAgentRoutineNow: vi.fn(),
  listAgentRoutineRuns: vi.fn(),
  listAgentPlaybooks: vi.fn(),
  listAgentPlaybookRuns: vi.fn(),
  createAgentPlaybook: vi.fn(),
  startAgentPlaybook: vi.fn(),
  deleteAgentPlaybook: vi.fn(),
}));

vi.mock('@/lib/api', () => ({ api: mocks }));
vi.mock('sonner', () => ({
  toast: Object.assign(vi.fn(), {
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
  }),
}));

import { useAgentStore, useChatStore, useUiStore } from '@/lib/store';
import type { Agent, AgentRoutine, AgentRoutineInput } from '@/lib/types';
import { AgentRoutinesView } from './AgentRoutinesView';
import { chooseSelectOption } from '@/components/ui/select.testing';

const NOW = new Date(2026, 10, 5, 10, 0, 0).getTime();

function agent(overrides: Partial<Agent> = {}): Agent {
  return {
    id: 'agent-1',
    name: 'Irineu',
    role: 'Engenheiro',
    description: 'Backend.',
    avatar: { kind: 'emoji', value: '🛠️', shape: 'rounded' },
    department: 'Engenharia',
    pinned: false,
    sortOrder: 1,
    providerId: 'opencode-go',
    modelId: 'deepseek-v4.1-flash',
    reasoning: null,
    instructions: 'Seja direto.',
    promptVersion: 1,
    starters: [],
    capabilities: {
      webSearch: true,
      fileAccess: true,
      codeExecution: true,
      delegation: false,
      computerUse: false,
      screenCapture: false,
      browserUse: false,
      dockerExecution: false,
      skills: null,
      tools: null,
      mcpServers: null,
    },
    memoryEnabled: true,
    workspaceId: null,
    permissionMode: 'edit',
    dockerImage: null,
    computerEnvironment: 'auto',
    archivedAt: null,
    createdAt: 1,
    updatedAt: 1,
    threadCount: 0,
    lastActiveAt: null,
    ...overrides,
  };
}

function routine(overrides: Partial<AgentRoutine> = {}): AgentRoutine {
  return {
    id: 'routine-1',
    agentId: 'agent-1',
    title: 'Verificação de caixa de entrada',
    prompt: 'Leia os e-mails.',
    scheduleKind: 'daily',
    intervalMinutes: 0,
    hour: 9,
    minute: 0,
    daysOfWeek: 0x7f,
    enabled: true,
    conversationId: null,
    nextRunAt: NOW + 3_600_000,
    lastRunAt: null,
    lastStatus: null,
    lastError: null,
    triggerKind: 'schedule',
    eventKind: '',
    eventFilterJson: '{}',
    leaseUntil: null,
    createdAt: 0,
    updatedAt: 0,
    ...overrides,
  };
}

const first = agent();
const second = agent({ id: 'agent-2', name: 'Bia', role: 'Analista' });
const firstRoutine = routine();
const secondRoutine = routine({
  id: 'routine-2',
  agentId: 'agent-2',
  title: 'Resumo semanal',
  hour: 18,
  lastStatus: 'ok',
});

function openMenu(trigger: HTMLElement): void {
  fireEvent.pointerDown(trigger, { button: 0, pointerType: 'mouse' });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(Date, 'now').mockReturnValue(NOW);
  mocks.listAllAgentRoutines.mockResolvedValue([firstRoutine, secondRoutine]);
  mocks.listAgentRoutineRuns.mockResolvedValue([]);
  mocks.listAgentPlaybooks.mockResolvedValue([]);
  mocks.listAgentPlaybookRuns.mockResolvedValue([]);
  mocks.deleteAgentRoutine.mockResolvedValue(undefined);
  mocks.setAgentRoutineEnabled.mockImplementation(
    async (id: string, enabled: boolean) => ({
      ...(id === secondRoutine.id ? secondRoutine : firstRoutine),
      enabled,
    }),
  );
  mocks.runAgentRoutineNow.mockImplementation(async (id: string) => ({
    ...(id === secondRoutine.id ? secondRoutine : firstRoutine),
    lastStatus: 'ok',
  }));
  mocks.createAgentRoutine.mockImplementation(
    async (agentId: string, input: AgentRoutineInput) => ({
      ...routine({ id: 'routine-new', agentId }),
      ...input,
    }),
  );
  mocks.updateAgentRoutine.mockImplementation(
    async (id: string, input: AgentRoutineInput) => ({
      ...routine({ id }),
      ...input,
    }),
  );

  useAgentStore.setState({
    agentsById: { [first.id]: first, [second.id]: second },
    orderedIds: [first.id, second.id],
    status: 'ready',
    error: null,
    mutationById: {},
    initialized: true,
  });
  useChatStore.setState({
    conversations: [],
    activeId: null,
    messagesByConversation: {},
    streamsByConversation: {},
    streaming: null,
  });
  useUiStore.setState({
    layoutMode: 'agent',
    activeAgentId: null,
    activeChannelId: null,
    agentView: 'routines',
    agentRoutinesAgentId: null,
    agentEditor: null,
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('AgentRoutinesView — calendar and filters', () => {
  it('renders the controls and both agents routines', async () => {
    render(<AgentRoutinesView />);

    expect(await screen.findByRole('heading', { name: 'Rotinas' })).toBeTruthy();
    expect(screen.getByLabelText('Filtrar rotinas por agente')).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Mês' }).getAttribute('aria-checked')).toBe(
      'true',
    );
    expect(
      await screen.findByRole('button', {
        name: 'Editar rotina Verificação de caixa de entrada',
      }),
    ).toBeTruthy();
    expect(
      screen.getByRole('button', { name: 'Editar rotina Resumo semanal' }),
    ).toBeTruthy();
  });

  it('switches the calendar view and filters by agent', async () => {
    const user = userEvent.setup();
    render(<AgentRoutinesView />);
    await screen.findByRole('button', {
      name: 'Editar rotina Verificação de caixa de entrada',
    });

    fireEvent.click(screen.getByRole('radio', { name: 'Semana' }));
    expect(screen.getByRole('radio', { name: 'Semana' }).getAttribute('aria-checked')).toBe(
      'true',
    );
    expect(screen.getByRole('radio', { name: 'Mês' }).getAttribute('aria-checked')).toBe(
      'false',
    );

    await chooseSelectOption(
      user,
      screen.getByRole('combobox', { name: 'Filtrar rotinas por agente' }),
      'Bia',
    );
    await waitFor(() =>
      expect(
        screen.queryByRole('button', {
          name: 'Editar rotina Verificação de caixa de entrada',
        }),
      ).toBeNull(),
    );
    expect(
      screen.getByRole('button', { name: 'Editar rotina Resumo semanal' }),
    ).toBeTruthy();
  });
});

describe('AgentRoutinesView — create and edit', () => {
  it('creates a routine with the initial agent and default weekdays', async () => {
    render(<AgentRoutinesView />);
    await screen.findByRole('button', {
      name: 'Editar rotina Verificação de caixa de entrada',
    });

    fireEvent.click(screen.getByRole('button', { name: 'Nova rotina' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Título'), {
      target: { value: 'Nova coleta' },
    });
    fireEvent.change(within(dialog).getByLabelText('Instrução'), {
      target: { value: 'Colete as novidades.' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Criar rotina' }));

    await waitFor(() =>
      expect(mocks.createAgentRoutine).toHaveBeenCalledWith(
        'agent-1',
        expect.objectContaining({
          title: 'Nova coleta',
          prompt: 'Colete as novidades.',
          daysOfWeek: 127,
        }),
      ),
    );
    expect(
      await screen.findByRole('button', { name: 'Editar rotina Nova coleta' }),
    ).toBeTruthy();
  });

  it('sends the updated weekday mask when a day is removed', async () => {
    const user = userEvent.setup();
    render(<AgentRoutinesView />);
    await screen.findByRole('button', {
      name: 'Editar rotina Verificação de caixa de entrada',
    });

    fireEvent.click(screen.getByRole('button', { name: 'Nova rotina' }));
    const dialog = await screen.findByRole('dialog');
    await chooseSelectOption(
      user,
      within(dialog).getByRole('combobox', { name: 'Frequência' }),
      'Todos os dias',
    );
    fireEvent.click(within(dialog).getByRole('button', { name: 'Segunda-feira' }));
    fireEvent.change(within(dialog).getByLabelText('Título'), {
      target: { value: 'Sem segunda' },
    });
    fireEvent.change(within(dialog).getByLabelText('Instrução'), {
      target: { value: 'Rode nos outros dias.' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Criar rotina' }));

    await waitFor(() =>
      expect(mocks.createAgentRoutine).toHaveBeenCalledWith(
        'agent-1',
        expect.objectContaining({ daysOfWeek: 126 }),
      ),
    );
  });

  it('blocks a daily routine with no weekday selected', async () => {
    const user = userEvent.setup();
    render(<AgentRoutinesView />);
    await screen.findByRole('button', {
      name: 'Editar rotina Verificação de caixa de entrada',
    });

    fireEvent.click(screen.getByRole('button', { name: 'Nova rotina' }));
    const dialog = await screen.findByRole('dialog');
    await chooseSelectOption(
      user,
      within(dialog).getByRole('combobox', { name: 'Frequência' }),
      'Todos os dias',
    );
    for (const label of [
      'Segunda-feira',
      'Terça-feira',
      'Quarta-feira',
      'Quinta-feira',
      'Sexta-feira',
      'Sábado',
      'Domingo',
    ]) {
      fireEvent.click(within(dialog).getByRole('button', { name: label }));
    }
    fireEvent.change(within(dialog).getByLabelText('Título'), {
      target: { value: 'Sem dias' },
    });
    fireEvent.change(within(dialog).getByLabelText('Instrução'), {
      target: { value: 'Nunca deve salvar.' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Criar rotina' }));

    expect((await within(dialog).findByRole('alert')).textContent).toContain(
      'Escolha ao menos um dia.',
    );
    expect(mocks.createAgentRoutine).not.toHaveBeenCalled();
  });
});

describe('AgentRoutinesView — management actions', () => {
  it('toggles, runs, opens the log and deletes a routine', async () => {
    render(<AgentRoutinesView />);
    await screen.findByRole('button', {
      name: 'Editar rotina Verificação de caixa de entrada',
    });

    fireEvent.click(
      screen.getByLabelText('Pausar rotina Verificação de caixa de entrada'),
    );
    await waitFor(() =>
      expect(mocks.setAgentRoutineEnabled).toHaveBeenCalledWith('routine-1', false),
    );

    openMenu(
      screen.getByRole('button', {
        name: 'Ações da rotina Verificação de caixa de entrada',
      }),
    );
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Executar agora' }));
    await waitFor(() =>
      expect(mocks.runAgentRoutineNow).toHaveBeenCalledWith('routine-1'),
    );

    openMenu(
      screen.getByRole('button', {
        name: 'Ações da rotina Verificação de caixa de entrada',
      }),
    );
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Execuções' }));
    await waitFor(() =>
      expect(mocks.listAgentRoutineRuns).toHaveBeenCalledWith('routine-1', 30),
    );
    expect(await screen.findByText('Nenhuma execução registrada.')).toBeTruthy();
    const emptyRuns = screen.getByText('Nenhuma execução registrada.');
    expect(emptyRuns.className).toContain('bg-surface/60');
    expect(emptyRuns.className).not.toContain('border-dashed');
    const runsDialog = screen.getByRole('dialog');
    fireEvent.click(
      within(runsDialog).getAllByRole('button', { name: 'Fechar' }).at(-1)!,
    );

    openMenu(
      screen.getByRole('button', {
        name: 'Ações da rotina Verificação de caixa de entrada',
      }),
    );
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Excluir' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Excluir' }));
    await waitFor(() =>
      expect(mocks.deleteAgentRoutine).toHaveBeenCalledWith('routine-1'),
    );
  });
});

describe('AgentRoutinesView — Clesson layout and states', () => {
  it('usa canvas plano, cartões Clesson e linhas tonais', async () => {
    const { container } = render(<AgentRoutinesView />);

    const editButton = await screen.findByRole('button', {
      name: 'Editar rotina Verificação de caixa de entrada',
    });
    const root = container.firstElementChild as HTMLElement;
    expect(root.className).toContain('bg-background');
    expect(container.querySelector('.agent-frame')).toBeNull();
    expect(container.querySelector('.agent-ambient')).toBeNull();
    expect(container.querySelector('.border-dashed')).toBeNull();
    expect(container.querySelector('.agent-lift')).toBeNull();

    const header = screen.getByRole('heading', { level: 1, name: 'Rotinas' }).closest('header');
    expect(header?.className).toContain('ui-card');
    expect(header?.className).toContain('rounded-2xl');
    expect(header?.className).toContain('bg-surface');

    const calendar = container.querySelector('.grid-cols-7')?.closest('section');
    expect(calendar?.className).toContain('ui-card');
    expect(calendar?.className).toContain('rounded-2xl');
    expect(calendar?.className).toContain('bg-surface');
    expect(
      within(calendar as HTMLElement)
        .getAllByRole('button')
        .some((button) => button.className.includes('size-8')),
    ).toBe(true);

    const listSection = screen
      .getByRole('heading', { name: 'Todas as rotinas' })
      .closest('section');
    expect(listSection?.className).toContain('ui-card');
    expect(listSection?.className).toContain('bg-surface');

    const row = editButton.closest('article');
    expect(row?.className).toContain('rounded-xl');
    expect(row?.className).toContain('bg-surface/60');
    expect(row?.className).toContain('agent-reveal');
    expect(row?.className).not.toContain('ui-card');
    expect(row?.className).not.toContain('agent-frame');
    expect(row?.className).not.toContain('agent-lift');

    const playbooks = screen.getByRole('heading', { name: 'Playbooks' }).closest('section');
    expect(playbooks?.className).toContain('ui-card');
    expect(playbooks?.className).toContain('rounded-2xl');
    expect(playbooks?.className).toContain('bg-surface');
  });

  it('mostra vazios de rotinas e de playbooks em poços tonais', async () => {
    mocks.listAllAgentRoutines.mockResolvedValue([]);

    render(<AgentRoutinesView />);

    expect(await screen.findByText('Nenhuma rotina para este filtro.')).toBeTruthy();
    expect(await screen.findByText('Nenhum playbook para este agente ainda.')).toBeTruthy();

    const emptyRoutine = screen
      .getByText('Nenhuma rotina para este filtro.')
      .closest('div.rounded-xl');
    expect(emptyRoutine?.className).toContain('bg-surface/60');
    expect(emptyRoutine?.className).not.toContain('border-dashed');

    const emptyPlaybook = screen
      .getByText('Nenhum playbook para este agente ainda.')
      .closest('div.rounded-xl, p.rounded-xl');
    expect(emptyPlaybook).not.toBeNull();
    expect(emptyPlaybook?.className).toContain('bg-surface/60');
    expect(document.querySelector('.agent-frame')).toBeNull();
  });

  it('mostra loading Clesson com status e skeletons', () => {
    mocks.listAllAgentRoutines.mockReturnValue(new Promise(() => {}));

    const { container } = render(<AgentRoutinesView />);
    const status = container.querySelector<HTMLElement>('div[role="status"]');
    expect(status).not.toBeNull();
    expect(status?.querySelector('.ui-info-card')).not.toBeNull();
    expect(within(status as HTMLElement).getByText('Carregando rotinas…')).toBeTruthy();
    expect(status?.querySelectorAll('.agent-skeleton').length).toBeGreaterThan(0);
    expect(container.querySelector('.agent-frame')).toBeNull();
  });

  it('mostra erro de carga em ui-info-card com retry', async () => {
    mocks.listAllAgentRoutines.mockRejectedValue(new Error('falha nas rotinas'));

    render(<AgentRoutinesView />);

    const alert = await screen.findByRole('alert');
    expect(alert.className).toContain('ui-info-card');
    expect(alert.className).not.toContain('agent-frame');
    expect(within(alert).getByText('Não foi possível carregar as rotinas.')).toBeTruthy();
    expect(within(alert).getByText(/falha nas rotinas/)).toBeTruthy();
    const retry = within(alert).getByRole('button', { name: 'Tentar novamente' });
    await waitFor(() => expect(mocks.listAllAgentRoutines).toHaveBeenCalledTimes(1));
    fireEvent.click(retry);
    await waitFor(() => expect(mocks.listAllAgentRoutines).toHaveBeenCalledTimes(2));
  });
});
