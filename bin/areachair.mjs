#!/usr/bin/env node
import crypto from 'node:crypto';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  readJsonSafe,
  readJsonlSafe,
  writeFileAtomicNoDelete,
} from '../src/core/fs-safe.mjs';
import {
  assertNoMsixLocalAppData,
  assertSafePath,
  resolveSafeSubpath,
} from '../src/core/path-safety.mjs';
import { ingestManuscript, resolvePdftotextBinary } from '../src/core/ingest.mjs';
import {
  getVenue,
  listVenues,
  validateRegistry,
} from '../src/core/registry.mjs';
import { matchVenues } from '../src/core/venue-matcher.mjs';
import { diffVenues } from '../src/core/venue-diff.mjs';
import { runTier0Preflight } from '../src/tier0/preflight.mjs';
import { buildDossier } from '../src/council/dossier.mjs';
import { selectSeats } from '../src/council/seats.mjs';
import { checkOllamaReachable, listApiPresets } from '../src/council/providers.mjs';
import { detectLocalAgents } from '../src/council/cli-runners.mjs';
import { evaluateMathGate } from '../src/council/math-gate.mjs';
import { runApiRoundtable } from '../src/roundtable/orchestrator.mjs';
import {
  advanceRoomPhase,
  initEmbeddedRoom,
  readRoomStatus,
  submitSeatTurn,
} from '../src/roundtable/join-kit.mjs';
import { reduceRoomEvents } from '../src/roundtable/reducer.mjs';
import { startStdioMcpServer } from '../src/roundtable/mcp-server.mjs';
import { auditDeAiMethods, scanDeAi } from '../src/coach/deai-scanner.mjs';
import { buildRewritePlan } from '../src/coach/deai-protocol.mjs';
import { analyzeStorytelling } from '../src/coach/story-coach.mjs';
import { buildRevisionPlan } from '../src/coach/revision-planner.mjs';
import { simulateRebuttal } from '../src/coach/rebuttal-sim.mjs';
import {
  SUPPORTED_HOSTS,
  installForHost,
  verifyInstalledHost,
} from '../src/install/installer.mjs';
import {
  formatIclrBenchmarkTable,
  runIclrBenchmark,
} from '../src/bench/iclr-benchmark.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');

const PKG = readJsonSafe(path.join(REPO_ROOT, 'package.json'), { name: 'areachair', version: '0.2.0' });
const VERSION = PKG?.version || '0.2.0';

const BOOLEAN_FLAGS = new Set([
  'json',
  'tui',
  'demo',
  'app',
  'no-open',
  'dry-run',
  'verify-citations',
  'extension',
  'allow-recheck',
  'force-past-tier0',
  'confirm-non-confidential',
  'verify-only',
  'denoise',
  'version',
  'help',
]);

const VALUE_FLAGS = new Set([
  'case',
  'port',
  'url',
  'session',
  'html',
  'badge',
  'kind',
  'subfield',
  'top',
  'bib',
  'venue',
  'log',
  'code',
  'mode',
  'tier',
  'roundtable',
  'model',
  'weak-model',
  'base-url',
  'api-key-env',
  'seat-models',
  'max-budget-usd',
  'daily-cap-usd',
  'revision-of',
  'room',
  'ledger-dir',
  'seat',
  'token',
  'paper',
  'file',
  'body',
  'out',
  'since',
  'timeout',
  'agent',
  'attempt',
  'room-id',
  'review',
  'draft',
  'core',
  'ccf',
  'query',
  'target-dir',
  'data-dir',
  'input',
  'bootstrap',
  'seed',
  'year',
  'calibration-input',
]);

const VALID_DEMO_CASES = new Set(['ml-iclr', 'sys-osdi', 'sec-sp']);
const VALID_TIERS = new Set(['fast', 'standard', 'deep', 'delta']);
const VALID_RT_MODES = new Set(['none', 'api', 'embedded']);
const VALID_DEAI_MODES = new Set(['scan', 'plan', 'audit-methods']);
const VALID_KINDS = new Set(['all', 'conference', 'journal']);

const ANTIGRAVITY_WHITELIST_KEYS = [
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
];

const FROZEN_DATASETS = [
  'stylometry-baselines.json',
  'openreview-calibration.json',
  'ai-signals-catalog.json',
  'deai-myth-vs-evidence.json',
  'deai-rewrite-protocol.json',
  'corpus-manifest.json',
];

const SKILL_NAMES = [
  'areachair',
  'areachair-preflight',
  'areachair-review',
  'areachair-roundtable',
  'areachair-rebuttal',
  'areachair-deai',
  'areachair-rereview',
];

function makeCliError(message, exitCode = 2, code = 'CLI_ERROR') {
  const err = new Error(message);
  err.exitCode = exitCode;
  err.code = code;
  return err;
}

function parseArgv(argv) {
  const positional = [];
  const flags = Object.create(null);

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--') {
      for (let j = i + 1; j < argv.length; j += 1) {
        positional.push(argv[j]);
      }
      break;
    }
    if (arg.startsWith('-psn_')) {
      continue;
    }
    if (arg === '-v') {
      flags.version = true;
      continue;
    }
    if (arg === '-h') {
      flags.help = true;
      continue;
    }
    if (arg.startsWith('--')) {
      const eqIdx = arg.indexOf('=');
      const key = eqIdx === -1 ? arg.slice(2) : arg.slice(2, eqIdx);
      const inlineVal = eqIdx === -1 ? undefined : arg.slice(eqIdx + 1);

      if (BOOLEAN_FLAGS.has(key)) {
        flags[key] = inlineVal === undefined ? true : inlineVal !== 'false' && inlineVal !== '0';
        continue;
      }
      if (VALUE_FLAGS.has(key)) {
        if (inlineVal !== undefined) {
          flags[key] = inlineVal;
        } else {
          const next = argv[i + 1];
          if (next === undefined || (next.startsWith('--') && next !== '-')) {
            throw makeCliError(`Flag --${key} requires a value.`, 2, 'MISSING_FLAG_VALUE');
          }
          flags[key] = next;
          i += 1;
        }
        continue;
      }
      throw makeCliError(`Unknown flag "--${key}". Run "areachair --help" for usage.`, 2, 'UNKNOWN_FLAG');
    }
    positional.push(arg);
  }

  return { positional, flags };
}

function parseFiniteNumber(raw, flagName, opts = {}) {
  const n = Number(raw);
  if (!Number.isFinite(n)) {
    throw makeCliError(`Flag --${flagName} must be a valid number, got "${raw}".`, 2);
  }
  if (opts.min !== undefined && n < opts.min) {
    throw makeCliError(`Flag --${flagName} must be >= ${opts.min}, got ${n}.`, 2);
  }
  if (opts.max !== undefined && n > opts.max) {
    throw makeCliError(`Flag --${flagName} must be <= ${opts.max}, got ${n}.`, 2);
  }
  if (opts.integer && !Number.isInteger(n)) {
    throw makeCliError(`Flag --${flagName} must be an integer, got ${raw}.`, 2);
  }
  return n;
}

function printJson(obj) {
  process.stdout.write(`${JSON.stringify(obj, null, 2)}\n`);
}

function printHelp() {
  const lines = [
    `AreaChair v${VERSION} — CS CORE A/A* Peer-Review Simulator, Roundtable & De-AI Coach`,
    '',
    'USAGE:',
    '  areachair <command> [arguments] [flags]',
    '',
    'COMMANDS:',
    '  demo [--case ml-iclr|sys-osdi|sec-sp] [--tui] [--port <n>] [--no-open] [--html <f>] [--badge <f>] [--json]',
    '  studio [--port 43930] [--demo] [--app] [--no-open] [--json]',
    '  push-review --url <http://127.0.0.1:PORT> --session <id> --token <t> --file <review.json|-> [--json]',
    '  agents [--json]',
    '  match <paper> [--kind all|conference|journal] [--subfield <id>] [--top 6] [--bib <f>] [--json]',
    '  check <paper> --venue <id> [--bib <f>] [--log <f>] [--code <dir>] [--verify-citations] [--extension] [--html <f>] [--badge <f>] [--json]',
    '  deai [<paper>] [--subfield <id>] [--venue <id>] [--mode scan|plan|audit-methods] [--json]',
    '  review <paper> --venue <id> [--tier fast|standard|deep|delta] [--roundtable none|api|embedded]',
    '         [--model <p/m>] [--weak-model <p/m>] [--base-url <url>] [--api-key-env <ENV_VAR>]',
    '         [--seat-models <json>] [--max-budget-usd <n>] [--daily-cap-usd <n>]',
    '         [--dry-run] [--revision-of <sha>] [--allow-recheck] [--force-past-tier0]',
    '         [--confirm-non-confidential] [--room <dir>] [--html <f>] [--badge <f>] [--json]',
    '  roundtable <init|join|status|wait|submit|advance|replay|export-pages> [--room <dir>] [--seat <id>]',
    '         [--token <t>] [--paper <f>] [--venue <id>] [--tier <t>] [--file <path|->] [--out <dir>] [--json]',
    '  rebuttal <paper> --review <run.json> [--draft <rebuttal.md>] [--model <p/m>] [--base-url <url>]',
    '         [--api-key-env <ENV_VAR>] [--seat-models <json>] [--max-budget-usd <n>] [--dry-run] [--json]',
    '  diff <from-venue> <to-venue> [--json]',
    '  list [--subfield <id>] [--kind conference|journal] [--core A*|A] [--query <q>] [--json]',
    '  info <venue> [--json]',
    '  mcp --room <dir> --seat <id>',
    '  bench --input <jsonl|dir> [--denoise] [--bootstrap 1000] [--seed 20261225] [--year <yyyy>] [--out <file>] [--json]',
    '  doctor [--room <dir>] [--json]',
    '  install <antigravity|claude-code|codex|openclaw|pi> [--target-dir <dir>] [--data-dir <dir>] [--json]',
    '',
    'EXIT CODES:',
    '  0  Pass / Accept / Minor Revision / Dry-Run / Clean Doctor / Demo',
    '  1  Actionable Gate Rejection (Tier-0 Blocker, Reject, Major Revision, Anti-Fluff Block, Doctor Fail)',
    '  2  CLI Argument, Unknown Venue, Missing File, or Schema Error',
    '  3  Budget Cap, No-Reviewer-Shopping, or Privacy Circuit Breaker',
    '',
  ];
  process.stdout.write(`${lines.join('\n')}\n`);
}

function collectExtraFilesFromFlags(flags) {
  const extraFiles = [];

  if (flags.bib) {
    assertSafePath(flags.bib);
    const abs = path.resolve(flags.bib);
    if (!fs.existsSync(abs)) {
      throw makeCliError(`BibTeX file not found: ${flags.bib}`, 2, 'FILE_NOT_FOUND');
    }
    extraFiles.push({ filename: path.basename(abs), buffer: fs.readFileSync(abs) });
  }

  if (flags.log) {
    assertSafePath(flags.log);
    const abs = path.resolve(flags.log);
    if (!fs.existsSync(abs)) {
      throw makeCliError(`Build log file not found: ${flags.log}`, 2, 'FILE_NOT_FOUND');
    }
    extraFiles.push({ filename: path.basename(abs), buffer: fs.readFileSync(abs) });
  }

  if (flags.code) {
    assertSafePath(flags.code);
    const abs = path.resolve(flags.code);
    if (!fs.existsSync(abs)) {
      throw makeCliError(`Code path not found: ${flags.code}`, 2, 'FILE_NOT_FOUND');
    }
    const stat = fs.statSync(abs);
    if (stat.isFile()) {
      extraFiles.push({ filename: path.basename(abs), buffer: fs.readFileSync(abs) });
    } else if (stat.isDirectory()) {
      const codeExts = new Set(['.py', '.r', '.ipynb']);
      const walk = (dir, relBase = '', depth = 0) => {
        if (depth > 5 || extraFiles.length >= 64) return;
        const entries = fs.readdirSync(dir, { withFileTypes: true });
        for (const ent of entries) {
          if (ent.name === '.git' || ent.name === 'node_modules' || ent.name === '__pycache__' || ent.name === '.venv') {
            continue;
          }
          const full = path.join(dir, ent.name);
          const rel = relBase ? `${relBase}/${ent.name}` : ent.name;
          const lst = fs.lstatSync(full);
          if (lst.isSymbolicLink()) continue;
          if (lst.isDirectory()) {
            walk(full, rel, depth + 1);
          } else if (lst.isFile() && codeExts.has(path.extname(ent.name).toLowerCase())) {
            if (lst.size <= 2 * 1024 * 1024) {
              extraFiles.push({ filename: rel, buffer: fs.readFileSync(full) });
            }
          }
        }
      };
      walk(abs);
    }
  }

  return extraFiles;
}

function ingestPaperFromCli(paperPath, flags = {}) {
  if (!paperPath) {
    throw makeCliError('Missing required <paper> path argument.', 2, 'MISSING_PAPER');
  }
  assertSafePath(paperPath);
  const abs = path.resolve(paperPath);
  if (!fs.existsSync(abs)) {
    throw makeCliError(`Manuscript file or directory not found: ${paperPath}`, 2, 'FILE_NOT_FOUND');
  }

  const extraFiles = collectExtraFilesFromFlags(flags);
  const stat = fs.lstatSync(abs);

  if (extraFiles.length === 0) {
    return ingestManuscript(abs);
  }

  if (stat.isDirectory()) {
    const dirIngest = ingestManuscript(abs);
    const auxIngest = ingestManuscript(extraFiles);
    return {
      ...dirIngest,
      bibContent: [dirIngest.bibContent, auxIngest.bibContent].filter(Boolean).join('\n\n'),
      logContent: [dirIngest.logContent, auxIngest.logContent].filter(Boolean).join('\n\n'),
      codeFiles: [...(dirIngest.codeFiles || []), ...(auxIngest.codeFiles || [])],
      warnings: [...(dirIngest.warnings || []), ...(auxIngest.warnings || [])],
    };
  }

  return ingestManuscript({
    filename: path.basename(abs),
    buffer: fs.readFileSync(abs),
    extraFiles,
  });
}

function resolveVenueOrThrow(venueId) {
  if (!venueId) {
    throw makeCliError('Missing required --venue <id> flag. Run "areachair list" to inspect venues.', 2, 'MISSING_VENUE');
  }
  const venue = getVenue(venueId);
  if (!venue) {
    throw makeCliError(`Unknown venue "${venueId}". Run "areachair list" to browse all 52 registered venues.`, 2, 'VENUE_NOT_FOUND');
  }
  return venue;
}

async function writeHtmlAndBadgeOutputs(report, flags) {
  const written = {};
  if (flags.html) {
    assertSafePath(flags.html);
    const { exportHtmlReport } = await import('../src/studio/html-export.mjs');
    const html = exportHtmlReport(report);
    written.html = writeFileAtomicNoDelete(flags.html, html);
  }
  if (flags.badge) {
    assertSafePath(flags.badge);
    const { renderReadinessBadgeSvg } = await import('../src/studio/badge-svg.mjs');
    const svg = renderReadinessBadgeSvg(report);
    written.badge = writeFileAtomicNoDelete(flags.badge, svg);
  }
  return written;
}

async function renderReportForTerminal(report) {
  try {
    const { renderTuiReport } = await import('../src/tui/renderer.mjs');
    const useColor = Boolean(process.stdout.isTTY) && !process.env.NO_COLOR;
    return renderTuiReport(report, { color: useColor });
  } catch {
    const verdict = report?.mathGate?.verdict || report?.status || 'UNKNOWN';
    const venueName = report?.venue?.name || report?.venue?.id || 'Venue';
    const lines = [
      `AreaChair Review Report — ${venueName}`,
      `Status: ${report?.status || 'UNKNOWN'} | Verdict: ${verdict}`,
      `Tier-0: ${report?.tier0?.verdict || 'N/A'} (blockers=${report?.tier0?.summary?.blockers ?? 0}, warnings=${report?.tier0?.summary?.warnings ?? 0})`,
      `De-AI: ${report?.deai?.riskBand || 'N/A'} (flavorIndex=${report?.deai?.overallFlavorIndex ?? 'N/A'})`,
      `Revision Items: ${report?.revisionPlan?.items?.length ?? 0}`,
    ];
    return `${lines.join('\n')}\n`;
  }
}

function exitCodeForReviewReport(report) {
  const status = report?.status;
  if (
    status === 'HALTED_BUDGET_CAP' ||
    status === 'PARTIAL_CACHE_MISS_HALTED' ||
    status === 'BLOCKED_NO_REVIEWER_SHOPPING' ||
    status === 'PRIVACY_CONFIRM_REQUIRED'
  ) {
    return 3;
  }
  if (status === 'EARLY_EXIT_TIER0_HOLD') {
    return 1;
  }
  if (status === 'DRY_RUN' || status === 'EMBEDDED_ROOM_INITIALIZED') {
    return 0;
  }
  const verdict = report?.mathGate?.verdict;
  if (verdict === 'REJECT' || verdict === 'MAJOR_REVISION' || verdict === 'PARTIAL_HALTED') {
    return 1;
  }
  return 0;
}

// ---------- Subcommand Handlers ----------

async function cmdDemo(flags) {
  const caseId = flags.case ? String(flags.case).trim().toLowerCase() : 'ml-iclr';
  if (!VALID_DEMO_CASES.has(caseId)) {
    throw makeCliError(`Invalid --case "${caseId}". Expected one of: ml-iclr, sys-osdi, sec-sp.`, 2);
  }

  // Launch Studio directly on --port unless user explicitly requested TUI/JSON/export only
  if (flags.port !== undefined && !flags.tui && !flags.json && !flags.html && !flags.badge) {
    const port = parseFiniteNumber(flags.port, 'port', { integer: true, min: 0, max: 65535 });
    const { createStudioServer } = await import('../src/studio/server.mjs');
    const handle = await createStudioServer({ port, host: '127.0.0.1', defaultDemoCase: caseId });
    process.stdout.write(`AreaChair Editorial Studio (demo: ${caseId}) listening at ${handle.url}\n`);
    process.stdout.write('Bound strictly to 127.0.0.1. Press Ctrl+C to stop.\n');
    await waitForShutdownSignal(handle.close);
    return 0;
  }

  const { runDemoCase } = await import('../src/studio/demo-fixtures.mjs');
  const report = await runDemoCase(caseId);
  const written = await writeHtmlAndBadgeOutputs(report, flags);

  if (flags.json) {
    printJson(Object.keys(written).length > 0 ? { ...report, exportedFiles: written } : report);
    return 0;
  }

  const rendered = await renderReportForTerminal(report);
  process.stdout.write(rendered.endsWith('\n') ? rendered : `${rendered}\n`);
  if (written.html) process.stdout.write(`HTML report written: ${written.html}\n`);
  if (written.badge) process.stdout.write(`SVG badge written: ${written.badge}\n`);
  return 0;
}

function waitForShutdownSignal(closeFn) {
  return new Promise((resolve) => {
    let closed = false;
    const shutdown = async () => {
      if (closed) return;
      closed = true;
      try {
        if (typeof closeFn === 'function') {
          await closeFn();
        }
      } finally {
        resolve();
      }
    };
    process.once('SIGINT', shutdown);
    process.once('SIGTERM', shutdown);
  });
}

function openStudioBrowser(url, { appMode = true } = {}) {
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

    const chromeCandidates = [
      pf ? path.join(pf, 'Google', 'Chrome', 'Application', 'chrome.exe') : null,
      pf86 ? path.join(pf86, 'Google', 'Chrome', 'Application', 'chrome.exe') : null,
      localApp ? path.join(localApp, 'Google', 'Chrome', 'Application', 'chrome.exe') : null,
    ].filter(Boolean);

    if (appMode) {
      for (const exe of edgeCandidates) {
        if (fs.existsSync(exe) && spawnDetached(exe, [`--app=${url}`, '--window-size=1400,920'])) {
          return { opened: true, launcher: 'msedge-app', executable: exe };
        }
      }
      for (const exe of chromeCandidates) {
        if (fs.existsSync(exe) && spawnDetached(exe, [`--app=${url}`, '--window-size=1400,920'])) {
          return { opened: true, launcher: 'chrome-app', executable: exe };
        }
      }
    }

    if (spawnDetached('explorer.exe', [url])) {
      return { opened: true, launcher: 'explorer', executable: 'explorer.exe' };
    }
    return { opened: false, launcher: 'none', executable: null };
  }

  if (process.platform === 'darwin') {
    if (appMode) {
      const appRoots = ['/Applications'];
      const home = os.homedir();
      if (home) {
        appRoots.push(path.join(home, 'Applications'));
      }
      const browserBundles = [
        path.join('Microsoft Edge.app', 'Contents', 'MacOS', 'Microsoft Edge'),
        path.join('Google Chrome.app', 'Contents', 'MacOS', 'Google Chrome'),
        path.join('Brave Browser.app', 'Contents', 'MacOS', 'Brave Browser'),
        path.join('Chromium.app', 'Contents', 'MacOS', 'Chromium'),
      ];
      const macApps = appRoots.flatMap((root) => browserBundles.map((rel) => path.join(root, rel)));
      for (const exe of macApps) {
        if (fs.existsSync(exe) && spawnDetached(exe, [`--app=${url}`, '--window-size=1400,920'])) {
          return { opened: true, launcher: 'chromium-app', executable: exe };
        }
      }
    }
    if (spawnDetached('open', [url])) {
      return { opened: true, launcher: 'open', executable: 'open' };
    }
    return { opened: false, launcher: 'none', executable: null };
  }

  if (appMode) {
    for (const exe of ['microsoft-edge', 'google-chrome', 'chromium', 'chromium-browser']) {
      if (spawnDetached(exe, [`--app=${url}`, '--window-size=1400,920'])) {
        return { opened: true, launcher: `${exe}-app`, executable: exe };
      }
    }
  }
  if (spawnDetached('xdg-open', [url])) {
    return { opened: true, launcher: 'xdg-open', executable: 'xdg-open' };
  }
  return { opened: false, launcher: 'none', executable: null };
}

function parseApiConfigFromFlags(flags, { model = 'mock/deterministic', dryRun = false } = {}) {
  const baseUrl = flags['base-url'] ? String(flags['base-url']).trim() : null;
  const apiKeyEnv = flags['api-key-env'] ? String(flags['api-key-env']).trim() : null;
  if (baseUrl && !/^https?:\/\//i.test(baseUrl)) {
    throw makeCliError(`Flag --base-url must start with http:// or https://, got "${baseUrl}".`, 2, 'INVALID_BASE_URL');
  }
  if (apiKeyEnv && !/^[A-Za-z_][A-Za-z0-9_]*$/.test(apiKeyEnv)) {
    throw makeCliError(`Flag --api-key-env must be a valid environment variable name, got "${apiKeyEnv}".`, 2, 'INVALID_API_KEY_ENV');
  }
  if (!baseUrl && !apiKeyEnv) {
    return null;
  }
  const cfg = {};
  if (baseUrl) cfg.baseUrl = baseUrl;
  if (apiKeyEnv) {
    cfg.apiKeyEnv = apiKeyEnv;
    const rawKey = process.env[apiKeyEnv];
    if (typeof rawKey === 'string' && rawKey.trim().length > 0) {
      cfg.apiKey = rawKey.trim();
    } else {
      const mLower = String(model || '').toLowerCase();
      const isLocalModel = mLower.startsWith('mock/') || mLower.startsWith('ollama/') || mLower.startsWith('cli/');
      const isLoopbackBase = Boolean(baseUrl && /^https?:\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?(?:\/|$)/i.test(baseUrl));
      if (!dryRun && !isLocalModel && !isLoopbackBase) {
        throw makeCliError(
          `Environment variable ${apiKeyEnv} (specified via --api-key-env) is not set.`,
          2,
          'MISSING_API_KEY',
        );
      }
    }
  }
  return cfg;
}

function parseSeatModelsFromFlags(flags) {
  if (!flags['seat-models']) {
    return null;
  }
  let parsed;
  try {
    parsed = JSON.parse(String(flags['seat-models']));
  } catch (err) {
    throw makeCliError(
      `Flag --seat-models must be a valid JSON object mapping seatId to model spec: ${err.message}`,
      2,
      'INVALID_SEAT_MODELS',
    );
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw makeCliError('Flag --seat-models must be a JSON object mapping seatId to model spec.', 2, 'INVALID_SEAT_MODELS');
  }
  const out = Object.create(null);
  for (const [k, v] of Object.entries(parsed)) {
    if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
    if (typeof v !== 'string' || !v.trim()) {
      throw makeCliError(`Flag --seat-models entry "${k}" must be a non-empty model string.`, 2, 'INVALID_SEAT_MODELS');
    }
    out[k] = v.trim();
  }
  return Object.keys(out).length > 0 ? out : null;
}

async function cmdStudio(flags) {
  const explicitPort = flags.port !== undefined;
  const port = explicitPort
    ? parseFiniteNumber(flags.port, 'port', { integer: true, min: 0, max: 65535 })
    : 43930;
  const defaultDemoCase = flags.demo ? (flags.case || 'ml-iclr') : null;
  const { createStudioServer } = await import('../src/studio/server.mjs');

  let handle;
  try {
    handle = await createStudioServer({ port, host: '127.0.0.1', defaultDemoCase });
  } catch (err) {
    if (!explicitPort && err && err.code === 'EADDRINUSE') {
      handle = await createStudioServer({ port: 0, host: '127.0.0.1', defaultDemoCase });
    } else {
      throw err;
    }
  }

  const shouldOpen = Boolean(flags.app) || !flags['no-open'];
  const browser = shouldOpen
    ? openStudioBrowser(handle.url, { appMode: Boolean(flags.app) || process.platform === 'win32' })
    : { opened: false, launcher: 'suppressed', executable: null };

  if (flags.json) {
    printJson({
      schemaVersion: '1.0.0',
      ok: true,
      host: '127.0.0.1',
      port: handle.port,
      url: handle.url,
      token: handle.token,
      defaultDemoCase,
      appMode: Boolean(flags.app),
      browser,
    });
  } else {
    process.stdout.write(`AreaChair Editorial Review Studio v${VERSION}\n`);
    process.stdout.write(`URL: ${handle.url}\n`);
    process.stdout.write('Security: 127.0.0.1 loopback only, strict CSP, ephemeral fragment token.\n');
    if (browser.opened) {
      process.stdout.write(`Opened via ${browser.launcher}.\n`);
    }
    process.stdout.write('Press Ctrl+C to stop.\n');
  }

  await waitForShutdownSignal(handle.close);
  return 0;
}

async function cmdAgents(flags) {
  // 100% READ-ONLY discovery of local agent CLIs, Ollama models, and configured API env vars
  const detected = await detectLocalAgents();
  const apiPresets = listApiPresets();
  const localAgents = Array.isArray(detected?.agents) ? detected.agents : [];
  const ollamaModels = Array.isArray(detected?.ollamaModels) ? detected.ollamaModels : [];
  const ollamaReachable = Boolean(detected?.ollamaReachable);

  const payload = {
    schemaVersion: '1.0.0',
    ok: true,
    readOnly: true,
    version: VERSION,
    detectedAt: detected?.detectedAt || new Date().toISOString(),
    availableCount: Number(detected?.availableCount ?? localAgents.filter((a) => a.available).length),
    agents: localAgents,
    localAgents,
    ollama: {
      reachable: ollamaReachable,
      models: ollamaModels,
    },
    ollamaModels,
    apiPresets,
  };

  if (flags.json) {
    printJson(payload);
    return 0;
  }

  process.stdout.write(`AreaChair Local Agents & API Presets v${VERSION} (100% read-only)\n\n`);
  process.stdout.write(`Local Agent CLIs (${payload.availableCount}/${localAgents.length} detected):\n`);
  const cliHeader = `${'ID'.padEnd(14)} ${'NAME'.padEnd(18)} ${'STATUS'.padEnd(10)} ${'MODEL SPEC'.padEnd(20)} LOCATION`;
  process.stdout.write(`  ${cliHeader}\n  ${'-'.repeat(cliHeader.length + 14)}\n`);
  for (const agent of localAgents) {
    const status = agent.available ? 'READY' : 'not found';
    const modelSpec = agent.modelId || agent.defaultModel || `${agent.id}/...`;
    const location = agent.shimPath || agent.executable || (agent.reachable ? 'http://127.0.0.1:11434' : '-');
    process.stdout.write(
      `  ${String(agent.id).padEnd(14)} ${String(agent.label || agent.id).slice(0, 17).padEnd(18)} ${status.padEnd(10)} ${String(modelSpec).slice(0, 19).padEnd(20)} ${location}\n`,
    );
  }

  process.stdout.write('\nLocal Ollama Models:\n');
  if (ollamaReachable && ollamaModels.length > 0) {
    for (const m of ollamaModels) {
      process.stdout.write(`  - ollama/${m}\n`);
    }
  } else if (ollamaReachable) {
    process.stdout.write('  Reachable at 127.0.0.1:11434 (0 models pulled).\n');
  } else {
    process.stdout.write('  Ollama not running (optional local $0 inference).\n');
  }

  process.stdout.write(`\nAPI & OpenAI-Compatible Presets (${apiPresets.length}):\n`);
  const apiHeader = `${'ID'.padEnd(14)} ${'PROVIDER'.padEnd(26)} ${'ENV VAR'.padEnd(22)} ${'ENV STATUS'.padEnd(12)} DEFAULT MODEL`;
  process.stdout.write(`  ${apiHeader}\n  ${'-'.repeat(apiHeader.length + 12)}\n`);
  for (const p of apiPresets) {
    const name = String(p.label || p.name || p.id).slice(0, 25);
    const envVar = String(p.envKey || p.envVar || p.apiKeyEnv || '-');
    const envStatus = p.local ? 'local' : (p.configured || p.hasEnvKey ? 'SET' : (envVar === '-' ? 'optional' : 'unset'));
    const defModel = String(p.exampleModel || p.defaultModel || '-');
    process.stdout.write(
      `  ${String(p.id).padEnd(14)} ${name.padEnd(26)} ${envVar.slice(0, 21).padEnd(22)} ${envStatus.padEnd(12)} ${defModel}\n`,
    );
  }

  return 0;
}

async function cmdMatch(positional, flags) {
  const paper = positional[0];
  const kind = flags.kind ? String(flags.kind).toLowerCase() : 'all';
  if (!VALID_KINDS.has(kind)) {
    throw makeCliError(`Invalid --kind "${kind}". Expected all, conference, or journal.`, 2);
  }
  const top = flags.top !== undefined
    ? parseFiniteNumber(flags.top, 'top', { integer: true, min: 1, max: 52 })
    : 6;

  const manuscript = ingestPaperFromCli(paper, flags);
  const result = matchVenues(manuscript, {
    kind,
    subfield: flags.subfield || 'all',
    core: flags.core || 'all',
    top,
  });

  if (flags.json) {
    printJson(result);
    return 0;
  }

  process.stdout.write(`AreaChair Venue Auto-Match ($0) — ${result.totalVenuesEvaluated} venues evaluated\n`);
  process.stdout.write(`Metrics: ~${result.manuscriptMetrics.estimatedBodyPages} pages (${result.manuscriptMetrics.bodyWords} words)\n`);
  const topSf = result.detectedSubfields.map((s) => `${s.displayName} (${s.score}%)`).join(', ');
  process.stdout.write(`Detected Subfields: ${topSf}\n\n`);

  for (const m of result.matches) {
    process.stdout.write(
      `#${m.rank}  ${m.name} [${m.venueId}]  CORE ${m.rankings.core} | ${m.kind} | ${m.subfield} | Fit: ${m.fitScore}/100\n`,
    );
    if (m.whyItFits.length > 0) {
      process.stdout.write(`    + ${m.whyItFits[0]}\n`);
    }
    if (m.whatBlocksIt.length > 0) {
      process.stdout.write(`    ! ${m.whatBlocksIt[0]}\n`);
    }
  }
  return 0;
}

async function cmdCheck(positional, flags) {
  const paper = positional[0];
  const venueSpec = resolveVenueOrThrow(flags.venue);
  const manuscript = ingestPaperFromCli(paper, flags);

  const report = await runTier0Preflight(manuscript, venueSpec, {
    verifyCitations: Boolean(flags['verify-citations']),
    extension: Boolean(flags.extension),
  });

  const exportWrapper = {
    schemaVersion: '1.0.0',
    runId: `ac-t0-${crypto.randomBytes(3).toString('hex')}`,
    status: report.earlyExitHold ? 'EARLY_EXIT_TIER0_HOLD' : 'COMPLETED',
    venue: {
      id: venueSpec.id,
      name: venueSpec.name,
      subfield: venueSpec.subfield,
      editionVerified: venueSpec.provenance?.editionVerified || '2026',
    },
    tier: 'tier0',
    roundtableMode: 'none',
    tier0: report,
    deai: null,
    r1BlindBallots: [],
    roundtableTrace: { eventsCount: 0, killCamStrikes: 0, positionFlips: [], events: [] },
    r3FinalBallots: [],
    mathGate: null,
    acMetaReview: null,
    revisionPlan: buildRevisionPlan({ tier0: report, venueSpec }),
    budget: { callsMade: 0, maxCallsDag: 0, cacheHitRatePct: 0, actualCostUsd: 0, worstCaseCapUsd: 0 },
  };
  const written = await writeHtmlAndBadgeOutputs(exportWrapper, flags);

  if (flags.json) {
    printJson(Object.keys(written).length > 0 ? { ...report, exportedFiles: written } : report);
  } else {
    process.stdout.write(`AreaChair Tier-0 Desk-Reject Preflight ($0) — ${venueSpec.name} (${venueSpec.id})\n`);
    process.stdout.write(
      `Verdict: ${report.verdict} | Blockers: ${report.summary.blockers} | Warnings: ${report.summary.warnings} | Info: ${report.summary.info}\n`,
    );
    process.stdout.write(
      `Length: ~${report.summary.estimatedBodyPages}p (${report.summary.bodyWords} words) | Statcheck: ${report.summary.statInconsistencies} | Code Leaks: ${report.summary.codeLeakFindings} | Citations: ${report.summary.citationIssues}\n`,
    );
    if (report.findings.length > 0) {
      process.stdout.write('\nFindings:\n');
      for (const f of report.findings) {
        process.stdout.write(`  [${f.severity}] ${f.id} ${f.code} (${f.anchor}) — ${f.message}\n`);
        if (f.remediation) {
          process.stdout.write(`      Fix: ${f.remediation}\n`);
        }
      }
    } else {
      process.stdout.write('\nAll 10 Tier-0 desk-reject check families passed cleanly.\n');
    }
    if (written.html) process.stdout.write(`\nHTML report written: ${written.html}\n`);
    if (written.badge) process.stdout.write(`SVG badge written: ${written.badge}\n`);
  }

  return (report.verdict === 'BLOCKER_HOLD' || report.earlyExitHold) ? 1 : 0;
}

async function cmdDeAi(positional, flags) {
  const mode = flags.mode ? String(flags.mode).toLowerCase() : 'scan';
  if (!VALID_DEAI_MODES.has(mode)) {
    throw makeCliError(`Invalid --mode "${mode}". Expected scan, plan, or audit-methods.`, 2);
  }

  if (mode === 'audit-methods') {
    const audit = auditDeAiMethods({
      tier: flags.tier || null,
      query: flags.query || null,
    });
    if (flags.json) {
      printJson(audit);
      return 0;
    }
    process.stdout.write(`AreaChair De-AI Myth-vs-Evidence Matrix (${audit.totalReturned ?? audit.methods?.length ?? 0} methods)\n\n`);
    for (const m of audit.methods || []) {
      process.stdout.write(`[${m.tier}] ${m.name} (${m.id})\n`);
      process.stdout.write(`  Mechanism: ${m.mechanism}\n`);
      process.stdout.write(`  Evidence:  ${m.why_it_works_or_fails}\n`);
    }
    return 0;
  }

  const paper = positional[0];
  const venueSpec = flags.venue ? resolveVenueOrThrow(flags.venue) : null;
  const manuscript = ingestPaperFromCli(paper, flags);
  const deaiReport = scanDeAi(manuscript, {
    subfield: flags.subfield || venueSpec?.subfield || null,
    venueSpec,
  });

  if (mode === 'plan') {
    const rewritePlan = buildRewritePlan(deaiReport, venueSpec);
    const payload = {
      schemaVersion: '1.0.0',
      deai: deaiReport,
      rewritePlan,
    };
    if (flags.json) {
      printJson(payload);
      return 0;
    }
    process.stdout.write(
      `AreaChair Empirical Pre-2023 De-AI Plan — Subfield: ${rewritePlan.baselineSubfield} | Risk: ${deaiReport.riskBand} (${deaiReport.overallFlavorIndex}/100)\n\n`,
    );
    if (rewritePlan.urgentIntegrityBlockers.length > 0) {
      process.stdout.write('URGENT TIER-D SNAKE-OIL BLOCKERS:\n');
      for (const b of rewritePlan.urgentIntegrityBlockers) {
        process.stdout.write(`  ! ${b.methodId}: ${b.warning}\n`);
      }
      process.stdout.write('\n');
    }
    process.stdout.write('7-Stage Subtractive Humanization Stages:\n');
    for (const st of rewritePlan.stages) {
      const marker = st.active ? '[ACTIVE]' : '[SKIP]  ';
      process.stdout.write(`  ${marker} Stage ${st.stage} (${st.name}): ${st.objective}\n`);
    }
    process.stdout.write(`\nCalibrated Rewrite Brief:\n  ${rewritePlan.zeroPinkElephantBrief}\n`);
    return 0;
  }

  if (flags.json) {
    printJson(deaiReport);
    return 0;
  }

  process.stdout.write(
    `AreaChair Pre-2023 CS De-AI Scan — Subfield: ${deaiReport.subfield} | Flavor Index: ${deaiReport.overallFlavorIndex}/100 (${deaiReport.riskBand})\n`,
  );
  const ls = deaiReport.layerScores || {};
  process.stdout.write(
    `Layer Scores — Lexical: ${ls.lexical ?? 0} | Syntactic: ${ls.syntacticCadence ?? 0} | Discourse: ${ls.discourseRhetorical ?? 0} | Substance: ${ls.scientificSubstance ?? 0}\n`,
  );
  if ((deaiReport.blockedSnakeOilWarnings || []).length > 0) {
    process.stdout.write('\nBLOCKED TIER-D SNAKE-OIL WARNINGS:\n');
    for (const w of deaiReport.blockedSnakeOilWarnings) {
      process.stdout.write(`  [${w.tier}] ${w.methodId}: ${w.warning}\n`);
    }
  }
  if ((deaiReport.findings || []).length > 0) {
    process.stdout.write(`\nFindings (${deaiReport.findings.length}):\n`);
    for (const f of deaiReport.findings.slice(0, 20)) {
      process.stdout.write(`  [${f.severity}] ${f.id} ${f.signalId} (${f.anchor}) — ${f.whyReviewersNotice}\n`);
    }
  } else {
    process.stdout.write('\nNo elevated AI-flavor signals detected against pre-2023 CS baseline.\n');
  }
  return 0;
}

async function cmdReview(positional, flags) {
  const paper = positional[0];
  const venueSpec = resolveVenueOrThrow(flags.venue);
  const tier = flags.tier ? String(flags.tier).toLowerCase() : 'standard';
  if (!VALID_TIERS.has(tier)) {
    throw makeCliError(`Invalid --tier "${tier}". Expected fast, standard, deep, or delta.`, 2);
  }
  const roundtableMode = flags.roundtable ? String(flags.roundtable).toLowerCase() : 'api';
  if (!VALID_RT_MODES.has(roundtableMode)) {
    throw makeCliError(`Invalid --roundtable "${roundtableMode}". Expected none, api, or embedded.`, 2);
  }

  const model = flags.model ? String(flags.model) : 'mock/deterministic';
  const weakModel = flags['weak-model'] ? String(flags['weak-model']) : null;
  const dryRun = Boolean(flags['dry-run']);
  const apiConfig = parseApiConfigFromFlags(flags, { model, dryRun });
  const seatModels = parseSeatModelsFromFlags(flags);
  const maxBudgetUsd = flags['max-budget-usd'] !== undefined
    ? parseFiniteNumber(flags['max-budget-usd'], 'max-budget-usd', { min: 0 })
    : 0.5;
  const dailyCapUsd = flags['daily-cap-usd'] !== undefined
    ? parseFiniteNumber(flags['daily-cap-usd'], 'daily-cap-usd', { min: 0 })
    : 5.0;
  const allowRecheck = Boolean(flags['allow-recheck']);
  const forcePastTier0 = Boolean(flags['force-past-tier0']);
  const confirmNonConfidential = Boolean(flags['confirm-non-confidential']);
  const revisionOf = flags['revision-of'] ? String(flags['revision-of']) : null;
  const ledgerDir = flags['ledger-dir'] || process.env.AREACHAIR_DATA_DIR || null;

  const manuscript = ingestPaperFromCli(paper, flags);
  const tier0Report = await runTier0Preflight(manuscript, venueSpec, {
    verifyCitations: Boolean(flags['verify-citations']),
    extension: Boolean(flags.extension),
  });
  const deaiReport = scanDeAi(manuscript, { venueSpec });
  const storyAudit = analyzeStorytelling(manuscript, venueSpec);

  // Mode A: Embedded Multi-Agent Roundtable room setup
  if (roundtableMode === 'embedded') {
    if (tier0Report.earlyExitHold && !forcePastTier0 && !dryRun) {
      const heldReport = {
        schemaVersion: '1.0.0',
        runId: `ac-run-${crypto.randomBytes(4).toString('hex')}`,
        status: 'EARLY_EXIT_TIER0_HOLD',
        venue: {
          id: venueSpec.id,
          name: venueSpec.name,
          subfield: venueSpec.subfield,
          editionVerified: venueSpec.provenance?.editionVerified || '2026',
        },
        tier,
        roundtableMode: 'embedded',
        tier0: tier0Report,
        deai: deaiReport,
        storyAudit,
        revisionPlan: buildRevisionPlan({ tier0: tier0Report, deai: deaiReport, storyAudit, venueSpec }),
      };
      if (flags.json) {
        printJson(heldReport);
      } else {
        const rendered = await renderReportForTerminal(heldReport);
        process.stdout.write(rendered);
      }
      return 1;
    }

    const dossier = buildDossier(manuscript, venueSpec, tier0Report, { deaiReport });
    const seats = selectSeats(venueSpec, tier);
    const roomDir = flags.room
      ? path.resolve(flags.room)
      : path.resolve(process.cwd(), `areachair-room-${venueSpec.id}`);

    if (dryRun) {
      const preview = {
        schemaVersion: '1.0.0',
        status: 'DRY_RUN',
        venue: { id: venueSpec.id, name: venueSpec.name, subfield: venueSpec.subfield },
        tier,
        roundtableMode: 'embedded',
        roomDir,
        seats: seats.map((s) => ({ seatId: s.id, roleTitle: s.roleTitle })),
        dossier: {
          dossierSha256: dossier.dossierSha256,
          estimatedTokens: dossier.estimatedTokens,
          incompletePackage: dossier.incompletePackage,
        },
        tier0: tier0Report,
        deai: deaiReport,
        storyAudit,
      };
      if (flags.json) {
        printJson(preview);
      } else {
        process.stdout.write(`Dry-run: would initialize embedded room at ${roomDir} with ${seats.length} seats (${seats.map((s) => s.id).join(', ')}).\n`);
      }
      return 0;
    }

    assertNoMsixLocalAppData(roomDir);
    const room = initEmbeddedRoom({ roomDir, dossier, venueSpec, seats });
    const metaPath = resolveSafeSubpath(roomDir, 'metadata.json');
    writeFileAtomicNoDelete(metaPath, `${JSON.stringify({ tier0: tier0Report, deai: deaiReport, storyAudit }, null, 2)}\n`);

    const payload = {
      schemaVersion: '1.0.0',
      status: 'EMBEDDED_ROOM_INITIALIZED',
      venue: { id: venueSpec.id, name: venueSpec.name, subfield: venueSpec.subfield },
      tier,
      roundtableMode: 'embedded',
      room,
      tier0: tier0Report,
      deai: deaiReport,
      storyAudit,
    };

    if (flags.json) {
      printJson(payload);
    } else {
      process.stdout.write(`Embedded Roundtable Room initialized: ${room.roomId}\n`);
      process.stdout.write(`Room Directory: ${room.roomDir}\n`);
      process.stdout.write(`Seats: ${room.seats.join(', ')} + area-chair\n`);
      process.stdout.write(`Join Kits: ${path.join(room.roomDir, 'seats', '<seat>', 'JOIN.md')}\n`);
    }
    return 0;
  }

  // Mode B (api) or Panel-Only (none)
  const report = await runApiRoundtable({
    manuscript,
    venueSpec,
    tier0Report,
    deaiReport,
    tier,
    roundtableMode,
    model,
    weakModel,
    apiConfig: apiConfig || undefined,
    seatModels: seatModels || undefined,
    maxBudgetUsd,
    dailyCapUsd,
    dryRun,
    confirmNonConfidential,
    ledgerDir,
    allowRecheck,
    forcePastTier0,
    revisionOf,
    revisionPlanBuilder: (ctx) => buildRevisionPlan({ ...ctx, storyAudit }),
  });

  report.storyAudit = storyAudit;
  if (
    (!report.revisionPlan || !Array.isArray(report.revisionPlan.items) || report.revisionPlan.items.length === 0) &&
    report.status === 'EARLY_EXIT_TIER0_HOLD'
  ) {
    report.revisionPlan = buildRevisionPlan({
      tier0: tier0Report,
      mathGate: null,
      ballots: [],
      roundtableTrace: null,
      deai: deaiReport,
      storyAudit,
      venueSpec,
    });
  }

  const written = await writeHtmlAndBadgeOutputs(report, flags);

  if (flags.json) {
    printJson(Object.keys(written).length > 0 ? { ...report, exportedFiles: written } : report);
  } else if (report.status === 'DRY_RUN') {
    process.stdout.write(`AreaChair Review Dry-Run — ${venueSpec.name} (${tier} | ${roundtableMode} | ${model})\n`);
    process.stdout.write(`Dossier SHA-256: ${report.dossier?.dossierSha256}\n`);
    process.stdout.write(`Seats (${report.seats?.length ?? 0}): ${(report.seats || []).map((s) => s.seatId).join(', ')}\n`);
    process.stdout.write(`Max DAG Calls: ${report.budget?.maxCallsDag ?? 0} | Worst-Case Cap: $${(report.budget?.worstCaseCapUsd ?? 0).toFixed(4)}\n`);
    process.stdout.write(`Tier-0 Status: ${tier0Report.verdict} (blockers=${tier0Report.summary.blockers}) | De-AI: ${deaiReport.riskBand} (${deaiReport.overallFlavorIndex}/100)\n`);
  } else {
    const rendered = await renderReportForTerminal(report);
    process.stdout.write(rendered.endsWith('\n') ? rendered : `${rendered}\n`);
    if (written.html) process.stdout.write(`HTML report written: ${written.html}\n`);
    if (written.badge) process.stdout.write(`SVG badge written: ${written.badge}\n`);
  }

  return exitCodeForReviewReport(report);
}

function sleepMs(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function buildReportFromRoomDir(roomDir) {
  const eventsPath = resolveSafeSubpath(roomDir, 'events.jsonl');
  const events = readJsonlSafe(eventsPath);
  if (!events.length) {
    throw makeCliError(`Room events.jsonl is missing or empty in ${roomDir}.`, 2, 'ROOM_NOT_INITIALIZED');
  }
  const state = reduceRoomEvents(events);
  const venueSpec = readJsonSafe(resolveSafeSubpath(roomDir, 'venue.json'), {
    id: state.venueId || 'generic-cs',
    name: state.venueId || 'CS Venue',
    subfield: 'ai-ml',
    provenance: { editionVerified: '2026' },
    reviewForm: { decisionTiers: ['Accept', 'Borderline', 'Reject'] },
  });
  const dossier = readJsonSafe(resolveSafeSubpath(roomDir, 'dossier.json'), {});
  const meta = readJsonSafe(resolveSafeSubpath(roomDir, 'metadata.json'), {});

  const r1Ballots = Object.values(state.r1Ballots || {})
    .map((entry) => entry?.ballot)
    .filter(Boolean);
  const r3Ballots = Object.values(state.r3Ballots || {})
    .map((entry) => entry?.ballot)
    .filter(Boolean);
  const finalBallots = r3Ballots.length > 0 ? r3Ballots : r1Ballots;

  const mathGate = state.mathGate || (
    finalBallots.length > 0
      ? evaluateMathGate(finalBallots, venueSpec, { incompletePackage: Boolean(dossier?.incompletePackage) })
      : null
  );

  const roundtableTrace = {
    eventsCount: state.eventsCount,
    killCamStrikes: state.killCamStrikes,
    positionFlips: state.positionFlips,
    events: state.events,
  };

  const revisionPlan = buildRevisionPlan({
    tier0: meta?.tier0 || null,
    mathGate,
    ballots: finalBallots,
    roundtableTrace,
    deai: meta?.deai || null,
    storyAudit: meta?.storyAudit || null,
    venueSpec,
  });

  return {
    schemaVersion: '1.0.0',
    runId: state.roomId || `ac-room-${crypto.randomBytes(3).toString('hex')}`,
    status: state.closed ? 'COMPLETED' : `IN_PROGRESS_${String(state.phase || 'r1_blind').toUpperCase()}`,
    venue: {
      id: venueSpec.id,
      name: venueSpec.name || venueSpec.id,
      subfield: venueSpec.subfield || 'ai-ml',
      editionVerified: venueSpec.provenance?.editionVerified || '2026',
    },
    tier: 'embedded',
    roundtableMode: 'embedded',
    dossier: {
      dossierSha256: dossier.dossierSha256 || state.dossierSha256 || '0'.repeat(64),
      envelopeHash16: dossier.envelopeHash16 || (state.dossierSha256 || '0'.repeat(16)).slice(0, 16),
      estimatedTokens: Number(dossier.estimatedTokens ?? 0),
      incompletePackage: Boolean(dossier.incompletePackage),
    },
    seal: {
      sealed: Boolean(state.r1Sealed),
      seatCount: Object.getOwnPropertyNames(state.r1Ballots || {}).length,
      sealSha256: state.r1SealSha256 || null,
      sealedAt: null,
    },
    tier0: meta?.tier0 || null,
    deai: meta?.deai || null,
    storyAudit: meta?.storyAudit || null,
    r1BlindBallots: r1Ballots,
    roundtableTrace,
    r3FinalBallots: r3Ballots,
    mathGate,
    acMetaReview: state.acMeta || null,
    revisionPlan,
    budget: { callsMade: 0, maxCallsDag: 0, cacheHitRatePct: 0, actualCostUsd: 0, worstCaseCapUsd: 0 },
  };
}

async function cmdRoundtable(positional, flags) {
  const sub = positional[0];
  if (!sub) {
    throw makeCliError(
      'Missing roundtable subcommand. Expected one of: init, join, status, wait, submit, advance, replay, export-pages.',
      2,
    );
  }

  switch (sub) {
    case 'init': {
      const roomDir = flags.room;
      if (!roomDir) {
        throw makeCliError('roundtable init requires --room <dir>.', 2);
      }
      assertNoMsixLocalAppData(roomDir);
      const venueSpec = resolveVenueOrThrow(flags.venue);
      const tier = flags.tier ? String(flags.tier).toLowerCase() : 'standard';
      if (!VALID_TIERS.has(tier)) {
        throw makeCliError(`Invalid --tier "${tier}". Expected fast, standard, deep, or delta.`, 2);
      }
      const paperPath = flags.paper || positional[1];
      const manuscript = ingestPaperFromCli(paperPath, flags);
      const tier0Report = await runTier0Preflight(manuscript, venueSpec);
      const deaiReport = scanDeAi(manuscript, { venueSpec });
      const storyAudit = analyzeStorytelling(manuscript, venueSpec);
      const dossier = buildDossier(manuscript, venueSpec, tier0Report, { deaiReport });
      const seats = selectSeats(venueSpec, tier);
      const res = initEmbeddedRoom({
        roomDir: path.resolve(roomDir),
        dossier,
        venueSpec,
        seats,
        roomId: flags['room-id'] || undefined,
      });

      const metaPath = resolveSafeSubpath(res.roomDir, 'metadata.json');
      writeFileAtomicNoDelete(metaPath, `${JSON.stringify({ tier0: tier0Report, deai: deaiReport, storyAudit }, null, 2)}\n`);

      if (flags.json) {
        printJson(res);
      } else {
        process.stdout.write(`Initialized roundtable room ${res.roomId} at ${res.roomDir}\n`);
        process.stdout.write(`Venue: ${venueSpec.name} (${venueSpec.id}) | Seats: ${res.seats.join(', ')} + area-chair\n`);
      }
      return 0;
    }

    case 'join': {
      if (!flags.room || !flags.seat) {
        throw makeCliError('roundtable join requires --room <dir> and --seat <id>.', 2);
      }
      assertNoMsixLocalAppData(flags.room);
      const joinPath = resolveSafeSubpath(path.resolve(flags.room), `seats/${flags.seat}/JOIN.md`);
      if (!fs.existsSync(joinPath)) {
        throw makeCliError(`JOIN.md not found for seat "${flags.seat}" in room ${flags.room}.`, 2, 'SEAT_NOT_FOUND');
      }
      const markdown = fs.readFileSync(joinPath, 'utf8');
      if (flags.json) {
        printJson({
          schemaVersion: '1.0.0',
          ok: true,
          roomDir: path.resolve(flags.room),
          seatId: flags.seat,
          agent: flags.agent || 'generic',
          joinFile: joinPath,
          markdown,
        });
      } else {
        process.stdout.write(markdown);
      }
      return 0;
    }

    case 'status': {
      if (!flags.room) {
        throw makeCliError('roundtable status requires --room <dir>.', 2);
      }
      const status = readRoomStatus(path.resolve(flags.room), flags.seat || null);
      if (flags.json) {
        printJson(status);
      } else {
        process.stdout.write(`Room: ${status.roomId} | Venue: ${status.venueId} | Phase: ${status.phase}\n`);
        process.stdout.write(`R1 Sealed: ${status.r1Sealed ? `YES (${status.r1SealSha256?.slice(0, 12)})` : 'NO'} | Events: ${status.state.eventsCount}\n`);
        process.stdout.write(`Seats: ${(status.state.seats || []).join(', ')} | Kill Cam Strikes: ${status.state.killCamStrikes}\n`);
        if (status.blindMasked) {
          process.stdout.write(`Blind Masking: ACTIVE for seat ${status.maskedForSeat}\n`);
        }
      }
      return 0;
    }

    case 'wait': {
      if (!flags.room) {
        throw makeCliError('roundtable wait requires --room <dir>.', 2);
      }
      const roomDir = path.resolve(flags.room);
      const since = flags.since !== undefined
        ? parseFiniteNumber(flags.since, 'since', { integer: true, min: 0 })
        : null;
      const timeoutMs = flags.timeout !== undefined
        ? parseFiniteNumber(flags.timeout, 'timeout', { integer: true, min: 0, max: 300000 })
        : 0;

      const initial = readRoomStatus(roomDir, flags.seat || null);
      const baselineSeq = since !== null ? since : initial.state.lastSeq;
      const initialPhase = initial.phase;
      const deadline = Date.now() + timeoutMs;
      let latest = initial;
      let changed = since !== null && initial.state.lastSeq > since;

      while (!changed && Date.now() < deadline) {
        await sleepMs(250);
        latest = readRoomStatus(roomDir, flags.seat || null);
        if (latest.state.lastSeq > baselineSeq || latest.phase !== initialPhase || latest.state.closed) {
          changed = true;
          break;
        }
      }

      const out = {
        schemaVersion: '1.0.0',
        ok: true,
        changed,
        roomId: latest.roomId,
        phase: latest.phase,
        lastSeq: latest.state.lastSeq,
        r1Sealed: latest.r1Sealed,
        closed: Boolean(latest.state.closed),
        status: latest,
      };
      if (flags.json) {
        printJson(out);
      } else {
        process.stdout.write(
          `Room ${out.roomId} | Phase: ${out.phase} | Seq: ${out.lastSeq} | Changed: ${out.changed ? 'yes' : 'no'}\n`,
        );
      }
      return 0;
    }

    case 'submit': {
      if (!flags.room || !flags.seat) {
        throw makeCliError('roundtable submit requires --room <dir> and --seat <id>.', 2);
      }
      let body = '';
      if (flags.file === '-') {
        body = fs.readFileSync(0, 'utf8');
      } else if (flags.file) {
        assertSafePath(flags.file);
        const absFile = path.resolve(flags.file);
        if (!fs.existsSync(absFile)) {
          throw makeCliError(`Submission file not found: ${flags.file}`, 2, 'FILE_NOT_FOUND');
        }
        body = fs.readFileSync(absFile, 'utf8');
      } else if (flags.body !== undefined) {
        body = String(flags.body);
      } else {
        throw makeCliError('roundtable submit requires --file <path|-> or --body <text>.', 2);
      }

      const res = submitSeatTurn({
        roomDir: path.resolve(flags.room),
        seatId: flags.seat,
        token: flags.token ?? null,
        body,
        requireToken: true,
      });

      if (flags.json) {
        printJson(res);
      } else if (res.ok) {
        process.stdout.write(`Accepted turn seq=${res.seq} in phase=${res.phase} (r1Sealed=${res.r1Sealed})\n`);
        if (res.positionFlip) {
          process.stdout.write(
            `Position Flip recorded: ${res.positionFlip.seatId} (${res.positionFlip.fromScore} -> ${res.positionFlip.toScore})\n`,
          );
        }
      } else if (res.blockedByAntiFluff) {
        process.stdout.write(`STRUCK BY ANTI-FLUFF KILL CAM (seq=${res.seq}, forfeited=${res.forfeited}):\n`);
        for (const v of res.violations || []) {
          process.stdout.write(`  - [${v.gate}] ${v.message}\n`);
        }
      } else {
        process.stderr.write(`Submission rejected [${res.error}]: ${res.message}\n`);
      }

      if (res.ok) return 0;
      if (res.blockedByAntiFluff) return 1;
      if (res.error === 'INVALID_SEAT_ID' || res.error === 'EMPTY_BODY' || res.error === 'ROOM_NOT_INITIALIZED') {
        return 2;
      }
      return 1;
    }

    case 'advance': {
      if (!flags.room) {
        throw makeCliError('roundtable advance requires --room <dir>.', 2);
      }
      const res = advanceRoomPhase(path.resolve(flags.room));
      if (flags.json) {
        printJson(res);
      } else if (res.ok) {
        process.stdout.write(`Phase advanced: ${res.fromPhase} -> ${res.toPhase}\n`);
        if (res.mathGate) {
          process.stdout.write(
            `AC Math Gate: ${res.mathGate.verdict} (${res.mathGate.venueNativeDecision})\n`,
          );
        }
      } else {
        process.stderr.write(`Cannot advance room [${res.error}]: ${res.message}\n`);
      }
      return res.ok ? 0 : 1;
    }

    case 'replay': {
      if (!flags.room) {
        throw makeCliError('roundtable replay requires --room <dir>.', 2);
      }
      const roomDir = path.resolve(flags.room);
      assertNoMsixLocalAppData(roomDir);
      const events = readJsonlSafe(resolveSafeSubpath(roomDir, 'events.jsonl'));
      const state = reduceRoomEvents(events);
      const payload = {
        schemaVersion: '1.0.0',
        roomId: state.roomId,
        venueId: state.venueId,
        phase: state.phase,
        r1Sealed: state.r1Sealed,
        r1SealSha256: state.r1SealSha256,
        killCamStrikes: state.killCamStrikes,
        positionFlips: state.positionFlips,
        mathGate: state.mathGate,
        events,
      };
      if (flags.json) {
        printJson(payload);
      } else {
        process.stdout.write(`AreaChair Roundtable Replay — ${state.roomId} (${state.venueId})\n`);
        process.stdout.write(`Phase: ${state.phase} | Events: ${events.length} | Kill Cam Strikes: ${state.killCamStrikes} | Flips: ${state.positionFlips.length}\n\n`);
        for (const ev of events) {
          const who = ev.seatId ? ` [${ev.seatId}]` : '';
          process.stdout.write(`#${ev.seq} (${ev.phase || '-'}) ${ev.type}${who}\n`);
          if (ev.type === 'gate_blocked' && ev.killCam) {
            process.stdout.write(`    STRUCK: ${(ev.killCam.gates || []).join(', ')} (forfeited=${ev.killCam.forfeited})\n`);
          }
          if (ev.type === 'position_flipped' && ev.positionFlip) {
            const pf = ev.positionFlip;
            process.stdout.write(`    FLIP: ${pf.seatId} ${pf.fromScore} -> ${pf.toScore} (${pf.triggerReason})\n`);
          }
          if (ev.type === 'ac_gate_computed' && ev.mathGate) {
            process.stdout.write(`    GATE VERDICT: ${ev.mathGate.verdict} (${ev.mathGate.venueNativeDecision})\n`);
          }
        }
      }
      return 0;
    }

    case 'export-pages': {
      if (!flags.room) {
        throw makeCliError('roundtable export-pages requires --room <dir>.', 2);
      }
      const roomDir = path.resolve(flags.room);
      assertNoMsixLocalAppData(roomDir);
      const outDir = flags.out ? path.resolve(flags.out) : resolveSafeSubpath(roomDir, 'pages');
      assertSafePath(outDir);
      const report = buildReportFromRoomDir(roomDir);
      const { exportStaticPages } = await import('../src/studio/html-export.mjs');
      const result = exportStaticPages(report, outDir);
      if (flags.json) {
        printJson({ schemaVersion: '1.0.0', ok: true, outDir, ...result });
      } else {
        process.stdout.write(`Static GitHub Pages showcase exported to ${outDir}\n`);
      }
      return 0;
    }

    default:
      throw makeCliError(
        `Unknown roundtable subcommand "${sub}". Expected: init, join, status, wait, submit, advance, replay, export-pages.`,
        2,
      );
  }
}

async function cmdRebuttal(positional, flags) {
  const paper = positional[0];
  if (!flags.review) {
    throw makeCliError('rebuttal requires --review <run.json>.', 2);
  }
  assertSafePath(flags.review);
  const reviewPath = path.resolve(flags.review);
  if (!fs.existsSync(reviewPath)) {
    throw makeCliError(`Review report JSON not found: ${flags.review}`, 2, 'FILE_NOT_FOUND');
  }
  const reviewReport = readJsonSafe(reviewPath, null);
  if (!reviewReport || typeof reviewReport !== 'object') {
    throw makeCliError(`Failed to parse review JSON file: ${flags.review}`, 2, 'INVALID_JSON');
  }

  let rebuttalDraft = '';
  if (flags.draft === '-') {
    rebuttalDraft = fs.readFileSync(0, 'utf8');
  } else if (flags.draft) {
    assertSafePath(flags.draft);
    const draftPath = path.resolve(flags.draft);
    if (!fs.existsSync(draftPath)) {
      throw makeCliError(`Rebuttal draft file not found: ${flags.draft}`, 2, 'FILE_NOT_FOUND');
    }
    rebuttalDraft = fs.readFileSync(draftPath, 'utf8');
  } else if (!flags['dry-run']) {
    throw makeCliError('rebuttal requires --draft <rebuttal.md> (or "-" for stdin).', 2);
  }

  const manuscript = paper ? ingestPaperFromCli(paper, flags) : null;
  const venueId = flags.venue || reviewReport?.venue?.id || null;
  const venueSpec = venueId ? getVenue(venueId) : null;
  const model = flags.model ? String(flags.model) : 'mock/deterministic';
  const apiConfig = parseApiConfigFromFlags(flags, { model, dryRun: Boolean(flags['dry-run']) });
  const seatModels = parseSeatModelsFromFlags(flags);
  const maxBudgetUsd = flags['max-budget-usd'] !== undefined
    ? parseFiniteNumber(flags['max-budget-usd'], 'max-budget-usd', { min: 0 })
    : 0.2;

  const result = await simulateRebuttal({
    manuscript,
    reviewReport,
    rebuttalDraft,
    venueSpec,
    model,
    apiConfig: apiConfig || undefined,
    seatModels: seatModels || undefined,
    maxBudgetUsd,
    dryRun: Boolean(flags['dry-run']),
  });

  if (flags.json) {
    printJson(result);
  } else if (result.dryRun) {
    process.stdout.write(`Rebuttal Dry-Run — Model: ${result.model} | Estimated Cost: $${result.estimatedCostUsd} (Cap: $${result.maxBudgetUsd})\n`);
  } else if (result.status === 'HALTED_BUDGET_CAP') {
    process.stderr.write(`${result.message}\n`);
  } else {
    process.stdout.write(`AreaChair Rebuttal Simulation — ${result.venueName || venueSpec?.name || venueId || 'Target Venue'}\n`);
    const beforeV = result.beforeDecision?.verdict || 'UNKNOWN';
    const afterV = result.predictedAfterDecision?.verdict || 'UNKNOWN';
    const flipped = Boolean(result.decisionFlipped);
    process.stdout.write(`Gate Projection: ${beforeV} -> ${afterV} (${flipped ? 'DECISION FLIPPED' : 'NO FLIP YET'}, flipProb=${result.flipProbability})\n`);
    if (result.overallRebuttalScores) {
      const s = result.overallRebuttalScores;
      process.stdout.write(
        `Axes — Directness: ${s.directness} | Evidence: ${s.evidenceGrounding} | Tone: ${s.toneCalibration} | Scope Honesty: ${s.scopeHonesty} | Composite: ${s.composite}\n`,
      );
    }
    if (Array.isArray(result.seatMovements) && result.seatMovements.length > 0) {
      process.stdout.write('\nSeat Movements:\n');
      for (const sm of result.seatMovements) {
        process.stdout.write(`  - ${sm.seatId}: ${sm.beforeScore} -> ${sm.predictedAfterScore} (venue: ${sm.beforeVenueRating} -> ${sm.predictedVenueRating})\n`);
      }
    }
    if (Array.isArray(result.remainingVetoBlockers) && result.remainingVetoBlockers.length > 0) {
      process.stdout.write('\nRemaining Veto Blockers:\n');
      for (const rb of result.remainingVetoBlockers) {
        process.stdout.write(`  ! ${rb}\n`);
      }
    }
  }

  return result.status === 'HALTED_BUDGET_CAP' ? 3 : 0;
}

function cmdDiff(positional, flags) {
  const [fromId, toId] = positional;
  if (!fromId || !toId) {
    throw makeCliError('diff requires two venue IDs: areachair diff <from-venue> <to-venue>.', 2);
  }
  const result = diffVenues(fromId, toId);
  if (flags.json) {
    printJson(result);
    return 0;
  }

  process.stdout.write(`AreaChair Cross-Venue Retargeting Diff: ${result.from.name} (${result.from.id}) -> ${result.to.name} (${result.to.id})\n`);
  process.stdout.write(`Length: ${result.lengthDelta.fromCap} -> ${result.lengthDelta.toCap} (${result.lengthDelta.direction})\n`);
  const extReq = result.kindTransition?.extensionRequirement;
  if (extReq?.required || extReq?.prohibited) {
    process.stdout.write(`Extension Rule: ${extReq.note}\n`);
  }
  process.stdout.write('\nPrioritized Migration Checklist:\n');
  for (const item of result.migrationChecklist || []) {
    process.stdout.write(`  [${item.priority}] (${item.category}) ${item.action}\n`);
    if (item.detail) process.stdout.write(`      ${item.detail}\n`);
  }
  return 0;
}

function cmdList(flags) {
  const venues = listVenues({
    subfield: flags.subfield || 'all',
    kind: flags.kind || 'all',
    core: flags.core || 'all',
    ccf: flags.ccf || 'all',
    query: flags.query || '',
  });

  if (flags.json) {
    printJson({
      schemaVersion: '1.0.0',
      count: venues.length,
      venues: venues.map((v) => ({
        id: v.id,
        name: v.name,
        fullName: v.fullName,
        subfield: v.subfield,
        kind: v.kind,
        core: v.rankings.core,
        ccf: v.rankings.ccf,
        maxBodyPages: v.hardGates.maxBodyPages,
        blinding: v.hardGates.blinding,
        rebuttalModel: v.hardGates.rebuttalModel,
      })),
    });
    return 0;
  }

  process.stdout.write(`AreaChair CS CORE A/A* Registry (${venues.length} venues)\n\n`);
  const header = `${'ID'.padEnd(18)} ${'NAME'.padEnd(16)} ${'CORE'.padEnd(5)} ${'KIND'.padEnd(11)} ${'SUBFIELD'.padEnd(19)} ${'PAGES'.padEnd(7)} BLINDING`;
  process.stdout.write(`${header}\n${'-'.repeat(header.length + 12)}\n`);
  for (const v of venues) {
    const pages = v.hardGates.maxBodyPages != null ? `${v.hardGates.maxBodyPages}p` : 'open';
    process.stdout.write(
      `${v.id.padEnd(18)} ${v.name.slice(0, 15).padEnd(16)} ${String(v.rankings.core).padEnd(5)} ${v.kind.padEnd(11)} ${v.subfield.padEnd(19)} ${pages.padEnd(7)} ${v.hardGates.blinding}\n`,
    );
  }
  return 0;
}

function cmdInfo(positional, flags) {
  const venue = resolveVenueOrThrow(positional[0]);
  if (flags.json) {
    printJson(venue);
    return 0;
  }

  process.stdout.write(`${venue.name} — ${venue.fullName}\n`);
  process.stdout.write(`ID: ${venue.id} | Subfield: ${venue.subfieldDisplayName} (${venue.subfield}) | Kind: ${venue.kind} | CORE: ${venue.rankings.core} | CCF: ${venue.rankings.ccf}\n`);
  process.stdout.write(`Edition Verified: ${venue.provenance.editionVerified} (${venue.provenance.verifiedAt}) | URL: ${venue.provenance.officialUrl}\n\n`);

  const hg = venue.hardGates;
  process.stdout.write('Hard Gates:\n');
  process.stdout.write(`  Length: ${hg.maxBodyPages ?? 'open'} pages (${hg.pageLimitType}) | Blinding: ${hg.blinding} | Rebuttal: ${hg.rebuttalModel} | AE: ${hg.artifactEvaluation}\n`);
  if ((hg.mandatorySections || []).length > 0) {
    process.stdout.write(`  Mandatory Sections: ${hg.mandatorySections.join(', ')}\n`);
  }
  if ((hg.forbiddenLatexPackages || []).length > 0) {
    process.stdout.write(`  Forbidden LaTeX Packages: ${hg.forbiddenLatexPackages.join(', ')}\n`);
  }

  const rf = venue.reviewForm;
  process.stdout.write('\nAuthentic Review Form:\n');
  process.stdout.write(`  Primary Rating: ${rf.primaryRating.name} [${rf.primaryRating.scale.join(', ')}] (accept threshold: ${rf.primaryRating.acceptThreshold})\n`);
  process.stdout.write(`  Decision Tiers: ${rf.decisionTiers.join(' | ')}\n`);

  const cc = venue.communityCulture;
  process.stdout.write('\nFatal Rejection Triggers:\n');
  for (const t of cc.fatalRejectionTriggers || []) {
    process.stdout.write(`  - ${t}\n`);
  }
  process.stdout.write('\nChampion Triggers:\n');
  for (const t of cc.championTriggers || []) {
    process.stdout.write(`  + ${t}\n`);
  }
  if (cc.storytellingArc) {
    process.stdout.write(`\nWinning Opening Move: ${cc.storytellingArc.openingMove}\n`);
    process.stdout.write(`Narrative Beats: ${(cc.storytellingArc.requiredNarrativeBeats || []).join(' -> ')}\n`);
  }
  return 0;
}

function cmdMcp(flags) {
  if (!flags.room || !flags.seat) {
    throw makeCliError('mcp requires --room <dir> and --seat <id>.', 2);
  }
  assertNoMsixLocalAppData(flags.room);
  startStdioMcpServer({
    roomDir: path.resolve(flags.room),
    seatId: flags.seat,
  });
  // Keep process alive reading stdin until EOF
  return null;
}

function checkPdftotextAvailable() {
  const bin = resolvePdftotextBinary();
  if (!bin) {
    return { available: false, detail: 'optional (built-in JS PDF parser active)' };
  }
  try {
    const out = execFileSync(bin, ['-v'], {
      shell: false,
      windowsHide: true,
      timeout: 1500,
      stdio: ['ignore', 'pipe', 'pipe'],
      encoding: 'utf8',
    });
    const firstLine = String(out || '').split(/\r?\n/)[0] || 'available';
    return { available: true, detail: firstLine.trim() || 'available', path: bin };
  } catch (err) {
    // Some pdftotext builds print version to stderr and exit non-zero on -v
    const stderrText = err && err.stderr ? String(err.stderr) : '';
    if (/pdftotext\s+version/i.test(stderrText)) {
      return { available: true, detail: stderrText.split(/\r?\n/)[0].trim(), path: bin };
    }
    return { available: false, detail: 'optional (built-in JS PDF parser active)' };
  }
}

async function cmdDoctor(flags) {
  // 100% READ-ONLY diagnostic pass
  const nodeMajor = Number(process.versions.node.split('.')[0]);
  const nodeOk = Number.isInteger(nodeMajor) && nodeMajor >= 22;

  const regValidation = validateRegistry(REPO_ROOT);

  const datasets = [];
  let datasetsOk = true;
  for (const filename of FROZEN_DATASETS) {
    const abs = path.join(REPO_ROOT, 'data', filename);
    if (!fs.existsSync(abs)) {
      datasetsOk = false;
      datasets.push({ file: filename, exists: false, validJson: false, sha256: null });
      continue;
    }
    const buf = fs.readFileSync(abs);
    const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
    let validJson = false;
    try {
      JSON.parse(buf.toString('utf8'));
      validJson = true;
    } catch {
      datasetsOk = false;
    }
    datasets.push({ file: filename, exists: true, validJson, bytes: buf.length, sha256: sha256.slice(0, 16) });
  }

  // Check plugin.json 10-key strict whitelist & 7 skills
  const pluginPath = path.join(REPO_ROOT, 'plugin.json');
  const pluginObj = readJsonSafe(pluginPath, null);
  const pluginKeys = pluginObj ? Object.keys(pluginObj) : [];
  const unknownPluginKeys = pluginKeys.filter((k) => !ANTIGRAVITY_WHITELIST_KEYS.includes(k));
  const missingPluginKeys = ANTIGRAVITY_WHITELIST_KEYS.filter((k) => !pluginKeys.includes(k));
  const missingSkills = SKILL_NAMES.filter((s) => !fs.existsSync(path.join(REPO_ROOT, 'skills', s, 'SKILL.md')));
  const pluginOk = Boolean(
    pluginObj &&
    unknownPluginKeys.length === 0 &&
    missingPluginKeys.length === 0 &&
    Array.isArray(pluginObj.suggestedPrompts) &&
    pluginObj.suggestedPrompts.length <= 3 &&
    missingSkills.length === 0,
  );

  const pdftotext = checkPdftotextAvailable();
  let ollama = { reachable: false, models: [] };
  try {
    ollama = await checkOllamaReachable(1200);
  } catch {
    ollama = { reachable: false, models: [] };
  }

  let room = null;
  let roomOk = true;
  if (flags.room) {
    try {
      const roomDir = path.resolve(flags.room);
      assertNoMsixLocalAppData(roomDir);
      const eventsPath = resolveSafeSubpath(roomDir, 'events.jsonl');
      if (!fs.existsSync(eventsPath)) {
        roomOk = false;
        room = { ok: false, roomDir, error: 'Missing events.jsonl' };
      } else {
        const events = readJsonlSafe(eventsPath);
        const state = reduceRoomEvents(events);
        room = {
          ok: events.length > 0,
          roomDir,
          roomId: state.roomId,
          phase: state.phase,
          eventsCount: events.length,
          r1Sealed: state.r1Sealed,
          killCamStrikes: state.killCamStrikes,
        };
        if (events.length === 0) roomOk = false;
      }
    } catch (err) {
      roomOk = false;
      room = { ok: false, roomDir: flags.room, error: err instanceof Error ? err.message : String(err) };
    }
  }

  const regOk = Boolean(regValidation.valid);
  const ok = nodeOk && regOk && datasetsOk && pluginOk && roomOk;
  const report = {
    schemaVersion: '1.0.0',
    ok,
    readOnly: true,
    version: VERSION,
    node: { version: process.versions.node, ok: nodeOk, required: '>=22.0.0' },
    registry: {
      ok: regOk,
      venueCount: regValidation.venueCount ?? 52,
      subfieldCount: regValidation.subfieldCount ?? 9,
      publisherCount: regValidation.publisherCount ?? 8,
      uniqueReviewFormCount: regValidation.uniqueReviewFormCount ?? 52,
      errors: regValidation.errors || [],
      staleCount: regValidation.staleCount ?? (regValidation.staleVenues || []).length,
    },
    datasets: { ok: datasetsOk, files: datasets },
    plugin: {
      ok: pluginOk,
      whitelistValid: unknownPluginKeys.length === 0 && missingPluginKeys.length === 0,
      unknownPluginKeys,
      missingPluginKeys,
      skillsPresent: SKILL_NAMES.length - missingSkills.length,
      missingSkills,
    },
    tools: { pdftotext },
    ollama,
    room,
  };

  if (flags.json) {
    printJson(report);
  } else {
    process.stdout.write(`AreaChair Doctor v${VERSION} (100% read-only) — ${ok ? 'HEALTHY' : 'ISSUES FOUND'}\n`);
    process.stdout.write(`  Node.js:   ${process.versions.node} (${nodeOk ? 'OK' : 'FAIL: need >=22'})\n`);
    process.stdout.write(`  Registry:  ${report.registry.venueCount} venues / ${report.registry.subfieldCount} subfields (${regOk ? 'OK' : 'FAIL'})\n`);
    process.stdout.write(`  Datasets:  ${datasets.filter((d) => d.validJson).length}/${FROZEN_DATASETS.length} frozen empirical JSON files (${datasetsOk ? 'OK' : 'FAIL'})\n`);
    process.stdout.write(`  Plugin:    10-key whitelist + ${report.plugin.skillsPresent}/${SKILL_NAMES.length} skills (${pluginOk ? 'OK' : 'FAIL'})\n`);
    process.stdout.write(`  pdftotext: ${pdftotext.available ? `available (${pdftotext.detail})` : pdftotext.detail}\n`);
    process.stdout.write(`  Ollama:    ${ollama?.reachable ? 'reachable (local $0 models ready)' : 'not running (optional)'}\n`);
    if (room) {
      process.stdout.write(`  Room:      ${room.ok ? `OK (${room.roomId}, phase=${room.phase}, events=${room.eventsCount})` : `FAIL (${room.error})`}\n`);
    }
  }

  return ok ? 0 : 1;
}

async function cmdPushReview(flags) {
  const rawUrl = String(flags.url || 'http://127.0.0.1:43930').trim();
  const sessionId = String(flags.session || '').trim();
  const importToken = String(flags.token || '').trim();

  if (!sessionId) {
    throw makeCliError('push-review requires --session <sessionId>.', 2, 'MISSING_SESSION');
  }
  if (!importToken) {
    throw makeCliError('push-review requires --token <importToken>.', 2, 'MISSING_TOKEN');
  }

  let parsedUrl;
  try {
    parsedUrl = new URL(rawUrl);
  } catch {
    throw makeCliError(`Invalid --url "${rawUrl}". Expected http://127.0.0.1:<port>.`, 2, 'INVALID_URL');
  }
  if (parsedUrl.protocol !== 'http:' || (parsedUrl.hostname !== '127.0.0.1' && parsedUrl.hostname !== 'localhost')) {
    throw makeCliError(`push-review strictly refuses non-loopback target "${rawUrl}" (127.0.0.1 / localhost only).`, 2, 'NON_LOOPBACK_FORBIDDEN');
  }

  let rawText = '';
  if (flags.file === '-') {
    rawText = fs.readFileSync(0, 'utf8');
  } else if (flags.file) {
    assertSafePath(flags.file);
    const abs = path.resolve(flags.file);
    if (!fs.existsSync(abs)) {
      throw makeCliError(`Review file not found: ${flags.file}`, 2, 'FILE_NOT_FOUND');
    }
    rawText = fs.readFileSync(abs, 'utf8');
  } else if (flags.body) {
    rawText = String(flags.body);
  } else {
    throw makeCliError('push-review requires --file <path|-> or --body <json>.', 2, 'MISSING_REVIEW_INPUT');
  }

  const endpoint = `${parsedUrl.origin}/api/host-import`;
  let res;
  try {
    res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-AreaChair-Import-Token': importToken,
      },
      body: JSON.stringify({ sessionId, rawText }),
    });
  } catch (err) {
    throw makeCliError(`Could not reach AreaChair Studio at ${parsedUrl.origin}: ${err?.message || 'connection failed'}`, 1, 'STUDIO_UNREACHABLE');
  }

  const text = await res.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    data = { error: text };
  }

  if (!res.ok) {
    throw makeCliError(data?.error || `Studio rejected import with HTTP ${res.status}`, res.status === 401 ? 1 : 2, data?.code || 'PUSH_FAILED');
  }

  const summary = {
    schemaVersion: '1.0.0',
    ok: true,
    pushedToStudio: parsedUrl.origin,
    sessionId,
    runId: data.runId,
    venue: data.venue?.name || data.venue?.id || 'n/a',
    verdict: data.mathGate?.verdict || data.status,
    venueNativeDecision: data.mathGate?.venueNativeDecision || data.status,
    seatsCount: (data.r3FinalBallots || []).length,
    revisionItems: (data.revisionPlan?.items || []).length,
  };

  if (flags.json) {
    printJson(summary);
  } else {
    process.stdout.write(`Synced review live into AreaChair Studio (${parsedUrl.origin})\n`);
    process.stdout.write(`  Venue:   ${summary.venue}\n`);
    process.stdout.write(`  Verdict: ${summary.verdict} (${summary.venueNativeDecision})\n`);
    process.stdout.write(`  Seats:   ${summary.seatsCount} blind ballots | ${summary.revisionItems} revision items\n`);
  }
  return 0;
}

async function cmdBench(positional, flags) {
  const inputPath = flags.input || positional[0];
  if (!inputPath) {
    throw makeCliError('bench requires --input <jsonl|dir> (or positional <jsonl|dir>).', 2, 'MISSING_INPUT');
  }
  const bootstrapResamples = flags.bootstrap !== undefined
    ? parseFiniteNumber(flags.bootstrap, 'bootstrap', { integer: true, min: 0, max: 10000 })
    : 1000;
  const seed = flags.seed !== undefined
    ? parseFiniteNumber(flags.seed, 'seed', { integer: true })
    : 20261225;
  const yearFilter = flags.year !== undefined
    ? parseFiniteNumber(flags.year, 'year', { integer: true, min: 2015, max: 2035 })
    : null;
  const calibrationInput = flags['calibration-input'] || null;

  const report = await runIclrBenchmark(inputPath, {
    denoise: Boolean(flags.denoise),
    bootstrapResamples,
    seed,
    yearFilter,
    calibrationInput,
  });

  if (flags.out) {
    assertSafePath(flags.out);
    writeFileAtomicNoDelete(flags.out, `${JSON.stringify(report, null, 2)}\n`);
  }

  if (flags.json) {
    printJson(report);
  } else {
    process.stdout.write(formatIclrBenchmarkTable(report));
    if (flags.out) {
      process.stdout.write(`Benchmark JSON written: ${path.resolve(flags.out)}\n`);
    }
  }

  return report.dataset.evaluated > 0 ? 0 : 2;
}

function cmdInstall(positional, flags) {
  const host = positional[0];
  if (!host) {
    throw makeCliError(`install requires <host>: ${SUPPORTED_HOSTS.join(' | ')}.`, 2);
  }
  const opts = {
    sourceRoot: REPO_ROOT,
    targetDir: flags['target-dir'] || undefined,
    dataDir: flags['data-dir'] || undefined,
  };

  if (flags['verify-only']) {
    const verification = verifyInstalledHost(host, opts);
    if (flags.json) {
      printJson(verification);
    } else {
      process.stdout.write(`Verify ${host} (${verification.targetDir}): ${verification.ok ? 'PASS' : 'FAIL'}\n`);
      for (const e of verification.errors) {
        process.stderr.write(`  - ${e}\n`);
      }
    }
    return verification.ok ? 0 : 1;
  }

  const installed = installForHost(host, opts);
  const verification = verifyInstalledHost(host, { targetDir: installed.targetDir });
  const payload = {
    ...installed,
    verification,
  };

  if (flags.json) {
    printJson(payload);
  } else {
    process.stdout.write(`Installed AreaChair for ${installed.host} (${installed.mode})\n`);
    process.stdout.write(`  Target: ${installed.targetDir}\n`);
    process.stdout.write(`  Copied: ${installed.copiedFileCount} files (pure atomic copy, 0 symlinks, 0 global host configs touched)\n`);
    process.stdout.write(`  Verify: ${verification.ok ? 'PASS' : 'FAIL'}\n`);
  }

  return verification.ok ? 0 : 1;
}

// ---------- Main Dispatch ----------

async function main() {
  const { positional, flags } = parseArgv(process.argv.slice(2));

  if (flags.version && positional.length === 0) {
    if (flags.json) {
      printJson({ name: 'areachair', version: VERSION });
    } else {
      process.stdout.write(`areachair ${VERSION}\n`);
    }
    return 0;
  }

  if (flags.help || positional.length === 0) {
    printHelp();
    return 0;
  }

  const [cmd, ...rest] = positional;

  switch (cmd) {
    case 'demo':
      return cmdDemo(flags);
    case 'studio':
      return cmdStudio(flags);
    case 'push-review':
      return cmdPushReview(flags);
    case 'agents':
      return cmdAgents(flags);
    case 'match':
      return cmdMatch(rest, flags);
    case 'check':
      return cmdCheck(rest, flags);
    case 'deai':
      return cmdDeAi(rest, flags);
    case 'review':
      return cmdReview(rest, flags);
    case 'roundtable':
      return cmdRoundtable(rest, flags);
    case 'rebuttal':
      return cmdRebuttal(rest, flags);
    case 'diff':
      return cmdDiff(rest, flags);
    case 'list':
      return cmdList(flags);
    case 'info':
      return cmdInfo(rest, flags);
    case 'mcp':
      return cmdMcp(flags);
    case 'bench':
      return cmdBench(rest, flags);
    case 'doctor':
      return cmdDoctor(flags);
    case 'install':
      return cmdInstall(rest, flags);
    default:
      throw makeCliError(`Unknown command "${cmd}". Run "areachair --help" for available commands.`, 2, 'UNKNOWN_COMMAND');
  }
}

main()
  .then((code) => {
    if (typeof code === 'number') {
      process.exitCode = code;
    }
  })
  .catch((err) => {
    const wantsJson = process.argv.includes('--json');
    let exitCode = 2;
    if (err && typeof err.exitCode === 'number') {
      exitCode = err.exitCode;
    } else if (err && err.code === 'PRIVACY_CONFIRM_REQUIRED') {
      exitCode = 3;
    } else if (err && (err.code === 'HALTED_BUDGET_CAP' || err.code === 'BLOCKED_NO_REVIEWER_SHOPPING')) {
      exitCode = 3;
    }

    const message = err instanceof Error ? err.message : String(err);
    const code = (err && err.code) || 'ERROR';

    if (wantsJson) {
      printJson({ ok: false, error: code, message, exitCode });
    } else {
      process.stderr.write(`areachair [${code}]: ${message}\n`);
    }
    process.exitCode = exitCode;
  });
