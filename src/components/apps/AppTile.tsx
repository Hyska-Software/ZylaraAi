import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Ellipsis, Plus, RotateCw, Trash2 } from 'lucide-react';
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
  onConnect: (slug: string) => void;
  onReconnect: (slug: string) => void;
  onRemove: () => void;
  onConfirmRemove: () => void;
  onCancelRemove: () => void;
}

function AppGlyph({ toolkit }: { toolkit: ComposioToolkitSummary }) {
  const [failed, setFailed] = useState(false);
  const url = toolkit.logoUrl;
  if (url && /^https:\/\//i.test(url) && !failed) {
    return (
      <img
        src={url}
        alt=""
        onError={() => setFailed(true)}
        className="size-8 shrink-0 rounded-md bg-surface-hover object-contain p-1"
      />
    );
  }
  const initials = (toolkit.name || toolkit.slug).slice(0, 2).toUpperCase();
  return (
    <span
      aria-hidden="true"
      className="flex size-8 shrink-0 items-center justify-center rounded-md bg-surface-hover text-[11px] font-semibold text-foreground-muted"
    >
      {initials}
    </span>
  );
}

export function AppTile({
  toolkit,
  connection,
  pending,
  confirming,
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

  return (
    <li className="flex min-w-0 items-center gap-3 rounded-lg bg-surface px-3 py-2.5">
      <AppGlyph toolkit={toolkit} />
      <div className="min-w-0 flex-1">
        <p className="truncate text-[13px] font-medium text-foreground">{name}</p>
        <p className="mt-0.5 truncate text-[11px] text-foreground-muted">{description}</p>
      </div>
      {connection ? (
        <div className="flex shrink-0 items-center gap-2">
          <Badge tone={active ? 'success' : 'warning'}>
            {active ? t('apps.status.active') : t('apps.status.pending')}
          </Badge>
          {confirming ? (
            <>
              <Button type="button" size="sm" variant="danger" onClick={onConfirmRemove}>
                {t('apps.catalogView.confirmRemove')}
              </Button>
              <Button type="button" size="sm" variant="ghost" onClick={onCancelRemove}>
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
                  onSelect={() => onReconnect(toolkit.slug)}
                >
                  {t('apps.catalogView.reconnect')}
                </DropdownMenuItem>
                <DropdownMenuItem
                  icon={<Trash2 className="size-3.5" />}
                  onSelect={onRemove}
                >
                  {t('apps.catalogView.remove')}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      ) : (
        <Button
          type="button"
          size="sm"
          variant="ghost"
          aria-label={t('apps.catalogView.connectAria', { name })}
          disabled={pending}
          onClick={() => onConnect(toolkit.slug)}
          className={cn('shrink-0')}
        >
          <Plus className="size-4" aria-hidden="true" />
          {t('apps.catalogView.connect')}
        </Button>
      )}
    </li>
  );
}
