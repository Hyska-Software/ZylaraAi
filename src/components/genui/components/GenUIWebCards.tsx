import { useTranslation } from 'react-i18next';
import { propNumber, propObjectArray, propString, type GenUIValue } from '@/lib/genui';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui';
import { eventTone } from '../genuiTone';
import type { GenUINodeProps } from './GenUILayout';
import { ExternalButton, PlayOverlay, SafeMediaImage, StarRating, aspectClass, uiText } from './GenUIMedia';

const GRID_COLUMNS: Record<number, string> = {
  1: 'grid-cols-1',
  2: 'grid-cols-2',
  3: 'grid-cols-3',
  4: 'grid-cols-4',
};

function altFor(item: Record<string, GenUIValue> | undefined, fallback: string): string {
  return propString(item, 'alt') || fallback;
}

/* ------------------------------- videoCard ------------------------------ */

export function GenUIVideoCard({ props }: GenUINodeProps) {
  const { t } = useTranslation('genui');
  const title = propString(props, 'title');
  if (!title) return null;
  const href = propString(props, 'href');
  const duration = propString(props, 'duration');
  const channel = propString(props, 'channel');
  const publishedAt = propString(props, 'publishedAt');
  const badge = propString(props, 'badge');

  return (
    <div className="genui-card genui-reveal genui-pad genui-lift flex min-w-0 flex-col gap-3 sm:flex-row">
      <div
        className={cn(
          'relative w-full shrink-0 overflow-hidden rounded-[var(--genui-radius)] sm:w-44',
          aspectClass(propString(props, 'aspect', 'video')),
        )}
      >
        <SafeMediaImage
          src={propString(props, 'thumbnail')}
          alt={altFor(props, title)}
          aspect="auto"
          className="size-full rounded-none"
        />
        <PlayOverlay duration={duration} />
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-1.5 py-0.5">
        <div className="flex flex-wrap items-center gap-2">
          {badge ? <Badge tone="outline" size="sm">{badge}</Badge> : null}
          {channel ? <span className="text-[11px] font-medium text-foreground-muted">{channel}</span> : null}
        </div>
        <h4 className="text-[13.5px] font-semibold leading-snug text-foreground">{title}</h4>
        {publishedAt ? <span className="text-[11px] text-foreground-subtle">{publishedAt}</span> : null}
        <ExternalButton
          href={href}
          label={t('media.watch')}
          ariaLabel={t('media.watchAria', { title })}
          className="mt-auto px-0"
        />
      </div>
    </div>
  );
}

/* -------------------------------- newsFeed ------------------------------ */

export function GenUINewsFeed({ props }: GenUINodeProps) {
  const { t } = useTranslation('genui');
  const title = propString(props, 'title');
  const items = propObjectArray(props, 'items');
  if (!items.length) return null;

  return (
    <section className="genui-section genui-reveal flex min-w-0 flex-col gap-2" aria-label={title || t('newsFeed.aria')}>
      {title ? (
        <h4 className="text-[12px] font-semibold uppercase tracking-wide text-foreground-muted">{title}</h4>
      ) : null}
      <ul className="genui-stagger flex min-w-0 flex-col divide-y divide-border/70">
        {items.map((item, index) => {
          const headline = propString(item, 'title');
          if (!headline) return null;
          const href = propString(item, 'href');
          const thumbnail = propString(item, 'thumbnail');
          const source = propString(item, 'source');
          const publishedAt = propString(item, 'publishedAt');
          const summary = propString(item, 'summary');
          return (
            <li key={index} className="genui-reveal min-w-0 py-1.5 first:pt-0 last:pb-0">
              <ExternalButton
                href={href}
                label={headline}
                ariaLabel={t('media.openAria', { label: headline })}
                showIcon={false}
                className="group/news flex w-full items-start gap-3 rounded-[var(--genui-radius)] px-1.5 py-1.5 text-left transition-colors duration-150 hover:bg-accent-soft/35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
              >
                {thumbnail ? (
                  <SafeMediaImage src={thumbnail} alt={altFor(item, headline)} aspect="square" className="w-16 shrink-0" />
                ) : null}
                <span className="flex min-w-0 flex-col gap-1">
                  <span className="line-clamp-2 text-[13px] font-medium leading-snug text-foreground transition-colors duration-150 group-hover/news:text-accent">
                    {headline}
                  </span>
                  {summary ? <span className="line-clamp-2 text-[11.5px] text-foreground-muted">{summary}</span> : null}
                  {source || publishedAt ? (
                    <span className="text-[11px] text-foreground-subtle">
                      {[source, publishedAt].filter(Boolean).join(' · ')}
                    </span>
                  ) : null}
                </span>
              </ExternalButton>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/* ------------------------------- linkPreview ----------------------------- */

export function GenUILinkPreview({ props }: GenUINodeProps) {
  const { t } = useTranslation('genui');
  const title = propString(props, 'title');
  const href = propString(props, 'href');
  if (!title || !href) return null;
  const thumbnail = propString(props, 'thumbnail');
  const domain = propString(props, 'domain') || (() => {
    try {
      return new URL(href).hostname;
    } catch {
      return '';
    }
  })();

  return (
    <div className="genui-card genui-reveal genui-pad genui-lift flex min-w-0 gap-3">
      {thumbnail ? (
        <SafeMediaImage src={thumbnail} alt={altFor(props, title)} aspect="square" className="w-20 shrink-0" />
      ) : null}
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        {domain ? <span className="text-[11px] font-medium text-accent">{domain}</span> : null}
        <h4 className="text-[13px] font-semibold leading-snug text-foreground">{title}</h4>
        {propString(props, 'description') ? (
          <p className="line-clamp-3 text-[11.5px] leading-relaxed text-foreground-muted">
            {propString(props, 'description')}
          </p>
        ) : null}
        <ExternalButton
          href={href}
          label={t('media.openLink')}
          ariaLabel={t('media.openAria', { label: title })}
          className="mt-auto px-0"
        />
      </div>
    </div>
  );
}

/* --------------------------------- gallery ------------------------------- */

export function GenUIGallery({ props }: GenUINodeProps) {
  const { t } = useTranslation('genui');
  const items = propObjectArray(props, 'items');
  if (!items.length) return null;
  const columns = Math.min(4, Math.max(1, propNumber(props, 'columns', 2) ?? 2));
  const aspect = propString(props, 'aspect', 'square');

  return (
    <div
      role="group"
      aria-label={t('gallery.aria')}
      className={cn('genui-stagger grid min-w-0 gap-2', GRID_COLUMNS[columns] ?? GRID_COLUMNS[2])}
    >
      {items.map((item, index) => {
        const src = propString(item, 'src');
        const alt = propString(item, 'alt') || t('media.altFallback');
        const caption = propString(item, 'caption');
        const href = propString(item, 'href');
        const image = <SafeMediaImage src={src} alt={alt} aspect={aspect} />;
        return (
          <figure key={index} className="genui-reveal flex min-w-0 flex-col gap-1.5">
            {href ? (
              <ExternalButton
                href={href}
                label={caption || alt}
                ariaLabel={t('media.openAria', { label: alt })}
                showIcon={false}
                className="group/gal w-full rounded-[var(--genui-radius)] p-0 focus-visible:ring-2 focus-visible:ring-accent/40"
              >
                {image}
              </ExternalButton>
            ) : (
              image
            )}
            {caption ? <figcaption className="text-[11px] text-foreground-subtle">{caption}</figcaption> : null}
          </figure>
        );
      })}
    </div>
  );
}

/* ------------------------------- productCard ----------------------------- */

export function GenUIProductCard({ props }: GenUINodeProps) {
  const { t } = useTranslation('genui');
  const name = propString(props, 'name');
  const price = propString(props, 'price');
  if (!name || !price) return null;
  const image = propString(props, 'image');
  const rating = propNumber(props, 'rating');
  const reviews = propNumber(props, 'reviews');
  const oldPrice = propString(props, 'oldPrice');
  const merchant = propString(props, 'merchant');
  const badge = propString(props, 'badge');

  return (
    <div className="genui-card genui-reveal genui-pad genui-lift flex min-w-0 gap-3">
      {image ? (
        <SafeMediaImage src={image} alt={altFor(props, name)} aspect="square" className="w-24 shrink-0" />
      ) : null}
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <div className="flex flex-wrap items-center gap-2">
          {badge ? <Badge tone="outline" size="sm">{badge}</Badge> : null}
          {merchant ? <span className="text-[11px] text-foreground-muted">{merchant}</span> : null}
        </div>
        <h4 className="text-[13px] font-semibold leading-snug text-foreground">{name}</h4>
        <div className="flex flex-wrap items-baseline gap-2">
          <span className="text-base font-semibold tabular-nums text-foreground">{price}</span>
          {oldPrice ? <span className="text-[11px] text-foreground-subtle line-through">{oldPrice}</span> : null}
        </div>
        {rating !== undefined ? (
          <div className="flex flex-wrap items-center gap-2">
            <StarRating rating={rating} />
            {reviews !== undefined ? (
              <span className="text-[11px] text-foreground-subtle">{t('media.reviews', { count: reviews })}</span>
            ) : null}
          </div>
        ) : null}
        <ExternalButton href={propString(props, 'href')} label={t('media.viewProduct')} className="mt-auto px-0" />
      </div>
    </div>
  );
}

/* -------------------------------- entityCard ----------------------------- */

export function GenUIEntityCard({ props }: GenUINodeProps) {
  const { t } = useTranslation('genui');
  const name = propString(props, 'name');
  if (!name) return null;
  const avatar = propString(props, 'avatar');
  const facts = propObjectArray(props, 'facts');

  return (
    <div className="genui-card genui-reveal genui-pad genui-lift flex min-w-0 gap-3">
      {avatar ? (
        <SafeMediaImage
          src={avatar}
          alt={altFor(props, name)}
          aspect="square"
          className="size-14 shrink-0 rounded-full"
        />
      ) : null}
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <h4 className="text-[13.5px] font-semibold text-foreground">{name}</h4>
        {propString(props, 'subtitle') ? (
          <span className="text-[11.5px] text-foreground-muted">{propString(props, 'subtitle')}</span>
        ) : null}
        {propString(props, 'description') ? (
          <p className="text-[11.5px] leading-relaxed text-foreground-muted">{propString(props, 'description')}</p>
        ) : null}
        {facts.length ? (
          <dl className="genui-inset grid min-w-0 grid-cols-2 gap-x-4 gap-y-1.5 p-2.5">
            {facts.map((fact, index) => (
              <div key={index} className="flex min-w-0 flex-col">
                <dt className="text-[10px] uppercase tracking-wide text-foreground-subtle">{propString(fact, 'label')}</dt>
                <dd className="truncate text-[11.5px] font-medium tabular-nums text-foreground">{propString(fact, 'value')}</dd>
              </div>
            ))}
          </dl>
        ) : null}
        {propString(props, 'href') ? (
          <ExternalButton
            href={propString(props, 'href')}
            label={t('media.openProfile')}
            ariaLabel={t('media.openAria', { label: name })}
            className="px-0"
          />
        ) : null}
      </div>
    </div>
  );
}

/* -------------------------------- eventCard ------------------------------ */

export function GenUIEventCard({ props }: GenUINodeProps) {
  const { t } = useTranslation('genui');
  const title = propString(props, 'title');
  const start = propString(props, 'start');
  if (!title || !start) return null;
  const image = propString(props, 'image');
  const status = propString(props, 'status', 'scheduled');
  const end = propString(props, 'end');
  const location = propString(props, 'location');
  const tone = eventTone(status);

  return (
    <div className="genui-card genui-reveal genui-lift flex min-w-0 flex-col overflow-hidden">
      {image ? (
        <div className="w-full border-b border-border/70">
          <SafeMediaImage
            src={image}
            alt={altFor(props, title)}
            aspect="wide"
            className="rounded-none border-0"
          />
        </div>
      ) : null}
      <div className="genui-card-body flex min-w-0 flex-col gap-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={tone} size="sm">
            {uiText(t(`eventStatus.${status}`, { defaultValue: status }))}
          </Badge>
          <span className="text-[11px] font-medium tabular-nums text-foreground-muted">
            {[start, end].filter(Boolean).join(' → ')}
          </span>
        </div>
        <h4 className="text-[13.5px] font-semibold leading-snug text-foreground">{title}</h4>
        {location ? <span className="text-[11.5px] text-foreground-muted">{location}</span> : null}
        {propString(props, 'description') ? (
          <p className="text-[11.5px] leading-relaxed text-foreground-muted">{propString(props, 'description')}</p>
        ) : null}
        {propString(props, 'href') ? (
          <ExternalButton
            href={propString(props, 'href')}
            label={t('media.viewEvent')}
            ariaLabel={t('media.openAria', { label: title })}
            className="px-0"
          />
        ) : null}
      </div>
    </div>
  );
}

/* --------------------------------- mapCard ------------------------------- */

export function GenUIMapCard({ props }: GenUINodeProps) {
  const { t } = useTranslation('genui');
  const label = propString(props, 'label');
  const href = propString(props, 'href');
  if (!label || !href) return null;
  const image = propString(props, 'image');
  const latitude = propNumber(props, 'latitude');
  const longitude = propNumber(props, 'longitude');
  const coordinates = latitude !== undefined && longitude !== undefined
    ? `${latitude.toFixed(4)}, ${longitude.toFixed(4)}`
    : '';

  return (
    <div className="genui-card genui-reveal genui-lift flex min-w-0 flex-col overflow-hidden">
      {image ? (
        <SafeMediaImage src={image} alt={altFor(props, label)} aspect="wide" className="rounded-none border-0" />
      ) : null}
      <div className="genui-card-body flex min-w-0 flex-col gap-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <h4 className="text-[13.5px] font-semibold text-foreground">{label}</h4>
          {propString(props, 'badge') ? <Badge tone="outline" size="sm">{propString(props, 'badge')}</Badge> : null}
        </div>
        {propString(props, 'address') ? (
          <span className="text-[11.5px] text-foreground-muted">{propString(props, 'address')}</span>
        ) : null}
        {coordinates ? <span className="text-[11px] tabular-nums text-foreground-subtle">{coordinates}</span> : null}
        <ExternalButton href={href} label={t('map.open')} ariaLabel={t('media.openAria', { label })} className="px-0" />
      </div>
    </div>
  );
}
