import { memo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Ellipsis, Plus, RotateCw, Trash2, Wrench } from 'lucide-react';
import {
  Badge,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  IconButton,
} from '@/components/ui';
import type { ComposioConnectionSummary, ComposioToolkitSummary } from '@/lib/types';
import { cn } from '@/lib/utils';

interface AppTileProps {
  toolkit: ComposioToolkitSummary;
  connection?: ComposioConnectionSummary;
  pending: boolean;
  confirming: boolean;
  featured?: boolean;
  featuredCompact?: boolean;
  className?: string;
  onConnect: (slug: string) => void;
  onReconnect?: (slug: string) => void;
  onRemove?: (connectedAccountId: string) => void;
  onConfirmRemove?: (connectedAccountId: string) => void;
  onCancelRemove?: () => void;
}

function AppGlyph({
  toolkit,
  featured = false,
  eager = false,
}: {
  toolkit: ComposioToolkitSummary;
  featured?: boolean;
  eager?: boolean;
}) {
  const [failed, setFailed] = useState(false);
  const url = toolkit.logoUrl;
  if (url && /^https:\/\//i.test(url) && !failed) {
    return (
      <img
        src={url}
        alt=""
        loading={eager ? 'eager' : 'lazy'}
        decoding="async"
        onError={() => setFailed(true)}
        className={cn(
          'shrink-0 bg-surface-hover/70 object-contain shadow-sm ring-1 ring-inset ring-border/60',
          featured ? 'size-12 rounded-xl p-1.5' : 'size-9 rounded-lg p-1',
        )}
      />
    );
  }
  const initials = (toolkit.name || toolkit.slug).slice(0, 2).toUpperCase();
  return (
    <span
      aria-hidden="true"
      className={cn(
        'flex shrink-0 items-center justify-center bg-accent-soft font-semibold text-accent shadow-sm ring-1 ring-inset ring-accent/15',
        featured ? 'size-12 rounded-xl text-sm' : 'size-9 rounded-lg text-[11px]',
      )}
    >
      {initials}
    </span>
  );
}

export const AppTile = memo(function AppTile({
  toolkit,
  connection,
  pending,
  confirming,
  featured = false,
  featuredCompact = false,
  className,
  onConnect,
  onReconnect,
  onRemove,
  onConfirmRemove,
  onCancelRemove,
}: AppTileProps) {
  const { t } = useTranslation('settings');
  const name = toolkit.name || toolkit.slug;
  const description = toolkit.description || t('apps.catalogView.connectedHint');
  const active = connection?.status.toUpperCase() === 'ACTIVE';
  const isHero = featured && !featuredCompact;
  const toolCount =
    toolkit.toolsCount != null
      ? t('apps.catalogView.toolCount', { count: toolkit.toolsCount })
      : null;

  const actions = connection ? (
    <>
      <Badge tone={active ? 'success' : 'warning'}>
        {active ? t('apps.status.active') : t('apps.status.pending')}
      </Badge>
      {confirming ? (
        <>
          <Button
            type="button"
            size="sm"
            variant="danger"
            onClick={() => onConfirmRemove?.(connection.connectedAccountId)}
          >
            {t('apps.catalogView.confirmRemove')}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => onCancelRemove?.()}
          >
            {t('apps.catalogView.cancel')}
          </Button>
        </>
      ) : (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <IconButton
              label={t('apps.catalogView.actionsAria', { name })}
              size="sm"
              variant="ghost"
            >
              <Ellipsis className="size-4" />
            </IconButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="min-w-40">
            <DropdownMenuItem
              icon={<RotateCw className="size-3.5" />}
              disabled={pending}
              onSelect={() => onReconnect?.(toolkit.slug)}
            >
              {t('apps.catalogView.reconnect')}
            </DropdownMenuItem>
            <DropdownMenuItem
              icon={<Trash2 className="size-3.5" />}
              onSelect={() => onRemove?.(connection.connectedAccountId)}
            >
              {t('apps.catalogView.remove')}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </>
  ) : (
    <Button
      type="button"
      size="sm"
      variant={isHero ? 'primary' : 'subtle'}
      aria-label={t('apps.catalogView.connectAria', { name })}
      loading={pending}
      leftIcon={<Plus className="size-4" aria-hidden="true" />}
      onClick={() => onConnect(toolkit.slug)}
    >
      {t('apps.catalogView.connect')}
    </Button>
  );

  if (featured && featuredCompact) {
    return (
      <li
        aria-busy={pending || undefined}
        className={cn(
          'ui-card agent-reveal agent-lift relative isolate flex min-w-0 flex-col overflow-hidden rounded-2xl bg-surface p-3 transition-colors',
          'min-h-32 hover:bg-surface-hover/80 focus-within:bg-surface-hover/60',
          className,
        )}
      >
        <div className="relative z-10 flex min-w-0 flex-1 flex-col">
          <div className="flex min-w-0 items-start gap-2.5">
            <AppGlyph toolkit={toolkit} eager />
            <div className="min-w-0 flex-1">
              <h3 className="truncate text-[13px] font-semibold text-foreground">{name}</h3>
              <p className="mt-0.5 line-clamp-1 text-[11px] leading-relaxed text-foreground-muted">
                {description}
              </p>
            </div>
          </div>
          <div className="mt-auto flex flex-wrap items-center justify-end gap-2 pt-2">
            {actions}
          </div>
        </div>
      </li>
    );
  }

  if (featured) {
    return (
      <li
        aria-busy={pending || undefined}
        className={cn(
          'ui-card agent-reveal agent-lift flex min-w-0 overflow-hidden rounded-2xl bg-surface p-4 transition-colors',
          'hover:bg-surface-hover/80 focus-within:bg-surface-hover/60',
          'min-h-44',
          className,
        )}
      >
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="flex items-start justify-between gap-3">
            <AppGlyph toolkit={toolkit} featured eager />
            {toolCount ? <Badge tone="neutral">{toolCount}</Badge> : null}
          </div>
          <div className="mt-auto min-w-0 pt-4">
            <h3 className="truncate text-base font-semibold tracking-tight text-foreground">
              {name}
            </h3>
            <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-foreground-muted">
              {description}
            </p>
            <div className="mt-3 flex flex-wrap items-center justify-end gap-2">{actions}</div>
          </div>
        </div>
      </li>
    );
  }

  return (
    <li
      aria-busy={pending || undefined}
      className={cn(
        'ui-card agent-reveal agent-lift group flex min-w-0 flex-col gap-3 rounded-2xl bg-surface p-3.5 transition-colors',
        'hover:bg-surface-hover/80 focus-within:bg-surface-hover/60',
        className,
      )}
    >
      <div className="flex min-w-0 items-start gap-3">
        <AppGlyph toolkit={toolkit} eager={Boolean(connection)} />
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-[13px] font-semibold text-foreground">{name}</h3>
          <p className="mt-0.5 line-clamp-2 text-[11.5px] leading-relaxed text-foreground-muted">
            {description}
          </p>
        </div>
      </div>
      <div className="mt-auto flex min-h-8 items-center justify-between gap-2">
        {toolCount ? (
          <span className="inline-flex min-w-0 items-center gap-1 text-[10.5px] text-foreground-subtle tabular-nums">
            <Wrench aria-hidden="true" className="size-3 shrink-0" />
            <span className="truncate">{toolCount}</span>
          </span>
        ) : null}
        <div className="ml-auto flex flex-wrap items-center justify-end gap-2">{actions}</div>
      </div>
    </li>
  );
});
