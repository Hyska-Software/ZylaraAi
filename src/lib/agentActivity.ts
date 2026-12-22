import { useCallback, useEffect, useMemo, useState } from 'react';

import { api } from '@/lib/api';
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
      setTasks(taskList.value);
      setError(null);
    } else {
      setError(String(taskList.reason));
    }
    setActiveTurns(turnList.status === 'fulfilled' ? turnList.value : []);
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
