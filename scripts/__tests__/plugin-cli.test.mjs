import assert from 'node:assert/strict';
import { createPublicKey, verify as cryptoVerify } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

import {
  SIGNATURE_PATH,
  canonicalJson,
  readZipEntries,
  sha256,
  validateManifestCore,
  writeZip,
} from '../plugin/package-format.mjs';
import {
  baseManifest,
  keyPair,
  runCli,
  signedPackage,
  tempDir,
} from './plugin-test-helpers.mjs';

function unsignedPackage(manifest = baseManifest()) {
  return writeZip([
    ['manifest.json', Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`)],
    ['ui/page.html', Buffer.from('<!doctype html><p>unsigned</p>\n')],
  ]);
}

test('cli init scaffolds a coherent v2 plugin and refuses to overwrite', () => {
  const root = tempDir();
  const target = join(root, 'plugin');
  const result = runCli(['init', target, 'com.example.my-plugin']);
  assert.equal(result.status, 0, result.stderr);
  const manifest = JSON.parse(readFileSync(join(target, 'manifest.json'), 'utf8'));
  assert.equal(manifest.schemaVersion, 2);
  assert.equal(manifest.apiVersion, 2);
  assert.equal(manifest.id, 'com.example.my-plugin');
  assert.equal(manifest.publisher.id, 'example');
  assert.equal(manifest.publisher.keyId, 'example-2026');
  assert.equal(manifest.runtime.ui, 'sandbox');
  assert.equal(manifest.runtime.backend.kind, 'js');
  assert.equal(manifest.runtime.backend.entry, 'backend/index.html');
  assert.ok(manifest.permissions.includes('notifications'));
  assert.ok(manifest.permissions.includes('agent.skills'));
  assert.ok(manifest.permissions.includes('ui.slot:chat.composer.toolbar'));
  assert.deepEqual(manifest.contributes.ui.views[0].layouts, ['chat', 'code']);
  assert.deepEqual(manifest.contributes.skills, ['skills']);
  assert.ok(existsSync(join(target, 'backend', 'index.html')));
  assert.ok(existsSync(join(target, 'skills', 'example', 'SKILL.md')));
  const gitignore = readFileSync(join(target, '.gitignore'), 'utf8');
  assert.match(gitignore, /META-INF\/publisher\.pem/);
  assert.match(gitignore, /META-INF\/\*\.pub/);
  assert.match(gitignore, /\*\.zplugin/);
  assert.doesNotThrow(() => validateManifestCore(manifest));

  const out = join(root, 'plugin.zplugin');
  const packed = runCli([
    'pack',
    target,
    out,
    '--key',
    join(target, 'META-INF', 'publisher.pem'),
  ]);
  assert.equal(packed.status, 0, packed.stderr);
  const verified = runCli(['verify', out]);
  assert.equal(verified.status, 0, verified.stderr);
  assert.match(verified.stdout, /com\.example\.my-plugin@1\.0\.0/);

  writeFileSync(join(target, 'extra.txt'), 'keep');
  const again = runCli(['init', target, 'com.example.other']);
  assert.equal(again.status, 1);
  assert.match(again.stderr, /refusing to overwrite/);
  assert.equal(readFileSync(join(target, 'extra.txt'), 'utf8'), 'keep');

  const bad = runCli(['init', join(root, 'bad'), 'com.acme.com1']);
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /reserved by Windows/);
  assert.equal(existsSync(join(root, 'bad')), false);
});

test('cli registry derives minAppVersion, records package hashes and validates signatures', () => {
  const root = tempDir();
  const pluginDir = join(root, 'packages');
  mkdirSync(pluginDir);
  const registryKey = keyPair();
  const registryKeyPath = join(root, 'registry.pem');
  writeFileSync(registryKeyPath, registryKey.privateKeyPem);
  const alphaPath = join(pluginDir, 'alpha.zplugin');
  const alpha = signedPackage({
    manifest: baseManifest({ id: 'com.acme.alpha' }),
    out: alphaPath,
  });
  const starPath = join(pluginDir, 'star.zplugin');
  signedPackage({
    manifest: baseManifest({
      id: 'com.acme.star',
      version: '2.0.0',
      engines: { zylara: '*' },
    }),
    out: starPath,
  });
  const registryPath = join(root, 'registry.json');
  const result = runCli([
    'registry',
    pluginDir,
    '--base-url',
    'https://cdn.example/plugins',
    '--key',
    registryKeyPath,
    '--key-id',
    'reg-1',
    '--name',
    'Test registry',
    '--out',
    registryPath,
  ]);
  assert.equal(result.status, 0, result.stderr);
  const registry = JSON.parse(readFileSync(registryPath, 'utf8'));
  assert.equal(registry.schemaVersion, 1);
  assert.equal(registry.name, 'Test registry');
  assert.deepEqual(
    registry.plugins.map((plugin) => plugin.id),
    ['com.acme.alpha', 'com.acme.star'],
  );
  const alphaEntry = registry.plugins[0];
  assert.equal(alphaEntry.packageUrl, 'https://cdn.example/plugins/alpha.zplugin');
  assert.equal(alphaEntry.packageSha256, sha256(readFileSync(alphaPath)));
  assert.equal(alphaEntry.packageSize, readFileSync(alphaPath).length);
  assert.equal(alphaEntry.minAppVersion, '0.12.0');
  assert.equal(alphaEntry.publisher.keyId, 'test-key-2026');
  assert.equal(alphaEntry.publisher.publicKey, alpha.signature.publicKey);
  const starEntry = registry.plugins[1];
  assert.equal(starEntry.minAppVersion, '0.1.0');
  assert.equal(starEntry.version, '2.0.0');

  const { signature, ...payload } = registry;
  const digest = sha256(Buffer.from(canonicalJson(payload), 'utf8'));
  assert.equal(
    cryptoVerify(
      null,
      Buffer.from(digest, 'utf8'),
      createPublicKey(registryKey.publicKeyPem),
      Buffer.from(signature.signature, 'base64'),
    ),
    true,
  );

  const badDir = join(root, 'bad');
  mkdirSync(badDir);
  writeFileSync(join(badDir, 'unsigned.zplugin'), unsignedPackage());
  const unsignedResult = runCli([
    'registry',
    badDir,
    '--base-url',
    '',
    '--key',
    registryKeyPath,
    '--out',
    join(badDir, 'registry.json'),
  ]);
  assert.equal(unsignedResult.status, 1);
  assert.match(unsignedResult.stderr, /unsigned/);
  assert.equal(existsSync(join(badDir, 'registry.json')), false);
});

test('cli publish validates, copies and updates the registry safely', () => {
  const root = tempDir();
  const source = join(root, 'source.zplugin');
  signedPackage({ out: source });
  const registryDir = join(root, 'registry');
  const registryKey = keyPair();
  const registryKeyPath = join(root, 'registry.pem');
  writeFileSync(registryKeyPath, registryKey.privateKeyPem);
  const result = runCli([
    'publish',
    source,
    '--registry',
    registryDir,
    '--key',
    registryKeyPath,
    '--key-id',
    'reg-1',
    '--base-url',
    'https://cdn.example/plugins',
    '--channel',
    'beta',
  ]);
  assert.equal(result.status, 0, result.stderr);
  const target = join(registryDir, 'source.zplugin');
  assert.ok(existsSync(target));
  assert.deepEqual(readFileSync(target), readFileSync(source));
  const registry = JSON.parse(readFileSync(join(registryDir, 'registry.json'), 'utf8'));
  assert.equal(registry.plugins.length, 1);
  assert.equal(registry.plugins[0].channel, 'beta');
  assert.equal(
    registry.plugins[0].packageSha256,
    sha256(readFileSync(source)),
  );
  assert.equal(
    registry.plugins[0].packageUrl,
    'https://cdn.example/plugins/source.zplugin',
  );

  // Publishing a second package accumulates entries in the same registry.
  const second = join(root, 'second.zplugin');
  signedPackage({
    manifest: baseManifest({ id: 'com.acme.second', version: '2.0.0' }),
    out: second,
  });
  const secondResult = runCli([
    'publish',
    second,
    '--registry',
    registryDir,
    '--key',
    registryKeyPath,
    '--key-id',
    'reg-1',
    '--base-url',
    'https://cdn.example/plugins',
  ]);
  assert.equal(secondResult.status, 0, secondResult.stderr);
  const merged = JSON.parse(readFileSync(join(registryDir, 'registry.json'), 'utf8'));
  assert.deepEqual(
    merged.plugins.map((plugin) => plugin.id),
    ['com.acme.second', 'com.acme.test'],
  );

  // Publishing from a registry directory onto itself must not copy over itself.
  const selfDir = join(root, 'self');
  mkdirSync(selfDir);
  const selfPackage = join(selfDir, 'self.zplugin');
  signedPackage({ out: selfPackage });
  const before = sha256(readFileSync(selfPackage));
  const selfResult = runCli([
    'publish',
    selfPackage,
    '--registry',
    selfDir,
    '--key',
    registryKeyPath,
    '--base-url',
    '',
  ]);
  assert.equal(selfResult.status, 0, selfResult.stderr);
  assert.equal(sha256(readFileSync(selfPackage)), before);
  assert.ok(existsSync(join(selfDir, 'registry.json')));

  const unsignedDir = join(root, 'unsigned');
  mkdirSync(unsignedDir);
  const unsignedPath = join(unsignedDir, 'unsigned.zplugin');
  writeFileSync(unsignedPath, unsignedPackage());
  const unsignedResult = runCli([
    'publish',
    unsignedPath,
    '--registry',
    join(root, 'unsigned-registry'),
    '--key',
    registryKeyPath,
  ]);
  assert.equal(unsignedResult.status, 1);
  assert.match(unsignedResult.stderr, /unsigned/);
  assert.equal(existsSync(join(root, 'unsigned-registry', 'unsigned.zplugin')), false);
});

test('cli verify/sign/dev/pack reject tampered packages and signing material', () => {
  const root = tempDir();
  const key = keyPair();
  const keyPath = join(root, 'key.pem');
  writeFileSync(keyPath, key.privateKeyPem);

  const unsignedPath = join(root, 'unsigned.zplugin');
  writeFileSync(unsignedPath, unsignedPackage());
  const unsignedVerify = runCli(['verify', unsignedPath]);
  assert.equal(unsignedVerify.status, 1);
  assert.match(unsignedVerify.stderr, /unsigned/);

  const signedOut = join(root, 'signed.zplugin');
  const signResult = runCli([
    'sign',
    unsignedPath,
    '--key',
    keyPath,
    '--out',
    signedOut,
  ]);
  assert.equal(signResult.status, 0, signResult.stderr);
  const signedVerify = runCli(['verify', signedOut]);
  assert.equal(signedVerify.status, 0, signedVerify.stderr);
  assert.match(signedVerify.stdout, /com\.acme\.test@1\.0\.0/);

  const pkg = signedPackage({ key });
  const entries = readZipEntries(pkg.zip);
  const tampered = writeZip(
    entries
      .map(([name, bytes]) =>
        name === 'ui/page.html'
          ? [name, Buffer.from('<!doctype html><p>tampered</p>')]
          : [name, bytes],
      )
      .sort(([a], [b]) => (a < b ? -1 : 1)),
  );
  const tamperedPath = join(root, 'tampered.zplugin');
  writeFileSync(tamperedPath, tampered);
  const tamperedVerify = runCli(['verify', tamperedPath]);
  assert.equal(tamperedVerify.status, 1);
  assert.match(tamperedVerify.stderr, /package hash mismatch/);

  const folder = join(root, 'folder');
  mkdirSync(join(folder, 'ui'), { recursive: true });
  mkdirSync(join(folder, 'META-INF'), { recursive: true });
  writeFileSync(
    join(folder, 'manifest.json'),
    JSON.stringify(baseManifest(), null, 2),
  );
  writeFileSync(join(folder, 'ui', 'page.html'), '<p>ok</p>');
  writeFileSync(join(folder, 'META-INF', 'signing.key'), 'secret');
  const packResult = runCli(['pack', folder, join(root, 'out.zplugin')]);
  assert.equal(packResult.status, 1);
  assert.match(packResult.stderr, /signing material/);

  // Pack refuses a signature identity that would not verify against the manifest.
  const bindingFolder = join(root, 'binding');
  mkdirSync(join(bindingFolder, 'ui'), { recursive: true });
  writeFileSync(
    join(bindingFolder, 'manifest.json'),
    JSON.stringify(baseManifest(), null, 2),
  );
  writeFileSync(join(bindingFolder, 'ui', 'page.html'), '<p>ok</p>');
  const wrongPublisher = runCli([
    'pack',
    bindingFolder,
    join(root, 'wrong-publisher.zplugin'),
    '--key',
    keyPath,
    '--publisher',
    'other',
  ]);
  assert.equal(wrongPublisher.status, 1);
  assert.match(wrongPublisher.stderr, /does not match manifest publisher/);
  const wrongKey = runCli([
    'pack',
    bindingFolder,
    join(root, 'wrong-key.zplugin'),
    '--key',
    keyPath,
    '--key-id',
    'other-key',
  ]);
  assert.equal(wrongKey.status, 1);
  assert.match(wrongKey.stderr, /does not match manifest keyId/);

  const devFolder = join(root, 'dev');
  mkdirSync(join(devFolder, 'ui'), { recursive: true });
  writeFileSync(
    join(devFolder, 'manifest.json'),
    JSON.stringify(baseManifest(), null, 2),
  );
  writeFileSync(join(devFolder, 'ui', 'page.html'), '<p>ok</p>');
  const devResult = runCli(['dev', devFolder]);
  assert.equal(devResult.status, 0, devResult.stderr);
  assert.match(devResult.stdout, /com\.acme\.test@1\.0\.0/);

  // SIGNATURE_PATH helper is part of the signed-package contract.
  assert.ok(entries.some(([name]) => name === SIGNATURE_PATH));
});
