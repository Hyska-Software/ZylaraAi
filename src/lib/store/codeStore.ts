import { create } from 'zustand';
import { toast } from 'sonner';
import { api } from '../api';
import { t } from '../i18n';
import type {
  ApprovalDecision,
  ApprovalRequest,
  ApprovalScope,
  AskUserAnswer,
  AskUserRequest,
  ChangesSummary,
  CodeSessionState,
  CompactionMark,
  CompactionMethod,
  ContextStats,
  CreateGoalInput,
  FileChange,
  FileChangeSummary,
  GoalAction,
  GoalRound,
  GoalView,
  JobView,
  McpServerInput,
  McpSetupRequest,
  PermissionMode,
  PlanApprovalChoice,
  PlanView,
  TodoItem,
  TurnEvent,
  UpdateGoalInput,
} from '../types';

/**
 * Draft session key for the Agentes home: the composer configures the next
 * thread before it exists. The first send adopts the intent onto the real id.
 */
export function agentDraftSessionKey(agentId: string): string {
  return `agent-draft:${agentId}`;
}

/**
 * Estado de UI de uma sessão do harness de código (docs/goals/code-harness/
 * WORKBENCH.md §4–§7). Vive separado do `chatStore` porque é ortogonal ao
 * streaming: permissões, plano, tarefas, contexto, alterações, jobs e
 * aprovações da sessão ATIVA.
 *
 * `applyEvent` é um reducer puro (testável) chamado pelo `chatStore` para cada
 * `TurnEvent` do turno em andamento; `load` sincroniza o snapshot autoritativo
 * do backend ao abrir a sessão.
 */
export interface CodeSessionUi {
  conversationId: string;
  permissionMode: PermissionMode;
  /** Authoritative mode read from the backend snapshot. */
  planMode: boolean;
  /**
   * Staged composer intent, not written to the backend until a message is sent.
   * `null` means there is no pending change.
   */
  pendingPlanMode: boolean | null;
  creatorMode: boolean;
  plan: PlanView | null;
  /** Objetivo persistente da sessão (docs/goals/code-goals/PLAN.md). */
  goal: GoalView | null;
  /** Histórico de rodadas (carregado sob demanda pelo painel). */
  goalRounds: GoalRound[];
  goalRoundsLoading: boolean;
  goalRoundsError: string | null;
  /** Guarda síncrona contra duas rodadas iniciadas no mesmo clique/ciclo. */
  goalStarting: boolean;
  /** Revisão do objetivo cujo card de atenção foi dispensado (UI-only). */
  dismissedGoalRevision: number | null;
  todos: TodoItem[];
  context: ContextStats | null;
  /** Marcas de compactação do transcript (histórico + eventos ao vivo). */
  compactions: CompactionMark[];
  /** Compactação de contexto em andamento (eventos `compaction_*`). */
  compacting: boolean;
  /** Lane da última compactação bem-sucedida (UI-only). */
  lastCompactionMethod?: CompactionMethod;
  /** Mensagem da última falha de compactação (limpa no próximo turno). */
  compactionWarning: string | null;
  changes: ChangesSummary | null;
  /** Alterações do turno mais recente (subconjunto de `changes`). */
  lastTurnChanges: ChangesSummary | null;
  jobs: JobView[];
  approvals: ApprovalRequest[];
  /** Perguntas estruturadas pendentes do agente (`ask_user`). */
  questions: AskUserRequest[];
  /** Cards de configuração MCP pendentes (`mcp_manage`). */
  mcpSetups: McpSetupRequest[];
  /** Respostas já dadas (para o card mostrar o estado resolvido). */
  questionAnswers: Record<string, { answers: AskUserAnswer[]; skipped: boolean }>;
  /** Decisões já tomadas nesta sessão (para o card mostrar o estado resolvido). */
  resolutions: Record<string, { decision: ApprovalDecision; scope?: ApprovalScope | null }>;
  loading: boolean;
  error: string | null;
}

/** Approvals, questions and MCP setup cards all block the conversation gate. */
export function sessionPendingCount(session: CodeSessionUi | null | undefined): number {
  if (!session) return 0;
  return session.approvals.length + session.questions.length + (session.mcpSetups?.length ?? 0);
}

export function emptyCodeSession(conversationId: string): CodeSessionUi {
  return {
    conversationId,
    // Fallback antes do snapshot do backend: o padrão de fábrica do Code é
    // Autônomo (a sessão real sempre carrega o modo persistido em seguida).
    permissionMode: 'autonomous',
    planMode: false,
    pendingPlanMode: null,
    creatorMode: false,
    plan: null,
    goal: null,
    goalRounds: [],
    goalRoundsLoading: false,
    goalRoundsError: null,
    goalStarting: false,
    dismissedGoalRevision: null,
    todos: [],
    context: null,
    compactions: [],
    compacting: false,
    compactionWarning: null,
    changes: null,
    lastTurnChanges: null,
    jobs: [],
    approvals: [],
    questions: [],
    mcpSetups: [],
    questionAnswers: {},
    resolutions: {},
    loading: false,
    error: null,
  };
}

/**
 * Mode shown in the composer: a staged toggle wins over the last backend
 * snapshot. The harness never sees `pendingPlanMode` — it is committed by
 * `commitPlanMode` right before a user message becomes a turn.
 */
export function effectivePlanMode(session: CodeSessionUi | undefined): boolean {
  if (!session) return false;
  return session.pendingPlanMode ?? session.planMode;
}

/** Drops a staged value once the backend confirms the same state. */
function alignPendingPlanMode(
  session: CodeSessionUi,
  authoritative: boolean,
): boolean | null {
  return session.pendingPlanMode === authoritative ? null : session.pendingPlanMode;
}

function upsertJob(jobs: JobView[], job: JobView): JobView[] {
  const index = jobs.findIndex((entry) => entry.id === job.id);
  if (index < 0) return [...jobs, job];
  const next = [...jobs];
  next[index] = job;
  return next;
}

/**
 * Merges one `file_changed` event into the cumulative summary.
 *
 * The event carries the delta of **one edit** (`added`/`removed` of that write),
 * while a git-origin row already holds the working-tree counters (`git diff
 * --numstat`) applied by `collect_changes`. Overwriting them made a file with 40
 * pending lines show `+2` until the next snapshot, so git rows keep their
 * counters, stage state and origin — only non-git (journal-only) rows take the
 * event values.
 */
function mergeChange(summary: ChangesSummary | null, change: FileChange): ChangesSummary {
  const files = summary?.files ?? [];
  const existing = files.findIndex((entry) => entry.path === change.path);
  const previous = existing < 0 ? undefined : files[existing];
  const fromGit =
    previous !== undefined && (previous.origin === 'git' || previous.origin === 'both');
  const entry: FileChangeSummary =
    fromGit && previous
      ? {
          ...previous,
          path: change.path,
          kind: change.kind,
          origin: previous.origin ?? 'both',
        }
      : {
        path: change.path,
        kind: change.kind,
        added: change.added ?? 0,
        removed: change.removed ?? 0,
        origin: 'session',
      };
  const nextFiles = existing < 0 ? [...files, entry] : files.map((file, i) => (i === existing ? entry : file));
  return {
    turnId: summary?.turnId ?? null,
    files: nextFiles,
    added: nextFiles.reduce((total, file) => total + (file.added ?? 0), 0),
    removed: nextFiles.reduce((total, file) => total + (file.removed ?? 0), 0),
  };
}

/**
 * `workspace_changes` is the **turn** summary (journal of the turn that just
 * ended), not the whole panel state. Merging keeps the git-only rows and the
 * earlier session edits that came from the last snapshot — replacing would
 * drop their ± counters until the next manual refresh.
 */
function mergeSummary(
  current: ChangesSummary | null,
  incoming: ChangesSummary,
): ChangesSummary {
  if (!current || current.files.length === 0) return incoming;
  const files = new Map(current.files.map((file) => [file.path, file]));
  for (const file of incoming.files) {
    const previous = files.get(file.path);
    /* Same rule as `mergeChange`: a git row keeps the working-tree counters and
       the stage state; the turn summary only marks it as also touched by the
       agent (`both`). */
    const keepGitCounters =
      previous !== undefined &&
      (previous.origin === 'git' || previous.origin === 'both') &&
      (file.origin ?? 'session') === 'session';
    files.set(
      file.path,
      keepGitCounters && previous ? { ...previous, kind: file.kind, origin: 'both' } : file,
    );
  }
  const list = [...files.values()];
  return {
    turnId: incoming.turnId ?? current.turnId ?? null,
    files: list,
    added: list.reduce((total, file) => total + (file.added ?? 0), 0),
    removed: list.reduce((total, file) => total + (file.removed ?? 0), 0),
  };
}

/** Ordem estável para marcas com o mesmo timestamp (seq numérico do id). */
function compactionMarkOrder(id: string): number {
  const match = /^compaction-(\d+)$/.exec(id);
  return match ? Number(match[1]) : 0;
}

function compareCompactionMarks(a: CompactionMark, b: CompactionMark): number {
  return (
    a.createdAt - b.createdAt ||
    compactionMarkOrder(a.id) - compactionMarkOrder(b.id) ||
    a.id.localeCompare(b.id)
  );
}

/**
 * Funde marcas por `id` (evento ao vivo + histórico do detalhe), mantendo a
 * ordem cronológica. Marcas inválidas (`messages <= 0` ou sem id) são ignoradas.
 */
export function mergeCompactionMarks(
  current: readonly CompactionMark[],
  incoming: readonly CompactionMark[],
): CompactionMark[] {
  if (incoming.length === 0) return [...current];
  const byId = new Map(current.map((mark) => [mark.id, mark]));
  for (const mark of incoming) {
    if (!mark.id || !Number.isFinite(mark.messages) || mark.messages <= 0) continue;
    byId.set(mark.id, mark);
  }
  return [...byId.values()].sort(compareCompactionMarks);
}

/** Marca criada a partir do evento `compacted` (id estável quando presente). */
function compactionMarkFromEvent(
  event: Extract<TurnEvent, { type: 'compacted' }>,
): CompactionMark {
  const afterMessageId = event.afterMessageId ?? null;
  return {
    id:
      event.markId ??
      `compacted-${afterMessageId ?? 'end'}-${event.messages}-${event.tokensFreed}`,
    messages: event.messages,
    tokensFreed: event.tokensFreed,
    method: event.method ?? 'local',
    fallbackFrom: event.fallbackFrom ?? null,
    afterMessageId,
    createdAt: event.createdAt ?? Date.now(),
  };
}

/**
 * Reducer puro dos eventos de código. Eventos do Chat são ignorados (o
 * `chatStore` continua dono deles).
 */
export function applyCodeEvent(state: CodeSessionUi, event: TurnEvent): CodeSessionUi {
  switch (event.type) {
    case 'approval_requested': {
      const others = state.approvals.filter((entry) => entry.id !== event.approval.id);
      return { ...state, approvals: [...others, event.approval] };
    }
    case 'approval_resolved': {
      const resolutions = {
        ...state.resolutions,
        [event.approvalId]: {
          decision: event.decision,
          scope: event.scope ?? null,
        },
      };
      return {
        ...state,
        approvals: state.approvals.filter((entry) => entry.id !== event.approvalId),
        resolutions,
      };
    }
    case 'question_requested': {
      const others = state.questions.filter((entry) => entry.id !== event.request.id);
      return { ...state, questions: [...others, event.request] };
    }
    case 'question_resolved': {
      return {
        ...state,
        questions: state.questions.filter((entry) => entry.id !== event.requestId),
        questionAnswers: {
          ...state.questionAnswers,
          [event.requestId]: { answers: event.answers, skipped: event.skipped },
        },
      };
    }
    case 'mcp_setup_requested': {
      const others = state.mcpSetups.filter((entry) => entry.id !== event.request.id);
      return { ...state, mcpSetups: [...others, event.request] };
    }
    case 'mcp_setup_resolved': {
      return {
        ...state,
        mcpSetups: state.mcpSetups.filter((entry) => entry.id !== event.requestId),
      };
    }
    case 'plan_updated': {
      const planMode = event.plan.state === 'planning' || event.plan.state === 'reviewing';
      return {
        ...state,
        plan: event.plan,
        planMode,
        pendingPlanMode: alignPendingPlanMode(state, planMode),
      };
    }
    case 'goal_updated': {
      const previousGoal = state.goal;
      const goal = event.goal;
      // Rodada nova/estado novo invalida o "dispensado" do card de atenção.
      const dismissedGoalRevision =
        previousGoal && previousGoal.revision === goal.revision
          ? state.dismissedGoalRevision
          : null;
      const goalRounds =
        previousGoal && previousGoal.createdAt === goal.createdAt
          ? state.goalRounds
          : [];
      return { ...state, goal, goalRounds, dismissedGoalRevision };
    }
    case 'todos_updated':
      return { ...state, todos: event.todos };
    case 'context_stats':
      return { ...state, context: event.stats };
    case 'compaction_started':
      return { ...state, compacting: true, compactionWarning: null };
    case 'compaction_failed':
      return { ...state, compacting: false, compactionWarning: event.message };
    case 'compacted':
      return {
        ...state,
        compacting: false,
        compactionWarning: null,
        lastCompactionMethod: event.method ?? 'local',
        compactions: mergeCompactionMarks(state.compactions, [
          compactionMarkFromEvent(event),
        ]),
        context: state.context
          ? {
              ...state.context,
              // `ContextStats.compacted` = mensagens resumidas (cumulativo desde
              // o último sumário), não o número de compactações. O próximo
              // `context_stats` traz o valor canônico; aqui usamos o evento para
              // a nota não mostrar "1 mensagem" entre a compactação e o passo.
              compacted: event.messages,
              used: Math.max(0, state.context.used - event.tokensFreed),
            }
          : state.context,
      };
    case 'turn_started':
      /* A new turn starts empty: the filter must not keep last turn's files
         while this turn's edits are still arriving. */
      return {
        ...state,
        compacting: false,
        compactionWarning: null,
        lastTurnChanges: {
          turnId: event.turnId,
          files: [],
          added: 0,
          removed: 0,
        },
      };
    case 'workspace_changes':
      return {
        ...state,
        changes: mergeSummary(state.changes, event.summary),
        lastTurnChanges: event.summary,
      };
    case 'file_changed':
      return {
        ...state,
        changes: mergeChange(state.changes, event.change),
        lastTurnChanges: mergeChange(state.lastTurnChanges, event.change),
      };
    case 'job_updated':
      return { ...state, jobs: upsertJob(state.jobs, event.job) };
    case 'profile_changed':
      return {
        ...state,
        permissionMode: event.permissionMode,
        planMode: event.planMode,
        pendingPlanMode: alignPendingPlanMode(state, event.planMode),
      };
    default:
      return state;
  }
}

/** Eventos que o `chatStore` deve repassar ao `codeStore`. */
export function isCodeEvent(event: TurnEvent): boolean {
  switch (event.type) {
    case 'turn_started':
    case 'approval_requested':
    case 'approval_resolved':
    case 'question_requested':
    case 'question_resolved':
    case 'mcp_setup_requested':
    case 'mcp_setup_resolved':
    case 'plan_updated':
    case 'goal_updated':
    case 'todos_updated':
    case 'context_stats':
    case 'compaction_started':
    case 'compaction_failed':
    case 'compacted':
    case 'workspace_changes':
    case 'file_changed':
    case 'job_updated':
    case 'profile_changed':
      return true;
    default:
      return false;
  }
}

/** Snapshot do backend → estado da UI (preserva o que é só de UI). */
export function fromSnapshot(
  snapshot: CodeSessionState,
  previous: CodeSessionUi | undefined,
): CodeSessionUi {
  const goal = snapshot.goal ?? null;
  const sameGoal =
    Boolean(goal && previous?.goal) && goal!.createdAt === previous!.goal!.createdAt;
  return {
    conversationId: snapshot.conversationId,
    permissionMode: snapshot.permissionMode,
    planMode: snapshot.planMode,
    pendingPlanMode: previous ? alignPendingPlanMode(previous, snapshot.planMode) : null,
    creatorMode: snapshot.creatorMode ?? false,
    plan: snapshot.plan ?? null,
    goal,
    goalRounds: sameGoal ? (previous?.goalRounds ?? []) : [],
    goalRoundsLoading: sameGoal ? (previous?.goalRoundsLoading ?? false) : false,
    goalRoundsError: sameGoal ? (previous?.goalRoundsError ?? null) : null,
    goalStarting: false,
    dismissedGoalRevision: sameGoal ? (previous?.dismissedGoalRevision ?? null) : null,
    todos: snapshot.todos ?? [],
    context: snapshot.context ?? null,
    compactions: previous?.compactions ?? [],
    compacting: previous?.compacting ?? false,
    lastCompactionMethod: previous?.lastCompactionMethod,
    compactionWarning: previous?.compactionWarning ?? null,
    changes: snapshot.changes ?? null,
    lastTurnChanges: snapshot.lastTurnChanges ?? null,
    jobs: snapshot.jobs ?? [],
    approvals: snapshot.approvals ?? [],
    questions: snapshot.questions ?? [],
    mcpSetups: snapshot.mcpSetups ?? [],
    questionAnswers: previous?.questionAnswers ?? {},
    resolutions: previous?.resolutions ?? {},
    loading: false,
    error: null,
  };
}

interface CodeStoreState {
  byConversation: Record<string, CodeSessionUi>;
  load: (conversationId: string) => Promise<void>;
  refresh: (conversationId: string) => Promise<void>;
  reset: (conversationId?: string) => void;
  /**
   * Moves the Agentes home draft intent (Plan mode armed before the thread
   * exists) onto the freshly created conversation.
   */
  adoptDraftSession: (draftKey: string, conversationId: string) => void;
  applyEvent: (conversationId: string, event: TurnEvent) => void;
  respondApproval: (
    conversationId: string,
    approvalId: string,
    decision: ApprovalDecision,
    options?: {
      scope?: ApprovalScope | null;
      feedback?: string | null;
      choice?: PlanApprovalChoice | null;
      planMarkdown?: string | null;
      remember?: boolean;
    },
  ) => Promise<boolean>;
  respondQuestion: (
    conversationId: string,
    requestId: string,
    answers: AskUserAnswer[],
    skipped?: boolean,
  ) => Promise<boolean>;
  respondMcpSetup: (
    conversationId: string,
    requestId: string,
    action: 'save' | 'cancel',
    input?: McpServerInput,
  ) => Promise<{ ok: boolean; error?: string; authRequired?: boolean; serverName?: string | null }>;
  setPermissionMode: (conversationId: string, mode: PermissionMode) => Promise<boolean>;
  /** Authoritative write, used only to release a committed Plan mode immediately. */
  setPlanMode: (conversationId: string, enabled: boolean) => Promise<boolean>;
  /** Stages a composer toggle in the renderer; never writes to the backend. */
  stagePlanMode: (conversationId: string, enabled: boolean | null) => void;
  /**
   * Commits a staged (or explicitly forced, for a queued item) Plan mode right
   * before a message becomes a turn. Returns false on IPC failure.
   */
  commitPlanMode: (conversationId: string, forced?: boolean | null) => Promise<boolean>;
  /** Liga/desliga o modo Plugin Creator (`/creator`) da sessão Code. */
  setCreatorMode: (conversationId: string, enabled: boolean) => Promise<boolean>;
  /** Cria o objetivo da sessão (UI: diálogo "Criar e começar"). */
  createGoal: (conversationId: string, input: CreateGoalInput) => Promise<boolean>;
  /**
   * Aplica uma ação do usuário sobre o objetivo, com CAS (`expectedRevision`)
   * e atualização otimista nos toggles de pausa/continuidade. Sempre substitui
   * o estado pelo snapshot autoritativo do backend.
   */
  updateGoal: (
    conversationId: string,
    action: GoalAction,
    input?: UpdateGoalInput | null,
    expectedRevision?: number | null,
  ) => Promise<boolean>;
  /** Carrega o histórico de rodadas para o painel central. */
  loadGoalRounds: (conversationId: string, limit?: number) => Promise<void>;
  /** Dispensa o card de atenção desta revisão (UI-only). */
  dismissGoalAttention: (conversationId: string, revision: number) => void;
  /** Guarda síncrona do driver de rodadas (não confundir com `busy` de IPC). */
  setGoalStarting: (conversationId: string, starting: boolean) => void;
  refreshJobs: (conversationId: string) => Promise<void>;
  killJob: (conversationId: string, jobId: string) => Promise<void>;
  revertTurn: (conversationId: string, turnId: string) => Promise<boolean>;
  revertFile: (conversationId: string, path: string) => Promise<boolean>;
  /** Funde marcas de compactação carregadas do detalhe da conversa. */
  setCompactions: (conversationId: string, marks: readonly CompactionMark[]) => void;
  /** Limpa só o estado transitório de compactação (cancelamento/erro do turno). */
  settleCompaction: (conversationId: string) => void;
  /** `/compact` manual: marca o andamento, executa e recarrega snapshot/marcas. */
  compact: (conversationId: string) => Promise<boolean>;
}

function patch(
  state: Record<string, CodeSessionUi>,
  conversationId: string,
  update: (current: CodeSessionUi) => CodeSessionUi,
): Record<string, CodeSessionUi> {
  const current = state[conversationId] ?? emptyCodeSession(conversationId);
  return { ...state, [conversationId]: update(current) };
}

/**
 * Atualização otimista dos toggles do objetivo (pausa/retomada/armar/desarmar).
 * `null` = ação sem otimista (o snapshot do backend é a resposta).
 */
function optimisticGoal(goal: GoalView | null, action: GoalAction): GoalView | null {
  if (!goal) return null;
  switch (action) {
    case 'pause':
      return {
        ...goal,
        status: 'paused',
        autoContinue: false,
        pauseReason: 'user',
        pauseDetail: null,
      };
    case 'resume':
      return {
        ...goal,
        status: 'active',
        autoContinue: true,
        pauseReason: null,
        pauseDetail: null,
        blockerReason: null,
        blockerStreak: 0,
        stalledRounds: 0,
      };
    case 'arm':
      return { ...goal, autoContinue: true };
    case 'disarm':
      return { ...goal, autoContinue: false };
    default:
      return null;
  }
}

export const useCodeStore = create<CodeStoreState>()((set, get) => ({
  byConversation: {},

  load: async (conversationId) => {
    set((state) => ({ byConversation: patch(state.byConversation, conversationId, (current) => ({ ...current, loading: true, error: null })) }));
    try {
      const snapshot = await api.getCodeSessionState(conversationId);
      set((state) => ({
        byConversation: {
          ...state.byConversation,
          [conversationId]: fromSnapshot(snapshot, state.byConversation[conversationId]),
        },
      }));
    } catch (error) {
      set((state) => ({
        byConversation: patch(state.byConversation, conversationId, (current) => ({
          ...current,
          loading: false,
          error: String(error),
        })),
      }));
    }
  },

  refresh: async (conversationId) => {
    try {
      const snapshot = await api.getCodeSessionState(conversationId);
      set((state) => ({
        byConversation: {
          ...state.byConversation,
          [conversationId]: fromSnapshot(snapshot, state.byConversation[conversationId]),
        },
      }));
    } catch {
      // Silencioso: a UI mantém o último snapshot conhecido.
    }
  },

  reset: (conversationId) => {
    if (!conversationId) {
      set({ byConversation: {} });
      return;
    }
    set((state) => {
      const next = { ...state.byConversation };
      delete next[conversationId];
      return { byConversation: next };
    });
  },

  adoptDraftSession: (draftKey, conversationId) => {
    set((state) => {
      const draft = state.byConversation[draftKey];
      if (!draft) return state;
      const byConversation = { ...state.byConversation };
      delete byConversation[draftKey];
      // Only the composer intent travels: permission, plan and tasks of the
      // thread come from the authoritative backend snapshot.
      if (draft.pendingPlanMode !== null) {
        byConversation[conversationId] = {
          ...(byConversation[conversationId] ?? emptyCodeSession(conversationId)),
          pendingPlanMode: draft.pendingPlanMode,
        };
      }
      return { byConversation };
    });
  },

  applyEvent: (conversationId, event) => {
    if (!isCodeEvent(event)) return;
    set((state) => {
      // Chat conversations also emit `turn_started`; don't create a code
      // session entry just because a turn began there.
      if (event.type === 'turn_started' && !state.byConversation[conversationId]) {
        return state;
      }
      return {
        byConversation: patch(state.byConversation, conversationId, (current) =>
          applyCodeEvent(current, event),
        ),
      };
    });
  },

  setCompactions: (conversationId, marks) => {
    if (marks.length === 0) return;
    set((state) => {
      const current = state.byConversation[conversationId];
      const compactions = mergeCompactionMarks(current?.compactions ?? [], marks);
      if (!current && compactions.length === 0) return state;
      if (
        current &&
        compactions.length === current.compactions.length &&
        compactions.every((mark, index) => mark === current.compactions[index])
      ) {
        return state;
      }
      const base = current ?? emptyCodeSession(conversationId);
      return {
        byConversation: {
          ...state.byConversation,
          [conversationId]: { ...base, compactions },
        },
      };
    });
  },

  settleCompaction: (conversationId) => {
    set((state) => {
      const current = state.byConversation[conversationId];
      if (!current?.compacting) return state;
      return {
        byConversation: {
          ...state.byConversation,
          [conversationId]: { ...current, compacting: false },
        },
      };
    });
  },

  respondApproval: async (conversationId, approvalId, decision, options) => {
    try {
      const ok = await api.respondApproval(approvalId, decision, {
        scope: options?.scope ?? null,
        feedback: options?.feedback ?? null,
        choice: options?.choice ?? null,
        planMarkdown: options?.planMarkdown ?? null,
      });
      if (!ok) {
        toast.error(t('code:store.approvalUnavailable'), {
          description: t('code:store.refreshing'),
        });
        await get().refresh(conversationId);
        return false;
      }
      // Decisão de plano muda modo/permissão e projeção: sincroniza o snapshot
      // (o evento `plan_updated` é emitido depois que a tool destrava).
      if (options?.choice) await get().refresh(conversationId);
      return ok;
    } catch (error) {
      toast.error(t('code:store.approvalError'), { description: String(error) });
      return false;
    }
  },

  respondQuestion: async (conversationId, requestId, answers, skipped = false) => {
    const dropQuestion = (record: { answers: AskUserAnswer[]; skipped: boolean }) =>
      set((state) => ({
        byConversation: patch(state.byConversation, conversationId, (current) => ({
          ...current,
          questions: current.questions.filter((entry) => entry.id !== requestId),
          questionAnswers: {
            ...current.questionAnswers,
            [requestId]: record,
          },
        })),
      }));
    try {
      const ok = await api.respondQuestion(requestId, answers, skipped);
      if (ok) {
        dropQuestion({ answers, skipped });
        return true;
      }
      // A pergunta já não existe no backend (turno cancelado/expirado): o card
      // não pode ficar preso na UI esperando uma resposta que nunca será aceita.
      dropQuestion({ answers: [], skipped: true });
      await get().refresh(conversationId);
      return true;
    } catch (error) {
      const message = String(error);
      if (message.includes('QUESTION_NOT_FOUND')) {
        dropQuestion({ answers: [], skipped: true });
        await get().refresh(conversationId);
        return true;
      }
      toast.error(t('code:store.answerError'), { description: message });
      return false;
    }
  },

  respondMcpSetup: async (conversationId, requestId, action, input) => {
    try {
      const outcome = await api.respondMcpSetup(requestId, action, input);
      if (outcome.action === 'saved' || outcome.action === 'cancelled') {
        set((state) => ({
          byConversation: patch(state.byConversation, conversationId, (current) => ({
            ...current,
            mcpSetups: current.mcpSetups.filter((entry) => entry.id !== requestId),
          })),
        }));
        return { ok: true };
      }
      if (outcome.action === 'auth_required') {
        return {
          ok: false,
          authRequired: true,
          serverName: outcome.server?.name ?? null,
        };
      }
      return { ok: false };
    } catch (error) {
      const message = String(error);
      if (message.includes('MCP_SETUP_ALREADY_RESOLVED')) {
        // The pending setup expired or was resolved elsewhere; keeping the
        // card would leave a form that can never be saved again.
        set((state) => ({
          byConversation: patch(state.byConversation, conversationId, (current) => ({
            ...current,
            mcpSetups: current.mcpSetups.filter((entry) => entry.id !== requestId),
          })),
        }));
        toast.error(t('code:store.mcpSetupExpired'));
      }
      // Keep the card open so the user can fix the form and retry.
      return { ok: false, error: message };
    }
  },

  setPermissionMode: async (conversationId, mode) => {
    const previous = get().byConversation[conversationId];
    set((state) => ({
      byConversation: patch(state.byConversation, conversationId, (current) => ({
        ...current,
        permissionMode: mode,
      })),
    }));
    try {
      const snapshot = await api.setPermissionMode(conversationId, mode);
      set((state) => ({
        byConversation: { ...state.byConversation, [conversationId]: fromSnapshot(snapshot, previous) },
      }));
      return true;
    } catch (error) {
      if (previous) {
        set((state) => ({ byConversation: { ...state.byConversation, [conversationId]: previous } }));
      }
      toast.error(t('code:store.permissionError'), { description: String(error) });
      return false;
    }
  },

  setPlanMode: async (conversationId, enabled) => {
    const previous = get().byConversation[conversationId];
    // Otimista, como o chip de permissão: o toggle responde antes do IPC.
    set((state) => ({
      byConversation: patch(state.byConversation, conversationId, (current) => ({
        ...current,
        planMode: enabled,
      })),
    }));
    try {
      const snapshot = await api.setPlanMode(conversationId, enabled);
      set((state) => ({
        byConversation: {
          ...state.byConversation,
          [conversationId]: { ...fromSnapshot(snapshot, previous), pendingPlanMode: null },
        },
      }));
      return true;
    } catch (error) {
      if (previous) {
        set((state) => ({
          byConversation: { ...state.byConversation, [conversationId]: previous },
        }));
      }
      toast.error(t('code:store.planModeError'), { description: String(error) });
      return false;
    }
  },

  stagePlanMode: (conversationId, enabled) => {
    set((state) => ({
      byConversation: patch(state.byConversation, conversationId, (current) => ({
        ...current,
        // Re-selecting the state already on screen cancels the staged intent.
        pendingPlanMode:
          enabled === null || enabled === effectivePlanMode(current) ? null : enabled,
      })),
    }));
  },

  commitPlanMode: async (conversationId, forced) => {
    const current = get().byConversation[conversationId];
    const target = forced === undefined ? (current?.pendingPlanMode ?? null) : forced;
    if (target === null) return true;
    if (current?.planMode === target) {
      if (current.pendingPlanMode !== null) {
        set((state) => ({
          byConversation: patch(state.byConversation, conversationId, (session) => ({
            ...session,
            pendingPlanMode: null,
          })),
        }));
      }
      return true;
    }
    try {
      const snapshot = await api.setPlanMode(conversationId, target);
      set((state) => ({
        byConversation: {
          ...state.byConversation,
          [conversationId]: { ...fromSnapshot(snapshot, current), pendingPlanMode: null },
        },
      }));
      return true;
    } catch (error) {
      // The turn must not start with the wrong mode, so the staged intent stays
      // visible and the caller (send/queue) aborts instead of dispatching.
      toast.error(t('code:store.planModeError'), { description: String(error) });
      return false;
    }
  },

  setCreatorMode: async (conversationId, enabled) => {
    const previous = get().byConversation[conversationId];
    set((state) => ({
      byConversation: patch(state.byConversation, conversationId, (current) => ({
        ...current,
        creatorMode: enabled,
      })),
    }));
    try {
      const snapshot = await api.setCreatorMode(conversationId, enabled);
      set((state) => ({
        byConversation: {
          ...state.byConversation,
          [conversationId]: fromSnapshot(snapshot, previous),
        },
      }));
      return true;
    } catch (error) {
      if (previous) {
        set((state) => ({
          byConversation: { ...state.byConversation, [conversationId]: previous },
        }));
      }
      toast.error(t('code:store.creatorModeError'), { description: String(error) });
      return false;
    }
  },

  createGoal: async (conversationId, input) => {
    try {
      const snapshot = await api.createGoal(conversationId, input);
      set((state) => ({
        byConversation: {
          ...state.byConversation,
          [conversationId]: fromSnapshot(snapshot, state.byConversation[conversationId]),
        },
      }));
      return true;
    } catch (error) {
      toast.error(t('code:store.goalCreateError'), { description: String(error) });
      return false;
    }
  },

  updateGoal: async (conversationId, action, input, expectedRevision) => {
    const previous = get().byConversation[conversationId];
    const optimistic = optimisticGoal(previous?.goal ?? null, action);
    if (optimistic) {
      set((state) => ({
        byConversation: patch(state.byConversation, conversationId, (current) => ({
          ...current,
          goal: optimistic,
        })),
      }));
    }
    try {
      const snapshot = await api.updateGoal(
        conversationId,
        action,
        input ?? null,
        expectedRevision ?? previous?.goal?.revision ?? null,
      );
      set((state) => ({
        byConversation: {
          ...state.byConversation,
          [conversationId]: fromSnapshot(snapshot, state.byConversation[conversationId]),
        },
      }));
      return true;
    } catch (error) {
      if (previous) {
        set((state) => ({
          byConversation: { ...state.byConversation, [conversationId]: previous },
        }));
      }
      const message = String(error);
      if (message.includes('GOAL_STALE_REVISION')) {
        toast.error(t('code:store.goalChanged'), {
          description: t('code:store.refreshing'),
        });
        await get().refresh(conversationId);
      } else {
        toast.error(t('code:store.goalUpdateError'), { description: message });
      }
      return false;
    }
  },

  loadGoalRounds: async (conversationId, limit = 100) => {
    set((state) => ({
      byConversation: patch(state.byConversation, conversationId, (current) => ({
        ...current,
        goalRoundsLoading: true,
        goalRoundsError: null,
      })),
    }));
    try {
      const goalRounds = await api.listGoalRounds(conversationId, limit);
      set((state) => ({
        byConversation: patch(state.byConversation, conversationId, (current) => ({
          ...current,
          goalRounds,
          goalRoundsLoading: false,
        })),
      }));
    } catch (error) {
      set((state) => ({
        byConversation: patch(state.byConversation, conversationId, (current) => ({
          ...current,
          goalRoundsLoading: false,
          goalRoundsError: String(error),
        })),
      }));
    }
  },

  dismissGoalAttention: (conversationId, revision) => {
    set((state) => ({
      byConversation: patch(state.byConversation, conversationId, (current) => ({
        ...current,
        dismissedGoalRevision: revision,
      })),
    }));
  },

  setGoalStarting: (conversationId, goalStarting) => {
    set((state) => ({
      byConversation: patch(state.byConversation, conversationId, (current) => ({
        ...current,
        goalStarting,
      })),
    }));
  },

  refreshJobs: async (conversationId) => {
    try {
      const jobs = await api.listJobs(conversationId);
      set((state) => ({
        byConversation: patch(state.byConversation, conversationId, (current) => ({ ...current, jobs })),
      }));
    } catch {
      // silencioso
    }
  },

  killJob: async (conversationId, jobId) => {
    try {
      const job = await api.killJob(jobId);
      set((state) => ({
        byConversation: patch(state.byConversation, conversationId, (current) => ({
          ...current,
          jobs: upsertJob(current.jobs, job),
        })),
      }));
    } catch (error) {
      toast.error(t('code:store.jobKillError'), { description: String(error) });
    }
  },

  revertTurn: async (conversationId, turnId) => {
    try {
      const ok = await api.revertTurn(conversationId, turnId);
      if (ok) {
        toast.success(t('code:store.turnReverted'));
        await get().refresh(conversationId);
      }
      return ok;
    } catch (error) {
      toast.error(t('code:store.turnRevertError'), { description: String(error) });
      return false;
    }
  },

  revertFile: async (conversationId, path) => {
    try {
      const ok = await api.revertFile(conversationId, path);
      if (ok) {
        toast.success(t('code:store.fileReverted', { path }));
        await get().refresh(conversationId);
      }
      return ok;
    } catch (error) {
      toast.error(t('code:store.fileRevertError'), { description: String(error) });
      return false;
    }
  },

  compact: async (conversationId) => {
    if (get().byConversation[conversationId]?.compacting) return false;
    set((state) => ({
      byConversation: patch(state.byConversation, conversationId, (current) => ({
        ...current,
        compacting: true,
        compactionWarning: null,
      })),
    }));
    try {
      const ok = await api.compactSession(conversationId);
      if (!ok) {
        set((state) => ({
          byConversation: patch(state.byConversation, conversationId, (current) => ({
            ...current,
            compacting: false,
          })),
        }));
        return false;
      }
      await get().refresh(conversationId);
      try {
        const detail = await api.getConversation(conversationId);
        if (detail?.compactions) get().setCompactions(conversationId, detail.compactions);
      } catch {
        // A marca persistida aparece na próxima abertura da conversa.
      }
      set((state) => ({
        byConversation: patch(state.byConversation, conversationId, (current) => ({
          ...current,
          compacting: false,
          compactionWarning: null,
        })),
      }));
      return true;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      set((state) => ({
        byConversation: patch(state.byConversation, conversationId, (current) => ({
          ...current,
          compacting: false,
          compactionWarning: message,
        })),
      }));
      throw error;
    }
  },
}));
