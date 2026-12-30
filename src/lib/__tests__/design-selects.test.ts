// @vitest-environment node
/**
 * Design guard — single-choice dropdowns use the shared `Select` primitive.
 *
 * docs/DESIGN.md §3.1/§3.2: every single-choice search/select surface in
 * feature code renders the shared capsule trigger + raised panel
 * (`src/components/ui/select.tsx`, built on Radix Select). Native `<select>`
 * elements and the retired `NativeSelect` wrapper are not allowed outside the
 * primitive itself.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = 'src';
const ALLOWED = new Set(['src/components/ui/select.tsx']);

function listSourceFiles(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...listSourceFiles(path));
    } else if (
      /\.tsx?$/.test(entry.name) &&
      !/\.test\.tsx?$/.test(entry.name) &&
      !entry.name.endsWith('.d.ts')
    ) {
      files.push(path.replace(/\\/g, '/'));
    }
  }
  return files;
}

function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/.*$/gm, '$1');
}

describe('design guard — selects', () => {
  it('uses the shared Select primitive instead of native <select>/NativeSelect', () => {
    const violations: string[] = [];
    for (const file of listSourceFiles(SRC)) {
      if (ALLOWED.has(file)) continue;
      const source = stripComments(readFileSync(file, 'utf8'));
      if (/<select[\s>]/.test(source)) violations.push(`${file} → native <select>`);
      if (/\bNativeSelect\b/.test(source)) violations.push(`${file} → NativeSelect`);
    }
    expect(
      violations,
      `single-choice dropdowns must use the shared Select primitive:\n${violations.join('\n')}`,
    ).toEqual([]);
  });
});
