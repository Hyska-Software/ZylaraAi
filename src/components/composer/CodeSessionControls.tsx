import { useTranslation } from 'react-i18next';
import { useState, type ReactNode } from 'react';
import {
  FileSearch,
  ListChecks,
  ListTodo,
  Shield,
  ShieldAlert,
  ShieldCheck,
  SquareTerminal,
  type LucideIcon,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Tooltip,
} from '@/components/ui';
import { JobsBar, PlanCard, SubagentList, TodoCard } from '@/components/agent';
import {
  AGENT_INFO_TILE,
  AGENT_INFO_TILE_TONES,
} from '@/components/agent/agentInfoStyles';
import { AUTONOMOUS_MODE_WARNING_KEY, AUTONOMOUS_MODE_WARNING_TITLE_KEY } from '@/lib/permissionModes';
import { effectivePlanMode, useChatStore, useCodeStore, useUiStore } from '@/lib/store';
import type { PermissionMode } from '@/lib/types';
import { cn } from '@/lib/utils';
import {
  COMPOSER_TOOL_ACTIVE_CLASS,
  COMPOSER_TOOL_CLASS,
  COMPOSER_TOOL_ICON_CLASS,
} from './composerStyles';
import { GoalControls } from './GoalControls';

/** Translation keys of the session permission labels (WORKBENCH §4/§6). */
const PERMISSION_LABEL_KEYS: Record<PermissionMode, string> = {
  read_only: 'permissions.readOnly.label',
  review: 'permissions.review.label',
  edit: 'permissions.edit.label',
  autonomous: 'permissions.autonomous.label',
};

/** Translation keys of the permission descriptions (same as the old header chip). */
const PERMISSION_DESCRIPTION_KEYS: Record<PermissionMode, string> = {
  read_only: 'permissions.readOnly.description',
  review: 'permissions.review.description',
  edit: 'permissions.edit.description',
  autonomous: 'permissions.autonomous.description',
};

const PERMISSION_ICONS: Record<PermissionMode, LucideIcon> = {
  read_only: Shield,
  review: FileSearch,
  edit: ShieldCheck,
  autonomous: ShieldAlert,
};

/** Ordem do menu: da permissão mais restrita para a mais ampla. */
const PERMISSION_ORDER: PermissionMode[] = ['read_only', 'review', 'edit', 'autonomous'];

/** Estilo base dos pills de sessão (tokens do design system). */
const PILL_CLASS_NAME = COMPOSER_TOOL_CLASS;

/**
 * Toggle do modo Plano **somente ícone** (pedido de produto): mesma geometria
 * do botão do objetivo do `GoalControls` (32px, raio de tema), estado
 * comunicado por cor + `aria-pressed`/`aria-label`/tooltip.
 */
const PLAN_ICON_BUTTON_CLASS_NAME = cn(COMPOSER_TOOL_CLASS, COMPOSER_TOOL_ICON_CLASS);

const PLAN_TITLE_ON_KEY = 'session.planTitleOn';
const PLAN_TITLE_OFF_KEY = 'session.planTitleOff';

/** Quiet Clesson note used when one of the info sections has no entries yet. */
function SessionEmptyInfo({
  icon: Icon,
  children,
}: {
  icon: LucideIcon;
  children: ReactNode;
}) {
  return (
    <div className="ui-info-card relative flex min-w-0 shrink-0 items-center gap-2.5 overflow-hidden rounded-2xl px-3.5 py-3">
      <span
        aria-hidden
        className={cn(AGENT_INFO_TILE, AGENT_INFO_TILE_TONES.neutral)}
      >
        <Icon className="size-4" strokeWidth={1.75} />
      </span>
      <p className="min-w-0 text-[12px] leading-relaxed text-foreground-muted">{children}</p>
    </div>
  );
}

export interface CodeSessionControlsProps {
  conversationId: string;
  className?: string;
  /**
   * Intenção `/goal` do turno (badge no campo): o botão do objetivo reflete o
   * estado ativo como o toggle do modo Plano (paridade de ativação).
   */
  goalIntent?: boolean;
  /** Alterna a intenção `/goal`; ausente ⇒ fallback do `GoalControls`. */
  onToggleGoalIntent?: () => void;
  /**
   * Agentes home: the thread does not exist yet. The permission chip edits the
   * persona default (inherited by new threads) and the Plan toggle is staged on
   * the draft, with no plan/tasks/jobs to show.
   */
  draft?: {
    /** Persona default permission mode (what the next thread inherits). */
    permissionMode: PermissionMode;
    /** Applies the mode to the persona; `false` keeps the UI as it was. */
    onChangePermissionMode: (mode: PermissionMode) => Promise<boolean>;
  };
}

/**
 * Controles de sessão do composer no layout Code (WORKBENCH §6): chip do modo
 * de permissão (Leitura/Revisar/Editar/Autônomo), toggle do modo Plano e o
 * popover "Plano e tarefas" (trigger somente ícone + indicadores; estado do
 * plano + progresso dos todos + jobs em segundo plano).
 *
 * O snapshot da sessão vem do `codeStore` (o `chatStore` o carrega ao abrir a
 * conversa); a linha da conversa é o fallback enquanto ele não chegou.
 */
export function CodeSessionControls({
  conversationId,
  className,
  goalIntent,
  onToggleGoalIntent,
  draft,
}: CodeSessionControlsProps) {
  const { t } = useTranslation('code');
  const { t: tc } = useTranslation('composer');
  const session = useCodeStore((state) => state.byConversation[conversationId]);
  const fallbackPermissionMode = useChatStore(
    (state) =>
      state.conversations.find((conversation) => conversation.id === conversationId)?.permissionMode,
  );
  const setPermissionMode = useCodeStore((state) => state.setPermissionMode);
  const killJob = useCodeStore((state) => state.killJob);
  const refreshJobs = useCodeStore((state) => state.refreshJobs);
  const [permissionBusy, setPermissionBusy] = useState(false);
  const [planBusy, setPlanBusy] = useState(false);
  const [planOpen, setPlanOpen] = useState(false);

  // The effective mode comes from the session (snapshot) or the conversation
  // row; the last fallback is the Code factory default (Autonomous) while
  // nothing loaded. On the Agentes home there is no session: the persona
  // default applies.
  const permissionMode = draft
    ? draft.permissionMode
    : (session?.permissionMode ?? fallbackPermissionMode ?? 'autonomous');
  const planMode = effectivePlanMode(session);
  const staged = session?.pendingPlanMode ?? null;
  const plan = session?.plan ?? null;
  const todos = session?.todos ?? [];
  const jobs = session?.jobs ?? [];
  const PermissionIcon = PERMISSION_ICONS[permissionMode];
  const permissionLabel = tc(PERMISSION_LABEL_KEYS[permissionMode]);
  const permissionDescription = tc(PERMISSION_DESCRIPTION_KEYS[permissionMode]);
  const planTitle =
    staged === true ? tc('planMode.pendingTooltip') : tc(planMode ? PLAN_TITLE_ON_KEY : PLAN_TITLE_OFF_KEY);
  const planStateLabel =
    plan?.state === 'planning'
      ? tc('session.planState.planning')
      : plan?.state === 'reviewing'
        ? tc('session.planState.reviewing')
        : plan?.state === 'approved'
          ? tc('session.planState.approved')
          : null;

  const changePermissionMode = async (mode: PermissionMode) => {
    if (permissionBusy || mode === permissionMode) return;
    setPermissionBusy(true);
    try {
      if (draft) {
        const changed = await draft.onChangePermissionMode(mode);
        if (changed && mode === 'autonomous') {
          toast.warning(t(AUTONOMOUS_MODE_WARNING_TITLE_KEY), {
            description: t(AUTONOMOUS_MODE_WARNING_KEY),
          });
        }
        return;
      }
      const changed = await setPermissionMode(conversationId, mode);
      if (changed && mode === 'autonomous') {
        toast.warning(t(AUTONOMOUS_MODE_WARNING_TITLE_KEY), {
          description: t(AUTONOMOUS_MODE_WARNING_KEY),
        });
      }
    } finally {
      setPermissionBusy(false);
    }
  };

  const togglePlanMode = async () => {
    if (planBusy) return;
    const store = useCodeStore.getState();
    // Enabling is staged until a message is sent; cancelling a staged intent is
    // also local. Only releasing a committed mode writes to the backend now.
    if (store.byConversation[conversationId]?.pendingPlanMode != null) {
      store.stagePlanMode(conversationId, null);
      return;
    }
    if (!planMode) {
      store.stagePlanMode(conversationId, true);
      return;
    }
    setPlanBusy(true);
    try {
      await store.setPlanMode(conversationId, false);
    } finally {
      setPlanBusy(false);
    }
  };

  return (
    <div className={cn('flex items-center gap-1', className)}>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            aria-haspopup="menu"
            aria-label={tc('session.permissionAria', { mode: permissionLabel })}
            title={permissionDescription}
            disabled={permissionBusy}
            className={cn(
              PILL_CLASS_NAME,
              'gap-1.5',
              // Narrow composer: icon-only chip, like the Plano/goal toggles.
              '@max-[42rem]:w-8 @max-[42rem]:justify-center @max-[42rem]:px-0',
              // The queue actions add ~5rem to the row while a draft waits
              // during streaming, so collapse the label a bit earlier.
              '@max-[52rem]:[[data-composer-queue]_&]:w-8 @max-[52rem]:[[data-composer-queue]_&]:justify-center @max-[52rem]:[[data-composer-queue]_&]:px-0',
            )}
          >
            <PermissionIcon aria-hidden className="size-4 shrink-0" strokeWidth={1.75} />
            <span className="truncate @max-[42rem]:hidden @max-[52rem]:[[data-composer-queue]_&]:hidden">
              {permissionLabel}
            </span>
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-[min(18rem,calc(100vw-2rem))]">
          <DropdownMenuLabel>{tc('session.permissionMenu')}</DropdownMenuLabel>
          {PERMISSION_ORDER.map((mode) => {
            const ModeIcon = PERMISSION_ICONS[mode];
            return (
              <DropdownMenuItem
                key={mode}
                icon={<ModeIcon className="size-4" />}
                checked={mode === permissionMode}
                onSelect={() => void changePermissionMode(mode)}
              >
                {tc(PERMISSION_LABEL_KEYS[mode])}
              </DropdownMenuItem>
            );
          })}
          <DropdownMenuSeparator />
          <p
            className={cn(
              'px-2 pb-1 text-[11px] leading-relaxed break-words',
              permissionMode === 'autonomous' ? 'text-warning' : 'text-foreground-muted',
            )}
          >
            {permissionDescription}
          </p>
          {draft ? (
            <p className="px-2 pb-1 text-[11px] leading-relaxed break-words text-foreground-subtle">
              {tc('session.permissionDraftHint')}
            </p>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>

      <Tooltip content={planTitle} side="top">
        <button
          type="button"
          aria-label={tc('session.planAria', {
            state: tc(planMode ? 'session.planStateOn' : 'session.planStateOff'),
          })}
          aria-pressed={planMode}
          disabled={planBusy}
          onClick={() => void togglePlanMode()}
          className={cn(PLAN_ICON_BUTTON_CLASS_NAME, planMode && COMPOSER_TOOL_ACTIVE_CLASS)}
        >
          <ListChecks
            aria-hidden
            className={cn('size-4 shrink-0', planMode ? 'text-accent' : undefined)}
            strokeWidth={1.75}
          />
        </button>
      </Tooltip>

      {/* Objetivo da sessão entre o modo Plano e o popover "Plano e tarefas"
          (docs/goals/code-goals/PLAN.md §10.7). */}
      <GoalControls
        conversationId={conversationId}
        goalIntent={goalIntent}
        onToggleGoalIntent={onToggleGoalIntent}
      />

      {/* Trigger somente ícone + indicadores (sem rótulo visível);
          o nome acessível/tooltip carregam o texto completo. */}
      <Popover open={planOpen} onOpenChange={setPlanOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            aria-label={tc('session.planTitle')}
            title={tc('session.planTitle')}
            className={cn(PILL_CLASS_NAME, 'gap-1 px-2')}
          >
            <ListTodo aria-hidden className="size-4 shrink-0" strokeWidth={1.75} />
            {todos.length > 0 ? (
              <span className="text-[11px] tabular-nums text-foreground-muted">
                {todos.filter((todo) => todo.status === 'completed').length}/{todos.length}
              </span>
            ) : null}
            {jobs.length > 0 ? (
              <span
                className="flex items-center gap-0.5 text-[11px] tabular-nums text-foreground-muted"
                title={tc('session.jobsTitle', {
                  running: jobs.filter((job) => job.status === 'running').length,
                  total: jobs.length,
                })}
              >
                <SquareTerminal aria-hidden className="size-3 shrink-0" strokeWidth={1.75} />
                {jobs.length}
              </span>
            ) : null}
          </button>
        </PopoverTrigger>
        <PopoverContent
          align="start"
          side="top"
          sideOffset={8}
          collisionPadding={12}
          className="w-[22rem] max-w-[calc(100vw-2rem)] p-0"
        >
          <div className="flex max-h-[min(32rem,calc(100dvh-10rem))] flex-col gap-2.5 overflow-y-auto overscroll-contain p-3">
            {planStateLabel ? (
              <div className="flex min-w-0 shrink-0 items-center gap-2 px-0.5">
                <span
                  aria-hidden
                  className="flex size-5 shrink-0 items-center justify-center rounded-md bg-accent-soft text-accent ring-1 ring-inset ring-accent/25"
                >
                  <ListChecks className="size-3" strokeWidth={1.75} />
                </span>
                <p className="min-w-0 flex-1 break-words text-[11px] font-semibold leading-snug text-foreground-muted">
                  {tc('session.planWithState', { state: planStateLabel })}
                </p>
              </div>
            ) : null}

            {plan ? (
              <PlanCard
                plan={plan}
                readOnly
                scrollable={false}
                onViewPlan={(view) => {
                  const markdown = view.markdown?.trim();
                  if (!markdown) return;
                  setPlanOpen(false);
                  // Aba central de plano (mesma faixa/prévia dos arquivos da
                  // filetree): Markdown com alternância Documento ⇄ Código.
                  useUiStore.getState().openCodePlan({
                    conversationId,
                    markdown,
                    title: tc('plan.title'),
                    updatedAt: view.updatedAt,
                  });
                }}
              />
            ) : (
              <SessionEmptyInfo icon={ListChecks}>{tc('session.noPlan')}</SessionEmptyInfo>
            )}

            {todos.length > 0 ? (
              <TodoCard todos={todos} scrollable={false} />
            ) : (
              <SessionEmptyInfo icon={ListTodo}>{tc('session.noTasks')}</SessionEmptyInfo>
            )}

            {jobs.length > 0 ? (
              <JobsBar
                jobs={jobs}
                onKill={(jobId) => {
                  void killJob(conversationId, jobId);
                }}
                onOpen={() => {
                  void refreshJobs(conversationId);
                }}
              />
            ) : (
              <SessionEmptyInfo icon={SquareTerminal}>{tc('session.noJobs')}</SessionEmptyInfo>
            )}

            {draft ? null : <SubagentList conversationId={conversationId} />}
          </div>
        </PopoverContent>
      </Popover>
    </div>
  );
}
