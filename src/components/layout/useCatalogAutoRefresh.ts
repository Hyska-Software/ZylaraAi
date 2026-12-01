/**
 * Refreshes the live model list once per app start (Settings → Providers opts
 * in). The backend owns the rate limit, so reopening the app inside the
 * 10-minute window never reaches the providers again.
 */
import { useEffect } from 'react';
import { useAppStore } from '@/lib/store';

/** Delay so the startup refresh does not compete with the bootstrap requests. */
const START_DELAY_MS = 3000;

export function useCatalogAutoRefresh(ready: boolean) {
  useEffect(() => {
    if (!ready) return;
    const timer = window.setTimeout(() => {
      void useAppStore.getState().refreshCatalogIfDue();
    }, START_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [ready]);
}
