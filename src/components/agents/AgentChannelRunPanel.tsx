import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { Button } from '@/components/ui';
import { api } from '@/lib/api';
import type { AgentChannelMessage, AgentChannelRun, AgentChannelRunUpdatedPayload, AgentTask } from '@/lib/types';
import { taskStatusMeta } from './agentTaskStatus';
import { AgentTaskResponseForm } from './AgentTaskResponseForm';
import { AgentSubagentsDialog } from './AgentSubagentsDialog';
import { CodeSessionCards } from '@/components/code/CodeAgentWidgets';
import { useCodeStore } from '@/lib/store';

const terminal = new Set(['completed', 'failed', 'cancelled']);

function mergeRun(runs: AgentChannelRun[], incoming: AgentChannelRun): AgentChannelRun[] {
  const previous = runs.find((run) => run.id === incoming.id);
  if (previous && previous.version >= incoming.version) return runs;
  return [incoming, ...runs.filter((run) => run.id !== incoming.id)]
    .sort((a, b) => b.createdAt - a.createdAt);
}

function RunPendingActions({ conversationId }: { conversationId: string }) {
  const pending = useCodeStore((state) => {
    const session = state.byConversation[conversationId];
    return Boolean(session && (session.approvals.length || session.questions.length));
  });
  return pending ? <CodeSessionCards conversationId={conversationId} /> : null;
}

export function AgentChannelRunPanel({ channelId, tasks, names }: {
  channelId: string; tasks: AgentTask[]; names?: ReadonlyMap<string, { name: string }>;
}) {
  const { t } = useTranslation('agents');
  const [runs, setRuns] = useState<AgentChannelRun[]>([]);
  const [exchanges, setExchanges] = useState<AgentChannelMessage[]>([]);
  const run = runs.find((entry) => !terminal.has(entry.status) && entry.status !== 'queued')
    ?? runs.find((entry) => entry.status === 'queued') ?? runs[0];
  const currentRunId = useRef<string | undefined>(undefined);
  currentRunId.current = run?.id;
  const loadExchanges = useCallback(async (id: string) => {
    try {
      const messages = await api.listAgentChannelRunMessages(id);
      if (currentRunId.current === id) setExchanges(messages);
    } catch {
      if (currentRunId.current === id) setExchanges([]);
    }
  }, []);
  const load = useCallback(async () => {
    try {
      const result = await api.listAgentChannelRuns(channelId);
      setRuns((current) => result.reduce(mergeRun, current.filter((run) => run.channelId === channelId)));
    } catch {
      // The channel remains usable if its run history cannot be loaded.
    }
  }, [channelId]);
  useEffect(() => {
    setRuns([]);
    void load();
    const update = (event: Event) => {
      const run = (event as CustomEvent<AgentChannelRunUpdatedPayload>).detail?.run;
      if (run?.channelId === channelId) {
        setRuns((current) => mergeRun(current, run));
        void loadExchanges(run.id);
      }
    };
    window.addEventListener('zylara:agent-channel-run-updated', update);
    return () => window.removeEventListener('zylara:agent-channel-run-updated', update);
  }, [channelId, load, loadExchanges]);
  useEffect(() => {
    if (run) void loadExchanges(run.id);
    else setExchanges([]);
  }, [run?.id, run?.version, loadExchanges]);
  const cancel = async (run: AgentChannelRun) => {
    try {
      const updated = await api.cancelAgentChannelRun(run.id);
      setRuns((current) => mergeRun(current, updated));
    } catch (error) {
      toast.error(t('channel.coordination.cancelError'), { description: String(error) });
    }
  };
  if (!run) return null;
  const runTasks = tasks.filter((task) => task.channelRunId === run.id);
  return (
    <section aria-label={t('channel.coordination.title')} className="border-b border-border/70 px-4 py-2">
      <div className="flex flex-wrap items-center gap-2 text-[12px]">
        <span className="font-medium text-foreground">{t('channel.coordination.title')}</span>
        <span role="status" className="text-foreground-muted">
          {t(`channel.coordination.status.${run.status}`)}
        </span>
        {run.leaderConversationId && <AgentSubagentsDialog conversationId={run.leaderConversationId} />}
        {!terminal.has(run.status) && (
          <Button size="sm" variant="ghost" className="ml-auto" onClick={() => void cancel(run)}>
            {t('channel.coordination.cancel')}
          </Button>
        )}
      </div>
      {run.error && <p className="text-[11px] text-danger">{run.error}</p>}
      {run.leaderConversationId && <RunPendingActions conversationId={run.leaderConversationId} />}
      {exchanges.length > 0 && (
        <details className="mt-1 text-[11px] text-foreground-muted">
          <summary className="cursor-pointer">{t('channel.coordination.exchanges')}</summary>
          <ul className="space-y-1">
            {exchanges.map((message) => (
              <li key={message.id}>
                <span className="font-medium">{names?.get(message.agentId ?? '')?.name ?? message.agentId}</span> · {message.content}
              </li>
            ))}
          </ul>
        </details>
      )}
      {runTasks.length > 0 && (
        <ul className="mt-1 space-y-1 text-[11px] text-foreground-muted">
          {runTasks.map((task) => (
            <li key={task.id}>
              {task.title} · {t(taskStatusMeta(task.status).labelKey)}
              {task.status === 'waiting_input' && task.result && <p>{task.result}</p>}
              {task.status === 'waiting_input' && <AgentTaskResponseForm taskId={task.id} />}
              {task.conversationId && <AgentSubagentsDialog conversationId={task.conversationId} />}
              {task.conversationId && <RunPendingActions conversationId={task.conversationId} />}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
