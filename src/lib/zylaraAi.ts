/**
 * Pure helpers for the native ZylaraAI provider UI: credit formatting
 * (micro-USD integers), quota input parsing, picker filtering and usage filter
 * presets. No React or Tauri imports so everything is unit-testable.
 */

export const ZYLARA_PROVIDER_ID = 'zylara-ai';
export const MICROS_PER_USD = 1_000_000;
/** Server-side cap (`MAX_LIMIT_MICRO_USD` in zylara-api). */
export const MAX_LIMIT_MICROS = 100_000_000_000;

/**
 * Formats an integer micro-USD amount as USD. Values below one cent show up to
 * six fraction digits so per-request usage (e.g. US$ 0.0002) stays readable.
 */
export function formatUsdMicros(
  micros: number | null | undefined,
  locale = 'en-US',
  options: { signed?: boolean } = {},
): string {
  if (micros == null || !Number.isFinite(micros)) return '—';
  const abs = Math.abs(micros);
  const fractionDigits = abs > 0 && abs < 10_000 ? 6 : 2;
  const formatter = new Intl.NumberFormat(locale, {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
    signDisplay: options.signed ? 'exceptZero' : 'auto',
  });
  return formatter.format(micros / MICROS_PER_USD);
}

/**
 * Parses a user-typed USD amount into integer micro-USD. Accepts `12.34`,
 * `12,34`, `1,234.56`, `1.234,56` and values with a `US$`/`$` prefix.
 * Returns `null` for invalid/empty/negative input.
 */
export function parseUsdInputToMicros(raw: string): number | null {
  let value = raw.trim().replace(/US\$/gi, '').replace(/\$/g, '').replace(/\s+/g, '');
  if (!value) return null;
  const lastComma = value.lastIndexOf(',');
  const lastDot = value.lastIndexOf('.');
  if (lastComma >= 0 && lastDot >= 0) {
    value = lastComma > lastDot
      ? value.replace(/\./g, '').replace(',', '.')
      : value.replace(/,/g, '');
  } else if (lastComma >= 0) {
    value = value.replace(',', '.');
  }
  if (!/^\d+(\.\d+)?$/.test(value)) return null;
  const [whole, fraction = ''] = value.split('.');
  if (fraction.length > 6) {
    // Round extra fractional digits instead of rejecting a valid amount.
    const numeric = Number(value);
    if (!Number.isFinite(numeric)) return null;
    const micros = Math.round(numeric * MICROS_PER_USD);
    return Number.isSafeInteger(micros) ? micros : null;
  }
  const numeric = Number(`${whole}.${fraction || '0'}`);
  if (!Number.isFinite(numeric)) return null;
  const micros = Math.round(numeric * MICROS_PER_USD);
  return Number.isSafeInteger(micros) ? micros : null;
}

/**
 * Keys (`providerId:modelId`) hidden from the model picker for disabled
 * ZylaraAI models. The current selection is never hidden so an open
 * conversation keeps its model visible and usable.
 */
export function hiddenZylaraModelKeys(
  disabledModels: readonly string[] | null | undefined,
  current?: { providerId?: string | null; modelId?: string | null } | null,
): Set<string> {
  const hidden = new Set<string>();
  for (const id of disabledModels ?? []) {
    const trimmed = id.trim();
    if (!trimmed) continue;
    if (
      current?.providerId === ZYLARA_PROVIDER_ID &&
      current.modelId === trimmed
    ) {
      continue;
    }
    hidden.add(`${ZYLARA_PROVIDER_ID}:${trimmed}`);
  }
  return hidden;
}

export type UsagePeriodPreset = '7d' | '30d' | '90d' | 'all';

/** `from` timestamp (ISO) for a preset; `all` means no lower bound. */
export function usagePresetRange(
  preset: UsagePeriodPreset,
  now: Date = new Date(),
): { from?: string } {
  if (preset === 'all') return {};
  const days = preset === '7d' ? 7 : preset === '30d' ? 30 : 90;
  const start = new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
  return { from: start.toISOString() };
}

const PROVIDER_LABELS: Readonly<Record<string, string>> = {
  openai: 'OpenAI',
  anthropic: 'Anthropic',
  google: 'Google',
  deepseek: 'DeepSeek',
  moonshot: 'Moonshot (Kimi)',
};

export function upstreamProviderLabel(providerId: string | null | undefined): string {
  if (!providerId) return '—';
  return PROVIDER_LABELS[providerId] ?? providerId;
}

export const UPSTREAM_PROVIDER_OPTIONS: readonly string[] = [
  'openai',
  'anthropic',
  'google',
  'deepseek',
  'moonshot',
];

/** Total tokens billed in one usage row/summary (prompt + cache + output). */
export function totalUsageTokens(tokens: {
  inputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  outputTokens: number;
}): number {
  return (
    Math.max(0, tokens.inputTokens) +
    Math.max(0, tokens.cacheReadTokens) +
    Math.max(0, tokens.cacheWriteTokens) +
    Math.max(0, tokens.outputTokens)
  );
}
