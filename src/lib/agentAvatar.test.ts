import { describe, expect, it } from 'vitest';

import {
  AGENT_AVATAR_BODIES,
  AGENT_AVATAR_COLORS,
  AGENT_AVATAR_EXPRESSIONS,
  AGENT_AVATAR_FACE_ANCHOR,
  AGENT_AVATAR_FACE_HEIGHT,
  AGENT_AVATAR_FACE_WIDTH,
  AGENT_AVATAR_GRID_SIZE,
  DEFAULT_AGENT_AVATAR,
  MASCOT_INK_DARK,
  MASCOT_INK_LIGHT,
  type MascotAvatar,
  mascotColorHex,
  mascotInkColor,
  mascotPalette,
  mascotSprite,
  normalizeHexColor,
} from './agentAvatar';

const TEST_COLOR_HEXES = [...AGENT_AVATAR_COLORS.map((color) => color.hex), '#ffffff', '#000000'];

function relativeLuminance(hex: string): number {
  const normalized = normalizeHexColor(hex)!;
  const [r, g, b] = [1, 3, 5].map((offset) => {
    const channel = parseInt(normalized.slice(offset, offset + 2), 16) / 255;
    return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(first: number, second: number): number {
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
}

describe('agentAvatar pixel grids', () => {
  it('has unique ids and truthful labels', () => {
    expect(new Set(AGENT_AVATAR_BODIES.map((b) => b.value)).size).toBe(
      AGENT_AVATAR_BODIES.length,
    );
    expect(new Set(AGENT_AVATAR_EXPRESSIONS.map((e) => e.value)).size).toBe(
      AGENT_AVATAR_EXPRESSIONS.length,
    );
    expect(new Set(AGENT_AVATAR_COLORS.map((c) => c.value)).size).toBe(
      AGENT_AVATAR_COLORS.length,
    );
    expect(AGENT_AVATAR_BODIES.length).toBe(20);
    expect(AGENT_AVATAR_EXPRESSIONS.length).toBe(20);
    expect(AGENT_AVATAR_COLORS.length).toBe(12);
  });

  it('uses a 36×36 sprite grid with a 24×15 face mask anchored at 6,12', () => {
    expect(AGENT_AVATAR_GRID_SIZE).toBe(36);
    expect(AGENT_AVATAR_FACE_WIDTH).toBe(24);
    expect(AGENT_AVATAR_FACE_HEIGHT).toBe(15);
    expect(AGENT_AVATAR_FACE_ANCHOR).toEqual({ x: 6, y: 12 });
  });

  it('keeps every body mask on the 36×36 grid with valid, distinct cells', () => {
    const masks = new Set<string>();
    for (const body of AGENT_AVATAR_BODIES) {
      expect(body.rows).toHaveLength(AGENT_AVATAR_GRID_SIZE);
      for (const row of body.rows) {
        expect(row).toHaveLength(AGENT_AVATAR_GRID_SIZE);
        expect(row).toMatch(/^[.#+-]+$/);
      }
      expect(body.rows.some((row) => row.includes('#'))).toBe(true);
      masks.add(body.rows.join('\n'));
    }
    expect(masks.size).toBe(AGENT_AVATAR_BODIES.length);
  });

  it('keeps every expression mask on the 24×15 grid with valid, distinct cells', () => {
    const masks = new Set<string>();
    for (const expression of AGENT_AVATAR_EXPRESSIONS) {
      expect(expression.face).toHaveLength(AGENT_AVATAR_FACE_HEIGHT);
      for (const row of expression.face) {
        expect(row).toHaveLength(AGENT_AVATAR_FACE_WIDTH);
        expect(row).toMatch(/^[.o]+$/);
      }
      expect(expression.face.some((row) => row.includes('o'))).toBe(true);
      masks.add(expression.face.join('\n'));
    }
    expect(masks.size).toBe(AGENT_AVATAR_EXPRESSIONS.length);
  });

  it('anchors every expression ink cell on a solid body cell for every pair', () => {
    for (const body of AGENT_AVATAR_BODIES) {
      for (const expression of AGENT_AVATAR_EXPRESSIONS) {
        for (let y = 0; y < AGENT_AVATAR_FACE_HEIGHT; y += 1) {
          for (let x = 0; x < AGENT_AVATAR_FACE_WIDTH; x += 1) {
            if (expression.face[y][x] !== 'o') continue;
            const cell =
              body.rows[y + AGENT_AVATAR_FACE_ANCHOR.y][x + AGENT_AVATAR_FACE_ANCHOR.x];
            expect(cell, `${body.value}/${expression.value} at ${x},${y}`).not.toBe('.');
          }
        }
      }
    }
  });
});

describe('agentAvatar colors', () => {
  it('normalizes hex colors and rejects invalid values', () => {
    expect(normalizeHexColor('#58F')).toBe('#5588ff');
    expect(normalizeHexColor(' #5865F2 ')).toBe('#5865f2');
    expect(normalizeHexColor('#00c8ff')).toBe('#00c8ff');
    expect(normalizeHexColor('')).toBeNull();
    expect(normalizeHexColor('#12345')).toBeNull();
    expect(normalizeHexColor('5865F2')).toBeNull();
    expect(normalizeHexColor('#GGGGGG')).toBeNull();
    expect(normalizeHexColor('blue')).toBeNull();
  });

  it('prefers a valid custom color over the preset', () => {
    const avatar: Pick<MascotAvatar, 'color' | 'colorCustom'> = {
      color: 'red',
      colorCustom: ' #0Af ',
    };
    expect(mascotColorHex(avatar)).toBe('#00aaff');
    expect(mascotColorHex({ color: 'red', colorCustom: 'nope' })).toBe('#ED4245');
    expect(mascotColorHex({ color: 'red' })).toBe('#ED4245');
  });

  it('picks contrasting ink for dark and light bodies', () => {
    expect(mascotInkColor('#5865F2')).toBe('#FFFFFF');
    expect(mascotInkColor('#000000')).toBe('#FFFFFF');
    expect(mascotInkColor('#FEE75C')).toBe('#111114');
    expect(mascotInkColor('#FFFFFF')).toBe('#111114');
  });

  it('derives highlight and shade from the base color', () => {
    const blue = mascotPalette('#5865F2');
    expect(blue.base).toBe('#5865f2');
    expect(blue.highlight).not.toBe(blue.base);
    expect(blue.shade).not.toBe(blue.base);
    expect(blue.ink).toBe('#FFFFFF');
  });

  it('emits run-length merged rects for body and shifted face ink', () => {
    const sprite = mascotSprite({
      ...DEFAULT_AGENT_AVATAR,
      colorCustom: '#123456',
    });
    expect(sprite.palette.base).toBe('#123456');
    expect(sprite.body.length).toBeGreaterThan(0);
    expect(sprite.face.length).toBeGreaterThan(0);
    for (const run of sprite.body) {
      expect(run.width).toBeGreaterThan(0);
      expect(run.y).toBeGreaterThanOrEqual(0);
      expect(run.y).toBeLessThan(AGENT_AVATAR_GRID_SIZE);
      expect(run.x + run.width).toBeLessThanOrEqual(AGENT_AVATAR_GRID_SIZE);
    }
    for (const run of sprite.face) {
      expect(run.x).toBeGreaterThanOrEqual(AGENT_AVATAR_FACE_ANCHOR.x);
      expect(run.y).toBeGreaterThanOrEqual(AGENT_AVATAR_FACE_ANCHOR.y);
      expect(run.fill).toBe(sprite.palette.ink);
      expect(sprite.body.every((bodyRun) => bodyRun.fill !== run.fill)).toBe(true);
    }
  });

  it('emits valid in-grid sprites for every body and expression pair', () => {
    for (const body of AGENT_AVATAR_BODIES) {
      for (const expression of AGENT_AVATAR_EXPRESSIONS) {
        const key = `${body.value}/${expression.value}`;
        const sprite = mascotSprite({
          ...DEFAULT_AGENT_AVATAR,
          body: body.value,
          expression: expression.value,
        });
        expect(sprite.body.length, key).toBeGreaterThan(0);
        expect(sprite.face.length, key).toBeGreaterThan(0);
        for (const run of [...sprite.body, ...sprite.face]) {
          expect(run.width, key).toBeGreaterThan(0);
          expect(run.x, key).toBeGreaterThanOrEqual(0);
          expect(run.y, key).toBeGreaterThanOrEqual(0);
          expect(run.x + run.width, key).toBeLessThanOrEqual(AGENT_AVATAR_GRID_SIZE);
          expect(run.y + 1, key).toBeLessThanOrEqual(AGENT_AVATAR_GRID_SIZE);
        }
        expect(sprite.face.every((run) => run.fill === sprite.palette.ink), key).toBe(true);
        expect(sprite.face.every((run) => run.x >= AGENT_AVATAR_FACE_ANCHOR.x), key).toBe(true);
        expect(sprite.face.every((run) => run.y >= AGENT_AVATAR_FACE_ANCHOR.y), key).toBe(true);
      }
    }
  });

  it('applies every preset and custom color and keeps readable contrast', () => {
    for (const hex of TEST_COLOR_HEXES) {
      const normalized = normalizeHexColor(hex)!;
      const palette = mascotPalette(hex);
      expect(palette.base).toBe(normalized);
      expect(palette.ink).toBe(mascotInkColor(hex));
      expect([MASCOT_INK_LIGHT, MASCOT_INK_DARK]).toContain(palette.ink);
      const otherInk = palette.ink === MASCOT_INK_LIGHT ? MASCOT_INK_DARK : MASCOT_INK_LIGHT;
      expect(
        contrastRatio(relativeLuminance(palette.ink), relativeLuminance(normalized)),
      ).toBeGreaterThanOrEqual(
        contrastRatio(relativeLuminance(otherInk), relativeLuminance(normalized)) - 1e-9,
      );

      const sprite = mascotSprite({ ...DEFAULT_AGENT_AVATAR, colorCustom: hex });
      const bodyFills = new Set(sprite.body.map((run) => run.fill));
      expect(bodyFills.has(palette.base)).toBe(true);
      for (const fill of bodyFills) {
        expect([palette.base, palette.highlight, palette.shade]).toContain(fill);
      }
      expect(sprite.face.every((run) => run.fill === palette.ink)).toBe(true);
    }
  });
});
