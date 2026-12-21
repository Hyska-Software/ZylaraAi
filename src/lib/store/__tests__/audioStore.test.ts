import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AudioDictationStatus, AudioModelDownloadEvent } from '@/lib/types';

const mocks = vi.hoisted(() => ({
  getAudioDictationStatus: vi.fn(),
  downloadAudioModel: vi.fn(),
  cancelAudioModelDownload: vi.fn(),
  deleteAudioModel: vi.fn(),
}));

vi.mock('@/lib/api', () => ({ api: mocks }));

// Imported after the mock.
import {
  audioModelById,
  audioModelReady,
  initialAudioState,
  useAudioStore,
} from '../audioStore';

function status(overrides: Partial<AudioDictationStatus> = {}): AudioDictationStatus {
  return {
    models: [
      { id: 'base-q5_1', fileName: 'ggml-base-q5_1.bin', sizeBytes: 59_707_625, installed: false },
      { id: 'small-q5_1', fileName: 'ggml-small-q5_1.bin', sizeBytes: 190_085_487, installed: false },
    ],
    vadInstalled: false,
    languages: [
      { code: 'en', label: 'English' },
      { code: 'zh', label: '中文（普通话）' },
      { code: 'pt', label: 'Português' },
    ],
    inputDevice: 'Microfone interno',
    inputAvailable: true,
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  useAudioStore.setState(initialAudioState());
  mocks.getAudioDictationStatus.mockResolvedValue(status());
});

describe('useAudioStore', () => {
  it('loads the status on demand and exposes load errors', async () => {
    await useAudioStore.getState().refresh();
    expect(useAudioStore.getState().status?.models).toHaveLength(2);
    expect(useAudioStore.getState().loading).toBe(false);
    expect(useAudioStore.getState().error).toBeNull();

    mocks.getAudioDictationStatus.mockRejectedValueOnce(new Error('backend offline'));
    await useAudioStore.getState().refresh();
    expect(useAudioStore.getState().error).toBe('backend offline');
    expect(useAudioStore.getState().loading).toBe(false);
  });

  it('tracks combined download progress and refreshes the installed status', async () => {
    let progressDuring: ReturnType<typeof useAudioStore.getState>['download'] = null;
    mocks.downloadAudioModel.mockImplementation(
      async (_modelId: string, onEvent: (event: AudioModelDownloadEvent) => void) => {
        onEvent({ kind: 'started', total: 200 });
        onEvent({ kind: 'progress', received: 50, total: 200, percent: 25 });
        progressDuring = useAudioStore.getState().download;
        onEvent({ kind: 'progress', received: 200, total: 200, percent: 100 });
        onEvent({ kind: 'verifying' });
        expect(useAudioStore.getState().download?.phase).toBe('verifying');
        onEvent({
          kind: 'done',
          model: {
            id: 'base-q5_1',
            fileName: 'ggml-base-q5_1.bin',
            sizeBytes: 59_707_625,
            installed: true,
          },
          vadInstalled: true,
        });
        return { cancelled: false };
      },
    );
    mocks.getAudioDictationStatus.mockResolvedValue(
      status({
        vadInstalled: true,
        models: [
          { id: 'base-q5_1', fileName: 'ggml-base-q5_1.bin', sizeBytes: 59_707_625, installed: true },
          { id: 'small-q5_1', fileName: 'ggml-small-q5_1.bin', sizeBytes: 190_085_487, installed: false },
        ],
      }),
    );

    const ok = await useAudioStore.getState().startDownload('base-q5_1');
    expect(ok).toBe(true);
    expect(progressDuring).toEqual({
      modelId: 'base-q5_1',
      received: 50,
      total: 200,
      percent: 25,
      phase: 'downloading',
    });
    expect(mocks.downloadAudioModel).toHaveBeenCalledWith('base-q5_1', expect.any(Function));
    expect(mocks.getAudioDictationStatus).toHaveBeenCalledTimes(1);
    expect(useAudioStore.getState().download).toBeNull();
    expect(audioModelReady(useAudioStore.getState().status, 'base-q5_1')).toBe(true);
  });

  it('clears the download when cancelled by the backend', async () => {
    mocks.downloadAudioModel.mockImplementation(
      async (_modelId: string, onEvent: (event: AudioModelDownloadEvent) => void) => {
        onEvent({ kind: 'started', total: 200 });
        onEvent({ kind: 'cancelled' });
        return { cancelled: true };
      },
    );

    const ok = await useAudioStore.getState().startDownload('base-q5_1');
    expect(ok).toBe(false);
    expect(useAudioStore.getState().download).toBeNull();
    expect(useAudioStore.getState().error).toBeNull();
    expect(mocks.getAudioDictationStatus).not.toHaveBeenCalled();
  });

  it('reports download failures and clears the progress', async () => {
    mocks.downloadAudioModel.mockRejectedValue(new Error('checksum divergente'));
    const ok = await useAudioStore.getState().startDownload('small-q5_1');
    expect(ok).toBe(false);
    expect(useAudioStore.getState().download).toBeNull();
    expect(useAudioStore.getState().error).toBe('checksum divergente');
  });

  it('allows only one download at a time', async () => {
    useAudioStore.setState({
      download: { modelId: 'base-q5_1', received: 1, total: 2, percent: 50, phase: 'downloading' },
    });
    const ok = await useAudioStore.getState().startDownload('small-q5_1');
    expect(ok).toBe(false);
    expect(mocks.downloadAudioModel).not.toHaveBeenCalled();
  });

  it('requests cancellation only when a download is active', async () => {
    mocks.cancelAudioModelDownload.mockResolvedValue(undefined);
    await useAudioStore.getState().cancelDownload();
    expect(mocks.cancelAudioModelDownload).not.toHaveBeenCalled();

    useAudioStore.setState({
      download: { modelId: 'base-q5_1', received: 1, total: 2, percent: 50, phase: 'downloading' },
    });
    await useAudioStore.getState().cancelDownload();
    expect(mocks.cancelAudioModelDownload).toHaveBeenCalledTimes(1);
  });

  it('removes a model and stores the returned status', async () => {
    const next = status({
      vadInstalled: true,
      models: [
        { id: 'base-q5_1', fileName: 'ggml-base-q5_1.bin', sizeBytes: 59_707_625, installed: false },
        { id: 'small-q5_1', fileName: 'ggml-small-q5_1.bin', sizeBytes: 190_085_487, installed: true },
      ],
    });
    mocks.deleteAudioModel.mockResolvedValue(next);
    const ok = await useAudioStore.getState().removeModel('base-q5_1');
    expect(ok).toBe(true);
    expect(mocks.deleteAudioModel).toHaveBeenCalledWith('base-q5_1');
    expect(useAudioStore.getState().status).toEqual(next);
    expect(useAudioStore.getState().error).toBeNull();

    mocks.deleteAudioModel.mockRejectedValueOnce(new Error('em uso'));
    const failed = await useAudioStore.getState().removeModel('small-q5_1');
    expect(failed).toBe(false);
    expect(useAudioStore.getState().error).toBe('em uso');
  });

  it('requires both the model and the VAD to be installed', () => {
    const baseInstalled = status({
      vadInstalled: false,
      models: [
        { id: 'base-q5_1', fileName: 'ggml-base-q5_1.bin', sizeBytes: 59_707_625, installed: true },
      ],
    });
    expect(audioModelReady(baseInstalled, 'base-q5_1')).toBe(false);
    expect(audioModelReady(status({ vadInstalled: true }), 'base-q5_1')).toBe(false);
    expect(audioModelReady(status({ vadInstalled: true, models: baseInstalled.models }), 'base-q5_1')).toBe(true);
    expect(audioModelReady(null, 'base-q5_1')).toBe(false);
    expect(audioModelById(baseInstalled, 'base-q5_1')?.installed).toBe(true);
    expect(audioModelById(baseInstalled, 'small-q5_1')).toBeUndefined();
  });
});
