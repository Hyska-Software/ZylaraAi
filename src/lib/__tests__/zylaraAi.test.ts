import { describe, expect, it } from 'vitest';
import {
  formatUsdMicros,
  hiddenZylaraModelKeys,
  parseUsdInputToMicros,
  totalUsageTokens,
  UPSTREAM_PROVIDER_OPTIONS,
  upstreamProviderLabel,
  usagePresetRange,
  ZYLARA_PROVIDER_ID,
} from '@/lib/zylaraAi';

describe('formatUsdMicros', () => {
  it('formats regular balances in USD with two decimals', () => {
    expect(formatUsdMicros(12_340_000, 'en-US')).toBe('$12.34');
    expect(formatUsdMicros(10_000_000, 'en-US')).toBe('$10.00');
    expect(formatUsdMicros(0, 'en-US')).toBe('$0.00');
    expect(formatUsdMicros(-1_500_000, 'en-US')).toBe('-$1.50');
  });

  it('shows micro-usage below one cent with six decimals', () => {
    expect(formatUsdMicros(200, 'en-US')).toBe('$0.000200');
    expect(formatUsdMicros(9_999, 'en-US')).toBe('$0.009999');
    expect(formatUsdMicros(10_000, 'en-US')).toBe('$0.01');
  });

  it('supports signed amounts, localized output and missing values', () => {
    const signed = formatUsdMicros(25_000_000, 'en-US', { signed: true });
    expect(signed.startsWith('+')).toBe(true);
    expect(signed).toContain('25.00');
    expect(formatUsdMicros(1_234_000, 'pt-BR')).toContain('1,23');
    expect(formatUsdMicros(1_234_000, 'pt-BR')).toContain('US$');
    expect(formatUsdMicros(null)).toBe('—');
    expect(formatUsdMicros(undefined)).toBe('—');
    expect(formatUsdMicros(Number.NaN)).toBe('—');
  });
});

describe('parseUsdInputToMicros', () => {
  it('accepts dot and comma decimal formats with optional currency symbol', () => {
    expect(parseUsdInputToMicros('12.34')).toBe(12_340_000);
    expect(parseUsdInputToMicros('12,34')).toBe(12_340_000);
    expect(parseUsdInputToMicros('1,234.56')).toBe(1_234_560_000);
    expect(parseUsdInputToMicros('1.234,56')).toBe(1_234_560_000);
    expect(parseUsdInputToMicros('US$ 25')).toBe(25_000_000);
    expect(parseUsdInputToMicros('$0.50')).toBe(500_000);
    expect(parseUsdInputToMicros('0')).toBe(0);
    expect(parseUsdInputToMicros('25,5')).toBe(25_500_000);
  });

  it('rounds extra fractional digits to micro-USD', () => {
    expect(parseUsdInputToMicros('0.0000004')).toBe(0);
    expect(parseUsdInputToMicros('0.0000006')).toBe(1);
    expect(parseUsdInputToMicros('0.1234567')).toBe(123_457);
  });

  it('rejects empty, negative, malformed and absurd values', () => {
    for (const raw of ['', '   ', '-1', 'abc', '1.2.3', '1e3', '10 USD', '$']) {
      expect(parseUsdInputToMicros(raw), raw).toBeNull();
    }
    expect(parseUsdInputToMicros('999999999999999999999')).toBeNull();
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
