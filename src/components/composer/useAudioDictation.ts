/**
 * Transporte da sessão de ditado por voz via `Channel` do Tauri.
 *
 * Cuida apenas do ciclo de vida: iniciar (uma sessão), acompanhar
 * `status`/`transcript`/`done`/`error`, parar (finaliza a fala), cancelar
 * (descarta e libera o microfone) e `detach` (para de aplicar eventos e
 * cancela em segundo plano — usado quando o usuário edita ou envia durante o
 * ditado). Eventos de tentativas antigas são ignorados por token.
 *
 * O rascunho em si fica no `Composer` (via `dictationDraft.ts`).
 */
import { useCallback, useEffect, useRef, useState } from 'react';

import { api } from '@/lib/api';
import type { AudioDictationEvent } from '@/lib/types';
import { transcriptText } from './dictationDraft';

export type DictationPhase = 'idle' | 'starting' | 'listening' | 'stopping';

export interface StartDictationInput {
  modelId: string;
  language: string;
}

export interface DictationDone {
  text: string;
  cancelled: boolean;
}

/** Nível de áudio normalizado (0..1) emitido durante a escuta. */
export type AudioLevelListener = (level: number) => void;

export interface UseAudioDictationOptions {
  /** Texto visível acumulado (committed + interim), já unido sem duplicar espaços. */
  onTranscript: (text: string) => void;
  onDone: (done: DictationDone) => void;
  onError: (message: string, code: string) => void;
}

export interface AudioDictationController {
  phase: DictationPhase;
  /** `true` em qualquer fase que não seja `idle`. */
  active: boolean;
  /** Inicia uma sessão; devolve `false` se já havia sessão ou o start falhou. */
  start: (input: StartDictationInput) => Promise<boolean>;
  /** Pede a finalização da fala corrente (fase `stopping` até o `done`). */
  stop: () => void;
  /** Cancela e invalida a sessão (o chamador restaura o rascunho base). */
  cancel: () => void;
  /** Para de aplicar eventos e cancela em segundo plano (sem restaurar). */
  detach: () => void;
  /** Assina os níveis de áudio normalizados (0..1) durante a escuta. */
  subscribeLevel: (listener: AudioLevelListener) => () => void;
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}

function phaseFromStatus(phase: 'loading' | 'listening' | 'stopping'): DictationPhase {
  if (phase === 'loading') return 'starting';
  if (phase === 'stopping') return 'stopping';
  return 'listening';
}

export function useAudioDictation(options: UseAudioDictationOptions): AudioDictationController {
  const callbacksRef = useRef(options);
  callbacksRef.current = options;

  const [phase, setPhase] = useState<DictationPhase>('idle');
  const phaseRef = useRef<DictationPhase>('idle');
  const attemptRef = useRef(0);
  const sessionIdRef = useRef<string | null>(null);
  /** Tentativas canceladas antes de o `invoke` devolver o `sessionId`. */
  const cancelledBeforeSessionRef = useRef<Set<number>>(new Set());
  const levelListenersRef = useRef<Set<AudioLevelListener>>(new Set());

  const updatePhase = useCallback((next: DictationPhase) => {
    phaseRef.current = next;
    setPhase(next);
  }, []);

  const subscribeLevel = useCallback((listener: AudioLevelListener) => {
    const listeners = levelListenersRef.current;
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, []);

  const start = useCallback(
    async (input: StartDictationInput): Promise<boolean> => {
      if (phaseRef.current !== 'idle') return false;
      const token = ++attemptRef.current;
      sessionIdRef.current = null;
      updatePhase('starting');

      const handleEvent = (event: AudioDictationEvent) => {
        if (attemptRef.current !== token) return;
        switch (event.kind) {
          case 'status':
            updatePhase(phaseFromStatus(event.phase));
            break;
          case 'level': {
            const level = Number.isFinite(event.level)
              ? Math.min(1, Math.max(0, event.level / 1000))
              : 0;
            for (const listener of levelListenersRef.current) listener(level);
            break;
          }
          case 'transcript':
            callbacksRef.current.onTranscript(transcriptText(event.committed, event.interim));
            break;
          case 'done':
            attemptRef.current += 1;
            sessionIdRef.current = null;
            updatePhase('idle');
            callbacksRef.current.onDone({ text: event.text, cancelled: event.cancelled });
            break;
          case 'error':
            attemptRef.current += 1;
            sessionIdRef.current = null;
            updatePhase('idle');
            callbacksRef.current.onError(event.message, event.code);
            break;
        }
      };

      try {
        const session = await api.startAudioDictation(
          { modelId: input.modelId, language: input.language },
          handleEvent,
        );
        if (attemptRef.current !== token) {
          // Cancelado/destacado antes de o invoke retornar: libera a sessão
          // que o backend acabou de criar (se ele chegou a criá-la).
          if (cancelledBeforeSessionRef.current.delete(token) && session?.sessionId) {
            void api.cancelAudioDictation(session.sessionId).catch(() => {});
          }
          return false;
        }
        sessionIdRef.current = session.sessionId;
        return true;
      } catch (error) {
        if (attemptRef.current !== token) return false;
        attemptRef.current += 1;
        sessionIdRef.current = null;
        updatePhase('idle');
        callbacksRef.current.onError(errorMessage(error), 'AUDIO_START_FAILED');
        return false;
      }
    },
    [updatePhase],
  );

  const stop = useCallback(() => {
    const id = sessionIdRef.current;
    if (!id || phaseRef.current !== 'listening') return;
    const token = attemptRef.current;
    updatePhase('stopping');
    void api.stopAudioDictation(id).catch((error: unknown) => {
      if (attemptRef.current !== token) return;
      attemptRef.current += 1;
      sessionIdRef.current = null;
      updatePhase('idle');
      void api.cancelAudioDictation(id).catch(() => {});
      callbacksRef.current.onError(errorMessage(error), 'AUDIO_STOP_FAILED');
    });
  }, [updatePhase]);

  const abort = useCallback(() => {
    if (phaseRef.current === 'idle') return;
    const id = sessionIdRef.current;
    const token = attemptRef.current;
    if (id === null) {
      cancelledBeforeSessionRef.current.add(token);
    }
    attemptRef.current += 1;
    sessionIdRef.current = null;
    updatePhase('idle');
    if (id) void api.cancelAudioDictation(id).catch(() => {});
  }, [updatePhase]);

  const cancel = useCallback(() => abort(), [abort]);
  const detach = useCallback(() => abort(), [abort]);

  // Unmount (ou troca de layout que desmonta o Composer): nunca deixa o
  // microfone aberto. Não chama callbacks de estado após o unmount.
  useEffect(() => {
    return () => {
      if (phaseRef.current === 'idle') return;
      const id = sessionIdRef.current;
      attemptRef.current += 1;
      sessionIdRef.current = null;
      phaseRef.current = 'idle';
      if (id) void api.cancelAudioDictation(id).catch(() => {});
    };
  }, []);

  return { phase, active: phase !== 'idle', start, stop, cancel, detach, subscribeLevel };
}
