import { useState, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronLeft, RotateCcw } from 'lucide-react';
import { IconButton } from '@/components/ui';
import { defaultReasoningFor } from '@/lib/catalog';
import {
  currentThinkingId,
  thinkingOptions,
  type ThinkingOption,
} from '@/lib/modelMenu';
import type { ModelInfo, ReasoningSelection } from '@/lib/types';
import { cn } from '@/lib/utils';

export interface ThinkingLevelSliderProps {
  model: ModelInfo;
  value: ReasoningSelection | null;
  /** Called once per commit (pointer release or keyboard release). */
  onSelect: (option: ThinkingOption) => void;
  /** Renders a back button (used by the compact model popover). */
  onBack?: () => void;
  disabled?: boolean;
  autoFocus?: boolean;
  className?: string;
}

/** Thumb width in px; the thumb travels inside the track at both extremes. */
const THUMB_WIDTH = 14;

/**
 * Theme-token color for a thinking level. Medium stays violet to match the
 * reference design; the ramp escalates through the semantic state tokens.
 * Values are CSS variables, so installed themes keep control of the palette.
 */
export function reasoningLevelColor(option: ThinkingOption): string {
  if (option.kind === 'off') return 'var(--border-strong)';
  if (option.kind === 'budget') return 'var(--context-messages)';
  switch (option.effort) {
    case 'minimal':
      return 'var(--context-system)';
    case 'low':
      return 'var(--success)';
    case 'medium':
      return 'var(--accent)';
    case 'high':
      return 'var(--warning)';
    case 'xhigh':
      return 'color-mix(in oklab, var(--warning) 50%, var(--danger))';
    case 'max':
      return 'var(--danger)';
    default:
      return 'var(--accent)';
  }
}

/**
 * Horizontal center of a stop: thumb edge (fraction of free travel) + half the
 * thumb (a negative offset mirrored when past the midpoint). The fill ends here
 * too, so the thumb straddles the color boundary and the tick centers on both.
 */
function stopCenterLeft(fraction: number): string {
  const offset = THUMB_WIDTH / 2 - fraction * THUMB_WIDTH;
  const sign = offset < 0 ? '-' : '+';
  return `calc(${fraction * 100}% ${sign} ${Math.abs(offset)}px)`;
}

/**
 * Sliding replacement for the segmented thinking-level selector.
 *
 * Header and chunky track follow the reference layout (muted label on the left,
 * active level on the right, halftone-filled track with a rounded-rect thumb).
 *
 * The native range only previews while the pointer is down; the selection is
 * committed on pointer/keyboard release. That keeps a popover open during a
 * drag and avoids saving one value per intermediate step.
 */
export function ThinkingLevelSlider({
  model,
  value,
  onSelect,
  onBack,
  disabled = false,
  autoFocus = false,
  className,
}: ThinkingLevelSliderProps) {
  const { t } = useTranslation('models');
  const [preview, setPreview] = useState<number | null>(null);
  const options = thinkingOptions(model, value);
  const currentId = currentThinkingId(value);
  const matchedIndex = options.findIndex((option) => option.current || option.id === currentId);
  const selectedIndex = Math.max(0, matchedIndex);
  const hasSelection = matchedIndex >= 0;
  const last = options.length - 1;
  const activeIndex = Math.min(Math.max(preview ?? selectedIndex, 0), last);
  const active = options[activeIndex];

  if (!active) return null;

  const color = reasoningLevelColor(active);
  const fraction = last > 0 ? activeIndex / last : 0;
  const percent = fraction * 100;

  const commit = (index: number) => {
    const option = options[Math.min(Math.max(index, 0), last)];
    setPreview(null);
    if (option) onSelect(option);
  };

  /** A plain click on the current stop must not close the popover. */
  const commitIfChanged = (index: number) => {
    const next = Math.min(Math.max(index, 0), last);
    if (hasSelection && next === selectedIndex) {
      setPreview(null);
      return;
    }
    commit(next);
  };

  const handleReset = () => {
    const fallback = defaultReasoningFor(model);
    const fallbackId = currentThinkingId(fallback);
    const option = options.find((entry) => entry.id === fallbackId);
    setPreview(null);
    if (option) onSelect(option);
  };

  const handleKeyUp = (event: KeyboardEvent<HTMLInputElement>) => {
    if (
      event.key === 'ArrowLeft' ||
      event.key === 'ArrowRight' ||
      event.key === 'ArrowUp' ||
      event.key === 'ArrowDown' ||
      event.key === 'Home' ||
      event.key === 'End' ||
      event.key === 'PageUp' ||
      event.key === 'PageDown'
    ) {
      commitIfChanged(Number(event.currentTarget.value));
    }
  };

  return (
    <div
      className={cn(
        'flex flex-col gap-3 rounded-xl bg-surface p-4 ring-1 ring-inset ring-border shadow-popover',
        'focus-within:ring-2 focus-within:ring-accent/40 focus-within:ring-offset-2 focus-within:ring-offset-background',
        className,
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          {onBack ? (
            <IconButton
              label={t('thinking.backToList')}
              variant="ghost"
              size="sm"
              disabled={disabled}
              onClick={onBack}
            >
              <ChevronLeft aria-hidden className="size-4" strokeWidth={1.75} />
            </IconButton>
          ) : null}
          <div className="min-w-0">
            <p className="truncate text-xs font-medium leading-tight text-foreground-muted">
              {t('thinking.sliderLabel')}
            </p>
            <p
              className="mt-0.5 truncate text-[11px] leading-tight text-foreground-subtle"
              title={model.name}
            >
              {t('thinking.sliderModel', { model: model.name })}
            </p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <span className="max-w-[8.5rem] truncate text-[13px] font-semibold leading-tight text-foreground">
            {active.label}
          </span>
          <IconButton
            label={t('thinking.resetAria')}
            variant="ghost"
            size="sm"
            disabled={disabled}
            onClick={handleReset}
          >
            <RotateCcw aria-hidden className="size-4" strokeWidth={1.75} />
          </IconButton>
        </div>
      </div>

      <div
        className={cn('relative h-10 select-none', disabled && 'opacity-50')}
        data-level-color={color}
      >
        <div className="ui-thinking-track absolute inset-x-0 top-1/2 h-8 -translate-y-1/2 overflow-hidden rounded-xl">
          <div
            className="ui-thinking-fill absolute inset-y-0 left-0 transition-[width,background-color] duration-150 ease-out motion-reduce:transition-none"
            style={{ width: stopCenterLeft(fraction), backgroundColor: color }}
          >
            <span aria-hidden className="ui-thinking-pattern pointer-events-none absolute inset-0" />
          </div>
          {options.map((option, index) => {
            const stopFraction = last > 0 ? index / last : 0;
            return (
              <span
                key={option.id}
                aria-hidden
                className={cn(
                  'ui-thinking-tick pointer-events-none absolute top-1/2 h-2 w-px -translate-x-1/2 -translate-y-1/2 rounded-full transition-opacity duration-150 ease-out motion-reduce:transition-none',
                  index > activeIndex ? 'opacity-100' : 'opacity-0',
                )}
                style={{ left: stopCenterLeft(stopFraction) }}
              />
            );
          })}
        </div>

        <span
          aria-hidden
          className="pointer-events-none absolute top-1/2 z-10 h-6 w-3.5 rounded-md bg-foreground transition-[left,transform,box-shadow] duration-150 ease-out motion-reduce:transition-none"
          style={{
            left: `${percent}%`,
            transform: `translate(-${percent}%, -50%)`,
            boxShadow: `0 1px 2px hsl(var(--shadow-color) / 0.32), 0 0 0 2px ${color}`,
          }}
        />

        <input
          type="range"
          min={0}
          max={last}
          step={1}
          value={activeIndex}
          disabled={disabled}
          autoFocus={autoFocus}
          aria-label={t('thinking.sliderAria')}
          aria-valuetext={active.label}
          onChange={(event) => setPreview(Number(event.currentTarget.value))}
          onPointerUp={(event) => commitIfChanged(Number(event.currentTarget.value))}
          onPointerCancel={() => setPreview(null)}
          onKeyUp={handleKeyUp}
          className={cn(
            'absolute inset-0 z-20 h-full w-full cursor-pointer appearance-none bg-transparent opacity-0',
            'disabled:cursor-not-allowed',
          )}
        />
      </div>
    </div>
  );
}
