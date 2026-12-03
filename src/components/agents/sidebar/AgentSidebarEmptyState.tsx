import type { ReactNode } from 'react';

import { Button } from '@/components/ui';
import { cn } from '@/lib/utils';

export interface AgentSidebarEmptyStateProps {
  icon: ReactNode;
  title: string;
  hint?: string;
  action?: { label: string; onSelect: () => void };
  className?: string;
}

/** Honest empty/error block shared by the Agentes sidebar sections. */
export function AgentSidebarEmptyState({
  icon,
  title,
  hint,
  action,
  className,
}: AgentSidebarEmptyStateProps) {
  return (
    <div className={cn('flex flex-col items-center gap-1.5 px-4 py-6 text-center', className)}>
      <span
        aria-hidden
        className="flex size-10 items-center justify-center rounded-xl bg-surface-hover text-foreground-subtle"
      >
        {icon}
      </span>
      <p className="text-[12px] font-medium text-foreground">{title}</p>
      {hint ? (
        <p className="max-w-56 text-[11px] leading-relaxed text-foreground-subtle">{hint}</p>
      ) : null}
      {action ? (
        <Button size="sm" variant="secondary" className="mt-1" onClick={action.onSelect}>
          {action.label}
        </Button>
      ) : null}
    </div>
  );
}
