#!/usr/bin/env node
/**
 * zylara-plugin review — CI gate for `.zplugin` packages.
 *
 * Usage:
 *   node scripts/plugin/review.mjs <file.zplugin> [more.zplugin] [--json]
 *     [--allow-high-risk] [--allow-binaries] [--allow-suspicious]
 *
 * Checks ZIP safety/limits (before inflating), manifest shape/ids/versions,
 * declared permissions against the canonical contract (including exact scopes),
 * publisher signature/key binding, binary payloads and a small heuristic set of
 * dangerous shell/JS patterns.
 *
 * Exit codes:
 *   1 — invalid package, signature/manifest/permission error, or a trusted /
 *       high-risk / binary / suspicious package without the matching explicit flag.
 *   0 — every package passed (possibly with `reviewRequired: true` when the
 *       matching explicit acknowledgement flags were passed).
 *
 * `--allow-high-risk` is a human review acknowledgement for trusted/high-risk
 * permissions, `--allow-binaries` acknowledges native/binary payloads and
 * `--allow-suspicious` acknowledges heuristic dangerous-pattern hits. No flag
 * disables the checks. This is a deterministic static review, not an antivirus:
 * trusted plugins and native binaries still require manual review.
 */
import { createHash } from 'node:crypto';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import {
  PERMISSION_SPECS,
  contract,
  readPackageFile,
  validateManifestCore,
} from './package-format.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
export { root };
export { contract };

const BINARY_EXTENSIONS = new Set([
  '.exe', '.dll', '.node', '.so', '.dylib', '.wasm', '.bin', '.msi', '.scr', '.com', '.bat', '.cmd', '.ps1',
]);
const SUSPICIOUS = [
  /powershell(?:\.exe)?\s+-(?:enc|encodedcommand)/i,
  /cmd(?:\.exe)?\s+\/c/i,
  /base64\s+-d/i,
  /eval\s*\(\s*atob\s*\(/i,
  /child_process/,
  /process\.binding/,
  /require\s*\(\s*['"]node:(?:child_process|fs)['"]\s*\)/,
];

function extname(path) {
  const index = path.lastIndexOf('.');
  return index < 0 ? '' : path.slice(index);
}

export function reviewOne(path, options = {}) {
  const allowHighRisk = options.allowHighRisk === true;
  const allowBinaries = options.allowBinaries === true;
  const allowSuspicious = options.allowSuspicious === true;
  let result;
  try {
    result = readPackageFile(resolve(path), { requireSignature: true });
  } catch (error) {
    throw new Error(error.message);
  }
  const { manifest, files, signature } = result;
  try {
    validateManifestCore(manifest);
  } catch (error) {
    throw new Error(error.message);
  }
  const permissions = Array.isArray(manifest.permissions) ? manifest.permissions : [];
  const permissionRisks = permissions.map((permission) => {
    const base = permission.split(':')[0];
    const spec = PERMISSION_SPECS.get(base);
    if (!spec) throw new Error(`unknown permission: ${permission}`);
    return {
      id: permission,
      risk: spec.risk,
      trustedOnly: Boolean(spec.trustedOnly),
    };
  });
  const binaries = files
    .filter(([name]) => BINARY_EXTENSIONS.has(extname(name).toLowerCase()))
    .map(([name, bytes]) => ({ path: name, bytes: bytes.length, sha256: sha256Hex(bytes) }));
  const suspicious = [];
  for (const [name, bytes] of files) {
    // Scan the entire textual payload; NUL bytes are stripped rather than
    // skipping the file so padding/shell text cannot hide a pattern.
    const text = bytes.toString('utf8').replaceAll('\u0000', '');
    if (SUSPICIOUS.some((pattern) => pattern.test(text))) suspicious.push(name);
  }
  const highRisk = permissionRisks.some(
    (permission) => permission.risk === 'high' || permission.risk === 'critical',
  );
  const trusted = manifest.trusted === true || manifest.runtime?.ui === 'trusted';
  const reviewRequired = trusted || highRisk || binaries.length > 0 || suspicious.length > 0;
  const errors = [];
  if (binaries.length > 0 && !allowBinaries) {
    errors.push('native/binary payloads require explicit review (--allow-binaries)');
  }
  if ((trusted || highRisk) && !allowHighRisk) {
    errors.push('trusted/high-risk permissions require manual review (--allow-high-risk)');
  }
  if (suspicious.length > 0 && !allowSuspicious) {
    errors.push('suspicious shell/JS patterns require manual review (--allow-suspicious)');
  }
  return {
    file: path,
    ok: errors.length === 0,
    reviewRequired,
    plugin: {
      id: manifest.id,
      name: manifest.name,
      version: manifest.version,
      apiVersion: manifest.apiVersion,
      runtime: manifest.runtime?.ui,
      publisher: manifest.publisher,
      trusted,
      permissions: permissionRisks,
    },
    signature: {
      keyId: signature.keyId,
      publisherId: signature.publisherId,
      packageHash: signature.packageHash,
      verified: true,
    },
    binaries,
    suspicious,
    errors,
  };
}

function sha256Hex(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

function printReport(report) {
  console.log(`${report.ok ? 'PASS' : 'FAIL'} ${report.file}`);
  if (report.error) {
    console.log(`  error: ${report.error}`);
    return;
  }
  console.log(
    `  ${report.plugin.id}@${report.plugin.version} publisher ${report.plugin.publisher.id}/${report.signature.keyId}`,
  );
  const risky = report.plugin.permissions.filter(
    (permission) => permission.risk === 'high' || permission.risk === 'critical',
  );
  if (risky.length) {
    console.log(`  high-risk permissions: ${risky.map((permission) => permission.id).join(', ')}`);
  }
  if (report.binaries.length) {
    console.log(`  binaries: ${report.binaries.map((binary) => binary.path).join(', ')}`);
  }
  if (report.suspicious.length) {
    console.log(`  suspicious text: ${report.suspicious.join(', ')}`);
  }
  for (const error of report.errors) console.log(`  error: ${error}`);
}

export function main(argv = process.argv.slice(2)) {
  const json = argv.includes('--json');
  const allowHighRisk = argv.includes('--allow-high-risk');
  const allowBinaries = argv.includes('--allow-binaries');
  const allowSuspicious = argv.includes('--allow-suspicious');
  const paths = argv.filter((argument) => !argument.startsWith('--'));
  if (paths.length === 0) {
    console.error('zylara-plugin review: pass at least one .zplugin package');
    return 1;
  }
  const reports = [];
  let failed = false;
  for (const path of paths) {
    try {
      const report = reviewOne(resolve(path), {
        allowHighRisk,
        allowBinaries,
        allowSuspicious,
      });
      reports.push(report);
      if (!report.ok) failed = true;
    } catch (error) {
      failed = true;
      reports.push({ file: path, ok: false, error: error.message });
    }
  }
  if (json) {
    console.log(JSON.stringify(reports, null, 2));
  } else {
    for (const report of reports) printReport(report);
  }
  return failed ? 1 : 0;
}

if (import.meta.url === pathToFileURL(resolve(process.argv[1] ?? '')).href) {
  process.exitCode = main();
}
