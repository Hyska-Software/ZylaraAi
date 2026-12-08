// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { diagramFileName, exportDiagramPng, exportDiagramSvg } from '../mermaid/exportDiagram';

const SVG = '<svg viewBox="0 0 200 100" width="100%"><rect width="200" height="100" /></svg>';

describe('Mermaid diagram export', () => {
  let createObjectURL: ReturnType<typeof vi.fn>;
  let revokeObjectURL: ReturnType<typeof vi.fn>;
  let click: ReturnType<typeof vi.fn>;
  let names: string[];

  beforeEach(() => {
    vi.useFakeTimers();
    names = [];
    createObjectURL = vi.fn((blob: Blob) => `blob:${blob.type}`);
    revokeObjectURL = vi.fn();
    click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      names.push(this.download);
    });
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: createObjectURL });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: revokeObjectURL });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: undefined });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: undefined });
  });

  it('builds safe ASCII file names from the diagram title', () => {
    expect(diagramFileName('Fluxo de aprovação', 'png')).toBe('fluxo-de-aprovacao.png');
    expect(diagramFileName('  ', 'svg')).toBe('mermaid-diagram.svg');
  });

  it('downloads the sanitized SVG as a blob', () => {
    expect(exportDiagramSvg(SVG, 'Fluxo')).toBe(true);

    const blob = createObjectURL.mock.calls[0][0] as Blob;
    expect(blob.type).toContain('image/svg+xml');
    expect(names).toEqual(['fluxo.svg']);

    vi.runAllTimers();
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:image/svg+xml;charset=utf-8');
  });

  it('rasterizes the SVG into a 2x PNG canvas and downloads it', async () => {
    const originalImage = window.Image;
    class FakeImage {
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      naturalWidth = 200;
      naturalHeight = 100;
      set src(_value: string) {
        this.onload?.();
      }
    }
    Object.defineProperty(window, 'Image', { configurable: true, value: FakeImage });

    const scale = vi.fn();
    const drawImage = vi.fn();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      scale,
      drawImage,
    } as unknown as CanvasRenderingContext2D);
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(((callback: BlobCallback) => {
      callback(new Blob(['png'], { type: 'image/png' }));
    }) as typeof HTMLCanvasElement.prototype.toBlob);

    try {
      expect(await exportDiagramPng(SVG, 'Fluxo')).toBe(true);
    } finally {
      Object.defineProperty(window, 'Image', { configurable: true, value: originalImage });
    }

    expect(scale).toHaveBeenCalledWith(2, 2);
    expect(drawImage).toHaveBeenCalled();
    expect(names).toEqual(['fluxo.png']);
    expect(createObjectURL).toHaveBeenCalledTimes(2);
  });
});
