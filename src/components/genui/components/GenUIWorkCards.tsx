import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import {
  asStringArray,
  propBool,
  propNumber,
  propObjectArray,
  propString,
  runGenUIAction,
  type GenUIValue,
} from '@/lib/genui';
import { cn } from '@/lib/utils';
import { Badge, ProgressBar } from '@/components/ui';
import { TONE_TEXT, badgeTone, isLiveStatus, testRunTone } from '../genuiTone';
import type { GenUINodeProps } from './GenUILayout';
import { ExternalButton, SafeMediaImage, uiText } from './GenUIMedia';

function StatusBadge({ status }: { status: string }) {
  const { t } = useTranslation('genui');
  const tone = badgeTone(status);
  return (
    <Badge tone={tone} size="sm">
      {isLiveStatus(status) ? <span aria-hidden className="genui-live-dot" /> : null}
      {uiText(t(`genuiStatus.${status}`, { defaultValue: status }))}
    </Badge>
  );
}

function DetailLink({ item, label }: { item: Record<string, GenUIValue> | undefined; label: string }) {
  const { t } = useTranslation('genui');
  const href = propString(item, 'href');
  if (!href) return null;
  return (
    <ExternalButton
      href={href}
      label={label}
      ariaLabel={t('media.openAria', { label: propString(item, 'name') || propString(item, 'title') || label })}
      className="px-0"
    />
  );
}

/* ------------------------------- comparison ----------------------------- */

export function GenUIComparison({ props }: GenUINodeProps) {
  const { t } = useTranslation('genui');
  const title = propString(props, 'title');
  const items = propObjectArray(props, 'items');
  if (!items.length) return null;

  return (
    <section className="genui-section genui-reveal flex min-w-0 flex-col gap-2.5" aria-label={title || t('comparison.aria')}>
      {title ? <h4 className="text-[12px] font-semibold uppercase tracking-wide text-foreground-muted">{title}</h4> : null}
      <div className="genui-stagger grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2">
        {items.map((item, index) => {
          const name = propString(item, 'name');
          if (!name) return null;
          const image = propString(item, 'image');
          const highlights = asStringArray(item.highlights);
          const recommended = propBool(item, 'recommended');
          return (
            <div
              key={index}
              data-recommended={recommended ? 'true' : undefined}
              data-variant={recommended ? 'accent' : 'muted'}
              className="genui-card genui-reveal genui-pad genui-lift flex min-w-0 flex-col gap-2"
            >
              <div className="flex min-w-0 items-center gap-2">
                {image ? (
                  <SafeMediaImage src={image} alt={propString(item, 'alt') || name} aspect="square" className="size-9 shrink-0 rounded-md" />
                ) : null}
                <span className="min-w-0 flex-1 truncate text-[12.5px] font-semibold text-foreground">{name}</span>
                {recommended ? <Badge tone="accent" size="sm">{t('comparison.recommended')}</Badge> : null}
                {propString(item, 'badge') && !recommended ? (
                  <Badge tone="outline" size="sm">{propString(item, 'badge')}</Badge>
                ) : null}
              </div>
              {propString(item, 'price') ? (
                <span className="text-base font-semibold tabular-nums text-foreground">{propString(item, 'price')}</span>
              ) : null}
              {propString(item, 'summary') ? (
                <p className="text-[11.5px] leading-relaxed text-foreground-muted">{propString(item, 'summary')}</p>
              ) : null}
              {highlights.length ? (
                <ul className="flex flex-col gap-1">
                  {highlights.map((highlight, highlightIndex) => (
                    <li key={highlightIndex} className="flex gap-1.5 text-[11.5px] text-foreground-muted">
                      <span aria-hidden className="mt-[0.42rem] size-1 shrink-0 rounded-full bg-accent" />
                      <span className="min-w-0">{highlight}</span>
                    </li>
                  ))}
                </ul>
              ) : null}
              <div className="mt-auto">
                <DetailLink item={item} label={t('comparison.open', { name })} />
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

/* -------------------------------- codeDiff ------------------------------ */

export function GenUICodeDiff({ props }: GenUINodeProps) {
  const { t } = useTranslation('genui');
  const file = propString(props, 'file');
  const lines = propObjectArray(props, 'lines');
  if (!file || !lines.length) return null;
  const additions = propNumber(props, 'additions');
  const deletions = propNumber(props, 'deletions');

  return (
    <div className="genui-card genui-reveal flex min-w-0 flex-col">
      <div className="genui-card-header flex min-w-0 flex-wrap items-center gap-2 border-b border-border/70">
        <span className="min-w-0 truncate font-mono text-[11.5px] font-medium text-foreground">{file}</span>
        {additions !== undefined ? <span className="text-[11px] tabular-nums text-success">+{additions}</span> : null}
        {deletions !== undefined ? <span className="text-[11px] tabular-nums text-danger">-{deletions}</span> : null}
        <DetailLink item={props} label={t('codeDiff.open')} />
      </div>
      <div className="genui-card-body">
        <div className="genui-inset genui-stagger max-h-72 min-w-0 overflow-auto py-1 font-mono text-[11.5px] leading-relaxed">
          {lines.map((line, index) => {
            const kind = propString(line, 'kind');
            const oldLine = propNumber(line, 'oldLine');
            const newLine = propNumber(line, 'newLine');
            const marker = kind === 'add' ? '+' : kind === 'remove' ? '−' : ' ';
            return (
              <div
                key={index}
                data-kind={kind || 'context'}
                className={cn(
                  'genui-reveal flex min-w-0 gap-2 px-2',
                  kind === 'add'
                    ? 'border-l-2 border-success bg-success-soft/30'
                    : kind === 'remove'
                      ? 'border-l-2 border-danger bg-danger-soft/30'
                      : 'border-l-2 border-transparent',
                )}
              >
                <span className="w-8 shrink-0 select-none text-right tabular-nums text-foreground-subtle">
                  {newLine ?? oldLine ?? ''}
                </span>
                <span className="w-3 shrink-0 select-none tabular-nums text-foreground-subtle">{marker}</span>
                <span className={cn('min-w-0 whitespace-pre-wrap break-all', kind === 'add' ? 'text-success' : kind === 'remove' ? 'text-danger' : 'text-foreground-muted')}>
                  {propString(line, 'text')}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/* -------------------------------- terminal ------------------------------ */

export function GenUITerminal({ props }: GenUINodeProps) {
  const { t } = useTranslation('genui');
  const [busy, setBusy] = useState(false);
  const command = propString(props, 'command');
  if (!command) return null;
  const output = propString(props, 'output');
  const exitCode = propNumber(props, 'exitCode', 0) ?? 0;
  const duration = propString(props, 'duration');
  const cwd = propString(props, 'cwd');
  const exitTone = exitCode === 0 ? 'success' : 'danger';

  const copy = async () => {
    setBusy(true);
    try {
      const result = await runGenUIAction({ label: t('terminal.copy'), copy: command });
      if (!result.ok) toast.error(result.message ?? t('terminal.copyError'));
      else toast.success(t('terminal.copied'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="genui-card genui-reveal flex min-w-0 flex-col">
      <div className="genui-card-body flex min-w-0 flex-col gap-2.5">
        <div className="genui-inset flex min-w-0 items-start gap-2 px-2.5 py-2">
          <span aria-hidden className="select-none font-mono text-[11.5px] text-accent">$</span>
          <code className="min-w-0 flex-1 whitespace-pre-wrap break-all font-mono text-[11.5px] text-foreground">{command}</code>
          <button
            type="button"
            disabled={busy}
            onClick={() => void copy()}
            aria-label={t('terminal.copy')}
            className="genui-chip shrink-0 rounded-md px-2 py-1 text-[10px] font-medium text-foreground-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
          >
            {t('terminal.copy')}
          </button>
        </div>
        {output ? (
          <pre className="genui-inset max-h-64 min-w-0 overflow-auto whitespace-pre-wrap break-all p-2.5 font-mono text-[11px] leading-relaxed text-foreground-muted">
            {output}
          </pre>
        ) : null}
        <div className="genui-meta flex flex-wrap items-center gap-x-3 gap-y-1 text-[10.5px] text-foreground-subtle">
          {cwd ? <span className="min-w-0 truncate font-mono">{cwd}</span> : null}
          <span data-tone={exitTone} className={cn('tabular-nums', TONE_TEXT[exitTone])}>
            {t('terminal.exitCode', { code: exitCode })}
          </span>
          {duration ? <span className="tabular-nums">{duration}</span> : null}
        </div>
      </div>
    </div>
  );
}

/* ------------------------------- fileChanges ----------------------------- */

export function GenUIFileChanges({ props }: GenUINodeProps) {
  const { t } = useTranslation('genui');
  const title = propString(props, 'title');
  const files = propObjectArray(props, 'files');
  if (!files.length) return null;

  return (
    <section className="genui-section genui-reveal flex min-w-0 flex-col gap-2.5" aria-label={title || t('fileChanges.aria')}>
      {title ? <h4 className="text-[12px] font-semibold uppercase tracking-wide text-foreground-muted">{title}</h4> : null}
      {propString(props, 'summary') ? (
        <p className="text-[11.5px] text-foreground-muted">{propString(props, 'summary')}</p>
      ) : null}
      <ul className="genui-list-frame genui-stagger flex min-w-0 flex-col divide-y divide-border/70 overflow-hidden">
        {files.map((file, index) => {
          const path = propString(file, 'path');
          if (!path) return null;
          const additions = propNumber(file, 'additions');
          const deletions = propNumber(file, 'deletions');
          return (
            <li
              key={index}
              className="genui-reveal flex min-w-0 flex-wrap items-center gap-2 px-3 py-2 transition-colors duration-150 hover:bg-accent-soft/25"
            >
              <StatusBadge status={propString(file, 'status', 'modified')} />
              <span className="min-w-0 flex-1 truncate font-mono text-[11.5px] text-foreground" title={path}>{path}</span>
              {additions !== undefined ? <span className="text-[10.5px] tabular-nums text-success">+{additions}</span> : null}
              {deletions !== undefined ? <span className="text-[10.5px] tabular-nums text-danger">-{deletions}</span> : null}
            </li>
          );
        })}
      </ul>
      <DetailLink item={props} label={t('fileChanges.open')} />
    </section>
  );
}

/* -------------------------------- testRun ------------------------------- */

export function GenUITestRun({ props }: GenUINodeProps) {
  const { t } = useTranslation('genui');
  const passed = propNumber(props, 'passed', 0) ?? 0;
  const failed = propNumber(props, 'failed', 0) ?? 0;
  const skipped = propNumber(props, 'skipped', 0) ?? 0;
  const duration = propString(props, 'duration');
  const command = propString(props, 'command');
  const failures = propObjectArray(props, 'failures');
  const tone = testRunTone(passed, failed);
  const total = passed + failed;

  return (
    <div data-tone={tone} className="genui-card genui-reveal flex min-w-0 flex-col">
      <div className="genui-card-body flex min-w-0 flex-col gap-2.5">
        <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1 text-[11.5px] font-medium tabular-nums">
          <span className="text-success">{t('testRun.passed', { count: passed })}</span>
          <span className={cn(failed > 0 ? 'text-danger' : 'text-foreground-muted')}>
            {t('testRun.failed', { count: failed })}
          </span>
          {skipped > 0 ? <span className="text-foreground-subtle">{t('testRun.skipped', { count: skipped })}</span> : null}
          {duration ? <span className="text-foreground-subtle">{duration}</span> : null}
        </div>
        {total > 0 ? (
          <ProgressBar
            value={Math.round((passed / total) * 100)}
            size="sm"
            tone={failed > 0 ? 'danger' : 'success'}
            label={t('testRun.passed', { count: passed })}
          />
        ) : null}
        {command ? (
          <code className="genui-inset min-w-0 truncate px-2 py-1.5 font-mono text-[10.5px] text-foreground-subtle">
            {command}
          </code>
        ) : null}
        {failures.length ? (
          <ul className="genui-stagger flex min-w-0 flex-col gap-1.5">
            {failures.map((failure, index) => (
              <li
                key={index}
                className="genui-reveal min-w-0 rounded-r-lg border-l-2 border-danger bg-danger-soft/35 px-2.5 py-1.5"
              >
                <span className="block min-w-0 truncate font-mono text-[11px] text-foreground">{propString(failure, 'name')}</span>
                {propString(failure, 'message') ? (
                  <span className="block min-w-0 whitespace-pre-wrap break-all text-[10.5px] text-foreground-muted">
                    {propString(failure, 'message')}
                  </span>
                ) : null}
                {propString(failure, 'file') ? (
                  <span className="block min-w-0 truncate font-mono text-[10px] text-foreground-subtle">
                    {propString(failure, 'file')}
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        ) : null}
        <DetailLink item={props} label={t('testRun.open')} />
      </div>
    </div>
  );
}

/* ------------------------------ activityFeed ----------------------------- */

export function GenUIActivityFeed({ props }: GenUINodeProps) {
  const { t } = useTranslation('genui');
  const title = propString(props, 'title');
  const items = propObjectArray(props, 'items');
  if (!items.length) return null;

  return (
    <section className="genui-section genui-reveal flex min-w-0 flex-col gap-2" aria-label={title || t('activityFeed.aria')}>
      {title ? <h4 className="text-[12px] font-semibold uppercase tracking-wide text-foreground-muted">{title}</h4> : null}
      <ul className="genui-stagger flex min-w-0 flex-col gap-1">
        {items.map((item, index) => {
          const actor = propString(item, 'actor');
          const action = propString(item, 'action');
          if (!actor || !action) return null;
          const avatar = propString(item, 'avatar');
          const href = propString(item, 'href');
          const status = propString(item, 'status');
          const body = (
            <span className="flex min-w-0 flex-col gap-0.5">
              <span className="text-[12px] text-foreground">
                <span className="font-semibold">{actor}</span> {action}
                {propString(item, 'target') ? <span className="font-medium"> {propString(item, 'target')}</span> : null}
              </span>
              {propString(item, 'time') ? (
                <span className="text-[10.5px] text-foreground-subtle">{propString(item, 'time')}</span>
              ) : null}
            </span>
          );
          return (
            <li
              key={index}
              className="genui-reveal flex min-w-0 items-center gap-2 rounded-[var(--genui-radius)] px-2 py-1.5 transition-colors duration-150 hover:bg-surface-hover/55"
            >
              {avatar ? (
                <SafeMediaImage
                  src={avatar}
                  alt={propString(item, 'alt') || actor}
                  aspect="square"
                  className="size-8 shrink-0 rounded-full"
                />
              ) : null}
              <div className="min-w-0 flex-1">
                {href ? (
                  <ExternalButton
                    href={href}
                    label={action}
                    ariaLabel={t('media.openAria', { label: `${actor} ${action}` })}
                    showIcon={false}
                    className="flex w-full p-0 text-left"
                  >
                    {body}
                  </ExternalButton>
                ) : (
                  body
                )}
              </div>
              {status ? <StatusBadge status={status} /> : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
