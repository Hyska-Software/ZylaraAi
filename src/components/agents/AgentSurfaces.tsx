import type { HTMLAttributes, ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { Sparkles } from 'lucide-react';

import { TabsTrigger } from '@/components/ui';
import { cn } from '@/lib/utils';

export type AgentTone = 'accent' | 'neutral' | 'success' | 'warning' | 'danger';

const ICON_TONE: Record<AgentTone, string> = {
  accent: 'bg-accent-soft text-accent',
  neutral: 'bg-surface-hover text-foreground-muted',
  success: 'bg-success-soft text-success',
  warning: 'bg-warning-soft text-warning',
  danger: 'bg-danger-soft text-danger',
};

/** Ambient, non-interactive background shared by agent profile surfaces. */
export function AgentAmbientBackdrop({ className }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={cn('pointer-events-none absolute inset-0 overflow-hidden', className)}
    >
      <div className="agent-ambient absolute inset-0" />
      <div className="agent-grid absolute inset-0" />
      <div className="agent-blob agent-blob-a" />
      <div className="agent-blob agent-blob-b" />
    </div>
  );
}

/** Small tinted glyph tile used as section / card marker. */
export function AgentIconTile({
  icon: Icon,
  tone = 'accent',
  size = 'md',
  className,
}: {
  icon: LucideIcon;
  tone?: AgentTone;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'flex shrink-0 items-center justify-center shadow-sm',
        size === 'sm' && 'size-6 rounded-md',
        size === 'md' && 'size-8 rounded-lg',
        size === 'lg' && 'size-10 rounded-xl',
        ICON_TONE[tone],
        className,
      )}
    >
      <Icon
        strokeWidth={1.75}
        className={cn(
          size === 'sm' && 'size-3.5',
          size === 'md' && 'size-4',
          size === 'lg' && 'size-5',
        )}
      />
    </span>
  );
}

/**
 * Framed surface with a top accent hairline. The frame itself comes from the
 * `.agent-frame` shadow utility (tokenized), keeping the no-closed-border guard.
 */
export function AgentSurface({
  children,
  className,
  accent = false,
  delay = 0,
  style,
  ...props
}: HTMLAttributes<HTMLDivElement> & {
  accent?: boolean;
  delay?: number;
}) {
  return (
    <div
      {...props}
      style={{ animationDelay: delay ? `${delay}ms` : undefined, ...style }}
      className={cn(
        'agent-frame agent-reveal relative overflow-hidden rounded-2xl bg-surface-raised/80 backdrop-blur-sm',
        accent && 'agent-frame-strong',
        className,
      )}
    >
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-6 top-0 h-px bg-linear-to-r from-transparent via-accent/45 to-transparent"
      />
      {children}
    </div>
  );
}

/** Titled section built on AgentSurface, with an icon tile and 1px divider. */
export function AgentSection({
  title,
  description,
  icon = Sparkles,
  tone = 'accent',
  action,
  children,
  className,
  contentClassName,
  delay = 0,
  titleId,
  accent = false,
}: {
  title: ReactNode;
  description?: ReactNode;
  icon?: LucideIcon;
  tone?: AgentTone;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  contentClassName?: string;
  delay?: number;
  titleId?: string;
  accent?: boolean;
}) {
  return (
    <AgentSurface accent={accent} delay={delay} className={className}>
      <header className="flex flex-wrap items-start gap-3 px-4 pb-3.5 pt-4 sm:px-5">
        <AgentIconTile icon={icon} tone={tone} />
        <div className="min-w-0 flex-1">
          <h2 id={titleId} className="text-sm font-semibold tracking-tight text-foreground">
            {title}
          </h2>
          {description ? (
            <p className="mt-0.5 text-[12px] leading-relaxed text-foreground-muted">
              {description}
            </p>
          ) : null}
        </div>
        {action ? <div className="shrink-0">{action}</div> : null}
      </header>
      <div className={cn('border-t border-border/60 px-4 pb-4 pt-4 sm:px-5', contentClassName)}>
        {children}
      </div>
    </AgentSurface>
  );
}

/**
 * Animated tab trigger for agent editors: the icon stays decorative so the
 * accessible name is still the exact label from the locale catalog.
 */
export function AgentTab({
  value,
  icon: Icon,
  children,
  className,
}: {
  value: string;
  icon?: LucideIcon;
  children: ReactNode;
  className?: string;
}) {
  return (
    <TabsTrigger
      value={value}
      variant="pill"
      className={cn(
        'group relative h-9 shrink-0 gap-1.5 overflow-hidden rounded-lg bg-transparent px-3 text-[12.5px] font-medium [&_svg]:size-3.5',
        'hover:bg-surface-hover/60',
        'data-[state=active]:bg-transparent data-[state=active]:text-foreground data-[state=active]:shadow-none',
        className,
      )}
    >
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 -z-0 scale-95 rounded-lg bg-linear-to-b from-accent/12 via-accent/5 to-transparent opacity-0 transition-[opacity,transform] duration-200 ease-out-soft group-data-[state=active]:scale-100 group-data-[state=active]:opacity-100"
      />
      {Icon ? (
        <Icon
          aria-hidden="true"
          strokeWidth={1.75}
          className="relative transition-transform duration-200 ease-out-soft group-data-[state=active]:-translate-y-px group-data-[state=active]:text-accent"
        />
      ) : null}
      <span className="relative">{children}</span>
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-2 bottom-0.5 h-0.5 origin-center scale-x-0 rounded-full bg-accent transition-transform duration-200 ease-out-soft group-data-[state=active]:scale-x-100"
      />
    </TabsTrigger>
  );
}

export function AgentEmptyState({
  icon: Icon,
  children,
  className,
}: {
  icon?: LucideIcon;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'agent-frame flex flex-col items-center justify-center gap-2 rounded-xl bg-surface/60 px-4 py-6 text-center text-[12px] leading-relaxed text-foreground-subtle',
        className,
      )}
    >
      {Icon ? (
        <span
          aria-hidden="true"
          className="flex size-9 items-center justify-center rounded-full bg-surface-hover text-foreground-muted"
        >
          <Icon strokeWidth={1.75} className="size-4" />
        </span>
      ) : null}
      <div>{children}</div>
    </div>
  );
}

export function AgentSkeleton({ rows = 3, className }: { rows?: number; className?: string }) {
  return (
    <div aria-hidden="true" className={cn('space-y-2', className)}>
      {Array.from({ length: rows }, (_, index) => (
        <div
          key={index}
          className="agent-skeleton h-9 rounded-lg"
          style={{ width: `${Math.max(52, 100 - index * 14)}%` }}
        />
      ))}
    </div>
  );
}

export function AgentStatTile({
  icon: Icon,
  label,
  value,
  detail,
  tone = 'accent',
  delay = 0,
}: {
  icon: LucideIcon;
  label: string;
  value: string;
  detail: string;
  tone?: AgentTone;
  delay?: number;
}) {
  return (
    <article
      style={{ animationDelay: delay ? `${delay}ms` : undefined }}
      className="agent-frame agent-reveal agent-lift group relative overflow-hidden rounded-2xl bg-surface-raised/80 p-3.5 backdrop-blur-sm"
    >
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-4 top-0 h-px bg-linear-to-r from-transparent via-accent/40 to-transparent opacity-70"
      />
      <div className="flex items-start justify-between gap-2">
        <p className="text-[11px] font-medium uppercase tracking-wider text-foreground-subtle">
          {label}
        </p>
        <AgentIconTile icon={Icon} tone={tone} size="sm" />
      </div>
      <p className="mt-2 truncate text-xl font-semibold tracking-tight text-foreground tabular-nums">
        {value}
      </p>
      <p className="mt-1 truncate text-[11px] text-foreground-muted">{detail}</p>
    </article>
  );
}
