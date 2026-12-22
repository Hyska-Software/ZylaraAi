// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { AudioDictationStatus, AudioModelDownloadEvent } from '@/lib/types';

const mocks = vi.hoisted(() => ({
  getAudioDictationStatus: vi.fn(),
  downloadAudioModel: vi.fn(),
  cancelAudioModelDownload: vi.fn(),
  deleteAudioModel: vi.fn(),
}));

vi.mock('@/lib/api', () => ({ api: mocks }));
vi.mock('sonner', () => ({
  toast: {
    error: vi.fn(),
    info: vi.fn(),
    success: vi.fn(),
  },
}));

import { toast } from 'sonner';
import { useAppStore, useAudioStore } from '@/lib/store';
import { initialAudioState } from '@/lib/store/audioStore';
import { VoiceTab } from './VoiceTab';

const LANGUAGES: AudioDictationStatus['languages'] = [
  { code: 'en', label: 'English' },
  { code: 'zh', label: '中文（普通话）' },
  { code: 'hi', label: 'हिन्दी' },
  { code: 'es', label: 'Español' },
  { code: 'fr', label: 'Français' },
  { code: 'ar', label: 'العربية' },
  { code: 'bn', label: 'বাংলা' },
  { code: 'pt', label: 'Português' },
  { code: 'ru', label: 'Русский' },
  { code: 'ur', label: 'اردو' },
  { code: 'id', label: 'Bahasa Indonesia' },
  { code: 'de', label: 'Deutsch' },
  { code: 'ja', label: '日本語' },
  { code: 'mr', label: 'मराठी' },
  { code: 'te', label: 'తెలుగు' },
  { code: 'tr', label: 'Türkçe' },
  { code: 'ta', label: 'தமிழ்' },
  { code: 'yue', label: '粵語' },
  { code: 'vi', label: 'Tiếng Việt' },
  { code: 'ko', label: '한국어' },
];

function status(overrides: Partial<AudioDictationStatus> = {}): AudioDictationStatus {
  return {
    models: [
      { id: 'base-q5_1', fileName: 'ggml-base-q5_1.bin', sizeBytes: 59_707_625, installed: false },
      { id: 'small-q5_1', fileName: 'ggml-small-q5_1.bin', sizeBytes: 190_085_487, installed: false },
    ],
    vadInstalled: false,
    languages: LANGUAGES,
    inputDevice: 'Microfone interno',
    inputAvailable: true,
    ...overrides,
  };
}

const installedStatus = (): AudioDictationStatus =>
  status({
    vadInstalled: true,
    models: [
      { id: 'base-q5_1', fileName: 'ggml-base-q5_1.bin', sizeBytes: 59_707_625, installed: true },
      { id: 'small-q5_1', fileName: 'ggml-small-q5_1.bin', sizeBytes: 190_085_487, installed: false },
    ],
  });

let saveSettings: ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.clearAllMocks();
  useAudioStore.setState(initialAudioState());
  saveSettings = vi.fn().mockResolvedValue(undefined);
  useAppStore.setState((state) => ({
    settings: {
      ...state.settings,
      audioDictationLanguage: 'auto',
      audioDictationModel: 'base-q5_1',
    },
    saveSettings: saveSettings as unknown as typeof state.saveSettings,
  }));
  mocks.getAudioDictationStatus.mockResolvedValue(status());
  mocks.cancelAudioModelDownload.mockResolvedValue(undefined);
  mocks.deleteAudioModel.mockResolvedValue(status());
});

afterEach(() => {
  cleanup();
});

describe('VoiceTab — Configurações → Voz', () => {
  it('carrega o status e mostra Automático + os 20 idiomas mais falados', async () => {
    render(<VoiceTab />);
    expect(await screen.findByRole('option', { name: '中文（普通话）' })).toBeTruthy();
    expect(mocks.getAudioDictationStatus).toHaveBeenCalledTimes(1);

    const select = screen.getByRole('combobox', {
      name: 'Idioma do ditado por voz',
    }) as HTMLSelectElement;
    expect(select.value).toBe('auto');
    // 1 opção "Automático" + 20 idiomas do catálogo do backend.
    expect(select.options).toHaveLength(21);
    const values = Array.from(select.options).map((option) => option.value);
    expect(values[0]).toBe('auto');
    for (const language of LANGUAGES) {
      expect(values).toContain(language.code);
    }
    expect(screen.getByRole('option', { name: 'Português' })).toBeTruthy();
    expect(screen.getByRole('option', { name: 'العربية' })).toBeTruthy();
    expect(screen.getByRole('option', { name: '日本語' })).toBeTruthy();
    expect(screen.getByRole('option', { name: '한국어' })).toBeTruthy();
  });

  it('salva o idioma escolhido e o modelo padrão nas configurações', async () => {
    render(<VoiceTab />);
    await screen.findByRole('option', { name: '日本語' });

    fireEvent.change(screen.getByRole('combobox', { name: 'Idioma do ditado por voz' }), {
      target: { value: 'ja' },
    });
    await waitFor(() =>
      expect(saveSettings).toHaveBeenCalledWith({ audioDictationLanguage: 'ja' }),
    );

    fireEvent.click(
      screen.getByRole('radio', {
        name: 'Usar Small (mais preciso) como modelo padrão do ditado',
      }),
    );
    await waitFor(() =>
      expect(saveSettings).toHaveBeenCalledWith({ audioDictationModel: 'small-q5_1' }),
    );
  });

  it('baixa um modelo com progresso, verifica e atualiza o status para instalado', async () => {
    mocks.getAudioDictationStatus
      .mockResolvedValueOnce(status())
      .mockResolvedValue(installedStatus());
    let progressPercent: number | null = null;
    mocks.downloadAudioModel.mockImplementation(
      async (_modelId: string, onEvent: (event: AudioModelDownloadEvent) => void) => {
        onEvent({ kind: 'started', total: 200 });
        onEvent({ kind: 'progress', received: 100, total: 200, percent: 50 });
        progressPercent = useAudioStore.getState().download?.percent ?? null;
        onEvent({ kind: 'verifying' });
        onEvent({
          kind: 'done',
          model: installedStatus().models[0],
          vadInstalled: true,
        });
        return { cancelled: false };
      },
    );
    render(<VoiceTab />);
    await screen.findByRole('option', { name: '日本語' });

    const downloadButtons = screen.getAllByRole('button', { name: 'Baixar' });
    expect(downloadButtons).toHaveLength(2);
    fireEvent.click(downloadButtons[0]);

    await waitFor(() =>
      expect(mocks.downloadAudioModel).toHaveBeenCalledWith('base-q5_1', expect.any(Function)),
    );
    expect(progressPercent).toBe(50);
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Modelo de voz pronto para uso'));
    await waitFor(() => expect(screen.getByText('Instalado')).toBeTruthy());
    expect(screen.getByText('Base (rápido)')).toBeTruthy();
    expect(screen.getByText('Small (mais preciso)')).toBeTruthy();
    expect(mocks.getAudioDictationStatus).toHaveBeenCalledTimes(2);
  });

  it('mostra progresso e permite cancelar um download em andamento', async () => {
    let emit: (event: AudioModelDownloadEvent) => void = () => {};
    let resolveDownload: (result: { cancelled: boolean }) => void = () => {};
    mocks.downloadAudioModel.mockImplementation(
      (_modelId: string, onEvent: (event: AudioModelDownloadEvent) => void) =>
        new Promise<{ cancelled: boolean }>((resolve) => {
          emit = onEvent;
          resolveDownload = resolve;
        }),
    );
    render(<VoiceTab />);
    await screen.findByRole('option', { name: '日本語' });

    fireEvent.click(screen.getAllByRole('button', { name: 'Baixar' })[0]);
    await waitFor(() => expect(mocks.downloadAudioModel).toHaveBeenCalled());

    act(() => {
      emit({ kind: 'started', total: 200 });
      emit({ kind: 'progress', received: 50, total: 200, percent: 25 });
    });
    expect(await screen.findByText('Baixando… 25%')).toBeTruthy();
    expect(screen.getByRole('progressbar')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Cancelar download' }));
    await waitFor(() => expect(mocks.cancelAudioModelDownload).toHaveBeenCalledTimes(1));
    act(() => {
      emit({ kind: 'cancelled' });
      resolveDownload({ cancelled: true });
    });
    await waitFor(() => expect(screen.queryByRole('progressbar')).toBeNull());
    expect(toast.success).not.toHaveBeenCalled();
  });

  it('remove um modelo instalado e mostra o status atualizado', async () => {
    mocks.getAudioDictationStatus.mockResolvedValue(installedStatus());
    mocks.deleteAudioModel.mockResolvedValue({
      ...installedStatus(),
      vadInstalled: true,
      models: [
        { id: 'base-q5_1', fileName: 'ggml-base-q5_1.bin', sizeBytes: 59_707_625, installed: false },
        { id: 'small-q5_1', fileName: 'ggml-small-q5_1.bin', sizeBytes: 190_085_487, installed: false },
      ],
    });
    render(<VoiceTab />);
    await screen.findByText('Instalado');

    fireEvent.click(screen.getByRole('button', { name: 'Remover' }));
    await waitFor(() => expect(mocks.deleteAudioModel).toHaveBeenCalledWith('base-q5_1'));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Modelo de voz removido'));
    expect(screen.getAllByText('Não instalado')).toHaveLength(2);
  });

  it('mostra erro de carregamento com opção de tentar novamente', async () => {
    mocks.getAudioDictationStatus.mockRejectedValueOnce(new Error('backend offline'));
    render(<VoiceTab />);
    expect((await screen.findByRole('alert')).textContent).toContain('backend offline');
    fireEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    await waitFor(() => expect(mocks.getAudioDictationStatus).toHaveBeenCalledTimes(2));
    await screen.findByRole('option', { name: '日本語' });
  });

  it('mostra o microfone padrão e o aviso de privacidade', async () => {
    render(<VoiceTab />);
    expect(await screen.findByText('Microfone interno')).toBeTruthy();
    expect(
      screen.getByText(/O áudio é capturado e transcrito no seu computador/),
    ).toBeTruthy();
  });

  it('mostra indisponibilidade quando não há microfone', async () => {
    mocks.getAudioDictationStatus.mockResolvedValue(
      status({ inputDevice: null, inputAvailable: false }),
    );
    render(<VoiceTab />);
    expect(await screen.findByText('Nenhum microfone encontrado')).toBeTruthy();
  });
});
