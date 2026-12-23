import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

import {
  sha256,
  verifyPackageFile,
} from '../plugin/package-format.mjs';
import {
  repoRoot,
  runNode,
  tempDir,
} from './plugin-test-helpers.mjs';

const fixturesRoot = join(repoRoot, 'plugins', 'fixtures');

const FIXTURES = [
  { file: 'sandbox-demo-1.2.0.zplugin', id: 'com.acme.notes', minApp: '0.10.0' },
  { file: 'trusted-demo-1.0.0.zplugin', id: 'com.acme.trusted-demo', minApp: '0.10.0' },
  { file: 'provider-demo-1.0.0.zplugin', id: 'com.acme.gateway', minApp: '0.11.0' },
  { file: 'modes-demo-1.0.0.zplugin', id: 'com.acme.modes', minApp: '0.12.0' },
  { file: 'surfaces-demo-1.0.0.zplugin', id: 'com.acme.surfaces', minApp: '0.12.0' },
];

test('every fixture package verifies, uses v2 and matches the signed registry', () => {
  const registry = JSON.parse(
    readFileSync(join(fixturesRoot, 'registry.json'), 'utf8'),
  );
  const byUrl = new Map(registry.plugins.map((plugin) => [plugin.packageUrl, plugin]));
  for (const fixture of FIXTURES) {
    const path = join(fixturesRoot, fixture.file);
    const verified = verifyPackageFile(path);
    assert.equal(verified.manifest.schemaVersion, 2, fixture.file);
    assert.equal(verified.manifest.apiVersion, 2, fixture.file);
    assert.equal(verified.id, fixture.id, fixture.file);
    const entry = byUrl.get(fixture.file);
    assert.ok(entry, `registry entry for ${fixture.file}`);
    assert.equal(entry.id, fixture.id);
    assert.equal(entry.version, verified.manifest.version);
    assert.equal(entry.packageSha256, sha256(readFileSync(path)));
    assert.equal(entry.packageSize, readFileSync(path).length);
    assert.equal(entry.minAppVersion, fixture.minApp);
  }
  const trusted = JSON.parse(
    readFileSync(join(fixturesRoot, 'trusted-demo', 'manifest.json'), 'utf8'),
  );
  assert.ok(trusted.permissions.includes('commands'));
  assert.ok(trusted.permissions.includes('ui.command'));
  const main = readFileSync(
    join(fixturesRoot, 'trusted-demo', 'main.js'),
    'utf8',
  );
  assert.ok(!main.includes('host.events'));
  assert.ok(main.includes("host.on('layout/changed'"));
});

test('fixture check mode verifies without rewriting', () => {
  const result = runNode(
    join(repoRoot, 'scripts', 'plugin', 'build-fixtures.mjs'),
    ['--check'],
    { cwd: tempDir() },
  );
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /5 packages and registry verified/);
});

test('trusted-demo main.js runs against a simulated host', () => {
  const source = readFileSync(join(fixturesRoot, 'trusted-demo', 'main.js'), 'utf8');
  const calls = [];
  const listeners = new Map();
  let definition = null;
  const host = {
    plugin: {
      id: 'com.acme.trusted-demo',
      permissions: [{ granted: true }, { granted: false }],
    },
    react: {
      createElement: (...args) => ({ type: args[0], args }),
      useState: (value) => [value, () => {}],
      Fragment: Symbol('Fragment'),
    },
    reactDom: {},
    registerPlugin(value) {
      definition = value;
    },
    registerView(...args) {
      calls.push(['registerView', ...args]);
    },
    registerPanel(...args) {
      calls.push(['registerPanel', ...args]);
    },
    registerComponent(...args) {
      calls.push(['registerComponent', ...args]);
    },
    registerSlot(...args) {
      calls.push(['registerSlot', ...args]);
    },
    replaceComponent(...args) {
      calls.push(['replaceComponent', ...args]);
    },
    wrapComponent(...args) {
      calls.push(['wrapComponent', ...args]);
    },
    registerToolHandler(...args) {
      calls.push(['registerToolHandler', ...args]);
    },
    registerCommandHandler(...args) {
      calls.push(['registerCommandHandler', ...args]);
    },
    addGlobalCss(...args) {
      calls.push(['addGlobalCss', ...args]);
    },
    on(event, handler) {
      listeners.set(event, handler);
      calls.push(['on', event]);
      return () => listeners.delete(event);
    },
    log(...args) {
      calls.push(['log', ...args]);
    },
    rpc(method) {
      calls.push(['rpc', method]);
      return Promise.resolve({ ok: true });
    },
    ui: {
      registerSlot(...args) {
        calls.push(['ui.registerSlot', ...args]);
      },
      registerGenuiComponent(...args) {
        calls.push(['ui.registerGenuiComponent', ...args]);
      },
      registerPreset(...args) {
        calls.push(['ui.registerPreset', ...args]);
      },
      addCss(...args) {
        calls.push(['ui.addCss', ...args]);
      },
      openPage(...args) {
        calls.push(['ui.openPage', ...args]);
      },
      toast(...args) {
        calls.push(['ui.toast', ...args]);
      },
    },
    commands: {
      register(...args) {
        calls.push(['commands.register', ...args]);
      },
    },
  };
  new Function('host', `${source}\n`)(host);
  assert.ok(definition, 'main.js must call host.registerPlugin');
  assert.equal(typeof definition.activate, 'function');
  definition.activate(host);
  assert.ok(listeners.has('layout/changed'));
  listeners.get('layout/changed')({ layout: 'code' });
  assert.ok(
    calls.some(
      (entry) =>
        entry[0] === 'log' &&
        entry[1] === 'debug' &&
        String(entry[2]).includes('layout code'),
    ),
  );
  assert.ok(calls.some((entry) => entry[0] === 'ui.registerSlot'));
  assert.ok(calls.some((entry) => entry[0] === 'ui.registerGenuiComponent'));
  assert.ok(calls.some((entry) => entry[0] === 'commands.register'));
  assert.ok(
    calls.some(
      (entry) => entry[0] === 'registerCommandHandler' && entry[1] === 'ping',
    ),
  );
  assert.ok(calls.some((entry) => entry[0] === 'registerToolHandler' && entry[1] === 'trusted_echo'));
  assert.ok(calls.some((entry) => entry[0] === 'addGlobalCss'));
});
