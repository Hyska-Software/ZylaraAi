import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Eye, MonitorStop, Square } from 'lucide-react';
import { toast } from 'sonner';

import { IconButton } from '@/components/ui';
import { useActiveComputerSessions } from '@/components/computer/useActiveComputerSessions';
import { api } from '@/lib/api';
import { useUiStore } from '@/lib/store';

/**
 * Compact computer-use status for the agent thread topbar.
 *
 * The global floating banner remains the fail-safe outside this header (and
 * for sessions in other threads); here the current conversation owns the
 * status and the stop action, next to the agent/model controls.
 */
export function AgentComputerControl({ conversationId }: { conversationId: string }) {
  const { t } = useTranslation('agents');
  const { sessions, clear } = useActiveComputerSessions();
  const setComputerLiveOpen = useUiStore((state) => state.setComputerLiveOpen);
  const [busy, setBusy] = useState(false);
  const session = sessions.find((entry) => entry.conversationId === conversationId);
  if (!session) return null;

  const stop = async () => {
    setBusy(true);
    try {
      await api.stopComputerSession(conversationId);
      clear();
      toast.success(t('computerControl.stopped'));
    } catch (error) {
      toast.error(t('computerControl.stopError'), { description: String(error) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      role="group"
      aria-label={t('computerControl.aria')}
      className="flex shrink-0 items-center gap-1.5 rounded-full bg-warning-soft py-1 pl-2 pr-1 text-warning ring-1 ring-inset ring-warning/20"
      title={t('computerControl.title', { backend: session.backend })}
    >
      <MonitorStop className="size-3.5 shrink-0" aria-hidden strokeWidth={1.75} />
      <span className="hidden max-w-56 truncate text-[11px] font-medium xl:inline">
        {t('computerControl.active')}
      </span>
      <span className="text-[11px] font-medium xl:hidden">{t('computerControl.activeShort')}</span>
      <IconButton
        label={t('computerControl.watchLive')}
        title={t('computerControl.watchLive')}
        size="sm"
        variant="ghost"
        onClick={() => setComputerLiveOpen(true)}
      >
        <Eye aria-hidden className="size-3.5" strokeWidth={1.75} />
      </IconButton>
      <IconButton
        label={t('computerControl.stopAria')}
        title={t('computerControl.stop')}
        size="sm"
        variant="danger"
        disabled={busy}
        onClick={() => void stop()}
      >
        <Square aria-hidden className="size-3.5" strokeWidth={1.75} />
      </IconButton>
    </div>
  );
}
