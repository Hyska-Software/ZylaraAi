/**
 * Faixa de voz ativa do composer: tempo decorrido, waveform reativa aos níveis
 * de áudio e botão de parar. Entra no lugar da linha de status enquanto o
 * ditado está ativo.
 *
 * Os níveis chegam do backend (~20 Hz, 0..1000, RMS em escala logarítmica) e
 * alimentam um histórico rolante em refs. A waveform é desenhada fora do React
 * (rAF sob demanda + `style.transform` direto nas barras), então cada nível não
 * gera re-render nem transições CSS; o rAF para sozinho quando as barras
 * assentam.
 */
import { memo, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Square } from 'lucide-react';

import { IconButton } from '@/components/ui';
import { cn } from '@/lib/utils';

export type AudioDictationBarPhase = 'starting' | 'listening' | 'stopping';

/** Quantidade de barras visíveis (~2,8 s de histórico a ~20 Hz). */
export const AUDIO_WAVEFORM_BARS = 56;
/** Escala mínima das barras: vira um ponto quando o nível é zero. */
const BAR_MIN_SCALE = 0.12;
/** Constante de tempo da suavização exponencial da altura das barras. */
const SMOOTHING_TAU_MS = 45;
/** Diferença abaixo da qual a barra é considerada assentada no alvo. */
const SETTLED_EPSILON = 0.002;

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

function AudioWaveformImpl({ phase, subscribeLevel, reduceMotion }: AudioWaveformProps) {
  const barsRef = useRef<Array<HTMLSpanElement | null>>([]);
  /** Escalas-alvo (já convertidas por `waveformScale`) do histórico rolante. */
  const targetsRef = useRef<number[]>(
    new Array<number>(AUDIO_WAVEFORM_BARS).fill(BAR_MIN_SCALE),
  );
  /** Escalas exibidas no DOM, interpoladas a cada frame. */
  const displayedRef = useRef<number[]>(
    new Array<number>(AUDIO_WAVEFORM_BARS).fill(BAR_MIN_SCALE),
  );
  const frameRef = useRef<number | null>(null);
  const lastFrameRef = useRef(0);

  useEffect(() => {
    if (phase !== 'listening') return;

    const applyScale = (index: number, scale: number) => {
      const bar = barsRef.current[index];
      if (bar) bar.style.transform = `scaleY(${scale})`;
    };

    const drawAll = () => {
      for (let index = 0; index < AUDIO_WAVEFORM_BARS; index += 1) {
        const bar = barsRef.current[index];
        if (!bar) continue;
        bar.style.transform = `scaleY(${displayedRef.current[index] ?? BAR_MIN_SCALE})`;
        bar.dataset.level = '0';
      }
    };

    const stopLoop = () => {
      if (frameRef.current !== null) {
        window.cancelAnimationFrame(frameRef.current);
        frameRef.current = null;
      }
    };

    const tick = (now: number) => {
      frameRef.current = null;
      const previous = lastFrameRef.current || now;
      lastFrameRef.current = now;
      const dt = Math.min(64, Math.max(0, now - previous));
      const alpha = 1 - Math.exp(-dt / SMOOTHING_TAU_MS);
      const targets = targetsRef.current;
      const displayed = displayedRef.current;
      let settled = true;
      for (let index = 0; index < AUDIO_WAVEFORM_BARS; index += 1) {
        const target = targets[index] ?? BAR_MIN_SCALE;
        const current = displayed[index] ?? BAR_MIN_SCALE;
        const next = current + (target - current) * alpha;
        if (Math.abs(target - next) < SETTLED_EPSILON) {
          displayed[index] = target;
          applyScale(index, target);
        } else {
          displayed[index] = next;
          applyScale(index, next);
          settled = false;
        }
      }
      if (!settled) {
        frameRef.current = window.requestAnimationFrame(tick);
      }
    };

    const schedule = () => {
      if (frameRef.current !== null) return;
      lastFrameRef.current = 0;
      frameRef.current = window.requestAnimationFrame(tick);
    };

    // Cada assinatura começa do silêncio; o histórico é local à escuta.
    targetsRef.current = new Array<number>(AUDIO_WAVEFORM_BARS).fill(BAR_MIN_SCALE);
    displayedRef.current = new Array<number>(AUDIO_WAVEFORM_BARS).fill(BAR_MIN_SCALE);
    drawAll();

    const unsubscribe = subscribeLevel((level) => {
      const normalized = clampLevel(level);
      const targets = targetsRef.current;
      targets.shift();
      targets.push(waveformScale(normalized));
      const newestBar = barsRef.current[AUDIO_WAVEFORM_BARS - 1];
      if (newestBar) newestBar.dataset.level = String(Math.round(normalized * 1000));
      if (reduceMotion) {
        // Movimento reduzido: aplica o alvo direto, sem rAF nem interpolação.
        displayedRef.current = targets.slice();
        for (let index = 0; index < AUDIO_WAVEFORM_BARS; index += 1) {
          applyScale(index, displayedRef.current[index] ?? BAR_MIN_SCALE);
        }
        return;
      }
      schedule();
    });

    return () => {
      unsubscribe();
      stopLoop();
      lastFrameRef.current = 0;
    };
  }, [phase, subscribeLevel, reduceMotion]);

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
      {Array.from({ length: AUDIO_WAVEFORM_BARS }, (_, index) => {
        const recency = AUDIO_WAVEFORM_BARS > 1 ? index / (AUDIO_WAVEFORM_BARS - 1) : 1;
        const idleAnimated = starting && !reduceMotion;
        return (
          <span
            key={index}
            className="flex h-8 min-w-0 flex-1 items-center justify-center"
          >
            <span
              ref={(element) => {
                barsRef.current[index] = element;
                // Evita um frame com a barra em altura total antes do efeito
                // inicial (o React não controla `transform` em listening).
                if (element && !element.style.transform) {
                  element.style.transform = `scaleY(${BAR_MIN_SCALE})`;
                }
              }}
              data-testid="audio-waveform-bar"
              data-level="0"
              className={cn(
                'block h-[26px] w-[3px] origin-center rounded-full bg-accent',
                idleAnimated && 'audio-dictation-bar-idle',
              )}
              style={{
                opacity: 0.35 + 0.65 * recency,
                ...(starting ? { transform: `scaleY(${BAR_MIN_SCALE})` } : {}),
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

const AudioWaveform = memo(AudioWaveformImpl);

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
