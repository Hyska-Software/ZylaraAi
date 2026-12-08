import { useMemo } from 'react';
import katex from 'katex';
import { useTranslation } from 'react-i18next';
import { propBool, propString, sanitizeMathHtml } from '@/lib/genui';
import type { GenUINodeProps } from './GenUILayout';
import { GenUIVisual } from './GenUIMedia';
import { MermaidBlock } from '../MermaidBlock';

/* -------------------------------- equation ------------------------------- */

export function GenUIEquation({ props }: GenUINodeProps) {
  const { t } = useTranslation('genui');
  const latex = propString(props, 'latex');
  if (!latex) return null;
  const display = propBool(props, 'display', true);
  const html = useMemo(() => {
    try {
      const rendered = katex.renderToString(latex, {
        displayMode: display,
        throwOnError: false,
        trust: false,
        strict: 'ignore',
      });
      return /katex-error/.test(rendered) ? '' : sanitizeMathHtml(rendered);
    } catch {
      return '';
    }
  }, [latex, display]);

  return (
    <figure className="flex min-w-0 flex-col gap-2 rounded-xl border border-border bg-surface-raised p-3">
      <GenUIVisual props={props} title={t('equation.aria')} aspect="wide" className="w-full" />
      {html ? (
        <div
          role="math"
          aria-label={latex}
          className="min-w-0 overflow-x-auto py-1 text-[13px] text-foreground"
          dangerouslySetInnerHTML={{ __html: html }}
        />
      ) : (
        <code className="min-w-0 whitespace-pre-wrap break-all font-mono text-[11.5px] text-foreground" aria-label={latex}>
          {latex}
        </code>
      )}
      {propString(props, 'caption') ? (
        <figcaption className="text-[11px] leading-relaxed text-foreground-subtle">{propString(props, 'caption')}</figcaption>
      ) : null}
    </figure>
  );
}

/* -------------------------------- diagram -------------------------------- */

export function GenUIDiagram({ props }: GenUINodeProps) {
  const { t } = useTranslation('genui');
  const source = propString(props, 'source');
  const title = propString(props, 'title');
  const kind = propString(props, 'kind');
  if (!source) return null;
  // `kind` is a validated Mermaid kind; it names the diagram when there is no title.
  const label = title || (kind ? t('diagram.kindAria', { kind }) : t('diagram.aria'));

  return (
    <figure className="flex min-w-0 flex-col gap-1 rounded-xl border border-border bg-surface-raised px-2 py-1">
      <GenUIVisual props={props} title={label} aspect="wide" className="w-full" />
      {title ? (
        <figcaption className="px-1 text-[11.5px] font-semibold text-foreground">{title}</figcaption>
      ) : null}
      <MermaidBlock code={source} title={label} className="my-0 border-0 bg-transparent px-0 py-0" />
      {propString(props, 'caption') ? (
        <figcaption className="px-1 text-[11px] leading-relaxed text-foreground-subtle">{propString(props, 'caption')}</figcaption>
      ) : null}
    </figure>
  );
}
