import { useTranslation } from 'react-i18next';
import { X, Zap } from 'lucide-react';

import { IconButton } from '@/components/ui';
import { useChatStore, useMessageQueueStore, type MessageQueueItem } from '@/lib/store';
import { cn } from '@/lib/utils';

/** Stable fallback: a fresh `[]` on every selector call would loop React. */
const EMPTY_QUEUE: MessageQueueItem[] = [];

/**
 * FIFO above the composer for every layout. The queue is persisted in
 * localStorage and drained when the conversation's turn finishes. While a turn
 * is running, "Send now" interrupts it and sends the chosen message.
 */
export function MessageQueueBar({
  conversationId,
  className,
}: {
  conversationId: string;
  className?: string;
}) {
  const { t } = useTranslation('chat');
  const items = useMessageQueueStore(
    (state) => state.byConversation[conversationId] ?? EMPTY_QUEUE,
  );
  const remove = useMessageQueueStore((state) => state.remove);
  const sendQueuedNow = useChatStore((state) => state.sendQueuedNow);

  if (items.length === 0) return null;

  return (
    <div
      className={cn(
        'ui-chat-queue-tray relative mb-2 overflow-hidden rounded-2xl px-3 py-2.5',
        className,
      )}
      aria-label={t('queue.aria')}
    >
      <ul className="space-y-1">
        {items.slice(0, 3).map((item, index) => (
          <li
            key={item.id}
            className="ui-chat-source-card flex min-w-0 items-center gap-2 rounded-xl px-2 py-1.5"
          >
            <span className="flex size-5 shrink-0 items-center justify-center rounded-md bg-surface-hover text-[10px] font-semibold tabular-nums text-foreground-subtle">
              {index + 1}
            </span>
            <span className="min-w-0 flex-1 truncate text-[11.5px] text-foreground-muted">
              {item.content || t('queue.attachments', { count: item.attachments.length })}
            </span>
            <IconButton
              label={t('queue.sendNow')}
              size="sm"
              variant="ghost"
              className="size-7 rounded-full"
              onClick={() => {
                void sendQueuedNow(conversationId, item.id);
              }}
            >
              <Zap className="size-3.5" />
            </IconButton>
            <IconButton
              label={t('queue.remove')}
              size="sm"
              variant="ghost"
              className="size-7 rounded-full"
              onClick={() => {
                remove(conversationId, item.id);
              }}
            >
              <X className="size-3.5" />
            </IconButton>
          </li>
        ))}
        {items.length > 3 ? (
          <li className="pl-7 text-[10.5px] tabular-nums text-foreground-subtle">
            {t('queue.more', { count: items.length - 3 })}
          </li>
        ) : null}
      </ul>
    </div>
  );
}
