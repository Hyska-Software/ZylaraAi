import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CodeSessionState, GoalView } from '@/lib/types';

const mocks = vi.hoisted(() => ({
  getCodeSessionState: vi.fn(),
  setPlanMode: vi.fn(),
  setCreatorMode: vi.fn(),
  setPermissionMode: vi.fn(),
  respondApproval: vi.fn(),
  respondQuestion: vi.fn(),
  respondMcpSetup: vi.fn(),
  createGoal: vi.fn(),
  updateGoal: vi.fn(),
  listGoalRounds: vi.fn(),
  compactSession: vi.fn(),
  getConversation: vi.fn(),
}));

vi.mock('@/lib/api', () => ({ api: mocks }));
vi.mock('sonner', () => ({
  toast: {
    error: vi.fn(),
    info: vi.fn(),
    success: vi.fn(),
  },
}));

// Imported after the mocks above.
import { toast } from 'sonner';
import { effectivePlanMode, emptyCodeSession, useCodeStore } from '../codeStore';

function sessionState(overrides: Partial<CodeSessionState> = {}): CodeSessionState {
  return {
    conversationId: 'c-1',
    permissionMode: 'edit',
    planMode: false,
    todos: [],
    jobs: [],
    approvals: [],
    ...overrides,
  };
}

function seed(): void {
  useCodeStore.setState({ byConversation: { 'c-1': emptyCodeSession('c-1') } });
}

beforeEach(() => {
  vi.clearAllMocks();
  useCodeStore.setState({ byConversation: {} });
});

describe('codeStore — eventos de sessão', () => {
  it('não cria estado de código para turn_started de uma conversa sem sessão', () => {
    useCodeStore.getState().applyEvent('chat-1', {
      type: 'turn_started',
      turnId: 'turn-1',
      userMessageId: 'user-1',
      assistantMessageId: 'assistant-1',
    });
    expect(useCodeStore.getState().byConversation['chat-1']).toBeUndefined();
  });
});

describe('codeStore — ações de configuração MCP', () => {
  const setup = {
    id: 'setup-1',
    conversationId: 'c-1',
    toolCallId: 'call-1',
    createdAt: 1,
    server: {
      name: 'github',
      existing: false,
      command: 'npx',
      args: ['-y', '@modelcontextprotocol/server-github'],
      cwd: null,
      enabled: true,
      envKeys: [],
      envRequirements: [{ key: 'GITHUB_TOKEN', required: true, secret: true }],
      notes: null,
      sourceUrl: null,
    },
  };

  it('remove o card quando o backend salva e envia o input mascarado', async () => {
    useCodeStore.setState({
      byConversation: {
        'c-1': { ...emptyCodeSession('c-1'), mcpSetups: [setup] },
      },
    });
    mocks.respondMcpSetup.mockResolvedValue({ action: 'saved', server: null, tools: [] });
    const input = {
      name: 'github',
      command: 'npx',
      args: ['-y', '@modelcontextprotocol/server-github'],
      cwd: null,
      enabled: true,
      env: { GITHUB_TOKEN: 'secret-value' },
      keepEnv: [],
    };
    const result = await useCodeStore
      .getState()
      .respondMcpSetup('c-1', 'setup-1', 'save', input);
    expect(result).toEqual({ ok: true });
    expect(mocks.respondMcpSetup).toHaveBeenCalledWith('setup-1', 'save', input);
    expect(useCodeStore.getState().byConversation['c-1'].mcpSetups).toHaveLength(0);
  });

  it('mantém o card e sinaliza authRequired quando o servidor remoto exige OAuth', async () => {
    useCodeStore.setState({
      byConversation: {
        'c-1': { ...emptyCodeSession('c-1'), mcpSetups: [setup] },
      },
    });
    mocks.respondMcpSetup.mockResolvedValue({
      action: 'auth_required',
      server: { name: 'github' },
      tools: [],
    });
    const result = await useCodeStore
      .getState()
      .respondMcpSetup('c-1', 'setup-1', 'save', {
        name: 'github',
        command: '',
        args: [],
        cwd: null,
        enabled: true,
        env: {},
        keepEnv: [],
        transport: 'http',
        url: 'https://mcp.example.com/mcp',
        headers: {},
        keepHeaders: [],
      });
    expect(result).toMatchObject({ ok: false, authRequired: true, serverName: 'github' });
    expect(useCodeStore.getState().byConversation['c-1'].mcpSetups).toHaveLength(1);
  });

  it('mantém o card quando o salvamento falha', async () => {
    useCodeStore.setState({
      byConversation: {
        'c-1': { ...emptyCodeSession('c-1'), mcpSetups: [setup] },
      },
    });
    mocks.respondMcpSetup.mockRejectedValue(new Error('MCP_SAVE_FAILED'));
    const result = await useCodeStore
      .getState()
      .respondMcpSetup('c-1', 'setup-1', 'save', {
        name: 'github',
        command: 'npx',
        args: [],
        cwd: null,
        enabled: true,
        env: {},
        keepEnv: [],
      });
    expect(result.ok).toBe(false);
    expect(result.error).toContain('MCP_SAVE_FAILED');
    expect(useCodeStore.getState().byConversation['c-1'].mcpSetups).toHaveLength(1);
  });

  it('remove o card quando o pedido expirou ou já foi resolvido', async () => {
    useCodeStore.setState({
      byConversation: {
        'c-1': { ...emptyCodeSession('c-1'), mcpSetups: [setup] },
      },
    });
    mocks.respondMcpSetup.mockRejectedValue(
      new Error('MCP_SETUP_ALREADY_RESOLVED: setup request is no longer pending'),
    );
    const result = await useCodeStore
      .getState()
      .respondMcpSetup('c-1', 'setup-1', 'save', {
        name: 'github',
        command: 'npx',
        args: [],
        cwd: null,
        enabled: true,
        env: {},
        keepEnv: [],
      });
    expect(result.ok).toBe(false);
    expect(result.error).toContain('MCP_SETUP_ALREADY_RESOLVED');
    expect(useCodeStore.getState().byConversation['c-1'].mcpSetups).toHaveLength(0);
    expect(toast.error).toHaveBeenCalled();
  });
});

describe('codeStore — ações de plano/aprovação (Fase 0)', () => {
  it('setPlanMode é otimista: o chip liga antes do IPC e confirma com o snapshot', async () => {
    seed();
    let resolveSnapshot: (value: CodeSessionState) => void = () => undefined;
    mocks.setPlanMode.mockReturnValue(
      new Promise<CodeSessionState>((resolve) => {
        resolveSnapshot = resolve;
      }),
    );

    const pending = useCodeStore.getState().setPlanMode('c-1', true);
    // Otimista: estado da UI muda antes da resposta do backend.
    expect(useCodeStore.getState().byConversation['c-1'].planMode).toBe(true);

    resolveSnapshot(sessionState({ planMode: true }));
    await expect(pending).resolves.toBe(true);
    expect(mocks.setPlanMode).toHaveBeenCalledWith('c-1', true);
    expect(useCodeStore.getState().byConversation['c-1'].planMode).toBe(true);
  });

  it('setPlanMode faz rollback e mostra toast quando o backend falha', async () => {
    seed();
    mocks.setPlanMode.mockRejectedValue(new Error('negado'));

    await expect(useCodeStore.getState().setPlanMode('c-1', true)).resolves.toBe(false);

    expect(useCodeStore.getState().byConversation['c-1'].planMode).toBe(false);
    expect(toast.error).toHaveBeenCalledWith(
      'Não foi possível alterar o modo Plano',
      expect.objectContaining({ description: 'Error: negado' }),
    );
  });

  it('setCreatorMode é otimista e confirma com o snapshot', async () => {
    seed();
    let resolveSnapshot: (value: CodeSessionState) => void = () => undefined;
    mocks.setCreatorMode.mockReturnValue(
      new Promise<CodeSessionState>((resolve) => {
        resolveSnapshot = resolve;
      }),
    );

    const pending = useCodeStore.getState().setCreatorMode('c-1', true);
    expect(useCodeStore.getState().byConversation['c-1'].creatorMode).toBe(true);

    resolveSnapshot(sessionState({ creatorMode: true }));
    await expect(pending).resolves.toBe(true);
    expect(mocks.setCreatorMode).toHaveBeenCalledWith('c-1', true);
    expect(useCodeStore.getState().byConversation['c-1'].creatorMode).toBe(true);
  });

  it('setCreatorMode faz rollback quando o backend falha', async () => {
    seed();
    mocks.setCreatorMode.mockRejectedValue(new Error('negado'));

    await expect(useCodeStore.getState().setCreatorMode('c-1', true)).resolves.toBe(false);

    expect(useCodeStore.getState().byConversation['c-1'].creatorMode).toBe(false);
    expect(toast.error).toHaveBeenCalledWith(
      'Não foi possível alterar o modo Criador de plugins',
      expect.objectContaining({ description: 'Error: negado' }),
    );
  });

  it('respondApproval encaminha choice/planMarkdown e sincroniza o snapshot do plano', async () => {
    seed();
    mocks.respondApproval.mockResolvedValue(true);
    mocks.getCodeSessionState.mockResolvedValue(
      sessionState({ planMode: false, permissionMode: 'review' }),
    );

    const ok = await useCodeStore.getState().respondApproval('c-1', 'apr-1', 'approved', {
      choice: 'approve_review',
      planMarkdown: '## Plano revisado',
    });

    expect(ok).toBe(true);
    expect(mocks.respondApproval).toHaveBeenCalledWith('apr-1', 'approved', {
      scope: null,
      feedback: null,
      choice: 'approve_review',
      planMarkdown: '## Plano revisado',
    });
    // Decisão de plano muda modo/permissão: snapshot é recarregado.
    expect(mocks.getCodeSessionState).toHaveBeenCalledWith('c-1');
    expect(useCodeStore.getState().byConversation['c-1'].permissionMode).toBe('review');
  });

  it('respondApproval trata aprovação morta (false) com toast + refresh', async () => {
    seed();
    mocks.respondApproval.mockResolvedValue(false);
    mocks.getCodeSessionState.mockResolvedValue(sessionState());

    const ok = await useCodeStore.getState().respondApproval('c-1', 'apr-1', 'denied', {
      feedback: 'ajuste',
    });

    expect(ok).toBe(false);
    expect(toast.error).toHaveBeenCalledWith(
      'Esta aprovação já não está disponível',
      expect.anything(),
    );
    expect(mocks.getCodeSessionState).toHaveBeenCalledWith('c-1');
  });
});

describe('codeStore — respostas de ask_user', () => {
  const question = {
    id: 'ask-1',
    conversationId: 'c-1',
    toolCallId: 'call-1',
    createdAt: 1,
    questions: [
      {
        id: 'q1',
        question: 'Qual banco?',
        options: [{ label: 'SQLite' }],
        multiSelect: false,
      },
    ],
  };

  function seedQuestion(): void {
    useCodeStore.setState({
      byConversation: {
        'c-1': { ...emptyCodeSession('c-1'), questions: [question] },
      },
    });
  }

  it('remove o card quando o backend diz que a pergunta já foi resolvida', async () => {
    seedQuestion();
    mocks.respondQuestion.mockRejectedValue(
      new Error('QUESTION_NOT_FOUND: esta pergunta já foi resolvida'),
    );
    mocks.getCodeSessionState.mockResolvedValue(sessionState());

    const ok = await useCodeStore.getState().respondQuestion('c-1', 'ask-1', [], true);

    expect(ok).toBe(true);
    expect(useCodeStore.getState().byConversation['c-1'].questions).toEqual([]);
    expect(useCodeStore.getState().byConversation['c-1'].questionAnswers['ask-1']).toEqual({
      answers: [],
      skipped: true,
    });
    expect(mocks.getCodeSessionState).toHaveBeenCalledWith('c-1');
  });

  it('mantém o card e avisa em falha real de IPC', async () => {
    seedQuestion();
    mocks.respondQuestion.mockRejectedValue(new Error('timeout de IPC'));

    const ok = await useCodeStore.getState().respondQuestion('c-1', 'ask-1', [], true);

    expect(ok).toBe(false);
    expect(useCodeStore.getState().byConversation['c-1'].questions).toHaveLength(1);
    expect(toast.error).toHaveBeenCalled();
    expect(mocks.getCodeSessionState).not.toHaveBeenCalled();
  });
});

describe('codeStore — modo Plano preparado (staged)', () => {
  const session = () => useCodeStore.getState().byConversation['c-1'];

  it('stagePlanMode só muda a intenção da UI e nunca chama o backend', () => {
    seed();
    expect(effectivePlanMode(session())).toBe(false);

    useCodeStore.getState().stagePlanMode('c-1', true);
    expect(session()?.planMode).toBe(false);
    expect(session()?.pendingPlanMode).toBe(true);
    expect(effectivePlanMode(session())).toBe(true);
    expect(mocks.setPlanMode).not.toHaveBeenCalled();

    // Re-selecionar o estado já visível cancela a intenção.
    useCodeStore.getState().stagePlanMode('c-1', true);
    expect(session()?.pendingPlanMode).toBeNull();
    expect(mocks.setPlanMode).not.toHaveBeenCalled();
  });

  it('commitPlanMode grava uma vez e limpa a intenção', async () => {
    seed();
    useCodeStore.getState().stagePlanMode('c-1', true);
    mocks.setPlanMode.mockResolvedValue(sessionState({ planMode: true }));

    await expect(useCodeStore.getState().commitPlanMode('c-1')).resolves.toBe(true);
    expect(mocks.setPlanMode).toHaveBeenCalledTimes(1);
    expect(mocks.setPlanMode).toHaveBeenCalledWith('c-1', true);
    expect(session()?.planMode).toBe(true);
    expect(session()?.pendingPlanMode).toBeNull();
  });

  it('commitPlanMode com valor forçado usa o item da fila, não a intenção atual', async () => {
    seed();
    useCodeStore.setState({
      byConversation: {
        'c-1': { ...emptyCodeSession('c-1'), planMode: true, pendingPlanMode: true },
      },
    });
    mocks.setPlanMode.mockResolvedValue(sessionState({ planMode: false }));

    await expect(useCodeStore.getState().commitPlanMode('c-1', false)).resolves.toBe(true);
    expect(mocks.setPlanMode).toHaveBeenCalledWith('c-1', false);
    expect(session()?.pendingPlanMode).toBeNull();
  });

  it('commitPlanMode sem intenção é no-op', async () => {
    seed();
    await expect(useCodeStore.getState().commitPlanMode('c-1', null)).resolves.toBe(true);
    expect(mocks.setPlanMode).not.toHaveBeenCalled();
  });

  it('commitPlanMode falha sem confirmar o modo e mantém a intenção visível', async () => {
    seed();
    useCodeStore.getState().stagePlanMode('c-1', true);
    mocks.setPlanMode.mockRejectedValue(new Error('negado'));

    await expect(useCodeStore.getState().commitPlanMode('c-1')).resolves.toBe(false);
    expect(session()?.planMode).toBe(false);
    expect(session()?.pendingPlanMode).toBe(true);
    expect(toast.error).toHaveBeenCalledWith(
      'Não foi possível alterar o modo Plano',
      expect.objectContaining({ description: 'Error: negado' }),
    );
  });

  it('profile_changed do backend cancela uma intenção que já foi confirmada', () => {
    seed();
    useCodeStore.getState().stagePlanMode('c-1', true);
    useCodeStore.getState().applyEvent('c-1', {
      type: 'profile_changed',
      profile: 'code',
      permissionMode: 'edit',
      planMode: true,
    });
    expect(session()?.planMode).toBe(true);
    expect(session()?.pendingPlanMode).toBeNull();
  });
});

describe('codeStore — ações do objetivo', () => {
  const goal = (overrides: Partial<GoalView> = {}): GoalView => ({
    title: 'Objetivo',
    objective: 'Concluir a refatoração.',
    status: 'active',
    autoContinue: true,
    rounds: 1,
    maxRounds: 25,
    revision: 2,
    origin: 'user',
    createdAt: 1,
    updatedAt: 2,
    ...overrides,
  });

  it('createGoal aplica o snapshot autoritativo com o objetivo', async () => {
    seed();
    mocks.createGoal.mockResolvedValue(sessionState({ goal: goal() }));

    const ok = await useCodeStore.getState().createGoal('c-1', {
      objective: 'Concluir a refatoração.',
    });

    expect(ok).toBe(true);
    expect(mocks.createGoal).toHaveBeenCalledWith('c-1', { objective: 'Concluir a refatoração.' });
    expect(useCodeStore.getState().byConversation['c-1'].goal?.title).toBe('Objetivo');
  });

  it('updateGoal("pause") é otimista e confirma com snapshot', async () => {
    seed();
    useCodeStore.setState({
      byConversation: { 'c-1': { ...emptyCodeSession('c-1'), goal: goal() } },
    });
    let resolveSnapshot: (value: CodeSessionState) => void = () => undefined;
    mocks.updateGoal.mockReturnValue(
      new Promise<CodeSessionState>((resolve) => {
        resolveSnapshot = resolve;
      }),
    );

    const pending = useCodeStore.getState().updateGoal('c-1', 'pause');
    expect(useCodeStore.getState().byConversation['c-1'].goal?.status).toBe('paused');

    resolveSnapshot(sessionState({ goal: goal({ status: 'paused', autoContinue: false }) }));
    await expect(pending).resolves.toBe(true);
    expect(mocks.updateGoal).toHaveBeenCalledWith('c-1', 'pause', null, 2);
    expect(useCodeStore.getState().byConversation['c-1'].goal?.autoContinue).toBe(false);
  });

  it('updateGoal faz rollback e refresh no CAS desatualizado', async () => {
    seed();
    useCodeStore.setState({
      byConversation: { 'c-1': { ...emptyCodeSession('c-1'), goal: goal() } },
    });
    mocks.updateGoal.mockRejectedValue(new Error('GOAL_STALE_REVISION: revisão 1 ≠ 2'));
    mocks.getCodeSessionState.mockResolvedValue(sessionState({ goal: goal({ revision: 3 }) }));

    await expect(useCodeStore.getState().updateGoal('c-1', 'pause')).resolves.toBe(false);

    expect(toast.error).toHaveBeenCalledWith('O objetivo mudou em outra ação', expect.anything());
    expect(mocks.getCodeSessionState).toHaveBeenCalledWith('c-1');
  });

  it('loadGoalRounds carrega o histórico e trata erro', async () => {
    seed();
    mocks.listGoalRounds.mockResolvedValue([
      { index: 1, turnId: 't1', startedAt: 1, outcome: 'done' },
    ]);
    await useCodeStore.getState().loadGoalRounds('c-1');
    expect(useCodeStore.getState().byConversation['c-1'].goalRounds).toHaveLength(1);

    mocks.listGoalRounds.mockRejectedValue(new Error('falhou'));
    await useCodeStore.getState().loadGoalRounds('c-1');
    expect(useCodeStore.getState().byConversation['c-1'].goalRoundsError).toBe('Error: falhou');
  });

  it('dismissGoalAttention e setGoalStarting são estado de UI local', () => {
    seed();
    useCodeStore.getState().dismissGoalAttention('c-1', 7);
    useCodeStore.getState().setGoalStarting('c-1', true);
    const session = useCodeStore.getState().byConversation['c-1'];
    expect(session.dismissedGoalRevision).toBe(7);
    expect(session.goalStarting).toBe(true);
  });
});

describe('codeStore — rascunho da home do Agente', () => {
  const draftKey = 'agent-draft:agent-1';

  it('adota o Plano armado no rascunho na thread recém-criada', () => {
    useCodeStore.setState({
      byConversation: {
        [draftKey]: { ...emptyCodeSession(draftKey), pendingPlanMode: true },
      },
    });

    useCodeStore.getState().adoptDraftSession(draftKey, 'agent-thread');

    const byConversation = useCodeStore.getState().byConversation;
    expect(byConversation[draftKey]).toBeUndefined();
    expect(byConversation['agent-thread']?.pendingPlanMode).toBe(true);
    expect(effectivePlanMode(byConversation['agent-thread'])).toBe(true);
  });

  it('não cria sessão para a thread quando o rascunho não armou nada', () => {
    useCodeStore.getState().adoptDraftSession(draftKey, 'agent-thread');

    const byConversation = useCodeStore.getState().byConversation;
    expect(byConversation['agent-thread']).toBeUndefined();
    expect(byConversation[draftKey]).toBeUndefined();
    expect(mocks.setPlanMode).not.toHaveBeenCalled();
  });

  it('mescla a intenção na sessão existente e descarta o rascunho', () => {
    useCodeStore.setState({
      byConversation: {
        'agent-thread': emptyCodeSession('agent-thread'),
        [draftKey]: { ...emptyCodeSession(draftKey), pendingPlanMode: false },
      },
    });

    useCodeStore.getState().adoptDraftSession(draftKey, 'agent-thread');

    const byConversation = useCodeStore.getState().byConversation;
    expect(byConversation[draftKey]).toBeUndefined();
    expect(byConversation['agent-thread']?.pendingPlanMode).toBe(false);
    expect(effectivePlanMode(byConversation['agent-thread'])).toBe(false);
    expect(mocks.setPlanMode).not.toHaveBeenCalled();
  });
});

describe('codeStore — compactação (marcas e /compact manual)', () => {
  const mark = {
    id: 'compaction-1',
    messages: 12,
    tokensFreed: 3_400,
    method: 'local' as const,
    afterMessageId: 'user-7',
    createdAt: 100,
  };

  it('setCompactions funde por id e não cria sessão para lista vazia', () => {
    useCodeStore.getState().setCompactions('c-empty', []);
    expect(useCodeStore.getState().byConversation['c-empty']).toBeUndefined();

    useCodeStore.getState().setCompactions('c-empty', [mark]);
    expect(useCodeStore.getState().byConversation['c-empty'].compactions).toEqual([mark]);

    useCodeStore
      .getState()
      .setCompactions('c-empty', [{ ...mark, messages: 14, tokensFreed: 3_900 }]);
    const compactions = useCodeStore.getState().byConversation['c-empty'].compactions;
    expect(compactions).toHaveLength(1);
    expect(compactions[0].messages).toBe(14);
  });

  it('settleCompaction limpa só o andamento e preserva o aviso', () => {
    seed();
    useCodeStore.setState((state) => ({
      byConversation: {
        ...state.byConversation,
        'c-1': {
          ...state.byConversation['c-1'],
          compacting: true,
          compactionWarning: 'falhou',
        },
      },
    }));

    useCodeStore.getState().settleCompaction('c-1');

    const session = useCodeStore.getState().byConversation['c-1'];
    expect(session.compacting).toBe(false);
    expect(session.compactionWarning).toBe('falhou');
  });

  it('compact mostra andamento, atualiza o snapshot e carrega a marca persistida', async () => {
    seed();
    let resolveCompact: (value: boolean) => void = () => undefined;
    mocks.compactSession.mockReturnValue(
      new Promise<boolean>((resolve) => {
        resolveCompact = resolve;
      }),
    );
    mocks.getCodeSessionState.mockResolvedValue(
      sessionState({
        context: {
          used: 1_000,
          window: 200_000,
          outputCap: 32_000,
          percent: 0.5,
          compacted: 12,
        },
      }),
    );
    mocks.getConversation.mockResolvedValue({ compactions: [mark] });

    const pending = useCodeStore.getState().compact('c-1');
    expect(useCodeStore.getState().byConversation['c-1'].compacting).toBe(true);
    resolveCompact(true);
    await expect(pending).resolves.toBe(true);

    const session = useCodeStore.getState().byConversation['c-1'];
    expect(session.compacting).toBe(false);
    expect(session.compactionWarning).toBeNull();
    expect(session.context?.compacted).toBe(12);
    expect(session.compactions).toEqual([mark]);
    expect(mocks.getConversation).toHaveBeenCalledWith('c-1');
  });

  it('compact em falha guarda a mensagem para o aviso inline e relança o erro', async () => {
    seed();
    mocks.compactSession.mockRejectedValue(new Error('histórico curto demais'));

    await expect(useCodeStore.getState().compact('c-1')).rejects.toThrow('histórico curto demais');

    const session = useCodeStore.getState().byConversation['c-1'];
    expect(session.compacting).toBe(false);
    expect(session.compactionWarning).toBe('histórico curto demais');
  });

  it('compact não reentra enquanto já está compactando', async () => {
    seed();
    useCodeStore.setState((state) => ({
      byConversation: {
        ...state.byConversation,
        'c-1': { ...state.byConversation['c-1'], compacting: true },
      },
    }));

    await expect(useCodeStore.getState().compact('c-1')).resolves.toBe(false);
    expect(mocks.compactSession).not.toHaveBeenCalled();
  });
});
