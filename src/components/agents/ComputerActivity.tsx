import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Activity } from 'lucide-react';

import { RightPanelIconTile } from '@/components/layout/RightPanelPrimitives';
import { Badge, type BadgeTone } from '@/components/ui';
import { api } from '@/lib/api';
import type { ComputerActionRecord } from '@/lib/types';

/** Rótulo de uma ação de computer/browser; cai para a tool bruta. */
function labelFor(
  action: string,
  tool: string,
  t: (key: string) => string,
): string {
  switch (action || tool) {
    case 'computer.control_taken':
      return t('computerActivity.actions.controlTaken');
    case 'computer.control_released':
      return t('computerActivity.actions.controlReleased');
    case 'computer_screenshot':
      return t('computerActivity.actions.screenshot');
    case 'computer_click':
      return t('computerActivity.actions.click');
    case 'computer_type':
      return t('computerActivity.actions.type');
    case 'computer_key':
      return t('computerActivity.actions.key');
    case 'computer_drag':
      return t('computerActivity.actions.drag');
    case 'computer_scroll':
      return t('computerActivity.actions.scroll');
    case 'computer_move':
      return t('computerActivity.actions.move');
    case 'browser_open':
      return t('computerActivity.actions.browserOpen');
    case 'browser_navigate':
      return t('computerActivity.actions.browserNavigate');
    case 'browser_snapshot':
      return t('computerActivity.actions.browserSnapshot');
    case 'browser_click':
      return t('computerActivity.actions.browserClick');
    case 'browser_type':
      return t('computerActivity.actions.browserType');
    case 'browser_download':
      return t('computerActivity.actions.browserDownload');
    default:
      return action || tool;
  }
}

function resultLabel(result: string, t: (key: string) => string): string {
  switch (result) {
    case 'pending':
      return t('computerActivity.result.pending');
    case 'ok':
      return t('computerActivity.result.ok');
    case 'interrupted':
      return t('computerActivity.result.interrupted');
    default:
      return t('computerActivity.result.other');
  }
}

function resultTone(result: string): BadgeTone {
  switch (result) {
    case 'ok':
      return 'success';
    case 'pending':
    case 'interrupted':
      return 'warning';
    default:
      return 'neutral';
  }
}

export function ComputerActivity({ conversationId }: { conversationId: string }) {
  const { t } = useTranslation('agents');
  const [actions, setActions] = useState<ComputerActionRecord[]>([]);
  useEffect(() => {
    let disposed = false;
    const load = async () => {
      try {
        const next = await api.listComputerActions(conversationId, 4);
        if (!disposed) setActions(next);
      } catch {
        if (!disposed) setActions([]);
      }
    };
    setActions([]);
    void load();
    const interval = window.setInterval(() => void load(), 3000);
    return () => { disposed = true; window.clearInterval(interval); };
  }, [conversationId]);

  return (
    <section
      aria-label={t('computerActivity.aria')}
      className="ui-card overflow-hidden rounded-2xl bg-surface"
    >
      <header className="flex items-center gap-2.5 px-3 pb-2.5 pt-3">
        <RightPanelIconTile icon={Activity} tone="neutral" className="size-8 rounded-lg" />
        <h3 className="min-w-0 flex-1 truncate text-[13px] font-semibold tracking-tight text-foreground">
          {t('computerActivity.title')}
        </h3>
      </header>
      <div className="border-t border-border/60 p-2.5">
        {actions.length === 0 ? (
          <p className="rounded-xl bg-surface/60 px-3 py-2.5 text-[11.5px] leading-relaxed text-foreground-muted">
            {t('computerActivity.empty')}
          </p>
        ) : (
          <ul className="flex flex-col gap-1.5">
            {actions.map((action) => (
              <li
                key={action.id}
                className="flex items-center gap-2 rounded-xl bg-surface/60 px-2.5 py-2 text-[11.5px]"
              >
                <span className="min-w-0 flex-1 truncate text-foreground">
                  {labelFor(action.action, action.tool, t)}
                </span>
                <Badge tone={resultTone(action.result)}>
                  {resultLabel(action.result, t)}
                </Badge>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
