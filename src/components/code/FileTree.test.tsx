// @vitest-environment jsdom
import { useState, type ComponentProps } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { WorkspaceFileEntry, WorkspaceMovedEntry } from '@/lib/types';
import { FileTree } from './FileTree';

const entries: WorkspaceFileEntry[] = [
  {
    path: 'src',
    name: 'src',
    isDir: true,
    depth: 0,
    children: [
      { path: 'src/app.ts', name: 'app.ts', isDir: false, depth: 1, gitStatus: 'M' },
      { path: 'src/util.ts', name: 'util.ts', isDir: false, depth: 1 },
      { path: 'src/main.rs', name: 'main.rs', isDir: false, depth: 1 },
      { path: 'src/types.d.ts', name: 'types.d.ts', isDir: false, depth: 1 },
      {
        path: 'src/components',
        name: 'components',
        isDir: true,
        depth: 1,
        children: [{ path: 'src/components/Button.tsx', name: 'Button.tsx', isDir: false, depth: 2 }],
      },
    ],
  },
  { path: 'README.md', name: 'README.md', isDir: false, depth: 0, gitStatus: '?' },
  { path: 'doc.pdf', name: 'doc.pdf', isDir: false, depth: 0 },
  { path: 'blob.qqq', name: 'blob.qqq', isDir: false, depth: 0 },
];

const DEFAULT_EXPANDED = ['src', 'src/components'];

/** Mirrors the container: it owns the expanded set and reacts to `onToggleDir`. */
function renderTree(
  overrides: Partial<ComponentProps<typeof FileTree>> = {},
  initialExpanded: readonly string[] = DEFAULT_EXPANDED,
) {
  const props = {
    entries,
    onSelectFile: vi.fn(),
    onToggleDir: vi.fn(),
    ...overrides,
  };

  function Host() {
    const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set(initialExpanded));
    return (
      <FileTree
        {...props}
        expandedPaths={expanded}
        onToggleDir={(path) => {
          props.onToggleDir?.(path);
          setExpanded((current) => {
            const next = new Set(current);
            if (next.has(path)) next.delete(path);
            else next.add(path);
            return next;
          });
        }}
      />
    );
  }

  render(<Host />);
  return props;
}

const tree = () => screen.getByRole('tree', { name: 'Árvore de arquivos do workspace' });
const row = (name: string | RegExp) => {
  // Full workspace paths are unambiguous for nested entries (the accessible name
  // is only the file/folder name); plain names/regexes keep using the a11y query.
  if (typeof name === 'string' && name.includes('/')) {
    const element = tree().querySelector<HTMLElement>(`[data-tree-path="${name}"]`);
    if (!element) throw new Error(`No treeitem for path ${name}`);
    return element;
  }
  return screen.getByRole('treeitem', { name });
};

afterEach(cleanup);

describe('FileTree', () => {
  it('renders folders and files with aria-expanded on expanded dirs', () => {
    renderTree();
    expect(row('src').getAttribute('aria-expanded')).toBe('true');
    expect(row(/app\.ts/).getAttribute('aria-level')).toBe('2');
    expect(row(/README\.md/)).toBeTruthy();
  });

  it('renders expand/collapse-all actions and forwards clicks', () => {
    const onExpandAll = vi.fn();
    const onCollapseAll = vi.fn();
    renderTree({ onExpandAll, onCollapseAll });

    fireEvent.click(screen.getByRole('button', { name: 'Expandir todas as pastas' }));
    fireEvent.click(screen.getByRole('button', { name: 'Recolher todas as pastas' }));
    expect(onExpandAll).toHaveBeenCalledTimes(1);
    expect(onCollapseAll).toHaveBeenCalledTimes(1);
  });

  it('disables the bulk actions when there are no directories', () => {
    renderTree({
      entries: [{ path: 'README.md', name: 'README.md', isDir: false, depth: 0 }],
      onExpandAll: vi.fn(),
      onCollapseAll: vi.fn(),
    });

    expect(
      screen.getByRole('button', { name: 'Expandir todas as pastas' }).hasAttribute('disabled'),
    ).toBe(true);
    expect(
      screen.getByRole('button', { name: 'Recolher todas as pastas' }).hasAttribute('disabled'),
    ).toBe(true);
  });

  it('starts with every directory collapsed', () => {
    renderTree({}, []);
    expect(row('src').getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('treeitem', { name: /app\.ts/ })).toBeNull();
    expect(screen.queryByRole('treeitem', { name: /components/ })).toBeNull();
    // Root-level files stay visible.
    expect(row(/README\.md/)).toBeTruthy();
  });

  it('keeps expansion controlled by the container', () => {
    const onToggleDir = vi.fn();
    const props: ComponentProps<typeof FileTree> = {
      entries,
      expandedPaths: new Set(['src']),
      onToggleDir,
    };
    const { rerender } = render(<FileTree {...props} />);

    fireEvent.click(row('src'));
    expect(onToggleDir).toHaveBeenCalledWith('src');
    // Without a prop update from the container nothing changes locally.
    expect(row('src').getAttribute('aria-expanded')).toBe('true');
    expect(row(/app\.ts/)).toBeTruthy();

    rerender(<FileTree {...props} expandedPaths={new Set()} />);
    expect(row('src').getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('treeitem', { name: /app\.ts/ })).toBeNull();
  });

  it('expands/collapses a directory and notifies the container', () => {
    const props = renderTree();
    fireEvent.click(row('src'));
    expect(props.onToggleDir).toHaveBeenCalledWith('src');
    expect(row('src').getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('treeitem', { name: /app\.ts/ })).toBeNull();
    // Grandchildren of a collapsed folder stay hidden too.
    expect(screen.queryByRole('treeitem', { name: /Button\.tsx/ })).toBeNull();

    fireEvent.click(row('src'));
    expect(props.onToggleDir).toHaveBeenCalledTimes(2);
    expect(screen.getByRole('treeitem', { name: /app\.ts/ })).toBeTruthy();
  });

  it('opens a file on a plain click and keeps it selected', () => {
    const props = renderTree();
    fireEvent.click(row(/app\.ts/));
    expect(props.onSelectFile).toHaveBeenCalledWith('src/app.ts');
    expect(props.onSelectFile).toHaveBeenCalledTimes(1);
    expect(row(/app\.ts/).getAttribute('aria-selected')).toBe('true');
    expect(row(/README\.md/).getAttribute('aria-selected')).toBe('false');
  });

  it('keeps modified clicks selection-only without opening the file', () => {
    const props = renderTree();
    fireEvent.click(row(/app\.ts/), { metaKey: true });
    expect(row(/app\.ts/).getAttribute('aria-selected')).toBe('true');
    fireEvent.click(row(/util\.ts/), { ctrlKey: true });
    fireEvent.click(row(/main\.rs/), { shiftKey: true });
    expect(props.onSelectFile).not.toHaveBeenCalled();
    expect(row(/main\.rs/).getAttribute('aria-selected')).toBe('true');
  });

  it('respects a controlled selectedPath', () => {
    renderTree({ selectedPath: 'README.md' });
    expect(row(/README\.md/).getAttribute('aria-selected')).toBe('true');
    expect(row(/app\.ts/).getAttribute('aria-selected')).toBe('false');
  });

  it('filters by name and reports the visible/total count', () => {
    renderTree({ totalCount: 5000 });
    fireEvent.change(screen.getByRole('textbox', { name: 'Filtrar arquivos' }), {
      target: { value: 'BUTTON' },
    });
    expect(screen.queryByRole('treeitem', { name: /README\.md/ })).toBeNull();
    expect(screen.getByRole('treeitem', { name: /Button\.tsx/ })).toBeTruthy();
    expect(screen.getByRole('status').textContent).toContain(
      'Mostrando 1 de 5000 arquivos — refine a busca',
    );

    fireEvent.click(screen.getByRole('button', { name: 'Limpar filtro' }));
    expect(screen.getByRole('treeitem', { name: /README\.md/ })).toBeTruthy();
  });

  it('reports backend truncation without an active filter', () => {
    renderTree({ totalCount: 5000, truncated: true });
    expect(screen.getByRole('status').textContent).toContain('Mostrando 10 de 5000');
  });

  it('finds nested files under collapsed folders without changing expansion', () => {
    const props = renderTree({ totalCount: 5000 }, []);
    fireEvent.change(screen.getByRole('textbox', { name: 'Filtrar arquivos' }), {
      target: { value: 'BUTTON' },
    });
    expect(screen.getByRole('treeitem', { name: /Button\.tsx/ })).toBeTruthy();
    expect(props.onToggleDir).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Limpar filtro' }));
    expect(screen.queryByRole('treeitem', { name: /Button\.tsx/ })).toBeNull();
    expect(row('src').getAttribute('aria-expanded')).toBe('false');
  });

  it('does not show the truncated counter only because folders are collapsed', () => {
    renderTree({}, []);
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('uses the real colored file-type icon on files and keeps lucide folders', () => {
    renderTree();
    const iconKey = (name: string | RegExp) =>
      row(name).querySelector('[data-file-icon]')?.getAttribute('data-file-icon');

    expect(iconKey(/app\.ts/)).toBe('typescript');
    expect(iconKey(/main\.rs/)).toBe('rust');
    expect(iconKey(/doc\.pdf/)).toBe('pdf');
    expect(iconKey(/README\.md/)).toBe('readme');
    expect(iconKey(/types\.d\.ts/)).toBe('typescript-def');
    expect(iconKey(/blob\.qqq/)).toBe('file');
    expect(iconKey(/Button\.tsx/)).toBe('react_ts');

    // Folders keep the lucide pair instead of the colored file glyphs.
    expect(row('src').querySelector('[data-file-icon]')).toBeNull();
    expect(row('src').querySelector('.lucide-folder-open')).toBeTruthy();
    // Both icons share the same 16px box so names stay aligned.
    expect(row(/app\.ts/).querySelector('[data-file-icon]')?.className).toContain('size-4');
    expect(row('src').querySelector('.lucide-folder-open')?.getAttribute('class')).toContain('size-4');

    fireEvent.click(row('src'));
    expect(row('src').querySelector('.lucide-folder')).toBeTruthy();
    expect(row('src').querySelector('.lucide-folder-open')).toBeNull();
  });

  it('shows git state badges with accessible labels', () => {
    renderTree();
    expect(screen.getByLabelText('Estado no Git: Modificado').textContent).toBe('M');
    expect(screen.getByLabelText('Estado no Git: Não rastreado').textContent).toBe('?');
  });

  it('navigates with the keyboard and selects with Enter', () => {
    const props = renderTree();
    fireEvent.keyDown(tree(), { key: 'ArrowDown' });
    expect(document.activeElement).toBe(row('src'));
    fireEvent.keyDown(tree(), { key: 'ArrowDown' });
    expect(document.activeElement).toBe(row(/app\.ts/));
    fireEvent.keyDown(tree(), { key: 'Enter' });
    expect(props.onSelectFile).toHaveBeenCalledWith('src/app.ts');
  });

  it('collapses with ArrowLeft, expands with ArrowRight and jumps to the parent', () => {
    const props = renderTree();
    fireEvent.keyDown(tree(), { key: 'ArrowDown' });
    expect(document.activeElement).toBe(row('src'));
    fireEvent.keyDown(tree(), { key: 'ArrowRight' });
    expect(document.activeElement).toBe(row(/app\.ts/));

    fireEvent.keyDown(tree(), { key: 'ArrowLeft' });
    expect(document.activeElement).toBe(row('src'));
    // Expanded dir: ArrowLeft collapses before moving to the parent.
    fireEvent.keyDown(tree(), { key: 'ArrowLeft' });
    expect(props.onToggleDir).toHaveBeenCalledWith('src');
    expect(row('src').getAttribute('aria-expanded')).toBe('false');
    fireEvent.keyDown(tree(), { key: 'ArrowRight' });
    expect(row('src').getAttribute('aria-expanded')).toBe('true');
  });

  it('renders the loading skeleton', () => {
    render(<FileTree entries={[]} loading />);
    expect(screen.getByRole('status', { name: 'Carregando a árvore' })).toBeTruthy();
    expect(screen.getByRole('status', { name: 'Carregando arquivos' })).toBeTruthy();
  });

  it('renders honest empty and error states', () => {
    const { unmount } = render(<FileTree entries={[]} />);
    expect(screen.getByText('Nenhum arquivo para mostrar')).toBeTruthy();
    const empty = screen.getByText('Nenhum arquivo para mostrar').parentElement;
    expect(empty?.className).toContain('bg-surface/60');
    expect(empty?.querySelector('span[aria-hidden="true"]')).not.toBeNull();
    unmount();

    const errorView = render(<FileTree entries={[]} error="Acesso negado à pasta." />);
    expect(screen.getByText('Não foi possível ler a pasta')).toBeTruthy();
    expect(screen.getByText('Acesso negado à pasta.')).toBeTruthy();
    const alert = screen.getByRole('alert');
    expect(alert.className).toContain('bg-danger-soft/55');
    expect(alert.className).toContain('ring-danger/20');
    errorView.unmount();

    render(
      <FileTree
        entries={[{ path: 'a.ts', name: 'a.ts', isDir: false, depth: 0 }]}
        selectedPath="a.ts"
        totalCount={3}
      />,
    );
    const selected = screen.getByRole('treeitem', { name: 'a.ts' });
    expect(selected.className).toContain('bg-accent-soft/70');
    expect(screen.getByRole('status').className).toContain('border-border/60');
  });

  it('pede carregamento ao abrir um diretório ainda sem filhos (lazy)', () => {
    const props = renderTree({
      entries: [{ path: 'apps', name: 'apps', isDir: true, depth: 0 }],
    });

    fireEvent.click(row('apps'));

    expect(props.onToggleDir).toHaveBeenCalledWith('apps');
    // Sem filhos carregados não há o que colapsar: o diretório não é marcado
    // como fechado (o clique apenas solicita o carregamento).
    expect(row('apps').getAttribute('aria-expanded')).toBe('false');
    expect(props.onSelectFile).not.toHaveBeenCalled();
  });

  it('mostra spinner no diretório enquanto os filhos carregam', () => {
    renderTree({
      entries: [{ path: 'apps', name: 'apps', isDir: true, depth: 0 }],
      loadingPaths: new Set(['apps']),
    });

    expect(screen.getByRole('status', { name: 'Carregando apps' })).toBeTruthy();
  });

  it('opens the row context menu with the actions for a file', async () => {
    const onAction = vi.fn();
    const user = userEvent.setup();
    renderTree({ onAction });

    fireEvent.contextMenu(row(/app\.ts/));
    const menu = await screen.findByRole('menu');
    expect(within(menu).getByRole('menuitem', { name: 'Abrir ao lado' })).toBeTruthy();
    expect(within(menu).getByRole('menuitem', { name: 'Baixar' })).toBeTruthy();
    expect(within(menu).queryByRole('menuitem', { name: 'Nova pasta' })).toBeNull();

    await user.click(within(menu).getByRole('menuitem', { name: 'Copiar caminho relativo' }));
    expect(onAction).toHaveBeenCalledWith(
      'copyRelativePath',
      expect.objectContaining({ path: 'src/app.ts' }),
    );
  });

  it('opens the row menu with Shift+F10 and offers creation on folders', async () => {
    const onAction = vi.fn();
    renderTree({ onAction });

    fireEvent.focus(row('src'));
    fireEvent.keyDown(row('src'), { key: 'F10', shiftKey: true });
    const menu = await screen.findByRole('menu');
    expect(within(menu).getByRole('menuitem', { name: 'Novo arquivo' })).toBeTruthy();
    expect(within(menu).getByRole('menuitem', { name: 'Nova pasta' })).toBeTruthy();
    expect(within(menu).queryByRole('menuitem', { name: 'Abrir ao lado' })).toBeNull();
  });

  it('exposes only creation actions in the header dropdown', async () => {
    const onAction = vi.fn();
    const user = userEvent.setup();
    renderTree({ onAction });

    await user.click(screen.getByRole('button', { name: 'Ações do arquivo' }));
    const menu = await screen.findByRole('menu');
    expect(within(menu).getByRole('menuitem', { name: 'Novo arquivo' })).toBeTruthy();
    expect(within(menu).getByRole('menuitem', { name: 'Nova pasta' })).toBeTruthy();
    expect(within(menu).queryByRole('menuitem', { name: 'Excluir' })).toBeNull();

    await user.click(within(menu).getByRole('menuitem', { name: 'Novo arquivo' }));
    expect(onAction).toHaveBeenCalledWith('newFile', null);
  });
});

const dragEntries: WorkspaceFileEntry[] = [
  {
    path: 'src',
    name: 'src',
    isDir: true,
    depth: 0,
    children: [
      { path: 'src/app.ts', name: 'app.ts', isDir: false, depth: 1 },
      { path: 'src/util.ts', name: 'util.ts', isDir: false, depth: 1 },
      {
        path: 'src/components',
        name: 'components',
        isDir: true,
        depth: 1,
        children: [
          { path: 'src/components/Button.tsx', name: 'Button.tsx', isDir: false, depth: 2 },
        ],
      },
    ],
  },
  {
    path: 'docs',
    name: 'docs',
    isDir: true,
    depth: 0,
    children: [{ path: 'docs/guide.md', name: 'guide.md', isDir: false, depth: 1 }],
  },
  {
    path: 'archive',
    name: 'archive',
    isDir: true,
    depth: 0,
    children: [{ path: 'archive/old.txt', name: 'old.txt', isDir: false, depth: 1 }],
  },
  { path: 'README.md', name: 'README.md', isDir: false, depth: 0 },
  { path: 'root.txt', name: 'root.txt', isDir: false, depth: 0 },
];

const DRAG_EXPANDED = ['src', 'src/components', 'docs'];
const ROW_TOP = 40;
const ROW_HEIGHT = 24;

function rect(left: number, top: number, width: number, height: number): DOMRect {
  return {
    x: left,
    y: top,
    left,
    top,
    right: left + width,
    bottom: top + height,
    width,
    height,
    toJSON: () => ({}),
  } as DOMRect;
}

/** Gives the panel, tree and visible rows deterministic vertical geometry in jsdom. */
function installTreeLayout() {
  const treeEl = tree();
  const panel = treeEl.parentElement as HTMLElement;
  panel.getBoundingClientRect = () => rect(0, 0, 320, 420);
  treeEl.getBoundingClientRect = () => rect(0, ROW_TOP, 320, 340);
  const rowElements = within(treeEl).getAllByRole('treeitem');
  const centers = new Map<string, { x: number; y: number }>();
  rowElements.forEach((element, index) => {
    const top = ROW_TOP + index * ROW_HEIGHT;
    element.getBoundingClientRect = () => rect(0, top, 320, ROW_HEIGHT);
    centers.set(element.dataset.treePath ?? '', { x: 160, y: top + ROW_HEIGHT / 2 });
  });
  const emptyPoint = { x: 160, y: ROW_TOP + rowElements.length * ROW_HEIGHT + 24 };
  return { panel, treeEl, centers, emptyPoint };
}

function movedTo(paths: string[], targetDir: string): WorkspaceMovedEntry[] {
  return paths.map((from) => {
    const name = from.split('/').pop() ?? from;
    return { from, to: targetDir ? `${targetDir}/${name}` : name };
  });
}

function startDrag(
  centers: Map<string, { x: number; y: number }>,
  sourcePath: string,
  target: { x: number; y: number },
) {
  const start = centers.get(sourcePath);
  if (!start) throw new Error(`missing row center for ${sourcePath}`);
  const sourceRow = row(sourcePath);
  fireEvent.pointerDown(sourceRow, {
    button: 0,
    pointerId: 1,
    clientX: start.x,
    clientY: start.y,
  });
  fireEvent.pointerMove(window, {
    pointerId: 1,
    clientX: start.x + 8,
    clientY: start.y + 8,
  });
  fireEvent.pointerMove(window, { pointerId: 1, clientX: target.x, clientY: target.y });
  return {
    finish: () =>
      fireEvent.pointerUp(window, { pointerId: 1, clientX: target.x, clientY: target.y }),
  };
}

describe('FileTree — multisseleção e recortar/colar', () => {
  it('seleciona vários itens com Ctrl/Cmd, Shift, Ctrl+A e Shift+setas', () => {
    const props = renderTree(
      { entries: dragEntries, onMoveEntries: vi.fn(async () => []) },
      DRAG_EXPANDED,
    );

    fireEvent.click(row(/app\.ts/));
    expect(props.onSelectFile).toHaveBeenCalledTimes(1);
    fireEvent.click(row(/util\.ts/), { metaKey: true });
    expect(row(/app\.ts/).getAttribute('aria-selected')).toBe('true');
    expect(row(/util\.ts/).getAttribute('aria-selected')).toBe('true');
    expect(row(/README\.md/).getAttribute('aria-selected')).toBe('false');

    // The second click moved the anchor to util.ts, so the Shift range starts there.
    fireEvent.click(row(/Button\.tsx/), { shiftKey: true });
    expect(row(/util\.ts/).getAttribute('aria-selected')).toBe('true');
    expect(row('src/components').getAttribute('aria-selected')).toBe('true');
    expect(row(/Button\.tsx/).getAttribute('aria-selected')).toBe('true');
    expect(row(/app\.ts/).getAttribute('aria-selected')).toBe('false');

    fireEvent.keyDown(tree(), { key: 'a', ctrlKey: true });
    for (const element of within(tree()).getAllByRole('treeitem')) {
      expect(element.getAttribute('aria-selected')).toBe('true');
    }
    // Modifier-driven selection never opens files.
    expect(props.onSelectFile).toHaveBeenCalledTimes(1);

    fireEvent.click(row(/app\.ts/));
    fireEvent.keyDown(tree(), { key: 'ArrowDown', shiftKey: true });
    fireEvent.keyDown(tree(), { key: 'ArrowDown', shiftKey: true });
    expect(row(/app\.ts/).getAttribute('aria-selected')).toBe('true');
    expect(row(/util\.ts/).getAttribute('aria-selected')).toBe('true');
    expect(row('src/components').getAttribute('aria-selected')).toBe('true');
    expect(row(/Button\.tsx/).getAttribute('aria-selected')).toBe('false');
    // Only plain clicks open files (the first and the one before Shift+ArrowDown).
    expect(props.onSelectFile).toHaveBeenCalledTimes(2);
    expect(props.onSelectFile).toHaveBeenLastCalledWith('src/app.ts');
  });

  it('recorta pelo menu e cola na pasta de destino', async () => {
    const user = userEvent.setup();
    const onMoveEntries = vi.fn(async (paths: string[], targetDir: string) =>
      movedTo(paths, targetDir),
    );
    renderTree({ entries: dragEntries, onMoveEntries }, DRAG_EXPANDED);

    fireEvent.contextMenu(row(/app\.ts/));
    let menu = await screen.findByRole('menu');
    expect(within(menu).getByRole('menuitem', { name: 'Recortar' })).toBeTruthy();
    await user.click(within(menu).getByRole('menuitem', { name: 'Recortar' }));
    expect(row(/app\.ts/).getAttribute('data-cut')).toBe('true');

    // The header menu offers pasting into the workspace root while something is cut.
    await user.click(screen.getByRole('button', { name: 'Ações do arquivo' }));
    menu = await screen.findByRole('menu');
    expect(within(menu).getByRole('menuitem', { name: 'Colar na raiz' })).toBeTruthy();
    await user.keyboard('{Escape}');

    fireEvent.contextMenu(row('src/components'));
    menu = await screen.findByRole('menu');
    await user.click(within(menu).getByRole('menuitem', { name: 'Colar' }));
    await waitFor(() =>
      expect(onMoveEntries).toHaveBeenCalledWith(['src/app.ts'], 'src/components'),
    );
    await waitFor(() => expect(row(/app\.ts/).getAttribute('data-cut')).toBeNull());
  });

  it('recorta vários itens com Ctrl+X e cola na pasta focada com Ctrl+V', async () => {
    const onMoveEntries = vi.fn(async (paths: string[], targetDir: string) =>
      movedTo(paths, targetDir),
    );
    renderTree({ entries: dragEntries, onMoveEntries }, DRAG_EXPANDED);

    fireEvent.click(row(/app\.ts/));
    fireEvent.click(row(/README\.md/), { ctrlKey: true });
    fireEvent.keyDown(tree(), { key: 'x', ctrlKey: true });
    expect(row(/app\.ts/).getAttribute('data-cut')).toBe('true');
    expect(row(/README\.md/).getAttribute('data-cut')).toBe('true');
    expect(screen.getByText(/2 itens recortados/)).toBeTruthy();

    fireEvent.click(row('docs'));
    fireEvent.keyDown(tree(), { key: 'v', ctrlKey: true });
    await waitFor(() =>
      expect(onMoveEntries).toHaveBeenCalledWith(['src/app.ts', 'README.md'], 'docs'),
    );
    await waitFor(() => expect(row(/app\.ts/).getAttribute('data-cut')).toBeNull());
  });

  it('limpa o corte com Escape', () => {
    renderTree({ entries: dragEntries, onMoveEntries: vi.fn(async () => []) }, DRAG_EXPANDED);
    fireEvent.click(row(/README\.md/));
    fireEvent.keyDown(tree(), { key: 'x', ctrlKey: true });
    expect(row(/README\.md/).getAttribute('data-cut')).toBe('true');
    fireEvent.keyDown(tree(), { key: 'Escape' });
    expect(row(/README\.md/).getAttribute('data-cut')).toBeNull();
  });
});

describe('FileTree — drag and drop', () => {
  it('arrasta um arquivo para uma pasta, mostra o preview e suprime o clique final', async () => {
    const onSelectFile = vi.fn();
    const onMoveEntries = vi.fn(async (paths: string[], targetDir: string) =>
      movedTo(paths, targetDir),
    );
    renderTree({ entries: dragEntries, onSelectFile, onMoveEntries }, DRAG_EXPANDED);
    const { centers } = installTreeLayout();

    fireEvent.click(row(/README\.md/));
    expect(onSelectFile).toHaveBeenCalledWith('README.md');
    onSelectFile.mockClear();

    const session = startDrag(centers, 'README.md', centers.get('docs')!);
    expect(document.querySelector('[data-file-tree-drag-preview]')?.textContent).toContain(
      'README.md',
    );
    expect(row('docs').getAttribute('data-drop-target')).toBe('true');
    expect(row(/README\.md/).getAttribute('data-dragging')).toBe('true');

    session.finish();
    // Browsers synthesize a click after the drag; it must not toggle the row or open it.
    fireEvent.click(row(/README\.md/));
    expect(onSelectFile).not.toHaveBeenCalled();

    await waitFor(() => expect(onMoveEntries).toHaveBeenCalledWith(['README.md'], 'docs'));
    await waitFor(() => expect(document.querySelector('[data-file-tree-drag-preview]')).toBeNull());
    expect(onSelectFile).not.toHaveBeenCalled();
  });

  it('arrasta toda a seleção e colapsa filhos de uma pasta selecionada', async () => {
    const onMoveEntries = vi.fn(async (paths: string[], targetDir: string) =>
      movedTo(paths, targetDir),
    );
    renderTree({ entries: dragEntries, onMoveEntries }, DRAG_EXPANDED);
    const { centers } = installTreeLayout();

    fireEvent.click(row(/app\.ts/));
    fireEvent.click(row(/util\.ts/), { ctrlKey: true });
    let session = startDrag(centers, 'src/app.ts', centers.get('docs')!);
    expect(document.querySelector('[data-file-tree-drag-preview]')?.textContent).toContain(
      '2 itens',
    );
    session.finish();
    await waitFor(() =>
      expect(onMoveEntries).toHaveBeenLastCalledWith(['src/app.ts', 'src/util.ts'], 'docs'),
    );

    onMoveEntries.mockClear();
    // Selecting a folder plus one of its children must move only the folder.
    fireEvent.click(row(/README\.md/));
    fireEvent.click(row(/app\.ts/));
    fireEvent.click(row('src'), { ctrlKey: true });
    session = startDrag(centers, 'src', centers.get('docs')!);
    session.finish();
    await waitFor(() => expect(onMoveEntries).toHaveBeenLastCalledWith(['src'], 'docs'));
  });

  it('soltar em um arquivo usa a pasta pai e soltar na área vazia usa a raiz', async () => {
    const onMoveEntries = vi.fn(async (paths: string[], targetDir: string) =>
      movedTo(paths, targetDir),
    );
    renderTree({ entries: dragEntries, onMoveEntries }, DRAG_EXPANDED);
    const { centers, emptyPoint, treeEl } = installTreeLayout();

    fireEvent.click(row(/README\.md/));
    let session = startDrag(centers, 'README.md', centers.get('src/components/Button.tsx')!);
    expect(row('src/components').getAttribute('data-drop-target')).toBe('true');
    session.finish();
    await waitFor(() =>
      expect(onMoveEntries).toHaveBeenLastCalledWith(['README.md'], 'src/components'),
    );

    onMoveEntries.mockClear();
    fireEvent.click(row(/guide\.md/));
    session = startDrag(centers, 'docs/guide.md', emptyPoint);
    expect(treeEl.parentElement?.getAttribute('data-root-drop')).toBe('true');
    session.finish();
    await waitFor(() => expect(onMoveEntries).toHaveBeenLastCalledWith(['docs/guide.md'], ''));
  });

  it('não chama a API ao soltar em si/descendente ou fora da árvore', async () => {
    const onMoveEntries = vi.fn(async (paths: string[], targetDir: string) =>
      movedTo(paths, targetDir),
    );
    renderTree({ entries: dragEntries, onMoveEntries }, DRAG_EXPANDED);
    const { centers } = installTreeLayout();

    fireEvent.click(row(/app\.ts/));
    fireEvent.click(row('src'), { ctrlKey: true });
    let session = startDrag(centers, 'src', centers.get('src/components')!);
    expect(row('src/components').getAttribute('data-drop-target')).toBeNull();
    session.finish();

    fireEvent.click(row(/README\.md/));
    session = startDrag(centers, 'README.md', { x: 400, y: 120 });
    expect(document.querySelector('[data-file-tree-drag-preview]')).toBeTruthy();
    session.finish();

    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(onMoveEntries).not.toHaveBeenCalled();
  });

  it('expande uma pasta colapsada ao pairar durante o arraste', () => {
    vi.useFakeTimers();
    try {
      const onMoveEntries = vi.fn(async (paths: string[], targetDir: string) =>
        movedTo(paths, targetDir),
      );
      const props = renderTree({ entries: dragEntries, onMoveEntries }, DRAG_EXPANDED);
      const { centers } = installTreeLayout();

      fireEvent.click(row(/README\.md/));
      const session = startDrag(centers, 'README.md', centers.get('archive')!);
      expect(row('archive').getAttribute('aria-expanded')).toBe('false');
      act(() => {
        vi.advanceTimersByTime(600);
      });
      expect(props.onToggleDir).toHaveBeenCalledWith('archive');
      expect(row('archive').getAttribute('aria-expanded')).toBe('true');
      session.finish();
    } finally {
      vi.useRealTimers();
    }
  });

  it('cancela o arraste com Escape sem mover e remove o preview', async () => {
    const onMoveEntries = vi.fn(async (paths: string[], targetDir: string) =>
      movedTo(paths, targetDir),
    );
    renderTree({ entries: dragEntries, onMoveEntries }, DRAG_EXPANDED);
    const { centers } = installTreeLayout();

    fireEvent.click(row(/README\.md/));
    const session = startDrag(centers, 'README.md', centers.get('docs')!);
    expect(document.querySelector('[data-file-tree-drag-preview]')).toBeTruthy();
    fireEvent.keyDown(window, { key: 'Escape' });
    session.finish();

    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(onMoveEntries).not.toHaveBeenCalled();
    expect(document.querySelector('[data-file-tree-drag-preview]')).toBeNull();
  });

  it('mantém a seleção quando o backend recusa o movimento', async () => {
    const onMoveEntries = vi.fn(async () => {
      throw new Error('já existe');
    });
    renderTree({ entries: dragEntries, onMoveEntries }, DRAG_EXPANDED);
    const { centers } = installTreeLayout();

    fireEvent.click(row(/README\.md/));
    const session = startDrag(centers, 'README.md', centers.get('docs')!);
    session.finish();

    await waitFor(() => expect(onMoveEntries).toHaveBeenCalledTimes(1));
    expect(row(/README\.md/).getAttribute('aria-selected')).toBe('true');
  });
});
