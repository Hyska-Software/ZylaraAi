import { describe, expect, it } from 'vitest';
import type { WorkspaceMovedEntry } from '@/lib/types';
import {
  baseName,
  collapseNestedPaths,
  isStrictDescendant,
  movablePathsForTarget,
  parentDir,
  rangeSelection,
  remapExpandedPaths,
  remapMovedPath,
  resolveDropTarget,
} from './fileTreeDnd';

const directories = new Set(['src', 'src/components', 'src/components/ui', 'docs']);
const isDirectory = (path: string) => directories.has(path);

describe('fileTreeDnd — paths', () => {
  it('computes parent and base names at root and nested levels', () => {
    expect(parentDir('README.md')).toBe('');
    expect(parentDir('src/app.ts')).toBe('src');
    expect(parentDir('src/components/Button.tsx')).toBe('src/components');
    expect(baseName('README.md')).toBe('README.md');
    expect(baseName('src/components/Button.tsx')).toBe('Button.tsx');
  });

  it('detects strict descendants without matching sibling prefixes', () => {
    expect(isStrictDescendant('src/app.ts', 'src')).toBe(true);
    expect(isStrictDescendant('src/components/Button.tsx', 'src')).toBe(true);
    expect(isStrictDescendant('src', 'src')).toBe(false);
    expect(isStrictDescendant('src-extra/app.ts', 'src')).toBe(false);
    expect(isStrictDescendant('src/app.ts', '')).toBe(false);
  });

  it('collapses selected directories and their descendants, preserving order', () => {
    expect(
      collapseNestedPaths(['src/components/Button.tsx', 'src', 'README.md', 'src/components', 'src']),
    ).toEqual(['src', 'README.md']);
    expect(collapseNestedPaths(['src/app.ts', 'README.md'])).toEqual(['src/app.ts', 'README.md']);
  });
});

describe('fileTreeDnd — drop targets', () => {
  it('drops directories into the hovered folder', () => {
    const target = resolveDropTarget({ path: 'docs', isDir: true }, ['src/app.ts'], isDirectory);
    expect(target).toEqual({
      targetDir: 'docs',
      rowPath: 'docs',
      root: false,
      valid: true,
      movable: ['src/app.ts'],
    });
  });

  it('forwards a drop on a file to its parent directory', () => {
    const target = resolveDropTarget(
      { path: 'src/components/Button.tsx', isDir: false },
      ['README.md'],
      isDirectory,
    );
    expect(target.targetDir).toBe('src/components');
    expect(target.rowPath).toBe('src/components');
    expect(target.valid).toBe(true);
    expect(target.movable).toEqual(['README.md']);
  });

  it('targets the workspace root for empty space or a root-level file', () => {
    expect(resolveDropTarget(null, ['docs/guide.md'], isDirectory)).toMatchObject({
      targetDir: '',
      rowPath: null,
      root: true,
      valid: true,
      movable: ['docs/guide.md'],
    });
    expect(
      resolveDropTarget({ path: 'README.md', isDir: false }, ['src/app.ts'], isDirectory),
    ).toMatchObject({ targetDir: '', root: true, valid: true, movable: ['src/app.ts'] });
    // Entries already at the root cannot be dropped on the root again.
    expect(resolveDropTarget(null, ['src'], isDirectory)).toMatchObject({
      targetDir: '',
      valid: false,
      movable: [],
    });
  });

  it('skips entries already in the target and collapses nested selections', () => {
    const target = resolveDropTarget({ path: 'src', isDir: true }, [
      'src/app.ts',
      'docs',
      'README.md',
    ], isDirectory);
    expect(target.valid).toBe(true);
    expect(target.movable).toEqual(['docs', 'README.md']);

    const nested = resolveDropTarget({ path: 'docs', isDir: true }, ['src', 'src/app.ts'], isDirectory);
    expect(nested.movable).toEqual(['src']);
  });

  it('rejects self, descendant and same-parent-only drops', () => {
    expect(resolveDropTarget({ path: 'src', isDir: true }, ['src'], isDirectory)).toMatchObject({
      valid: false,
      movable: [],
    });
    expect(
      resolveDropTarget({ path: 'src/components/ui', isDir: true }, ['src'], isDirectory),
    ).toMatchObject({ valid: false, movable: [] });
    expect(
      resolveDropTarget({ path: 'src', isDir: true }, ['src/app.ts'], isDirectory),
    ).toMatchObject({ valid: false, movable: [] });
  });

  it('filters only the entries that would not move', () => {
    expect(movablePathsForTarget(['src/app.ts', 'src/util.ts'], 'src', isDirectory)).toEqual([]);
    expect(movablePathsForTarget(['src/app.ts'], 'docs', isDirectory)).toEqual(['src/app.ts']);
  });
});

describe('fileTreeDnd — selection and remapping', () => {
  it('selects an inclusive visible range in either direction', () => {
    const visible = ['src', 'src/app.ts', 'src/util.ts', 'README.md'];
    expect(rangeSelection(visible, 'src/app.ts', 'README.md')).toEqual([
      'src/app.ts',
      'src/util.ts',
      'README.md',
    ]);
    expect(rangeSelection(visible, 'README.md', 'src/app.ts')).toEqual([
      'src/app.ts',
      'src/util.ts',
      'README.md',
    ]);
    expect(rangeSelection(visible, 'missing', 'README.md')).toEqual(['README.md']);
  });

  it('remaps moved entries and their descendants, preferring the longest source', () => {
    const moved: WorkspaceMovedEntry[] = [
      { from: 'src', to: 'docs/src' },
      { from: 'src/components/Button.tsx', to: 'ui/Button.tsx' },
    ];
    expect(remapMovedPath('src', moved)).toBe('docs/src');
    expect(remapMovedPath('src/app.ts', moved)).toBe('docs/src/app.ts');
    expect(remapMovedPath('src/components/Button.tsx', moved)).toBe('ui/Button.tsx');
    expect(remapMovedPath('src-extra/app.ts', moved)).toBe('src-extra/app.ts');
    expect(remapMovedPath('README.md', moved)).toBe('README.md');
  });

  it('remaps expanded paths and keeps the drop destination open', () => {
    const moved: WorkspaceMovedEntry[] = [{ from: 'src', to: 'docs/src' }];
    expect(
      remapExpandedPaths(['src', 'src/components', 'other'], moved, 'docs/src'),
    ).toEqual(['docs/src', 'docs/src/components', 'other']);
    expect(remapExpandedPaths([], moved, 'docs')).toEqual(['docs']);
  });
});
