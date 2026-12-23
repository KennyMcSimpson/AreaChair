import fs from 'node:fs';
import path from 'node:path';

const WINDOWS_RESERVED_RE = /^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/i;
const INVALID_FILENAME_CHAR_RE = /[<>:"|?*]/;
const CONTROL_CHAR_RE = /[\x00-\x1f]/;
const MSIX_LOCAL_APPDATA_RE = /(?:^|[\\/])(?:AppData[\\/]Local|LocalCache[\\/]Local)(?:[\\/]|$)/i;

function makePathError(code, message) {
  const err = new Error(message);
  err.code = code;
  return err;
}

/**
 * Returns true if the given filename or path segment is a reserved Windows device name
 * (e.g. CON, PRN, AUX, NUL, COM1..COM9, LPT1..LPT9, including with extensions or trailing dots/spaces).
 */
export function isWindowsReservedName(name) {
  if (typeof name !== 'string' || name.length === 0) return false;
  const trimmed = name.replace(/[. ]+$/, '');
  if (trimmed.length === 0) return false;
  const stem = trimmed.split('.')[0];
  return WINDOWS_RESERVED_RE.test(stem);
}

/**
 * Returns true if the given path contains an NTFS Alternate Data Stream colon (':')
 * outside a valid leading Windows drive designator (e.g. "C:\..." or "C:/...").
 */
export function hasNtfsAds(filePath) {
  if (typeof filePath !== 'string' || filePath.length === 0) return false;
  const remainder = /^[A-Za-z]:/.test(filePath) ? filePath.slice(2) : filePath;
  return remainder.includes(':');
}

/**
 * Validates that a filesystem path is safe across Windows, macOS, and Linux.
 * Rejects null bytes, control chars, UNC/device prefixes, drive-relative paths,
 * NTFS ADS, traversal segments, Windows reserved device names, and trailing dots/spaces.
 */
export function assertSafePath(targetPath, opts = {}) {
  const {
    allowRelative = true,
    allowTraversal = false,
    maxLength = 4096,
  } = opts;

  if (typeof targetPath !== 'string' || targetPath.trim().length === 0) {
    throw makePathError('EMPTY_PATH', 'Path must be a non-empty string.');
  }
  if (targetPath.length > maxLength) {
    throw makePathError('PATH_TOO_LONG', `Path exceeds maximum allowed length of ${maxLength} characters.`);
  }
  if (targetPath.includes('\0')) {
    throw makePathError('NULL_BYTE_PATH', 'Path contains a null byte.');
  }
  if (CONTROL_CHAR_RE.test(targetPath)) {
    throw makePathError('CONTROL_CHAR_PATH', 'Path contains forbidden ASCII control characters.');
  }
  if (/^[\\/]{2}/.test(targetPath)) {
    throw makePathError('UNC_OR_DEVICE_PATH', `UNC and device paths are forbidden: ${targetPath}`);
  }
  if (/^[A-Za-z]:(?![\\/])/.test(targetPath)) {
    throw makePathError('DRIVE_RELATIVE_PATH', `Drive-relative paths are forbidden: ${targetPath}`);
  }
  if (hasNtfsAds(targetPath)) {
    throw makePathError('NTFS_ADS_PATH', `NTFS Alternate Data Stream syntax is forbidden: ${targetPath}`);
  }
  if (!allowRelative && !path.isAbsolute(targetPath) && !/^[A-Za-z]:[\\/]/.test(targetPath)) {
    throw makePathError('RELATIVE_PATH_FORBIDDEN', `Absolute path required: ${targetPath}`);
  }

  let body = targetPath;
  if (/^[A-Za-z]:[\\/]/.test(body)) {
    body = body.slice(3);
  } else if (body.startsWith('/') || body.startsWith('\\')) {
    body = body.slice(1);
  }

  const segments = body.split(/[\\/]+/);
  for (const seg of segments) {
    if (seg === '') continue;
    if (seg === '.') continue;
    if (seg === '..') {
      if (!allowTraversal) {
        throw makePathError('PATH_TRAVERSAL', `Parent directory traversal segment is forbidden: ${targetPath}`);
      }
      continue;
    }
    if (/[. ]$/.test(seg)) {
      throw makePathError('TRAILING_DOT_OR_SPACE', `Path segment has trailing dot or space: "${seg}"`);
    }
    if (isWindowsReservedName(seg)) {
      throw makePathError('WINDOWS_RESERVED_NAME', `Windows reserved device name is forbidden: "${seg}"`);
    }
    if (INVALID_FILENAME_CHAR_RE.test(seg)) {
      throw makePathError('INVALID_FILENAME_CHAR', `Path segment contains forbidden characters: "${seg}"`);
    }
  }

  return targetPath;
}

function isSubpathEqualOrInside(rootReal, candidateReal) {
  const normRoot = process.platform === 'win32' ? rootReal.toLowerCase() : rootReal;
  const normCand = process.platform === 'win32' ? candidateReal.toLowerCase() : candidateReal;
  if (normCand === normRoot) return true;
  const prefix = normRoot.endsWith(path.sep) ? normRoot : normRoot + path.sep;
  return normCand.startsWith(prefix);
}

function resolveDeepestExistingRealpath(absPath) {
  const missingTail = [];
  let current = absPath;

  while (true) {
    try {
      const real = fs.realpathSync.native(current);
      return missingTail.length === 0 ? real : path.join(real, ...missingTail.reverse());
    } catch (err) {
      if (err && (err.code === 'ENOENT' || err.code === 'ENOTDIR')) {
        const parent = path.dirname(current);
        if (parent === current) {
          return absPath;
        }
        missingTail.push(path.basename(current));
        current = parent;
        continue;
      }
      throw err;
    }
  }
}

/**
 * Resolves a relative subpath strictly inside rootDir.
 * Rejects absolute inputs, ".." traversal, dangling symlinks, and symlink/junction escapes
 * via segment-by-segment lstatSync and realpathSync.native checks.
 */
export function resolveSafeSubpath(rootDir, relPath) {
  assertSafePath(rootDir);
  assertSafePath(relPath);

  if (
    path.isAbsolute(relPath) ||
    relPath.startsWith('/') ||
    relPath.startsWith('\\') ||
    /^[A-Za-z]:/.test(relPath)
  ) {
    throw makePathError('ABSOLUTE_SUBPATH_FORBIDDEN', `Subpath must be relative: ${relPath}`);
  }

  const absRoot = path.resolve(rootDir);
  const rootReal = resolveDeepestExistingRealpath(absRoot);
  const candidate = path.resolve(rootReal, relPath);
  const relFromRoot = path.relative(rootReal, candidate);

  if (
    relFromRoot.startsWith('..') ||
    path.isAbsolute(relFromRoot) ||
    !isSubpathEqualOrInside(rootReal, candidate)
  ) {
    throw makePathError('PATH_TRAVERSAL', `Resolved subpath escapes root directory: ${relPath}`);
  }

  if (relFromRoot === '' || relFromRoot === '.') {
    return rootReal;
  }

  const parts = relFromRoot.split(path.sep).filter(Boolean);
  let cursor = rootReal;

  for (const part of parts) {
    cursor = path.join(cursor, part);
    let stat;
    try {
      stat = fs.lstatSync(cursor);
    } catch (err) {
      if (err && err.code === 'ENOENT') {
        break;
      }
      throw makePathError('UNSAFE_PATH_STAT', `Failed to inspect subpath segment "${part}": ${err.message}`);
    }

    if (stat.isSymbolicLink()) {
      let targetReal;
      try {
        targetReal = fs.realpathSync.native(cursor);
      } catch (err) {
        throw makePathError(
          'DANGLING_SYMLINK',
          `Dangling symlink or broken junction rejected at "${cursor}": ${err.message}`,
        );
      }
      if (!isSubpathEqualOrInside(rootReal, targetReal)) {
        throw makePathError(
          'SYMLINK_ESCAPE',
          `Symlink or junction escapes root directory: "${cursor}" -> "${targetReal}"`,
        );
      }
    }
  }

  return candidate;
}

/**
 * Rejects room paths inside Windows %LOCALAPPDATA% or MSIX LocalCache virtualization trees.
 * MSIX-packaged desktop apps redirect AppData\Local writes to isolated package containers,
 * silently breaking cross-agent roundtable synchronization.
 */
export function assertNoMsixLocalAppData(roomPath) {
  assertSafePath(roomPath);

  if (/%LOCALAPPDATA%/i.test(roomPath)) {
    throw makePathError(
      'MSIX_LOCAL_APPDATA_FORBIDDEN',
      'Room path cannot use %LOCALAPPDATA% because Windows MSIX apps virtualize AppData\\Local and break cross-agent sharing.',
    );
  }

  const normalized = roomPath.replace(/\//g, '\\');
  if (MSIX_LOCAL_APPDATA_RE.test(normalized)) {
    throw makePathError(
      'MSIX_LOCAL_APPDATA_FORBIDDEN',
      `Room path cannot reside under AppData\\Local or MSIX LocalCache (${roomPath}). Choose a non-virtualized folder instead.`,
    );
  }

  const resolved = path.resolve(roomPath);
  if (MSIX_LOCAL_APPDATA_RE.test(resolved)) {
    throw makePathError(
      'MSIX_LOCAL_APPDATA_FORBIDDEN',
      `Resolved room path resides under AppData\\Local (${resolved}), which MSIX virtualizes.`,
    );
  }

  if (process.platform === 'win32' && process.env.LOCALAPPDATA) {
    const localAppData = path.resolve(process.env.LOCALAPPDATA);
    if (isSubpathEqualOrInside(localAppData, resolved)) {
      throw makePathError(
        'MSIX_LOCAL_APPDATA_FORBIDDEN',
        `Room path (${resolved}) falls inside LOCALAPPDATA (${localAppData}), which Windows MSIX apps virtualize.`,
      );
    }
    try {
      const realRoom = resolveDeepestExistingRealpath(resolved);
      const realLocal = resolveDeepestExistingRealpath(localAppData);
      if (isSubpathEqualOrInside(realLocal, realRoom) || MSIX_LOCAL_APPDATA_RE.test(realRoom)) {
        throw makePathError(
          'MSIX_LOCAL_APPDATA_FORBIDDEN',
          `Real room path (${realRoom}) resolves inside LOCALAPPDATA (${realLocal}), which Windows MSIX apps virtualize.`,
        );
      }
    } catch (err) {
      if (err && err.code === 'MSIX_LOCAL_APPDATA_FORBIDDEN') throw err;
    }
  }

  return roomPath;
}
