#!/usr/bin/env node
/**
 * Shared `.zplugin` package format helpers: safe ZIP reading, path/id/semver
 * validation, manifest checks, package signatures and registry helpers.
 *
 * Mirrors the Rust implementation in `src-tauri/src/plugins/{manifest,package,
 * permissions,signature}.rs`. Everything is validated before inflating, so a
 * malicious archive cannot exhaust memory or escape the package root.
 */
import {
  createHash,
  createPrivateKey,
  createPublicKey,
  sign as cryptoSign,
  verify as cryptoVerify,
} from 'node:crypto';
import { readFileSync } from 'node:fs';
import { isIP, isIPv6 } from 'node:net';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateRawSync } from 'node:zlib';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const contract = JSON.parse(
  readFileSync(join(root, 'data', 'plugin-contract.json'), 'utf8'),
);
export const manifestSchema = JSON.parse(
  readFileSync(join(root, 'data', 'plugin-manifest.schema.json'), 'utf8'),
);
export const LIMITS = contract.limits;
export const SIGNATURE_PATH = 'META-INF/signature.json';
export const MANIFEST_PATH = 'manifest.json';
export const RESERVED_PERMISSIONS = new Set(contract.reservedPermissions ?? []);
export const RESERVED_SLOTS = new Set(contract.reservedSlots ?? []);
export const RESERVED_COMPONENTS = new Set(contract.reservedComponents ?? []);
export const PERMISSION_SPECS = new Map(
  (contract.permissions ?? []).map((entry) => [entry.id, entry]),
);

const WINDOWS_RESERVED = new Set([
  'CON',
  'PRN',
  'AUX',
  'NUL',
  ...Array.from({ length: 9 }, (_, index) => `COM${index + 1}`),
  ...Array.from({ length: 9 }, (_, index) => `LPT${index + 1}`),
]);
const WINDOWS_DEVICE_NAMES = new Set(
  [...WINDOWS_RESERVED].map((name) => name.toLowerCase()),
);
const RESERVED_ID_PREFIXES = [
  'zylara',
  'core',
  'app',
  'system',
  'builtin',
  'official',
  'tauri',
  'com.zylara',
  'app.zylara',
];
const SIGNATURE_SCHEMA_VERSION = 1;

export function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

/** Mirrors `validate_plugin_id` in `src-tauri/src/plugins/manifest.rs`. */
export function validatePluginId(id) {
  if (typeof id !== 'string') throw new Error('plugin id must be a string');
  const length = [...id].length;
  if (length > 128) throw new Error('plugin id is longer than 128 characters');
  if (id.split(/[.-]/).length < 2) {
    throw new Error(
      `plugin id \`${id}\` must have at least two segments (reverse-domain or publisher.name)`,
    );
  }
  if (!/^[a-z0-9._-]+$/.test(id)) {
    throw new Error(
      `plugin id \`${id}\` must be lowercase ASCII (letters, digits, \`.\`, \`-\`, \`_\`)`,
    );
  }
  if (/^[._-]|[._-]$/.test(id) || id.includes('..')) {
    throw new Error(`plugin id \`${id}\` has an invalid separator`);
  }
  if (
    RESERVED_ID_PREFIXES.some(
      (prefix) => id === prefix || id.startsWith(`${prefix}.`),
    )
  ) {
    throw new Error(`plugin id \`${id}\` uses a reserved namespace`);
  }
  if (id.split(/[._-]/).some((segment) => WINDOWS_DEVICE_NAMES.has(segment))) {
    throw new Error(`plugin id \`${id}\` uses a segment reserved by Windows`);
  }
  return id;
}

/** Mirrors `validate_publisher_id` in `src-tauri/src/plugins/manifest.rs`. */
export function validatePublisherId(id) {
  if (
    typeof id !== 'string' ||
    id.length === 0 ||
    [...id].length > 64 ||
    !/^[A-Za-z0-9._-]+$/.test(id)
  ) {
    throw new Error(`publisher.id \`${id}\` is invalid`);
  }
  return id;
}

/** Mirrors `validate_relative_path` (+ `validate_windows_name`) in Rust. */
export function validateRelativePath(path) {
  if (typeof path !== 'string') throw new Error('path must be a string');
  const length = [...path].length;
  if (length === 0 || length > 240) {
    throw new Error(`path \`${path}\` must have 1..=240 characters`);
  }
  if (path.startsWith('/') || path.startsWith('\\') || path.includes('\0')) {
    throw new Error(`path \`${path}\` must be relative`);
  }
  if (path.includes('\\')) {
    throw new Error(`path \`${path}\` must use \`/\` separators`);
  }
  if (path.includes(':')) {
    throw new Error(`path \`${path}\` must not contain a drive or alternate stream`);
  }
  let sawComponent = false;
  for (const component of path.split('/')) {
    if (!component || component === '.' || component === '..') {
      throw new Error(`path \`${path}\` contains an invalid component`);
    }
    if (component.endsWith('.') || component.endsWith(' ')) {
      throw new Error(`path \`${path}\` has a Windows-unsafe trailing dot/space`);
    }
    if (/\p{Cc}/u.test(component)) {
      throw new Error(`path \`${path}\` contains control characters`);
    }
    const stem = component.split('.')[0].toUpperCase();
    if (WINDOWS_RESERVED.has(stem)) {
      throw new Error(`path \`${path}\`: \`${component}\` is a reserved Windows name`);
    }
    sawComponent = true;
  }
  if (!sawComponent) throw new Error(`path \`${path}\` is empty`);
  return path;
}

const SEMVER_PATTERN =
  /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(?:-((?:0|[1-9][0-9]*|[0-9]*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9][0-9]*|[0-9]*[A-Za-z-][0-9A-Za-z-]*))*))?(?:\+([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/;

/** Canonical SemVer 2.0.0, matching `manifest::parse_semver` and the JSON schema. */
export function parseSemver(value) {
  if (typeof value !== 'string' || !value || value.trim() !== value) {
    throw new Error('invalid semantic version');
  }
  const match = SEMVER_PATTERN.exec(value);
  if (!match) {
    throw new Error(
      `invalid semantic version \`${value}\` (expected MAJOR.MINOR.PATCH[-prerelease][+build])`,
    );
  }
  const parts = [match[1], match[2], match[3]].map((part) => {
    const parsed = Number(part);
    if (!Number.isSafeInteger(parsed)) throw new Error(`\`${part}\` is too large`);
    return parsed;
  });
  return { major: parts[0], minor: parts[1], patch: parts[2] };
}

export function validateEngineRange(range) {
  if (typeof range !== 'string') throw new Error('engines.zylara must be a string');
  for (const token of range.trim().split(/\s+/).filter(Boolean)) {
    const constraint = token.replace(/^[><=^~]+/, '');
    if (!constraint) throw new Error(`empty constraint in \`${range}\``);
    if (constraint !== '*') {
      try {
        parseSemver(constraint);
      } catch {
        throw new Error(`\`${token}\` is not a valid constraint`);
      }
    }
  }
  return range;
}

/** Smallest app version implied by `engines.zylara` (`*`/empty → `0.1.0`). */
export function minAppVersion(range) {
  const text = typeof range === 'string' ? range.trim() : '';
  if (!text || text === '*') return '0.1.0';
  validateEngineRange(text);
  let minimum = null;
  for (const token of text.split(/\s+/).filter(Boolean)) {
    if (token === '*') continue;
    const match = /^(>=|<=|>|<|=|\^|~)?(.+)$/.exec(token);
    if (!match) continue;
    const operator = match[1] ?? '';
    const versionText = match[2];
    if (operator === '<' || operator === '<=') continue;
    const version = parseSemver(versionText);
    if (!minimum || compareSemver(version, minimum) > 0) minimum = version;
  }
  if (!minimum) return '0.1.0';
  return `${minimum.major}.${minimum.minor}.${minimum.patch}`;
}

function compareSemver(left, right) {
  if (left.major !== right.major) return left.major - right.major;
  if (left.minor !== right.minor) return left.minor - right.minor;
  return left.patch - right.patch;
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function validatePathScope(base, scope) {
  const normalized = scope.replace(/\\/g, '/');
  const absolute =
    normalized.startsWith('/') ||
    (normalized.length > 2 && normalized[1] === ':' && normalized[2] === '/');
  if (!absolute) {
    throw new Error(`\`${base}:${scope}\` must be an absolute path`);
  }
  if (normalized.split('/').some((segment) => segment === '..' || segment === '.')) {
    throw new Error(`\`${base}:${scope}\` must not contain \`..\``);
  }
  const rest = normalized.startsWith('/')
    ? normalized.replace(/^\/+/, '')
    : normalized.slice(3);
  const segmentCount = rest.split('/').filter((part) => part.length > 0).length;
  if (
    segmentCount === 0 ||
    (segmentCount === 1 && /[*?[{]/.test(rest))
  ) {
    throw new Error(`\`${base}:${scope}\` must point at a directory, not the root`);
  }
  const parts = rest.split('/');
  for (let index = 0; index < parts.length; index += 1) {
    const part = parts[index];
    if (/[*?[{]/.test(part) && index < parts.length - 1) {
      throw new Error(
        `\`${base}:${scope}\` may only use a glob in the last segment`,
      );
    }
  }
}

function validatePermissionScope(base, scope, spec) {
  const trimmed = scope.trim();
  if (!trimmed) throw new Error(`\`${base}:\` needs a scope`);
  if (trimmed === '*') {
    if (spec.wildcard === true) return;
    throw new Error(`\`${base}:*\` is not allowed; declare the scope explicitly`);
  }
  if (spec.wildcard === true && trimmed.includes('*')) {
    const subdomainFamily =
      spec.scope === 'host' &&
      trimmed.startsWith('*.') &&
      !trimmed.slice(2).includes('*');
    if (!subdomainFamily) {
      throw new Error(
        `\`${base}:${trimmed}\` wildcards are only allowed as \`${base}:*\``,
      );
    }
  }
  switch (spec.scope ?? 'none') {
    case 'id': {
      let known = false;
      if (base === 'ui.slot') {
        known =
          (contract.slots ?? []).some((slot) => slot.id === trimmed) &&
          !RESERVED_SLOTS.has(trimmed);
      } else if (base === 'ui.override') {
        known =
          (contract.components ?? []).some((component) => component.id === trimmed) &&
          !RESERVED_COMPONENTS.has(trimmed);
      }
      if (!known) {
        throw new Error(
          `\`${trimmed}\` is not a declared, non-reserved ${base} id`,
        );
      }
      return;
    }
    case 'host': {
      const wildcard = trimmed.startsWith('*.');
      const raw = wildcard ? trimmed.slice(2) : trimmed;
      if (
        !raw ||
        raw.length > 253 ||
        /[/\\ @#?*]/.test(raw) ||
        raw.startsWith('.') ||
        raw.endsWith('.') ||
        raw.includes('..')
      ) {
        throw new Error(`\`${base}:${scope}\` is not a valid host`);
      }
      let host = raw;
      if (raw.startsWith('[') && raw.endsWith(']')) {
        host = raw.slice(1, -1);
        if (!isIPv6(host)) {
          throw new Error(`\`${base}:${scope}\` is not a valid host`);
        }
      } else if (raw.includes(':')) {
        if (!isIPv6(raw)) {
          throw new Error(`\`${base}:${scope}\` is not a valid host`);
        }
      } else if (!/^[A-Za-z0-9._-]+$/.test(raw)) {
        throw new Error(`\`${base}:${scope}\` is not a valid host`);
      }
      if (wildcard && isIP(host)) {
        throw new Error(`\`${base}:${scope}\` cannot wildcard an IP address`);
      }
      return;
    }
    case 'path':
      validatePathScope(base, trimmed);
      return;
    case 'event': {
      if (!(contract.events ?? []).some((event) => event.scope === trimmed)) {
        throw new Error(`\`${trimmed}\` is not a declared event scope`);
      }
      return;
    }
    default:
      throw new Error(`\`${base}\` has no declared scope kind`);
  }
}

/** Mirrors `permissions::validate_declared` + manifest permission checks. */
export function validatePermission(permission, { trustedUi = false } = {}) {
  if (typeof permission !== 'string' || !permission) {
    throw new Error('permission must be a non-empty string');
  }
  const separator = permission.indexOf(':');
  const base = separator < 0 ? permission : permission.slice(0, separator);
  const scope = separator < 0 ? undefined : permission.slice(separator + 1);
  if (RESERVED_PERMISSIONS.has(base)) {
    throw new Error(
      `PLUGIN_PERMISSION_RESERVED: permission \`${permission}\` is not implemented by this host`,
    );
  }
  const spec = PERMISSION_SPECS.get(base);
  if (!spec) throw new Error(`unknown permission \`${permission}\``);
  if (spec.scoped) {
    if (scope === undefined) {
      throw new Error(
        `scoped permission \`${permission}\` requires a scope (\`${permission}:...\`)`,
      );
    }
    validatePermissionScope(base, scope, spec);
  } else if (scope !== undefined) {
    throw new Error(`permission \`${permission}\` does not accept a scope`);
  }
  if (spec.trustedOnly && !trustedUi) {
    throw new Error(`permission \`${permission}\` requires the trusted runtime`);
  }
  return permission;
}

function resolveSchemaRef(rootSchema, ref) {
  if (typeof ref !== 'string' || !ref.startsWith('#/')) {
    throw new Error(`unsupported schema ref \`${ref}\``);
  }
  let current = rootSchema;
  for (const rawPart of ref.slice(2).split('/')) {
    const part = rawPart.replaceAll('~1', '/').replaceAll('~0', '~');
    if (!current || typeof current !== 'object' || !(part in current)) {
      throw new Error(`unresolved schema ref \`${ref}\``);
    }
    current = current[part];
  }
  return current;
}

function schemaError(path, message) {
  return new Error(`${path}: ${message}`);
}

function typeMatches(value, type) {
  switch (type) {
    case 'object':
      return isPlainObject(value);
    case 'array':
      return Array.isArray(value);
    case 'string':
      return typeof value === 'string';
    case 'boolean':
      return typeof value === 'boolean';
    case 'number':
      return typeof value === 'number' && Number.isFinite(value);
    case 'integer':
      return typeof value === 'number' && Number.isInteger(value);
    case 'null':
      return value === null;
    default:
      return false;
  }
}

function validateSchema(value, schema, path, rootSchema) {
  if (schema === undefined || schema === true) return;
  if (schema === false) throw schemaError(path, 'is not allowed');
  if (schema.$ref) {
    validateSchema(value, resolveSchemaRef(rootSchema, schema.$ref), path, rootSchema);
    return;
  }
  if (schema.if) {
    let matched = true;
    try {
      validateSchema(value, schema.if, path, rootSchema);
    } catch {
      matched = false;
    }
    if (matched && schema.then) validateSchema(value, schema.then, path, rootSchema);
    if (!matched && schema.else) validateSchema(value, schema.else, path, rootSchema);
  }
  if (schema.not) {
    let matched = true;
    try {
      validateSchema(value, schema.not, path, rootSchema);
    } catch {
      matched = false;
    }
    if (matched) throw schemaError(path, 'must not match the forbidden schema');
  }
  for (const part of schema.allOf ?? []) {
    validateSchema(value, part, path, rootSchema);
  }
  if (schema.anyOf) {
    let matched = false;
    for (const part of schema.anyOf) {
      try {
        validateSchema(value, part, path, rootSchema);
        matched = true;
        break;
      } catch {
        // try next branch
      }
    }
    if (!matched) throw schemaError(path, 'does not match any allowed shape');
  }
  if (schema.oneOf) {
    let matches = 0;
    for (const part of schema.oneOf) {
      try {
        validateSchema(value, part, path, rootSchema);
        matches += 1;
      } catch {
        // try next branch
      }
    }
    if (matches !== 1) {
      throw schemaError(path, `must match exactly one allowed shape (matched ${matches})`);
    }
  }
  if (schema.type !== undefined) {
    const types = Array.isArray(schema.type) ? schema.type : [schema.type];
    if (!types.some((type) => typeMatches(value, type))) {
      throw schemaError(path, `must be ${types.join(' or ')}`);
    }
  }
  if (Object.prototype.hasOwnProperty.call(schema, 'const')) {
    if (canonicalJson(value) !== canonicalJson(schema.const)) {
      throw schemaError(path, `must equal ${JSON.stringify(schema.const)}`);
    }
  }
  if (Array.isArray(schema.enum)) {
    const encoded = canonicalJson(value);
    if (!schema.enum.some((entry) => canonicalJson(entry) === encoded)) {
      throw schemaError(path, `must be one of ${schema.enum.map((entry) => JSON.stringify(entry)).join(', ')}`);
    }
  }
  if (typeof value === 'string') {
    const length = [...value].length;
    if (schema.minLength !== undefined && length < schema.minLength) {
      throw schemaError(path, `must have at least ${schema.minLength} characters`);
    }
    if (schema.maxLength !== undefined && length > schema.maxLength) {
      throw schemaError(path, `must have at most ${schema.maxLength} characters`);
    }
    if (schema.pattern !== undefined && !new RegExp(schema.pattern).test(value)) {
      throw schemaError(path, `does not match ${schema.pattern}`);
    }
    if (schema.format === 'uri') {
      try {
        const parsed = new URL(value);
        if (!parsed.protocol) throw new Error('missing scheme');
      } catch {
        throw schemaError(path, 'must be a valid URI');
      }
    }
  }
  if (typeof value === 'number') {
    if (schema.minimum !== undefined && value < schema.minimum) {
      throw schemaError(path, `must be >= ${schema.minimum}`);
    }
    if (schema.maximum !== undefined && value > schema.maximum) {
      throw schemaError(path, `must be <= ${schema.maximum}`);
    }
  }
  if (Array.isArray(value)) {
    if (schema.minItems !== undefined && value.length < schema.minItems) {
      throw schemaError(path, `must have at least ${schema.minItems} items`);
    }
    if (schema.maxItems !== undefined && value.length > schema.maxItems) {
      throw schemaError(path, `must have at most ${schema.maxItems} items`);
    }
    if (schema.uniqueItems) {
      const seen = new Set();
      for (const item of value) {
        const key = canonicalJson(item);
        if (seen.has(key)) throw schemaError(path, 'must not contain duplicate items');
        seen.add(key);
      }
    }
    if (schema.items !== undefined) {
      value.forEach((item, index) =>
        validateSchema(item, schema.items, `${path}[${index}]`, rootSchema),
      );
    }
  }
  if (isPlainObject(value)) {
    const keys = Object.keys(value);
    if (schema.minProperties !== undefined && keys.length < schema.minProperties) {
      throw schemaError(path, `must have at least ${schema.minProperties} properties`);
    }
    if (schema.maxProperties !== undefined && keys.length > schema.maxProperties) {
      throw schemaError(path, `must have at most ${schema.maxProperties} properties`);
    }
    if (schema.propertyNames !== undefined) {
      for (const key of keys) {
        validateSchema(key, schema.propertyNames, `${path}.${key}`, rootSchema);
      }
    }
    for (const required of schema.required ?? []) {
      if (!Object.prototype.hasOwnProperty.call(value, required)) {
        throw schemaError(path, `is missing required property \`${required}\``);
      }
    }
    const properties = schema.properties ?? {};
    for (const [key, propertySchema] of Object.entries(properties)) {
      if (Object.prototype.hasOwnProperty.call(value, key)) {
        validateSchema(value[key], propertySchema, `${path}.${key}`, rootSchema);
      }
    }
    if (schema.additionalProperties !== undefined) {
      for (const key of keys) {
        if (key in properties) continue;
        if (schema.additionalProperties === false) {
          throw schemaError(path, `has unexpected property \`${key}\``);
        }
        validateSchema(
          value[key],
          schema.additionalProperties,
          `${path}.${key}`,
          rootSchema,
        );
      }
    }
  }
}

const LAYOUT_IDS = new Set(contract.layouts ?? ['chat', 'code', 'agent']);
const UI_ICONS = new Set(contract.uiIcons ?? []);
const UI_LIMITS = contract.uiLimits ?? {};
const SLOT_SPECS = new Map((contract.slots ?? []).map((slot) => [slot.id, slot]));
const COMPONENT_SPECS = new Map((contract.components ?? []).map((component) => [component.id, component]));
const CONTRIBUTION_ID_PATTERN = /^[a-z][a-z0-9-]{0,63}$/;

function validateContributionId(id, what) {
  if (typeof id !== 'string' || !CONTRIBUTION_ID_PATTERN.test(id)) {
    throw new Error(`${what} id \`${id}\` is invalid`);
  }
}

function validateContributionIcon(icon, what) {
  if (typeof icon !== 'string' || !icon) return;
  if (!UI_ICONS.has(icon)) throw new Error(`${what} uses icon \`${icon}\` not in the host allowlist`);
}

function validateLayouts(layouts, what, { requireNonEmpty = false } = {}) {
  if (layouts === undefined) {
    if (requireNonEmpty) throw new Error(`${what} requires explicit \`layouts\``);
    return;
  }
  if (!Array.isArray(layouts)) throw new Error(`${what} layouts must be an array`);
  if (requireNonEmpty && layouts.length === 0) {
    throw new Error(`${what} requires at least one layout`);
  }
  for (const layout of layouts) {
    if (!LAYOUT_IDS.has(layout)) throw new Error(`${what} has invalid layout \`${layout}\``);
  }
}

function validatePluginContributes(manifest, permissions, trustedUi) {
  const contributes = manifest.contributes ?? {};
  const ui = contributes.ui ?? {};
  const has = (permission) => permissions.has(permission);
  const require = (permission, what) => {
    if (!has(permission)) throw new Error(`${what} requires the \`${permission}\` permission`);
  };
  const apiVersion = manifest.apiVersion;
  const mode = trustedUi ? 'trusted' : manifest.runtime.ui === 'sandbox' ? 'sandbox' : 'declarative';

  const slots = ui.slots ?? [];
  const slotLimit = Math.min(64, UI_LIMITS.slotEntriesPerPlugin ?? 64);
  if (slots.length > slotLimit) throw new Error('too many slot contributions');
  for (const slot of slots) {
    const spec = SLOT_SPECS.get(slot.slot);
    if (!spec) throw new Error(`unknown slot \`${slot.slot}\``);
    if (RESERVED_SLOTS.has(slot.slot)) {
      throw new Error(`PLUGIN_SURFACE_RESERVED: slot \`${slot.slot}\` is not available`);
    }
    if (!(spec.modes ?? []).includes(mode)) {
      throw new Error(`slot \`${slot.slot}\` does not accept \`${mode}\` contributions`);
    }
    require(`ui.slot:${slot.slot}`, `slot \`${slot.slot}\``);
    if (slot.id !== undefined) validateContributionId(slot.id, 'slot entry');
    if (slot.entry !== undefined) validateRelativePath(slot.entry);
    if (slot.component !== undefined) {
      if (!trustedUi) {
        throw new Error(`slot \`${slot.slot}\` declares \`component\` outside the trusted runtime`);
      }
      if (!/^[A-Za-z_][A-Za-z0-9_.-]{0,63}$/.test(slot.component)) {
        throw new Error(`slot component name \`${slot.component}\` is invalid`);
      }
    }
    validateLayouts(slot.layouts, `slot ${slot.slot}`);
    if (slot.layouts?.some((layout) => !(spec.layouts ?? []).includes(layout))) {
      throw new Error(`slot \`${slot.slot}\` uses a layout outside its contract`);
    }
    if (spec.kind === 'keyed' && typeof slot.key !== 'string') {
      throw new Error(`keyed slot \`${slot.slot}\` requires \`key\``);
    }
  }

  const views = ui.views ?? [];
  if (views.length > 0) require('ui.view', 'ui.views');
  if (views.length > Math.min(32, UI_LIMITS.pagesPerPlugin ?? 16)) {
    throw new Error('too many view contributions');
  }
  const viewIds = new Set();
  for (const view of views) {
    validateContributionId(view.id, 'view');
    if (viewIds.has(view.id)) throw new Error(`duplicate view id \`${view.id}\``);
    viewIds.add(view.id);
    if (apiVersion === 2 && (!Array.isArray(view.layouts) || view.layouts.length === 0)) {
      throw new Error(`view \`${view.id}\` requires \`layouts\` in apiVersion 2`);
    }
    validateLayouts(view.layouts, `view ${view.id}`);
    if (view.entry !== undefined) validateRelativePath(view.entry);
    if (view.component !== undefined) {
      if (!trustedUi) {
        throw new Error(`view \`${view.id}\` declares \`component\` outside the trusted runtime`);
      }
      if (!/^[A-Za-z_][A-Za-z0-9_.-]{0,63}$/.test(view.component)) {
        throw new Error(`view component name \`${view.component}\` is invalid`);
      }
    }
    validateContributionIcon(view.icon, `view ${view.id}`);
  }

  const nav = ui.nav ?? [];
  if (nav.length > 0) require('ui.nav', 'ui.nav');
  if (nav.length > (UI_LIMITS.navEntriesPerPlugin ?? 16)) throw new Error('too many nav contributions');
  const navIds = new Set();
  const hostPages = new Set(contract.hostPages ?? []);
  for (const entry of nav) {
    validateContributionId(entry.id, 'nav');
    if (navIds.has(entry.id)) throw new Error(`duplicate nav id \`${entry.id}\``);
    navIds.add(entry.id);
    if (!entry.icon || typeof entry.icon !== 'string') throw new Error(`nav \`${entry.id}\` needs an icon`);
    validateContributionIcon(entry.icon, `nav ${entry.id}`);
    validateLayouts(entry.layouts, `nav ${entry.id}`);
    if (entry.page !== undefined && !viewIds.has(entry.page) && !hostPages.has(entry.page)) {
      throw new Error(`nav \`${entry.id}\` references unknown page \`${entry.page}\``);
    }
  }

  const panels = ui.panels ?? [];
  if (panels.length > 0) require('ui.panel', 'ui.panels');
  if (panels.length > (UI_LIMITS.panelTabsPerPlugin ?? 16)) throw new Error('too many panel contributions');
  const panelIds = new Set();
  for (const panel of panels) {
    validateContributionId(panel.id, 'panel');
    if (panelIds.has(panel.id)) throw new Error(`duplicate panel id \`${panel.id}\``);
    panelIds.add(panel.id);
    if (panel.dock !== undefined && panel.dock !== 'right') {
      throw new Error(`panel \`${panel.id}\` has unsupported dock \`${panel.dock}\``);
    }
    validateLayouts(panel.layouts, `panel ${panel.id}`);
    if (panel.entry !== undefined) validateRelativePath(panel.entry);
    if (panel.component !== undefined) {
      if (!trustedUi) {
        throw new Error(`panel \`${panel.id}\` declares \`component\` outside the trusted runtime`);
      }
      if (!/^[A-Za-z_][A-Za-z0-9_.-]{0,63}$/.test(panel.component)) {
        throw new Error(`panel component name \`${panel.component}\` is invalid`);
      }
    }
    validateContributionIcon(panel.icon, `panel ${panel.id}`);
  }

  const commands = ui.commands ?? [];
  if (commands.length > 0) require('ui.command', 'ui.commands');
  if (commands.length > 64) throw new Error('too many command contributions');
  const commandIds = new Set();
  for (const command of commands) {
    validateContributionId(command.id, 'command');
    if (commandIds.has(command.id)) throw new Error(`duplicate command id \`${command.id}\``);
    commandIds.add(command.id);
    if (command.hotkey !== undefined) require('hotkeys', `command \`${command.id}\` hotkey`);
    validateContributionIcon(command.icon, `command ${command.id}`);
    if (command.action && ['execute', 'openExternal', 'closeOverlays'].includes(command.action.kind)) {
      if (command.action.kind === 'execute') require('commands', `command action \`execute\``);
    }
  }

  const settingsTabs = ui.settingsTabs ?? [];
  if (settingsTabs.length > 0) require('ui.settings', 'ui.settingsTabs');
  const settingsIds = new Set();
  for (const tab of settingsTabs) {
    validateContributionId(tab.id, 'settings tab');
    if (settingsIds.has(tab.id)) throw new Error(`duplicate settings tab id \`${tab.id}\``);
    settingsIds.add(tab.id);
    if (tab.entry !== undefined) validateRelativePath(tab.entry);
    if (tab.component !== undefined && !trustedUi) {
      throw new Error(`settings tab \`${tab.id}\` declares \`component\` outside the trusted runtime`);
    }
    validateContributionIcon(tab.icon, `settings tab ${tab.id}`);
  }

  const themes = ui.themes ?? [];
  if (themes.length > 0) require('ui.theme', 'ui.themes');
  const themeIds = new Set();
  for (const theme of themes) {
    validateContributionId(theme.id, 'theme');
    if (themeIds.has(theme.id)) throw new Error(`duplicate theme id \`${theme.id}\``);
    themeIds.add(theme.id);
  }

  const variants = ui.variants ?? [];
  if (variants.length > 0) require('ui.variant', 'ui.variants');
  if (variants.length > (UI_LIMITS.variantsPerPlugin ?? 32)) throw new Error('too many variant contributions');
  const variantKeys = new Set();
  for (const variant of variants) {
    validateContributionId(variant.id, 'variant');
    const component = COMPONENT_SPECS.get(variant.component);
    if (!component) throw new Error(`unknown component \`${variant.component}\``);
    if (!(component.variants ?? []).length) {
      throw new Error(`component \`${variant.component}\` does not accept variants`);
    }
    const key = `${variant.component}:${variant.id}`;
    if (variantKeys.has(key)) throw new Error(`duplicate variant \`${variant.id}\` for \`${variant.component}\``);
    variantKeys.add(key);
    validateLayouts(variant.layouts, `variant ${variant.id}`);
    for (const [recipeKey, value] of Object.entries(variant.recipe ?? {})) {
      const allowed = contract.styleRecipes?.[recipeKey];
      if (!Array.isArray(allowed)) throw new Error(`variant \`${variant.id}\` has unknown recipe key \`${recipeKey}\``);
      if (!allowed.includes(value)) {
        throw new Error(`variant \`${variant.id}\` has invalid value \`${value}\` for \`${recipeKey}\``);
      }
    }
  }

  const presets = ui.presets ?? [];
  if (presets.length > 0) require('ui.preset', 'ui.presets');
  if (presets.length > (UI_LIMITS.presetsPerPlugin ?? 8)) throw new Error('too many preset contributions');
  const presetIds = new Set();
  for (const preset of presets) {
    validateContributionId(preset.id, 'preset');
    if (presetIds.has(preset.id)) throw new Error(`duplicate preset id \`${preset.id}\``);
    presetIds.add(preset.id);
    validateLayouts(preset.layouts, `preset ${preset.id}`);
    if (typeof preset.css === 'string' && preset.css.trim()) {
      require('ui.css.global', `preset \`${preset.id}\` css`);
    }
  }

  const css = ui.css ?? [];
  if (css.length > 0) require('ui.css.global', 'ui.css');
  const cssIds = new Set();
  for (const entry of css) {
    validateContributionId(entry.id, 'css');
    if (cssIds.has(entry.id)) throw new Error(`duplicate css id \`${entry.id}\``);
    cssIds.add(entry.id);
    validateRelativePath(entry.file);
    validateLayouts(entry.layouts, `css ${entry.id}`);
  }

  const genui = ui.genui?.components ?? [];
  if (genui.length > 0) require('ui.genui', 'ui.genui');
  if (genui.length > (UI_LIMITS.genuiComponentsPerPlugin ?? 8)) {
    throw new Error('too many genui component contributions');
  }
  for (const component of genui) {
    validateContributionId(component.id, 'genui component');
    const render = component.render ?? {};
    if (render.kind === 'trusted') {
      if (!trustedUi) {
        throw new Error(`genui component \`${component.id}\` trusted render requires the trusted runtime`);
      }
      require('unsafe.renderer', `genui component \`${component.id}\` trusted render`);
    } else if (render.entry !== undefined) {
      validateRelativePath(render.entry);
    }
  }

  const modes = contributes.modes ?? [];
  if (modes.length > 0) require('agent.modes', 'modes');
  if (modes.length > (contract.limits?.modesPerPlugin ?? 8)) throw new Error('too many mode contributions');
  const modeIds = new Set();
  for (const modeEntry of modes) {
    if (typeof modeEntry.id !== 'string' || !/^[a-z][a-z0-9-]{0,31}$/.test(modeEntry.id)) {
      throw new Error(`mode id \`${modeEntry.id}\` is invalid`);
    }
    if (modeIds.has(modeEntry.id)) throw new Error(`duplicate mode id \`${modeEntry.id}\``);
    modeIds.add(modeEntry.id);
    if (!modeEntry.title?.trim() || [...modeEntry.title].length > 80) {
      throw new Error(`mode \`${modeEntry.id}\` needs a title of at most 80 characters`);
    }
    if (!Array.isArray(modeEntry.profiles) || modeEntry.profiles.length === 0) {
      throw new Error(`mode \`${modeEntry.id}\` needs profiles`);
    }
    if (modeEntry.prompt !== undefined && modeEntry.promptFile !== undefined) {
      throw new Error(`mode \`${modeEntry.id}\` declares both \`prompt\` and \`promptFile\``);
    }
    if (modeEntry.prompt === undefined && modeEntry.promptFile === undefined) {
      throw new Error(`mode \`${modeEntry.id}\` needs \`prompt\` or \`promptFile\``);
    }
    if (modeEntry.promptFile !== undefined) validateRelativePath(modeEntry.promptFile);
    if (modeEntry.writes !== undefined && !['allowed', 'blocked'].includes(modeEntry.writes)) {
      throw new Error(`mode \`${modeEntry.id}\` has invalid \`writes\` value`);
    }
    for (const tool of [...(modeEntry.tools?.add ?? []), ...(modeEntry.tools?.remove ?? [])]) {
      if (typeof tool !== 'string' || !/^[a-z0-9][a-z0-9_-]{0,79}$/.test(tool)) {
        throw new Error(`mode \`${modeEntry.id}\` has invalid tool \`${tool}\``);
      }
    }
  }

  const templates = contributes.agentTemplates ?? [];
  if (templates.length > 0) require('agent.templates', 'agentTemplates');
  if (templates.length > (contract.limits?.agentTemplatesPerPlugin ?? 8)) {
    throw new Error('too many agent template contributions');
  }
  const templateIds = new Set();
  for (const template of templates) {
    validateContributionId(template.id, 'agent template');
    if (templateIds.has(template.id)) throw new Error(`duplicate agent template id \`${template.id}\``);
    templateIds.add(template.id);
    if (template.instructions !== undefined && template.instructionsFile !== undefined) {
      throw new Error(`agent template \`${template.id}\` declares both instructions and instructionsFile`);
    }
    if (template.instructions === undefined && template.instructionsFile === undefined) {
      throw new Error(`agent template \`${template.id}\` needs instructions or instructionsFile`);
    }
    if (template.instructionsFile !== undefined) validateRelativePath(template.instructionsFile);
  }

  const providers = contributes.providers ?? [];
  if (providers.length > 0) require('providers', 'providers');
  const viewers = contributes.artifactViewers ?? [];
  if (viewers.length > 0) require('ui.artifact', 'artifactViewers');
  for (const viewer of viewers) {
    validateContributionId(viewer.id, 'artifact viewer');
    if (!Array.isArray(viewer.mimeTypes) || viewer.mimeTypes.length === 0) {
      throw new Error(`artifact viewer \`${viewer.id}\` needs mimeTypes`);
    }
    for (const mime of viewer.mimeTypes) {
      if (typeof mime !== 'string' || !mime.includes('/') || /\s/.test(mime)) {
        throw new Error(`artifact viewer \`${viewer.id}\` has invalid MIME \`${mime}\``);
      }
    }
    if (viewer.entry !== undefined) validateRelativePath(viewer.entry);
    if (viewer.component !== undefined && !trustedUi) {
      throw new Error(`artifact viewer \`${viewer.id}\` declares \`component\` outside the trusted runtime`);
    }
  }

  const sidebarTabs = ui.sidebarTabs ?? [];
  if (sidebarTabs.length > 0) require('ui.sidebar', 'ui.sidebarTabs');
  if (sidebarTabs.length > (UI_LIMITS.sidebarTabsPerPlugin ?? 16)) {
    throw new Error('too many sidebar tab contributions');
  }
  const sidebarIds = new Set();
  for (const tab of sidebarTabs) {
    validateContributionId(tab.id, 'sidebar tab');
    if (sidebarIds.has(tab.id)) throw new Error(`duplicate sidebar tab id \`${tab.id}\``);
    sidebarIds.add(tab.id);
    if (!Array.isArray(tab.sidebars) || tab.sidebars.length === 0) {
      throw new Error(`sidebar tab \`${tab.id}\` needs at least one sidebar`);
    }
    for (const sidebar of tab.sidebars) {
      if (!LAYOUT_IDS.has(sidebar)) {
        throw new Error(`sidebar tab \`${tab.id}\` has invalid sidebar \`${sidebar}\``);
      }
    }
    if (tab.entry !== undefined) validateRelativePath(tab.entry);
    if (tab.component !== undefined && !trustedUi) {
      throw new Error(`sidebar tab \`${tab.id}\` declares \`component\` outside the trusted runtime`);
    }
    validateContributionIcon(tab.icon, `sidebar tab ${tab.id}`);
  }
}

/** Validates the parts of `manifest.json` enforced by the Rust validator. */
export function validateManifestCore(manifest) {
  if (!isPlainObject(manifest)) throw new Error('manifest must be a JSON object');
  if (![1, 2].includes(manifest.schemaVersion)) {
    throw new Error(
      `schemaVersion ${manifest.schemaVersion} is not supported (expected 1 or 2)`,
    );
  }
  if (![1, 2].includes(manifest.apiVersion)) {
    throw new Error(
      `apiVersion ${manifest.apiVersion} is not supported (expected 1 or 2)`,
    );
  }
  if (manifest.apiVersion === 2 && manifest.schemaVersion !== 2) {
    throw new Error('apiVersion 2 requires schemaVersion 2');
  }
  validatePluginId(manifest.id);
  if (typeof manifest.name !== 'string') throw new Error('name must be a string');
  if (!manifest.name.trim() || [...manifest.name].length > 80) {
    throw new Error('name must have 1..=80 characters');
  }
  if (manifest.description !== undefined && typeof manifest.description !== 'string') {
    throw new Error('description must be a string');
  }
  if (typeof manifest.description === 'string' && [...manifest.description].length > 4000) {
    throw new Error('description exceeds 4000 characters');
  }
  parseSemver(manifest.version);
  if (!isPlainObject(manifest.publisher)) {
    throw new Error('publisher must be an object');
  }
  validatePublisherId(manifest.publisher.id);
  if (
    typeof manifest.publisher.name !== 'string' ||
    !manifest.publisher.name.trim()
  ) {
    throw new Error('publisher.name is required');
  }
  if (
    manifest.publisher.keyId !== undefined &&
    typeof manifest.publisher.keyId !== 'string'
  ) {
    throw new Error('publisher.keyId must be a string');
  }
  if (
    typeof manifest.publisher.keyId === 'string' &&
    [...manifest.publisher.keyId].length > 120
  ) {
    throw new Error('publisher.keyId exceeds 120 characters');
  }
  if (manifest.engines !== undefined) {
    if (!isPlainObject(manifest.engines)) throw new Error('engines must be an object');
    if (manifest.engines.zylara !== undefined) {
      validateEngineRange(manifest.engines.zylara);
    }
  }
  if (!isPlainObject(manifest.runtime)) {
    throw new Error('runtime must be an object');
  }
  if (!['none', 'declarative', 'sandbox', 'trusted'].includes(manifest.runtime.ui)) {
    throw new Error(`runtime.ui \`${manifest.runtime.ui}\` is not supported`);
  }
  const trustedUi = manifest.runtime.ui === 'trusted';
  if (manifest.trusted !== undefined && typeof manifest.trusted !== 'boolean') {
    throw new Error('trusted must be a boolean');
  }
  if (Boolean(manifest.trusted) !== trustedUi) {
    throw new Error(
      `trusted=${Boolean(manifest.trusted)} conflicts with runtime.ui \`${manifest.runtime.ui}\``,
    );
  }
  if (manifest.runtime.entry !== undefined && manifest.runtime.entry !== null) {
    if (typeof manifest.runtime.entry !== 'string') {
      throw new Error('runtime.entry must be a string or null');
    }
    validateRelativePath(manifest.runtime.entry);
  }
  if (trustedUi) {
    if (typeof manifest.runtime.entry !== 'string') {
      throw new Error('runtime.entry is required for trusted plugins');
    }
  }
  if (manifest.runtime.backend !== undefined && manifest.runtime.backend !== null) {
    if (!isPlainObject(manifest.runtime.backend)) {
      throw new Error('runtime.backend must be an object or null');
    }
    if (manifest.runtime.backend.kind !== 'js') {
      throw new Error(
        `runtime.backend.kind \`${manifest.runtime.backend.kind}\` is not supported`,
      );
    }
    if (typeof manifest.runtime.backend.entry !== 'string') {
      throw new Error('runtime.backend.entry is required');
    }
    validateRelativePath(manifest.runtime.backend.entry);
  }
  if (manifest.permissions !== undefined && !Array.isArray(manifest.permissions)) {
    throw new Error('permissions must be an array');
  }
  const permissions = manifest.permissions ?? [];
  if (permissions.length > 64) throw new Error('too many permissions');
  const seen = new Set();
  for (const permission of permissions) {
    if (seen.has(permission)) throw new Error(`duplicate permission \`${permission}\``);
    seen.add(permission);
    validatePermission(permission, { trustedUi });
  }
  if (trustedUi && !seen.has('unsafe.renderer')) {
    throw new Error('trusted plugins must declare the `unsafe.renderer` permission');
  }
  if (manifest.icon !== undefined && manifest.icon !== null) {
    if (typeof manifest.icon !== 'string') throw new Error('icon must be a string');
    validateRelativePath(manifest.icon);
  }
  if (manifest.contributes !== undefined && !isPlainObject(manifest.contributes)) {
    throw new Error('contributes must be an object');
  }
  validateSchema(manifest, manifestSchema, 'manifest', manifestSchema);
  validatePluginContributes(manifest, seen, trustedUi);
  return manifest;
}

/* ------------------------------------------------------------------ */
/* ZIP                                                                 */
/* ------------------------------------------------------------------ */

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let index = 0; index < 256; index += 1) {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) {
      value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    }
    table[index] = value >>> 0;
  }
  return table;
})();

export function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function dosTime(date = new Date()) {
  const time =
    ((date.getHours() & 0x1f) << 11) |
    ((date.getMinutes() & 0x3f) << 5) |
    (Math.floor(date.getSeconds() / 2) & 0x1f);
  const day =
    (((date.getFullYear() - 1980) & 0x7f) << 9) |
    (((date.getMonth() + 1) & 0x0f) << 5) |
    (date.getDate() & 0x1f);
  return { time, day };
}

export function normalizeFiles(files) {
  return files
    .filter(([path]) => path !== SIGNATURE_PATH)
    .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0));
}

export function packageDigest(files) {
  const hash = createHash('sha256');
  for (const [path, bytes] of normalizeFiles(files)) {
    hash.update(path);
    hash.update(Buffer.from([0]));
    hash.update(sha256(bytes));
    hash.update(Buffer.from([0]));
  }
  return hash.digest('hex');
}

export function writeZip(files) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;
  const { time, day } = dosTime();
  const seen = new Set();
  for (const [path, bytesValue] of files) {
    validateRelativePath(path);
    const key = path.toLowerCase();
    if (seen.has(key)) throw new Error(`duplicate ZIP path: ${path}`);
    seen.add(key);
    const lowerPath = path.toLowerCase();
    if (
      lowerPath.endsWith('.key') ||
      lowerPath.endsWith('/publisher.pem') ||
      lowerPath === 'publisher.pem'
    ) {
      throw new Error(`refusing to package signing material: ${path}`);
    }
    const bytes = Buffer.isBuffer(bytesValue) ? bytesValue : Buffer.from(bytesValue);
    if (bytes.length > LIMITS.singleFileBytes) {
      throw new Error(`ZIP entry \`${path}\` exceeds the single-file limit`);
    }
    const name = Buffer.from(path, 'utf8');
    const crc = crc32(bytes);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(0, 8);
    local.writeUInt16LE(time, 10);
    local.writeUInt16LE(day, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(bytes.length, 18);
    local.writeUInt32LE(bytes.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    localParts.push(local, name, bytes);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(0x0314, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt16LE(time, 12);
    central.writeUInt16LE(day, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(bytes.length, 20);
    central.writeUInt32LE(bytes.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);
    centralParts.push(central, name);
    offset += local.length + name.length + bytes.length;
  }
  const central = Buffer.concat(centralParts);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(central.length, 12);
  end.writeUInt32LE(offset, 16);
  end.writeUInt16LE(0, 20);
  return Buffer.concat([...localParts, central, end]);
}

/**
 * Reads and validates a ZIP buffer before/while inflating. Returns an array of
 * `[path, Buffer]` file entries (directories omitted) including the signature.
 */
export function readZipEntries(source, options = {}) {
  const buffer = Buffer.isBuffer(source) ? source : Buffer.from(source);
  const maxPackageBytes = options.maxPackageBytes ?? LIMITS.trustedPackageBytes;
  const maxUnpackedBytes = options.maxUnpackedBytes ?? LIMITS.unpackedBytes;
  if (buffer.length < 22) throw new Error('not a ZIP file');
  if (buffer.length > maxPackageBytes) {
    throw new Error(
      `package is too large (${buffer.length} bytes; limit ${maxPackageBytes})`,
    );
  }
  let eocd = -1;
  const minimum = Math.max(0, buffer.length - 22 - 0xffff);
  for (let index = buffer.length - 22; index >= minimum; index -= 1) {
    if (buffer.readUInt32LE(index) === 0x06054b50) {
      eocd = index;
      break;
    }
  }
  if (eocd < 0) throw new Error('not a ZIP file');
  if (buffer.readUInt16LE(eocd + 4) !== 0 || buffer.readUInt16LE(eocd + 6) !== 0) {
    throw new Error('multi-disk ZIP files are not supported');
  }
  const entriesOnDisk = buffer.readUInt16LE(eocd + 8);
  const totalEntries = buffer.readUInt16LE(eocd + 10);
  if (entriesOnDisk !== totalEntries) {
    throw new Error('inconsistent ZIP central directory entry count');
  }
  if (totalEntries === 0xffff) throw new Error('ZIP64 archives are not supported');
  if (totalEntries > LIMITS.files) {
    throw new Error(`package has ${totalEntries} entries; limit is ${LIMITS.files}`);
  }
  const centralSize = buffer.readUInt32LE(eocd + 12);
  const centralOffset = buffer.readUInt32LE(eocd + 16);
  if (centralSize === 0xffffffff || centralOffset === 0xffffffff) {
    throw new Error('ZIP64 archives are not supported');
  }
  if (centralOffset + centralSize > eocd) {
    throw new Error('invalid ZIP central directory bounds');
  }
  let pointer = centralOffset;
  const files = [];
  const seen = new Set();
  const explicitDirectories = new Set();
  let totalUncompressed = 0;
  let declaredUncompressed = 0;
  const decoder = new TextDecoder('utf-8', { fatal: true });
  for (let index = 0; index < totalEntries; index += 1) {
    if (pointer + 46 > buffer.length) throw new Error('truncated ZIP central directory');
    if (buffer.readUInt32LE(pointer) !== 0x02014b50) {
      throw new Error('invalid ZIP central directory');
    }
    const madeBy = buffer.readUInt16LE(pointer + 4);
    const flags = buffer.readUInt16LE(pointer + 8);
    const method = buffer.readUInt16LE(pointer + 10);
    const expectedCrc = buffer.readUInt32LE(pointer + 16);
    const compressed = buffer.readUInt32LE(pointer + 20);
    const uncompressed = buffer.readUInt32LE(pointer + 24);
    const nameLength = buffer.readUInt16LE(pointer + 28);
    const extraLength = buffer.readUInt16LE(pointer + 30);
    const commentLength = buffer.readUInt16LE(pointer + 32);
    const diskStart = buffer.readUInt16LE(pointer + 34);
    const externalAttributes = buffer.readUInt32LE(pointer + 38);
    const localOffset = buffer.readUInt32LE(pointer + 42);
    const nextPointer = pointer + 46 + nameLength + extraLength + commentLength;
    if (nextPointer > buffer.length) throw new Error('truncated ZIP central directory');
    const nameBytes = buffer.subarray(pointer + 46, pointer + 46 + nameLength);
    let name;
    try {
      name = decoder.decode(nameBytes);
    } catch {
      throw new Error('ZIP entry name is not valid UTF-8');
    }
    pointer = nextPointer;
    if (flags & 0x1 || flags & 0x40) throw new Error(`encrypted ZIP entry: ${name}`);
    if (diskStart !== 0) throw new Error(`multi-disk ZIP entry: ${name}`);
    if (method !== 0 && method !== 8) {
      throw new Error(`unsupported compression method ${method} for ${name}`);
    }
    const isDirectory = name.endsWith('/');
    if ((madeBy >>> 8) === 3) {
      const mode = (externalAttributes >>> 16) & 0xffff;
      const kind = mode & 0o170000;
      if (kind === 0o120000) throw new Error(`symlink ZIP entry: ${name}`);
      if (kind !== 0 && kind !== 0o100000 && kind !== 0o040000) {
        throw new Error(`ZIP entry \`${name}\` is not a regular file`);
      }
      if (kind === 0o040000 && !isDirectory) {
        throw new Error(`ZIP entry \`${name}\` is a directory without trailing slash`);
      }
      if (isDirectory && kind !== 0 && kind !== 0o040000) {
        throw new Error(`ZIP entry \`${name}\` is not a regular file`);
      }
    }
    const path = isDirectory ? name.slice(0, -1) : name;
    try {
      validateRelativePath(path);
    } catch (error) {
      throw new Error(`unsafe ZIP entry \`${name}\`: ${error.message}`);
    }
    if (isDirectory && (!path || name.endsWith('//'))) {
      throw new Error(`unsafe ZIP entry \`${name}\``);
    }
    const collisionKey = path.toLowerCase();
    if (seen.has(collisionKey)) {
      throw new Error(`ZIP contains duplicate (case-insensitive) path \`${name}\``);
    }
    seen.add(collisionKey);
    const lowerName = name.toLowerCase();
    if (
      lowerName.endsWith('.key') ||
      lowerName.endsWith('/publisher.pem') ||
      lowerName === 'publisher.pem'
    ) {
      throw new Error(`package contains signing material (\`${name}\`)`);
    }
    if (localOffset + 30 > buffer.length || localOffset >= buffer.length) {
      throw new Error(`invalid local header for ${name}`);
    }
    if (buffer.readUInt32LE(localOffset) !== 0x04034b50) {
      throw new Error(`invalid local header for ${name}`);
    }
    const localNameLength = buffer.readUInt16LE(localOffset + 26);
    const localExtraLength = buffer.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLength + localExtraLength;
    if (dataStart + compressed > buffer.length) {
      throw new Error(`truncated ZIP entry data for ${name}`);
    }
    if (uncompressed > LIMITS.singleFileBytes) {
      throw new Error(
        `ZIP entry \`${name}\` exceeds the ${LIMITS.singleFileBytes} byte limit for a single file`,
      );
    }
    if (uncompressed > LIMITS.unpackedBytes) {
      throw new Error(`ZIP entry \`${name}\` is too large`);
    }
    if (Math.floor(uncompressed / Math.max(compressed, 1)) > LIMITS.compressionRatio) {
      throw new Error(`ZIP entry \`${name}\` is compressed beyond the allowed ratio`);
    }
    declaredUncompressed += uncompressed;
    if (declaredUncompressed > maxUnpackedBytes) {
      throw new Error(`package expands to more than ${maxUnpackedBytes} bytes`);
    }
    if (isDirectory) {
      explicitDirectories.add(collisionKey);
      continue;
    }
    const payload = buffer.subarray(dataStart, dataStart + compressed);
    let bytes;
    if (method === 0) {
      bytes = Buffer.from(payload);
    } else {
      try {
        bytes = inflateRawSync(payload, { maxOutputLength: LIMITS.singleFileBytes });
      } catch (error) {
        throw new Error(`cannot inflate ${name}: ${error.message}`);
      }
    }
    if (bytes.length !== uncompressed) {
      throw new Error(`size mismatch for ${name}`);
    }
    if (crc32(bytes) !== expectedCrc) {
      throw new Error(`CRC mismatch for ${name}`);
    }
    totalUncompressed += bytes.length;
    if (totalUncompressed > maxUnpackedBytes) {
      throw new Error(`package expands to more than ${maxUnpackedBytes} bytes`);
    }
    files.push([name, bytes]);
  }
  const fileNames = new Set(files.map(([name]) => name.toLowerCase()));
  for (const directory of explicitDirectories) {
    if (fileNames.has(directory)) {
      throw new Error(`file/directory collision: ${directory}`);
    }
    let prefix = directory;
    while (prefix.includes('/')) {
      prefix = prefix.slice(0, prefix.lastIndexOf('/'));
      if (fileNames.has(prefix)) {
        throw new Error(`file/directory collision: ${prefix}`);
      }
    }
  }
  for (const [name] of files) {
    let prefix = name.toLowerCase();
    while (prefix.includes('/')) {
      prefix = prefix.slice(0, prefix.lastIndexOf('/'));
      if (fileNames.has(prefix)) {
        throw new Error(`file/directory collision: ${prefix}`);
      }
    }
  }
  return files;
}

/** Backwards-compatible name used by the CLI/review. */
export function readZip(path) {
  return readZipEntries(readFileSync(path));
}

/* ------------------------------------------------------------------ */
/* Signatures                                                          */
/* ------------------------------------------------------------------ */

export function signPackageFiles(files, keyPem, keyId, publisherId) {
  if (typeof keyPem !== 'string' && !Buffer.isBuffer(keyPem)) {
    throw new Error('signing key is missing');
  }
  if (typeof keyId !== 'string' || !keyId.trim()) {
    throw new Error('signature keyId is empty');
  }
  if (typeof publisherId !== 'string' || !publisherId.trim()) {
    throw new Error('signature publisherId is empty');
  }
  const privateKey = createPrivateKey(keyPem);
  const publicKey = createPublicKey(privateKey)
    .export({ type: 'spki', format: 'der' })
    .subarray(-32);
  const packageHash = packageDigest(files);
  const signature = cryptoSign(null, Buffer.from(packageHash, 'utf8'), privateKey);
  return {
    schemaVersion: SIGNATURE_SCHEMA_VERSION,
    algorithm: 'ed25519',
    publisherId,
    keyId,
    publicKey: publicKey.toString('base64'),
    signature: signature.toString('base64'),
    packageHash,
    signedAt: Date.now(),
  };
}

export function verifyPackageSignature(files, manifest, options = {}) {
  const requireSignature = options.requireSignature !== false;
  const entry = files.find(([name]) => name === SIGNATURE_PATH);
  if (!entry) {
    if (!requireSignature) return null;
    throw new Error('package is unsigned');
  }
  let signature;
  try {
    signature = JSON.parse(entry[1].toString('utf8'));
  } catch (error) {
    throw new Error(`invalid signature JSON: ${error.message}`);
  }
  if (!isPlainObject(signature)) throw new Error('invalid signature block');
  if (signature.schemaVersion !== SIGNATURE_SCHEMA_VERSION) {
    throw new Error(
      `signature schemaVersion ${signature.schemaVersion} is not supported`,
    );
  }
  if (signature.algorithm !== 'ed25519') {
    throw new Error(`unsupported signature algorithm \`${signature.algorithm}\``);
  }
  const digest = packageDigest(files);
  if (
    typeof signature.packageHash !== 'string' ||
    signature.packageHash.toLowerCase() !== digest
  ) {
    throw new Error('package hash mismatch');
  }
  if (typeof signature.publicKey !== 'string' || typeof signature.signature !== 'string') {
    throw new Error('signature is missing publicKey/signature');
  }
  const publicKey = Buffer.from(signature.publicKey, 'base64');
  const signatureBytes = Buffer.from(signature.signature, 'base64');
  if (publicKey.length !== 32) throw new Error('publicKey must be 32 bytes');
  if (signatureBytes.length !== 64) throw new Error('signature must be 64 bytes');
  const spki = Buffer.concat([
    Buffer.from('302a300506032b6570032100', 'hex'),
    publicKey,
  ]);
  let keyObject;
  try {
    keyObject = createPublicKey({ key: spki, format: 'der', type: 'spki' });
  } catch (error) {
    throw new Error(`publicKey is not an Ed25519 key: ${error.message}`);
  }
  const valid = cryptoVerify(
    null,
    Buffer.from(digest, 'utf8'),
    keyObject,
    signatureBytes,
  );
  if (!valid) {
    throw new Error(`signature does not match for ${manifest.id}@${manifest.version}`);
  }
  if (typeof signature.publisherId !== 'string' || !signature.publisherId.trim()) {
    throw new Error('signature publisherId is empty');
  }
  if (typeof signature.keyId !== 'string' || !signature.keyId.trim()) {
    throw new Error('signature keyId is empty');
  }
  if (!isPlainObject(manifest.publisher)) {
    throw new Error('manifest publisher is missing');
  }
  if (signature.publisherId !== manifest.publisher.id) {
    throw new Error(
      `signature publisher \`${signature.publisherId}\` does not match manifest publisher \`${manifest.publisher.id}\``,
    );
  }
  const manifestKeyId =
    typeof manifest.publisher.keyId === 'string' ? manifest.publisher.keyId.trim() : '';
  if (
    manifestKeyId &&
    signature.keyId.trim().toLowerCase() !== manifestKeyId.toLowerCase()
  ) {
    throw new Error(
      `signature keyId \`${signature.keyId}\` does not match manifest keyId \`${manifest.publisher.keyId}\``,
    );
  }
  return signature;
}

/**
 * Full package read + manifest validation + signature verification.
 * Enforces the trust-level package/unpacked limits after parsing the manifest.
 */
export function parsePackageBuffer(buffer, options = {}) {
  const bytes = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
  if (bytes.length > LIMITS.trustedPackageBytes) {
    throw new Error(
      `package is too large (${bytes.length} bytes; limit ${LIMITS.trustedPackageBytes})`,
    );
  }
  const entries = readZipEntries(bytes);
  const manifestEntry = entries.find(([name]) => name === MANIFEST_PATH);
  if (!manifestEntry) throw new Error('package has no manifest.json');
  let manifest;
  try {
    manifest = JSON.parse(manifestEntry[1].toString('utf8'));
  } catch (error) {
    throw new Error(`invalid manifest.json: ${error.message}`);
  }
  validateManifestCore(manifest);
  const max = manifest.trusted === true ? LIMITS.trustedPackageBytes : LIMITS.packageBytes;
  if (bytes.length > max) {
    throw new Error(
      `package is too large for its trust level (${bytes.length} bytes; limit ${max})`,
    );
  }
  const total = entries.reduce((sum, [, data]) => sum + data.length, 0);
  if (total > max) {
    throw new Error(
      `package expands beyond the limit for its trust level (${total} bytes; limit ${max})`,
    );
  }
  const files = normalizeFiles(entries);
  const signature = verifyPackageSignature(entries, manifest, {
    requireSignature: options.requireSignature !== false && !options.allowUnsigned,
  });
  return {
    manifest,
    files,
    entries,
    signature,
    packageHash: packageDigest(files),
    packageBytes: bytes,
    totalBytes: total,
  };
}

export function readPackageFile(path, options = {}) {
  return parsePackageBuffer(readFileSync(path), options);
}

export function verifyPackageFile(path, options = {}) {
  const result = readPackageFile(path, {
    requireSignature: true,
    ...options,
  });
  return {
    ...result,
    id: result.manifest.id,
    version: result.manifest.version,
    publisherId: result.manifest.publisher.id,
    keyId: result.signature?.keyId ?? result.manifest.publisher.keyId ?? '',
    signature: result.signature,
  };
}

/** Canonical JSON (sorted keys) matching `signature::canonical_json_bytes`. */
export function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value);
}

export function registrySignaturePayload(payload) {
  const canonical = canonicalJson(payload);
  const digest = sha256(Buffer.from(canonical, 'utf8'));
  return { canonical, digest };
}
