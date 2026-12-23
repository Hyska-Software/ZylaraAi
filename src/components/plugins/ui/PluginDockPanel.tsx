/**
 * Right dock shell for a plugin panel owned by a layout without its own strip.
 *
 * CodePanel and AgentPanel already integrate plugin panels into their tab
 * strips; the chat dock and the takeover panels need the shell itself: the
 * persisted side-panel width, the resize handle and the same `surface` chrome
 * the artifact panel uses. Without it a plugin panel rendered straight into the
 * right-panel slot has no width and squeezes the conversation.
 */
import { useEffect, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Files, X } from 'lucide-react';

import { SIDE_PANEL_WIDTH_MIN, SIDE_PANEL_WIDTH_STEP, useUiStore, type LayoutMode } from '@/lib/store';
import { useSidePanelResize } from '@/lib/sidePanel';
import { pluginLabel } from '@/lib/plugins/registry';
import { dockTabsForLayout } from '@/lib/plugins/ui/dock';
import { usePluginUi } from '@/lib/plugins/ui/registry';
import { usePluginUiPrefs } from '@/lib/plugins/ui/prefs';
import { cn } from '@/lib/utils';
import { IconButton, Tooltip } from '@/components/ui';
import { PanelResizer } from '@/components/layout/PanelResizer';
import {
  RightPanelHeader,
  RightPanelTab,
  RightPanelTabStrip,
} from '@/components/layout/RightPanelPrimitives';
import { rightPanelRaisedSurfaceClass } from '@/components/layout/rightPanelStyles';
import { PluginPageHeader } from '../PluginHosts';
import { PluginDockTabHost } from './PluginDockTabHost';
import { PluginDockTabStrip } from './PluginDockTabStrip';
import { Slot } from './Slot';

export interface PluginDockPanelProps {
  layout: LayoutMode;
  /** Dock tab to render; resolved again here so a stale key never renders. */
  tabKey: string;
  /** The panel replaces the host dock (`contributes.ui.panels[].tab === false`). */
  takeover?: boolean;
  className?: string;
}

export function PluginDockPanel({ layout, tabKey, takeover = false, className }: PluginDockPanelProps) {
  const { t } = useTranslation('plugins');
  const ui = usePluginUi();
  const prefs = usePluginUiPrefs();
  const pluginDockTabOrder = useUiStore((state) => state.pluginDockTabOrder[layout]);
  const { layout: dock, onResize, onResizeEnd, onReset } = useSidePanelResize();
  const tab = useMemo(() => {
    const canonical = dockTabsForLayout(ui.panelTabs, layout, prefs.disabled).find(
      (entry) => entry.key === tabKey,
    );
    if (canonical) return canonical;
    return ui.panelTabs.find(
      (entry) =>
        entry.key === tabKey && entry.layouts.includes(layout) && entry.takeover,
    );
  }, [layout, prefs.disabled, tabKey, ui.panelTabs]);
  const tabs = useMemo(
    () => dockTabsForLayout(ui.panelTabs, layout, prefs.disabled),
    [prefs.disabled, ui.panelTabs, layout],
  );
  // Only the chat dock has a host surface a tab can return to (`Artifacts`);
  // elsewhere the panel keeps the page header with the "back" affordance.
  const hostTab = !takeover && layout === 'chat' && tabs.length > 0;
  const close = () => {
    const state = useUiStore.getState();
    state.closePluginDockTab(layout);
    if (takeover) state.dismissPluginDockTakeover(layout);
  };

  const stale = !tab || prefs.disabled.includes(tabKey);
  useEffect(() => {
    if (!stale) return;
    const state = useUiStore.getState();
    // Auto-heal a stale dock key when the panel vanished or was disabled; a
    // global `prefs.enabled=false` only hides the dock and preserves the key.
    if (state.pluginDockTab[layout] === tabKey) state.closePluginDockTab(layout);
    if (takeover) state.dismissPluginDockTakeover(layout);
  }, [layout, prefs.disabled, stale, tabKey, takeover]);

  if (!tab || stale || !prefs.enabled) return null;
  const title = pluginLabel(tab.plugin, tab.titleKey, tab.title);
  const dockStripLayoutKey = `${tabs.map((entry) => entry.key).join('|')}:${pluginDockTabOrder.join('|')}`;

  return (
    <aside
      aria-label={title}
      style={{ width: dock.width }}
      className={cn(rightPanelRaisedSurfaceClass(!dock.docked), className)}
      data-plugin-dock={tab.key}
    >
      {hostTab ? (
        <RightPanelHeader reserveChrome>
          <RightPanelTabStrip
            activeKey={tab.key}
            layoutKey={dockStripLayoutKey}
            role="tablist"
            aria-label={t('host.dockTabs')}
          >
            <div role="presentation" data-panel-tab-slot="" className="shrink-0">
              <RightPanelTab
                icon={Files}
                label={t('artifacts:panel.title')}
                aria-label={t('artifacts:panel.title')}
                title={t('artifacts:panel.title')}
                selected={false}
                onClick={close}
              />
            </div>
            <PluginDockTabStrip layout={layout} />
          </RightPanelTabStrip>
          <Slot name="right.panel.header" layout={layout} owner={{ layout }} className="shrink-0" />
          <Tooltip content={t('host.close')} side="bottom">
            <IconButton label={t('host.close')} size="sm" onClick={close}>
              <X aria-hidden className="size-4" />
            </IconButton>
          </Tooltip>
        </RightPanelHeader>
      ) : (
        <PluginPageHeader
          title={title}
          subtitle={tab.plugin.name}
          pluginId={tab.pluginId}
          onClose={close}
        >
          <Slot name="right.panel.header" layout={layout} owner={{ layout }} className="shrink-0" />
        </PluginPageHeader>
      )}

      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <Slot name="right.panel.body.frame" layout={layout} owner={{ layout }} className="flex min-h-0 flex-1 flex-col">
          <PluginDockTabHost
            layout={layout}
            tabKey={tab.key}
            appearance={layout === 'agent' ? 'panel' : 'default'}
          />
        </Slot>
      </div>

      <PanelResizer
        side="end"
        value={dock.width}
        min={SIDE_PANEL_WIDTH_MIN}
        max={dock.maxWidth}
        step={SIDE_PANEL_WIDTH_STEP}
        label={t('artifacts:panel.resize')}
        className="absolute inset-y-0 -left-2 z-10"
        onResize={onResize}
        onResizeEnd={onResizeEnd}
        onReset={onReset}
      />
    </aside>
  );
}
