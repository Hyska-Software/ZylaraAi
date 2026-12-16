import { useTranslation } from 'react-i18next';
import {
  Archive,
  CalendarClock,
  ChevronRight,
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
  Plus,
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
  SortableList,
  sortableDropClass,
} from '@/components/ui';
import type { SortableListApi } from '@/components/ui';
import { Slot } from '@/components/plugins/ui/Slot';
import { useChatStore } from '@/lib/store';
import type { Agent, Conversation } from '@/lib/types';
import { cn } from '@/lib/utils';
import { AgentActivityDots } from '../AgentActivityDots';
import { AgentAvatar } from '../AgentAvatar';
import { AgentSidebarThreadRow } from './AgentSidebarThreadRow';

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
  onToggle: () => void;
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
 * Agent row of the Agentes sidebar: two lines (name + role), a disclosure for
 * the nested conversations and hover-only quick actions (new conversation and
 * the agent menu) drawn over a gradient, like the Chat sidebar conversation row.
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
  onToggle,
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
        className={cn(
          'group/agent relative flex items-center rounded-xl pl-1 pr-1',
          'transition-colors duration-150 motion-reduce:transition-none',
          active ? 'bg-surface-active' : 'hover:bg-surface-hover',
        )}
      >
        {hasThreads ? (
          <button
            type="button"
            aria-label={expanded ? t('sidebar.collapseThreads') : t('sidebar.expandThreads')}
            aria-expanded={expanded}
            aria-controls={expanded ? threadsId : undefined}
            onClick={onToggle}
            className={cn(
              'flex size-5 shrink-0 items-center justify-center rounded-md text-foreground-subtle',
              'transition-colors duration-150 hover:text-foreground',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 motion-reduce:transition-none',
            )}
          >
            <ChevronRight
              aria-hidden
              className={cn(
                'size-3 transition-transform duration-150 motion-reduce:transition-none',
                expanded && 'rotate-90',
              )}
            />
          </button>
        ) : (
          <span aria-hidden className="size-5 shrink-0" />
        )}

        <button
          type="button"
          {...sortable.itemProps(agent.id)}
          onClick={onSelect}
          aria-current={active ? 'true' : undefined}
          className={cn(
            'flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-lg px-1 py-1 text-left',
            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
            !sortable.disabled && 'cursor-grab active:cursor-grabbing',
          )}
        >
          <AgentAvatar avatar={agent.avatar} size="sm" activity={busy ? 'running' : 'idle'} />
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-1.5">
              <span className="truncate text-[13px] font-medium text-foreground">{agent.name}</span>
              {busy ? <AgentActivityDots label={t('activity.responding')} /> : null}
              {agent.pinned ? (
                <Pin aria-hidden className="size-2.5 shrink-0 text-foreground-subtle" />
              ) : null}
            </span>
            <span className="flex min-w-0 items-center gap-1 text-[11px] text-foreground-muted">
              <span className="truncate">{agent.role}</span>
              {showComputerGlyph ? (
                agent.computerEnvironment === 'off' ? (
                  <Power
                    aria-label={computerLabel}
                    className="size-3 shrink-0 text-foreground-subtle"
                  />
                ) : agent.computerEnvironment === 'browser' ? (
                  <Globe2
                    aria-label={computerLabel}
                    className="size-3 shrink-0 text-foreground-subtle"
                  />
                ) : (
                  <Monitor
                    aria-label={computerLabel}
                    className="size-3 shrink-0 text-foreground-subtle"
                  />
                )
              ) : null}
            </span>
          </span>
        </button>

        {hasThreads ? (
          <span
            title={t('sidebar.threadCount', { count: threads.length })}
            className={cn(
              'hidden shrink-0 pr-1 text-[10px] tabular-nums text-foreground-subtle lg:block',
              'transition-opacity duration-150 motion-reduce:transition-none',
              'lg:group-hover/agent:opacity-0 lg:group-focus-within/agent:opacity-0',
            )}
          >
            {threads.length}
          </span>
        ) : null}

        <span
          aria-hidden
          className={cn(
            'pointer-events-none absolute inset-y-1 right-1 z-0 w-16 rounded-lg bg-linear-to-l to-transparent',
            'transition-opacity duration-150 motion-reduce:transition-none',
            'opacity-100 lg:opacity-0 lg:group-hover/agent:opacity-100 lg:group-focus-within/agent:opacity-100',
            active ? 'from-surface-active' : 'from-surface group-hover/agent:from-surface-hover',
          )}
        />

        <div className="absolute right-1 top-1/2 z-10 flex -translate-y-1/2 items-center gap-0.5">
          <button
            type="button"
            aria-label={t('sidebar.newThreadAria', { name: agent.name })}
            title={t('sidebar.newThreadAria', { name: agent.name })}
            onClick={onNewThread}
            className={cn(
              'flex size-6 items-center justify-center rounded-md text-foreground-subtle',
              'transition-[color,background-color,opacity] duration-150 hover:bg-surface-active hover:text-foreground',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 motion-reduce:transition-none',
              'opacity-100 lg:opacity-0 lg:group-hover/agent:opacity-100 lg:focus-visible:opacity-100',
            )}
          >
            <Plus aria-hidden className="size-3.5" />
          </button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                aria-label={t('sidebar.agentOptions', { name: agent.name })}
                onClick={(event) => event.stopPropagation()}
                className={cn(
                  'flex size-6 items-center justify-center rounded-md text-foreground-subtle',
                  'transition-[color,background-color,opacity] duration-150 hover:bg-surface-active hover:text-foreground',
                  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 motion-reduce:transition-none',
                  'opacity-100 lg:opacity-0 lg:group-hover/agent:opacity-100 lg:focus-visible:opacity-100 lg:data-[state=open]:opacity-100',
                )}
              >
                <Ellipsis aria-hidden className="size-4" />
              </button>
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

      {expanded ? (
        <div id={threadsId} className="mb-0.5 mt-0.5">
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
                <div ref={threadSortable.containerRef} className="space-y-0.5">
                  {shown.map((thread) => (
                    <Slot
                      key={thread.id}
                      name="agent.thread.row.frame"
                      owner={{ conversation: thread, active: activeThreadId === thread.id }}
                    >
                      <AgentSidebarThreadRow
                        conversation={thread}
                        active={activeThreadId === thread.id}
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
              className={cn(
                'flex h-7 w-full items-center gap-1.5 rounded-lg pl-2 pr-2 text-left text-[11px] text-foreground-muted',
                'transition-colors duration-150 hover:bg-surface-hover hover:text-foreground',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 motion-reduce:transition-none',
              )}
            >
              <span aria-hidden className="w-5 shrink-0" />
              <ListTree aria-hidden className="size-3 shrink-0 text-foreground-subtle" />
              {t('sidebar.showAllThreads', { count: threads.length })}
            </button>
          ) : null}
          {threads.length === 0 ? (
            <p className="py-1 pl-7 text-[11px] text-foreground-subtle">{t('sidebar.noThreads')}</p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
