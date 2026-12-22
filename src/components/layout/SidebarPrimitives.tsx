/**
 * Shared presentational primitives for the Chat and Code sidebars.
 *
 * Keeps the Clesson rail geometry (12px gutter, 36–38px rows, 10px theme radius,
 * inset hairlines instead of closed borders) in one place while each sidebar
 * owns its data, menus and plugin slots.
 */
import type { ReactNode } from 'react';
import { Settings, type LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { LayoutModeSwitch } from './LayoutModeSwitch';
import {
  SIDEBAR_BODY_CLASS,
  SIDEBAR_FOOTER_ROW_CLASS,
  SIDEBAR_SECTION_ACTIONS_CLASS,
} from './sidebarStyles';

export interface SidebarBodyProps {
  children: ReactNode;
  className?: string;
}

/** Padded body below the 40px chrome row. */
export function SidebarBody({ children, className }: SidebarBodyProps) {
  return <div className={cn(SIDEBAR_BODY_CLASS, className)}>{children}</div>;
}

export interface SidebarSectionHeaderProps {
  /** Heading id used by `aria-labelledby` on the owning section. */
  id?: string;
  label: string;
  /** Optional leading control (disclosure chevron, etc.). */
  leading?: ReactNode;
  /** Optional trailing icon actions rendered in one grouped cluster. */
  actions?: ReactNode;
  className?: string;
}

/** Calm sentence-case section header with an optional grouped action cluster. */
export function SidebarSectionHeader({
  id,
  label,
  leading,
  actions,
  className,
}: SidebarSectionHeaderProps) {
  return (
    <div className={cn('flex min-h-8 min-w-0 shrink-0 items-center gap-1 px-2', className)}>
      {leading}
      <h2
        id={id}
        className="min-w-0 flex-1 truncate text-[11px] font-semibold tracking-[0.01em] text-foreground-subtle"
      >
        {label}
      </h2>
      {actions ? <div className={SIDEBAR_SECTION_ACTIONS_CLASS}>{actions}</div> : null}
    </div>
  );
}

export interface SidebarEmptyStateProps {
  icon: LucideIcon;
  title: string;
  description: ReactNode;
  tone?: 'neutral' | 'danger';
  /** Set for loading/error live regions (`status` / `alert`). */
  role?: 'status' | 'alert';
  ariaLabel?: string;
  action?: ReactNode;
  className?: string;
}

/** Compact framed empty/error/no-results state built on `.ui-info-card`. */
export function SidebarEmptyState({
  icon: Icon,
  title,
  description,
  tone = 'neutral',
  role,
  ariaLabel,
  action,
  className,
}: SidebarEmptyStateProps) {
  return (
    <div
      role={role}
      aria-label={ariaLabel}
      className={cn('ui-info-card rounded-2xl p-3', className)}
    >
      <div className="flex items-start gap-2.5">
        <span
          aria-hidden
          className={cn(
            'flex size-7 shrink-0 items-center justify-center rounded-xl ring-1 ring-inset',
            tone === 'danger'
              ? 'bg-danger-soft text-danger ring-danger/25'
              : 'bg-accent-soft text-accent ring-accent/20',
          )}
        >
          <Icon className="size-3.5" strokeWidth={1.75} />
        </span>
        <div className="min-w-0 flex-1">
          <p
            className={cn(
              'text-[12.5px] font-semibold leading-4',
              tone === 'danger' ? 'text-danger' : 'text-foreground',
            )}
          >
            {title}
          </p>
          <p className="mt-1 break-words text-[11.5px] leading-relaxed text-foreground-subtle">
            {description}
          </p>
          {action ? <div className="mt-2.5 flex flex-wrap items-center gap-1.5">{action}</div> : null}
        </div>
      </div>
    </div>
  );
}

export interface SidebarFooterProps {
  settingsLabel: string;
  onOpenSettings: () => void;
  onSelectLayout?: () => void;
  /** Hides the settings/layout row when the compact rail already owns it. */
  showSettings?: boolean;
  children?: ReactNode;
  className?: string;
}

/** Footer shared by Chat/Code: plugin slot, settings row and layout selector. */
export function SidebarFooter({
  settingsLabel,
  onOpenSettings,
  onSelectLayout,
  showSettings = true,
  children,
  className,
}: SidebarFooterProps) {
  const hasChildren = children !== null && children !== undefined && children !== false;
  if (!showSettings && !hasChildren) return null;

  return (
    <div className={cn('ui-sidebar-footer mt-1 flex shrink-0 flex-col gap-1 pt-2', className)}>
      {hasChildren ? <div className="min-w-0">{children}</div> : null}
      {showSettings ? (
        <div className="flex items-center gap-1">
          <button type="button" onClick={onOpenSettings} className={SIDEBAR_FOOTER_ROW_CLASS}>
            <Settings
              aria-hidden
              className="ui-sidebar-nav-icon size-4 shrink-0"
              strokeWidth={1.75}
            />
            <span className="min-w-0 truncate">{settingsLabel}</span>
          </button>
          <LayoutModeSwitch onSelect={onSelectLayout} />
        </div>
      ) : null}
    </div>
  );
}
