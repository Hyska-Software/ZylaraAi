import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AlertCircle,
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  CheckCircle2,
  ExternalLink,
  Info,
  Minus,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { formatNumber } from '@/lib/i18n/format';
import { sanitizeSvgDataUri } from '@/lib/genui';
import { openExternal } from '@/lib/genui/open-external';
import {
  asStringArray,
  propArray,
  propBool,
  propNumber,
  propObjectArray,
  propString,
  type GenUIValue,
} from '@/lib/genui/schema';
import { Badge, ProgressBar } from '@/components/ui';
import { CodeBlock } from '../CodeBlock';
import { genUIIcon } from '../icons';
import { TONE_TEXT, timelineTone, trendTone, type GenUITone } from '../genuiTone';
import { statusKey, statusMeta } from './status';
import { isSafeGenUIImage } from './GenUIMedia';
import type { GenUINodeProps } from './GenUILayout';

/* -------------------------------- stat -------------------------------- */

export function GenUIStat({ props }: GenUINodeProps) {
  const { t } = useTranslation('genui');
  const label = propString(props, 'label', t('stat.defaultLabel'));
  const value = propString(props, 'value', '—');
  const hint = propString(props, 'hint');
  const trend = propString(props, 'trend');
  const tone = trendTone(trend);
  const TrendIcon =
    trend === 'up' ? ArrowUpRight : trend === 'down' ? ArrowDownRight : trend === 'flat' ? Minus : null;

  return (
    <div
      data-trend={trend || undefined}
      data-tone={tone === 'neutral' ? undefined : tone}
      className="genui-tile genui-reveal flex min-w-0 flex-col p-3.5"
    >
      <span className="genui-meta truncate text-[11px] font-medium uppercase tracking-wide text-foreground-subtle">
        {label}
      </span>
      <div className="mt-1 flex items-baseline gap-2">
        <span className="genui-stat-value text-xl font-semibold tracking-tight tabular-nums text-foreground">
          {value}
        </span>
        {TrendIcon ? (
          <TrendIcon
            aria-hidden
            className={cn('size-4 self-center', TONE_TEXT[tone])}
            strokeWidth={2}
          />
        ) : null}
      </div>
      {hint ? <p className="mt-1 text-[11px] leading-relaxed text-foreground-muted">{hint}</p> : null}
    </div>
  );
}

/* ------------------------------ progress ------------------------------ */

export function GenUIProgress({ props }: GenUINodeProps) {
  const { t } = useTranslation('genui');
  const label = propString(props, 'label');
  const fallbackLabel = t('progress.defaultLabel');
  const suffix = propString(props, 'suffix');
  const max = Math.abs(propNumber(props, 'max', 100) ?? 100) || 100;
  const rawValue = Math.min(max, Math.max(0, propNumber(props, 'value', 0) ?? 0));
  // `max: 1` costuma representar uma fração 0–1: a leitura correta é a
  // porcentagem, nunca "50/1". Com `max: 100` a barra também é percentual.
  const pct = Math.round((max === 1 ? rawValue : rawValue / max) * 100);
  const display = suffix
    ? `${formatNumber(rawValue)}${suffix}`
    : max === 100 || max === 1
      ? `${formatNumber(pct)}%`
      : `${formatNumber(rawValue)}/${formatNumber(max)}`;
  const complete = pct >= 100;

  return (
    <div
      data-complete={complete ? 'true' : undefined}
      data-tone={complete ? 'success' : 'accent'}
      className="genui-progress genui-reveal flex min-w-0 flex-col gap-1.5"
    >
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-[12.5px] text-foreground-muted">{label || fallbackLabel}</span>
        <span className={cn('text-xs tabular-nums', complete ? 'text-success' : 'text-foreground')}>
          {display}
        </span>
      </div>
      <ProgressBar
        value={pct}
        size="md"
        tone={complete ? 'success' : 'accent'}
        label={label || fallbackLabel}
        className="genui-progress-track"
      />
    </div>
  );
}

/* ------------------------------- timeline ----------------------------- */

const TIMELINE_LABEL_KEY = {
  done: 'status.done',
  active: 'status.active',
  pending: 'status.pending',
  error: 'status.error',
} as const;

type TimelineStatus = keyof typeof TIMELINE_LABEL_KEY;

export function GenUITimeline({ props }: GenUINodeProps) {
  const { t } = useTranslation('genui');
  const items = propObjectArray(props, 'items');
  if (!items.length) return null;

  return (
    <ol className="genui-timeline genui-stagger relative flex flex-col gap-3 pl-4">
      <span
        aria-hidden
        className="absolute inset-y-1 left-[5px] w-px bg-gradient-to-b from-accent/45 via-border to-transparent"
      />
      {items.map((item, index) => {
        const statusRaw = propString(item, 'status', 'pending');
        const status: TimelineStatus = statusRaw in TIMELINE_LABEL_KEY ? (statusRaw as TimelineStatus) : 'pending';
        const tone = timelineTone(status);
        const statusLabel = t(TIMELINE_LABEL_KEY[status]);
        const title = propString(item, 'title', t('timeline.defaultTitle', { index: index + 1 }));
        const description = propString(item, 'description');
        const time = propString(item, 'time');
        return (
          <li key={index} data-status={status} data-tone={tone} className="genui-reveal relative">
            <span
              aria-hidden
              className={cn(
                'absolute -left-4 top-1 ring-4 ring-surface-raised',
                status === 'active' ? 'genui-live-dot' : 'genui-tone-dot',
              )}
            />
            <div className="flex flex-wrap items-baseline justify-between gap-x-3">
              <span className="flex min-w-0 flex-wrap items-baseline gap-x-2">
                <span className="text-[12.5px] font-medium text-foreground">{title}</span>
                {/* O status nunca depende só da cor do dot. */}
                {status === 'pending' ? (
                  <span className="sr-only">{statusLabel}</span>
                ) : (
                  <span className={cn('text-[11px] font-medium', TONE_TEXT[tone])}>{statusLabel}</span>
                )}
              </span>
              {time ? <span className="text-[11px] tabular-nums text-foreground-subtle">{time}</span> : null}
            </div>
            {description ? (
              <p className="mt-0.5 text-xs leading-relaxed text-foreground-muted">{description}</p>
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}

/* -------------------------------- steps ------------------------------- */

export function GenUISteps({ props }: GenUINodeProps) {
  const rawItems = propArray(props, 'items') ?? [];
  // No contrato `current` é 1-based (0 = nenhum passo atual).
  const current = propNumber(props, 'current', 0) ?? 0;
  const activeIndex = current > 0 ? current - 1 : -1;
  const items = rawItems
    .map((entry) => {
      if (typeof entry === 'string' || typeof entry === 'number') {
        return { title: String(entry), description: '' };
      }
      if (typeof entry === 'object' && entry !== null && !Array.isArray(entry)) {
        return {
          title: propString(entry, 'title', ''),
          description: propString(entry, 'description'),
        };
      }
      return null;
    })
    .filter((entry): entry is { title: string; description: string } => entry !== null && entry.title !== '');
  if (!items.length) return null;

  return (
    <ol className="genui-steps genui-stagger flex flex-col gap-2.5">
      {items.map((item, index) => {
        const state = index < activeIndex ? 'done' : index === activeIndex ? 'active' : 'todo';
        return (
          <li key={index} data-state={state} className="genui-reveal flex gap-2.5">
            <span
              aria-hidden
              data-tone={state === 'done' ? 'success' : state === 'active' ? 'accent' : 'neutral'}
              className={cn(
                'genui-marker-tile mt-0.5 size-5 rounded-full text-[10px] font-semibold tabular-nums',
                state === 'active' && 'shadow-[0_0_0_3px_var(--accent-ring)]',
              )}
            >
              {state === 'done' ? <CheckCircle2 className="size-3" /> : index + 1}
            </span>
            <div className="min-w-0 pt-0.5">
              <p
                aria-current={state === 'active' ? 'step' : undefined}
                className={cn(
                  'text-[12.5px] font-medium',
                  state === 'todo' ? 'text-foreground-muted' : 'text-foreground',
                )}
              >
                {item.title}
              </p>
              {item.description ? (
                <p className="mt-0.5 text-xs leading-relaxed text-foreground-muted">{item.description}</p>
              ) : null}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

/* ------------------------------- callout ------------------------------ */

const CALLOUTS: Record<
  string,
  { tone: GenUITone; icon: typeof Info }
> = {
  info: { tone: 'accent', icon: Info },
  warning: { tone: 'warning', icon: AlertTriangle },
  success: { tone: 'success', icon: CheckCircle2 },
  danger: { tone: 'danger', icon: AlertCircle },
};

/** @deprecated `callout` é legado (render compatível); notas novas vão em Markdown. */
export function GenUICallout({ props, children }: GenUINodeProps) {
  const variantRaw = propString(props, 'variant', 'info');
  const { tone, icon: Icon } = CALLOUTS[variantRaw] ?? CALLOUTS.info;
  const title = propString(props, 'title');
  const text = propString(props, 'text');

  return (
    <div
      data-tone={tone}
      className="genui-tile genui-reveal flex gap-2.5 p-3.5"
    >
      <span aria-hidden data-tone={tone} className="genui-icon-tile size-6 shrink-0">
        <Icon className="size-3.5" strokeWidth={1.9} />
      </span>
      <div className="min-w-0 flex-1">
        {title ? <p className="text-[12.5px] font-semibold text-foreground">{title}</p> : null}
        {text ? <p className="mt-0.5 text-xs leading-relaxed text-foreground-muted">{text}</p> : null}
        {children ? <div className="mt-1.5 flex flex-col gap-2 text-xs text-foreground-muted">{children}</div> : null}
      </div>
    </div>
  );
}

/* -------------------------------- quote ------------------------------- */

export function GenUIQuote({ props, children }: GenUINodeProps) {
  const text = propString(props, 'text');
  const cite = propString(props, 'cite');
  // Sem moldura/borda: o produto não usa bloco com borda de um lado só.
  return (
    <blockquote className="genui-quote flex flex-col gap-1">
      <p className="text-[13px] italic leading-relaxed text-foreground-muted">{text || children}</p>
      {cite ? <cite className="text-[11px] not-italic text-foreground-subtle">— {cite}</cite> : null}
    </blockquote>
  );
}

/* --------------------------------- code ------------------------------- */

export function GenUICode({ props }: GenUINodeProps) {
  const code = propString(props, 'code');
  const language = propString(props, 'language', 'text');
  const title = propString(props, 'title');
  if (!code) return null;
  return <CodeBlock code={code} language={language} title={title} maxHeight={320} className="genui-code-block" />;
}

/* --------------------------------- list ------------------------------- */

interface GenUIListItem {
  text: string;
  description: string;
  href: string;
  icon: string;
  status: string;
}

function readListItems(props: GenUINodeProps['props']): GenUIListItem[] {
  const rawItems = propArray(props, 'items') ?? [];
  const items: GenUIListItem[] = [];
  for (const entry of rawItems) {
    if (typeof entry === 'string' || typeof entry === 'number') {
      items.push({ text: String(entry), description: '', href: '', icon: '', status: '' });
      continue;
    }
    if (typeof entry === 'object' && entry !== null && !Array.isArray(entry)) {
      const text = propString(entry, 'text', propString(entry, 'title'));
      if (!text) continue;
      items.push({
        text,
        description: propString(entry, 'description'),
        href: propString(entry, 'href'),
        icon: propString(entry, 'icon'),
        status: propString(entry, 'status'),
      });
    }
  }
  return items;
}

export function GenUIList({ props }: GenUINodeProps) {
  useTranslation('genui');
  const items = readListItems(props);
  const ordered = propBool(props, 'ordered');
  if (!items.length) return null;

  const hasLeading = items.some((item) => Boolean(genUIIcon(item.icon)) || Boolean(item.status));
  const ListTag = ordered ? 'ol' : 'ul';

  return (
    <ListTag
      className={cn(
        'genui-list genui-stagger flex flex-col gap-1.5',
        hasLeading ? 'list-none pl-0' : ordered ? 'list-decimal pl-5' : 'list-disc pl-5',
      )}
    >
      {items.map((item, index) => {
        const customIcon = genUIIcon(item.icon);
        const meta = item.status ? statusMeta(item.status) : null;
        const LeadingIcon = customIcon ?? meta?.icon ?? null;
        const href = /^https?:\/\//i.test(item.href) ? item.href : '';
        return (
          <li
            key={index}
            data-status={item.status ? statusKey(item.status) : undefined}
            className={cn(
              'genui-reveal text-[12.5px] leading-relaxed text-foreground-muted marker:text-foreground-subtle',
              LeadingIcon && 'flex items-start gap-2',
            )}
          >
            {LeadingIcon ? (
              <span
                aria-hidden
                data-tone={customIcon ? 'neutral' : meta?.tone ?? 'neutral'}
                className="genui-icon-tile mt-0.5 size-5 shrink-0"
              >
                <LeadingIcon aria-hidden className="size-3" strokeWidth={1.9} />
              </span>
            ) : null}
            <span className="min-w-0">
              {href ? (
                <button
                  type="button"
                  onClick={() => void openExternal(href)}
                  className={cn(
                    'group/link inline-flex max-w-full items-center gap-1 rounded-sm text-left font-medium text-accent',
                    'underline-offset-2 transition-colors duration-150 hover:underline',
                    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 motion-reduce:transition-none',
                  )}
                >
                  <span className="min-w-0">{item.text}</span>
                  <ExternalLink
                    aria-hidden
                    className="size-3 shrink-0 transition-transform duration-150 group-hover/link:translate-x-0.5 group-hover/link:-translate-y-0.5"
                  />
                </button>
              ) : (
                <span className="text-foreground">{item.text}</span>
              )}
              {item.description ? <span className="text-foreground-muted"> — {item.description}</span> : null}
              {meta ? <span className="sr-only"> {meta.label}</span> : null}
            </span>
          </li>
        );
      })}
    </ListTag>
  );
}

/* -------------------------------- image ------------------------------- */

function isSafeImageSrc(src: string): boolean {
  return isSafeGenUIImage(src);
}

const IMAGE_SIZES = ['full', 'thumb', 'avatar'] as const;
type GenUIImageSize = (typeof IMAGE_SIZES)[number];

const IMAGE_ASPECTS = ['auto', 'video', 'square', 'wide'] as const;
type GenUIImageAspect = (typeof IMAGE_ASPECTS)[number];

/** `aspect-*` só se aplica a imagem `full`; thumb/avatar têm caixa fixa. */
const IMAGE_ASPECT_CLASSES: Record<Exclude<GenUIImageAspect, 'auto'>, string> = {
  video: 'aspect-video object-cover',
  square: 'aspect-square object-cover',
  wide: 'aspect-[2/1] object-cover',
};

const IMAGE_SIZE_CLASSES: Record<GenUIImageSize, string> = {
  full: '',
  thumb: 'genui-media h-24 w-32 shrink-0 self-start object-cover',
  avatar: 'size-10 shrink-0 self-start rounded-full object-cover',
};

export function GenUIImage({ props }: GenUINodeProps) {
  const { t } = useTranslation('genui');
  const [broken, setBroken] = useState(false);
  const rawSrc = propString(props, 'src');
  const src = /^data:image\/svg\+xml[;,]/i.test(rawSrc) ? sanitizeSvgDataUri(rawSrc) : rawSrc;
  const alt = propString(props, 'alt', t('image.defaultAlt'));
  const caption = propString(props, 'caption');
  const sizeRaw = propString(props, 'size', 'full');
  const size: GenUIImageSize = (IMAGE_SIZES as readonly string[]).includes(sizeRaw)
    ? (sizeRaw as GenUIImageSize)
    : 'full';
  const aspectRaw = propString(props, 'aspect', 'auto');
  const aspect: GenUIImageAspect = (IMAGE_ASPECTS as readonly string[]).includes(aspectRaw)
    ? (aspectRaw as GenUIImageAspect)
    : 'auto';

  if (!src || !isSafeImageSrc(src) || broken) {
    return (
      <div className="genui-empty flex h-24 items-center justify-center text-xs">
        {broken ? t('image.loadError') : t('image.unavailable')}
      </div>
    );
  }

  return (
    <figure className="genui-reveal flex flex-col gap-1.5">
      <img
        src={src}
        alt={alt}
        loading="lazy"
        onError={() => setBroken(true)}
        data-size={size}
        data-aspect={aspect}
        className={cn(
          size === 'full' && 'genui-media w-full',
          size === 'full' && (aspect === 'auto' ? 'max-h-[360px] object-contain' : IMAGE_ASPECT_CLASSES[aspect]),
          IMAGE_SIZE_CLASSES[size],
        )}
      />
      {caption ? <figcaption className="text-[11px] text-foreground-subtle">{caption}</figcaption> : null}
    </figure>
  );
}

/* -------------------------------- badge ------------------------------- */

const BADGE_TONES = {
  neutral: 'neutral',
  accent: 'accent',
  success: 'success',
  warning: 'warning',
  danger: 'danger',
  outline: 'outline',
} as const;

export function GenUIBadge({ props }: GenUINodeProps) {
  const label = propString(props, 'label', propString(props, 'text'));
  // Default do contrato: `neutral`. `variant` é aceito como legado.
  const toneRaw = propString(props, 'tone', propString(props, 'variant', 'neutral'));
  const tone = (toneRaw in BADGE_TONES ? toneRaw : 'neutral') as keyof typeof BADGE_TONES;
  const Icon = genUIIcon(propString(props, 'icon'));
  if (!label) return null;
  return (
    <div data-tone={tone} className="genui-badge-wrap">
      <Badge tone={tone} size="md">
        {Icon ? <Icon aria-hidden className="size-3 shrink-0" /> : null}
        {label}
      </Badge>
    </div>
  );
}

/* ------------------------------- divider ------------------------------ */

export function GenUIDivider({ props }: GenUINodeProps) {
  const label = propString(props, 'label');
  if (!label) return <hr className="genui-divider" />;
  return (
    <div className="flex items-center gap-3">
      <span aria-hidden className="genui-divider flex-1" />
      <span className="text-[10px] font-medium uppercase tracking-wider text-foreground-subtle">{label}</span>
      <span aria-hidden className="genui-divider flex-1" />
    </div>
  );
}

/* --------------------------------- link ------------------------------- */

export function GenUILink({ props }: GenUINodeProps) {
  const href = propString(props, 'href');
  const label = propString(props, 'label', href);
  if (!href || !/^https?:\/\//i.test(href)) {
    return <span className="text-[12.5px] text-foreground-muted">{label}</span>;
  }
  return (
    <button
      type="button"
      onClick={() => void openExternal(href)}
      className="group/link inline-flex max-w-full items-center gap-1 self-start truncate text-[12.5px] font-medium text-accent underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
    >
      <span className="truncate">{label}</span>
      <ExternalLink
        aria-hidden
        className="size-3 shrink-0 transition-transform duration-150 group-hover/link:translate-x-0.5 group-hover/link:-translate-y-0.5"
      />
    </button>
  );
}

/* ------------------------------- keyvalue ----------------------------- */

export function GenUIKeyValue({ props }: GenUINodeProps) {
  const rawItems = props?.items;
  const pairs: { label: string; value: string }[] = [];

  if (Array.isArray(rawItems)) {
    for (const entry of rawItems) {
      if (typeof entry === 'object' && entry !== null && !Array.isArray(entry)) {
        const label = propString(entry, 'label', propString(entry, 'key', ''));
        const value = propString(entry, 'value', '');
        if (label) pairs.push({ label, value });
      }
    }
  } else if (typeof rawItems === 'object' && rawItems !== null) {
    for (const [label, value] of Object.entries(rawItems as Record<string, GenUIValue>)) {
      const text = typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' ? String(value) : '';
      if (text) pairs.push({ label, value: text });
    }
  }

  const labels = asStringArray(propArray(props, 'labels'));
  const values = asStringArray(propArray(props, 'values'));
  if (!pairs.length && labels.length && values.length) {
    labels.forEach((label, index) => pairs.push({ label, value: values[index] ?? '' }));
  }
  if (!pairs.length) return null;

  return (
    <dl className="genui-keyvalue grid grid-cols-1 gap-x-6 gap-y-2 sm:grid-cols-2">
      {pairs.map((pair, index) => (
        <div
          key={index}
          className="flex min-w-0 items-baseline justify-between gap-3 border-b border-border/70 pb-1.5 last:border-b-0 sm:border-b-0"
        >
          <dt className="text-[11.5px] text-foreground-subtle">{pair.label}</dt>
          <dd className="min-w-0 truncate text-right text-[12.5px] font-medium tabular-nums text-foreground">{pair.value}</dd>
        </div>
      ))}
    </dl>
  );
}
