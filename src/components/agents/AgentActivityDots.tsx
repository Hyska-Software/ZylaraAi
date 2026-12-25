import { useTranslation } from 'react-i18next';

import { useReduceMotion } from '@/components/layout/hooks';
import { cn } from '@/lib/utils';

export interface AgentActivityDotsProps {
  label?: string;
  className?: string;
  /** `sm` for sidebar/header marks; `md` for the transcript pill. */
  size?: 'sm' | 'md';
  /** Visual-only dots inside a container that already owns the status role. */
  decorative?: boolean;
}

/** Three-dot working mark shared by the sidebar rows, thread header and transcript. */
export function AgentActivityDots({
  label,
  className,
  size = 'sm',
  decorative = false,
}: AgentActivityDotsProps) {
  const { t } = useTranslation('agents');
  const reduceMotion = useReduceMotion();
  return (
    <span
      {...(decorative
        ? { 'aria-hidden': true as const }
        : { role: 'status' as const, 'aria-label': label ?? t('activity.responding') })}
      data-motion={reduceMotion ? 'reduced' : 'animated'}
      className={cn('inline-flex shrink-0 items-center gap-0.5', className)}
    >
      <span aria-hidden data-size={size} className="agent-activity-dots">
        {[0, 1, 2].map((index) => (
          <span
            key={index}
            className="agent-activity-dot"
            style={reduceMotion ? undefined : { animationDelay: `${index * 120}ms` }}
          />
        ))}
      </span>
    </span>
  );
}
