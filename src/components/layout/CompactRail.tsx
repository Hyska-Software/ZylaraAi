/** Icon-only activity bar for the Code and Agents layouts. */
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { LayoutGrid, PanelLeft, Settings, type LucideIcon } from 'lucide-react';

import { BrandMark } from '@/components/chat/BrandMark';
import { Slot } from '@/components/plugins/ui/Slot';
import {
  IconButton,
  SortableList,
  Tooltip,
  sortableDropClass,
  type SortableListApi,
} from '@/components/ui';
import { LAYOUT_MODES } from '@/lib/layoutModes';
import { navEntries, openNavTarget } from '@/lib/plugins/ui/nav';
import { pluginIcon } from '@/lib/plugins/icons';
import { usePluginUiPrefs } from '@/lib/plugins/ui/prefs';
import { usePluginUi } from '@/lib/plugins/ui/registry';
import { useChatStore, useUiStore, type RailLayout } from '@/lib/store';
import { cn, sortStableByOrder } from '@/lib/utils';

import { LayoutModeSwitch } from './LayoutModeSwitch';

/** Total width of the rail, including its 1px border (border-box). */
export const RAIL_WIDTH = 44;

/** Footer controls are pinned and never take part in drag-and-drop ordering. */
const FIXED_RAIL_IDS = new Set(['action:settings', 'action:layout-switch']);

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

  const enabledLayouts = useUiStore((state) => state.enabledLayouts);
  const railOrder = useUiStore((state) => state.railOrder[layout]);
  const setRailOrder = useUiStore((state) => state.setRailOrder);
  const codeView = useUiStore((state) => state.codeView);
  const agentView = useUiStore((state) => state.agentView);
  const activeAgentId = useUiStore((state) => state.activeAgentId);
  const activeChannelId = useUiStore((state) => state.activeChannelId);
  const pluginPages = useUiStore((state) => state.pluginPages[layout]);
  const sidebarOpen = useUiStore((state) => state.sidebarOpen);
  const toggleSidebar = useUiStore((state) => state.toggleSidebar);
  const setActiveAgentId = useUiStore((state) => state.setActiveAgentId);
  const setActiveChannelId = useUiStore((state) => state.setActiveChannelId);
  const openSettings = useUiStore((state) => state.openSettings);
  const clearActiveConversation = useChatStore((state) => state.clearActiveConversation);

  const entries = useMemo(
    () =>
      navEntries(layout, ui.nav, {
        hidden: prefs.navHidden,
        order: prefs.navOrder,
      }).filter((entry) => entry.source === 'host'),
    [layout, ui.nav, prefs.navHidden, prefs.navOrder],
  );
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

    const brand: RailItem = {
      id: 'action:brand',
      icon: LayoutGrid,
      label: t('shell.rail.brand'),
      active: false,
      onSelect: () => undefined,
    };

    const sidebarToggle: RailItem = {
      id: 'action:sidebar-toggle',
      icon: PanelLeft,
      label: t('shell.titlebar.toggleSidebar'),
      active: sidebarOpen,
      onSelect: () => {
        toggleSidebar();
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

    const layoutSwitch: RailItem = {
      id: 'action:layout-switch',
      icon: LayoutGrid,
      label: t('layouts.groupAria'),
      active: false,
      onSelect: () => undefined,
    };

    return [
      brand,
      sidebarToggle,
      ...hostItems,
      settings,
      ...(showLayoutSwitch ? [layoutSwitch] : []),
    ];
  }, [
    activeAgentId,
    activeChannelId,
    agentView,
    clearActiveConversation,
    codeView,
    entries,
    layout,
    onClose,
    openSettings,
    pluginPages,
    setActiveAgentId,
    setActiveChannelId,
    showLayoutSwitch,
    sidebarOpen,
    t,
    toggleSidebar,
  ]);

  const movableItems = items.filter((item) => !FIXED_RAIL_IDS.has(item.id));
  const footerItems = items.filter((item) => FIXED_RAIL_IDS.has(item.id));
  const orderedIds = useMemo(
    () => sortStableByOrder(movableItems.map((item) => item.id), railOrder),
    [movableItems, railOrder],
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
              const item = movableItems.find((candidate) => candidate.id === id);
              if (!item) return null;
              return (
                <Tooltip key={id} content={item.label} side="bottom">
                  <div {...sortable.dropProps(id)} className={cn('shrink-0', sortableDropClass)}>
                    {id === 'action:brand' ? (
                      <div
                        {...sortable.itemProps(id)}
                        role="img"
                        aria-label={item.label}
                        tabIndex={0}
                        data-rail-item={id}
                        className="flex size-9 items-center justify-center rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
                      >
                        <Slot name="app.titlebar.brand" fallback={<BrandMark size={20} />} />
                      </div>
                    ) : (
                      <IconButton
                        {...sortable.itemProps(id)}
                        label={item.label}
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
                </Tooltip>
              );
            })}
          </div>
        )}
      </SortableList>

      <div
        data-rail-footer={layout}
        className="mt-auto flex w-full flex-col items-center gap-1 border-t border-border pt-2"
      >
        {footerItems.map((item) =>
          item.id === 'action:layout-switch' ? (
            <Tooltip key={item.id} content={item.label} side="bottom">
              <div
                role="group"
                aria-label={item.label}
                data-rail-fixed={item.id}
                className="flex size-9 items-center justify-center"
              >
                <LayoutModeSwitch size="sm" showTitle={false} onSelect={onClose} />
              </div>
            </Tooltip>
          ) : (
            <Tooltip key={item.id} content={item.label} side="bottom">
              <IconButton
                label={item.label}
                size="md"
                variant="ghost"
                active={item.active}
                disabled={item.disabled}
                data-rail-fixed={item.id}
                onClick={item.onSelect}
              >
                <item.icon aria-hidden className="size-4" />
              </IconButton>
            </Tooltip>
          ),
        )}
      </div>
    </nav>
  );
}
