/**
 * Shared helpers for the dependency-free SVG visualizations (chart family).
 *
 * Extracted from `ChartSvg.tsx` so the new chart components reuse exactly the
 * same number formatting, label truncation and axis rounding. Colors are always
 * design-system tokens (CSS variables) — never literal hex values.
 */
import { formatNumber } from '@/lib/i18n/format';

/** Logical width used by every chart SVG (`viewBox`), scaled by CSS. */
export const VIZ_VIEW_WIDTH = 520;

/** Categorical palette (same token order used by the pie legend). */
export const VIZ_COLORS = [
  'var(--accent)',
  'var(--success)',
  'var(--warning)',
  'var(--danger)',
  'var(--foreground-muted)',
  'var(--accent-hover)',
  'var(--foreground-subtle)',
];

/** Compact number formatting with optional unit suffix. */
export function formatValue(value: number, suffix?: string): string {
  const abs = Math.abs(value);
  let text: string;
  if (abs >= 1_000_000) {
    text = `${formatNumber(value / 1_000_000, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}M`;
  } else if (abs >= 1000) {
    text = `${formatNumber(value / 1000, { maximumFractionDigits: abs >= 10_000 ? 0 : 1 })}K`;
  } else if (Number.isInteger(value)) {
    text = formatNumber(value);
  } else {
    text = formatNumber(value, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  }
  return suffix ? `${text}${suffix}` : text;
}

/** Formats a signed delta (`+1.2K`, `−300`). */
export function formatDelta(value: number, suffix?: string): string {
  if (value > 0) return `+${formatValue(value, suffix)}`;
  if (value < 0) return `−${formatValue(Math.abs(value), suffix)}`;
  return formatValue(0, suffix);
}

/** Truncates a label with an ellipsis, preserving a stable visual length. */
export function truncateLabel(label: string, max = 14): string {
  return label.length > max ? `${label.slice(0, max - 1)}…` : label;
}

/** Rounds a positive magnitude up to a readable axis maximum (1/2/5 × 10ⁿ). */
export function niceMax(value: number): number {
  if (value <= 0) return 1;
  const magnitude = 10 ** Math.floor(Math.log10(value));
  const normalized = value / magnitude;
  const step = normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 5 ? 5 : 10;
  return step * magnitude;
}

/** Rounds an arbitrary span to a readable axis step. */
export function niceStep(span: number): number {
  if (!(span > 0)) return 1;
  return niceMax(span);
}

export interface NiceDomain {
  min: number;
  max: number;
  step: number;
}

/**
 * Computes a padded, rounded domain for an axis. A single value gets a
 * symmetric window so the point does not sit on the axis edge.
 */
export function niceDomain(values: number[], ticks = 4): NiceDomain {
  const finite = values.filter((value) => Number.isFinite(value));
  if (!finite.length) return { min: 0, max: 1, step: 0.25 };
  let low = Math.min(...finite);
  let high = Math.max(...finite);
  if (high === low) {
    if (low === 0) {
      high = 1;
    } else {
      const pad = Math.abs(low) * 0.5;
      low -= pad;
      high += pad;
    }
  }
  const step = niceStep((high - low) / Math.max(1, ticks));
  return {
    min: Math.floor(low / step) * step,
    max: Math.ceil(high / step) * step,
    step,
  };
}
