import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ArrowRight, Check, X } from 'lucide-react';
import { toast } from 'sonner';
import {
  asStringArray,
  propNumber,
  propObjectArray,
  propString,
  runGenUIAction,
} from '@/lib/genui';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui';
import { TONE_TEXT } from '../genuiTone';
import type { GenUINodeProps } from './GenUILayout';
import { ExternalButton, GenUIVisual } from './GenUIMedia';

const PANEL = 'genui-tile flex min-w-0 flex-col gap-1.5 p-2.5';

/* --------------------------------- lesson -------------------------------- */

export function GenUILesson({ props }: GenUINodeProps) {
  const { t } = useTranslation('genui');
  const title = propString(props, 'title');
  const objective = propString(props, 'objective');
  if (!title || !objective) return null;
  const prerequisites = asStringArray(props?.prerequisites);
  const sections = propObjectArray(props, 'sections');
  const outcomes = asStringArray(props?.outcomes);

  return (
    <section className="genui-card genui-reveal genui-pad flex min-w-0 flex-col gap-3" aria-label={title}>
      <div className="flex min-w-0 items-start gap-3">
        <GenUIVisual props={props} title={title} aspect="square" className="w-20 shrink-0" />
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <h4 className="text-[13.5px] font-semibold text-foreground">{title}</h4>
          <p className="text-[11.5px] leading-relaxed text-foreground-muted">
            <span className="font-medium text-foreground">{t('lesson.objective')}: </span>{objective}
          </p>
          {prerequisites.length ? (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[10.5px] text-foreground-subtle">{t('lesson.prerequisites')}:</span>
              {prerequisites.map((entry, index) => <Badge key={index} tone="outline" size="sm">{entry}</Badge>)}
            </div>
          ) : null}
        </div>
      </div>
      {sections.length ? (
        <ol className="genui-stagger flex min-w-0 flex-col gap-2.5">
          {sections.map((section, index) => {
            const heading = propString(section, 'title');
            if (!heading) return null;
            return (
              <li key={index} className="genui-reveal flex min-w-0 gap-2.5">
                <span
                  aria-hidden
                  data-tone="accent"
                  className="genui-marker-tile mt-0.5 size-5 rounded-full text-[10px] font-semibold tabular-nums"
                >
                  {index + 1}
                </span>
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <div className="flex flex-wrap items-baseline gap-2">
                    <span className="text-[12px] font-semibold text-foreground">{heading}</span>
                    {propString(section, 'duration') ? (
                      <span className="text-[10.5px] tabular-nums text-foreground-subtle">{propString(section, 'duration')}</span>
                    ) : null}
                  </div>
                  {propString(section, 'summary') ? (
                    <p className="text-[11.5px] leading-relaxed text-foreground-muted">{propString(section, 'summary')}</p>
                  ) : null}
                  <GenUIVisual props={section} title={heading} aspect="wide" className="w-full" />
                </div>
              </li>
            );
          })}
        </ol>
      ) : null}
      {outcomes.length ? (
        <div className="genui-inset flex flex-col gap-1.5 p-2.5">
          <span className="text-[10.5px] font-medium uppercase tracking-wide text-foreground-subtle">{t('lesson.outcomes')}</span>
          <ul className="flex flex-col gap-1">
            {outcomes.map((outcome, index) => (
              <li key={index} className="flex items-start gap-1.5 text-[11.5px] text-foreground-muted">
                <Check aria-hidden className="mt-0.5 size-3 shrink-0 text-success" strokeWidth={2.1} /> {outcome}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {propString(props, 'href') ? <ExternalButton href={propString(props, 'href')} label={t('lesson.open')} className="px-0" /> : null}
    </section>
  );
}

/* -------------------------------- glossary ------------------------------- */

export function GenUIGlossary({ props }: GenUINodeProps) {
  const { t } = useTranslation('genui');
  const items = propObjectArray(props, 'items');
  if (!items.length) return null;
  return (
    <section className="genui-section genui-reveal flex min-w-0 flex-col gap-2" aria-label={propString(props, 'title') || t('glossary.aria')}>
      {propString(props, 'title') ? <h4 className="text-[12px] font-semibold uppercase tracking-wide text-foreground-muted">{propString(props, 'title')}</h4> : null}
      <dl className="genui-stagger flex min-w-0 flex-col gap-2">
        {items.map((item, index) => {
          const term = propString(item, 'term');
          if (!term) return null;
          return (
            <div key={index} className="genui-tile genui-reveal flex min-w-0 gap-2.5 p-2.5">
              <GenUIVisual props={item} title={term} aspect="square" className="size-12 shrink-0 rounded-md" />
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <dt className="text-[12px] font-semibold text-foreground">{term}</dt>
                <dd className="text-[11.5px] leading-relaxed text-foreground-muted">{propString(item, 'definition')}</dd>
                {propString(item, 'href') ? (
                  <ExternalButton href={propString(item, 'href')} label={t('glossary.open', { term })} className="px-0" />
                ) : null}
              </div>
            </div>
          );
        })}
      </dl>
    </section>
  );
}

/* ------------------------------- examplePair ----------------------------- */

export function GenUIExamplePair({ props }: GenUINodeProps) {
  const { t } = useTranslation('genui');
  const before = propString(props, 'before');
  const after = propString(props, 'after');
  if (!before || !after) return null;
  const direction = propString(props, 'direction', 'to');

  return (
    <section className="genui-section genui-reveal flex min-w-0 flex-col gap-2" aria-label={propString(props, 'label') || t('examplePair.aria')}>
      {propString(props, 'label') ? <h4 className="text-[12px] font-semibold uppercase tracking-wide text-foreground-muted">{propString(props, 'label')}</h4> : null}
      <div className="genui-stagger grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2">
        <div className={cn(PANEL, 'genui-reveal')}>
          <span className="text-[10.5px] font-medium uppercase tracking-wide text-foreground-subtle">
            {propString(props, 'beforeTitle') || t('examplePair.before')}
          </span>
          <GenUIVisual props={props} title={t('examplePair.before')} aspect="wide" className="w-full" />
          <p className="whitespace-pre-wrap text-[11.5px] leading-relaxed text-foreground">{before}</p>
        </div>
        <div className={cn(PANEL, 'genui-reveal')} data-tone="accent">
          <span className="flex items-center gap-1 text-[10.5px] font-medium uppercase tracking-wide text-accent">
            {direction === 'to' ? <ArrowRight aria-hidden className="size-3" /> : null}
            {propString(props, 'afterTitle') || t('examplePair.after')}
          </span>
          <p className="whitespace-pre-wrap text-[11.5px] leading-relaxed text-foreground">{after}</p>
        </div>
      </div>
      {propString(props, 'note') ? <p className="text-[11px] leading-relaxed text-foreground-muted">{propString(props, 'note')}</p> : null}
    </section>
  );
}

/* -------------------------------- prosCons ------------------------------- */

export function GenUIProsCons({ props }: GenUINodeProps) {
  const { t } = useTranslation('genui');
  const pros = asStringArray(props?.pros);
  const cons = asStringArray(props?.cons);
  if (!pros.length && !cons.length) return null;
  const columns: { title: string; items: string[]; tone: 'pro' | 'con' }[] = [
    { title: t('prosCons.pros'), items: pros, tone: 'pro' },
    { title: t('prosCons.cons'), items: cons, tone: 'con' },
  ];

  return (
    <section className="genui-card genui-reveal genui-pad flex min-w-0 flex-col gap-2.5" aria-label={propString(props, 'title') || t('prosCons.aria')}>
      {propString(props, 'title') ? <h4 className="text-[12px] font-semibold text-foreground">{propString(props, 'title')}</h4> : null}
      <GenUIVisual props={props} title={propString(props, 'title') || t('prosCons.aria')} aspect="wide" className="w-full" />
      <div className="genui-stagger grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2">
        {columns.map((column) => {
          const tone = column.tone === 'pro' ? 'success' : 'danger';
          return (
            <div key={column.tone} data-tone={tone} className={cn(PANEL, 'genui-reveal')}>
              <span className={cn('text-[10.5px] font-semibold uppercase tracking-wide', TONE_TEXT[tone])}>{column.title}</span>
              <ul className="flex flex-col gap-1">
                {column.items.map((entry, index) => (
                  <li key={index} className="flex items-start gap-1.5 text-[11.5px] leading-relaxed text-foreground-muted">
                    {column.tone === 'pro'
                      ? <Check aria-hidden className="mt-0.5 size-3 shrink-0 text-success" strokeWidth={2.1} />
                      : <X aria-hidden className="mt-0.5 size-3 shrink-0 text-danger" strokeWidth={2.1} />}
                    <span className="min-w-0">{entry}</span>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </div>
      {propString(props, 'summary') ? <p className="text-[11.5px] leading-relaxed text-foreground-muted">{propString(props, 'summary')}</p> : null}
    </section>
  );
}

/* ------------------------------- conceptMap ------------------------------ */

export function GenUIConceptMap({ props }: GenUINodeProps) {
  const { t } = useTranslation('genui');
  const nodes = propObjectArray(props, 'nodes');
  const edges = propObjectArray(props, 'edges');
  if (!nodes.length) return null;
  const ids = new Set(nodes.map((node) => propString(node, 'id')));
  const levels = [0, 1, 2, 3]
    .map((level) => nodes.filter((node) => (propNumber(node, 'level', 0) ?? 0) === level))
    .filter((group) => group.length > 0);
  const validEdges = edges.filter((edge) => ids.has(propString(edge, 'from')) && ids.has(propString(edge, 'to')));

  return (
    <section className="genui-card genui-reveal genui-pad flex min-w-0 flex-col gap-2.5" aria-label={propString(props, 'title') || t('conceptMap.aria')}>
      {propString(props, 'title') ? <h4 className="text-[12px] font-semibold text-foreground">{propString(props, 'title')}</h4> : null}
      <GenUIVisual props={props} title={propString(props, 'title') || t('conceptMap.aria')} aspect="wide" className="w-full" />
      <div className="genui-stagger flex min-w-0 flex-col gap-2">
        {levels.map((group, level) => (
          <div key={level} className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2">
            {group.map((node, index) => {
              const label = propString(node, 'label');
              if (!label) return null;
              return (
                <div key={index} className={cn(PANEL, 'genui-reveal min-w-0')}>
                  <div className="flex min-w-0 items-center gap-2">
                    <GenUIVisual props={node} title={label} aspect="square" className="size-9 shrink-0 rounded-md" />
                    <span className="min-w-0 flex-1 truncate text-[12px] font-semibold text-foreground">{label}</span>
                  </div>
                  {propString(node, 'description') ? (
                    <p className="text-[11px] leading-relaxed text-foreground-muted">{propString(node, 'description')}</p>
                  ) : null}
                </div>
              );
            })}
          </div>
        ))}
      </div>
      {validEdges.length ? (
        <ul className="genui-inset flex min-w-0 flex-col gap-1 p-2.5">
          {validEdges.map((edge, index) => (
            <li key={index} className="flex flex-wrap items-baseline gap-1.5 text-[11px] text-foreground-muted">
              <span className="font-medium text-foreground">{propString(edge, 'from')}</span>
              <ArrowRight aria-hidden className="size-3 text-accent" />
              <span className="font-medium text-foreground">{propString(edge, 'to')}</span>
              {propString(edge, 'label') ? <span className="text-foreground-subtle">— {propString(edge, 'label')}</span> : null}
            </li>
          ))}
        </ul>
      ) : null}
      {validEdges.length < edges.length ? (
        <p className="text-[10.5px] text-foreground-subtle">{t('conceptMap.invalidEdge')}</p>
      ) : null}
    </section>
  );
}

/* ------------------------------ annotatedCode ---------------------------- */

export function GenUIAnnotatedCode({ props }: GenUINodeProps) {
  const { t } = useTranslation('genui');
  const [busy, setBusy] = useState(false);
  const code = propString(props, 'code');
  if (!code) return null;
  const annotations = propObjectArray(props, 'annotations');
  const notes = new Map<number, string>();
  for (const annotation of annotations) {
    const line = propNumber(annotation, 'line');
    if (line !== undefined) notes.set(line, propString(annotation, 'note'));
  }
  const lines = code.split(/\r?\n/);

  const copy = async () => {
    setBusy(true);
    try {
      const result = await runGenUIAction({ label: t('annotatedCode.copy'), copy: code });
      if (!result.ok) toast.error(result.message ?? t('annotatedCode.copyError'));
      else toast.success(t('annotatedCode.copied'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="genui-card genui-reveal flex min-w-0 flex-col gap-0" aria-label={t('annotatedCode.aria')}>
      <div className="genui-card-header flex min-w-0 flex-wrap items-center justify-between gap-2 border-b border-border/70">
        <span className="min-w-0 truncate font-mono text-[11.5px] text-foreground">
          {propString(props, 'language') || t('annotatedCode.aria')}
        </span>
        <button
          type="button"
          disabled={busy}
          onClick={() => void copy()}
          aria-label={t('annotatedCode.copy')}
          className="genui-chip rounded-md px-2 py-1 text-[10px] font-medium text-foreground-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
        >
          {t('annotatedCode.copy')}
        </button>
      </div>
      <div className="genui-card-body flex min-w-0 flex-col gap-2.5">
        <GenUIVisual props={props} title={t('annotatedCode.aria')} aspect="wide" className="w-full" />
        <div className="genui-inset genui-stagger max-h-80 min-w-0 overflow-auto py-1 font-mono text-[11px] leading-relaxed">
          {lines.map((line, index) => {
            const note = notes.get(index + 1);
            return (
              <div
                key={index}
                className={cn(
                  'genui-reveal flex min-w-0 gap-2 px-2',
                  note ? 'border-l-2 border-accent bg-accent-soft/30' : 'border-l-2 border-transparent',
                )}
              >
                <span className="w-7 shrink-0 select-none text-right tabular-nums text-foreground-subtle">{index + 1}</span>
                <span className="min-w-0 flex-1 whitespace-pre-wrap break-all text-foreground">{line}</span>
                {note ? <span className="hidden w-2/5 shrink-0 font-sans text-[10.5px] leading-relaxed text-foreground-muted sm:block">{note}</span> : null}
              </div>
            );
          })}
        </div>
        {notes.size ? (
          <ul className="genui-inset flex flex-col gap-1 p-2.5 sm:hidden">
            {annotations.map((annotation, index) => (
              <li key={index} className="text-[10.5px] text-foreground-muted">
                <span className="font-mono text-foreground-subtle">{propNumber(annotation, 'line')}: </span>
                {propString(annotation, 'note')}
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </section>
  );
}
