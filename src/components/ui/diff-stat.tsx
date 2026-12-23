import { cn } from '@/lib/utils';

export interface DiffStatProps {
  /** Number of added lines (`+N`). */
  added: number;
  /** Number of removed lines (`−M`). */
  removed: number;
  /** Tooltip / accessible title forwarded to the root element. */
  title?: string;
  /** Accessible label; when set, the visual counters become decorative. */
  ariaLabel?: string;
  /** Formats each counter (defaults to the plain integer). */
  format?: (value: number) => string;
  className?: string;
}

/**
 * Canonical `+N −M` diff counter: the compact mono pill used for file changes
 * across the chat, Code workbench, agent cards and generative UI.
 */
export function DiffStat({
  added,
  removed,
  title,
  ariaLabel,
  format,
  className,
}: DiffStatProps) {
  const formatValue = format ?? ((value: number) => String(value));
  const hidden = ariaLabel ? true : undefined;
  return (
    <span
      title={title}
      aria-label={ariaLabel}
      className={cn(
        'shrink-0 whitespace-nowrap rounded-full bg-surface-hover/60 px-1.5 py-0.5 font-mono text-[10px] tabular-nums',
        className,
      )}
    >
      <span aria-hidden={hidden} className="text-success">
        +{formatValue(added)}
      </span>{' '}
      <span aria-hidden={hidden} className="text-danger">
        −{formatValue(removed)}
      </span>
    </span>
  );
}
