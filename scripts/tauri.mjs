#!/usr/bin/env node
/**
 * Wrapper do Tauri CLI que aplica `applyNativeBuildEnv` antes de compilar.
 * Mantém `pnpm app:dev`, `pnpm tauri dev` e `pnpm tauri build` funcionando
 * mesmo quando CMake/libclang não estão no PATH do shell (ver docs/AUDIO.md).
 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

import { applyNativeBuildEnv } from './native-build-env.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cli = path.join(root, 'node_modules', '@tauri-apps', 'cli', 'tauri.js');

if (!existsSync(cli)) {
  console.error('Tauri CLI não encontrado em node_modules. Rode "pnpm install" primeiro.');
  process.exit(1);
}

const info = applyNativeBuildEnv(process.env);
if (process.env.ZYLARA_NATIVE_ENV_DEBUG === '1') {
  console.error('[native-env]', info);
}
if (process.platform === 'win32' && !info.libclangPath) {
  console.error(
    '[native-env] libclang não encontrado. Instale o LLVM ou rode "pip install --user libclang" (veja docs/AUDIO.md).',
  );
}

const result = spawnSync(process.execPath, [cli, ...process.argv.slice(2)], {
  cwd: root,
  env: process.env,
  stdio: 'inherit',
});
if (result.error) {
  console.error(`Falha ao iniciar o Tauri CLI: ${result.error.message}`);
  process.exit(1);
}
process.exit(result.status ?? 1);
