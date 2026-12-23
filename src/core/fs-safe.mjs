import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { assertSafePath } from './path-safety.mjs';

const SLEEP_ARRAY = new Int32Array(new SharedArrayBuffer(4));
const RETRYABLE_WIN_CODES = new Set(['EPERM', 'EBUSY', 'EACCES']);

function sleepSync(ms) {
  if (ms <= 0) return;
  Atomics.wait(SLEEP_ARRAY, 0, 0, Math.floor(ms));
}

function renameWithRetry(src, dest, maxAttempts = 6) {
  let delay = 10;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      fs.renameSync(src, dest);
      return;
    } catch (err) {
      if (attempt < maxAttempts && err && RETRYABLE_WIN_CODES.has(err.code)) {
        sleepSync(delay);
        delay = Math.min(delay * 2, 120);
        continue;
      }
      throw err;
    }
  }
}

function prototypeSafeReviver(key, value) {
  if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
    return undefined;
  }
  return value;
}

/**
 * Validates dirPath and creates it recursively if needed.
 */
export function ensureDirSafe(dirPath) {
  assertSafePath(dirPath);
  const resolved = path.resolve(dirPath);
  fs.mkdirSync(resolved, { recursive: true });
  return resolved;
}

/**
 * Atomically writes content to filePath using a sibling temporary file and renameSync.
 * Uses zero filesystem delete APIs.
 */
export function writeFileAtomicNoDelete(filePath, content) {
  assertSafePath(filePath);
  const resolved = path.resolve(filePath);
  const parentDir = path.dirname(resolved);
  fs.mkdirSync(parentDir, { recursive: true });

  const suffix = crypto.randomBytes(4).toString('hex');
  const tmpPath = `${resolved}.tmp.${process.pid}.${suffix}`;
  const data = Buffer.isBuffer(content) || content instanceof Uint8Array
    ? content
    : Buffer.from(String(content), 'utf8');

  const fd = fs.openSync(tmpPath, 'wx', 0o600);
  try {
    fs.writeFileSync(fd, data);
    try {
      fs.fsyncSync(fd);
    } catch {
      // Best effort: some virtual filesystems do not support fsync.
    }
  } finally {
    fs.closeSync(fd);
  }

  renameWithRetry(tmpPath, resolved);
  return resolved;
}

/**
 * Reads and parses a JSON file safely, returning fallback on missing file or invalid JSON.
 */
export function readJsonSafe(filePath, fallback = null) {
  assertSafePath(filePath);
  try {
    let raw = fs.readFileSync(path.resolve(filePath), 'utf8');
    if (raw.charCodeAt(0) === 0xfeff) {
      raw = raw.slice(1);
    }
    return JSON.parse(raw, prototypeSafeReviver);
  } catch {
    return fallback;
  }
}

/**
 * Appends a single JSON object as one LF-terminated line to a JSONL file.
 */
export function appendJsonlSafe(filePath, obj) {
  assertSafePath(filePath);
  const resolved = path.resolve(filePath);
  fs.mkdirSync(path.dirname(resolved), { recursive: true });
  const line = `${JSON.stringify(obj)}\n`;
  fs.appendFileSync(resolved, line, { encoding: 'utf8', flag: 'a' });
  return resolved;
}

/**
 * Reads all valid JSON objects from a JSONL file.
 * Returns an empty array if the file does not exist; ignores blank or truncated lines.
 */
export function readJsonlSafe(filePath) {
  assertSafePath(filePath);
  let raw;
  try {
    raw = fs.readFileSync(path.resolve(filePath), 'utf8');
  } catch (err) {
    if (err && err.code === 'ENOENT') {
      return [];
    }
    throw err;
  }
  if (raw.charCodeAt(0) === 0xfeff) {
    raw = raw.slice(1);
  }
  const records = [];
  const lines = raw.split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.length === 0) continue;
    try {
      records.push(JSON.parse(trimmed, prototypeSafeReviver));
    } catch {
      // Ignore incomplete trailing line written during an abrupt crash.
    }
  }
  return records;
}

/**
 * Executes fn while holding a cross-process exclusive file lock.
 * Acquires via kernel openSync(lockPath, 'wx') and releases via renameSync to a bounded
 * ".last" slot (and stale lock takeover via ".stale" slot) with zero delete APIs.
 * Supports both synchronous and async callbacks.
 */
export function withFileLock(lockPath, fn, opts = {}) {
  assertSafePath(lockPath);
  if (typeof fn !== 'function') {
    throw new TypeError('withFileLock requires a callback function.');
  }

  const timeoutMs = Number.isFinite(opts.timeoutMs) ? opts.timeoutMs : 5000;
  const staleMs = Number.isFinite(opts.staleMs) ? opts.staleMs : 30000;
  const retryMs = Number.isFinite(opts.retryMs) ? Math.max(5, opts.retryMs) : 25;

  const resolvedLock = path.resolve(lockPath);
  fs.mkdirSync(path.dirname(resolvedLock), { recursive: true });

  const releaseSlot = `${resolvedLock}.last`;
  const staleSlot = `${resolvedLock}.stale`;
  const myNonce = crypto.randomBytes(6).toString('hex');
  const deadline = Date.now() + Math.max(0, timeoutMs);
  let acquired = false;

  while (true) {
    try {
      const fd = fs.openSync(resolvedLock, 'wx', 0o600);
      try {
        const meta = JSON.stringify({
          pid: process.pid,
          acquiredAt: new Date().toISOString(),
          nonce: myNonce,
        });
        fs.writeFileSync(fd, `${meta}\n`, 'utf8');
      } finally {
        fs.closeSync(fd);
      }
      acquired = true;
      break;
    } catch (err) {
      if (err && err.code === 'EEXIST') {
        try {
          const stat = fs.statSync(resolvedLock);
          if (Date.now() - stat.mtimeMs > staleMs) {
            try {
              fs.renameSync(resolvedLock, staleSlot);
              continue;
            } catch {
              // Another contender moved or released the stale lock first.
            }
          }
        } catch {
          // Lock vanished between openSync and statSync; retry immediately.
          continue;
        }
      } else if (!err || !RETRYABLE_WIN_CODES.has(err.code)) {
        throw err;
      }

      const remaining = deadline - Date.now();
      if (remaining <= 0) {
        break;
      }
      sleepSync(Math.min(retryMs, remaining));
    }
  }

  if (!acquired) {
    const timeoutErr = new Error(`Timed out after ${timeoutMs}ms waiting for file lock: ${resolvedLock}`);
    timeoutErr.code = 'ELOCKTIMEOUT';
    throw timeoutErr;
  }

  let released = false;
  const release = () => {
    if (released) return;
    released = true;
    try {
      const current = readJsonSafe(resolvedLock, null);
      if (!current || current.nonce !== myNonce) {
        return;
      }
      renameWithRetry(resolvedLock, releaseSlot);
    } catch {
      // Lock file may already have been superseded after extreme pause.
    }
  };

  try {
    const result = fn();
    if (result && typeof result.then === 'function') {
      return result.finally(release);
    }
    release();
    return result;
  } catch (err) {
    release();
    throw err;
  }
}
