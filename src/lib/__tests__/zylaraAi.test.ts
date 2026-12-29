import { describe, expect, it } from 'vitest';
import {
  formatCredits,
  formatUsdCents,
  hiddenZylaraModelKeys,
  microCreditsToInput,
  parseCreditsInputToMicros,
  totalUsageTokens,
  UPSTREAM_PROVIDER_OPTIONS,
  upstreamProviderLabel,
  usagePresetRange,
  ZYLARA_PROVIDER_ID,
  zylaraSiteBillingUrl,
  zylaraSiteLocale,
} from '@/lib/zylaraAi';

describe('formatCredits', () => {
  it('formats whole balances without decimals and fractional usage precisely', () => {
    expect(formatCredits(8_000_000_000, 'en-US')).toBe('8,000');
    expect(formatCredits(8_000_000_000, 'pt-BR')).toBe('8.000');
    expect(formatCredits(0, 'en-US')).toBe('0');
    expect(formatCredits(215_054, 'en-US')).toBe('0.215054');
    expect(formatCredits(32_258_065, 'en-US')).toBe('32.2581');
    expect(formatCredits(-1_500_000_000, 'en-US')).toBe('-1,500');
  });

  it('supports signed amounts and missing values', () => {
    const signed = formatCredits(25_000_000_000, 'en-US', { signed: true });
    expect(signed.startsWith('+')).toBe(true);
    expect(signed).toContain('25,000');
    expect(formatCredits(null)).toBe('—');
    expect(formatCredits(undefined)).toBe('—');
    expect(formatCredits(Number.NaN)).toBe('—');
  });
});

describe('formatUsdCents', () => {
  it('formats pack prices in USD, omitting cents when zero', () => {
    expect(formatUsdCents(1000, 'en-US')).toBe('$10');
    expect(formatUsdCents(1050, 'en-US')).toBe('$10.50');
    expect(formatUsdCents(null)).toBe('—');
  });
});

describe('parseCreditsInputToMicros', () => {
  it('accepts dot and comma decimal formats with optional credit suffix', () => {
    expect(parseCreditsInputToMicros('12.34')).toBe(12_340_000);
    expect(parseCreditsInputToMicros('12,34')).toBe(12_340_000);
    expect(parseCreditsInputToMicros('1,234.56')).toBe(1_234_560_000);
    expect(parseCreditsInputToMicros('1.234,56')).toBe(1_234_560_000);
    expect(parseCreditsInputToMicros('2500 créditos')).toBe(2_500_000_000);
    expect(parseCreditsInputToMicros('2500 credits')).toBe(2_500_000_000);
    expect(parseCreditsInputToMicros('0')).toBe(0);
    expect(parseCreditsInputToMicros('25,5')).toBe(25_500_000);
  });

  it('rounds extra fractional digits to micro-credits', () => {
    expect(parseCreditsInputToMicros('0.0000004')).toBe(0);
    expect(parseCreditsInputToMicros('0.0000006')).toBe(1);
    expect(parseCreditsInputToMicros('0.1234567')).toBe(123_457);
  });

  it('rejects empty, negative, malformed and absurd values', () => {
    for (const raw of ['', '   ', '-1', 'abc', '1.2.3', '1e3', '10 USD', '$']) {
      expect(parseCreditsInputToMicros(raw), raw).toBeNull();
    }
    expect(parseCreditsInputToMicros('999999999999999999999')).toBeNull();
  });

  it('round-trips with microCreditsToInput', () => {
    expect(microCreditsToInput(2_500_000_000)).toBe('2500');
    expect(microCreditsToInput(12_340_000)).toBe('12.34');
  });
});

describe('hiddenZylaraModelKeys', () => {
  it('maps disabled ZylaraAI models to provider:model keys', () => {
    const hidden = hiddenZylaraModelKeys(['claude-x', ' gpt-y ', ''], null);
    expect([...hidden]).toEqual([
      `${ZYLARA_PROVIDER_ID}:claude-x`,
      `${ZYLARA_PROVIDER_ID}:gpt-y`,
    ]);
  });

  it('never hides the current ZylaraAI selection', () => {
    const hidden = hiddenZylaraModelKeys(['claude-x', 'gpt-y'], {
      providerId: 'zylara-ai',
      modelId: 'gpt-y',
    });
    expect(hidden.has('zylara-ai:gpt-y')).toBe(false);
    expect(hidden.has('zylara-ai:claude-x')).toBe(true);
    // A selection on another provider does not exempt ZylaraAI ids.
    const other = hiddenZylaraModelKeys(['gpt-y'], {
      providerId: 'opencode-go',
      modelId: 'gpt-y',
    });
    expect(other.has('zylara-ai:gpt-y')).toBe(true);
    expect(hiddenZylaraModelKeys(undefined, null).size).toBe(0);
  });
});

describe('usage helpers', () => {
  it('derives the preset lower bound from the reference date', () => {
    const now = new Date('2026-12-23T12:00:00.000Z');
    expect(usagePresetRange('7d', now).from).toBe('2026-12-16T12:00:00.000Z');
    expect(usagePresetRange('30d', now).from).toBe('2026-11-23T12:00:00.000Z');
    expect(usagePresetRange('90d', now).from).toBe('2026-09-24T12:00:00.000Z');
    expect(usagePresetRange('all', now)).toEqual({});
  });

  it('labels upstream providers and totals tokens', () => {
    expect(upstreamProviderLabel('openai')).toBe('OpenAI');
    expect(upstreamProviderLabel('anthropic')).toBe('Anthropic');
    expect(upstreamProviderLabel('deepseek')).toBe('DeepSeek');
    expect(upstreamProviderLabel('moonshot')).toBe('Moonshot (Kimi)');
    expect(upstreamProviderLabel('unknown')).toBe('unknown');
    expect(upstreamProviderLabel(null)).toBe('—');
    expect(UPSTREAM_PROVIDER_OPTIONS).toContain('google');
    expect(
      totalUsageTokens({
        inputTokens: 100,
        cacheReadTokens: 20,
        cacheWriteTokens: 30,
        outputTokens: 40,
      }),
    ).toBe(190);
  });
});

describe('zylaraSiteLocale', () => {
  it('maps only the locales the site console publishes with a prefix', () => {
    expect(zylaraSiteLocale('pt-BR')).toBe('pt-BR');
    expect(zylaraSiteLocale('pt')).toBe('pt-BR');
    expect(zylaraSiteLocale('zh-CN')).toBe('zh-CN');
    expect(zylaraSiteLocale('en')).toBeNull();
    expect(zylaraSiteLocale('es')).toBeNull();
    expect(zylaraSiteLocale('fr')).toBeNull();
    expect(zylaraSiteLocale('ru')).toBeNull();
    expect(zylaraSiteLocale(undefined)).toBeNull();
  });
});

describe('zylaraSiteBillingUrl', () => {
  const production = {
    webBaseUrl: 'https://zylara.dev',
    billingUrl: 'https://zylara.dev/billing',
  };

  it('builds the localized console URL on the www host', () => {
    expect(zylaraSiteBillingUrl(production, 'pt-BR')).toBe(
      'https://www.zylara.dev/pt-BR/billing',
    );
    expect(zylaraSiteBillingUrl(production, 'zh-CN')).toBe(
      'https://www.zylara.dev/zh-CN/billing',
    );
    expect(zylaraSiteBillingUrl(production, 'en')).toBe('https://www.zylara.dev/billing');
    expect(zylaraSiteBillingUrl(production, 'es')).toBe('https://www.zylara.dev/billing');
  });

  it('keeps a debug web origin and ignores query/hash', () => {
    expect(
      zylaraSiteBillingUrl(
        { webBaseUrl: 'http://localhost:3000/?x=1#top', billingUrl: null },
        'pt-BR',
      ),
    ).toBe('http://localhost:3000/pt-BR/billing');
  });

  it('falls back to the billing URL or the production host', () => {
    expect(
      zylaraSiteBillingUrl({ webBaseUrl: '', billingUrl: 'https://zylara.dev/billing' }, 'pt-BR'),
    ).toBe('https://www.zylara.dev/pt-BR/billing');
    expect(zylaraSiteBillingUrl(null, 'pt-BR')).toBe('https://www.zylara.dev/pt-BR/billing');
    expect(zylaraSiteBillingUrl(undefined, 'en')).toBe('https://www.zylara.dev/billing');
  });
});
