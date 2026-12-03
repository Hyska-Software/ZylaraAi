import { useTranslation } from 'react-i18next';
import { Settings } from 'lucide-react';

import { PluginSlot } from '@/components/plugins/PluginHosts';
import { Slot } from '@/components/plugins/ui/Slot';
import {
  PluginSidebarTabHost,
  PluginSidebarTabStrip,
} from '@/components/plugins/ui/PluginSidebarTabHost';
import { LayoutModeSwitch } from '@/components/layout/LayoutModeSwitch';
import { pluginIcon } from '@/lib/plugins/icons';
import type { NavEntry } from '@/lib/plugins/ui/types';
import type { PluginPageTarget } from '@/lib/store/uiStore';
import { cn } from '@/lib/utils';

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
 * Footer of the Agentes sidebar: navigation rows (host pages when the compact
 * rail is off, always the plugin-contributed pages), then the settings row and
 * the layout switch. The plugin slots and the contributed tab strip keep their
 * original order.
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
    <div className="shrink-0 border-t border-border px-2 py-2">
      <PluginSlot slot="agent.sidebar.footer" className="mb-1 px-1" compact />
      <Slot name="sidebar.nav.before" owner={{ layout: 'agent' }} />
      {visibleEntries.map((entry) => {
        const Icon = pluginIcon(entry.icon);
        const current =
          entry.source === 'plugin'
            ? pluginPages?.pluginId === entry.pluginId && pluginPages.pageId === entry.page
            : activeAgentId === null &&
              activeChannelId === null &&
              !pluginPages &&
              agentView === entry.page;
        return (
          <button
            key={entry.key}
            type="button"
            onClick={() => onSelectEntry(entry)}
            aria-label={entry.ariaLabel ?? entry.title}
            aria-current={current ? 'page' : undefined}
            className={cn(
              'flex h-8 w-full items-center gap-2 rounded-lg px-2 text-[12px]',
              'transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
              'motion-reduce:transition-none',
              current
                ? 'bg-surface-active text-foreground'
                : 'text-foreground-muted hover:bg-surface-hover hover:text-foreground',
            )}
          >
            <Icon aria-hidden className="size-3.5 shrink-0" />
            <span className="min-w-0 flex-1 truncate text-left">{entry.title}</span>
            {entry.badge ? (
              <span className="shrink-0 rounded-full bg-accent-soft px-1.5 text-[10px] font-medium tabular-nums text-accent">
                {entry.badge}
              </span>
            ) : null}
          </button>
        );
      })}
      <Slot name="sidebar.nav.after" owner={{ layout: 'agent' }} />
      <PluginSidebarTabStrip layout="agent" />
      <PluginSidebarTabHost layout="agent" />
      {compactRailEnabled ? null : (
        <div className="mt-1 flex items-center gap-1">
          <button
            type="button"
            onClick={onOpenSettings}
            className={cn(
              'flex h-8 min-w-0 flex-1 items-center gap-2 rounded-lg px-2 text-[12px] text-foreground-muted',
              'transition-colors duration-150 hover:bg-surface-hover hover:text-foreground',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 motion-reduce:transition-none',
            )}
          >
            <Settings aria-hidden className="size-3.5" />
            <span className="truncate">{t('sidebar.settings')}</span>
          </button>
          <LayoutModeSwitch size="sm" onSelect={onClose} />
        </div>
      )}
    </div>
  );
}
