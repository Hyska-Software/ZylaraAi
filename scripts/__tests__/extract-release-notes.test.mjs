import assert from 'node:assert/strict';
import test from 'node:test';

import { extractReleaseNotes } from '../extract-release-notes.mjs';

const changelog = [
  '# Changelog',
  '',
  '## 0.19.3 — Unreleased',
  '',
  '### ADDED',
  '- Shared channel workspaces.',
  '',
  '### IMPROVED',
  '- Typing presence in channels.',
  '',
  '## 0.19.2 — December 15, 2026',
  '',
  '### FIXED',
  '- An older change.',
].join('\n');

test('extracts one version body without the title or following release', () => {
  assert.equal(
    extractReleaseNotes(changelog, '0.19.3'),
    '### ADDED\n- Shared channel workspaces.\n\n### IMPROVED\n- Typing presence in channels.\n',
  );
});

test('matches the exact version rather than a longer version prefix', () => {
  assert.throws(
    () => extractReleaseNotes(changelog, '0.19'),
    /No changelog section found for version 0\.19/,
  );
});

test('rejects missing, duplicate, and empty version sections', () => {
  assert.throws(() => extractReleaseNotes(changelog, '9.9.9'), /No changelog section/);
  assert.throws(
    () => extractReleaseNotes(`${changelog}\n\n## 0.19.3 — Duplicate\n\n### FIXED\n- Duplicate.`, '0.19.3'),
    /Multiple changelog sections found/,
  );
  assert.throws(
    () => extractReleaseNotes('# Changelog\n\n## 0.19.3 — Unreleased\n\n## 0.19.2', '0.19.3'),
    /Changelog section for version 0\.19\.3 is empty/,
  );
});
