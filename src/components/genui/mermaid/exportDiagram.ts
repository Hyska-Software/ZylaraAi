import { parseSvgSize } from './useMermaidViewport';

const PNG_SCALE = 2;

/** ASCII-only, filesystem-safe base name for downloaded diagrams. */
export function diagramFileName(label: string, extension: string): string {
  const base = label
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return `${base || 'mermaid-diagram'}.${extension}`;
}

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = 'noopener';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  // Revoking synchronously can cancel the download in some webviews.
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Downloads the already sanitized Mermaid SVG. */
export function exportDiagramSvg(svg: string, label: string): boolean {
  if (!svg.trim()) return false;
  try {
    downloadBlob(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }), diagramFileName(label, 'svg'));
    return true;
  } catch {
    return false;
  }
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Unable to load the SVG for PNG export'));
    image.src = url;
  });
}

/** Rasterizes the sanitized SVG to a 2x PNG and downloads it. */
export async function exportDiagramPng(svg: string, label: string): Promise<boolean> {
  if (!svg.trim()) return false;
  try {
    const source = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
    const sourceUrl = URL.createObjectURL(source);
    try {
      const image = await loadImage(sourceUrl);
      const size = parseSvgSize(svg);
      const width = image.naturalWidth || size?.width || 0;
      const height = image.naturalHeight || size?.height || 0;
      if (width <= 0 || height <= 0) return false;

      const canvas = document.createElement('canvas');
      canvas.width = Math.round(width * PNG_SCALE);
      canvas.height = Math.round(height * PNG_SCALE);
      const context = canvas.getContext('2d');
      if (!context) return false;
      context.scale(PNG_SCALE, PNG_SCALE);
      context.drawImage(image, 0, 0, width, height);

      const png = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
      if (!png) return false;
      downloadBlob(png, diagramFileName(label, 'png'));
      return true;
    } finally {
      URL.revokeObjectURL(sourceUrl);
    }
  } catch {
    return false;
  }
}
