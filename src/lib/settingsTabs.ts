/**
 * Settings dialog tabs (DESIGN §9).
 *
 * Single source of truth for the built-in tab ids and translation keys shared
 * by the settings dialog and the command palette. Plugin-contributed tabs use
 * the stable `plugin:<plugin-id>:<tab-id>` namespace; their labels/icons live in
 * the plugin registry, never here.
 */

export type BuiltinSettingsTabId =
  | 'general'
  | 'themes'
  | 'terminal'
  | 'editor'
  | 'providers'
  | 'zylara-ai'
  | 'apps'
  | 'model'
  | 'voice'
  | 'instructions'
  | 'tools'
  | 'mcp'
  | 'agents'
  | 'plugins'
  | 'design'
  | 'data'
  | 'updates'
  | 'experimental'
  | 'about';

/** Built-in ids plus plugin-owned tabs (`plugin:<plugin>:<tab>`). */
export type SettingsTabId = BuiltinSettingsTabId | `plugin:${string}`;

export interface SettingsTabDefinition {
  id: BuiltinSettingsTabId;
  labelKey: string;
}

export type SettingsTabGroupId = 'appearance' | 'assistant' | 'extensions' | 'system';

export interface SettingsTabGroupDefinition {
  id: SettingsTabGroupId;
  labelKey: `groups.${SettingsTabGroupId}`;
  tabs: readonly SettingsTabDefinition[];
}

/** Rail sections. Plugin-contributed tabs are appended to "extensions". */
export const SETTINGS_TAB_GROUPS = [
  {
    id: 'appearance',
    labelKey: 'groups.appearance',
    tabs: [
      { id: 'general', labelKey: 'tabs.general' },
      { id: 'themes', labelKey: 'tabs.themes' },
      { id: 'terminal', labelKey: 'tabs.terminal' },
      { id: 'editor', labelKey: 'tabs.editor' },
    ],
  },
  {
    id: 'assistant',
    labelKey: 'groups.assistant',
    tabs: [
      { id: 'providers', labelKey: 'tabs.providers' },
      { id: 'zylara-ai', labelKey: 'tabs.zylaraAi' },
      { id: 'apps', labelKey: 'tabs.apps' },
      { id: 'model', labelKey: 'tabs.model' },
      { id: 'voice', labelKey: 'tabs.voice' },
      { id: 'instructions', labelKey: 'tabs.instructions' },
      { id: 'tools', labelKey: 'tabs.tools' },
      { id: 'mcp', labelKey: 'tabs.mcp' },
      { id: 'agents', labelKey: 'tabs.agents' },
    ],
  },
  {
    id: 'extensions',
    labelKey: 'groups.extensions',
    tabs: [
      { id: 'plugins', labelKey: 'tabs.plugins' },
      { id: 'design', labelKey: 'tabs.design' },
    ],
  },
  {
    id: 'system',
    labelKey: 'groups.system',
    tabs: [
      { id: 'data', labelKey: 'tabs.data' },
      { id: 'updates', labelKey: 'tabs.updates' },
      { id: 'experimental', labelKey: 'tabs.experimental' },
      { id: 'about', labelKey: 'tabs.about' },
    ],
  },
] as const satisfies readonly SettingsTabGroupDefinition[];

/** Flat tab list, in rail order, shared with the command palette. */
export const SETTINGS_TABS: readonly SettingsTabDefinition[] =
  SETTINGS_TAB_GROUPS.flatMap((group) => [...group.tabs]);

export const DEFAULT_SETTINGS_TAB: SettingsTabId = 'general';

const SETTINGS_TAB_IDS = new Set<string>(SETTINGS_TABS.map((tab) => tab.id));

/** Narrows an untrusted value (rehydrated state, URL, test) to a valid tab id. */
export function isSettingsTabId(value: unknown): value is SettingsTabId {
  if (typeof value !== 'string') return false;
  if (SETTINGS_TAB_IDS.has(value)) return true;
  if (!value.startsWith('plugin:')) return false;
  const rest = value.slice('plugin:'.length);
  const separator = rest.indexOf(':');
  return separator > 0 && separator < rest.length - 1;
}
