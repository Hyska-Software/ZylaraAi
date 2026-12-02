/** Compact "new session/conversation" control used in the sidebar chrome row. */
import { useTranslation } from 'react-i18next';
import { MessageSquarePlus, SquarePen } from 'lucide-react';

import { IconButton, Tooltip } from '@/components/ui';
import { useChatStore, useUiStore, type RailLayout } from '@/lib/store';
import { cn } from '@/lib/utils';

export interface NewSessionButtonProps {
  layout: RailLayout;
  /** Dismisses a compact sidebar drawer after starting a session. */
  onSelect?: () => void;
  className?: string;
}

/**
 * Same footprint as the layout selector: an icon-only button that takes the
 * place of the app mark and sidebar toggle when the activity bar is enabled.
 */
export function NewSessionButton({ layout, onSelect, className }: NewSessionButtonProps) {
  const { t } = useTranslation('common');
  const activeAgentId = useUiStore((state) => state.activeAgentId);
  const startNewConversation = useChatStore((state) => state.startNewConversation);

  const label =
    layout === 'code' ? t('code:sidebar.newSession') : t('agents:sidebar.newConversation');
  const Icon = layout === 'code' ? SquarePen : MessageSquarePlus;
  const disabled = layout === 'agent' && !activeAgentId;

  return (
    <Tooltip content={label} side="bottom">
      <IconButton
        label={label}
        title={label}
        size="sm"
        variant="ghost"
        disabled={disabled}
        onClick={() => {
          if (layout === 'code') {
            /* CodeSessionHeader owns session creation; reuse its global event. */
            window.dispatchEvent(new Event('zylara:code-new-session'));
          } else if (activeAgentId) {
            void startNewConversation('agent', { agentId: activeAgentId });
          }
          onSelect?.();
        }}
        className={cn('no-drag shrink-0', className)}
      >
        <Icon className="size-4" aria-hidden />
      </IconButton>
    </Tooltip>
  );
}
