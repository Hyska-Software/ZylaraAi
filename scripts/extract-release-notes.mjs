import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export function extractReleaseNotes(changelog, version) {
  if (typeof version !== 'string' || !version.trim()) {
    throw new Error('A release version is required.');
  }

  const lines = changelog.replace(/\r\n?/g, '\n').split('\n');
  const matchingSections = [];

  for (let index = 0; index < lines.length; index += 1) {
    const headingVersion = /^##[ \t]+(\S+)/u.exec(lines[index])?.[1];
    if (headingVersion === version) matchingSections.push(index);
  }

  if (matchingSections.length === 0) {
    throw new Error(`No changelog section found for version ${version}.`);
  }
  if (matchingSections.length > 1) {
    throw new Error(`Multiple changelog sections found for version ${version}.`);
  }

  const start = matchingSections[0];
  const nextSection = lines.findIndex((line, index) => index > start && /^##[ \t]+/u.test(line));
  const end = nextSection === -1 ? lines.length : nextSection;
  const notes = lines.slice(start + 1, end).join('\n').trim();

  if (!notes) {
    throw new Error(`Changelog section for version ${version} is empty.`);
  }

  return `${notes}\n`;
}

const isMain = process.argv[1]
  && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;

if (isMain) {
  const [version, changelogPath = 'CHANGELOG.md'] = process.argv.slice(2);
  if (!version) {
    console.error('Usage: node scripts/extract-release-notes.mjs <version> [changelog-path]');
    process.exitCode = 2;
  } else {
    try {
      process.stdout.write(extractReleaseNotes(readFileSync(changelogPath, 'utf8'), version));
    } catch (error) {
      console.error(error instanceof Error ? error.message : String(error));
      process.exitCode = 1;
    }
  }
}
