// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { AudioDictationEvent, AudioDictationStatus } from '@/lib/types';

const mocks = vi.hoisted(() => ({
  getAudioDictationStatus: vi.fn(),
  downloadAudioModel: vi.fn(),
  cancelAudioModelDownload: vi.fn(),
  deleteAudioModel: vi.fn(),
  startAudioDictation: vi.fn(),
  stopAudioDictation: vi.fn(),
  cancelAudioDictation: vi.fn(),
}));

vi.mock('@/lib/api', () => ({ api: mocks }));
vi.mock('@tauri-apps/plugin-dialog', () => ({ open: vi.fn(async () => null) }));
vi.mock('sonner', () => ({
  toast: {
    error: vi.fn(),
    info: vi.fn(),
    success: vi.fn(),
  },
}));
vi.mock('@/components/models/ModelPill', () => ({
  ModelPill: ({ onClick }: { onClick: () => void }) => (
    <button type="button" onClick={onClick}>
      Modelo
    </button>
  ),
}));

// Imported after the mocks.
import { toast } from 'sonner';
import { useAgentStore, useAppStore, useAudioStore, useChatStore, useCodeStore, useUiStore } from '@/lib/store';
import { initialAudioState } from '@/lib/store/audioStore';
import type { StreamingState } from '@/lib/store/chatStore';
import { Composer } from './Composer';
import { waveformScale } from './AudioDictationBar';

function audioStatus(overrides: Partial<AudioDictationStatus> = {}): AudioDictationStatus {
  return {
    models: [
      { id: 'base-q5_1', fileName: 'ggml-base-q5_1.bin', sizeBytes: 59_707_625, installed: true },
      { id: 'small-q5_1', fileName: 'ggml-small-q5_1.bin', sizeBytes: 190_085_487, installed: false },
    ],
    vadInstalled: true,
    languages: [
      { code: 'en', label: 'English' },
      { code: 'zh', label: '中文（普通话）' },
      { code: 'pt', label: 'Português' },
      { code: 'ja', label: '日本語' },
    ],
    inputDevice: 'Microfone de teste',
    inputAvailable: true,
    ...overrides,
  };
}

function streamingState(): StreamingState {
  return {
    turnId: 'turn-1',
    conversationId: 'conv-chat',
    assistantId: 'assistant-1',
    userMessageId: 'user-1',
    phase: 'tool',
    step: 1,
    startedAt: Date.now(),
    turnKind: 'user',
  };
}

const textarea = (): HTMLTextAreaElement =>
  screen.getByRole('textbox', { name: 'Mensagem para o Zylara' }) as HTMLTextAreaElement;
const micButton = (name = 'Ditar por voz'): HTMLButtonElement =>
  screen.getByRole('button', { name }) as HTMLButtonElement;
const sendButton = (): HTMLButtonElement =>
  screen.getByRole('button', { name: 'Enviar mensagem' }) as HTMLButtonElement;

/** Mock de `startAudioDictation` que expõe o callback do Channel para o teste. */
function mockStart(): { emit: (event: AudioDictationEvent) => void; calls: Array<{ modelId: string; language: string }> } {
  const calls: Array<{ modelId: string; language: string }> = [];
  let handler: ((event: AudioDictationEvent) => void) | null = null;
  mocks.startAudioDictation.mockImplementation(
    async (input: { modelId: string; language: string }, onEvent: (event: AudioDictationEvent) => void) => {
      calls.push(input);
      handler = onEvent;
      onEvent({ kind: 'status', phase: 'loading' });
      onEvent({ kind: 'status', phase: 'listening' });
      return { sessionId: 'sess-1' };
    },
  );
  return {
    calls,
    emit: (event) => {
      act(() => {
        handler?.(event);
      });
    },
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  useChatStore.setState({
    streaming: null,
    pendingAttachments: [],
    error: null,
    errorCode: null,
    errorHint: null,
    activeId: null,
    conversations: [],
    messagesByConversation: {},
  });
  useCodeStore.setState({ byConversation: {} });
  useAgentStore.setState({
    agentsById: {},
    orderedIds: [],
    status: 'idle',
    error: null,
    mutationById: {},
    initialized: false,
  });
  useUiStore.setState({ settingsOpen: false, layoutMode: 'chat', activeAgentId: null });
  useAudioStore.setState(initialAudioState());
  useAppStore.setState((state) => ({
    ...state,
    providers: [],
    selection: { providerId: 'openai', modelId: 'gpt-6.1-sol', reasoning: null },
    settings: {
      ...state.settings,
      audioDictationModel: 'base-q5_1',
      audioDictationLanguage: 'auto',
    },
  }));
  mocks.getAudioDictationStatus.mockResolvedValue(audioStatus());
  mocks.stopAudioDictation.mockResolvedValue(undefined);
  mocks.cancelAudioDictation.mockResolvedValue(undefined);
  mocks.cancelAudioModelDownload.mockResolvedValue(undefined);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('Composer — ditado por voz local', () => {
  it('posiciona o microfone depois do ModelPill e antes do botão de enviar', () => {
    render(<Composer />);
    const modelPill = screen.getByRole('button', { name: 'Modelo' });
    const mic = micButton();
    const send = sendButton();

    expect(mic.getAttribute('aria-label')).toBe('Ditar por voz');
    expect(mic.disabled).toBe(false);
    // ModelPill → microfone → enviar.
    expect(modelPill.compareDocumentPosition(mic) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(mic.compareDocumentPosition(send) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('desabilita o microfone enquanto uma resposta está em streaming', () => {
    useChatStore.setState({ streaming: streamingState() });
    render(<Composer />);
    expect(micButton().disabled).toBe(true);
  });

  it('inicia com o modelo pronto, mostra parciais em tempo real e confirma com stop', async () => {
    const { calls, emit } = mockStart();
    render(<Composer />);

    fireEvent.click(micButton());
    await waitFor(() => expect(mocks.startAudioDictation).toHaveBeenCalledTimes(1));
    expect(calls[0]).toEqual({ modelId: 'base-q5_1', language: 'auto' });
    await waitFor(() => expect(micButton('Parar ditado').getAttribute('aria-pressed')).toBe('true'));
    expect(screen.getByText('Ouvindo…')).toBeTruthy();

    // Parcial 1: aparece no textarea como texto interino.
    emit({ kind: 'transcript', committed: '', interim: 'olá' });
    await waitFor(() => expect(textarea().value).toBe('olá'));

    // Parcial 2: interim substituído; committed + interim viram o texto visível.
    emit({ kind: 'transcript', committed: 'olá mundo', interim: 'como' });
    await waitFor(() => expect(textarea().value).toBe('olá mundo como'));

    // Clique de novo → stop (finaliza a fala).
    fireEvent.click(micButton('Parar ditado'));
    await waitFor(() => expect(mocks.stopAudioDictation).toHaveBeenCalledWith('sess-1'));
    expect(screen.getByText('Finalizando transcrição…')).toBeTruthy();

    emit({ kind: 'transcript', committed: 'olá mundo como vai', interim: '' });
    emit({ kind: 'done', text: 'olá mundo como vai', cancelled: false });
    await waitFor(() => expect(textarea().value).toBe('olá mundo como vai'));
    await waitFor(() => expect(micButton('Ditar por voz')).toBeTruthy());
    expect(screen.queryByText('Ouvindo…')).toBeNull();
  });

  it('mostra a faixa de voz com barras reativas e botão de parar durante a escuta', async () => {
    const { emit } = mockStart();
    render(<Composer />);

    fireEvent.click(micButton());
    await waitFor(() => expect(mocks.startAudioDictation).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(screen.getByTestId('audio-dictation-bar').getAttribute('data-phase')).toBe('listening'),
    );

    const lastBar = () => {
      const all = screen.getAllByTestId('audio-waveform-bar');
      return all[all.length - 1];
    };
    // O nível chega ao DOM na hora (dataset) e a barra é animada via rAF.
    emit({ kind: 'level', level: 900 });
    await waitFor(() => expect(lastBar().dataset.level).toBe('900'));
    await waitFor(() =>
      expect(lastBar().style.transform).toBe(`scaleY(${waveformScale(0.9)})`),
    );

    // Nível acima da faixa é limitado no hook e não quebra a animação.
    emit({ kind: 'level', level: 4_000 });
    await waitFor(() => expect(lastBar().dataset.level).toBe('1000'));

    // O botão da faixa para o ditado sem conflitar com o microfone da barra.
    fireEvent.click(screen.getByRole('button', { name: 'Parar e transcrever' }));
    await waitFor(() => expect(mocks.stopAudioDictation).toHaveBeenCalledWith('sess-1'));
    expect(screen.getByTestId('audio-dictation-bar').getAttribute('data-phase')).toBe('stopping');

    emit({ kind: 'done', text: '', cancelled: false });
    await waitFor(() => expect(screen.queryByTestId('audio-dictation-bar')).toBeNull());
  });

  it('insere o ditado no cursor preservando o texto ao redor e escritas sem espaço', async () => {
    const { emit } = mockStart();
    render(<Composer />);
    // Texto chinês com o cursor entre os dois caracteres.
    fireEvent.change(textarea(), { target: { value: '前后' } });
    textarea().setSelectionRange(1, 1);

    fireEvent.click(micButton());
    await waitFor(() => expect(mocks.startAudioDictation).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(micButton('Parar ditado')).toBeTruthy());

    emit({ kind: 'transcript', committed: '中', interim: '' });
    await waitFor(() => expect(textarea().value).toBe('前中后'));
  });

  it('adiciona espaço ao redor de palavras latinas mas preserva o rascunho existente', async () => {
    const { emit } = mockStart();
    render(<Composer />);
    fireEvent.change(textarea(), { target: { value: 'Olá mundo' } });
    textarea().setSelectionRange(3, 3);

    fireEvent.click(micButton());
    await waitFor(() => expect(mocks.startAudioDictation).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(micButton('Parar ditado')).toBeTruthy());
    emit({ kind: 'transcript', committed: 'grande', interim: '' });
    await waitFor(() => expect(textarea().value).toBe('Olá grande mundo'));

    emit({ kind: 'done', text: 'grande', cancelled: false });
    await waitFor(() => expect(micButton('Ditar por voz')).toBeTruthy());
    expect(textarea().value).toBe('Olá grande mundo');
  });

  it('Esc cancela, restaura o rascunho original e ignora eventos atrasados', async () => {
    const { emit } = mockStart();
    render(<Composer />);
    fireEvent.change(textarea(), { target: { value: 'Rascunho original' } });

    fireEvent.click(micButton());
    await waitFor(() => expect(micButton('Parar ditado')).toBeTruthy());
    emit({ kind: 'transcript', committed: '', interim: 'texto falado' });
    await waitFor(() => expect(textarea().value).toBe('Rascunho original texto falado'));

    fireEvent.keyDown(textarea(), { key: 'Escape' });
    await waitFor(() => expect(textarea().value).toBe('Rascunho original'));
    expect(mocks.cancelAudioDictation).toHaveBeenCalledWith('sess-1');
    await waitFor(() => expect(micButton('Ditar por voz')).toBeTruthy());

    // Eventos atrasados da sessão cancelada não alteram mais o rascunho.
    emit({ kind: 'transcript', committed: 'tarde', interim: '' });
    emit({ kind: 'done', text: 'tarde', cancelled: false });
    expect(textarea().value).toBe('Rascunho original');
  });

  it('digitar durante o ditado mantém a edição manual e cancela a sessão', async () => {
    const { emit } = mockStart();
    render(<Composer />);
    fireEvent.click(micButton());
    await waitFor(() => expect(micButton('Parar ditado')).toBeTruthy());
    emit({ kind: 'transcript', committed: '', interim: 'olá' });
    await waitFor(() => expect(textarea().value).toBe('olá'));

    fireEvent.change(textarea(), { target: { value: 'olá mundo digitado' } });
    await waitFor(() => expect(mocks.cancelAudioDictation).toHaveBeenCalledWith('sess-1'));
    await waitFor(() => expect(micButton('Ditar por voz')).toBeTruthy());
    expect(textarea().value).toBe('olá mundo digitado');

    emit({ kind: 'transcript', committed: 'falado', interim: '' });
    expect(textarea().value).toBe('olá mundo digitado');
  });

  it('Enter durante o ditado para e confirma sem enviar; o próximo Enter envia', async () => {
    const { emit } = mockStart();
    const send = vi.spyOn(useChatStore.getState(), 'send').mockResolvedValue(true);
    render(<Composer />);

    fireEvent.click(micButton());
    await waitFor(() => expect(micButton('Parar ditado')).toBeTruthy());
    emit({ kind: 'transcript', committed: '', interim: 'minha mensagem' });
    await waitFor(() => expect(textarea().value).toBe('minha mensagem'));

    fireEvent.keyDown(textarea(), { key: 'Enter' });
    await waitFor(() => expect(mocks.stopAudioDictation).toHaveBeenCalledWith('sess-1'));
    expect(send).not.toHaveBeenCalled();
    expect(textarea().value).toBe('minha mensagem');

    emit({ kind: 'done', text: 'minha mensagem', cancelled: false });
    await waitFor(() => expect(micButton('Ditar por voz')).toBeTruthy());

    fireEvent.keyDown(textarea(), { key: 'Enter' });
    await waitFor(() => expect(send).toHaveBeenCalledWith('minha mensagem', undefined));
  });

  it('enviar durante o ditado envia exatamente o texto visível e cancela a sessão', async () => {
    const { emit } = mockStart();
    const send = vi.spyOn(useChatStore.getState(), 'send').mockResolvedValue(true);
    render(<Composer />);

    fireEvent.click(micButton());
    await waitFor(() => expect(micButton('Parar ditado')).toBeTruthy());
    emit({ kind: 'transcript', committed: 'olá', interim: 'mundo' });
    await waitFor(() => expect(textarea().value).toBe('olá mundo'));
    await waitFor(() => expect(sendButton().disabled).toBe(false));

    fireEvent.click(sendButton());
    await waitFor(() => expect(send).toHaveBeenCalledWith('olá mundo', undefined));
    expect(mocks.cancelAudioDictation).toHaveBeenCalledWith('sess-1');
    expect(mocks.stopAudioDictation).not.toHaveBeenCalled();

    emit({ kind: 'transcript', committed: 'tarde', interim: '' });
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('erro do backend mostra toast, mantém o texto visível e volta ao estado idle', async () => {
    const { emit } = mockStart();
    render(<Composer />);
    fireEvent.click(micButton());
    await waitFor(() => expect(micButton('Parar ditado')).toBeTruthy());
    emit({ kind: 'transcript', committed: 'olá', interim: '' });
    await waitFor(() => expect(textarea().value).toBe('olá'));

    emit({ kind: 'error', code: 'AUDIO_INPUT_ERROR', message: 'Microfone desconectado' });
    await waitFor(() => expect(micButton('Ditar por voz')).toBeTruthy());
    expect(toast.error).toHaveBeenCalledWith('Não foi possível ditar', {
      description: 'Microfone desconectado',
    });
    expect(textarea().value).toBe('olá');
  });

  it('desmontar o composer cancela a sessão ativa', async () => {
    mockStart();
    const view = render(<Composer />);
    fireEvent.click(micButton());
    await waitFor(() => expect(micButton('Parar ditado')).toBeTruthy());
    view.unmount();
    await waitFor(() => expect(mocks.cancelAudioDictation).toHaveBeenCalledWith('sess-1'));
  });

  it('sem modelo instalado abre o popover e baixa o modelo com progresso antes de ditar', async () => {
    mocks.getAudioDictationStatus
      .mockResolvedValueOnce(
        audioStatus({
          vadInstalled: false,
          models: [
            { id: 'base-q5_1', fileName: 'ggml-base-q5_1.bin', sizeBytes: 59_707_625, installed: false },
            { id: 'small-q5_1', fileName: 'ggml-small-q5_1.bin', sizeBytes: 190_085_487, installed: false },
          ],
        }),
      )
      .mockResolvedValue(audioStatus());
    let progressDuring: number | null = null;
    mocks.downloadAudioModel.mockImplementation(
      async (_modelId: string, onEvent: (event: Record<string, unknown>) => void) => {
        onEvent({ kind: 'started', total: 200 });
        onEvent({ kind: 'progress', received: 100, total: 200, percent: 50 });
        progressDuring = useAudioStore.getState().download?.percent ?? null;
        onEvent({ kind: 'verifying' });
        onEvent({
          kind: 'done',
          model: { id: 'base-q5_1', fileName: 'ggml-base-q5_1.bin', sizeBytes: 59_707_625, installed: true },
          vadInstalled: true,
        });
        return { cancelled: false };
      },
    );
    render(<Composer />);

    fireEvent.click(micButton());
    expect(await screen.findByText('Modelo de voz local')).toBeTruthy();
    expect(mocks.startAudioDictation).not.toHaveBeenCalled();
    expect(screen.getByText('Base')).toBeTruthy();
    expect(screen.getByText('57 MB · processamento local')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Baixar modelo' }));
    await waitFor(() => expect(mocks.downloadAudioModel).toHaveBeenCalledWith('base-q5_1', expect.any(Function)));
    expect(progressDuring).toBe(50);
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Modelo de voz pronto para uso'));
    await waitFor(() => expect(screen.queryByText('Modelo de voz local')).toBeNull());
    expect(useAudioStore.getState().status?.models[0]?.installed).toBe(true);

    // Agora o modelo está pronto: o próximo clique inicia o ditado.
    mockStart();
    fireEvent.click(micButton());
    await waitFor(() => expect(mocks.startAudioDictation).toHaveBeenCalledTimes(1));
  });

  it('abre Configurações → Voz pelo popover quando o modelo está ausente', async () => {
    useAudioStore.setState({
      status: audioStatus({
        vadInstalled: false,
        models: [
          { id: 'base-q5_1', fileName: 'ggml-base-q5_1.bin', sizeBytes: 59_707_625, installed: false },
        ],
      }),
    });
    render(<Composer />);
    fireEvent.click(micButton());
    expect(await screen.findByText('Modelo de voz local')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Configurações de voz' }));
    await waitFor(() => expect(useUiStore.getState().settingsOpen).toBe(true));
    expect(useUiStore.getState().settingsTab).toBe('voice');
  });

  it('mostra erro de status quando não consegue verificar os modelos', async () => {
    mocks.getAudioDictationStatus.mockRejectedValueOnce(new Error('backend offline'));
    render(<Composer />);
    fireEvent.click(micButton());
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('Falha ao verificar os modelos de voz', {
        description: 'backend offline',
      }),
    );
    expect(mocks.startAudioDictation).not.toHaveBeenCalled();
  });

  it('envia o idioma escolhido nas configurações ao iniciar a sessão', async () => {
    const { calls } = mockStart();
    useAppStore.setState((state) => ({
      settings: { ...state.settings, audioDictationLanguage: 'ja' },
    }));
    render(<Composer />);
    fireEvent.click(micButton());
    await waitFor(() => expect(mocks.startAudioDictation).toHaveBeenCalledTimes(1));
    expect(calls[0]).toEqual({ modelId: 'base-q5_1', language: 'ja' });
  });
});
