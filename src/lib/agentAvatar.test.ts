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
  type MascotAvatar,
  mascotColorHex,
  mascotFaceColorHex,
  mascotInkColor,
  mascotPalette,
  mascotSprite,
  mascotVariant,
  normalizeHexColor,
} from './agentAvatar';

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
    expect(AGENT_AVATAR_BODIES.length).toBe(30);
    expect(AGENT_AVATAR_EXPRESSIONS.length).toBe(30);
    expect(AGENT_AVATAR_COLORS.length).toBe(24);
  });

  it('keeps every color preset as a unique 6-digit hex', () => {
    for (const color of AGENT_AVATAR_COLORS) {
      expect(color.hex, color.value).toMatch(/^#[0-9A-F]{6}$/i);
      expect(color.labelKey).toBe(`avatarLabels.color.${color.value}`);
    }
    const hexes = AGENT_AVATAR_COLORS.map((color) => color.hex.toLowerCase());
    expect(new Set(hexes).size).toBe(hexes.length);
  });

  it('keeps every body mask on the 12×12 grid with valid cells', () => {
    for (const body of AGENT_AVATAR_BODIES) {
      expect(body.rows).toHaveLength(AGENT_AVATAR_GRID_SIZE);
      for (const row of body.rows) {
        expect(row).toHaveLength(AGENT_AVATAR_GRID_SIZE);
        expect(row).toMatch(/^[.#+-]+$/);
      }
    }
  });

  it('keeps every expression mask on the 8×5 grid with valid cells', () => {
    for (const expression of AGENT_AVATAR_EXPRESSIONS) {
      expect(expression.face).toHaveLength(AGENT_AVATAR_FACE_HEIGHT);
      for (const row of expression.face) {
        expect(row).toHaveLength(AGENT_AVATAR_FACE_WIDTH);
        expect(row).toMatch(/^[.o]+$/);
      }
    }
  });

  it('keeps the whole 8×5 face window opaque on every body', () => {
    for (const body of AGENT_AVATAR_BODIES) {
      for (let y = 0; y < AGENT_AVATAR_FACE_HEIGHT; y += 1) {
        for (let x = 0; x < AGENT_AVATAR_FACE_WIDTH; x += 1) {
          const cell =
            body.rows[y + AGENT_AVATAR_FACE_ANCHOR.y][x + AGENT_AVATAR_FACE_ANCHOR.x];
          expect(cell, `${body.value} at ${x},${y}`).not.toBe('.');
        }
      }
    }
  });

  it('anchors every expression ink cell on a solid body cell', () => {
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
    // Pixel-art face ink keeps the highest numeric contrast; text ink uses contrastTextColor.
    expect(mascotInkColor('#EB459E')).toBe('#111114');
  });

  it('uses faceColor when valid and falls back to contrast ink otherwise', () => {
    expect(mascotFaceColorHex({ ...DEFAULT_AGENT_AVATAR, faceColor: ' #0F8 ' })).toBe('#00ff88');
    expect(mascotFaceColorHex(DEFAULT_AGENT_AVATAR)).toBe('#FFFFFF');
    expect(mascotFaceColorHex({ ...DEFAULT_AGENT_AVATAR, color: 'yellow' })).toBe('#111114');
    expect(mascotFaceColorHex({ ...DEFAULT_AGENT_AVATAR, faceColor: 'nope' })).toBe('#FFFFFF');
  });

  it('clears faceColor in mascotVariant when set to undefined', () => {
    const custom: MascotAvatar = { ...DEFAULT_AGENT_AVATAR, faceColor: '#00c8ff' };
    expect(mascotVariant(custom, { faceColor: undefined })).not.toHaveProperty('faceColor');
    expect(mascotVariant(custom, { expression: 'happy' })).toMatchObject({
      faceColor: '#00c8ff',
    });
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

  it('uses the chosen faceColor for every face run', () => {
    const sprite = mascotSprite({
      ...DEFAULT_AGENT_AVATAR,
      faceColor: '#00c8ff',
    });
    expect(sprite.palette.ink).toBe('#00c8ff');
    expect(sprite.face.length).toBeGreaterThan(0);
    for (const run of sprite.face) {
      expect(run.fill).toBe('#00c8ff');
    }
    expect(sprite.body.every((bodyRun) => bodyRun.fill !== '#00c8ff')).toBe(true);
  });
});
