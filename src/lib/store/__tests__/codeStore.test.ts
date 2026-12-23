import { describe, expect, it } from 'vitest';
import {
  applyCodeEvent,
  emptyCodeSession,
  fromSnapshot,
  isCodeEvent,
  mergeCompactionMarks,
  type CodeSessionUi,
} from '../codeStore';
import type {
  ApprovalRequest,
  AskUserRequest,
  CodeSessionState,
  CompactionMark,
  ContextStats,
  FileChange,
  GoalView,
  JobView,
  McpSetupRequest,
  TurnEvent,
} from '../../types';

function approval(id = 'apr-1'): ApprovalRequest {
  return {
    id,
    toolCallId: 'call-1',
    tool: 'run_command',
    title: 'Executar comando?',
    detail: { kind: 'command', command: 'npm test', workdir: '.' },
    risk: 'shell',
    options: [{ id: 'allow', label: 'Permitir' }],
    createdAt: 1,
  };
}

function context(used = 10_000): ContextStats {
  return { used, window: 200_000, outputCap: 32_000, percent: used / 2_000 };
}

function job(status: JobView['status'] = 'running'): JobView {
  return {
    id: 'job-1',
    command: 'npm run dev',
    status,
    startedAt: 1,
    durationMs: status === 'running' ? 100 : 900,
  };
}

function goalView(overrides: Partial<GoalView> = {}): GoalView {
  return {
    title: 'Refatorar o parser',
    objective: 'Refatore o parser mantendo os testes verdes.',
    status: 'active',
    autoContinue: true,
    rounds: 2,
    maxRounds: 25,
    revision: 3,
    origin: 'user',
    createdAt: 1_700_000_000_000,
    updatedAt: 1_700_000_100_000,
    ...overrides,
  };
}

describe('codeStore reducer', () => {
  it('tracks pending approvals and resolutions', () => {
    let state = emptyCodeSession('conv-1');
    state = applyCodeEvent(state, { type: 'approval_requested', approval: approval() });
    expect(state.approvals).toHaveLength(1);
    state = applyCodeEvent(state, {
      type: 'approval_resolved',
      approvalId: 'apr-1',
      decision: 'approved',
      scope: 'workspace',
    });
    expect(state.approvals).toHaveLength(0);
    expect(state.resolutions['apr-1']).toEqual({ decision: 'approved', scope: 'workspace' });
  });

  it('replaces the whole todo list and plan state', () => {
    let state = emptyCodeSession('conv-1');
    state = applyCodeEvent(state, {
      type: 'todos_updated',
      todos: [{ content: 'Editar a.ts', status: 'in_progress' }],
    });
    expect(state.todos).toEqual([{ content: 'Editar a.ts', status: 'in_progress' }]);
    state = applyCodeEvent(state, {
      type: 'plan_updated',
      plan: { state: 'reviewing', markdown: '# Plano', updatedAt: 2 },
    });
    expect(state.plan?.state).toBe('reviewing');
    expect(state.planMode).toBe(true);
    state = applyCodeEvent(state, {
      type: 'plan_updated',
      plan: { state: 'approved', markdown: '# Plano', updatedAt: 3 },
    });
    expect(state.planMode).toBe(false);
  });

  it('accumulates file changes and merges the turn summary without dropping git rows', () => {
    let state = emptyCodeSession('conv-1');
    const change = (path: string, added: number, removed: number): FileChange => ({
      path,
      kind: 'modified',
      added,
      removed,
    });
    state = applyCodeEvent(state, { type: 'file_changed', change: change('a.ts', 3, 1) });
    state = applyCodeEvent(state, { type: 'file_changed', change: change('b.ts', 2, 0) });
    state.changes = {
      ...state.changes!,
      files: [
        ...state.changes!.files,
        { path: 'git.ts', kind: 'modified', added: 9, removed: 4, origin: 'git' },
      ],
      added: 14,
      removed: 5,
    };
    state = applyCodeEvent(state, {
      type: 'workspace_changes',
      summary: {
        turnId: 't1',
        files: [{ path: 'a.ts', kind: 'modified', added: 4, removed: 2, origin: 'session' }],
        added: 4,
        removed: 2,
      },
    });
    expect(state.changes?.files).toHaveLength(3);
    expect(state.changes?.files.find((file) => file.path === 'a.ts')?.added).toBe(4);
    expect(state.changes?.files.find((file) => file.path === 'git.ts')?.added).toBe(9);
    expect(state.changes?.added).toBe(15);
    expect(state.changes?.removed).toBe(6);
    state = applyCodeEvent(state, {
      type: 'workspace_changes',
      summary: { turnId: 't2', files: [], added: 0, removed: 0 },
    });
    expect(state.changes?.files).toHaveLength(3);
  });

  it('tracks the most recent turn separately from the cumulative session', () => {
    let state = emptyCodeSession('conv-1');
    const start = (turnId: string): TurnEvent => ({
      type: 'turn_started',
      turnId,
      userMessageId: `user-${turnId}`,
      assistantMessageId: `assistant-${turnId}`,
    });

    expect(isCodeEvent(start('t1'))).toBe(true);
    state = applyCodeEvent(state, start('t1'));
    expect(state.lastTurnChanges).toEqual({
      turnId: 't1',
      files: [],
      added: 0,
      removed: 0,
    });

    state = applyCodeEvent(state, {
      type: 'file_changed',
      change: { path: 'a.ts', kind: 'modified', added: 2, removed: 1 },
    });
    expect(state.changes?.files).toHaveLength(1);
    expect(state.lastTurnChanges?.files).toHaveLength(1);
    expect(state.lastTurnChanges?.files[0].path).toBe('a.ts');

    state = applyCodeEvent(state, {
      type: 'workspace_changes',
      summary: {
        turnId: 't1',
        files: [{ path: 'a.ts', kind: 'modified', added: 3, removed: 1 }],
        added: 3,
        removed: 1,
      },
    });
    expect(state.lastTurnChanges?.turnId).toBe('t1');
    expect(state.lastTurnChanges?.files).toHaveLength(1);

    state = applyCodeEvent(state, start('t2'));
    expect(state.lastTurnChanges).toEqual({
      turnId: 't2',
      files: [],
      added: 0,
      removed: 0,
    });
    // O acumulado da sessão não é limpo ao começar um novo turno.
    expect(state.changes?.files).toHaveLength(1);
  });

  it('updates context, compaction and jobs', () => {
    let state = emptyCodeSession('conv-1');
    state = applyCodeEvent(state, { type: 'context_stats', stats: context(50_000) });
    expect(state.context?.used).toBe(50_000);
    // `compacted` é o total de mensagens resumidas (não o nº de compactações).
    state = applyCodeEvent(state, {
      type: 'compacted',
      messages: 20,
      tokensFreed: 30_000,
      method: 'anthropic',
    });
    expect(state.context?.compacted).toBe(20);
    expect(state.context?.used).toBe(20_000);
    expect(state.compacting).toBe(false);
    expect(state.compactionWarning).toBeNull();
    expect(state.lastCompactionMethod).toBe('anthropic');
    // O stats seguinte é a fonte canônica do total.
    state = applyCodeEvent(state, {
      type: 'context_stats',
      stats: { ...context(20_000), compacted: 25 },
    });
    expect(state.context?.compacted).toBe(25);
    state = applyCodeEvent(state, { type: 'job_updated', job: job('running') });
    expect(state.jobs).toHaveLength(1);
    state = applyCodeEvent(state, { type: 'job_updated', job: job('done') });
    expect(state.jobs).toHaveLength(1);
    expect(state.jobs[0].status).toBe('done');
  });

  it('tracks compaction lifecycle events', () => {
    let state = emptyCodeSession('conv-1');
    expect(isCodeEvent({ type: 'compaction_started', reason: 'threshold' })).toBe(true);
    expect(
      isCodeEvent({ type: 'compaction_failed', reason: 'threshold', message: 'boom' }),
    ).toBe(true);

    state = applyCodeEvent(state, { type: 'compaction_started', reason: 'threshold' });
    expect(state.compacting).toBe(true);
    expect(state.compactionWarning).toBeNull();
    expect(state.lastCompactionMethod).toBeUndefined();

    state = applyCodeEvent(state, { type: 'compacted', messages: 3, tokensFreed: 1_000 });
    expect(state.compacting).toBe(false);
    expect(state.lastCompactionMethod).toBe('local');

    state = applyCodeEvent(state, { type: 'compaction_started', reason: 'overflow' });
    state = applyCodeEvent(state, {
      type: 'compaction_failed',
      reason: 'overflow',
      message: 'summary failed',
    });
    expect(state.compacting).toBe(false);
    expect(state.compactionWarning).toBe('summary failed');
    // Um novo turno limpa o aviso transitório.
    state = applyCodeEvent(state, {
      type: 'turn_started',
      turnId: 't1',
      userMessageId: 'u1',
      assistantMessageId: 'a1',
    });
    expect(state.compacting).toBe(false);
    expect(state.compactionWarning).toBeNull();
  });

  it('registra a marca de compactação no evento e deduplica por id estável', () => {
    let state = emptyCodeSession('conv-1');
    state = applyCodeEvent(state, {
      type: 'compaction_started',
      reason: 'threshold',
    });
    state = applyCodeEvent(state, {
      type: 'compacted',
      messages: 12,
      tokensFreed: 3_400,
      method: 'anthropic',
      fallbackFrom: 'openai-responses',
      markId: 'compaction-3',
      afterMessageId: 'user-2',
      createdAt: 123,
    });
    expect(state.compacting).toBe(false);
    expect(state.compactions).toEqual([
      {
        id: 'compaction-3',
        messages: 12,
        tokensFreed: 3_400,
        method: 'anthropic',
        fallbackFrom: 'openai-responses',
        afterMessageId: 'user-2',
        createdAt: 123,
      },
    ]);
    // Replay do mesmo evento (reconexão/retry) não duplica o divisor.
    state = applyCodeEvent(state, {
      type: 'compacted',
      messages: 12,
      tokensFreed: 3_400,
      method: 'anthropic',
      fallbackFrom: 'openai-responses',
      markId: 'compaction-3',
      afterMessageId: 'user-2',
      createdAt: 123,
    });
    expect(state.compactions).toHaveLength(1);

    // Evento sem markId (persistência falhou) ganha id determinístico.
    state = applyCodeEvent(state, {
      type: 'compacted',
      messages: 5,
      tokensFreed: 100,
    });
    expect(state.compactions).toHaveLength(2);
    expect(state.compactions[1].method).toBe('local');
    expect(state.compactions[1].afterMessageId).toBeNull();
    expect(state.compactions[1].id).toContain('compacted-end-5-100');
  });

  it('mergeCompactionMarks ordena, funde por id e ignora marcas inválidas', () => {
    const first: CompactionMark = {
      id: 'compaction-2',
      messages: 20,
      tokensFreed: 3_000,
      method: 'local',
      createdAt: 200,
    };
    const earlier: CompactionMark = {
      id: 'compaction-1',
      messages: 10,
      tokensFreed: 1_000,
      method: 'local',
      createdAt: 100,
    };
    const updated: CompactionMark = { ...first, messages: 22, fallbackFrom: 'anthropic' };
    const invalid: CompactionMark = { ...first, id: 'compaction-9', messages: 0 };

    const merged = mergeCompactionMarks([first], [earlier, updated, invalid]);
    expect(merged.map((mark) => mark.id)).toEqual(['compaction-1', 'compaction-2']);
    expect(merged[1]).toEqual(updated);
    expect(mergeCompactionMarks(merged, [])).toEqual(merged);
  });

  it('fromSnapshot preserva as marcas de compactação já carregadas', () => {
    const mark: CompactionMark = {
      id: 'compaction-4',
      messages: 8,
      tokensFreed: 500,
      method: 'local',
      createdAt: 10,
    };
    const previous = { ...emptyCodeSession('conv-1'), compactions: [mark] };
    const next = fromSnapshot(
      {
        conversationId: 'conv-1',
        permissionMode: 'edit',
        planMode: false,
        todos: [],
        jobs: [],
        approvals: [],
      },
      previous,
    );
    expect(next.compactions).toEqual([mark]);
  });

  it('mirrors profile changes and ignores chat events', () => {
    let state = emptyCodeSession('conv-1');
    state = applyCodeEvent(state, {
      type: 'profile_changed',
      profile: 'code',
      permissionMode: 'autonomous',
      planMode: true,
    });
    expect(state.permissionMode).toBe('autonomous');
    expect(state.planMode).toBe(true);
    const textEvent: TurnEvent = { type: 'text_delta', delta: 'oi' };
    expect(isCodeEvent(textEvent)).toBe(false);
    expect(applyCodeEvent(state, textEvent)).toBe(state);
  });

  it('tracks pending questions and the answers resolved by the card', () => {
    const request: AskUserRequest = {
      id: 'ask-1',
      conversationId: 'conv-1',
      toolCallId: 'call-1',
      questions: [
        {
          id: 'db',
          question: 'Qual banco devo usar?',
          options: [{ label: 'SQLite' }, { label: 'Postgres' }],
          multiSelect: false,
        },
      ],
      createdAt: 1,
    };
    let state = emptyCodeSession('conv-1');
    state = applyCodeEvent(state, { type: 'question_requested', request });
    expect(state.questions).toHaveLength(1);
    state = applyCodeEvent(state, {
      type: 'question_resolved',
      requestId: 'ask-1',
      answers: [{ questionId: 'db', selected: ['SQLite'], custom: null }],
      skipped: false,
    });
    expect(state.questions).toHaveLength(0);
    expect(state.questionAnswers['ask-1'].answers[0].selected).toEqual(['SQLite']);
    expect(state.questionAnswers['ask-1'].skipped).toBe(false);
    expect(isCodeEvent({ type: 'question_requested', request })).toBe(true);
  });

  it('tracks pending MCP setup cards and restores them from the snapshot', () => {
    const request: McpSetupRequest = {
      id: 'setup-1',
      conversationId: 'conv-1',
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
    let state = emptyCodeSession('conv-1');
    expect(state.mcpSetups).toEqual([]);
    state = applyCodeEvent(state, { type: 'mcp_setup_requested', request });
    expect(state.mcpSetups).toHaveLength(1);
    expect(state.mcpSetups[0].server.name).toBe('github');
    expect(isCodeEvent({ type: 'mcp_setup_requested', request })).toBe(true);
    state = applyCodeEvent(state, {
      type: 'mcp_setup_resolved',
      requestId: 'setup-1',
      action: 'saved',
      serverName: 'github',
      status: 'connected',
      toolsCount: 2,
    });
    expect(state.mcpSetups).toHaveLength(0);
    expect(isCodeEvent({ type: 'mcp_setup_resolved', requestId: 'setup-1', action: 'saved' })).toBe(
      true,
    );

    const snapshot: CodeSessionState = {
      conversationId: 'conv-1',
      permissionMode: 'edit',
      planMode: false,
      todos: [],
      jobs: [],
      approvals: [],
      mcpSetups: [request],
    };
    expect(fromSnapshot(snapshot, undefined).mcpSetups).toEqual([request]);
  });

  it('restores the authoritative snapshot from the backend', () => {
    const snapshot: CodeSessionState = {
      conversationId: 'conv-1',
      permissionMode: 'read_only',
      planMode: false,
      plan: null,
      todos: [],
      workspace: null,
      context: context(1_000),
      changes: null,
      lastTurnChanges: {
        turnId: 'turn-9',
        files: [{ path: 'src/a.ts', kind: 'modified', added: 1, removed: 0 }],
        added: 1,
        removed: 0,
      },
      jobs: [],
      approvals: [],
    };
    const previous = {
      ...emptyCodeSession('conv-1'),
      approvals: [approval()],
      compacting: true,
      lastCompactionMethod: 'local' as const,
      compactionWarning: 'falhou',
    };
    const next = fromSnapshot(snapshot, previous);
    expect(next.permissionMode).toBe('read_only');
    expect(next.loading).toBe(false);
    expect(next.context?.used).toBe(1_000);
    expect(next.lastTurnChanges?.turnId).toBe('turn-9');
    expect(next.lastTurnChanges?.files[0].path).toBe('src/a.ts');
    // resoluções de UI sobrevivem ao snapshot
    expect(next.resolutions).toBe(previous.resolutions);
    // estado transitório de compactação também (UI-only)
    expect(next.compacting).toBe(true);
    expect(next.lastCompactionMethod).toBe('local');
    expect(next.compactionWarning).toBe('falhou');
  });

  it('preserves a staged Plan intent until the backend snapshot confirms it', () => {
    const snapshot: CodeSessionState = {
      conversationId: 'conv-1',
      permissionMode: 'edit',
      planMode: false,
      todos: [],
      jobs: [],
      approvals: [],
    };
    const previous = { ...emptyCodeSession('conv-1'), pendingPlanMode: true as const };
    const pending = fromSnapshot(snapshot, previous);
    expect(pending.pendingPlanMode).toBe(true);
    expect(pending.planMode).toBe(false);

    const confirmed = fromSnapshot({ ...snapshot, planMode: true }, pending);
    expect(confirmed.planMode).toBe(true);
    expect(confirmed.pendingPlanMode).toBeNull();
  });
});

describe('codeStore — objetivo (Goal)', () => {
  it('aplica goal_updated e considera o evento como de código', () => {
    const goal = goalView();
    const event: TurnEvent = { type: 'goal_updated', goal };
    expect(isCodeEvent(event)).toBe(true);
    const state = applyCodeEvent(emptyCodeSession('conv-1'), event);
    expect(state.goal).toEqual(goal);
  });

  it('preserva as rodadas enquanto é o mesmo objetivo e limpa ao trocar', () => {
    const goal = goalView();
    let state = emptyCodeSession('conv-1');
    state = applyCodeEvent(state, { type: 'goal_updated', goal });
    state = { ...state, goalRounds: [{ index: 1, turnId: 't1', startedAt: 1, outcome: 'done' }] };
    // Nova revisão do MESMO objetivo preserva o histórico e reabre o card.
    state = { ...state, dismissedGoalRevision: 3 };
    state = applyCodeEvent(state, { type: 'goal_updated', goal: { ...goal, revision: 4 } });
    expect(state.goalRounds).toHaveLength(1);
    expect(state.dismissedGoalRevision).toBeNull();
    // Objetivo novo (createdAt diferente) começa com histórico vazio.
    state = applyCodeEvent(state, {
      type: 'goal_updated',
      goal: { ...goal, createdAt: 2, revision: 1 },
    });
    expect(state.goalRounds).toEqual([]);
  });

  it('fromSnapshot mantém o objetivo e o histórico do mesmo objetivo', () => {
    const goal = goalView();
    const snapshot: CodeSessionState = {
      conversationId: 'conv-1',
      permissionMode: 'edit',
      planMode: false,
      goal,
      todos: [],
      jobs: [],
      approvals: [],
    };
    const previous = {
      ...emptyCodeSession('conv-1'),
      goal,
      goalRounds: [{ index: 1, turnId: 't1', startedAt: 1, outcome: 'done' as const }],
      goalStarting: true,
    };
    const next = fromSnapshot(snapshot, previous);
    expect(next.goal).toEqual(goal);
    expect(next.goalRounds).toHaveLength(1);
    expect(next.goalStarting).toBe(false);
    // Snapshot antigo (sem goal) zera o objetivo.
    const cleared = fromSnapshot({ ...snapshot, goal: null }, next);
    expect(cleared.goal).toBeNull();
    expect(cleared.goalRounds).toEqual([]);
  });

  it('keeps the git counters when a file_changed event reports only the edit delta', () => {
    let state: CodeSessionUi = {
      ...emptyCodeSession('conv-1'),
      changes: {
        turnId: null,
        files: [
          { path: 'a.ts', kind: 'modified' as const, added: 40, removed: 5, origin: 'git' as const, staged: true },
        ],
        added: 40,
        removed: 5,
      },
    };
    state = applyCodeEvent(state, {
      type: 'file_changed',
      change: { path: 'a.ts', kind: 'modified', added: 2, removed: 1 },
    });
    // The event delta must not replace the working-tree counters (`+40 −5`).
    expect(state.changes?.files[0]).toMatchObject({
      added: 40,
      removed: 5,
      origin: 'git',
      staged: true,
    });
    expect(state.changes?.added).toBe(40);
    expect(state.changes?.removed).toBe(5);
  });

  it('keeps the git counters when the turn summary arrives', () => {
    let state: CodeSessionUi = {
      ...emptyCodeSession('conv-1'),
      changes: {
        turnId: null,
        files: [{ path: 'a.ts', kind: 'modified' as const, added: 40, removed: 5, origin: 'git' as const }],
        added: 40,
        removed: 5,
      },
    };
    state = applyCodeEvent(state, {
      type: 'workspace_changes',
      summary: {
        turnId: 'turn-1',
        files: [{ path: 'a.ts', kind: 'modified', added: 3, removed: 0, origin: 'session' }],
        added: 3,
        removed: 0,
      },
    });
    expect(state.changes?.files[0]).toMatchObject({ added: 40, removed: 5, origin: 'both' });
    expect(state.changes?.added).toBe(40);
    // The turn card keeps the journal view of the turn.
    expect(state.lastTurnChanges?.files[0].added).toBe(3);
  });
});
