import type { ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';

import { IconButton } from '@/components/ui';
import type { SortableItemProps } from '@/components/ui';
import {
  SIDEBAR_ICON_BUTTON_CLASS,
  SIDEBAR_SECTION_ACTIONS_CLASS,
} from '@/components/layout/sidebarStyles';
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
  /** Optional leading glyph (pin, ...). Decorative. */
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

function SectionActionButton({ action }: { action: AgentSidebarSectionAction }) {
  return (
    <IconButton
      label={action.label}
      title={action.label}
      size="sm"
      variant="ghost"
      onClick={action.onSelect}
      className={SIDEBAR_ICON_BUTTON_CLASS}
    >
      {action.icon}
    </IconButton>
  );
}

/**
 * Section header of the Agentes sidebar on the Clesson rail: a calm 32px row
 * with a sentence-case 11px heading, a neutral counter pill and one grouped
 * action cluster built from the shared `IconButton` recipe. Collapsible
 * sections expose `aria-expanded`/`aria-controls` and rotate the chevron.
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
      {icon ? (
        <span aria-hidden className="flex shrink-0 items-center text-foreground-subtle">
          {icon}
        </span>
      ) : null}
      <span className="min-w-0 truncate">{label}</span>
      {typeof count === 'number' && count > 0 ? (
        <span className="shrink-0 rounded-full bg-surface-hover/70 px-1.5 text-[10px] font-medium leading-4 tabular-nums text-foreground-subtle">
          {count}
        </span>
      ) : null}
    </>
  );

  return (
    <div className="flex min-h-8 min-w-0 shrink-0 items-center gap-1 px-2">
      {collapsible ? (
        <h2 className="flex min-h-0 min-w-0 flex-1">
          <button
            type="button"
            {...headerItemProps}
            aria-expanded={!collapsed}
            aria-controls={collapsed ? undefined : controlsId}
            onClick={onToggle}
            className={cn(
              'flex h-7 min-w-0 flex-1 items-center gap-1 rounded-xl px-1 text-left text-[11px] font-semibold tracking-[0.01em] text-foreground-subtle',
              'transition-colors duration-150 hover:bg-surface-hover/60 hover:text-foreground-muted',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 motion-reduce:transition-none',
              reorderable && 'cursor-grab active:cursor-grabbing',
            )}
          >
            <ChevronRight
              aria-hidden
              strokeWidth={1.75}
              className={cn(
                'size-3.5 shrink-0 transition-transform duration-150 motion-reduce:transition-none',
                !collapsed && 'rotate-90',
              )}
            />
            {content}
          </button>
        </h2>
      ) : (
        <h2 className="flex h-7 min-w-0 flex-1 items-center gap-1 text-[11px] font-semibold tracking-[0.01em] text-foreground-subtle">
          {content}
        </h2>
      )}
      {action || secondaryAction ? (
        <div className={SIDEBAR_SECTION_ACTIONS_CLASS}>
          {action ? <SectionActionButton action={action} /> : null}
          {secondaryAction ? <SectionActionButton action={secondaryAction} /> : null}
        </div>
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
    <section className={cn('mb-1', className)}>
      <AgentSidebarSectionHeader {...header} />
      {header.collapsed ? null : children}
    </section>
  );
}
