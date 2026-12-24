import { useTranslation } from 'react-i18next';
import { MessageSquare } from 'lucide-react';

import type { AgentProgressUpdate } from '@/lib/agentTrace';
import { cn } from '@/lib/utils';

/**
 * User-facing milestone updates emitted by `progress_update` during an agent
 * turn. Plain text only: no Markdown/HTML and no tool-row chrome.
 */
export function AgentProgressFeed({
  updates,
  className,
}: {
  updates: AgentProgressUpdate[];
  className?: string;
}) {
  const { t } = useTranslation('chat');
  if (updates.length === 0) return null;
  return (
    <ul
      aria-label={t('trace.progressUpdates')}
      className={cn('mb-3 flex flex-col gap-1.5', className)}
    >
      {updates.map((update) => (
        <li
          key={update.id}
          className="flex min-w-0 items-start gap-2 text-[12.5px] leading-relaxed text-foreground-muted"
        >
          <MessageSquare
            aria-hidden
            className="mt-0.5 size-3.5 shrink-0 text-accent"
            strokeWidth={1.75}
          />
          <span className="min-w-0 whitespace-pre-wrap break-words">{update.text}</span>
        </li>
      ))}
    </ul>
  );
}
