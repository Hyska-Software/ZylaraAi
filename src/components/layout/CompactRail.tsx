/** Icon-only activity bar for the Code and Agents layouts. */
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import {
  CircleDot,
  GitPullRequest,
  LayoutGrid,
  PanelLeft,
  PanelRight,
  Plus,
  Search,
  Settings,
  SquareKanban,
  type LucideIcon,
} from 'lucide-react';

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

/** Controls pinned at the top, before the reorderable icons. */
const TOP_RAIL_IDS = new Set(['action:brand', 'action:sidebar-toggle']);

/** Controls pinned at the bottom, after the reorderable icons. */
const FOOTER_RAIL_IDS = new Set(['action:settings', 'action:layout-switch']);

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
 * used to live in those layouts' sidebars — in Agentes that is the search
 * toggle, the task board, the new persona action and the right panel toggle,
 * while the New conversation button stays in the sidebar. The icon order is
 * persisted per layout with the rest of the UI state. Chat keeps its original
 * sidebar.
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
  const activeWorkspaceId = useUiStore((state) => state.activeWorkspaceId);
  const openCodePullRequests = useUiStore((state) => state.openCodePullRequests);
  const openCodeIssues = useUiStore((state) => state.openCodeIssues);
  const toggleSidebar = useUiStore((state) => state.toggleSidebar);
  const setSidebarOpen = useUiStore((state) => state.setSidebarOpen);
  const setActiveAgentId = useUiStore((state) => state.setActiveAgentId);
  const setActiveChannelId = useUiStore((state) => state.setActiveChannelId);
  const openSettings = useUiStore((state) => state.openSettings);
  const openAgentEditor = useUiStore((state) => state.openAgentEditor);
  const agentPanelOpen = useUiStore((state) => state.agentPanelOpen);
  const agentRightPanel = useUiStore((state) => state.agentRightPanel);
  const agentSearchOpen = useUiStore((state) => state.agentSearchOpen);
  const agentTaskBoardOpen = useUiStore((state) => state.agentTaskBoardOpen);
  const setAgentPanelOpen = useUiStore((state) => state.setAgentPanelOpen);
  const setAgentRightPanel = useUiStore((state) => state.setAgentRightPanel);
  const setAgentSearchOpen = useUiStore((state) => state.setAgentSearchOpen);
  const setAgentTaskBoardOpen = useUiStore((state) => state.setAgentTaskBoardOpen);
  const clearActiveConversation = useChatStore((state) => state.clearActiveConversation);
  const conversationWorkspaceId = useChatStore(
    (state) =>
      state.conversations.find((entry) => entry.id === state.activeId)?.workspaceId ?? null,
  );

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
      active: false,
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

    /* Agentes sidebar actions owned by the rail: search, task board, new persona
       and the right panel toggle. The New conversation button stays in the
       sidebar, so it never appears here. */
    const agentPanelActive = agentPanelOpen && agentRightPanel === 'agent';
    const agentActionItems: RailItem[] =
      layout === 'agent'
        ? [
            {
              id: 'action:agent-search',
              icon: Search,
              label: t('agents:sidebar.searchAria'),
              active: agentSearchOpen,
              onSelect: () => {
                // A 44px column cannot host the field: the rail reveals the
                // sidebar search row (expanding the sidebar) instead.
                if (!agentSearchOpen) setSidebarOpen(true);
                setAgentSearchOpen(!agentSearchOpen);
                onClose?.();
              },
            },
            {
              id: 'action:agent-task-board',
              // Distinct from the Routines host page, which also uses a checklist glyph.
              icon: SquareKanban,
              label: t('agents:sidebar.taskBoard'),
              active: agentTaskBoardOpen,
              onSelect: () => {
                setAgentTaskBoardOpen(true);
                onClose?.();
              },
            },
            {
              id: 'action:agent-new',
              icon: Plus,
              label: t('agents:sidebar.newAgent'),
              active: false,
              onSelect: () => {
                openAgentEditor({ mode: 'create' });
                onClose?.();
              },
            },
            {
              id: 'action:agent-panel',
              icon: PanelRight,
              label: t(
                agentPanelActive ? 'agents:panelToggle.collapse' : 'agents:panelToggle.open',
              ),
              active: agentPanelActive,
              onSelect: () => {
                setAgentRightPanel('agent');
                setAgentPanelOpen(!agentPanelActive);
                onClose?.();
              },
            },
          ]
        : [];

    /* GitHub pages belong to the workspace the user is currently viewing: the
       active Code conversation first, then the workspace selected in the sidebar. */
    const workspaceId = conversationWorkspaceId ?? activeWorkspaceId;
    const githubItems: RailItem[] =
      layout === 'code'
        ? [
            {
              id: 'action:pull-requests',
              icon: GitPullRequest,
              label: t('code:github.prs.title'),
              active: codeView === 'prs',
              disabled: !workspaceId,
              onSelect: () => {
                if (workspaceId) openCodePullRequests(workspaceId);
                onClose?.();
              },
            },
            {
              id: 'action:issues',
              icon: CircleDot,
              label: t('code:github.issues.title'),
              active: codeView === 'issues',
              disabled: !workspaceId,
              onSelect: () => {
                if (workspaceId) openCodeIssues(workspaceId);
                onClose?.();
              },
            },
          ]
        : [];

    return [
      brand,
      sidebarToggle,
      ...agentActionItems,
      ...hostItems,
      ...githubItems,
      settings,
      ...(showLayoutSwitch ? [layoutSwitch] : []),
    ];
  }, [
    activeAgentId,
    activeChannelId,
    activeWorkspaceId,
    agentPanelOpen,
    agentRightPanel,
    agentSearchOpen,
    agentTaskBoardOpen,
    agentView,
    clearActiveConversation,
    codeView,
    conversationWorkspaceId,
    entries,
    layout,
    onClose,
    openAgentEditor,
    openCodeIssues,
    openCodePullRequests,
    openSettings,
    pluginPages,
    setActiveAgentId,
    setActiveChannelId,
    setAgentPanelOpen,
    setAgentRightPanel,
    setAgentSearchOpen,
    setAgentTaskBoardOpen,
    setSidebarOpen,
    showLayoutSwitch,
    t,
    toggleSidebar,
  ]);

  const topItems = items.filter((item) => TOP_RAIL_IDS.has(item.id));
  const movableItems = items.filter(
    (item) => !TOP_RAIL_IDS.has(item.id) && !FOOTER_RAIL_IDS.has(item.id),
  );
  const footerItems = items.filter((item) => FOOTER_RAIL_IDS.has(item.id));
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
      className="flex h-full w-11 shrink-0 flex-col items-center bg-background py-2"
    >
      <div
        data-rail-top={layout}
        className="flex w-full flex-col items-center gap-1"
      >
        {topItems.map((item) => (
          <Tooltip
            key={item.id}
            content={item.label}
            side="right"
            disableHoverableContent
          >
            {item.id === 'action:brand' ? (
              <div
                role="img"
                aria-label={item.label}
                data-rail-fixed={item.id}
                className="flex size-9 items-center justify-center"
              >
                <Slot name="app.titlebar.brand" fallback={<BrandMark size={20} />} />
              </div>
            ) : (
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
            )}
          </Tooltip>
        ))}
      </div>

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
                <div
                  key={id}
                  {...sortable.dropProps(id)}
                  className={cn('shrink-0', sortableDropClass)}
                >
                  <Tooltip
                    content={item.label}
                    side="right"
                    disableHoverableContent
                  >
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
                  </Tooltip>
                </div>
              );
            })}
          </div>
        )}
      </SortableList>

      <div
        data-rail-footer={layout}
        className="mt-auto flex w-full flex-col items-center gap-1 pt-2"
      >
        {footerItems.map((item) =>
          item.id === 'action:layout-switch' ? (
            <Tooltip
              key={item.id}
              content={item.label}
              side="right"
              disableHoverableContent
            >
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
            <Tooltip
              key={item.id}
              content={item.label}
              side="right"
              disableHoverableContent
            >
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
