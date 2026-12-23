#!/usr/bin/env node
/**
 * Rebuilds the committed plugin fixtures from their unpacked folders. The
 * signing keys are test-only fixtures; never reuse them for a real publisher.
 *
 *   node scripts/plugin/build-fixtures.mjs          # rewrite packages + registry
 *   node scripts/plugin/build-fixtures.mjs --check  # verify without writing
 */
import { execFileSync } from 'node:child_process';
import { createPublicKey, verify as cryptoVerify } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import {
  canonicalJson,
  minAppVersion,
  sha256,
  verifyPackageFile,
  validateManifestCore,
} from './package-format.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const fixtures = join(root, 'plugins', 'fixtures');
const cli = join(root, 'scripts', 'plugin', 'cli.mjs');

const packages = [
  {
    folder: join(fixtures, 'sandbox-demo'),
    file: join(fixtures, 'sandbox-demo-1.2.0.zplugin'),
    key: join(fixtures, 'sandbox-demo', 'META-INF', 'publisher.pem'),
    publisher: 'acme',
  },
  {
    folder: join(fixtures, 'trusted-demo'),
    file: join(fixtures, 'trusted-demo-1.0.0.zplugin'),
    key: join(fixtures, 'trusted-demo', 'META-INF', 'publisher.pem'),
    publisher: 'acme',
  },
  {
    folder: join(fixtures, 'provider-demo'),
    file: join(fixtures, 'provider-demo-1.0.0.zplugin'),
    key: join(fixtures, 'provider-demo', 'META-INF', 'publisher.pem'),
    publisher: 'acme',
  },
  {
    folder: join(fixtures, 'modes-demo'),
    file: join(fixtures, 'modes-demo-1.0.0.zplugin'),
    key: join(fixtures, 'sandbox-demo', 'META-INF', 'publisher.pem'),
    publisher: 'acme',
  },
  {
    folder: join(fixtures, 'surfaces-demo'),
    file: join(fixtures, 'surfaces-demo-1.0.0.zplugin'),
    key: join(fixtures, 'sandbox-demo', 'META-INF', 'publisher.pem'),
    publisher: 'acme',
  },
];

const registryKey = join(fixtures, 'registry-fixture.pem');
const registryFile = join(fixtures, 'registry.json');

function verifyRegistry() {
  if (!existsSync(registryFile)) throw new Error('registry.json is missing');
  const raw = readFileSync(registryFile, 'utf8');
  const registry = JSON.parse(raw);
  if (registry.schemaVersion !== 1) throw new Error('registry.json schemaVersion must be 1');
  if (!registry.signature || registry.signature.algorithm !== 'ed25519') {
    throw new Error('registry.json is unsigned or uses an unsupported algorithm');
  }
  const plugins = Array.isArray(registry.plugins) ? registry.plugins : [];
  const byUrl = new Map(plugins.map((plugin) => [plugin.packageUrl, plugin]));
  for (const entry of packages) {
    const manifest = JSON.parse(readFileSync(join(entry.folder, 'manifest.json'), 'utf8'));
    validateManifestCore(manifest);
    const fileName = entry.file.replace(`${fixtures}\\`, '').replace(`${fixtures}/`, '');
    const record = byUrl.get(fileName);
    if (!record) throw new Error(`registry.json has no entry for ${fileName}`);
    if (record.id !== manifest.id) throw new Error(`registry entry ${fileName} id mismatch`);
    if (record.version !== manifest.version) {
      throw new Error(`registry entry ${fileName} version mismatch`);
    }
    if (record.packageSha256 !== sha256(readFileSync(entry.file))) {
      throw new Error(`registry entry ${fileName} packageSha256 mismatch`);
    }
    const expectedMin = minAppVersion(manifest.engines?.zylara ?? '');
    if (record.minAppVersion !== expectedMin) {
      throw new Error(
        `registry entry ${fileName} minAppVersion ${record.minAppVersion} != ${expectedMin}`,
      );
    }
  }
  const canonical = canonicalJsonNoSignature(registry);
  const digest = sha256(Buffer.from(canonical, 'utf8'));
  const signature = registry.signature;
  const publicKey = Buffer.from(signature.publicKey, 'base64');
  const spki = Buffer.concat([
    Buffer.from('302a300506032b6570032100', 'hex'),
    publicKey,
  ]);
  const valid = cryptoVerifyEd25519(digest, spki, signature.signature);
  if (!valid) throw new Error('registry.json signature does not verify');
  return registry;
}

function canonicalJsonNoSignature(registry) {
  const { signature: _signature, ...payload } = registry;
  return canonicalJson(payload);
}

function cryptoVerifyEd25519(digest, spkiDer, signatureB64) {
  const key = createPublicKey({ key: spkiDer, format: 'der', type: 'spki' });
  return cryptoVerify(
    null,
    Buffer.from(digest, 'utf8'),
    key,
    Buffer.from(signatureB64, 'base64'),
  );
}

function collectFolderFiles(root, dir = root, out = new Map()) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (
      entry.name === '.git' ||
      entry.name === 'node_modules' ||
      entry.name.startsWith('.')
    ) {
      continue;
    }
    const path = join(dir, entry.name);
    if (entry.isSymbolicLink()) throw new Error(`symlink not allowed: ${path}`);
    if (entry.isDirectory()) {
      collectFolderFiles(root, path, out);
      continue;
    }
    if (!entry.isFile()) throw new Error(`special file not allowed: ${path}`);
    const relativePath = relative(root, path).split(sep).join('/');
    if (/^META-INF\/publisher\.(pem|pub)$/i.test(relativePath)) continue;
    const lower = relativePath.toLowerCase();
    if (
      lower.endsWith('.key') ||
      lower.endsWith('/publisher.pem') ||
      lower === 'publisher.pem'
    ) {
      throw new Error(`signing material must not be packaged: ${relativePath}`);
    }
    if (lower.endsWith('.zplugin')) continue;
    out.set(relativePath, readFileSync(path));
  }
  return out;
}

function verifyPackageMatchesFolder(entry) {
  const folderFiles = collectFolderFiles(entry.folder);
  const verified = verifyPackageFile(entry.file);
  const packageFiles = new Map(verified.files);
  for (const [path, bytes] of folderFiles) {
    const packaged = packageFiles.get(path);
    if (!packaged || !packaged.equals(bytes)) {
      throw new Error(
        `${entry.file} is stale: \`${path}\` differs from ${entry.folder} (run pnpm plugin:fixtures)`,
      );
    }
  }
  for (const path of packageFiles.keys()) {
    if (!folderFiles.has(path)) {
      throw new Error(
        `${entry.file} is stale: unexpected packaged file \`${path}\` (run pnpm plugin:fixtures)`,
      );
    }
  }
  return verified;
}

function checkFixtures() {
  for (const entry of packages) {
    const manifest = JSON.parse(readFileSync(join(entry.folder, 'manifest.json'), 'utf8'));
    validateManifestCore(manifest);
    verifyPackageMatchesFolder(entry);
  }
  verifyRegistry();
  console.log(`plugin-fixtures: ${packages.length} packages and registry verified`);
}

function rebuildFixtures() {
  for (const entry of packages) {
    execFileSync(
      process.execPath,
      [cli, 'pack', entry.folder, entry.file, '--key', entry.key, '--key-id', 'acme-fixture-2026', '--publisher', entry.publisher],
      { stdio: 'inherit' },
    );
    execFileSync(process.execPath, [cli, 'verify', entry.file], { stdio: 'inherit' });
  }
  if (!existsSync(registryKey)) {
    console.error('registry-fixture.pem is missing; regenerate the fixture key explicitly.');
    process.exit(1);
  }
  execFileSync(
    process.execPath,
    [
      cli,
      'registry',
      fixtures,
      '--base-url',
      '',
      '--key',
      registryKey,
      '--key-id',
      'registry-fixture-2026',
      '--name',
      'Zylara fixtures',
      '--out',
      registryFile,
    ],
    { stdio: 'inherit' },
  );
  checkFixtures();
}

export { checkFixtures, rebuildFixtures, packages };

if (import.meta.url === pathToFileURL(resolve(process.argv[1] ?? '')).href) {
  try {
    if (process.argv.includes('--check')) checkFixtures();
    else rebuildFixtures();
  } catch (error) {
    console.error(`plugin-fixtures: ${error.message}`);
    process.exitCode = 1;
  }
}
