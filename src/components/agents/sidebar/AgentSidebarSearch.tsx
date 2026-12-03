import { Search, X } from 'lucide-react';

import { Input } from '@/components/ui';
import { cn } from '@/lib/utils';

export interface AgentSidebarSearchProps {
  value: string;
  onChange: (value: string) => void;
  onClear: () => void;
  placeholder: string;
  /** Accessible name of the field. */
  label: string;
  /** Accessible name of the clear button. */
  clearLabel: string;
  /** Focuses the field on mount (used when the compact rail reveals the row). */
  autoFocus?: boolean;
  className?: string;
}

/**
 * Filled search field of the Agentes sidebar. It mirrors the Chat sidebar search
 * row (no outline, `surface-hover` fill) so both sidebars share one language.
 */
export function AgentSidebarSearch({
  value,
  onChange,
  onClear,
  placeholder,
  label,
  clearLabel,
  autoFocus = false,
  className,
}: AgentSidebarSearchProps) {
  return (
    <div className={cn('relative', className)}>
      <Search
        aria-hidden
        className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-foreground-subtle"
      />
      <Input
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        aria-label={label}
        autoFocus={autoFocus}
        className="h-8 rounded-lg pl-8 pr-8 text-[12px]"
      />
      {value ? (
        <button
          type="button"
          aria-label={clearLabel}
          onClick={onClear}
          className={cn(
            'absolute right-1 top-1/2 flex size-6 -translate-y-1/2 items-center justify-center rounded-md',
            'text-foreground-subtle transition-colors duration-150 hover:bg-surface-active hover:text-foreground',
            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 motion-reduce:transition-none',
          )}
        >
          <X aria-hidden className="size-3.5" />
        </button>
      ) : null}
    </div>
  );
}
