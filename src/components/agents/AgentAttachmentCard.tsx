import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Download, LoaderCircle } from 'lucide-react';
import { toast } from 'sonner';

import { IconButton } from '@/components/ui';
import { artifactKindMeta } from '@/components/artifacts/kinds';
import { api } from '@/lib/api';
import {
  decodeBase64,
  isPdfRenderCancelled,
  loadPdf,
  renderPdfPage,
  type PdfDocumentHandle,
  type RenderPdfPageHandle,
} from '@/lib/pdf';
import { useUiStore } from '@/lib/store';
import type { Artifact } from '@/lib/types';
import { cn, formatBytes } from '@/lib/utils';

type PreviewState =
  | { status: 'loading' }
  | { status: 'image'; src: string }
  | { status: 'pdf'; handle: PdfDocumentHandle }
  | { status: 'unavailable' };

export interface AgentAttachmentCardProps {
  artifact: Artifact;
  className?: string;
}

/**
 * Inline attachment card of the Agents bubble format: bounded to the message
 * column, with a lazy preview (image thumbnail or first PDF page), kind tile,
 * file name and actions. Any preview failure falls back to the kind icon; the
 * file itself remains a real artifact in the store.
 */
export function AgentAttachmentCard({ artifact, className }: AgentAttachmentCardProps) {
  const { t } = useTranslation('artifacts');
  const meta = artifactKindMeta(artifact.kind);
  const Icon = meta.icon;
  const previewable = artifact.kind === 'image' || artifact.kind === 'pdf';
  const [preview, setPreview] = useState<PreviewState>(() =>
    previewable ? { status: 'loading' } : { status: 'unavailable' },
  );
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    let cancelled = false;
    if (artifact.kind === 'image') {
      setPreview({ status: 'loading' });
      api
        .getArtifactThumbnail(artifact.id)
        .then((thumbnail) => {
          if (cancelled) return;
          setPreview(
            thumbnail
              ? {
                  status: 'image',
                  src: `data:${thumbnail.mime};base64,${thumbnail.dataBase64}`,
                }
              : { status: 'unavailable' },
          );
        })
        .catch(() => {
          if (!cancelled) setPreview({ status: 'unavailable' });
        });
    } else if (artifact.kind === 'pdf') {
      setPreview({ status: 'loading' });
      void (async () => {
        try {
          const content = await api.getArtifactContent(artifact.id);
          if (cancelled) return;
          if (!content?.dataBase64) {
            setPreview({ status: 'unavailable' });
            return;
          }
          const loaded = await loadPdf(decodeBase64(content.dataBase64));
          if (cancelled) {
            await loaded.destroy().catch(() => undefined);
            return;
          }
          setPreview({ status: 'pdf', handle: loaded });
        } catch {
          if (!cancelled) setPreview({ status: 'unavailable' });
        }
      })();
    } else {
      setPreview({ status: 'unavailable' });
    }
    return () => {
      cancelled = true;
    };
  }, [artifact.id, artifact.kind]);

  // The PDF handle owns a worker; release it whenever the preview changes or
  // the card unmounts.
  useEffect(() => {
    if (preview.status !== 'pdf') return;
    const handle = preview.handle;
    return () => {
      void handle.destroy().catch(() => undefined);
    };
  }, [preview]);

  // Render the first PDF page into the small preview canvas. The canvas is only
  // mounted after the handle is ready, so this effect always sees it.
  useEffect(() => {
    if (preview.status !== 'pdf') return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    let active = true;
    let renderHandle: RenderPdfPageHandle | null = null;
    void (async () => {
      try {
        const page = await preview.handle.pdf.getPage(1);
        if (!active) return;
        const naturalWidth = page.getViewport({ scale: 1 }).width;
        const scale = Math.min(1.5, 360 / Math.max(1, naturalWidth));
        renderHandle = renderPdfPage(preview.handle.pdf, 1, canvas, scale, {
          devicePixelRatio:
            typeof window !== 'undefined' ? Math.min(2, window.devicePixelRatio || 1) : 1,
        });
        await renderHandle.promise;
      } catch (error) {
        if (!active || isPdfRenderCancelled(error)) return;
        setPreview({ status: 'unavailable' });
      }
    })();
    return () => {
      active = false;
      renderHandle?.cancel();
    };
  }, [preview]);

  const open = () => {
    useUiStore.getState().setActiveArtifact(artifact.id);
  };

  const save = async () => {
    try {
      const path = await api.saveArtifact(artifact.id, artifact.name);
      if (path) toast.success(t('card.saveSuccess'), { description: path });
    } catch (error) {
      toast.error(t('card.saveError'), {
        description: error instanceof Error ? error.message : String(error),
      });
    }
  };

  return (
    <article
      data-agent-attachment="true"
      className={cn('ui-agent-attachment-card w-full min-w-0 overflow-hidden rounded-2xl', className)}
    >
      <button
        type="button"
        onClick={open}
        aria-label={t('card.openNamed', { name: artifact.name })}
        className="relative block aspect-[16/10] w-full overflow-hidden bg-surface-hover text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
      >
        {preview.status === 'image' ? (
          <img
            src={preview.src}
            alt={t('card.previewAlt', { name: artifact.name })}
            draggable={false}
            className="size-full object-cover"
          />
        ) : null}
        {preview.status === 'pdf' ? (
          <canvas ref={canvasRef} aria-hidden className="size-full object-cover" />
        ) : null}
        {preview.status === 'loading' ? (
          <span className="flex size-full items-center justify-center text-foreground-subtle">
            <LoaderCircle className="size-5 animate-spin motion-reduce:animate-none" />
          </span>
        ) : null}
        {preview.status === 'unavailable' ? (
          <span
            aria-hidden
            className={cn(
              'flex size-full items-center justify-center',
              meta.tone,
            )}
          >
            <Icon className="size-9" strokeWidth={1.5} />
          </span>
        ) : null}
      </button>

      <div className="flex min-w-0 items-center gap-2.5 p-2.5">
        <span
          aria-hidden
          className={cn(
            'flex size-8 shrink-0 items-center justify-center rounded-lg',
            meta.tone,
          )}
        >
          <Icon className="size-4" strokeWidth={1.9} />
        </span>
        <button
          type="button"
          onClick={open}
          className="min-w-0 flex-1 rounded-lg text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
        >
          <span className="block truncate text-[13px] font-medium leading-snug text-foreground">
            {artifact.name}
          </span>
          <span className="mt-0.5 block truncate text-[11px] leading-snug text-foreground-muted tabular-nums">
            {meta.label} · {formatBytes(artifact.size)}
          </span>
        </button>
        <IconButton
          label={t('card.saveNamed', { name: artifact.name })}
          size="sm"
          variant="ghost"
          onClick={() => void save()}
        >
          <Download className="size-3.5" />
        </IconButton>
      </div>
    </article>
  );
}
