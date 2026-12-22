import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

export interface KbdProps {
  children: ReactNode;
  className?: string;
  /** Optional grouping wrapper (e.g. a shortcut description). */
  title?: string;
}

/** Renders a keyboard shortcut key. */
export function Kbd({ children, className, title }: KbdProps) {
  return (
    <kbd
      title={title}
      className={cn(
        'inline-flex h-5 min-w-5 select-none items-center justify-center rounded-md bg-surface-hover px-1.5 ring-1 ring-inset ring-border',
        'font-mono text-[11px] font-medium leading-none text-foreground-muted',
        className,
      )}
    >
      {children}
    </kbd>
  );
}
