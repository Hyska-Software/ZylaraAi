import { describe, expect, it } from 'vitest';

import {
  BASE_FONT_SCALE,
  FONT_SCALE_MAX_PERCENT,
  FONT_SCALE_MIN_PERCENT,
  percentToScale,
  scaleToPercent,
} from '@/lib/fontScale';

describe('fontScale', () => {
  it('treats 0.95 as the new 100%', () => {
    expect(BASE_FONT_SCALE).toBe(0.95);
    expect(scaleToPercent(0.95)).toBe(100);
    expect(percentToScale(100)).toBe(0.95);
  });

  it('converts every slider step without drifting on a round trip', () => {
    for (let percent = FONT_SCALE_MIN_PERCENT; percent <= FONT_SCALE_MAX_PERCENT; percent += 5) {
      expect(scaleToPercent(percentToScale(percent))).toBe(percent);
    }
    expect(percentToScale(105)).toBe(0.9975);
    expect(percentToScale(90)).toBe(0.855);
    expect(percentToScale(115)).toBe(1.0925);
  });

  it('keeps legacy out-of-range values inside the slider domain', () => {
    expect(scaleToPercent(0.85)).toBe(FONT_SCALE_MIN_PERCENT);
    expect(scaleToPercent(1.3)).toBe(FONT_SCALE_MAX_PERCENT);
    expect(scaleToPercent(Number.NaN)).toBe(100);
    expect(percentToScale(Number.NaN)).toBe(BASE_FONT_SCALE);
  });
});
