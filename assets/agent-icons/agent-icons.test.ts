import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import {
  AGENT_AVATAR_BODIES,
  AGENT_AVATAR_COLORS,
  AGENT_AVATAR_EXPRESSIONS,
  AGENT_AVATAR_FACE_ANCHOR,
  AGENT_AVATAR_FACE_HEIGHT,
  AGENT_AVATAR_FACE_WIDTH,
  AGENT_AVATAR_GRID_SIZE,
  mascotSprite,
  type MascotAvatar,
} from '@/lib/agentAvatar';
import {
  AGENT_ICONS,
  buildIconSvg,
  buildPreviewSvg,
  buildReadme,
  loadAvatarEngine,
} from './generate.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const engine = loadAvatarEngine();

interface IconSpec {
  file: string;
  name: string;
  role: string;
  body: string;
  expression: string;
  color: string;
}

interface RectRun {
  x: number;
  y: number;
  width: number;
  fill: string;
}

const icons = AGENT_ICONS as IconSpec[];

function readAsset(name: string): string {
  return readFileSync(path.join(HERE, name), 'utf8');
}

function svgRuns(svg: string): RectRun[] {
  const runs: RectRun[] = [];
  const groupPattern = /<g data-part="[a-z]+" fill="(#[0-9a-f]{6})">([\s\S]*?)<\/g>/g;
  for (const [, fill, body] of svg.matchAll(groupPattern)) {
    for (const rect of body.matchAll(/<rect x="(\d+)" y="(\d+)" width="(\d+)" height="1"\/>/g)) {
      runs.push({ x: Number(rect[1]), y: Number(rect[2]), width: Number(rect[3]), fill });
    }
  }
  return runs;
}

function normalize(runs: RectRun[]): string[] {
  return runs
    .map((run) => `${run.x},${run.y},${run.width},${run.fill.toLowerCase()}`)
    .sort();
}

describe('agent icon set', () => {
  it('ships at least ten distinct icons backed by the Agents layout catalogs', () => {
    expect(icons.length).toBeGreaterThanOrEqual(10);
    expect(new Set(icons.map((icon) => icon.file)).size).toBe(icons.length);
    expect(
      new Set(icons.map((icon) => `${icon.body}:${icon.expression}:${icon.color}`)).size,
    ).toBe(icons.length);
    for (const icon of icons) {
      expect(engine.bodies.has(icon.body), `${icon.file}: body`).toBe(true);
      expect(engine.expressions.has(icon.expression), `${icon.file}: expression`).toBe(true);
      expect(engine.colors.has(icon.color), `${icon.file}: color`).toBe(true);
    }
  });

  it('parses the same grid, face anchor and catalogs as the renderer', () => {
    expect(engine.gridSize).toBe(AGENT_AVATAR_GRID_SIZE);
    expect(engine.faceWidth).toBe(AGENT_AVATAR_FACE_WIDTH);
    expect(engine.faceHeight).toBe(AGENT_AVATAR_FACE_HEIGHT);
    expect(engine.faceAnchor).toEqual(AGENT_AVATAR_FACE_ANCHOR);
    expect([...engine.bodies.entries()]).toEqual(
      AGENT_AVATAR_BODIES.map((body) => [body.value, [...body.rows]]),
    );
    expect([...engine.expressions.entries()]).toEqual(
      AGENT_AVATAR_EXPRESSIONS.map((expression) => [expression.value, [...expression.face]]),
    );
    expect([...engine.colors.entries()]).toEqual(
      AGENT_AVATAR_COLORS.map((color) => [color.value, color.hex]),
    );
  });

  it('renders exactly the same pixels as mascotSprite() for every icon', () => {
    for (const icon of icons) {
      const sprite = mascotSprite({
        body: icon.body as MascotAvatar['body'],
        expression: icon.expression as MascotAvatar['expression'],
        color: icon.color as MascotAvatar['color'],
      });
      const expected: RectRun[] = [...sprite.body, ...sprite.face].map((run) => ({
        x: run.x,
        y: run.y,
        width: run.width,
        fill: run.fill,
      }));
      const svg = readAsset(`${icon.file}.svg`);
      expect(normalize(svgRuns(svg)), icon.file).toEqual(normalize(expected));
      expect(engine.sprite(icon).palette.ink.toLowerCase(), `${icon.file}: ink`).toBe(
        sprite.palette.ink.toLowerCase(),
      );
    }
  });

  it('keeps every icon on the transparent 12x12 crisp-edges mascot template', () => {
    for (const icon of icons) {
      const svg = readAsset(`${icon.file}.svg`);
      expect(svg, icon.file).toMatch(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
      expect(svg, icon.file).toContain(
        `viewBox="0 0 ${AGENT_AVATAR_GRID_SIZE} ${AGENT_AVATAR_GRID_SIZE}"`,
      );
      expect(svg, icon.file).toContain('shape-rendering="crispEdges"');
      expect(svg, icon.file).toContain(`data-agent-icon="${icon.file}"`);
      expect(svg, icon.file).toContain(`data-body="${icon.body}"`);
      expect(svg, icon.file).toContain(`data-expression="${icon.expression}"`);
      expect(svg, icon.file).toContain(`data-color="${icon.color}"`);
      expect(svg, icon.file).not.toContain('<image');
      expect(svgRuns(svg).length, icon.file).toBeGreaterThan(0);
    }
  });

  it('keeps every generated asset in sync with generate.mjs', () => {
    for (const icon of icons) {
      expect(readAsset(`${icon.file}.svg`), icon.file).toBe(buildIconSvg(icon, engine));
    }
    expect(readAsset('preview.svg')).toBe(buildPreviewSvg(engine));
    expect(readAsset('README.md')).toBe(buildReadme(engine));
  });

  it('lists every icon in the preview contact sheet', () => {
    const preview = readAsset('preview.svg');
    for (const icon of icons) {
      expect(preview, icon.file).toContain(`data-icon="${icon.file}"`);
      expect(preview, icon.file).toContain(`>${icon.name}</text>`);
    }
  });
});
