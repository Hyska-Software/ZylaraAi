/**
 * SemVer ordering for plugin registry versions. Mirrors
 * `src-tauri/src/update/version.rs::is_newer` (including the numeric fallback
 * for legacy/non-SemVer values).
 */
interface ParsedVersion {
  core: [number, number, number];
  prerelease: string[];
}

function parseVersion(value: string): ParsedVersion | null {
  const trimmed = value.trim().replace(/^[vV]+/, '');
  if (!trimmed) return null;
  const withoutBuild = trimmed.split('+')[0] ?? '';
  const dash = withoutBuild.indexOf('-');
  const core = dash >= 0 ? withoutBuild.slice(0, dash) : withoutBuild;
  const prerelease = dash >= 0 ? withoutBuild.slice(dash + 1) : null;
  const parts = core.split('.');
  if (parts.length === 0 || parts.length > 3) return null;
  const numbers: [number, number, number] = [0, 0, 0];
  for (let index = 0; index < parts.length; index += 1) {
    const part = parts[index] ?? '';
    if (!/^[0-9]+$/.test(part)) return null;
    const parsed = Number(part);
    if (!Number.isSafeInteger(parsed)) return null;
    numbers[index] = parsed;
  }
  if (prerelease === '') return null;
  if (prerelease) {
    for (const identifier of prerelease.split('.')) {
      if (!identifier) return null;
      if (!/^[0-9A-Za-z-]+$/.test(identifier)) return null;
    }
  }
  return {
    core: numbers,
    prerelease: prerelease ? prerelease.split('.') : [],
  };
}

function compareIdentifier(left: string, right: string): number {
  const leftNumeric = /^[0-9]+$/.test(left);
  const rightNumeric = /^[0-9]+$/.test(right);
  if (leftNumeric && rightNumeric) {
    const a = BigInt(left);
    const b = BigInt(right);
    return a === b ? 0 : a > b ? 1 : -1;
  }
  if (leftNumeric !== rightNumeric) return leftNumeric ? -1 : 1;
  return left === right ? 0 : left > right ? 1 : -1;
}

function compareVersions(left: ParsedVersion, right: ParsedVersion): number {
  for (let index = 0; index < 3; index += 1) {
    const a = left.core[index] ?? 0;
    const b = right.core[index] ?? 0;
    if (a !== b) return a > b ? 1 : -1;
  }
  if (left.prerelease.length === 0 && right.prerelease.length === 0) return 0;
  if (left.prerelease.length === 0) return 1;
  if (right.prerelease.length === 0) return -1;
  const length = Math.max(left.prerelease.length, right.prerelease.length);
  for (let index = 0; index < length; index += 1) {
    const a = left.prerelease[index];
    const b = right.prerelease[index];
    if (a === undefined) return -1;
    if (b === undefined) return 1;
    const ordering = compareIdentifier(a, b);
    if (ordering !== 0) return ordering;
  }
  return 0;
}

function numericFallback(value: string): number[] {
  return (value.match(/[0-9]+/g) ?? [])
    .map((part) => Number(part))
    .filter((part) => Number.isSafeInteger(part));
}

/** Whether `candidate` is strictly newer than `current`. */
export function pluginVersionIsNewer(candidate: string, current: string): boolean {
  const left = parseVersion(candidate);
  const right = parseVersion(current);
  if (left && right) return compareVersions(left, right) > 0;
  const leftParts = numericFallback(candidate);
  const rightParts = numericFallback(current);
  const length = Math.max(leftParts.length, rightParts.length);
  for (let index = 0; index < length; index += 1) {
    const a = leftParts[index] ?? 0;
    const b = rightParts[index] ?? 0;
    if (a !== b) return a > b;
  }
  return false;
}
