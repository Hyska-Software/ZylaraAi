/** Icon-only activity bar for the Code and Agents layouts. */
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import {
  LayoutGrid,
  MessageSquarePlus,
  PanelRight,
  Settings,
  SquarePen,
  type LucideIcon,
} from 'lucide-react';

import { IconButton, SortableList, sortableDropClass, type SortableListApi } from '@/components/ui';
import { LAYOUT_MODES } from '@/lib/layoutModes';
import { navEntries, openNavTarget } from '@/lib/plugins/ui/nav';
import { pluginIcon } from '@/lib/plugins/icons';
import { usePluginUiPrefs } from '@/lib/plugins/ui/prefs';
import { usePluginUi } from '@/lib/plugins/ui/registry';
import { SIDE_PANEL_DOCK_MIN_VIEWPORT, useViewportWidth } from '@/lib/sidePanel';
import { useChatStore, useUiStore, type RailLayout } from '@/lib/store';
import { cn, sortStableByOrder } from '@/lib/utils';

import { LayoutModeSwitch } from './LayoutModeSwitch';

/** Total width of the rail, including its 1px border (border-box). */
export const RAIL_WIDTH = 44;

interface RailItem {
  id: string;
  icon: LucideIcon;
  label: string;
  active: boolean;
  disabled?: boolean;
  onSelect: () => void;
}

export interface CompactRailProps {
  layout: RailLayout;
  /** Dismisses a compact sidebar drawer after a navigation. */
  onClose?: () => void;
}

/**
 * Vertical shortcut strip shared by Code/Agents. It hosts only controls that
 * used to live in those layouts' sidebars; the icon order is persisted per
 * layout with the rest of the UI state. Chat keeps its original sidebar.
 */
export function CompactRail({ layout, onClose }: CompactRailProps) {
  const { t } = useTranslation('common');
  const ui = usePluginUi();
  const prefs = usePluginUiPrefs();
  const viewportWidth = useViewportWidth();

  const enabledLayouts = useUiStore((state) => state.enabledLayouts);
  const railOrder = useUiStore((state) => state.railOrder[layout]);
  const setRailOrder = useUiStore((state) => state.setRailOrder);
  const codeView = useUiStore((state) => state.codeView);
  const agentView = useUiStore((state) => state.agentView);
  const activeAgentId = useUiStore((state) => state.activeAgentId);
  const activeChannelId = useUiStore((state) => state.activeChannelId);
  const pluginPages = useUiStore((state) => state.pluginPages[layout]);
  const codePanelOpen = useUiStore((state) => state.codePanelOpen);
  const agentPanelOpen = useUiStore((state) => state.agentPanelOpen);
  const agentRightPanel = useUiStore((state) => state.agentRightPanel);
  const toggleCodePanel = useUiStore((state) => state.toggleCodePanel);
  const setAgentPanelOpen = useUiStore((state) => state.setAgentPanelOpen);
  const setAgentRightPanel = useUiStore((state) => state.setAgentRightPanel);
  const setActiveAgentId = useUiStore((state) => state.setActiveAgentId);
  const setActiveChannelId = useUiStore((state) => state.setActiveChannelId);
  const openSettings = useUiStore((state) => state.openSettings);
  const startNewConversation = useChatStore((state) => state.startNewConversation);
  const clearActiveConversation = useChatStore((state) => state.clearActiveConversation);

  const entries = useMemo(
    () =>
      navEntries(layout, ui.nav, {
        hidden: prefs.navHidden,
        order: prefs.navOrder,
      }).filter((entry) => entry.source === 'host'),
    [layout, ui.nav, prefs.navHidden, prefs.navOrder],
  );
  const canDock = viewportWidth >= SIDE_PANEL_DOCK_MIN_VIEWPORT;
  const showLayoutSwitch = LAYOUT_MODES.filter((mode) => enabledLayouts[mode.value]).length > 1;

  const items = useMemo<RailItem[]>(() => {
    const hostItems: RailItem[] = entries.map((entry) => ({
      id: entry.key,
      icon: pluginIcon(entry.icon),
      label: entry.ariaLabel ?? entry.title,
      active:
        !pluginPages &&
        (layout === 'code'
          ? codeView === entry.page
          : activeAgentId === null && activeChannelId === null && agentView === entry.page),
      onSelect: () => {
        openNavTarget(entry);
        if (layout === 'agent') {
          setActiveAgentId(null);
          setActiveChannelId(null);
          clearActiveConversation();
        }
        onClose?.();
      },
    }));

    const newSession: RailItem = {
      id: 'action:new-session',
      icon: layout === 'code' ? SquarePen : MessageSquarePlus,
      label:
        layout === 'code' ? t('code:sidebar.newSession') : t('agents:sidebar.newConversation'),
      active: false,
      disabled: layout === 'agent' && !activeAgentId,
      onSelect: () => {
        if (layout === 'code') {
          /* CodeSessionHeader owns session creation; reuse its global event. */
          window.dispatchEvent(new Event('zylara:code-new-session'));
        } else if (activeAgentId) {
          void startNewConversation('agent', { agentId: activeAgentId });
        }
        onClose?.();
      },
    };

    const settings: RailItem = {
      id: 'action:settings',
      icon: Settings,
      label: t('shell.sidebar.settings'),
      active: false,
      onSelect: () => {
        openSettings();
        onClose?.();
      },
    };

    const panelActive =
      layout === 'code' ? codePanelOpen : agentPanelOpen && agentRightPanel === 'agent';
    const panel: RailItem = {
      id: 'action:panel',
      icon: PanelRight,
      label:
        layout === 'code'
          ? panelActive
            ? t('code:header.panel.hide')
            : t('code:header.panel.show')
          : panelActive
            ? t('agents:panelToggle.collapse')
            : t('agents:panelToggle.open'),
      active: panelActive,
      disabled: layout === 'code' && !canDock,
      onSelect: () => {
        if (layout === 'code') {
          if (canDock) toggleCodePanel();
          return;
        }
        setAgentRightPanel('agent');
        setAgentPanelOpen(!panelActive);
        onClose?.();
      },
    };

    const layoutSwitch: RailItem = {
      id: 'action:layout-switch',
      icon: LayoutGrid,
      label: t('layouts.groupAria'),
      active: false,
      onSelect: () => undefined,
    };

    return [newSession, ...hostItems, settings, panel, ...(showLayoutSwitch ? [layoutSwitch] : [])];
  }, [
    activeAgentId,
    activeChannelId,
    agentPanelOpen,
    agentRightPanel,
    agentView,
    canDock,
    clearActiveConversation,
    codePanelOpen,
    codeView,
    entries,
    layout,
    onClose,
    openSettings,
    pluginPages,
    setActiveAgentId,
    setActiveChannelId,
    setAgentPanelOpen,
    setAgentRightPanel,
    showLayoutSwitch,
    startNewConversation,
    t,
    toggleCodePanel,
  ]);

  const orderedIds = useMemo(
    () => sortStableByOrder(items.map((item) => item.id), railOrder),
    [items, railOrder],
  );
  const labelFor = (id: string) => items.find((item) => item.id === id)?.label ?? id;

  return (
    <nav
      aria-label={t('shell.rail.aria')}
      data-rail-layout={layout}
      data-rail-width={RAIL_WIDTH}
      className="flex h-full w-11 shrink-0 flex-col items-center border-r border-border bg-surface py-2"
    >
      <SortableList
        ids={orderedIds}
        label={t('shell.rail.aria')}
        itemLabel={labelFor}
        disabled={orderedIds.length < 2}
        onReorder={(ids) => setRailOrder(layout, ids)}
      >
        {(sortable: SortableListApi) => (
          <div
            ref={sortable.containerRef}
            data-rail-container={layout}
            className="flex flex-col items-center gap-1"
          >
            {orderedIds.map((id) => {
              const item = items.find((candidate) => candidate.id === id);
              if (!item) return null;
              const itemProps = sortable.itemProps(id);
              return (
                <div
                  key={id}
                  {...sortable.dropProps(id)}
                  className={cn('shrink-0', sortableDropClass)}
                >
                  {id === 'action:layout-switch' ? (
                    <div
                      {...itemProps}
                      role="group"
                      aria-label={item.label}
                      data-rail-item={id}
                      className="flex size-9 items-center justify-center"
                    >
                      <LayoutModeSwitch size="sm" onSelect={onClose} />
                    </div>
                  ) : (
                    <IconButton
                      {...itemProps}
                      label={item.label}
                      title={item.label}
                      size="md"
                      variant="ghost"
                      active={item.active}
                      disabled={item.disabled}
                      data-rail-item={id}
                      onClick={item.onSelect}
                      className={cn(!sortable.disabled && 'cursor-grab active:cursor-grabbing')}
                    >
                      <item.icon aria-hidden className="size-4" />
                    </IconButton>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </SortableList>
    </nav>
  );
}
