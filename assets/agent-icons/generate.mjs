#!/usr/bin/env node
/**
 * Generates the standalone agent icon set in `assets/agent-icons/`.
 *
 * Source of truth: the Agents layout avatar engine in `src/lib/agentAvatar.ts`
 * (12×12 pixel grid, body masks, 8×5 face masks, color presets, contrast ink)
 * and `src/lib/contrast.ts` (ink constants). The script parses those arrays so
 * the generated SVGs keep the exact palette derivation of the layout:
 *
 *   #  base       -> preset hex (normalized lowercase)
 *   +  highlight  -> base mixed 34% toward white
 *   -  shade      -> base mixed 24% toward black
 *   o  face ink   -> higher-contrast of CONTRAST_TEXT_LIGHT / CONTRAST_TEXT_DARK
 *
 * Usage:
 *   node assets/agent-icons/generate.mjs            write icons, preview.svg, README.md
 *   node assets/agent-icons/generate.mjs --check    exit 1 when a file is out of date
 *   node assets/agent-icons/generate.mjs --ascii    print every sprite in the terminal
 */

import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
const AVATAR_SOURCE_FILE = path.join(ROOT, 'src', 'lib', 'agentAvatar.ts');
const CONTRAST_SOURCE_FILE = path.join(ROOT, 'src', 'lib', 'contrast.ts');

/** Intrinsic SVG size in px: the 12-cell grid at 8 px per cell. */
const ICON_SIZE = 96;

/**
 * Icon catalog. The first eight entries mirror the built-in agent templates in
 * `src/lib/agentTemplates.ts`; the rest are additional archetypes built from
 * the same body / expression / color catalogs.
 */
export const AGENT_ICONS = [
  { file: 'assistant', name: 'Assistant', role: 'General assistant', body: 'mascot', expression: 'neutral', color: 'blue' },
  { file: 'researcher', name: 'Researcher', role: 'Researcher', body: 'circle', expression: 'happy', color: 'teal' },
  { file: 'engineer', name: 'Engineer', role: 'Engineer', body: 'rounded', expression: 'smug', color: 'purple' },
  { file: 'reviewer', name: 'Reviewer', role: 'Technical reviewer', body: 'diamond', expression: 'neutral', color: 'orange' },
  { file: 'writer', name: 'Writer', role: 'Writer', body: 'drop', expression: 'happy', color: 'pink' },
  { file: 'ops', name: 'Operations', role: 'Operations analyst', body: 'hex', expression: 'neutral', color: 'green' },
  { file: 'analyst', name: 'Analyst', role: 'Data analyst', body: 'blob', expression: 'sleepy', color: 'yellow' },
  { file: 'support', name: 'Support', role: 'Support agent', body: 'bubble', expression: 'grin', color: 'coral' },
  { file: 'designer', name: 'Designer', role: 'Visual designer', body: 'flower', expression: 'excited', color: 'magenta' },
  { file: 'translator', name: 'Translator', role: 'Translator', body: 'capsule', expression: 'curious', color: 'sky' },
  { file: 'guardian', name: 'Guardian', role: 'Security guardian', body: 'shield', expression: 'determined', color: 'indigo' },
  { file: 'mentor', name: 'Mentor', role: 'Mentor', body: 'sun', expression: 'laughing', color: 'amber' },
  { file: 'planner', name: 'Planner', role: 'Planner', body: 'crown', expression: 'cool', color: 'lavender' },
  { file: 'coder', name: 'Coder', role: 'Automation coder', body: 'robot', expression: 'goofy', color: 'emerald' },
  { file: 'scout', name: 'Scout', role: 'Discovery and monitoring', body: 'comet', expression: 'starstruck', color: 'crimson' },
  { file: 'companion', name: 'Companion', role: 'Everyday companion', body: 'heart', expression: 'love', color: 'rose' },
  { file: 'architect', name: 'Architect', role: 'System architecture', body: 'square', expression: 'neutral', color: 'navy' },
  { file: 'cloud', name: 'Cloud', role: 'Cloud infrastructure', body: 'cloud', expression: 'cool', color: 'gray' },
  { file: 'coach', name: 'Coach', role: 'Growth coach', body: 'leaf', expression: 'wink', color: 'mint' },
  { file: 'responder', name: 'Responder', role: 'Incident responder', body: 'flame', expression: 'determined', color: 'red' },
  { file: 'archivist', name: 'Archivist', role: 'Memory keeper', body: 'ghost', expression: 'neutral', color: 'silver' },
  { file: 'diver', name: 'Diver', role: 'Deep research', body: 'fish', expression: 'curious', color: 'slate' },
  { file: 'challenger', name: 'Challenger', role: 'Red team and critique', body: 'cactus', expression: 'skeptical', color: 'lime' },
  { file: 'concierge', name: 'Concierge', role: 'Front desk and triage', body: 'cat', expression: 'wink', color: 'brown' },
  { file: 'launcher', name: 'Launcher', role: 'Release manager', body: 'rocket', expression: 'excited', color: 'indigo' },
  { file: 'explorer', name: 'Explorer', role: 'Exploration guide', body: 'planet', expression: 'starstruck', color: 'amber' },
];

/* -------------------------------------------------------------------------- */
/* Agents layout avatar engine (mirrors src/lib/agentAvatar.ts + contrast.ts)  */
/* -------------------------------------------------------------------------- */

function capture(source, pattern, label) {
  const match = pattern.exec(source);
  if (!match) {
    throw new Error(`[agent-icons] Could not parse ${label} from the Agents layout source.`);
  }
  return match;
}

function sliceBetween(source, startMarker, endMarker, label) {
  const start = source.indexOf(startMarker);
  const end = source.indexOf(endMarker, start + startMarker.length);
  if (start < 0 || end < 0) {
    throw new Error(`[agent-icons] Could not locate ${label} in the Agents layout source.`);
  }
  return source.slice(start, end);
}

function validateGrid(rows, { width, height, allowed, label }) {
  if (rows.length !== height) {
    throw new Error(`[agent-icons] ${label} must have ${height} rows.`);
  }
  for (const row of rows) {
    if (row.length !== width) {
      throw new Error(`[agent-icons] ${label} rows must have ${width} cells.`);
    }
    if ([...row].some((cell) => !allowed.includes(cell))) {
      throw new Error(`[agent-icons] ${label} has invalid cells: "${row}".`);
    }
  }
}

function normalizeHex(value) {
  return typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value.trim())
    ? value.trim().toLowerCase()
    : null;
}

function hexToRgb(hex) {
  const normalized = normalizeHex(hex);
  if (!normalized) throw new Error(`[agent-icons] Invalid hex color "${hex}".`);
  return [1, 3, 5].map((offset) => parseInt(normalized.slice(offset, offset + 2), 16));
}

function rgbToHex(r, g, b) {
  const channel = (value) =>
    Math.max(0, Math.min(255, Math.round(value)))
      .toString(16)
      .padStart(2, '0');
  return `#${channel(r)}${channel(g)}${channel(b)}`;
}

function mixChannel(from, to, amount) {
  return from + (to - from) * amount;
}

function relativeLuminance(hex) {
  const [r, g, b] = hexToRgb(hex).map((value) => {
    const channel = value / 255;
    return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(first, second) {
  const lighter = Math.max(first, second);
  const darker = Math.min(first, second);
  return (lighter + 0.05) / (darker + 0.05);
}

function gridRuns(rows, fillFor) {
  const runs = [];
  rows.forEach((row, y) => {
    let x = 0;
    while (x < row.length) {
      const fill = fillFor(row[x]);
      if (!fill) {
        x += 1;
        continue;
      }
      let end = x + 1;
      while (end < row.length && fillFor(row[end]) === fill) end += 1;
      runs.push({ x, y, width: end - x, fill });
      x = end;
    }
  });
  return runs;
}

/**
 * Reads grid, face anchor, bodies, expressions, color presets and ink constants
 * from the Agents layout source and exposes the same palette/sprite math.
 */
export function loadAvatarEngine() {
  const avatarSource = readFileSync(AVATAR_SOURCE_FILE, 'utf8');
  const contrastSource = readFileSync(CONTRAST_SOURCE_FILE, 'utf8');

  const gridSize = Number(
    capture(avatarSource, /export const AGENT_AVATAR_GRID_SIZE = (\d+);/, 'AGENT_AVATAR_GRID_SIZE')[1],
  );
  const faceWidth = Number(
    capture(avatarSource, /export const AGENT_AVATAR_FACE_WIDTH = (\d+);/, 'AGENT_AVATAR_FACE_WIDTH')[1],
  );
  const faceHeight = Number(
    capture(avatarSource, /export const AGENT_AVATAR_FACE_HEIGHT = (\d+);/, 'AGENT_AVATAR_FACE_HEIGHT')[1],
  );
  const anchorMatch = capture(
    avatarSource,
    /export const AGENT_AVATAR_FACE_ANCHOR = \{ x: (\d+), y: (\d+) \} as const;/,
    'AGENT_AVATAR_FACE_ANCHOR',
  );
  const faceAnchor = { x: Number(anchorMatch[1]), y: Number(anchorMatch[2]) };
  const inkLight = capture(
    contrastSource,
    /export const CONTRAST_TEXT_LIGHT = '(#[0-9a-fA-F]{6})';/,
    'CONTRAST_TEXT_LIGHT',
  )[1].toLowerCase();
  const inkDark = capture(
    contrastSource,
    /export const CONTRAST_TEXT_DARK = '(#[0-9a-fA-F]{6})';/,
    'CONTRAST_TEXT_DARK',
  )[1].toLowerCase();

  const bodiesBlock = sliceBetween(
    avatarSource,
    'export const AGENT_AVATAR_BODIES',
    'export const AGENT_AVATAR_EXPRESSIONS',
    'AGENT_AVATAR_BODIES',
  );
  const bodies = new Map();
  for (const match of bodiesBlock.matchAll(
    /\{\s*value: '([a-z0-9]+)',\s*labelKey: '[^']+',\s*rows: \[([\s\S]*?)\],\s*\}/g,
  )) {
    const rows = [...match[2].matchAll(/'([^']*)'/g)].map((entry) => entry[1]);
    validateGrid(rows, {
      width: gridSize,
      height: gridSize,
      allowed: '.#+-',
      label: `body "${match[1]}"`,
    });
    bodies.set(match[1], rows);
  }
  if (bodies.size === 0) {
    throw new Error('[agent-icons] No bodies parsed from AGENT_AVATAR_BODIES.');
  }

  const expressionsBlock = sliceBetween(
    avatarSource,
    'export const AGENT_AVATAR_EXPRESSIONS',
    'export const DEFAULT_AGENT_AVATAR',
    'AGENT_AVATAR_EXPRESSIONS',
  );
  const expressions = new Map();
  for (const match of expressionsBlock.matchAll(
    /\{\s*value: '([a-z0-9]+)',\s*labelKey: '[^']+',\s*face: \[([\s\S]*?)\],\s*\}/g,
  )) {
    const face = [...match[2].matchAll(/'([^']*)'/g)].map((entry) => entry[1]);
    validateGrid(face, {
      width: faceWidth,
      height: faceHeight,
      allowed: '.o',
      label: `expression "${match[1]}"`,
    });
    expressions.set(match[1], face);
  }
  if (expressions.size === 0) {
    throw new Error('[agent-icons] No expressions parsed from AGENT_AVATAR_EXPRESSIONS.');
  }

  const colorsBlock = sliceBetween(
    avatarSource,
    'export const AGENT_AVATAR_COLORS',
    'export const AGENT_AVATAR_BODIES',
    'AGENT_AVATAR_COLORS',
  );
  const colors = new Map();
  for (const match of colorsBlock.matchAll(
    /\{ value: '([a-z0-9]+)', labelKey: '[^']+', hex: '(#[0-9a-fA-F]{6})' \}/g,
  )) {
    colors.set(match[1], match[2]);
  }
  if (colors.size === 0) {
    throw new Error('[agent-icons] No colors parsed from AGENT_AVATAR_COLORS.');
  }

  function colorHex(colorName) {
    const hex = colors.get(colorName);
    if (!hex) throw new Error(`[agent-icons] Unknown color preset "${colorName}".`);
    return hex;
  }

  /** Same choice as `mascotInkColor`: the higher numeric contrast wins. */
  function inkFor(hex) {
    const background = relativeLuminance(hex);
    const lightContrast = contrastRatio(relativeLuminance(inkLight), background);
    const darkContrast = contrastRatio(relativeLuminance(inkDark), background);
    return lightContrast >= darkContrast ? inkLight : inkDark;
  }

  /** Same derivation as `mascotPalette`. */
  function palette(hex) {
    const base = normalizeHex(hex);
    if (!base) throw new Error(`[agent-icons] Invalid hex color "${hex}".`);
    const [r, g, b] = hexToRgb(base);
    return {
      base,
      highlight: rgbToHex(
        mixChannel(r, 255, 0.34),
        mixChannel(g, 255, 0.34),
        mixChannel(b, 255, 0.34),
      ),
      shade: rgbToHex(mixChannel(r, 0, 0.24), mixChannel(g, 0, 0.24), mixChannel(b, 0, 0.24)),
      ink: inkFor(base),
    };
  }

  /** Same output as `mascotSprite(avatar)` for a mascot without custom overrides. */
  function sprite(spec) {
    const rows = bodies.get(spec.body);
    if (!rows) throw new Error(`[agent-icons] Unknown body "${spec.body}".`);
    const faceRows = expressions.get(spec.expression);
    if (!faceRows) throw new Error(`[agent-icons] Unknown expression "${spec.expression}".`);
    const customHex = normalizeHex(spec.colorCustom);
    const baseHex = customHex ?? colorHex(spec.color);
    const resolved = palette(baseHex);
    const ink = normalizeHex(spec.faceColor) ?? resolved.ink;
    const bodyRuns = gridRuns(rows, (cell) => {
      if (cell === '#') return resolved.base;
      if (cell === '+') return resolved.highlight;
      if (cell === '-') return resolved.shade;
      return null;
    });
    const faceRuns = gridRuns(faceRows, (cell) => (cell === 'o' ? ink : null)).map((run) => ({
      ...run,
      x: run.x + faceAnchor.x,
      y: run.y + faceAnchor.y,
    }));
    return { palette: { ...resolved, ink }, body: bodyRuns, face: faceRuns };
  }

  /** Throws when a face ink cell would sit on a transparent body cell. */
  function assertFaceOnBody(spec) {
    const rows = bodies.get(spec.body);
    const faceRows = expressions.get(spec.expression);
    if (!rows || !faceRows) return;
    faceRows.forEach((row, y) => {
      [...row].forEach((cell, x) => {
        if (cell !== 'o') return;
        const bodyCell = rows[y + faceAnchor.y]?.[x + faceAnchor.x];
        if (!bodyCell || bodyCell === '.') {
          throw new Error(
            `[agent-icons] ${spec.file}: face ink at (${x + faceAnchor.x}, ${y + faceAnchor.y}) is outside the body.`,
          );
        }
      });
    });
  }

  return {
    gridSize,
    faceWidth,
    faceHeight,
    faceAnchor,
    inkLight,
    inkDark,
    bodies,
    expressions,
    colors,
    colorHex,
    inkFor,
    palette,
    sprite,
    assertFaceOnBody,
  };
}

/* -------------------------------------------------------------------------- */
/* SVG rendering                                                              */
/* -------------------------------------------------------------------------- */

function escapeXml(value) {
  return String(value).replace(
    /[<>&"']/g,
    (char) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[char],
  );
}

/** Body base → highlight → shade → face ink, one `<g>` per fill. */
function spriteGroups(sprite, indent = '  ') {
  const { palette } = sprite;
  const groups = [
    ['base', palette.base, sprite.body.filter((run) => run.fill === palette.base)],
    ['highlight', palette.highlight, sprite.body.filter((run) => run.fill === palette.highlight)],
    ['shade', palette.shade, sprite.body.filter((run) => run.fill === palette.shade)],
    ['face', palette.ink, sprite.face],
  ].filter(([, , runs]) => runs.length > 0);

  return groups
    .map(([part, fill, runs]) => {
      const rects = runs.map(
        (run) => `${indent}  <rect x="${run.x}" y="${run.y}" width="${run.width}" height="1"/>`,
      );
      return [`${indent}<g data-part="${part}" fill="${fill}">`, ...rects, `${indent}</g>`].join(
        '\n',
      );
    })
    .join('\n');
}

/** Standalone SVG for one catalog icon. */
export function buildIconSvg(icon, engine) {
  engine.assertFaceOnBody(icon);
  const sprite = engine.sprite(icon);
  const titleId = `agent-icon-${icon.file}-title`;
  const descId = `agent-icon-${icon.file}-desc`;
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${engine.gridSize} ${engine.gridSize}" width="${ICON_SIZE}" height="${ICON_SIZE}" shape-rendering="crispEdges" role="img" aria-labelledby="${titleId} ${descId}" data-agent-icon="${icon.file}" data-body="${icon.body}" data-expression="${icon.expression}" data-color="${icon.color}">`,
    `  <title id="${titleId}">${escapeXml(icon.name)} — Zylara agent icon</title>`,
    `  <desc id="${descId}">${engine.gridSize}×${engine.gridSize} pixel-art agent mascot: body ${icon.body}, expression ${icon.expression}, color ${icon.color} (${sprite.palette.base}).</desc>`,
    spriteGroups(sprite, '  '),
    '</svg>',
    '',
  ].join('\n');
}

/** Contact sheet with every icon, its name and its config. */
export function buildPreviewSvg(engine) {
  const COLUMNS = 4;
  const MARGIN = 32;
  const GAP = 16;
  const CELL_WIDTH = 184;
  const CELL_HEIGHT = 170;
  const HEADER = 88;
  const FOOTER = 28;
  const rows = Math.ceil(AGENT_ICONS.length / COLUMNS);
  const width = MARGIN * 2 + COLUMNS * CELL_WIDTH + (COLUMNS - 1) * GAP;
  const height = HEADER + rows * CELL_HEIGHT + (rows - 1) * GAP + FOOTER;
  const scale = ICON_SIZE / engine.gridSize;
  const lines = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-labelledby="agent-icons-preview-title agent-icons-preview-desc" font-family="Inter, 'Segoe UI', system-ui, -apple-system, sans-serif">`,
    '  <title id="agent-icons-preview-title">Zylara agent icons</title>',
    `  <desc id="agent-icons-preview-desc">Contact sheet of ${AGENT_ICONS.length} pixel-art agent mascots generated from the Agents layout avatar engine.</desc>`,
    `  <rect width="${width}" height="${height}" fill="#f4f4f5"/>`,
    `  <text x="${MARGIN}" y="44" font-size="20" font-weight="700" fill="#18181b">Zylara agent icons</text>`,
    `  <text x="${MARGIN}" y="64" font-size="12" fill="#71717a">${AGENT_ICONS.length} pixel-art mascots from the Agents layout avatar engine</text>`,
  ];

  AGENT_ICONS.forEach((icon, index) => {
    engine.assertFaceOnBody(icon);
    const sprite = engine.sprite(icon);
    const column = index % COLUMNS;
    const row = Math.floor(index / COLUMNS);
    const x = MARGIN + column * (CELL_WIDTH + GAP);
    const y = HEADER + row * (CELL_HEIGHT + GAP);
    const iconX = x + (CELL_WIDTH - ICON_SIZE) / 2;
    const iconY = y + 16;
    const centerX = x + CELL_WIDTH / 2;
    lines.push(
      `  <g data-icon="${icon.file}">`,
      `    <rect x="${x}" y="${y}" width="${CELL_WIDTH}" height="${CELL_HEIGHT}" rx="18" fill="#ffffff" stroke="#e4e4e7"/>`,
      `    <g transform="translate(${iconX} ${iconY}) scale(${scale})" shape-rendering="crispEdges">`,
      spriteGroups(sprite, '      '),
      '    </g>',
      `    <text x="${centerX}" y="${y + 134}" text-anchor="middle" font-size="13" font-weight="600" fill="#18181b">${escapeXml(icon.name)}</text>`,
      `    <text x="${centerX}" y="${y + 152}" text-anchor="middle" font-size="10.5" fill="#71717a">${escapeXml(`${icon.body} · ${icon.expression} · ${icon.color}`)}</text>`,
      '  </g>',
    );
  });

  lines.push('</svg>', '');
  return lines.join('\n');
}

/** Folder README: the icon table, the mirrored style rules and the commands. */
export function buildReadme(engine) {
  const iconRows = AGENT_ICONS.map((icon) => {
    const sprite = engine.sprite(icon);
    return `| [\`${icon.file}.svg\`](${icon.file}.svg) | ${icon.name} | ${icon.role} | \`${icon.body}\` | \`${icon.expression}\` | ${icon.color} | \`${sprite.palette.base}\` | \`${sprite.palette.ink}\` |`;
  }).join('\n');
  const cellPx = ICON_SIZE / engine.gridSize;

  const lines = [
    '# Zylara agent icons',
    '',
    `${AGENT_ICONS.length} standalone SVG icons in the pixel-art mascot style of the **Agents** layout, kept in their own folder (\`assets/agent-icons/\`) so they can be reused in docs, sites and community material. Every file is generated from the same rules the app renders (\`src/lib/agentAvatar.ts\`): silhouette, base/highlight/shade palette and contrast face ink match the Agents layout.`,
    '',
    '![Agent icons preview](preview.svg)',
    '',
    '## Icon set',
    '',
    '| File | Name | Role | Body | Expression | Color | Base | Ink |',
    '| --- | --- | --- | --- | --- | --- | --- | --- |',
    iconRows,
    '',
    `The first eight icons are the avatars of the built-in agent templates in \`src/lib/agentTemplates.ts\`; the other ${AGENT_ICONS.length - 8} are new variations built from the same body, expression and color catalogs.`,
    '',
    '## Style rules (mirrored from the Agents layout)',
    '',
    `- **Grid**: ${engine.gridSize}×${engine.gridSize} pixel cells, transparent background, no frame.`,
    '- **Body cells**: `#` base color, `+` highlight (base mixed 34% toward white) and `-` shade (base mixed 24% toward black).',
    `- **Face**: ${engine.faceWidth}×${engine.faceHeight} mask anchored at (${engine.faceAnchor.x}, ${engine.faceAnchor.y}); \`o\` cells use the face ink.`,
    `- **Face ink**: \`mascotFaceColorHex()\` without a custom \`faceColor\` — the higher-contrast of \`${engine.inkLight.toUpperCase()}\` and \`${engine.inkDark.toUpperCase()}\` against the body color.`,
    `- **Output**: \`viewBox="0 0 ${engine.gridSize} ${engine.gridSize}"\`, intrinsic ${ICON_SIZE}×${ICON_SIZE} px (${cellPx} px per cell), \`shape-rendering="crispEdges"\`.`,
    '- **Paint order**: body base → highlight → shade → face ink; each row is merged into horizontal rect runs.',
    '',
    '## Files',
    '',
    '| File | Purpose |',
    '| --- | --- |',
    `| \`*.svg\` | One icon per agent archetype (${AGENT_ICONS.length} files) |`,
    '| `preview.svg` | Contact sheet with the whole set and labels |',
    '| `generate.mjs` | Regenerates every file in this folder from the Agents layout source |',
    '| `agent-icons.test.ts` | Checks the SVGs against `mascotSprite()` and the generator catalog |',
    '| `README.md` | This document (generated by `generate.mjs`) |',
    '',
    '## Usage',
    '',
    `\`<img src="assets/agent-icons/assistant.svg" width="32" height="32" alt="Assistant">\` — the artwork is transparent and scales cleanly from the ${engine.gridSize}×${engine.gridSize} grid; at the intrinsic ${ICON_SIZE} px size one grid cell maps to ${cellPx} px.`,
    '',
    '## Regenerate',
    '',
    '```bash',
    'node assets/agent-icons/generate.mjs           # write the SVG set, preview.svg and README.md',
    'node assets/agent-icons/generate.mjs --check   # exit 1 when any file in this folder is stale',
    'node assets/agent-icons/generate.mjs --ascii   # print every sprite in the terminal',
    'npx vitest run assets/agent-icons/agent-icons.test.ts',
    '```',
    '',
  ];
  return lines.join('\n');
}

/* -------------------------------------------------------------------------- */
/* CLI                                                                        */
/* -------------------------------------------------------------------------- */

function printSprites(engine) {
  for (const icon of AGENT_ICONS) {
    const sprite = engine.sprite(icon);
    const cells = engine.bodies.get(icon.body).map((row) => row.split(''));
    engine.expressions.get(icon.expression).forEach((row, y) => {
      [...row].forEach((cell, x) => {
        if (cell === 'o') cells[y + engine.faceAnchor.y][x + engine.faceAnchor.x] = 'O';
      });
    });
    console.log(
      `\n${icon.file} — ${icon.body} / ${icon.expression} / ${icon.color} ${sprite.palette.base} (ink ${sprite.palette.ink})`,
    );
    for (const row of cells) console.log(`  ${row.join(' ')}`);
  }
}

function main(argv) {
  const engine = loadAvatarEngine();
  const ascii = argv.includes('--ascii');
  const check = argv.includes('--check');

  if (ascii) printSprites(engine);
  if (ascii && !check) return 0;

  const files = new Map();
  for (const icon of AGENT_ICONS) {
    files.set(`${icon.file}.svg`, buildIconSvg(icon, engine));
  }
  files.set('preview.svg', buildPreviewSvg(engine));
  files.set('README.md', buildReadme(engine));

  if (check) {
    const stale = [];
    for (const [name, content] of files) {
      const file = path.join(HERE, name);
      if (!existsSync(file) || readFileSync(file, 'utf8') !== content) stale.push(name);
    }
    const expectedSvg = new Set([...files.keys()].filter((name) => name.endsWith('.svg')));
    for (const name of readdirSync(HERE)) {
      if (name.endsWith('.svg') && !expectedSvg.has(name)) stale.push(`${name} (not in catalog)`);
    }
    if (stale.length > 0) {
      console.error(
        `[agent-icons] Out of date: ${stale.join(', ')}. Run: node assets/agent-icons/generate.mjs`,
      );
      return 1;
    }
    console.log(`[agent-icons] ${files.size} files up to date.`);
    return 0;
  }

  for (const [name, content] of files) {
    writeFileSync(path.join(HERE, name), content);
  }
  console.log(
    `[agent-icons] wrote ${AGENT_ICONS.length} icons + preview.svg + README.md to ${path.relative(ROOT, HERE)}`,
  );
  return 0;
}

const isDirectRun =
  Boolean(process.argv[1]) &&
  path.resolve(process.argv[1]).replace(/\\/g, '/').toLowerCase() ===
    fileURLToPath(import.meta.url).replace(/\\/g, '/').toLowerCase();

if (isDirectRun) {
  process.exitCode = main(process.argv.slice(2));
}
