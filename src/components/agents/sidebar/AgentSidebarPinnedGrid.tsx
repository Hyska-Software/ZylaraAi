import { useTranslation } from 'react-i18next';

import { SortableList, sortableDropClassGrid } from '@/components/ui';
import type { Agent, Conversation } from '@/lib/types';
import { cn } from '@/lib/utils';
import type { AgentSidebarAgentActions } from './AgentSidebarAgentMenu';
import { AgentSidebarPinnedTile } from './AgentSidebarPinnedTile';

export interface AgentSidebarPinnedGridProps {
  agents: Agent[];
  activeAgentId: string | null;
  threadsFor: (agentId: string) => Conversation[];
  actionsFor: (agent: Agent) => AgentSidebarAgentActions;
  onSelect: (agent: Agent) => void;
  onReorder: (ids: string[]) => void;
}

/**
 * Centered wrapping pinned tiles: a fixed 4.5rem column keeps every row
 * centered (including partial rows) and reflows as more agents are pinned.
 * Tiles reorder by pointer drag or Alt+arrow keys through the grid-oriented
 * `SortableList`.
 */
export function AgentSidebarPinnedGrid({
  agents,
  activeAgentId,
  threadsFor,
  actionsFor,
  onSelect,
  onReorder,
}: AgentSidebarPinnedGridProps) {
  const { t } = useTranslation('agents');
  return (
    <SortableList
      ids={agents.map((agent) => agent.id)}
      label={t('sidebar.pinned')}
      itemLabel={(id) => agents.find((agent) => agent.id === id)?.name ?? id}
      orientation="grid"
      disabled={agents.length < 2}
      onReorder={onReorder}
    >
      {(sortable) => (
        <div
          ref={sortable.containerRef}
          data-pinned-grid="true"
          className="flex flex-wrap items-start justify-center gap-x-1.5 gap-y-2 px-0.5 py-0.5"
        >
          {agents.map((agent) => (
            <div
              key={agent.id}
              {...sortable.dropProps(agent.id)}
              className={cn('w-[4.5rem] shrink-0', sortableDropClassGrid)}
            >
              <AgentSidebarPinnedTile
                agent={agent}
                active={activeAgentId === agent.id}
                threads={threadsFor(agent.id)}
                sortable={sortable}
                onSelect={() => onSelect(agent)}
                {...actionsFor(agent)}
              />
            </div>
          ))}
        </div>
      )}
    </SortableList>
  );
}
