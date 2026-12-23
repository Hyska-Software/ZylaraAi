#!/usr/bin/env node
/**
 * Generates the Rust and SDK mirrors of `data/plugin-contract.json`.
 *
 * The contract is the single source of truth. This script never invents data:
 * it validates the shape and writes deterministic constants that both runtimes
 * use for parity checks. Run `pnpm plugin:contract` after editing the JSON.
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const contractPath = join(root, 'data', 'plugin-contract.json');
const themeTokensPath = join(root, 'data', 'theme-tokens.json');
const contract = JSON.parse(readFileSync(contractPath, 'utf8'));
const themeTokens = JSON.parse(readFileSync(themeTokensPath, 'utf8'));

function fail(message) {
  console.error(`plugin-contract: ${message}`);
  process.exit(1);
}

const ID = /^[a-z][a-z0-9]*(\.[a-z][a-z0-9]*)+$/;
const ENTRY_ID = /^[a-z][a-z0-9-]{0,63}$/;
const LAYOUTS = new Set(contract.layouts ?? []);
const MODES = new Set(['declarative', 'sandbox', 'trusted']);
const KINDS = new Set(['single', 'list', 'keyed', 'chain', 'hoc']);
const SCOPES = new Set(['root', 'layout', 'conversation', 'message', 'composer']);
const RISKS = new Set(['low', 'medium', 'high', 'critical']);
const RECIPE_VALUES = contract.styleRecipes ?? {};

/** Mirrors `PluginAction` in `src-tauri/src/plugins/manifest.rs`. */
const ACTION_REQUIRED = {
  openView: ['target'],
  openPage: ['target'],
  openPanel: ['target'],
  openPanelTab: ['target'],
  setLayout: ['target'],
  openSettings: [],
  setVariant: ['component', 'target'],
  setPreset: ['target'],
  toggleMode: ['target'],
  insertDraft: ['text'],
  openExternal: ['url'],
  execute: ['method'],
  closeOverlays: [],
};
const ACTION_KINDS = Object.keys(ACTION_REQUIRED);
/** Mirrors the agent `PermissionMode` enum. */
const AGENT_PERMISSION_MODES = ['read_only', 'edit', 'autonomous', 'review'];

if (contract.apiVersion !== 2) fail('apiVersion must be 2');
if (contract.manifestSchemaVersion !== 2) fail('manifestSchemaVersion must be 2');
if (!Array.isArray(contract.layouts) || contract.layouts.length === 0) fail('layouts must be a non-empty array');
for (const layout of contract.layouts) {
  if (typeof layout !== 'string' || !ENTRY_ID.test(layout)) fail(`invalid layout: ${layout}`);
}
if (!Array.isArray(contract.hostPages) || contract.hostPages.length === 0) fail('hostPages must be a non-empty array');
for (const page of contract.hostPages) {
  if (typeof page !== 'string' || !ENTRY_ID.test(page)) fail(`invalid host page: ${page}`);
}
if (!Array.isArray(contract.uiIcons) || contract.uiIcons.length === 0) {
  fail('uiIcons must be a non-empty array');
}
if (new Set(contract.uiIcons).size !== contract.uiIcons.length) fail('uiIcons has duplicates');
for (const icon of contract.uiIcons) {
  if (typeof icon !== 'string' || !/^[A-Z][A-Za-z0-9]{0,31}$/.test(icon)) {
    fail(`invalid ui icon: ${icon}`);
  }
}

for (const [key, values] of Object.entries(RECIPE_VALUES)) {
  if (!Array.isArray(values) || values.length === 0) fail(`styleRecipes.${key} must be a non-empty array`);
  if (new Set(values).size !== values.length) fail(`styleRecipes.${key} has duplicate values`);
  for (const value of values) {
    if (typeof value !== 'string' || !/^[a-z0-9][a-z0-9-]{0,31}$/.test(value)) fail(`styleRecipes.${key} has invalid value: ${value}`);
  }
}

function recipesValid(recipe, label) {
  if (!recipe || typeof recipe !== 'object' || Array.isArray(recipe)) fail(`${label} recipe must be an object`);
  for (const [key, value] of Object.entries(recipe)) {
    const allowed = RECIPE_VALUES[key];
    if (!allowed) fail(`${label} recipe has unknown key: ${key}`);
    if (!allowed.includes(value)) fail(`${label} recipe ${key} has invalid value: ${value}`);
  }
  return Object.keys(recipe).length;
}

const slotIds = new Set();
for (const slot of contract.slots ?? []) {
  if (!ID.test(slot.id)) fail(`invalid slot id: ${slot.id}`);
  if (slotIds.has(slot.id)) fail(`duplicate slot: ${slot.id}`);
  slotIds.add(slot.id);
  if (!KINDS.has(slot.kind)) fail(`slot ${slot.id} has invalid kind: ${slot.kind}`);
  if (!SCOPES.has(slot.scope)) fail(`slot ${slot.id} has invalid scope: ${slot.scope}`);
  if (!Array.isArray(slot.props)) fail(`slot ${slot.id} must have props[]`);
  if (!Array.isArray(slot.layouts) || slot.layouts.length === 0) fail(`slot ${slot.id} must have layouts[]`);
  for (const layout of slot.layouts) {
    if (!LAYOUTS.has(layout)) fail(`slot ${slot.id} has unknown layout: ${layout}`);
  }
  if (!Array.isArray(slot.modes) || slot.modes.length === 0) fail(`slot ${slot.id} must have modes[]`);
  for (const mode of slot.modes) {
    if (!MODES.has(mode)) fail(`slot ${slot.id} has unknown mode: ${mode}`);
  }
  if (slot.kind === 'keyed') {
    if (typeof slot.entryKey !== 'string' || !slot.props.includes(slot.entryKey)) {
      fail(`keyed slot ${slot.id} must declare entryKey in props`);
    }
  } else if (slot.entryKey !== undefined) {
    fail(`slot ${slot.id} declares entryKey but is not keyed`);
  }
  if (slot.modes.includes('sandbox') && (slot.kind === 'hoc' || slot.kind === 'single')) {
    fail(`slot ${slot.id}: ${slot.kind} slots cannot run sandboxed`);
  }
  if (slot.modes.includes('sandbox') && slot.id === 'chat.markdown.fence') {
    fail('chat.markdown.fence is trusted-only');
  }
}

const componentIds = new Set();
for (const component of contract.components ?? []) {
  if (componentIds.has(component.id)) fail(`duplicate component: ${component.id}`);
  componentIds.add(component.id);
  if (!KINDS.has(component.kind) || !['single', 'hoc'].includes(component.kind)) {
    fail(`component ${component.id} has invalid kind`);
  }
  if (!Array.isArray(component.lanes) || component.lanes.length === 0) {
    fail(`component ${component.id} must have lanes[]`);
  }
  if (component.lanes.some((lane) => lane !== 'trusted')) {
    fail(`component ${component.id} lanes must be ["trusted"]`);
  }
  if (!Array.isArray(component.layouts) || component.layouts.length === 0) {
    fail(`component ${component.id} must have layouts[]`);
  }
  if (!RISKS.has(component.risk)) fail(`component ${component.id} has invalid risk`);
  if (!Array.isArray(component.props)) fail(`component ${component.id} must have props[]`);
  const variants = component.variants ?? [];
  if (!Array.isArray(variants)) fail(`component ${component.id} variants must be an array`);
  if (new Set(variants).size !== variants.length) fail(`component ${component.id} has duplicate variants`);
  for (const variant of variants) {
    if (typeof variant !== 'string' || !ENTRY_ID.test(variant)) {
      fail(`component ${component.id} has invalid variant: ${variant}`);
    }
  }
  const builtin = component.builtinRecipes ?? {};
  if (variants.length === 0) {
    if (Object.keys(builtin).length !== 0) fail(`component ${component.id} has recipes without variants`);
  } else {
    const keys = Object.keys(builtin);
    if (keys.length !== variants.length || variants.some((variant) => !keys.includes(variant))) {
      fail(`component ${component.id} builtinRecipes must match variants`);
    }
    for (const [variant, recipe] of Object.entries(builtin)) {
      recipesValid(recipe, `component ${component.id} variant ${variant}`);
    }
  }
}

const reservedSlots = contract.reservedSlots ?? [];
const reservedComponents = contract.reservedComponents ?? [];
if (!Array.isArray(reservedSlots) || !Array.isArray(reservedComponents)) {
  fail('reservedSlots and reservedComponents must be arrays');
}
for (const id of reservedSlots) {
  if (typeof id !== 'string' || !slotIds.has(id)) fail(`reservedSlots has unknown slot: ${id}`);
}
for (const id of reservedComponents) {
  if (typeof id !== 'string' || !componentIds.has(id)) fail(`reservedComponents has unknown component: ${id}`);
}
if (new Set(reservedSlots).size !== reservedSlots.length) fail('reservedSlots has duplicates');
if (new Set(reservedComponents).size !== reservedComponents.length) fail('reservedComponents has duplicates');
if (reservedSlots.some((id) => reservedComponents.includes(id))) {
  fail('reservedSlots and reservedComponents must be disjoint');
}

const permissionIds = new Set();
const PERMISSION_SCOPES = new Set(['none', 'id', 'host', 'path', 'event']);
for (const permission of contract.permissions ?? []) {
  if (!/^[a-z][a-z0-9]*(\.[a-z][a-z0-9]*)*$/.test(permission.id)) {
    fail(`invalid permission id: ${permission.id}`);
  }
  if (permissionIds.has(permission.id)) fail(`duplicate permission: ${permission.id}`);
  permissionIds.add(permission.id);
  if (!RISKS.has(permission.risk)) fail(`permission ${permission.id} has invalid risk`);
  if (typeof permission.scoped !== 'boolean') fail(`permission ${permission.id} must declare scoped`);
  if (typeof permission.trustedOnly !== 'boolean') fail(`permission ${permission.id} must declare trustedOnly`);
  const scopeKind = permission.scope ?? 'none';
  if (!PERMISSION_SCOPES.has(scopeKind)) fail(`permission ${permission.id} has invalid scope: ${scopeKind}`);
  if (permission.scoped !== (scopeKind !== 'none')) {
    fail(`permission ${permission.id} scoped flag and scope kind disagree`);
  }
  if (permission.wildcard === true && !permission.scoped) {
    fail(`permission ${permission.id} cannot allow a wildcard without a scope`);
  }
  if (permission.wildcard === true && scopeKind !== 'host') {
    fail(`permission ${permission.id} may only allow wildcards for host scopes`);
  }
}
for (const id of ['ui.override', 'ui.shell', 'unsafe.renderer', 'secrets.read']) {
  const permission = contract.permissions.find((entry) => entry.id === id);
  if (!permission?.trustedOnly) fail(`permission ${id} must be trustedOnly`);
}
const reservedPermissions = contract.reservedPermissions ?? [];
if (!Array.isArray(reservedPermissions)) fail('reservedPermissions must be an array');
if (new Set(reservedPermissions).size !== reservedPermissions.length) fail('reservedPermissions has duplicates');
for (const id of reservedPermissions) {
  if (typeof id !== 'string' || !/^[a-z][a-z0-9]*(\.[a-z][a-z0-9]*)*$/.test(id)) {
    fail(`invalid reserved permission: ${id}`);
  }
  if (permissionIds.has(id)) fail(`reserved permission is also declared: ${id}`);
}
const cssPermission = contract.permissions.find((entry) => entry.id === 'ui.css.global');
if (!cssPermission || cssPermission.trustedOnly) fail('ui.css.global must be available to every lane');

const eventNames = new Set();
for (const event of contract.events ?? []) {
  if (typeof event.name !== 'string' || !event.name.includes('/')) fail(`invalid event name: ${event.name}`);
  if (eventNames.has(event.name)) fail(`duplicate event: ${event.name}`);
  eventNames.add(event.name);
  if (!Array.isArray(event.props)) fail(`event ${event.name} must have props[]`);
}

const rpcMethods = contract.rpc ?? [];
if (!Array.isArray(rpcMethods) || rpcMethods.length === 0) fail('rpc must be a non-empty array');
if (new Set(rpcMethods).size !== rpcMethods.length) fail('rpc has duplicates');
for (const method of rpcMethods) {
  if (typeof method !== 'string' || !/^[a-z][A-Za-z0-9]*(\.[A-Za-z0-9]+)*$/.test(method)) {
    fail(`invalid rpc method: ${method}`);
  }
}

const limits = contract.limits ?? {};
for (const key of [
  'packageBytes',
  'trustedPackageBytes',
  'files',
  'unpackedBytes',
  'compressionRatio',
  'singleFileBytes',
  'promptCharsPerPlugin',
  'promptCharsTotal',
  'kvBytes',
  'dataBytes',
  'logBytes',
  'networkBytes',
  'rpcBytes',
  'toolResultChars',
  'toolTimeoutSecs',
  'modesPerPlugin',
  'modePromptChars',
  'agentTemplatesPerPlugin',
  'templateInstructionsChars',
  'customProviders',
  'rpcCallsPerMinute',
  'auditRetentionDays',
]) {
  if (!Number.isInteger(limits[key]) || limits[key] <= 0) fail(`limit ${key} must be a positive integer`);
}
const uiLimits = contract.uiLimits ?? {};
for (const key of [
  'slotEntriesPerPlugin',
  'navEntriesPerPlugin',
  'pagesPerPlugin',
  'panelTabsPerPlugin',
  'sidebarTabsPerPlugin',
  'variantsPerPlugin',
  'presetsPerPlugin',
  'cssCharsPerPlugin',
  'genuiComponentsPerPlugin',
  'genuiSchemaChars',
  'genuiPromptCharsPerPlugin',
]) {
  if (!Number.isInteger(uiLimits[key]) || uiLimits[key] <= 0) fail(`uiLimit ${key} must be a positive integer`);
}

for (const list of ['required', 'optionalColor', 'optionalLength']) {
  const values = themeTokens[list];
  if (!Array.isArray(values) || values.length === 0) fail(`theme-tokens.${list} must be a non-empty array`);
  if (new Set(values).size !== values.length) fail(`theme-tokens.${list} has duplicates`);
}

// Keyword tokens (`ui-font`) are an object: token → closed value set.
const themeKeywords = themeTokens.optionalKeyword ?? {};
if (typeof themeKeywords !== 'object' || Array.isArray(themeKeywords)) {
  fail('theme-tokens.optionalKeyword must be an object of token → values');
}
for (const [token, values] of Object.entries(themeKeywords)) {
  if (!Array.isArray(values) || values.length === 0) {
    fail(`theme-tokens.optionalKeyword.${token} must be a non-empty array`);
  }
  if (new Set(values).size !== values.length) {
    fail(`theme-tokens.optionalKeyword.${token} has duplicate values`);
  }
  if (values.some((value) => typeof value !== 'string' || !/^[a-z][a-z0-9-]{0,15}$/.test(value))) {
    fail(`theme-tokens.optionalKeyword.${token} has an invalid value`);
  }
}

const stringArray = (values, indent = '    ') => values.map((value) => `${indent}"${value}",`).join('\n');
const numberConst = (name, value) => `pub const ${name}: u64 = ${value};`;

const rust = `// @generated by scripts/build-plugin-contract.mjs — do not edit.
// Source: data/plugin-contract.json

pub const API_VERSION: u32 = ${contract.apiVersion};
pub const SUPPORTED_API_VERSIONS: &[u32] = &[1, ${contract.apiVersion}];
pub const MANIFEST_SCHEMA_VERSION: u32 = ${contract.manifestSchemaVersion};
pub const TOOL_NAME_PREFIX: &str = "${contract.toolNamePrefix}";
pub const TOOL_NAME_MAX_CHARS: usize = ${contract.toolNameMaxChars};

pub static LAYOUT_IDS: &[&str] = &[
${stringArray(contract.layouts)}
];

pub static HOST_PAGE_IDS: &[&str] = &[
${stringArray(contract.hostPages)}
];

pub static SLOT_IDS: &[&str] = &[
${stringArray(contract.slots.map((slot) => slot.id))}
];

pub static SLOT_KINDS: &[&str] = &[
${stringArray(contract.slots.map((slot) => slot.kind))}
];

pub static SLOT_SCOPES: &[&str] = &[
${stringArray(contract.slots.map((slot) => slot.scope))}
];

pub static COMPONENT_IDS: &[&str] = &[
${stringArray(contract.components.map((component) => component.id))}
];

pub static RESERVED_SLOT_IDS: &[&str] = &[
${stringArray(reservedSlots)}
];

pub static RESERVED_COMPONENT_IDS: &[&str] = &[
${stringArray(reservedComponents)}
];

pub static PERMISSION_IDS: &[&str] = &[
${stringArray(contract.permissions.map((permission) => permission.id))}
];

pub static PERMISSION_SCOPES: &[&str] = &[
${stringArray(contract.permissions.map((permission) => permission.scope ?? 'none'))}
];

pub static WILDCARD_PERMISSIONS: &[&str] = &[
${stringArray(contract.permissions.filter((permission) => permission.wildcard === true).map((permission) => permission.id))}
];

pub static RESERVED_PERMISSION_IDS: &[&str] = &[
${stringArray(reservedPermissions)}
];

pub static TRUSTED_ONLY_PERMISSIONS: &[&str] = &[
${stringArray(contract.permissions.filter((permission) => permission.trustedOnly).map((permission) => permission.id))}
];

pub static EVENT_NAMES: &[&str] = &[
${stringArray(contract.events.map((event) => event.name))}
];

pub static RPC_METHODS: &[&str] = &[
${stringArray(rpcMethods)}
];

pub static THEME_REQUIRED_TOKENS: &[&str] = &[
${stringArray(themeTokens.required)}
];

pub static THEME_OPTIONAL_COLOR_TOKENS: &[&str] = &[
${stringArray(themeTokens.optionalColor)}
];

pub static THEME_OPTIONAL_LENGTH_TOKENS: &[&str] = &[
${stringArray(themeTokens.optionalLength)}
];

pub static THEME_OPTIONAL_KEYWORD_TOKENS: &[(&str, &[&str])] = &[
${Object.entries(themeKeywords)
  .map(([token, values]) => `    ("${token}", &[${values.map((value) => `"${value}"`).join(', ')}]),`)
  .join('\n')}
];

pub const LIMIT_PACKAGE_BYTES: u64 = ${limits.packageBytes};
pub const LIMIT_TRUSTED_PACKAGE_BYTES: u64 = ${limits.trustedPackageBytes};
pub const LIMIT_FILES: usize = ${limits.files};
pub const LIMIT_UNPACKED_BYTES: u64 = ${limits.unpackedBytes};
pub const LIMIT_COMPRESSION_RATIO: u64 = ${limits.compressionRatio};
pub const LIMIT_SINGLE_FILE_BYTES: u64 = ${limits.singleFileBytes};
pub const LIMIT_PROMPT_CHARS_PER_PLUGIN: usize = ${limits.promptCharsPerPlugin};
pub const LIMIT_PROMPT_CHARS_TOTAL: usize = ${limits.promptCharsTotal};
pub const LIMIT_KV_BYTES: u64 = ${limits.kvBytes};
pub const LIMIT_DATA_BYTES: u64 = ${limits.dataBytes};
pub const LIMIT_LOG_BYTES: u64 = ${limits.logBytes};
pub const LIMIT_NETWORK_BYTES: u64 = ${limits.networkBytes};
pub const LIMIT_RPC_BYTES: u64 = ${limits.rpcBytes};
pub const LIMIT_TOOL_RESULT_CHARS: usize = ${limits.toolResultChars};
pub const LIMIT_TOOL_TIMEOUT_SECS: u64 = ${limits.toolTimeoutSecs};
pub const LIMIT_MODES_PER_PLUGIN: usize = ${limits.modesPerPlugin};
pub const LIMIT_MODE_PROMPT_CHARS: usize = ${limits.modePromptChars};
pub const LIMIT_AGENT_TEMPLATES_PER_PLUGIN: usize = ${limits.agentTemplatesPerPlugin};
pub const LIMIT_TEMPLATE_INSTRUCTIONS_CHARS: usize = ${limits.templateInstructionsChars};
pub const LIMIT_CUSTOM_PROVIDERS: usize = ${limits.customProviders};
pub const LIMIT_RPC_CALLS_PER_MINUTE: usize = ${limits.rpcCallsPerMinute};
pub const LIMIT_AUDIT_RETENTION_DAYS: u64 = ${limits.auditRetentionDays};

${numberConst('UI_LIMIT_SLOT_ENTRIES', uiLimits.slotEntriesPerPlugin)}
${numberConst('UI_LIMIT_NAV_ENTRIES', uiLimits.navEntriesPerPlugin)}
${numberConst('UI_LIMIT_PAGES', uiLimits.pagesPerPlugin)}
${numberConst('UI_LIMIT_PANEL_TABS', uiLimits.panelTabsPerPlugin)}
${numberConst('UI_LIMIT_SIDEBAR_TABS', uiLimits.sidebarTabsPerPlugin)}
${numberConst('UI_LIMIT_VARIANTS', uiLimits.variantsPerPlugin)}
${numberConst('UI_LIMIT_PRESETS', uiLimits.presetsPerPlugin)}
${numberConst('UI_LIMIT_CSS_CHARS', uiLimits.cssCharsPerPlugin)}
${numberConst('UI_LIMIT_GENUI_COMPONENTS', uiLimits.genuiComponentsPerPlugin)}
${numberConst('UI_LIMIT_GENUI_SCHEMA_CHARS', uiLimits.genuiSchemaChars)}
${numberConst('UI_LIMIT_GENUI_PROMPT_CHARS', uiLimits.genuiPromptCharsPerPlugin)}
`;

const sdk = `// @generated by scripts/build-plugin-contract.mjs — do not edit.
// Source: data/plugin-contract.json

export const PLUGIN_API_VERSION = ${contract.apiVersion} as const;
export const SUPPORTED_API_VERSIONS = [1, ${contract.apiVersion}] as const;
export const PLUGIN_MANIFEST_SCHEMA_VERSION = ${contract.manifestSchemaVersion} as const;

export const LAYOUT_IDS = [
${stringArray(contract.layouts)}
] as const;
export type PluginLayoutId = (typeof LAYOUT_IDS)[number];

export const HOST_PAGE_IDS = [
${stringArray(contract.hostPages)}
] as const;
export type PluginHostPageId = (typeof HOST_PAGE_IDS)[number];

export const SLOT_IDS = [
${stringArray(contract.slots.map((slot) => slot.id))}
] as const;
export type PluginSlotId = (typeof SLOT_IDS)[number];

export const SLOT_KINDS = [
${stringArray(contract.slots.map((slot) => slot.kind))}
] as const;

export const COMPONENT_IDS = [
${stringArray(contract.components.map((component) => component.id))}
] as const;
export type PluginComponentId = (typeof COMPONENT_IDS)[number];

export const RESERVED_SLOT_IDS = [
${stringArray(reservedSlots)}
] as const;

export const RESERVED_COMPONENT_IDS = [
${stringArray(reservedComponents)}
] as const;

export const PERMISSION_IDS = [
${stringArray(contract.permissions.map((permission) => permission.id))}
] as const;
export type PluginPermissionId = (typeof PERMISSION_IDS)[number];

export const PERMISSION_SCOPES = [
${stringArray(contract.permissions.map((permission) => permission.scope ?? 'none'))}
] as const;
export type PluginPermissionScope = (typeof PERMISSION_SCOPES)[number];

export const UNSCOPED_PERMISSION_IDS = [
${stringArray(contract.permissions.filter((permission) => !permission.scoped).map((permission) => permission.id))}
] as const;
export type PluginUnscopedPermission = (typeof UNSCOPED_PERMISSION_IDS)[number];

export const SCOPED_PERMISSION_IDS = [
${stringArray(contract.permissions.filter((permission) => permission.scoped).map((permission) => permission.id))}
] as const;
export type PluginScopedPermissionBase = (typeof SCOPED_PERMISSION_IDS)[number];

export const WILDCARD_PERMISSIONS = [
${stringArray(contract.permissions.filter((permission) => permission.wildcard === true).map((permission) => permission.id))}
] as const;

export const RESERVED_PERMISSION_IDS = [
${stringArray(reservedPermissions)}
] as const;

export const EVENT_NAMES = [
${stringArray(contract.events.map((event) => event.name))}
] as const;
export type PluginEventName = (typeof EVENT_NAMES)[number];

export const RPC_METHODS = [
${stringArray(rpcMethods)}
] as const;
export type PluginRpcMethod = (typeof RPC_METHODS)[number];

export const UI_ICON_IDS = [
${stringArray(contract.uiIcons, '  ')}
] as const;
export type PluginUiIconId = (typeof UI_ICON_IDS)[number];

export const PLUGIN_LIMITS = ${JSON.stringify(limits, null, 2)} as const;

export const PLUGIN_UI_LIMITS = ${JSON.stringify(uiLimits, null, 2)} as const;
`;

const rustPath = join(root, 'src-tauri', 'src', 'plugins', 'contract_generated.rs');
const sdkPath = join(root, 'packages', 'plugin-sdk', 'src', 'contract.generated.ts');

// The manifest schema mirrors the Rust validator for editors and CI. It is
// hand-written, so this guard keeps it from drifting from the contract.
function checkManifestSchema() {
  const schemaPath = join(root, 'data', 'plugin-manifest.schema.json');
  let schema;
  try {
    schema = JSON.parse(readFileSync(schemaPath, 'utf8'));
  } catch (error) {
    fail(`cannot read data/plugin-manifest.schema.json: ${error.message}`);
  }
  const required = schema.required ?? [];
  if (!required.includes('runtime')) fail('schema: `runtime` must be required');
  const runtime = schema.properties?.runtime ?? {};
  if (!(runtime.required ?? []).includes('ui')) fail('schema: `runtime.ui` must be required');
  const pattern = schema.properties?.permissions?.items?.pattern;
  if (typeof pattern !== 'string') fail('schema: permissions.items.pattern is missing');
  const inner = pattern.replace(/^\^/, '').replace(/\$$/, '').replace(/^\(/, '').replace(/\)$/, '');
  const schemaPermissions = new Set(
    inner.split('|').map((arm) => arm.split(/[:\[]/)[0].replace(/\\/g, '')),
  );
  const expectedPermissions = new Set(permissionIds);
  for (const id of expectedPermissions) {
    if (!schemaPermissions.has(id)) fail(`schema: permission \`${id}\` is missing from the pattern`);
  }
  for (const id of schemaPermissions) {
    if (reservedPermissions.includes(id)) {
      fail(`schema: reserved permission \`${id}\` must be rejected by the pattern`);
    }
    if (!expectedPermissions.has(id)) fail(`schema: permission \`${id}\` is not in the contract`);
  }
  const action = schema.$defs?.action;
  if (!action || !Array.isArray(action.oneOf)) {
    fail('schema: $defs.action must be a oneOf with one branch per action kind');
  }
  const actionKinds = (action.oneOf ?? []).map((branch) => branch.properties?.kind?.const).sort();
  const expectedKinds = [...ACTION_KINDS].sort();
  if (JSON.stringify(actionKinds) !== JSON.stringify(expectedKinds)) {
    fail(`schema: action kinds diverge (${actionKinds.join(', ')})`);
  }
  for (const branch of action.oneOf ?? []) {
    const kind = branch.properties?.kind?.const;
    const needs = ACTION_REQUIRED[kind] ?? [];
    for (const field of needs) {
      if (!(branch.required ?? []).includes(field)) {
        fail(`schema: action kind \`${kind}\` must require \`${field}\``);
      }
    }
  }
  const permissionMode = schema.$defs?.agentTemplate?.properties?.permissionMode?.enum;
  if (JSON.stringify(permissionMode) !== JSON.stringify(AGENT_PERMISSION_MODES)) {
    fail('schema: agentTemplate.permissionMode enum diverges from the validator');
  }
  const templateCapabilityKeys = [
    'web_search',
    'webSearch',
    'file_access',
    'fileAccess',
    'code_execution',
    'codeExecution',
    'shell_execution',
    'shellExecution',
    'delegation',
    'automation',
    'shared_memory',
    'sharedMemory',
    'skills_write',
    'skillsWrite',
    'create_agents',
    'createAgents',
    'computer_use',
    'computerUse',
    'screen_capture',
    'screenCapture',
    'browser_use',
    'browserUse',
    'docker_execution',
    'dockerExecution',
    'skills',
    'tools',
    'mcp_servers',
    'mcpServers',
    'composio',
  ];
  const capabilities = schema.$defs?.agentTemplate?.properties?.capabilities;
  if (!capabilities || capabilities.type !== 'object' || capabilities.additionalProperties !== false) {
    fail('schema: agentTemplate.capabilities must be a closed object');
  }
  for (const key of templateCapabilityKeys) {
    if (!(key in (capabilities.properties ?? {}))) {
      fail(`schema: agentTemplate.capabilities is missing \`${key}\``);
    }
  }
  if (Object.keys(capabilities.properties ?? {}).length !== templateCapabilityKeys.length) {
    fail('schema: agentTemplate.capabilities contains an unknown key');
  }
  const versionPattern = schema.properties?.version?.pattern;
  if (typeof versionPattern !== 'string') fail('schema: version pattern is missing');
  let versionRegex;
  try {
    versionRegex = new RegExp(versionPattern);
  } catch (error) {
    fail(`schema: version pattern is invalid: ${error.message}`);
  }
  for (const version of ['0.1.0', '1.2.3-rc.1', '1.2.3+build.7', '1.2.3-beta.2+meta']) {
    if (!versionRegex.test(version)) fail(`schema: version pattern must accept \`${version}\``);
  }
  for (const version of ['01.2.3', '1.2.3-', '1.2.3-01', 'v1.2.3', '1.2']) {
    if (versionRegex.test(version)) fail(`schema: version pattern must reject \`${version}\``);
  }
  const runtimeProps = runtime.properties ?? {};
  const entryType = runtimeProps.entry?.type;
  const entryTypes = Array.isArray(entryType) ? entryType : [entryType];
  if (!entryTypes.includes('string') || !entryTypes.includes('null')) {
    fail('schema: runtime.entry must accept string or null (Rust Option<String>)');
  }
  const backendType = runtimeProps.backend?.type;
  const backendTypes = Array.isArray(backendType) ? backendType : [backendType];
  if (!backendTypes.includes('object') || !backendTypes.includes('null')) {
    fail('schema: runtime.backend must accept object or null (Rust Option<PluginBackend>)');
  }
  const requiresAnyOf = (definition, fields, label) => {
    const branches = definition?.anyOf ?? definition?.oneOf ?? [];
    if (!Array.isArray(branches) || branches.length === 0) {
      fail(`schema: ${label} must declare anyOf/oneOf for ${fields.join('|')}`);
    }
    for (const field of fields) {
      if (!branches.some((branch) => (branch.required ?? []).includes(field))) {
        fail(`schema: ${label} must allow requiring \`${field}\``);
      }
    }
  };
  const rejectRequired = (definition, fields, label) => {
    for (const field of fields) {
      if ((definition?.required ?? []).includes(field)) {
        fail(`schema: ${label} must not require \`${field}\` unconditionally`);
      }
    }
  };
  for (const name of ['view', 'settingsTab', 'sidebarTab', 'artifactViewer']) {
    const definition = schema.$defs?.[name];
    if (!definition) fail(`schema: $defs.${name} is missing`);
    requiresAnyOf(definition, ['entry', 'component'], name);
    rejectRequired(definition, ['entry', 'component'], name);
  }
  const slotDefinition = schema.$defs?.slot;
  if (!slotDefinition) fail('schema: $defs.slot is missing');
  requiresAnyOf(slotDefinition, ['entry', 'component', 'action'], 'slot');
  rejectRequired(slotDefinition, ['entry', 'component', 'action'], 'slot');
  const openExternal = (action.oneOf ?? []).find(
    (branch) => branch.properties?.kind?.const === 'openExternal',
  );
  const urlPattern = openExternal?.properties?.url?.pattern;
  if (typeof urlPattern !== 'string') {
    fail('schema: openExternal.url pattern is missing');
  }
  let urlRegex;
  try {
    urlRegex = new RegExp(urlPattern);
  } catch (error) {
    fail(`schema: openExternal.url pattern is invalid: ${error.message}`);
  }
  for (const url of ['https://example.com/a', 'http://example.com/a']) {
    if (!urlRegex.test(url)) fail(`schema: openExternal.url must accept \`${url}\``);
  }
  for (const url of ['ftp://example.com', 'javascript:alert(1)', 'file:///etc/passwd']) {
    if (urlRegex.test(url)) fail(`schema: openExternal.url must reject \`${url}\``);
  }
  const idPattern = schema.properties?.id?.pattern;
  if (typeof idPattern !== 'string') fail('schema: id pattern is missing');
  let idRegex;
  try {
    idRegex = new RegExp(idPattern);
  } catch (error) {
    fail(`schema: id pattern is invalid: ${error.message}`);
  }
  for (const id of [
    'com.acme.notes',
    'com.acme.github',
    'com.acme.com10',
    'my_plugin.name',
    'com.acme.my-plugin',
    'a_b.c',
  ]) {
    if (!idRegex.test(id)) fail(`schema: id pattern must accept \`${id}\` (matches Rust)`);
  }
  for (const id of [
    'zylara.github',
    'com.zylara.foo',
    'app.zylara.foo',
    'github',
    'Com.Acme',
    'a..b',
    'com.con',
    'com.acme.com1',
    'com.acme.lpt9',
    'a',
    'com.',
    '.com',
    'com..acme',
    'com.acme_',
    '_com.acme',
    'a_b',
    'com/acme',
    'com.acme ',
  ]) {
    if (idRegex.test(id)) fail(`schema: id pattern must reject \`${id}\` (matches Rust)`);
  }
  let permissionRegex;
  try {
    permissionRegex = new RegExp(pattern);
  } catch (error) {
    fail(`schema: permissions pattern is invalid: ${error.message}`);
  }
  for (const permission of ['ui.slot', 'ui.override', 'fs.read', 'fs.write', 'net', 'events']) {
    if (permissionRegex.test(permission)) {
      fail(`schema: scoped permission base \`${permission}\` must not match bare`);
    }
  }
  for (const permission of [
    'ui.slot:chat.composer.toolbar',
    'ui.override:chat.welcome',
    'fs.read:C:/work/**',
    'fs.write:C:/work/**',
    'net:api.example.com',
    'events:chat',
    'storage',
  ]) {
    if (!permissionRegex.test(permission)) {
      fail(`schema: permission pattern must accept \`${permission}\``);
    }
  }
}

checkManifestSchema();

if (process.argv.includes('--check')) {
  const stale = [rustPath, sdkPath].filter((path) => {
    try {
      return readFileSync(path, 'utf8') !== (path === rustPath ? rust : sdk);
    } catch {
      return true;
    }
  });
  if (stale.length > 0) {
    fail(`generated files are stale: ${stale.join(', ')} — run pnpm plugin:contract`);
  }
  console.log('plugin-contract: contract, schema and mirrors are in sync');
  process.exit(0);
}

mkdirSync(dirname(rustPath), { recursive: true });
mkdirSync(dirname(sdkPath), { recursive: true });
writeFileSync(rustPath, rust, 'utf8');
writeFileSync(sdkPath, sdk, 'utf8');
console.log(`plugin-contract: wrote ${rustPath}`);
console.log(`plugin-contract: wrote ${sdkPath}`);
