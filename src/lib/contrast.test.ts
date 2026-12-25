import { describe, expect, it } from 'vitest';

import { contrastTextColor, normalizeHexColor } from './contrast';

describe('contrastTextColor', () => {
  it('uses white when black does not reach the minimum contrast', () => {
    expect(contrastTextColor('#EB459E')).toBe('#FFFFFF');
    expect(contrastTextColor('#ED4245')).toBe('#FFFFFF');
    expect(contrastTextColor('#5865F2')).toBe('#FFFFFF');
    expect(contrastTextColor('#9B59B6')).toBe('#FFFFFF');
    expect(contrastTextColor('#000000')).toBe('#FFFFFF');
  });

  it('keeps dark ink on light fills where black reaches the contrast floor', () => {
    for (const color of [
      '#FEE75C',
      '#FAA81A',
      '#3BA55D',
      '#1ABC9C',
      '#2ECC71',
      '#FF7A5C',
      '#C7CCD1',
      '#F8FAFC',
      '#FFFFFF',
    ]) {
      expect(contrastTextColor(color), color).toBe('#111114');
    }
  });

  it('normalizes short hex and falls back to white for invalid colors', () => {
    expect(normalizeHexColor(' #58F ')).toBe('#5588ff');
    expect(contrastTextColor('#fff')).toBe('#111114');
    expect(contrastTextColor('not-a-color')).toBe('#FFFFFF');
  });
});
