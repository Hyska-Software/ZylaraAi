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
  IconButton,
  sortableDropClass,
} from '@/components/ui';
import type { SortableListApi } from '@/components/ui';
import {
  SIDEBAR_MENU_TRIGGER_CLASS,
  SIDEBAR_NAV_CLASS,
  SIDEBAR_NAV_ICON_CLASS,
} from '@/components/layout/sidebarStyles';
import type { Agent, AgentChannel } from '@/lib/types';
import { cn } from '@/lib/utils';
import { AgentAvatarStack } from '../AgentAvatarStack';

/** Overlapping member thumbnails shown on a channel row (2 + overflow chip). */
function ChannelMemberStack({ members, active }: { members: Agent[]; active: boolean }) {
  return (
    <AgentAvatarStack
      members={members}
      ringClassName={
        active ? 'ring-surface' : 'ring-surface group-hover:ring-surface-hover'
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
 * Channel row on the Clesson rail: a 36px rounded-2xl single-line row with the
 * active rail on its shell, member avatars (2 + overflow) replacing the `#`
 * glyph, accent unread badge and a hover-only management menu.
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
    <div {...sortable.dropProps(channel.id)} className={cn('group', sortableDropClass)}>
      <div
        data-active={active ? 'true' : undefined}
        className={cn(
          'ui-sidebar-row relative flex min-w-0 items-center rounded-2xl',
          'hover:bg-surface-hover focus-within:bg-surface-hover has-[[data-state=open]]:bg-surface-hover',
        )}
      >
        <button
          type="button"
          {...sortable.itemProps(channel.id)}
          onClick={onSelect}
          aria-current={active ? 'page' : undefined}
          title={label}
          className={cn(
            SIDEBAR_NAV_CLASS,
            'pr-9 hover:bg-transparent',
            active && 'text-accent hover:text-accent',
            !sortable.disabled && 'cursor-grab active:cursor-grabbing',
          )}
        >
          {members.length > 0 ? (
            <ChannelMemberStack members={members} active={active} />
          ) : dm ? (
            <MessageCircle
              aria-hidden
              strokeWidth={1.75}
              className={cn(SIDEBAR_NAV_ICON_CLASS, 'text-accent')}
            />
          ) : (
            <Hash
              aria-hidden
              strokeWidth={1.75}
              className={cn(SIDEBAR_NAV_ICON_CLASS, 'text-foreground-subtle')}
            />
          )}
          <span className="min-w-0 flex-1 truncate">{label}</span>
          {channel.pinned ? (
            <Pin
              aria-hidden
              className="size-3 shrink-0 text-foreground-subtle"
              strokeWidth={1.75}
            />
          ) : null}
          {pending > 0 ? (
            <Badge variant="accent" size="sm" className="tabular-nums">
              {pending}
            </Badge>
          ) : null}
        </button>
        <span
          aria-hidden
          className={cn(
            'pointer-events-none absolute inset-y-0.5 right-0 z-0 w-11 rounded-xl bg-linear-to-l to-transparent',
            'transition-opacity duration-150 motion-reduce:transition-none',
            'opacity-100 lg:opacity-0 lg:group-hover:opacity-100 lg:group-focus-within:opacity-100 lg:group-has-[[data-state=open]]:opacity-100',
            active
              ? 'from-surface'
              : 'from-surface group-hover:from-surface-hover group-focus-within:from-surface-hover group-has-[[data-state=open]]:from-surface-hover',
          )}
        />
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <IconButton
              label={t('sidebar.channelOptionsAria', { name: label })}
              title={t('sidebar.channelOptionsAria', { name: label })}
              size="sm"
              variant="ghost"
              onClick={(event) => event.stopPropagation()}
              className={cn('absolute right-1 top-1/2 -translate-y-1/2', SIDEBAR_MENU_TRIGGER_CLASS)}
            >
              <Ellipsis aria-hidden className="size-4" strokeWidth={1.75} />
            </IconButton>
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
    </div>
  );
}
