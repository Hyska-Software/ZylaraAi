#!/usr/bin/env node
/**
 * create-zylara-plugin <directory> [plugin.id]
 *
 * Copies a real sandboxed plugin template (iframe UI, hidden backend, skill and
 * signed-package workflow), generates a local Ed25519 publisher key and prints
 * the exact build commands. No network access is required.
 */
import {
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
} from 'node:crypto';
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
export const RESERVED_ID_PREFIXES = [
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
const WINDOWS_DEVICE_NAMES = new Set([
  'con', 'prn', 'aux', 'nul',
  ...Array.from({ length: 9 }, (_, index) => `com${index + 1}`),
  ...Array.from({ length: 9 }, (_, index) => `lpt${index + 1}`),
]);

/** Mirrors `validate_plugin_id` in src-tauri/src/plugins/manifest.rs. */
export function validatePluginId(id) {
  if (typeof id !== 'string') throw new Error('plugin id must be a string');
  if ([...id].length > 128) throw new Error('plugin id is longer than 128 characters');
  if (id.split(/[.-]/).length < 2) {
    throw new Error('plugin id must have at least two segments (reverse-domain or publisher.name)');
  }
  if (!/^[a-z0-9._-]+$/.test(id)) {
    throw new Error('plugin id must be lowercase ASCII (letters, digits, `.`, `-`, `_`)');
  }
  if (/^[._-]|[._-]$/.test(id) || id.includes('..')) {
    throw new Error('plugin id has an invalid separator');
  }
  if (
    RESERVED_ID_PREFIXES.some(
      (prefix) => id === prefix || id.startsWith(`${prefix}.`),
    )
  ) {
    throw new Error('plugin id uses a reserved namespace');
  }
  if (id.split(/[._-]/).some((segment) => WINDOWS_DEVICE_NAMES.has(segment))) {
    throw new Error('plugin id uses a segment reserved by Windows');
  }
  return id;
}

/** Last dot-separated segment of the id, preserving hyphens (`my-plugin`). */
export function pluginNameFromId(id) {
  const segment = String(id).split('.').at(-1) ?? '';
  return segment || 'plugin';
}

/** Publisher namespace: the domain label after the TLD (`com.acme.x` → `acme`). */
export function publisherIdFromPluginId(id) {
  const parts = String(id).split('.');
  return parts.length >= 3 ? parts[1] : parts[0];
}

const TEMPLATE_REPLACEMENTS = [
  'manifest.json',
  'README.md',
  'ui/page.html',
  'ui/toolbar.html',
  'backend/index.html',
  'locales/en.json',
];

export function createPlugin(targetArg = 'my-plugin', idArg = 'com.example.my-plugin') {
  const target = resolve(process.cwd(), targetArg);
  const pluginId = idArg;
  try {
    validatePluginId(pluginId);
  } catch (error) {
    throw new Error(`invalid plugin id "${pluginId}": ${error.message}`);
  }
  if (existsSync(target) && readdirSync(target).length > 0) {
    throw new Error(`${target} already exists and is not empty`);
  }
  const name = pluginNameFromId(pluginId);
  const publisherId = publisherIdFromPluginId(pluginId);
  mkdirSync(join(target, 'META-INF'), { recursive: true });
  cpSync(join(root, 'template'), target, {
    recursive: true,
    filter: (source) => !source.endsWith('.pem') && !source.endsWith('.pub'),
  });
  for (const path of TEMPLATE_REPLACEMENTS) {
    const file = join(target, path);
    writeFileSync(
      file,
      readFileSync(file, 'utf8')
        .replaceAll('__PLUGIN_ID__', pluginId)
        .replaceAll('__PLUGIN_NAME__', name)
        .replaceAll('__PUBLISHER_ID__', publisherId),
    );
  }
  writeFileSync(
    join(target, '.gitignore'),
    'META-INF/publisher.pem\nMETA-INF/*.pub\n*.zplugin\n',
  );
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  writeFileSync(
    join(target, 'META-INF', 'publisher.pem'),
    privateKey.export({ type: 'pkcs8', format: 'pem' }),
    { mode: 0o600 },
  );
  writeFileSync(
    join(target, 'META-INF', 'publisher.pub'),
    publicKey.export({ type: 'spki', format: 'pem' }),
  );
  // Fail early if the generated private key cannot be read back.
  createPublicKey(createPrivateKey(readFileSync(join(target, 'META-INF', 'publisher.pem'))));
  const cliPath = resolve(root, '..', '..', 'scripts', 'plugin', 'cli.mjs');
  console.log(`Created ${pluginId} in ${target}`);
  console.log('Next:');
  console.log(`  node ${cliPath} dev ${target}`);
  console.log(
    `  node ${cliPath} build ${target} ${name}.zplugin --key ${target}/META-INF/publisher.pem --key-id dev-2026 --publisher ${publisherId}`,
  );
  return { target, pluginId, name, publisherId };
}

export function main(argv = process.argv.slice(2)) {
  try {
    createPlugin(argv[0] ?? 'my-plugin', argv[1] ?? 'com.example.my-plugin');
    return 0;
  } catch (error) {
    console.error(`create-zylara-plugin: ${error.message}`);
    return 1;
  }
}

if (import.meta.url === pathToFileURL(resolve(process.argv[1] ?? '')).href) {
  process.exitCode = main();
}
