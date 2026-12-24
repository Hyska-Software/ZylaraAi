import { useTranslation } from 'react-i18next';
import {
  CircleAlert,
  Download,
  MessageCircleQuestion,
  MessageSquare,
  Pencil,
  Pin,
  PinOff,
  Server,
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
import { AGENT_SIDEBAR_ITEM_CLASS, agentSidebarRowStyle } from './agentSidebarStyles';
import { useSidebarContextMenu } from './useSidebarContextMenu';

export interface AgentSidebarThreadRowProps {
  conversation: Conversation;
  active: boolean;
  /** Mascot color of the owning agent (darkened into the selected card tint). */
  tint?: string | null;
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
 * Conversation row nested under an agent in the same Context-view capsule as
 * the agent card: 32px `.ui-menu-item.ui-agent-row-card`, selected with the
 * owning agent's mascot tint darkened and white title, status glyph (queue,
 * approval, question, failure) replacing the time. Its context menu opens on
 * right-click on the row (or via the ContextMenu key / Shift+F10), with no
 * visible ellipsis button.
 */
export function AgentSidebarThreadRow({
  conversation,
  active,
  tint = null,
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
  const awaitingMcpSetup = (session?.mcpSetups?.length ?? 0) > 0;
  const failed = Boolean(session?.error);
  const { t } = useTranslation('agents');
  const contextMenu = useSidebarContextMenu();
  const mainTitle = t('threads.main');
  const mainLabel = conversation.isMain
    ? isDefaultMainConversationTitle(conversation.title, mainTitle)
      ? mainTitle
      : `${conversation.title} · ${mainTitle}`
    : conversation.title;

  return (
    <div {...sortable.dropProps(conversation.id)} className={cn('group', sortableDropClass)}>
      <div
        data-selected={active ? 'true' : undefined}
        data-no-scale="true"
        style={agentSidebarRowStyle(tint)}
        onContextMenu={contextMenu.onContextMenu}
        onKeyDown={contextMenu.onKeyDown}
        className={cn('group', AGENT_SIDEBAR_ITEM_CLASS)}
      >
        <button
          type="button"
          {...sortable.itemProps(conversation.id)}
          onClick={onSelect}
          aria-current={active ? 'page' : undefined}
          title={mainLabel}
          className={cn(
            'flex h-8 min-w-0 flex-1 items-center gap-2 rounded-2xl px-2.5 text-left text-[12px] font-medium',
            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
            active ? 'text-white' : 'text-foreground-muted',
            !sortable.disabled && 'cursor-grab active:cursor-grabbing',
          )}
        >
          {/* Keeps nested rows aligned with the agent label above. */}
          <span aria-hidden className="w-5 shrink-0" />
          {conversation.pinned ? (
            <Pin aria-hidden className="size-3 shrink-0 text-foreground-subtle" strokeWidth={1.75} />
          ) : (
            <MessageSquare
              aria-hidden
              className="size-3 shrink-0 text-foreground-subtle"
              strokeWidth={1.75}
            />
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
              strokeWidth={1.75}
            />
          ) : awaitingAnswer ? (
            <MessageCircleQuestion
              aria-label={t('sidebar.awaitingAnswer')}
              className="size-3.5 shrink-0 text-accent"
              strokeWidth={1.75}
            />
          ) : awaitingMcpSetup ? (
            <Server
              aria-label={t('sidebar.awaitingMcpSetup')}
              className="size-3.5 shrink-0 text-accent"
              strokeWidth={1.75}
            />
          ) : failed ? (
            <CircleAlert
              aria-label={t('sidebar.lastTurnFailed')}
              className="size-3.5 shrink-0 text-danger"
              strokeWidth={1.75}
            />
          ) : (
            <span className="shrink-0 text-[10.5px] tabular-nums text-foreground-subtle">
              {relativeTime(conversation.updatedAt)}
            </span>
          )}
        </button>
        <DropdownMenu open={contextMenu.open} onOpenChange={contextMenu.setOpen}>
          <DropdownMenuTrigger asChild>
            <span
              aria-hidden
              tabIndex={-1}
              className="pointer-events-none absolute size-0"
              style={{ left: contextMenu.anchor.x, top: contextMenu.anchor.y }}
            />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" sideOffset={2} className="min-w-44">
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
    </div>
  );
}
