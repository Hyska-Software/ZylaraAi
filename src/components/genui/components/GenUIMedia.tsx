import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { ExternalLink } from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  isSvgMarkup,
  propString,
  sanitizeSvg,
  sanitizeSvgDataUri,
  type GenUIValue,
} from '@/lib/genui';
import { isExternalUrl, openExternal } from '@/lib/genui/open-external';

/** i18next types widen dynamic-key lookups; the runtime value is always a string. */
export function uiText(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

/** Aspect ratios mirror the `image` primitive so media cards never shift layout. */
const ASPECT_CLASSES: Record<string, string> = {
  auto: 'object-contain',
  video: 'aspect-video object-cover',
  square: 'aspect-square object-cover',
  wide: 'aspect-[2/1] object-cover',
};

export function aspectClass(aspect: string | undefined, fallback = 'video'): string {
  return ASPECT_CLASSES[aspect ?? ''] ?? ASPECT_CLASSES[fallback];
}

const SAFE_IMAGE = /^(?:https?:\/\/|asset:\/\/)/i;
const SAFE_DATA_IMAGE = /^data:image\/(?:png|jpeg|webp|gif|svg\+xml)[;,]/i;
const SAFE_DATA_SVG = /^data:image\/svg\+xml[;,]/i;

/** Shared image-source guard: remote links, inline data URIs and app-local assets. */
export function isSafeGenUIImage(src: string): boolean {
  const value = src.trim();
  return SAFE_IMAGE.test(value) || SAFE_DATA_IMAGE.test(value);
}

/** Universal visual props shared by every didactic/interactive GenUI component. */
export function readVisual(props: Record<string, GenUIValue> | undefined) {
  return {
    svg: propString(props, 'svg'),
    image: propString(props, 'image'),
    alt: propString(props, 'alt'),
  };
}

interface SafeMediaImageProps {
  src: string;
  alt: string;
  aspect?: string;
  className?: string;
  imageClassName?: string;
}

/** Thumbnail with a fixed box, lazy loading and a graceful failure state. */
export function SafeMediaImage({ src, alt, aspect, className, imageClassName }: SafeMediaImageProps) {
  const { t } = useTranslation('genui');
  const [broken, setBroken] = useState(false);
  const resolved = SAFE_DATA_SVG.test(src) ? sanitizeSvgDataUri(src) : src;
  const safe = Boolean(resolved) && isSafeGenUIImage(resolved);
  const ratio = aspectClass(aspect);

  if (!safe || broken) {
    return (
      <div
        role="img"
        aria-label={alt || t('media.unavailable')}
        className={cn(
          'flex items-center justify-center rounded-lg border border-dashed border-border bg-surface text-[11px] text-foreground-subtle',
          ratio,
          className,
        )}
      >
        {t('media.unavailable')}
      </div>
    );
  }

  return (
    <img
      src={resolved}
      alt={alt}
      loading="lazy"
      onError={() => setBroken(true)}
      className={cn('w-full rounded-lg border border-border bg-surface', ratio, className, imageClassName)}
    />
  );
}

/** Inline SVG visual: sanitized before injection, with an accessible label. */
export function GenUISvgVisual({
  source,
  alt,
  aspect,
  className,
}: {
  source: string;
  alt: string;
  aspect?: string;
  className?: string;
}) {
  const { t } = useTranslation('genui');
  const clean = sanitizeSvg(source);
  if (!isSvgMarkup(clean)) {
    return (
      <div
        role="img"
        aria-label={alt || t('media.unavailable')}
        className={cn(
          'flex items-center justify-center rounded-lg border border-dashed border-border bg-surface text-[11px] text-foreground-subtle',
          aspectClass(aspect),
          className,
        )}
      >
        {t('media.unavailable')}
      </div>
    );
  }
  return (
    <div
      role="img"
      aria-label={alt || t('media.unavailable')}
      className={cn(
        'flex items-center justify-center overflow-hidden rounded-lg border border-border bg-surface [&_svg]:max-h-full [&_svg]:max-w-full',
        aspectClass(aspect),
        className,
      )}
      dangerouslySetInnerHTML={{ __html: clean }}
    />
  );
}

/** Renders the shared visual trio; `svg` wins over `image`. Returns null when empty. */
export function GenUIVisual({
  props,
  title,
  aspect,
  className,
}: {
  props?: Record<string, GenUIValue>;
  title: string;
  aspect?: string;
  className?: string;
}) {
  const { svg, image, alt } = readVisual(props);
  const label = alt || title;
  if (svg) return <GenUISvgVisual source={svg} alt={label} aspect={aspect} className={className} />;
  const source = image || propString(props, 'thumbnail') || propString(props, 'src') || propString(props, 'avatar');
  if (!source) return null;
  return <SafeMediaImage src={source} alt={label} aspect={aspect} className={className} />;
}

interface ExternalButtonProps {
  href: string;
  label: string;
  ariaLabel?: string;
  children?: ReactNode;
  className?: string;
  showIcon?: boolean;
}

/** All generated links open in the system browser — never inside the webview. */
export function ExternalButton({
  href,
  label,
  ariaLabel,
  children,
  className,
  showIcon = true,
}: ExternalButtonProps) {
  const safe = Boolean(href) && isExternalUrl(href);
  return (
    <button
      type="button"
      aria-label={ariaLabel ?? label}
      disabled={!safe}
      onClick={() => {
        if (safe) void openExternal(href);
      }}
      className={cn(
        'inline-flex max-w-full shrink-0 items-center gap-1 self-start rounded-lg px-2 py-1 text-[11px] font-medium text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 disabled:cursor-default disabled:text-foreground-subtle',
        className,
      )}
    >
      {children ?? <span className="truncate">{label}</span>}
      {showIcon ? <ExternalLink aria-hidden className="size-3 shrink-0" /> : null}
    </button>
  );
}

/** CSS/SVG play affordance; avoids adding media icons to the contract whitelist. */
export function PlayOverlay({ duration }: { duration?: string }) {
  const { t } = useTranslation('genui');
  return (
    <>
      <span aria-hidden className="pointer-events-none absolute inset-0 flex items-center justify-center">
        <span className="flex size-9 items-center justify-center rounded-full border border-border bg-surface">
          <svg viewBox="0 0 20 20" className="size-4 translate-x-px fill-foreground">
            <path d="M5 3.5v13l11-6.5z" />
          </svg>
        </span>
      </span>
      {duration ? (
        <span className="absolute bottom-1.5 right-1.5 rounded-md border border-border bg-surface px-1.5 py-0.5 text-[10px] font-medium tabular-nums text-foreground">
          {duration}
        </span>
      ) : null}
      <span className="sr-only">{t('media.play')}</span>
    </>
  );
}

/** Inline star row, rendered from a number — no decorative emoji in props. */
export function StarRating({ rating, label }: { rating: number; label?: string }) {
  const { t } = useTranslation('genui');
  const value = Math.min(5, Math.max(0, rating));
  const filled = Math.round(value);
  return (
    <span
      role="img"
      aria-label={label ?? t('media.rating', { value })}
      className="inline-flex items-center gap-0.5"
    >
      {[0, 1, 2, 3, 4].map((index) => (
        <svg
          key={index}
          aria-hidden
          viewBox="0 0 20 20"
          className={cn('size-3 shrink-0', index < filled ? 'fill-accent text-accent' : 'fill-foreground-subtle text-foreground-subtle')}
        >
          <path d="M10 1.8l2.5 5.2 5.7.8-4.1 4 1 5.7-5.1-2.7-5.1 2.7 1-5.7-4.1-4 5.7-.8z" />
        </svg>
      ))}
    </span>
  );
}
