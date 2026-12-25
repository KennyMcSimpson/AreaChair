import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createStudioServer, STUDIO_CSP } from '../src/studio/server.mjs';
import { exportHtmlReport } from '../src/studio/html-export.mjs';
import { renderReadinessBadgeSvg, renderDeAiBadgeSvg } from '../src/studio/badge-svg.mjs';
import { runDemoCase } from '../src/studio/demo-fixtures.mjs';
import { renderTuiReport } from '../src/tui/renderer.mjs';
import { installForHost, verifyInstalledHost } from '../src/install/installer.mjs';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CLI_BIN = path.join(ROOT_DIR, 'bin', 'areachair.mjs');

function rawHttpRequest({ port, method = 'GET', reqPath = '/', headers = {}, body = null }) {
  return new Promise((resolve, reject) => {
    const finalHeaders = { Connection: 'close', ...headers };
    if (body !== null && finalHeaders['Content-Length'] === undefined && finalHeaders['content-length'] === undefined) {
      finalHeaders['Content-Length'] = String(Buffer.byteLength(body, 'utf8'));
    }
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port,
        method,
        path: reqPath,
        headers: finalHeaders,
        agent: false,
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          resolve({
            statusCode: res.statusCode,
            headers: res.headers,
            body: Buffer.concat(chunks).toString('utf8'),
          });
        });
      },
    );
    req.on('error', reject);
    if (body !== null) {
      req.write(body);
    }
    req.end();
  });
}

function runCli(args, opts = {}) {
  try {
    const stdout = execFileSync(process.execPath, [CLI_BIN, ...args], {
      cwd: ROOT_DIR,
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'pipe'],
      shell: false,
      windowsHide: true,
      timeout: 30_000,
      ...opts,
    });
    return { status: 0, stdout, stderr: '' };
  } catch (err) {
    return {
      status: typeof err.status === 'number' ? err.status : 1,
      stdout: err.stdout ? String(err.stdout) : '',
      stderr: err.stderr ? String(err.stderr) : err.message,
    };
  }
}

describe('Hardened 127.0.0.1 Editorial Review Studio HTTP server & security controls', () => {
  let studio = null;

  after(async () => {
    if (studio) {
      await studio.close();
      studio = null;
    }
  });

  it('refuses non-loopback binding (0.0.0.0) and enforces zero unsafe-inline CSP', async () => {
    assert.ok(!STUDIO_CSP.includes("'unsafe-inline'"), 'CSP must contain zero unsafe-inline');
    assert.ok(STUDIO_CSP.includes("script-src 'self'"));
    assert.ok(STUDIO_CSP.includes("style-src 'self'"));

    await assert.rejects(
      () => createStudioServer({ port: 0, host: '0.0.0.0', rootDir: ROOT_DIR }),
      (err) => err.code === 'NON_LOOPBACK_HOST_FORBIDDEN',
    );
  });

  it('serves /api/health, /api/venues, /api/demo/ml-iclr, and static UI shell with hardened headers', async () => {
    studio = await createStudioServer({ port: 0, host: '127.0.0.1', rootDir: ROOT_DIR });
    const { port } = studio;
    const validHost = `127.0.0.1:${port}`;

    const health = await rawHttpRequest({ port, reqPath: '/api/health', headers: { Host: validHost } });
    assert.equal(health.statusCode, 200);
    assert.ok(!String(health.headers['content-security-policy'] || '').includes("'unsafe-inline'"));
    assert.equal(health.headers['x-frame-options'], 'DENY');
    assert.equal(health.headers['x-content-type-options'], 'nosniff');
    const healthJson = JSON.parse(health.body);
    const pkgJson = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'package.json'), 'utf8'));
    assert.equal(healthJson.ok, true);
    assert.equal(healthJson.version, pkgJson.version);
    assert.equal(healthJson.venueCount, 52);
    assert.equal(healthJson.subfieldCount, 9);

    const venues = await rawHttpRequest({ port, reqPath: '/api/venues', headers: { Host: validHost } });
    assert.equal(venues.statusCode, 200);
    const venuesJson = JSON.parse(venues.body);
    assert.equal(venuesJson.venueCount, 52);
    assert.equal(venuesJson.venues.length, 52);

    const demo = await rawHttpRequest({ port, reqPath: '/api/demo/ml-iclr', headers: { Host: validHost } });
    assert.equal(demo.statusCode, 200);
    const demoJson = JSON.parse(demo.body);
    assert.equal(demoJson.venue.id, 'iclr');
    assert.ok(demoJson.mathGate && demoJson.roundtableTrace && demoJson.deai);

    const indexRes = await rawHttpRequest({ port, reqPath: '/', headers: { Host: validHost } });
    assert.equal(indexRes.statusCode, 200);
    assert.ok(indexRes.body.includes('<html') || indexRes.body.includes('<!doctype html'));
  });

  it('blocks DNS-rebinding Host: evil.com (403), cross-origin Origin (403), and unauthenticated POST (401)', async () => {
    const { port } = studio;
    const validHost = `127.0.0.1:${port}`;

    const evilHost = await rawHttpRequest({ port, reqPath: '/api/health', headers: { Host: 'evil.com' } });
    assert.equal(evilHost.statusCode, 403);
    assert.equal(JSON.parse(evilHost.body).code, 'HOST_VALIDATION_FAILED');

    const evilOrigin = await rawHttpRequest({
      port,
      reqPath: '/api/health',
      headers: { Host: validHost, Origin: 'https://evil.com' },
    });
    assert.equal(evilOrigin.statusCode, 403);
    assert.equal(JSON.parse(evilOrigin.body).code, 'ORIGIN_VALIDATION_FAILED');

    const noAuth = await rawHttpRequest({
      port,
      method: 'POST',
      reqPath: '/api/ingest',
      headers: { Host: validHost, 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: '\\section{Intro} Test' }),
    });
    assert.equal(noAuth.statusCode, 401);
  });

  it('rejects oversized >10 MiB payload with 413 and accepts authorized POST /api/ingest (200)', async () => {
    const { port, token, baseUrl } = studio;
    const validHost = `127.0.0.1:${port}`;

    const bigBody = JSON.stringify({ text: 'A'.repeat(10 * 1024 * 1024 + 256) });
    const oversizedRes = await fetch(`${baseUrl}/api/ingest`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-AreaChair-Token': token,
      },
      body: bigBody,
    });
    assert.equal(oversizedRes.status, 413);
    const oversizedJson = await oversizedRes.json();
    assert.equal(oversizedJson.code, 'PAYLOAD_TOO_LARGE');

    const okIngest = await rawHttpRequest({
      port,
      method: 'POST',
      reqPath: '/api/ingest',
      headers: {
        Host: validHost,
        'Content-Type': 'application/json',
        'X-AreaChair-Token': token,
      },
      body: JSON.stringify({
        filename: 'main.tex',
        text: '\\documentclass{article}\\title{Fast KV Cache}\\begin{document}\\begin{abstract}Cuts p99 tail latency on NVMe clusters.\\end{abstract}\\section{Introduction}Systems paper.\\end{document}',
      }),
    });
    assert.equal(okIngest.statusCode, 200);
    const ingestJson = JSON.parse(okIngest.body);
    assert.ok(ingestJson.manuscript && ingestJson.venueMatches);
    assert.ok(ingestJson.venueMatches.matches.length > 0);
  });

  it('serves /api/deai/methods, authorized POST /api/check, and rejects wrong Content-Type with 415', async () => {
    const { port, token } = studio;
    const validHost = `127.0.0.1:${port}`;

    const methods = await rawHttpRequest({ port, reqPath: '/api/deai/methods?tier=TIER_D', headers: { Host: validHost } });
    assert.equal(methods.statusCode, 200);
    assert.equal(JSON.parse(methods.body).matchedCount, 6);

    const badMime = await rawHttpRequest({
      port,
      method: 'POST',
      reqPath: '/api/check',
      headers: { Host: validHost, 'Content-Type': 'text/plain', 'X-AreaChair-Token': token },
      body: 'raw text',
    });
    assert.equal(badMime.statusCode, 415);

    const prefixMime = await rawHttpRequest({
      port,
      method: 'POST',
      reqPath: '/api/check',
      headers: { Host: validHost, 'Content-Type': 'application/json-evil', 'X-AreaChair-Token': token },
      body: '{}',
    });
    assert.equal(prefixMime.statusCode, 415);

    const badUri = await rawHttpRequest({
      port,
      method: 'GET',
      reqPath: '/api/demo/%E0%A4%A',
      headers: { Host: validHost },
    });
    assert.equal(badUri.statusCode, 400);
    assert.equal(JSON.parse(badUri.body).code, 'INVALID_URI_ENCODING');

    const okCheck = await rawHttpRequest({
      port,
      method: 'POST',
      reqPath: '/api/check',
      headers: { Host: validHost, 'Content-Type': 'application/json', 'X-AreaChair-Token': token },
      body: JSON.stringify({
        venueId: 'osdi',
        filename: 'main.tex',
        text: '\\documentclass{article}\\title{QuotaKV}\\begin{document}\\begin{abstract}Cuts p99 latency on 64-node NVMe traces.\\end{abstract}\\section{Introduction}Systems paper.\\section{Evaluation}Real workloads.\\section{Limitations}Overhead 1.8\\%.\\end{document}',
      }),
    });
    assert.equal(okCheck.statusCode, 200);
    const checkJson = JSON.parse(okCheck.body);
    assert.equal(checkJson.venueId, 'osdi');
    assert.ok(checkJson.tier0 && checkJson.deai && checkJson.storyAudit);
    assert.ok(checkJson.readinessSignals && checkJson.tier0.readinessSignals, 'POST /api/check must expose readinessSignals');
    assert.ok(Array.isArray(checkJson.readinessSignals.signals) && checkJson.readinessSignals.signals.length >= 6);
  });

  it('closes P1-UI-1 (valid JSON braces), P1-UI-2 (resolved P0/P1), and runs real Kill Cam & quality gate on /api/host-import', async () => {
    const { port, token } = studio;
    const validHost = `127.0.0.1:${port}`;

    const importPayload = {
      venueId: 'iclr',
      text: '\\documentclass{article}\\title{SetOps}\\begin{document}\\begin{abstract}We evaluate set operations on 5 seeds.\\end{abstract}\\section{Introduction}Handles sets cleanly.\\section{Evaluation}Results in Table 1.\\end{document}',
      rawText: JSON.stringify({
        agentModel: 'host-test-agent',
        ballots: [
          {
            seatId: 'empirical-skeptic',
            overallScore: 2,
            confidence: 4,
            subscores: { soundness: 3, presentation: 3, contribution: 3 },
            summary: 'Handles sets like {a, } and arrays like [x, ] cleanly across 5 random seeds in [SEC:2].',
            strengths: ['Preserves syntax {a, } and [x, ] verbatim.'],
            findings: [
              {
                id: 'F1',
                severity: 'P0',
                evidenceAnchor: '[SEC:2]',
                summary: 'Initial missing ablation already resolved in revision',
                resolved: true,
              },
            ],
            flipIf: 'Already resolved.',
          },
          {
            seatId: 'methods-rigor',
            overallScore: 2,
            confidence: 4,
            subscores: { soundness: 4, presentation: 3, contribution: 3 },
            summary: 'Solid derivations in [SEC:1] and [SEC:2] with verified variance.',
            strengths: ['Clear evaluation protocol.'],
            findings: [],
            flipIf: 'No blocking issues.',
          },
        ],
        roundtable: [
          {
            seatId: 'empirical-skeptic',
            phase: 'r2_cross_exam',
            body: 'Great point! I completely agree with Reviewer 1.',
          },
        ],
      }),
    };

    const res = await rawHttpRequest({
      port,
      method: 'POST',
      reqPath: '/api/host-import',
      headers: {
        Host: validHost,
        'Content-Type': 'application/json',
        'X-AreaChair-Token': token,
      },
      body: JSON.stringify(importPayload),
    });
    assert.equal(res.statusCode, 200, res.body);
    const data = JSON.parse(res.body);

    // P1-UI-1: valid JSON string literals with ", }" and ", ]" must NOT be corrupted
    assert.ok(
      data.r3FinalBallots[0].venueNative.sections.Summary.includes('{a, }')
        && data.r3FinalBallots[0].venueNative.sections.Summary.includes('[x, ]'),
      `P1-UI-1 regression: string was mutated to: ${data.r3FinalBallots[0].venueNative.sections.Summary}`,
    );

    // P1-UI-2: resolved P0 finding must NOT auto-emit [P0] into Weaknesses or trigger REJECT
    assert.equal(data.r3FinalBallots[0].venueNative.sections.Weaknesses.length, 0);
    assert.equal(data.mathGate.verdict, 'ACCEPT', `P1-UI-2 regression: expected ACCEPT, got ${data.mathGate.verdict}`);

    // Host-Agent Kill Cam + Quality Audit parity
    assert.ok(data.roundtableTrace.killCamStrikes >= 1, 'Imported fluff turn must trigger Kill Cam strike');
    assert.ok(data.roundtableTrace.events.some((ev) => ev.type === 'gate_blocked'), 'Expected gate_blocked event in imported roundtable');
    assert.ok(data.mathGate.qualityAudit && typeof data.mathGate.acceptProbability === 'number');
    assert.ok(data.mathGate.ruleTrace.length >= 9);
  });

  it('rejects cross-site Sec-Fetch-Site header on mutating requests with 403', async () => {
    const { port, token } = studio;
    const validHost = `127.0.0.1:${port}`;
    const csrf = await rawHttpRequest({
      port,
      method: 'POST',
      reqPath: '/api/ingest',
      headers: {
        Host: validHost,
        'Content-Type': 'application/json',
        'X-AreaChair-Token': token,
        'Sec-Fetch-Site': 'cross-site',
      },
      body: JSON.stringify({ text: 'test' }),
    });
    assert.equal(csrf.statusCode, 403);
    assert.equal(JSON.parse(csrf.body).code, 'SEC_FETCH_SITE_REJECTED');
  });
});

describe('HTML export, SVG readiness/De-AI badges & ANSI TUI renderer', () => {
  it('renders standalone HTML report, SVG badges, and ANSI TUI cleanly from offline demo case', async () => {
    const report = await runDemoCase('ml-iclr', { rootDir: ROOT_DIR });
    const html = exportHtmlReport(report);
    assert.ok(html.toLowerCase().includes('<!doctype html>'));
    assert.ok(html.includes('AreaChair'));
    assert.ok(html.includes('ICLR'));
    assert.ok(!html.includes('https://cdn.'), 'Exported HTML must be self-contained with zero CDN scripts');
    assert.ok(html.includes('Manuscript Readiness Signals'), 'Exported HTML must include Manuscript Readiness Signals');
    assert.ok(html.includes('Raw vs Denoised Mean'), 'Exported HTML must include Raw vs Denoised comparison');
    assert.ok(html.includes('Calibrated P(Accept)'), 'Exported HTML must include Calibrated P(Accept)');
    assert.ok(html.includes('Expected Score Delta'), 'Exported HTML must include Rebuttal Expected Score Delta');

    // Negative XSS check on standalone HTML export
    const xssReport = structuredClone(report);
    xssReport.acMetaReview.qualityDenoisingNote = '<script>alert("xss")</script>" onclick="bad()';
    const xssHtml = exportHtmlReport(xssReport);
    assert.ok(!xssHtml.includes('<script>alert('), 'Standalone HTML export must entity-escape qualityDenoisingNote');

    // Verify v0.3.0 demo outputs surface quality, calibration, readiness, and rebuttal delta cleanly
    assert.ok(report.tier0?.readinessSignals?.signals?.length >= 6);
    assert.ok(report.mathGate?.qualityAudit && typeof report.mathGate?.acceptProbability === 'number');
    assert.ok(report.mathGate?.ruleTrace?.length >= 9);
    assert.ok(typeof report.rebuttalSimulation?.expectedScoreDelta10pt === 'number');
    assert.ok(Array.isArray(report.rebuttalSimulation?.tacticBreakdown) && report.rebuttalSimulation.tacticBreakdown.length > 0);

    // Static UI preservation & EN/ZH i18n parity check
    const indexHtml = fs.readFileSync(path.join(ROOT_DIR, 'src/ui/index.html'), 'utf8');
    const navTabs = [...indexHtml.matchAll(/class="nav-btn[^"]*"[^>]*data-tab="([^"]+)"/g)].map((m) => m[1]);
    assert.deepEqual(navTabs, ['start', 'story', 'retarget'], 'Must preserve approved 3-tab minimalist topbar');
    assert.ok(indexHtml.includes('id="settings-modal"') && indexHtml.includes('id="export-popover"'));
    assert.ok(indexHtml.includes('id="readiness-card"') && indexHtml.includes('id="mathgate-compare-slot"'));
    assert.ok(!/\sstyle\s*=/i.test(indexHtml), 'index.html must contain zero inline style attributes');

    const { DICTIONARIES } = await import('../src/ui/i18n.js');
    const flattenKeys = (obj, prefix = '') => {
      const out = [];
      for (const [k, v] of Object.entries(obj)) {
        const key = prefix ? `${prefix}.${k}` : k;
        if (v && typeof v === 'object' && !Array.isArray(v)) out.push(...flattenKeys(v, key));
        else out.push(key);
      }
      return out.sort();
    };
    assert.deepEqual(
      flattenKeys(DICTIONARIES.en),
      flattenKeys(DICTIONARIES['zh-CN']),
      'EN and zh-CN i18n dictionaries must maintain exact 1:1 key parity',
    );

    const readySvg = renderReadinessBadgeSvg(report);
    assert.ok(readySvg.startsWith('<svg '));
    assert.ok(readySvg.includes('AreaChair | ICLR'));

    const deaiSvg = renderDeAiBadgeSvg(report);
    assert.ok(deaiSvg.startsWith('<svg '));
    assert.ok(deaiSvg.includes('Pre-2023 De-AI'));

    const plainTui = renderTuiReport(report, { color: false });
    assert.ok(plainTui.includes('AREACHAIR'));
    assert.ok(plainTui.includes('AC MATHEMATICAL GATE'));
    assert.ok(plainTui.includes('MINI-ROUNDTABLE'));
    assert.ok(!plainTui.includes('\x1b['), 'No-color TUI must omit ANSI escape codes');

    const colorTui = renderTuiReport(report, { color: true });
    assert.ok(colorTui.includes('\x1b['), 'Color TUI should emit ANSI escape codes');

    // Regression checks for UI/copy polish across ml-iclr demo output
    const mathvarLeaks = (report.deai?.findings || []).filter((f) => /\bmathvar\b/i.test(f.excerpt || ''));
    assert.equal(mathvarLeaks.length, 0, 'De-AI finding excerpts must never expose raw internal mathvar token');

    const doublePeriods = (report.revisionPlan?.items || []).filter((it) => /(?<!\.)\.\.(?!\.)/.test(it.howToFix || ''));
    assert.equal(doublePeriods.length, 0, 'Revision plan howToFix must never end with double period');

    const beatMap = Object.fromEntries((report.storyAudit?.narrativeBeatAudits || []).map((b) => [b.beat, b.anchor]));
    assert.equal(beatMap['Representation/Learning Phenomenon'], '[SEC:1]');
    assert.equal(beatMap['Diagnostic Analysis'], '[SEC:4]');
    assert.equal(beatMap['Simple, Scalable Mechanism'], '[SEC:3]');
    assert.equal(beatMap['Cross-Scale Benchmarks'], '[SEC:4]');
    assert.equal(beatMap['Transparent Limitations.'], '[SEC:5]');

    const r2Quotes = (report.roundtableTrace?.events || [])
      .filter((ev) => ev.type === 'submission' && ev.phase === 'r2_cross_exam')
      .flatMap((ev) => ev.verifiedQuotes || []);
    assert.ok(r2Quotes.length >= 2, 'Expected verified R2 cross-exam quotes');
    for (const q of r2Quotes) {
      assert.equal(q.verified, true);
      assert.ok(!String(q.excerpt || '').includes('<<ROOM:'), `R2 QUOTE excerpt must quote human prose, not raw directive: ${q.excerpt}`);
    }
  });
});

function makeNonMsixTestDir(prefix) {
  const localAppData = process.env.LOCALAPPDATA ? path.resolve(process.env.LOCALAPPDATA).toLowerCase() : '';
  const candidates = [
    os.tmpdir(),
    process.env.RUNNER_TEMP,
    path.join(process.cwd(), '.local-data', 'test-tmp'),
  ].filter(Boolean);
  for (const base of candidates) {
    const resolved = path.resolve(base);
    const lower = resolved.toLowerCase();
    const isMsix =
      /[\\/]appdata[\\/]local(?:[\\/]|$)/i.test(resolved) ||
      (localAppData && (lower === localAppData || lower.startsWith(`${localAppData}${path.sep}`)));
    if (!isMsix) {
      fs.mkdirSync(resolved, { recursive: true });
      return fs.mkdtempSync(path.join(resolved, prefix));
    }
  }
  const fallback = path.join(process.cwd(), '.local-data', 'test-tmp');
  fs.mkdirSync(fallback, { recursive: true });
  return fs.mkdtempSync(path.join(fallback, prefix));
}

describe('Unified CLI subcommands & standardized exit codes (0 / 1 / 2 / 3)', () => {
  const tmpDir = makeNonMsixTestDir('areachair-test-cli-');
  const cleanPaper = path.join(tmpDir, 'clean.tex');
  const dirtyPaper = path.join(tmpDir, 'dirty.tex');

  fs.writeFileSync(
    cleanPaper,
    [
      '\\documentclass{article}',
      '\\title{QuotaKV: Isolated GPU Cache Partitioning}',
      '\\begin{document}',
      '\\begin{abstract}',
      'Multi-tenant GPU clusters experience 3.4x tail-latency spikes under mixed workloads. We design QuotaKV, a page-level cache partitioner evaluated on 64 GPUs with production traces, cutting p99 latency by 41.2\\%.',
      '\\end{abstract}',
      '\\section{Introduction}',
      'Production traces show severe KV-cache contention on shared clusters.',
      '\\section{Evaluation}',
      'Across 5 seeds, latency drops cleanly (t(28) = 3.42, p = 0.0019).',
      '\\section{Limitations}',
      'Metadata overhead is 1.8\\% for sequences under 64 tokens.',
      '\\section{Ethics}',
      'All traces are public and anonymized.',
      '\\end{document}',
    ].join('\n'),
    'utf8',
  );

  fs.writeFileSync(
    dirtyPaper,
    [
      '\\documentclass{article}',
      '\\usepackage{hyperref}',
      '\\title{Leaked Face Study}',
      '\\author{Alice Example, Example University}',
      '\\begin{document}',
      '\\begin{abstract}',
      'We evaluate on DukeMTMC-reID. Code at https://github.com/alice/secret-repo.',
      '\\end{abstract}',
      '\\section{Results}',
      'Significant gain (t(20) = 0.70, p = 0.002). TODO insert table.',
      '\\end{document}',
    ].join('\n'),
    'utf8',
  );

  it('returns exit 0 for demo, list, info, diff, deai, match, and read-only doctor', () => {
    const demoRes = runCli(['demo', '--case', 'ml-iclr', '--json']);
    assert.equal(demoRes.status, 0, demoRes.stderr);
    assert.equal(JSON.parse(demoRes.stdout).venue.id, 'iclr');

    const listRes = runCli(['list', '--core', 'A*', '--json']);
    assert.equal(listRes.status, 0, listRes.stderr);
    assert.ok(JSON.parse(listRes.stdout).count >= 40);

    const infoRes = runCli(['info', 'osdi', '--json']);
    assert.equal(infoRes.status, 0, infoRes.stderr);
    assert.equal(JSON.parse(infoRes.stdout).id, 'osdi');

    const diffRes = runCli(['diff', 'neurips', 'tpami', '--json']);
    assert.equal(diffRes.status, 0, diffRes.stderr);
    assert.equal(JSON.parse(diffRes.stdout).kindTransition.extensionRequirement.required, true);

    const deaiRes = runCli(['deai', '--mode', 'audit-methods', '--json']);
    assert.equal(deaiRes.status, 0, deaiRes.stderr);
    assert.equal(JSON.parse(deaiRes.stdout).totalAvailable, 28);

    const matchRes = runCli(['match', cleanPaper, '--json']);
    assert.equal(matchRes.status, 0, matchRes.stderr);
    assert.ok(JSON.parse(matchRes.stdout).matches.length >= 1);

    const docRes = runCli(['doctor', '--json']);
    assert.equal(docRes.status, 0, docRes.stderr);
    const docJson = JSON.parse(docRes.stdout);
    assert.equal(docJson.ok, true);
    assert.equal(docJson.readOnly, true);
  });

  it('returns exit 1 on Tier-0 blockers, exit 2 on invalid CLI/venue, and exit 3 on privacy/budget breakers', () => {
    const badCheck = runCli(['check', dirtyPaper, '--venue', 'aaai', '--json']);
    assert.equal(badCheck.status, 1);
    assert.equal(JSON.parse(badCheck.stdout).verdict, 'BLOCKER_HOLD');

    const badVenue = runCli(['info', 'not-a-real-venue-xyz']);
    assert.equal(badVenue.status, 2);

    const freePrivacy = runCli([
      'review', cleanPaper,
      '--venue', 'neurips',
      '--model', 'openrouter/meta-llama/llama-3.3-70b-instruct:free',
      '--force-past-tier0',
      '--json',
    ]);
    assert.equal(freePrivacy.status, 3);

    const budgetCap = runCli([
      'review', cleanPaper,
      '--venue', 'neurips',
      '--model', 'anthropic/claude-opus-4-6',
      '--max-budget-usd', '0.001',
      '--force-past-tier0',
      '--json',
    ]);
    assert.equal(budgetCap.status, 3);
  });

  it('runs end-to-end CLI review --dry-run and roundtable init/status/export-pages cleanly', () => {
    const dryReview = runCli([
      'review', cleanPaper,
      '--venue', 'neurips',
      '--tier', 'fast',
      '--roundtable', 'api',
      '--dry-run',
      '--json',
    ]);
    assert.equal(dryReview.status, 0, dryReview.stderr);
    assert.equal(JSON.parse(dryReview.stdout).status, 'DRY_RUN');

    const rtRoom = path.join(tmpDir, 'cli-rt-room');
    const initRt = runCli([
      'roundtable', 'init',
      '--paper', cleanPaper,
      '--venue', 'iclr',
      '--tier', 'fast',
      '--room', rtRoom,
      '--json',
    ]);
    assert.equal(initRt.status, 0, initRt.stderr);
    const initJson = JSON.parse(initRt.stdout);
    assert.ok(initJson.roomId && Array.isArray(initJson.seats) && initJson.seats.length >= 2);

    const statRt = runCli(['roundtable', 'status', '--room', rtRoom, '--json']);
    assert.equal(statRt.status, 0, statRt.stderr);
    assert.equal(JSON.parse(statRt.stdout).phase, 'r1_blind');

    // Submitting without --token MUST be rejected by CLI with exit 1 (MISSING_SEAT_TOKEN)
    const noTokSub = runCli([
      'roundtable', 'submit',
      '--room', rtRoom,
      '--seat', initJson.seats[0],
      '--body', '<<ROOM:VOTE score=-1 confidence=4 flip_if="Provide 5-seed ablation">> [SEC:1] Check.',
      '--json',
    ]);
    assert.equal(noTokSub.status, 1);
    assert.equal(JSON.parse(noTokSub.stdout).error, 'MISSING_SEAT_TOKEN');

    const pagesDir = path.join(tmpDir, 'pages-out');
    const expRt = runCli(['roundtable', 'export-pages', '--room', rtRoom, '--out', pagesDir, '--json']);
    assert.equal(expRt.status, 0, expRt.stderr);
    assert.ok(fs.existsSync(path.join(pagesDir, 'index.html')));
  });
});

describe('Pure-copy cross-host installer (zero symlinks, zero host config tampering)', () => {
  it('installs and verifies full-plugin (antigravity) and skills-only (codex) cleanly with zero symlinks', () => {
    const tmpBase = fs.mkdtempSync(path.join(os.tmpdir(), 'areachair-test-install-'));
    const agTarget = path.join(tmpBase, 'ag-plugin');
    const codexTarget = path.join(tmpBase, 'codex-skills');
    const dataDir = path.join(tmpBase, 'local-data');

    const agRes = installForHost('antigravity', {
      sourceRoot: ROOT_DIR,
      targetDir: agTarget,
      dataDir,
    });
    assert.equal(agRes.hostGlobalConfigTouched, false);
    assert.equal(agRes.skippedSymlinks.length, 0);

    const agVerify = verifyInstalledHost('antigravity', { targetDir: agTarget });
    assert.equal(agVerify.ok, true, `AG verify errors: ${agVerify.errors.join('; ')}`);
    assert.equal(agVerify.manifestValid, true);
    assert.equal(agVerify.symlinkViolations.length, 0);
    assert.equal(agVerify.cliExists, true);

    const codexRes = installForHost('codex', {
      sourceRoot: ROOT_DIR,
      targetDir: codexTarget,
      dataDir,
    });
    assert.equal(codexRes.hostGlobalConfigTouched, false);
    const codexVerify = verifyInstalledHost('codex', { targetDir: codexTarget });
    assert.equal(codexVerify.ok, true, `Codex verify errors: ${codexVerify.errors.join('; ')}`);
    assert.equal(codexVerify.symlinkViolations.length, 0);
  });

  it('refuses unsupported hosts, source-repo targets, and host global config files', () => {
    assert.throws(
      () => installForHost('unknown-host'),
      (err) => err.code === 'UNSUPPORTED_HOST',
    );
    assert.throws(
      () => installForHost('antigravity', { sourceRoot: ROOT_DIR, targetDir: path.join(ROOT_DIR, 'nested-bad') }),
      (err) => err.code === 'FORBIDDEN_TARGET_INSIDE_SOURCE',
    );
    const tmpBase = fs.mkdtempSync(path.join(os.tmpdir(), 'areachair-test-badcfg-'));
    assert.throws(
      () => installForHost('antigravity', { sourceRoot: ROOT_DIR, targetDir: path.join(tmpBase, 'config.json') }),
      (err) => err.code === 'FORBIDDEN_GLOBAL_CONFIG_TARGET',
    );
  });
});
