import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertCircle, Ban, ListChecks, Loader2, Play, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import { useShallow } from 'zustand/react/shallow';

import { AgentAvatar } from './AgentAvatar';
import { AgentConfirmDialog } from './AgentConfirmDialog';
import { AgentDialogBody } from './AgentDialogBody';
import { AgentIconTile } from './AgentSurfaces';
import { AgentTaskResponseForm } from './AgentTaskResponseForm';
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Spinner,
} from '@/components/ui';
import { api } from '@/lib/api';
import { formatCurrency, formatDateTime } from '@/lib/i18n/format';
import { selectActiveAgents, useAgentStore, useChatStore, useUiStore } from '@/lib/store';
import type { Agent, AgentChannel, AgentTask } from '@/lib/types';
import {
  TASK_BOARD_COLUMNS,
  TASK_RESUMABLE_STATUSES,
  taskStatusMeta,
} from './agentTaskStatus';

const CANCELLABLE: Record<string, true> = {
  queued: true,
  accepted: true,
  running: true,
  waiting_input: true,
  waiting_approval: true,
  handoff_pending: true,
  review: true,
};

const REASSIGNABLE: Record<string, true> = {
  accepted: true,
  running: true,
  waiting_input: true,
  waiting_approval: true,
  review: true,
};

function TaskBoardColumn({
  id,
  title,
  count,
  children,
}: {
  id: string;
  title: string;
  count: number;
  children: ReactNode;
}) {
  const headingId = `task-column-${id}`;
  return (
    <section
      aria-labelledby={headingId}
      className="flex max-h-[min(30rem,58vh)] min-h-40 min-w-0 flex-col gap-2 rounded-2xl bg-surface/60 p-2.5"
    >
      <h3
        id={headingId}
        className="flex shrink-0 items-center justify-between gap-2 px-1 text-[11px] font-semibold uppercase tracking-wider text-foreground-subtle"
      >
        <span className="truncate">{title}</span>
        <span className="shrink-0 rounded-full bg-surface-hover/70 px-2 py-0.5 text-[10.5px] font-medium normal-case tabular-nums text-foreground-muted">
          {count}
        </span>
      </h3>
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-contain pr-0.5">
        {children}
      </div>
    </section>
  );
}

function TaskBoardCard({
  task,
  agent,
  agents,
  channels,
  busy,
  delay,
  onOpen,
  onResume,
  onReassign,
  onCancel,
}: {
  task: AgentTask;
  agent: Agent | undefined;
  agents: Agent[];
  channels: AgentChannel[];
  busy: boolean;
  delay: number;
  onOpen: (task: AgentTask) => void;
  onResume: (task: AgentTask) => void;
  onReassign: (task: AgentTask, toAgentId: string) => void;
  onCancel: (task: AgentTask) => void;
}) {
  const { t } = useTranslation('agents');
  const meta = taskStatusMeta(task.status);
  const reassignable = Boolean(REASSIGNABLE[task.status]);
  const cancellable = Boolean(CANCELLABLE[task.status]);
  const channel = task.channelId
    ? channels.find((item) => item.id === task.channelId)
    : undefined;
  const candidates = agents.filter(
    (entry) =>
      entry.id !== task.ownerAgentId &&
      (!channel || channel.memberIds.includes(entry.id)),
  );

  return (
    <article
      style={delay ? { animationDelay: `${delay}ms` } : undefined}
      className="ui-card agent-reveal min-w-0 rounded-2xl bg-surface p-3 transition-colors hover:bg-surface-hover/80 focus-within:bg-surface-hover/60"
    >
      <button
        type="button"
        onClick={() => onOpen(task)}
        className="group block w-full min-w-0 rounded-xl text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
      >
        <span className="flex min-w-0 flex-wrap items-center gap-1.5">
          <Badge tone={meta.badge}>{t(meta.labelKey as never)}</Badge>
        </span>
        <span className="mt-1.5 line-clamp-2 block text-[13px] font-semibold leading-snug tracking-tight text-foreground transition-colors group-hover:text-accent">
          {task.title}
        </span>
        <span className="mt-1.5 flex min-w-0 items-center gap-1.5 text-[11px] text-foreground-muted">
          {agent ? <AgentAvatar avatar={agent.avatar} size="xs" /> : null}
          <span className="truncate">{agent?.name ?? task.ownerAgentId}</span>
        </span>
        <span className="mt-1.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] tabular-nums text-foreground-muted">
          <span>{t('tasks.turns', { count: task.maxTurns })}</span>
          <span aria-hidden="true">·</span>
          <span>{formatCurrency(task.maxCost)}</span>
        </span>
      </button>

      <p className="mt-2 text-[10.5px] tabular-nums text-foreground-subtle">
        {t('tasks.updatedAt', { date: formatDateTime(task.updatedAt) })}
      </p>

      {task.status === 'waiting_input' ? (
        <AgentTaskResponseForm taskId={task.id} />
      ) : TASK_RESUMABLE_STATUSES.includes(task.status) ? (
        <Button
          size="sm"
          variant="secondary"
          className="mt-2 w-full"
          disabled={busy}
          onClick={() => onResume(task)}
        >
          {busy ? (
            <Loader2 aria-hidden="true" className="mr-1.5 size-3.5 animate-spin" />
          ) : (
            <Play aria-hidden="true" className="mr-1.5 size-3.5" />
          )}
          {t('tasks.resume')}
        </Button>
      ) : null}

      {reassignable ? (
        <>
          <Select
            value=""
            onValueChange={(value) => {
              if (value) onReassign(task, value);
            }}
          >
            <SelectTrigger
              aria-label={t('tasks.reassignAria', { title: task.title })}
              size="sm"
              className="mt-2 w-full text-[11px]"
              disabled={busy}
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="">{t('tasks.reassign')}</SelectItem>
              {candidates.map((entry) => (
                <SelectItem key={entry.id} value={entry.id}>
                  {entry.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button
            size="sm"
            variant="ghost"
            className="mt-1.5 w-full hover:text-danger"
            disabled={busy}
            onClick={() => onCancel(task)}
          >
            {busy ? (
              <Loader2 aria-hidden="true" className="mr-1.5 size-3.5 animate-spin" />
            ) : (
              <Ban aria-hidden="true" className="mr-1.5 size-3.5" />
            )}
            {t('tasks.cancel')}
          </Button>
        </>
      ) : cancellable ? (
        <Button
          size="sm"
          variant="ghost"
          className="mt-2 w-full hover:text-danger"
          disabled={busy}
          onClick={() => onCancel(task)}
        >
          {busy ? (
            <Loader2 aria-hidden="true" className="mr-1.5 size-3.5 animate-spin" />
          ) : (
            <Ban aria-hidden="true" className="mr-1.5 size-3.5" />
          )}
          {t('tasks.cancel')}
        </Button>
      ) : null}
    </article>
  );
}

/** Global kanban of delegated tasks across every agent/channel. */
export function AgentTaskBoardDialog({
  open,
  onOpenChange,
  channelId,
  ownerAgentId,
  title,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  channelId?: string;
  ownerAgentId?: string;
  title?: string;
}) {
  const { t } = useTranslation('agents');
  const agents = useAgentStore(useShallow(selectActiveAgents));
  const conversations = useChatStore((state) => state.conversations);
  const openConversation = useChatStore((state) => state.openConversation);
  const [tasks, setTasks] = useState<AgentTask[]>([]);
  const [channels, setChannels] = useState<AgentChannel[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [cancelTarget, setCancelTarget] = useState<AgentTask | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [nextTasks, nextChannels] = await Promise.all([
        api.listAgentTasks({ channelId, ownerAgentId }),
        api.listAgentChannels(),
      ]);
      setTasks(nextTasks);
      setChannels(nextChannels);
    } catch (caught) {
      setError(String(caught));
    } finally {
      setLoading(false);
    }
  }, [channelId, ownerAgentId]);

  useEffect(() => {
    if (!open) return;
    void load();
    const reload = () => void load();
    window.addEventListener('zylara:agent-task-updated', reload);
    return () => window.removeEventListener('zylara:agent-task-updated', reload);
  }, [open, load]);

  const agentById = (id: string): Agent | undefined =>
    agents.find((agent) => agent.id === id);

  const focusTask = (task: AgentTask) => {
    if (!task.conversationId) {
      toast.info(t('tasks.noThreadTitle'), {
        description: t('tasks.noThreadDescription'),
      });
      return;
    }
    const conversation = conversations.find((entry) => entry.id === task.conversationId);
    useUiStore.getState().setLayoutMode('agent');
    if (conversation?.agentId ?? task.ownerAgentId) {
      useUiStore.getState().setActiveAgentId(conversation?.agentId ?? task.ownerAgentId);
    }
    void openConversation(task.conversationId);
    onOpenChange(false);
  };

  const cancel = async (task: AgentTask) => {
    setBusyId(task.id);
    try {
      const updated = await api.cancelAgentTask(task.id);
      setTasks((current) =>
        current.map((entry) => (entry.id === updated.id ? updated : entry)),
      );
      toast.success(t('tasks.cancelled'));
    } catch (caught) {
      toast.error(t('tasks.cancelError'), { description: String(caught) });
    } finally {
      setBusyId(null);
    }
  };

  const resume = async (task: AgentTask) => {
    setBusyId(task.id);
    try {
      const updated = await api.resumeAgentTask(task.id);
      setTasks((current) =>
        current.map((entry) => (entry.id === updated.id ? updated : entry)),
      );
      toast.success(t('tasks.resumed'));
    } catch (caught) {
      toast.error(t('tasks.resumeError'), { description: String(caught) });
    } finally {
      setBusyId(null);
    }
  };

  const reassign = async (task: AgentTask, toAgentId: string) => {
    if (!toAgentId || toAgentId === task.ownerAgentId) return;
    setBusyId(task.id);
    try {
      const updated = await api.reassignAgentTask(task.id, toAgentId);
      setTasks((current) =>
        current.map((entry) => (entry.id === updated.id ? updated : entry)),
      );
      toast.success(t('tasks.reassigned'), { description: updated.title });
    } catch (caught) {
      toast.error(t('tasks.reassignError'), { description: String(caught) });
    } finally {
      setBusyId(null);
    }
  };

  const showInitialLoading = loading && tasks.length === 0 && !error;
  const showBoard =
    !showInitialLoading && (tasks.length > 0 || (!loading && !error));

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-w-[min(88rem,calc(100vw-2rem))]">
          <DialogHeader className="border-b border-border/70 pb-4 pr-12">
            <div className="flex items-start gap-3">
              <AgentIconTile icon={ListChecks} tone="accent" size="md" />
              <div className="min-w-0 flex-1">
                <DialogTitle className="text-[16px]">
                  {title ?? t('tasks.title')}
                </DialogTitle>
                <DialogDescription className="mt-1 text-[12px] leading-relaxed">
                  {t('tasks.description')}
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>

          <AgentDialogBody className="space-y-3 py-4">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-surface/60 px-3.5 py-2.5">
              <p className="text-[12px] text-foreground-muted">
                {t('tasks.recentSummary', { count: tasks.length })}
              </p>
              <Button
                size="sm"
                variant="secondary"
                loading={loading}
                disabled={loading}
                aria-label={t('tasks.reloadAria')}
                leftIcon={<RefreshCw aria-hidden="true" className="size-3.5" />}
                onClick={() => void load()}
              >
                {t('tasks.refresh')}
              </Button>
            </div>

            {error ? (
              <div
                role="alert"
                className="flex flex-wrap items-center gap-3 rounded-xl bg-danger-soft/70 px-3.5 py-3 text-[12px] text-danger ring-1 ring-inset ring-danger/20"
              >
                <AlertCircle
                  aria-hidden="true"
                  className="size-4 shrink-0"
                  strokeWidth={1.75}
                />
                <p className="min-w-0 flex-1 break-words">{error}</p>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => void load()}
                >
                  {t('common:actions.retry')}
                </Button>
              </div>
            ) : null}

            {showInitialLoading ? (
              <div
                role="status"
                className="flex min-h-40 items-center justify-center gap-2 rounded-2xl bg-surface/60 text-[12px] text-foreground-muted"
              >
                <Spinner size="sm" className="text-accent" />
                <span>{t('tasks.loading')}</span>
              </div>
            ) : null}

            {showBoard ? (
              <div className="-mx-1 overflow-x-auto px-1 pb-1">
                <div className="grid auto-cols-[minmax(13rem,1fr)] grid-flow-col gap-3">
                  {TASK_BOARD_COLUMNS.map((column) => {
                    const entries = tasks.filter((task) =>
                      column.statuses.includes(task.status),
                    );
                    return (
                      <TaskBoardColumn
                        key={column.id}
                        id={column.id}
                        title={t(column.titleKey as never)}
                        count={entries.length}
                      >
                        {entries.length === 0 ? (
                          <div className="rounded-xl bg-surface/50 px-3 py-5 text-center text-[11px] text-foreground-muted">
                            {t('tasks.empty')}
                          </div>
                        ) : (
                          entries.map((task, index) => (
                            <TaskBoardCard
                              key={task.id}
                              task={task}
                              agent={agentById(task.ownerAgentId)}
                              agents={agents}
                              channels={channels}
                              busy={busyId === task.id}
                              delay={Math.min(index * 24, 180)}
                              onOpen={focusTask}
                              onResume={(entry) => void resume(entry)}
                              onReassign={(entry, toAgentId) =>
                                void reassign(entry, toAgentId)
                              }
                              onCancel={setCancelTarget}
                            />
                          ))
                        )}
                      </TaskBoardColumn>
                    );
                  })}
                </div>
              </div>
            ) : null}
          </AgentDialogBody>

          <DialogFooter>
            <Button variant="ghost" onClick={() => onOpenChange(false)}>
              {t('common:actions.close')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AgentConfirmDialog
        open={cancelTarget !== null}
        title={t('tasks.cancelTitle')}
        description={
          cancelTarget
            ? t('tasks.cancelConfirm', { title: cancelTarget.title })
            : ''
        }
        confirmLabel={t('tasks.cancelConfirmAction')}
        cancelLabel={t('common:actions.cancel')}
        tone="danger"
        onConfirm={() => {
          const target = cancelTarget;
          setCancelTarget(null);
          if (target) void cancel(target);
        }}
        onOpenChange={(open) => !open && setCancelTarget(null)}
      />
    </>
  );
}
