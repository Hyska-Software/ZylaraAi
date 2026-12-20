import { useTranslation } from 'react-i18next';

import { ContextMeter } from '@/components/agent';
import { useCodeStore } from '@/lib/store';

/**
 * Chat-only context indicator: a dynamic circular ring with the used percentage
 * that opens the full context breakdown on click. The Code and Agents layouts
 * keep their own hosts; this container only bridges the chat session's context
 * stats into the shared meter.
 */
export function ChatContextMeterChip({ conversationId }: { conversationId: string }) {
  const { t } = useTranslation('agents');
  const session = useCodeStore((state) => state.byConversation[conversationId]);
  const stats = session?.context ?? null;
  const compacting = session?.compacting ?? false;
  const compactionMethod = session?.lastCompactionMethod;
  const compactionWarning = session?.compactionWarning ?? null;
  if (!stats) return null;
  return (
    <ContextMeter
      stats={stats}
      compacting={compacting}
      compactionMethod={compactionMethod}
      compactionWarning={
        compactionWarning
          ? t('context.compactionFailed', { message: compactionWarning })
          : null
      }
      className="rounded-lg hover:bg-accent-soft hover:text-foreground active:bg-accent-soft"
    />
  );
}
