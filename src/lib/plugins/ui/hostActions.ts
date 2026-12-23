/** Executes sandboxed host actions after validating the plugin's own UI. */
import { toast } from 'sonner';

import { useUiStore, type LayoutMode } from '@/lib/store/uiStore';
import { pluginHasPermission, type TrustedRegistration } from '@/lib/plugins/registry';
import { PLUGIN_HOST_PAGES } from '@/lib/plugins/contract';
import type { PluginRecord } from '@/lib/plugins/types';
import { openHostNavTarget } from './nav';
import { resolveDockTabForLayouts } from './dock';
import { usePluginUiPrefs } from './prefs';
import { notifyPluginUi, pluginUiState } from './registry';

const LAYOUTS: LayoutMode[] = ['chat', 'code', 'agent'];

export function coerceHostLayout(value: unknown): LayoutMode | null {
  return typeof value === 'string' && LAYOUTS.includes(value as LayoutMode)
    ? (value as LayoutMode)
    : null;
}

/**
 * Picks a layout supported by a contribution: the requested one when valid,
 * otherwise the active layout when supported, otherwise the first allowed one.
 */
export function pickSupportedLayout(
  supported: readonly LayoutMode[] | undefined,
  preferred: LayoutMode | null | undefined,
  current: LayoutMode,
): LayoutMode | null {
  const allowed =
    supported && supported.length > 0
      ? supported.filter((layout) => LAYOUTS.includes(layout))
      : LAYOUTS;
  if (allowed.length === 0) return null;
  if (preferred && allowed.includes(preferred)) return preferred;
  if (allowed.includes(current)) return current;
  return allowed[0] ?? null;
}

export function runPluginHostAction(
  plugin: PluginRecord,
  action: string,
  params: Record<string, unknown>,
  pendingRegistration?: Pick<TrustedRegistration, 'uiPages' | 'uiPanelTabs'>,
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
      const preferred = coerceHostLayout(params.layout);
      const page =
        pluginUiState().pages.find(
          (entry) => entry.pluginId === plugin.id && entry.pageId === pageId,
        ) ??
        pendingRegistration?.uiPages.find(
          (entry) => entry.pluginId === plugin.id && entry.pageId === pageId,
        );
      if (page) {
        const layout = pickSupportedLayout(page.layouts, preferred, ui.layoutMode);
        if (!layout) throw new Error(`PLUGIN_PAGE_NO_LAYOUT: ${pageId}`);
        if (layout !== ui.layoutMode) ui.setLayoutMode(layout);
        ui.openPluginPage({ pluginId: plugin.id, pageId }, layout);
        return { ok: true, layout };
      }
      if (PLUGIN_HOST_PAGES.includes(pageId)) {
        const layout = preferred ?? ui.layoutMode;
        openHostNavTarget(pageId, layout);
        return { ok: true, layout };
      }
      throw new Error(`PLUGIN_PAGE_MISSING: ${pageId}`);
    }
    case 'openPanelTab': {
      require('ui.panel');
      const tabId = String(params.tab ?? '');
      const preferred = coerceHostLayout(params.layout);
      const panelTabs = pendingRegistration
        ? [...pluginUiState().panelTabs, ...pendingRegistration.uiPanelTabs]
        : pluginUiState().panelTabs;
      const resolved = resolveDockTabForLayouts(
        panelTabs,
        plugin.id,
        tabId,
        {
          preferred,
          current: ui.layoutMode,
          disabled: usePluginUiPrefs.getState().disabled,
        },
      );
      if (!resolved) {
        const declared = panelTabs.find(
          (entry) =>
            entry.pluginId === plugin.id && (entry.tabId === tabId || entry.key === tabId),
        );
        if (!declared) throw new Error(`PLUGIN_PANEL_TAB_MISSING: ${tabId}`);
        if (declared.takeover) {
          throw new Error(
            `PLUGIN_PANEL_TAB_TAKEOVER: ${tabId} is a takeover panel, not a dock tab`,
          );
        }
        if (usePluginUiPrefs.getState().disabled.includes(declared.key)) {
          throw new Error(`PLUGIN_PANEL_TAB_DISABLED: ${tabId}`);
        }
        throw new Error(
          `PLUGIN_PANEL_TAB_LAYOUT: ${tabId} is not available in the ${ui.layoutMode} layout`,
        );
      }
      if (resolved.layout !== ui.layoutMode) ui.setLayoutMode(resolved.layout);
      ui.openPluginDockTab(resolved.tab.key, resolved.layout);
      return { ok: true, layout: resolved.layout, key: resolved.tab.key };
    }
    case 'closePanelTab':
      require('ui.panel');
      ui.closePluginDockTab();
      return { ok: true };
    case 'closeOverlays':
      // Closing the overlays a plugin opened is always allowed: it only returns
      // the host to its resting surface and never requires `ui.panel`.
      ui.closePluginPage();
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
