import { useTranslation } from 'react-i18next';
import {
  Archive,
  CalendarClock,
  Copy,
  Download,
  ListChecks,
  ListTree,
  MessageSquarePlus,
  Palette,
  Pencil,
  Pin,
  PinOff,
  Trash2,
  WandSparkles,
} from 'lucide-react';

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui';
import type { Agent } from '@/lib/types';
import type { SidebarContextMenuAnchor } from './useSidebarContextMenu';

export interface AgentSidebarAgentActions {
  onNewThread: () => void;
  onShowAllThreads: () => void;
  onRoutines: () => void;
  onTasks: () => void;
  onEdit: () => void;
  onAvatar: () => void;
  onRevise: () => void;
  onDuplicate: () => void;
  onExport: () => void;
  onPin: () => void;
  onArchive: () => void;
  onDelete: () => void;
}

export interface AgentSidebarAgentMenuProps extends AgentSidebarAgentActions {
  agent: Agent;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  anchor: SidebarContextMenuAnchor;
}

/** Shared agent context menu for the normal agent row and the pinned tile. */
export function AgentSidebarAgentMenu({
  agent,
  open,
  onOpenChange,
  anchor,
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
}: AgentSidebarAgentMenuProps) {
  const { t } = useTranslation('agents');
  return (
    <DropdownMenu open={open} onOpenChange={onOpenChange}>
      <DropdownMenuTrigger asChild>
        <span
          aria-hidden
          tabIndex={-1}
          className="pointer-events-none absolute size-0"
          style={{ left: anchor.x, top: anchor.y }}
        />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" sideOffset={2} className="min-w-48">
        <DropdownMenuItem
          icon={<MessageSquarePlus className="size-3.5" />}
          onSelect={onNewThread}
        >
          {t('sidebar.newConversation')}
        </DropdownMenuItem>
        <DropdownMenuItem icon={<ListTree className="size-3.5" />} onSelect={onShowAllThreads}>
          {t('sidebar.allThreads')}
        </DropdownMenuItem>
        <DropdownMenuItem icon={<CalendarClock className="size-3.5" />} onSelect={onRoutines}>
          {t('panel.tabs.routines')}
        </DropdownMenuItem>
        <DropdownMenuItem icon={<ListChecks className="size-3.5" />} onSelect={onTasks}>
          {t('tasks.heading')}
        </DropdownMenuItem>
        <DropdownMenuItem icon={<Pencil className="size-3.5" />} onSelect={onEdit}>
          {t('panel.editAgent')}
        </DropdownMenuItem>
        <DropdownMenuItem icon={<Palette className="size-3.5" />} onSelect={onAvatar}>
          {t('sidebar.agentAvatar')}
        </DropdownMenuItem>
        <DropdownMenuItem icon={<WandSparkles className="size-3.5" />} onSelect={onRevise}>
          {t('sidebar.editWithAi')}
        </DropdownMenuItem>
        <DropdownMenuItem icon={<Copy className="size-3.5" />} onSelect={onDuplicate}>
          {t('sidebar.duplicate')}
        </DropdownMenuItem>
        <DropdownMenuItem icon={<Download className="size-3.5" />} onSelect={onExport}>
          {t('sidebar.export')}
        </DropdownMenuItem>
        <DropdownMenuItem
          icon={agent.pinned ? <PinOff className="size-3.5" /> : <Pin className="size-3.5" />}
          onSelect={onPin}
        >
          {agent.pinned ? t('sidebar.unpin') : t('sidebar.pin')}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem icon={<Archive className="size-3.5" />} onSelect={onArchive}>
          {t('sidebar.archive')}
        </DropdownMenuItem>
        <DropdownMenuItem
          variant="danger"
          icon={<Trash2 className="size-3.5" />}
          onSelect={onDelete}
        >
          {t('common:actions.delete')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
