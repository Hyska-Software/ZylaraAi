/**
 * Chrome row of the Agentes layout (DESIGN §5).
 *
 * Every agent surface (home, team, routines, stats, channel) starts with this
 * 40px Clesson chrome row on non-thread surfaces. On a thread the single chrome
 * row is `AgentThreadHeader` (the same `LayoutTopRow` recipe as Code's session
 * header). It sits on the same flat surface as the window's center column (no
 * bottom divider, like Chat and Code), carries the current agent/view title in
 * the shared 13px semibold chrome typography, and keeps the app chrome (brand
 * when the sidebar is hidden, global actions and the window-controls corner)
 * plus the single right-panel toggle.
 */
import { LayoutTopRow } from '@/components/layout/LayoutTopRow';

import { AgentPanelButton } from './AgentPanelToggle';

export interface AgentTopBarProps {
  /** Current conversation, agent, channel or view name; omitted when generic. */
  title?: string;
}

export function AgentTopBar({ title }: AgentTopBarProps) {
  return (
    <LayoutTopRow
      className="px-3"
      leading={
        title ? (
          <div className="flex min-w-0 items-center gap-2">
            <span
              title={title}
              className="min-w-0 truncate text-[13px] font-semibold tracking-tight text-foreground"
            >
              {title}
            </span>
          </div>
        ) : null
      }
    >
      <AgentPanelButton />
    </LayoutTopRow>
  );
}

export default AgentTopBar;
