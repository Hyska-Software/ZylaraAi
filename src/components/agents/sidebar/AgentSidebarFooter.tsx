import { useTranslation } from 'react-i18next';

import { PluginSlot } from '@/components/plugins/PluginHosts';
import { Slot } from '@/components/plugins/ui/Slot';
import {
  PluginSidebarTabHost,
  PluginSidebarTabStrip,
} from '@/components/plugins/ui/PluginSidebarTabHost';
import { SidebarFooter } from '@/components/layout/SidebarPrimitives';
import { SidebarNavItem } from '@/components/layout/SidebarNavItem';
import type { NavEntry } from '@/lib/plugins/ui/types';
import type { PluginPageTarget } from '@/lib/store/uiStore';

export interface AgentSidebarFooterProps {
  entries: NavEntry[];
  pluginPages: PluginPageTarget | null;
  activeAgentId: string | null;
  activeChannelId: string | null;
  agentView: string;
  /** When the compact rail owns the moved controls, settings/layout disappear. */
  compactRailEnabled: boolean;
  onSelectEntry: (entry: NavEntry) => void;
  onOpenSettings: () => void;
  onClose?: () => void;
}

/**
 * Footer of the Agentes sidebar on the shared Clesson rail: plugin/navigation
 * rows stack above the shared settings row and layout switch. The plugin slots
 * keep their order, plugin sidebar tabs use the same inset track/frame as the
 * Chat/Code sidebars, and with the compact rail active the settings/layout row
 * leaves the sidebar.
 */
export function AgentSidebarFooter({
  entries,
  pluginPages,
  activeAgentId,
  activeChannelId,
  agentView,
  compactRailEnabled,
  onSelectEntry,
  onOpenSettings,
  onClose,
}: AgentSidebarFooterProps) {
  const { t } = useTranslation('agents');
  // The compact rail already renders the host pages (Team, Routines, Plugins),
  // so the sidebar keeps only plugin-contributed entries in that mode.
  const visibleEntries = compactRailEnabled
    ? entries.filter((entry) => entry.source !== 'host')
    : entries;
  return (
    <SidebarFooter
      settingsLabel={t('sidebar.settings')}
      onOpenSettings={onOpenSettings}
      onSelectLayout={onClose}
      showSettings={!compactRailEnabled}
    >
      <div className="flex min-w-0 flex-col gap-0.5">
        <PluginSlot slot="agent.sidebar.footer" className="px-0" compact />
        <Slot name="sidebar.nav.before" owner={{ layout: 'agent' }} />
        {visibleEntries.map((entry) => {
          const current =
            entry.source === 'plugin'
              ? pluginPages?.pluginId === entry.pluginId && pluginPages.pageId === entry.page
              : activeAgentId === null &&
                activeChannelId === null &&
                !pluginPages &&
                agentView === entry.page;
          return (
            <SidebarNavItem
              key={entry.key}
              entry={entry}
              active={current}
              onSelect={() => onSelectEntry(entry)}
            />
          );
        })}
        <Slot name="sidebar.nav.after" owner={{ layout: 'agent' }} />
        <PluginSidebarTabStrip layout="agent" appearance="inset" />
        <PluginSidebarTabHost layout="agent" appearance="inset" />
      </div>
    </SidebarFooter>
  );
}
