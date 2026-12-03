import { useTranslation } from 'react-i18next';
import { PlugZap } from 'lucide-react';
import { useAppStore, useUiStore } from '@/lib/store';
import { cn } from '@/lib/utils';

/**
 * Opens the Composio Apps settings from every composer surface (Chat, Code,
 * agent threads). It reads cached store state only: no IPC on mount, which
 * keeps the shared Composer testable with the real `api` object.
 */
export function ComposerAppsChip() {
  const { t } = useTranslation('composer');
  const connections = useAppStore((state) => state.composioConnections);
  const openSettings = useUiStore((state) => state.openSettings);
  const active = connections.filter(
    (connection) => connection.status.toUpperCase() === 'ACTIVE',
  ).length;

  return (
    <button
      type="button"
      aria-label={t('composioChip.aria', { count: active })}
      title={t('composioChip.tooltip')}
      onClick={() => openSettings('apps')}
      className={cn(
        'inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-[12px]',
        'bg-surface text-foreground-muted transition-colors hover:bg-surface-hover hover:text-foreground',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
        'max-[42rem]:px-2',
      )}
    >
      <PlugZap aria-hidden="true" className="size-3.5" strokeWidth={1.75} />
      <span className="max-[42rem]:sr-only">{t('composioChip.label')}</span>
      {active > 0 ? (
        <span className="tabular-nums text-foreground-subtle" aria-hidden="true">
          {active}
        </span>
      ) : null}
    </button>
  );
}
