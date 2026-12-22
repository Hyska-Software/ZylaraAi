#!/usr/bin/env node
/**
 * Prepara o ambiente das compilações nativas do backend (whisper-rs-sys).
 *
 * O `whisper-rs-sys` compila o whisper.cpp com CMake e gera bindings com
 * bindgen, que precisa de `libclang`. Em máquinas de desenvolvimento esses
 * dois itens nem sempre estão no PATH (no Windows o CMake costuma ficar dentro
 * do Visual Studio Build Tools e o libclang pode vir do wheel `libclang` do
 * Python). Este helper localiza os dois sem exigir configuração global e é
 * usado pelos wrappers `pnpm tauri` / `pnpm app:dev` e pelo instalador.
 *
 * Pode ser desligado com `ZYLARA_NATIVE_ENV=0`.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';

function safeDirNames(dir) {
  try {
    return readdirSync(dir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name);
  } catch {
    return [];
  }
}

/** `true` quando o diretório contém uma biblioteca libclang/clang carregável. */
export function directoryHasLibclang(dir) {
  if (!dir) return false;
  try {
    return readdirSync(dir).some(
      (name) =>
        name === 'libclang.dll' ||
        name === 'clang.dll' ||
        name === 'libclang.dylib' ||
        name.startsWith('libclang.so'),
    );
  } catch {
    return false;
  }
}

function pythonClangDirs(env, platform) {
  const dirs = [];
  if (platform === 'win32') {
    const appData = env.APPDATA ?? env.AppData;
    if (appData) {
      const base = path.join(appData, 'Python');
      for (const version of safeDirNames(base)) {
        dirs.push(path.join(base, version, 'site-packages', 'clang', 'native'));
      }
    }
    const localAppData = env.LOCALAPPDATA ?? env.LocalAppData;
    if (localAppData) {
      const base = path.join(localAppData, 'Programs', 'Python');
      for (const version of safeDirNames(base)) {
        dirs.push(path.join(base, version, 'Lib', 'site-packages', 'clang', 'native'));
      }
    }
  } else {
    dirs.push(
      '/usr/local/lib/python3/dist-packages/clang/native',
      '/usr/lib/python3/dist-packages/clang/native',
    );
  }
  return dirs;
}

/** Candidatos a diretório do libclang, na ordem de preferência. */
export function libclangCandidates(env = process.env, platform = process.platform) {
  const candidates = [];
  if (env.LIBCLANG_PATH) candidates.push(env.LIBCLANG_PATH);
  if (platform === 'win32') {
    const programFiles = env.ProgramFiles ?? 'C:\\Program Files';
    const programFilesX86 = env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)';
    candidates.push(path.join(programFiles, 'LLVM', 'bin'));
    candidates.push(path.join(programFilesX86, 'LLVM', 'bin'));
    for (const root of [programFiles, programFilesX86]) {
      const visualStudio = path.join(root, 'Microsoft Visual Studio');
      for (const year of safeDirNames(visualStudio)) {
        for (const edition of safeDirNames(path.join(visualStudio, year))) {
          const base = path.join(visualStudio, year, edition, 'VC', 'Tools', 'Llvm');
          candidates.push(path.join(base, 'x64', 'bin'), path.join(base, 'bin'));
        }
      }
    }
    candidates.push(...pythonClangDirs(env, platform));
  } else if (platform === 'darwin') {
    candidates.push(
      '/opt/homebrew/opt/llvm/lib',
      '/usr/local/opt/llvm/lib',
      '/Library/Developer/CommandLineTools/usr/lib',
      '/Applications/Xcode.app/Contents/Developer/Toolchains/XcodeDefault.xctoolchain/usr/lib',
    );
  } else {
    candidates.push('/usr/lib/llvm/lib', '/usr/lib/x86_64-linux-gnu', '/usr/lib/aarch64-linux-gnu');
    for (const entry of safeDirNames('/usr/lib')) {
      if (entry.startsWith('llvm-')) candidates.push(path.join('/usr/lib', entry, 'lib'));
    }
  }
  return candidates;
}

export function findLibclangPath(env = process.env, platform = process.platform) {
  return libclangCandidates(env, platform).find((candidate) => directoryHasLibclang(candidate)) ?? null;
}

/** Candidatos a executável do CMake, na ordem de preferência. */
export function cmakeCandidates(env = process.env, platform = process.platform) {
  const candidates = [];
  if (env.CMAKE) candidates.push(env.CMAKE);
  if (platform === 'win32') {
    const programFiles = env.ProgramFiles ?? 'C:\\Program Files';
    const programFilesX86 = env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)';
    candidates.push(
      path.join(programFiles, 'CMake', 'bin', 'cmake.exe'),
      path.join(programFilesX86, 'CMake', 'bin', 'cmake.exe'),
    );
    for (const root of [programFiles, programFilesX86]) {
      const visualStudio = path.join(root, 'Microsoft Visual Studio');
      for (const year of safeDirNames(visualStudio)) {
        for (const edition of safeDirNames(path.join(visualStudio, year))) {
          candidates.push(
            path.join(
              visualStudio,
              year,
              edition,
              'Common7',
              'IDE',
              'CommonExtensions',
              'Microsoft',
              'CMake',
              'CMake',
              'bin',
              'cmake.exe',
            ),
          );
        }
      }
    }
  } else if (platform === 'darwin') {
    candidates.push(
      '/opt/homebrew/bin/cmake',
      '/usr/local/bin/cmake',
      '/Applications/CMake.app/Contents/bin/cmake',
    );
  } else {
    candidates.push('/usr/bin/cmake', '/usr/local/bin/cmake');
  }
  return candidates;
}

export function findCmakeExecutable(env = process.env, platform = process.platform, exists = existsSync) {
  return cmakeCandidates(env, platform).find((candidate) => exists(candidate)) ?? null;
}

function pathKey(env) {
  return Object.keys(env).find((key) => key.toLowerCase() === 'path') ?? 'PATH';
}

/** Coloca `dir` à frente do PATH, preservando o nome da chave existente. */
export function prependPath(env, dir) {
  const key = pathKey(env);
  const current = env[key] ?? '';
  env[key] = current ? `${dir}${path.delimiter}${current}` : dir;
  return env;
}

function cmakeRuns(env) {
  const result = spawnSync(process.platform === 'win32' ? 'cmake.exe' : 'cmake', ['--version'], {
    env,
    stdio: 'ignore',
    windowsHide: true,
  });
  return result.status === 0;
}

/**
 * Ajusta `env` no lugar (normalmente `process.env`) e devolve o que encontrou:
 * `{ libclangPath, cmake, pathPrepended }`.
 */
export function applyNativeBuildEnv(env = process.env) {
  const info = { libclangPath: env.LIBCLANG_PATH ?? null, cmake: null, pathPrepended: false };
  if (env.ZYLARA_NATIVE_ENV === '0') return info;

  if (!env.LIBCLANG_PATH) {
    const found = findLibclangPath(env);
    if (found) {
      env.LIBCLANG_PATH = found;
      info.libclangPath = found;
    }
  }

  if (cmakeRuns(env)) {
    info.cmake = 'PATH';
    return info;
  }
  const cmake = findCmakeExecutable(env);
  if (cmake) {
    prependPath(env, path.dirname(cmake));
    info.cmake = cmake;
    info.pathPrepended = true;
  }
  return info;
}
