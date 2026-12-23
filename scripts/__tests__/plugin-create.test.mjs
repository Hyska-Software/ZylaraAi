import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

import { validateManifestCore } from '../plugin/package-format.mjs';
import {
  createPath,
  runCli,
  runNode,
  tempDir,
} from './plugin-test-helpers.mjs';
import {
  pluginNameFromId,
  publisherIdFromPluginId,
  validatePluginId,
} from '../../packages/create-zylara-plugin/index.mjs';

test('create-zylara-plugin validates full Rust plugin id rules', () => {
  for (const id of [
    'com.example.my-plugin',
    'com.acme.my_plugin',
    'com.acme.com10',
    'my-plugin',
  ]) {
    assert.doesNotThrow(() => validatePluginId(id), id);
  }
  for (const id of [
    'com.acme.com1',
    'com.con',
    'com.zylara.foo',
    'app.zylara.foo',
    'zylara.github',
    'a',
    'Com.Acme',
    'com.acme..x',
    'com.acme_',
    '_com.acme',
    'com/acme',
    'a_b',
  ]) {
    assert.throws(() => validatePluginId(id), id);
  }
  assert.equal(pluginNameFromId('com.example.my-plugin'), 'my-plugin');
  assert.equal(pluginNameFromId('com.acme.my_plugin'), 'my_plugin');
  assert.equal(pluginNameFromId('com.example.plugin'), 'plugin');
  assert.equal(pluginNameFromId('com.example.my-plugin'), 'my-plugin');
  assert.notEqual(pluginNameFromId('com.example.my-plugin'), 'plugin');
  assert.equal(publisherIdFromPluginId('com.example.my-plugin'), 'example');
  assert.equal(publisherIdFromPluginId('example.my-plugin'), 'example');
});

test('create-zylara-plugin generates a coherent v2 plugin with .gitignore and keys', () => {
  const root = tempDir();
  const target = join(root, 'my-plugin');
  const result = runNode(createPath, [target, 'com.example.my-plugin']);
  assert.equal(result.status, 0, result.stderr);
  const manifest = JSON.parse(readFileSync(join(target, 'manifest.json'), 'utf8'));
  assert.equal(manifest.schemaVersion, 2);
  assert.equal(manifest.apiVersion, 2);
  assert.equal(manifest.id, 'com.example.my-plugin');
  assert.equal(manifest.name, 'my-plugin');
  assert.equal(manifest.publisher.id, 'example');
  assert.equal(manifest.publisher.keyId, 'dev-2026');
  assert.equal(manifest.runtime.ui, 'sandbox');
  assert.equal(manifest.runtime.backend.entry, 'backend/index.html');
  assert.ok(manifest.permissions.includes('agent.skills'));
  assert.ok(manifest.permissions.includes('ui.slot:chat.composer.toolbar'));
  assert.deepEqual(manifest.contributes.ui.views[0].layouts, ['chat', 'code', 'agent']);
  assert.doesNotThrow(() => validateManifestCore(manifest));

  const gitignore = readFileSync(join(target, '.gitignore'), 'utf8');
  assert.match(gitignore, /META-INF\/publisher\.pem/);
  assert.match(gitignore, /META-INF\/\*\.pub/);
  assert.match(gitignore, /\*\.zplugin/);
  assert.ok(existsSync(join(target, 'META-INF', 'publisher.pem')));
  assert.ok(existsSync(join(target, 'META-INF', 'publisher.pub')));
  for (const file of readdirSync(target, { recursive: true })) {
    if (typeof file !== 'string' || !file.endsWith('.md')) continue;
    // No template placeholder may leak into generated files.
    if (file.endsWith('README.md')) {
      const body = readFileSync(join(target, file), 'utf8');
      assert.ok(!body.includes('__PLUGIN_ID__'));
      assert.ok(!body.includes('__PLUGIN_NAME__'));
      assert.ok(!body.includes('__PUBLISHER_ID__'));
    }
  }
  const readme = readFileSync(join(target, 'README.md'), 'utf8');
  assert.ok(!readme.includes('__PLUGIN_ID__'));
  assert.ok(!readme.includes('__PUBLISHER_ID__'));

  // Template coherent with the CLI: pack and verify the generated plugin.
  const out = join(root, 'my-plugin.zplugin');
  const packed = runCli(['pack', target, out, '--key', join(target, 'META-INF', 'publisher.pem')]);
  assert.equal(packed.status, 0, packed.stderr);
  const verified = runCli(['verify', out]);
  assert.equal(verified.status, 0, verified.stderr);
  assert.match(verified.stdout, /com\.example\.my-plugin@0\.1\.0/);
});

test('create-zylara-plugin rejects invalid ids and non-empty targets', () => {
  const root = tempDir();
  const badTarget = join(root, 'bad');
  const badResult = runNode(createPath, [badTarget, 'com.acme.com1']);
  assert.equal(badResult.status, 1);
  assert.match(badResult.stderr, /invalid plugin id/);
  assert.equal(existsSync(badTarget), false);

  const reservedResult = runNode(createPath, [join(root, 'reserved'), 'com.zylara.demo']);
  assert.equal(reservedResult.status, 1);
  assert.match(reservedResult.stderr, /invalid plugin id/);

  const existing = join(root, 'existing');
  mkdirSync(existing);
  writeFileSync(join(existing, 'keep.txt'), 'keep');
  const nonEmpty = runNode(createPath, [existing, 'com.example.demo']);
  assert.equal(nonEmpty.status, 1);
  assert.match(nonEmpty.stderr, /not empty/);
  assert.equal(readFileSync(join(existing, 'keep.txt'), 'utf8'), 'keep');

  const underscoreTarget = join(root, 'underscore');
  const underscore = runNode(createPath, [underscoreTarget, 'com.acme.my_plugin']);
  assert.equal(underscore.status, 0, underscore.stderr);
  const manifest = JSON.parse(readFileSync(join(underscoreTarget, 'manifest.json'), 'utf8'));
  assert.equal(manifest.id, 'com.acme.my_plugin');
  assert.equal(manifest.name, 'my_plugin');
});
