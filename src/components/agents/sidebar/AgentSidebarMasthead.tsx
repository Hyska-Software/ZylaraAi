import { useTranslation } from 'react-i18next';
import { Plus, SquareKanban } from 'lucide-react';

import { IconButton } from '@/components/ui';
import {
  SIDEBAR_ICON_BUTTON_CLASS,
  SIDEBAR_SECTION_ACTIONS_CLASS,
} from '@/components/layout/sidebarStyles';

export interface AgentSidebarMastheadProps {
  /** Number of active personas shown in the count badge. */
  agentCount: number;
  /** Renders the action cluster; `false` once the compact rail owns those actions. */
  showActions?: boolean;
  onOpenTaskBoard: () => void;
  onNewAgent: () => void;
}

/**
 * Masthead of the Agentes sidebar on the Clesson rail: compact title, neutral
 * persona counter and one grouped action cluster (task board, new agent). The
 * right panel toggle lives in the layout's chrome row (`AgentTopBar`). With the
 * compact rail active the cluster moves there and only the title/count stay.
 */
export function AgentSidebarMasthead({
  agentCount,
  showActions = true,
  onOpenTaskBoard,
  onNewAgent,
}: AgentSidebarMastheadProps) {
  const { t } = useTranslation('agents');
  return (
    <div className="flex min-h-8 shrink-0 items-center gap-1.5 px-2">
      <h2 className="min-w-0 flex-1 truncate text-[13px] font-semibold tracking-tight text-foreground">
        {t('sidebar.header')}
      </h2>
      <span
        title={t('sidebar.agentCount', { count: agentCount })}
        className="shrink-0 rounded-full bg-surface-hover/70 px-1.5 text-[10px] font-medium leading-4 tabular-nums text-foreground-subtle"
      >
        {agentCount}
      </span>
      {showActions ? (
        <div className={SIDEBAR_SECTION_ACTIONS_CLASS}>
          <IconButton
            label={t('sidebar.taskBoard')}
            title={t('sidebar.taskBoard')}
            size="sm"
            variant="ghost"
            onClick={onOpenTaskBoard}
            className={SIDEBAR_ICON_BUTTON_CLASS}
          >
            <SquareKanban className="size-4" strokeWidth={1.75} />
          </IconButton>
          <IconButton
            label={t('sidebar.newAgent')}
            title={t('sidebar.newAgent')}
            size="sm"
            variant="ghost"
            onClick={onNewAgent}
            className={SIDEBAR_ICON_BUTTON_CLASS}
          >
            <Plus className="size-4" strokeWidth={1.75} />
          </IconButton>
        </div>
      ) : null}
    </div>
  );
}
