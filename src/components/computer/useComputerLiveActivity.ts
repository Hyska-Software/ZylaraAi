import { useEffect, useState } from 'react';
import { listen } from '@tauri-apps/api/event';

import { api } from '@/lib/api';
import type { ComputerLiveActivity } from '@/lib/types';

export const COMPUTER_ACTIVITY_EVENT = 'zylara:computer-activity';

function latest(
  current: ComputerLiveActivity | null,
  next: ComputerLiveActivity | null,
): ComputerLiveActivity | null {
  if (!next) return current;
  if (!current || next.conversationId !== current.conversationId) return next;
  return next.updatedAt >= current.updatedAt ? next : current;
}

/**
 * Latest ephemeral action activity for one conversation. The backend snapshot
 * recovers the state after a reload; the event stream keeps it real-time.
 */
export function useComputerLiveActivity(conversationId: string | null, enabled = true) {
  const [activity, setActivity] = useState<ComputerLiveActivity | null>(null);

  useEffect(() => {
    setActivity(null);
    if (!conversationId || !enabled) return;
    let disposed = false;
    let unlisten: (() => void) | undefined;

    void api
      .computerLiveState(conversationId)
      .then((next) => {
        if (!disposed) setActivity((current) => latest(current, next));
      })
      .catch(() => undefined);

    void listen<ComputerLiveActivity>(COMPUTER_ACTIVITY_EVENT, ({ payload }) => {
      if (disposed || !payload || payload.conversationId !== conversationId) return;
      setActivity((current) => latest(current, payload));
    })
      .then((stop) => {
        if (disposed) stop();
        else unlisten = stop;
      })
      .catch(() => undefined);

    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [conversationId, enabled]);

  return activity;
}
