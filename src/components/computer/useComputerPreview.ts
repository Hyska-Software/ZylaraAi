import { useCallback, useEffect, useRef, useState } from 'react';

import { api } from '@/lib/api';
import type { ComputerPreview } from '@/lib/types';

/**
 * Desktop preview for one conversation: initial capture, optional continuous
 * local JPEG stream and manual refresh. Refreshes and stream frames only touch
 * the current conversation; the stream is always stopped on cleanup.
 */
export function useComputerPreview(conversationId: string | null, enabled: boolean) {
  const [preview, setPreview] = useState<ComputerPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const loadingRef = useRef(false);
  const generation = useRef(0);
  const conversationRef = useRef(conversationId);
  conversationRef.current = conversationId;

  const refresh = useCallback(async () => {
    if (!conversationId || !enabled || loadingRef.current) return null;
    const requestGeneration = generation.current;
    loadingRef.current = true;
    setLoading(true);
    try {
      const next = await api.computerPreview(conversationId);
      if (requestGeneration === generation.current && conversationRef.current === conversationId) {
        setPreview(next);
        setError(null);
      }
      return next;
    } catch (cause) {
      if (requestGeneration === generation.current && conversationRef.current === conversationId) {
        setPreview(null);
        setError(String(cause));
      }
      return null;
    } finally {
      loadingRef.current = false;
      if (requestGeneration === generation.current) setLoading(false);
    }
  }, [conversationId, enabled]);

  useEffect(() => {
    generation.current += 1;
    setPreview(null);
    setError(null);
    return () => {
      generation.current += 1;
    };
  }, [conversationId, enabled]);

  useEffect(() => {
    if (!enabled || !conversationId || preview || error || loadingRef.current) return;
    void refresh();
  }, [conversationId, enabled, preview, error, refresh]);

  useEffect(() => {
    if (!conversationId || !enabled || preview?.backend !== 'local') return;
    let disposed = false;
    const streamId = crypto.randomUUID();
    void api
      .computerStartLocalStream(conversationId, streamId, (frame) => {
        if (disposed) return;
        setPreview((current) =>
          current?.backend === 'local'
            ? {
                ...current,
                dataUrl: frame.dataUrl,
                width: frame.width,
                height: frame.height,
                capturedAt: frame.capturedAt,
              }
            : current,
        );
      })
      .then(() => {
        if (disposed) void api.computerStopLocalStream(streamId).catch(() => undefined);
      })
      .catch((cause) => {
        if (!disposed) setError(String(cause));
      });
    return () => {
      disposed = true;
      void api.computerStopLocalStream(streamId).catch(() => undefined);
    };
  }, [conversationId, enabled, preview?.backend]);

  return { preview, setPreview, error, setError, loading, refresh };
}
