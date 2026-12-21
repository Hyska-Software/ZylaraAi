/**
 * Faixa de voz ativa do composer: tempo decorrido, waveform reativa aos níveis
 * de áudio e botão de parar. Entra no lugar da linha de status enquanto o
 * ditado está ativo.
 *
 * Os níveis chegam do backend (~31 Hz, 0..1000, RMS em escala logarítmica) e
 * viram um histórico rolante local; o componente é isolado do `Composer` para
 * que cada atualização de nível não re-renderize o composer inteiro.
 */
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Square } from 'lucide-react';

import { IconButton } from '@/components/ui';
import { cn } from '@/lib/utils';

export type AudioDictationBarPhase = 'starting' | 'listening' | 'stopping';

/** Quantidade de barras visíveis na waveform (≈ 1,8 s de histórico a ~31 Hz). */
export const AUDIO_WAVEFORM_BARS = 56;
/** Escala mínima das barras: vira um ponto quando o nível é zero. */
const BAR_MIN_SCALE = 0.12;

/** Formata milissegundos como `m:ss` (ex.: `0:18`, `1:05`). */
export function formatDictationElapsed(elapsedMs: number): string {
  const safeMs = Number.isFinite(elapsedMs) ? Math.max(0, elapsedMs) : 0;
  const totalSeconds = Math.floor(safeMs / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

function clampLevel(level: number): number {
  if (!Number.isFinite(level)) return 0;
  return Math.min(1, Math.max(0, level));
}

/** Nível 0..1 → escala da barra (mínimo visível → altura total). */
export function waveformScale(level: number): number {
  return BAR_MIN_SCALE + (1 - BAR_MIN_SCALE) * Math.pow(clampLevel(level), 0.9);
}

export interface AudioDictationBarProps {
  phase: AudioDictationBarPhase;
  /** Assina os níveis normalizados (0..1) emitidos durante a escuta. */
  subscribeLevel: (listener: (level: number) => void) => () => void;
  reduceMotion: boolean;
  onStop: () => void;
}

interface AudioWaveformProps {
  phase: AudioDictationBarPhase;
  subscribeLevel: AudioDictationBarProps['subscribeLevel'];
  reduceMotion: boolean;
}

function AudioWaveform({ phase, subscribeLevel, reduceMotion }: AudioWaveformProps) {
  const [levels, setLevels] = useState<number[]>(() =>
    new Array<number>(AUDIO_WAVEFORM_BARS).fill(0),
  );

  useEffect(() => {
    if (phase !== 'listening') return;
    return subscribeLevel((level) => {
      const normalized = clampLevel(level);
      setLevels((previous) => {
        const next = previous.slice(-(AUDIO_WAVEFORM_BARS - 1));
        next.push(normalized);
        while (next.length < AUDIO_WAVEFORM_BARS) next.unshift(0);
        return next;
      });
    });
  }, [phase, subscribeLevel]);

  const starting = phase === 'starting';

  return (
    <div
      data-testid="audio-waveform"
      aria-hidden="true"
      className={cn(
        'flex h-8 min-w-0 flex-1 items-center overflow-hidden transition-opacity duration-200',
        phase === 'stopping' && 'opacity-60',
      )}
    >
      {levels.map((level, index) => {
        const recency = AUDIO_WAVEFORM_BARS > 1 ? index / (AUDIO_WAVEFORM_BARS - 1) : 1;
        const idleAnimated = starting && !reduceMotion;
        return (
          <span
            key={index}
            className="flex h-8 min-w-0 flex-1 items-center justify-center"
          >
            <span
              data-testid="audio-waveform-bar"
              data-level={Math.round(clampLevel(level) * 1000)}
              className={cn(
                'block h-[26px] w-[3px] origin-center rounded-full bg-accent',
                !reduceMotion && phase === 'listening' && 'transition-transform duration-100 ease-out',
                idleAnimated && 'audio-dictation-bar-idle',
              )}
              style={{
                transform: `scaleY(${starting ? BAR_MIN_SCALE : waveformScale(level)})`,
                opacity: 0.35 + 0.65 * recency,
                ...(idleAnimated
                  ? { animationDelay: `-${(index * 48) % 1200}ms` }
                  : {}),
              }}
            />
          </span>
        );
      })}
    </div>
  );
}

export function AudioDictationBar({
  phase,
  subscribeLevel,
  reduceMotion,
  onStop,
}: AudioDictationBarProps) {
  const { t } = useTranslation('composer');
  const [elapsedMs, setElapsedMs] = useState(0);
  const startedAtRef = useRef<number | null>(null);

  // O cronômetro só corre enquanto o microfone está de fato ouvindo; em
  // `stopping` congela no último valor e em `starting` permanece em 0:00.
  useEffect(() => {
    if (phase !== 'listening') return;
    if (startedAtRef.current === null) startedAtRef.current = Date.now();
    const startedAt = startedAtRef.current;
    const update = () => setElapsedMs(Math.max(0, Date.now() - startedAt));
    update();
    const timer = window.setInterval(update, 250);
    return () => window.clearInterval(timer);
  }, [phase]);

  const elapsed = formatDictationElapsed(elapsedMs);
  const listening = phase === 'listening';
  const busy = !listening;
  const statusText =
    phase === 'starting'
      ? t('audio.status.starting')
      : phase === 'stopping'
        ? t('audio.status.stopping')
        : t('audio.status.listening');
  const cancelHint = t('audio.status.cancelHint');
  const stopLabel =
    phase === 'starting'
      ? t('audio.actions.starting')
      : phase === 'stopping'
        ? t('audio.actions.stopping')
        : t('audio.actions.stopAndTranscribe');

  return (
    <div
      role="group"
      aria-label={t('audio.groupLabel')}
      data-testid="audio-dictation-bar"
      data-phase={phase}
      className="mb-2 flex animate-fade-in items-center gap-2.5 rounded-xl bg-surface-active/55 px-2 py-1.5 ring-1 ring-inset ring-border/70 motion-reduce:animate-none"
    >
      <span
        role="timer"
        aria-label={t('audio.timerLabel', { time: elapsed })}
        data-testid="audio-dictation-timer"
        className="w-10 shrink-0 text-center text-[12px] font-medium leading-none tabular-nums text-foreground-muted"
      >
        {elapsed}
      </span>

      <div
        title={listening ? `${statusText} · ${cancelHint}` : statusText}
        className="flex min-w-0 flex-1"
      >
        <AudioWaveform phase={phase} subscribeLevel={subscribeLevel} reduceMotion={reduceMotion} />
      </div>

      <IconButton
        label={stopLabel}
        title={stopLabel}
        size="sm"
        variant="secondary"
        loading={busy}
        disabled={busy}
        onClick={onStop}
        className="size-8 shrink-0 rounded-full"
      >
        <Square aria-hidden className="size-3.5 fill-current" strokeWidth={2} />
      </IconButton>

      <p role="status" aria-live="polite" className="sr-only">
        <span>{statusText}</span>
        {listening ? <span> · {cancelHint}</span> : null}
      </p>
    </div>
  );
}
