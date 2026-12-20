/**
 * Shared session/conversation row for the Chat and Code sidebars.
 *
 * The row is a single Clesson list item: optional disclosure toggle, a two-line
 * button (title/time + model/activity/status) and a right-edge action overlay.
 * Like the original sidebar, the options trigger appears only on hover/focus
 * (always visible below `lg`) above a tokenized opacity scrim that hides the
 * time/status behind it, so the row content keeps its full width at rest.
 */
import type { ReactNode } from 'react';
import { MessageSquare, Pin } from 'lucide-react';
import type { SortableListApi } from '@/components/ui';
import { sortableDropClass } from '@/components/ui';
import { FamilyAvatar } from '@/components/models/FamilyAvatar';
import { cn } from '@/lib/utils';
import { ConversationRowStatusChip } from './ConversationRowStatusChip';
import type { ConversationRowStatus } from './conversationRowMeta';
import { SIDEBAR_SESSION_ROW_CLASS } from './sidebarStyles';

export interface SidebarSessionRowProps {
  conversationId: string;
  title: string;
  /** Accessible name override (e.g. shared-session context in Code). */
  ariaLabel?: string;
  active: boolean;
  pinned?: boolean;
  time: string;
  activity: string;
  model: { family: string | null; name: string };
  status: ConversationRowStatus;
  sortable: SortableListApi;
  onSelect: () => void;
  /** Disclosure toggle for nested subagent sessions. */
  toggle?: ReactNode;
  /** Options menu (trigger + content) rendered as a sibling of the row button. */
  menu?: ReactNode;
  /** Shared-with-Chat badge text/tooltip (Code layout). */
  sharedLabel?: string | null;
  sharedTitle?: string;
  /** Expanded nested content rendered below the row (subagent list). */
  nested?: ReactNode;
  className?: string;
}

export function SidebarSessionRow({
  conversationId,
  title,
  ariaLabel,
  active,
  pinned,
  time,
  activity,
  model,
  status,
  sortable,
  onSelect,
  toggle,
  menu,
  sharedLabel,
  sharedTitle,
  nested,
  className,
}: SidebarSessionRowProps) {
  return (
    <div {...sortable.dropProps(conversationId)} className={cn(sortableDropClass, className)}>
      <div
        className={cn('group', SIDEBAR_SESSION_ROW_CLASS)}
        data-active={active ? 'true' : undefined}
      >
        {toggle}
        <button
          type="button"
          {...sortable.itemProps(conversationId)}
          onClick={onSelect}
          aria-current={active ? 'true' : undefined}
          aria-label={ariaLabel ?? title}
          title={title}
          className={cn(
            'flex min-h-[46px] min-w-0 flex-1 flex-col justify-center gap-1 rounded-xl px-1.5 py-1 text-left',
            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
            !sortable.disabled && 'cursor-grab active:cursor-grabbing',
          )}
        >
          <span className="flex min-w-0 items-center gap-1.5">
            {pinned ? (
              <Pin
                aria-hidden
                className="size-3 shrink-0 text-foreground-subtle"
                strokeWidth={1.75}
              />
            ) : null}
            <span
              className={cn(
                'min-w-0 flex-1 truncate text-[12.5px] font-medium leading-4',
                active ? 'text-accent' : 'text-foreground',
              )}
            >
              {title}
            </span>
            {sharedLabel ? (
              <span
                title={sharedTitle}
                className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-accent-soft/80 px-1.5 py-px text-[9.5px] font-medium leading-3 text-accent"
              >
                <MessageSquare aria-hidden className="size-2.5" strokeWidth={1.75} />
                <span>{sharedLabel}</span>
              </span>
            ) : null}
            <span className="shrink-0 pl-0.5 text-[10.5px] leading-4 tabular-nums text-foreground-subtle">
              {time}
            </span>
          </span>
          <span className="flex min-w-0 items-center gap-1.5">
            <FamilyAvatar family={model.family} name={model.name} size={12} title={model.name} />
            <span className="min-w-0 flex-1 truncate text-[11px] leading-4 text-foreground-muted">
              {activity}
            </span>
            <ConversationRowStatusChip status={status} />
          </span>
        </button>
        {menu ? (
          <>
            <span
              aria-hidden
              className={cn(
                'pointer-events-none absolute inset-y-1 right-0 z-0 w-11 rounded-xl bg-linear-to-l to-transparent transition-opacity duration-150 motion-reduce:transition-none',
                'opacity-100 lg:opacity-0 lg:group-hover:opacity-100 lg:group-focus-within:opacity-100 lg:group-has-[[data-state=open]]:opacity-100',
                active
                  ? 'from-surface'
                  : 'from-surface group-hover:from-surface-hover group-focus-within:from-surface-hover group-has-[[data-state=open]]:from-surface-hover',
              )}
            />
            <div className="absolute right-1 top-1/2 z-10 -translate-y-1/2">{menu}</div>
          </>
        ) : null}
      </div>
      {nested}
    </div>
  );
}
