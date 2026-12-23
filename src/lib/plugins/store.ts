/**
 * Installed plugin state. The Rust manager is the source of truth for
 * activation/permissions; this store mirrors snapshots and coordinates UI
 * state (locales, open pages and dock tabs).
 */
import { create } from 'zustand';

import { i18n } from '@/lib/i18n';
import { api } from '@/lib/api';
import { useAppStore } from '@/lib/store/appStore';
import { useUiStore } from '@/lib/store/uiStore';
import { BUILTIN_THEME_ID, useThemeStore } from '@/lib/store/themeStore';
import { pluginThemeId, pluginThemeInfos } from './themes';
import { pluginI18nKey } from './i18n';
import { setPluginSnapshot, usePluginRegistry } from './registry';
import { pluginUiState } from './ui/registry';
import type {
  PluginLogRow,
  PluginAuditRow,
  PluginLocaleBundle,
  PluginPackageInspection,
  PluginRecord,
  PluginSnapshot,
  PluginStoreView,
  PluginUpdateInfo,
} from './types';

const EMPTY_SNAPSHOT: PluginSnapshot = {
  plugins: [],
  safeMode: false,
  pluginsEnabled: true,
  allowTrusted: false,
  devMode: false,
  configFingerprint: '',
};

const LEGACY_THEME_STORAGE_KEY = 'zylara.plugin.theme';

interface PluginState {
  snapshot: PluginSnapshot;
  loading: boolean;
  initialized: boolean;
  error: string | null;
  store: PluginStoreView | null;
  storeLoading: boolean;
  storeError: string | null;
  updates: PluginUpdateInfo[];
  updatesLoading: boolean;
  busyPluginId: string | null;
  localeBundle: PluginLocaleBundle;
  lastInspection: PluginPackageInspection | null;
  init: () => Promise<void>;
  reload: () => Promise<void>;
  refreshStore: (force?: boolean) => Promise<void>;
  rotateRegistryKey: (url: string, confirmation: string) => Promise<PluginStoreView>;
  checkUpdates: (force?: boolean) => Promise<void>;
  inspectPackage: (path: string) => Promise<PluginPackageInspection>;
  installPackage: (
    path: string,
    grantedPermissions?: string[] | null,
    allowUnsigned?: boolean,
    allowKeyRotation?: boolean,
  ) => Promise<PluginRecord>;
  installFolder: (path: string, grantedPermissions?: string[] | null) => Promise<PluginRecord>;
  installUrl: (
    url: string,
    grantedPermissions?: string[] | null,
    allowUnsigned?: boolean,
    allowKeyRotation?: boolean,
  ) => Promise<PluginRecord>;
  installFromStore: (
    pluginId: string,
    grantedPermissions?: string[] | null,
    allowKeyRotation?: boolean,
  ) => Promise<PluginRecord>;
  updatePlugin: (
    pluginId: string,
    grantedPermissions?: string[] | null,
    allowKeyRotation?: boolean,
  ) => Promise<PluginRecord>;
  rollback: (pluginId: string) => Promise<PluginRecord>;
  uninstall: (pluginId: string, keepData: boolean) => Promise<void>;
  setEnabled: (pluginId: string, enabled: boolean) => Promise<PluginRecord>;
  setPermissions: (pluginId: string, permissions: string[]) => Promise<PluginRecord>;
  setAutoUpdate: (pluginId: string, enabled: boolean) => Promise<void>;
  devReload: (pluginId?: string | null) => Promise<void>;
  openDir: (pluginId: string) => Promise<void>;
  logs: (pluginId: string, limit?: number) => Promise<PluginLogRow[]>;
  audit: (pluginId: string, limit?: number) => Promise<PluginAuditRow[]>;
  closeOverlays: () => void;
  leaveSafeMode: () => Promise<void>;
  saveSecret: (pluginId: string, key: string, value: string | null) => Promise<void>;
  listSecrets: (pluginId: string) => Promise<string[]>;
}

let initialized: Promise<void> | null = null;

interface LegacyThemeSelection {
  pluginId: string;
  themeId: string;
}

function readLegacyTheme(): LegacyThemeSelection | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(LEGACY_THEME_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<LegacyThemeSelection>;
    return typeof parsed.pluginId === 'string' && typeof parsed.themeId === 'string'
      ? { pluginId: parsed.pluginId, themeId: parsed.themeId }
      : null;
  } catch {
    return null;
  }
}

function clearLegacyTheme(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(LEGACY_THEME_STORAGE_KEY);
  } catch {
    // Persisting the visual preference is best-effort.
  }
}

function syncPluginThemes(snapshot: PluginSnapshot): void {
  useThemeStore
    .getState()
    .setPluginThemes(
      pluginThemeInfos(snapshot.plugins, {
        safeMode: snapshot.safeMode,
        pluginsEnabled: snapshot.pluginsEnabled,
      }),
    );
}

/** Drops center pages and dock tabs whose contribution no longer exists. */
function syncPluginTargets(): void {
  const ui = useUiStore.getState();
  const pages = pluginUiState().pages;
  const tabs = pluginUiState().panelTabs;
  for (const layout of ['chat', 'code', 'agent'] as const) {
    const page = ui.pluginPages[layout];
    if (
      page &&
      !pages.some(
        (entry) =>
          entry.pluginId === page.pluginId &&
          entry.pageId === page.pageId &&
          entry.layouts.includes(layout),
      )
    ) {
      ui.closePluginPage(layout);
    }
    const key = ui.pluginDockTab[layout];
    if (key && !tabs.some((entry) => entry.key === key)) {
      ui.closePluginDockTab(layout);
    }
  }
}

/** Keys a plugin locale file may never inject into the host i18n tree. */
const FORBIDDEN_LOCALE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function mergeLocaleFallback(
  base: Record<string, unknown>,
  override: Record<string, unknown>,
): Record<string, unknown> {
  const merged: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(override)) {
    if (FORBIDDEN_LOCALE_KEYS.has(key)) continue;
    const current = merged[key];
    merged[key] =
      value &&
      current &&
      typeof value === 'object' &&
      typeof current === 'object' &&
      !Array.isArray(value) &&
      !Array.isArray(current)
        ? mergeLocaleFallback(
            current as Record<string, unknown>,
            value as Record<string, unknown>,
          )
        : value;
  }
  return merged;
}

/** Deep-copies a locale tree, dropping keys that could pollute prototypes. */
function sanitizeLocale(value: unknown): unknown {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
  const clean: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (FORBIDDEN_LOCALE_KEYS.has(key)) continue;
    clean[key] = sanitizeLocale(entry);
  }
  return clean;
}

function flattenedPluginLocales(bundle: PluginLocaleBundle): void {
  // Plugin bundles live under `plugins:<hash>` inside the shared `plugins`
  // namespace. i18next only removes a whole namespace, and that namespace also
  // holds the host's own strings, so a disabled plugin keeps its (unused) hash
  // subtree instead of risking the host catalog. The hash makes the leftover
  // keys unreachable for other plugins.
  for (const [pluginId, locales] of Object.entries(bundle.entries ?? {})) {
    const english = (
      locales.en && typeof locales.en === 'object' && !Array.isArray(locales.en)
        ? sanitizeLocale(locales.en)
        : {}
    ) as Record<string, unknown>;
    for (const [locale, value] of Object.entries(locales)) {
      if (!value || typeof value !== 'object' || Array.isArray(value)) continue;
      // Every locale is untrusted input: sanitize both sides before merging so
      // `__proto__`/`constructor` keys never reach i18next.
      const merged =
        locale === 'en'
          ? english
          : mergeLocaleFallback(english, sanitizeLocale(value) as Record<string, unknown>);
      i18n.addResourceBundle(
        locale,
        'plugins',
        { [pluginI18nKey(pluginId)]: merged },
        true,
        true,
      );
    }
  }
}

function applyLegacyThemeSelection(): void {
  const legacy = readLegacyTheme();
  if (!legacy) return;
  clearLegacyTheme();
  const settings = useAppStore.getState().settings;
  if (settings.themeId && settings.themeId !== BUILTIN_THEME_ID) return;
  const id = pluginThemeId(legacy.pluginId, legacy.themeId);
  if (!useThemeStore.getState().themes.some((theme) => theme.id === id)) return;
  void useThemeStore.getState().setActive(id);
}

async function runAutoUpdate(): Promise<void> {
  try {
    const updates = await api.checkPluginUpdates(null, false);
    const installed = usePluginStore.getState().snapshot.plugins;
    const eligible = updates.filter((update) => {
      const plugin = installed.find((candidate) => candidate.id === update.pluginId);
      return Boolean(plugin?.autoUpdate) && update.newPermissions.length === 0;
    });
    if (eligible.length === 0) return;
    for (const update of eligible) {
      const plugin = installed.find((candidate) => candidate.id === update.pluginId);
      const granted =
        plugin?.permissions
          .filter(
            (permission) => permission.granted && update.permissions.includes(permission.id),
          )
          .map((permission) => permission.id) ?? [];
      try {
        await api.updatePlugin(update.pluginId, null, granted);
      } catch {
        // A failed auto-update keeps the previous version and stays visible in
        // Updates for a manual retry.
      }
    }
    await usePluginStore.getState().reload();
    await usePluginStore.getState().checkUpdates();
  } catch {
    // Auto-update is best-effort and never blocks boot.
  }
}

export const usePluginStore = create<PluginState>()((set, get) => ({
  snapshot: EMPTY_SNAPSHOT,
  loading: false,
  initialized: false,
  error: null,
  store: null,
  storeLoading: false,
  storeError: null,
  updates: [],
  updatesLoading: false,
  busyPluginId: null,
  localeBundle: { entries: {} },
  lastInspection: null,

  init: async () => {
    if (initialized) return initialized;
    initialized = (async () => {
      set({ loading: true });
      try {
        const snapshot = await api.listPlugins();
        setPluginSnapshot(snapshot);
        set({ snapshot, loading: false, initialized: true, error: null });
        syncPluginThemes(snapshot);
        syncPluginTargets();
        try {
          const localeBundle = await api.getPluginLocales();
          flattenedPluginLocales(localeBundle);
          set({ localeBundle });
        } catch {
          // Locales are optional; installed contributions still work.
        }
        applyLegacyThemeSelection();
        const appSettings = useAppStore.getState().settings;
        if (
          appSettings.pluginAutoUpdate &&
          appSettings.pluginRegistryUrl &&
          !snapshot.safeMode &&
          snapshot.pluginsEnabled
        ) {
          void runAutoUpdate();
        }
      } catch (error) {
        set({
          loading: false,
          initialized: true,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    })();
    return initialized;
  },

  reload: async () => {
    try {
      const snapshot = await api.listPlugins();
      setPluginSnapshot(snapshot);
      set({ snapshot, error: null });
      syncPluginThemes(snapshot);
      syncPluginTargets();
      const localeBundle = await api
        .getPluginLocales()
        .catch(() => ({ entries: {} }));
      flattenedPluginLocales(localeBundle);
      set({ localeBundle });
      void useAppStore.getState().reloadCatalog();
    } catch (error) {
      set({ error: error instanceof Error ? error.message : String(error) });
    }
  },

  refreshStore: async (force = false) => {
    set({ storeLoading: true, storeError: null });
    try {
      const store = await api.storeRefresh(null, force);
      set({ store, storeLoading: false });
      const updates = await api.checkPluginUpdates(null, false).catch(() => []);
      set({ updates });
    } catch (error) {
      set({
        storeLoading: false,
        storeError: error instanceof Error ? error.message : String(error),
      });
    }
  },

  rotateRegistryKey: async (url, confirmation) => {
    set({ storeLoading: true, storeError: null });
    try {
      const store = await api.rotatePluginRegistryKey(url, confirmation);
      set({ store, storeLoading: false });
      // Rebuild the merged view and updates for configurations with multiple
      // registries; refreshStore owns storeError on that follow-up fetch.
      await get().refreshStore(true);
      return store;
    } catch (error) {
      set({
        storeLoading: false,
        storeError: error instanceof Error ? error.message : String(error),
      });
      throw error;
    }
  },

  checkUpdates: async (force = false) => {
    set({ updatesLoading: true });
    try {
      const updates = await api.checkPluginUpdates(null, force);
      set({ updates, updatesLoading: false });
    } catch (error) {
      set({
        updatesLoading: false,
        storeError: error instanceof Error ? error.message : String(error),
      });
    }
  },

  inspectPackage: async (path) => {
    const inspection = await api.inspectPluginPackage(path);
    set({ lastInspection: inspection });
    return inspection;
  },

  installPackage: async (
    path,
    grantedPermissions,
    allowUnsigned = false,
    allowKeyRotation = false,
  ) => {
    set({ busyPluginId: 'install' });
    try {
      const plugin = await api.installPlugin(
        path,
        grantedPermissions,
        allowUnsigned,
        allowKeyRotation,
      );
      await get().reload();
      return plugin;
    } finally {
      set({ busyPluginId: null });
    }
  },

  installFolder: async (path, grantedPermissions) => {
    set({ busyPluginId: 'install' });
    try {
      const plugin = await api.installPluginFolder(path, grantedPermissions);
      await get().reload();
      return plugin;
    } finally {
      set({ busyPluginId: null });
    }
  },

  installUrl: async (
    url,
    grantedPermissions,
    allowUnsigned = false,
    allowKeyRotation = false,
  ) => {
    set({ busyPluginId: 'install' });
    try {
      const plugin = await api.installPluginUrl(
        url,
        grantedPermissions,
        allowUnsigned,
        allowKeyRotation,
      );
      await get().reload();
      return plugin;
    } finally {
      set({ busyPluginId: null });
    }
  },

  installFromStore: async (pluginId, grantedPermissions, allowKeyRotation = false) => {
    set({ busyPluginId: pluginId });
    try {
      const plugin = await api.installPluginStore(
        pluginId,
        null,
        grantedPermissions ?? null,
        allowKeyRotation,
      );
      await get().reload();
      return plugin;
    } finally {
      set({ busyPluginId: null });
    }
  },

  updatePlugin: async (pluginId, grantedPermissions, allowKeyRotation = false) => {
    set({ busyPluginId: pluginId });
    try {
      const plugin = await api.updatePlugin(
        pluginId,
        null,
        grantedPermissions ?? null,
        allowKeyRotation,
      );
      await get().reload();
      return plugin;
    } finally {
      set({ busyPluginId: null });
    }
  },

  rollback: async (pluginId) => {
    set({ busyPluginId: pluginId });
    try {
      const plugin = await api.rollbackPlugin(pluginId);
      await get().reload();
      return plugin;
    } finally {
      set({ busyPluginId: null });
    }
  },

  uninstall: async (pluginId, keepData) => {
    set({ busyPluginId: pluginId });
    try {
      await api.uninstallPlugin(pluginId, keepData);
      await get().reload();
    } finally {
      set({ busyPluginId: null });
    }
  },

  setEnabled: async (pluginId, enabled) => {
    if (enabled) {
      const plugin = get().snapshot.plugins.find((candidate) => candidate.id === pluginId);
      if (plugin?.permissions.some((permission) => !permission.granted)) {
        throw new Error(
          `PLUGIN_PERMISSIONS_REQUIRED: grant the declared permissions before enabling ${pluginId}`,
        );
      }
    }
    set({ busyPluginId: pluginId });
    try {
      const plugin = await api.setPluginEnabled(pluginId, enabled);
      await get().reload();
      return plugin;
    } finally {
      set({ busyPluginId: null });
    }
  },

  setPermissions: async (pluginId, permissions) => {
    set({ busyPluginId: pluginId });
    try {
      const plugin = await api.setPluginPermissions(pluginId, permissions);
      await get().reload();
      return plugin;
    } finally {
      set({ busyPluginId: null });
    }
  },

  setAutoUpdate: async (pluginId, enabled) => {
    await api.setPluginAutoUpdate(pluginId, enabled);
    await get().reload();
  },

  devReload: async (pluginId) => {
    await api.pluginDevReload(pluginId ?? null);
    await get().reload();
  },

  openDir: async (pluginId) => {
    await api.openPluginDir(pluginId);
  },

  logs: (pluginId, limit = 100) => api.listPluginLogs(pluginId, limit),
  audit: (pluginId, limit = 100) => api.listPluginAudit(pluginId, limit),

  closeOverlays: () => {
    const ui = useUiStore.getState();
    for (const layout of ['chat', 'code', 'agent'] as const) {
      ui.closePluginPage(layout);
      ui.closePluginDockTab(layout);
    }
  },

  leaveSafeMode: async () => {
    await useAppStore.getState().saveSettings({
      pluginSafeMode: false,
      pluginsEnabled: true,
    });
    await api.pluginLeaveSafeMode();
    await get().reload();
  },

  saveSecret: (pluginId, key, value) => api.setPluginSecret(pluginId, key, value),
  listSecrets: (pluginId) => api.listPluginSecrets(pluginId),
}));

export function activePlugin(pluginId: string): PluginRecord | undefined {
  return usePluginStore
    .getState()
    .snapshot.plugins.find((plugin) => plugin.id === pluginId);
}

export { usePluginRegistry };
