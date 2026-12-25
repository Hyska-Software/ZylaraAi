import { useMemo } from 'react';

import { GenUIBlock } from '@/components/genui';
import { Markdown } from '@/components/chat/Markdown';
import { MessageArtifacts } from '@/components/chat/MessageArtifacts';
import { splitAgentContentSegments } from '@/lib/agentConversation';
import type { AgentProgressUpdate } from '@/lib/agentTrace';
import type { Artifact } from '@/lib/types';
import { cn } from '@/lib/utils';

/** Height/radius recipe shared by every text bubble inside the Agents format. */
const BUBBLE_CLASS =
  'ui-agent-message-bubble w-fit min-w-0 whitespace-normal break-words rounded-3xl rounded-tl-lg px-4 py-2.5 text-[15px] leading-relaxed text-foreground';

export interface AgentBubbleContentProps {
  content: string;
  /** `progress_update` entries emitted while the turn ran. */
  progressUpdates?: AgentProgressUpdate[];
  /** Intermediate trace narration blocks, when the turn produced any. */
  narration?: string[];
  artifacts?: Artifact[];
  /** Put the streaming caret on the last final-text bubble. */
  streaming?: boolean;
  /** Width cap shared by text bubbles, UI cards and attachments. */
  maxWidthClassName?: string;
  className?: string;
}

/**
 * Agent-format message body: every visible text block is a bounded bubble;
 * `ui` fences become standalone GenUI cards (never nested in another bubble)
 * and real artifacts render as inline attachment cards below them.
 */
export function AgentBubbleContent({
  content,
  progressUpdates = [],
  narration = [],
  artifacts = [],
  streaming = false,
  maxWidthClassName = 'max-w-[80%]',
  className,
}: AgentBubbleContentProps) {
  const segments = useMemo(() => splitAgentContentSegments(content), [content]);
  const lastMarkdownIndex = useMemo(() => {
    for (let index = segments.length - 1; index >= 0; index -= 1) {
      if (segments[index]?.kind === 'markdown') return index;
    }
    return -1;
  }, [segments]);

  const hasContent =
    narration.length > 0 ||
    progressUpdates.length > 0 ||
    segments.length > 0 ||
    artifacts.length > 0;
  if (!hasContent) return null;

  return (
    <div
      className={cn('flex min-w-0 flex-col items-start gap-1.5', className)}
      data-agent-bubble-format="true"
    >
      {narration.map((text, index) => (
        <div
          key={`narration-${index}`}
          data-agent-bubble-kind="narration"
          className={cn(BUBBLE_CLASS, maxWidthClassName)}
        >
          <Markdown content={text} />
        </div>
      ))}

      {progressUpdates.map((update) => (
        <div
          key={update.id}
          data-agent-bubble-kind="progress"
          className={cn(BUBBLE_CLASS, maxWidthClassName)}
        >
          <Markdown content={update.text} />
        </div>
      ))}

      {segments.map((segment, index) =>
        segment.kind === 'markdown' ? (
          <div
            key={`segment-${index}`}
            data-agent-bubble-kind="answer"
            className={cn(BUBBLE_CLASS, maxWidthClassName)}
          >
            <Markdown
              content={segment.content}
              streaming={streaming && index === lastMarkdownIndex}
            />
          </div>
        ) : (
          <div
            key={`segment-${index}`}
            data-agent-ui-card="true"
            className={cn('min-w-0', maxWidthClassName, 'w-full')}
          >
            <GenUIBlock source={segment.content} />
          </div>
        ),
      )}

      {artifacts.length > 0 ? (
        <MessageArtifacts
          artifacts={artifacts}
          variant="attachment"
          className={cn('w-full', maxWidthClassName)}
        />
      ) : null}
    </div>
  );
}
