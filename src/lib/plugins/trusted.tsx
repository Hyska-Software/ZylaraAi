/**
 * Trusted plugin loader (main webview).
 *
 * Trusted plugins are explicitly opt-in (`pluginAllowTrusted`), signed/known to
 * the user, and run with the same privileges as the app. They are evaluated
 * with a narrow host object that shares the host React instance; they never
 * receive Tauri internals or provider credentials.
 */
import React from 'react';
import * as ReactDOM from 'react-dom';
import * as jsxRuntime from 'react/jsx-runtime';
import { toast } from 'sonner';

import { api } from '@/lib/api';
import { i18n } from '@/lib/i18n';
import { pluginI18nKey } from './i18n';
import { useAppStore, useChatStore } from '@/lib/store';
import { useUiStore } from '@/lib/store/uiStore';
import type { SettingsTabId } from '@/lib/settingsTabs';
import {
  PLUGIN_UI_LIMITS,
  pluginComponentExists,
  pluginComponentReserved,
  pluginComponentSpec,
  pluginSlotReserved,
  pluginSlotSpec,
} from './contract';
import type {
  CssEntry,
  GenuiComponentSpec,
  LayoutId,
  NavEntry,
  PageSpec,
  PanelTabSpec,
  PresetSpec,
  SettingsTabSpec,
  SlotContribution,
  StyleRecipe,
  VariantSpec,
} from './ui/types';
import {
  pluginComponentPermission,
  pluginHasPermission,
  refreshTrustedPlugin,
  registerTrustedPlugin,
  unregisterTrustedPlugin,
  type PluginComponent,
  type TrustedRegistration,
} from './registry';
import { usePluginStore } from './store';
import { runPluginHostAction } from './ui/hostActions';
import { pluginUiState } from './ui/registry';
import type { PluginRecord } from './types';

const loaded = new Map<
  string,
  {
    registration: TrustedRegistration;
    deactivate?: () => void;
    activateCleanup?: () => void;
    version: string;
    updatedAt: number;
  }
>();
const loading = new Map<string, Promise<void>>();
/** Target identity (`signature|version|updatedAt`) of each in-flight load. */
const loadingTargets = new Map<string, string>();
const loadTargets = new Map<string, string>();
const failures = new Map<string, number>();
/** Granted-permission signature per loaded plugin (see `loadTrustedPlugin`). */
const signatures = new Map<string, string>();
const eventHandlers = new Map<string, Map<string, Set<(detail: unknown) => void>>>();

function loadTargetKey(plugin: PluginRecord): string {
  return `${grantedSignature(plugin)}|${plugin.version}|${plugin.updatedAt}`;
}

function trustedPluginEligible(plugin: PluginRecord): boolean {
  const snapshot = usePluginStore.getState().snapshot;
  return Boolean(
    plugin.trusted &&
      plugin.active &&
      plugin.enabled &&
      snapshot.allowTrusted &&
      snapshot.pluginsEnabled &&
      !snapshot.safeMode,
  );
}

/**
 * Revalidates an in-flight trusted load against the live store snapshot. A
 * snapshot can change while `pluginAssetText()` or `activate()` is awaiting;
 * registering stale code would keep revoked permissions or a disabled plugin
 * alive until the next snapshot.
 */
function currentTrustedPlugin(plugin: PluginRecord, token: number): PluginRecord | null {
  if (loadTokens.get(plugin.id) !== token) return null;
  const snapshot = usePluginStore.getState().snapshot;
  if (!snapshot.allowTrusted || !snapshot.pluginsEnabled || snapshot.safeMode) return null;
  const current = snapshot.plugins.find((candidate) => candidate.id === plugin.id);
  if (!current || !current.trusted || !current.active || !current.enabled) return null;
  if (current.version !== plugin.version || current.updatedAt !== plugin.updatedAt) return null;
  if (grantedSignature(current) !== grantedSignature(plugin)) return null;
  if (!pluginHasPermission(current, 'unsafe.renderer')) return null;
  return current;
}

function requirePermission(plugin: PluginRecord, permission: string): boolean {
  if (pluginHasPermission(plugin, permission)) return true;
  toast.error(i18n.t('plugins:errors.permissionDenied', { permission }), {
    description: plugin.name,
  });
  return false;
}

function createHost(plugin: PluginRecord, registration: TrustedRegistration) {
  const log = (level: string, message: string) => {
    void api.pluginRpc(plugin.id, 'log', { level, message }).catch(() => {});
  };
  let flushUiChanged = () => {};
  const host = {
    plugin: {
      id: plugin.id,
      name: plugin.name,
      version: plugin.version,
      manifest: plugin.manifest,
      permissions: plugin.permissions,
    },
    react: React,
    reactDom: ReactDOM,
    jsx: jsxRuntime.jsx,
    jsxs: jsxRuntime.jsxs,
    Fragment: jsxRuntime.Fragment,
    ui: (() => {
      const allLayouts: LayoutId[] = ['chat', 'code', 'agent'];
      const ensure = (permission: string) => {
        if (pluginHasPermission(plugin, permission)) return;
        log('warn', `PLUGIN_PERMISSION_DENIED: ${permission}`);
        throw new Error(`PLUGIN_PERMISSION_DENIED: ${permission}`);
      };
      // Deterministic key: user preferences (`disabled`, `winners`), the open
      // dock tab and the sidebar tab persist this string, so it must survive a
      // trusted reload. The previous per-registration counter broke that.
      const keyFor = (kind: string, id: string) => `${plugin.id}:ui:${kind}:${id}`;
      const base = (
        kind: string,
        id: string,
        layouts: LayoutId[] | undefined,
        order = 100,
        priority = 100,
      ) => ({
        key: keyFor(kind, id),
        plugin,
        pluginId: plugin.id,
        source: 'trusted' as const,
        layouts: layouts?.length ? layouts : allLayouts,
        order,
        priority,
      });
      // Registrations happen inside `activate()`; publishing the whole UI
      // projection once per registration made a plugin with 20 surfaces rebuild
      // and republish every list 20 times. One microtask coalesces them.
      let flushScheduled = false;
      const flushChanged = () => {
        if (!flushScheduled) return;
        flushScheduled = false;
        refreshTrustedPlugin(plugin.id);
      };
      flushUiChanged = flushChanged;
      const changed = () => {
        if (flushScheduled) return;
        flushScheduled = true;
        queueMicrotask(() => {
          if (!flushScheduled) return;
          flushScheduled = false;
          refreshTrustedPlugin(plugin.id);
        });
      };
      const dispose = <T extends { key: string }>(list: T[], key: string) => () => {
        const index = list.findIndex((entry) => entry.key === key);
        if (index >= 0) list.splice(index, 1);
        flushChanged();
        refreshTrustedPlugin(plugin.id);
      };
      const push = <T extends { key: string }>(list: T[], entry: T) => {
        const existing = list.findIndex((item) => item.key === entry.key);
        if (existing >= 0) list.splice(existing, 1, entry);
        else list.push(entry);
        changed();
        return dispose(list, entry.key);
      };
      return {
        registerSlot(
          spec: {
            slot: string;
            id: string;
            order?: number;
            priority?: number;
            layouts?: LayoutId[];
            key?: string | null;
            when?: Record<string, string | number | boolean> | null;
            select?: (owner: Record<string, unknown>) => unknown | null;
          },
          component: PluginComponent,
        ) {
          ensure(`ui.slot:${spec.slot}`);
          const slotSpec = pluginSlotSpec(spec.slot);
          if (!slotSpec) throw new Error(`EPLUGIN_UNKNOWN_SLOT: ${spec.slot}`);
          if (pluginSlotReserved(spec.slot)) {
            throw new Error(`PLUGIN_SURFACE_RESERVED: ${spec.slot}`);
          }
          if (registration.uiSlots.length >= PLUGIN_UI_LIMITS.slotEntriesPerPlugin) {
            throw new Error('PLUGIN_LIMIT_REACHED: slots');
          }
          const entry: SlotContribution = {
            ...base('slot', spec.id, spec.layouts, spec.order, spec.priority),
            slot: spec.slot,
            entryId: spec.id,
            kind: slotSpec.kind,
            keyMatch: spec.key ?? null,
            component,
            entry: null,
            action: null,
            title: null,
            titleKey: null,
            icon: null,
            when: spec.when ?? null,
            select: spec.select,
          };
          return push(registration.uiSlots, entry);
        },
        replace(
          spec: { component: string; id?: string; priority?: number; layouts?: LayoutId[] },
          component: PluginComponent,
        ) {
          if (!pluginComponentExists(spec.component)) {
            throw new Error(`unknown component id: ${spec.component}`);
          }
          if (pluginComponentReserved(spec.component)) {
            throw new Error(`PLUGIN_COMPONENT_RESERVED: ${spec.component}`);
          }
          ensure(pluginComponentPermission(spec.component));
          if (registration.uiReplacements.length >= 64) {
            throw new Error('PLUGIN_LIMIT_REACHED: replacements');
          }
          const entry = {
            ...base('replace', spec.id ?? spec.component, spec.layouts, 100, spec.priority),
            component: spec.component,
            entryId: spec.id ?? spec.component,
            componentFn: component,
          };
          return push(registration.uiReplacements, entry);
        },
        wrap(
          spec: {
            component: string;
            id: string;
            order?: number;
            priority?: number;
            layouts?: LayoutId[];
          },
          wrapper: PluginComponent,
        ) {
          if (!pluginComponentExists(spec.component)) {
            throw new Error(`unknown component id: ${spec.component}`);
          }
          if (pluginComponentReserved(spec.component)) {
            throw new Error(`PLUGIN_COMPONENT_RESERVED: ${spec.component}`);
          }
          ensure(`ui.override:${spec.component}`);
          const entry = {
            ...base('wrap', `${spec.component}:${spec.id}`, spec.layouts, spec.order, spec.priority),
            component: spec.component,
            entryId: spec.id,
            wrapper,
          };
          return push(registration.uiWraps, entry);
        },
        registerVariant(spec: {
          component: string;
          id: string;
          title: string;
          layouts?: LayoutId[];
          recipe: StyleRecipe;
        }) {
          ensure('ui.variant');
          const component = pluginComponentSpec(spec.component);
          if (!component || component.variants.length === 0) {
            throw new Error(`PLUGIN_COMPONENT_HAS_NO_VARIANTS: ${spec.component}`);
          }
          const entry: VariantSpec = {
            ...base('variant', `${spec.component}:${spec.id}`, spec.layouts),
            component: spec.component,
            variantId: spec.id,
            title: spec.title,
            recipe: spec.recipe,
          };
          return push(registration.uiVariants, entry);
        },
        registerPreset(spec: {
          id: string;
          title: string;
          layouts?: LayoutId[];
          tokens?: { light?: Record<string, string>; dark?: Record<string, string> };
          density?: 'compact' | 'comfortable' | 'spacious' | null;
          variants?: Record<string, string>;
          css?: string | null;
        }) {
          ensure('ui.preset');
          const entry: PresetSpec = {
            ...base('preset', spec.id, spec.layouts),
            source: 'plugin',
            presetId: spec.id,
            title: spec.title,
            tokens: {
              light: spec.tokens?.light ?? {},
              dark: spec.tokens?.dark ?? {},
            },
            density: spec.density ?? null,
            variants: spec.variants ?? {},
            css: spec.css ?? null,
          };
          return push(registration.uiPresets, entry);
        },
        registerPage(
          spec: {
            id: string;
            title: string;
            titleKey?: string | null;
            icon?: string | null;
            layouts?: LayoutId[];
            order?: number;
          },
          component: PluginComponent,
        ) {
          ensure('ui.view');
          if (registration.uiPages.length >= PLUGIN_UI_LIMITS.pagesPerPlugin) {
            throw new Error('PLUGIN_LIMIT_REACHED: pages');
          }
          const entry: PageSpec = {
            ...base('page', spec.id, spec.layouts, spec.order),
            pageId: spec.id,
            title: spec.title,
            titleKey: spec.titleKey ?? null,
            icon: spec.icon ?? null,
            entry: null,
            component,
          };
          return push(registration.uiPages, entry);
        },
        registerPanelTab(
          spec: {
            id: string;
            title: string;
            titleKey?: string | null;
            icon?: string | null;
            layouts?: LayoutId[];
            order?: number;
          },
          component: PluginComponent,
        ) {
          ensure('ui.panel');
          if (registration.uiPanelTabs.length >= PLUGIN_UI_LIMITS.panelTabsPerPlugin) {
            throw new Error('PLUGIN_LIMIT_REACHED: panel tabs');
          }
          const entry: PanelTabSpec = {
            ...base('panel', spec.id, spec.layouts, spec.order),
            tabId: spec.id,
            title: spec.title,
            titleKey: spec.titleKey ?? null,
            icon: spec.icon ?? null,
            entry: null,
            component,
            takeover: false,
          };
          return push(registration.uiPanelTabs, entry);
        },
        registerSettingsTab(
          spec: {
            id: string;
            title: string;
            titleKey?: string | null;
            icon?: string | null;
            order?: number;
          },
          component: PluginComponent,
        ) {
          ensure('ui.settings');
          const entry: SettingsTabSpec = {
            ...base('settings', spec.id, allLayouts, spec.order),
            tabId: spec.id,
            title: spec.title,
            titleKey: spec.titleKey ?? null,
            icon: spec.icon ?? null,
            entry: null,
            component,
          };
          return push(registration.uiSettingsTabs, entry);
        },
        registerNav(spec: {
          id: string;
          title: string;
          titleKey?: string | null;
          icon: string;
          page: string;
          layouts?: LayoutId[];
          order?: number;
          badge?: string | null;
        }) {
          ensure('ui.nav');
          if (registration.uiNav.length >= PLUGIN_UI_LIMITS.navEntriesPerPlugin) {
            throw new Error('PLUGIN_LIMIT_REACHED: nav');
          }
          const entry: NavEntry = {
            key: keyFor('nav', spec.id),
            source: 'plugin',
            pluginId: plugin.id,
            plugin,
            id: spec.id,
            title: spec.title,
            titleKey: spec.titleKey ?? null,
            icon: spec.icon,
            page: spec.page,
            layouts: spec.layouts?.length ? spec.layouts : allLayouts,
            order: spec.order ?? 200,
            badge: spec.badge ?? null,
          };
          return push(registration.uiNav, entry);
        },
        registerGenuiComponent(
          spec: {
            id: string;
            title: string;
            summary: string;
            props: Record<string, Record<string, unknown>>;
          },
          component: PluginComponent,
        ) {
          ensure('ui.genui');
          if (registration.uiGenui.length >= PLUGIN_UI_LIMITS.genuiComponentsPerPlugin) {
            throw new Error('PLUGIN_LIMIT_REACHED: genui');
          }
          const entry: GenuiComponentSpec = {
            key: keyFor('genui', spec.id),
            pluginId: plugin.id,
            plugin,
            type: `plugin:${plugin.id}:${spec.id}`,
            id: spec.id,
            title: spec.title,
            summary: spec.summary,
            props: spec.props,
            render: { kind: 'trusted', component: spec.id },
            component,
          };
          return push(registration.uiGenui, entry);
        },
        addCss(css: string, opts?: { layouts?: LayoutId[]; id?: string }) {
          ensure('ui.css.global');
          // Deterministic fallback id: CSS entries are keyed by it, so a reload
          // must map to the same key (`--id` still lets a plugin override it).
          const id = opts?.id ?? 'global';
          const entry: CssEntry = {
            key: keyFor('css', id),
            pluginId: plugin.id,
            plugin,
            id,
            file: null,
            css,
            layouts: opts?.layouts?.length ? opts.layouts : allLayouts,
            order: 100,
          };
          return push(registration.uiCss, entry);
        },
        openPage(pageId: string, opts?: { layout?: LayoutId }) {
          flushChanged();
          runPluginHostAction(
            plugin,
            'openPage',
            {
              page: pageId,
              layout: opts?.layout ?? null,
            },
            registration,
          );
        },
        openPanelTab(tabId: string, opts?: { layout?: LayoutId }) {
          flushChanged();
          runPluginHostAction(
            plugin,
            'openPanelTab',
            {
              tab: tabId,
              layout: opts?.layout ?? null,
            },
            registration,
          );
        },
        closePanelTab() {
          flushChanged();
          runPluginHostAction(plugin, 'closePanelTab', {}, registration);
        },
        setLayout(layout: LayoutId) {
          useUiStore.getState().setLayoutMode(layout);
        },
        openSettings(tab?: string) {
          useUiStore.getState().openSettings(tab as SettingsTabId | undefined);
        },
        toast(title: string, body = '') {
          toast.info(title, { description: body || undefined });
        },
        inspect() {
          return {
            slots: registration.uiSlots.map((entry) => entry.slot),
            components: registration.uiReplacements.map((entry) => entry.component),
            pages: registration.uiPages.map((entry) => entry.pageId),
            nav: registration.uiNav.map((entry) => entry.id),
          };
        },
      };
    })(),
    commands: {
      register(
        spec: {
          id: string;
          title: string;
          description?: string;
          icon?: string;
          hotkey?: string;
          command?: string;
        },
        handler: (params: unknown) => unknown,
      ) {
        if (!pluginHasPermission(plugin, 'ui.command')) {
          log('warn', 'PLUGIN_PERMISSION_DENIED: ui.command');
          throw new Error('PLUGIN_PERMISSION_DENIED: ui.command');
        }
        const command = {
          id: spec.id,
          title: spec.title,
          description: spec.description,
          icon: spec.icon,
          hotkey: spec.hotkey,
          command: spec.command,
          action: { kind: 'execute' as const, method: spec.id },
        };
        registration.uiCommands.push(command);
        registration.commands.set(spec.id, handler);
        refreshTrustedPlugin(plugin.id);
        return () => {
          const index = registration.uiCommands.findIndex((entry) => entry.id === spec.id);
          if (index >= 0) registration.uiCommands.splice(index, 1);
          registration.commands.delete(spec.id);
          refreshTrustedPlugin(plugin.id);
        };
      },
    },
    chat: {
      conversationId() {
        return useChatStore.getState().activeId;
      },
      messages() {
        if (!pluginHasPermission(plugin, 'chat.read')) {
          throw new Error('PLUGIN_PERMISSION_DENIED: chat.read');
        }
        const id = useChatStore.getState().activeId;
        return id ? useChatStore.getState().messagesByConversation[id] ?? [] : [];
      },
      insertDraft(text: string, mode: 'append' | 'replace' = 'append') {
        if (!pluginHasPermission(plugin, 'chat.write')) {
          throw new Error('PLUGIN_PERMISSION_DENIED: chat.write');
        }
        window.dispatchEvent(
          new CustomEvent('zylara:insert-draft', {
            detail: { text, mode },
          }),
        );
      },
    },
    registerComponent(id: string, component: PluginComponent) {
      registration.components.set(id, component);
      refreshTrustedPlugin(plugin.id);
    },
    registerView(id: string, component: PluginComponent) {
      if (!requirePermission(plugin, 'ui.view')) return;
      if (!plugin.manifest.contributes.ui.views.some((view) => view.id === id)) {
        throw new Error(`PLUGIN_VIEW_UNKNOWN: ${id}`);
      }
      registration.views.set(id, component);
      refreshTrustedPlugin(plugin.id);
    },
    registerPanel(id: string, component: PluginComponent) {
      if (!requirePermission(plugin, 'ui.panel')) return;
      if (!plugin.manifest.contributes.ui.panels.some((panel) => panel.id === id)) {
        throw new Error(`PLUGIN_PANEL_UNKNOWN: ${id}`);
      }
      registration.panels.set(id, component);
      refreshTrustedPlugin(plugin.id);
    },
    registerSlot(slotId: string, component: PluginComponent) {
      if (!requirePermission(plugin, `ui.slot:${slotId}`)) return;
      if (!pluginSlotSpec(slotId)) throw new Error(`PLUGIN_SLOT_UNKNOWN: ${slotId}`);
      if (pluginSlotReserved(slotId)) throw new Error(`PLUGIN_SURFACE_RESERVED: ${slotId}`);
      if (
        registration.slots.size + registration.uiSlots.length >=
        PLUGIN_UI_LIMITS.slotEntriesPerPlugin
      ) {
        throw new Error('PLUGIN_LIMIT_REACHED: slots');
      }
      registration.slots.set(slotId, component);
      refreshTrustedPlugin(plugin.id);
    },
    registerSettingsTab(id: string, component: PluginComponent) {
      if (!requirePermission(plugin, 'ui.settings')) return;
      if (!plugin.manifest.contributes.ui.settingsTabs.some((tab) => tab.id === id)) {
        throw new Error(`PLUGIN_SETTINGS_TAB_UNKNOWN: ${id}`);
      }
      registration.settingsTabs.set(id, component);
      refreshTrustedPlugin(plugin.id);
    },
    registerArtifactViewer(id: string, component: PluginComponent) {
      if (!requirePermission(plugin, 'ui.artifact')) return;
      if (!plugin.manifest.contributes.artifactViewers.some((viewer) => viewer.id === id)) {
        throw new Error(`PLUGIN_ARTIFACT_VIEWER_UNKNOWN: ${id}`);
      }
      registration.artifactViewers.set(id, component);
      refreshTrustedPlugin(plugin.id);
    },
    replaceComponent(id: string, component: PluginComponent) {
      if (!pluginComponentExists(id)) {
        throw new Error(`unknown component id: ${id}`);
      }
      if (pluginComponentReserved(id)) throw new Error(`PLUGIN_COMPONENT_RESERVED: ${id}`);
      if (!requirePermission(plugin, pluginComponentPermission(id))) {
        return;
      }
      registration.overrides.set(id, component);
      refreshTrustedPlugin(plugin.id);
    },
    wrapComponent(id: string, wrapper: PluginComponent) {
      if (!pluginComponentExists(id)) {
        throw new Error(`unknown component id: ${id}`);
      }
      if (pluginComponentReserved(id)) throw new Error(`PLUGIN_COMPONENT_RESERVED: ${id}`);
      if (!requirePermission(plugin, pluginComponentPermission(id, 'wrap'))) return;
      const list = registration.wrappers.get(id) ?? [];
      list.push(wrapper);
      registration.wrappers.set(id, list);
      refreshTrustedPlugin(plugin.id);
    },
    replaceShell(component: PluginComponent) {
      if (!requirePermission(plugin, 'ui.shell')) return;
      registration.shell = component;
      refreshTrustedPlugin(plugin.id);
    },
    addGlobalCss(css: string) {
      if (!requirePermission(plugin, 'ui.css.global')) return;
      registration.uiCss.push({
        key: `${plugin.id}:css:legacy:${registration.uiCss.length}`,
        pluginId: plugin.id,
        plugin,
        id: `legacy-${registration.uiCss.length}`,
        file: null,
        css,
        layouts: ['chat', 'code', 'agent'],
        order: 100,
      });
      refreshTrustedPlugin(plugin.id);
    },
    registerToolHandler(
      name: string,
      handler: (input: { tool: string; arguments: unknown }) => unknown,
    ) {
      registration.toolHandlers.set(name, handler);
    },
    registerCommandHandler(name: string, handler: (params: unknown) => unknown) {
      registration.commands.set(name, handler);
    },
    on(event: string, handler: (detail: unknown) => void) {
      const byEvent = eventHandlers.get(plugin.id) ?? new Map();
      const set = byEvent.get(event) ?? new Set();
      set.add(handler);
      byEvent.set(event, set);
      eventHandlers.set(plugin.id, byEvent);
      registration.cleanup.push(() => set.delete(handler));
      return () => set.delete(handler);
    },
    rpc: (method: string, params?: unknown) => api.pluginRpc(plugin.id, method, params ?? {}),
    openView(viewId: string) {
      flushUiChanged();
      runPluginHostAction(plugin, 'openPage', { page: viewId, layout: null }, registration);
    },
    openPanel(panelId: string) {
      flushUiChanged();
      runPluginHostAction(
        plugin,
        'openPanelTab',
        { tab: panelId, layout: null },
        registration,
      );
    },
    closeOverlays() {
      flushUiChanged();
      runPluginHostAction(plugin, 'closeOverlays', {}, registration);
    },
    layoutMode() {
      return useUiStore.getState().layoutMode;
    },
    /** Trusted lane only: explicit access to the host Zustand stores. */
    stores: {
      ui: {
        getState: useUiStore.getState,
        setState: useUiStore.setState,
        subscribe: (listener: () => void) => {
          const unsubscribe = useUiStore.subscribe(listener);
          registration.cleanup.push(unsubscribe);
          return unsubscribe;
        },
      },
      app: {
        getState: useAppStore.getState,
        setState: useAppStore.setState,
        subscribe: (listener: () => void) => {
          const unsubscribe = useAppStore.subscribe(listener);
          registration.cleanup.push(unsubscribe);
          return unsubscribe;
        },
      },
      chat: {
        getState: useChatStore.getState,
        setState: useChatStore.setState,
        subscribe: (listener: () => void) => {
          const unsubscribe = useChatStore.subscribe(listener);
          registration.cleanup.push(unsubscribe);
          return unsubscribe;
        },
      },
    },
    notify(title: string, body = '') {
      void api
        .pluginRpc(plugin.id, 'notify', { title, body })
        .catch((error) =>
          toast.error(title, { description: String(error), duration: 5000 }),
        );
    },
    log,
    t(key: string, fallback?: string) {
      return i18n.t(`plugins:${pluginI18nKey(plugin.id)}.${key}`, {
        defaultValue: fallback ?? key,
      }) as string;
    },
  };
  return host;
}

export function emitTrustedEvent(pluginId: string, event: string, detail: unknown): boolean {
  const byEvent = eventHandlers.get(pluginId);
  const handlers = byEvent?.get(event);
  if (!handlers || handlers.size === 0) return false;
  for (const handler of [...handlers]) {
    try {
      handler(detail);
    } catch (error) {
      console.error(`[plugin ${pluginId}] ${event} handler failed`, error);
    }
  }
  return true;
}

const loadTokens = new Map<string, number>();

async function loadTrustedPluginInner(plugin: PluginRecord, token: number): Promise<void> {
  const current = currentTrustedPlugin(plugin, token);
  if (!current) return;
  if (!pluginHasPermission(current, 'unsafe.renderer')) {
    toast.error(i18n.t('plugins:errors.trustedPermission'), { description: current.name });
    return;
  }
  const entry = current.mainScript;
  if (!entry) return;
  let source: string;
  try {
    source = await api.pluginAssetText(current.id, entry);
  } catch (error) {
    if (!currentTrustedPlugin(plugin, token)) return;
    toast.error(i18n.t('plugins:errors.trustedLoadFailed', { name: current.name }), {
      description: error instanceof Error ? error.message : String(error),
    });
    return;
  }
  // The snapshot may have changed while the asset request was pending (plugin
  // disabled, permission revoked, trusted lane/safe mode toggled).
  if (!currentTrustedPlugin(plugin, token)) return;
  const registration: TrustedRegistration = {
    pluginId: plugin.id,
    views: new Map(),
    panels: new Map(),
    slots: new Map(),
    settingsTabs: new Map(),
    artifactViewers: new Map(),
    components: new Map(),
    overrides: new Map(),
    wrappers: new Map(),
    shell: null,
    uiSlots: [],
    uiPages: [],
    uiPanelTabs: [],
    uiNav: [],
    uiSettingsTabs: [],
    uiArtifactViewers: [],
    uiVariants: [],
    uiPresets: [],
    uiCss: [],
    uiGenui: [],
    uiReplacements: [],
    uiWraps: [],
    uiCommands: [],
    toolHandlers: new Map(),
    commands: new Map(),
    cleanup: [],
  };
  const host = createHost(plugin, registration);
  let definition: {
    activate?: (host: unknown) => unknown;
    deactivate?: () => void;
  } | null = null;
  (host as unknown as Record<string, unknown>).registerPlugin = (value: typeof definition) => {
    definition = value;
  };
  try {
    // Trusted code is the explicit, opt-in lane. The Function constructor is
    // the documented loader boundary; no non-trusted plugin reaches this path.
    const factory = new Function(
      'host',
      'React',
      'ReactDOM',
      'jsx',
      'jsxs',
      'Fragment',
      `${source}\n//# sourceURL=zplugin://${plugin.id}/${entry}`,
    );
    factory(
      host,
      React,
      ReactDOM,
      jsxRuntime.jsx,
      jsxRuntime.jsxs,
      jsxRuntime.Fragment,
    );
    const activation = definition as {
      activate?: (host: unknown) => unknown;
      deactivate?: () => void;
    } | null;
    let activateCleanup: (() => void) | undefined;
    if (activation && typeof activation.activate === 'function') {
      let timer: number | undefined;
      const timeout = new Promise<never>((_, reject) => {
        timer = window.setTimeout(
          () => reject(new Error('PLUGIN_TRUSTED_ACTIVATE_TIMEOUT')),
          5_000,
        );
      });
      const result = await Promise.race([
        Promise.resolve(activation.activate(host)),
        timeout,
      ]).finally(() => {
        if (timer !== undefined) window.clearTimeout(timer);
      });
      if (typeof result === 'function') activateCleanup = result as () => void;
    }
    if (!currentTrustedPlugin(plugin, token)) {
      // A newer load won the race, the plugin was disabled/revoked, or the
      // trusted switch/safe mode changed: activation already ran, so its
      // cleanup and `deactivate` must run before the registration is discarded.
      try {
        activateCleanup?.();
      } catch {
        // Best-effort cleanup.
      }
      try {
        activation?.deactivate?.();
      } catch {
        // Best-effort cleanup.
      }
      unregisterSafe(registration);
      return;
    }
    registerTrustedPlugin(registration);
    loaded.set(plugin.id, {
      registration,
      deactivate: activation?.deactivate?.bind(activation),
      activateCleanup,
      version: plugin.version,
      updatedAt: plugin.updatedAt,
    });
    failures.delete(plugin.id);
  } catch (error) {
    unregisterSafe(registration);
    // Cancellations are not plugin failures: a stale load must not trip the
    // three-strike disable path or toast an error after the plugin was revoked.
    if (!currentTrustedPlugin(plugin, token)) return;
    const count = (failures.get(plugin.id) ?? 0) + 1;
    failures.set(plugin.id, count);
    console.error(`[plugin ${plugin.id}] trusted load failed`, error);
    toast.error(i18n.t('plugins:errors.trustedLoadFailed', { name: plugin.name }), {
      description: error instanceof Error ? error.message : String(error),
    });
    if (count >= 3) {
      failures.delete(plugin.id);
      await api.setPluginEnabled(plugin.id, false).catch(() => {});
      await usePluginStore.getState().reload();
    }
  }
}

export function loadTrustedPlugin(plugin: PluginRecord): Promise<void> {
  if (!trustedPluginEligible(plugin)) {
    if (loaded.has(plugin.id) || loading.has(plugin.id)) unloadTrustedPlugin(plugin.id);
    return Promise.resolve();
  }
  const signature = grantedSignature(plugin);
  const target = loadTargetKey(plugin);
  const existing = loaded.get(plugin.id);
  if (
    existing &&
    signatures.get(plugin.id) === signature &&
    loadTargets.get(plugin.id) === target &&
    existing.version === plugin.version &&
    existing.updatedAt === plugin.updatedAt
  ) {
    return Promise.resolve();
  }
  const pending = loading.get(plugin.id);
  if (pending && loadingTargets.get(plugin.id) === target) return pending;
  if (pending) {
    // The target (permissions/version/updatedAt) changed while a load was in
    // flight: invalidate it and start a fresh load for the current snapshot.
    loadTokens.set(plugin.id, (loadTokens.get(plugin.id) ?? 0) + 1);
    loading.delete(plugin.id);
    loadingTargets.delete(plugin.id);
  }
  if (loaded.has(plugin.id)) unloadTrustedPlugin(plugin.id);
  signatures.set(plugin.id, signature);
  const token = (loadTokens.get(plugin.id) ?? 0) + 1;
  loadTokens.set(plugin.id, token);
  loadTargets.set(plugin.id, target);
  loadingTargets.set(plugin.id, target);
  const promise = loadTrustedPluginInner(plugin, token).finally(() => {
    if (loading.get(plugin.id) === promise) {
      loading.delete(plugin.id);
      loadingTargets.delete(plugin.id);
    }
  });
  loading.set(plugin.id, promise);
  return promise;
}

/**
 * Signature of the granted permissions. A trusted plugin is reloaded when it
 * changes so `activate()` can re-register a smaller surface instead of keeping
 * handlers that belonged to a permission the user just revoked.
 */
function grantedSignature(plugin: PluginRecord): string {
  return plugin.permissions
    .filter((permission) => permission.granted)
    .map((permission) => permission.id)
    .sort()
    .join('|');
}

function unregisterSafe(registration: TrustedRegistration) {
  for (const cleanup of registration.cleanup) {
    try {
      cleanup();
    } catch {
      // Best-effort cleanup only.
    }
  }
}

export function loadedTrustedPluginIds(): string[] {
  return [...loaded.keys()];
}

/** In-flight loads (including the initial load that is not in `loaded` yet). */
export function pendingTrustedPluginIds(): string[] {
  return [...loading.keys()];
}

export function unloadTrustedPlugin(pluginId: string) {
  loadTokens.set(pluginId, (loadTokens.get(pluginId) ?? 0) + 1);
  loading.delete(pluginId);
  loadingTargets.delete(pluginId);
  loadTargets.delete(pluginId);
  signatures.delete(pluginId);
  const entry = loaded.get(pluginId);
  if (!entry) return;
  // Drop the entry before running cleanup: a re-entrant or repeated unload
  // must not run deactivate/cleanup twice.
  loaded.delete(pluginId);
  try {
    entry.deactivate?.();
  } catch {
    // A failing deactivate cannot keep the plugin mounted.
  }
  try {
    entry.activateCleanup?.();
  } catch {
    // A failing activation cleanup cannot keep the plugin mounted.
  }
  unregisterSafe(entry.registration);
  unregisterTrustedPlugin(pluginId);
  eventHandlers.delete(pluginId);
  // `failures` and `signatures` are reset here so a re-enable or a fixed update
  // starts from a clean slate instead of inheriting the old counter.
  failures.delete(pluginId);
  signatures.delete(pluginId);
}

export function unloadAllTrusted() {
  for (const pluginId of [...loaded.keys()]) unloadTrustedPlugin(pluginId);
}
