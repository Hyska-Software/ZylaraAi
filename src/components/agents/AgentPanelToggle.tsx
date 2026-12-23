import { useTranslation } from 'react-i18next';
import { PanelRight } from 'lucide-react';

import { IconButton, Tooltip } from '@/components/ui';
import { useUiStore } from '@/lib/store';

/**
 * Opens/closes the agent right panel. It is mounted once per surface chrome
 * row: `AgentTopBar` on non-conversation surfaces and `AgentTabsHeader` on
 * active agent conversations (both render through `LayoutTopRow`), so every
 * surface of the layout exposes the exact same control and state semantics
 * without duplicating it.
 */
export function AgentPanelButton({ className }: { className?: string }) {
  const { t } = useTranslation('agents');
  const open = useUiStore((state) => state.agentPanelOpen);
  const rightPanel = useUiStore((state) => state.agentRightPanel);
  const setOpen = useUiStore((state) => state.setAgentPanelOpen);
  const setRightPanel = useUiStore((state) => state.setAgentRightPanel);
  const active = open && rightPanel === 'agent';
  const label = active ? t('panelToggle.collapse') : t('panelToggle.open');

  return (
    <Tooltip content={label} side="bottom">
      <IconButton
        label={label}
        title={label}
        size="sm"
        variant="ghost"
        aria-pressed={active || undefined}
        className={className}
        onClick={() => {
          setRightPanel('agent');
          setOpen(!active);
        }}
      >
        <PanelRight className="size-4" strokeWidth={1.75} />
      </IconButton>
    </Tooltip>
  );
}
