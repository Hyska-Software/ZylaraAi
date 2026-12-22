/**
 * Body of a plugin tab inside the right dock.
 *
 * The dock chrome belongs to the host: CodePanel/AgentPanel and the chat dock
 * shell render the strip and the header, so this component only mounts the tab
 * content (trusted component or sandboxed `entry` iframe). Rendering another
 * page header here used to push a "back" affordance below the real tab strip.
 */
import { useEffect } from 'react';

import { useChatStore } from '@/lib/store/chatStore';
import { useUiStore, type LayoutMode } from '@/lib/store/uiStore';
import { pluginLabel } from '@/lib/plugins/registry';
import { runPluginHostAction } from '@/lib/plugins/ui/hostActions';
import { PluginFrame } from '@/lib/plugins/frame';
import { usePluginUi } from '@/lib/plugins/ui/registry';
import { usePluginUiPrefs } from '@/lib/plugins/ui/prefs';
import { cn } from '@/lib/utils';
import { PluginBoundary } from './PluginBoundary';

export interface PluginDockTabHostProps {
  layout: LayoutMode;
  tabKey: string;
  className?: string;
  /**
   * `panel` renders the plugin body inside the compact Clesson panel card
   * (used by the Agents layout): padded `bg-surface` body, `.ui-card` frame and
   * its own vertical scroll. `default` keeps the raised surface for Chat/Code.
   */
  appearance?: 'default' | 'panel';
}

export function PluginDockTabHost({
  layout,
  tabKey,
  className,
  appearance = 'default',
}: PluginDockTabHostProps) {
  const ui = usePluginUi();
  const prefs = usePluginUiPrefs();
  const conversationId = useChatStore((state) => state.activeId);
  const tab = ui.panelTabs.find(
    (entry) => entry.key === tabKey && entry.layouts.includes(layout),
  );
  const unavailable = !prefs.enabled || prefs.disabled.includes(tabKey);
  useEffect(() => {
    if (!unavailable) return;
    const state = useUiStore.getState();
    state.closePluginDockTab(layout);
    if (tab?.takeover) state.dismissPluginDockTakeover(layout);
  }, [unavailable, layout, tab?.takeover]);
  if (!tab || unavailable) return null;
  const title = pluginLabel(tab.plugin, tab.titleKey, tab.title);
  const TabComponent = tab.component;
  const context = {
    layout,
    pluginId: tab.pluginId,
    panelId: tab.tabId,
    conversationId,
  };
  const body = (
    <>
      {TabComponent ? (
        <PluginBoundary plugin={tab.plugin}>
          <TabComponent
            plugin={tab.plugin}
            layout={layout}
            conversationId={conversationId}
            tab={tab.tabId}
          />
        </PluginBoundary>
      ) : tab.entry ? (
        <PluginFrame
          key={`${tab.pluginId}:${tab.entry}:${layout}`}
          plugin={tab.plugin}
          entry={tab.entry}
          kind="dock"
          title={title}
          context={context}
          className="h-full min-h-0"
          maxHeight={100_000}
          minHeight={240}
          onHostAction={(action, params) => runPluginHostAction(tab.plugin, action, params)}
        />
      ) : null}
    </>
  );

  if (appearance === 'panel') {
    return (
      <div
        className={cn(
          'flex h-full min-h-0 flex-col bg-surface p-2.5 @min-[28rem]:p-3',
          className,
        )}
        data-plugin-dock-tab={tab.key}
        role="region"
        aria-label={title}
      >
        <div className="ui-card flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl bg-surface">
          <div className="min-h-0 flex-1 overflow-y-auto">{body}</div>
        </div>
      </div>
    );
  }

  return (
    <div
      className={className ?? 'flex h-full min-h-0 flex-col bg-surface-raised'}
      data-plugin-dock-tab={tab.key}
      role="region"
      aria-label={title}
    >
      <div className="min-h-0 flex-1">{body}</div>
    </div>
  );
}
