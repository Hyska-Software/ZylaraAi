import { Search } from 'lucide-react';
import { Kbd } from '@/components/ui';
import { cn } from '@/lib/utils';

export interface AgentSidebarSearchProps {
  label: string;
  shortcut: string;
  onOpen: () => void;
  className?: string;
}

/** Opens the integrated chat and command search dialog from the Agents sidebar. */
export function AgentSidebarSearch({
  label,
  shortcut,
  onOpen,
  className,
}: AgentSidebarSearchProps) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onOpen}
      className={cn(
        'flex h-9 w-full items-center gap-2 rounded-xl bg-surface-hover px-2.5 text-left text-[12px] text-foreground-muted',
        'transition-colors duration-150 hover:bg-surface-active hover:text-foreground',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 motion-reduce:transition-none',
        className,
      )}
    >
      <Search aria-hidden className="size-3.5 shrink-0 text-foreground-subtle" />
      <span className="min-w-0 flex-1 truncate">{label}</span>
      <Kbd>{shortcut}</Kbd>
    </button>
  );
}
