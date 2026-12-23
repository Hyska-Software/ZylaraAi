import assert from 'node:assert/strict';
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

import { contract, writeZip } from '../plugin/package-format.mjs';
import {
  baseManifest,
  runNode,
  reviewPath,
  signedPackage,
  tempDir,
} from './plugin-test-helpers.mjs';

function review(args) {
  return runNode(reviewPath, args);
}

function reports(result) {
  return JSON.parse(result.stdout);
}

test('review accepts a low-risk signed package and reports signature details', () => {
  const root = tempDir();
  const path = join(root, 'low.zplugin');
  signedPackage({ out: path });
  const result = review([path, '--json']);
  assert.equal(result.status, 0, result.stderr);
  const [report] = reports(result);
  assert.equal(report.ok, true);
  assert.equal(report.reviewRequired, false);
  assert.equal(report.plugin.id, 'com.acme.test');
  assert.equal(report.signature.verified, true);
  assert.equal(report.signature.publisherId, 'acme');
  assert.equal(report.signature.keyId, 'test-key-2026');
  assert.deepEqual(report.errors, []);
});

test('review requires explicit flags for trusted/high-risk and binary packages', () => {
  const root = tempDir();
  const highRiskPath = join(root, 'high-risk.zplugin');
  signedPackage({
    manifest: baseManifest({
      permissions: ['ui.view', 'storage', 'agent.tools'],
    }),
    out: highRiskPath,
  });
  const blocked = review([highRiskPath, '--json']);
  assert.equal(blocked.status, 1);
  const [blockedReport] = reports(blocked);
  assert.equal(blockedReport.ok, false);
  assert.equal(blockedReport.reviewRequired, true);
  assert.ok(blockedReport.errors.some((error) => error.includes('--allow-high-risk')));

  const allowed = review([highRiskPath, '--json', '--allow-high-risk']);
  assert.equal(allowed.status, 0, allowed.stderr);
  const [allowedReport] = reports(allowed);
  assert.equal(allowedReport.ok, true);
  assert.equal(allowedReport.reviewRequired, true);

  const trustedPath = join(root, 'trusted.zplugin');
  signedPackage({
    manifest: baseManifest({
      trusted: true,
      runtime: { ui: 'trusted', entry: 'main.js' },
      permissions: ['unsafe.renderer', 'ui.view', 'storage'],
    }),
    files: [['main.js', Buffer.from('host.registerPlugin({ activate() {} });\n')]],
    out: trustedPath,
  });
  const trustedBlocked = review([trustedPath, '--json']);
  assert.equal(trustedBlocked.status, 1);
  assert.equal(reports(trustedBlocked)[0].reviewRequired, true);
  const trustedAllowed = review([trustedPath, '--json', '--allow-high-risk']);
  assert.equal(trustedAllowed.status, 0, trustedAllowed.stderr);
  assert.equal(reports(trustedAllowed)[0].plugin.trusted, true);

  const binaryPath = join(root, 'binary.zplugin');
  signedPackage({
    files: [['bin/tool.bin', Buffer.from([0x00, 0x01, 0x02, 0x03])]],
    out: binaryPath,
  });
  const binaryBlocked = review([binaryPath, '--json']);
  assert.equal(binaryBlocked.status, 1);
  const [binaryReport] = reports(binaryBlocked);
  assert.equal(binaryReport.ok, false);
  assert.ok(binaryReport.errors.some((error) => error.includes('--allow-binaries')));
  assert.equal(binaryReport.binaries.length, 1);

  const binaryAllowed = review([binaryPath, '--json', '--allow-binaries']);
  assert.equal(binaryAllowed.status, 0, binaryAllowed.stderr);
  assert.equal(reports(binaryAllowed)[0].ok, true);
});

test('review rejects reserved permissions and invalid scopes', () => {
  const root = tempDir();
  const reservedPath = join(root, 'reserved.zplugin');
  signedPackage({
    manifest: baseManifest({ permissions: ['ui.view', 'process.spawn'] }),
    out: reservedPath,
  });
  const reserved = review([reservedPath, '--json']);
  assert.equal(reserved.status, 1);
  const [reservedReport] = reports(reserved);
  assert.equal(reservedReport.ok, false);
  assert.match(reservedReport.error, /PLUGIN_PERMISSION_RESERVED/);

  const reservedSlot = contract.reservedSlots?.[0];
  assert.ok(reservedSlot, 'contract must declare reserved slots');
  for (const permission of [
    'ui.slot:missing',
    `ui.slot:${reservedSlot}`,
    'ui.override:missing',
    'fs.read:relative/path',
    'net:https://api.example.com/x',
    'events:nope',
    'net',
    'ui.slot',
  ]) {
    const path = join(
      root,
      `scope-${Buffer.from(permission).toString('hex').slice(0, 16)}.zplugin`,
    );
    signedPackage({
      manifest: baseManifest({ permissions: ['ui.view', permission] }),
      out: path,
    });
    const result = review([path, '--json']);
    assert.equal(result.status, 1, permission);
    assert.equal(reports(result)[0].ok, false, permission);
  }
});

test('review fails on unsigned packages and reports invalid inputs', () => {
  const root = tempDir();
  const unsignedPath = join(root, 'unsigned.zplugin');
  writeFileSync(
    unsignedPath,
    writeZip([
      ['manifest.json', Buffer.from(JSON.stringify(baseManifest()))],
      ['ui/page.html', Buffer.from('<p>unsigned</p>')],
    ]),
  );
  const unsigned = review([unsignedPath, '--json']);
  assert.equal(unsigned.status, 1);
  const [report] = reports(unsigned);
  assert.equal(report.ok, false);
  assert.match(report.error, /unsigned/);

  const missing = review(['--json']);
  assert.equal(missing.status, 1);

  const missingFile = review([join(root, 'nope.zplugin'), '--json']);
  assert.equal(missingFile.status, 1);
  assert.equal(reports(missingFile)[0].ok, false);
  assert.equal(existsSync(join(root, 'nope.zplugin')), false);
});

test('review blocks suspicious patterns padded with NUL/large files unless explicitly allowed', () => {
  const root = tempDir();
  const suspiciousPath = join(root, 'suspicious.zplugin');
  const padded = Buffer.concat([
    Buffer.alloc(2 * 1024 * 1024 + 16, 0),
    Buffer.from('const cp = require("node:child_process");\n'),
  ]);
  signedPackage({
    manifest: baseManifest(),
    files: [['ui/script.js', padded]],
    out: suspiciousPath,
  });
  const blocked = review([suspiciousPath, '--json']);
  assert.equal(blocked.status, 1);
  const [blockedReport] = reports(blocked);
  assert.equal(blockedReport.ok, false);
  assert.equal(blockedReport.reviewRequired, true);
  assert.deepEqual(blockedReport.suspicious, ['ui/script.js']);
  assert.ok(blockedReport.errors.some((error) => error.includes('--allow-suspicious')));

  const allowed = review([suspiciousPath, '--json', '--allow-suspicious']);
  assert.equal(allowed.status, 0, allowed.stderr);
  assert.equal(reports(allowed)[0].ok, true);
});
