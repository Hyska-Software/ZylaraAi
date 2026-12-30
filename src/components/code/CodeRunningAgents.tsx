import { useTranslation } from 'react-i18next';

import { AgentAvatar } from '@/components/agents/AgentAvatar';
import type { ActiveAgentRun } from '@/lib/agentActivity';
import { useAgentStore, useChatStore, useUiStore } from '@/lib/store';

export interface CodeRunningAgentsProps {
  /** Running agents (already ordered and filtered by `useActiveAgentRuns`). */
  runs: ActiveAgentRun[];
  /** Called after opening a run, so the compact drawer can close itself. */
  onNavigate?: () => void;
}

/**
 * Icon-only strip of the agents working right now, shown right below the
 * Workspaces header of the Code sidebar. It reuses the running-avatar motion of
 * the Agents layout; clicking an icon follows the run in the Agents layout.
 */
export function CodeRunningAgents({ runs, onNavigate }: CodeRunningAgentsProps) {
  const { t } = useTranslation('code');
  const agentsById = useAgentStore((state) => state.agentsById);
  const visible = runs.flatMap((run) => {
    const agent = agentsById[run.agentId];
    return agent ? [{ run, agent }] : [];
  });
  if (visible.length === 0) return null;

  const openRun = (run: ActiveAgentRun) => {
    const ui = useUiStore.getState();
    ui.setLayoutMode('agent');
    ui.setActiveAgentId(run.agentId);
    if (run.conversationId) void useChatStore.getState().openConversation(run.conversationId);
    onNavigate?.();
  };

  return (
    <div
      role="group"
      aria-label={t('sidebar.runningAgents.aria')}
      className="flex min-w-0 shrink-0 items-center gap-1 px-1"
    >
      {visible.map(({ run, agent }) => (
        <button
          key={run.agentId}
          type="button"
          title={agent.name}
          aria-label={t('sidebar.runningAgents.open', { name: agent.name })}
          onClick={() => openRun(run)}
          className="flex size-9 shrink-0 items-center justify-center rounded-xl transition-colors duration-150 hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 motion-reduce:transition-none"
        >
          <AgentAvatar avatar={agent.avatar} size="sm" activity="running" />
        </button>
      ))}
    </div>
  );
}

export default CodeRunningAgents;
