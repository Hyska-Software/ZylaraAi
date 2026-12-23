import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { deflateRawSync } from 'node:zlib';

import {
  SIGNATURE_PATH,
  canonicalJson,
  contract,
  minAppVersion,
  parsePackageBuffer,
  parseSemver,
  readPackageFile,
  readZipEntries,
  validateManifestCore,
  validatePermission,
  validatePluginId,
  validatePublisherId,
  validateRelativePath,
  verifyPackageFile,
  writeZip,
} from '../plugin/package-format.mjs';
import {
  baseManifest,
  keyPair,
  makeRawZip,
  signedPackage,
  tempDir,
} from './plugin-test-helpers.mjs';

test('plugin id validation mirrors the Rust validator', () => {
  for (const id of [
    'com.acme.notes',
    'com.acme.github',
    'com.acme.com10',
    'my_plugin.name',
    'com.acme.my-plugin',
    'a_b.c',
    'com.example.my_plugin',
  ]) {
    assert.doesNotThrow(() => validatePluginId(id), id);
  }
  for (const id of [
    'zylara.github',
    'com.zylara.foo',
    'app.zylara.foo',
    'system.foo',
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
    'com.acme.com1.extra',
  ]) {
    assert.throws(() => validatePluginId(id), id);
  }
  assert.doesNotThrow(() => validatePublisherId('acme-2026'));
  assert.throws(() => validatePublisherId(''));
  assert.throws(() => validatePublisherId('bad id'));
});

test('relative package paths reject traversal, ADS and Windows names', () => {
  for (const path of ['ui/page.html', 'META-INF/signature.json', 'a/b-c_d.txt']) {
    assert.doesNotThrow(() => validateRelativePath(path), path);
  }
  for (const path of [
    '',
    '../evil',
    '/etc/passwd',
    'C:/x',
    'a\\b',
    'CON',
    'dir/NUL.txt',
    'a/./b',
    'a/b.',
    'a/b ',
    'a//b',
    'a:b',
    'com1.txt',
    'ui/\0x',
    'x'.repeat(241),
  ]) {
    assert.throws(() => validateRelativePath(path), path);
  }
});

test('semver and minAppVersion helpers match the registry contract', () => {
  assert.deepEqual(parseSemver('1.2.3-beta+meta'), { major: 1, minor: 2, patch: 3 });
  assert.throws(() => parseSemver('v1.2.3'), /invalid semantic version/);
  assert.throws(() => parseSemver('01.2.3'), /invalid semantic version/);
  assert.throws(() => parseSemver('1.2.3-01'), /invalid semantic version/);
  assert.throws(() => parseSemver('1.2'));
  assert.throws(() => parseSemver('1.2.x'));
  assert.equal(minAppVersion('>=0.12.0 <1.0.0'), '0.12.0');
  assert.equal(minAppVersion('>=0.10.0 <1.0.0'), '0.10.0');
  assert.equal(minAppVersion('^0.11.0'), '0.11.0');
  assert.equal(minAppVersion('~0.9.0'), '0.9.0');
  assert.equal(minAppVersion('*'), '0.1.0');
  assert.equal(minAppVersion(''), '0.1.0');
  assert.equal(minAppVersion('>=0.10.0 >=0.12.0 <1.0.0'), '0.12.0');
  assert.equal(minAppVersion('<=1.0.0'), '0.1.0');
});

test('manifest core accepts nullable runtime.entry and enforces trusted consistency', () => {
  assert.doesNotThrow(() => validateManifestCore(baseManifest()));
  assert.doesNotThrow(() =>
    validateManifestCore(baseManifest({ runtime: { ui: 'sandbox', entry: null } })),
  );
  const trusted = baseManifest({
    trusted: true,
    runtime: { ui: 'trusted', entry: 'main.js' },
    permissions: ['unsafe.renderer', 'ui.view', 'storage'],
  });
  assert.doesNotThrow(() => validateManifestCore(trusted));
  assert.throws(
    () =>
      validateManifestCore(
        baseManifest({ trusted: true, runtime: { ui: 'trusted', entry: null } }),
      ),
    /runtime\.entry is required/,
  );
  assert.throws(
    () =>
      validateManifestCore(
        baseManifest({ trusted: true, runtime: { ui: 'sandbox' } }),
      ),
    /conflicts with runtime\.ui/,
  );
  assert.throws(
    () =>
      validateManifestCore(
        baseManifest({ schemaVersion: 1, apiVersion: 2 }),
      ),
    /apiVersion 2 requires schemaVersion 2/,
  );
  assert.throws(
    () => validateManifestCore(baseManifest({ version: '1.0' })),
    /MAJOR\.MINOR\.PATCH/,
  );
});

test('permission scopes are validated exactly like the Rust broker', () => {
  const valid = baseManifest({
    permissions: [
      'ui.view',
      'storage',
      'ui.slot:chat.composer.toolbar',
      'fs.read:C:/work/**',
      'fs.write:/home/acme/out/*.txt',
      'net:api.example.com',
      'net:*.example.com',
      'net:*',
      'events:chat',
    ],
  });
  assert.doesNotThrow(() => validateManifestCore(valid));
  assert.doesNotThrow(() =>
    validateManifestCore(
      baseManifest({
        permissions: ['ui.view', 'net:[2001:db8::1]', 'net:2001:0db8::2'],
      }),
    ),
  );
  assert.throws(
    () =>
      validateManifestCore(
        baseManifest({ permissions: ['ui.view', 'net:*.2001:db8::1'] }),
      ),
    /cannot wildcard an IP/,
  );

  for (const permission of ['ui.slot', 'ui.override', 'fs.read', 'fs.write', 'net', 'events']) {
    assert.throws(
      () => validateManifestCore(baseManifest({ permissions: [permission] })),
      /requires a scope/,
      permission,
    );
  }
  assert.throws(
    () => validateManifestCore(baseManifest({ permissions: ['process.spawn'] })),
    /PLUGIN_PERMISSION_RESERVED/,
  );
  assert.throws(() => validatePermission('storage:extra'), /does not accept a scope/);
  const reservedSlot = contract.reservedSlots?.[0];
  assert.ok(reservedSlot, 'contract must declare at least one reserved slot');
  for (const permission of [
    'ui.slot:missing',
    `ui.slot:${reservedSlot}`,
    'ui.override:missing',
    'fs.read:relative/path',
    'fs.read:../evil/**',
    'fs.read:C:/**',
    'fs.read:*',
    'net:https://api.example.com/x',
    'net:*.example.com*',
    'events:nope',
    'events:*',
  ]) {
    assert.throws(() => validatePermission(permission), permission);
  }
  assert.throws(
    () => validatePermission('ui.shell'),
    /requires the trusted runtime/,
  );
  assert.doesNotThrow(() =>
    validatePermission('ui.shell', { trustedUi: true }),
  );
});

test('package signatures bind publisher and keyId', () => {
  const dir = tempDir();
  const key = keyPair();
  const path = join(dir, 'pkg.zplugin');
  const pkg = signedPackage({ key, out: path });
  const verified = verifyPackageFile(path);
  assert.equal(verified.id, 'com.acme.test');
  assert.equal(verified.publisherId, 'acme');
  assert.equal(verified.keyId, 'test-key-2026');
  assert.equal(verified.signature.packageHash, pkg.signature.packageHash);
  assert.equal(readFileSync(path).length, pkg.zip.length);

  const wrongPublisher = join(dir, 'wrong-publisher.zplugin');
  signedPackage({ key, publisherId: 'other', out: wrongPublisher });
  assert.throws(
    () => readPackageFile(wrongPublisher),
    /does not match manifest publisher/,
  );

  const wrongKeyId = join(dir, 'wrong-keyid.zplugin');
  signedPackage({ key, keyId: 'other-key', out: wrongKeyId });
  assert.throws(
    () => readPackageFile(wrongKeyId),
    /does not match manifest keyId/,
  );

  // Missing manifest keyId: the signature keyId still must be non-empty.
  const noManifestKey = signedPackage({
    key,
    manifest: baseManifest({
      publisher: { id: 'acme', name: 'Acme' },
    }),
  });
  assert.doesNotThrow(() => parsePackageBuffer(noManifestKey.zip));
});

test('tampered, re-hashed and unsigned packages are rejected', () => {
  const dir = tempDir();
  const key = keyPair();
  const pkg = signedPackage({ key });
  const entries = readZipEntries(pkg.zip);
  const signatureEntry = entries.find(([name]) => name === SIGNATURE_PATH);
  assert.ok(signatureEntry);
  const signature = JSON.parse(signatureEntry[1].toString('utf8'));

  const badSignature = { ...signature, signature: Buffer.alloc(64, 7).toString('base64') };
  const badSigZip = writeZip(
    entries
      .map(([name, bytes]) =>
        name === SIGNATURE_PATH
          ? [name, Buffer.from(`${JSON.stringify(badSignature)}\n`)]
          : [name, bytes],
      )
      .sort(([a], [b]) => (a < b ? -1 : 1)),
  );
  assert.throws(() => parsePackageBuffer(badSigZip), /signature does not match/);

  const tamperedFiles = entries.map(([name, bytes]) =>
    name === 'ui/page.html'
      ? [name, Buffer.from('<!doctype html><p>evil</p>\n')]
      : [name, bytes],
  );
  const tamperedZip = writeZip(
    tamperedFiles.sort(([a], [b]) => (a < b ? -1 : 1)),
  );
  assert.throws(() => parsePackageBuffer(tamperedZip), /package hash mismatch/);

  const unsigned = writeZip([
    ['manifest.json', Buffer.from(JSON.stringify(baseManifest()))],
    ['ui/page.html', Buffer.from('<p>unsigned</p>')],
  ]);
  assert.throws(
    () => parsePackageBuffer(unsigned),
    /package is unsigned/,
  );
  const parsed = parsePackageBuffer(unsigned, { allowUnsigned: true });
  assert.equal(parsed.signature, null);

  const path = join(dir, 'unsigned.zplugin');
  writeFileSync(path, unsigned);
  assert.throws(() => verifyPackageFile(path), /package is unsigned/);
});

test('ZIP reader rejects unsafe paths, collisions, symlinks, encryption and bombs before inflating', () => {
  assert.throws(
    () => readZipEntries(makeRawZip([{ name: '../evil.txt', data: 'x' }])),
    /unsafe ZIP entry/,
  );
  assert.throws(
    () => readZipEntries(makeRawZip([{ name: '/abs.txt', data: 'x' }])),
    /unsafe ZIP entry/,
  );
  assert.throws(
    () => readZipEntries(makeRawZip([{ name: 'CON.txt', data: 'x' }])),
    /unsafe ZIP entry/,
  );
  assert.throws(
    () =>
      readZipEntries(
        makeRawZip([
          { name: 'ui/a.html', data: 'a' },
          { name: 'ui/A.html', data: 'b' },
        ]),
      ),
    /duplicate \(case-insensitive\)/,
  );
  assert.throws(
    () =>
      readZipEntries(
        makeRawZip([
          {
            name: 'link',
            data: 'target',
            madeBy: 0x0314,
            external: (0o120777 << 16) >>> 0,
          },
        ]),
      ),
    /symlink ZIP entry/,
  );
  assert.throws(
    () =>
      readZipEntries(
        makeRawZip([{ name: 'secret.txt', data: 'x', flags: 0x1 }]),
      ),
    /encrypted ZIP entry/,
  );
  assert.throws(
    () =>
      readZipEntries(
        makeRawZip([{ name: 'odd.bin', method: 99, compressed: Buffer.from([1]) }]),
      ),
    /unsupported compression method/,
  );
  const bomb = Buffer.alloc(200_000, 0);
  const deflated = deflateRawSync(bomb);
  assert.throws(
    () =>
      readZipEntries(
        makeRawZip([
          {
            name: 'bomb.bin',
            method: 8,
            compressed: deflated,
            uncompressed: bomb.length,
          },
        ]),
      ),
    /compressed beyond the allowed ratio/,
  );
  assert.throws(
    () =>
      readZipEntries(
        makeRawZip([
          {
            name: 'big.bin',
            method: 8,
            compressed: Buffer.from([0]),
            uncompressed: contract.limits.singleFileBytes + 1,
          },
        ]),
      ),
    /single file/,
  );
  assert.throws(
    () =>
      readZipEntries(
        makeRawZip([
          {
            name: 'mismatch.bin',
            method: 8,
            compressed: deflateRawSync(Buffer.from('abc')),
            uncompressed: 10,
          },
        ]),
      ),
    /size mismatch/,
  );
  assert.throws(
    () =>
      readZipEntries(
        makeRawZip([{ name: 'META-INF/publisher.key', data: 'secret' }]),
      ),
    /signing material/,
  );
  assert.throws(
    () =>
      readZipEntries(
        makeRawZip([{ name: 'publisher.pem', data: 'secret' }]),
      ),
    /signing material/,
  );
  const validZip = makeRawZip([
    { name: 'ui/', data: '' },
    { name: 'ui/page.html', data: '<p>ok</p>' },
  ]);
  const read = readZipEntries(validZip);
  assert.deepEqual(read.map(([name]) => name), ['ui/page.html']);
  assert.throws(
    () => readZipEntries(validZip, { maxPackageBytes: 10 }),
    /too large/,
  );
  assert.throws(
    () => readZipEntries(validZip, { maxUnpackedBytes: 1 }),
    /expands to more than 1/,
  );
  assert.throws(
    () =>
      readZipEntries(
        makeRawZip([{ name: 'ui/page.html', data: '<p>tampered</p>', crc: 0x12345678 }]),
      ),
    /CRC mismatch/,
  );
});

test('manifest core validates contributions and trusted-only surfaces', () => {
  assert.doesNotThrow(() =>
    validateManifestCore(
      baseManifest({
        permissions: ['ui.view', 'ui.command'],
        contributes: {
          ui: {
            commands: [
              {
                id: 'close-all',
                title: 'Close plugin overlays',
                action: { kind: 'closeOverlays' },
              },
            ],
          },
        },
      }),
    ),
  );
  assert.throws(
    () =>
      validateManifestCore(
        baseManifest({
          contributes: {
            ui: { views: [{ id: 'main', title: 'Main', entry: 'ui/page.html' }] },
          },
        }),
      ),
    /requires `layouts`/,
  );
  assert.throws(
    () =>
      validateManifestCore(
        baseManifest({
          contributes: {
            ui: {
              views: [
                {
                  id: 'main',
                  title: 'Main',
                  layouts: ['chat'],
                  entry: 'ui/page.html',
                  component: 'MainView',
                },
              ],
            },
          },
        }),
      ),
    /outside the trusted runtime/,
  );
  assert.throws(
    () =>
      validateManifestCore(
        baseManifest({
          permissions: ['ui.view', 'ui.slot:missing'],
          contributes: {
            ui: { slots: [{ slot: 'missing', entry: 'ui/page.html', layouts: ['chat'] }] },
          },
        }),
      ),
    /is not a declared|unknown slot|not in the host/,
  );
  assert.doesNotThrow(() =>
    validateManifestCore(
      baseManifest({
        trusted: true,
        runtime: { ui: 'trusted', entry: 'main.js' },
        permissions: ['unsafe.renderer', 'ui.view', 'ui.sidebar'],
        contributes: {
          ui: {
            views: [
              {
                id: 'main',
                title: 'Main',
                layouts: ['chat'],
                component: 'MainView',
              },
            ],
            sidebarTabs: [
              {
                id: 'side',
                title: 'Side',
                sidebars: ['chat'],
                component: 'SideTab',
              },
            ],
          },
        },
      }),
    ),
  );
  assert.throws(
    () =>
      validateManifestCore(
        baseManifest({
          contributes: {
            agentTemplates: [
              {
                id: 'reviewer',
                name: 'Reviewer',
                instructions: 'Review.',
                capabilities: { shell_execution: true, extra: true },
              },
            ],
          },
        }),
      ),
    /unexpected property|permis/i,
  );
});

test('canonical JSON sorts keys recursively', () => {
  assert.equal(
    canonicalJson({ b: 1, a: { d: 2, c: [3, { z: 1, y: 2 }] } }),
    '{"a":{"c":[3,{"y":2,"z":1}],"d":2},"b":1}',
  );
});
