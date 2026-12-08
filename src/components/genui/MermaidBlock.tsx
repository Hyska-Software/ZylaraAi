import { useEffect, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/utils';
import { sanitizeSvg } from '@/lib/genui/sanitize';
import { CodeBlock } from './CodeBlock';
import { useIsDark } from './useIsDark';
import { MermaidModal } from './mermaid/MermaidModal';
import { MermaidViewer } from './mermaid/MermaidViewer';

export interface MermaidBlockProps {
  code: string;
  className?: string;
  /** Diagram name used for the canvas label and the expanded modal title. */
  title?: string;
}

let renderCounter = 0;

/**
 * Lazy-loaded Mermaid diagrams. The SVG is generated locally with
 * `securityLevel: 'strict'` and then sanitized before injection.
 */
export function MermaidBlock({ code, className, title }: MermaidBlockProps) {
  const { t } = useTranslation('genui');
  const dark = useIsDark();
  const reactId = useId();
  const [svg, setSvg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState(false);
  const label = title || t('mermaid.title');

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setSvg(null);
    setError(null);

    const renderId = `zylara-mermaid-${reactId.replace(/[^a-zA-Z0-9_-]/g, '')}-${++renderCounter}`;

    void (async () => {
      try {
        const { default: mermaid } = await import('mermaid');
        mermaid.initialize({
          startOnLoad: false,
          securityLevel: 'strict',
          suppressErrorRendering: true,
          theme: dark ? 'dark' : 'neutral',
          fontFamily: "var(--theme-ui-font, 'Inter Variable', ui-sans-serif, system-ui, sans-serif)",
          flowchart: { htmlLabels: false, useMaxWidth: true },
          sequence: { useMaxWidth: true },
        });
        const result = await mermaid.render(renderId, code);
        if (cancelled) return;
        setSvg(sanitizeSvg(result.svg));
      } catch (renderError) {
        if (cancelled) return;
        setError(renderError instanceof Error ? renderError.message : String(renderError));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [code, dark, reactId]);

  if (error) {
    return (
      <div className={cn('my-3 flex flex-col gap-2', className)}>
        <CodeBlock code={code} language="mermaid" title={t('mermaid.title')} maxHeight={340} />
        <p className="text-[11px] leading-relaxed text-foreground-subtle">
          {t('mermaid.renderError', { error })}
        </p>
      </div>
    );
  }

  if (loading || !svg) {
    return (
      <div
        className={cn(
          'my-3 flex h-32 animate-pulse items-center justify-center rounded-xl border border-border bg-surface',
          'motion-reduce:animate-none',
          className,
        )}
        aria-busy
        aria-label={t('mermaid.rendering')}
      >
        <span className="text-[11px] text-foreground-subtle">{t('mermaid.rendering')}</span>
      </div>
    );
  }

  return (
    <>
      <MermaidViewer
        svg={svg}
        label={label}
        className={className}
        onExpand={() => setExpanded(true)}
      />
      {expanded ? (
        <MermaidModal
          open={expanded}
          onOpenChange={setExpanded}
          svg={svg}
          title={label}
        />
      ) : null}
    </>
  );
}
