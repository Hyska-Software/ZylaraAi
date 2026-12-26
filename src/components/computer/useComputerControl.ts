import { useCallback, useEffect, useRef, useState } from 'react';

import { useComputerControlEvents } from '@/components/agents/useComputerControlEvents';
import { api } from '@/lib/api';
import type { ComputerControlStatus, ComputerControlTarget, ComputerMode } from '@/lib/types';

/**
 * Shared live control state for one conversation: initial fetch, event updates
 * and a low-frequency poll as a fallback. Every mutation returns only after
 * the backend confirms it, then refreshes the authoritative status.
 */
export function useComputerControl(conversationId: string | null, enabled = true) {
  const [status, setStatus] = useState<ComputerControlStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const revision = useRef(0);
  const activeConversation = useRef(conversationId);
  activeConversation.current = conversationId;

  const apply = useCallback((next: ComputerControlStatus) => {
    revision.current += 1;
    setStatus(next);
    setError(null);
  }, []);

  useComputerControlEvents(conversationId, (event) => {
    revision.current += 1;
    setStatus(event);
    setError(null);
  });

  const refresh = useCallback(async () => {
    if (!conversationId || !enabled) {
      setStatus(null);
      return null;
    }
    const request = ++revision.current;
    try {
      const next = await api.computerControlStatus(conversationId);
      if (request === revision.current && activeConversation.current === conversationId) {
        setStatus(next);
        setError(null);
      }
      return next;
    } catch (cause) {
      if (request === revision.current && activeConversation.current === conversationId) {
        setError(String(cause));
      }
      return null;
    }
  }, [conversationId, enabled]);

  useEffect(() => {
    revision.current += 1;
    setStatus(null);
    setError(null);
    if (!conversationId || !enabled) return;
    void refresh();
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void refresh();
    }, 1000);
    return () => window.clearInterval(timer);
  }, [conversationId, enabled, refresh]);

  const run = useCallback(
    async <T,>(action: () => Promise<T>): Promise<T> => {
      setBusy(true);
      try {
        const result = await action();
        await refresh();
        return result;
      } catch (cause) {
        setError(String(cause));
        throw cause;
      } finally {
        setBusy(false);
      }
    },
    [refresh],
  );

  const setPaused = useCallback(
    async (paused: boolean) => {
      if (!conversationId) throw new Error('COMPUTER_CONVERSATION_NOT_FOUND');
      await run(() => api.setComputerPaused(conversationId, paused));
    },
    [conversationId, run],
  );

  const setMode = useCallback(
    async (mode: ComputerMode) => {
      if (!conversationId) throw new Error('COMPUTER_CONVERSATION_NOT_FOUND');
      return run(() => api.setComputerMode(conversationId, mode));
    },
    [conversationId, run],
  );

  const takeControl = useCallback(async (): Promise<ComputerControlTarget> => {
    if (!conversationId) throw new Error('COMPUTER_CONVERSATION_NOT_FOUND');
    return run(() => api.computerTakeControl(conversationId));
  }, [conversationId, run]);

  const releaseControl = useCallback(
    async (target: 'desktop' | 'browser', generation?: string | null) => {
      if (!conversationId) throw new Error('COMPUTER_CONVERSATION_NOT_FOUND');
      await run(() => api.releaseComputerControl(conversationId, target, generation ?? null));
    },
    [conversationId, run],
  );

  return {
    status,
    error,
    busy,
    refresh,
    apply,
    setPaused,
    setMode,
    takeControl,
    releaseControl,
  };
}
