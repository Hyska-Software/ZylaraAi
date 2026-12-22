/**
 * Presentational primitives shared by the context manager and cache panels.
 * They intentionally render no SVG: the context popover keeps its icon-free
 * accessibility contract (only the outer trigger carries decorative glyphs).
 */
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import {
  CONTEXT_DOT_TONE_CLASS,
  CONTEXT_PILL_CLASS,
  CONTEXT_PILL_TONE_CLASS,
  CONTEXT_ROW_CLASS,
  CONTEXT_ROW_LABEL_CLASS,
  CONTEXT_ROW_VALUE_CLASS,
  CONTEXT_SECTION_CLASS,
  CONTEXT_SECTION_META_CLASS,
  CONTEXT_SECTION_TITLE_CLASS,
  type ContextTone,
} from './contextMeterStyles';

export interface ContextSectionProps {
  title?: ReactNode;
  meta?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
}

/** Inset Clesson section with a titled header and optional trailing meta. */
export function ContextSection({
  title,
  meta,
  children,
  className,
  bodyClassName,
}: ContextSectionProps) {
  return (
    <section className={cn(CONTEXT_SECTION_CLASS, 'flex flex-col', className)}>
      {title || meta ? (
        <div className="flex min-w-0 items-center justify-between gap-3">
          {title ? <p className={CONTEXT_SECTION_TITLE_CLASS}>{title}</p> : <span className="min-w-0 flex-1" />}
          {meta ? <div className={CONTEXT_SECTION_META_CLASS}>{meta}</div> : null}
        </div>
      ) : null}
      <div className={cn(title || meta ? 'mt-2' : '', bodyClassName ?? 'flex flex-col gap-1.5')}>
        {children}
      </div>
    </section>
  );
}

export interface ContextRowProps {
  label: ReactNode;
  value: ReactNode;
  title?: string;
  className?: string;
}

/** Compact label/value row with tabular numbers. */
export function ContextRow({ label, value, title, className }: ContextRowProps) {
  return (
    <div className={cn(CONTEXT_ROW_CLASS, className)}>
      <span className={CONTEXT_ROW_LABEL_CLASS}>{label}</span>
      <span className={CONTEXT_ROW_VALUE_CLASS} title={title}>
        {value}
      </span>
    </div>
  );
}

export interface ContextStatusPillProps {
  tone: ContextTone;
  children: ReactNode;
  /** Show a leading semantic status dot (decorative). */
  dot?: boolean;
  className?: string;
  title?: string;
}

/** Soft semantic pill with optional status dot. */
export function ContextStatusPill({
  tone,
  children,
  dot = false,
  className,
  title,
}: ContextStatusPillProps) {
  return (
    <span
      className={cn(CONTEXT_PILL_CLASS, CONTEXT_PILL_TONE_CLASS[tone], className)}
      title={title}
    >
      {dot ? (
        <span aria-hidden className={cn('size-1.5 shrink-0 rounded-full', CONTEXT_DOT_TONE_CLASS[tone])} />
      ) : null}
      {children}
    </span>
  );
}
