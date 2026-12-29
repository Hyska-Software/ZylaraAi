import { useCallback, useEffect, useMemo, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';

import { api } from '@/lib/api';
import { useAgentStore, useChatStore } from '@/lib/store';
import type { ActiveTurnInfo, Agent, AgentTask, AgentTaskStatus, Conversation } from '@/lib/types';

/** Statuses that need a human decision (used by the Activity dialog and Work view). */
export const AGENT_TASK_ATTENTION_STATUSES: AgentTaskStatus[] = [
  'waiting_input',
  'waiting_approval',
  'handoff_pending',
  'review',
];

export const AGENT_TASK_TERMINAL_STATUSES: AgentTaskStatus[] = [
  'done',
  'failed',
  'cancelled',
  'declined',
];

export interface AgentActivitySource {
  tasks: AgentTask[];
  attentionTasks: AgentTask[];
  activeTurns: ActiveTurnInfo[];
  isLoading: boolean;
  error: string | null;
  reload: () => Promise<void>;
}

/** One agent currently working, with the thread that is running when known. */
export interface ActiveAgentRun {
  agentId: string;
  conversationId: string | null;
}

const EMPTY_RUNS: ActiveAgentRun[] = [];

/** Keeps the previous array reference when a poll returns an identical payload. */
function sameSnapshot<T>(current: readonly T[], next: readonly T[]): boolean {
  if (current === next) return true;
  if (!Array.isArray(current) || !Array.isArray(next)) return false;
  if (current.length !== next.length) return false;
  return JSON.stringify(current) === JSON.stringify(next);
}

/**
 * Shared backend source for every "follow the work" surface. Polling and event
 * listeners live here so the Activity dialog and the central Work view cannot
 * drift apart or start duplicate timers.
 */
export function useAgentActivity(active: boolean): AgentActivitySource {
  const [tasks, setTasks] = useState<AgentTask[]>([]);
  const [activeTurns, setActiveTurns] = useState<ActiveTurnInfo[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [hasLoaded, setHasLoaded] = useState(false);

  const reload = useCallback(async () => {
    // Wrap each call: a mocked/partial API can throw synchronously, and
    // allSettled only observes promises.
    const [taskList, turnList] = await Promise.allSettled([
      Promise.resolve().then(() => api.listAgentTasks()),
      Promise.resolve().then(() => api.listActiveTurns()),
    ]);
    if (taskList.status === 'fulfilled') {
      // Keep the previous reference when the poll returns the same payload:
      // consumers like the Code sidebar must not re-render every 2s just
      // because the timer fired.
      setTasks((current) => (sameSnapshot(current, taskList.value) ? current : taskList.value));
      setError(null);
    } else {
      setError(String(taskList.reason));
    }
    setActiveTurns((current) =>
      turnList.status === 'fulfilled' && !sameSnapshot(current, turnList.value)
        ? turnList.value
        : turnList.status === 'fulfilled'
          ? current
          : [],
    );
    setHasLoaded(true);
  }, []);

  useEffect(() => {
    if (!active) return;
    void reload();
    const onTask = () => void reload();
    window.addEventListener('zylara:agent-task-updated', onTask);
    const poll = window.setInterval(() => void reload(), 2000);
    return () => {
      window.clearInterval(poll);
      window.removeEventListener('zylara:agent-task-updated', onTask);
    };
  }, [active, reload]);

  const attentionTasks = useMemo(
    () => tasks.filter((task) => AGENT_TASK_ATTENTION_STATUSES.includes(task.status)),
    [tasks],
  );

  return {
    tasks,
    attentionTasks,
    activeTurns,
    isLoading: active && !hasLoaded,
    error,
    reload,
  };
}

/** Human label for a conversation shown in a cross-agent activity list. */
export function activityConversationLabel(
  conversations: readonly Conversation[],
  agents: Record<string, Agent>,
  conversationId: string,
): string {
  const conversation = conversations.find((entry) => entry.id === conversationId);
  if (!conversation) return conversationId;
  const agent = conversation.agentId ? agents[conversation.agentId] : undefined;
  return agent ? `${agent.name} · ${conversation.title}` : conversation.title;
}

/**
 * Agents with work in flight, from every source the app already tracks: live
 * renderer streams, backend active turns (background/routine/task runners) and
 * tasks whose status is `running`. Ordered like the Agents sidebar; archived
 * agents are skipped. `active` off (or no agents at all) keeps the poll idle.
 */
export function useActiveAgentRuns(active: boolean): ActiveAgentRun[] {
  const streamConversationIds = useChatStore(
    useShallow((state) => Object.keys(state.streamsByConversation)),
  );
  const conversations = useChatStore((state) => state.conversations);
  const agentsById = useAgentStore((state) => state.agentsById);
  const orderedIds = useAgentStore((state) => state.orderedIds);
  const hasAgents = orderedIds.length > 0;
  const { activeTurns, tasks } = useAgentActivity(active && hasAgents);

  return useMemo(() => {
    if (!active || !hasAgents) return EMPTY_RUNS;
    const conversationById = new Map(
      conversations.map((conversation) => [conversation.id, conversation]),
    );
    const agentOfConversation = (conversationId: string) =>
      conversationById.get(conversationId)?.agentId ?? null;
    const running = new Map<string, string | null>();
    const track = (agentId: string | null | undefined, conversationId: string | null) => {
      if (!agentId || running.has(agentId)) return;
      const agent = agentsById[agentId];
      if (!agent || agent.archivedAt !== null) return;
      running.set(agentId, conversationId);
    };

    for (const conversationId of streamConversationIds) {
      track(agentOfConversation(conversationId), conversationId);
    }
    for (const turn of activeTurns) {
      // Internal runners (task/routine) may not expose their thread in the
      // conversation cache; the owning task still names the agent.
      const task = tasks.find((entry) => entry.conversationId === turn.conversationId);
      track(agentOfConversation(turn.conversationId) ?? task?.ownerAgentId, turn.conversationId);
    }
    for (const task of tasks) {
      if (task.status === 'running') track(task.ownerAgentId, task.conversationId);
    }
    if (running.size === 0) return EMPTY_RUNS;
    return [...running.entries()]
      .sort(([left], [right]) => orderedIds.indexOf(left) - orderedIds.indexOf(right))
      .map(([agentId, conversationId]) => ({ agentId, conversationId }));
  }, [active, hasAgents, streamConversationIds, conversations, agentsById, orderedIds, activeTurns, tasks]);
}
