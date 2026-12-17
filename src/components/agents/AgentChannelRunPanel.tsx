import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui';
import { useReduceMotion } from '@/components/layout/hooks';
import { api } from '@/lib/api';
import { DEFAULT_AGENT_AVATAR } from '@/lib/agentAvatar';
import type { AgentAvatar as AgentAvatarSpec, AgentChannelMessage, AgentChannelRun, AgentChannelRunUpdatedPayload, AgentTask } from '@/lib/types';
import { AgentAvatarStack } from './AgentAvatarStack';
import type { AgentAvatarStackMember } from './AgentAvatarStack';
import { taskStatusMeta } from './agentTaskStatus';
import { AgentTaskResponseForm } from './AgentTaskResponseForm';
import { AgentSubagentsDialog } from './AgentSubagentsDialog';
import { CodeSessionCards } from '@/components/code/CodeAgentWidgets';
import { useCodeStore } from '@/lib/store';

const terminal = new Set(['completed', 'failed', 'cancelled']);
const leaderWorking = new Set<AgentChannelRun['status']>(['leader_turn', 'synthesizing']);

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

export function AgentChannelRunPanel({
  channelId,
  tasks,
  names,
  respondingIds = [],
  onPresenceChange,
}: {
  channelId: string;
  tasks: AgentTask[];
  names?: ReadonlyMap<string, { name: string; avatar: AgentAvatarSpec }>;
  respondingIds?: string[];
  onPresenceChange?: (agentIds: string[]) => void;
}) {
  const { t, i18n } = useTranslation('agents');
  const reduceMotion = useReduceMotion();
  const [runs, setRuns] = useState<AgentChannelRun[]>([]);
  const [exchanges, setExchanges] = useState<AgentChannelMessage[]>([]);
  const channelRuns = runs.filter((entry) => entry.channelId === channelId);
  const run = channelRuns.find((entry) => !terminal.has(entry.status) && entry.status !== 'queued')
    ?? channelRuns.find((entry) => entry.status === 'queued') ?? channelRuns[0];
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
      const incoming = (event as CustomEvent<AgentChannelRunUpdatedPayload>).detail?.run;
      if (incoming?.channelId === channelId) {
        setRuns((current) => mergeRun(current, incoming));
        void loadExchanges(incoming.id);
      }
    };
    window.addEventListener('zylara:agent-channel-run-updated', update);
    return () => window.removeEventListener('zylara:agent-channel-run-updated', update);
  }, [channelId, load, loadExchanges]);
  useEffect(() => {
    if (run) void loadExchanges(run.id);
    else setExchanges([]);
  }, [run?.id, run?.version, loadExchanges]);

  const activeAgents = useMemo(() => {
    const active = new Map<string, AgentAvatarStackMember>();
    const addAgent = (id: string) => {
      if (active.has(id)) return;
      const member = names?.get(id);
      active.set(id, {
        id,
        name: member?.name ?? t('channel.unknownAgent'),
        avatar: member?.avatar ?? DEFAULT_AGENT_AVATAR,
      });
    };

    respondingIds.forEach(addAgent);
    tasks
      .filter((task) => task.channelId === channelId && task.status === 'running')
      .forEach((task) => addAgent(task.ownerAgentId));
    if (run && leaderWorking.has(run.status)) addAgent(run.leaderAgentId);
    return [...active.values()];
  }, [channelId, names, respondingIds, run?.leaderAgentId, run?.status, t, tasks]);
  useEffect(() => {
    onPresenceChange?.(activeAgents.map((agent) => agent.id));
  }, [activeAgents, onPresenceChange]);

  const runTasks = run ? tasks.filter((task) => task.channelRunId === run.id) : [];
  const cancel = async (current: AgentChannelRun) => {
    try {
      const updated = await api.cancelAgentChannelRun(current.id);
      setRuns((currentRuns) => mergeRun(currentRuns, updated));
    } catch (error) {
      toast.error(t('channel.coordination.cancelError'), { description: String(error) });
    }
  };
  if (activeAgents.length === 0 && !run) return null;

  const agentNames = activeAgents.map((agent) => agent.name);
  const nameList = new Intl.ListFormat(i18n.resolvedLanguage ?? i18n.language, {
    style: 'long',
    type: 'conjunction',
  }).format(agentNames);
  const typingLabel = activeAgents.length === 1
    ? t('channel.typingOne', { name: agentNames[0] })
    : t('channel.typingMany', { names: nameList });

  return (
    <section
      aria-label={run ? t('channel.coordination.title') : undefined}
      className="mx-auto w-full max-w-3xl space-y-2 px-6 pb-6 pt-3"
    >
      {activeAgents.length > 0 ? (
        <div
          role="status"
          aria-live="polite"
          aria-relevant="additions text"
          data-testid="channel-typing-indicator"
          className="flex items-end gap-2.5"
        >
          <AgentAvatarStack
            members={activeAgents}
            size="sm"
            max={3}
            activity="running"
            ringClassName="ring-background"
          />
          <div className="flex min-w-0 flex-col items-start gap-1">
            <div
              aria-hidden="true"
              className="flex items-center gap-1 rounded-2xl rounded-bl-md bg-surface-hover px-3 py-2"
            >
              {[0, 1, 2].map((dot) => (
                <span
                  key={dot}
                  className={[
                    'size-1.5 rounded-full bg-foreground-subtle',
                    !reduceMotion && 'animate-bounce motion-reduce:animate-none',
                  ].filter(Boolean).join(' ')}
                />
              ))}
            </div>
            <span className="text-[11px] text-foreground-muted">{typingLabel}</span>
          </div>
        </div>
      ) : null}

      {run?.leaderConversationId ? <RunPendingActions conversationId={run.leaderConversationId} /> : null}
      {runTasks.map((task) => task.conversationId
        ? <RunPendingActions key={task.conversationId} conversationId={task.conversationId} />
        : null)}

      {run ? (
        <div className="flex items-start gap-2 text-[11px] text-foreground-muted">
          <details key={run.id} className="group/coordination min-w-0 flex-1">
            <summary
              className={
                'flex min-h-8 min-w-0 cursor-pointer select-none list-none items-center gap-1.5 rounded-md px-2 py-1 ' +
                'text-[11px] font-medium text-foreground-muted transition-colors duration-150 ' +
                'hover:bg-surface-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-2 ' +
                'focus-visible:ring-inset focus-visible:ring-accent/40 motion-reduce:transition-none ' +
                '[&::-webkit-details-marker]:hidden'
              }
            >
              <ChevronRight
                aria-hidden
                className={
                  'size-3.5 shrink-0 text-foreground-subtle transition-transform duration-150 ' +
                  'group-open/coordination:rotate-90 motion-reduce:transition-none'
                }
              />
              <span className="min-w-0 truncate">
                {t('channel.coordination.title')} · {t(`channel.coordination.status.${run.status}`)}
              </span>
            </summary>
            <div className="space-y-2 pb-1 pl-2 pt-2">
              {run.error ? <p className="text-danger">{run.error}</p> : null}
              {run.leaderConversationId ? (
                <AgentSubagentsDialog conversationId={run.leaderConversationId} />
              ) : null}
              {exchanges.length > 0 ? (
                <details className="text-[11px] text-foreground-muted">
                  <summary className="cursor-pointer rounded-md py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40">
                    {t('channel.coordination.exchanges')}
                  </summary>
                  <ul className="space-y-1 pt-1">
                    {exchanges.map((message) => (
                      <li key={message.id}>
                        <span className="font-medium">
                          {names?.get(message.agentId ?? '')?.name ?? message.agentId}
                        </span> · {message.content}
                      </li>
                    ))}
                  </ul>
                </details>
              ) : null}
              {runTasks.length > 0 ? (
                <ul className="space-y-2">
                  {runTasks.map((task) => (
                    <li key={task.id}>
                      <p>
                        {task.title} · {t(taskStatusMeta(task.status).labelKey)}
                      </p>
                      {task.status === 'waiting_input' && task.result ? <p>{task.result}</p> : null}
                      {task.status === 'waiting_input' ? <AgentTaskResponseForm taskId={task.id} /> : null}
                      {task.conversationId ? <AgentSubagentsDialog conversationId={task.conversationId} /> : null}
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          </details>
          {!terminal.has(run.status) ? (
            <Button size="sm" variant="ghost" className="shrink-0" onClick={() => void cancel(run)}>
              {t('channel.coordination.cancel')}
            </Button>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
