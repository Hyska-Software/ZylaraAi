import { useTranslation } from 'react-i18next';
import {
  ArrowRight,
  Ellipsis,
  Hash,
  MessageCircle,
  Pencil,
  Pin,
  PinOff,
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
import type { Agent, AgentChannel } from '@/lib/types';
import { cn } from '@/lib/utils';
import { AgentAvatarStack } from '../AgentAvatarStack';

/** Overlapping member thumbnails shown on a channel row (2 + overflow chip). */
function ChannelMemberStack({ members, active }: { members: Agent[]; active: boolean }) {
  return (
    <AgentAvatarStack
      members={members}
      ringClassName={
        active ? 'ring-surface-active' : 'ring-surface group-hover/channel:ring-surface-hover'
      }
    />
  );
}

export interface AgentSidebarChannelRowProps {
  channel: AgentChannel;
  members: Agent[];
  active: boolean;
  label: string;
  pending: number;
  sortable: SortableListApi;
  onSelect: () => void;
  onEdit: () => void;
  onTogglePin: () => void;
  onDelete: () => void;
}

/**
 * Channel row: member avatars (2 + overflow) replace the `#` glyph, the unread
 * count uses the accent badge and the management menu appears on hover.
 */
export function AgentSidebarChannelRow({
  channel,
  members,
  active,
  label,
  pending,
  sortable,
  onSelect,
  onEdit,
  onTogglePin,
  onDelete,
}: AgentSidebarChannelRowProps) {
  const dm = channel.kind === 'dm';
  const { t } = useTranslation('agents');
  return (
    <div
      {...sortable.dropProps(channel.id)}
      className={cn('group/channel relative flex items-center', sortableDropClass)}
    >
      <button
        type="button"
        {...sortable.itemProps(channel.id)}
        onClick={onSelect}
        aria-current={active ? 'page' : undefined}
        title={label}
        className={cn(
          'flex h-8 w-full min-w-0 items-center gap-2 rounded-lg pl-2 pr-8 text-left text-[12px]',
          'transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
          'motion-reduce:transition-none',
          !sortable.disabled && 'cursor-grab active:cursor-grabbing',
          active
            ? 'bg-surface-active text-foreground'
            : 'text-foreground-muted hover:bg-surface-hover hover:text-foreground',
        )}
      >
        {members.length > 0 ? (
          <ChannelMemberStack members={members} active={active} />
        ) : dm ? (
          <MessageCircle aria-hidden className="size-3.5 shrink-0 text-accent" />
        ) : (
          <Hash aria-hidden className="size-3.5 shrink-0 text-foreground-subtle" />
        )}
        <span className="min-w-0 flex-1 truncate">{label}</span>
        {channel.pinned ? (
          <Pin aria-hidden className="size-3 shrink-0 text-foreground-subtle" />
        ) : null}
        {pending > 0 ? (
          <Badge variant="accent" size="sm" className="tabular-nums">
            {pending}
          </Badge>
        ) : null}
      </button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            aria-label={t('sidebar.channelOptionsAria', { name: label })}
            title={t('sidebar.channelOptionsAria', { name: label })}
            onClick={(event) => event.stopPropagation()}
            className={cn(
              'absolute right-1 top-1/2 flex size-6 -translate-y-1/2 items-center justify-center rounded-md',
              'text-foreground-subtle transition-colors duration-150 hover:bg-surface-active hover:text-foreground',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 motion-reduce:transition-none',
              'opacity-100 lg:opacity-0 lg:group-hover/channel:opacity-100 lg:focus-visible:opacity-100 lg:data-[state=open]:opacity-100',
            )}
          >
            <Ellipsis aria-hidden className="size-4" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-48">
          <DropdownMenuItem icon={<ArrowRight className="size-3.5" />} onSelect={onSelect}>
            {t('sidebar.openChannel')}
          </DropdownMenuItem>
          {dm ? null : (
            <DropdownMenuItem icon={<Pencil className="size-3.5" />} onSelect={onEdit}>
              {t('sidebar.editChannelMenu')}
            </DropdownMenuItem>
          )}
          <DropdownMenuItem
            icon={
              channel.pinned ? <PinOff className="size-3.5" /> : <Pin className="size-3.5" />
            }
            onSelect={onTogglePin}
          >
            {channel.pinned ? t('sidebar.unpin') : t('sidebar.pin')}
          </DropdownMenuItem>
          {dm ? null : (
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
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
