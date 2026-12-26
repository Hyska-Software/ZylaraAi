// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { toast } from 'sonner';
import { parseGenUI } from '@/lib/genui';
import { GenUIBlock } from '../GenUIBlock';
import { MermaidBlock } from '../MermaidBlock';

const mocks = vi.hoisted(() => ({
  render: vi.fn(),
  initialize: vi.fn(),
  exportSvg: vi.fn(() => true),
  exportPng: vi.fn(async () => true),
}));

vi.mock('mermaid', () => ({
  default: {
    initialize: mocks.initialize,
    render: mocks.render,
  },
}));

vi.mock('../mermaid/exportDiagram', () => ({
  exportDiagramSvg: mocks.exportSvg,
  exportDiagramPng: mocks.exportPng,
}));

vi.mock('sonner', () => ({ toast: { error: vi.fn() } }));

const SVG =
  '<svg viewBox="0 0 200 100" width="100%" style="max-width: 200px;">' +
  '<script>alert(1)</script><g><rect width="200" height="100" /></g></svg>';

const CODE = 'graph TD; A-->B;';

function canvas(): HTMLElement {
  return screen.getByRole('region', { name: 'Tela do diagrama. Arraste para mover, use a roda para ampliar.' });
}

function content(): HTMLElement {
  return canvas().firstElementChild as HTMLElement;
}

describe('MermaidBlock', () => {
  beforeEach(() => {
    mocks.render.mockReset();
    mocks.initialize.mockReset();
    mocks.exportSvg.mockReset().mockReturnValue(true);
    mocks.exportPng.mockReset().mockResolvedValue(true);
    vi.mocked(toast.error).mockClear();
    mocks.render.mockResolvedValue({ svg: SVG });
  });

  afterEach(() => {
    cleanup();
  });

  it('renders the sanitized Mermaid SVG with a whiteboard toolbar', async () => {
    render(<MermaidBlock code={CODE} />);

    expect(await screen.findByRole('img', { name: 'Diagrama Mermaid' })).toBeTruthy();
    expect(mocks.render).toHaveBeenCalledTimes(1);
    expect(mocks.initialize).toHaveBeenCalledWith(expect.objectContaining({ securityLevel: 'strict' }));
    expect(canvas().querySelector('script')).toBeNull();
    expect(screen.getByText('100%')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Expandir diagrama' })).toBeTruthy();
  });

  it('falls back to copyable source when rendering fails', async () => {
    mocks.render.mockRejectedValue(new Error('bad syntax'));

    render(<MermaidBlock code={CODE} />);

    expect(await screen.findByText(/Nao foi possivel renderizar|Não foi possível renderizar/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Copiar código' })).toBeTruthy();
    expect(screen.queryByRole('region')).toBeNull();
  });

  it('zooms with the toolbar and resets to fit', async () => {
    render(<MermaidBlock code={CODE} />);
    await screen.findByRole('img', { name: 'Diagrama Mermaid' });

    fireEvent.click(screen.getByRole('button', { name: 'Aumentar zoom' }));
    expect(await screen.findByText('125%')).toBeTruthy();
    await waitFor(() => expect(content().style.transform).toContain('scale(1.25)'));

    fireEvent.click(screen.getByRole('button', { name: 'Diminuir zoom' }));
    expect(await screen.findByText('100%')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Aumentar zoom' }));
    expect(await screen.findByText('125%')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Ajustar à visualização' }));
    await waitFor(() => {
      expect(screen.getByText('100%')).toBeTruthy();
      expect(content().style.transform).not.toContain('scale(1.25)');
    });
  });

  it('zooms toward the pointer with the mouse wheel', async () => {
    render(<MermaidBlock code={CODE} />);
    await screen.findByRole('img', { name: 'Diagrama Mermaid' });

    fireEvent.wheel(canvas(), {
      deltaY: -120,
      clientX: 50,
      clientY: 40,
    });

    await waitFor(() => expect(screen.queryByText('100%')).toBeNull());
    expect(content().style.transform).toMatch(/translate\([-\d.]+px, [-\d.]+px\) scale\(/);
  });

  it('pans by dragging the canvas at any zoom level', async () => {
    render(<MermaidBlock code={CODE} />);
    await screen.findByRole('img', { name: 'Diagrama Mermaid' });

    fireEvent.pointerDown(content(), { button: 0, pointerId: 1, clientX: 10, clientY: 10 });
    fireEvent.pointerMove(content(), { pointerId: 1, clientX: 60, clientY: 40 });
    fireEvent.pointerUp(content(), { pointerId: 1, clientX: 60, clientY: 40 });

    expect(content().style.transform).toContain('translate(50px, 30px)');
  });

  it('supports keyboard zoom and pan shortcuts', async () => {
    render(<MermaidBlock code={CODE} />);
    await screen.findByRole('img', { name: 'Diagrama Mermaid' });

    fireEvent.keyDown(canvas(), { key: '+' });
    expect(screen.getByText('125%')).toBeTruthy();

    fireEvent.keyDown(canvas(), { key: 'ArrowRight' });
    expect(content().style.transform).toContain('px) scale(1.25)');
    expect(content().style.transform).toContain('40px,');

    fireEvent.keyDown(canvas(), { key: '-' });
    fireEvent.keyDown(canvas(), { key: '0' });
    expect(screen.getByText('100%')).toBeTruthy();
  });

  it('clamps toolbar zoom between 25% and 800%', async () => {
    render(<MermaidBlock code={CODE} />);
    await screen.findByRole('img', { name: 'Diagrama Mermaid' });

    const zoomOut = screen.getByRole('button', { name: 'Diminuir zoom' }) as HTMLButtonElement;
    const zoomIn = screen.getByRole('button', { name: 'Aumentar zoom' }) as HTMLButtonElement;

    for (let index = 0; index < 8; index += 1) fireEvent.click(zoomOut);
    expect(screen.getByText('25%')).toBeTruthy();
    expect(zoomOut.disabled).toBe(true);

    for (let index = 0; index < 20; index += 1) fireEvent.click(zoomIn);
    expect(screen.getByText('800%')).toBeTruthy();
    expect(zoomIn.disabled).toBe(true);
  });

  it('uses native fullscreen in the modal when the webview exposes it', async () => {
    const requestFullscreen = vi.fn(() => Promise.resolve());
    Object.defineProperty(Element.prototype, 'requestFullscreen', {
      configurable: true,
      value: requestFullscreen,
    });
    Object.defineProperty(document, 'fullscreenElement', { configurable: true, value: null });

    try {
      render(<MermaidBlock code={CODE} />);
      await screen.findByRole('img', { name: 'Diagrama Mermaid' });
      fireEvent.click(screen.getByRole('button', { name: 'Expandir diagrama' }));

      const dialog = await screen.findByRole('dialog');
      fireEvent.click(within(dialog).getByRole('button', { name: 'Entrar em tela cheia' }));
      expect(requestFullscreen).toHaveBeenCalledTimes(1);
    } finally {
      Object.defineProperty(Element.prototype, 'requestFullscreen', {
        configurable: true,
        value: undefined,
      });
    }
  });

  it('opens the same diagram in an expanded modal and closes it', async () => {
    render(<MermaidBlock code={CODE} title="Fluxo de aprovação" />);
    await screen.findByRole('img', { name: 'Fluxo de aprovação' });

    fireEvent.click(screen.getByRole('button', { name: 'Expandir diagrama' }));

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Fluxo de aprovação')).toBeTruthy();
    expect(within(dialog).getByRole('img', { name: 'Fluxo de aprovação' })).toBeTruthy();
    expect(mocks.render).toHaveBeenCalledTimes(1);

    fireEvent.click(within(dialog).getByRole('button', { name: 'Fechar' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('exports the sanitized SVG and PNG from the toolbar', async () => {
    render(<MermaidBlock code={CODE} title="Fluxo" />);
    await screen.findByRole('img', { name: 'Fluxo' });

    fireEvent.click(screen.getByRole('button', { name: 'Exportar SVG' }));
    expect(mocks.exportSvg).toHaveBeenCalledWith(expect.stringContaining('<svg'), 'Fluxo');

    fireEvent.click(screen.getByRole('button', { name: 'Exportar PNG' }));
    await waitFor(() => expect(mocks.exportPng).toHaveBeenCalledWith(expect.stringContaining('<svg'), 'Fluxo'));
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('reports a failed export without breaking the viewer', async () => {
    mocks.exportSvg.mockReturnValueOnce(false);

    render(<MermaidBlock code={CODE} />);
    await screen.findByRole('img', { name: 'Diagrama Mermaid' });
    fireEvent.click(screen.getByRole('button', { name: 'Exportar SVG' }));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Não foi possível exportar o diagrama'));
    expect(screen.getByRole('region')).toBeTruthy();
  });

  it('renders a diagram-only GenUI block as the sole root component', async () => {
    const source = JSON.stringify({
      components: [{ type: 'diagram', props: { source: CODE, kind: 'flowchart' } }],
    });
    const parsed = parseGenUI(source);

    expect(parsed.diagnostics).toEqual([]);
    expect(parsed.spec?.components).toHaveLength(1);

    render(<GenUIBlock source={source} />);
    await screen.findByRole('img');
    expect(screen.getAllByRole('region')).toHaveLength(1);
    expect(screen.queryByText(/não suportado/i)).toBeNull();
  });
});
