import { useTranslation } from 'react-i18next';
import { PanelRight, Plus, SquareKanban } from 'lucide-react';

import { Badge, IconButton } from '@/components/ui';

export interface AgentSidebarMastheadProps {
  /** Number of active personas shown in the count badge. */
  agentCount: number;
  /** `true` when the right panel is docked on the agent tab. */
  panelOpen: boolean;
  /** Renders the action cluster; `false` once the compact rail owns those actions. */
  showActions?: boolean;
  onTogglePanel: () => void;
  onOpenTaskBoard: () => void;
  onNewAgent: () => void;
}

/**
 * Masthead of the Agentes sidebar: title, persona count and a single grouped
 * action cluster (right panel, task board, new agent). It replaces the old
 * uppercase label with floating icon buttons; with the compact rail active the
 * cluster moves there and only the title and the count stay behind.
 */
export function AgentSidebarMasthead({
  agentCount,
  panelOpen,
  showActions = true,
  onTogglePanel,
  onOpenTaskBoard,
  onNewAgent,
}: AgentSidebarMastheadProps) {
  const { t } = useTranslation('agents');
  return (
    <div className="flex h-10 shrink-0 items-center gap-2 px-3">
      <span className="min-w-0 truncate text-[13px] font-semibold tracking-tight text-foreground">
        {t('sidebar.header')}
      </span>
      <Badge size="sm" className="tabular-nums" title={t('sidebar.agentCount', { count: agentCount })}>
        {agentCount}
      </Badge>
      {showActions ? (
        <div className="ml-auto flex shrink-0 items-center gap-0.5 rounded-lg bg-surface-hover/60 p-0.5">
          <IconButton
            label={panelOpen ? t('panelToggle.collapse') : t('panelToggle.open')}
            size="sm"
            variant="ghost"
            active={panelOpen}
            onClick={onTogglePanel}
          >
            <PanelRight className="size-4" />
          </IconButton>
          <IconButton
            label={t('sidebar.taskBoard')}
            size="sm"
            variant="ghost"
            onClick={onOpenTaskBoard}
          >
            <SquareKanban className="size-4" />
          </IconButton>
          <IconButton label={t('sidebar.newAgent')} size="sm" variant="ghost" onClick={onNewAgent}>
            <Plus className="size-4" />
          </IconButton>
        </div>
      ) : null}
    </div>
  );
}
