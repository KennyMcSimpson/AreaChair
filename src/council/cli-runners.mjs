import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { assertSafePath, resolveSafeSubpath } from '../core/path-safety.mjs';
import { redactSecrets } from '../core/redact.mjs';

const MAX_SHIM_BYTES = 16 * 1024;
const MAX_STDOUT_BYTES = 2 * 1024 * 1024;
const MAX_STDERR_BYTES = 256 * 1024;
const RUNAWAY_STDOUT_KILL_BYTES = MAX_STDOUT_BYTES * 4;
const DEFAULT_CLI_TIMEOUT_MS = 120_000;
const DEFAULT_OLLAMA_TIMEOUT_MS = 1200;

const SAFE_MODEL_TOKEN_RE = /^[A-Za-z0-9][A-Za-z0-9._:/@-]{0,119}$/;
const UNSAFE_SHIM_REL_RE = /[%!&|;`$^*?<>"]/;
const FORBIDDEN_PROTO_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

const BASE_ALLOWED_ENV_KEYS = Object.freeze([
  'PATH',
  'HOME',
  'USER',
  'LOGNAME',
  'LANG',
  'LC_ALL',
  'LC_CTYPE',
  'TERM',
  'TZ',
  'TMPDIR',
  'TMP',
  'TEMP',
  'NO_COLOR',
  'NODE_EXTRA_CA_CERTS',
  'SSL_CERT_FILE',
  'SSL_CERT_DIR',
  'HTTP_PROXY',
  'HTTPS_PROXY',
  'NO_PROXY',
  'SYSTEMROOT',
  'COMSPEC',
  'WINDIR',
  'PATHEXT',
  'USERPROFILE',
  'HOMEDRIVE',
  'HOMEPATH',
  'APPDATA',
  'LOCALAPPDATA',
  'PROGRAMDATA',
  'NUMBER_OF_PROCESSORS',
  'OS',
  'PROCESSOR_ARCHITECTURE',
  'XDG_CONFIG_HOME',
  'XDG_CACHE_HOME',
  'XDG_DATA_HOME',
]);

export const LOCAL_CLI_SPECS = Object.freeze({
  'claude-code': Object.freeze({
    id: 'claude-code',
    label: 'Claude Code',
    group: 'international',
    kind: 'cli',
    candidates: Object.freeze(['claude']),
    args: Object.freeze(['-p', '--output-format', 'text']),
    modelFlag: '--model',
    stdinPacket: true,
    allowedEnvKeys: Object.freeze(['ANTHROPIC_API_KEY', 'CLAUDE_CONFIG_DIR']),
  }),
  codex: Object.freeze({
    id: 'codex',
    label: 'Codex CLI',
    group: 'international',
    kind: 'cli',
    candidates: Object.freeze(['codex']),
    args: Object.freeze(['exec', '--sandbox', 'read-only', '-']),
    modelFlag: '-m',
    stdinPacket: true,
    allowedEnvKeys: Object.freeze(['OPENAI_API_KEY', 'CODEX_HOME']),
  }),
  gemini: Object.freeze({
    id: 'gemini',
    label: 'Gemini CLI',
    group: 'international',
    kind: 'cli',
    candidates: Object.freeze(['gemini']),
    args: Object.freeze(['-p', '']),
    modelFlag: '-m',
    stdinPacket: true,
    allowedEnvKeys: Object.freeze(['GEMINI_API_KEY', 'GOOGLE_API_KEY']),
  }),
  cursor: Object.freeze({
    id: 'cursor',
    label: 'Cursor Agent',
    group: 'international',
    kind: 'cli',
    candidates: Object.freeze(['cursor-agent']),
    args: Object.freeze(['--print']),
    modelFlag: '--model',
    stdinPacket: true,
    allowedEnvKeys: Object.freeze(['CURSOR_API_KEY']),
  }),
  kimi: Object.freeze({
    id: 'kimi',
    label: 'Kimi Code CLI',
    group: 'china',
    kind: 'cli',
    candidates: Object.freeze(['kimi']),
    args: Object.freeze(['--print']),
    modelFlag: '-m',
    stdinPacket: true,
    allowedEnvKeys: Object.freeze(['MOONSHOT_API_KEY', 'KIMI_API_KEY']),
  }),
  qwen: Object.freeze({
    id: 'qwen',
    label: 'Qwen Code CLI',
    group: 'china',
    kind: 'cli',
    candidates: Object.freeze(['qwen']),
    args: Object.freeze(['-p', '']),
    modelFlag: '-m',
    stdinPacket: true,
    allowedEnvKeys: Object.freeze(['DASHSCOPE_API_KEY', 'OPENAI_API_KEY', 'OPENAI_BASE_URL']),
  }),
  iflow: Object.freeze({
    id: 'iflow',
    label: 'iFlow CLI',
    group: 'china',
    kind: 'cli',
    candidates: Object.freeze(['iflow']),
    args: Object.freeze(['-p']),
    modelFlag: '-m',
    stdinPacket: true,
    allowedEnvKeys: Object.freeze(['IFLOW_API_KEY', 'DASHSCOPE_API_KEY', 'OPENAI_API_KEY']),
  }),
  codebuddy: Object.freeze({
    id: 'codebuddy',
    label: 'CodeBuddy CLI',
    group: 'china',
    kind: 'cli',
    candidates: Object.freeze(['codebuddy']),
    args: Object.freeze(['-p']),
    modelFlag: '-m',
    stdinPacket: true,
    allowedEnvKeys: Object.freeze(['CODEBUDDY_API_KEY', 'TENCENT_API_KEY']),
  }),
  opencode: Object.freeze({
    id: 'opencode',
    label: 'OpenCode',
    group: 'universal',
    kind: 'cli',
    candidates: Object.freeze(['opencode']),
    args: Object.freeze(['run']),
    modelFlag: '-m',
    stdinPacket: true,
    allowedEnvKeys: Object.freeze([
      'OPENAI_API_KEY',
      'ANTHROPIC_API_KEY',
      'DEEPSEEK_API_KEY',
      'OPENROUTER_API_KEY',
      'DASHSCOPE_API_KEY',
      'MOONSHOT_API_KEY',
      'ZHIPU_API_KEY',
    ]),
  }),
  aider: Object.freeze({
    id: 'aider',
    label: 'Aider',
    group: 'universal',
    kind: 'cli',
    candidates: Object.freeze(['aider']),
    args: Object.freeze(['--no-git', '--yes', '--no-auto-commits', '--message-file', '-']),
    modelFlag: '--model',
    stdinPacket: true,
    allowedEnvKeys: Object.freeze([
      'OPENAI_API_KEY',
      'ANTHROPIC_API_KEY',
      'DEEPSEEK_API_KEY',
      'GEMINI_API_KEY',
      'OPENROUTER_API_KEY',
    ]),
  }),
  ollama: Object.freeze({
    id: 'ollama',
    label: 'Ollama Local',
    group: 'universal',
    kind: 'ollama-http',
    candidates: Object.freeze(['ollama']),
    args: Object.freeze([]),
    modelFlag: null,
    stdinPacket: false,
    allowedEnvKeys: Object.freeze(['OLLAMA_HOST']),
  }),
  custom: Object.freeze({
    id: 'custom',
    label: 'Custom Local CLI',
    group: 'universal',
    kind: 'cli',
    candidates: Object.freeze([]),
    args: Object.freeze([]),
    modelFlag: null,
    stdinPacket: true,
    requiresCustomBinary: true,
    allowedEnvKeys: Object.freeze([
      'OPENAI_API_KEY',
      'OPENAI_BASE_URL',
      'ANTHROPIC_API_KEY',
      'ANTHROPIC_BASE_URL',
      'GEMINI_API_KEY',
      'DEEPSEEK_API_KEY',
      'DASHSCOPE_API_KEY',
      'MOONSHOT_API_KEY',
      'KIMI_API_KEY',
      'ZHIPU_API_KEY',
      'MINIMAX_API_KEY',
      'ARK_API_KEY',
      'SILICONFLOW_API_KEY',
      'IFLOW_API_KEY',
      'CODEBUDDY_API_KEY',
      'TENCENT_API_KEY',
      'OPENROUTER_API_KEY',
    ]),
  }),
});

function makeCliError(code, message, exitCode = 2) {
  const err = new Error(message);
  err.code = code;
  err.exitCode = exitCode;
  return err;
}

function isRegularFileSafe(filePath) {
  try {
    const stat = fs.statSync(filePath);
    if (!stat.isFile()) return false;
    if (process.platform !== 'win32') {
      try {
        fs.accessSync(filePath, fs.constants.X_OK);
      } catch {
        return false;
      }
    }
    return true;
  } catch {
    return false;
  }
}

function isReadableRegularFile(filePath) {
  try {
    return fs.statSync(filePath).isFile();
  } catch {
    return false;
  }
}

/**
 * Safely parses a Windows npm `.cmd` shim (<= 16 KiB) and resolves its Node entrypoint
 * strictly within the shim directory via `resolveSafeSubpath`.
 * Returns `{ executable: process.execPath, scriptPath }` or `null` if unsafe or not a Node shim.
 */
export function parseNpmCmdShim(cmdFilePath) {
  if (typeof cmdFilePath !== 'string' || !cmdFilePath.trim()) {
    return null;
  }
  try {
    assertSafePath(cmdFilePath);
  } catch {
    return null;
  }

  let stat;
  try {
    stat = fs.statSync(cmdFilePath);
  } catch {
    return null;
  }
  if (!stat.isFile() || stat.size <= 0 || stat.size > MAX_SHIM_BYTES) {
    return null;
  }

  let content;
  try {
    content = fs.readFileSync(cmdFilePath, 'utf8');
  } catch {
    return null;
  }

  if (!/\bnode(?:\.exe)?\b|%_prog%|%NODE_EXE%/i.test(content)) {
    return null;
  }

  const shimDir = path.dirname(path.resolve(cmdFilePath));
  const patterns = [
    /"(?:%dp0%|%~dp0%?)[\\/]?([^"'\r\n]+?\.(?:js|mjs|cjs))"/gi,
    /(?:%dp0%|%~dp0%?)[\\/]?([^\s"'\r\n]+?\.(?:js|mjs|cjs))/gi,
  ];

  for (const re of patterns) {
    for (const match of content.matchAll(re)) {
      const rel = String(match[1] || '').trim();
      if (!rel || rel.startsWith('/') || rel.startsWith('\\') || UNSAFE_SHIM_REL_RE.test(rel)) {
        continue;
      }
      const normalizedRel = rel.replace(/\\/g, '/');
      if (normalizedRel.startsWith('/') || normalizedRel.includes(':')) {
        continue;
      }
      let scriptPath;
      try {
        scriptPath = resolveSafeSubpath(shimDir, normalizedRel);
      } catch {
        return null;
      }
      if (!/\.(?:js|mjs|cjs)$/i.test(scriptPath)) {
        continue;
      }
      if (!isReadableRegularFile(scriptPath)) {
        continue;
      }
      return {
        executable: process.execPath,
        scriptPath,
      };
    }
  }

  return null;
}

function parseNodeSemver(name) {
  const m = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(String(name || '').trim());
  if (!m) return null;
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

/**
 * Returns existing standard macOS tool directories that GUI-launched Finder/LaunchServices
 * processes often omit from PATH, including Homebrew, MacPorts, Ollama.app, common JS/Rust
 * shims, and the latest 3 installed NVM Node.js version bin directories.
 */
export function getMacOsExtraSearchDirs(home = os.homedir(), fsImpl = fs) {
  const isDir = (dirPath) => {
    try {
      return Boolean(fsImpl.statSync(dirPath).isDirectory());
    } catch {
      return false;
    }
  };

  const candidates = [
    '/opt/homebrew/bin',
    '/opt/homebrew/sbin',
    '/usr/local/bin',
    '/opt/local/bin',
    '/Applications/Ollama.app/Contents/Resources',
  ];

  if (typeof home === 'string' && home.trim().length > 0) {
    candidates.push(
      path.join(home, '.npm-global', 'bin'),
      path.join(home, '.volta', 'bin'),
      path.join(home, '.bun', 'bin'),
      path.join(home, '.cargo', 'bin'),
      path.join(home, '.asdf', 'shims'),
      path.join(home, '.mise', 'shims'),
    );

    const nvmNodeDir = path.join(home, '.nvm', 'versions', 'node');
    if (isDir(nvmNodeDir)) {
      let entries = [];
      try {
        entries = fsImpl.readdirSync(nvmNodeDir);
      } catch {
        entries = [];
      }
      const parsedVersions = [];
      for (const entry of entries) {
        const name = typeof entry === 'string' ? entry : entry?.name;
        const ver = parseNodeSemver(name);
        if (ver) {
          parsedVersions.push({ name, ver });
        }
      }
      parsedVersions.sort((a, b) => (
        (b.ver[0] - a.ver[0])
        || (b.ver[1] - a.ver[1])
        || (b.ver[2] - a.ver[2])
      ));
      let added = 0;
      for (const item of parsedVersions) {
        if (added >= 3) break;
        const binDir = path.join(nvmNodeDir, item.name, 'bin');
        if (isDir(binDir)) {
          candidates.push(binDir);
          added += 1;
        }
      }
    }
  }

  const seen = new Set();
  const dirs = [];
  for (const dir of candidates) {
    if (seen.has(dir)) continue;
    seen.add(dir);
    if (isDir(dir)) {
      dirs.push(dir);
    }
  }
  return dirs;
}

export function collectSearchDirectories(extraDirs = []) {
  const rawDirs = [];

  const envPath = process.env.PATH || process.env.Path || '';
  if (envPath) {
    for (const entry of envPath.split(path.delimiter)) {
      const cleaned = entry.trim().replace(/^"(.*)"$/, '$1');
      if (cleaned) rawDirs.push(cleaned);
    }
  }

  const home = os.homedir();
  if (home) {
    rawDirs.push(path.join(home, '.local', 'bin'));
    rawDirs.push(path.join(home, '.claude', 'local'));
    rawDirs.push(path.join(home, '.codex', '.sandbox-bin'));
  }
  if (process.env.APPDATA) {
    rawDirs.push(path.join(process.env.APPDATA, 'npm'));
  }
  if (process.env.LOCALAPPDATA) {
    rawDirs.push(path.join(process.env.LOCALAPPDATA, 'Programs'));
    rawDirs.push(path.join(process.env.LOCALAPPDATA, 'Programs', 'Ollama'));
  }
  if (process.env.CODEX_HOME) {
    rawDirs.push(path.join(process.env.CODEX_HOME, '.sandbox-bin'));
  }
  if (process.platform === 'darwin') {
    rawDirs.push(...getMacOsExtraSearchDirs(home, fs));
  } else if (process.platform !== 'win32') {
    rawDirs.push('/opt/homebrew/bin');
    rawDirs.push('/usr/local/bin');
  }

  if (Array.isArray(extraDirs)) {
    for (const dir of extraDirs) {
      if (typeof dir === 'string' && dir.trim()) {
        assertSafePath(dir.trim());
        rawDirs.push(dir.trim());
      }
    }
  }

  const seen = new Set();
  const dirs = [];
  for (const dir of rawDirs) {
    const resolved = path.resolve(dir);
    const key = process.platform === 'win32' ? resolved.toLowerCase() : resolved;
    if (seen.has(key)) continue;
    seen.add(key);
    try {
      if (fs.statSync(resolved).isDirectory()) {
        dirs.push(resolved);
      }
    } catch {
      // Ignore missing or inaccessible directories
    }
  }
  return dirs;
}

function resolveBinaryFile(filePath, { requireRegular = true } = {}) {
  assertSafePath(filePath);
  const abs = path.resolve(filePath);
  const ext = path.extname(abs).toLowerCase();

  if (ext === '.cmd') {
    const parsed = parseNpmCmdShim(abs);
    if (!parsed) return null;
    return {
      executable: parsed.executable,
      scriptPath: parsed.scriptPath,
      shimPath: abs,
      resolution: 'npm-shim',
    };
  }

  if (ext === '.bat' || ext === '.ps1' || ext === '.vbs') {
    return null;
  }

  if (ext === '.js' || ext === '.mjs' || ext === '.cjs') {
    if (!isReadableRegularFile(abs)) return null;
    return {
      executable: process.execPath,
      scriptPath: abs,
      shimPath: null,
      resolution: 'node-script',
    };
  }

  if (requireRegular && !isRegularFileSafe(abs)) {
    return null;
  }
  return {
    executable: abs,
    scriptPath: null,
    shimPath: null,
    resolution: 'native',
  };
}

function findCandidateInDirs(candidates, dirs) {
  const isWin = process.platform === 'win32';
  for (const dir of dirs) {
    for (const name of candidates) {
      if (isWin) {
        const exePath = path.join(dir, `${name}.exe`);
        if (isReadableRegularFile(exePath)) {
          return {
            executable: exePath,
            scriptPath: null,
            shimPath: null,
            resolution: 'native',
          };
        }
        const cmdPath = path.join(dir, `${name}.cmd`);
        if (isReadableRegularFile(cmdPath)) {
          const parsed = parseNpmCmdShim(cmdPath);
          if (parsed) {
            return {
              executable: parsed.executable,
              scriptPath: parsed.scriptPath,
              shimPath: cmdPath,
              resolution: 'npm-shim',
            };
          }
        }
      } else {
        const binPath = path.join(dir, name);
        if (isRegularFileSafe(binPath)) {
          return {
            executable: binPath,
            scriptPath: null,
            shimPath: null,
            resolution: 'native',
          };
        }
      }
    }
  }
  return null;
}

function validateOllamaUrl(rawUrl) {
  const fallback = 'http://127.0.0.1:11434';
  const input = typeof rawUrl === 'string' && rawUrl.trim() ? rawUrl.trim() : fallback;
  let parsed;
  try {
    parsed = new URL(input);
  } catch {
    return fallback;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return fallback;
  }
  return parsed.toString().replace(/\/+$/, '');
}

async function probeOllamaTags(timeoutMs = DEFAULT_OLLAMA_TIMEOUT_MS, baseUrl = undefined) {
  const safeBase = validateOllamaUrl(baseUrl || process.env.OLLAMA_HOST || 'http://127.0.0.1:11434');
  const started = Date.now();
  try {
    const res = await fetch(`${safeBase}/api/tags`, {
      method: 'GET',
      signal: AbortSignal.timeout(Math.max(200, Number(timeoutMs) || DEFAULT_OLLAMA_TIMEOUT_MS)),
    });
    const latencyMs = Date.now() - started;
    if (!res.ok) {
      return { reachable: false, models: [], latencyMs, baseUrl: safeBase };
    }
    const payload = await res.json();
    const models = Array.isArray(payload?.models)
      ? payload.models.map((m) => String(m?.name || m?.model || '').trim()).filter(Boolean)
      : [];
    return { reachable: true, models, latencyMs, baseUrl: safeBase };
  } catch {
    return { reachable: false, models: [], latencyMs: Date.now() - started, baseUrl: safeBase };
  }
}

function buildMinimalEnv(allowedEnvKeys = []) {
  const allowSet = new Set();
  for (const key of BASE_ALLOWED_ENV_KEYS) {
    allowSet.add(process.platform === 'win32' ? key.toUpperCase() : key);
  }
  for (const key of allowedEnvKeys) {
    allowSet.add(process.platform === 'win32' ? key.toUpperCase() : key);
  }

  const env = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (v === undefined) continue;
    const norm = process.platform === 'win32' ? k.toUpperCase() : k;
    if (allowSet.has(norm)) {
      env[k] = v;
    }
  }
  env.PYTHONUTF8 = '1';
  env.PYTHONIOENCODING = 'utf-8';
  env.NO_COLOR = '1';
  env.CI = '1';
  return env;
}

function validateCustomArgs(customArgs) {
  if (customArgs === undefined || customArgs === null) {
    return null;
  }
  if (!Array.isArray(customArgs)) {
    throw makeCliError('INVALID_CUSTOM_ARGS', 'customArgs must be an array of strings.', 2);
  }
  if (customArgs.length > 32) {
    throw makeCliError('INVALID_CUSTOM_ARGS', 'customArgs exceeds maximum allowed count of 32 arguments.', 2);
  }
  const validated = [];
  for (const arg of customArgs) {
    if (typeof arg !== 'string' || arg.length > 1024 || /[\x00-\x1f]/.test(arg)) {
      throw makeCliError('INVALID_CUSTOM_ARGS', 'Each entry in customArgs must be a control-character-free string (<= 1024 chars).', 2);
    }
    validated.push(arg);
  }
  return validated;
}

function buildSpawnArgs(spec, resolved, model, customArgs = null) {
  const baseArgs = Array.isArray(customArgs) ? [...customArgs] : [...spec.args];
  const rawModel = typeof model === 'string' ? model.trim() : '';
  if (
    rawModel
    && !rawModel.startsWith('cli/')
    && rawModel !== spec.id
    && spec.modelFlag
    && SAFE_MODEL_TOKEN_RE.test(rawModel)
  ) {
    if (baseArgs.length > 0 && baseArgs[baseArgs.length - 1] === '-') {
      baseArgs.splice(baseArgs.length - 1, 0, spec.modelFlag, rawModel);
    } else {
      baseArgs.push(spec.modelFlag, rawModel);
    }
  }
  return resolved.scriptPath ? [resolved.scriptPath, ...baseArgs] : baseArgs;
}

/**
 * Auto-detects locally installed AI coding CLIs and live Ollama models across
 * PATH, standard cross-platform user install locations, and validated `opts.customPaths`.
 */
export async function detectLocalAgents(opts = {}) {
  const customPaths = opts && typeof opts.customPaths === 'object' && !Array.isArray(opts.customPaths)
    ? opts.customPaths
    : {};

  // Validate all supplied custom paths upfront via assertSafePath (fail-closed)
  const validatedCustom = Object.create(null);
  for (const key of Object.keys(customPaths)) {
    if (FORBIDDEN_PROTO_KEYS.has(key)) continue;
    const raw = customPaths[key];
    if (typeof raw === 'string' && raw.trim().length > 0) {
      assertSafePath(raw.trim());
      const normKey = key === 'custom-cli' ? 'custom' : key;
      validatedCustom[normKey] = raw.trim();
    }
  }

  const searchDirs = collectSearchDirectories(opts.extraDirs);
  const shouldProbeOllama = opts.probeOllama !== false;
  const ollamaProbe = shouldProbeOllama
    ? await probeOllamaTags(opts.ollamaTimeoutMs ?? DEFAULT_OLLAMA_TIMEOUT_MS, opts.ollamaBaseUrl)
    : { reachable: false, models: [], latencyMs: 0, baseUrl: validateOllamaUrl(opts.ollamaBaseUrl) };

  const agents = [];
  for (const spec of Object.values(LOCAL_CLI_SPECS)) {
    let resolved = null;
    if (validatedCustom[spec.id]) {
      resolved = resolveBinaryFile(validatedCustom[spec.id]);
    }
    if (!resolved && spec.candidates.length > 0) {
      resolved = findCandidateInDirs(spec.candidates, searchDirs);
    }

    if (spec.kind === 'ollama-http') {
      const available = Boolean(ollamaProbe.reachable || resolved);
      agents.push({
        id: spec.id,
        label: spec.label,
        group: spec.group,
        kind: spec.kind,
        available,
        reachable: Boolean(ollamaProbe.reachable),
        executable: resolved ? resolved.executable : null,
        scriptPath: null,
        shimPath: resolved ? resolved.shimPath : null,
        resolution: ollamaProbe.reachable ? 'ollama-http' : (resolved ? resolved.resolution : null),
        models: [...ollamaProbe.models],
        modelPrefix: 'ollama/',
        defaultModel: ollamaProbe.models.length > 0 ? `ollama/${ollamaProbe.models[0]}` : 'ollama/qwen2.5:14b',
        hasEnvKey: false,
        allowedEnvKeys: [...spec.allowedEnvKeys],
      });
    } else {
      const hasEnvKey = spec.allowedEnvKeys.some(
        (k) => typeof process.env[k] === 'string' && process.env[k].trim().length > 0,
      );
      agents.push({
        id: spec.id,
        label: spec.label,
        group: spec.group,
        kind: spec.kind,
        available: Boolean(resolved),
        requiresCustomBinary: Boolean(spec.requiresCustomBinary),
        executable: resolved ? resolved.executable : null,
        scriptPath: resolved ? resolved.scriptPath : null,
        shimPath: resolved ? resolved.shimPath : null,
        resolution: resolved ? resolved.resolution : null,
        modelId: `cli/${spec.id}`,
        hasEnvKey,
        allowedEnvKeys: [...spec.allowedEnvKeys],
      });
    }
  }

  const availableCount = agents.filter((a) => a.available).length;
  return {
    agents,
    ollamaModels: [...ollamaProbe.models],
    ollamaReachable: Boolean(ollamaProbe.reachable),
    availableCount,
    detectedAt: new Date().toISOString(),
  };
}

/**
 * Invokes a locally installed agent CLI with `{ shell: false, windowsHide: true }`,
 * minimal environment allowlist, EPIPE-safe stdin delivery, bounded 2 MiB output cap,
 * and clean timeout termination.
 */
export async function callLocalCli({
  runnerId,
  prompt,
  system = '',
  timeoutMs = DEFAULT_CLI_TIMEOUT_MS,
  customBinary = undefined,
  customArgs = undefined,
  model = undefined,
} = {}) {
  const started = Date.now();
  const rawId = String(runnerId || '').trim().toLowerCase();
  const id = rawId === 'custom-cli' ? 'custom' : rawId;
  if (!id || !Object.prototype.hasOwnProperty.call(LOCAL_CLI_SPECS, id)) {
    throw makeCliError('UNSUPPORTED_CLI_RUNNER', `Unsupported local CLI runner "${runnerId}".`, 2);
  }
  const spec = LOCAL_CLI_SPECS[id];
  if (spec.kind !== 'cli') {
    throw makeCliError(
      'USE_OLLAMA_HTTP',
      `Runner "${id}" uses local HTTP inference. Use "ollama/<model>" instead of "cli/${id}".`,
      2,
    );
  }

  const validatedCustomArgs = validateCustomArgs(customArgs);

  let resolved = null;
  if (typeof customBinary === 'string' && customBinary.trim().length > 0) {
    assertSafePath(customBinary.trim());
    resolved = resolveBinaryFile(customBinary.trim());
    if (!resolved) {
      throw makeCliError(
        'CLI_BINARY_UNSAFE_OR_MISSING',
        `Custom binary for "${id}" is missing, not executable, or failed safe shim verification.`,
        2,
      );
    }
  } else if (spec.requiresCustomBinary) {
    throw makeCliError(
      'CUSTOM_BINARY_REQUIRED',
      `Custom CLI runner "${id}" requires a validated customBinary path.`,
      2,
    );
  } else {
    const dirs = collectSearchDirectories();
    resolved = findCandidateInDirs(spec.candidates, dirs);
    if (!resolved) {
      throw makeCliError(
        'CLI_RUNNER_NOT_FOUND',
        `Local CLI runner "${spec.label}" (${spec.candidates.join(', ')}) was not found on PATH or standard install directories.`,
        2,
      );
    }
  }

  const spawnArgs = buildSpawnArgs(spec, resolved, model, validatedCustomArgs);
  const env = buildMinimalEnv(spec.allowedEnvKeys);
  const safeTimeoutMs = Math.max(500, Math.min(600_000, Number(timeoutMs) || DEFAULT_CLI_TIMEOUT_MS));

  const packet = system && String(system).trim()
    ? `SYSTEM INSTRUCTIONS:\n${String(system).trim()}\n\nUSER REQUEST:\n${String(prompt ?? '')}`
    : String(prompt ?? '');

  return new Promise((resolve, reject) => {
    let settled = false;
    let timedOut = false;
    let outputOverflow = false;
    let stdoutBytes = 0;
    let totalStdoutSeen = 0;
    let stderrBytes = 0;
    let truncated = false;
    let killTimer = null;
    const stdoutChunks = [];
    const stderrChunks = [];

    const finishReject = (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeoutTimer);
      if (killTimer) clearTimeout(killTimer);
      reject(err);
    };

    const finishResolve = (val) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeoutTimer);
      if (killTimer) clearTimeout(killTimer);
      resolve(val);
    };

    const child = spawn(resolved.executable, spawnArgs, {
      shell: false,
      windowsHide: true,
      env,
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    const terminateChild = () => {
      try {
        child.kill('SIGTERM');
      } catch {
        // Ignore already-exited child
      }
      if (!killTimer) {
        killTimer = setTimeout(() => {
          try {
            child.kill('SIGKILL');
          } catch {
            // Ignore already-exited child
          }
        }, 1500);
        if (typeof killTimer.unref === 'function') {
          killTimer.unref();
        }
      }
    };

    const timeoutTimer = setTimeout(() => {
      timedOut = true;
      terminateChild();
      finishReject(
        makeCliError(
          'CLI_TIMEOUT',
          `Local CLI "${spec.label}" (${id}) timed out after ${safeTimeoutMs}ms.`,
          124,
        ),
      );
    }, safeTimeoutMs);

    child.on('error', (err) => {
      const safeMsg = redactSecrets(err?.message || 'Failed to spawn local CLI');
      finishReject(makeCliError('CLI_SPAWN_ERROR', `Failed to spawn "${spec.label}" (${id}): ${safeMsg}`, 2));
    });

    if (child.stdout) {
      child.stdout.on('data', (chunk) => {
        const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        totalStdoutSeen += buf.length;
        if (stdoutBytes < MAX_STDOUT_BYTES) {
          const remaining = MAX_STDOUT_BYTES - stdoutBytes;
          if (buf.length <= remaining) {
            stdoutChunks.push(buf);
            stdoutBytes += buf.length;
          } else {
            stdoutChunks.push(buf.subarray(0, remaining));
            stdoutBytes += remaining;
            truncated = true;
          }
        } else {
          truncated = true;
        }
        if (totalStdoutSeen > RUNAWAY_STDOUT_KILL_BYTES && !outputOverflow) {
          outputOverflow = true;
          terminateChild();
        }
      });
    }

    if (child.stderr) {
      child.stderr.on('data', (chunk) => {
        const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        if (stderrBytes < MAX_STDERR_BYTES) {
          const remaining = MAX_STDERR_BYTES - stderrBytes;
          stderrChunks.push(buf.length <= remaining ? buf : buf.subarray(0, remaining));
          stderrBytes += Math.min(buf.length, remaining);
        }
      });
    }

    if (child.stdin) {
      child.stdin.on('error', () => {
        // Swallow EPIPE / EOF if child exits before consuming full stdin
      });
      try {
        if (spec.stdinPacket) {
          child.stdin.end(packet, 'utf8');
        } else {
          child.stdin.end();
        }
      } catch {
        // Ignore synchronous write errors on closed pipe
      }
    }

    child.on('close', (code, signal) => {
      if (timedOut) return;
      const stdoutText = Buffer.concat(stdoutChunks).toString('utf8');
      const stderrText = Buffer.concat(stderrChunks).toString('utf8');

      if (outputOverflow) {
        finishResolve({
          text: stdoutText,
          runnerId: id,
          executable: resolved.executable,
          latencyMs: Date.now() - started,
          truncated: true,
        });
        return;
      }

      if (code !== 0) {
        const safeErr = redactSecrets(stderrText.trim().slice(0, 400));
        const reason = signal
          ? `terminated by signal ${signal}`
          : `exited with code ${code}`;
        const detail = safeErr ? `: ${safeErr}` : '';
        finishReject(
          makeCliError(
            'CLI_EXEC_FAILED',
            `Local CLI "${spec.label}" (${id}) ${reason}${detail}`,
            typeof code === 'number' ? code : 1,
          ),
        );
        return;
      }

      finishResolve({
        text: stdoutText,
        runnerId: id,
        executable: resolved.executable,
        latencyMs: Date.now() - started,
        ...(truncated ? { truncated: true } : {}),
      });
    });
  });
}
