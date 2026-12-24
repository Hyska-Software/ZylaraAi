import { useTranslation } from 'react-i18next';

import type { SortableListApi } from '@/components/ui';
import { agentBubbleTint } from '@/lib/agentBubble';
import { useChatStore } from '@/lib/store';
import type { Agent, Conversation } from '@/lib/types';
import { cn } from '@/lib/utils';
import { AgentAvatar } from '../AgentAvatar';
import { AgentSidebarAgentMenu, type AgentSidebarAgentActions } from './AgentSidebarAgentMenu';
import { useSidebarContextMenu } from './useSidebarContextMenu';
import { AGENT_SIDEBAR_ITEM_CLASS, agentSidebarRowStyle } from './agentSidebarStyles';

export interface AgentSidebarPinnedTileProps extends AgentSidebarAgentActions {
  agent: Agent;
  active: boolean;
  threads: Conversation[];
  sortable: SortableListApi;
  onSelect: () => void;
}

/**
 * Compact pinned agent tile: larger avatar (48px) and name only, selected with
 * the Context-view agent-tinted capsule and white name. Right-clicking the tile
 * (or the ContextMenu/Shift+F10 keys) opens the full agent menu so unpin, "all
 * conversations" and the remaining actions stay reachable.
 */
export function AgentSidebarPinnedTile({
  agent,
  active,
  threads,
  sortable,
  onSelect,
  onNewThread,
  onShowAllThreads,
  onRoutines,
  onTasks,
  onEdit,
  onAvatar,
  onRevise,
  onDuplicate,
  onExport,
  onPin,
  onArchive,
  onDelete,
}: AgentSidebarPinnedTileProps) {
  const { t } = useTranslation('agents');
  const contextMenu = useSidebarContextMenu();
  const streamsByConversation = useChatStore((state) => state.streamsByConversation);
  const visibleStream = useChatStore((state) => state.streaming);
  const busy = threads.some((thread) =>
    Boolean(
      streamsByConversation[thread.id] ??
        (visibleStream?.conversationId === thread.id ? visibleStream : null),
    ),
  );
  const tint = agentBubbleTint(agent.avatar)?.background ?? null;

  return (
    <div
      data-selected={active ? 'true' : undefined}
      data-no-scale="true"
      style={agentSidebarRowStyle(tint)}
      onContextMenu={contextMenu.onContextMenu}
      onKeyDown={contextMenu.onKeyDown}
      className={cn('group', AGENT_SIDEBAR_ITEM_CLASS, 'w-full')}
    >
      <button
        type="button"
        {...sortable.itemProps(agent.id)}
        onClick={onSelect}
        aria-current={active ? 'true' : undefined}
        title={`${agent.name} · ${agent.role}`}
        className={cn(
          'flex w-full min-w-0 flex-col items-center gap-1.5 rounded-2xl px-1 pb-1.5 pt-2 text-center',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
          !sortable.disabled && 'cursor-grab active:cursor-grabbing',
        )}
      >
        <AgentAvatar avatar={agent.avatar} size="tile" activity={busy ? 'running' : 'idle'} />
        <span
          className={cn(
            'block w-full truncate text-[11.5px] font-medium leading-4',
            active
              ? 'text-white'
              : 'text-foreground-muted group-hover:text-foreground group-focus-within:text-foreground',
          )}
        >
          {agent.name}
        </span>
      </button>

      <AgentSidebarAgentMenu
        agent={agent}
        open={contextMenu.open}
        onOpenChange={contextMenu.setOpen}
        anchor={contextMenu.anchor}
        onNewThread={onNewThread}
        onShowAllThreads={onShowAllThreads}
        onRoutines={onRoutines}
        onTasks={onTasks}
        onEdit={onEdit}
        onAvatar={onAvatar}
        onRevise={onRevise}
        onDuplicate={onDuplicate}
        onExport={onExport}
        onPin={onPin}
        onArchive={onArchive}
        onDelete={onDelete}
      />
    </div>
  );
}
