import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Maximize2, Minimize2 } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, IconButton } from '@/components/ui';
import { MermaidViewer } from './MermaidViewer';

export interface MermaidModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  svg: string;
  title: string;
}

/** Expanded diagram view: same SVG, larger canvas, optional native fullscreen. */
export function MermaidModal({ open, onOpenChange, svg, title }: MermaidModalProps) {
  const { t } = useTranslation('genui');
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [fullscreen, setFullscreen] = useState(false);

  const supportsFullscreen =
    typeof document !== 'undefined' && typeof document.documentElement.requestFullscreen === 'function';

  useEffect(() => {
    const syncFullscreen = () => setFullscreen(document.fullscreenElement === containerRef.current);
    document.addEventListener('fullscreenchange', syncFullscreen);
    return () => document.removeEventListener('fullscreenchange', syncFullscreen);
  }, []);

  const toggleFullscreen = async () => {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else {
        await containerRef.current?.requestFullscreen();
      }
    } catch {
      // Fullscreen can be denied by the webview; the modal still works.
    }
  };

  const fullscreenControl = supportsFullscreen ? (
    <IconButton
      label={fullscreen ? t('mermaid.exitFullscreen') : t('mermaid.fullscreen')}
      size="sm"
      onClick={() => void toggleFullscreen()}
    >
      {fullscreen ? (
        <Minimize2 aria-hidden className="size-4" strokeWidth={1.8} />
      ) : (
        <Maximize2 aria-hidden className="size-4" strokeWidth={1.8} />
      )}
    </IconButton>
  ) : null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="2xl" className="flex h-[85dvh] max-w-[96vw] p-0">
        <div
          ref={containerRef}
          className="flex min-h-0 flex-1 flex-col bg-surface-raised"
          style={fullscreen ? { width: '100vw', height: '100vh' } : undefined}
        >
          <DialogHeader className="shrink-0 pb-2 pr-12 pt-4">
            <DialogTitle className="truncate">{title}</DialogTitle>
            <DialogDescription className="sr-only">{t('mermaid.keyboardHint')}</DialogDescription>
          </DialogHeader>
          <MermaidViewer
            svg={svg}
            label={title}
            variant="modal"
            className="my-0 min-h-0 flex-1"
            fullscreenControl={fullscreenControl}
          />
        </div>
      </DialogContent>
    </Dialog>
  );
}
