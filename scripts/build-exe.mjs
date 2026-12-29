#!/usr/bin/env node
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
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
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <wchar.h>

#pragma pack(push, 2)
typedef struct {
  WORD idReserved;
  WORD idType;
  WORD idCount;
} ICO_HEADER;

typedef struct {
  BYTE bWidth;
  BYTE bHeight;
  BYTE bColorCount;
  BYTE bReserved;
  WORD wPlanes;
  WORD wBitCount;
  DWORD dwBytesInRes;
  DWORD dwImageOffset;
} ICO_DIR_ENTRY;

typedef struct {
  BYTE bWidth;
  BYTE bHeight;
  BYTE bColorCount;
  BYTE bReserved;
  WORD wPlanes;
  WORD wBitCount;
  DWORD dwBytesInRes;
  WORD nId;
} GRP_ICON_DIR_ENTRY;
#pragma pack(pop)

typedef struct {
  int isInt;
  WORD intId;
  LPWSTR strName;
  WORD lang;
} RES_ITEM;

typedef struct {
  RES_ITEM *items;
  size_t count;
  size_t cap;
  WORD typeId;
} RES_LIST;

static int fail_win(const char *step) {
  fprintf(stderr, "inject-sea: %s failed (GetLastError=%lu)\\n", step, (unsigned long)GetLastError());
  return 1;
}

static unsigned char *read_entire_file(LPCWSTR filePath, DWORD maxBytes, DWORD *outSize) {
  HANDLE hFile = CreateFileW(filePath, GENERIC_READ, FILE_SHARE_READ, NULL, OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, NULL);
  if (hFile == INVALID_HANDLE_VALUE) {
    fail_win("CreateFileW");
    return NULL;
  }

  LARGE_INTEGER sizeLi;
  if (!GetFileSizeEx(hFile, &sizeLi) || sizeLi.QuadPart <= 0 || sizeLi.QuadPart > (LONGLONG)maxBytes) {
    CloseHandle(hFile);
    fail_win("GetFileSizeEx");
    return NULL;
  }

  DWORD fileSize = (DWORD)sizeLi.QuadPart;
  unsigned char *buf = (unsigned char *)malloc(fileSize);
  if (!buf) {
    CloseHandle(hFile);
    fprintf(stderr, "inject-sea: malloc failed\\n");
    return NULL;
  }

  DWORD totalRead = 0;
  while (totalRead < fileSize) {
    DWORD chunk = 0;
    if (!ReadFile(hFile, buf + totalRead, fileSize - totalRead, &chunk, NULL) || chunk == 0) {
      free(buf);
      CloseHandle(hFile);
      fail_win("ReadFile");
      return NULL;
    }
    totalRead += chunk;
  }
  CloseHandle(hFile);
  *outSize = fileSize;
  return buf;
}

static void free_res_list(RES_LIST *list) {
  for (size_t i = 0; i < list->count; i++) {
    if (!list->items[i].isInt && list->items[i].strName) {
      free(list->items[i].strName);
    }
  }
  free(list->items);
  list->items = NULL;
  list->count = 0;
  list->cap = 0;
}

static BOOL CALLBACK enum_lang_cb(HMODULE hMod, LPCWSTR lpType, LPCWSTR lpName, WORD wLang, LONG_PTR lParam) {
  (void)hMod;
  (void)lpType;
  RES_LIST *list = (RES_LIST *)lParam;
  if (list->count >= list->cap) {
    size_t nextCap = list->cap ? list->cap * 2 : 16;
    RES_ITEM *next = (RES_ITEM *)realloc(list->items, nextCap * sizeof(RES_ITEM));
    if (!next) return FALSE;
    list->items = next;
    list->cap = nextCap;
  }
  RES_ITEM *it = &list->items[list->count++];
  if (IS_INTRESOURCE(lpName)) {
    it->isInt = 1;
    it->intId = (WORD)(ULONG_PTR)lpName;
    it->strName = NULL;
  } else {
    it->isInt = 0;
    it->intId = 0;
    it->strName = _wcsdup(lpName);
  }
  it->lang = wLang;
  return TRUE;
}

static BOOL CALLBACK enum_name_cb(HMODULE hMod, LPCWSTR lpType, LPWSTR lpName, LONG_PTR lParam) {
  EnumResourceLanguagesW(hMod, lpType, lpName, enum_lang_cb, lParam);
  return TRUE;
}

static int apply_ico_resources(HANDLE hUpdate, LPCWSTR exePath, const unsigned char *icoBuf, DWORD icoSize,
                               RES_LIST *groupList, RES_LIST *iconList) {
  (void)exePath;
  if (icoSize < sizeof(ICO_HEADER)) {
    fprintf(stderr, "inject-sea: ico file truncated (header)\\n");
    return 1;
  }
  ICO_HEADER hdr;
  memcpy(&hdr, icoBuf, sizeof(hdr));
  if (hdr.idReserved != 0 || hdr.idType != 1 || hdr.idCount == 0 || hdr.idCount > 32) {
    fprintf(stderr, "inject-sea: invalid ico header (type=%u count=%u)\\n", hdr.idType, hdr.idCount);
    return 1;
  }
  DWORD tableEnd = (DWORD)(sizeof(ICO_HEADER) + (size_t)hdr.idCount * sizeof(ICO_DIR_ENTRY));
  if (tableEnd > icoSize) {
    fprintf(stderr, "inject-sea: ico file truncated (directory)\\n");
    return 1;
  }

  /* Remember the existing primary RT_GROUP_ICON resource identifier (default ID 1) */
  int primaryIsInt = 1;
  WORD primaryIntId = 1;
  LPWSTR primaryStrName = NULL;
  if (groupList->count > 0) {
    primaryIsInt = groupList->items[0].isInt;
    primaryIntId = groupList->items[0].intId;
    primaryStrName = groupList->items[0].strName;
  }

  /* Delete every existing RT_GROUP_ICON and RT_ICON entry across all languages */
  for (size_t i = 0; i < groupList->count; i++) {
    LPCWSTR rname = groupList->items[i].isInt ? MAKEINTRESOURCEW(groupList->items[i].intId) : groupList->items[i].strName;
    if (!UpdateResourceW(hUpdate, MAKEINTRESOURCEW(14), rname, groupList->items[i].lang, NULL, 0)) {
      return fail_win("UpdateResourceW(delete RT_GROUP_ICON)");
    }
  }
  for (size_t i = 0; i < iconList->count; i++) {
    LPCWSTR rname = iconList->items[i].isInt ? MAKEINTRESOURCEW(iconList->items[i].intId) : iconList->items[i].strName;
    if (!UpdateResourceW(hUpdate, MAKEINTRESOURCEW(3), rname, iconList->items[i].lang, NULL, 0)) {
      return fail_win("UpdateResourceW(delete RT_ICON)");
    }
  }

  /* Build GRPICONDIR + GRPICONDIRENTRY table and write each RT_ICON frame */
  DWORD grpSize = (DWORD)(sizeof(ICO_HEADER) + (size_t)hdr.idCount * sizeof(GRP_ICON_DIR_ENTRY));
  unsigned char *grpBuf = (unsigned char *)calloc(1, grpSize);
  if (!grpBuf) {
    fprintf(stderr, "inject-sea: calloc(grpBuf) failed\\n");
    return 1;
  }
  ICO_HEADER grpHdr;
  grpHdr.idReserved = 0;
  grpHdr.idType = 1;
  grpHdr.idCount = hdr.idCount;
  memcpy(grpBuf, &grpHdr, sizeof(grpHdr));

  WORD neutralLang = MAKELANGID(LANG_NEUTRAL, SUBLANG_NEUTRAL);
  for (WORD i = 0; i < hdr.idCount; i++) {
    ICO_DIR_ENTRY entry;
    memcpy(&entry, icoBuf + sizeof(ICO_HEADER) + (size_t)i * sizeof(ICO_DIR_ENTRY), sizeof(entry));
    if (entry.dwBytesInRes == 0 || entry.dwImageOffset > icoSize || entry.dwBytesInRes > icoSize - entry.dwImageOffset) {
      free(grpBuf);
      fprintf(stderr, "inject-sea: ico frame %u out of bounds\\n", (unsigned)i);
      return 1;
    }

    WORD iconId = (WORD)(i + 1);
    GRP_ICON_DIR_ENTRY ge;
    ge.bWidth = entry.bWidth;
    ge.bHeight = entry.bHeight;
    ge.bColorCount = entry.bColorCount;
    ge.bReserved = 0;
    ge.wPlanes = entry.wPlanes ? entry.wPlanes : 1;
    ge.wBitCount = entry.wBitCount ? entry.wBitCount : 32;
    ge.dwBytesInRes = entry.dwBytesInRes;
    ge.nId = iconId;
    memcpy(grpBuf + sizeof(ICO_HEADER) + (size_t)i * sizeof(GRP_ICON_DIR_ENTRY), &ge, sizeof(ge));

    if (!UpdateResourceW(
          hUpdate,
          MAKEINTRESOURCEW(3),
          MAKEINTRESOURCEW(iconId),
          neutralLang,
          (LPVOID)(icoBuf + entry.dwImageOffset),
          entry.dwBytesInRes)) {
      free(grpBuf);
      return fail_win("UpdateResourceW(write RT_ICON)");
    }
  }

  LPCWSTR primaryName = primaryIsInt ? MAKEINTRESOURCEW(primaryIntId) : primaryStrName;
  if (!UpdateResourceW(hUpdate, MAKEINTRESOURCEW(14), primaryName, neutralLang, grpBuf, grpSize)) {
    free(grpBuf);
    return fail_win("UpdateResourceW(write RT_GROUP_ICON)");
  }

  free(grpBuf);
  return 0;
}

int main(void) {
  int argc = 0;
  LPWSTR *argv = CommandLineToArgvW(GetCommandLineW(), &argc);
  if (!argv || argc < 3) {
    fprintf(stderr, "Usage: inject-sea.exe <target-exe> <blob-file> [ico-file]\\n");
    if (argv) LocalFree(argv);
    return 2;
  }

  LPCWSTR exePath = argv[1];
  LPCWSTR blobPath = argv[2];
  LPCWSTR icoPath = argc >= 4 ? argv[3] : NULL;

  DWORD blobSize = 0;
  unsigned char *blobBuf = read_entire_file(blobPath, 256U * 1024U * 1024U, &blobSize);
  if (!blobBuf) {
    LocalFree(argv);
    return 1;
  }

  DWORD icoSize = 0;
  unsigned char *icoBuf = NULL;
  RES_LIST groupList = { NULL, 0, 0, 14 };
  RES_LIST iconList = { NULL, 0, 0, 3 };

  if (icoPath && icoPath[0] != L'\\0') {
    icoBuf = read_entire_file(icoPath, 16U * 1024U * 1024U, &icoSize);
    if (!icoBuf) {
      free(blobBuf);
      LocalFree(argv);
      return 1;
    }

    HMODULE hMod = LoadLibraryExW(exePath, NULL, LOAD_LIBRARY_AS_DATAFILE);
    if (!hMod) {
      free(icoBuf);
      free(blobBuf);
      LocalFree(argv);
      return fail_win("LoadLibraryExW(LOAD_LIBRARY_AS_DATAFILE)");
    }
    EnumResourceNamesW(hMod, MAKEINTRESOURCEW(14), enum_name_cb, (LONG_PTR)&groupList);
    EnumResourceNamesW(hMod, MAKEINTRESOURCEW(3), enum_name_cb, (LONG_PTR)&iconList);
    FreeLibrary(hMod);
  }

  HANDLE hUpdate = BeginUpdateResourceW(exePath, FALSE);
  if (!hUpdate) {
    free_res_list(&groupList);
    free_res_list(&iconList);
    free(icoBuf);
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
    free_res_list(&groupList);
    free_res_list(&iconList);
    free(icoBuf);
    free(blobBuf);
    LocalFree(argv);
    fprintf(stderr, "inject-sea: UpdateResourceW(NODE_SEA_BLOB) failed (GetLastError=%lu)\\n", (unsigned long)err);
    return 1;
  }

  if (icoBuf) {
    if (apply_ico_resources(hUpdate, exePath, icoBuf, icoSize, &groupList, &iconList) != 0) {
      EndUpdateResourceW(hUpdate, TRUE);
      free_res_list(&groupList);
      free_res_list(&iconList);
      free(icoBuf);
      free(blobBuf);
      LocalFree(argv);
      return 1;
    }
  }

  if (!EndUpdateResourceW(hUpdate, FALSE)) {
    free_res_list(&groupList);
    free_res_list(&iconList);
    free(icoBuf);
    free(blobBuf);
    LocalFree(argv);
    return fail_win("EndUpdateResourceW");
  }

  free_res_list(&groupList);
  free_res_list(&iconList);
  free(icoBuf);
  free(blobBuf);
  LocalFree(argv);
  return 0;
}
`;

const PYTHON_INJECTOR_SOURCE = `import ctypes
import struct
import sys
from ctypes import wintypes

def enum_resources(kernel32, exe_path):
    hmod = kernel32.LoadLibraryExW(exe_path, None, 0x00000002)
    if not hmod:
        return [], []
    try:
        def collect(rt_id):
            found = []
            @ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HMODULE, ctypes.c_size_t, ctypes.c_size_t, ctypes.c_ssize_t)
            def name_cb(h, t, n, lp):
                is_int = (n & ~0xFFFF) == 0
                name_val = int(n) if is_int else ctypes.wstring_at(n)
                langs = []
                @ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HMODULE, ctypes.c_size_t, ctypes.c_size_t, wintypes.WORD, ctypes.c_ssize_t)
                def lang_cb(lh, lt, ln, lang, llp):
                    langs.append(int(lang))
                    return True
                kernel32.EnumResourceLanguagesW(h, ctypes.c_void_p(t), ctypes.c_void_p(n), lang_cb, 0)
                for lang in langs:
                    found.append((is_int, name_val, lang))
                return True
            kernel32.EnumResourceNamesW(hmod, ctypes.c_void_p(rt_id), name_cb, 0)
            return found
        return collect(14), collect(3)
    finally:
        kernel32.FreeLibrary(hmod)

def main():
    if len(sys.argv) < 3:
        sys.stderr.write("Usage: inject-sea.py <target-exe> <blob-file> [ico-file]\\n")
        return 2
    exe_path = sys.argv[1]
    blob_path = sys.argv[2]
    ico_path = sys.argv[3] if len(sys.argv) >= 4 else None
    with open(blob_path, "rb") as f:
        blob = f.read()
    ico_bytes = None
    if ico_path:
        with open(ico_path, "rb") as f:
            ico_bytes = f.read()

    kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
    kernel32.LoadLibraryExW.argtypes = [wintypes.LPCWSTR, wintypes.HANDLE, wintypes.DWORD]
    kernel32.LoadLibraryExW.restype = wintypes.HMODULE
    kernel32.FreeLibrary.argtypes = [wintypes.HMODULE]
    kernel32.EnumResourceNamesW.argtypes = [wintypes.HMODULE, ctypes.c_void_p, ctypes.c_void_p, ctypes.c_ssize_t]
    kernel32.EnumResourceNamesW.restype = wintypes.BOOL
    kernel32.EnumResourceLanguagesW.argtypes = [wintypes.HMODULE, ctypes.c_void_p, ctypes.c_void_p, ctypes.c_void_p, ctypes.c_ssize_t]
    kernel32.EnumResourceLanguagesW.restype = wintypes.BOOL
    kernel32.BeginUpdateResourceW.argtypes = [ctypes.c_wchar_p, ctypes.c_bool]
    kernel32.BeginUpdateResourceW.restype = ctypes.c_void_p
    kernel32.UpdateResourceW.argtypes = [
        ctypes.c_void_p,
        ctypes.c_void_p,
        ctypes.c_void_p,
        ctypes.c_uint16,
        ctypes.c_void_p,
        ctypes.c_uint32,
    ]
    kernel32.UpdateResourceW.restype = ctypes.c_bool
    kernel32.EndUpdateResourceW.argtypes = [ctypes.c_void_p, ctypes.c_bool]
    kernel32.EndUpdateResourceW.restype = ctypes.c_bool

    groups, icons = enum_resources(kernel32, exe_path) if ico_bytes else ([], [])

    h_update = kernel32.BeginUpdateResourceW(exe_path, False)
    if not h_update:
        err = ctypes.get_last_error()
        sys.stderr.write(f"BeginUpdateResourceW failed: GetLastError={err}\\n")
        return 1

    blob_name = ctypes.c_wchar_p("NODE_SEA_BLOB")
    buf = ctypes.create_string_buffer(blob, len(blob))
    ok = kernel32.UpdateResourceW(h_update, ctypes.c_void_p(10), ctypes.cast(blob_name, ctypes.c_void_p), 0, buf, len(blob))
    if not ok:
        err = ctypes.get_last_error()
        kernel32.EndUpdateResourceW(h_update, True)
        sys.stderr.write(f"UpdateResourceW(NODE_SEA_BLOB) failed: GetLastError={err}\\n")
        return 1

    if ico_bytes:
        if len(ico_bytes) < 6:
            kernel32.EndUpdateResourceW(h_update, True)
            sys.stderr.write("ICO file truncated (header)\\n")
            return 1
        reserved, ico_type, count = struct.unpack_from("<HHH", ico_bytes, 0)
        if reserved != 0 or ico_type != 1 or count == 0 or count > 32:
            kernel32.EndUpdateResourceW(h_update, True)
            sys.stderr.write("Invalid ICO header\\n")
            return 1
        if len(ico_bytes) < 6 + count * 16:
            kernel32.EndUpdateResourceW(h_update, True)
            sys.stderr.write("ICO file truncated (directory)\\n")
            return 1

        primary = groups[0] if groups else (True, 1, 0)
        for is_int, name_val, lang in groups:
            rn = ctypes.c_void_p(name_val) if is_int else ctypes.cast(ctypes.c_wchar_p(name_val), ctypes.c_void_p)
            kernel32.UpdateResourceW(h_update, ctypes.c_void_p(14), rn, lang, None, 0)
        for is_int, name_val, lang in icons:
            rn = ctypes.c_void_p(name_val) if is_int else ctypes.cast(ctypes.c_wchar_p(name_val), ctypes.c_void_p)
            kernel32.UpdateResourceW(h_update, ctypes.c_void_p(3), rn, lang, None, 0)

        grp = bytearray(struct.pack("<HHH", 0, 1, count))
        for i in range(count):
            w, h, cc, resv, planes, bc, size, offset = struct.unpack_from("<BBBBHHII", ico_bytes, 6 + i * 16)
            if size == 0 or offset > len(ico_bytes) or size > len(ico_bytes) - offset:
                kernel32.EndUpdateResourceW(h_update, True)
                sys.stderr.write(f"ICO frame {i} out of bounds\\n")
                return 1
            frame = ico_bytes[offset:offset + size]
            if len(frame) != size:
                kernel32.EndUpdateResourceW(h_update, True)
                sys.stderr.write(f"ICO frame {i} truncated\\n")
                return 1
            icon_id = i + 1
            grp.extend(struct.pack("<BBBBHHIH", w, h, cc, 0, planes or 1, bc or 32, size, icon_id))
            fbuf = ctypes.create_string_buffer(frame, len(frame))
            if not kernel32.UpdateResourceW(h_update, ctypes.c_void_p(3), ctypes.c_void_p(icon_id), 0, fbuf, len(frame)):
                err = ctypes.get_last_error()
                kernel32.EndUpdateResourceW(h_update, True)
                sys.stderr.write(f"UpdateResourceW(RT_ICON) failed: GetLastError={err}\\n")
                return 1

        grp_buf = ctypes.create_string_buffer(bytes(grp), len(grp))
        pname = ctypes.c_void_p(primary[1]) if primary[0] else ctypes.cast(ctypes.c_wchar_p(primary[1]), ctypes.c_void_p)
        if not kernel32.UpdateResourceW(h_update, ctypes.c_void_p(14), pname, 0, grp_buf, len(grp)):
            err = ctypes.get_last_error()
            kernel32.EndUpdateResourceW(h_update, True)
            sys.stderr.write(f"UpdateResourceW(RT_GROUP_ICON) failed: GetLastError={err}\\n")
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

export function writeFileAtomic(filePath, content, { mode } = {}) {
  const resolved = path.resolve(filePath);
  fs.mkdirSync(path.dirname(resolved), { recursive: true });
  const suffix = crypto.randomBytes(4).toString('hex');
  const tmpPath = `${resolved}.tmp.${process.pid}.${suffix}`;
  const data = Buffer.isBuffer(content) || content instanceof Uint8Array
    ? content
    : Buffer.from(String(content), 'utf8');
  fs.writeFileSync(tmpPath, data);
  if (mode !== undefined && process.platform !== 'win32') {
    fs.chmodSync(tmpPath, mode);
  }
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

export function generateSeaEntryCjs(bundleHash, version) {
  return `'use strict';
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const { createRequire } = require('node:module');
const os = require('node:os');
const path = require('node:path');
const sea = require('node:sea');
const zlib = require('node:zlib');

const BUNDLE_HASH = ${JSON.stringify(bundleHash)};
const APP_VERSION = ${JSON.stringify(version)};

const SLEEP_ARR = new Int32Array(new SharedArrayBuffer(4));

function safeWriteStdout(text) {
  try {
    if (process.stdout && !process.stdout.destroyed && process.stdout.writable) {
      process.stdout.write(text);
    }
  } catch (err) {
    if (!err || err.code !== 'EPIPE') throw err;
  }
}

if (process.stdout && typeof process.stdout.on === 'function') {
  process.stdout.on('error', (err) => {
    if (err && err.code === 'EPIPE') return;
    throw err;
  });
}

function filterLaunchServicesArgs(args) {
  if (process.platform !== 'darwin') return args;
  return args.filter((arg) => typeof arg === 'string' && !arg.startsWith('-psn_'));
}

function augmentMacOsGuiPath() {
  if (process.platform !== 'darwin') return process.env.PATH || '';
  const home = os.homedir();
  const extraDirs = [
    '/opt/homebrew/bin',
    '/opt/homebrew/sbin',
    '/usr/local/bin',
    '/opt/local/bin',
    path.join(home, '.local', 'bin'),
    path.join(home, '.npm-global', 'bin'),
    path.join(home, '.volta', 'bin'),
    path.join(home, '.bun', 'bin'),
    path.join(home, '.cargo', 'bin'),
    path.join(home, '.asdf', 'shims'),
    path.join(home, '.mise', 'shims'),
    '/Applications/Ollama.app/Contents/Resources',
  ];
  const rawExisting = (process.env.PATH || '').split(path.delimiter).filter(Boolean);
  const existing = [];
  const seen = new Set();
  for (const dir of rawExisting) {
    if (!seen.has(dir)) {
      existing.push(dir);
      seen.add(dir);
    }
  }
  for (const dir of extraDirs) {
    if (dir && !seen.has(dir) && fs.existsSync(dir)) {
      existing.push(dir);
      seen.add(dir);
    }
  }
  process.env.PATH = existing.join(path.delimiter);
  return process.env.PATH;
}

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
    const appRoots = ['/Applications', path.join(os.homedir(), 'Applications')];
    const macBrowsers = [
      { launcher: 'msedge', rel: path.join('Microsoft Edge.app', 'Contents', 'MacOS', 'Microsoft Edge') },
      { launcher: 'chrome', rel: path.join('Google Chrome.app', 'Contents', 'MacOS', 'Google Chrome') },
      { launcher: 'brave', rel: path.join('Brave Browser.app', 'Contents', 'MacOS', 'Brave Browser') },
      { launcher: 'chromium', rel: path.join('Chromium.app', 'Contents', 'MacOS', 'Chromium') },
    ];
    for (const root of appRoots) {
      for (const browser of macBrowsers) {
        const exe = path.join(root, browser.rel);
        if (fs.existsSync(exe) && spawnDetached(exe, ['--app=' + url, '--window-size=1400,920'])) {
          return { launcher: browser.launcher, executable: exe };
        }
      }
    }
    if (spawnDetached('open', [url])) return { launcher: 'open', executable: 'open' };
    return { launcher: 'none', executable: null };
  }

  if (spawnDetached('xdg-open', [url])) return { launcher: 'xdg-open', executable: 'xdg-open' };
  return { launcher: 'none', executable: null };
}

function importExtractedEsm(runtimeRoot, absPath) {
  const bridgePath = path.join(runtimeRoot, '.sea-esm-bridge.cjs');
  if (!fs.existsSync(bridgePath)) {
    writeAtomic(
      bridgePath,
      "'use strict';\\nconst { pathToFileURL } = require('node:url');\\nexports.loadEsm = (p) => import(pathToFileURL(p).href);\\n",
    );
  }
  const diskRequire = createRequire(path.join(runtimeRoot, 'package.json'));
  const bridge = diskRequire(bridgePath);
  return bridge.loadEsm(absPath);
}

async function runDesktopMode(runtimeRoot) {
  const { createStudioServer } = await importExtractedEsm(
    runtimeRoot,
    path.join(runtimeRoot, 'src', 'studio', 'server.mjs'),
  );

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

  safeWriteStdout('AreaChair Editorial Review Studio v' + APP_VERSION + '\\n');
  safeWriteStdout('URL: ' + handle.url + '\\n');
  safeWriteStdout('Security: 127.0.0.1 loopback only, strict CSP, ephemeral fragment token.\\n');

  const opened = openDesktopAppWindow(handle.url);
  if (opened.launcher !== 'none') {
    safeWriteStdout('Launched desktop app window via ' + opened.launcher + '. Press Ctrl+C to stop.\\n');
  } else {
    safeWriteStdout('Open the URL above in your browser. Press Ctrl+C to stop.\\n');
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
  if (process.platform === 'darwin') {
    augmentMacOsGuiPath();
  }
  const runtimeRoot = ensureRuntimeExtracted();
  const cliArgs = filterLaunchServicesArgs(process.argv.slice(2));

  if (cliArgs.length === 0) {
    await runDesktopMode(runtimeRoot);
    return;
  }

  const cliPath = path.join(runtimeRoot, 'bin', 'areachair.mjs');
  process.argv = [process.execPath, cliPath, ...cliArgs];
  await importExtractedEsm(runtimeRoot, cliPath);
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

function injectSeaBlobWindows(stagedExe, rawNodeExe, blobPath, buildDir, icoPath = null) {
  const hasIco = Boolean(icoPath && fs.existsSync(icoPath));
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
      const args = hasIco ? [stagedExe, blobPath, icoPath] : [stagedExe, blobPath];
      execFileSync(helperExe, args, {
        shell: false,
        windowsHide: true,
        stdio: 'pipe',
        timeout: 30_000,
      });
      return { injector: 'gcc-win32-UpdateResourceW', compiler: gcc, iconInjected: hasIco };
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
    const args = hasIco ? [pyScript, stagedExe, blobPath, icoPath] : [pyScript, stagedExe, blobPath];
    execFileSync(pyExe, args, {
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
    return { injector: 'python-ctypes-UpdateResourceW', runtime: pyExe, iconInjected: hasIco };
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
    return { injector: 'postject', iconInjected: false };
  }

  throw new Error(
    'Unable to inject NODE_SEA_BLOB into Windows PE executable: neither gcc, Python, nor postject was found on PATH.',
  );
}

function resolvePostjectBinary() {
  const envBin = (process.env.POSTJECT_BIN || '').trim();
  if (envBin) {
    if (!fs.existsSync(envBin)) {
      throw new Error(`POSTJECT_BIN points to a missing file: ${envBin}`);
    }
    const st = fs.statSync(envBin);
    if (!st.isFile()) {
      throw new Error(`POSTJECT_BIN is not a regular file: ${envBin}`);
    }
    if (process.platform !== 'win32') {
      fs.accessSync(envBin, fs.constants.X_OK);
    }
    return envBin;
  }
  const found = findWorkingExecutable(['postject'], ['--version'])
    || findWorkingExecutable(['postject'], ['--help']);
  if (found) return found;
  throw new Error(
    `Standalone SEA injection on ${process.platform} requires "postject". Set POSTJECT_BIN or install postject@1.0.0-alpha.6 into a temporary prefix (for example: npm --prefix "$TMPDIR/postject-tool" install --no-audit --no-fund postject@1.0.0-alpha.6).`,
  );
}

export function supportsBuiltInBuildSea(nodeVersion = process.versions.node) {
  const parts = String(nodeVersion || '').replace(/^v/i, '').split('.');
  const major = Number.parseInt(parts[0] || '0', 10);
  const minor = Number.parseInt(parts[1] || '0', 10);
  if (!Number.isFinite(major) || !Number.isFinite(minor)) return false;
  return major > 25 || (major === 25 && minor >= 5);
}

function signMacExecutable(stagedExe) {
  const identity = (process.env.APPLE_CODESIGN_IDENTITY || '-').trim() || '-';
  const entitlementsPath = path.join(REPO_ROOT, 'assets', 'macos-entitlements.plist');
  let signArgs;
  if (identity === '-') {
    signArgs = ['--force', '--sign', '-', stagedExe];
  } else {
    if (!fs.existsSync(entitlementsPath)) {
      throw new Error(`Missing macOS entitlements plist for Hardened Runtime signing: ${entitlementsPath}`);
    }
    signArgs = [
      '--force',
      '--options', 'runtime',
      '--timestamp',
      '--entitlements', entitlementsPath,
      '--sign', identity,
      stagedExe,
    ];
  }
  execFileSync('codesign', signArgs, {
    shell: false,
    stdio: 'pipe',
    timeout: 120_000,
  });

  execFileSync('codesign', ['--verify', '--strict', stagedExe], {
    shell: false,
    stdio: 'pipe',
    timeout: 60_000,
  });

  return identity;
}

function injectSeaBlobMacOS(stagedExe, rawNodeExe, blobPath) {
  fs.writeFileSync(stagedExe, rawNodeExe);
  execFileSync('codesign', ['--remove-signature', stagedExe], {
    shell: false,
    stdio: 'pipe',
    timeout: 60_000,
  });

  const postject = resolvePostjectBinary();
  const sentinelFuse = SEA_FUSE_PREFIX.slice(0, -1);
  execFileSync(
    postject,
    [
      stagedExe,
      'NODE_SEA_BLOB',
      blobPath,
      '--sentinel-fuse',
      sentinelFuse,
      '--macho-segment-name',
      'NODE_SEA',
    ],
    {
      shell: false,
      stdio: 'pipe',
      timeout: 120_000,
    },
  );

  const identity = signMacExecutable(stagedExe);
  return {
    injector: 'postject-macho-codesign',
    codesignIdentity: identity,
    signed: true,
  };
}

function injectSeaBlobLinux(stagedExe, rawNodeExe, blobPath) {
  const postject = resolvePostjectBinary();
  fs.writeFileSync(stagedExe, rawNodeExe);
  execFileSync(
    postject,
    [stagedExe, 'NODE_SEA_BLOB', blobPath, '--sentinel-fuse', SEA_FUSE_PREFIX.slice(0, -1)],
    {
      shell: false,
      stdio: 'pipe',
      timeout: 120_000,
    },
  );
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
  const version = String(pkg.version || '0.3.0');

  const buildDir = path.join(os.tmpdir(), `areachair-sea-build-${process.pid}`);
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
  const stagedExe = path.join(buildDir, process.platform === 'win32' ? 'AreaChair-staged.exe' : 'AreaChair-staged');
  const useBuiltInSea = process.platform !== 'win32' && supportsBuiltInBuildSea();

  fs.writeFileSync(entryPath, generateSeaEntryCjs(bundle.bundleHash, version), 'utf8');
  fs.writeFileSync(
    seaConfigPath,
    `${JSON.stringify({
      main: entryPath,
      output: useBuiltInSea ? stagedExe : blobPath,
      disableExperimentalSEAWarning: true,
      useSnapshot: false,
      useCodeCache: false,
      assets: {
        'bundle.zlib': bundlePath,
      },
    }, null, 2)}\n`,
    'utf8',
  );

  let injection;
  if (useBuiltInSea) {
    // 3-4. Node >= 25.5 built-in --build-sea (LIEF native injection; avoids postject & Node 24 darwin-x64 Mach-O TLS issue)
    execFileSync(process.execPath, ['--build-sea', seaConfigPath], {
      shell: false,
      stdio: 'pipe',
      timeout: 120_000,
    });
    if (!fs.existsSync(stagedExe)) {
      throw new Error(`Built-in --build-sea did not produce ${stagedExe}`);
    }
    if (process.platform === 'darwin') {
      const identity = signMacExecutable(stagedExe);
      injection = {
        injector: 'node-build-sea-codesign',
        codesignIdentity: identity,
        signed: true,
      };
    } else {
      injection = { injector: 'node-build-sea' };
    }
  } else {
    // 3. Build SEA preparation blob via Node 22/24 --experimental-sea-config
    execFileSync(process.execPath, ['--experimental-sea-config', seaConfigPath], {
      shell: false,
      windowsHide: true,
      stdio: 'pipe',
      timeout: 60_000,
    });

    if (!fs.existsSync(blobPath)) {
      throw new Error(`SEA blob was not generated at ${blobPath}`);
    }

    // 4. Copy Node binary, flip NODE_SEA_FUSE sentinel, inject NODE_SEA_BLOB (and custom .ico on Windows)
    const rawNodeExe = fs.readFileSync(process.execPath);
    const icoPath = path.join(REPO_ROOT, 'assets', 'areachair.ico');

    injection = process.platform === 'win32'
      ? injectSeaBlobWindows(stagedExe, rawNodeExe, blobPath, buildDir, icoPath)
      : process.platform === 'darwin'
        ? injectSeaBlobMacOS(stagedExe, rawNodeExe, blobPath)
        : injectSeaBlobLinux(stagedExe, rawNodeExe, blobPath);
  }

  if (process.platform !== 'win32') {
    fs.chmodSync(stagedExe, 0o755);
  }

  // Write final deliverable atomically to dist/AreaChair.exe (or --out)
  const finalBytes = fs.readFileSync(stagedExe);
  const finalExePath = writeFileAtomic(
    opts.out,
    finalBytes,
    process.platform !== 'win32' ? { mode: 0o755 } : undefined,
  );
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
    process.stdout.write(`[build-exe] Injector: ${injection.injector}${injection.iconInjected ? ' (+ custom icon)' : ''}\n`);
    if (opts.skipVerify) {
      process.stdout.write('[build-exe] Verification: SKIPPED (--skip-verify)\n');
    } else {
      process.stdout.write(`[build-exe] Verified: ${verification.versionOut} | doctor OK (${verification.doctorVenueCount} venues) | agents OK\n`);
    }
  }
}

function isDirectCliInvocation(metaUrl) {
  if (!process.argv[1]) return false;
  const realpathFn = typeof fs.realpathSync.native === 'function' ? fs.realpathSync.native : fs.realpathSync;
  try {
    return realpathFn(fileURLToPath(metaUrl)) === realpathFn(path.resolve(process.argv[1]));
  } catch {
    return metaUrl === pathToFileURL(path.resolve(process.argv[1])).href;
  }
}

if (isDirectCliInvocation(import.meta.url)) {
  try {
    main();
  } catch (err) {
    process.stderr.write(`[build-exe] FAIL: ${err && err.stack ? err.stack : String(err)}\n`);
    process.exit(1);
  }
}
