// @vitest-environment jsdom
import { Profiler } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';

import {
  AUDIO_WAVEFORM_BARS,
  AudioDictationBar,
  formatDictationElapsed,
  waveformScale,
  type AudioDictationBarPhase,
} from './AudioDictationBar';

const originalRaf = window.requestAnimationFrame;
const originalCancelRaf = window.cancelAnimationFrame;

/** Fila manual de rAF: dá controle determinístico sobre a animação por frame. */
function installFrameQueue() {
  let nextId = 1;
  let now = 0;
  const queue = new Map<number, FrameRequestCallback>();
  const request = vi.fn((callback: FrameRequestCallback) => {
    const id = nextId++;
    queue.set(id, callback);
    return id;
  });
  const cancel = vi.fn((id: number) => {
    queue.delete(id);
  });
  Object.defineProperty(window, 'requestAnimationFrame', {
    value: request,
    configurable: true,
    writable: true,
  });
  Object.defineProperty(window, 'cancelAnimationFrame', {
    value: cancel,
    configurable: true,
    writable: true,
  });

  const flush = (maxFrames = 300, step = 16) => {
    let frames = 0;
    while (queue.size > 0 && frames < maxFrames) {
      now += step;
      const pending = [...queue.values()];
      queue.clear();
      for (const callback of pending) callback(now);
      frames += 1;
    }
    return frames;
  };

  return { queue, request, cancel, flush };
}

beforeEach(() => {
  vi.useRealTimers();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  Object.defineProperty(window, 'requestAnimationFrame', {
    value: originalRaf,
    configurable: true,
    writable: true,
  });
  Object.defineProperty(window, 'cancelAnimationFrame', {
    value: originalCancelRaf,
    configurable: true,
    writable: true,
  });
});

function renderBar(
  phase: AudioDictationBarPhase,
  options: { reduceMotion?: boolean; subscribeLevel?: (listener: (level: number) => void) => () => void } = {},
) {
  const subscribeLevel = options.subscribeLevel ?? vi.fn(() => () => {});
  const onStop = vi.fn();
  const view = render(
    <AudioDictationBar
      phase={phase}
      subscribeLevel={subscribeLevel}
      reduceMotion={options.reduceMotion ?? false}
      onStop={onStop}
    />,
  );
  return { ...view, onStop, subscribeLevel };
}

function bars(): HTMLElement[] {
  return screen.getAllByTestId('audio-waveform-bar') as HTMLElement[];
}

describe('AudioDictationBar', () => {
  it('formata o tempo decorrido como m:ss', () => {
    expect(formatDictationElapsed(0)).toBe('0:00');
    expect(formatDictationElapsed(18_400)).toBe('0:18');
    expect(formatDictationElapsed(65_000)).toBe('1:05');
    expect(formatDictationElapsed(3_600_000)).toBe('60:00');
    expect(formatDictationElapsed(-10)).toBe('0:00');
    expect(formatDictationElapsed(Number.NaN)).toBe('0:00');
  });

  it('conta o tempo só enquanto ouve e congela em stopping', () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    const subscribeLevel = vi.fn(() => () => {});
    const onStop = vi.fn();
    const view = (phase: AudioDictationBarPhase) => (
      <AudioDictationBar
        phase={phase}
        subscribeLevel={subscribeLevel}
        reduceMotion={false}
        onStop={onStop}
      />
    );

    const { rerender } = render(view('starting'));
    const timer = () => screen.getByTestId('audio-dictation-timer');
    expect(timer().textContent).toBe('0:00');

    // Preparando microfone não conta tempo.
    act(() => {
      vi.advanceTimersByTime(4_000);
    });
    expect(timer().textContent).toBe('0:00');

    rerender(view('listening'));
    act(() => {
      vi.advanceTimersByTime(18_000);
    });
    expect(timer().textContent).toBe('0:18');
    expect(timer().getAttribute('aria-label')).toBe('Tempo de ditado 0:18');

    rerender(view('stopping'));
    act(() => {
      vi.advanceTimersByTime(5_000);
    });
    expect(timer().textContent).toBe('0:18');
  });

  it('reflete os níveis nas barras via rAF sob demanda e mantém o histórico', () => {
    const frames = installFrameQueue();
    let listener: ((level: number) => void) | null = null;
    const unsubscribe = vi.fn();
    const subscribeLevel = vi.fn((next: (level: number) => void) => {
      listener = next;
      return unsubscribe;
    });
    const { rerender, onStop } = renderBar('listening', { subscribeLevel });

    expect(subscribeLevel).toHaveBeenCalledTimes(1);
    expect(bars()).toHaveLength(AUDIO_WAVEFORM_BARS);
    expect(bars().every((bar) => bar.style.transform === `scaleY(${waveformScale(0)})`)).toBe(true);
    // Em silêncio nada agenda rAF: não há loop contínuo.
    expect(frames.request).not.toHaveBeenCalled();

    act(() => {
      listener?.(1);
    });
    expect(bars()[AUDIO_WAVEFORM_BARS - 1].dataset.level).toBe('1000');
    expect(frames.queue.size).toBe(1);
    frames.flush();
    expect(frames.queue.size).toBe(0);
    expect(bars()[AUDIO_WAVEFORM_BARS - 1].style.transform).toBe(
      `scaleY(${waveformScale(1)})`,
    );
    expect(bars()[0].style.transform).toBe(`scaleY(${waveformScale(0)})`);

    act(() => {
      listener?.(0.25);
    });
    expect(bars()[AUDIO_WAVEFORM_BARS - 1].dataset.level).toBe('250');
    frames.flush();
    expect(bars()[AUDIO_WAVEFORM_BARS - 1].style.transform).toBe(
      `scaleY(${waveformScale(0.25)})`,
    );
    expect(bars()[AUDIO_WAVEFORM_BARS - 2].style.transform).toBe(
      `scaleY(${waveformScale(1)})`,
    );
    expect(bars()[0].style.transform).toBe(`scaleY(${waveformScale(0)})`);
    expect(frames.queue.size).toBe(0);

    // Valores fora da faixa são limitados; NaN vira silêncio.
    act(() => {
      listener?.(2);
    });
    frames.flush();
    expect(bars()[AUDIO_WAVEFORM_BARS - 1].style.transform).toBe(
      `scaleY(${waveformScale(1)})`,
    );
    act(() => {
      listener?.(Number.NaN);
    });
    frames.flush();
    expect(bars()[AUDIO_WAVEFORM_BARS - 1].style.transform).toBe(
      `scaleY(${waveformScale(0)})`,
    );
    expect(bars()[AUDIO_WAVEFORM_BARS - 2].style.transform).toBe(
      `scaleY(${waveformScale(1)})`,
    );
    expect(bars()[AUDIO_WAVEFORM_BARS - 3].style.transform).toBe(
      `scaleY(${waveformScale(0.25)})`,
    );

    // Ao entrar em stopping a assinatura termina e o histórico permanece.
    const frozen = bars()[AUDIO_WAVEFORM_BARS - 2].style.transform;
    rerender(
      <AudioDictationBar
        phase="stopping"
        subscribeLevel={subscribeLevel}
        reduceMotion={false}
        onStop={onStop}
      />,
    );
    expect(unsubscribe).toHaveBeenCalledTimes(1);
    expect(bars()[AUDIO_WAVEFORM_BARS - 2].style.transform).toBe(frozen);
  });

  it('aplica os níveis direto com movimento reduzido, sem agendar rAF', () => {
    const frames = installFrameQueue();
    let listener: ((level: number) => void) | null = null;
    const subscribeLevel = vi.fn((next: (level: number) => void) => {
      listener = next;
      return () => {};
    });
    renderBar('listening', { subscribeLevel, reduceMotion: true });

    act(() => {
      listener?.(0.5);
    });
    expect(frames.request).not.toHaveBeenCalled();
    expect(bars()[AUDIO_WAVEFORM_BARS - 1].style.transform).toBe(
      `scaleY(${waveformScale(0.5)})`,
    );
  });

  it('não re-renderiza o React a cada nível de áudio', () => {
    vi.useFakeTimers();
    const frames = installFrameQueue();
    let listener: ((level: number) => void) | null = null;
    const subscribeLevel = vi.fn((next: (level: number) => void) => {
      listener = next;
      return () => {};
    });
    const commits = vi.fn();
    render(
      <Profiler id="voice-bar" onRender={commits}>
        <AudioDictationBar
          phase="listening"
          subscribeLevel={subscribeLevel}
          reduceMotion={false}
          onStop={() => {}}
        />
      </Profiler>,
    );
    commits.mockClear();

    act(() => {
      for (let index = 0; index < 12; index += 1) listener?.(index / 12);
    });
    frames.flush();

    expect(commits).not.toHaveBeenCalled();
  });

  it('habilita o botão de parar apenas durante a escuta', () => {
    const subscribeLevel = vi.fn(() => () => {});
    const onStop = vi.fn();
    const view = (phase: AudioDictationBarPhase) => (
      <AudioDictationBar
        phase={phase}
        subscribeLevel={subscribeLevel}
        reduceMotion={false}
        onStop={onStop}
      />
    );

    const { rerender } = render(view('starting'));
    expect((screen.getByRole('button', { name: 'Preparando microfone…' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByRole('group', { name: 'Ditado por voz' }).dataset.phase).toBe('starting');

    rerender(view('listening'));
    const stop = screen.getByRole('button', { name: 'Parar e transcrever' }) as HTMLButtonElement;
    expect(stop.disabled).toBe(false);
    fireEvent.click(stop);
    expect(onStop).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Ouvindo…')).toBeTruthy();

    rerender(view('stopping'));
    const busy = screen.getByRole('button', { name: 'Finalizando transcrição…' }) as HTMLButtonElement;
    expect(busy.disabled).toBe(true);
    expect(busy.getAttribute('aria-busy')).toBe('true');
    expect(screen.getByText('Finalizando transcrição…')).toBeTruthy();
  });

  it('ondula as barras em repouso ao preparar e desliga a animação com movimento reduzido', () => {
    const subscribeLevel = vi.fn(() => () => {});
    const onStop = vi.fn();
    const view = (reduceMotion: boolean) => (
      <AudioDictationBar
        phase="starting"
        subscribeLevel={subscribeLevel}
        reduceMotion={reduceMotion}
        onStop={onStop}
      />
    );

    const { rerender } = render(view(false));
    const first = bars()[0];
    expect(first.className).toContain('audio-dictation-bar-idle');
    expect(first.style.animationDelay).not.toBe('');
    expect(first.style.transform).toBe(`scaleY(${waveformScale(0)})`);

    rerender(view(true));
    expect(first.className).not.toContain('audio-dictation-bar-idle');
    expect(first.style.animationDelay).toBe('');
    expect(first.style.transform).toBe(`scaleY(${waveformScale(0)})`);
  });
});
