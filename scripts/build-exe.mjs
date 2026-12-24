#!/usr/bin/env node
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');

const RUNTIME_DIRS = [
  'bin',
  'src',
  'registry',
  'data',
  'skills',
  'assets',
];

const RUNTIME_ROOT_FILES = [
  'package.json',
  'plugin.json',
];

const EXCLUDED_NAMES = new Set([
  '.git',
  'research-staging',
  'test',
  'dist',
  '.local-data',
  '.local-config.json',
  'node_modules',
  '.DS_Store',
  'Thumbs.db',
  'Desktop.ini',
]);

const SEA_FUSE_PREFIX = 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2:';
const SEA_FUSE_DISABLED = Buffer.from(`${SEA_FUSE_PREFIX}0`, 'ascii');
const SEA_FUSE_ENABLED = Buffer.from(`${SEA_FUSE_PREFIX}1`, 'ascii');

const C_INJECTOR_SOURCE = `#define UNICODE
#define _UNICODE
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <shellapi.h>
#include <stdio.h>
#include <stdlib.h>

static int fail_win(const char *step) {
  fprintf(stderr, "inject-sea: %s failed (GetLastError=%lu)\\n", step, (unsigned long)GetLastError());
  return 1;
}

int main(void) {
  int argc = 0;
  LPWSTR *argv = CommandLineToArgvW(GetCommandLineW(), &argc);
  if (!argv || argc < 3) {
    fprintf(stderr, "Usage: inject-sea.exe <target-exe> <blob-file>\\n");
    if (argv) LocalFree(argv);
    return 2;
  }

  LPCWSTR exePath = argv[1];
  LPCWSTR blobPath = argv[2];

  HANDLE hFile = CreateFileW(blobPath, GENERIC_READ, FILE_SHARE_READ, NULL, OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, NULL);
  if (hFile == INVALID_HANDLE_VALUE) {
    LocalFree(argv);
    return fail_win("CreateFileW(blob)");
  }

  LARGE_INTEGER sizeLi;
  if (!GetFileSizeEx(hFile, &sizeLi) || sizeLi.QuadPart <= 0 || sizeLi.QuadPart > 256LL * 1024LL * 1024LL) {
    CloseHandle(hFile);
    LocalFree(argv);
    return fail_win("GetFileSizeEx(blob)");
  }

  DWORD blobSize = (DWORD)sizeLi.QuadPart;
  unsigned char *blobBuf = (unsigned char *)malloc(blobSize);
  if (!blobBuf) {
    CloseHandle(hFile);
    LocalFree(argv);
    fprintf(stderr, "inject-sea: malloc failed\\n");
    return 1;
  }

  DWORD totalRead = 0;
  while (totalRead < blobSize) {
    DWORD chunk = 0;
    if (!ReadFile(hFile, blobBuf + totalRead, blobSize - totalRead, &chunk, NULL) || chunk == 0) {
      free(blobBuf);
      CloseHandle(hFile);
      LocalFree(argv);
      return fail_win("ReadFile(blob)");
    }
    totalRead += chunk;
  }
  CloseHandle(hFile);

  HANDLE hUpdate = BeginUpdateResourceW(exePath, FALSE);
  if (!hUpdate) {
    free(blobBuf);
    LocalFree(argv);
    return fail_win("BeginUpdateResourceW");
  }

  BOOL updated = UpdateResourceW(
    hUpdate,
    MAKEINTRESOURCEW(10),
    L"NODE_SEA_BLOB",
    MAKELANGID(LANG_NEUTRAL, SUBLANG_NEUTRAL),
    blobBuf,
    blobSize
  );
  if (!updated) {
    DWORD err = GetLastError();
    EndUpdateResourceW(hUpdate, TRUE);
    free(blobBuf);
    LocalFree(argv);
    fprintf(stderr, "inject-sea: UpdateResourceW failed (GetLastError=%lu)\\n", (unsigned long)err);
    return 1;
  }

  if (!EndUpdateResourceW(hUpdate, FALSE)) {
    free(blobBuf);
    LocalFree(argv);
    return fail_win("EndUpdateResourceW");
  }

  free(blobBuf);
  LocalFree(argv);
  return 0;
}
`;

const PYTHON_INJECTOR_SOURCE = `import ctypes
import sys

def main():
    if len(sys.argv) < 3:
        sys.stderr.write("Usage: inject-sea.py <target-exe> <blob-file>\\n")
        return 2
    exe_path = sys.argv[1]
    blob_path = sys.argv[2]
    with open(blob_path, "rb") as f:
        blob = f.read()

    kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
    kernel32.BeginUpdateResourceW.argtypes = [ctypes.c_wchar_p, ctypes.c_bool]
    kernel32.BeginUpdateResourceW.restype = ctypes.c_void_p
    kernel32.UpdateResourceW.argtypes = [
        ctypes.c_void_p,
        ctypes.c_void_p,
        ctypes.c_wchar_p,
        ctypes.c_uint16,
        ctypes.c_void_p,
        ctypes.c_uint32,
    ]
    kernel32.UpdateResourceW.restype = ctypes.c_bool
    kernel32.EndUpdateResourceW.argtypes = [ctypes.c_void_p, ctypes.c_bool]
    kernel32.EndUpdateResourceW.restype = ctypes.c_bool

    h_update = kernel32.BeginUpdateResourceW(exe_path, False)
    if not h_update:
        err = ctypes.get_last_error()
        sys.stderr.write(f"BeginUpdateResourceW failed: GetLastError={err}\\n")
        return 1

    buf = ctypes.create_string_buffer(blob, len(blob))
    ok = kernel32.UpdateResourceW(h_update, ctypes.c_void_p(10), "NODE_SEA_BLOB", 0, buf, len(blob))
    if not ok:
        err = ctypes.get_last_error()
        kernel32.EndUpdateResourceW(h_update, True)
        sys.stderr.write(f"UpdateResourceW failed: GetLastError={err}\\n")
        return 1

    if not kernel32.EndUpdateResourceW(h_update, False):
        err = ctypes.get_last_error()
        sys.stderr.write(f"EndUpdateResourceW failed: GetLastError={err}\\n")
        return 1
    return 0

if __name__ == "__main__":
    sys.exit(main())
`;

function parseArgs(argv) {
  const opts = {
    out: path.join(REPO_ROOT, 'dist', process.platform === 'win32' ? 'AreaChair.exe' : 'AreaChair'),
    skipVerify: false,
    json: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--out' && argv[i + 1]) {
      opts.out = path.resolve(argv[i + 1]);
      i += 1;
    } else if (arg.startsWith('--out=')) {
      opts.out = path.resolve(arg.slice('--out='.length));
    } else if (arg === '--skip-verify') {
      opts.skipVerify = true;
    } else if (arg === '--json') {
      opts.json = true;
    }
  }
  return opts;
}

function writeFileAtomic(filePath, content) {
  const resolved = path.resolve(filePath);
  fs.mkdirSync(path.dirname(resolved), { recursive: true });
  const suffix = crypto.randomBytes(4).toString('hex');
  const tmpPath = `${resolved}.tmp.${process.pid}.${suffix}`;
  const data = Buffer.isBuffer(content) || content instanceof Uint8Array
    ? content
    : Buffer.from(String(content), 'utf8');
  fs.writeFileSync(tmpPath, data);
  fs.renameSync(tmpPath, resolved);
  return resolved;
}

function collectRuntimeFiles() {
  const relFiles = [];

  const walk = (absDir, relPrefix) => {
    const entries = fs.readdirSync(absDir, { withFileTypes: true });
    for (const ent of entries) {
      if (EXCLUDED_NAMES.has(ent.name)) continue;
      if (ent.isSymbolicLink()) continue;
      const absChild = path.join(absDir, ent.name);
      const relChild = relPrefix ? `${relPrefix}/${ent.name}` : ent.name;
      if (ent.isDirectory()) {
        walk(absChild, relChild);
      } else if (ent.isFile()) {
        relFiles.push({ rel: relChild, abs: absChild });
      }
    }
  };

  for (const dirName of RUNTIME_DIRS) {
    const absDir = path.join(REPO_ROOT, dirName);
    if (fs.existsSync(absDir)) {
      walk(absDir, dirName);
    }
  }

  for (const fileName of RUNTIME_ROOT_FILES) {
    const absFile = path.join(REPO_ROOT, fileName);
    if (fs.existsSync(absFile)) {
      relFiles.push({ rel: fileName, abs: absFile });
    }
  }

  relFiles.sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0));
  return relFiles;
}

function packRuntimeBundle(files) {
  const manifest = [];
  const dataBuffers = [];
  let rawPayloadBytes = 0;

  for (const item of files) {
    const buf = fs.readFileSync(item.abs);
    manifest.push([item.rel, buf.length]);
    dataBuffers.push(buf);
    rawPayloadBytes += buf.length;
  }

  const headerBuf = Buffer.from(JSON.stringify(manifest), 'utf8');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(headerBuf.length, 0);

  const rawBundle = Buffer.concat([lenBuf, headerBuf, ...dataBuffers]);
  const compressed = zlib.deflateSync(rawBundle, { level: 9 });
  const bundleHash = crypto.createHash('sha256').update(compressed).digest('hex').slice(0, 12);

  return {
    compressed,
    bundleHash,
    fileCount: files.length,
    rawPayloadBytes,
    compressedBytes: compressed.length,
  };
}

function generateSeaEntryCjs(bundleHash, version) {
  return `'use strict';
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const sea = require('node:sea');
const { pathToFileURL } = require('node:url');
const zlib = require('node:zlib');

const BUNDLE_HASH = ${JSON.stringify(bundleHash)};
const APP_VERSION = ${JSON.stringify(version)};

const SLEEP_ARR = new Int32Array(new SharedArrayBuffer(4));

function writeAtomic(filePath, content) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const suffix = crypto.randomBytes(4).toString('hex');
  const tmpPath = filePath + '.tmp.' + process.pid + '.' + suffix;
  fs.writeFileSync(tmpPath, content);
  for (let attempt = 0; attempt < 6; attempt += 1) {
    try {
      fs.renameSync(tmpPath, filePath);
      return;
    } catch (err) {
      if (attempt === 5) throw err;
      Atomics.wait(SLEEP_ARR, 0, 0, 20 * (attempt + 1));
    }
  }
}

function ensureRuntimeExtracted() {
  const runtimeRoot = path.join(os.homedir(), '.areachair', 'runtime', BUNDLE_HASH);
  const markerPath = path.join(runtimeRoot, '.ready.json');
  const cliEntry = path.join(runtimeRoot, 'bin', 'areachair.mjs');
  const serverEntry = path.join(runtimeRoot, 'src', 'studio', 'server.mjs');
  const pkgFile = path.join(runtimeRoot, 'package.json');

  if (fs.existsSync(markerPath) && fs.existsSync(cliEntry) && fs.existsSync(serverEntry) && fs.existsSync(pkgFile)) {
    try {
      const marker = JSON.parse(fs.readFileSync(markerPath, 'utf8'));
      if (marker && marker.bundleHash === BUNDLE_HASH) {
        return runtimeRoot;
      }
    } catch {
      // Re-extract below if marker is corrupted
    }
  }

  const rawAsset = sea.getRawAsset('bundle.zlib');
  const inflated = zlib.inflateSync(Buffer.from(rawAsset));
  const headerLen = inflated.readUInt32BE(0);
  const manifest = JSON.parse(inflated.subarray(4, 4 + headerLen).toString('utf8'));

  fs.mkdirSync(runtimeRoot, { recursive: true });
  let offset = 4 + headerLen;

  for (let i = 0; i < manifest.length; i += 1) {
    const entry = manifest[i];
    const relPosix = entry[0];
    const byteLen = entry[1];
    const slice = inflated.subarray(offset, offset + byteLen);
    offset += byteLen;

    if (!relPosix || relPosix.includes('..') || relPosix.startsWith('/')) {
      continue;
    }

    const destPath = path.join(runtimeRoot, ...relPosix.split('/'));
    let needsWrite = true;
    try {
      const st = fs.statSync(destPath);
      if (st.isFile() && st.size === byteLen) {
        needsWrite = false;
      }
    } catch {
      needsWrite = true;
    }

    if (needsWrite) {
      writeAtomic(destPath, slice);
    }
  }

  writeAtomic(
    markerPath,
    JSON.stringify({ bundleHash: BUNDLE_HASH, version: APP_VERSION, fileCount: manifest.length }, null, 2) + '\\n'
  );
  return runtimeRoot;
}

function openDesktopAppWindow(url) {
  const spawnDetached = (exe, args) => {
    try {
      const child = spawn(exe, args, {
        shell: false,
        detached: true,
        stdio: 'ignore',
      });
      child.unref();
      return true;
    } catch {
      return false;
    }
  };

  if (process.platform === 'win32') {
    const pf86 = process.env['ProgramFiles(x86)'];
    const pf = process.env.ProgramFiles;
    const localApp = process.env.LOCALAPPDATA;

    const edgeCandidates = [
      pf86 ? path.join(pf86, 'Microsoft', 'Edge', 'Application', 'msedge.exe') : null,
      pf ? path.join(pf, 'Microsoft', 'Edge', 'Application', 'msedge.exe') : null,
      localApp ? path.join(localApp, 'Microsoft', 'Edge', 'Application', 'msedge.exe') : null,
    ].filter(Boolean);

    for (const exe of edgeCandidates) {
      if (fs.existsSync(exe) && spawnDetached(exe, ['--app=' + url, '--window-size=1400,920'])) {
        return { launcher: 'msedge', executable: exe };
      }
    }

    const chromeCandidates = [
      pf ? path.join(pf, 'Google', 'Chrome', 'Application', 'chrome.exe') : null,
      pf86 ? path.join(pf86, 'Google', 'Chrome', 'Application', 'chrome.exe') : null,
      localApp ? path.join(localApp, 'Google', 'Chrome', 'Application', 'chrome.exe') : null,
    ].filter(Boolean);

    for (const exe of chromeCandidates) {
      if (fs.existsSync(exe) && spawnDetached(exe, ['--app=' + url, '--window-size=1400,920'])) {
        return { launcher: 'chrome', executable: exe };
      }
    }

    if (spawnDetached('explorer.exe', [url])) {
      return { launcher: 'explorer', executable: 'explorer.exe' };
    }
    return { launcher: 'none', executable: null };
  }

  if (process.platform === 'darwin') {
    if (spawnDetached('open', [url])) return { launcher: 'open', executable: 'open' };
    return { launcher: 'none', executable: null };
  }

  if (spawnDetached('xdg-open', [url])) return { launcher: 'xdg-open', executable: 'xdg-open' };
  return { launcher: 'none', executable: null };
}

async function runDesktopMode(runtimeRoot) {
  const serverModuleUrl = pathToFileURL(path.join(runtimeRoot, 'src', 'studio', 'server.mjs')).href;
  const { createStudioServer } = await import(serverModuleUrl);

  let handle;
  try {
    handle = await createStudioServer({ port: 43930, host: '127.0.0.1', rootDir: runtimeRoot });
  } catch (err) {
    if (err && err.code === 'EADDRINUSE') {
      handle = await createStudioServer({ port: 0, host: '127.0.0.1', rootDir: runtimeRoot });
    } else {
      throw err;
    }
  }

  process.stdout.write('AreaChair Editorial Review Studio v' + APP_VERSION + '\\n');
  process.stdout.write('URL: ' + handle.url + '\\n');
  process.stdout.write('Security: 127.0.0.1 loopback only, strict CSP, ephemeral fragment token.\\n');

  const opened = openDesktopAppWindow(handle.url);
  if (opened.launcher !== 'none') {
    process.stdout.write('Launched desktop app window via ' + opened.launcher + '. Press Ctrl+C to stop.\\n');
  } else {
    process.stdout.write('Open the URL above in your browser. Press Ctrl+C to stop.\\n');
  }

  await new Promise((resolve) => {
    let closed = false;
    const shutdown = async () => {
      if (closed) return;
      closed = true;
      try {
        await handle.close();
      } finally {
        resolve();
      }
    };
    process.once('SIGINT', shutdown);
    process.once('SIGTERM', shutdown);
  });
}

async function main() {
  const runtimeRoot = ensureRuntimeExtracted();
  const cliArgs = process.argv.slice(2);

  if (cliArgs.length === 0) {
    await runDesktopMode(runtimeRoot);
    return;
  }

  const cliPath = path.join(runtimeRoot, 'bin', 'areachair.mjs');
  process.argv = [process.execPath, cliPath, ...cliArgs];
  await import(pathToFileURL(cliPath).href);
}

main().catch((err) => {
  process.stderr.write('AreaChair runtime error: ' + (err && err.stack ? err.stack : String(err)) + '\\n');
  process.exitCode = 1;
});
`;
}

function flipSeaFuseInBuffer(exeBuf) {
  const idx = exeBuf.indexOf(SEA_FUSE_DISABLED);
  if (idx < 0) {
    if (exeBuf.indexOf(SEA_FUSE_ENABLED) >= 0) {
      return exeBuf;
    }
    throw new Error('Could not locate NODE_SEA_FUSE sentinel in Node.js executable.');
  }
  const secondIdx = exeBuf.indexOf(SEA_FUSE_DISABLED, idx + SEA_FUSE_DISABLED.length);
  if (secondIdx >= 0) {
    throw new Error('Multiple NODE_SEA_FUSE sentinels found; refusing ambiguous patch.');
  }
  const patched = Buffer.from(exeBuf);
  SEA_FUSE_ENABLED.copy(patched, idx);
  return patched;
}

function findWorkingExecutable(candidates, probeArgs = ['--version']) {
  for (const cand of candidates) {
    if (!cand) continue;
    try {
      execFileSync(cand, probeArgs, {
        shell: false,
        windowsHide: true,
        stdio: 'pipe',
        timeout: 5000,
      });
      return cand;
    } catch {
      // Try next candidate
    }
  }
  return null;
}

function injectSeaBlobWindows(stagedExe, rawNodeExe, blobPath, buildDir) {
  const gcc = findWorkingExecutable(['gcc', 'gcc.exe']);
  if (gcc) {
    const cPath = path.join(buildDir, 'inject-sea.c');
    const helperExe = path.join(buildDir, 'inject-sea.exe');
    fs.writeFileSync(cPath, C_INJECTOR_SOURCE, 'utf8');
    fs.writeFileSync(stagedExe, flipSeaFuseInBuffer(rawNodeExe));
    try {
      execFileSync(gcc, ['-O2', cPath, '-o', helperExe, '-lkernel32', '-lshell32'], {
        shell: false,
        windowsHide: true,
        stdio: 'pipe',
        timeout: 30_000,
      });
      execFileSync(helperExe, [stagedExe, blobPath], {
        shell: false,
        windowsHide: true,
        stdio: 'pipe',
        timeout: 30_000,
      });
      return { injector: 'gcc-win32-UpdateResourceW', compiler: gcc };
    } catch (gccErr) {
      const detail = gccErr.stderr ? gccErr.stderr.toString('utf8').trim() : gccErr.message;
      process.stderr.write(`[build-exe] gcc injector fallback triggered: ${detail}\n`);
    }
  }

  const programData = process.env.PROGRAMDATA || '';
  const pyCandidates = [
    process.env.PYTHON,
    'python3',
    'python',
    programData ? path.join(programData, 'anaconda3', 'python.exe') : null,
  ].filter(Boolean);
  const pyExe = findWorkingExecutable(pyCandidates, ['--version']);
  if (pyExe) {
    const pyScript = path.join(buildDir, 'inject-sea.py');
    fs.writeFileSync(pyScript, PYTHON_INJECTOR_SOURCE, 'utf8');
    fs.writeFileSync(stagedExe, flipSeaFuseInBuffer(rawNodeExe));
    execFileSync(pyExe, [pyScript, stagedExe, blobPath], {
      shell: false,
      windowsHide: true,
      stdio: 'pipe',
      timeout: 30_000,
      env: {
        ...process.env,
        PYTHONUTF8: '1',
        PYTHONIOENCODING: 'utf-8',
      },
    });
    return { injector: 'python-ctypes-UpdateResourceW', runtime: pyExe };
  }

  const postject = findWorkingExecutable(['postject', 'postject.cmd']);
  if (postject) {
    fs.writeFileSync(stagedExe, rawNodeExe);
    execFileSync(
      postject,
      [stagedExe, 'NODE_SEA_BLOB', blobPath, '--sentinel-fuse', `${SEA_FUSE_PREFIX.slice(0, -1)}`],
      {
        shell: false,
        windowsHide: true,
        stdio: 'pipe',
        timeout: 30_000,
      },
    );
    return { injector: 'postject' };
  }

  throw new Error(
    'Unable to inject NODE_SEA_BLOB into Windows PE executable: neither gcc, Python, nor postject was found on PATH.',
  );
}

function injectSeaBlobNonWindows(stagedExe, rawNodeExe, blobPath) {
  const postject = findWorkingExecutable(['postject']);
  if (!postject) {
    throw new Error(
      `Standalone SEA injection on ${process.platform} requires "postject" on PATH (Windows builds use zero-dependency UpdateResourceW).`,
    );
  }
  fs.writeFileSync(stagedExe, rawNodeExe);
  const args = [stagedExe, 'NODE_SEA_BLOB', blobPath, '--sentinel-fuse', SEA_FUSE_PREFIX.slice(0, -1)];
  if (process.platform === 'darwin') {
    args.push('--macho-segment-name', 'NODE_SEA');
  }
  execFileSync(postject, args, {
    shell: false,
    windowsHide: true,
    stdio: 'pipe',
    timeout: 30_000,
  });
  return { injector: 'postject' };
}

function verifyBuiltExecutable(exePath, expectedVersion) {
  const checks = [];

  const runProbe = (label, args) => {
    const out = execFileSync(exePath, args, {
      shell: false,
      windowsHide: true,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 45_000,
    });
    checks.push({ label, args, exitCode: 0, outputBytes: Buffer.byteLength(out, 'utf8') });
    return out;
  };

  const versionOut = runProbe('version', ['--version']).trim();
  if (!versionOut.includes(expectedVersion)) {
    throw new Error(`Executable --version output "${versionOut}" did not contain "${expectedVersion}".`);
  }

  const doctorRaw = runProbe('doctor', ['doctor', '--json']);
  const doctorJson = JSON.parse(doctorRaw);
  if (!doctorJson || doctorJson.ok !== true) {
    throw new Error(`Executable doctor --json reported ok=${doctorJson?.ok}`);
  }

  const agentsRaw = runProbe('agents', ['agents', '--json']);
  const agentsJson = JSON.parse(agentsRaw);
  if (!agentsJson || agentsJson.ok !== true) {
    throw new Error(`Executable agents --json reported ok=${agentsJson?.ok}`);
  }

  return {
    ok: true,
    versionOut,
    doctorVenueCount: doctorJson.registry?.venueCount ?? null,
    agentsDetectedCount: Array.isArray(agentsJson.localAgents)
      ? agentsJson.localAgents.filter((a) => a.installed || a.available).length
      : null,
    checks,
  };
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  const pkg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8'));
  const version = String(pkg.version || '0.2.0');

  const buildDir = path.join(os.tmpdir(), 'areachair-sea-build');
  fs.mkdirSync(buildDir, { recursive: true });

  // 1. Pack runtime files into deterministic deflated bundle
  const files = collectRuntimeFiles();
  const bundle = packRuntimeBundle(files);
  const bundlePath = path.join(buildDir, 'bundle.zlib');
  fs.writeFileSync(bundlePath, bundle.compressed);

  // 2. Generate CJS SEA entry & sea-config.json
  const entryPath = path.join(buildDir, 'sea-entry.cjs');
  const blobPath = path.join(buildDir, 'sea-prep.blob');
  const seaConfigPath = path.join(buildDir, 'sea-config.json');

  fs.writeFileSync(entryPath, generateSeaEntryCjs(bundle.bundleHash, version), 'utf8');
  fs.writeFileSync(
    seaConfigPath,
    `${JSON.stringify({
      main: entryPath,
      output: blobPath,
      disableExperimentalSEAWarning: true,
      useSnapshot: false,
      useCodeCache: false,
      assets: {
        'bundle.zlib': bundlePath,
      },
    }, null, 2)}\n`,
    'utf8',
  );

  // 3. Build SEA preparation blob via Node 24 built-in --experimental-sea-config
  execFileSync(process.execPath, ['--experimental-sea-config', seaConfigPath], {
    shell: false,
    windowsHide: true,
    stdio: 'pipe',
    timeout: 60_000,
  });

  if (!fs.existsSync(blobPath)) {
    throw new Error(`SEA blob was not generated at ${blobPath}`);
  }

  // 4. Copy Node binary, flip NODE_SEA_FUSE sentinel, inject NODE_SEA_BLOB resource
  const rawNodeExe = fs.readFileSync(process.execPath);
  const stagedExe = path.join(buildDir, process.platform === 'win32' ? 'AreaChair-staged.exe' : 'AreaChair-staged');

  const injection = process.platform === 'win32'
    ? injectSeaBlobWindows(stagedExe, rawNodeExe, blobPath, buildDir)
    : injectSeaBlobNonWindows(stagedExe, rawNodeExe, blobPath);

  if (process.platform !== 'win32') {
    fs.chmodSync(stagedExe, 0o755);
  }

  // Write final deliverable atomically to dist/AreaChair.exe (or --out)
  const finalBytes = fs.readFileSync(stagedExe);
  const finalExePath = writeFileAtomic(opts.out, finalBytes);
  const finalSha256 = crypto.createHash('sha256').update(finalBytes).digest('hex');

  // 5. Verify built executable
  const verification = opts.skipVerify ? { skipped: true } : verifyBuiltExecutable(finalExePath, version);

  const summary = {
    ok: true,
    version,
    outputPath: finalExePath,
    outputBytes: finalBytes.length,
    outputSha256: finalSha256,
    bundleHash: bundle.bundleHash,
    bundledFiles: bundle.fileCount,
    rawPayloadBytes: bundle.rawPayloadBytes,
    compressedBundleBytes: bundle.compressedBytes,
    injection,
    verification,
  };

  if (opts.json) {
    process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
  } else {
    const mb = (finalBytes.length / (1024 * 1024)).toFixed(2);
    const kb = (bundle.compressedBytes / 1024).toFixed(1);
    process.stdout.write(`[build-exe] Built ${finalExePath} (${mb} MiB, sha256=${finalSha256.slice(0, 16)})\n`);
    process.stdout.write(`[build-exe] Bundled ${bundle.fileCount} runtime files -> ${kb} KiB deflated (hash=${bundle.bundleHash})\n`);
    process.stdout.write(`[build-exe] Injector: ${injection.injector}\n`);
    if (opts.skipVerify) {
      process.stdout.write('[build-exe] Verification: SKIPPED (--skip-verify)\n');
    } else {
      process.stdout.write(`[build-exe] Verified: ${verification.versionOut} | doctor OK (${verification.doctorVenueCount} venues) | agents OK\n`);
    }
  }
}

try {
  main();
} catch (err) {
  process.stderr.write(`[build-exe] FAIL: ${err && err.stack ? err.stack : String(err)}\n`);
  process.exit(1);
}
