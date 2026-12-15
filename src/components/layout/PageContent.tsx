import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

export interface PageContentProps {
  className?: string;
  children: ReactNode;
}

/** Full-width content wrapper for center pages. */
export function PageContent({ className, children }: PageContentProps) {
  return (
    <div data-page-content="" className={cn('w-full min-w-0', className)}>
      {children}
    </div>
  );
}
