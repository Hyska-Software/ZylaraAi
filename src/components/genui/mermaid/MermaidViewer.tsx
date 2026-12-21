import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { FileDown, ImageDown, Maximize2, Minimize2, ZoomIn, ZoomOut } from 'lucide-react';
import { toast } from 'sonner';
import { Button, IconButton } from '@/components/ui';
import { cn } from '@/lib/utils';
import { exportDiagramPng, exportDiagramSvg } from './exportDiagram';
import { MAX_ZOOM, MIN_ZOOM, parseSvgSize, useMermaidViewport } from './useMermaidViewport';

export interface MermaidViewerProps {
  /** Sanitized SVG produced by Mermaid. */
  svg: string;
  label: string;
  variant?: 'inline' | 'modal';
  className?: string;
  onExpand?: () => void;
  fullscreenControl?: ReactNode;
}

/** Interactive Mermaid canvas with zoom, drag-to-pan and a compact toolbar. */
export function MermaidViewer({
  svg,
  label,
  variant = 'inline',
  className,
  onExpand,
  fullscreenControl,
}: MermaidViewerProps) {
  const { t } = useTranslation('genui');
  const size = useMemo(() => parseSvgSize(svg), [svg]);
  const view = useMermaidViewport(size);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    view.fit();
  }, [svg, view.fit]);

  const handleExport = async (format: 'svg' | 'png') => {
    setExporting(true);
    try {
      const exported = format === 'svg' ? exportDiagramSvg(svg, label) : await exportDiagramPng(svg, label);
      if (!exported) toast.error(t('mermaid.exportError'));
    } finally {
      setExporting(false);
    }
  };

  const svgClass = size
    ? '[&_svg]:m-0! [&_svg]:block [&_svg]:size-full! [&_svg]:max-w-none!'
    : '[&_svg]:m-0 [&_svg]:block [&_svg]:h-auto [&_svg]:w-full [&_svg]:max-w-none';

  return (
    <div
      className={cn(
        variant === 'modal'
          ? 'flex h-full min-w-0 flex-col overflow-hidden bg-transparent'
          : 'genui-inset genui-reveal my-3 flex min-w-0 flex-col overflow-hidden',
        variant === 'inline' && 'h-[300px]',
        className,
      )}
    >
      <div
        role="toolbar"
        aria-label={t('mermaid.toolbarAria')}
        className="flex shrink-0 flex-wrap items-center gap-1 border-b border-border/70 bg-surface/70 px-2 py-1.5 backdrop-blur-sm"
      >
        <IconButton
          label={t('mermaid.zoomOut')}
          size="sm"
          disabled={view.zoom <= MIN_ZOOM}
          onClick={view.zoomOut}
        >
          <ZoomOut aria-hidden className="size-4" strokeWidth={1.8} />
        </IconButton>
        <span aria-live="polite" className="w-12 text-center text-[11px] tabular-nums text-foreground-muted">
          {Math.round(view.zoom * 100)}%
        </span>
        <IconButton
          label={t('mermaid.zoomIn')}
          size="sm"
          disabled={view.zoom >= MAX_ZOOM}
          onClick={view.zoomIn}
        >
          <ZoomIn aria-hidden className="size-4" strokeWidth={1.8} />
        </IconButton>
        <span aria-hidden className="mx-1 h-4 w-px bg-border" />
        <IconButton label={t('mermaid.fit')} size="sm" onClick={view.fit}>
          <Minimize2 aria-hidden className="size-4" strokeWidth={1.8} />
        </IconButton>
        <IconButton label={t('mermaid.actualSize')} size="sm" onClick={view.actualSize}>
          <Maximize2 aria-hidden className="size-4" strokeWidth={1.8} />
        </IconButton>
        <span aria-hidden className="mx-1 h-4 w-px bg-border" />
        <IconButton
          label={t('mermaid.exportSvg')}
          size="sm"
          disabled={exporting}
          onClick={() => void handleExport('svg')}
        >
          <FileDown aria-hidden className="size-4" strokeWidth={1.8} />
        </IconButton>
        <IconButton
          label={t('mermaid.exportPng')}
          size="sm"
          disabled={exporting}
          onClick={() => void handleExport('png')}
        >
          <ImageDown aria-hidden className="size-4" strokeWidth={1.8} />
        </IconButton>
        {fullscreenControl}
        {onExpand ? (
          <>
            <span className="flex-1" />
            <Button size="sm" variant="ghost" leftIcon={<Maximize2 aria-hidden className="size-3.5" />} onClick={onExpand}>
              {t('mermaid.expand')}
            </Button>
          </>
        ) : null}
      </div>
      <div
        ref={view.stageRef}
        role="region"
        aria-label={t('mermaid.viewportAria')}
        tabIndex={0}
        onKeyDown={view.handleKeyDown}
        className="relative min-h-0 flex-1 overflow-hidden outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/40"
      >
        <div
          style={view.contentStyle}
          className={cn(
            'absolute left-0 top-0 touch-none select-none',
            size ? 'size-full' : 'w-max',
            view.dragging ? 'cursor-grabbing' : 'cursor-grab',
          )}
          onPointerDown={view.onPointerDown}
          onPointerMove={view.onPointerMove}
          onPointerUp={view.onPointerUp}
          onPointerCancel={view.onPointerUp}
          onPointerLeave={view.onPointerLeave}
        >
          <div role="img" aria-label={label} className={svgClass} dangerouslySetInnerHTML={{ __html: svg }} />
        </div>
      </div>
    </div>
  );
}
