#!/usr/bin/env node
/**
 * zylara-plugin — fixture/reference CLI for the Zylara plugin format.
 *
 * Commands:
 *   init <dir> [id]                 scaffold a sandboxed v2 plugin and a test key
 *   pack <dir> [out] [--key key.pem] [--key-id id] [--publisher id]
 *   verify <file.zplugin>
 *   registry <dir> --base-url <url> --key key.pem [--key-id id] [--out file]
 *   dev <dir>                       validate an unpacked folder (load it from
 *                                   Zylara → Plugins → Load unpacked)
 *
 * The format is intentionally simple: a ZIP with `manifest.json` and an
 * optional detached `META-INF/signature.json`. The signature covers a canonical
 * digest of file contents, not raw ZIP bytes, so any ZIP writer can produce
 * identical signatures. This is the reference implementation used by fixtures.
 */
import {
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  sign as cryptoSign,
} from 'node:crypto';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  SIGNATURE_PATH,
  canonicalJson,
  minAppVersion,
  normalizeFiles,
  readZipEntries,
  sha256,
  signPackageFiles,
  validateManifestCore,
  validatePluginId,
  validatePublisherId,
  validateRelativePath,
  verifyPackageFile,
  writeZip,
} from './package-format.mjs';

export { verifyPackageFile, parsePackageBuffer } from './package-format.mjs';

const VALUE_FLAGS = new Set([
  'key',
  'key-id',
  'publisher',
  'out',
  'registry',
  'channel',
  'base-url',
  'name',
]);

function fail(message) {
  throw new Error(message);
}

export function parseFlags(args) {
  const flags = { _: [] };
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (!arg.startsWith('--')) {
      flags._.push(arg);
      continue;
    }
    const key = arg.slice(2);
    const value = args[index + 1];
    if (value === undefined || value.startsWith('--')) {
      // A value flag without a value used to become `true`, and `resolve(true)`
      // then threw an unhandled TypeError deep in the command.
      if (VALUE_FLAGS.has(key)) fail(`--${key} requires a value`);
      flags[key] = true;
      continue;
    }
    flags[key] = value;
    index += 1;
  }
  return flags;
}

function collectFiles(root, dir = root, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (
      entry.name === '.git' ||
      entry.name === 'node_modules' ||
      entry.name.startsWith('.')
    ) {
      continue;
    }
    const path = join(dir, entry.name);
    if (entry.isSymbolicLink()) fail(`symlink not allowed: ${path}`);
    if (entry.isDirectory()) {
      collectFiles(root, path, out);
      continue;
    }
    if (!entry.isFile()) fail(`special file not allowed: ${path}`);
    const relativePath = relative(root, path).split(sep).join('/');
    try {
      validateRelativePath(relativePath);
    } catch (error) {
      fail(error.message);
    }
    // Signing material is kept next to the unpacked source, never shipped.
    if (/^META-INF\/publisher\.(pem|pub)$/i.test(relativePath)) continue;
    const lower = relativePath.toLowerCase();
    if (
      lower.endsWith('.key') ||
      lower.endsWith('/publisher.pem') ||
      lower === 'publisher.pem'
    ) {
      fail(`refusing to package signing material: ${relativePath}`);
    }
    if (lower.endsWith('.zplugin')) continue;
    out.push([relativePath, readFileSync(path)]);
  }
  return out;
}

function readManifest(files) {
  const entry = files.find(([path]) => path === 'manifest.json');
  if (!entry) fail('package has no manifest.json');
  try {
    return JSON.parse(entry[1].toString('utf8'));
  } catch (error) {
    fail(`invalid manifest.json: ${error.message}`);
  }
}

function validateManifest(manifest) {
  try {
    validateManifestCore(manifest);
  } catch (error) {
    fail(error.message);
  }
}

function assertSignatureBinding(manifest, publisherId, keyId) {
  const manifestPublisher = manifest.publisher?.id;
  if (manifestPublisher && publisherId !== manifestPublisher) {
    fail(
      `signature publisher \`${publisherId}\` does not match manifest publisher \`${manifestPublisher}\``,
    );
  }
  const manifestKeyId =
    typeof manifest.publisher?.keyId === 'string'
      ? manifest.publisher.keyId.trim()
      : '';
  if (
    manifestKeyId &&
    keyId.trim().toLowerCase() !== manifestKeyId.toLowerCase()
  ) {
    fail(
      `signature keyId \`${keyId}\` does not match manifest keyId \`${manifestKeyId}\``,
    );
  }
}

/** Derives the publisher namespace from a reverse-DNS / publisher.name id. */
export function publisherIdFromPluginId(id) {
  const parts = id.split('.');
  return parts.length >= 3 ? parts[1] : parts[0];
}

export function cmdInit(args) {
  const dir = resolve(args[0] ?? 'my-plugin');
  const id = args[1] ?? 'com.example.my-plugin';
  try {
    validatePluginId(id);
  } catch (error) {
    fail(error.message);
  }
  // `init` writes a manifest and a fresh key pair. Overwriting an existing
  // folder silently rotated the key of committed fixtures and invalidated every
  // signed package built from it.
  if (existsSync(dir) && readdirSync(dir).length > 0) {
    fail(`refusing to overwrite non-empty directory: ${dir}`);
  }
  const publisherId = publisherIdFromPluginId(id);
  try {
    validatePublisherId(publisherId);
  } catch (error) {
    fail(error.message);
  }
  mkdirSync(join(dir, 'ui'), { recursive: true });
  mkdirSync(join(dir, 'backend'), { recursive: true });
  mkdirSync(join(dir, 'skills', 'example'), { recursive: true });
  mkdirSync(join(dir, 'locales'), { recursive: true });
  mkdirSync(join(dir, 'META-INF'), { recursive: true });
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  // The private key must never be world-readable (the file is also gitignored).
  writeFileSync(
    join(dir, 'META-INF', 'publisher.pem'),
    privateKey.export({ type: 'pkcs8', format: 'pem' }),
    { mode: 0o600 },
  );
  writeFileSync(
    join(dir, 'META-INF', 'publisher.pub'),
    publicKey.export({ type: 'spki', format: 'pem' }),
  );
  writeFileSync(
    join(dir, '.gitignore'),
    'META-INF/publisher.pem\nMETA-INF/*.pub\n*.zplugin\n',
  );
  const manifest = {
    schemaVersion: 2,
    id,
    name: 'My plugin',
    version: '1.0.0',
    description: 'A sandboxed Zylara plugin.',
    author: 'Example',
    apiVersion: 2,
    engines: { zylara: '>=0.12.0 <1.0.0' },
    publisher: { id: publisherId, name: 'Example', keyId: 'example-2026' },
    permissions: [
      'ui.slot:chat.composer.toolbar',
      'ui.view',
      'ui.command',
      'agent.skills',
      'storage',
      'notifications',
    ],
    contributes: {
      ui: {
        slots: [
          {
            slot: 'chat.composer.toolbar',
            entry: 'ui/toolbar.html',
            title: 'My plugin',
            layouts: ['chat', 'code'],
          },
        ],
        views: [
          {
            id: 'main',
            title: 'My plugin',
            surface: 'chat',
            location: 'sidebar',
            layouts: ['chat', 'code'],
            entry: 'ui/page.html',
          },
        ],
        commands: [
          {
            id: 'open',
            title: 'Open my plugin',
            command: 'my-plugin',
            action: { kind: 'openView', target: 'main' },
          },
        ],
      },
      skills: ['skills'],
      locales: ['locales'],
    },
    runtime: {
      ui: 'sandbox',
      backend: { kind: 'js', entry: 'backend/index.html' },
    },
  };
  validateManifest(manifest);
  writeFileSync(join(dir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  writeFileSync(
    join(dir, 'ui', 'page.html'),
    '<!doctype html><meta charset="utf-8"><style>body{font:14px system-ui;color:var(--foreground);background:var(--background);padding:16px}</style><body><h1>My plugin</h1><p id="status">Connecting…</p><script src="/@zylara/sdk.js"></script><script>ZylaraPlugin.on(\'init\',()=>{document.getElementById(\'status\').textContent=\'Connected to Zylara.\';ZylaraPlugin.resize()})</script></body>\n',
  );
  writeFileSync(
    join(dir, 'ui', 'toolbar.html'),
    '<!doctype html><meta charset="utf-8"><style>body{margin:0;font:12px system-ui;color:var(--foreground);background:transparent}button{height:26px;border:1px solid var(--border);border-radius:8px;background:var(--surface-raised);color:var(--foreground);padding:0 8px}</style><body><button id="hello">My plugin</button><script src="/@zylara/sdk.js"></script><script>document.getElementById(\'hello\').onclick=()=>ZylaraPlugin.notify(\'Hello from my plugin\')</script></body>\n',
  );
  writeFileSync(
    join(dir, 'backend', 'index.html'),
    '<!doctype html><meta charset="utf-8"><title>My plugin backend</title><script src="/@zylara/sdk.js"></script><script>ZylaraPlugin.on(\'init\',()=>ZylaraPlugin.ready())</script>\n',
  );
  writeFileSync(
    join(dir, 'locales', 'en.json'),
    '{"views":{"main":"My plugin"},"toolbar":{"title":"My plugin"}}\n',
  );
  writeFileSync(
    join(dir, 'skills', 'example', 'SKILL.md'),
    '---\nname: example\ndescription: Example skill shipped by my-plugin.\n---\n# Example skill\n\nUse this skill as a template.\n',
  );
  writeFileSync(
    join(dir, 'README.md'),
    `# ${id}\n\nZylara sandboxed plugin (manifest schema v2 / API v2).\n\nPack it with:\n\n\`\`\`bash\nnode scripts/plugin/cli.mjs pack . --key META-INF/publisher.pem\n\`\`\`\n`,
  );
  console.log(`created ${dir}`);
  console.log(`Pack it with: node scripts/plugin/cli.mjs pack ${args[0] ?? 'my-plugin'} --key META-INF/publisher.pem`);
}

export function cmdPack(args) {
  const dir = resolve(args[0] ?? '.');
  const flags = parseFlags(args.slice(1));
  const out = flags._[0]
    ? resolve(flags._[0])
    : join(dirname(dir), `${basename(dir)}.zplugin`);
  const keyPath = flags.key ? resolve(flags.key) : null;
  const files = normalizeFiles(collectFiles(dir));
  const manifest = readManifest(files);
  validateManifest(manifest);
  const keyId = flags['key-id'] ?? manifest.publisher?.keyId ?? 'dev-2026';
  const publisherId = flags.publisher ?? manifest.publisher?.id ?? 'dev';
  if (keyPath) {
    if (!existsSync(keyPath)) fail(`key not found: ${keyPath}`);
    assertSignatureBinding(manifest, publisherId, keyId);
    let signature;
    try {
      signature = signPackageFiles(
        files,
        readFileSync(keyPath, 'utf8'),
        keyId,
        publisherId,
      );
    } catch (error) {
      fail(error.message);
    }
    files.push([SIGNATURE_PATH, Buffer.from(`${JSON.stringify(signature, null, 2)}\n`)]);
    let zip;
    try {
      zip = writeZip(files.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
    } catch (error) {
      fail(error.message);
    }
    writeFileSync(out, zip);
    console.log(`packed signed ${manifest.id}@${manifest.version} → ${out}`);
    console.log(`sha256 ${sha256(zip)}`);
  } else {
    let zip;
    try {
      zip = writeZip(files);
    } catch (error) {
      fail(error.message);
    }
    writeFileSync(out, zip);
    console.log(`packed UNSIGNED ${manifest.id}@${manifest.version} → ${out}`);
    console.log('unsigned packages install only in developer mode');
  }
}

export function cmdVerify(args) {
  const path = resolve(args[0] ?? '');
  if (!path || !existsSync(path)) fail('verify requires an existing .zplugin package');
  let verified;
  try {
    verified = verifyPackageFile(path);
  } catch (error) {
    fail(error.message);
  }
  console.log(
    `verified ${verified.id}@${verified.version} (${verified.publisherId}/${verified.keyId})`,
  );
  console.log(`sha256 ${sha256(readFileSync(path))}`);
  return verified;
}

export function cmdDev(args) {
  const dir = resolve(args[0] ?? '.');
  const files = normalizeFiles(collectFiles(dir));
  const manifest = readManifest(files);
  validateManifest(manifest);
  console.log(`unpacked ${manifest.id}@${manifest.version} has a readable manifest and safe paths`);
  console.log('In Zylara: Settings → Plugins → Developer mode, then Plugins → Load unpacked.');
}

export function cmdRegistry(args) {
  const dir = resolve(args[0] ?? '.');
  const flags = parseFlags(args.slice(1));
  const keyPath = flags.key ? resolve(flags.key) : null;
  if (!keyPath) fail('registry requires --key <publisher.pem>');
  if (!existsSync(keyPath)) fail(`key not found: ${keyPath}`);
  const baseUrl = (flags['base-url'] ?? 'https://example.invalid').replace(/\/$/, '');
  const channel = flags.channel ?? 'stable';
  const packageUrl = (entry) =>
    baseUrl === '' ? entry : `${baseUrl}/${encodeURIComponent(entry)}`;
  const plugins = [];
  const entries = readdirSync(dir)
    .filter((entry) => entry.endsWith('.zplugin'))
    .sort();
  for (const entry of entries) {
    const path = join(dir, entry);
    if (!statSync(path).isFile()) fail(`${entry} is not a file`);
    let verified;
    try {
      verified = verifyPackageFile(path);
    } catch (error) {
      fail(`${entry}: ${error.message}`);
    }
    const { manifest, signature } = verified;
    if (!signature) fail(`${entry} is unsigned`);
    const bytes = readFileSync(path);
    plugins.push({
      id: manifest.id,
      name: manifest.name,
      version: manifest.version,
      apiVersion: manifest.apiVersion,
      publisher: {
        id: manifest.publisher.id,
        name: manifest.publisher.name,
        keyId: signature.keyId,
        publicKey: signature.publicKey,
      },
      summary: manifest.description ?? '',
      description: manifest.description ?? '',
      packageUrl: packageUrl(entry),
      packageSha256: sha256(bytes),
      packageSize: bytes.length,
      minAppVersion: minAppVersion(manifest.engines?.zylara ?? ''),
      channel,
      permissions: manifest.permissions ?? [],
      yanked: false,
      publishedAt: new Date().toISOString(),
    });
  }
  plugins.sort((left, right) => left.id.localeCompare(right.id));
  const payload = {
    schemaVersion: 1,
    name: flags.name ?? 'Local plugin registry',
    generatedAt: new Date().toISOString(),
    plugins,
    revoked: [],
  };
  const canonical = canonicalJson(payload);
  const digest = sha256(Buffer.from(canonical, 'utf8'));
  const privateKey = createPrivateKey(readFileSync(keyPath, 'utf8'));
  const publicKey = createPublicKey(privateKey)
    .export({ type: 'spki', format: 'der' })
    .subarray(-32);
  const signature = cryptoSign(null, Buffer.from(digest, 'utf8'), privateKey);
  const output = {
    ...payload,
    signature: {
      schemaVersion: 1,
      algorithm: 'ed25519',
      keyId: flags['key-id'] ?? 'registry-2026',
      publicKey: publicKey.toString('base64'),
      signature: signature.toString('base64'),
    },
  };
  const out = flags.out ? resolve(flags.out) : join(dir, 'registry.json');
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, `${JSON.stringify(output, null, 2)}\n`);
  console.log(`wrote ${out} (${plugins.length} plugins)`);
  return output;
}

export function cmdBuild(args) {
  const flags = parseFlags(args);
  if (!flags._[0]) fail('build requires a plugin directory');
  cmdPack(args);
}

export function cmdSign(args) {
  const path = resolve(args[0] ?? '');
  if (!path || !existsSync(path)) fail('sign requires an existing .zplugin package');
  const flags = parseFlags(args.slice(1));
  const keyPath = flags.key ? resolve(flags.key) : null;
  if (!keyPath) fail('sign requires --key <publisher.pem>');
  if (!existsSync(keyPath)) fail(`key not found: ${keyPath}`);
  let files;
  let manifest;
  try {
    files = normalizeFiles(readZipEntries(readFileSync(path)));
    manifest = readManifest(files);
    validateManifestCore(manifest);
  } catch (error) {
    fail(error.message);
  }
  const output = flags.out
    ? resolve(flags.out)
    : path.replace(/\.zplugin$/i, '') + '.signed.zplugin';
  const keyId = flags['key-id'] ?? manifest.publisher?.keyId ?? 'dev-2026';
  const publisherId = flags.publisher ?? manifest.publisher?.id ?? 'dev';
  assertSignatureBinding(manifest, publisherId, keyId);
  let signature;
  try {
    signature = signPackageFiles(
      files,
      readFileSync(keyPath, 'utf8'),
      keyId,
      publisherId,
    );
  } catch (error) {
    fail(error.message);
  }
  files.push([SIGNATURE_PATH, Buffer.from(`${JSON.stringify(signature, null, 2)}\n`)]);
  let zip;
  try {
    zip = writeZip(files.sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0)));
  } catch (error) {
    fail(error.message);
  }
  writeFileSync(output, zip);
  console.log(`signed ${manifest.id}@${manifest.version} → ${output}`);
  console.log(`sha256 ${sha256(readFileSync(output))}`);
  return { output, signature };
}

export function cmdPublish(args) {
  const path = resolve(args[0] ?? '');
  if (!path || !existsSync(path)) fail('publish requires an existing .zplugin package');
  if (!statSync(path).isFile()) fail('publish requires a .zplugin file');
  const flags = parseFlags(args.slice(1));
  const registryDir = flags.registry ? resolve(flags.registry) : null;
  if (!registryDir) fail('publish requires --registry <directory>');
  if (!flags.key) fail('publish requires --key <registry-private.pem>');
  const keyPath = resolve(flags.key);
  if (!existsSync(keyPath)) fail(`key not found: ${keyPath}`);
  // Validate the package and its signature before copying it into the registry.
  let verified;
  try {
    verified = verifyPackageFile(path);
  } catch (error) {
    fail(error.message);
  }
  mkdirSync(registryDir, { recursive: true });
  const target = join(registryDir, basename(path));
  const sameFile = resolve(target) === path;
  if (!sameFile) copyFileSync(path, target);
  const registryArgs = [
    registryDir,
    '--key',
    keyPath,
    '--key-id',
    flags['key-id'] ?? 'registry-2026',
    '--base-url',
    flags['base-url'] ?? '',
    '--out',
    join(registryDir, 'registry.json'),
  ];
  if (flags.channel) registryArgs.push('--channel', flags.channel);
  const registry = cmdRegistry(registryArgs);
  console.log(
    `published ${verified.manifest.id}@${verified.manifest.version} (${basename(path)}) to ${registryDir} (${registry.plugins.length} plugins)`,
  );
  return { path, target, registry };
}

const HELP = `zylara-plugin <command>

  init <dir> [id]
  build <dir> [out] [--key key.pem] [--key-id id] [--publisher id]
  pack <dir> [out] [--key key.pem] [--key-id id] [--publisher id]
  sign <file.zplugin> --key key.pem [--key-id id] [--publisher id] [--out file]
  verify <file.zplugin>
  publish <file.zplugin> --registry <dir> --key registry.pem [--channel stable]
  registry <dir> --base-url <url> --key key.pem [--key-id id] [--out file]
  dev <dir>
`;

export function main(argv = process.argv.slice(2)) {
  const [command, ...rest] = argv;
  try {
    switch (command) {
      case 'init':
        return cmdInit(rest), 0;
      case 'pack':
        return cmdPack(rest), 0;
      case 'build':
        return cmdBuild(rest), 0;
      case 'sign':
        return cmdSign(rest), 0;
      case 'publish':
        return cmdPublish(rest), 0;
      case 'verify':
        return cmdVerify(rest), 0;
      case 'registry':
        return cmdRegistry(rest), 0;
      case 'dev':
        return cmdDev(rest), 0;
      default:
        console.log(HELP);
        return command ? 1 : 0;
    }
  } catch (error) {
    console.error(`zylara-plugin: ${error.message}`);
    return 1;
  }
}

if (import.meta.url === pathToFileURL(resolve(process.argv[1] ?? '')).href) {
  process.exitCode = main();
}
