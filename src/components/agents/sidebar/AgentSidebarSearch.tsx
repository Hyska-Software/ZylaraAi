import { Search } from 'lucide-react';
import { Kbd } from '@/components/ui';
import { SIDEBAR_NAV_CLASS, SIDEBAR_NAV_ICON_CLASS } from '@/components/layout/sidebarStyles';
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
  const keys = shortcut.split('+').filter(Boolean);
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onOpen}
      className={cn(SIDEBAR_NAV_CLASS, className)}
    >
      <Search aria-hidden className={SIDEBAR_NAV_ICON_CLASS} strokeWidth={1.75} />
      <span className="min-w-0 flex-1 truncate">{label}</span>
      <span className="ml-auto flex shrink-0 items-center gap-0.5">
        {keys.map((key, index) => (
          <Kbd key={`${key}-${index}`}>{key}</Kbd>
        ))}
      </span>
    </button>
  );
}
