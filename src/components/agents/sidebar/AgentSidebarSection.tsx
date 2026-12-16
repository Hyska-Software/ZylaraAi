import type { ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';

import type { SortableItemProps } from '@/components/ui';
import { cn } from '@/lib/utils';

export interface AgentSidebarSectionAction {
  /** Accessible name of the icon action. */
  label: string;
  icon: ReactNode;
  onSelect: () => void;
}

export interface AgentSidebarSectionHeaderProps {
  /** Sentence-case section name (11px, subtle). */
  label: string;
  /** Optional trailing count rendered next to the label. */
  count?: number;
  /** Optional leading glyph (pin, hash, ...). Decorative. */
  icon?: ReactNode;
  /** Optional trailing icon action (create channel, ...). */
  action?: AgentSidebarSectionAction;
  /** Optional second icon action (create channel from template, ...). */
  secondaryAction?: AgentSidebarSectionAction;
  /** Turns the label into a disclosure button. */
  collapsible?: boolean;
  collapsed?: boolean;
  onToggle?: () => void;
  /** Id of the region controlled by the disclosure button. */
  controlsId?: string;
  /** Optional SortableList item handle props applied to the header button. */
  headerItemProps?: SortableItemProps;
  /** Shows the grab cursor while the header is reorderable. */
  reorderable?: boolean;
}

/**
 * Section header of the Agentes sidebar: one calm 28px row with a sentence-case
 * label, an optional count and up to two icon actions. Collapsible sections expose
 * `aria-expanded`/`aria-controls` and rotate the chevron.
 */
export function AgentSidebarSectionHeader({
  label,
  count,
  icon,
  action,
  secondaryAction,
  collapsible = false,
  collapsed = false,
  onToggle,
  controlsId,
  headerItemProps,
  reorderable = false,
}: AgentSidebarSectionHeaderProps) {
  const content = (
    <>
      {icon ? <span className="shrink-0 text-foreground-subtle">{icon}</span> : null}
      <span className="min-w-0 truncate">{label}</span>
      {typeof count === 'number' && count > 0 ? (
        <span className="shrink-0 text-[10px] tabular-nums text-foreground-subtle">{count}</span>
      ) : null}
    </>
  );

  return (
    <div className="flex items-center">
      {collapsible ? (
        <button
          type="button"
          {...headerItemProps}
          aria-expanded={!collapsed}
          aria-controls={collapsed ? undefined : controlsId}
          onClick={onToggle}
          className={cn(
            'flex h-7 min-w-0 flex-1 items-center gap-1 rounded-md pl-1 pr-1 text-[11px] font-medium text-foreground-subtle',
            'transition-colors duration-150 hover:text-foreground-muted',
            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 motion-reduce:transition-none',
            reorderable && 'cursor-grab active:cursor-grabbing',
          )}
        >
          <ChevronRight
            aria-hidden
            className={cn(
              'size-3 shrink-0 transition-transform duration-150 motion-reduce:transition-none',
              !collapsed && 'rotate-90',
            )}
          />
          {content}
        </button>
      ) : (
        <div className="flex h-7 min-w-0 flex-1 items-center gap-1 pl-1 pr-1 text-[11px] font-medium text-foreground-subtle">
          {content}
        </div>
      )}
      {action ? (
        <button
          type="button"
          aria-label={action.label}
          title={action.label}
          onClick={action.onSelect}
          className={cn(
            'mr-1 flex size-6 shrink-0 items-center justify-center rounded-md text-foreground-subtle',
            'transition-colors duration-150 hover:bg-surface-hover hover:text-foreground',
            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 motion-reduce:transition-none',
          )}
        >
          {action.icon}
        </button>
      ) : null}
      {secondaryAction ? (
        <button
          type="button"
          aria-label={secondaryAction.label}
          title={secondaryAction.label}
          onClick={secondaryAction.onSelect}
          className={cn(
            'mr-1 flex size-6 shrink-0 items-center justify-center rounded-md text-foreground-subtle',
            'transition-colors duration-150 hover:bg-surface-hover hover:text-foreground',
            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 motion-reduce:transition-none',
          )}
        >
          {secondaryAction.icon}
        </button>
      ) : null}
    </div>
  );
}

export interface AgentSidebarSectionProps extends AgentSidebarSectionHeaderProps {
  children: ReactNode;
  className?: string;
}

/** Header plus its rows; collapsed sections unmount the children. */
export function AgentSidebarSection({ children, className, ...header }: AgentSidebarSectionProps) {
  return (
    <section className={cn('mb-2', className)}>
      <AgentSidebarSectionHeader {...header} />
      {header.collapsed ? null : children}
    </section>
  );
}
