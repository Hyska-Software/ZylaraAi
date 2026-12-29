/**
 * Pure helpers for the native ZylaraAI provider UI: credit formatting
 * (micro-credit integers), quota input parsing, picker filtering and usage
 * filter presets. No React or Tauri imports so everything is unit-testable.
 */

export const ZYLARA_PROVIDER_ID = 'zylara-ai';
/** Micro-credits in one whole credit (1 credit = US$ 0.00093 of model usage). */
export const MICRO_PER_CREDIT = 1_000_000;
/** Server-side cap (`MAX_LIMIT_CREDITS` in zylara-api). */
export const MAX_LIMIT_CREDITS = 100_000_000;
export const MAX_LIMIT_MICRO_CREDITS = MAX_LIMIT_CREDITS * MICRO_PER_CREDIT;
export const DEFAULT_LOW_BALANCE_THRESHOLD_CREDITS = 1_000;
export const DEFAULT_LOW_BALANCE_THRESHOLD_MICRO_CREDITS =
  DEFAULT_LOW_BALANCE_THRESHOLD_CREDITS * MICRO_PER_CREDIT;

/**
 * Formats an integer micro-credit amount as credits. Small fractional values
 * (per-request usage) keep up to six decimals; balances stay compact.
 */
export function formatCredits(
  microCredits: number | null | undefined,
  locale = 'en-US',
  options: { signed?: boolean } = {},
): string {
  if (microCredits == null || !Number.isFinite(microCredits)) return '—';
  const credits = microCredits / MICRO_PER_CREDIT;
  const abs = Math.abs(credits);
  const maximumFractionDigits = abs === 0 ? 0 : abs < 1 ? 6 : abs < 100 ? 4 : 2;
  const formatter = new Intl.NumberFormat(locale, {
    minimumFractionDigits: 0,
    maximumFractionDigits,
    signDisplay: options.signed ? 'exceptZero' : 'auto',
  });
  return formatter.format(credits);
}

/** Production host of the Zylara site (the bare domain redirects to `www`). */
const ZYLARA_SITE_FALLBACK_BASE = 'https://www.zylara.dev';

/**
 * Locale prefix segment the Zylara site publishes for its console routes.
 * The site serves English unprefixed; `pt-BR` and `zh-CN` are prefixed.
 */
export function zylaraSiteLocale(language: string | undefined | null): string | null {
  const normalized = language?.trim();
  if (!normalized) return null;
  if (/^pt/i.test(normalized)) return 'pt-BR';
  if (/^zh/i.test(normalized)) return 'zh-CN';
  return null;
}

/**
 * Billing console URL on the Zylara site for the current interface language.
 * Prefers the backend-provided web origin (debug overrides included) and falls
 * back to the production site; the bare `zylara.dev` host is normalized to
 * `www.zylara.dev` so the browser lands on the console without a redirect.
 */
export interface ZylaraSiteStatus {
  webBaseUrl?: string | null;
  billingUrl?: string | null;
}

export function zylaraSiteBillingUrl(
  status: ZylaraSiteStatus | null | undefined,
  language: string | undefined | null,
): string {
  const candidate = status?.webBaseUrl?.trim() || status?.billingUrl?.trim();
  let url: URL;
  try {
    url = new URL(candidate || ZYLARA_SITE_FALLBACK_BASE);
  } catch {
    url = new URL(ZYLARA_SITE_FALLBACK_BASE);
  }
  if (url.hostname.toLowerCase() === 'zylara.dev') url.hostname = 'www.zylara.dev';
  const locale = zylaraSiteLocale(language);
  url.pathname = `${locale ? `/${locale}` : ''}/billing`;
  url.search = '';
  url.hash = '';
  return url.toString();
}

/** Formats a price in cents as USD (pack and monthly plan prices). */
export function formatUsdCents(cents: number | null | undefined, locale = 'en-US'): string {
  if (cents == null || !Number.isFinite(cents)) return '—';
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: cents % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(cents / 100);
}

/**
 * Parses a user-typed credit amount into integer micro-credits. Accepts
 * `12.34`, `12,34`, `1,234.56`, `1.234,56` and an optional `créditos`/`credits`
 * suffix. Returns `null` for invalid/empty/negative input.
 */
export function parseCreditsInputToMicros(raw: string): number | null {
  let value = raw
    .trim()
    .replace(/(créditos|creditos|credits)\s*$/i, '')
    .replace(/\s+/g, '');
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
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return null;
  const micros = Math.round(numeric * MICRO_PER_CREDIT);
  return Number.isSafeInteger(micros) ? micros : null;
}

/** Plain input value for a micro-credit amount (no grouping, no trailing zeros). */
export function microCreditsToInput(microCredits: number): string {
  return (microCredits / MICRO_PER_CREDIT).toFixed(6).replace(/\.?0+$/, '');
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
