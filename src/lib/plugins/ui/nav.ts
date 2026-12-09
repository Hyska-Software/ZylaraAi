/** Sidebar navigation registry for the three layouts. */
import { useAppStore } from '@/lib/store/appStore';
import { useUiStore, type LayoutMode, type PluginPageTarget } from '@/lib/store/uiStore';
import { t } from '@/lib/i18n';
import { PLUGIN_HOST_PAGES } from '../contract';
import { usePluginUiPrefs } from './prefs';
import { pluginUiState } from './registry';

import type { NavEntry } from './types';

export interface HostNavEntry {
  key: string;
  layouts: LayoutMode[];
  order: number;
  page: string;
  icon: string;
  titleKey: string;
  ariaLabelKey?: string;
  visible?: () => boolean;
}

const skillsVisible = () => useAppStore.getState().settings.skillsPanelEnabled;

export const HOST_NAV: HostNavEntry[] = [
  {
    key: 'host:overview-agent',
    layouts: ['agent'],
    order: 10,
    page: 'overview',
    icon: 'LayoutGrid',
    titleKey: 'agents:overview.title',
  },
  {
    key: 'host:library',
    layouts: ['chat'],
    order: 20,
    page: 'library',
    icon: 'Library',
    titleKey: 'shell.sidebar.library',
    ariaLabelKey: 'shell.sidebar.openLibrary',
  },
  {
    key: 'host:apps-chat',
    layouts: ['chat'],
    order: 25,
    page: 'apps',
    icon: 'Zap',
    titleKey: 'shell.sidebar.apps',
    ariaLabelKey: 'shell.sidebar.openApps',
  },
  {
    key: 'host:plugins-chat',
    layouts: ['chat'],
    order: 30,
    page: 'plugins',
    icon: 'Plug',
    titleKey: 'shell.sidebar.plugins',
    ariaLabelKey: 'shell.sidebar.openPlugins',
  },
  {
    key: 'host:skills-chat',
    layouts: ['chat'],
    order: 40,
    page: 'skills',
    icon: 'Sparkles',
    titleKey: 'shell.sidebar.skills',
    ariaLabelKey: 'shell.sidebar.manageSkills',
    visible: skillsVisible,
  },
  {
    key: 'host:plugins-code',
    layouts: ['code'],
    order: 30,
    page: 'plugins',
    icon: 'Plug',
    titleKey: 'shell.sidebar.plugins',
    ariaLabelKey: 'code:sidebar.plugins',
  },
  {
    key: 'host:apps-code',
    layouts: ['code'],
    order: 35,
    page: 'apps',
    icon: 'Zap',
    titleKey: 'shell.sidebar.apps',
    ariaLabelKey: 'code:sidebar.apps',
  },
  {
    key: 'host:skills-code',
    layouts: ['code'],
    order: 40,
    page: 'skills',
    icon: 'Sparkles',
    titleKey: 'shell.sidebar.skills',
    ariaLabelKey: 'code:sidebar.skills',
    visible: skillsVisible,
  },
  {
    key: 'host:plugins-agent',
    layouts: ['agent'],
    order: 30,
    page: 'plugins',
    icon: 'Plug',
    titleKey: 'agents:sidebar.plugins',
  },
  {
    key: 'host:apps-agent',
    layouts: ['agent'],
    order: 45,
    page: 'apps',
    icon: 'Zap',
    titleKey: 'agents:sidebar.apps',
    ariaLabelKey: 'agents:sidebar.openApps',
  },
  {
    key: 'host:team-agent',
    layouts: ['agent'],
    order: 60,
    page: 'team',
    icon: 'Bot',
    titleKey: 'agents:sidebar.team',
  },
  {
    key: 'host:work-agent',
    layouts: ['agent'],
    order: 65,
    page: 'work',
    // Overview owns the dashboard grid glyph; Work is the live activity feed.
    icon: 'Activity',
    titleKey: 'agents:workView.title',
  },
  {
    key: 'host:routines-agent',
    layouts: ['agent'],
    order: 70,
    page: 'routines',
    icon: 'ListChecks',
    titleKey: 'agents:panel.tabs.routines',
  },
];

export interface NavLists {
  hidden?: Record<LayoutMode, string[]>;
  order?: Record<LayoutMode, string[]>;
}

export function navEntries(
  layout: LayoutMode,
  pluginEntries: readonly NavEntry[],
  lists: NavLists = {},
): NavEntry[] {
  const hidden = new Set(lists.hidden?.[layout] ?? []);
  const host: NavEntry[] = HOST_NAV.filter(
    (entry) => entry.layouts.includes(layout) && (entry.visible?.() ?? true),
  ).map((entry) => ({
    key: entry.key,
    source: 'host',
    pluginId: null,
    plugin: null,
    id: entry.key,
    title: t(entry.titleKey),
    titleKey: entry.titleKey,
    ariaLabel: entry.ariaLabelKey ? t(entry.ariaLabelKey) : null,
    icon: entry.icon,
    page: entry.page,
    layouts: entry.layouts,
    order: entry.order,
    badge: null,
  }));
  const merged = [
    ...host,
    ...(usePluginUiPrefs.getState().enabled ? pluginEntries : []).filter(
      (entry) =>
        entry.source === 'plugin' &&
        entry.layouts.includes(layout) &&
        !hidden.has(entry.key),
    ),
  ].filter((entry) => !hidden.has(entry.key));
  const order = lists.order?.[layout] ?? [];
  const rank = new Map(order.map((key, index) => [key, index]));
  return merged.sort((left, right) => {
    const leftRank = rank.get(left.key);
    const rightRank = rank.get(right.key);
    if (leftRank !== undefined || rightRank !== undefined) {
      return (leftRank ?? Number.MAX_SAFE_INTEGER) - (rightRank ?? Number.MAX_SAFE_INTEGER);
    }
    return left.order - right.order || left.key.localeCompare(right.key);
  });
}

export function openNavTarget(entry: NavEntry): void {
  const ui = useUiStore.getState();
  const layout = entry.layouts.includes(ui.layoutMode)
    ? ui.layoutMode
    : (entry.layouts[0] ?? ui.layoutMode);
  if (entry.source === 'plugin' && entry.pluginId) {
    const isPluginPage = pluginUiState().pages.some(
      (page) => page.pluginId === entry.pluginId && page.pageId === entry.page,
    );
    if (!isPluginPage && PLUGIN_HOST_PAGES.includes(entry.page)) {
      openHostNavTarget(entry.page, layout);
      return;
    }
    const target: PluginPageTarget = { pluginId: entry.pluginId, pageId: entry.page };
    ui.openPluginPage(target, layout);
    if (layout !== ui.layoutMode) ui.setLayoutMode(layout);
    return;
  }
  openHostNavTarget(entry.page, layout);
}

export function openHostNavTarget(page: string, layout: LayoutMode): void {
  const ui = useUiStore.getState();
  ui.setLayoutMode(layout);
  if (layout === 'code') {
    if (page === 'plugins') ui.setCodeView('plugins');
    else if (page === 'skills') ui.setCodeView('skills');
    else if (page === 'apps') ui.setCodeView('apps');
    else ui.setCodeView('session');
    return;
  }
  if (layout === 'agent') {
    if (page === 'overview') ui.setAgentView('overview');
    else if (page === 'apps') ui.setAgentView('apps');
    else if (page === 'plugins') ui.setAgentView('plugins');
    else if (page === 'work') ui.setAgentView('work');
    else if (page === 'routines') ui.setAgentView('routines');
    else if (page === 'stats') ui.setAgentView('stats');
    else ui.setAgentView('team');
    return;
  }
  if (page === 'library' || page === 'skills' || page === 'plugins' || page === 'apps') {
    ui.setActiveView(page);
  } else {
    ui.setActiveView('chat');
  }
}
