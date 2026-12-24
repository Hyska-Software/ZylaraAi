import { useTranslation } from 'react-i18next';
import {
  Archive,
  CalendarClock,
  Copy,
  Download,
  Ellipsis,
  Globe2,
  ListChecks,
  ListTree,
  MessageSquarePlus,
  Monitor,
  Palette,
  Pencil,
  Pin,
  PinOff,
  Power,
  Trash2,
  WandSparkles,
} from 'lucide-react';

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  IconButton,
  SortableList,
  sortableDropClass,
} from '@/components/ui';
import type { SortableListApi } from '@/components/ui';
import {
  SIDEBAR_MENU_TRIGGER_CLASS,
  SIDEBAR_MORE_CLASS,
} from '@/components/layout/sidebarStyles';
import { Slot } from '@/components/plugins/ui/Slot';
import { agentBubbleTint } from '@/lib/agentBubble';
import { useChatStore } from '@/lib/store';
import type { Agent, Conversation } from '@/lib/types';
import { cn } from '@/lib/utils';
import { AgentActivityDots } from '../AgentActivityDots';
import { AgentAvatar } from '../AgentAvatar';
import { AgentSidebarThreadRow } from './AgentSidebarThreadRow';
import {
  AGENT_SIDEBAR_COUNTER_CLASS,
  AGENT_SIDEBAR_ITEM_CLASS,
  agentSidebarRowStyle,
  agentSidebarScrimStyle,
} from './agentSidebarStyles';

const SHOWN_THREADS = 5;

export interface AgentSidebarAgentRowProps {
  agent: Agent;
  active: boolean;
  expanded: boolean;
  threads: Conversation[];
  activeThreadId: string | null;
  sortable: SortableListApi;
  threadsDisabled: boolean;
  onReorderThreads: (ids: string[]) => void;
  onSelect: () => void;
  onToggleThreads: () => void;
  onNewThread: () => void;
  onEdit: () => void;
  onAvatar: () => void;
  onRevise: () => void;
  onDuplicate: () => void;
  onExport: () => void;
  onPin: () => void;
  onArchive: () => void;
  onDelete: () => void;
  onOpenThread: (id: string) => void;
  onToggleThreadPin: (thread: Conversation) => void;
  onStartThreadRename: (thread: Conversation) => void;
  onExportThread: (thread: Conversation) => void;
  onClearThread: (thread: Conversation) => void;
  onDeleteThread: (thread: Conversation) => void;
  onStopThread: (thread: Conversation) => void;
  onShowAllThreads: () => void;
  onRoutines: () => void;
  onTasks: () => void;
}

/**
 * Agent row of the Agentes sidebar on the Clesson rail: a 46px two-line
 * rounded-2xl shell (avatar, name/role, conversation count) with hover-only
 * quick actions over a tokenized scrim. Clicking the row opens the main
 * conversation; the nested conversation list stays collapsed until the explicit
 * list button next to the options menu is pressed.
 */
export function AgentSidebarAgentRow({
  agent,
  active,
  expanded,
  threads,
  activeThreadId,
  sortable,
  threadsDisabled,
  onReorderThreads,
  onSelect,
  onToggleThreads,
  onNewThread,
  onEdit,
  onAvatar,
  onRevise,
  onDuplicate,
  onExport,
  onPin,
  onArchive,
  onDelete,
  onOpenThread,
  onToggleThreadPin,
  onStartThreadRename,
  onExportThread,
  onClearThread,
  onDeleteThread,
  onStopThread,
  onShowAllThreads,
  onRoutines,
  onTasks,
}: AgentSidebarAgentRowProps) {
  const shown = threads.slice(0, SHOWN_THREADS);
  const streamsByConversation = useChatStore((state) => state.streamsByConversation);
  const visibleStream = useChatStore((state) => state.streaming);
  const busy = threads.some((thread) =>
    Boolean(
      streamsByConversation[thread.id] ??
        (visibleStream?.conversationId === thread.id ? visibleStream : null),
    ),
  );
  const { t } = useTranslation('agents');
  const threadsId = `agent-sidebar-threads-${agent.id}`;
  const hasThreads = threads.length > 0;
  const rowTint = agentBubbleTint(agent.avatar)?.background ?? null;
  const computerLabel =
    agent.computerEnvironment === 'off'
      ? t('sidebar.computerOff')
      : agent.computerEnvironment === 'browser'
        ? t('sidebar.browserOnly')
        : t('sidebar.computerAccess');
  const showComputerGlyph =
    agent.computerEnvironment !== 'auto' ||
    agent.capabilities.computerUse ||
    agent.capabilities.screenCapture ||
    agent.capabilities.browserUse;

  return (
    <div {...sortable.dropProps(agent.id)} className={sortableDropClass}>
      <div
        data-selected={active ? 'true' : undefined}
        data-no-scale="true"
        style={agentSidebarRowStyle(rowTint)}
        className={cn('group', AGENT_SIDEBAR_ITEM_CLASS, 'gap-0.5 px-1 py-0.5')}
      >
        <button
          type="button"
          {...sortable.itemProps(agent.id)}
          onClick={onSelect}
          aria-current={active ? 'true' : undefined}
          className={cn(
            'flex min-h-[46px] min-w-0 flex-1 items-center gap-2 rounded-2xl px-1.5 py-1 text-left',
            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
            !sortable.disabled && 'cursor-grab active:cursor-grabbing',
          )}
        >
          <AgentAvatar avatar={agent.avatar} size="md" activity={busy ? 'running' : 'idle'} />
          <span className="min-w-0 flex-1">
            <span className="flex min-w-0 items-center gap-1.5">
              <span
                className={cn(
                  'min-w-0 truncate text-[12.5px] font-medium leading-4',
                  active ? 'text-white' : 'text-foreground',
                )}
              >
                {agent.name}
              </span>
              {busy ? <AgentActivityDots label={t('activity.responding')} /> : null}
              {agent.pinned ? (
                <Pin
                  aria-hidden
                  className="size-3 shrink-0 text-foreground-subtle"
                  strokeWidth={1.75}
                />
              ) : null}
              {hasThreads ? (
                <span
                  title={t('sidebar.threadCount', { count: threads.length })}
                  className={cn(
                    AGENT_SIDEBAR_COUNTER_CLASS,
                    'ml-auto hidden lg:inline-flex',
                    'transition-opacity duration-150 motion-reduce:transition-none',
                    'lg:group-hover:opacity-0 lg:group-focus-within:opacity-0',
                  )}
                >
                  {threads.length}
                </span>
              ) : null}
            </span>
            <span className="mt-0.5 flex min-w-0 items-center gap-1 text-[11px] leading-4 text-foreground-muted">
              <span className="truncate">{agent.role}</span>
              {showComputerGlyph ? (
                agent.computerEnvironment === 'off' ? (
                  <Power
                    aria-label={computerLabel}
                    className="size-3 shrink-0 text-foreground-subtle"
                    strokeWidth={1.75}
                  />
                ) : agent.computerEnvironment === 'browser' ? (
                  <Globe2
                    aria-label={computerLabel}
                    className="size-3 shrink-0 text-foreground-subtle"
                    strokeWidth={1.75}
                  />
                ) : (
                  <Monitor
                    aria-label={computerLabel}
                    className="size-3 shrink-0 text-foreground-subtle"
                    strokeWidth={1.75}
                  />
                )
              ) : null}
            </span>
          </span>
        </button>

        <span
          aria-hidden
          style={agentSidebarScrimStyle(active)}
          className={cn(
            'pointer-events-none absolute inset-y-1 right-0 z-0 w-16 rounded-xl bg-linear-to-l to-transparent',
            'transition-opacity duration-150 motion-reduce:transition-none',
            'opacity-100 lg:opacity-0 lg:group-hover:opacity-100 lg:group-focus-within:opacity-100 lg:group-has-[[data-state=open]]:opacity-100',
            !active &&
              'from-surface group-hover:from-surface-hover group-focus-within:from-surface-hover group-has-[[data-state=open]]:from-surface-hover',
          )}
        />

        <div className="absolute right-1 top-1/2 z-10 flex -translate-y-1/2 items-center gap-0.5">
          <IconButton
            label={
              expanded
                ? t('sidebar.collapseThreadsAria', { name: agent.name })
                : t('sidebar.expandThreadsAria', { name: agent.name })
            }
            title={
              expanded
                ? t('sidebar.collapseThreadsAria', { name: agent.name })
                : t('sidebar.expandThreadsAria', { name: agent.name })
            }
            size="sm"
            variant="ghost"
            aria-expanded={expanded}
            aria-controls={threadsId}
            active={expanded}
            onClick={onToggleThreads}
            className={SIDEBAR_MENU_TRIGGER_CLASS}
          >
            <ListTree aria-hidden className="size-3.5" strokeWidth={1.75} />
          </IconButton>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <IconButton
                label={t('sidebar.agentOptions', { name: agent.name })}
                title={t('sidebar.agentOptions', { name: agent.name })}
                size="sm"
                variant="ghost"
                onClick={(event) => event.stopPropagation()}
                className={SIDEBAR_MENU_TRIGGER_CLASS}
              >
                <Ellipsis aria-hidden className="size-4" strokeWidth={1.75} />
              </IconButton>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-48">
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
        </div>
      </div>

      <div id={threadsId} className="mb-0.5 mt-0.5" hidden={!expanded}>
        {expanded ? (
          <>
            {shown.length > 0 ? (
              <SortableList
                ids={shown.map((thread) => thread.id)}
                label={t('sidebar.agentThreadsLabel', { name: agent.name })}
                itemLabel={(id) => threads.find((thread) => thread.id === id)?.title ?? id}
                disabled={threadsDisabled}
                lockedCount={shown.filter((thread) => thread.pinned).length}
                onReorder={onReorderThreads}
              >
                {(threadSortable) => (
                  <div ref={threadSortable.containerRef} className="flex flex-col gap-0.5">
                    {shown.map((thread) => (
                      <Slot
                        key={thread.id}
                        name="agent.thread.row.frame"
                        owner={{ conversation: thread, active: activeThreadId === thread.id }}
                      >
                        <AgentSidebarThreadRow
                          conversation={thread}
                          active={activeThreadId === thread.id}
                          tint={rowTint}
                          sortable={threadSortable}
                          onSelect={() => onOpenThread(thread.id)}
                          onTogglePin={() => onToggleThreadPin(thread)}
                          onStartRename={() => onStartThreadRename(thread)}
                          onExport={() => onExportThread(thread)}
                          onClear={() => onClearThread(thread)}
                          onDelete={() => onDeleteThread(thread)}
                          onStop={() => onStopThread(thread)}
                        />
                      </Slot>
                    ))}
                  </div>
                )}
              </SortableList>
            ) : null}
            {threads.length > shown.length ? (
              <button
                type="button"
                onClick={onShowAllThreads}
                className={cn(SIDEBAR_MORE_CLASS, 'px-2.5')}
              >
                <span aria-hidden className="w-5 shrink-0" />
                <ListTree aria-hidden className="size-3.5 shrink-0" strokeWidth={1.75} />
                {t('sidebar.showAllThreads', { count: threads.length })}
              </button>
            ) : null}
            {threads.length === 0 ? (
              <p className="px-2.5 py-1 text-[11.5px] text-foreground-subtle">
                {t('sidebar.noThreads')}
              </p>
            ) : null}
          </>
        ) : null}
      </div>
    </div>
  );
}
