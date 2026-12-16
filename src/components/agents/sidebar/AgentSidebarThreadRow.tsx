import { useTranslation } from 'react-i18next';
import {
  CircleAlert,
  Download,
  Ellipsis,
  MessageCircleQuestion,
  MessageSquare,
  Pencil,
  Pin,
  PinOff,
  ShieldAlert,
  Square,
  Trash2,
} from 'lucide-react';

import {
  Badge,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  sortableDropClass,
} from '@/components/ui';
import type { SortableListApi } from '@/components/ui';
import { useChatStore, useCodeStore, useMessageQueueStore } from '@/lib/store';
import type { Conversation } from '@/lib/types';
import { cn } from '@/lib/utils';
import { AgentActivityDots } from '../AgentActivityDots';
import { isDefaultMainConversationTitle, relativeTime } from '../agentUtils';

export interface AgentSidebarThreadRowProps {
  conversation: Conversation;
  active: boolean;
  sortable: SortableListApi;
  onSelect: () => void;
  onTogglePin: () => void;
  onStartRename: () => void;
  onExport: () => void;
  onClear: () => void;
  onDelete: () => void;
  onStop: () => void;
}

/**
 * Conversation row nested under an agent. 28px tall, single line, with the
 * status glyph (queue, approval, question, failure) replacing the relative time.
 */
export function AgentSidebarThreadRow({
  conversation,
  active,
  sortable,
  onSelect,
  onTogglePin,
  onStartRename,
  onExport,
  onClear,
  onDelete,
  onStop,
}: AgentSidebarThreadRowProps) {
  const queued = useMessageQueueStore(
    (state) => state.byConversation[conversation.id]?.length ?? 0,
  );
  const busy = useChatStore(
    (state) =>
      Boolean(state.streamsByConversation[conversation.id]) ||
      Boolean(state.pendingTurnsByConversation[conversation.id]) ||
      state.streaming?.conversationId === conversation.id,
  );
  const session = useCodeStore((state) => state.byConversation[conversation.id]);
  const awaitingApproval = (session?.approvals.length ?? 0) > 0;
  const awaitingAnswer = (session?.questions.length ?? 0) > 0;
  const failed = Boolean(session?.error);
  const { t } = useTranslation('agents');
  const mainTitle = t('threads.main');
  const mainLabel = conversation.isMain
    ? isDefaultMainConversationTitle(conversation.title, mainTitle)
      ? mainTitle
      : `${conversation.title} · ${mainTitle}`
    : conversation.title;

  return (
    <div
      {...sortable.dropProps(conversation.id)}
      className={cn('group/thread relative flex items-center', sortableDropClass)}
    >
      <button
        type="button"
        {...sortable.itemProps(conversation.id)}
        onClick={onSelect}
        aria-current={active ? 'page' : undefined}
        title={mainLabel}
        className={cn(
          'flex h-7 w-full min-w-0 items-center gap-1.5 rounded-lg pl-2 pr-8 text-left text-[12px]',
          'transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
          'motion-reduce:transition-none',
          !sortable.disabled && 'cursor-grab active:cursor-grabbing',
          active
            ? 'bg-surface-active text-foreground'
            : 'text-foreground-muted hover:bg-surface-hover hover:text-foreground',
        )}
      >
        {/* Keeps nested rows aligned with the agent label above. */}
        <span aria-hidden className="w-5 shrink-0" />
        {conversation.pinned ? (
          <Pin aria-hidden className="size-3 shrink-0 text-foreground-subtle" />
        ) : (
          <MessageSquare aria-hidden className="size-3 shrink-0 text-foreground-subtle" />
        )}
        <span className="min-w-0 flex-1 truncate">{mainLabel}</span>
        {queued > 0 ? (
          <Badge
            variant="accent"
            size="sm"
            title={t('sidebar.queueTitle', { count: queued })}
            className="tabular-nums"
          >
            {queued}
          </Badge>
        ) : null}
        {busy ? (
          <AgentActivityDots label={t('activity.responding')} />
        ) : awaitingApproval ? (
          <ShieldAlert
            aria-label={t('sidebar.awaitingApproval')}
            className="size-3.5 shrink-0 text-warning"
          />
        ) : awaitingAnswer ? (
          <MessageCircleQuestion
            aria-label={t('sidebar.awaitingAnswer')}
            className="size-3.5 shrink-0 text-accent"
          />
        ) : failed ? (
          <CircleAlert
            aria-label={t('sidebar.lastTurnFailed')}
            className="size-3.5 shrink-0 text-danger"
          />
        ) : (
          <span className="shrink-0 text-[10px] tabular-nums text-foreground-subtle">
            {relativeTime(conversation.updatedAt)}
          </span>
        )}
      </button>
      <span
        aria-hidden
        className={cn(
          'pointer-events-none absolute inset-y-0.5 right-0 z-0 w-11 rounded-lg bg-linear-to-l to-transparent',
          'transition-opacity duration-150 motion-reduce:transition-none',
          'opacity-100 lg:opacity-0 lg:group-hover/thread:opacity-100 lg:group-focus-within/thread:opacity-100 lg:group-has-[[data-state=open]]/thread:opacity-100',
          active ? 'from-surface-active' : 'from-surface group-hover/thread:from-surface-hover',
        )}
      />
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            aria-label={t('sidebar.threadOptions', { title: conversation.title })}
            onClick={(event) => event.stopPropagation()}
            className={cn(
              'absolute right-0.5 top-1/2 z-10 flex size-6 -translate-y-1/2 items-center justify-center rounded-md',
              'text-foreground-subtle transition-colors duration-150 hover:bg-surface-active hover:text-foreground',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 motion-reduce:transition-none',
              'opacity-100 lg:opacity-0 lg:group-hover/thread:opacity-100 lg:focus-visible:opacity-100 lg:data-[state=open]:opacity-100',
            )}
          >
            <Ellipsis aria-hidden className="size-3.5" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-44">
          {busy ? (
            <>
              <DropdownMenuItem
                variant="danger"
                icon={<Square className="size-3.5" />}
                onSelect={onStop}
              >
                {t('sidebar.stopRun')}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
            </>
          ) : null}
          {!conversation.isMain ? (
            <DropdownMenuItem
              icon={
                conversation.pinned ? (
                  <PinOff className="size-3.5" />
                ) : (
                  <Pin className="size-3.5" />
                )
              }
              onSelect={onTogglePin}
            >
              {conversation.pinned ? t('sidebar.unpin') : t('sidebar.pin')}
            </DropdownMenuItem>
          ) : null}
          <DropdownMenuItem icon={<Pencil className="size-3.5" />} onSelect={onStartRename}>
            {t('sidebar.rename')}
          </DropdownMenuItem>
          <DropdownMenuItem icon={<Download className="size-3.5" />} onSelect={onExport}>
            {t('sidebar.export')}
          </DropdownMenuItem>
          {conversation.isMain ? (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                variant="danger"
                disabled={busy}
                icon={<Trash2 className="size-3.5" />}
                onSelect={onClear}
              >
                {t('sidebar.clearMainConversation')}
              </DropdownMenuItem>
            </>
          ) : null}
          {!conversation.isMain ? (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                variant="danger"
                icon={<Trash2 className="size-3.5" />}
                onSelect={onDelete}
              >
                {t('common:actions.delete')}
              </DropdownMenuItem>
            </>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
