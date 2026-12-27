import { Fragment, useMemo } from 'react';

import type { StreamingState } from '@/lib/store';
import type { ChatMessage, CompactionMark } from '@/lib/types';
import { ComponentSlot, Slot } from '@/components/plugins/ui/Slot';
import type { PluginComponent } from '@/lib/plugins/ui/types';
import { MessageItem } from './MessageItem';
import { ModelSwitchDivider, modelSwitchAt } from './ModelSwitchDivider';
import { CompactionDivider, placeCompactionMarks } from './CompactionDivider';

export interface MessageListProps {
  messages: ChatMessage[];
  streaming: StreamingState | null;
  /** Hide message-level actions (edit/regenerate/feedback) for audit views. */
  readOnly?: boolean;
  /** Marcas de compactação persistidas da conversa ativa. */
  compactions?: readonly CompactionMark[];
  /** Compactação em andamento (linha ativa antes da resposta ou no fim). */
  compacting?: boolean;
  /** Falha da última tentativa de compactação (linha de aviso). */
  compactionWarning?: string | null;
}

function MessageListHost({
  messages,
  streaming,
  readOnly = false,
  compactions,
  compacting = false,
  compactionWarning = null,
}: MessageListProps) {
  const placements = useMemo(
    () => placeCompactionMarks(messages, compactions),
    [messages, compactions],
  );
  const streamingIndex = streaming
    ? messages.findIndex((message) => message.id === streaming.assistantId)
    : -1;
  const liveState = compacting ? 'active' : compactionWarning ? 'failed' : null;
  // A linha ao vivo ocupa o mesmo ponto que a marca concluída: logo antes da
  // resposta em streaming (após a mensagem do usuário) ou no fim do transcript.
  const liveIndex = liveState ? (streamingIndex >= 0 ? streamingIndex : messages.length) : -1;

  return (
    <div
      role="log"
      aria-live={streaming ? 'polite' : 'off'}
      aria-relevant="additions text"
      aria-busy={streaming !== null}
      className="flex flex-col"
    >
      {messages.map((message, index) => {
        const switchedRoute = modelSwitchAt(messages, index);
        const completed = placements.get(message.id);
        return (
          <Fragment key={message.id}>
            {switchedRoute ? <ModelSwitchDivider route={switchedRoute} /> : null}
            {liveIndex === index && liveState ? (
              <CompactionDivider
                state={liveState}
                message={compactionWarning}
                turnActive={streaming !== null}
              />
            ) : null}
            <MessageItem
              message={message}
              isStreaming={streaming?.assistantId === message.id}
              isGroupStart={index === 0 || messages[index - 1]?.role !== message.role}
              readOnly={readOnly}
              streamPhase={
                streaming?.assistantId === message.id ? streaming.phase : null
              }
              streamStartedAt={
                streaming?.assistantId === message.id ? streaming.startedAt : null
              }
            />
            {completed?.map((mark) => (
              <CompactionDivider key={`compaction-${mark.id}`} state="done" mark={mark} />
            ))}
          </Fragment>
        );
      })}
      {liveIndex === messages.length && liveState ? (
        <CompactionDivider
          state={liveState}
          message={compactionWarning}
          turnActive={streaming !== null}
        />
      ) : null}
    </div>
  );
}

/**
 * Ordered list of chat messages. The container is a polite live region while a
 * turn streams so screen readers announce the new content (DESIGN §12).
 *
 * Sessions may switch model/provider between turns (Code layout); when a
 * response inaugurates a new route, a discreet divider is rendered as a sibling
 * right before it. `MessageItem` keeps owning its own grouping/spacing.
 */
export function MessageList(props: MessageListProps) {
  const owner = {
    conversationId: props.messages[0]?.conversationId ?? null,
    messages: props.messages,
    streaming: props.streaming,
  };
  return (
    <Slot name="chat.message.list.frame" owner={owner}>
      <ComponentSlot
        name="chat.message.list"
        fallback={MessageListHost as unknown as PluginComponent}
        props={props as unknown as Record<string, unknown>}
      />
    </Slot>
  );
}
