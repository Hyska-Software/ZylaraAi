/** Shared WCAG contrast helpers for text over dynamic colors. */

export const CONTRAST_TEXT_LIGHT = '#FFFFFF';
export const CONTRAST_TEXT_DARK = '#111114';

/**
 * Dark text is only used when it reaches this contrast against the background.
 * Mid-tone and saturated fills (e.g. pink `#EB459E`) fall through to white.
 */
export const MIN_DARK_TEXT_CONTRAST = 6;

export const HEX_COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;

const FALLBACK_HEX = '#5865f2';

/** Accepts `#rgb` or `#rrggbb` (surrounding whitespace allowed); returns lowercase `#rrggbb`. */
export function normalizeHexColor(value: string | null | undefined): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  const short = /^#([0-9a-fA-F]{3})$/.exec(trimmed);
  if (short) {
    const [r, g, b] = short[1];
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
  }
  return HEX_COLOR_PATTERN.test(trimmed) ? trimmed.toLowerCase() : null;
}

export function hexToRgb(hex: string): [number, number, number] {
  const normalized = normalizeHexColor(hex) ?? FALLBACK_HEX;
  return [
    parseInt(normalized.slice(1, 3), 16),
    parseInt(normalized.slice(3, 5), 16),
    parseInt(normalized.slice(5, 7), 16),
  ];
}

export function relativeLuminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((value) => {
    const channel = value / 255;
    return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(first: number, second: number): number {
  const lighter = Math.max(first, second);
  const darker = Math.min(first, second);
  return (lighter + 0.05) / (darker + 0.05);
}

/**
 * Picks readable text ink for an arbitrary background color: dark `#111114`
 * only when it has at least `MIN_DARK_TEXT_CONTRAST` (6:1) contrast, otherwise
 * white `#FFFFFF`. Invalid colors use the neutral accent fallback.
 */
export function contrastTextColor(backgroundHex: string): string {
  const darkContrast = contrastRatio(
    relativeLuminance(backgroundHex),
    relativeLuminance(CONTRAST_TEXT_DARK),
  );
  return darkContrast >= MIN_DARK_TEXT_CONTRAST ? CONTRAST_TEXT_DARK : CONTRAST_TEXT_LIGHT;
}
