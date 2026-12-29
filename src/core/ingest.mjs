import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { assertSafePath, resolveSafeSubpath } from './path-safety.mjs';
import { flattenLatexFiles, parseLatexStructure } from '../tier0/latex-parser.mjs';

const DEFAULT_MAX_ENTRY_BYTES = 4 * 1024 * 1024; // 4 MiB
const DEFAULT_MAX_TOTAL_BYTES = 20 * 1024 * 1024; // 20 MiB
const DEFAULT_MAX_ENTRIES = 2000;

const SKIP_BINARY_EXTS = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp', '.ico', '.tif', '.tiff',
  '.eps', '.ps', '.ttf', '.otf', '.woff', '.woff2', '.mp4', '.mov', '.avi',
  '.wav', '.mp3', '.pyc', '.o', '.so', '.dll', '.dylib', '.exe',
]);

const TEXT_LIKE_EXTS = new Set([
  '.tex', '.ltx', '.sty', '.cls', '.bib', '.bbl', '.log', '.md', '.markdown',
  '.txt', '.rst', '.html', '.htm', '.rtf', '.py', '.r', '.ipynb', '.xml', '.json',
]);

function makeIngestError(code, message) {
  const err = new Error(message);
  err.code = code;
  return err;
}

function validateArchiveEntryPath(rawName, slipCode) {
  if (typeof rawName !== 'string' || rawName.length === 0) {
    throw makeIngestError(slipCode, 'Archive contains an entry with an empty filename.');
  }
  if (rawName.includes('\0')) {
    throw makeIngestError(slipCode, `Archive entry contains a null byte: ${rawName}`);
  }
  if (rawName.startsWith('/') || rawName.startsWith('\\') || /^[A-Za-z]:/.test(rawName)) {
    throw makeIngestError(slipCode, `Absolute path inside archive rejected: ${rawName}`);
  }
  const normalized = rawName.replace(/\\/g, '/').replace(/^\.\//, '');
  const parts = normalized.split('/');
  for (const part of parts) {
    if (part === '..') {
      throw makeIngestError(slipCode, `Directory traversal path inside archive rejected: ${rawName}`);
    }
  }
  // Allow trailing slash for directory entries, validate the non-empty path body
  const cleanForCheck = normalized.replace(/\/+$/, '');
  if (cleanForCheck.length > 0) {
    try {
      assertSafePath(cleanForCheck);
    } catch (err) {
      throw makeIngestError(slipCode, `Unsafe archive entry path "${rawName}": ${err.message}`);
    }
  }
  return cleanForCheck;
}

function getExtLower(filename) {
  const lower = String(filename || '').toLowerCase();
  if (lower.endsWith('.tar.gz')) return '.tar.gz';
  return path.posix.extname(lower.replace(/\\/g, '/'));
}

/**
 * Pure-JS in-memory ZIP parser with Zip-Slip protection, overlapping localHeaderOffset bomb
 * detection, symlink rejection, and strict node:zlib maxOutputLength bounds.
 */
export function extractZipBuffer(buf, opts = {}) {
  const maxEntryBytes = opts.maxEntryBytes ?? DEFAULT_MAX_ENTRY_BYTES;
  const maxTotalBytes = opts.maxTotalBytes ?? DEFAULT_MAX_TOTAL_BYTES;
  const maxEntries = opts.maxEntries ?? DEFAULT_MAX_ENTRIES;
  const filterNames = opts.onlyNames ? new Set(opts.onlyNames) : null;

  if (!Buffer.isBuffer(buf) || buf.length < 22) {
    throw makeIngestError('INVALID_ZIP', 'Buffer is too small to be a valid ZIP archive.');
  }

  // Locate End of Central Directory (0x06054b50)
  const minEocd = Math.max(0, buf.length - 65557);
  let eocdOffset = -1;
  for (let i = buf.length - 22; i >= minEocd; i -= 1) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw makeIngestError('INVALID_ZIP', 'Could not find ZIP End of Central Directory record.');
  }

  const totalEntries = buf.readUInt16LE(eocdOffset + 10);
  const cdSize = buf.readUInt32LE(eocdOffset + 12);
  const cdOffset = buf.readUInt32LE(eocdOffset + 16);

  if (totalEntries > maxEntries) {
    throw makeIngestError('ARCHIVE_TOO_MANY_ENTRIES', `ZIP archive contains ${totalEntries} entries (max ${maxEntries}).`);
  }
  if (cdOffset + cdSize > buf.length || cdOffset > eocdOffset) {
    throw makeIngestError('INVALID_ZIP', 'ZIP Central Directory bounds exceed archive buffer.');
  }

  const metaEntries = [];
  const spans = [];
  let cursor = cdOffset;
  let declaredTotal = 0;

  for (let idx = 0; idx < totalEntries; idx += 1) {
    if (cursor + 46 > cdOffset + cdSize || buf.readUInt32LE(cursor) !== 0x02014b50) {
      throw makeIngestError('INVALID_ZIP', `Corrupt ZIP Central Directory header at index ${idx}.`);
    }

    const method = buf.readUInt16LE(cursor + 10);
    const compressedSize = buf.readUInt32LE(cursor + 20);
    const uncompressedSize = buf.readUInt32LE(cursor + 24);
    const nameLen = buf.readUInt16LE(cursor + 28);
    const extraLen = buf.readUInt16LE(cursor + 30);
    const commentLen = buf.readUInt16LE(cursor + 32);
    const extAttr = buf.readUInt32LE(cursor + 38);
    const localHeaderOffset = buf.readUInt32LE(cursor + 42);

    const nameEnd = cursor + 46 + nameLen;
    if (nameEnd + extraLen + commentLen > buf.length) {
      throw makeIngestError('INVALID_ZIP', 'ZIP entry metadata exceeds buffer bounds.');
    }

    const rawName = buf.toString('utf8', cursor + 46, nameEnd);
    cursor = nameEnd + extraLen + commentLen;

    const unixMode = (extAttr >>> 16) & 0o170000;
    if (unixMode === 0o120000) {
      throw makeIngestError('ZIP_SLIP_DETECTED', `Symlink entry inside ZIP archive rejected: ${rawName}`);
    }

    const isDir = rawName.endsWith('/') || rawName.endsWith('\\');
    const cleanName = validateArchiveEntryPath(rawName, 'ZIP_SLIP_DETECTED');

    // Validate local file header and track byte span for overlap bomb detection
    if (localHeaderOffset + 30 > buf.length || buf.readUInt32LE(localHeaderOffset) !== 0x04034b50) {
      throw makeIngestError('INVALID_ZIP', `Invalid ZIP local file header for "${rawName}".`);
    }
    const lfhNameLen = buf.readUInt16LE(localHeaderOffset + 26);
    const lfhExtraLen = buf.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + lfhNameLen + lfhExtraLen;
    const dataEnd = dataStart + compressedSize;

    if (dataEnd > buf.length || dataEnd > cdOffset || dataStart > dataEnd) {
      throw makeIngestError('INVALID_ZIP', `ZIP entry data bounds exceed archive for "${rawName}".`);
    }

    spans.push({ start: localHeaderOffset, end: dataEnd, name: rawName });

    if (isDir || cleanName === '') continue;

    // Bomb pre-checks on declared sizes
    if (uncompressedSize > maxTotalBytes) {
      throw makeIngestError(
        'ARCHIVE_SIZE_CAP_EXCEEDED',
        `ZIP entry "${cleanName}" declares ${uncompressedSize} bytes, exceeding ${maxTotalBytes} byte cap.`,
      );
    }
    declaredTotal += uncompressedSize;
    if (declaredTotal > maxTotalBytes * 4) {
      throw makeIngestError(
        'ARCHIVE_SIZE_CAP_EXCEEDED',
        `ZIP cumulative declared size (${declaredTotal} bytes) exceeds safety limit.`,
      );
    }

    metaEntries.push({
      name: cleanName,
      method,
      compressedSize,
      uncompressedSize,
      dataStart,
      dataEnd,
    });
  }

  // Overlapping localHeaderOffset ZIP bomb detection (O(n log n))
  spans.sort((a, b) => a.start - b.start || a.end - b.end);
  for (let i = 1; i < spans.length; i += 1) {
    if (spans[i].start < spans[i - 1].end) {
      throw makeIngestError(
        'ZIP_OVERLAP_BOMB',
        `Overlapping ZIP local file headers detected between "${spans[i - 1].name}" and "${spans[i].name}".`,
      );
    }
  }

  const files = new Map();
  let totalInflated = 0;

  for (const entry of metaEntries) {
    if (filterNames && !filterNames.has(entry.name)) {
      continue;
    }

    const ext = getExtLower(entry.name);
    if (!filterNames && SKIP_BINARY_EXTS.has(ext)) {
      continue;
    }

    if (entry.uncompressedSize > maxEntryBytes) {
      throw makeIngestError(
        'ARCHIVE_SIZE_CAP_EXCEEDED',
        `ZIP entry "${entry.name}" exceeds per-entry ${maxEntryBytes} byte limit.`,
      );
    }

    const remainingTotal = maxTotalBytes - totalInflated;
    if (remainingTotal <= 0) {
      throw makeIngestError('ARCHIVE_SIZE_CAP_EXCEEDED', `ZIP cumulative inflated size exceeded ${maxTotalBytes} bytes.`);
    }

    const cap = Math.min(maxEntryBytes, remainingTotal);
    const slice = buf.subarray(entry.dataStart, entry.dataEnd);
    let data;

    if (entry.method === 0) {
      if (slice.length > cap) {
        throw makeIngestError('ARCHIVE_SIZE_CAP_EXCEEDED', `Stored ZIP entry "${entry.name}" exceeds size limit.`);
      }
      data = Buffer.from(slice);
    } else if (entry.method === 8) {
      try {
        data = zlib.inflateRawSync(slice, { maxOutputLength: cap });
      } catch (err) {
        if (
          err &&
          (
            err.code === 'ERR_BUFFER_OUT_OF_BOUNDS' ||
            err.code === 'ERR_BUFFER_TOO_LARGE' ||
            err instanceof RangeError ||
            /maxOutputLength|Cannot create a Buffer larger than/i.test(err.message)
          )
        ) {
          throw makeIngestError(
            'ARCHIVE_SIZE_CAP_EXCEEDED',
            `ZIP entry "${entry.name}" exceeded safe decompression cap (${cap} bytes).`,
          );
        }
        throw makeIngestError('INVALID_ZIP', `Failed to inflate ZIP entry "${entry.name}": ${err.message}`);
      }
    } else {
      continue;
    }

    totalInflated += data.length;
    if (totalInflated > maxTotalBytes) {
      throw makeIngestError('ARCHIVE_SIZE_CAP_EXCEEDED', `ZIP cumulative inflated size exceeded ${maxTotalBytes} bytes.`);
    }

    files.set(entry.name, data);
  }

  return files;
}

/**
 * Pure-JS in-memory TAR / TAR.GZ parser with Tar-Slip, symlink rejection,
 * and gzip/cumulative size caps.
 */
export function extractTarBuffer(buf, isGzip, opts = {}) {
  const maxEntryBytes = opts.maxEntryBytes ?? DEFAULT_MAX_ENTRY_BYTES;
  const maxTotalBytes = opts.maxTotalBytes ?? DEFAULT_MAX_TOTAL_BYTES;
  const maxEntries = opts.maxEntries ?? DEFAULT_MAX_ENTRIES;

  let tarBuf = buf;
  const looksGzip = isGzip || (buf.length >= 2 && buf[0] === 0x1f && buf[1] === 0x8b);
  if (looksGzip) {
    try {
      tarBuf = zlib.gunzipSync(buf, { maxOutputLength: maxTotalBytes });
    } catch (err) {
      if (
        err &&
        (
          err.code === 'ERR_BUFFER_OUT_OF_BOUNDS' ||
          err.code === 'ERR_BUFFER_TOO_LARGE' ||
          err instanceof RangeError ||
          /maxOutputLength|Cannot create a Buffer larger than/i.test(err.message)
        )
      ) {
        throw makeIngestError('ARCHIVE_SIZE_CAP_EXCEEDED', `Gzip stream exceeded ${maxTotalBytes} byte decompression limit.`);
      }
      throw makeIngestError('INVALID_TAR', `Failed to gunzip archive: ${err.message}`);
    }
  }

  const files = new Map();
  let offset = 0;
  let entryCount = 0;
  let totalExtracted = 0;
  let pendingLongName = null;
  let pendingPaxPath = null;

  while (offset + 512 <= tarBuf.length) {
    const header = tarBuf.subarray(offset, offset + 512);
    // Check for zero block
    let allZero = true;
    for (let i = 0; i < 512; i += 1) {
      if (header[i] !== 0) {
        allZero = false;
        break;
      }
    }
    if (allZero) break;

    entryCount += 1;
    if (entryCount > maxEntries) {
      throw makeIngestError('ARCHIVE_TOO_MANY_ENTRIES', `TAR archive exceeded ${maxEntries} entries.`);
    }

    const nameRaw = header.toString('utf8', 0, 100).replace(/\0.*$/, '');
    const sizeOctal = header.toString('ascii', 124, 136).replace(/\0.*$/, '').trim();
    const size = sizeOctal ? parseInt(sizeOctal, 8) : 0;
    const typeflag = String.fromCharCode(header[156]);
    const prefixRaw = header.toString('utf8', 345, 500).replace(/\0.*$/, '');

    if (!Number.isFinite(size) || size < 0) {
      throw makeIngestError('INVALID_TAR', `Invalid TAR entry size for "${nameRaw}".`);
    }

    const dataStart = offset + 512;
    const dataEnd = dataStart + size;
    const paddedSize = Math.ceil(size / 512) * 512;
    offset = dataStart + paddedSize;

    if (dataEnd > tarBuf.length) {
      throw makeIngestError('INVALID_TAR', `TAR entry "${nameRaw}" exceeds archive bounds.`);
    }

    if (typeflag === 'L') {
      pendingLongName = tarBuf.toString('utf8', dataStart, dataEnd).replace(/\0+$/, '');
      continue;
    }
    if (typeflag === 'x' || typeflag === 'g') {
      const paxText = tarBuf.toString('utf8', dataStart, dataEnd);
      const pathMatch = /\bpath=([^\n]+)/.exec(paxText);
      if (pathMatch) pendingPaxPath = pathMatch[1].trim();
      continue;
    }

    let fullName = pendingPaxPath || pendingLongName || (prefixRaw ? `${prefixRaw}/${nameRaw}` : nameRaw);
    pendingLongName = null;
    pendingPaxPath = null;

    if (typeflag === '1' || typeflag === '2') {
      throw makeIngestError('TAR_SLIP_DETECTED', `Symlink/hardlink entry inside TAR archive rejected: ${fullName}`);
    }
    if (typeflag === '5' || fullName.endsWith('/')) {
      validateArchiveEntryPath(fullName, 'TAR_SLIP_DETECTED');
      continue;
    }
    if (typeflag !== '0' && typeflag !== '\0') {
      continue;
    }

    const cleanName = validateArchiveEntryPath(fullName, 'TAR_SLIP_DETECTED');
    if (!cleanName) continue;

    const ext = getExtLower(cleanName);
    if (SKIP_BINARY_EXTS.has(ext)) continue;

    if (size > maxEntryBytes) {
      throw makeIngestError('ARCHIVE_SIZE_CAP_EXCEEDED', `TAR entry "${cleanName}" exceeds ${maxEntryBytes} byte limit.`);
    }
    totalExtracted += size;
    if (totalExtracted > maxTotalBytes) {
      throw makeIngestError('ARCHIVE_SIZE_CAP_EXCEEDED', `TAR cumulative size exceeded ${maxTotalBytes} bytes.`);
    }

    files.set(cleanName, Buffer.from(tarBuf.subarray(dataStart, dataEnd)));
  }

  return files;
}

function decodeXmlEntities(str) {
  return str.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos|nbsp);/g, (full, ent) => {
    switch (ent) {
      case 'amp': return '&';
      case 'lt': return '<';
      case 'gt': return '>';
      case 'quot': return '"';
      case 'apos': return "'";
      case 'nbsp': return ' ';
      default:
        if (ent.startsWith('#x') || ent.startsWith('#X')) {
          const cp = parseInt(ent.slice(2), 16);
          return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : full;
        }
        if (ent.startsWith('#')) {
          const cp = parseInt(ent.slice(1), 10);
          return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : full;
        }
        return full;
    }
  });
}

/**
 * Linear O(n) DOCX word/document.xml text and heading extractor.
 */
function extractDocxXmlText(xmlStr) {
  const out = [];
  let inText = false;
  let paraHeadingLevel = 0;
  let paraBuffer = [];
  const len = xmlStr.length;
  let i = 0;

  while (i < len) {
    if (xmlStr[i] === '<') {
      const close = xmlStr.indexOf('>', i + 1);
      if (close === -1) break;
      const tagRaw = xmlStr.slice(i + 1, close).trim();
      i = close + 1;

      if (tagRaw.startsWith('?') || tagRaw.startsWith('!')) continue;
      const isClosing = tagRaw.startsWith('/');
      const selfClosing = tagRaw.endsWith('/');
      const tagName = tagRaw.replace(/^\//, '').split(/[\s/]/)[0];

      if (!isClosing && (tagName === 'w:t' || tagName === 't')) {
        inText = !selfClosing;
      } else if (isClosing && (tagName === 'w:t' || tagName === 't')) {
        inText = false;
      } else if (!isClosing && tagName === 'w:pStyle') {
        const m = /w:val\s*=\s*["']([^"']+)["']/i.exec(tagRaw);
        if (m) {
          const val = m[1];
          if (/^Title$/i.test(val)) paraHeadingLevel = 1;
          else if (/^Heading1$/i.test(val)) paraHeadingLevel = 1;
          else if (/^Heading2$/i.test(val)) paraHeadingLevel = 2;
          else if (/^Heading3$/i.test(val)) paraHeadingLevel = 3;
        }
      } else if (!isClosing && (tagName === 'w:tab' || tagName === 'tab')) {
        paraBuffer.push('\t');
      } else if (!isClosing && (tagName === 'w:br' || tagName === 'w:cr')) {
        paraBuffer.push('\n');
      } else if (isClosing && (tagName === 'w:p' || tagName === 'p')) {
        const line = decodeXmlEntities(paraBuffer.join('')).trim();
        if (line.length > 0) {
          if (paraHeadingLevel > 0) {
            out.push(`${'#'.repeat(paraHeadingLevel)} ${line}`);
          } else {
            out.push(line);
          }
        }
        paraBuffer = [];
        paraHeadingLevel = 0;
      }
      continue;
    }

    const nextLt = xmlStr.indexOf('<', i);
    const end = nextLt === -1 ? len : nextLt;
    if (inText) {
      paraBuffer.push(xmlStr.slice(i, end));
    }
    i = end;
  }

  if (paraBuffer.length > 0) {
    const tail = decodeXmlEntities(paraBuffer.join('')).trim();
    if (tail) out.push(tail);
  }

  return out.join('\n\n');
}

/**
 * Linear O(n) HTML to structured plain/Markdown text converter.
 */
function stripHtmlLinear(html) {
  const out = [];
  const len = html.length;
  let i = 0;
  let skipUntilTag = null;

  while (i < len) {
    if (skipUntilTag) {
      const lower = html.slice(i).toLowerCase();
      const closeMarker = `</${skipUntilTag}`;
      const pos = lower.indexOf(closeMarker);
      if (pos === -1) break;
      const gt = html.indexOf('>', i + pos + closeMarker.length);
      i = gt === -1 ? len : gt + 1;
      skipUntilTag = null;
      continue;
    }

    if (html[i] === '<') {
      const close = html.indexOf('>', i + 1);
      if (close === -1) break;
      const tagRaw = html.slice(i + 1, close).trim();
      i = close + 1;

      if (tagRaw.startsWith('!--')) continue;
      const isClosing = tagRaw.startsWith('/');
      const tagName = tagRaw.replace(/^\//, '').split(/[\s/]/)[0].toLowerCase();

      if (!isClosing && (tagName === 'script' || tagName === 'style' || tagName === 'noscript')) {
        skipUntilTag = tagName;
      } else if (!isClosing && /^h[1-6]$/.test(tagName)) {
        const lvl = Math.min(4, parseInt(tagName[1], 10));
        out.push(`\n\n${'#'.repeat(lvl)} `);
      } else if (isClosing && (/^h[1-6]$/.test(tagName) || tagName === 'p' || tagName === 'div' || tagName === 'li' || tagName === 'tr' || tagName === 'section')) {
        out.push('\n');
      } else if (!isClosing && tagName === 'br') {
        out.push('\n');
      } else if (!isClosing && (tagName === 'td' || tagName === 'th')) {
        out.push(' ');
      }
      continue;
    }

    const nextLt = html.indexOf('<', i);
    const end = nextLt === -1 ? len : nextLt;
    out.push(decodeXmlEntities(html.slice(i, end)));
    i = end;
  }

  return out.join('').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

/**
 * Linear O(n) RTF state-machine text extractor.
 */
function stripRtfLinear(rtf) {
  const SKIP_DESTS = new Set([
    'fonttbl', 'colortbl', 'stylesheet', 'info', 'pict', 'object',
    'header', 'footer', 'headerl', 'headerr', 'footerl', 'footerr',
    'listtable', 'listoverridetable', 'revtbl', 'rsidtbl', 'themedata',
  ]);

  const out = [];
  const skipStack = [false];
  const len = rtf.length;
  let i = 0;

  while (i < len) {
    const ch = rtf[i];
    if (ch === '{') {
      skipStack.push(skipStack[skipStack.length - 1]);
      i += 1;
      continue;
    }
    if (ch === '}') {
      if (skipStack.length > 1) skipStack.pop();
      i += 1;
      continue;
    }
    if (ch === '\\') {
      i += 1;
      if (i >= len) break;
      const next = rtf[i];
      if (next === '*') {
        skipStack[skipStack.length - 1] = true;
        i += 1;
        continue;
      }
      if (next === '\\' || next === '{' || next === '}') {
        if (!skipStack[skipStack.length - 1]) out.push(next);
        i += 1;
        continue;
      }
      if (next === "'") {
        const hex = rtf.slice(i + 1, i + 3);
        if (/^[0-9a-fA-F]{2}$/.test(hex)) {
          if (!skipStack[skipStack.length - 1]) {
            out.push(String.fromCharCode(parseInt(hex, 16)));
          }
          i += 3;
        } else {
          i += 1;
        }
        continue;
      }
      if (next === '~') {
        if (!skipStack[skipStack.length - 1]) out.push(' ');
        i += 1;
        continue;
      }
      if (next === '\n' || next === '\r') {
        if (!skipStack[skipStack.length - 1]) out.push('\n');
        i += 1;
        continue;
      }
      // Read control word
      const wordStart = i;
      while (i < len && /[A-Za-z]/.test(rtf[i])) i += 1;
      const word = rtf.slice(wordStart, i);
      const paramStart = i;
      if (i < len && (rtf[i] === '-' || /[0-9]/.test(rtf[i]))) {
        i += 1;
        while (i < len && /[0-9]/.test(rtf[i])) i += 1;
      }
      const param = rtf.slice(paramStart, i);
      if (i < len && rtf[i] === ' ') i += 1;

      if (SKIP_DESTS.has(word)) {
        skipStack[skipStack.length - 1] = true;
      } else if (!skipStack[skipStack.length - 1]) {
        if (word === 'par' || word === 'line') out.push('\n');
        else if (word === 'tab') out.push('\t');
        else if (word === 'u' && param) {
          let code = parseInt(param, 10);
          if (code < 0) code += 65536;
          if (code > 0 && code <= 0xffff) out.push(String.fromCharCode(code));
          if (i < len && rtf[i] === '?') i += 1;
        }
      }
      continue;
    }

    if (ch !== '\r' && ch !== '\n' && !skipStack[skipStack.length - 1]) {
      out.push(ch);
    }
    i += 1;
  }

  return out.join('').replace(/\n{3,}/g, '\n\n').trim();
}

function parseToUnicodeCMap(cmapText, cmap) {
  // Parse beginbfchar ... endbfchar linearly
  let pos = 0;
  while (true) {
    const start = cmapText.indexOf('beginbfchar', pos);
    if (start === -1) break;
    const end = cmapText.indexOf('endbfchar', start);
    if (end === -1) break;
    const block = cmapText.slice(start + 11, end);
    const re = /<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g;
    let m;
    while ((m = re.exec(block)) !== null) {
      const src = m[1].toUpperCase();
      const dstHex = m[2];
      let decoded = '';
      for (let j = 0; j + 3 < dstHex.length; j += 4) {
        decoded += String.fromCharCode(parseInt(dstHex.slice(j, j + 4), 16));
      }
      if (!decoded && dstHex.length === 2) {
        decoded = String.fromCharCode(parseInt(dstHex, 16));
      }
      if (decoded) cmap.set(src, decoded);
    }
    pos = end + 9;
  }

  // Parse beginbfrange ... endbfrange linearly
  pos = 0;
  while (true) {
    const start = cmapText.indexOf('beginbfrange', pos);
    if (start === -1) break;
    const end = cmapText.indexOf('endbfrange', start);
    if (end === -1) break;
    const block = cmapText.slice(start + 12, end);
    const re = /<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g;
    let m;
    while ((m = re.exec(block)) !== null) {
      const lo = parseInt(m[1], 16);
      const hi = parseInt(m[2], 16);
      const dstHex = m[3];
      if (!Number.isFinite(lo) || !Number.isFinite(hi) || hi < lo) continue;
      const hexWidth = m[1].length;
      const span = Math.min(hi - lo, 256);
      if (dstHex.length > 4 && dstHex.length % 4 === 0) {
        // Multi-code-unit UTF-16BE sequence (e.g. ligature <00660069> -> "fi"):
        // increment only the trailing 16-bit code unit per PDF ISO 32000-1 §9.10.3.
        let prefixStr = '';
        for (let j = 0; j + 3 < dstHex.length - 4; j += 4) {
          prefixStr += String.fromCharCode(parseInt(dstHex.slice(j, j + 4), 16));
        }
        const lastUnit = parseInt(dstHex.slice(dstHex.length - 4), 16);
        if (!Number.isFinite(lastUnit)) continue;
        for (let step = 0; step <= span; step += 1) {
          const unit = lastUnit + step;
          if (unit < 0 || unit > 0xffff) break;
          const key = (lo + step).toString(16).toUpperCase().padStart(hexWidth, '0');
          cmap.set(key, prefixStr + String.fromCharCode(unit));
        }
      } else {
        const baseDst = parseInt(dstHex, 16);
        if (!Number.isFinite(baseDst) || baseDst < 0 || baseDst > 0x10ffff) continue;
        for (let step = 0; step <= span; step += 1) {
          const cp = baseDst + step;
          if (cp > 0x10ffff) break;
          const key = (lo + step).toString(16).toUpperCase().padStart(hexWidth, '0');
          cmap.set(key, String.fromCodePoint(cp));
        }
      }
    }
    pos = end + 10;
  }
}

function decodePdfLiteralString(raw) {
  let out = '';
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    if (ch !== '\\') {
      out += ch;
      continue;
    }
    i += 1;
    if (i >= raw.length) break;
    const esc = raw[i];
    switch (esc) {
      case 'n': out += '\n'; break;
      case 'r': out += '\r'; break;
      case 't': out += '\t'; break;
      case 'b': out += '\b'; break;
      case 'f': out += '\f'; break;
      case '(': out += '('; break;
      case ')': out += ')'; break;
      case '\\': out += '\\'; break;
      case '\r': if (raw[i + 1] === '\n') i += 1; break;
      case '\n': break;
      default:
        if (esc >= '0' && esc <= '7') {
          let oct = esc;
          if (raw[i + 1] >= '0' && raw[i + 1] <= '7') { oct += raw[i + 1]; i += 1; }
          if (raw[i + 1] >= '0' && raw[i + 1] <= '7') { oct += raw[i + 1]; i += 1; }
          out += String.fromCharCode(parseInt(oct, 8));
        } else {
          out += esc;
        }
        break;
    }
  }
  return out;
}

function decodePdfHexString(hexRaw, cmap) {
  const clean = hexRaw.replace(/\s+/g, '').toUpperCase();
  if (clean.length === 0) return '';
  if (cmap.size > 0) {
    // Try 4-hex (2-byte CID) then 2-hex (1-byte)
    let out = '';
    let matchedAny = false;
    if (clean.length % 4 === 0) {
      for (let i = 0; i < clean.length; i += 4) {
        const k = clean.slice(i, i + 4);
        if (cmap.has(k)) {
          out += cmap.get(k);
          matchedAny = true;
        } else {
          const cp = parseInt(k, 16);
          if (cp >= 32 && cp < 0xd800) out += String.fromCharCode(cp);
        }
      }
      if (matchedAny) return out;
    }
    out = '';
    for (let i = 0; i + 1 < clean.length; i += 2) {
      const k = clean.slice(i, i + 2);
      if (cmap.has(k)) {
        out += cmap.get(k);
        matchedAny = true;
      } else {
        const cp = parseInt(k, 16);
        if (cp >= 32 && cp <= 126) out += String.fromCharCode(cp);
      }
    }
    if (matchedAny) return out;
  }

  // UTF-16BE BOM check
  if (clean.startsWith('FEFF') && clean.length >= 8) {
    let out = '';
    for (let i = 4; i + 3 < clean.length; i += 4) {
      out += String.fromCharCode(parseInt(clean.slice(i, i + 4), 16));
    }
    return out;
  }

  let out = '';
  for (let i = 0; i + 1 < clean.length; i += 2) {
    const byte = parseInt(clean.slice(i, i + 2), 16);
    if (byte >= 32 && byte <= 126) out += String.fromCharCode(byte);
    else if (byte === 10 || byte === 13) out += '\n';
  }
  return out;
}

function extractTextFromPdfContentStream(content, cmap) {
  const chunks = [];
  const len = content.length;
  let i = 0;
  let inTextObj = false;

  while (i < len) {
    if (!inTextObj) {
      const bt = content.indexOf('BT', i);
      if (bt === -1) break;
      const beforeOk = bt === 0 || /[\s\r\n\]]/.test(content[bt - 1]);
      const afterOk = bt + 2 >= len || /[\s\r\n/%<(]/.test(content[bt + 2]);
      if (beforeOk && afterOk) {
        inTextObj = true;
        i = bt + 2;
      } else {
        i = bt + 2;
      }
      continue;
    }

    const ch = content[i];
    if (ch === 'E' && content[i + 1] === 'T' && (i === 0 || /[\s\r\n)\]>]/.test(content[i - 1])) && (i + 2 >= len || /[\s\r\n/%]/.test(content[i + 2]))) {
      inTextObj = false;
      chunks.push('\n');
      i += 2;
      continue;
    }

    if (ch === '(') {
      let depth = 1;
      let j = i + 1;
      while (j < len && depth > 0) {
        if (content[j] === '\\') { j += 2; continue; }
        if (content[j] === '(') depth += 1;
        else if (content[j] === ')') depth -= 1;
        j += 1;
      }
      const lit = decodePdfLiteralString(content.slice(i + 1, j - 1));
      chunks.push(lit);
      i = j;
      continue;
    }

    if (ch === '<' && content[i + 1] !== '<') {
      const close = content.indexOf('>', i + 1);
      if (close === -1) break;
      const hex = content.slice(i + 1, close);
      chunks.push(decodePdfHexString(hex, cmap));
      i = close + 1;
      continue;
    }

    if (ch === 'T' && content[i + 1] === '*') {
      chunks.push('\n');
      i += 2;
      continue;
    }

    if (ch === 'T' && (content[i + 1] === 'd' || content[i + 1] === 'D')) {
      const before = content.slice(Math.max(0, i - 40), i);
      const tdMatch = /(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s*$/.exec(before);
      const ty = tdMatch ? Math.abs(parseFloat(tdMatch[2])) : 0;
      chunks.push(ty > 0.01 ? '\n' : ' ');
      i += 2;
      continue;
    }

    i += 1;
  }

  return chunks.join('');
}

function countPdfPagesLinear(latin1) {
  let count = 0;
  let pos = 0;
  const len = latin1.length;

  while (pos < len) {
    const idx = latin1.indexOf('/Type', pos);
    if (idx === -1) break;
    let j = idx + 5;
    while (j < len && (latin1[j] === ' ' || latin1[j] === '\t' || latin1[j] === '\r' || latin1[j] === '\n')) {
      j += 1;
    }
    if (latin1.startsWith('/Page', j)) {
      const after = latin1[j + 5];
      if (after === undefined || !/[A-Za-z0-9_]/.test(after)) {
        count += 1;
      }
    }
    pos = j;
  }
  return count;
}

function stripSequentialMarginLineNumbers(text) {
  const lines = String(text || '').split('\n');
  const numVals = lines.map((l) => {
    const t = l.trim();
    if (/^0\d{2,3}$/.test(t)) return parseInt(t, 10);
    if (/^\d{3,4}$/.test(t)) return parseInt(t, 10);
    return null;
  });

  // Mark standalone 3-4 digit lines that belong to sequential margin line-number runs
  // (e.g. ACL/ARR/ICML review PDFs: 001, 002, ..., 1615) without touching table numbers.
  const toStrip = new Uint8Array(lines.length);
  let sequentialHits = 0;
  for (let i = 0; i < lines.length; i += 1) {
    const v = numVals[i];
    if (v === null) continue;
    const raw = lines[i].trim();
    const isZeroPadded = /^0\d{2,3}$/.test(raw);
    let hasSeqNeighbor = false;
    for (let d = -6; d <= 6; d += 1) {
      if (d === 0) continue;
      const j = i + d;
      if (j < 0 || j >= lines.length) continue;
      const nv = numVals[j];
      if (nv !== null && Math.abs(nv - v) >= 1 && Math.abs(nv - v) <= 6) {
        hasSeqNeighbor = true;
        break;
      }
    }
    if (isZeroPadded || hasSeqNeighbor) {
      toStrip[i] = 1;
      sequentialHits += 1;
    }
  }

  if (sequentialHits < 12) return text;

  const kept = [];
  for (let i = 0; i < lines.length; i += 1) {
    if (!toStrip[i]) kept.push(lines[i]);
  }
  return kept.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

function countPlainTextReferences(manuscriptText, sections) {
  if (!manuscriptText) return 0;
  let slice = '';
  if (Array.isArray(sections)) {
    const refSec = sections.find((s) => /^(?:references|bibliography)\b/i.test(String(s.title || '').trim()));
    if (refSec) {
      const start = Number.isInteger(refSec.startOffset) ? refSec.startOffset : 0;
      const end = Number.isInteger(refSec.endOffset) && refSec.endOffset > start ? refSec.endOffset : manuscriptText.length;
      slice = manuscriptText.slice(start, end);
    }
  }
  if (!slice) {
    const refHead = /^[ \t]*(?:(?:\d{1,2}\.?\s+)?(?:References|Bibliography))[ \t]*$/im.exec(manuscriptText);
    if (!refHead) return 0;
    const start = refHead.index + refHead[0].length;
    const tail = manuscriptText.slice(start);
    const appStop = /\n[ \t]*(?:Appendix(?:\s+[A-Z0-9][^\n]{0,60})?|[A-H]\.\s+[A-Z][^\n]{2,80}|Supplementary\s+Material)[ \t]*$/im.exec(tail);
    slice = appStop ? tail.slice(0, appStop.index) : tail.slice(0, 90_000);
  }
  slice = slice.replace(/^[ \t]*(?:(?:\d{1,2}\.?\s+)?(?:References|Bibliography))[ \t]*\n?/i, '').trim();
  if (slice.length < 30) return 0;

  // 1. Bracketed numeric references: [1] Author...
  const bracketed = slice.match(/^\[\d+\]\s+\S/gm);
  if (bracketed && bracketed.length >= 3) return bracketed.length;

  // 2. Blank-line separated reference paragraphs containing a year
  const blocks = slice
    .split(/\n{2,}/)
    .map((b) => b.trim())
    .filter((b) => b.length >= 30 && !/^(?:references|bibliography)\b/i.test(b) && /\b(?:19\d{2}|20[0-3]\d)\b/.test(b));
  if (blocks.length >= 4) return blocks.length;

  // 3. Single-newline pdftotext reference lists (ICML / NeurIPS / ACL formats)
  const surnameInitial = slice.match(/^[A-Z][A-Za-z'\u00C0-\u024F-]+,\s+[A-Z]\./gm);
  const aclYearStyle = slice.match(/\.\s+(?:19\d{2}|20[0-3]\d)[a-z]?\.\s+[A-Z]/g);
  const parenYearStyle = slice.match(/\((?:19\d{2}|20[0-3]\d)[a-z]?\)\.?/g);
  const commaYearEnd = slice.match(/,\s+(?:19\d{2}|20[0-3]\d)[a-z]?\.[ \t]*$/gm);

  const candidates = [
    surnameInitial ? surnameInitial.length : 0,
    aclYearStyle ? aclYearStyle.length : 0,
    parenYearStyle ? parenYearStyle.length : 0,
    commaYearEnd ? commaYearEnd.length : 0,
  ];
  const bestSingleLine = Math.max(...candidates);
  if (bestSingleLine >= 3) return bestSingleLine;

  return blocks.length;
}

const REFERENCES_HEADING_LINE_RE = /^[ \t]*(?:(?:\d{1,2}\.?\s+)?(?:References|Bibliography))[ \t]*$/im;
const POST_BODY_BOUNDARY_LINE_RE = /^[ \t]*(?:(?:\d{1,2}\.?\s+)?(?:Limitations|Ethical\s+Considerations|Ethics\s+Statement|Impact\s+Statement|Broader\s+Impact|Societal\s+Impact|Reproducibility\s+Statement|Acknowledgments?|Acknowledgements?|References|Bibliography))[ \t]*$/gim;
const CONCLUSION_HEADING_LINE_RE = /^[ \t]*(?:(?:\d{1,2}(?:\.\d{1,2})?\.?\s+)?Conclusions?(?:\s+and\s+(?:Future\s+Work|Discussion))?)[ \t]*$/im;
const APPENDIX_HEADING_LINE_RE = /^[ \t]*(?:Appendix(?:\s+[A-Z0-9][^\n]{0,60})?|Supplementary\s+Material)[ \t]*$/im;

function computePagePosition(pageIdx, matchIndex, cleanedPage) {
  const beforeHeading = cleanedPage.slice(0, matchIndex).trim();
  const ratio = beforeHeading.length / Math.max(1, cleanedPage.length);
  if (ratio < 0.15) return pageIdx;
  if (ratio > 0.85) return pageIdx + 1;
  return Math.round((pageIdx + ratio) * 10) / 10;
}

function detectPdfBodyPagesFromFormFeeds(ffParts) {
  if (!Array.isArray(ffParts) || ffParts.length <= 1) return null;
  const pages = ffParts[ffParts.length - 1].trim() === '' ? ffParts.slice(0, -1) : ffParts;
  if (pages.length <= 1) return pages.length || null;

  const cleanedPages = pages.map((raw) => stripSequentialMarginLineNumbers(raw.replace(/\r\n/g, '\n')).trim());

  // Pass 1: Anchor on the first real References / Bibliography heading page (verified by nearby citation years).
  let refPage = null;
  let refOffset = 0;
  let fallbackRefPage = null;
  let fallbackRefOffset = 0;

  for (let p = 1; p < cleanedPages.length; p += 1) {
    const pg = cleanedPages[p];
    if (!pg) continue;
    const m = REFERENCES_HEADING_LINE_RE.exec(pg);
    if (!m) continue;
    if (fallbackRefPage === null) {
      fallbackRefPage = p;
      fallbackRefOffset = m.index;
    }
    const lookahead = `${pg.slice(m.index)}\n${cleanedPages[p + 1] || ''}`;
    const yearHits = lookahead.match(/\b(?:19\d{2}|20[0-3]\d)\b/g);
    const bracketHits = lookahead.match(/^\[\d+\]\s+\S/gm);
    if ((yearHits && yearHits.length >= 2) || (bracketHits && bracketHits.length >= 2)) {
      refPage = p;
      refOffset = m.index;
      break;
    }
  }
  if (refPage === null && fallbackRefPage !== null) {
    refPage = fallbackRefPage;
    refOffset = fallbackRefOffset;
  }

  // Helper: detect if a Conclusion heading appears between (pA, offA) and (pB, offB).
  // If so, an earlier "Limitations" line belongs to the main body, not post-body backmatter.
  function hasConclusionBetween(pA, offA, pB, offB) {
    for (let p = pA; p <= pB; p += 1) {
      const pg = cleanedPages[p];
      if (!pg) continue;
      const start = p === pA ? offA : 0;
      const end = p === pB ? offB : pg.length;
      if (end <= start) continue;
      if (CONCLUSION_HEADING_LINE_RE.test(pg.slice(start, end))) {
        return true;
      }
    }
    return false;
  }

  // Pass 2: Look only inside the narrow window [refPage - 2 .. refPage] for post-body boundaries.
  if (refPage !== null) {
    const winStart = Math.max(1, refPage - 2);
    for (let p = winStart; p <= refPage; p += 1) {
      const pg = cleanedPages[p];
      if (!pg) continue;
      POST_BODY_BOUNDARY_LINE_RE.lastIndex = 0;
      let m;
      while ((m = POST_BODY_BOUNDARY_LINE_RE.exec(pg)) !== null) {
        if (p === refPage && m.index > refOffset) break;
        const matchEnd = m.index + m[0].length;
        if (hasConclusionBetween(p, matchEnd, refPage, refOffset)) {
          continue;
        }
        return computePagePosition(p, m.index, pg);
      }
    }
    return computePagePosition(refPage, refOffset, cleanedPages[refPage]);
  }

  // Fallback when PDF has no References section: check for explicit Appendix/Supplementary after the first quarter.
  const minAppPage = Math.max(1, Math.floor(cleanedPages.length * 0.25));
  for (let p = minAppPage; p < cleanedPages.length; p += 1) {
    const pg = cleanedPages[p];
    if (!pg) continue;
    const m = APPENDIX_HEADING_LINE_RE.exec(pg);
    if (m) return computePagePosition(p, m.index, pg);
  }
  return null;
}

const MACOS_PDFTOTEXT_CANDIDATES = Object.freeze([
  '/opt/homebrew/bin/pdftotext',
  '/usr/local/bin/pdftotext',
  '/opt/local/bin/pdftotext',
]);

function isExecutableFile(filePath, platform = process.platform) {
  try {
    const stat = fs.statSync(filePath);
    if (!stat.isFile()) return false;
    if (platform !== 'win32') {
      fs.accessSync(filePath, fs.constants.X_OK);
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Resolves a pdftotext binary path safely across platforms.
 * Checks PATH directories and, on macOS (where Finder / LaunchServices GUIs often omit
 * Homebrew and MacPorts from PATH), probes standard absolute install locations.
 * By default validates candidates are regular files (and executable on POSIX) and returns
 * `null` when no candidate is found so callers avoid redundant ENOENT spawns.
 * Supports injectable `opts.isExecutableFile` or `opts.existsSync` for side-effect-free unit tests,
 * and `opts.verify = true` to run `pdftotext -v` (shell: false, windowsHide: true).
 */
export function resolvePdftotextBinary(opts = {}) {
  const platform = opts.platform || process.platform;
  const hasCustomExecCheck = typeof opts.isExecutableFile === 'function';
  const hasCustomExistsCheck = typeof opts.existsSync === 'function';
  const verifyExec = opts.verify === true;
  const execFn = typeof opts.execFileSync === 'function' ? opts.execFileSync : execFileSync;

  const isExecutableCandidate = (candidate) => {
    if (!verifyExec) return true;
    try {
      execFn(candidate, ['-v'], {
        shell: false,
        windowsHide: true,
        timeout: 1500,
        stdio: ['ignore', 'pipe', 'pipe'],
        encoding: 'utf8',
      });
      return true;
    } catch (err) {
      const stderrText = err && err.stderr ? String(err.stderr) : '';
      return /pdftotext\s+version/i.test(stderrText);
    }
  };

  const candidateExists = (candidate) => {
    try {
      if (hasCustomExecCheck) {
        return Boolean(opts.isExecutableFile(candidate));
      }
      if (hasCustomExistsCheck) {
        return Boolean(opts.existsSync(candidate));
      }
      return isExecutableFile(candidate, platform);
    } catch {
      return false;
    }
  };

  const candidates = [];
  const shouldScanEnvPath = opts.env !== undefined || platform === process.platform;
  if (shouldScanEnvPath) {
    const envObj = opts.env || process.env;
    const rawPath = envObj.PATH || envObj.Path || '';
    const sep = platform === 'win32' ? ';' : ':';
    const joinFn = platform === 'win32' ? path.win32.join : path.posix.join;
    const binName = platform === 'win32' ? 'pdftotext.exe' : 'pdftotext';
    if (rawPath) {
      for (const entry of rawPath.split(sep)) {
        const cleaned = entry.trim().replace(/^"(.*)"$/, '$1');
        if (cleaned) {
          candidates.push(joinFn(cleaned, binName));
        }
      }
    }
  }

  if (platform === 'darwin') {
    candidates.push(...MACOS_PDFTOTEXT_CANDIDATES);
  }

  const seen = new Set();
  for (const candidate of candidates) {
    const key = platform === 'win32' ? candidate.toLowerCase() : candidate;
    if (seen.has(key)) continue;
    seen.add(key);
    if (candidateExists(candidate) && isExecutableCandidate(candidate)) {
      return candidate;
    }
  }

  return null;
}

/**
 * Pure-JS linear O(n) PDF page counter + /FlateDecode + ToUnicode CMap text extractor,
 * with safe optional pdftotext fallback (shell: false).
 */
function parsePdfBuffer(buf, opts = {}) {
  const maxEntryBytes = opts.maxEntryBytes ?? DEFAULT_MAX_ENTRY_BYTES;
  const maxTotalBytes = opts.maxTotalBytes ?? DEFAULT_MAX_TOTAL_BYTES;
  const warnings = [];

  const latin1 = buf.toString('latin1');
  let exactPdfPages = countPdfPagesLinear(latin1);
  let bodyPdfPages = null;

  // Extract and decompress streams linearly
  const streams = [];
  const cmap = new Map();
  let totalInflated = 0;
  let pos = 0;
  let objStmPages = 0;

  while (pos < latin1.length) {
    const sIdx = latin1.indexOf('stream', pos);
    if (sIdx === -1) break;
    const prev = sIdx > 0 ? latin1[sIdx - 1] : '\n';
    if (/[A-Za-z0-9_]/.test(prev)) {
      pos = sIdx + 6;
      continue;
    }
    let dataStart = sIdx + 6;
    if (latin1[dataStart] === '\r' && latin1[dataStart + 1] === '\n') dataStart += 2;
    else if (latin1[dataStart] === '\n' || latin1[dataStart] === '\r') dataStart += 1;
    else {
      pos = sIdx + 6;
      continue;
    }

    const endIdx = latin1.indexOf('endstream', dataStart);
    if (endIdx === -1) break;
    pos = endIdx + 9;

    const dictLookback = latin1.slice(Math.max(0, sIdx - 512), sIdx);
    const isFlate = dictLookback.includes('/FlateDecode');
    let rawBytes = buf.subarray(dataStart, endIdx);
    // Trim trailing CRLF before endstream
    while (rawBytes.length > 0 && (rawBytes[rawBytes.length - 1] === 10 || rawBytes[rawBytes.length - 1] === 13)) {
      rawBytes = rawBytes.subarray(0, rawBytes.length - 1);
    }

    let decodedBuf = rawBytes;
    if (isFlate) {
      const cap = Math.min(maxEntryBytes, Math.max(0, maxTotalBytes - totalInflated));
      if (cap <= 0) break;
      try {
        decodedBuf = zlib.inflateSync(rawBytes, { maxOutputLength: cap });
      } catch {
        try {
          decodedBuf = zlib.inflateRawSync(rawBytes, { maxOutputLength: cap });
        } catch {
          continue;
        }
      }
      totalInflated += decodedBuf.length;
    }

    const decodedText = decodedBuf.toString('latin1');
    if (decodedText.includes('beginbfchar') || decodedText.includes('beginbfrange')) {
      parseToUnicodeCMap(decodedText, cmap);
    } else {
      if (dictLookback.includes('/ObjStm')) {
        objStmPages += countPdfPagesLinear(decodedText);
      }
      streams.push(decodedText);
    }
  }

  if (objStmPages > 0) {
    exactPdfPages += objStmPages;
  }

  // Fallback to /Pages /Count N (also scan decoded ObjStm streams for modern PDF 1.5+ xref streams)
  const pagesCountRe = /\/Type\s*\/Pages\b[\s\S]{0,200}?\/Count\s+(\d+)/g;
  let pm;
  while ((pm = pagesCountRe.exec(latin1)) !== null) {
    const cnt = parseInt(pm[1], 10);
    if (cnt > exactPdfPages) exactPdfPages = cnt;
  }

  // Optional pdftotext fast path (shell: false, windowsHide: true, timeout 8000ms)
  let extractedText = '';
  if (opts.usePdftotext !== false) {
    try {
      const pdftotextBin = resolvePdftotextBinary({
        platform: opts.platform,
        existsSync: opts.existsSync,
        isExecutableFile: opts.isExecutableFile,
        env: opts.env,
      });
      if (pdftotextBin) {
        const stdout = execFileSync(pdftotextBin, ['-', '-'], {
          input: buf,
          encoding: 'utf8',
          shell: false,
          windowsHide: true,
          timeout: 8000,
          maxBuffer: maxTotalBytes,
        });
        if (typeof stdout === 'string' && stdout.trim().length > 20) {
          const ffParts = stdout.split('\f');
          const ffPages = ffParts.length > 1
            ? (ffParts[ffParts.length - 1].trim() === '' ? ffParts.length - 1 : ffParts.length)
            : 1;
          if (ffPages > exactPdfPages) exactPdfPages = ffPages;
          bodyPdfPages = detectPdfBodyPagesFromFormFeeds(ffParts);
          extractedText = stripSequentialMarginLineNumbers(
            stdout.replace(/\r\n/g, '\n').replace(/\f/g, '\n\n').trim(),
          );
        }
      }
    } catch {
      // pdftotext unavailable or failed — fall back to pure-JS extraction cleanly.
    }
  }

  if (!extractedText) {
    const extractedChunks = [];
    for (const st of streams) {
      if (st.includes('BT')) {
        const piece = extractTextFromPdfContentStream(st, cmap)
          .replace(/\r\n/g, '\n')
          .replace(/[ \t]+\n/g, '\n')
          .replace(/[ \t]{2,}/g, ' ')
          .trim();
        if (piece.length > 0) extractedChunks.push(piece);
      }
    }
    if (
      extractedChunks.length > 1 &&
      exactPdfPages > 1 &&
      Math.abs(extractedChunks.length - exactPdfPages) <= 2
    ) {
      bodyPdfPages = detectPdfBodyPagesFromFormFeeds(extractedChunks);
    }
    extractedText = stripSequentialMarginLineNumbers(
      extractedChunks.join('\n\n').replace(/\n{3,}/g, '\n\n').trim(),
    );
    if (!extractedText) {
      warnings.push('PDF contained minimal extractable text (may be scanned images or custom font encoding).');
    }
  }

  return {
    text: extractedText,
    exactPdfPages: exactPdfPages > 0 ? exactPdfPages : null,
    bodyPdfPages,
    warnings,
  };
}

function extractIpynb(rawJsonText, filename) {
  const parsed = JSON.parse(rawJsonText);
  const cells = Array.isArray(parsed.cells) ? parsed.cells : [];
  const langMeta = parsed.metadata?.kernelspec?.language || parsed.metadata?.language_info?.name || 'python';
  const language = /^r$/i.test(langMeta) ? 'r' : 'python';

  const mdParts = [];
  const codeParts = [];
  for (let i = 0; i < cells.length; i += 1) {
    const cell = cells[i];
    const src = Array.isArray(cell.source) ? cell.source.join('') : String(cell.source || '');
    if (cell.cell_type === 'markdown') {
      mdParts.push(src);
    } else if (cell.cell_type === 'code' && src.trim().length > 0) {
      codeParts.push(`# --- Notebook Cell ${i + 1} ---\n${src}`);
    }
  }

  const codeFiles = codeParts.length > 0
    ? [{ path: filename || 'notebook.ipynb', language, content: codeParts.join('\n\n') }]
    : [];

  return {
    text: mdParts.join('\n\n'),
    codeFiles,
  };
}

function selectRootTexFile(texMap) {
  const candidates = [...texMap.entries()];
  if (candidates.length === 0) return null;
  if (candidates.length === 1) return candidates[0][0];

  const scored = candidates.map(([name, content]) => {
    let score = 0;
    if (/\\documentclass\b/.test(content)) score += 100;
    if (/\\begin\{document\}/.test(content)) score += 50;
    const base = path.posix.basename(name).toLowerCase();
    if (base === 'main.tex') score += 30;
    else if (base === 'paper.tex' || base === 'ms.tex' || base === 'manuscript.tex') score += 20;
    const depth = name.split('/').length;
    score -= depth * 5;
    return { name, score };
  });

  scored.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
  return scored[0].name;
}

function collectDirectoryFiles(dirPath, opts = {}) {
  const maxEntries = opts.maxEntries ?? DEFAULT_MAX_ENTRIES;
  const maxEntryBytes = opts.maxEntryBytes ?? DEFAULT_MAX_ENTRY_BYTES;
  const maxTotalBytes = opts.maxTotalBytes ?? DEFAULT_MAX_TOTAL_BYTES;
  const absRoot = path.resolve(dirPath);
  const files = new Map();
  let totalBytes = 0;

  function walk(relPrefix) {
    const currentDir = relPrefix ? resolveSafeSubpath(absRoot, relPrefix) : absRoot;
    const entries = fs.readdirSync(currentDir, { withFileTypes: true });
    for (const ent of entries) {
      if (files.size >= maxEntries) break;
      if (ent.name.startsWith('.') || ent.name === 'node_modules' || ent.name === '__pycache__') continue;
      const rel = relPrefix ? `${relPrefix}/${ent.name}` : ent.name;
      const safeFull = resolveSafeSubpath(absRoot, rel);
      const stat = fs.lstatSync(safeFull);
      if (stat.isSymbolicLink()) continue;
      if (stat.isDirectory()) {
        walk(rel);
      } else if (stat.isFile()) {
        const ext = getExtLower(ent.name);
        if (SKIP_BINARY_EXTS.has(ext)) continue;
        if (stat.size > maxEntryBytes || totalBytes + stat.size > maxTotalBytes) continue;
        files.set(rel, fs.readFileSync(safeFull));
        totalBytes += stat.size;
      }
    }
  }

  walk('');
  return files;
}

function buildTextFromFileMap(fileMap, sourceFormat, opts = {}) {
  const warnings = [];
  const texMap = new Map();
  const bibParts = [];
  const logParts = [];
  const codeFiles = [];
  let nonTexRoot = null;
  let nonTexText = '';
  let exactPdfPages = null;
  let bodyPdfPages = null;

  for (const [relPath, bufOrStr] of fileMap.entries()) {
    const ext = getExtLower(relPath);
    const buf = Buffer.isBuffer(bufOrStr) ? bufOrStr : Buffer.from(String(bufOrStr), 'utf8');

    if (ext === '.tex' || ext === '.ltx') {
      texMap.set(relPath, buf.toString('utf8'));
    } else if (ext === '.bib') {
      bibParts.push(buf.toString('utf8'));
    } else if (ext === '.log') {
      logParts.push(buf.toString('utf8'));
    } else if (ext === '.py') {
      codeFiles.push({ path: relPath, language: 'python', content: buf.toString('utf8') });
    } else if (ext === '.r') {
      codeFiles.push({ path: relPath, language: 'r', content: buf.toString('utf8') });
    } else if (ext === '.ipynb') {
      try {
        const nb = extractIpynb(buf.toString('utf8'), relPath);
        codeFiles.push(...nb.codeFiles);
        if (!nonTexRoot && nb.text.trim().length > 0) {
          nonTexRoot = relPath;
          nonTexText = nb.text;
        }
      } catch (err) {
        warnings.push(`Failed to parse notebook "${relPath}": ${err.message}`);
      }
    } else if (!nonTexRoot && (ext === '.md' || ext === '.markdown' || ext === '.txt' || ext === '.rst')) {
      nonTexRoot = relPath;
      nonTexText = buf.toString('utf8');
    } else if (!nonTexRoot && (ext === '.html' || ext === '.htm')) {
      nonTexRoot = relPath;
      nonTexText = stripHtmlLinear(buf.toString('utf8'));
    } else if (!nonTexRoot && ext === '.rtf') {
      nonTexRoot = relPath;
      nonTexText = stripRtfLinear(buf.toString('utf8'));
    } else if (!nonTexRoot && ext === '.pdf') {
      const pdfRes = parsePdfBuffer(buf, opts);
      nonTexRoot = relPath;
      nonTexText = pdfRes.text;
      exactPdfPages = pdfRes.exactPdfPages;
      bodyPdfPages = pdfRes.bodyPdfPages;
      warnings.push(...pdfRes.warnings);
    } else if (!nonTexRoot && ext === '.docx') {
      const docxEntries = extractZipBuffer(buf, {
        ...opts,
        onlyNames: ['word/document.xml', 'word/footnotes.xml'],
      });
      const docXml = docxEntries.get('word/document.xml');
      if (docXml) {
        nonTexRoot = relPath;
        nonTexText = extractDocxXmlText(docXml.toString('utf8'));
      }
    }
  }

  let rootFile = nonTexRoot || 'manuscript.txt';
  let manuscriptText = nonTexText;

  if (texMap.size > 0) {
    rootFile = selectRootTexFile(texMap);
    const flat = flattenLatexFiles(rootFile, texMap);
    manuscriptText = flat.text;
    warnings.push(...flat.warnings);
  }

  return {
    sourceFormat,
    rootFile,
    manuscriptText,
    bibContent: bibParts.join('\n\n'),
    logContent: logParts.join('\n\n'),
    codeFiles,
    exactPdfPages,
    bodyPdfPages,
    warnings,
  };
}

function loadAuxiliaryInputs(opts) {
  const extraBib = [];
  const extraLog = [];
  const extraCode = [];
  const warnings = [];

  if (opts.bibPath) {
    assertSafePath(opts.bibPath);
    extraBib.push(fs.readFileSync(path.resolve(opts.bibPath), 'utf8'));
  }
  if (opts.logPath) {
    assertSafePath(opts.logPath);
    extraLog.push(fs.readFileSync(path.resolve(opts.logPath), 'utf8'));
  }
  if (opts.codeDir) {
    assertSafePath(opts.codeDir);
    const dirMap = collectDirectoryFiles(opts.codeDir, opts);
    for (const [rel, buf] of dirMap.entries()) {
      const ext = getExtLower(rel);
      if (ext === '.py') {
        extraCode.push({ path: rel, language: 'python', content: buf.toString('utf8') });
      } else if (ext === '.r') {
        extraCode.push({ path: rel, language: 'r', content: buf.toString('utf8') });
      } else if (ext === '.ipynb') {
        try {
          const nb = extractIpynb(buf.toString('utf8'), rel);
          extraCode.push(...nb.codeFiles);
        } catch (err) {
          warnings.push(`Failed to parse notebook "${rel}" in codeDir: ${err.message}`);
        }
      }
    }
  }
  return { extraBib, extraLog, extraCode, warnings };
}

function countBibEntriesQuick(bibContent) {
  if (!bibContent) return 0;
  const matches = bibContent.match(/@(?!comment\b|preamble\b|string\b)[A-Za-z]+\s*[{(]/gi);
  return matches ? matches.length : 0;
}

/**
 * Ingests a manuscript from a file path, directory, in-memory buffer object, or multi-file array,
 * returning exact Contract 1 IngestedManuscript (schemaVersion: "1.0.0").
 */
export function ingestManuscript(input, opts = {}) {
  let state;

  if (Array.isArray(input)) {
    const fileMap = new Map();
    for (const item of input) {
      if (typeof item === 'string') {
        assertSafePath(item);
        const abs = path.resolve(item);
        const name = path.basename(abs);
        fileMap.set(name, fs.readFileSync(abs));
      } else if (item && typeof item === 'object') {
        const name = item.filename || item.path || 'file.txt';
        const buf = Buffer.isBuffer(item.buffer)
          ? item.buffer
          : Buffer.from(String(item.text ?? item.content ?? item.buffer ?? ''), 'utf8');
        fileMap.set(name, buf);
      }
    }
    state = buildTextFromFileMap(fileMap, 'multi', opts);
  } else if (typeof input === 'string') {
    assertSafePath(input);
    const abs = path.resolve(input);
    const stat = fs.lstatSync(abs);

    if (stat.isDirectory()) {
      const dirFiles = collectDirectoryFiles(abs, opts);
      state = buildTextFromFileMap(dirFiles, 'multi', opts);
    } else {
      const buf = fs.readFileSync(abs);
      const filename = path.basename(abs);
      return ingestManuscript({ filename, buffer: buf }, opts);
    }
  } else if (input && typeof input === 'object') {
    const filename = input.filename || input.path || 'manuscript.tex';
    const buf = Buffer.isBuffer(input.buffer)
      ? input.buffer
      : input.buffer instanceof Uint8Array
        ? Buffer.from(input.buffer)
        : Buffer.from(String(input.text ?? input.content ?? ''), 'utf8');

    const ext = getExtLower(filename);
    const extraFilesMap = new Map();
    if (Array.isArray(input.extraFiles)) {
      for (const ef of input.extraFiles) {
        if (!ef) continue;
        const eName = ef.filename || ef.path;
        if (!eName) continue;
        const eBuf = Buffer.isBuffer(ef.buffer)
          ? ef.buffer
          : Buffer.from(String(ef.text ?? ef.content ?? ''), 'utf8');
        extraFilesMap.set(eName, eBuf);
      }
    } else if (input.extraFiles && typeof input.extraFiles === 'object') {
      for (const [k, v] of Object.entries(input.extraFiles)) {
        extraFilesMap.set(k, Buffer.isBuffer(v) ? v : Buffer.from(String(v), 'utf8'));
      }
    }

    if (ext === '.zip') {
      const zipFiles = extractZipBuffer(buf, opts);
      for (const [k, v] of extraFilesMap.entries()) zipFiles.set(k, v);
      state = buildTextFromFileMap(zipFiles, 'zip', opts);
    } else if (ext === '.tar.gz' || ext === '.tgz' || ext === '.tar') {
      const tarFiles = extractTarBuffer(buf, ext !== '.tar', opts);
      for (const [k, v] of extraFilesMap.entries()) tarFiles.set(k, v);
      state = buildTextFromFileMap(tarFiles, 'tar.gz', opts);
    } else if (ext === '.pdf') {
      const pdfRes = parsePdfBuffer(buf, opts);
      const auxMap = extraFilesMap.size > 0 ? buildTextFromFileMap(extraFilesMap, 'pdf', opts) : null;
      state = {
        sourceFormat: 'pdf',
        rootFile: filename,
        manuscriptText: pdfRes.text,
        bibContent: auxMap ? auxMap.bibContent : '',
        logContent: auxMap ? auxMap.logContent : '',
        codeFiles: auxMap ? auxMap.codeFiles : [],
        exactPdfPages: pdfRes.exactPdfPages,
        bodyPdfPages: pdfRes.bodyPdfPages,
        warnings: [...pdfRes.warnings, ...(auxMap ? auxMap.warnings : [])],
      };
    } else if (ext === '.docx') {
      const docxEntries = extractZipBuffer(buf, {
        ...opts,
        onlyNames: ['word/document.xml', 'word/footnotes.xml'],
      });
      const docXml = docxEntries.get('word/document.xml');
      if (!docXml) {
        throw makeIngestError('INVALID_DOCX', 'DOCX archive is missing word/document.xml.');
      }
      const footnotesXml = docxEntries.get('word/footnotes.xml');
      let docxText = extractDocxXmlText(docXml.toString('utf8'));
      if (footnotesXml) {
        const fnText = extractDocxXmlText(footnotesXml.toString('utf8'));
        if (fnText) docxText += `\n\n${fnText}`;
      }
      const auxMap = extraFilesMap.size > 0 ? buildTextFromFileMap(extraFilesMap, 'docx', opts) : null;
      state = {
        sourceFormat: 'docx',
        rootFile: filename,
        manuscriptText: docxText,
        bibContent: auxMap ? auxMap.bibContent : '',
        logContent: auxMap ? auxMap.logContent : '',
        codeFiles: auxMap ? auxMap.codeFiles : [],
        exactPdfPages: null,
        warnings: auxMap ? auxMap.warnings : [],
      };
    } else if (ext === '.ipynb') {
      const nb = extractIpynb(buf.toString('utf8'), filename);
      const auxMap = extraFilesMap.size > 0 ? buildTextFromFileMap(extraFilesMap, 'ipynb', opts) : null;
      state = {
        sourceFormat: 'ipynb',
        rootFile: filename,
        manuscriptText: nb.text,
        bibContent: auxMap ? auxMap.bibContent : '',
        logContent: auxMap ? auxMap.logContent : '',
        codeFiles: [...nb.codeFiles, ...(auxMap ? auxMap.codeFiles : [])],
        exactPdfPages: null,
        warnings: auxMap ? auxMap.warnings : [],
      };
    } else if (ext === '.html' || ext === '.htm') {
      const auxMap = extraFilesMap.size > 0 ? buildTextFromFileMap(extraFilesMap, 'md', opts) : null;
      state = {
        sourceFormat: 'md',
        rootFile: filename,
        manuscriptText: stripHtmlLinear(buf.toString('utf8')),
        bibContent: auxMap ? auxMap.bibContent : '',
        logContent: auxMap ? auxMap.logContent : '',
        codeFiles: auxMap ? auxMap.codeFiles : [],
        exactPdfPages: null,
        warnings: auxMap ? auxMap.warnings : [],
      };
    } else if (ext === '.rtf') {
      const auxMap = extraFilesMap.size > 0 ? buildTextFromFileMap(extraFilesMap, 'md', opts) : null;
      state = {
        sourceFormat: 'md',
        rootFile: filename,
        manuscriptText: stripRtfLinear(buf.toString('utf8')),
        bibContent: auxMap ? auxMap.bibContent : '',
        logContent: auxMap ? auxMap.logContent : '',
        codeFiles: auxMap ? auxMap.codeFiles : [],
        exactPdfPages: null,
        warnings: auxMap ? auxMap.warnings : [],
      };
    } else {
      const fileMap = new Map([[filename, buf]]);
      for (const [k, v] of extraFilesMap.entries()) fileMap.set(k, v);
      const fmt = (ext === '.tex' || ext === '.ltx') ? 'tex' : 'md';
      state = buildTextFromFileMap(fileMap, fmt, opts);
    }
  } else {
    throw makeIngestError('INVALID_INPUT', 'ingestManuscript expects a file path, buffer object, or array of files.');
  }

  // Merge optional CLI auxiliary files (--bib, --log, --code)
  const aux = loadAuxiliaryInputs(opts);
  const bibContent = [state.bibContent, ...aux.extraBib].filter(Boolean).join('\n\n');
  const logContent = [state.logContent, ...aux.extraLog].filter(Boolean).join('\n\n');
  const codeFiles = [...state.codeFiles, ...aux.extraCode];
  const warnings = [...state.warnings, ...aux.warnings];

  // Normalize line endings and strip BOM
  let manuscriptText = String(state.manuscriptText || '');
  if (manuscriptText.charCodeAt(0) === 0xfeff) {
    manuscriptText = manuscriptText.slice(1);
  }
  manuscriptText = manuscriptText.replace(/\r\n/g, '\n').replace(/\r/g, '\n');

  const parsed = parseLatexStructure(manuscriptText, {
    logContent,
    sourceFormat: state.sourceFormat,
  });
  const exactPdfPages = state.exactPdfPages ?? parsed.metrics.compiledLogPages ?? null;
  const bodyPdfPages = state.bodyPdfPages ?? null;
  // For PDFs containing References/Appendix, never conflate total PDF pages with main-body pages.
  const hasPostBodySection = parsed.sections.some((s) => s.isAppendix || /^(?:references|bibliography|limitations|ethical\s+considerations|impact\s+statement|broader\s+impact)\b/i.test(s.title));
  let estimatedBodyPages;
  if (bodyPdfPages !== null) {
    estimatedBodyPages = bodyPdfPages;
  } else if (exactPdfPages !== null && !hasPostBodySection) {
    estimatedBodyPages = exactPdfPages;
  } else if (exactPdfPages !== null) {
    estimatedBodyPages = Math.min(exactPdfPages, parsed.metrics.estimatedBodyPages);
  } else {
    estimatedBodyPages = parsed.metrics.estimatedBodyPages;
  }

  const sections = parsed.sections.map((s) => ({
    index: s.index,
    anchor: s.anchor,
    title: s.title,
    level: s.level,
    startOffset: s.startOffset,
    endOffset: s.endOffset,
    wordCount: s.wordCount,
    isAppendix: Boolean(s.isAppendix),
  }));

  const captions = parsed.captions.map((c) => ({
    index: c.index,
    kind: c.kind,
    anchor: c.anchor,
    text: c.text,
  }));

  const contentSha256 = crypto.createHash('sha256').update(manuscriptText, 'utf8').digest('hex');

  const bibEntries = countBibEntriesQuick(bibContent) || countPlainTextReferences(manuscriptText, sections);

  return {
    schemaVersion: '1.0.0',
    sourceFormat: state.sourceFormat,
    rootFile: state.rootFile,
    title: parsed.title,
    abstract: parsed.abstract,
    manuscriptText,
    sections,
    captions,
    bibContent,
    logContent,
    codeFiles,
    metrics: {
      estimatedBodyPages,
      exactPdfPages,
      bodyWords: parsed.metrics.bodyWords,
      bibEntryCount: bibEntries,
      equationCount: parsed.equations.count,
    },
    warnings,
    contentSha256,
  };
}
