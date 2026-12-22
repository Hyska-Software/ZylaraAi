import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  CalendarClock,
  ChevronRight,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  ScrollText,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';

import type { AgentPanelContext } from './AgentPanel';
import { AgentConfirmDialog } from './AgentConfirmDialog';
import { AgentRoutineEditorDialog } from './AgentRoutineEditorDialog';
import { relativeTime } from './agentUtils';
import {
  RightPanelEmptyState,
  RightPanelHeading,
  RightPanelIconTile,
} from '@/components/layout/RightPanelPrimitives';
import { Badge, Button, IconButton, Spinner, Switch } from '@/components/ui';
import { api } from '@/lib/api';
import {
  ROUTINE_STATUS_META,
  routineLastRunLabel,
  routineNextRunLabel,
  routineScheduleLabel,
} from '@/lib/routineCalendar';
import type { AgentRoutine, AgentRoutineRun } from '@/lib/types';
import { cn } from '@/lib/utils';

/** Routine list, quick actions and execution log links for one agent. */
export function AgentPanelRoutines({ context }: { context: AgentPanelContext }) {
  const { t } = useTranslation('agents');
  const { agent, openThread } = context;
  const [routines, setRoutines] = useState<AgentRoutine[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<AgentRoutine | null>(null);
  const [editor, setEditor] = useState<{ routine: AgentRoutine | null } | null>(null);
  const [logsOpen, setLogsOpen] = useState(false);
  const [runs, setRuns] = useState<Array<{ run: AgentRoutineRun; routine: AgentRoutine }>>([]);
  const [runsLoading, setRunsLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setRoutines(await api.listAgentRoutines(agent.id));
    } catch (caught) {
      setError(String(caught));
    } finally {
      setLoading(false);
    }
  }, [agent.id]);

  useEffect(() => {
    void load();
    const reload = () => void load();
    window.addEventListener('zylara:agent-routine-run', reload);
    return () => window.removeEventListener('zylara:agent-routine-run', reload);
  }, [load]);

  const toggle = async (routine: AgentRoutine) => {
    setBusyId(routine.id);
    try {
      const updated = await api.setAgentRoutineEnabled(routine.id, !routine.enabled);
      setRoutines((current) =>
        current.map((entry) => (entry.id === updated.id ? updated : entry)),
      );
    } catch (caught) {
      toast.error(t('routinesView.updateError'), { description: String(caught) });
    } finally {
      setBusyId(null);
    }
  };

  const runNow = async (routine: AgentRoutine) => {
    setBusyId(routine.id);
    try {
      const updated = await api.runAgentRoutineNow(routine.id);
      setRoutines((current) =>
        current.map((entry) => (entry.id === updated.id ? updated : entry)),
      );
      if (updated.lastStatus === 'queued') {
        toast.success(t('routinesView.queued'), { description: routine.title });
      } else {
        toast.success(t('routinesView.ran'), {
          description:
            updated.lastStatus === 'error'
              ? updated.lastError ?? t('panelRoutines.error')
              : routine.title,
        });
      }
    } catch (caught) {
      toast.error(t('routinesView.runError'), { description: String(caught) });
    } finally {
      setBusyId(null);
    }
  };

  const remove = async (routine: AgentRoutine) => {
    setBusyId(routine.id);
    try {
      await api.deleteAgentRoutine(routine.id);
      setRoutines((current) => current.filter((entry) => entry.id !== routine.id));
      if (editor?.routine?.id === routine.id) setEditor(null);
      toast.success(t('routinesView.deleted'));
    } catch (caught) {
      toast.error(t('routinesView.deleteError'), { description: String(caught) });
    } finally {
      setBusyId(null);
    }
  };

  const loadRuns = useCallback(async () => {
    setRunsLoading(true);
    try {
      const entries = await Promise.all(
        routines.map(async (routine) => {
          const list = await api.listAgentRoutineRuns(routine.id, 10).catch(() => []);
          return list.map((run) => ({ run, routine }));
        }),
      );
      setRuns(
        entries
          .flat()
          .sort((left, right) => right.run.startedAt - left.run.startedAt)
          .slice(0, 30),
      );
    } finally {
      setRunsLoading(false);
    }
  }, [routines]);

  useEffect(() => {
    if (!logsOpen) return;
    void loadRuns();
  }, [logsOpen, loadRuns]);

  const handleSaved = (saved: AgentRoutine) => {
    setRoutines((current) => {
      const exists = current.some((routine) => routine.id === saved.id);
      return exists
        ? current.map((routine) => (routine.id === saved.id ? saved : routine))
        : [...current, saved];
    });
    setEditor(null);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto @container">
      <div className="flex min-w-0 flex-col gap-3 p-2.5 @min-[28rem]:gap-4 @min-[28rem]:p-3">
        <section
          aria-labelledby="agent-routines-heading"
          className="ui-card overflow-hidden rounded-2xl bg-surface"
        >
          <div className="flex min-w-0 items-center gap-2 px-3 py-2.5">
            <RightPanelHeading
              icon={CalendarClock}
              tone="accent"
              titleId="agent-routines-heading"
              title={t('panel.tabs.routines')}
              meta={t('panelRoutines.schedules', {
                count: routines.length,
                name: agent.name,
              })}
              actions={
                <IconButton
                  label={t('routinesView.reloadAria')}
                  size="sm"
                  loading={loading}
                  disabled={loading}
                  onClick={() => void load()}
                >
                  <RefreshCw aria-hidden="true" className="size-4" />
                </IconButton>
              }
            />
          </div>
          <div className="flex flex-wrap gap-2 border-t border-border/60 p-2.5 @min-[28rem]:p-3">
            <Button
              size="sm"
              variant="primary"
              leftIcon={<Plus aria-hidden="true" className="size-3.5" />}
              onClick={() => setEditor({ routine: null })}
            >
              {t('routinesView.newRoutine')}
            </Button>
            <Button
              size="sm"
              variant={logsOpen ? 'subtle' : 'secondary'}
              aria-pressed={logsOpen}
              leftIcon={<ScrollText aria-hidden="true" className="size-3.5" />}
              onClick={() => setLogsOpen((current) => !current)}
            >
              {t('panelRoutines.logs')}
            </Button>
          </div>
        </section>

        {error ? (
          <p
            role="alert"
            className="ui-info-card rounded-2xl bg-danger-soft/45 px-3 py-2.5 text-[11.5px] leading-relaxed text-danger"
          >
            {error}
          </p>
        ) : null}

        {logsOpen ? (
          <section
            aria-label={t('panelRoutines.logs')}
            className="ui-card overflow-hidden rounded-2xl bg-surface"
          >
            <header className="flex items-center gap-2.5 px-3 pb-2.5 pt-3">
              <RightPanelIconTile
                icon={ScrollText}
                tone="neutral"
                className="size-8 rounded-lg"
              />
              <h3 className="min-w-0 flex-1 truncate text-[13px] font-semibold tracking-tight text-foreground">
                {t('panelRoutines.lastRuns')}
              </h3>
            </header>
            <div className="border-t border-border/60 p-2.5 @min-[28rem]:p-3">
              {runsLoading ? (
                <div
                  role="status"
                  aria-label={t('panelRoutines.lastRuns')}
                  className="flex items-center justify-center py-6"
                >
                  <Spinner size="md" className="text-accent" />
                </div>
              ) : runs.length === 0 ? (
                <p className="rounded-xl bg-surface/60 px-3 py-3 text-[11.5px] leading-relaxed text-foreground-muted">
                  {t('panelRoutines.noRuns')}
                </p>
              ) : (
                <div className="flex flex-col gap-1.5">
                  {runs.map(({ run, routine }) => {
                    const meta = ROUTINE_STATUS_META[run.status] ?? null;
                    return (
                      <button
                        key={run.id}
                        type="button"
                        onClick={() => run.conversationId && openThread(run.conversationId)}
                        className="flex w-full items-center gap-2.5 rounded-xl bg-surface/60 px-2.5 py-2 text-left transition-colors hover:bg-surface-hover/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/40"
                      >
                        <RightPanelIconTile
                          icon={ScrollText}
                          tone="neutral"
                          className="size-7 rounded-lg"
                        />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[12px] font-medium text-foreground">
                            {routine.title}
                          </span>
                          <span className="block truncate text-[10.5px] text-foreground-muted">
                            {relativeTime(run.startedAt)} ·{' '}
                            {run.error ?? routineScheduleLabel(routine)}
                          </span>
                        </span>
                        {meta ? <Badge tone={meta.tone}>{meta.label}</Badge> : null}
                        <ChevronRight
                          aria-hidden="true"
                          className="size-3.5 shrink-0 text-foreground-subtle"
                        />
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </section>
        ) : null}

        <div className="flex flex-col gap-2">
          {loading && routines.length === 0 ? (
            <div
              role="status"
              aria-label={t('panel.tabs.routines')}
              className="ui-info-card flex items-center justify-center rounded-2xl bg-surface/80 py-7"
            >
              <Spinner size="md" className="text-accent" />
            </div>
          ) : routines.length === 0 ? (
            <RightPanelEmptyState
              icon={CalendarClock}
              tone="neutral"
              title={t('panelRoutines.empty', { name: agent.name })}
            />
          ) : (
            routines.map((routine) => {
              const meta = routine.lastStatus
                ? ROUTINE_STATUS_META[routine.lastStatus] ?? null
                : null;
              return (
                <article
                  key={routine.id}
                  className={cn(
                    'ui-card overflow-hidden rounded-2xl bg-surface p-2.5 @min-[28rem]:p-3',
                    !routine.enabled && 'opacity-70',
                  )}
                >
                  <div className="flex items-start gap-2.5">
                    <RightPanelIconTile
                      icon={CalendarClock}
                      tone={routine.enabled ? 'accent' : 'neutral'}
                      className="size-8 rounded-lg"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[12.5px] font-semibold tracking-tight text-foreground">
                        {routine.title}
                      </p>
                      <p className="mt-0.5 text-[11px] text-foreground-muted">
                        {routineScheduleLabel(routine)}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      {meta ? <Badge tone={meta.tone}>{meta.label}</Badge> : null}
                      <Switch
                        checked={routine.enabled}
                        onCheckedChange={() => void toggle(routine)}
                        disabled={busyId === routine.id}
                        aria-label={t('panelRoutines.switchAria', {
                          action: routine.enabled
                            ? t('panelRoutines.pause')
                            : t('panelRoutines.enable'),
                          title: routine.title,
                        })}
                      />
                    </div>
                  </div>
                  <p className="mt-2 rounded-xl bg-surface/60 px-2.5 py-1.5 text-[10.5px] leading-relaxed text-foreground-subtle">
                    {routine.enabled ? t('routineEditor.active') : t('routinesView.paused')} ·{' '}
                    {routineLastRunLabel(routine)} · {routineNextRunLabel(routine)}
                  </p>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    <Button
                      size="sm"
                      variant="ghost"
                      loading={busyId === routine.id}
                      disabled={busyId === routine.id}
                      leftIcon={<Play aria-hidden="true" className="size-3.5" />}
                      onClick={() => void runNow(routine)}
                    >
                      {t('routinesView.runNow')}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={busyId === routine.id}
                      leftIcon={<Pencil aria-hidden="true" className="size-3.5" />}
                      onClick={() => setEditor({ routine })}
                    >
                      {t('common:actions.edit')}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={busyId === routine.id}
                      leftIcon={<Trash2 aria-hidden="true" className="size-3.5" />}
                      onClick={() => setDeleteTarget(routine)}
                    >
                      {t('common:actions.delete')}
                    </Button>
                    {routine.conversationId ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        leftIcon={<ScrollText aria-hidden="true" className="size-3.5" />}
                        onClick={() => openThread(routine.conversationId!)}
                      >
                        {t('routinesView.openConversation')}
                      </Button>
                    ) : null}
                  </div>
                  {routine.lastError ? (
                    <p className="mt-1.5 break-words text-[10.5px] leading-relaxed text-danger">
                      {routine.lastError}
                    </p>
                  ) : null}
                </article>
              );
            })
          )}
        </div>
      </div>
      <AgentRoutineEditorDialog
        open={editor !== null}
        onOpenChange={(open) => !open && setEditor(null)}
        agents={[agent]}
        initialAgentId={agent.id}
        routine={editor?.routine ?? null}
        onSaved={handleSaved}
      />
      <AgentConfirmDialog
        open={deleteTarget !== null}
        title={t('panelRoutines.deleteTitle')}
        description={
          deleteTarget
            ? t('panelRoutines.deleteConfirm', { title: deleteTarget.title })
            : ''
        }
        confirmLabel={t('common:actions.delete')}
        cancelLabel={t('common:actions.cancel')}
        tone="danger"
        onConfirm={() => {
          const target = deleteTarget;
          setDeleteTarget(null);
          if (target) void remove(target);
        }}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
      />
    </div>
  );
}
