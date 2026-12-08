/** Executes sandboxed host actions after validating the plugin's own UI. */
import { toast } from 'sonner';

import { useUiStore, type LayoutMode } from '@/lib/store/uiStore';
import { pluginHasPermission } from '@/lib/plugins/registry';
import type { PluginRecord } from '@/lib/plugins/types';
import { notifyPluginUi, pluginUiState } from './registry';

const LAYOUTS: LayoutMode[] = ['chat', 'code', 'agent'];

function openHostPage(page: string): void {
  const ui = useUiStore.getState();
  if (page === 'library' || page === 'plugins' || page === 'skills') {
    ui.setActiveView(page);
    return;
  }
  if (page === 'team' || page === 'routines' || page === 'stats') {
    ui.setAgentView(page);
    return;
  }
  if (page === 'session') {
    ui.setCodeView('session');
  }
}

export function runPluginHostAction(
  plugin: PluginRecord,
  action: string,
  params: Record<string, unknown>,
): unknown {
  const ui = useUiStore.getState();
  // Sandboxed frames reach this bridge. Each action maps to the permission that
  // owns the surface, so a plugin cannot drive the app beyond what it declared.
  const require = (permission: string) => {
    if (!pluginHasPermission(plugin, permission)) {
      throw new Error(`PLUGIN_PERMISSION_DENIED: ${permission}`);
    }
  };
  switch (action) {
    case 'openPage': {
      require('ui.view');
      const pageId = String(params.page ?? '');
      const layoutParam = params.layout as LayoutMode | null;
      const layout = layoutParam && LAYOUTS.includes(layoutParam) ? layoutParam : ui.layoutMode;
      const page = pluginUiState().pages.find(
        (entry) => entry.pluginId === plugin.id && entry.pageId === pageId,
      );
      if (page) {
        ui.openPluginPage({ pluginId: plugin.id, pageId }, layout);
        return { ok: true };
      }
      if (['library', 'plugins', 'skills', 'team', 'routines', 'stats', 'session'].includes(pageId)) {
        openHostPage(pageId);
        return { ok: true };
      }
      throw new Error(`PLUGIN_PAGE_MISSING: ${pageId}`);
    }
    case 'openPanelTab': {
      require('ui.panel');
      const tabId = String(params.tab ?? '');
      const layoutParam = params.layout as LayoutMode | null;
      const layout = layoutParam && LAYOUTS.includes(layoutParam) ? layoutParam : ui.layoutMode;
      const tab = pluginUiState().panelTabs.find(
        (entry) => entry.pluginId === plugin.id && entry.tabId === tabId,
      );
      if (!tab) throw new Error(`PLUGIN_PANEL_TAB_MISSING: ${tabId}`);
      ui.openPluginDockTab(tab.key, layout);
      return { ok: true };
    }
    case 'closePanelTab':
      require('ui.panel');
      ui.closePluginDockTab();
      return { ok: true };
    case 'setLayout':
      // Layout switching is a host command, not a plugin surface: an iframe
      // must not rearrange the app shell.
      throw new Error('PLUGIN_HOST_ACTION_DENIED: setLayout is not available to plugin frames');
    case 'openSettings':
      throw new Error('PLUGIN_HOST_ACTION_DENIED: openSettings is not available to plugin frames');
    case 'toast': {
      require('notifications');
      const title = String(params.title ?? plugin.name);
      toast.info(title, {
        description: typeof params.body === 'string' && params.body ? params.body : undefined,
      });
      return { ok: true };
    }
    case 'setBadge': {
      require('ui.nav');
      const navId = String(params.id ?? '');
      const nav = pluginUiState().nav.find(
        (entry) => entry.pluginId === plugin.id && entry.id === navId,
      );
      if (!nav) throw new Error(`PLUGIN_NAV_MISSING: ${navId}`);
      nav.badge = typeof params.badge === 'string' ? params.badge : null;
      notifyPluginUi();
      return { ok: true };
    }
    default:
      throw new Error(`PLUGIN_HOST_ACTION_UNKNOWN: ${action}`);
  }
}
