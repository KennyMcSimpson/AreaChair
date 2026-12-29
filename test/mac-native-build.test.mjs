import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

import { generateSeaEntryCjs, supportsBuiltInBuildSea, writeFileAtomic } from '../scripts/build-exe.mjs';
import {
  MACOS_LAUNCHER_OBJC_SOURCE,
  buildIcnsFromIco,
  extractFirstJsonObject,
  generateInfoPlist,
  generateMacReadme,
  parseArgs,
  validateIcnsBuffer,
} from '../scripts/build-mac.mjs';
import { resolvePdftotextBinary } from '../src/core/ingest.mjs';
import { getMacOsExtraSearchDirs } from '../src/council/cli-runners.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');

const CJK_RE = /[\u3000-\u303F\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF\uFF00-\uFFEF]/;
const HARDCODED_MAC_HOME_RE = /\/Users\/[A-Za-z0-9._-]+\//;

function buildSyntheticIcnsChunk(type, payload) {
  const header = Buffer.alloc(8);
  header.write(type, 0, 4, 'ascii');
  header.writeUInt32BE(8 + payload.length, 4);
  return Buffer.concat([header, payload]);
}

function wrapSyntheticIcns(chunks) {
  const body = Buffer.concat(chunks);
  const header = Buffer.alloc(8);
  header.write('icns', 0, 4, 'ascii');
  header.writeUInt32BE(8 + body.length, 4);
  return Buffer.concat([header, body]);
}

function buildMinimalPngHeader(width, height) {
  const buf = Buffer.alloc(32);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(buf, 0);
  buf.writeUInt32BE(13, 8);
  buf.write('IHDR', 12, 4, 'ascii');
  buf.writeUInt32BE(width, 16);
  buf.writeUInt32BE(height, 20);
  buf[24] = 8;
  buf[25] = 6;
  return buf;
}

test('validateIcnsBuffer accepts assets/areachair.icns with valid Retina PNG chunks', () => {
  const icnsPath = path.join(REPO_ROOT, 'assets', 'areachair.icns');
  assert.equal(fs.existsSync(icnsPath), true, 'Expected assets/areachair.icns to exist');

  const icnsBuf = fs.readFileSync(icnsPath);
  const result = validateIcnsBuffer(icnsBuf);

  assert.equal(result.ok, true);
  assert.equal(result.totalBytes, icnsBuf.length);

  const byType = new Map(result.chunks.map((c) => [c.type, c]));
  for (const [type, expectedPx] of [
    ['ic10', 1024],
    ['ic09', 512],
    ['ic08', 256],
    ['ic07', 128],
    ['icp5', 32],
    ['icp4', 16],
  ]) {
    assert.equal(byType.has(type), true, `Missing expected ICNS chunk "${type}"`);
    assert.equal(byType.get(type).width, expectedPx, `Chunk "${type}" width mismatch`);
    assert.equal(byType.get(type).height, expectedPx, `Chunk "${type}" height mismatch`);
  }
});

test('validateIcnsBuffer rejects corrupt, truncated, non-PNG, and wrong-dimension inputs', () => {
  assert.throws(() => validateIcnsBuffer(Buffer.alloc(0)), /truncated/i);
  assert.throws(() => validateIcnsBuffer(Buffer.from('ico \x00\x00\x00\x08', 'latin1')), /magic/i);

  const validChunk = buildSyntheticIcnsChunk('icp4', buildMinimalPngHeader(16, 16));
  const good = wrapSyntheticIcns([validChunk]);
  assert.equal(validateIcnsBuffer(good).ok, true);

  // Header length mismatch
  const badLen = Buffer.from(good);
  badLen.writeUInt32BE(good.length + 12, 4);
  assert.throws(() => validateIcnsBuffer(badLen), /mismatch/i);

  // Truncated chunk length
  const badChunkLen = wrapSyntheticIcns([validChunk]).subarray(0, good.length - 4);
  badChunkLen.writeUInt32BE(badChunkLen.length, 4);
  assert.throws(() => validateIcnsBuffer(badChunkLen), /invalid length/i);

  // Non-PNG payload inside ic08
  const nonPng = wrapSyntheticIcns([buildSyntheticIcnsChunk('ic08', Buffer.from('not-a-png-payload-at-all-1234'))]);
  assert.throws(() => validateIcnsBuffer(nonPng), /PNG signature/i);

  // Wrong PNG dimensions inside icp4 (32x32 instead of 16x16)
  const wrongDims = wrapSyntheticIcns([buildSyntheticIcnsChunk('icp4', buildMinimalPngHeader(32, 32))]);
  assert.throws(() => validateIcnsBuffer(wrongDims), /expected 16x16/i);

  // Zero chunks container
  const emptyContainer = wrapSyntheticIcns([]);
  assert.throws(() => validateIcnsBuffer(emptyContainer), /zero chunks/i);
});

test('buildIcnsFromIco roundtrips assets/areachair.ico into valid multi-size ICNS', () => {
  const icoPath = path.join(REPO_ROOT, 'assets', 'areachair.ico');
  assert.equal(fs.existsSync(icoPath), true, 'Expected assets/areachair.ico to exist');

  const icoBuf = fs.readFileSync(icoPath);
  const icnsBuf = buildIcnsFromIco(icoBuf);
  const validated = validateIcnsBuffer(icnsBuf);

  assert.equal(validated.ok, true);
  const dims = new Set(validated.chunks.map((c) => c.width));
  for (const px of [16, 32, 64, 128, 256]) {
    assert.equal(dims.has(px), true, `Expected ${px}px frame in converted ICNS`);
  }

  // Negative cases
  assert.throws(() => buildIcnsFromIco(Buffer.alloc(4)), /truncated/i);
  assert.throws(() => buildIcnsFromIco(Buffer.from([0, 0, 2, 0, 1, 0])), /Invalid ICO header/i);

  const badOffsetIco = Buffer.alloc(6 + 16);
  badOffsetIco.writeUInt16LE(1, 2);
  badOffsetIco.writeUInt16LE(1, 4);
  badOffsetIco.writeUInt32LE(100, 6 + 8);
  badOffsetIco.writeUInt32LE(999, 6 + 12);
  assert.throws(() => buildIcnsFromIco(badOffsetIco), /exceeds buffer bounds/i);
});

test('writeFileAtomic writes atomically and preserves POSIX executable mode', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'areachair-atomic-test-'));
  const target = path.join(dir, 'areachair-bin');
  const payload = Buffer.from('#!/usr/bin/env node\nconsole.log("ok");\n', 'utf8');

  const written = writeFileAtomic(target, payload, { mode: 0o755 });
  assert.equal(written, path.resolve(target));
  assert.equal(fs.readFileSync(target).equals(payload), true);

  const leftoverTmp = fs.readdirSync(dir).filter((name) => name.includes('.tmp.'));
  assert.equal(leftoverTmp.length, 0, `Expected zero leftover temp files, found: ${leftoverTmp.join(', ')}`);

  if (process.platform !== 'win32') {
    assert.equal(fs.statSync(target).mode & 0o777, 0o755);
  }
});

test('assets/macos-entitlements.plist declares V8 JIT entitlements and scripts sign inside-out', () => {
  const entitlementsPath = path.join(REPO_ROOT, 'assets', 'macos-entitlements.plist');
  assert.equal(fs.existsSync(entitlementsPath), true, 'Expected assets/macos-entitlements.plist to exist');

  const plist = fs.readFileSync(entitlementsPath, 'utf8');
  assert.match(plist, /^<\?xml version="1\.0" encoding="UTF-8"\?>/);
  assert.match(plist, /<!DOCTYPE plist PUBLIC "-\/\/Apple\/\/DTD PLIST 1\.0\/\/EN"/);
  assert.match(plist, /<key>com\.apple\.security\.cs\.allow-jit<\/key>\s*<true\/>/);
  assert.match(plist, /<key>com\.apple\.security\.cs\.allow-unsigned-executable-memory<\/key>\s*<true\/>/);
  assert.equal(CJK_RE.test(plist), false);

  const buildMacSrc = fs.readFileSync(path.join(REPO_ROOT, 'scripts', 'build-mac.mjs'), 'utf8');
  assert.equal(buildMacSrc.includes('macos-entitlements.plist'), true);
  assert.equal(buildMacSrc.includes("'--entitlements'"), true);
  assert.equal(buildMacSrc.includes("'--deep'"), true, 'Expected --deep for codesign --verify');
  assert.equal(
    /signMacPath\([^)]*deep\s*:\s*true/.test(buildMacSrc),
    false,
    'Signing must NOT pass --deep so inner entitlements stay intact',
  );
  assert.equal(
    /args\.push\(['"]--deep['"]\)/.test(buildMacSrc),
    false,
    'signMacPath must NOT push --deep during signing',
  );
  assert.equal(buildMacSrc.includes("COPYFILE_DISABLE: '1'"), true);
  assert.equal(buildMacSrc.includes('runHdiutilCreateWithRetry'), true);
  assert.equal(buildMacSrc.includes("runHdiutilCreateWithRetry(['verify', dmgPath])"), true);

  const releaseYmlSrc = fs.readFileSync(path.join(REPO_ROOT, '.github', 'workflows', 'release.yml'), 'utf8');
  assert.equal(releaseYmlSrc.includes('gh release view "$TAG_NAME" --repo "$GITHUB_REPOSITORY"'), true);
  assert.equal(releaseYmlSrc.includes('gh release upload "$TAG_NAME" "${assets[@]}" --repo "$GITHUB_REPOSITORY" --clobber'), true);
  assert.equal(releaseYmlSrc.includes('gh release create "$TAG_NAME" "${assets[@]}" --repo "$GITHUB_REPOSITORY"'), true);

  const buildExeSrc = fs.readFileSync(path.join(REPO_ROOT, 'scripts', 'build-exe.mjs'), 'utf8');
  assert.equal(buildExeSrc.includes('macos-entitlements.plist'), true);
  assert.equal(buildExeSrc.includes("'--entitlements', entitlementsPath"), true);
  assert.equal(buildExeSrc.includes('areachair-sea-build-${process.pid}'), true);
});

test('generateInfoPlist emits valid Apple XML plist and escapes special characters', () => {
  const plist = generateInfoPlist({ version: '0.3.0', lsuiElement: false });
  assert.match(plist, /^<\?xml version="1\.0" encoding="UTF-8"\?>/);
  assert.match(plist, /<key>CFBundleIdentifier<\/key>\s*<string>io\.github\.kennymcsimpson\.areachair<\/string>/);
  assert.match(plist, /<key>CFBundleExecutable<\/key>\s*<string>AreaChair<\/string>/);
  assert.match(plist, /<key>CFBundleIconFile<\/key>\s*<string>AreaChair\.icns<\/string>/);
  assert.match(plist, /<key>CFBundlePackageType<\/key>\s*<string>APPL<\/string>/);
  assert.match(plist, /<key>CFBundleShortVersionString<\/key>\s*<string>0\.3\.0<\/string>/);
  assert.match(plist, /<key>CFBundleVersion<\/key>\s*<string>0\.3\.0<\/string>/);
  assert.match(plist, /<key>LSMinimumSystemVersion<\/key>\s*<string>13\.0<\/string>/);
  assert.match(plist, /<key>NSHighResolutionCapable<\/key>\s*<true\/>/);
  assert.match(plist, /<key>LSUIElement<\/key>\s*<false\/>/);

  const escaped = generateInfoPlist({
    version: '1.0<beta>&"test"\'',
    bundleId: 'com.example.a&b',
    executableName: 'Area<Chair>',
    lsuiElement: true,
  });
  assert.equal(escaped.includes('1.0&lt;beta&gt;&amp;&quot;test&quot;&apos;'), true);
  assert.equal(escaped.includes('com.example.a&amp;b'), true);
  assert.equal(escaped.includes('Area&lt;Chair&gt;'), true);
  assert.match(escaped, /<key>LSUIElement<\/key>\s*<true\/>/);
});

test('generateMacReadme is pure English and documents Gatekeeper, poppler, and CLI usage', () => {
  const readme = generateMacReadme({ version: '0.3.0', arch: 'arm64' });
  assert.equal(CJK_RE.test(readme), false);
  assert.equal(HARDCODED_MAC_HOME_RE.test(readme), false);
  assert.equal(readme.includes('0.3.0'), true);
  assert.equal(readme.includes('arm64'), true);
  assert.equal(readme.includes('xattr -dr com.apple.quarantine /Applications/AreaChair.app'), true);
  assert.equal(readme.includes('brew install poppler'), true);
  assert.equal(readme.includes('/Applications/AreaChair.app/Contents/MacOS/AreaChair'), true);
});

test('MACOS_LAUNCHER_OBJC_SOURCE enforces security, redaction, permissions, and lifecycle contracts', () => {
  const src = MACOS_LAUNCHER_OBJC_SOURCE;
  assert.equal(src.includes('#import <stdio.h>'), true);
  assert.equal(src.includes('#import <fcntl.h>'), true);
  assert.equal(src.includes('#import <sys/stat.h>'), true);
  assert.equal(src.includes('-psn_'), true);
  assert.equal(src.includes("strchr(val, ')')"), true, 'Must handle multi-token parenthesized LaunchServices args');
  assert.equal(src.includes('execv('), true);
  assert.equal(src.includes('NSStatusBar'), true);
  assert.equal(src.includes('applicationShouldHandleReopen:'), true);
  assert.equal(src.includes('applicationWillTerminate:'), true);
  assert.equal(src.includes('[task terminate]'), true);
  assert.equal(src.includes('SIGKILL'), true);
  assert.equal(src.includes('NSHomeDirectory()'), true);
  assert.equal(src.includes('/opt/homebrew/bin'), true);
  assert.equal(src.includes('--app='), true);
  assert.equal(src.includes('NSTask'), true);
  assert.equal(src.includes('NSFilePosixPermissions: @(0700)'), true);
  assert.equal(src.includes('O_WRONLY | O_CREAT | O_APPEND, 0600'), true);
  assert.equal(src.includes('fchmod(fd, 0600)'), true);
  assert.equal(src.includes('#token=[REDACTED]'), true);
  assert.equal(src.includes('\\"token\\":\\"[REDACTED]\\""'), true);
  assert.equal(src.includes('ACIsLoopbackStudioURL'), true);
  assert.equal(src.includes('NSURL URLWithString:'), true);
  assert.equal(src.includes('[host isEqualToString:@"127.0.0.1"]'), true);
  assert.equal(src.includes('url.port != nil'), true);
  assert.equal(src.includes('@property (atomic, assign) BOOL urlCaptured;'), true);
  assert.equal(src.includes('ACDecodeLossyUTF8'), true);
  assert.equal(/\bsystem\s*\(/.test(src), false, 'Forbidden C system() call in launcher');
  assert.equal(/\bpopen\s*\(/.test(src), false, 'Forbidden C popen() call in launcher');
  assert.equal(HARDCODED_MAC_HOME_RE.test(src), false, 'Hardcoded macOS home path found');
  assert.equal(CJK_RE.test(src), false, 'CJK text found in Objective-C launcher');
});

test('extractFirstJsonObject skips non-Studio JSON objects and decodes escaped strings', () => {
  const mixed = [
    'warning: {"level":"warn","note":"brace } inside string"}',
    '{"ok":true,"port":43930,"url":"http://127.0.0.1:43930/#token=abc123"}',
  ].join('\n');
  const parsed = extractFirstJsonObject(mixed);
  assert.deepEqual(parsed, {
    ok: true,
    port: 43930,
    url: 'http://127.0.0.1:43930/#token=abc123',
  });
  assert.equal(extractFirstJsonObject('{"only":"warning"}'), null);
  assert.equal(extractFirstJsonObject('{"url":"http://127.0.0.1:1234"'), null);
});

test('generateSeaEntryCjs filters -psn_*, augments macOS PATH, uses Chromium app mode, and runs in VM', () => {
  const entry = generateSeaEntryCjs('abc123def456', '0.3.0');
  assert.equal(entry.includes('-psn_'), true);
  assert.equal(entry.includes('augmentMacOsGuiPath'), true);
  assert.equal(entry.includes('/opt/homebrew/bin'), true);
  assert.equal(entry.includes('/usr/local/bin'), true);
  assert.equal(entry.includes('/Applications/Ollama.app/Contents/Resources'), true);
  assert.equal(entry.includes('Microsoft Edge.app'), true);
  assert.equal(entry.includes('Google Chrome.app'), true);
  assert.equal(entry.includes('Brave Browser.app'), true);
  assert.equal(entry.includes('Chromium.app'), true);
  assert.equal(entry.includes("spawnDetached('open', [url])"), true);
  assert.equal(entry.includes('EPIPE'), true);
  assert.equal(HARDCODED_MAC_HOME_RE.test(entry), false);
  assert.equal(CJK_RE.test(entry), false);

  // Verify JS syntax via both Function constructor and node --check
  assert.doesNotThrow(() => new Function(entry));
  const tmpFile = path.join(os.tmpdir(), `areachair-sea-entry-check-${process.pid}.cjs`);
  fs.writeFileSync(tmpFile, entry, 'utf8');
  execFileSync(process.execPath, ['--check', tmpFile], { shell: false, stdio: 'pipe', windowsHide: true });

  // Execute the generated filterLaunchServicesArgs & augmentMacOsGuiPath helpers inside a VM sandbox
  const mockHome = path.posix.join('/', 'mock', 'sandbox-home');
  const existing = new Set([
    '/opt/homebrew/bin',
    '/usr/local/bin',
    path.posix.join(mockHome, '.cargo', 'bin'),
    '/Applications/Ollama.app/Contents/Resources',
  ]);
  const mockProcess = {
    platform: 'darwin',
    env: { PATH: '/usr/bin:/bin:/usr/bin:/opt/homebrew/bin' },
    stdout: { on() {} },
  };
  const helperCode = entry
    .replace(/main\(\)\.catch\([\s\S]*$/, 'globalThis.__exports = { filterLaunchServicesArgs, augmentMacOsGuiPath };');
  const sandbox = {
    process: mockProcess,
    require: (id) => {
      if (id === 'node:fs') return { existsSync: (p) => existing.has(p) };
      if (id === 'node:module') return { createRequire: () => () => ({ loadEsm: async () => ({}) }) };
      if (id === 'node:os') return { homedir: () => mockHome };
      if (id === 'node:path') return path.posix;
      if (id === 'node:sea') return { getRawAsset: () => Buffer.alloc(0) };
      if (id === 'node:url') return { pathToFileURL: () => ({ href: 'file:///mock' }) };
      if (id === 'node:crypto') return {};
      if (id === 'node:child_process') return { spawn: () => ({ unref() {} }) };
      if (id === 'node:zlib') return {};
      throw new Error(`Unexpected require in VM sandbox: ${id}`);
    },
    globalThis: null,
  };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(helperCode, sandbox);

  const filtered = sandbox.__exports.filterLaunchServicesArgs(['-psn_0_123456', 'check', 'paper.tex', '-psn_1_99']);
  assert.deepEqual(filtered, ['check', 'paper.tex']);

  const augmented = sandbox.__exports.augmentMacOsGuiPath();
  assert.equal(
    augmented,
    [
      '/usr/bin',
      '/bin',
      '/opt/homebrew/bin',
      '/usr/local/bin',
      path.posix.join(mockHome, '.cargo', 'bin'),
      '/Applications/Ollama.app/Contents/Resources',
    ].join(':'),
  );
  assert.equal(mockProcess.env.PATH, augmented);
});

test('bin/areachair.mjs strips -psn_* launch args and preserves args after --', () => {
  const cliPath = path.join(REPO_ROOT, 'bin', 'areachair.mjs');
  const pkg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8'));

  const versionRes = spawnSync(process.execPath, [cliPath, '-psn_0_123456', '--version', '--json'], {
    shell: false,
    windowsHide: true,
    encoding: 'utf8',
    timeout: 15_000,
  });
  assert.equal(versionRes.status, 0, `Expected exit 0, got ${versionRes.status}: ${versionRes.stderr}`);
  assert.equal(versionRes.stdout.includes(pkg.version), true);

  const afterDoubleDashRes = spawnSync(process.execPath, [cliPath, 'info', '--', '-psn_0_123456', '--json'], {
    shell: false,
    windowsHide: true,
    encoding: 'utf8',
    timeout: 15_000,
  });
  assert.notEqual(afterDoubleDashRes.status, 0, 'Expected unknown venue error for preserved -psn_0_123456');
  const combined = `${afterDoubleDashRes.stdout}\n${afterDoubleDashRes.stderr}`;
  assert.equal(combined.includes('-psn_0_123456'), true, `Expected preserved arg in output, got: ${combined}`);
});

test('build-mac parseArgs handles flags and rejects invalid arch values', () => {
  const parsed = parseArgs(['--arch', 'arm64', '--out-dir', 'custom-dist', '--skip-dmg', '--skip-tar', '--skip-verify', '--json']);
  assert.equal(parsed.arch, 'arm64');
  assert.equal(parsed.outDir, path.resolve('custom-dist'));
  assert.equal(parsed.skipDmg, true);
  assert.equal(parsed.skipTar, true);
  assert.equal(parsed.skipVerify, true);
  assert.equal(parsed.json, true);

  assert.equal(parseArgs(['--arch=x64']).arch, 'x64');
  assert.throws(() => parseArgs(['--arch', 'ppc64']), /Unsupported --arch/i);
});

test('resolvePdftotextBinary skips directories named pdftotext and returns null when missing', () => {
  const fakePathDir = fs.mkdtempSync(path.join(os.tmpdir(), 'areachair-pdftotext-dir-'));
  const dirNamedPdftotext = path.join(fakePathDir, process.platform === 'win32' ? 'pdftotext.exe' : 'pdftotext');
  fs.mkdirSync(dirNamedPdftotext, { recursive: true });

  const realSkipped = resolvePdftotextBinary({
    platform: process.platform,
    env: { PATH: fakePathDir },
    verify: false,
  });
  assert.equal(realSkipped, null, 'Directory named pdftotext must NOT be treated as executable');

  const darwinFallback = resolvePdftotextBinary({
    platform: 'darwin',
    env: { PATH: '/usr/bin:/bin' },
    isExecutableFile: (cand) => cand === '/opt/homebrew/bin/pdftotext',
    verify: false,
  });
  assert.equal(darwinFallback, '/opt/homebrew/bin/pdftotext');

  const missingVerified = resolvePdftotextBinary({
    platform: 'darwin',
    env: { PATH: '/usr/bin:/bin' },
    isExecutableFile: () => false,
    verify: true,
    execFileSync: () => {
      throw new Error('not installed');
    },
  });
  assert.equal(missingVerified, null);
});

test('getMacOsExtraSearchDirs selects top-3 NVM versions by descending numeric semver', () => {
  const fakeHome = path.join(os.tmpdir(), 'ac-mac-home-mock');
  const nvmVersions = ['v9.0.0', 'v18.19.0', 'v20.11.0', 'v22.5.0', 'v24.1.0'];
  const nvmNodeRoot = path.join(fakeHome, '.nvm', 'versions', 'node');
  const existingDirs = new Set([
    '/opt/homebrew/bin',
    '/usr/local/bin',
    '/Applications/Ollama.app/Contents/Resources',
    path.join(fakeHome, '.cargo', 'bin'),
    nvmNodeRoot,
    ...nvmVersions.map((ver) => path.join(nvmNodeRoot, ver, 'bin')),
  ]);

  const dirs = getMacOsExtraSearchDirs(fakeHome, {
    statSync: (p) => {
      if (existingDirs.has(p)) return { isDirectory: () => true };
      throw new Error('ENOENT');
    },
    readdirSync: (p) => (p === nvmNodeRoot ? nvmVersions : []),
  });

  assert.equal(dirs.includes('/opt/homebrew/bin'), true);
  assert.equal(dirs.includes('/usr/local/bin'), true);
  assert.equal(dirs.includes('/Applications/Ollama.app/Contents/Resources'), true);
  assert.equal(dirs.includes(path.join(fakeHome, '.cargo', 'bin')), true);

  const nvmBins = dirs.filter((d) => d.startsWith(nvmNodeRoot));
  assert.deepEqual(nvmBins, [
    path.join(nvmNodeRoot, 'v24.1.0', 'bin'),
    path.join(nvmNodeRoot, 'v22.5.0', 'bin'),
    path.join(nvmNodeRoot, 'v20.11.0', 'bin'),
  ]);
});

test('supportsBuiltInBuildSea detects Node >= 25.5 native SEA support cleanly', () => {
  assert.equal(supportsBuiltInBuildSea('22.14.0'), false);
  assert.equal(supportsBuiltInBuildSea('24.24.0'), false);
  assert.equal(supportsBuiltInBuildSea('25.4.9'), false);
  assert.equal(supportsBuiltInBuildSea('25.5.0'), true);
  assert.equal(supportsBuiltInBuildSea('v26.0.0'), true);
  assert.equal(supportsBuiltInBuildSea(''), false);
});
