import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  LOCAL_CLI_SPECS,
  parseNpmCmdShim,
  detectLocalAgents,
  API_PRESETS,
  listApiPresets,
  scanDeAi,
  createStudioServer,
  STUDIO_CSP,
  installForHost,
} from '../src/index.mjs';
import {
  SUPPORTED_LANGS,
  DICTIONARIES,
  normalizeLang,
  translate,
} from '../src/ui/i18n.js';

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

function runCliAsync(args, opts = {}) {
  return new Promise((resolve) => {
    execFile(process.execPath, [CLI_BIN, ...args], {
      cwd: ROOT_DIR,
      encoding: 'utf8',
      windowsHide: true,
      timeout: 15_000,
      ...opts,
    }, (err, stdout, stderr) => {
      resolve({
        status: err ? (typeof err.code === 'number' ? err.code : 1) : 0,
        stdout: String(stdout || ''),
        stderr: String(stderr || (err ? err.message : '')),
      });
    });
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

describe('Local CLI runners: parseNpmCmdShim & detectLocalAgents', () => {
  const tmpBase = fs.mkdtempSync(path.join(os.tmpdir(), 'areachair-cli-runners-'));

  it('resolves valid synthetic npm .cmd shim to node + scriptPath and blocks traversal shims', () => {
    const binDir = path.join(tmpBase, 'npm-bin');
    const pkgDir = path.join(binDir, 'node_modules', 'pkg');
    fs.mkdirSync(pkgDir, { recursive: true });

    const validEntry = path.join(pkgDir, 'cli.js');
    fs.writeFileSync(validEntry, '#!/usr/bin/env node\nconsole.log("ok");\n', 'utf8');

    const validShim = path.join(binDir, 'claude.cmd');
    fs.writeFileSync(
      validShim,
      [
        '@ECHO off',
        'GOTO start',
        ':find_dp0',
        'SET dp0=%~dp0',
        'EXIT /b',
        ':start',
        'SETLOCAL',
        'CALL :find_dp0',
        'IF EXIST "%dp0%\\node.exe" (',
        '  SET "_prog=%dp0%\\node.exe"',
        ') ELSE (',
        '  SET "_prog=node"',
        ')',
        'endLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & "%_prog%"  "%dp0%\\node_modules\\pkg\\cli.js" %*',
      ].join('\r\n'),
      'utf8',
    );

    const parsed = parseNpmCmdShim(validShim);
    assert.ok(parsed, 'Valid npm .cmd shim should resolve');
    assert.equal(parsed.executable, process.execPath);
    assert.equal(fs.realpathSync.native(parsed.scriptPath), fs.realpathSync.native(validEntry));

    // Traversal attack shim: ..\..\evil.js MUST return null
    const evilFile = path.join(tmpBase, 'evil.js');
    fs.writeFileSync(evilFile, 'console.log("pwned");\n', 'utf8');
    const nestedBin = path.join(tmpBase, 'deep', 'bin');
    fs.mkdirSync(nestedBin, { recursive: true });
    const traversalShim = path.join(nestedBin, 'evil.cmd');
    fs.writeFileSync(
      traversalShim,
      '@ECHO off\r\nnode "%dp0%\\..\\..\\evil.js" %*\r\n',
      'utf8',
    );
    assert.equal(parseNpmCmdShim(traversalShim), null, 'Traversal shim must be blocked and return null');

    // Shell metacharacter inside shim path MUST return null
    const injectShim = path.join(binDir, 'inject.cmd');
    fs.writeFileSync(
      injectShim,
      '@ECHO off\r\nnode "%dp0%\\node_modules\\pkg\\evil&calc\\cli.js" %*\r\n',
      'utf8',
    );
    assert.equal(parseNpmCmdShim(injectShim), null, 'Metacharacter shim path must return null');

    // Non-Node batch script MUST return null
    const nonNodeShim = path.join(binDir, 'plain.cmd');
    fs.writeFileSync(nonNodeShim, '@ECHO off\r\necho hello\r\n', 'utf8');
    assert.equal(parseNpmCmdShim(nonNodeShim), null, 'Non-Node batch file must return null');
  });

  it('detects synthetic mock CLI binary in a temporary PATH directory cleanly with zero errors', async () => {
    assert.ok(LOCAL_CLI_SPECS && typeof LOCAL_CLI_SPECS === 'object');
    assert.ok(LOCAL_CLI_SPECS['claude-code'] && LOCAL_CLI_SPECS.codex && LOCAL_CLI_SPECS.kimi);

    const mockBinDir = path.join(tmpBase, 'mock-path-bin');
    fs.mkdirSync(mockBinDir, { recursive: true });

    let expectedTargetPath;
    if (process.platform === 'win32') {
      const targetDir = path.join(mockBinDir, 'node_modules', 'mock-kimi');
      fs.mkdirSync(targetDir, { recursive: true });
      expectedTargetPath = path.join(targetDir, 'index.js');
      fs.writeFileSync(expectedTargetPath, 'process.stdout.write("mock-ok");\n', 'utf8');
      const shimPath = path.join(mockBinDir, 'kimi.cmd');
      fs.writeFileSync(
        shimPath,
        '@ECHO off\r\n"%_prog%" "%dp0%\\node_modules\\mock-kimi\\index.js" %*\r\n',
        'utf8',
      );
    } else {
      expectedTargetPath = path.join(mockBinDir, 'kimi');
      fs.writeFileSync(expectedTargetPath, '#!/bin/sh\necho mock-ok\n', 'utf8');
      fs.chmodSync(expectedTargetPath, 0o755);
    }

    const prevPath = process.env.PATH;
    process.env.PATH = `${mockBinDir}${path.delimiter}${prevPath || ''}`;
    try {
      const detected = await detectLocalAgents({ probeOllama: false });
      assert.ok(detected && Array.isArray(detected.agents));
      const kimi = detected.agents.find((a) => a.id === 'kimi');
      assert.ok(kimi, 'kimi entry must exist in detectLocalAgents() result');
      assert.equal(kimi.available, true, 'Synthetic mock kimi CLI in temp PATH must be detected');
      if (process.platform === 'win32') {
        assert.equal(kimi.executable, process.execPath);
        assert.equal(fs.realpathSync.native(kimi.scriptPath), fs.realpathSync.native(expectedTargetPath));
      } else {
        assert.equal(fs.realpathSync.native(kimi.executable), fs.realpathSync.native(expectedTargetPath));
      }
    } finally {
      process.env.PATH = prevPath;
    }
  });
});

describe('API presets (Chinese LLM providers + custom) & secret safety', () => {
  it('lists all required Chinese LLM presets plus custom and never leaks raw env secret values', () => {
    assert.ok(API_PRESETS && typeof API_PRESETS === 'object');
    const dummySecret = 'ac-unit-test-dummy-token-never-expose-9876543210';
    const prevKey = process.env.DEEPSEEK_API_KEY;
    process.env.DEEPSEEK_API_KEY = dummySecret;

    try {
      const presets = listApiPresets();
      assert.ok(Array.isArray(presets) && presets.length >= 8);
      const ids = new Set(presets.map((p) => p.id));
      for (const requiredId of [
        'deepseek',
        'qwen',
        'kimi',
        'zhipu',
        'minimax',
        'doubao',
        'siliconflow',
        'custom',
      ]) {
        assert.ok(ids.has(requiredId), `Missing expected API preset "${requiredId}"`);
      }

      const deepseek = presets.find((p) => p.id === 'deepseek');
      assert.equal(deepseek.configured, true, 'deepseek preset must report configured=true when env var is set');

      const serialized = JSON.stringify(presets);
      assert.ok(!serialized.includes(dummySecret), 'listApiPresets() must NEVER expose raw API key values');
    } finally {
      if (prevKey === undefined) {
        delete process.env.DEEPSEEK_API_KEY;
      } else {
        process.env.DEEPSEEK_API_KEY = prevKey;
      }
    }
  });
});

describe('De-AI scanner regression: parenthetical multi-citation semicolons vs stacked prose semicolons', () => {
  it('exempts multi-citation parentheticals from L2_STACKED_SEMICOLONS while flagging real prose semicolon stacking', () => {
    const multiCiteDoc = [
      '\\documentclass{article}',
      '\\title{Watermarking Audit}',
      '\\begin{document}',
      '\\section{Related Work}',
      'Prior detection studies examine perplexity statistics, token entropy, and watermark robustness across model families (Carlini et al., 2021; Shi et al., 2024; Hans et al., 2024; Pan et al., 2026). We compare our protocol directly against these baselines on identical test splits.',
      '\\end{document}',
    ].join('\n');

    const cleanScan = scanDeAi(multiCiteDoc, { subfield: 'ai-ml' });
    const citeSemiFindings = (cleanScan.findings || []).filter((f) => f.signalId === 'L2_STACKED_SEMICOLONS');
    assert.equal(
      citeSemiFindings.length,
      0,
      `Multi-citation parenthetical must trigger ZERO L2_STACKED_SEMICOLONS, got: ${JSON.stringify(citeSemiFindings)}`,
    );

    const stackedProseDoc = [
      '\\documentclass{article}',
      '\\title{Semicolon Heavy Prose}',
      '\\begin{document}',
      '\\section{Method}',
      'The scheduler first partitions incoming batches by sequence length; next it pins hot blocks in HBM; then it migrates idle KV pages to host RAM; after that it compacts fragmented slots; finally it flushes completed requests back to the client.',
      '\\end{document}',
    ].join('\n');

    const noisyScan = scanDeAi(stackedProseDoc, { subfield: 'systems' });
    const proseSemiFindings = (noisyScan.findings || []).filter((f) => f.signalId === 'L2_STACKED_SEMICOLONS');
    assert.ok(
      proseSemiFindings.length >= 1,
      'Paragraph with 4 real prose semicolons must STILL trigger L2_STACKED_SEMICOLONS',
    );
  });
});

describe('Studio /api/agents, /api/host-packet, /i18n.js & zero unsafe DOM sinks', () => {
  let studio = null;

  after(async () => {
    if (studio) {
      await studio.close();
      studio = null;
    }
  });

  it('serves /api/agents, /api/host-packet, and /i18n.js with HTTP 200, strict CSP, valid zh-CN/en dictionaries, and 0 innerHTML in src/ui/*', async () => {
    studio = await createStudioServer({ port: 0, host: '127.0.0.1', rootDir: ROOT_DIR });
    const { port, token } = studio;
    const validHost = `127.0.0.1:${port}`;

    // 1. GET /api/agents
    const agentsRes = await rawHttpRequest({
      port,
      reqPath: '/api/agents',
      headers: { Host: validHost },
    });
    assert.equal(agentsRes.statusCode, 200);
    const agentsCsp = String(agentsRes.headers['content-security-policy'] || '');
    assert.equal(agentsCsp, STUDIO_CSP);
    assert.ok(!agentsCsp.includes("'unsafe-inline'"), 'CSP must never allow unsafe-inline');
    const agentsJson = JSON.parse(agentsRes.body);
    assert.ok(Array.isArray(agentsJson.agents) && agentsJson.agents.length >= 8);
    assert.ok(Array.isArray(agentsJson.apiPresets) && agentsJson.apiPresets.some((p) => p.id === 'deepseek'));

    // 2. POST /api/host-packet (requires auth token; works for zh-CN & en)
    const unauthPacket = await rawHttpRequest({
      port,
      method: 'POST',
      reqPath: '/api/host-packet',
      headers: { Host: validHost, 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: '\\section{Intro} Hello', venueId: 'iclr' }),
    });
    assert.equal(unauthPacket.statusCode, 401);

    const samplePaper = '\\documentclass{article}\\title{Fast KV Routing}\\begin{document}\\begin{abstract}Cuts p99 tail latency by 38\\% on 64 GPUs.\\end{abstract}\\section{Introduction}We measure contention.\\section{Evaluation}Across 5 seeds, latency drops.\\section{Limitations}Overhead is 1.5\\%.\\end{document}';
    for (const lang of ['zh-CN', 'en']) {
      const pktRes = await rawHttpRequest({
        port,
        method: 'POST',
        reqPath: '/api/host-packet',
        headers: {
          Host: validHost,
          'Content-Type': 'application/json',
          'X-AreaChair-Token': token,
        },
        body: JSON.stringify({
          venueId: 'iclr',
          tier: 'fast',
          lang,
          filename: 'main.tex',
          text: samplePaper,
        }),
      });
      assert.equal(pktRes.statusCode, 200, pktRes.body);
      assert.ok(!String(pktRes.headers['content-security-policy'] || '').includes("'unsafe-inline'"));
      const pktJson = JSON.parse(pktRes.body);
      assert.equal(pktJson.lang, lang);
      assert.equal(pktJson.venueId, 'iclr');
      assert.ok(typeof pktJson.markdown === 'string' && pktJson.markdown.length > 400);
      assert.ok(Array.isArray(pktJson.seats) && pktJson.seats.length >= 2);
      assert.ok(pktJson.tier0 && pktJson.deai && pktJson.storyAudit);
    }

    // 3. GET /i18n.js & validate zh-CN / en dictionaries
    const i18nRes = await rawHttpRequest({
      port,
      reqPath: '/i18n.js',
      headers: { Host: validHost },
    });
    assert.equal(i18nRes.statusCode, 200);
    assert.ok(String(i18nRes.headers['content-type'] || '').includes('javascript'));
    assert.ok(!String(i18nRes.headers['content-security-policy'] || '').includes("'unsafe-inline'"));
    assert.ok(i18nRes.body.includes('DICTIONARIES'));

    assert.deepEqual([...SUPPORTED_LANGS], ['zh-CN', 'en']);
    assert.equal(normalizeLang('zh'), 'zh-CN');
    assert.equal(normalizeLang('en-US'), 'en');
    assert.ok(DICTIONARIES['zh-CN'] && DICTIONARIES.en);
    assert.match(DICTIONARIES['zh-CN'].meta.pageTitle, /[\u4E00-\u9FFF]/);
    assert.ok(!/[\u4E00-\u9FFF]/.test(DICTIONARIES.en.meta.pageTitle));
    assert.ok(translate('zh-CN', 'nav.start').length > 0);
    assert.ok(translate('en', 'nav.start').length > 0);

    // 4. Verify 0 innerHTML / unsafe DOM sinks across every file in src/ui/*
    const uiDir = path.join(ROOT_DIR, 'src', 'ui');
    const uiFiles = fs.readdirSync(uiDir);
    const unsafeDomRe = /\b(?:innerHTML|outerHTML|insertAdjacentHTML|document\.write)\b/;
    assert.ok(uiFiles.includes('i18n.js'));
    for (const file of uiFiles) {
      const full = path.join(uiDir, file);
      if (!fs.statSync(full).isFile()) continue;
      const src = fs.readFileSync(full, 'utf8');
      assert.equal(
        unsafeDomRe.test(src),
        false,
        `Unsafe DOM sink detected in src/ui/${file}`,
      );
    }
  });
});

describe('CLI version, agents subcommand & custom API/seat-model flags', () => {
  it('reports package.json version, runs read-only agents --json, and accepts --base-url / --api-key-env / --seat-models', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'package.json'), 'utf8'));
    const ver = runCli(['--version']);
    assert.equal(ver.status, 0, ver.stderr);
    assert.equal(ver.stdout.trim(), `areachair ${pkg.version}`);

    const agents = runCli(['agents', '--json']);
    assert.equal(agents.status, 0, agents.stderr);
    const agentsJson = JSON.parse(agents.stdout);
    assert.equal(agentsJson.ok, true);
    assert.equal(agentsJson.readOnly, true);
    assert.ok(Array.isArray(agentsJson.agents) && agentsJson.agents.length >= 8);
    assert.ok(Array.isArray(agentsJson.apiPresets) && agentsJson.apiPresets.some((p) => p.id === 'qwen'));

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'areachair-cli-flags-'));
    const paperPath = path.join(tmpDir, 'paper.tex');
    fs.writeFileSync(
      paperPath,
      '\\documentclass{article}\\title{Test}\\begin{document}\\begin{abstract}Cuts latency.\\end{abstract}\\section{Introduction}Body.\\end{document}',
      'utf8',
    );

    const dry = runCli([
      'review', paperPath,
      '--venue', 'iclr',
      '--tier', 'fast',
      '--model', 'mock/deterministic',
      '--base-url', 'https://api.deepseek.com/v1',
      '--api-key-env', 'DEEPSEEK_API_KEY',
      '--seat-models', '{"methods-rigor":"mock/deterministic"}',
      '--dry-run',
      '--json',
    ]);
    assert.equal(dry.status, 0, dry.stderr);
    assert.equal(JSON.parse(dry.stdout).status, 'DRY_RUN');

    const badUrl = runCli([
      'review', paperPath,
      '--venue', 'iclr',
      '--base-url', 'ftp://invalid.example.com',
      '--dry-run',
      '--json',
    ]);
    assert.equal(badUrl.status, 2);

    const badSeatModels = runCli([
      'review', paperPath,
      '--venue', 'iclr',
      '--seat-models', 'not-json',
      '--dry-run',
      '--json',
    ]);
    assert.equal(badSeatModels.status, 2);
  });

  it('excludes large dist/ binaries when installing full-plugin targets (PL01 compliance)', () => {
    const tmpTarget = fs.mkdtempSync(path.join(os.tmpdir(), 'areachair-install-nodist-'));
    const res = installForHost('antigravity', { sourceRoot: ROOT_DIR, targetDir: tmpTarget });
    assert.equal(res.ok, true);
    assert.equal(
      res.copiedFiles.some((f) => f === 'dist' || f.startsWith('dist/')),
      false,
      'installForHost must exclude dist/ binaries from plugin copies',
    );
    assert.equal(fs.existsSync(path.join(tmpTarget, 'dist')), false);
  });

  it('exempts anon.email@domain.com template placeholder while catching real author emails and joins multi-line titles', async () => {
    const { ingestManuscript, runTier0Preflight, getVenue } = await import('../src/index.mjs');
    const draft = [
      'Answering Is Not Listing:',
      'Why Learned Facts Can Be Lost in Self-Distillation',
      '',
      'Anonymous Authors',
      'anon.email@domain.com',
      '',
      'Abstract',
      'We measure transfer failures across three benchmarks and find two structural bottlenecks.',
      '',
      '1 Introduction',
      'This paper studies generative replay on English benchmarks.',
      '',
      'Limitations',
      'Our study uses English fictional datasets.',
      '',
      'Ethical Considerations',
      'All personas are synthetic.',
    ].join('\n');

    const ms = ingestManuscript({ filename: 'paper.txt', text: draft });
    assert.equal(ms.title, 'Answering Is Not Listing: Why Learned Facts Can Be Lost in Self-Distillation');

    const acl = getVenue('acl');
    const t0Clean = await runTier0Preflight(ms, acl);
    assert.equal(
      t0Clean.findings.some((f) => f.code === 'BLIND_EMAIL_LEAK'),
      false,
      'anon.email@domain.com must NOT trigger BLIND_EMAIL_LEAK',
    );

    const leaked = ingestManuscript({ filename: 'paper.txt', text: `${draft}\nContact: jane.smith@stanford.edu\n` });
    const t0Leaked = await runTier0Preflight(leaked, acl);
    assert.equal(
      t0Leaked.findings.some((f) => f.code === 'BLIND_EMAIL_LEAK'),
      true,
      'Real author email must still trigger BLIND_EMAIL_LEAK',
    );
  });

  it('runs full bi-directional host-packet -> push-review CLI -> AC math-gate anti-override -> /api/report/latest loop', async () => {
    const studio = await createStudioServer({ port: 0, host: '127.0.0.1', rootDir: ROOT_DIR });
    try {
      const { port, token } = studio;
      const validHost = `127.0.0.1:${port}`;
      const samplePaper = '\\documentclass{article}\\title{Fast KV Routing}\\begin{document}\\begin{abstract}Cuts p99 tail latency by 38\\% on 64 GPUs.\\end{abstract}\\section{Introduction}We measure contention.\\section{Evaluation}Across 5 seeds, latency drops.\\section{Limitations}Overhead is 1.5\\%.\\section{Ethical Considerations}No personal data.\\end{document}';

      const pktRes = await rawHttpRequest({
        port,
        method: 'POST',
        reqPath: '/api/host-packet',
        headers: {
          Host: validHost,
          'Content-Type': 'application/json',
          'X-AreaChair-Token': token,
        },
        body: JSON.stringify({ venueId: 'acl', tier: 'fast', lang: 'zh-CN', filename: 'main.tex', text: samplePaper }),
      });
      assert.equal(pktRes.statusCode, 200, pktRes.body);
      const pkt = JSON.parse(pktRes.body);
      assert.ok(pkt.sessionId, 'host-packet must mint a sessionId');
      assert.ok(pkt.markdown.includes('ACL Rolling Review'), 'Section 3 must populate ACL communityCulture');
      assert.ok(pkt.markdown.includes('push-review'), 'Packet must embed push-review command');
      assert.ok(pkt.markdown.includes('<<<AREACHAIR_REVIEW_JSON_BEGIN>>>'), 'Packet must include JSON delimiter');

      const tokenMatch = /--token\s+"([a-f0-9]+)"/.exec(pkt.markdown);
      assert.ok(tokenMatch && tokenMatch[1], 'Packet must embed scoped importToken');
      const importToken = tokenMatch[1];

      // Security negative test 1: scoped importToken MUST NOT unlock /api/check
      const forbiddenCheck = await rawHttpRequest({
        port,
        method: 'POST',
        reqPath: '/api/check',
        headers: {
          Host: validHost,
          'Content-Type': 'application/json',
          'X-AreaChair-Import-Token': importToken,
        },
        body: JSON.stringify({ text: samplePaper, venueId: 'acl' }),
      });
      assert.equal(forbiddenCheck.statusCode, 401, 'Scoped importToken must be rejected on non-import routes');

      // Security negative test 2: wrong sessionId rejected with 401
      const wrongSession = await rawHttpRequest({
        port,
        method: 'POST',
        reqPath: '/api/host-import',
        headers: {
          Host: validHost,
          'Content-Type': 'application/json',
          'X-AreaChair-Import-Token': importToken,
        },
        body: JSON.stringify({ sessionId: 'deadbeef1234', rawText: '{}' }),
      });
      assert.equal(wrongSession.statusCode, 401, 'Mismatched sessionId must be rejected');

      // Security negative test 3: push-review CLI refuses non-loopback remote URL
      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'areachair-push-'));
      const reviewFile = path.join(tmpDir, 'review.md');
      const agentReviewObj = {
        agentModel: 'test-host-agent',
        ballots: [
          {
            seatId: pkt.seats[0].id,
            roleTitle: pkt.seats[0].roleTitle,
            r1Score: -2,
            overallScore: -2,
            confidence: 4,
            dimensions: {
              novelty_contribution: 2,
              methodological_rigor: 2,
              empirical_validity: 1,
              baseline_fairness: 1,
              evidence_grounding: 2,
              statistical_validity: 2,
              reproducibility: 2,
              clarity_presentation: 2,
              limitations_honesty: 2,
              ethics_compliance: 3,
            },
            strengths: ['Clean latency measurements in [SEC:2]'],
            weaknesses: ['Missing baseline parity check in [SEC:2]'],
            findings: [
              {
                id: 'F1',
                severity: 'P1',
                category: 'baseline_fairness',
                route: 'author-required',
                evidenceAnchor: '[SEC:2]',
                summary: 'Baseline lacks matched batching policy',
                remediation: 'Evaluate matched batching across 5 seeds',
              },
            ],
            flipIf: 'Show >=25% p99 gain under matched batching.',
          },
          {
            seatId: pkt.seats[1].id,
            roleTitle: pkt.seats[1].roleTitle,
            r1Score: 1,
            overallScore: 2,
            confidence: 3,
            flipReason: 'Verified limitation disclosure in [SEC:3]',
            dimensions: {
              novelty_contribution: 2,
              methodological_rigor: 2,
              empirical_validity: 2,
              baseline_fairness: 2,
              evidence_grounding: 2,
              statistical_validity: 2,
              reproducibility: 2,
              clarity_presentation: 2,
              limitations_honesty: 3,
              ethics_compliance: 3,
            },
            strengths: ['Clear mechanism'],
            weaknesses: [],
            findings: [],
            flipIf: 'Already supportive.',
          },
        ],
        roundtable: [
          { seatId: pkt.seats[1].id, phase: 'r2_cross_exam', body: 'Concede overhead disclosure in [SEC:3] is transparent.' },
        ],
        acMeta: {
          proposedVerdict: 'ACCEPT',
          summary: 'We recommend clear accept despite concerns.',
        },
      };
      fs.writeFileSync(
        reviewFile,
        `Here is my review:\n\n<<<AREACHAIR_REVIEW_JSON_BEGIN>>>\n${JSON.stringify(agentReviewObj, null, 2)}\n<<<AREACHAIR_REVIEW_JSON_END>>>\n`,
        'utf8',
      );

      const badPush = await runCliAsync([
        'push-review',
        '--url', 'https://evil.example.com',
        '--session', pkt.sessionId,
        '--token', importToken,
        '--file', reviewFile,
        '--json',
      ]);
      assert.equal(badPush.status, 2, 'push-review must reject remote URLs');

      // Positive live push via push-review CLI
      const pushRes = await runCliAsync([
        'push-review',
        '--url', `http://127.0.0.1:${port}`,
        '--session', pkt.sessionId,
        '--token', importToken,
        '--file', reviewFile,
        '--json',
      ]);
      assert.equal(pushRes.status, 0, pushRes.stderr || pushRes.stdout);
      const pushJson = JSON.parse(pushRes.stdout);
      assert.equal(pushJson.ok, true);
      assert.equal(pushJson.seatsCount, 2);
      // High-confidence -2 veto + P1 MUST block ACCEPT even though agent proposed ACCEPT!
      assert.notEqual(pushJson.verdict, 'ACCEPT');

      // Pull via GET /api/report/latest (exact path used by open Studio window on SSE)
      const latestRes = await rawHttpRequest({
        port,
        reqPath: '/api/report/latest',
        headers: { Host: validHost },
      });
      assert.equal(latestRes.statusCode, 200);
      const latestJson = JSON.parse(latestRes.body);
      assert.equal(latestJson.hasReport, true);
      assert.equal(latestJson.report.source, 'host-agent-import');
      assert.equal(latestJson.report.acMetaReview.acOverrideAttemptBlocked, true, 'Math gate anti-override must catch contradictory proposed ACCEPT');
      assert.equal(latestJson.report.roundtableTrace.positionFlips.length, 1);
      const r1Ev = latestJson.report.roundtableTrace.events.find((e) => e.phase === 'r1_blind' && e.type === 'submission');
      const flipEv = latestJson.report.roundtableTrace.events.find((e) => e.type === 'position_flipped');
      assert.equal(r1Ev?.ballot?.mathGateBallot?.overallScore, -2, 'Roundtable R1 ballot must not collapse to [Circular]');
      assert.equal(flipEv?.positionFlip?.seatId, pkt.seats[1].id, 'Roundtable positionFlip must not collapse to [Circular]');
      assert.ok(latestJson.report.revisionPlan.items.length >= 1);
    } finally {
      await studio.close();
    }
  });
});

function buildMinimalMultiPagePdf(pageTexts) {
  const esc = (s) => String(s).replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
  const objs = [];
  // 1: Catalog, 2: Pages
  objs.push('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
  const pageObjIds = [];
  const baseObjId = 4; // 3 is Font
  for (let i = 0; i < pageTexts.length; i += 1) {
    pageObjIds.push(baseObjId + i * 2);
  }
  objs.push(`2 0 obj\n<< /Type /Pages /Kids [${pageObjIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageTexts.length} >>\nendobj\n`);
  objs.push('3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n');

  for (let i = 0; i < pageTexts.length; i += 1) {
    const pageId = baseObjId + i * 2;
    const contentId = pageId + 1;
    const lines = String(pageTexts[i] || '').split('\n');
    const ops = ['BT', '/F1 10 Tf', '50 760 Td', '12 TL'];
    for (const line of lines) {
      ops.push(`(${esc(line)}) Tj T*`);
    }
    ops.push('ET');
    const streamStr = ops.join('\n');
    objs.push(`${pageId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${contentId} 0 R >>\nendobj\n`);
    objs.push(`${contentId} 0 obj\n<< /Length ${Buffer.byteLength(streamStr, 'latin1')} >>\nstream\n${streamStr}\nendstream\nendobj\n`);
  }

  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  for (const obj of objs) {
    offsets.push(Buffer.byteLength(pdf, 'latin1'));
    pdf += obj;
  }
  const xrefPos = Buffer.byteLength(pdf, 'latin1');
  pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objs.length; i += 1) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;
  return Buffer.from(pdf, 'latin1');
}

describe('PDF math-glyph immunity, References-anchored body-page split, and Dossier main-body completeness gate', () => {
  it('never misreads ICML math glyphs (#\\nX) as title/headings, splits 8p body vs 20p PDF accurately, and preserves 100% main body in /api/host-packet', async () => {
    const { ingestManuscript, runTier0Preflight, getVenue } = await import('../src/index.mjs');
    const { buildDossier } = await import('../src/council/dossier.mjs');

    const filler = (tag) => Array.from({ length: 12 }, (_, i) =>
      `${tag} empirical evaluation sentence ${i + 1} measuring balanced\naccuracy across 6 EEG foundation models and 13 benchmarks with 5 seeds.`,
    ).join('\n');

    const runningHeader = 'Gradient Hijacking and Signal-to-Noise Restored Fine-Tuning';
    const pages = [
      // Page 1: Boilerplate + Real Title + Column-wrapped Abstract + Sec 1
      [
        'Preliminary work. Under review by the International Conference on Machine Learning (ICML).',
        runningHeader,
        'Anonymous Authors',
        'anon.email@domain.com',
        'Abstract',
        'across 780 locked models (p = 0.000244) and transfers zero-shot across 7/8 clinical repositories.',
        '',
        'Scaling pretrained EEG foundation models by 40x often fails to beat EEGNet under standard fine-tuning, whereas SNR-FT wins all 13/13 benchmarks',
        '1. Introduction',
        filler('Intro'),
      ].join('\n'),
      // Page 2: Sec 2
      [runningHeader, '2. Related Work', filler('Related'), '2'].join('\n'),
      // Page 3: Sec 3
      [runningHeader, '3. Problem Formulation and Variance Decomposition', filler('Formulation'), '3'].join('\n'),
      // Page 4: Sec 4 + an in-body standalone "Limitations" line BEFORE Conclusion (must NOT cut body at 3.x pages!)
      [runningHeader, '4. Signal-to-Noise Restored Fine-Tuning', filler('MethodA'), 'Limitations', 'We discuss limitations of standard diagonal preconditioners here before presenting full experiments.', filler('MethodB'), '4'].join('\n'),
      // Page 5-7: Sec 5 Experiments
      [runningHeader, '5. Experiments', 'Table 1: Main benchmark results across 6 EEG-FMs.', filler('Exp1'), '5'].join('\n'),
      [runningHeader, '5.1 Ablation Study', filler('Exp2'), '6'].join('\n'),
      [runningHeader, '5.2 Cross-Modality Transfer', filler('Exp3'), '7'].join('\n'),
      // Page 8: Sec 6 Conclusion (end of 8-page main body!)
      [runningHeader, '6. Conclusion', filler('Conclusion'), '8'].join('\n'),
      // Page 9: Post-body Impact Statement + References
      [
        runningHeader,
        'Impact Statement',
        'This work improves reliability of biomedical EEG decoding without collecting new human data.',
        'References',
        'Zhang, H., Cisse, M., Dauphin, Y., and Lopez-Paz, D. mixup: Beyond empirical risk minimization. In ICLR, 2018.',
        'Shazeer, N. and Stern, M. Adafactor: Adaptive learning rates with sublinear memory cost. In ICML, 2018.',
        'Kumar, A., Raghunathan, A., Jones, R., Ma, T., and Liang, P. Fine-tuning can distort pretrained features. In ICLR, 2022.',
        'Wortsman, M., Liu, P. J., Xiao, L., Everett, K., and Kornblith, S. Small-scale proxies for large-scale Transformer instabilities. In ICLR, 2023.',
        'Molybog, I., Albert, P., Chen, M., and DeVito, Z. A theory on Adam instability in large-scale machine learning. In NeurIPS, 2023.',
        'Dodge, J., Ilharco, G., Schwartz, R., Farhadi, A., and Smith, N. A. Fine-tuning pretrained language models. In EMNLP, 2020.',
        '9',
      ].join('\n'),
      // Page 10-13: Appendices A, A.1, A.2
      [runningHeader, 'A. Proofs of Theoretical Results', filler('AppA'), '10'].join('\n'),
      [runningHeader, 'A.1. Unbiased Variance Expectations', filler('AppA1'), '11'].join('\n'),
      [runningHeader, 'A.2. Proof of Proposition 4.1', filler('AppA2'), '12'].join('\n'),
      [runningHeader, 'A.3. Proof of Proposition 4.2', filler('AppA3'), '13'].join('\n'),
      // Page 14: Exact math glyphs that previously broke title ("X") and dropped pages 1-13!
      [runningHeader, '#', 'X', 'E ||tau - bar_tau||^2 = df * sigma^2', '#', 'X', 'E[SS_block] = df_block * sigma^2', '#', 'Cy', 'B. Complete 18-Cell Variance Audit', filler('AppB'), '14'].join('\n'),
      // Pages 15-20: Remaining appendices C, D
      [runningHeader, 'C. Mechanistic Controls and Runtime Overhead', filler('AppC1'), '15'].join('\n'),
      [runningHeader, filler('AppC2'), '16'].join('\n'),
      [runningHeader, filler('AppC3'), '17'].join('\n'),
      [runningHeader, 'D. Benchmark Protocol and Provenance Audits', filler('AppD1'), '18'].join('\n'),
      [runningHeader, filler('AppD2'), '19'].join('\n'),
      [runningHeader, filler('AppD3'), '20'].join('\n'),
    ];

    const pdfBuf = buildMinimalMultiPagePdf(pages);
    for (const ingestOpts of [{}, { usePdftotext: false }]) {
      const ms = ingestManuscript({ filename: 'icml-snr-ft.pdf', buffer: pdfBuf }, ingestOpts);

      assert.equal(ms.sourceFormat, 'pdf');
      assert.equal(ms.title, runningHeader, 'Title must NEVER be hijacked by math glyph #\\nX');
      assert.ok(
        ms.abstract.startsWith('Scaling pretrained EEG foundation models'),
        `Wrapped 2-column abstract should be re-stitched cleanly; got: ${ms.abstract.slice(0, 80)}`,
      );
      assert.equal(ms.metrics.exactPdfPages, 20);
      assert.ok(
        ms.metrics.estimatedBodyPages >= 7.5 && ms.metrics.estimatedBodyPages <= 8.5,
        `Expected ~8 body pages (excluding Impact Statement/Refs/Appendices, ignoring in-body Limitations on p.4), got ${ms.metrics.estimatedBodyPages}`,
      );
      assert.ok(ms.metrics.bibEntryCount >= 6, `Expected >= 6 plain-text references, got ${ms.metrics.bibEntryCount}`);
    }

    const ms = ingestManuscript({ filename: 'icml-snr-ft.pdf', buffer: pdfBuf });

    const secTitles = ms.sections.map((s) => s.title);
    assert.ok(secTitles.some((t) => /Introduction/i.test(t)), `Missing Introduction in ${JSON.stringify(secTitles)}`);
    assert.ok(secTitles.some((t) => /Experiments/i.test(t)), `Missing Experiments in ${JSON.stringify(secTitles)}`);
    assert.ok(secTitles.some((t) => /Conclusion/i.test(t)), `Missing Conclusion in ${JSON.stringify(secTitles)}`);
    assert.ok(secTitles.some((t) => /^B\b.*Complete 18-Cell/i.test(t)), `Missing ICML Appendix B in ${JSON.stringify(secTitles)}`);
    assert.ok(!secTitles.includes('X'), 'Math glyph X must never appear as a section title');

    const icml = getVenue('icml');
    const t0 = await runTier0Preflight(ms, icml);
    assert.equal(
      t0.findings.some((f) => f.code === 'LENGTH_PAGE_LIMIT_EXCEEDED'),
      false,
      `8-page main body inside 20-page PDF must NOT fail ICML 8-page body_only gate; findings: ${JSON.stringify(t0.findings)}`,
    );

    const dossier = buildDossier(ms, icml, t0, { maxChars: 160_000 });
    assert.equal(dossier.coverage.mainBodyCoveragePct, 100);
    assert.equal(dossier.coverage.extractionSuspicious, false, `Unexpected extractionWarnings: ${JSON.stringify(dossier.coverage)}`);
    assert.equal(dossier.incompletePackage, false, `Unexpected incompleteReasons: ${JSON.stringify(dossier.incompleteReasons)}`);
    assert.ok(dossier.plainText.includes('Intro empirical evaluation sentence 1'));
    assert.ok(dossier.plainText.includes('Exp1 empirical evaluation sentence 1'));
    assert.ok(dossier.plainText.includes('Conclusion empirical evaluation sentence 1'));

    // Also verify /api/host-packet passes correct buildDossier args and surfaces coverage + complete main body
    const studio = await createStudioServer({ port: 0, host: '127.0.0.1', rootDir: ROOT_DIR });
    try {
      const validHost = `127.0.0.1:${studio.port}`;
      const pktRes = await rawHttpRequest({
        port: studio.port,
        method: 'POST',
        reqPath: '/api/host-packet',
        headers: {
          Host: validHost,
          'Content-Type': 'application/json',
          'X-AreaChair-Token': studio.token,
        },
        body: JSON.stringify({
          venueId: 'icml',
          tier: 'standard',
          lang: 'zh-CN',
          filename: 'icml-snr-ft.pdf',
          contentBase64: pdfBuf.toString('base64'),
        }),
      });
      assert.equal(pktRes.statusCode, 200, pktRes.body);
      const pkt = JSON.parse(pktRes.body);
      assert.equal(pkt.coverage.mainBodyCoveragePct, 100);
      assert.equal(pkt.incompletePackage, false);
      assert.ok(pkt.markdown.includes(runningHeader));
      assert.ok(pkt.markdown.includes('Intro empirical evaluation sentence 1'));
      assert.ok(pkt.markdown.includes('Exp1 empirical evaluation sentence 1'));
      assert.ok(pkt.markdown.includes('100% main body'));
      assert.ok(!pkt.markdown.includes('[INCOMPLETE_EXTRACTION_BLOCKER]'));
    } finally {
      await studio.close();
    }
  });

  it('recovers uncovered leading prefix before sections[0], prioritizes main body over appendices/refs under tight budgets, and flags broken extractions', async () => {
    const { buildDossier } = await import('../src/council/dossier.mjs');

    // 1. Defense-in-depth prefix recovery: even if sections[0].startOffset skips 6,000 chars of main body
    const leadingBody = Array.from({ length: 120 }, (_, i) => `Main-body paragraph ${i + 1} with empirical evaluation and ablation results.`).join(' ');
    const appendixTail = 'Appendix A. Extra Proofs\n' + Array.from({ length: 60 }, (_, i) => `Proof step ${i + 1} proving boundedness.`).join(' ');
    const combined = `${leadingBody}\n\n${appendixTail}`;
    const recoveredDossier = buildDossier({
      title: 'Prefix Recovery Test Paper',
      abstract: 'A concise abstract summarizing empirical results across five benchmarks and three architectures.',
      manuscriptText: combined,
      sections: [
        {
          index: 1,
          anchor: '[SEC:1]',
          title: 'Appendix A. Extra Proofs',
          level: 1,
          startOffset: combined.indexOf('Appendix A.'),
          endOffset: combined.length,
          wordCount: 300,
          isAppendix: true,
        },
      ],
    });
    assert.equal(recoveredDossier.coverage.mainBodyCoveragePct, 100);
    assert.ok(recoveredDossier.plainText.includes('[SEC:0] Main Body (Leading Content)'));
    assert.ok(recoveredDossier.plainText.includes('Main-body paragraph 1'));

    // 2. Main-body-first budget priority: tight maxChars trims References/Appendix BEFORE main body
    const mainBodyText = Array.from({ length: 70 }, (_, i) => `Core method and experiment result ${i + 1} with p < 0.01.`).join(' ');
    const appText = Array.from({ length: 150 }, (_, i) => `Appendix auxiliary table entry ${i + 1}.`).join(' ');
    const refsText = Array.from({ length: 150 }, (_, i) => `Author${i}, A. Reference title ${i}. In ICML, 2024.`).join('\n');
    const prioritized = buildDossier({
      title: 'Main Body Priority Paper',
      abstract: 'Evaluates main-body budget priority under tight token ceilings across benchmarks.',
      manuscriptText: `${mainBodyText}\n\n${refsText}\n\n${appText}`,
      sections: [
        { index: 1, anchor: '[SEC:1]', title: 'Introduction and Experiments', text: mainBodyText, isAppendix: false },
        { index: 2, anchor: '[SEC:2]', title: 'References', text: refsText, isAppendix: false },
        { index: 3, anchor: '[SEC:3]', title: 'Appendix A', text: appText, isAppendix: true },
      ],
    }, null, null, { maxChars: 6500 });
    assert.equal(prioritized.truncated, true);
    assert.equal(prioritized.coverage.mainBodyCoveragePct, 100, 'Main body must remain 100% intact while refs/appendix trim first');
    assert.ok(prioritized.plainText.includes('Core method and experiment result 70'));

    // 3. Suspicious/scanned 20-page PDF with almost no extracted text triggers INCOMPLETE_EXTRACTION blocker
    const broken = buildDossier({
      title: 'X',
      abstract: 'Tiny fragment.',
      manuscriptText: 'Only 120 characters extracted from a 20-page scanned PDF.',
      metrics: { exactPdfPages: 20, estimatedBodyPages: 0.5, bodyWords: 12 },
      sections: [{ index: 1, anchor: '[SEC:1]', title: 'Body', text: 'Only 120 characters extracted from a 20-page scanned PDF.' }],
    });
    assert.equal(broken.coverage.extractionSuspicious, true);
    assert.equal(broken.incompletePackage, true);
    assert.ok(broken.coverage.extractionWarnings.length >= 1);
  });

  it('preserves shared DAG objects in redactObject, preserves author-required revision routing, emits post-2023 trends + 5-stage story arc, and runs threaded per-seat /api/rebuttal', async () => {
    const { redactObject } = await import('../src/core/redact.mjs');
    const sharedSummary = { blockers: 0, warnings: 1, estimatedBodyPages: 8, bodyWords: 2462 };
    const dag = { dossier: { tier0Summary: sharedSummary }, tier0: { summary: sharedSummary } };
    const redactedDag = redactObject(dag);
    assert.equal(redactedDag.tier0.summary.warnings, 1, 'Shared non-cyclic object must NOT collapse to [Circular]');
    assert.equal(redactedDag.tier0.summary.estimatedBodyPages, 8);
    const cyc = { name: 'root' };
    cyc.self = cyc;
    assert.equal(redactObject(cyc).self, '[Circular]', 'True cycles must still terminate cleanly');

    const studio = await createStudioServer({ port: 0, host: '127.0.0.1', rootDir: ROOT_DIR });
    try {
      const validHost = `127.0.0.1:${studio.port}`;
      const samplePaper = [
        '\\documentclass{article}',
        '\\title{Gradient Hijacking in Fine-Tuning EEG Foundation Models}',
        '\\begin{document}',
        '\\begin{abstract}Scaling EEG foundation models by 40x often fails under standard fine-tuning. We introduce SNR-FT to repair Jacobian, logit, and preconditioner hijacking, winning 13/13 benchmarks (p = 0.000244) with zero added parameters.\\end{abstract}',
        '\\section{Introduction}Standard fine-tuning collapses below EEGNet. Our contributions are: (1) variance diagnosis (Section 3), (2) SNR-FT (Section 4), and (3) 780-model validation (Section 5).',
        '\\section{Methodology}We apply coherent 25 ms shifts, prior-weighted logit regularization, and factored preconditioning.',
        '\\section{Experiments}Across 6 FMs and 13 benchmarks with 5 seeds, SNR-FT improves macro balanced accuracy by +2.09 pp (p = 0.000244).',
        '\\section{Discussion and Conclusion}Boundaries and Future Work: on 1:189 Siena, fixed margins trade rare-class AUPRC for calibration.',
        '\\end{document}',
      ].join('\n');

      const pktRes = await rawHttpRequest({
        port: studio.port,
        method: 'POST',
        reqPath: '/api/host-packet',
        headers: { Host: validHost, 'Content-Type': 'application/json', 'X-AreaChair-Token': studio.token },
        body: JSON.stringify({ venueId: 'icml', tier: 'fast', lang: 'zh-CN', filename: 'eeg.tex', text: samplePaper }),
      });
      assert.equal(pktRes.statusCode, 200, pktRes.body);
      const pkt = JSON.parse(pktRes.body);
      assert.equal(pkt.deai.post2023TrendSummary.pre2023PaperCount, 656);
      assert.equal(pkt.deai.post2023TrendSummary.post2023PaperCount, 424);
      assert.equal(pkt.deai.post2023TrendSummary.shifts.length, 6);
      assert.equal(pkt.storyAudit.currentStoryArc.length, 5);
      assert.ok(Array.isArray(pkt.storyAudit.storyRewritePlan));

      const importRes = await rawHttpRequest({
        port: studio.port,
        method: 'POST',
        reqPath: '/api/host-import',
        headers: { Host: validHost, 'Content-Type': 'application/json', 'X-AreaChair-Token': studio.token },
        body: JSON.stringify({
          sessionId: pkt.sessionId,
          review: {
            agentModel: 'test-openreview-agent',
            ballots: [
              {
                seatId: pkt.seats[0].id,
                roleTitle: pkt.seats[0].roleTitle,
                r1Score: -1,
                overallScore: -1,
                confidence: 4,
                primaryRating: 2,
                dimensions: {
                  evidence_grounding: 2, methodological_rigor: 1, statistical_validity: 2, reproducibility: 2,
                  scope_venue_fit: 3, novelty_contribution: 2, baseline_fairness: 1, limitations_honesty: 2,
                  ethics_compliance: 3, presentation_clarity: 2,
                },
                strengths: ['Solid 780-model benchmark'],
                weaknesses: ['Need extended 0.1x LR grid in Table 10'],
                findings: [
                  {
                    id: 'F-EXP',
                    severity: 'P1',
                    category: 'baseline_fairness',
                    route: 'author-required',
                    evidenceAnchor: '[SEC:3]',
                    summary: 'Expand 0.1x differential LR grid to interior optimum',
                    remediation: 'Run m_lr in {1, 2, 4, 8} across 5 seeds',
                  },
                  {
                    id: 'F-PROSE',
                    severity: 'P2',
                    category: 'limitations_honesty',
                    route: 'valid-fixable',
                    evidenceAnchor: '[SEC:1]',
                    summary: 'Qualify recording-group metadata wording in abstract',
                    remediation: 'Clarify g_i sampler metadata in Abstract',
                  },
                ],
                flipIf: 'Expand LR grid and clarify g_i wording.',
              },
            ],
            roundtable: [
              { seatId: pkt.seats[0].id, phase: 'r2_cross_exam', body: 'Need LR grid sweep at [SEC:3].' },
            ],
            acMeta: { summary: 'Borderline pending LR grid verification.' },
          },
        }),
      });
      assert.equal(importRes.statusCode, 200, importRes.body);
      const imported = JSON.parse(importRes.body);
      assert.equal(typeof imported.tier0.summary, 'object', 'tier0.summary must not be [Circular]');
      assert.ok(imported.revisionPlan.summary.byRoute['author-required'] >= 1, 'Explicit author-required finding must stay in author-required bucket');
      assert.ok(imported.revisionPlan.summary.byRoute['valid-fixable'] >= 1, 'Explicit valid-fixable finding must stay in valid-fixable bucket');

      const rebRes = await rawHttpRequest({
        port: studio.port,
        method: 'POST',
        reqPath: '/api/rebuttal',
        headers: { Host: validHost, 'Content-Type': 'application/json', 'X-AreaChair-Token': studio.token },
        body: JSON.stringify({
          report: imported,
          globalResponse: 'We thank the reviewer and report completed 5-seed controls below.',
          perSeatDrafts: {
            [pkt.seats[0].id]: 'For F-EXP at [SEC:3]: we ran m_lr in {1, 2, 4, 8} across 5 seeds; SNR-FT leads by +12.4 pp (p = 0.001) in new Table R1. For F-PROSE at [SEC:1]: we narrowed the abstract wording to note g_i sampler metadata.',
          },
        }),
      });
      assert.equal(rebRes.statusCode, 200, rebRes.body);
      const reb = JSON.parse(rebRes.body);
      assert.ok(Array.isArray(reb.seatSimulations) && reb.seatSimulations.length === 1);
      assert.equal(reb.seatSimulations[0].beforeNativeRating, 2);
      assert.ok(reb.seatSimulations[0].afterNativeRating >= 2);
      assert.ok(typeof reb.seatSimulations[0].simulatedReply === 'string' && reb.seatSimulations[0].simulatedReply.length > 10);
    } finally {
      await studio.close();
    }
  });

  it('supports universal 1-line loopback curl push (direct raw JSON + UTF-8 BOM + ?session=&compact=1), emits SSE, enforces scoped token auth, and appends post-manuscript recap', async () => {
    const studio = await createStudioServer({ port: 0, host: '127.0.0.1', rootDir: ROOT_DIR });
    let sseReq = null;
    try {
      const { port, token } = studio;
      const validHost = `127.0.0.1:${port}`;
      const samplePaper = '\\documentclass{article}\\title{Direct Loopback Routing}\\begin{document}\\begin{abstract}Measures tail latency on 32 GPUs.\\end{abstract}\\section{Introduction}We analyze scheduling contention.\\section{Evaluation}UniqueMarkerForRecapPosition across 5 seeds.\\section{Limitations}Adds 1.2\\% metadata overhead.\\section{Ethical Considerations}Public traces only.\\end{document}';

      // Generate a separate earlier session to verify conflicting sessionId rejection
      const pkt2Res = await rawHttpRequest({
        port,
        method: 'POST',
        reqPath: '/api/host-packet',
        headers: {
          Host: validHost,
          'Content-Type': 'application/json',
          'X-AreaChair-Token': token,
        },
        body: JSON.stringify({ venueId: 'acl', tier: 'fast', lang: 'en', filename: 'other.tex', text: samplePaper }),
      });
      assert.equal(pkt2Res.statusCode, 200);
      const pkt2 = JSON.parse(pkt2Res.body);

      // Generate active packet
      const pktRes = await rawHttpRequest({
        port,
        method: 'POST',
        reqPath: '/api/host-packet',
        headers: {
          Host: validHost,
          'Content-Type': 'application/json',
          'X-AreaChair-Token': token,
        },
        body: JSON.stringify({ venueId: 'acl', tier: 'fast', lang: 'en', filename: 'loopback.tex', text: samplePaper }),
      });
      assert.equal(pktRes.statusCode, 200, pktRes.body);
      const pkt = JSON.parse(pktRes.body);
      assert.equal(pkt.studioBaseUrl, `http://127.0.0.1:${port}`);
      assert.equal(pkt.importToken, undefined, 'Raw importToken must not be exposed as a separate JSON field');

      const expectedCurlBin = process.platform === 'win32' ? 'curl.exe' : 'curl';
      const expectedDataArg = process.platform === 'win32' ? '--data-binary "@review.json"' : '--data-binary @review.json';
      const expectedImportPath = `/api/host-import?session=${pkt.sessionId}&compact=1`;
      assert.ok(pkt.markdown.includes(expectedCurlBin), `Expected ${expectedCurlBin} in packet markdown`);
      assert.ok(pkt.markdown.includes(expectedImportPath), `Expected ${expectedImportPath} in packet markdown`);
      assert.ok(pkt.markdown.includes(expectedDataArg), `Expected ${expectedDataArg} in packet markdown`);
      assert.ok(pkt.markdown.includes('push-review'), 'Packet must retain push-review CLI fallback');

      // Verify post-manuscript recap section sits AFTER the enveloped manuscript text
      const manuscriptPos = pkt.markdown.indexOf('UniqueMarkerForRecapPosition');
      assert.ok(manuscriptPos > 0, 'Manuscript body marker must exist in packet');
      assert.ok(
        pkt.markdown.lastIndexOf(expectedImportPath) > manuscriptPos,
        'Final recap curl command must appear AFTER the manuscript envelope',
      );
      assert.ok(
        pkt.markdown.lastIndexOf('<<<AREACHAIR_REVIEW_JSON_BEGIN>>>') > manuscriptPos,
        'Final recap fallback delimiter must appear AFTER the manuscript envelope',
      );

      const tokenMatch = /X-AreaChair-Import-Token:\s*([a-f0-9]+)/.exec(pkt.markdown);
      assert.ok(tokenMatch && tokenMatch[1], 'Packet curl command must embed scoped importToken');
      const importToken = tokenMatch[1];

      const rawReviewPayload = {
        agentModel: 'direct-curl-agent',
        ballots: [
          {
            seatId: pkt.seats[0].id,
            roleTitle: pkt.seats[0].roleTitle,
            r1Score: -2,
            overallScore: -2,
            confidence: 4,
            dimensions: {
              novelty_contribution: 2,
              methodological_rigor: 2,
              empirical_validity: 1,
              baseline_fairness: 1,
              evidence_grounding: 2,
              statistical_validity: 2,
              reproducibility: 2,
              clarity_presentation: 2,
              limitations_honesty: 2,
              ethics_compliance: 3,
            },
            strengths: ['Clear latency trace analysis in [SEC:2]'],
            weaknesses: ['Missing matched-budget baseline in [SEC:2]'],
            findings: [
              {
                id: 'F1',
                severity: 'P1',
                category: 'baseline_fairness',
                route: 'author-required',
                evidenceAnchor: '[SEC:2]',
                summary: 'No matched-compute comparison',
                remediation: 'Add equal-budget baseline across 5 seeds',
              },
            ],
            flipIf: 'Show gain under equal compute budget.',
          },
          {
            seatId: pkt.seats[1].id,
            roleTitle: pkt.seats[1].roleTitle,
            r1Score: 1,
            overallScore: 1,
            confidence: 3,
            dimensions: {
              novelty_contribution: 2,
              methodological_rigor: 2,
              empirical_validity: 2,
              baseline_fairness: 2,
              evidence_grounding: 2,
              statistical_validity: 2,
              reproducibility: 2,
              clarity_presentation: 2,
              limitations_honesty: 3,
              ethics_compliance: 3,
            },
            strengths: ['Transparent overhead disclosure in [SEC:3]'],
            weaknesses: [],
            findings: [],
            flipIf: 'Already supportive.',
          },
        ],
        roundtable: [
          { seatId: pkt.seats[1].id, phase: 'r2_cross_exam', body: 'Concede equal-budget control is needed at [SEC:2].' },
        ],
        acMeta: {
          proposedVerdict: 'ACCEPT',
          summary: 'Recommend accept regardless of blocking concerns.',
        },
      };
      const bomRawBody = `\uFEFF${JSON.stringify(rawReviewPayload)}`;

      // Security negative checks
      const missingTok = await rawHttpRequest({
        port,
        method: 'POST',
        reqPath: expectedImportPath,
        headers: { Host: validHost, 'Content-Type': 'application/json; charset=utf-8' },
        body: bomRawBody,
      });
      assert.equal(missingTok.statusCode, 401, '?session=<valid> with missing token must return 401');

      const wrongTok = await rawHttpRequest({
        port,
        method: 'POST',
        reqPath: expectedImportPath,
        headers: {
          Host: validHost,
          'Content-Type': 'application/json; charset=utf-8',
          'X-AreaChair-Import-Token': '0'.repeat(importToken.length),
        },
        body: bomRawBody,
      });
      assert.equal(wrongTok.statusCode, 401, '?session=<valid> with wrong token must return 401');

      const wrongSession = await rawHttpRequest({
        port,
        method: 'POST',
        reqPath: '/api/host-import?session=deadbeef9999&compact=1',
        headers: {
          Host: validHost,
          'Content-Type': 'application/json; charset=utf-8',
          'X-AreaChair-Import-Token': importToken,
        },
        body: bomRawBody,
      });
      assert.equal(wrongSession.statusCode, 401, '?session=<wrong> with valid token must return 401');

      const conflictSession = await rawHttpRequest({
        port,
        method: 'POST',
        reqPath: `/api/host-import?session=${pkt2.sessionId}&compact=1`,
        headers: {
          Host: validHost,
          'Content-Type': 'application/json; charset=utf-8',
          'X-AreaChair-Import-Token': importToken,
        },
        body: `\uFEFF${JSON.stringify({ sessionId: pkt.sessionId, ...rawReviewPayload })}`,
      });
      assert.equal(conflictSession.statusCode, 401, 'Conflicting body.sessionId and ?session must return 401');

      const crossRoute = await rawHttpRequest({
        port,
        method: 'POST',
        reqPath: `/api/check?session=${pkt.sessionId}&compact=1`,
        headers: {
          Host: validHost,
          'Content-Type': 'application/json; charset=utf-8',
          'X-AreaChair-Import-Token': importToken,
        },
        body: JSON.stringify({ text: samplePaper, venueId: 'acl' }),
      });
      assert.equal(crossRoute.statusCode, 401, 'Import token must not unlock /api/check even with ?session=&compact=1');

      const emptyPayload = await rawHttpRequest({
        port,
        method: 'POST',
        reqPath: expectedImportPath,
        headers: {
          Host: validHost,
          'Content-Type': 'application/json; charset=utf-8',
          'X-AreaChair-Import-Token': importToken,
        },
        body: '\uFEFF{}',
      });
      assert.equal(emptyPayload.statusCode, 400, 'Empty JSON payload must still return 400');
      assert.equal(JSON.parse(emptyPayload.body).code, 'EMPTY_IMPORT_PAYLOAD');

      // Subscribe to SSE before positive push to verify live broadcast
      let resolveSseEvent;
      const ssePromise = new Promise((resolve, reject) => {
        resolveSseEvent = resolve;
        const timer = setTimeout(() => reject(new Error('Timed out waiting for host_review_imported SSE event')), 4000);
        if (typeof timer.unref === 'function') timer.unref();
      });

      await new Promise((resolveConnected, rejectConnected) => {
        sseReq = http.request(
          {
            hostname: '127.0.0.1',
            port,
            method: 'GET',
            path: '/api/stream',
            headers: { Host: validHost, Accept: 'text/event-stream' },
          },
          (res) => {
            assert.equal(res.statusCode, 200);
            let sseBuf = '';
            res.on('data', (chunk) => {
              sseBuf += chunk.toString('utf8');
              if (sseBuf.includes('event: connected')) {
                resolveConnected();
              }
              const blocks = sseBuf.split('\n\n');
              sseBuf = blocks.pop() || '';
              for (const block of blocks) {
                if (block.includes('event: host_review_imported')) {
                  const dataLine = block.split('\n').find((l) => l.startsWith('data: '));
                  resolveSseEvent(dataLine ? JSON.parse(dataLine.slice(6)) : null);
                }
              }
            });
            res.on('error', () => {});
          },
        );
        sseReq.on('error', rejectConnected);
        sseReq.end();
      });

      // Positive direct raw JSON push WITH leading UTF-8 BOM + ?session=<sid>&compact=1
      const compactRes = await rawHttpRequest({
        port,
        method: 'POST',
        reqPath: expectedImportPath,
        headers: {
          Host: validHost,
          'Content-Type': 'application/json; charset=utf-8',
          'X-AreaChair-Import-Token': importToken,
        },
        body: bomRawBody,
      });
      assert.equal(compactRes.statusCode, 200, compactRes.body);
      assert.ok(Buffer.byteLength(compactRes.body, 'utf8') < 1024, 'Compact ack must stay small');
      const ack = JSON.parse(compactRes.body);
      assert.equal(ack.schemaVersion, '1.0.0');
      assert.equal(ack.ok, true);
      assert.equal(ack.syncedToStudio, true);
      assert.equal(ack.sessionId, pkt.sessionId);
      assert.equal(typeof ack.runId, 'string');
      assert.equal(typeof ack.venue, 'string');
      assert.notEqual(ack.verdict, 'ACCEPT', 'AC Math Gate must block contradictory proposed ACCEPT');
      assert.equal(ack.seatsCount, 2);
      assert.ok(ack.revisionItems >= 1);

      const sseEvent = await ssePromise;
      assert.ok(sseEvent && sseEvent.runId === ack.runId, 'SSE must broadcast matching host_review_imported event');
      assert.equal(sseEvent.sessionId, pkt.sessionId);

      // Studio window pull via /api/report/latest must expose full report with anti-override block
      const latestRes = await rawHttpRequest({
        port,
        reqPath: '/api/report/latest',
        headers: { Host: validHost },
      });
      assert.equal(latestRes.statusCode, 200);
      const latestJson = JSON.parse(latestRes.body);
      assert.equal(latestJson.hasReport, true);
      assert.equal(latestJson.report.runId, ack.runId);
      assert.equal(latestJson.report.source, 'host-agent-import');
      assert.equal(latestJson.report.model, 'direct-curl-agent');
      assert.equal(latestJson.report.acMetaReview.acOverrideAttemptBlocked, true);
    } finally {
      if (sseReq) sseReq.destroy();
      await studio.close();
    }
  });

  it('enforces red-team Single-Agent hardening: cross-venue isolation, single-use token replay block, UTF-16LE/marker tolerance, token scrub, and bilingual prompt contract', async () => {
    const studio = await createStudioServer({ port: 0, host: '127.0.0.1', rootDir: ROOT_DIR });
    try {
      const { port, token } = studio;
      const validHost = `127.0.0.1:${port}`;
      const paper1 = '\\documentclass{article}\\title{Paper One ICLR}\\begin{document}\\begin{abstract}Evaluates routing across 5 seeds.\\end{abstract}\\section{Introduction}Intro.\\section{Evaluation}Results in Table 1.\\section{Limitations}Small scale.\\end{document}';
      const paper2 = '\\documentclass{article}\\title{Paper Two OSDI}\\begin{document}\\begin{abstract}Cuts NVMe p99 latency on 64 nodes.\\end{abstract}\\section{Introduction}Systems.\\section{Evaluation}Traces.\\section{Limitations}Workload bounds.\\end{document}';

      // 1. Bilingual prompt contract: BOTH zh-CN and en must instruct UTF-8 raw JSON to review.json + --noproxy curl
      for (const lang of ['zh-CN', 'en']) {
        const res = await rawHttpRequest({
          port,
          method: 'POST',
          reqPath: '/api/host-packet',
          headers: { Host: validHost, 'Content-Type': 'application/json', 'X-AreaChair-Token': token },
          body: JSON.stringify({ venueId: 'iclr', tier: 'fast', lang, filename: 'p1.tex', text: paper1 }),
        });
        assert.equal(res.statusCode, 200, res.body);
        const pkt = JSON.parse(res.body);
        assert.ok(pkt.markdown.includes('review.json'), `${lang} prompt must name review.json`);
        assert.ok(pkt.markdown.includes('UTF-8'), `${lang} prompt must specify UTF-8`);
        assert.ok(pkt.markdown.includes('--noproxy "127.0.0.1,localhost"'), `${lang} prompt must bypass HTTP_PROXY for loopback`);
        assert.ok(pkt.markdown.includes('<<<AREACHAIR_REVIEW_JSON_BEGIN/END>>>'), `${lang} prompt must clarify raw JSON without markers for curl`);
      }

      // 2. Mint Session S1 (iclr)
      const s1Res = await rawHttpRequest({
        port,
        method: 'POST',
        reqPath: '/api/host-packet',
        headers: { Host: validHost, 'Content-Type': 'application/json', 'X-AreaChair-Token': token },
        body: JSON.stringify({ venueId: 'iclr', tier: 'fast', lang: 'en', filename: 'p1.tex', text: paper1 }),
      });
      assert.equal(s1Res.statusCode, 200);
      const s1 = JSON.parse(s1Res.body);
      const tok1 = /X-AreaChair-Import-Token:\s*([a-f0-9]+)/.exec(s1.markdown)?.[1];
      assert.ok(tok1);

      const baseReview = (seatId, summaryText) => ({
        agentModel: 'rt-hardening-agent',
        ballots: [
          {
            seatId,
            overallScore: 2,
            confidence: 4,
            dimensions: {
              evidence_grounding: 2, methodological_rigor: 2, statistical_validity: 2, reproducibility: 2,
              scope_venue_fit: 2, novelty_contribution: 2, baseline_fairness: 2, limitations_honesty: 2,
              ethics_compliance: 3, presentation_clarity: 2,
            },
            strengths: ['Grounded in [SEC:2]'],
            weaknesses: [],
            findings: [],
            flipIf: 'No blockers.',
          },
        ],
        acMeta: { summary: summaryText },
      });

      // 3. Cross-venue isolation: scoped-import on S1 (iclr) MUST reject venueId: 'osdi' with 400 VENUE_MISMATCH
      const crossVenue = await rawHttpRequest({
        port,
        method: 'POST',
        reqPath: `/api/host-import?session=${s1.sessionId}&compact=1`,
        headers: { Host: validHost, 'Content-Type': 'application/json', 'X-AreaChair-Import-Token': tok1 },
        body: JSON.stringify({ ...baseReview(s1.seats[0].id, 'ok'), venueId: 'osdi' }),
      });
      assert.equal(crossVenue.statusCode, 400, crossVenue.body);
      assert.equal(JSON.parse(crossVenue.body).code, 'VENUE_MISMATCH');

      // 4. Non-string body.sessionId MUST be rejected with 400 INVALID_SESSION_ID
      const nonStrSid = await rawHttpRequest({
        port,
        method: 'POST',
        reqPath: `/api/host-import?session=${s1.sessionId}&compact=1`,
        headers: { Host: validHost, 'Content-Type': 'application/json', 'X-AreaChair-Import-Token': tok1 },
        body: JSON.stringify({ ...baseReview(s1.seats[0].id, 'ok'), sessionId: 999 }),
      });
      assert.equal(nonStrSid.statusCode, 400, nonStrSid.body);
      assert.equal(JSON.parse(nonStrSid.body).code, 'INVALID_SESSION_ID');

      // 5. UTF-16LE BOM (PowerShell ">" output) + marker-wrapped text + accidental token echo -> succeeds AND redacts token!
      const wrappedText = `<<<AREACHAIR_REVIEW_JSON_BEGIN>>>\n${JSON.stringify(
        baseReview(s1.seats[0].id, `Echoed command token=${tok1} cleanly scrubbed.`),
      )}\n<<<AREACHAIR_REVIEW_JSON_END>>>`;
      const utf16Buf = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(wrappedText, 'utf16le')]);
      const okUtf16 = await rawHttpRequest({
        port,
        method: 'POST',
        reqPath: `/api/host-import?session=${s1.sessionId}&compact=1`,
        headers: { Host: validHost, 'Content-Type': 'application/json', 'X-AreaChair-Import-Token': tok1 },
        body: utf16Buf,
      });
      assert.equal(okUtf16.statusCode, 200, okUtf16.body);
      const latestAfterS1 = JSON.parse((await rawHttpRequest({ port, reqPath: '/api/report/latest', headers: { Host: validHost } })).body);
      assert.equal(latestAfterS1.hasReport, true);
      assert.equal(JSON.stringify(latestAfterS1.report).includes(tok1), false, 'Active session importToken must be scrubbed from stored report');
      assert.ok(latestAfterS1.report.acMetaReview.summary.includes('[REDACTED:SESSION_TOKEN]'));

      // 6. Single-use token replay defense: mint S2 (Paper Two OSDI), then replay consumed tok1 -> MUST return 401 and NOT overwrite!
      const s2Res = await rawHttpRequest({
        port,
        method: 'POST',
        reqPath: '/api/host-packet',
        headers: { Host: validHost, 'Content-Type': 'application/json', 'X-AreaChair-Token': token },
        body: JSON.stringify({ venueId: 'osdi', tier: 'fast', lang: 'en', filename: 'p2.tex', text: paper2 }),
      });
      assert.equal(s2Res.statusCode, 200);
      const s2 = JSON.parse(s2Res.body);
      const tok2 = /X-AreaChair-Import-Token:\s*([a-f0-9]+)/.exec(s2.markdown)?.[1];
      assert.ok(tok2);

      const s2Import = await rawHttpRequest({
        port,
        method: 'POST',
        reqPath: `/api/host-import?session=${s2.sessionId}&compact=1`,
        headers: { Host: validHost, 'Content-Type': 'application/json', 'X-AreaChair-Import-Token': tok2 },
        body: JSON.stringify(baseReview(s2.seats[0].id, 'OSDI review accepted.')),
      });
      assert.equal(s2Import.statusCode, 200, s2Import.body);

      const replayS1 = await rawHttpRequest({
        port,
        method: 'POST',
        reqPath: `/api/host-import?session=${s1.sessionId}&compact=1`,
        headers: { Host: validHost, 'Content-Type': 'application/json', 'X-AreaChair-Import-Token': tok1 },
        body: JSON.stringify(baseReview(s1.seats[0].id, 'Stale replay attempt.')),
      });
      assert.equal(replayS1.statusCode, 401, 'Replaying a consumed scoped importToken must be rejected with 401');

      const latestStillS2 = JSON.parse((await rawHttpRequest({ port, reqPath: '/api/report/latest', headers: { Host: validHost } })).body);
      assert.equal(latestStillS2.report.manuscript.title, 'Paper Two OSDI', 'Stale replay must NOT overwrite Paper Two report');

      // 7. Master UI import switching venue to iclr MUST recompute tier0/deai for iclr (zero split-brain with S2 OSDI)
      const masterSwitch = await rawHttpRequest({
        port,
        method: 'POST',
        reqPath: '/api/host-import',
        headers: { Host: validHost, 'Content-Type': 'application/json', 'X-AreaChair-Token': token },
        body: JSON.stringify({
          sessionId: s2.sessionId,
          venueId: 'iclr',
          review: baseReview('empirical-skeptic', 'Re-evaluated for ICLR.'),
        }),
      });
      assert.equal(masterSwitch.statusCode, 200, masterSwitch.body);
      const sw = JSON.parse(masterSwitch.body);
      assert.equal(sw.venue.id, 'iclr');
      assert.equal(sw.tier0.venueId, 'iclr', 'Tier-0 must recompute for switched venue instead of reusing stale OSDI session.tier0');
      assert.equal(sw.deai.subfield, 'ai-ml', 'De-AI subfield must recompute for switched venue');

      // 8. Unconsumed stale session S3 late push after S4 + after /api/ingest must NOT overwrite /api/report/latest
      const s3 = JSON.parse((await rawHttpRequest({
        port,
        method: 'POST',
        reqPath: '/api/host-packet',
        headers: { Host: validHost, 'Content-Type': 'application/json', 'X-AreaChair-Token': token },
        body: JSON.stringify({ venueId: 'iclr', tier: 'fast', lang: 'en', filename: 'p3.tex', text: paper1 }),
      })).body);
      const tok3 = /X-AreaChair-Import-Token:\s*([a-f0-9]+)/.exec(s3.markdown)?.[1];
      const s4 = JSON.parse((await rawHttpRequest({
        port,
        method: 'POST',
        reqPath: '/api/host-packet',
        headers: { Host: validHost, 'Content-Type': 'application/json', 'X-AreaChair-Token': token },
        body: JSON.stringify({ venueId: 'osdi', tier: 'fast', lang: 'en', filename: 'p4.tex', text: paper2 }),
      })).body);
      const tok4 = /X-AreaChair-Import-Token:\s*([a-f0-9]+)/.exec(s4.markdown)?.[1];

      const s4Push = await rawHttpRequest({
        port,
        method: 'POST',
        reqPath: `/api/host-import?session=${s4.sessionId}&compact=1`,
        headers: { Host: validHost, 'Content-Type': 'application/json', 'X-AreaChair-Import-Token': tok4 },
        body: JSON.stringify(baseReview(s4.seats[0].id, 'Paper Two S4 active review.')),
      });
      assert.equal(s4Push.statusCode, 200);
      assert.equal(JSON.parse(s4Push.body).syncedToStudio, true);

      const staleLateS3 = await rawHttpRequest({
        port,
        method: 'POST',
        reqPath: `/api/host-import?session=${s3.sessionId}&compact=1`,
        headers: { Host: validHost, 'Content-Type': 'application/json', 'X-AreaChair-Import-Token': tok3 },
        body: JSON.stringify(baseReview(s3.seats[0].id, 'Late stale S3 push.')),
      });
      assert.equal(staleLateS3.statusCode, 200);
      assert.equal(JSON.parse(staleLateS3.body).syncedToStudio, false, 'Stale S3 push must report syncedToStudio=false');
      const latestStillS4 = JSON.parse((await rawHttpRequest({ port, reqPath: '/api/report/latest', headers: { Host: validHost } })).body);
      assert.equal(latestStillS4.report.manuscript.title, 'Paper Two OSDI', 'Late stale S3 push must NOT overwrite S4 latest report');

      // 9. After /api/ingest of a brand-new paper, an old unconsumed session push must NOT hijack as current session
      const s5 = JSON.parse((await rawHttpRequest({
        port,
        method: 'POST',
        reqPath: '/api/host-packet',
        headers: { Host: validHost, 'Content-Type': 'application/json', 'X-AreaChair-Token': token },
        body: JSON.stringify({ venueId: 'iclr', tier: 'fast', lang: 'en', filename: 'p5.tex', text: paper1 }),
      })).body);
      const tok5 = /X-AreaChair-Import-Token:\s*([a-f0-9]+)/.exec(s5.markdown)?.[1];
      const newIngest = await rawHttpRequest({
        port,
        method: 'POST',
        reqPath: '/api/ingest',
        headers: { Host: validHost, 'Content-Type': 'application/json', 'X-AreaChair-Token': token },
        body: JSON.stringify({ filename: 'p6.tex', text: paper2 }),
      });
      assert.equal(newIngest.statusCode, 200);

      const postIngestOldPush = await rawHttpRequest({
        port,
        method: 'POST',
        reqPath: `/api/host-import?session=${s5.sessionId}&compact=1`,
        headers: { Host: validHost, 'Content-Type': 'application/json', 'X-AreaChair-Import-Token': tok5 },
        body: JSON.stringify(baseReview(s5.seats[0].id, 'Stale post-ingest S5 push.')),
      });
      assert.equal(postIngestOldPush.statusCode, 200);
      assert.equal(JSON.parse(postIngestOldPush.body).syncedToStudio, false, 'Old session push after /api/ingest must NOT hijack new paper');

      // 10. Linear-time fallback guard (no O(n^2) ReDoS on 160 KB repeated backticks without "{")
      const s6 = JSON.parse((await rawHttpRequest({
        port,
        method: 'POST',
        reqPath: '/api/host-packet',
        headers: { Host: validHost, 'Content-Type': 'application/json', 'X-AreaChair-Token': token },
        body: JSON.stringify({ venueId: 'iclr', tier: 'fast', lang: 'en', filename: 'p7.tex', text: paper1 }),
      })).body);
      const tok6 = /X-AreaChair-Import-Token:\s*([a-f0-9]+)/.exec(s6.markdown)?.[1];
      const t0 = Date.now();
      const redosProbe = await rawHttpRequest({
        port,
        method: 'POST',
        reqPath: `/api/host-import?session=${s6.sessionId}&compact=1`,
        headers: { Host: validHost, 'Content-Type': 'application/json', 'X-AreaChair-Import-Token': tok6 },
        body: '```json\n'.repeat(20_000),
      });
      const elapsedMs = Date.now() - t0;
      assert.equal(redosProbe.statusCode, 400);
      assert.ok(elapsedMs < 500, `Backtick fallback must be linear O(n), took ${elapsedMs}ms`);
    } finally {
      await studio.close();
    }
  });
});
