import { spawnSync } from 'node:child_process';
import { generateKeyPairSync } from 'node:crypto';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateRawSync } from 'node:zlib';

import { crc32, signPackageFiles, writeZip } from '../plugin/package-format.mjs';

export const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const cliPath = join(repoRoot, 'scripts', 'plugin', 'cli.mjs');
export const reviewPath = join(repoRoot, 'scripts', 'plugin', 'review.mjs');
export const createPath = join(repoRoot, 'packages', 'create-zylara-plugin', 'index.mjs');

export function tempDir(prefix = 'zylara-plugin-test-') {
  return mkdtempSync(join(tmpdir(), prefix));
}

export function keyPair() {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  return {
    privateKeyPem: privateKey.export({ type: 'pkcs8', format: 'pem' }),
    publicKeyPem: publicKey.export({ type: 'spki', format: 'pem' }),
  };
}

export function baseManifest(overrides = {}) {
  return {
    schemaVersion: 2,
    id: 'com.acme.test',
    name: 'Acme Test',
    version: '1.0.0',
    apiVersion: 2,
    description: 'Test fixture package.',
    author: 'Acme',
    engines: { zylara: '>=0.12.0 <1.0.0' },
    publisher: { id: 'acme', name: 'Acme', keyId: 'test-key-2026' },
    permissions: ['ui.view', 'storage'],
    contributes: {
      ui: {
        views: [
          {
            id: 'main',
            title: 'Main',
            layouts: ['chat'],
            entry: 'ui/page.html',
          },
        ],
      },
      locales: ['locales'],
    },
    runtime: { ui: 'sandbox' },
    ...overrides,
  };
}

export function signedPackage({ manifest = baseManifest(), files = [], key = keyPair(), keyId, publisherId, out = null } = {}) {
  const manifestFile = ['manifest.json', Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`)];
  const all = [manifestFile, ...files];
  if (!all.some(([path]) => path === 'ui/page.html')) {
    all.push(['ui/page.html', Buffer.from('<!doctype html><p>ok</p>\n')]);
  }
  const signature = signPackageFiles(
    all,
    key.privateKeyPem,
    keyId ?? manifest.publisher?.keyId ?? 'test-key-2026',
    publisherId ?? manifest.publisher?.id ?? 'acme',
  );
  all.push([
    'META-INF/signature.json',
    Buffer.from(`${JSON.stringify(signature, null, 2)}\n`),
  ]);
  const zip = writeZip(all.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
  if (out) {
    writeFileSync(out, zip);
    return { path: out, zip, signature, manifest, key };
  }
  return { zip, signature, manifest, key };
}

export function writeSignedPackage(path, options = {}) {
  return signedPackage({ ...options, out: path });
}

/**
 * Minimal ZIP writer for negative tests (unsafe names, flags, methods,
 * sizes, unix modes, case collisions). Data is not compressed unless given.
 */
export function makeRawZip(entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;
  for (const entry of entries) {
    const name = Buffer.from(entry.name, 'utf8');
    const stored =
      entry.data !== undefined ? Buffer.from(entry.data) : Buffer.alloc(0);
    const method = entry.method ?? 0;
    const compressed =
      entry.compressed !== undefined
        ? Buffer.from(entry.compressed)
        : method === 8
          ? deflateRawSync(stored)
          : stored;
    const uncompressed = entry.uncompressed ?? stored.length;
    const flags = entry.flags ?? 0;
    const crc = entry.crc !== undefined ? entry.crc >>> 0 : crc32(stored);
    const madeBy = entry.madeBy ?? 0x0314;
    const external = entry.external ?? 0;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(flags, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(0, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(uncompressed, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    localParts.push(local, name, compressed);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(madeBy, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(flags, 8);
    central.writeUInt16LE(method, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(0, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(compressed.length, 20);
    central.writeUInt32LE(uncompressed, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(external >>> 0, 38);
    central.writeUInt32LE(offset, 42);
    centralParts.push(central, name);
    offset += local.length + name.length + compressed.length;
  }
  const central = Buffer.concat(centralParts);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(central.length, 12);
  end.writeUInt32LE(offset, 16);
  end.writeUInt16LE(0, 20);
  return Buffer.concat([...localParts, central, end]);
}

export function runNode(script, args = [], options = {}) {
  const result = spawnSync(process.execPath, [script, ...args], {
    cwd: options.cwd ?? repoRoot,
    encoding: 'utf8',
    env: { ...process.env, ...(options.env ?? {}) },
  });
  return result;
}

export function runCli(args, options = {}) {
  return runNode(cliPath, args, options);
}
