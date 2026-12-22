/**
 * Estado compartilhado do ditado por voz local: catálogo/status de modelos,
 * progresso do download (um por vez) e remoção. O backend é dono dos arquivos,
 * da rede e da verificação SHA-256; aqui só orquestramos a UI (popover do
 * microfone e Configurações → Voz). O status é carregado sob demanda.
 */
import { create } from 'zustand';

import { api } from '../api';
import type { AudioDictationStatus, AudioModelInfo } from '../types';

export type AudioDownloadPhase = 'downloading' | 'verifying';

export interface AudioDownloadProgress {
  modelId: string;
  received: number;
  total: number;
  percent: number;
  phase: AudioDownloadPhase;
}

export interface AudioStoreState {
  status: AudioDictationStatus | null;
  loading: boolean;
  error: string | null;
  download: AudioDownloadProgress | null;
  refresh: () => Promise<void>;
  startDownload: (modelId: string) => Promise<boolean>;
  cancelDownload: () => Promise<void>;
  removeModel: (modelId: string) => Promise<boolean>;
  reset: () => void;
}

export function initialAudioState(): Pick<
  AudioStoreState,
  'status' | 'loading' | 'error' | 'download'
> {
  return { status: null, loading: false, error: null, download: null };
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}

/** `true` quando o modelo e o VAD necessário estão instalados. */
export function audioModelReady(
  status: AudioDictationStatus | null,
  modelId: string,
): boolean {
  if (!status?.vadInstalled) return false;
  return status.models.some((model) => model.id === modelId && model.installed);
}

export function audioModelById(
  status: AudioDictationStatus | null,
  modelId: string,
): AudioModelInfo | undefined {
  return status?.models.find((model) => model.id === modelId);
}

export const useAudioStore = create<AudioStoreState>((set, get) => ({
  ...initialAudioState(),

  refresh: async () => {
    set({ loading: true, error: null });
    try {
      const status = await api.getAudioDictationStatus();
      set({ status, loading: false });
    } catch (error) {
      set({ loading: false, error: errorMessage(error) });
    }
  },

  startDownload: async (modelId) => {
    if (get().download) return false;
    set({
      error: null,
      download: { modelId, received: 0, total: 0, percent: 0, phase: 'downloading' },
    });
    try {
      const result = await api.downloadAudioModel(modelId, (event) => {
        if (get().download?.modelId !== modelId) return;
        switch (event.kind) {
          case 'started':
            set({
              download: {
                modelId,
                received: 0,
                total: event.total,
                percent: 0,
                phase: 'downloading',
              },
            });
            break;
          case 'progress':
            set({
              download: {
                modelId,
                received: event.received,
                total: event.total,
                percent: event.percent,
                phase: 'downloading',
              },
            });
            break;
          case 'verifying':
            set((state) =>
              state.download && state.download.modelId === modelId
                ? { download: { ...state.download, phase: 'verifying' } }
                : {},
            );
            break;
          case 'cancelled':
            set({ download: null });
            break;
          case 'done':
            break;
        }
      });
      if (result.cancelled) {
        set({ download: null });
        return false;
      }
      set({ download: null });
      await get().refresh();
      return true;
    } catch (error) {
      set({ download: null, error: errorMessage(error) });
      return false;
    }
  },

  cancelDownload: async () => {
    if (!get().download) return;
    try {
      await api.cancelAudioModelDownload();
    } catch {
      // O download em andamento resolve como cancelado/erro e limpa o estado.
    }
  },

  removeModel: async (modelId) => {
    set({ error: null });
    try {
      const status = await api.deleteAudioModel(modelId);
      set({ status });
      return true;
    } catch (error) {
      set({ error: errorMessage(error) });
      return false;
    }
  },

  reset: () => set(initialAudioState()),
}));
