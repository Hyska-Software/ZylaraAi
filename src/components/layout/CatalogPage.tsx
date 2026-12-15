/**
 * Shared page shell for the catalog/management surfaces (Apps, Plugins,
 * Skills, Library, agent roster). The design is the Apps page: one 40px chrome
 * row, a full-width content area, compact tiles with surface contrast instead
 * of borders, and discreet status/empty states. Reading-focused children can
 * keep their own local width constraints.
 *
 * Keeps `LayoutTopRow` as the layout's only chrome row: the shell never adds a
 * second header above the catalog pages (DESIGN §5).
 */
import { useEffect, useId, useRef } from 'react';
import type { HTMLAttributes, LiHTMLAttributes, ReactNode } from 'react';
import { ArrowLeft, Search } from 'lucide-react';
import { Button, Input, Spinner } from '@/components/ui';
import { LayoutTopRow } from './LayoutTopRow';
import { PageContent } from './PageContent';
import { cn } from '@/lib/utils';

export interface CatalogPageProps {
  /** Accessible name of the page region. */
  label: string;
  icon?: ReactNode;
  title: string;
  count?: ReactNode;
  backLabel?: string;
  onBack?: () => void;
  /** Page actions placed before the layout's global chrome cluster. */
  actions?: ReactNode;
  busy?: boolean;
  className?: string;
  children: ReactNode;
}

export function CatalogPage({
  label,
  icon,
  title,
  count,
  backLabel,
  onBack,
  actions,
  busy,
  className,
  children,
}: CatalogPageProps) {
  const viewRef = useRef<HTMLElement>(null);

  useEffect(() => {
    viewRef.current?.focus();
  }, []);

  return (
    <section
      ref={viewRef}
      tabIndex={-1}
      aria-label={label}
      aria-busy={busy || undefined}
      className={cn(
        'flex h-full min-h-0 min-w-0 flex-col bg-background outline-none',
        'focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/40',
        className,
      )}
    >
      <LayoutTopRow
        className="border-b border-border px-3"
        leading={
          <div className="flex min-w-0 items-center gap-2">
            {onBack ? (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                leftIcon={<ArrowLeft aria-hidden="true" className="size-4" />}
                onClick={onBack}
              >
                {backLabel}
              </Button>
            ) : null}
            {onBack ? <span aria-hidden="true" className="h-4 w-px shrink-0 bg-border" /> : null}
            {icon}
            <h1 className="min-w-0 truncate text-[13px] font-semibold text-foreground">
              {title}
            </h1>
            {count != null ? (
              <span className="shrink-0 rounded-full bg-surface-active px-2 py-0.5 text-[10.5px] text-foreground-muted">
                {count}
              </span>
            ) : null}
          </div>
        }
      >
        {actions}
      </LayoutTopRow>
      <div className="flex min-h-0 flex-1 flex-col">{children}</div>
    </section>
  );
}

export interface CatalogBodyProps {
  className?: string;
  contentClassName?: string;
  children: ReactNode;
}

export function CatalogBody({ className, contentClassName, children }: CatalogBodyProps) {
  return (
    <div className={cn('min-h-0 min-w-0 flex-1 overflow-y-auto px-6 py-5', className)}>
      <PageContent className={cn('flex flex-col gap-6', contentClassName)}>
        {children}
      </PageContent>
    </div>
  );
}

export interface CatalogSearchRowProps {
  value: string;
  onChange: (value: string) => void;
  label: string;
  placeholder?: string;
  loading?: boolean;
  status?: ReactNode;
  trailing?: ReactNode;
  wrap?: boolean;
  className?: string;
}

export function CatalogSearchRow({
  value,
  onChange,
  label,
  placeholder,
  loading,
  status,
  trailing,
  wrap,
  className,
}: CatalogSearchRowProps) {
  return (
    <div className={cn('flex items-center gap-3', wrap && 'flex-wrap', className)}>
      <div className="relative min-w-0 flex-1">
        <Search
          aria-hidden="true"
          className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-foreground-muted"
        />
        <Input
          type="search"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder={placeholder ?? label}
          aria-label={label}
          className="pl-9"
        />
      </div>
      {loading ? <Spinner size="sm" /> : null}
      {status}
      {trailing}
    </div>
  );
}

export interface CatalogSectionProps {
  title: string;
  count?: ReactNode;
  /** Extra heading controls, e.g. a source icon or read-only badge. */
  headingExtra?: ReactNode;
  id?: string;
  className?: string;
  children: ReactNode;
}

export function CatalogSection({
  title,
  count,
  headingExtra,
  id,
  className,
  children,
}: CatalogSectionProps) {
  const generatedId = useId();
  const headingId = id ?? generatedId;
  return (
    <section aria-labelledby={headingId} className={cn('flex flex-col gap-2', className)}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="flex min-w-0 items-center gap-1.5">
          <h2 id={headingId} className="text-[13px] font-semibold text-foreground">
            {title}
          </h2>
          {headingExtra}
        </span>
        {count != null ? (
          <span className="text-[11px] text-foreground-muted">{count}</span>
        ) : null}
      </div>
      <div aria-hidden="true" className="h-px bg-border" />
      {children}
    </section>
  );
}

export function CatalogGrid({
  className,
  children,
  ...props
}: HTMLAttributes<HTMLUListElement>) {
  return (
    <ul className={cn('grid gap-2 md:grid-cols-2', className)} {...props}>
      {children}
    </ul>
  );
}

export interface CatalogTileProps extends Omit<LiHTMLAttributes<HTMLLIElement>, 'title'> {
  glyph: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  badge?: ReactNode;
  meta?: ReactNode;
  trailing?: ReactNode;
  onOpen?: () => void;
  openLabel?: string;
}

export function CatalogTile({
  glyph,
  title,
  description,
  badge,
  meta,
  trailing,
  onOpen,
  openLabel,
  className,
  ...props
}: CatalogTileProps) {
  const content = (
    <>
      {glyph}
      <span className="min-w-0 flex-1">
        <span className="flex min-w-0 flex-wrap items-center gap-1.5">
          <span className="truncate text-[13px] font-medium text-foreground">{title}</span>
          {badge}
        </span>
        {description ? (
          <span className="mt-0.5 block truncate text-[11px] text-foreground-muted">
            {description}
          </span>
        ) : null}
        {meta ? (
          <span className="mt-1 flex flex-wrap items-center gap-x-2 text-[10.5px] text-foreground-subtle">
            {meta}
          </span>
        ) : null}
      </span>
    </>
  );

  return (
    <li
      className={cn(
        'flex min-w-0 items-start gap-3 rounded-lg bg-surface px-3 py-2.5 transition-colors',
        'hover:bg-surface-hover/60 focus-within:bg-surface-hover/40',
        className,
      )}
      {...props}
    >
      {onOpen ? (
        <button
          type="button"
          onClick={onOpen}
          aria-label={openLabel}
          className="flex min-w-0 flex-1 items-start gap-3 rounded-md text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/40"
        >
          {content}
        </button>
      ) : (
        <div className="flex min-w-0 flex-1 items-start gap-3">{content}</div>
      )}
      {trailing ? <div className="flex shrink-0 items-center gap-2">{trailing}</div> : null}
    </li>
  );
}

const NOTICE_TONES = {
  info: 'bg-surface text-foreground',
  danger: 'bg-danger-soft text-foreground',
  warning: 'bg-warning-soft text-foreground',
  success: 'bg-success-soft text-foreground',
} as const;

export function CatalogNotice({
  tone = 'info',
  className,
  children,
}: {
  tone?: keyof typeof NOTICE_TONES;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      role={tone === 'danger' || tone === 'warning' ? 'alert' : undefined}
      className={cn('flex flex-wrap items-center gap-3 rounded-lg px-4 py-3 text-xs', NOTICE_TONES[tone], className)}
    >
      {children}
    </div>
  );
}

export function CatalogEmptyState({
  icon,
  title,
  body,
  action,
  className,
}: {
  icon: ReactNode;
  title: string;
  body?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'flex flex-col items-center gap-2 rounded-lg bg-surface px-6 py-8 text-center',
        className,
      )}
    >
      {icon}
      <p className="text-[13px] font-medium text-foreground">{title}</p>
      {body ? (
        <p className="max-w-md text-[12px] leading-relaxed text-foreground-muted">{body}</p>
      ) : null}
      {action}
    </div>
  );
}
