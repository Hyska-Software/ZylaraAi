/**
 * Merged contribution registry for declarative, sandboxed and trusted plugins.
 *
 * The backend is the authority for which plugins are active and which
 * permissions are granted; this module only projects the snapshot into UI
 * lists. Trusted registrations are added by the main-webview loader and removed
 * on disable/safe mode.
 */
import { type ComponentType } from 'react';
import { useSyncExternalStore } from 'react';
import { t } from '@/lib/i18n';
import { pluginI18nKey } from './i18n';
import {
  PLUGIN_SLOTS,
  pluginComponentReserved,
  pluginComponentSpec,
  pluginPermissionBase,
  pluginPermissionSpec,
  pluginSlotReserved,
  pluginSlotSpec,
} from './contract';
import type {
  ArtifactViewerContribution,
  CommandContribution,
  PanelContribution,
  PluginAction,
  PluginLayoutId,
  PluginManifest,
  PluginPermissionView,
  PluginRecord,
  PluginSnapshot,
  SettingsTabContribution,
  SlotContribution as ManifestSlotContribution,
  ViewContribution,
} from './types';
import { setPluginUiState } from './ui/registry';
import type {
  ArtifactViewerSpec,
  ComponentReplacement,
  ComponentWrap,
  CssEntry,
  GenuiComponentSpec,
  NavEntry,
  PageSpec,
  PanelTabSpec,
  PresetSpec,
  SettingsTabSpec,
  SidebarTabSpec,
  SlotContribution as UiSlotContribution,
  VariantSpec,
} from './ui/types';
export type PluginComponent = ComponentType<Record<string, unknown>>;

export interface TrustedRegistration {
  pluginId: string;
  views: Map<string, PluginComponent>;
  panels: Map<string, PluginComponent>;
  slots: Map<string, PluginComponent>;
  settingsTabs: Map<string, PluginComponent>;
  artifactViewers: Map<string, PluginComponent>;
  components: Map<string, PluginComponent>;
  overrides: Map<string, PluginComponent>;
  wrappers: Map<string, PluginComponent[]>;
  shell: PluginComponent | null;
  uiSlots: UiSlotContribution[];
  uiPages: PageSpec[];
  uiPanelTabs: PanelTabSpec[];
  uiNav: NavEntry[];
  uiSettingsTabs: SettingsTabSpec[];
  uiArtifactViewers: ArtifactViewerSpec[];
  uiVariants: VariantSpec[];
  uiPresets: PresetSpec[];
  uiCss: CssEntry[];
  uiGenui: GenuiComponentSpec[];
  uiReplacements: ComponentReplacement[];
  uiWraps: ComponentWrap[];
  uiCommands: CommandContribution[];
  toolHandlers: Map<string, (input: { tool: string; arguments: unknown }) => unknown>;
  commands: Map<string, (params: unknown) => unknown>;
  cleanup: Array<() => void>;
}

export interface ResolvedView {
  plugin: PluginRecord;
  view: ViewContribution;
  key: string;
  component: PluginComponent | null;
}

export interface ResolvedPanel {
  plugin: PluginRecord;
  panel: PanelContribution;
  key: string;
  component: PluginComponent | null;
}

export interface ResolvedCommand {
  plugin: PluginRecord;
  command: CommandContribution;
  key: string;
}

export interface ResolvedSettingsTab {
  plugin: PluginRecord;
  tab: SettingsTabContribution;
  key: string;
  component: PluginComponent | null;
}

export interface ResolvedArtifactViewer {
  plugin: PluginRecord;
  viewer: ArtifactViewerContribution;
  key: string;
  component: PluginComponent | null;
}

export interface PluginConflict {
  kind: 'command' | 'hotkey' | 'override';
  value: string;
  pluginId: string;
  otherPluginId: string;
}

export interface PluginRegistryState {
  snapshot: PluginSnapshot;
  plugins: PluginRecord[];
  views: ResolvedView[];
  panels: ResolvedPanel[];
  commands: ResolvedCommand[];
  settingsTabs: ResolvedSettingsTab[];
  artifactViewers: ResolvedArtifactViewer[];
  conflicts: PluginConflict[];
  revision: number;
}

const EMPTY_SNAPSHOT: PluginSnapshot = {
  plugins: [],
  safeMode: false,
  pluginsEnabled: true,
  allowTrusted: false,
  devMode: false,
  configFingerprint: '',
};

const trusted = new Map<string, TrustedRegistration>();
const listeners = new Set<() => void>();

function hasPermission(plugin: PluginRecord, required: string): boolean {
  const requiredBase = pluginPermissionBase(required);
  return plugin.permissions.some((permission) => {
    if (!permission.granted) return false;
    if (permission.id === required) return true;
    const base = pluginPermissionBase(permission.id);
    if (base !== requiredBase) return false;
    // Mirrors the backend: only `net` declares a contract wildcard. A revoked
    // `ui.slot:*` grant must never satisfy a per-slot surface.
    return requiredBase === 'net' && permission.id.endsWith(':*');
  });
}

export function pluginHasPermission(plugin: PluginRecord, required: string): boolean {
  return hasPermission(plugin, required);
}

/**
 * True when the manifest ships any renderer surface. Used to warn that the
 * global plugin-UI switch (Settings → Design) hides everything this plugin
 * contributes even while it is enabled and active.
 */
export function pluginContributesUi(plugin: PluginRecord): boolean {
  const ui = plugin.manifest.contributes.ui;
  return (
    ui.views.length > 0 ||
    ui.nav.length > 0 ||
    ui.panels.length > 0 ||
    ui.slots.length > 0 ||
    ui.settingsTabs.length > 0 ||
    (ui.sidebarTabs?.length ?? 0) > 0 ||
    ui.css.length > 0 ||
    ui.presets.length > 0 ||
    ui.variants.length > 0 ||
    ui.genui.components.length > 0
  );
}

/**
 * Permission required to replace or wrap a host component. `layout.shell` is
 * the exception: replacing the shell is governed by `ui.shell`, while wrapping
 * it still uses the scoped `ui.override:layout.shell` grant.
 */
export function pluginComponentPermission(
  componentId: string,
  mode: 'replace' | 'wrap' = 'replace',
): string {
  return mode === 'replace' && componentId === 'layout.shell'
    ? 'ui.shell'
    : `ui.override:${componentId}`;
}

export function riskForPermission(permission: PluginPermissionView): string {
  return pluginPermissionSpec(pluginPermissionBase(permission.id))?.risk ?? permission.risk;
}

function trustedFor(pluginId: string): TrustedRegistration | null {
  return trusted.get(pluginId) ?? null;
}

/**
 * Resolves a trusted component for a manifest contribution: the declared
 * `component` id wins when present, then the dedicated lane map (`views`,
 * `panels`, …) and finally the generic components map keyed by id.
 */
function trustedContributionComponent(
  registration: TrustedRegistration | null,
  direct: Map<string, PluginComponent> | null | undefined,
  id: string,
  componentId?: string | null,
): PluginComponent | null {
  if (!registration) return null;
  if (componentId) {
    const declared = registration.components.get(componentId);
    if (declared) return declared;
  }
  return (
    direct?.get(id) ??
    registration.components.get(componentId ?? id) ??
    registration.components.get(id) ??
    null
  );
}

let state: PluginRegistryState = {
  snapshot: EMPTY_SNAPSHOT,
  plugins: [],
  views: [],
  panels: [],
  commands: [],
  settingsTabs: [],
  artifactViewers: [],
  conflicts: [],
  revision: 0,
};

function activePlugins(snapshot: PluginSnapshot): PluginRecord[] {
  if (snapshot.safeMode || !snapshot.pluginsEnabled) return [];
  return snapshot.plugins.filter((plugin) => plugin.active && plugin.enabled);
}

const ALL_LAYOUTS: PluginLayoutId[] = ['chat', 'code', 'agent'];

/**
 * Layouts a contribution may target: what the plugin declared intersected with
 * what the contract allows for that slot/component. The contract is the host's
 * promise (`code.panel` is code-only), so a plugin cannot widen it and the host
 * cannot mount it where the contract says it does not exist.
 */
function intersectLayouts(
  declared: readonly PluginLayoutId[] | undefined,
  allowed: readonly PluginLayoutId[],
): PluginLayoutId[] {
  const base = declared?.length ? declared : allowed;
  return base.filter((layout) => allowed.includes(layout));
}

function componentLayouts(componentId: string): PluginLayoutId[] {
  const spec = pluginComponentSpec(componentId);
  return spec?.layouts?.length ? (spec.layouts as PluginLayoutId[]) : ALL_LAYOUTS;
}

function slotLayouts(slotId: string): PluginLayoutId[] {
  const spec = pluginSlotSpec(slotId);
  return spec?.layouts?.length ? (spec.layouts as PluginLayoutId[]) : ALL_LAYOUTS;
}

function viewLayouts(view: ViewContribution): PluginLayoutId[] {
  if (view.layouts?.length) return view.layouts;
  if (view.surface === 'global' || !view.surface) return ALL_LAYOUTS;
  if (view.surface === 'chat' || view.surface === 'code' || view.surface === 'agent') {
    return [view.surface];
  }
  return ALL_LAYOUTS;
}

function build(snapshot: PluginSnapshot): PluginRegistryState {
  const plugins = activePlugins(snapshot);
  const views: ResolvedView[] = [];
  const panels: ResolvedPanel[] = [];
  const commands: ResolvedCommand[] = [];
  const commandsBySlash = new Map<string, string>();
  const commandsByHotkey = new Map<string, string>();
  const settingsTabs: ResolvedSettingsTab[] = [];
  const artifactViewers: ResolvedArtifactViewer[] = [];
  const conflicts: PluginConflict[] = [];
  const overrideOwners = new Map<string, string[]>();
  const shellOwners: string[] = [];
  const uiSlots: UiSlotContribution[] = [];
  const uiReplacements: ComponentReplacement[] = [];
  const uiWraps: ComponentWrap[] = [];
  const uiPages: PageSpec[] = [];
  const uiPanelTabs: PanelTabSpec[] = [];
  const uiNav: NavEntry[] = [];
  const uiSidebarTabs: SidebarTabSpec[] = [];
  const uiSettingsTabs: SettingsTabSpec[] = [];
  const uiArtifactViewers: ArtifactViewerSpec[] = [];
  const uiVariants: VariantSpec[] = [];
  const uiPresets: PresetSpec[] = [];
  const uiCss: CssEntry[] = [];
  const uiGenui: GenuiComponentSpec[] = [];
  const allLayouts: PluginLayoutId[] = ['chat', 'code', 'agent'];
  for (const plugin of plugins) {
    const registration = trustedFor(plugin.id);
    if (registration) {
      // Runtime registrations are checked again here: a permission revoked in
      // Settings while the plugin stays enabled must unmount the surface, and
      // `loadTrustedPlugin` may not re-run for an unchanged version.
      for (const componentId of registration.overrides.keys()) {
        if (pluginComponentReserved(componentId)) continue;
        if (!hasPermission(plugin, `ui.override:${componentId}`)) continue;
        const owners = overrideOwners.get(componentId) ?? [];
        owners.push(plugin.id);
        overrideOwners.set(componentId, owners);
      }
      if (registration.shell && hasPermission(plugin, 'ui.shell')) {
        shellOwners.push(plugin.id);
      }
    }
    if (hasPermission(plugin, 'ui.view')) {
      plugin.manifest.contributes.ui.views.forEach((view) => {
        const component = trustedContributionComponent(
          registration,
          registration?.views,
          view.id,
          view.component,
        );
        views.push({
          plugin,
          view,
          key: `${plugin.id}:${view.id}`,
          component,
        });
        const layouts = viewLayouts(view);
        uiPages.push({
          key: `${plugin.id}:page:${view.id}`,
          plugin,
          pluginId: plugin.id,
          source: registration ? 'trusted' : 'manifest',
          order: view.order ?? 100,
          priority: 100,
          layouts,
          pageId: view.id,
          title: view.title,
          titleKey: view.titleKey ?? null,
          icon: view.icon ?? null,
          entry: view.entry ?? null,
          component,
        });
        if (
          view.location === 'sidebar' &&
          plugin.manifest.contributes.ui.nav.length === 0 &&
          plugin.manifest.apiVersion < 2
        ) {
          uiNav.push({
            key: `${plugin.id}:nav:${view.id}`,
            source: 'plugin',
            pluginId: plugin.id,
            plugin,
            id: view.id,
            title: view.title,
            titleKey: view.titleKey ?? null,
            icon: view.icon ?? 'Puzzle',
            page: view.id,
            layouts,
            order: 500,
            badge: null,
          });
        }
      });
    }
    if (hasPermission(plugin, 'ui.nav')) {
      plugin.manifest.contributes.ui.nav.forEach((nav) => {
        uiNav.push({
          key: `${plugin.id}:nav:${nav.id}`,
          source: 'plugin',
          pluginId: plugin.id,
          plugin,
          id: nav.id,
          title: nav.title,
          titleKey: nav.titleKey ?? null,
          icon: nav.icon ?? 'Puzzle',
          page: nav.page,
          layouts: nav.layouts?.length ? nav.layouts : ALL_LAYOUTS,
          order: nav.order ?? 200,
          badge: nav.badge ?? null,
        });
      });
    }
    if (hasPermission(plugin, 'ui.sidebar')) {
      (plugin.manifest.contributes.ui.sidebarTabs ?? []).forEach((tab) => {
        const component = trustedContributionComponent(
          registration,
          null,
          tab.id,
          tab.component,
        );
        uiSidebarTabs.push({
          key: `${plugin.id}:sidebar:${tab.id}`,
          pluginId: plugin.id,
          plugin,
          id: tab.id,
          title: tab.title,
          titleKey: tab.titleKey ?? null,
          icon: tab.icon ?? 'PanelRight',
          sidebars: tab.sidebars?.length ? tab.sidebars : ALL_LAYOUTS,
          entry: tab.entry ?? null,
          component,
          order: tab.order ?? 300,
          badge: tab.badge ?? null,
        });
      });
    }
    if (hasPermission(plugin, 'ui.panel')) {
      plugin.manifest.contributes.ui.panels.forEach((panel) => {
        const component = trustedContributionComponent(
          registration,
          registration?.panels,
          panel.id,
          panel.component,
        );
        // A panel is a dock tab unless it explicitly opts into takeover
        // (`tab: false`). The old `?? apiVersion >= 2` turned every v1 panel into
        // a full-dock takeover, contradicting docs/PLUGINS.md §3.
        const tab = panel.tab !== false;
        panels.push({
          plugin,
          panel,
          key: `${plugin.id}:${panel.id}`,
          component,
        });
        uiPanelTabs.push({
          key: `${plugin.id}:panel:${panel.id}`,
          plugin,
          pluginId: plugin.id,
          source: registration ? 'trusted' : 'manifest',
          order: panel.order ?? 100,
          priority: 100,
          layouts: panel.layouts?.length ? panel.layouts : ALL_LAYOUTS,
          tabId: panel.id,
          title: panel.title,
          titleKey: panel.titleKey ?? null,
          icon: panel.icon ?? null,
          entry: panel.entry ?? null,
          component,
          takeover: !tab,
        });
      });
    }
    plugin.manifest.contributes.ui.slots.forEach((slot, index) => {
      // Reserved surfaces are not mounted by this host; the backend already
      // rejects them, and the renderer must not project them either.
      if (pluginSlotReserved(slot.slot)) return;
      if (!hasPermission(plugin, `ui.slot:${slot.slot}`)) return;
      const component =
        registration?.slots.get(slot.slot) ??
        registration?.components.get(`${slot.slot}:${index}`) ??
        (slot.component ? registration?.components.get(slot.component) ?? null : null);
      const spec = PLUGIN_SLOTS.find((entry) => entry.id === slot.slot);
      const layouts = intersectLayouts(slot.layouts, slotLayouts(slot.slot));
      // The contract decides where a slot exists; an empty intersection means
      // this contribution has nowhere to render.
      if (layouts.length === 0) return;
      uiSlots.push({
        key: `${plugin.id}:slot:${slot.id ?? index}`,
        plugin,
        pluginId: plugin.id,
        source: 'manifest',
        order: slot.order ?? 100,
        priority: slot.priority ?? 100,
        layouts,
        slot: slot.slot,
        entryId: slot.id ?? `slot-${index}`,
        kind: spec?.kind ?? 'list',
        keyMatch: slot.key ?? null,
        component,
        entry: slot.entry ?? null,
        action: slot.action ?? null,
        title: slot.title ?? null,
        titleKey: slot.titleKey ?? null,
        icon: slot.icon ?? null,
        when: slot.when ?? null,
      });
    });
    if (registration) {
      const allow = (permission: string) => hasPermission(plugin, permission);
      for (const slotId of registration.slots.keys()) {
        if (pluginSlotReserved(slotId)) continue;
        if (!allow(`ui.slot:${slotId}`)) continue;
        if (plugin.manifest.contributes.ui.slots.some((slot) => slot.slot === slotId)) {
          continue;
        }
        uiSlots.push({
          key: `${plugin.id}:slot:${slotId}`,
          plugin,
          pluginId: plugin.id,
          source: 'trusted',
          order: 100,
          priority: 100,
          layouts: allLayouts,
          slot: slotId,
          entryId: slotId,
          kind: PLUGIN_SLOTS.find((entry) => entry.id === slotId)?.kind ?? 'list',
          keyMatch: null,
          component: registration.slots.get(slotId) ?? null,
          entry: null,
          action: null,
          title: null,
          titleKey: null,
          icon: null,
          when: null,
        });
      }
      for (const [componentId, componentFn] of registration.overrides) {
        if (pluginComponentReserved(componentId)) continue;
        if (!allow(pluginComponentPermission(componentId))) continue;
        const layouts = intersectLayouts(undefined, componentLayouts(componentId));
        if (layouts.length === 0) continue;
        uiReplacements.push({
          key: `${plugin.id}:replace:${componentId}`,
          plugin,
          pluginId: plugin.id,
          source: 'trusted',
          order: 100,
          priority: 100,
          layouts,
          component: componentId,
          entryId: componentId,
          componentFn,
        });
      }
      for (const [componentId, wrappers] of registration.wrappers) {
        if (pluginComponentReserved(componentId)) continue;
        if (!allow(`ui.override:${componentId}`)) continue;
        const layouts = intersectLayouts(undefined, componentLayouts(componentId));
        if (layouts.length === 0) continue;
        wrappers.forEach((wrapper, index) => {
          uiWraps.push({
            key: `${plugin.id}:wrap:${componentId}:${index}`,
            plugin,
            pluginId: plugin.id,
            source: 'trusted',
            order: index * 10,
            priority: 100,
            layouts,
            component: componentId,
            entryId: `${componentId}:${index}`,
            wrapper,
          });
        });
      }
      if (registration.shell && allow('ui.shell')) {
        uiReplacements.push({
          key: `${plugin.id}:replace:layout.shell`,
          plugin,
          pluginId: plugin.id,
          source: 'trusted',
          order: 100,
          priority: 100,
          layouts: intersectLayouts(undefined, componentLayouts('layout.shell')),
          component: 'layout.shell',
          entryId: 'layout.shell',
          componentFn: registration.shell,
        });
      }
      // Per-slot grants are filtered below; a base `ui.slot` grant is not
      // required (the contract scopes every slot permission as `ui.slot:<id>`).
      uiSlots.push(
        ...registration.uiSlots.filter(
          (entry) => !pluginSlotReserved(entry.slot) && allow(`ui.slot:${entry.slot}`),
        ),
      );
      if (allow('ui.view')) uiPages.push(...registration.uiPages);
      if (allow('ui.panel')) uiPanelTabs.push(...registration.uiPanelTabs);
      if (allow('ui.nav')) uiNav.push(...registration.uiNav);
      if (allow('ui.settings')) uiSettingsTabs.push(...registration.uiSettingsTabs);
      if (allow('ui.artifact')) uiArtifactViewers.push(...registration.uiArtifactViewers);
      if (allow('ui.variant')) uiVariants.push(...registration.uiVariants);
      if (allow('ui.preset')) uiPresets.push(...registration.uiPresets);
      // Global CSS is the critical `ui.css.global` grant; presets/themes are
      // declarative and never inject a stylesheet here.
      if (allow('ui.css.global')) uiCss.push(...registration.uiCss);
      if (allow('ui.genui')) uiGenui.push(...registration.uiGenui);
      for (const entry of registration.uiReplacements) {
        if (pluginComponentReserved(entry.component)) continue;
        if (!allow(pluginComponentPermission(entry.component))) continue;
        const layouts = intersectLayouts(entry.layouts, componentLayouts(entry.component));
        if (layouts.length === 0) continue;
        uiReplacements.push({ ...entry, layouts });
      }
      for (const entry of registration.uiWraps) {
        if (pluginComponentReserved(entry.component)) continue;
        if (!allow(`ui.override:${entry.component}`)) continue;
        const layouts = intersectLayouts(entry.layouts, componentLayouts(entry.component));
        if (layouts.length === 0) continue;
        uiWraps.push({ ...entry, layouts });
      }
      if (allow('ui.command')) {
        for (const command of registration.uiCommands) {
          commands.push({ plugin, command, key: `${plugin.id}:runtime:${command.id}` });
        }
      }
    }
    if (hasPermission(plugin, 'ui.command')) {
      plugin.manifest.contributes.ui.commands.forEach((command) => {
        const slash = `/${(command.command?.trim().replace(/^\//, '') || command.id).toLowerCase()}`;
        const slashOwner = commandsBySlash.get(slash);
        if (slashOwner) {
          conflicts.push({
            kind: 'command',
            value: slash,
            pluginId: plugin.id,
            otherPluginId: slashOwner,
          });
          return;
        }
        const hotkey = command.hotkey?.trim().toLowerCase();
        if (hotkey) {
          const hotkeyOwner = commandsByHotkey.get(hotkey);
          if (hotkeyOwner) {
            conflicts.push({
              kind: 'hotkey',
              value: hotkey,
              pluginId: plugin.id,
              otherPluginId: hotkeyOwner,
            });
            return;
          }
          commandsByHotkey.set(hotkey, plugin.id);
        }
        commandsBySlash.set(slash, plugin.id);
        commands.push({ plugin, command, key: `${plugin.id}:${command.id}` });
      });
    }
    if (hasPermission(plugin, 'ui.settings')) {
      plugin.manifest.contributes.ui.settingsTabs.forEach((tab) => {
        const component = trustedContributionComponent(
          registration,
          registration?.settingsTabs,
          tab.id,
          tab.component,
        );
        settingsTabs.push({
          plugin,
          tab,
          key: `${plugin.id}:${tab.id}`,
          component,
        });
        uiSettingsTabs.push({
          key: `${plugin.id}:settings:${tab.id}`,
          plugin,
          pluginId: plugin.id,
          source: registration ? 'trusted' : 'manifest',
          order: tab.order ?? 200,
          priority: 100,
          layouts: ALL_LAYOUTS,
          tabId: tab.id,
          title: tab.title,
          titleKey: tab.titleKey ?? null,
          icon: tab.icon ?? null,
          entry: tab.entry ?? null,
          component,
        });
      });
    }
    if (hasPermission(plugin, 'ui.artifact')) {
      plugin.manifest.contributes.artifactViewers.forEach((viewer) => {
        const component = trustedContributionComponent(
          registration,
          registration?.artifactViewers,
          viewer.id,
          viewer.component,
        );
        artifactViewers.push({
          plugin,
          viewer,
          key: `${plugin.id}:${viewer.id}`,
          component,
        });
        uiArtifactViewers.push({
          key: `${plugin.id}:artifact:${viewer.id}`,
          plugin,
          pluginId: plugin.id,
          id: viewer.id,
          title: viewer.title,
          titleKey: viewer.titleKey ?? null,
          mimeTypes: viewer.mimeTypes,
          entry: viewer.entry ?? null,
          component,
          priority: viewer.priority,
        });
      });
    }
    if (hasPermission(plugin, 'ui.variant')) {
      plugin.manifest.contributes.ui.variants.forEach((variant) => {
        uiVariants.push({
          key: `${plugin.id}:variant:${variant.component}:${variant.id}`,
          plugin,
          pluginId: plugin.id,
          source: registration ? 'trusted' : 'manifest',
          order: 100,
          priority: 100,
          layouts: variant.layouts?.length ? variant.layouts : ALL_LAYOUTS,
          component: variant.component,
          variantId: variant.id,
          title: variant.title,
          recipe: variant.recipe,
        });
      });
    }
    if (hasPermission(plugin, 'ui.preset')) {
      plugin.manifest.contributes.ui.presets.forEach((preset) => {
        uiPresets.push({
          key: `${plugin.id}:preset:${preset.id}`,
          plugin,
          pluginId: plugin.id,
          source: 'plugin',
          order: 100,
          layouts: preset.layouts?.length ? preset.layouts : ALL_LAYOUTS,
          presetId: preset.id,
          title: preset.title,
          tokens: {
            light: preset.tokens?.light ?? {},
            dark: preset.tokens?.dark ?? {},
          },
          density: preset.density ?? null,
          variants: preset.variants ?? {},
          css: preset.css ?? null,
        });
      });
    }
    if (hasPermission(plugin, 'ui.css.global')) {
      plugin.manifest.contributes.ui.css.forEach((css) => {
        uiCss.push({
          key: `${plugin.id}:css:${css.id}`,
          pluginId: plugin.id,
          plugin,
          id: css.id,
          file: css.file,
          css: null,
          layouts: css.layouts?.length ? css.layouts : ALL_LAYOUTS,
          order: css.order ?? 100,
        });
      });
    }
    if (hasPermission(plugin, 'ui.genui')) {
      plugin.manifest.contributes.ui.genui.components.forEach((component) => {
        uiGenui.push({
          key: `${plugin.id}:genui:${component.id}`,
          pluginId: plugin.id,
          plugin,
          type: `plugin:${plugin.id}:${component.id}`,
          id: component.id,
          title: component.title,
          summary: component.summary,
          props: component.props,
          render: component.render,
          component:
            component.render.component
              ? registration?.components.get(component.render.component) ?? null
              : null,
        });
      });
    }
  }
  for (const [componentId, owners] of overrideOwners) {
    if (owners.length > 1) {
      conflicts.push({
        kind: 'override',
        value: componentId,
        pluginId: owners[0],
        otherPluginId: owners[1],
      });
    }
  }
  if (shellOwners.length > 1) {
    conflicts.push({
      kind: 'override',
      value: 'layout.shell',
      pluginId: shellOwners[0],
      otherPluginId: shellOwners[1],
    });
  }
  // Trusted runtime commands are pushed without the slash/hotkey uniqueness pass
  // used for manifest commands, so one final pass keeps the palette and the slash
  // menu deterministic for both lanes.
  const uniqueCommands: ResolvedCommand[] = [];
  const slashOwners = new Map<string, string>();
  const hotkeyOwners = new Map<string, string>();
  for (const entry of commands) {
    const raw = (entry.command.command ?? '').trim().replace(/^\//, '') || entry.command.id;
    const slash = `/${raw.toLowerCase()}`;
    const hotkey = entry.command.hotkey?.trim().toLowerCase() ?? '';
    const slashOwner = slashOwners.get(slash);
    const hotkeyOwner = hotkey ? hotkeyOwners.get(hotkey) : undefined;
    if (slashOwner || hotkeyOwner) {
      conflicts.push({
        kind: hotkeyOwner ? 'hotkey' : 'command',
        value: hotkeyOwner ?? slash,
        pluginId: entry.plugin.id,
        otherPluginId: hotkeyOwner ?? slashOwner ?? entry.plugin.id,
      });
      continue;
    }
    slashOwners.set(slash, entry.plugin.id);
    if (hotkey) hotkeyOwners.set(hotkey, entry.plugin.id);
    uniqueCommands.push(entry);
  }
  commands.length = 0;
  commands.push(...uniqueCommands);
  artifactViewers.sort(
    (left, right) =>
      left.viewer.priority - right.viewer.priority ||
      left.plugin.id.localeCompare(right.plugin.id) ||
      left.viewer.id.localeCompare(right.viewer.id),
  );
  setPluginUiState({
    slots: uiSlots,
    replacements: uiReplacements,
    wraps: uiWraps,
    pages: uiPages,
    panelTabs: uiPanelTabs,
    nav: uiNav,
    settingsTabs: uiSettingsTabs,
    artifactViewers: uiArtifactViewers,
    variants: uiVariants,
    presets: uiPresets,
    css: uiCss,
    genui: uiGenui,
    modes: snapshot.modes ?? [],
    sidebarTabs: uiSidebarTabs.sort(
      (left, right) =>
        left.order - right.order ||
        left.pluginId.localeCompare(right.pluginId) ||
        left.id.localeCompare(right.id),
    ),
  });
  return {
    snapshot,
    plugins,
    views,
    panels,
    commands,
    settingsTabs,
    artifactViewers,
    conflicts,
    revision: state.revision + 1,
  };
}

function commit(next: PluginRegistryState) {
  state = next;
  for (const listener of [...listeners]) listener();
}

export function setPluginSnapshot(snapshot: PluginSnapshot) {
  commit(build(snapshot));
}

export function getPluginRegistryState(): PluginRegistryState {
  return state;
}

export function subscribePluginRegistry(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function usePluginRegistry(): PluginRegistryState {
  return useSyncExternalStore(
    subscribePluginRegistry,
    getPluginRegistryState,
    getPluginRegistryState,
  );
}

export function registerTrustedPlugin(registration: TrustedRegistration) {
  if (trusted.has(registration.pluginId)) {
    unregisterTrustedPlugin(registration.pluginId);
  }
  trusted.set(registration.pluginId, registration);
  commit(build(state.snapshot));
}

/** Republishes an already registered trusted plugin after a dynamic change. */
export function refreshTrustedPlugin(pluginId: string) {
  if (!trusted.has(pluginId)) return;
  commit(build(state.snapshot));
}

export function unregisterTrustedPlugin(pluginId: string) {
  const registration = trusted.get(pluginId);
  if (!registration) return;
  for (const cleanup of registration.cleanup) {
    try {
      cleanup();
    } catch {
      // A plugin cleanup failure must not keep its registrations alive.
    }
  }
  trusted.delete(pluginId);
  commit(build(state.snapshot));
}

export function trustedPluginRegistration(pluginId: string): TrustedRegistration | null {
  return trustedFor(pluginId);
}

export function pluginById(pluginId: string): PluginRecord | undefined {
  return state.plugins.find((plugin) => plugin.id === pluginId);
}

export function viewByKey(key: string | null | undefined): ResolvedView | undefined {
  if (!key) return undefined;
  return state.views.find((view) => view.key === key);
}

export function panelByKey(key: string | null | undefined): ResolvedPanel | undefined {
  if (!key) return undefined;
  return state.panels.find((panel) => panel.key === key);
}

export function commandByKey(key: string): ResolvedCommand | undefined {
  return state.commands.find((command) => command.key === key);
}

export function pluginViewsForSurface(
  surface: 'chat' | 'code' | 'agent' | 'global',
  location: 'main' | 'sidebar',
): ResolvedView[] {
  return state.views.filter(
    (view) =>
      (view.view.surface === surface || view.view.surface === 'global') &&
      view.view.location === location &&
      (surface === 'global' || viewLayouts(view.view).includes(surface)),
  );
}

export function artifactViewerForMime(
  mimeType: string,
): ResolvedArtifactViewer | undefined {
  const normalized = mimeType.trim().toLowerCase();
  return state.artifactViewers.find((viewer) =>
    viewer.viewer.mimeTypes.some((mime) => {
      const pattern = mime.trim().toLowerCase();
      if (pattern === normalized) return true;
      if (pattern.endsWith('/*')) {
        return normalized.startsWith(pattern.slice(0, -1));
      }
      return false;
    }),
  );
}

export function pluginLabel(
  plugin: PluginRecord,
  key: string | null | undefined,
  fallback: string,
): string {
  if (!key) return fallback;
  if (key.includes(':')) return t(key);
  return t(`plugins:${pluginI18nKey(plugin.id)}.${key}`, { defaultValue: fallback }) as string;
}

export function pluginT(
  pluginId: string,
  key: string | null | undefined,
  fallback: string,
): string {
  if (!key) return fallback;
  if (key.includes(':')) return t(key) as string;
  return t(`plugins:${pluginI18nKey(pluginId)}.${key}`, { defaultValue: fallback }) as string;
}

export function pluginManifest(pluginId: string): PluginManifest | undefined {
  return pluginById(pluginId)?.manifest;
}

export interface PluginActionContext {
  conversationId?: string | null;
}

export function pluginActionKey(action: PluginAction): string {
  switch (action.kind) {
    case 'openView':
      return `view:${action.target}`;
    case 'openPanel':
      return `panel:${action.target}`;
    case 'insertDraft':
      return 'insertDraft';
    case 'openExternal':
      return `external:${action.url}`;
    case 'execute':
      return `execute:${action.method}`;
    case 'closeOverlays':
      return 'closeOverlays';
    default:
      return 'unknown';
  }
}

/** Permission needed to execute a declarative action in a plugin's UI. */
export function actionPermission(action: PluginAction): string | null {
  switch (action.kind) {
    case 'insertDraft':
      return 'chat.write';
    case 'openExternal':
      return 'opener';
    case 'execute':
      return 'commands';
    default:
      return null;
  }
}
