import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, it } from 'node:test';

import {
  applyNativeBuildEnv,
  cmakeCandidates,
  directoryHasLibclang,
  findCmakeExecutable,
  findLibclangPath,
  libclangCandidates,
  prependPath,
} from '../native-build-env.mjs';

const temps = [];

function tempDir() {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'zylara-native-env-'));
  temps.push(dir);
  return dir;
}

function touch(file) {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, '');
}

afterEach(() => {
  while (temps.length) rmSync(temps.pop(), { recursive: true, force: true });
});

describe('native-build-env — libclang', () => {
  it('detects libclang in the standard LLVM install folder', () => {
    const root = tempDir();
    const bin = path.join(root, 'LLVM', 'bin');
    touch(path.join(bin, 'libclang.dll'));
    const env = { ProgramFiles: root, 'ProgramFiles(x86)': path.join(root, 'x86') };
    assert.equal(directoryHasLibclang(bin), true);
    assert.equal(findLibclangPath(env, 'win32'), bin);
  });

  it('falls back to the Python libclang wheel in APPDATA', () => {
    const appData = tempDir();
    const native = path.join(appData, 'Python', 'Python313', 'site-packages', 'clang', 'native');
    touch(path.join(native, 'libclang.dll'));
    const empty = tempDir();
    const env = { APPDATA: appData, LOCALAPPDATA: empty, ProgramFiles: empty, 'ProgramFiles(x86)': empty };
    assert.equal(findLibclangPath(env, 'win32'), native);
  });

  it('prefers an existing LIBCLANG_PATH candidate when it contains the library', () => {
    const custom = tempDir();
    const file = path.join(custom, 'libclang.dylib');
    touch(file);
    const candidates = libclangCandidates({ LIBCLANG_PATH: custom }, 'darwin');
    assert.equal(candidates[0], custom);
    assert.equal(findLibclangPath({ LIBCLANG_PATH: custom }, 'darwin'), custom);
  });

  it('returns null when no candidate has a libclang library', () => {
    const empty = tempDir();
    const env = { APPDATA: empty, LOCALAPPDATA: empty, ProgramFiles: empty, 'ProgramFiles(x86)': empty };
    assert.equal(findLibclangPath(env, 'win32'), null);
    assert.equal(directoryHasLibclang(path.join(empty, 'missing')), false);
  });
});

describe('native-build-env — CMake', () => {
  it('finds cmake.exe inside Visual Studio Build Tools', () => {
    const root = tempDir();
    const cmake = path.join(
      root,
      'Microsoft Visual Studio',
      '2022',
      'BuildTools',
      'Common7',
      'IDE',
      'CommonExtensions',
      'Microsoft',
      'CMake',
      'CMake',
      'bin',
      'cmake.exe',
    );
    touch(cmake);
    const env = { ProgramFiles: path.join(root, 'pf'), 'ProgramFiles(x86)': root };
    assert.ok(cmakeCandidates(env, 'win32').includes(cmake));
    assert.equal(findCmakeExecutable(env, 'win32'), cmake);
  });

  it('prepends the directory to the existing PATH key without creating a duplicate key', () => {
    const env = { Path: 'C:\\Windows\\System32' };
    prependPath(env, 'C:\\CMake\\bin');
    assert.deepEqual(Object.keys(env), ['Path']);
    assert.equal(env.Path, `C:\\CMake\\bin${path.delimiter}C:\\Windows\\System32`);
    assert.equal(prependPath({ PATH: '/usr/bin' }, '/opt/cmake/bin').PATH, `/opt/cmake/bin${path.delimiter}/usr/bin`);
  });
});

describe('native-build-env — apply', () => {
  it('injects libclang and a CMake path using an injected environment', () => {
    const root = tempDir();
    const bin = path.join(root, 'LLVM', 'bin');
    touch(path.join(bin, 'libclang.dll'));
    const cmake = path.join(root, 'CMake', 'bin', 'cmake.exe');
    touch(cmake);
    const env = {
      ProgramFiles: root,
      'ProgramFiles(x86)': path.join(root, 'x86'),
      Path: 'C:\\Windows\\System32',
      // Garante que o ramo de descoberta rode mesmo em máquinas com cmake no PATH.
      PATH: '',
      ZYLARA_NATIVE_ENV: '1',
    };
    const info = applyNativeBuildEnv(env);
    assert.equal(info.libclangPath, bin);
    assert.equal(env.LIBCLANG_PATH, bin);
    // Em Windows real, `cmakeRuns` acha o cmake.exe do sistema; aqui só
    // garantimos que, se ele não rodar, o candidato encontrado vai para o PATH.
    if (info.pathPrepended) {
      assert.equal(info.cmake, cmake);
      assert.match(env.Path, /CMake/);
    }
  });

  it('can be disabled with ZYLARA_NATIVE_ENV=0', () => {
    const env = { ZYLARA_NATIVE_ENV: '0' };
    const info = applyNativeBuildEnv(env);
    assert.equal(info.libclangPath, null);
    assert.equal(env.LIBCLANG_PATH, undefined);
  });
});
