import { useCallback, useEffect, useRef, useState } from 'react';

import { api } from '@/lib/api';
import type { BrowserFrame, BrowserStatus } from '@/lib/types';

/**
 * Polls browser session status and subscribes to the CDP screencast while the
 * session is running. The fallback fetch recovers when an inactive page emits
 * no frames. Cleanup always stops the stream and ignores late responses.
 */
export function useBrowserLiveFrames(conversationId: string | null, enabled: boolean) {
  const [status, setStatus] = useState<BrowserStatus | null>(null);
  const [frame, setFrame] = useState<BrowserFrame | null>(null);
  const [error, setError] = useState<string | null>(null);
  const conversationRef = useRef(conversationId);
  conversationRef.current = conversationId;

  const refreshStatus = useCallback(async () => {
    if (!conversationId || !enabled) {
      setStatus(null);
      return null;
    }
    try {
      const next = await api.browserSessionStatus(conversationId);
      if (conversationRef.current === conversationId) {
        setStatus(next);
        setError(null);
      }
      return next;
    } catch (cause) {
      if (conversationRef.current === conversationId) {
        setStatus(null);
        setError(String(cause));
      }
      return null;
    }
  }, [conversationId, enabled]);

  useEffect(() => {
    setStatus(null);
    setFrame(null);
    setError(null);
    if (!conversationId || !enabled) return;
    void refreshStatus();
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void refreshStatus();
    }, 2000);
    return () => window.clearInterval(timer);
  }, [conversationId, enabled, refreshStatus]);

  const running = Boolean(status?.running);
  const activeTab = status?.activeTab ?? null;

  useEffect(() => {
    setFrame(null);
    if (!conversationId || !enabled || !running) return;
    let disposed = false;
    const streamId = crypto.randomUUID();
    const accept = (next: BrowserFrame) => {
      if (!disposed) {
        setFrame((current) => (!current || next.capturedAt >= current.capturedAt ? next : current));
        setError(null);
      }
    };
    void api
      .browserStartStream(conversationId, activeTab, streamId, accept)
      .then(() => {
        if (disposed) void api.browserStopStream(streamId).catch(() => undefined);
      })
      .catch((cause) => {
        if (!disposed) setError(String(cause));
      });
    const fallback = window.setInterval(() => {
      if (disposed || document.visibilityState !== 'visible') return;
      void api
        .browserFrame(conversationId, activeTab)
        .then(accept)
        .catch(() => undefined);
    }, 5000);
    return () => {
      disposed = true;
      window.clearInterval(fallback);
      void api.browserStopStream(streamId).catch(() => undefined);
    };
  }, [conversationId, enabled, running, activeTab]);

  return { status, frame, error, refreshStatus };
}
