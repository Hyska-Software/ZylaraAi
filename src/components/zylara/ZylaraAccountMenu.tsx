/**
 * ZylaraAI account menu for the compact rail footer. Rendered only while the
 * user is signed in: shows the account avatar, available credits, the monthly
 * renewal date and shortcuts to Settings → ZylaraAI and the site billing
 * console.
 */
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ExternalLink, Settings, UserRound } from 'lucide-react';

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  IconButton,
  Tooltip,
} from '@/components/ui';
import { openExternal } from '@/lib/genui/open-external';
import { formatDateMedium, intlLocale } from '@/lib/i18n/format';
import { useUiStore, useZylaraAiStore } from '@/lib/store';
import { formatCredits, zylaraSiteBillingUrl } from '@/lib/zylaraAi';

export interface ZylaraAccountMenuProps {
  /** Dismisses the compact sidebar drawer after opening Settings. */
  onClose?: () => void;
}

function accountInitial(name?: string | null, email?: string | null): string {
  const source = (name?.trim() || email?.trim() || '').replace(/^@/, '');
  const first = source ? [...source][0] : '';
  return first ? first.toLocaleUpperCase() : '';
}

export function ZylaraAccountMenu({ onClose }: ZylaraAccountMenuProps) {
  const { t, i18n } = useTranslation('common');
  const status = useZylaraAiStore((state) => state.status);
  const overview = useZylaraAiStore((state) => state.overview);
  const overviewLoading = useZylaraAiStore((state) => state.overviewLoading);
  const error = useZylaraAiStore((state) => state.error);
  const bootstrap = useZylaraAiStore((state) => state.bootstrap);
  const refreshStatus = useZylaraAiStore((state) => state.refreshStatus);
  const refreshOverview = useZylaraAiStore((state) => state.refreshOverview);
  const openSettings = useUiStore((state) => state.openSettings);
  const [open, setOpen] = useState(false);

  const signedIn = status?.state === 'signed-in';

  useEffect(() => {
    void bootstrap();
  }, [bootstrap]);

  // Keep credits/status fresh after the user returns from the browser (Stripe
  // Checkout or the site console) and the window regains focus.
  useEffect(() => {
    if (!signedIn) return;
    const refresh = () => {
      void refreshStatus();
      void refreshOverview();
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') refresh();
    };
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [signedIn, refreshStatus, refreshOverview]);

  if (!signedIn) return null;

  const accountName = status.account?.name?.trim() || '';
  const accountEmail = status.account?.email?.trim() || '';
  const displayName = accountName || accountEmail || t('shell.rail.account.aria');
  const initial = accountInitial(accountName, accountEmail);
  const billingUrl = zylaraSiteBillingUrl(status, i18n.language);

  return (
    <Tooltip content={displayName} side="right" disableHoverableContent>
      <div data-rail-fixed="action:zylara-account" className="flex items-center justify-center">
        <DropdownMenu
          open={open}
          onOpenChange={(next) => {
            setOpen(next);
            if (next) void refreshOverview();
          }}
        >
          <DropdownMenuTrigger asChild>
            <IconButton
              label={t('shell.rail.account.aria')}
              size="md"
              variant="ghost"
              className="ui-rail-item rounded-full bg-accent-soft text-accent hover:bg-accent-soft hover:text-accent active:bg-accent-soft active:text-accent"
            >
              {initial ? (
                <span aria-hidden className="text-[13px] font-semibold leading-none">
                  {initial}
                </span>
              ) : (
                <UserRound aria-hidden className="size-4" />
              )}
            </IconButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            side="right"
            align="end"
            aria-label={t('shell.rail.account.aria')}
            className="w-64"
          >
            <div className="px-2 py-1.5">
              <p className="truncate text-[13px] font-medium text-foreground">{displayName}</p>
              {accountEmail && accountEmail !== displayName ? (
                <p className="truncate text-[11px] text-foreground-subtle">{accountEmail}</p>
              ) : null}
            </div>
            <DropdownMenuSeparator />
            <div className="px-2 py-1.5">
              {overview ? (
                <>
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="text-[12px] text-foreground-subtle">
                      {t('settings:zylaraAi.credits.available')}
                    </span>
                    <span className="text-[13px] font-semibold tabular-nums text-foreground">
                      {formatCredits(overview.credits.availableMicroCredits, intlLocale())}{' '}
                      {t('settings:zylaraAi.credits.unit')}
                    </span>
                  </div>
                  <p className="mt-0.5 text-[11px] text-foreground-subtle">
                    {t('settings:zylaraAi.quota.resets', {
                      date: formatDateMedium(overview.quota.periodEnd),
                    })}
                  </p>
                </>
              ) : (
                <p className="text-[12px] text-foreground-subtle">
                  {overviewLoading || !error
                    ? t('shell.rail.account.loading')
                    : t('shell.rail.account.unavailable')}
                </p>
              )}
            </div>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              icon={<Settings aria-hidden />}
              onSelect={() => {
                openSettings('zylara-ai');
                onClose?.();
              }}
            >
              {t('shell.rail.account.openSettings')}
            </DropdownMenuItem>
            <DropdownMenuItem
              icon={<ExternalLink aria-hidden />}
              onSelect={() => {
                void openExternal(billingUrl);
              }}
            >
              {t('shell.rail.account.openConsole')}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </Tooltip>
  );
}
