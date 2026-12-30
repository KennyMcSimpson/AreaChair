#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const EXCLUDED_DIRS = new Set([
  '.git',
  'node_modules',
  'research-staging',
  'dist',
  '.local-data',
]);

// Bilingual (EN/zh-CN) packaging files: UI i18n plus the bilingual front-door
// docs and manifests. Everything else stays CJK-free.
const CJK_ALLOWLIST_FILES = new Set([
  'src/ui/i18n.js',
  'README.md',
  'README.zh-CN.md',
  'docs/RE-REVIEW.md',
  'skills/areachair-rereview/SKILL.md',
  'package.json',
  'plugin.json',
  '.claude-plugin/plugin.json',
  '.claude-plugin/marketplace.json',
  'llms.txt',
]);

const EXCLUDED_FILES = new Set([
  '.local-config.json',
  '.DS_Store',
  'Thumbs.db',
  'Desktop.ini',
]);

const TEXT_EXTENSIONS = new Set([
  '.mjs', '.js', '.cjs', '.json', '.jsonl', '.yaml', '.yml',
  '.md', '.txt', '.svg', '.html', '.css', '.sh', '.cmd',
  '.gitignore', '.gitattributes',
]);

const TEXT_BASENAMES = new Set([
  'LICENSE',
  '.gitignore',
  '.gitattributes',
]);

const ALLOWED_PLUGIN_JSON_KEYS = new Set([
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

// CJK Unified Ideographs, Extensions, Compatibility Ideographs, CJK Symbols & Punctuation, Halfwidth/Fullwidth
const CJK_RE = /[\u3000-\u303F\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF\uFF00-\uFFEF]/;

// Personal developer paths and internal ecosystem references (constructed dynamically so this script stays clean)
const DEV_USER = 'Ken' + 'ny';
const ECO_ROOT = 'Eco' + 'system';
const PERSONAL_PATH_PATTERNS = [
  { label: 'windows_dev_home', re: new RegExp(`C:[\\\\/]Users[\\\\/]${DEV_USER}`, 'i') },
  { label: 'posix_dev_home', re: new RegExp(`/(?:Users|home)/${DEV_USER}\\b`, 'i') },
  { label: 'local_ecosystem_path', re: new RegExp(`[DE]:[\\\\/]${ECO_ROOT}`, 'i') },
  { label: 'internal_private_handle', re: new RegExp(`private-${DEV_USER.toLowerCase()}`, 'i') },
  { label: 'absolute_windows_users_literal', re: /C:\\Users\\[A-Za-z0-9._-]+\\/ },
  { label: 'absolute_macos_users_literal', re: /\/Users\/[A-Za-z0-9._-]+\// },
];

// Credential & API key patterns
const SECRET_PATTERNS = [
  { label: 'anthropic_key', re: new RegExp('sk-' + 'ant-[A-Za-z0-9_-]{20,}') },
  { label: 'openai_proj_key', re: new RegExp('sk-' + 'proj-[A-Za-z0-9_-]{20,}') },
  { label: 'openai_legacy_key', re: new RegExp('\\bsk-' + '[A-Za-z0-9]{32,}\\b') },
  { label: 'google_api_key', re: new RegExp('\\bAI' + 'za[0-9A-Za-z_-]{35}\\b') },
  { label: 'github_pat', re: new RegExp('\\b(?:ghp_|github_pat_)[0-9A-Za-z_]{20,}\\b') },
  { label: 'aws_access_key', re: new RegExp('\\bAK' + 'IA[0-9A-Z]{16}\\b') },
  { label: 'slack_token', re: new RegExp('\\bxox' + '[baprs]-[0-9A-Za-z-]{15,}\\b') },
  { label: 'private_key_block', re: new RegExp('-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----') },
];

// Production security bans
const DELETE_API_RE = /\b(?:rm|rmSync|unlink|unlinkSync|rmdir|rmdirSync)\s*\(/;
const UNSAFE_DOM_RE = /\b(?:innerHTML|outerHTML|insertAdjacentHTML|document\.write)\b/;
const SHELL_TRUE_RE = /\bshell\s*:\s*true\b/;

function walkFiles(dirPath, out = []) {
  const entries = fs.readdirSync(dirPath, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.isDirectory()) {
      if (EXCLUDED_DIRS.has(entry.name)) continue;
      walkFiles(path.join(dirPath, entry.name), out);
    } else if (entry.isFile()) {
      if (EXCLUDED_FILES.has(entry.name)) continue;
      out.push(path.join(dirPath, entry.name));
    }
  }
  return out;
}

function isTextFile(filePath) {
  const base = path.basename(filePath);
  if (TEXT_BASENAMES.has(base)) return true;
  const ext = path.extname(base).toLowerCase();
  return TEXT_EXTENSIONS.has(ext);
}

function toRelPosix(absPath) {
  return path.relative(ROOT_DIR, absPath).split(path.sep).join('/');
}

function findLineNumber(text, index) {
  if (index <= 0) return 1;
  let line = 1;
  for (let i = 0; i < index && i < text.length; i += 1) {
    if (text.charCodeAt(i) === 10) line += 1;
  }
  return line;
}

function stripJsCommentsPreserveLines(source) {
  let out = '';
  let i = 0;
  let inSingle = false;
  let inDouble = false;
  let inTemplate = false;
  let escaped = false;
  let lastNonWs = '';

  const REGEX_PRECEDERS = new Set(['', '=', '(', ',', ':', '[', '!', '&', '|', '?', ';', '{', '}', '\n']);

  while (i < source.length) {
    const ch = source[i];
    const next = source[i + 1];

    if (inSingle || inDouble || inTemplate) {
      out += ch;
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (inSingle && ch === "'") {
        inSingle = false;
        lastNonWs = "'";
      } else if (inDouble && ch === '"') {
        inDouble = false;
        lastNonWs = '"';
      } else if (inTemplate && ch === '`') {
        inTemplate = false;
        lastNonWs = '`';
      }
      i += 1;
      continue;
    }

    if (ch === '/' && next === '/') {
      while (i < source.length && source[i] !== '\n') {
        out += ' ';
        i += 1;
      }
      continue;
    }
    if (ch === '/' && next === '*') {
      out += '  ';
      i += 2;
      while (i < source.length && !(source[i] === '*' && source[i + 1] === '/')) {
        out += source[i] === '\n' ? '\n' : ' ';
        i += 1;
      }
      if (i + 1 < source.length) {
        out += '  ';
        i += 2;
      }
      continue;
    }
    if (ch === '/' && REGEX_PRECEDERS.has(lastNonWs)) {
      // Skip JS regex literal including [...] character classes
      out += ch;
      i += 1;
      let inClass = false;
      let reEscaped = false;
      while (i < source.length && source[i] !== '\n') {
        const rc = source[i];
        out += rc;
        i += 1;
        if (reEscaped) {
          reEscaped = false;
        } else if (rc === '\\') {
          reEscaped = true;
        } else if (rc === '[') {
          inClass = true;
        } else if (rc === ']') {
          inClass = false;
        } else if (rc === '/' && !inClass) {
          break;
        }
      }
      lastNonWs = '/';
      continue;
    }

    if (ch === "'") inSingle = true;
    else if (ch === '"') inDouble = true;
    else if (ch === '`') inTemplate = true;
    else if (!/[ \t\r]/.test(ch)) lastNonWs = ch;

    out += ch;
    i += 1;
  }
  return out;
}

function main() {
  const allFiles = walkFiles(ROOT_DIR).sort();
  const textFiles = allFiles.filter(isTextFile);
  const mjsFiles = allFiles.filter((f) => f.endsWith('.mjs'));
  const failures = [];

  const fail = (check, relPath, detail) => {
    failures.push({ check, file: relPath, detail });
  };

  // 1. Per-file hygiene & security checks
  for (const absPath of textFiles) {
    const rel = toRelPosix(absPath);
    const buf = fs.readFileSync(absPath);

    // (b) Zero UTF-8 BOM
    if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) {
      fail('NO_UTF8_BOM', rel, 'File starts with UTF-8 BOM (EF BB BF).');
    }

    const text = buf.toString('utf8');

    // (c) Zero CRLF (except Windows .cmd scripts)
    if (!rel.endsWith('.cmd') && text.includes('\r\n')) {
      const line = findLineNumber(text, text.indexOf('\r\n'));
      fail('NO_CRLF', rel, `CRLF line ending detected at line ${line}.`);
    }

    // (a) Zero CJK characters anywhere (except explicit UI localization allowlist)
    if (!CJK_ALLOWLIST_FILES.has(rel)) {
      const cjkMatch = CJK_RE.exec(text);
      if (cjkMatch) {
        const line = findLineNumber(text, cjkMatch.index);
        const cp = 'U+' + cjkMatch[0].codePointAt(0).toString(16).toUpperCase().padStart(4, '0');
        fail('ZERO_CJK', rel, `CJK/fullwidth character ${cp} detected at line ${line}.`);
      }
    }

    // (d) Zero personal paths & API keys
    // Allow generic synthetic placeholder paths inside test/ and pattern-matching files like redact.mjs / code-leak-scan.mjs / path-safety.mjs
    const isPatternOrTest = rel.startsWith('test/')
      || rel === 'src/core/redact.mjs'
      || rel === 'src/core/path-safety.mjs'
      || rel === 'src/tier0/code-leak-scan.mjs'
      || rel === 'src/tier0/preflight.mjs';

    for (const pat of PERSONAL_PATH_PATTERNS) {
      if (isPatternOrTest && (pat.label === 'absolute_windows_users_literal' || pat.label === 'absolute_macos_users_literal')) {
        continue;
      }
      const m = pat.re.exec(text);
      if (m) {
        const line = findLineNumber(text, m.index);
        fail('NO_PERSONAL_PATH', rel, `Matched ${pat.label} at line ${line}.`);
      }
    }

    if (rel !== 'scripts/public-scan.mjs') {
      for (const pat of SECRET_PATTERNS) {
        const m = pat.re.exec(text);
        if (m) {
          const line = findLineNumber(text, m.index);
          fail('NO_SECRETS', rel, `Possible secret (${pat.label}) detected at line ${line}.`);
        }
      }
    }

    const isJsLike = rel.endsWith('.mjs') || rel.endsWith('.js') || rel.endsWith('.cjs');
    const codeOnly = isJsLike ? stripJsCommentsPreserveLines(text) : text;

    // (e) Zero delete API calls in bin/ and src/
    if (rel.startsWith('bin/') || rel.startsWith('src/')) {
      const delMatch = DELETE_API_RE.exec(codeOnly);
      if (delMatch) {
        const line = findLineNumber(codeOnly, delMatch.index);
        fail('ZERO_DELETE_API', rel, `Forbidden delete API "${delMatch[0]}" at line ${line}.`);
      }
    }

    // (f) Zero innerHTML/outerHTML/insertAdjacentHTML/document.write in src/ui/
    if (rel.startsWith('src/ui/')) {
      const domMatch = UNSAFE_DOM_RE.exec(codeOnly);
      if (domMatch) {
        const line = findLineNumber(codeOnly, domMatch.index);
        fail('ZERO_UNSAFE_DOM', rel, `Forbidden DOM sink "${domMatch[0]}" at line ${line}.`);
      }
    }

    // (g) Zero shell: true in bin/, src/, scripts/
    if (rel.startsWith('bin/') || rel.startsWith('src/') || rel.startsWith('scripts/')) {
      if (rel !== 'scripts/public-scan.mjs') {
        const shMatch = SHELL_TRUE_RE.exec(codeOnly);
        if (shMatch) {
          const line = findLineNumber(codeOnly, shMatch.index);
          fail('ZERO_SHELL_TRUE', rel, `Forbidden "${shMatch[0]}" at line ${line}.`);
        }
      }
    }
  }

  // (h) plugin.json strict 10-key whitelist & suggestedPrompts.length <= 3
  const pluginJsonPath = path.join(ROOT_DIR, 'plugin.json');
  if (!fs.existsSync(pluginJsonPath)) {
    fail('PLUGIN_JSON_EXISTS', 'plugin.json', 'Missing root plugin.json manifest.');
  } else {
    try {
      const pluginData = JSON.parse(fs.readFileSync(pluginJsonPath, 'utf8'));
      const keys = Object.keys(pluginData);
      for (const k of keys) {
        if (!ALLOWED_PLUGIN_JSON_KEYS.has(k)) {
          fail('PLUGIN_JSON_WHITELIST', 'plugin.json', `Disallowed top-level key "${k}" (must be within strict 10-key whitelist).`);
        }
      }
      if (!pluginData.name || !pluginData.displayName || !pluginData.description || !pluginData.version) {
        fail('PLUGIN_JSON_REQUIRED', 'plugin.json', 'Missing one of required fields: name, displayName, description, version.');
      }
      if (Array.isArray(pluginData.suggestedPrompts) && pluginData.suggestedPrompts.length > 3) {
        fail('PLUGIN_JSON_PROMPTS', 'plugin.json', `suggestedPrompts has ${pluginData.suggestedPrompts.length} entries (max 3).`);
      }
    } catch (err) {
      fail('PLUGIN_JSON_PARSE', 'plugin.json', `Invalid JSON: ${err.message}`);
    }
  }

  // (i) node --check on every .mjs file
  let syntaxChecked = 0;
  for (const absPath of mjsFiles) {
    const rel = toRelPosix(absPath);
    try {
      execFileSync(process.execPath, ['--check', absPath], {
        stdio: 'pipe',
        shell: false,
        windowsHide: true,
      });
      syntaxChecked += 1;
    } catch (err) {
      const stderr = err.stderr ? err.stderr.toString('utf8').trim() : err.message;
      fail('NODE_SYNTAX_CHECK', rel, stderr.slice(0, 300));
    }
  }

  const summary = {
    ok: failures.length === 0,
    filesScanned: textFiles.length,
    mjsSyntaxChecked: syntaxChecked,
    failureCount: failures.length,
    failures,
  };

  if (process.argv.includes('--json')) {
    console.log(JSON.stringify(summary, null, 2));
  } else {
    console.log(`[public-scan] Scanned ${textFiles.length} text files, syntax-checked ${syntaxChecked} .mjs files.`);
    if (failures.length === 0) {
      console.log('[public-scan] PASS — 0 CJK (outside bilingual i18n allowlist), 0 BOM, 0 CRLF, 0 personal paths/secrets, 0 delete APIs, 0 unsafe DOM sinks, 0 shell:true, plugin.json valid.');
    } else {
      console.error(`[public-scan] FAIL — ${failures.length} violation(s):`);
      for (const f of failures) {
        console.error(`  - [${f.check}] ${f.file}: ${f.detail}`);
      }
    }
  }

  process.exit(failures.length === 0 ? 0 : 1);
}

main();
