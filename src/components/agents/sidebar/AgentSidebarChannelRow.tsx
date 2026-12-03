import { useTranslation } from 'react-i18next';
import { Hash, MessageCircle, Pencil } from 'lucide-react';

import { Badge, sortableDropClass } from '@/components/ui';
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
}

/**
 * Channel row: member avatars (2 + overflow) replace the `#` glyph, the unread
 * count uses the accent badge and the edit action appears on hover.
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
        {pending > 0 ? (
          <Badge variant="accent" size="sm" className="tabular-nums">
            {pending}
          </Badge>
        ) : null}
      </button>
      {dm ? null : (
        <button
          type="button"
          aria-label={t('sidebar.editChannelAria', { name: channel.name })}
          title={t('sidebar.editChannelAria', { name: channel.name })}
          onClick={(event) => {
            event.stopPropagation();
            onEdit();
          }}
          className={cn(
            'absolute right-1 top-1/2 flex size-6 -translate-y-1/2 items-center justify-center rounded-md',
            'text-foreground-subtle transition-colors duration-150 hover:bg-surface-active hover:text-foreground',
            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 motion-reduce:transition-none',
            'opacity-100 lg:opacity-0 lg:group-hover/channel:opacity-100 lg:focus-visible:opacity-100',
          )}
        >
          <Pencil aria-hidden className="size-3.5" />
        </button>
      )}
    </div>
  );
}
