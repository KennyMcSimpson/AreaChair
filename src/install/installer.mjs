import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ensureDirSafe, readJsonSafe, writeFileAtomicNoDelete } from '../core/fs-safe.mjs';
import { assertSafePath, resolveSafeSubpath } from '../core/path-safety.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_SOURCE_ROOT = path.resolve(__dirname, '../..');

export const SUPPORTED_HOSTS = Object.freeze([
  'antigravity',
  'claude-code',
  'codex',
  'openclaw',
  'pi',
]);

const FULL_PLUGIN_HOSTS = new Set(['antigravity', 'claude-code']);

const SKILL_NAMES = Object.freeze([
  'areachair',
  'areachair-preflight',
  'areachair-review',
  'areachair-roundtable',
  'areachair-rebuttal',
  'areachair-deai',
  'areachair-rereview',
]);

const ANTIGRAVITY_WHITELIST_KEYS = Object.freeze([
  'name',
  'displayName',
  'description',
  'logo',
  'suggestedPrompts',
  'version',
  'author',
  'homepage',
  'repository',
  'disabled',
]);

const EXCLUDED_TOP_ENTRIES = new Set([
  '.git',
  '.github',
  'dist',
  'research-staging',
  'node_modules',
  '.local-config.json',
  '.local-data',
  'test',
  'scripts',
  '.DS_Store',
  'Thumbs.db',
]);

const EXCLUDED_ANY_NAMES = new Set([
  '.git',
  'research-staging',
  'node_modules',
  '.local-config.json',
  '.local-data',
  '.DS_Store',
  'Thumbs.db',
]);

const FORBIDDEN_HOST_GLOBAL_FILES = new Set([
  'config.json',
  'settings.json',
  'mcp_config.json',
  'agents.md',
]);

function makeInstallerError(code, message) {
  const err = new Error(message);
  err.code = code;
  return err;
}

function normalizeForCompare(p) {
  const resolved = path.resolve(p);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function isEqualOrInside(parentPath, childPath) {
  const normParent = normalizeForCompare(parentPath);
  const normChild = normalizeForCompare(childPath);
  if (normChild === normParent) return true;
  const prefix = normParent.endsWith(path.sep) ? normParent : normParent + path.sep;
  return normChild.startsWith(prefix);
}

/**
 * Resolves existing parent segments through fs.realpathSync.native so Windows junctions
 * (such as ~/.gemini -> external data volume) are handled cleanly without creating symlinks.
 */
function resolveJunctionSafePath(targetPath) {
  assertSafePath(targetPath);
  const abs = path.resolve(targetPath);
  const tail = [];
  let cursor = abs;

  while (true) {
    try {
      const real = fs.realpathSync.native(cursor);
      return tail.length === 0 ? real : path.join(real, ...tail.reverse());
    } catch (err) {
      if (err && (err.code === 'ENOENT' || err.code === 'ENOTDIR')) {
        const parent = path.dirname(cursor);
        if (parent === cursor) {
          return abs;
        }
        tail.push(path.basename(cursor));
        cursor = parent;
        continue;
      }
      throw err;
    }
  }
}

function assertAllowedInstallTarget(targetDir, sourceRoot) {
  assertSafePath(targetDir);
  const resolved = resolveJunctionSafePath(targetDir);
  const parsed = path.parse(resolved);

  // Block filesystem roots (C:\, D:\, /)
  if (normalizeForCompare(resolved) === normalizeForCompare(parsed.root)) {
    throw makeInstallerError('FORBIDDEN_TARGET_ROOT', `Refusing to install into filesystem root: ${resolved}`);
  }

  // Block home directory root directly
  const home = resolveJunctionSafePath(os.homedir());
  if (normalizeForCompare(resolved) === normalizeForCompare(home)) {
    throw makeInstallerError('FORBIDDEN_TARGET_HOME', `Refusing to install directly into home root: ${resolved}`);
  }

  // Block OS system directories
  const forbiddenSystemRoots = process.platform === 'win32'
    ? [
      process.env.SystemRoot || 'C:\\Windows',
      process.env.ProgramFiles || 'C:\\Program Files',
      process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)',
      process.env.ProgramData || 'C:\\ProgramData',
    ]
    : ['/etc', '/usr', '/bin', '/sbin', '/lib', '/var', '/System', '/Library', '/private/etc'];

  for (const sysRoot of forbiddenSystemRoots) {
    if (!sysRoot) continue;
    try {
      const normSys = normalizeForCompare(sysRoot);
      const normTarget = normalizeForCompare(resolved);
      if (normTarget === normSys || normTarget.startsWith(normSys + path.sep)) {
        throw makeInstallerError('FORBIDDEN_SYSTEM_DIR', `Refusing to install into protected system directory: ${resolved}`);
      }
    } catch (err) {
      if (err && err.code === 'FORBIDDEN_SYSTEM_DIR') throw err;
    }
  }

  // Block installing directly onto or inside the source repository root
  const resolvedSource = resolveJunctionSafePath(sourceRoot);
  if (isEqualOrInside(resolvedSource, resolved)) {
    throw makeInstallerError(
      'FORBIDDEN_TARGET_INSIDE_SOURCE',
      `Target directory (${resolved}) cannot equal or reside inside source repository (${resolvedSource}).`,
    );
  }

  // Block overwriting protected host global config filenames directly
  const baseLower = path.basename(resolved).toLowerCase();
  if (FORBIDDEN_HOST_GLOBAL_FILES.has(baseLower)) {
    throw makeInstallerError(
      'FORBIDDEN_GLOBAL_CONFIG_TARGET',
      `Refusing to target protected host configuration file: ${resolved}`,
    );
  }

  return resolved;
}

export function getDefaultTargetDir(host, opts = {}) {
  const normalizedHost = String(host || '').trim().toLowerCase();
  if (!SUPPORTED_HOSTS.includes(normalizedHost)) {
    throw makeInstallerError(
      'UNSUPPORTED_HOST',
      `Unsupported host "${host}". Expected one of: ${SUPPORTED_HOSTS.join(', ')}.`,
    );
  }

  const homeDir = opts.homeDir ? path.resolve(opts.homeDir) : os.homedir();
  let candidate;

  switch (normalizedHost) {
    case 'antigravity':
      candidate = path.join(homeDir, '.gemini', 'config', 'plugins', 'areachair');
      break;
    case 'claude-code':
      candidate = path.join(homeDir, '.claude', 'plugins', 'areachair');
      break;
    case 'codex': {
      const codexHome = opts.codexHome || process.env.CODEX_HOME || path.join(homeDir, '.codex');
      candidate = path.join(codexHome, 'skills');
      break;
    }
    case 'openclaw':
      candidate = path.join(homeDir, '.openclaw', 'skills');
      break;
    case 'pi':
      candidate = path.join(homeDir, '.pi', 'skills');
      break;
    default:
      throw makeInstallerError('UNSUPPORTED_HOST', `Unsupported host "${host}".`);
  }

  return resolveJunctionSafePath(candidate);
}

function shouldExcludeEntry(name, depth) {
  if (EXCLUDED_ANY_NAMES.has(name)) return true;
  if (depth === 0 && EXCLUDED_TOP_ENTRIES.has(name)) return true;
  if (/\.tmp\.\d+\.[a-f0-9]+$/i.test(name)) return true;
  if (/\.lock(?:\.(?:last|stale))?$/i.test(name)) return true;
  return false;
}

function copyTreePureAtomic(srcRoot, dstRoot, copiedFiles, skippedSymlinks, relDir = '', depth = 0) {
  const currentSrc = relDir ? path.join(srcRoot, relDir) : srcRoot;
  const entries = fs.readdirSync(currentSrc, { withFileTypes: true });
  entries.sort((a, b) => a.name.localeCompare(b.name));

  for (const entry of entries) {
    if (shouldExcludeEntry(entry.name, depth)) continue;

    const relPath = relDir ? path.join(relDir, entry.name) : entry.name;
    const srcPath = path.join(srcRoot, relPath);
    const lstat = fs.lstatSync(srcPath);

    if (lstat.isSymbolicLink()) {
      skippedSymlinks.push(relPath);
      continue;
    }

    const destPath = resolveSafeSubpath(dstRoot, relPath);

    if (lstat.isDirectory()) {
      ensureDirSafe(destPath);
      copyTreePureAtomic(srcRoot, dstRoot, copiedFiles, skippedSymlinks, relPath, depth + 1);
    } else if (lstat.isFile()) {
      if (FORBIDDEN_HOST_GLOBAL_FILES.has(entry.name.toLowerCase())) {
        continue;
      }
      const bytes = fs.readFileSync(srcPath);
      writeFileAtomicNoDelete(destPath, bytes);
      copiedFiles.push(relPath.replace(/\\/g, '/'));
    }
  }
}

function scanForSymlinks(rootDir, violations, relDir = '') {
  const current = relDir ? path.join(rootDir, relDir) : rootDir;
  let entries;
  try {
    entries = fs.readdirSync(current, { withFileTypes: true });
  } catch {
    return;
  }

  for (const entry of entries) {
    const relPath = relDir ? path.join(relDir, entry.name) : entry.name;
    const fullPath = path.join(rootDir, relPath);
    let stat;
    try {
      stat = fs.lstatSync(fullPath);
    } catch {
      continue;
    }
    if (stat.isSymbolicLink()) {
      violations.push(relPath.replace(/\\/g, '/'));
      continue;
    }
    if (stat.isDirectory()) {
      scanForSymlinks(rootDir, violations, relPath);
    }
  }
}

/**
 * Installs AreaChair into the specified host directory using pure atomic file copies
 * (zero symlinks/junctions, zero delete APIs, zero edits to host global config files).
 */
export function installForHost(host, opts = {}) {
  const normalizedHost = String(host || '').trim().toLowerCase();
  if (!SUPPORTED_HOSTS.includes(normalizedHost)) {
    throw makeInstallerError(
      'UNSUPPORTED_HOST',
      `Unsupported host "${host}". Expected one of: ${SUPPORTED_HOSTS.join(', ')}.`,
    );
  }

  const sourceRoot = resolveJunctionSafePath(opts.sourceRoot || DEFAULT_SOURCE_ROOT);
  const rawTargetDir = opts.targetDir ? opts.targetDir : getDefaultTargetDir(normalizedHost, opts);
  const targetDir = assertAllowedInstallTarget(rawTargetDir, sourceRoot);

  const dataDir = opts.dataDir
    ? resolveJunctionSafePath(opts.dataDir)
    : path.join(targetDir, '.local-data');
  assertSafePath(dataDir);

  ensureDirSafe(targetDir);

  const copiedFiles = [];
  const skippedSymlinks = [];
  const localConfigPaths = [];
  const installedAt = new Date().toISOString();
  const mode = FULL_PLUGIN_HOSTS.has(normalizedHost) ? 'full-plugin' : 'skills-only';

  if (mode === 'full-plugin') {
    copyTreePureAtomic(sourceRoot, targetDir, copiedFiles, skippedSymlinks);

    const cliPath = resolveSafeSubpath(targetDir, 'bin/areachair.mjs');
    const localConfig = {
      schemaVersion: '1.0.0',
      host: normalizedHost,
      mode,
      installedAt,
      pluginRoot: targetDir,
      cliPath,
      dataDir,
      hostGlobalConfigTouched: false,
    };
    const configPath = resolveSafeSubpath(targetDir, '.local-config.json');
    writeFileAtomicNoDelete(configPath, `${JSON.stringify(localConfig, null, 2)}\n`);
    localConfigPaths.push(configPath);
  } else {
    const srcSkillsRoot = resolveSafeSubpath(sourceRoot, 'skills');
    const sourceCliPath = resolveSafeSubpath(sourceRoot, 'bin/areachair.mjs');

    for (const skillName of SKILL_NAMES) {
      const skillSrcDir = resolveSafeSubpath(srcSkillsRoot, skillName);
      if (!fs.existsSync(skillSrcDir)) {
        throw makeInstallerError('MISSING_SOURCE_SKILL', `Missing source skill directory: ${skillSrcDir}`);
      }
      const skillDstDir = resolveSafeSubpath(targetDir, skillName);
      ensureDirSafe(skillDstDir);

      const skillCopied = [];
      copyTreePureAtomic(skillSrcDir, skillDstDir, skillCopied, skippedSymlinks, '', 1);
      for (const rel of skillCopied) {
        copiedFiles.push(`${skillName}/${rel}`);
      }

      const localConfig = {
        schemaVersion: '1.0.0',
        host: normalizedHost,
        mode,
        skillName,
        installedAt,
        pluginRoot: sourceRoot,
        cliPath: sourceCliPath,
        dataDir,
        hostGlobalConfigTouched: false,
      };
      const cfgPath = resolveSafeSubpath(skillDstDir, '.local-config.json');
      writeFileAtomicNoDelete(cfgPath, `${JSON.stringify(localConfig, null, 2)}\n`);
      localConfigPaths.push(cfgPath);
    }
  }

  return {
    schemaVersion: '1.0.0',
    ok: true,
    host: normalizedHost,
    mode,
    sourceRoot,
    targetDir,
    dataDir,
    installedAt,
    copiedFileCount: copiedFiles.length,
    copiedFiles,
    skippedSymlinks,
    localConfigPaths,
    hostGlobalConfigTouched: false,
  };
}

/**
 * Pure read-only verification of an AreaChair host installation.
 * Confirms pure file copies (zero symlinks), all 6 SKILL.md files, manifest schema,
 * and valid .local-config.json -> cliPath resolution.
 */
export function verifyInstalledHost(host, opts = {}) {
  const normalizedHost = String(host || '').trim().toLowerCase();
  if (!SUPPORTED_HOSTS.includes(normalizedHost)) {
    throw makeInstallerError(
      'UNSUPPORTED_HOST',
      `Unsupported host "${host}". Expected one of: ${SUPPORTED_HOSTS.join(', ')}.`,
    );
  }

  const rawTargetDir = opts.targetDir ? opts.targetDir : getDefaultTargetDir(normalizedHost, opts);
  const targetDir = resolveJunctionSafePath(rawTargetDir);
  const mode = FULL_PLUGIN_HOSTS.has(normalizedHost) ? 'full-plugin' : 'skills-only';
  const errors = [];
  const missingFiles = [];
  const symlinkViolations = [];

  if (!fs.existsSync(targetDir) || !fs.statSync(targetDir).isDirectory()) {
    return {
      schemaVersion: '1.0.0',
      ok: false,
      host: normalizedHost,
      mode,
      targetDir,
      missingFiles: [targetDir],
      symlinkViolations: [],
      cliPath: null,
      cliExists: false,
      errors: [`Target installation directory does not exist: ${targetDir}`],
    };
  }

  const requiredRelPaths = [];
  if (mode === 'full-plugin') {
    requiredRelPaths.push(
      'package.json',
      'plugin.json',
      'llms.txt',
      'bin/areachair.mjs',
      'src/index.mjs',
      'registry/venues/01-ai-ml.yaml',
      'data/stylometry-baselines.json',
      '.local-config.json',
    );
    if (normalizedHost === 'claude-code') {
      requiredRelPaths.push(
        '.claude-plugin/plugin.json',
        '.claude-plugin/marketplace.json',
      );
    }
    for (const skillName of SKILL_NAMES) {
      requiredRelPaths.push(`skills/${skillName}/SKILL.md`);
    }
    scanForSymlinks(targetDir, symlinkViolations);
  } else {
    for (const skillName of SKILL_NAMES) {
      requiredRelPaths.push(`${skillName}/SKILL.md`);
      requiredRelPaths.push(`${skillName}/.local-config.json`);
      const skillDir = resolveSafeSubpath(targetDir, skillName);
      if (fs.existsSync(skillDir)) {
        scanForSymlinks(skillDir, symlinkViolations, '');
      }
    }
  }

  for (const rel of requiredRelPaths) {
    const abs = resolveSafeSubpath(targetDir, rel);
    if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) {
      missingFiles.push(rel);
      errors.push(`Missing required installed file: ${rel}`);
    }
  }

  if (symlinkViolations.length > 0) {
    errors.push(`Found ${symlinkViolations.length} forbidden symlink(s) inside installed target.`);
  }

  // Validate Antigravity plugin.json strict 10-key whitelist when present
  let manifestValid = true;
  if (mode === 'full-plugin') {
    const pluginJsonPath = resolveSafeSubpath(targetDir, 'plugin.json');
    const pluginJson = readJsonSafe(pluginJsonPath, null);
    if (!pluginJson || typeof pluginJson !== 'object') {
      manifestValid = false;
      errors.push('Installed plugin.json could not be parsed as JSON.');
    } else {
      const keys = Object.keys(pluginJson);
      const unknownKeys = keys.filter((k) => !ANTIGRAVITY_WHITELIST_KEYS.includes(k));
      const missingKeys = ANTIGRAVITY_WHITELIST_KEYS.filter((k) => !keys.includes(k));
      if (unknownKeys.length > 0) {
        manifestValid = false;
        errors.push(`plugin.json contains non-whitelisted keys: ${unknownKeys.join(', ')}`);
      }
      if (missingKeys.length > 0) {
        manifestValid = false;
        errors.push(`plugin.json is missing required keys: ${missingKeys.join(', ')}`);
      }
      if (!Array.isArray(pluginJson.suggestedPrompts) || pluginJson.suggestedPrompts.length > 3) {
        manifestValid = false;
        errors.push('plugin.json suggestedPrompts must be an array with at most 3 items.');
      }
    }
  }

  // Validate .local-config.json -> cliPath
  const primaryConfigPath = mode === 'full-plugin'
    ? resolveSafeSubpath(targetDir, '.local-config.json')
    : resolveSafeSubpath(targetDir, 'areachair/.local-config.json');
  const localConfig = readJsonSafe(primaryConfigPath, null);
  const cliPath = typeof localConfig?.cliPath === 'string' ? localConfig.cliPath : null;
  const cliExists = Boolean(cliPath && fs.existsSync(cliPath) && fs.statSync(cliPath).isFile());
  if (!cliPath) {
    errors.push('Installed .local-config.json is missing cliPath.');
  } else if (!cliExists) {
    errors.push(`Configured cliPath does not exist on disk: ${cliPath}`);
  }

  return {
    schemaVersion: '1.0.0',
    ok: errors.length === 0,
    host: normalizedHost,
    mode,
    targetDir,
    manifestValid,
    missingFiles,
    symlinkViolations,
    cliPath,
    cliExists,
    errors,
  };
}
