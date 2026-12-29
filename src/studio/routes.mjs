import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ingestManuscript } from '../core/ingest.mjs';
import { getVenue, loadRegistry } from '../core/registry.mjs';
import { matchVenues } from '../core/venue-matcher.mjs';
import { diffVenues } from '../core/venue-diff.mjs';
import { redactObject, redactSecrets } from '../core/redact.mjs';
import { runTier0Preflight } from '../tier0/preflight.mjs';
import { listApiPresets, listSupportedProviders } from '../council/providers.mjs';
import { detectLocalAgents } from '../council/cli-runners.mjs';
import { buildDossier } from '../council/dossier.mjs';
import { DIMENSIONS_10, selectSeats } from '../council/seats.mjs';
import { evaluateMathGate, evaluateRubberStampHealth, VALID_OVERALL_SCORES } from '../council/math-gate.mjs';
import { detectVerdictContradiction, synthesizeAcMetaReview } from '../council/ac-synthesizer.mjs';
import { runApiRoundtable } from '../roundtable/orchestrator.mjs';
import { lintSubmission } from '../roundtable/protocol.mjs';
import { auditDeAiMethods, scanDeAi } from '../coach/deai-scanner.mjs';
import { buildRewritePlan, verifyRewriteFidelity } from '../coach/deai-protocol.mjs';
import { analyzeStorytelling } from '../coach/story-coach.mjs';
import { buildRevisionPlan } from '../coach/revision-planner.mjs';
import { simulateRebuttal } from '../coach/rebuttal-sim.mjs';
import { getHostPacketLabels, normalizeLang } from '../ui/i18n.js';
import { renderDeAiBadgeSvg, renderReadinessBadgeSvg } from './badge-svg.mjs';
import { exportHtmlReport } from './html-export.mjs';
import { buildSectionExcerpts, listDemoCases, runDemoCase } from './demo-fixtures.mjs';

const MODULE_DIR = path.dirname(fileURLToPath(import.meta.url));
const UI_DIR = path.resolve(MODULE_DIR, '../ui');
const ASSETS_DIR = path.resolve(MODULE_DIR, '../../assets');
const PACKAGE_VERSION = (() => {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.resolve(MODULE_DIR, '../../package.json'), 'utf8'));
    return typeof pkg?.version === 'string' && pkg.version.trim() ? pkg.version.trim() : '0.3.1';
  } catch {
    return '0.3.1';
  }
})();

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

const STATIC_ASSETS = Object.freeze({
  '/': { file: 'index.html', contentType: 'text/html; charset=utf-8' },
  '/index.html': { file: 'index.html', contentType: 'text/html; charset=utf-8' },
  '/app.css': { file: 'app.css', contentType: 'text/css; charset=utf-8' },
  '/i18n.js': { file: 'i18n.js', contentType: 'text/javascript; charset=utf-8' },
  '/app.js': { file: 'app.js', contentType: 'text/javascript; charset=utf-8' },
  '/markdown.js': { file: 'markdown.js', contentType: 'text/javascript; charset=utf-8' },
  '/favicon.svg': { file: 'favicon.svg', dir: ASSETS_DIR, contentType: 'image/svg+xml; charset=utf-8' },
});

function sendJson(res, statusCode, payload) {
  const safe = redactObject(payload);
  const body = JSON.stringify(safe);
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Length', Buffer.byteLength(body, 'utf8'));
  res.end(body);
}

function sendText(res, statusCode, body, contentType, extraHeaders = {}) {
  const buf = Buffer.isBuffer(body) ? body : Buffer.from(String(body ?? ''), 'utf8');
  res.statusCode = statusCode;
  res.setHeader('Content-Type', contentType);
  res.setHeader('Content-Length', buf.length);
  for (const [k, v] of Object.entries(extraHeaders)) {
    res.setHeader(k, v);
  }
  res.end(buf);
}

function sanitizeStringMap(raw, maxEntries = 24, maxValLen = 512) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const out = Object.create(null);
  let count = 0;
  for (const [k, v] of Object.entries(raw)) {
    if (count >= maxEntries) break;
    const key = String(k || '').trim();
    if (!key || FORBIDDEN_KEYS.has(key) || key.length > 64) continue;
    if (typeof v !== 'string') continue;
    const val = v.trim();
    if (!val || val.length > maxValLen) continue;
    out[key] = val;
    count += 1;
  }
  return count > 0 ? out : null;
}

function sanitizeApiConfig(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const out = {};
  if (typeof raw.baseUrl === 'string' && raw.baseUrl.trim()) {
    out.baseUrl = raw.baseUrl.trim().slice(0, 512);
  }
  if (typeof raw.apiKey === 'string' && raw.apiKey.trim()) {
    out.apiKey = raw.apiKey.trim().slice(0, 512);
  }
  const customCliPaths = sanitizeStringMap(raw.customCliPaths);
  if (customCliPaths) {
    out.customCliPaths = customCliPaths;
  }
  return Object.keys(out).length > 0 ? out : null;
}

function scrubExplicitSecret(message, rawSecret) {
  let text = redactSecrets(String(message || ''));
  if (typeof rawSecret === 'string' && rawSecret.length >= 6) {
    text = text.split(rawSecret).join('[REDACTED:API_KEY]');
    const encoded = encodeURIComponent(rawSecret);
    if (encoded !== rawSecret && encoded.length >= 6) {
      text = text.split(encoded).join('[REDACTED:API_KEY]');
    }
  }
  return text;
}

function resolveIngestInput(body) {
  if (!body || typeof body !== 'object') {
    const err = new Error('Request body must be a JSON object.');
    err.statusCode = 400;
    throw err;
  }

  if (body.manuscript && typeof body.manuscript === 'object' && typeof body.manuscript.manuscriptText === 'string') {
    return { alreadyIngested: true, manuscript: body.manuscript };
  }

  if (Array.isArray(body.files) && body.files.length > 0) {
    const fileItems = body.files.map((item, idx) => {
      const filename = String(item?.filename || item?.name || `file-${idx + 1}.tex`);
      if (typeof item?.contentBase64 === 'string' && item.contentBase64.length > 0) {
        return { filename, buffer: Buffer.from(item.contentBase64, 'base64') };
      }
      return { filename, text: String(item?.text ?? item?.content ?? '') };
    });
    return { alreadyIngested: false, manuscript: ingestManuscript(fileItems) };
  }

  const filename = String(body.filename || body.name || 'manuscript.tex');
  const extraFiles = [];
  if (typeof body.bibContent === 'string' && body.bibContent.trim().length > 0) {
    extraFiles.push({ filename: 'refs.bib', text: body.bibContent });
  }
  if (typeof body.logContent === 'string' && body.logContent.trim().length > 0) {
    extraFiles.push({ filename: 'main.log', text: body.logContent });
  }
  if (typeof body.contentBase64 === 'string' && body.contentBase64.length > 0) {
    return {
      alreadyIngested: false,
      manuscript: ingestManuscript({
        filename,
        buffer: Buffer.from(body.contentBase64, 'base64'),
        extraFiles,
      }),
    };
  }
  if (typeof body.text === 'string' && body.text.trim().length > 0) {
    return {
      alreadyIngested: false,
      manuscript: ingestManuscript({
        filename,
        text: body.text,
        extraFiles,
      }),
    };
  }

  const err = new Error('Provide either "manuscript", "files", "contentBase64", or "text".');
  err.statusCode = 400;
  throw err;
}

function enrichManuscriptForUi(manuscript) {
  return {
    ...manuscript,
    sectionExcerpts: buildSectionExcerpts(manuscript),
  };
}

function makeDownloadFilename(prefix, ext) {
  const safePrefix = String(prefix || 'areachair')
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || 'areachair';
  return `${safePrefix}.${ext}`;
}

function isNodeExecutable() {
  return /(?:^|[\\/])node(?:\.exe)?$/i.test(process.execPath || '');
}

function scrubTokenRecursive(value, rawSecret, seen = new WeakMap()) {
  if (!rawSecret || typeof rawSecret !== 'string' || rawSecret.length < 6) return value;
  if (typeof value === 'string') {
    return value.includes(rawSecret) ? value.split(rawSecret).join('[REDACTED:SESSION_TOKEN]') : value;
  }
  if (!value || typeof value !== 'object') return value;
  if (seen.has(value)) return seen.get(value);
  if (Array.isArray(value)) {
    const out = [];
    seen.set(value, out);
    for (const item of value) out.push(scrubTokenRecursive(item, rawSecret, seen));
    return out;
  }
  const out = {};
  seen.set(value, out);
  for (const [k, v] of Object.entries(value)) {
    if (FORBIDDEN_KEYS.has(k)) continue;
    out[k] = scrubTokenRecursive(v, rawSecret, seen);
  }
  return out;
}

function buildLoopbackCurlCommand({ baseUrl, sessionId, importToken, platform = process.platform }) {
  const cleanBase = String(baseUrl || '').trim().replace(/\/+$/, '');
  const safeSession = String(sessionId || '').trim();
  const safeToken = String(importToken || '').trim();
  if (!/^http:\/\/(?:127\.0\.0\.1|localhost):\d{1,5}$/i.test(cleanBase)) {
    throw new Error(`Refused non-loopback Studio URL for curl command: "${cleanBase}"`);
  }
  if (!/^[a-f0-9]{6,64}$/i.test(safeSession)) {
    throw new Error(`Invalid sessionId format for curl command: "${safeSession}"`);
  }
  if (!/^[a-f0-9]{16,128}$/i.test(safeToken)) {
    throw new Error('Invalid importToken format for curl command.');
  }
  const curlBin = platform === 'win32' ? 'curl.exe' : 'curl';
  const dataFlag = platform === 'win32' ? '--data-binary "@review.json"' : '--data-binary @review.json';
  return `${curlBin} -sS --noproxy "127.0.0.1,localhost" -X POST "${cleanBase}/api/host-import?session=${encodeURIComponent(safeSession)}&compact=1" -H "Content-Type: application/json; charset=utf-8" -H "X-AreaChair-Import-Token: ${safeToken}" ${dataFlag}`;
}

function resolveRuntimePushCommand({ baseUrl, sessionId, importToken }) {
  const cliScript = path.resolve(MODULE_DIR, '../../bin/areachair.mjs');
  const launcher = isNodeExecutable()
    ? `node "${cliScript}"`
    : `"${process.execPath}"`;
  return `${launcher} push-review --url "${baseUrl}" --session "${sessionId}" --token "${importToken}" --file "<review.json>"`;
}

function buildHostAgentPacketMarkdown({
  lang,
  manuscript,
  venueSpec,
  tier0,
  deai,
  storyAudit,
  seats,
  dossier,
  sessionId = null,
  importToken = null,
  studioBaseUrl = null,
}) {
  const L = getHostPacketLabels(lang);
  const scale = venueSpec?.reviewForm?.primaryRating;
  const scaleStr = scale
    ? `${scale.name || 'Rating'} [${(scale.scale || []).join(', ')}]`
    : '[-3, -2, -1, +1, +2, +3]';
  const hg = venueSpec?.hardGates || {};
  const limitStr = hg.maxBodyPages
    ? `${hg.maxBodyPages} pages (${hg.pageLimitType || 'body_only'})`
    : hg.maxWords
      ? `${hg.maxWords} words`
      : 'Archival';
  const metrics = manuscript?.metrics || {};
  const pageDesc = metrics.exactPdfPages && metrics.exactPdfPages > (metrics.estimatedBodyPages || 0) + 0.5
    ? `~${metrics.estimatedBodyPages} body pages (${metrics.exactPdfPages} total PDF pages incl. refs/appendix)`
    : `~${metrics.estimatedBodyPages ?? 'n/a'} pages`;

  const culture = venueSpec?.communityCulture || {};
  const cultureSummary = culture.subfieldReviewCulture || venueSpec?.reviewCulture || '';
  const unwrittenNorms = (culture.unwrittenNorms || []).slice(0, 4);
  const fatalTriggers = (culture.fatalRejectionTriggers || venueSpec?.fatalRejectionTriggers || []).slice(0, 5);
  const championTriggers = (culture.championTriggers || venueSpec?.championTriggers || []).slice(0, 5);
  const tier0Top = (tier0?.findings || []).slice(0, 8);
  const deaiTop = (deai?.findings || []).slice(0, 6);

  const seatIdsList = seats.map((s) => s.id);
  const sampleJson = JSON.stringify({
    agentModel: 'host-agent',
    ballots: [
      {
        seatId: seatIdsList[0] || 'empirical-skeptic',
        roleTitle: seats[0]?.roleTitle || 'Empirical & Baseline Skeptic',
        r1Score: -1,
        overallScore: -1,
        confidence: 4,
        primaryRating: scale?.scale?.[Math.floor((scale.scale.length || 2) / 2)] ?? 3.0,
        dimensions: Object.fromEntries(DIMENSIONS_10.map((d) => [d, 2])),
        strengths: ['Concrete strength grounded in [SEC:2]'],
        weaknesses: ['Concrete technical weakness grounded in [SEC:3]'],
        findings: [
          {
            id: 'F1',
            severity: 'P1',
            category: 'empirical_validity',
            route: 'author-required',
            evidenceAnchor: '[SEC:3]',
            summary: 'Concrete defect description',
            remediation: 'Specific experiment or revision that resolves it',
          },
        ],
        flipIf: 'Falsifiable condition that would raise this seat to +1 or +2',
      },
    ],
    roundtable: [
      {
        seatId: seatIdsList[1] || 'methods-rigor',
        phase: 'r2_cross_exam',
        body: 'Cross-examination challenge or concession referencing [SEC:3] and another seat.',
      },
    ],
    acMeta: {
      summary: 'Concise Area Chair synthesis bound strictly to the 6-rule Math Gate.',
      disagreementResolution: 'How seat disagreements were weighted.',
      decisiveWeaknesses: ['[P1] ([SEC:3]) Key blocking concern'],
      whatWouldFlipDecision: ['Exact verifiable fix that flips the decision'],
    },
    storyCoaching: {
      currentStoryArc: [
        { stage: 'hook_problem', anchor: '[SEC:1]', status: 'CLEAR', extractedSummary: 'One-sentence summary of the paper problem hook in the requested output language.' },
        { stage: 'gap_paradox', anchor: '[SEC:2]', status: 'CLEAR', extractedSummary: 'One-sentence summary of the core gap or paradox.' },
        { stage: 'core_mechanism', anchor: '[SEC:3]', status: 'CLEAR', extractedSummary: 'One-sentence summary of the proposed method or insight.' },
        { stage: 'empirical_proof', anchor: '[SEC:4]', status: 'WEAK', extractedSummary: 'One-sentence summary of the headline empirical proof and gaps.' },
        { stage: 'scope_boundaries', anchor: '[SEC:5]', status: 'WEAK', extractedSummary: 'One-sentence summary of limitations and trade-offs.' },
      ],
      storyRewritePlan: [
        {
          priority: 'P1',
          anchor: '[SEC:1]',
          stage: 'core_mechanism',
          currentIssue: 'Concrete storytelling weakness or overclaim.',
          howToRevise: 'Specific narrative edit showing how to reframe.',
          whyItMattersForVenue: 'Why target venue reviewers care about this framing.',
        },
      ],
    },
  }, null, 2);

  const curlCmd = sessionId && importToken && studioBaseUrl
    ? buildLoopbackCurlCommand({ baseUrl: studioBaseUrl, sessionId, importToken })
    : null;
  const pushCmd = sessionId && importToken && studioBaseUrl
    ? resolveRuntimePushCommand({ baseUrl: studioBaseUrl, sessionId, importToken })
    : null;
  const showWinExePsNote = Boolean(pushCmd) && process.platform === 'win32' && !isNodeExecutable();

  const tldrSyncNote = L.tldrSyncNote
    || (curlCmd
      ? 'TL;DR Sync-Back: After completing the review, save ONLY the raw review JSON object to `review.json` and run the single loopback `curl` command in Section 5 (or repeated at the very bottom) to push the report live into AreaChair Studio. If you have no shell access, wrap the JSON in `<<<AREACHAIR_REVIEW_JSON_BEGIN>>> ... <<<AREACHAIR_REVIEW_JSON_END>>>`.'
      : 'TL;DR Sync-Back: After completing the review, emit the review JSON wrapped in `<<<AREACHAIR_REVIEW_JSON_BEGIN>>> ... <<<AREACHAIR_REVIEW_JSON_END>>>` so the user can paste it into AreaChair Studio.');
  const syncCurlTitle = L.syncCurlTitle
    || 'Option A1 (Primary — Universal 1-line loopback push; works in PowerShell, CMD, Bash & macOS/Linux): Save ONLY the raw review JSON object to `review.json`, then run:';
  const syncCliFallbackTitle = L.syncCliFallbackTitle
    || 'Option A2 (Fallback — built-in `push-review` CLI):';
  const secFinalRecap = L.secFinalRecap
    || '7. Final Mandatory Step — Sync Your Review Back Now';
  const finalRecapIntro = L.finalRecapIntro
    || 'You have reached the end of the manuscript envelope. Emit your full review strictly following Sections 4–5, then sync it back into the open AreaChair Studio window using the command below (or output the delimited JSON block if you have no shell access):';

  const cov = dossier?.coverage || null;
  const covSummary = cov
    ? `${cov.mainBodyCoveragePct}% main body (${cov.mainBodySectionCount} main sections, ${cov.appendixSectionCount} appendix sections) | ${cov.totalCoveragePct}% total${cov.truncated ? ' (appendix/references trimmed for budget)' : ''}`
    : 'n/a';

  const lines = [
    `# ${L.title}`,
    '',
    L.intro.replace('{seatCount}', String(seats.length)),
    '',
    `> ${L.outputLangRule}`,
    '',
    `> ${tldrSyncNote}`,
    '',
    `## ${L.secMeta}`,
    `- **${L.metaVenue}**: ${venueSpec.name} — ${venueSpec.fullName} (CORE ${venueSpec.rankings?.core || 'A'}, ${venueSpec.kind})`,
    `- **${L.metaSubfield}**: ${venueSpec.subfieldDisplayName || venueSpec.subfield}`,
    `- **${L.metaScale}**: ${scaleStr}`,
    `- **${L.metaBlinding}**: ${hg.blinding || 'double-blind'} | ${limitStr} | Rebuttal: ${hg.rebuttalModel || 'standard'}`,
    `- **${L.metaTitle}**: ${manuscript.title || manuscript.rootFile || 'Untitled Manuscript'}`,
    `- **${L.metaStats}**: ${pageDesc}, ${metrics.bodyWords ?? 0} body words, ${manuscript.sections?.length || 0} sections, ${metrics.bibEntryCount ?? 0} references`,
    `- **${L.metaCoverage}**: ${covSummary}`,
  ];

  if (cov && (cov.extractionSuspicious || cov.mainBodyCoveragePct < 95)) {
    lines.push(
      '',
      `> **[INCOMPLETE_EXTRACTION_BLOCKER] ${L.incompleteBannerTitle}**`,
      `> ${L.incompleteBannerBody}`,
      ...(cov.extractionWarnings || []).map((w) => `> - ${w}`),
    );
  }

  lines.push(
    '',
    `## ${L.secPreflight}`,
    `- **${L.tier0Verdict}**: ${tier0.verdict} (${tier0.summary?.blockers ?? 0} blockers, ${tier0.summary?.warnings ?? 0} warnings)`,
    `- **${L.deaiVerdict}**: ${deai.overallFlavorIndex ?? 0}/100 (${deai.riskBand})`,
    `- **${L.storyVerdict}**: ${storyAudit.overallNarrativeScore ?? 0}/100 (${storyAudit.readinessBand})`,
  );

  if (tier0Top.length > 0) {
    lines.push('');
    for (const f of tier0Top) {
      lines.push(`  - [${f.severity}] \`${f.code}\` ${f.anchor}: ${f.message}`);
    }
  }
  if (deaiTop.length > 0) {
    lines.push('');
    for (const f of deaiTop) {
      lines.push(`  - [De-AI ${f.severity}] \`${f.signalId}\` ${f.anchor}: ${f.whyReviewersNotice}`);
    }
  }

  lines.push('', `## ${L.secNorms}`);
  if (cultureSummary) {
    lines.push(cultureSummary, '');
  }
  if (unwrittenNorms.length > 0) {
    for (const n of unwrittenNorms) lines.push(`- ${n}`);
    lines.push('');
  }
  if (fatalTriggers.length > 0) {
    lines.push(`**${L.normsFatal}:**`);
    for (const t of fatalTriggers) lines.push(`- ${t}`);
    lines.push('');
  }
  if (championTriggers.length > 0) {
    lines.push(`**${L.normsChampion}:**`);
    for (const t of championTriggers) lines.push(`- ${t}`);
    lines.push('');
  }

  lines.push(`## ${L.secSeats}`);
  for (let i = 0; i < seats.length; i += 1) {
    const s = seats[i];
    lines.push(`${i + 1}. **${s.roleTitle}** (\`${s.id}\`, focus: ${(s.focusDimensions || []).join(', ')}) — ${s.epistemology}`);
  }
  lines.push(
    '',
    L.seatRule0,
    L.seatRule1,
    L.seatRule2,
    L.seatRule3,
    L.seatRule4,
    '',
    `## ${L.secSyncBack}`,
    L.syncIntro,
    '',
  );

  if (curlCmd) {
    lines.push(
      `**${syncCurlTitle}**`,
      '```bash',
      curlCmd,
      '```',
      '',
    );
  }

  if (pushCmd) {
    lines.push(
      `**${syncCliFallbackTitle}**`,
      '```bash',
      pushCmd,
      '```',
      ...(showWinExePsNote
        ? ['*(PowerShell note: prefix the quoted `.exe` path with `& ` when executing directly in PowerShell.)*']
        : []),
      '',
    );
  }

  lines.push(
    `**${L.syncPasteTitle}**`,
    '```json',
    '<<<AREACHAIR_REVIEW_JSON_BEGIN>>>',
    sampleJson,
    '<<<AREACHAIR_REVIEW_JSON_END>>>',
    '```',
    '',
    `## ${L.secManuscript}`,
    '',
    dossier.envelopedText || dossier.text || manuscript.manuscriptText || '',
    '',
    `## ${secFinalRecap}`,
    '',
    finalRecapIntro,
    '',
  );

  if (curlCmd) {
    lines.push(
      '```bash',
      curlCmd,
      '```',
      '',
    );
  }

  lines.push(
    'Fallback (no shell / web chat / blocked loopback):',
    '```text',
    '<<<AREACHAIR_REVIEW_JSON_BEGIN>>>',
    '<full review JSON matching Section 5 schema>',
    '<<<AREACHAIR_REVIEW_JSON_END>>>',
    '```',
    '',
  );

  return lines.join('\n');
}

function stripProtoRecursive(value) {
  if (Array.isArray(value)) {
    return value.map(stripProtoRecursive);
  }
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (FORBIDDEN_KEYS.has(k)) continue;
      out[k] = stripProtoRecursive(v);
    }
    return out;
  }
  return value;
}

function extractReviewJsonPayload(rawInput) {
  if (rawInput && typeof rawInput === 'object' && !Array.isArray(rawInput)) {
    return stripProtoRecursive(rawInput);
  }
  const text = String(rawInput || '').trim();
  if (!text) {
    const err = new Error('Empty review import payload. Paste the Agent JSON block or pass a review JSON object.');
    err.statusCode = 400;
    err.code = 'EMPTY_IMPORT_PAYLOAD';
    throw err;
  }

  const candidates = [];
  const markerMatch = /<<<AREACHAIR_REVIEW_JSON_BEGIN>>>([\s\S]*?)<<<AREACHAIR_REVIEW_JSON_END>>>/.exec(text);
  if (markerMatch && markerMatch[1]) {
    candidates.push(markerMatch[1].trim());
  }

  const fenceRe = /```(?:json)?\s*([\s\S]*?)```/gi;
  let fm;
  while ((fm = fenceRe.exec(text)) !== null) {
    const inside = fm[1].trim()
      .replace(/^<<<AREACHAIR_REVIEW_JSON_BEGIN>>>\s*/, '')
      .replace(/\s*<<<AREACHAIR_REVIEW_JSON_END>>>$/, '')
      .trim();
    if (inside.startsWith('{')) candidates.push(inside);
  }

  const firstBrace = text.indexOf('{');
  const lastBrace = text.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    candidates.push(text.slice(firstBrace, lastBrace + 1));
  }

  for (const raw of candidates) {
    const strippedBom = raw.replace(/^\uFEFF/, '').trim();
    const attempts = [strippedBom, strippedBom.replace(/,\s*([}\]])/g, '$1')];
    for (const candidateStr of attempts) {
      try {
        const parsed = JSON.parse(candidateStr);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          return stripProtoRecursive(parsed);
        }
      } catch {
        // Try fallback or next candidate
      }
    }
  }

  const err = new Error('Could not parse a valid JSON review object. Ensure your Agent output includes a JSON block with "ballots".');
  err.statusCode = 400;
  err.code = 'INVALID_IMPORT_JSON';
  throw err;
}

function normalizeImportedScore(rawScore) {
  const n = Number(rawScore);
  if (Number.isInteger(n) && VALID_OVERALL_SCORES.includes(n)) return n;
  return rawScore;
}

function normalizeImportedBallot(raw, idx, expectedSeats, venueSpec, agentModel) {
  const seatMeta = expectedSeats.find((s) => s.id === raw?.seatId) || expectedSeats[idx] || null;
  const seatId = String(raw?.seatId || seatMeta?.id || `seat-${idx + 1}`).trim();
  const roleTitle = String(raw?.roleTitle || seatMeta?.roleTitle || seatId).trim();
  const mb = (raw?.mathGateBallot && typeof raw.mathGateBallot === 'object') ? raw.mathGateBallot : raw;

  const overallScore = normalizeImportedScore(mb?.overallScore);
  const r1ScoreRaw = raw?.r1Score !== undefined ? normalizeImportedScore(raw.r1Score) : overallScore;
  const rawConf = mb?.confidence;
  const confFinite = rawConf !== null && rawConf !== undefined && rawConf !== '' && typeof rawConf !== 'boolean' && Number.isFinite(Number(rawConf));
  const confidence = confFinite
    ? Math.max(1, Math.min(5, Math.round(Number(rawConf))))
    : 3;

  const rawDims = (mb?.dimensions && typeof mb.dimensions === 'object') ? mb.dimensions : {};
  const dimensions = {};
  for (const dim of DIMENSIONS_10) {
    const val = rawDims[dim];
    const dimFinite = val !== null && val !== undefined && val !== '' && typeof val !== 'boolean' && Number.isFinite(Number(val));
    dimensions[dim] = dimFinite ? Math.max(0, Math.min(3, Math.round(Number(val)))) : 2;
  }

  const rawFindings = Array.isArray(mb?.findings) ? mb.findings : [];
  const findings = rawFindings.map((f, fIdx) => {
    const sev = String(f?.severity || 'P2').trim().toUpperCase();
    const safeSev = ['P0', 'P1', 'P2'].includes(sev) ? sev : 'P2';
    const anchor = typeof f?.evidenceAnchor === 'string' && f.evidenceAnchor.trim()
      ? f.evidenceAnchor.trim()
      : (typeof f?.anchor === 'string' && f.anchor.trim() ? f.anchor.trim() : '[SEC:1]');
    const route = ['author-required', 'valid-fixable', 'storytelling-upgrade', 'deai-calibration'].includes(String(f?.route || ''))
      ? String(f.route)
      : (safeSev === 'P0' || safeSev === 'P1' ? 'author-required' : 'valid-fixable');
    return {
      id: String(f?.id || `${seatId}-F${fIdx + 1}`),
      severity: safeSev,
      category: String(f?.category || 'soundness'),
      route,
      evidenceAnchor: anchor,
      summary: String(f?.summary || f?.issue || f?.message || 'Technical concern raised by host-agent reviewer.'),
      remediation: String(f?.remediation || f?.howToFix || 'Address this concern with concrete evidence or text revision.'),
      resolved: Boolean(f?.resolved),
    };
  });

  const strengths = Array.isArray(raw?.venueNative?.sections?.Strengths)
    ? raw.venueNative.sections.Strengths.map(String)
    : Array.isArray(raw?.strengths)
      ? raw.strengths.map(String)
      : [];
  const weaknesses = Array.isArray(raw?.venueNative?.sections?.Weaknesses)
    ? raw.venueNative.sections.Weaknesses.map(String)
    : Array.isArray(raw?.weaknesses)
      ? raw.weaknesses.map(String)
      : findings
          .filter((f) => !f.resolved)
          .map((f) => `[${f.severity}] (${f.evidenceAnchor}) ${f.summary}`);
  const summaryText = String(raw?.venueNative?.sections?.Summary || raw?.summary || '');

  const rawSub = (raw?.venueNative?.subscores && typeof raw.venueNative.subscores === 'object')
    ? raw.venueNative.subscores
    : ((raw?.subscores && typeof raw.subscores === 'object') ? raw.subscores : null);
  let subscores = undefined;
  if (rawSub) {
    const cleanSub = {};
    for (const [sk, sv] of Object.entries(rawSub)) {
      if (FORBIDDEN_KEYS.has(sk)) continue;
      if (sv !== null && sv !== undefined && sv !== '' && typeof sv !== 'boolean' && Number.isFinite(Number(sv))) {
        cleanSub[sk] = Number(sv);
      }
    }
    if (Object.keys(cleanSub).length > 0) subscores = cleanSub;
  }

  const scaleArr = venueSpec?.reviewForm?.primaryRating?.scale;
  let primaryRating = raw?.venueNative?.primaryRating ?? raw?.primaryRating ?? null;
  if (primaryRating === null && Array.isArray(scaleArr) && scaleArr.length > 0 && Number.isInteger(overallScore)) {
    const normIdx = Math.max(0, Math.min(scaleArr.length - 1, Math.round(((overallScore + 3) / 6) * (scaleArr.length - 1))));
    primaryRating = scaleArr[normIdx];
  }

  const baseBallot = {
    seatId,
    roleTitle,
    model: String(raw?.model || agentModel || 'host-agent'),
    venueNative: {
      primaryRating,
      confidence,
      ...(subscores ? { subscores } : {}),
      sections: {
        Summary: summaryText,
        Strengths: strengths,
        Weaknesses: weaknesses,
      },
    },
    mathGateBallot: {
      overallScore,
      confidence,
      dimensions,
      findings,
      flipIf: String(mb?.flipIf || raw?.flipIf || 'Provide concrete experimental or analytical resolution for the cited defects.'),
    },
  };

  let r1PrimaryRating = raw?.r1PrimaryRating ?? primaryRating;
  if (raw?.r1PrimaryRating === undefined && r1ScoreRaw !== overallScore && Array.isArray(scaleArr) && scaleArr.length > 0 && Number.isInteger(r1ScoreRaw)) {
    const r1Idx = Math.max(0, Math.min(scaleArr.length - 1, Math.round(((r1ScoreRaw + 3) / 6) * (scaleArr.length - 1))));
    r1PrimaryRating = scaleArr[r1Idx];
  }

  const r1Ballot = {
    ...baseBallot,
    venueNative: {
      ...baseBallot.venueNative,
      primaryRating: r1PrimaryRating,
    },
    mathGateBallot: {
      ...baseBallot.mathGateBallot,
      overallScore: r1ScoreRaw,
    },
  };

  return { r1Ballot, r3Ballot: baseBallot, flipped: Number.isInteger(r1ScoreRaw) && Number.isInteger(overallScore) && r1ScoreRaw !== overallScore, flipReason: String(raw?.flipReason || '') };
}

function buildImportedReport({
  parsedPayload,
  session,
  manuscript,
  venueSpec,
  venueMatches,
  tier0,
  deai,
  deaiRewritePlan,
  storyAudit,
  dossier,
}) {
  const rawBallots = Array.isArray(parsedPayload.ballots)
    ? parsedPayload.ballots
    : (Array.isArray(parsedPayload.r3FinalBallots)
      ? parsedPayload.r3FinalBallots
      : (Array.isArray(parsedPayload.r1BlindBallots) ? parsedPayload.r1BlindBallots : []));

  if (rawBallots.length === 0) {
    const err = new Error('Imported review JSON must contain a non-empty "ballots" array.');
    err.statusCode = 400;
    err.code = 'MISSING_BALLOTS';
    throw err;
  }

  const expectedSeats = session?.seats || selectSeats(venueSpec, 'standard');
  const agentModel = String(parsedPayload.agentModel || parsedPayload.model || 'host-agent').trim();
  const normalized = rawBallots.map((b, idx) => normalizeImportedBallot(b, idx, expectedSeats, venueSpec, agentModel));
  const r1BlindBallots = normalized.map((n) => n.r1Ballot);
  const r3FinalBallots = normalized.map((n) => n.r3Ballot);

  // Run AreaChair's REAL un-overridable deterministic Mathematical Gate (including Reviewer Quality & Calibration)!
  const validAnchors = Array.isArray(dossier?.anchorIndex) && dossier.anchorIndex.length > 0
    ? dossier.anchorIndex
    : undefined;
  const mathGate = evaluateMathGate(r3FinalBallots, venueSpec, { validAnchors });

  // Build transparent Roundtable Trace + cryptographic R1 seal + live Kill Cam audit
  const events = [];
  let seq = 0;
  for (const b1 of r1BlindBallots) {
    seq += 1;
    events.push({
      seq,
      type: 'submission',
      phase: 'r1_blind',
      seatId: b1.seatId,
      ballot: structuredClone(b1),
      ts: new Date().toISOString(),
    });
  }

  const sealSha256 = crypto
    .createHash('sha256')
    .update(JSON.stringify(r1BlindBallots), 'utf8')
    .digest('hex');

  seq += 1;
  events.push({
    seq,
    type: 'r1_sealed',
    phase: 'r1_blind',
    seatCount: r1BlindBallots.length,
    sealSha256,
    ts: new Date().toISOString(),
  });

  let killCamStrikes = 0;
  const rawRoundtable = Array.isArray(parsedPayload.roundtable) ? parsedPayload.roundtable : [];
  for (const turn of rawRoundtable.slice(0, 32)) {
    if (!turn || typeof turn !== 'object') continue;
    seq += 1;
    const turnPhase = String(turn.phase || 'r2_cross_exam');
    const turnSeat = String(turn.seatId || 'panel');
    const turnBody = String(turn.body || turn.message || '');
    const lintRes = lintSubmission(turnBody, {
      phase: turnPhase,
      validAnchors: validAnchors || [],
    });
    if (lintRes.blocked) {
      killCamStrikes += 1;
      events.push({
        seq,
        type: 'gate_blocked',
        phase: turnPhase,
        seatId: turnSeat,
        body: turnBody,
        killCam: {
          gates: lintRes.gates || [],
          attemptedText: turnBody,
        },
        violations: lintRes.violations || [],
        aiSlopAudit: lintRes.aiSlopAudit || null,
        ts: new Date().toISOString(),
      });
    } else {
      events.push({
        seq,
        type: 'submission',
        phase: turnPhase,
        seatId: turnSeat,
        body: turnBody,
        verifiedQuotes: lintRes.verifiedQuotes || [],
        aiSlopAudit: lintRes.aiSlopAudit || null,
        ts: new Date().toISOString(),
      });
    }
  }

  const positionFlips = [];
  for (const item of normalized) {
    if (!item.flipped) continue;
    seq += 1;
    const flip = {
      seatId: item.r3Ballot.seatId,
      fromScore: item.r1Ballot.mathGateBallot.overallScore,
      toScore: item.r3Ballot.mathGateBallot.overallScore,
      triggerSeq: Math.max(1, seq - 1),
      triggerReason: item.flipReason || 'Updated stance after roundtable evidence check.',
    };
    positionFlips.push(flip);
    events.push({
      seq,
      type: 'position_flipped',
      phase: 'r3_verdict',
      seatId: flip.seatId,
      positionFlip: { ...flip },
      ts: new Date().toISOString(),
    });
  }

  const roundtableTrace = {
    mode: 'host-agent-import',
    eventsCount: events.length,
    killCamStrikes,
    positionFlips,
    events,
  };

  // Build deterministic AC baseline, then carefully merge Agent's acMeta WITH anti-override guard!
  const deterministicAc = synthesizeAcMetaReview({
    ballots: r3FinalBallots,
    mathGate,
    roundtableTrace,
    venueSpec,
    dossier,
    model: 'mock/deterministic',
    dryRun: true,
  });

  return Promise.resolve(deterministicAc).then((baseAc) => {
    const incomingAc = parsedPayload.acMeta && typeof parsedPayload.acMeta === 'object' ? parsedPayload.acMeta : null;
    let acMetaReview = { ...baseAc };
    if (incomingAc) {
      const combinedProse = [incomingAc.summary, incomingAc.disagreementResolution]
        .filter((s) => typeof s === 'string' && s.trim().length > 0)
        .join('\n');
      const contradiction = detectVerdictContradiction(incomingAc.proposedVerdict, combinedProse, mathGate.verdict);
      if (contradiction.contradicted) {
        acMetaReview = {
          ...baseAc,
          summary: `[MATH-GATE OVERRIDE BLOCKED] Binding verdict remains ${mathGate.verdict} (${mathGate.venueNativeDecision}). ${baseAc.summary}`,
          acOverrideAttemptBlocked: true,
          blockedOverrideDetail: contradiction.reason,
          synthesisMode: 'host_import_override_blocked',
        };
      } else {
        acMetaReview = {
          ...baseAc,
          summary: typeof incomingAc.summary === 'string' && incomingAc.summary.trim() ? incomingAc.summary.trim() : baseAc.summary,
          disagreementResolution: typeof incomingAc.disagreementResolution === 'string' && incomingAc.disagreementResolution.trim()
            ? incomingAc.disagreementResolution.trim()
            : baseAc.disagreementResolution,
          decisiveWeaknesses: Array.isArray(incomingAc.decisiveWeaknesses) && incomingAc.decisiveWeaknesses.length > 0
            ? incomingAc.decisiveWeaknesses.map(String)
            : baseAc.decisiveWeaknesses,
          whatWouldFlipDecision: Array.isArray(incomingAc.whatWouldFlipDecision) && incomingAc.whatWouldFlipDecision.length > 0
            ? incomingAc.whatWouldFlipDecision.map(String)
            : baseAc.whatWouldFlipDecision,
          synthesisMode: 'host_agent_bound',
        };
      }
    }

    const baseStoryAudit = analyzeStorytelling(manuscript, venueSpec, { ballots: r3FinalBallots });
    const incomingStory = parsedPayload.storyCoaching && typeof parsedPayload.storyCoaching === 'object'
      ? parsedPayload.storyCoaching
      : null;
    const validStages = new Set(['hook_problem', 'gap_paradox', 'core_mechanism', 'empirical_proof', 'scope_boundaries']);
    const validArcStatuses = new Set(['CLEAR', 'WEAK', 'MISSING']);
    let updatedStoryAudit = baseStoryAudit;
    if (incomingStory) {
      const mergedArc = Array.isArray(incomingStory.currentStoryArc) && incomingStory.currentStoryArc.length >= 3
        ? incomingStory.currentStoryArc
            .filter((s) => s && typeof s === 'object' && validStages.has(String(s.stage || '')))
            .map((s) => ({
              stage: String(s.stage),
              anchor: String(s.anchor || '[SEC:1]').trim() || '[SEC:1]',
              extractedSummary: String(s.extractedSummary || s.summary || '').trim(),
              status: validArcStatuses.has(String(s.status || '').toUpperCase()) ? String(s.status).toUpperCase() : 'CLEAR',
            }))
            .filter((s) => s.extractedSummary.length > 0)
        : null;
      const mergedPlan = Array.isArray(incomingStory.storyRewritePlan) && incomingStory.storyRewritePlan.length > 0
        ? incomingStory.storyRewritePlan
            .filter((p) => p && typeof p === 'object')
            .map((p) => ({
              priority: String(p.priority || 'P1').toUpperCase() === 'P2' ? 'P2' : 'P1',
              anchor: String(p.anchor || '[SEC:1]').trim() || '[SEC:1]',
              stage: validStages.has(String(p.stage || '')) ? String(p.stage) : 'core_mechanism',
              currentIssue: String(p.currentIssue || '').trim(),
              howToRevise: String(p.howToRevise || '').trim(),
              whyItMattersForVenue: String(p.whyItMattersForVenue || '').trim(),
            }))
            .filter((p) => p.currentIssue && p.howToRevise)
        : null;
      updatedStoryAudit = {
        ...baseStoryAudit,
        ...(mergedArc && mergedArc.length >= 3 ? { currentStoryArc: mergedArc } : {}),
        ...(mergedPlan && mergedPlan.length > 0 ? { storyRewritePlan: mergedPlan } : {}),
        storyCoachingSource: 'host_agent',
      };
    }

    const revisionPlan = buildRevisionPlan({
      venueSpec,
      tier0,
      deai,
      ballots: r3FinalBallots,
      mathGate,
      roundtableTrace,
      storyAudit: updatedStoryAudit,
    });

    const rubberStampHealth = evaluateRubberStampHealth([{ verdict: mathGate.verdict }]);

    return {
      schemaVersion: '1.0.0',
      runId: `host-${crypto.randomBytes(6).toString('hex')}`,
      status: 'COMPLETED',
      source: 'host-agent-import',
      model: agentModel,
      venue: {
        id: venueSpec.id,
        name: venueSpec.name,
        fullName: venueSpec.fullName,
        subfield: venueSpec.subfield,
        kind: venueSpec.kind,
      },
      venueSpec,
      venueMatches,
      manuscript,
      dossier,
      tier0,
      readinessSignals: tier0?.readinessSignals || null,
      deai,
      deaiRewritePlan,
      storyAudit: updatedStoryAudit,
      r1BlindBallots,
      r3FinalBallots,
      mathGate,
      acMetaReview,
      roundtableTrace,
      revisionPlan,
      rubberStampHealth,
      seal: {
        r1Sealed: true,
        sealSha256,
        seatCount: r1BlindBallots.length,
      },
      budget: {
        totalInputTokens: 0,
        totalOutputTokens: 0,
        actualCostUsd: 0,
        mode: 'host-agent-zero-key',
      },
      completedAt: new Date().toISOString(),
    };
  });
}

function formatApiPresetsForStudio() {
  return (listApiPresets() || []).map((preset) => ({
    ...preset,
    name: preset.name || preset.label || preset.id,
    label: preset.label || preset.name || preset.id,
    kind: preset.kind || preset.protocol || 'openai-compatible',
  }));
}

export function createStudioRouter({
  defaultDemoCase = 'ml-iclr',
  sseHub = null,
  rootDir = undefined,
  getBaseUrl = null,
} = {}) {
  const sessionState = {
    lastReport: null,
    lastManuscript: null,
    activeHostSessionId: null,
    pendingHostSessions: new Map(),
  };

  const MAX_PENDING_SESSIONS = 16;
  const HOST_SESSION_TTL_MS = 2 * 60 * 60 * 1000; // 2 hours

  function pruneExpiredHostSessions(now = Date.now()) {
    for (const [sid, sess] of sessionState.pendingHostSessions.entries()) {
      const age = now - Number(sess?.createdAtMs || 0);
      if (!Number.isFinite(age) || age > HOST_SESSION_TTL_MS) {
        sessionState.pendingHostSessions.delete(sid);
        if (sessionState.activeHostSessionId === sid) {
          sessionState.activeHostSessionId = null;
        }
      }
    }
  }

  function timingSafeEqualStr(a, b) {
    if (typeof a !== 'string' || typeof b !== 'string') return false;
    const ba = Buffer.from(a, 'utf8');
    const bb = Buffer.from(b, 'utf8');
    if (ba.length !== bb.length) return false;
    return crypto.timingSafeEqual(ba, bb);
  }

  function hasImportToken(supplied) {
    if (typeof supplied !== 'string' || !supplied) return false;
    pruneExpiredHostSessions();
    for (const sess of sessionState.pendingHostSessions.values()) {
      if (sess.consumedAt) continue;
      if (timingSafeEqualStr(sess.importToken, supplied)) return true;
    }
    return false;
  }

  const broadcast = (event, data) => {
    if (sseHub && typeof sseHub.broadcast === 'function') {
      sseHub.broadcast(event, redactObject(data));
    }
  };

  async function handleStudioRoute(req, res, { pathname, searchParams, jsonBody, authMode = 'master', suppliedImportToken = null }) {
    const method = String(req.method || 'GET').toUpperCase();

    // Static UI assets (strict allowlist)
    if (method === 'GET' && Object.prototype.hasOwnProperty.call(STATIC_ASSETS, pathname)) {
      const asset = STATIC_ASSETS[pathname];
      const fullPath = path.join(asset.dir || UI_DIR, asset.file);
      try {
        const content = fs.readFileSync(fullPath);
        sendText(res, 200, content, asset.contentType, {
          'Cache-Control': 'no-store, no-cache, must-revalidate',
          Pragma: 'no-cache',
        });
      } catch {
        sendJson(res, 404, { error: `UI asset not found: ${asset.file}`, code: 'ASSET_NOT_FOUND' });
      }
      return;
    }

    // SSE live deliberation stream
    if (method === 'GET' && pathname === '/api/stream') {
      if (!sseHub || typeof sseHub.subscribe !== 'function') {
        sendJson(res, 503, { error: 'SSE hub unavailable', code: 'SSE_UNAVAILABLE' });
        return;
      }
      sseHub.subscribe(req, res);
      return;
    }

    // GET /api/report/latest (allows open Studio window to pull latest pushed/imported review on SSE ping)
    if (method === 'GET' && pathname === '/api/report/latest') {
      sendJson(res, 200, {
        schemaVersion: '1.0.0',
        hasReport: Boolean(sessionState.lastReport),
        report: sessionState.lastReport || null,
      });
      return;
    }

    // GET /api/health
    if (method === 'GET' && pathname === '/api/health') {
      const reg = loadRegistry(rootDir);
      sendJson(res, 200, {
        ok: true,
        schemaVersion: '1.0.0',
        name: 'AreaChair Editorial Review Studio',
        version: PACKAGE_VERSION,
        nodeVersion: process.version,
        venueCount: reg.venueList.length,
        subfieldCount: reg.souls.size,
        publisherCount: reg.publishers.size,
        defaultDemoCase,
        demoCases: listDemoCases(),
        providers: listSupportedProviders(),
      });
      return;
    }

    // GET /api/agents
    if (method === 'GET' && pathname === '/api/agents') {
      try {
        const detected = await detectLocalAgents();
        sendJson(res, 200, {
          schemaVersion: '1.0.0',
          agents: detected?.agents || [],
          ollamaModels: detected?.ollamaModels || [],
          availableCount: detected?.availableCount ?? 0,
          detectedAt: detected?.detectedAt || new Date().toISOString(),
          apiPresets: formatApiPresetsForStudio(),
        });
      } catch (err) {
        sendJson(res, 500, {
          error: redactSecrets(err?.message || 'Failed to detect local agents'),
          code: 'AGENT_DETECT_FAILED',
        });
      }
      return;
    }

    // POST /api/agents/probe (token-protected)
    if (method === 'POST' && pathname === '/api/agents/probe') {
      try {
        const customPaths = sanitizeStringMap(jsonBody?.customPaths) || {};
        const detected = await detectLocalAgents({ customPaths });
        broadcast('agents_probed', {
          availableCount: detected?.availableCount ?? 0,
          ollamaCount: (detected?.ollamaModels || []).length,
        });
        sendJson(res, 200, {
          schemaVersion: '1.0.0',
          agents: detected?.agents || [],
          ollamaModels: detected?.ollamaModels || [],
          availableCount: detected?.availableCount ?? 0,
          detectedAt: detected?.detectedAt || new Date().toISOString(),
          apiPresets: formatApiPresetsForStudio(),
        });
      } catch (err) {
        const isPathErr = /PATH|UNSAFE|INVALID/i.test(String(err?.code || ''));
        sendJson(res, err?.statusCode || (isPathErr ? 400 : 500), {
          error: redactSecrets(err?.message || 'Failed to probe local agents'),
          code: err?.code || 'AGENT_PROBE_FAILED',
        });
      }
      return;
    }

    // GET /api/venues
    if (method === 'GET' && pathname === '/api/venues') {
      const reg = loadRegistry(rootDir);
      const subfields = [...reg.souls.values()].map((s) => ({
        subfieldId: s.subfieldId,
        displayName: s.displayName,
        defaultStylometrySubfield: s.defaultStylometrySubfield || null,
        reviewCulture: s.reviewCulture || '',
        defaultUnwrittenNorms: s.defaultUnwrittenNorms || [],
        defaultFatalRejectionTriggers: s.defaultFatalRejectionTriggers || [],
        defaultChampionTriggers: s.defaultChampionTriggers || [],
        defaultStorytellingArc: s.defaultStorytellingArc || {},
      }));
      sendJson(res, 200, {
        schemaVersion: '1.0.0',
        venueCount: reg.venueList.length,
        subfieldCount: subfields.length,
        subfields,
        venues: reg.venueList,
      });
      return;
    }

    // GET /api/deai/methods
    if (method === 'GET' && pathname === '/api/deai/methods') {
      const tier = searchParams.get('tier') || undefined;
      const query = searchParams.get('q') || searchParams.get('query') || undefined;
      const result = auditDeAiMethods({ tier, query });
      sendJson(res, 200, result);
      return;
    }

    // GET /api/demo/:caseId
    if (method === 'GET' && pathname.startsWith('/api/demo/')) {
      let decodedCase;
      try {
        decodedCase = decodeURIComponent(pathname.slice('/api/demo/'.length)).trim();
      } catch {
        sendJson(res, 400, { error: 'Malformed URL encoding in demo case identifier.', code: 'INVALID_URI_ENCODING' });
        return;
      }
      const caseId = decodedCase || defaultDemoCase;
      try {
        const result = await runDemoCase(caseId, {
          rootDir,
          onProgress: (evType, payload) => broadcast(evType, payload),
        });
        sessionState.lastReport = result;
        sessionState.lastManuscript = result.manuscript || null;
        sendJson(res, 200, result);
      } catch (err) {
        const status = err?.code === 'DEMO_CASE_NOT_FOUND' ? 404 : 500;
        sendJson(res, status, {
          error: redactSecrets(err?.message || 'Demo run failed'),
          code: err?.code || 'DEMO_FAILED',
        });
      }
      return;
    }

    // POST /api/ingest
    if (method === 'POST' && pathname === '/api/ingest') {
      try {
        const { manuscript } = resolveIngestInput(jsonBody);
        const matches = matchVenues(manuscript, {
          top: Number(jsonBody.top) || 10,
          kind: jsonBody.kind || 'all',
          subfield: jsonBody.subfield || 'all',
          rootDir,
        });
        const uiManuscript = enrichManuscriptForUi(manuscript);
        sessionState.lastManuscript = uiManuscript;
        sessionState.activeHostSessionId = null;
        broadcast('ingest_complete', {
          title: manuscript.title,
          sourceFormat: manuscript.sourceFormat,
          bodyWords: manuscript.metrics.bodyWords,
          topVenue: matches.matches[0]?.venueId || null,
        });
        sendJson(res, 200, {
          schemaVersion: '1.0.0',
          manuscript: uiManuscript,
          venueMatches: matches,
        });
      } catch (err) {
        sendJson(res, err?.statusCode || 400, {
          error: redactSecrets(err?.message || 'Ingestion failed'),
          code: err?.code || 'INGEST_FAILED',
        });
      }
      return;
    }

    // POST /api/check
    if (method === 'POST' && pathname === '/api/check') {
      try {
        const { manuscript } = resolveIngestInput(jsonBody);
        const venueMatches = matchVenues(manuscript, { top: 8, rootDir });
        const requestedVenueId = jsonBody.venueId || venueMatches.matches[0]?.venueId || 'iclr';
        const venueSpec = getVenue(requestedVenueId, rootDir);
        if (!venueSpec) {
          sendJson(res, 404, { error: `Unknown venue "${requestedVenueId}"`, code: 'VENUE_NOT_FOUND' });
          return;
        }
        const tier0 = await runTier0Preflight(manuscript, venueSpec, {
          verifyCitations: Boolean(jsonBody.verifyCitations),
          extension: Boolean(jsonBody.extension),
        });
        const deai = scanDeAi(manuscript, {
          subfield: jsonBody.subfield || venueSpec.subfield,
          venueSpec,
        });
        const deaiRewritePlan = buildRewritePlan(deai, venueSpec);
        const storyAudit = analyzeStorytelling(manuscript, venueSpec);
        const uiManuscript = enrichManuscriptForUi(manuscript);
        sessionState.lastManuscript = uiManuscript;

        broadcast('check_complete', {
          venueId: venueSpec.id,
          tier0Verdict: tier0.verdict,
          deaiFlavorIndex: deai.overallFlavorIndex,
          storyScore: storyAudit.overallNarrativeScore,
        });

        sendJson(res, 200, {
          schemaVersion: '1.0.0',
          venueId: venueSpec.id,
          venueSpec,
          manuscript: uiManuscript,
          venueMatches,
          tier0,
          readinessSignals: tier0?.readinessSignals || null,
          deai,
          deaiRewritePlan,
          storyAudit,
        });
      } catch (err) {
        sendJson(res, err?.statusCode || 400, {
          error: redactSecrets(err?.message || 'Preflight check failed'),
          code: err?.code || 'CHECK_FAILED',
        });
      }
      return;
    }

    // POST /api/host-packet (token-protected $0 zero-key prompt packet generator)
    if (method === 'POST' && pathname === '/api/host-packet') {
      try {
        const { manuscript } = resolveIngestInput(jsonBody);
        const venueMatches = matchVenues(manuscript, { top: 8, rootDir });
        const requestedVenueId = jsonBody.venueId || venueMatches.matches[0]?.venueId || 'iclr';
        const venueSpec = getVenue(requestedVenueId, rootDir);
        if (!venueSpec) {
          sendJson(res, 404, { error: `Unknown venue "${requestedVenueId}"`, code: 'VENUE_NOT_FOUND' });
          return;
        }
        const tier = String(jsonBody.tier || 'standard').trim();
        const lang = normalizeLang(jsonBody.lang || 'en');

        const tier0 = await runTier0Preflight(manuscript, venueSpec, {
          verifyCitations: Boolean(jsonBody.verifyCitations),
          extension: Boolean(jsonBody.extension),
        });
        const deai = scanDeAi(manuscript, {
          subfield: jsonBody.subfield || venueSpec.subfield,
          venueSpec,
        });
        const deaiRewritePlan = buildRewritePlan(deai, venueSpec);
        const storyAudit = analyzeStorytelling(manuscript, venueSpec);
        const seats = selectSeats(venueSpec, tier);
        const dossier = buildDossier(manuscript, venueSpec, tier0, {
          maxChars: 160_000,
          deaiReport: deai,
        });
        const uiManuscript = enrichManuscriptForUi(manuscript);
        sessionState.lastManuscript = uiManuscript;

        pruneExpiredHostSessions();
        const sessionId = crypto.randomBytes(6).toString('hex');
        const importToken = crypto.randomBytes(18).toString('hex');
        const studioBaseUrl = typeof getBaseUrl === 'function' ? getBaseUrl() : null;

        if (sessionState.pendingHostSessions.size >= MAX_PENDING_SESSIONS) {
          const oldestKey = sessionState.pendingHostSessions.keys().next().value;
          if (oldestKey) sessionState.pendingHostSessions.delete(oldestKey);
        }
        const nowMs = Date.now();
        sessionState.pendingHostSessions.set(sessionId, {
          sessionId,
          importToken,
          lang,
          manuscript: uiManuscript,
          venueSpec,
          venueMatches,
          tier0,
          deai,
          deaiRewritePlan,
          storyAudit,
          seats,
          dossier,
          createdAt: new Date(nowMs).toISOString(),
          createdAtMs: nowMs,
          consumedAt: null,
        });
        sessionState.activeHostSessionId = sessionId;

        const markdown = buildHostAgentPacketMarkdown({
          lang,
          manuscript: uiManuscript,
          venueSpec,
          tier0,
          deai,
          storyAudit,
          seats,
          dossier,
          sessionId,
          importToken,
          studioBaseUrl,
        });

        broadcast('host_packet_ready', {
          sessionId,
          venueId: venueSpec.id,
          lang,
          seatCount: seats.length,
          chars: markdown.length,
        });

        sendJson(res, 200, {
          schemaVersion: '1.0.0',
          sessionId,
          studioBaseUrl: studioBaseUrl || null,
          lang,
          venueId: venueSpec.id,
          venueSpec,
          manuscript: uiManuscript,
          venueMatches,
          tier0,
          deai,
          deaiRewritePlan,
          storyAudit,
          seats: seats.map((s) => ({
            id: s.id,
            roleTitle: s.roleTitle,
            focusDimensions: s.focusDimensions,
          })),
          markdown,
          charCount: markdown.length,
          coverage: dossier.coverage,
          incompletePackage: Boolean(dossier.incompletePackage),
          incompleteReasons: dossier.incompleteReasons || [],
          filename: makeDownloadFilename(`areachair-host-packet-${venueSpec.id}`, 'md'),
        });
      } catch (err) {
        sendJson(res, err?.statusCode || 400, {
          error: redactSecrets(err?.message || 'Host packet generation failed'),
          code: err?.code || 'HOST_PACKET_FAILED',
        });
      }
      return;
    }

    // POST /api/host-import (accepts host-agent JSON review from UI paste/upload, direct curl push, OR live CLI push-review)
    if (method === 'POST' && pathname === '/api/host-import') {
      try {
        pruneExpiredHostSessions();
        if (jsonBody?.sessionId !== undefined && typeof jsonBody.sessionId !== 'string') {
          sendJson(res, 400, { error: 'Invalid sessionId: expected string.', code: 'INVALID_SESSION_ID' });
          return;
        }
        const bodySessionId = typeof jsonBody?.sessionId === 'string' ? jsonBody.sessionId.trim() : '';
        const querySessionId = typeof searchParams?.get === 'function' ? String(searchParams.get('session') || '').trim() : '';
        const requestedSessionId = bodySessionId || querySessionId;
        let session = requestedSessionId ? sessionState.pendingHostSessions.get(requestedSessionId) || null : null;

        if (authMode === 'scoped-import') {
          if (bodySessionId && querySessionId && bodySessionId !== querySessionId) {
            sendJson(res, 401, { error: 'Unauthorized: conflicting session identifiers.', code: 'UNAUTHORIZED' });
            return;
          }
          if (!session || session.consumedAt || !timingSafeEqualStr(session.importToken, suppliedImportToken)) {
            sendJson(res, 401, { error: 'Unauthorized: import token is expired, consumed, or does not match sessionId.', code: 'UNAUTHORIZED' });
            return;
          }
        } else if (!session && sessionState.pendingHostSessions.size > 0 && !jsonBody?.manuscript && !jsonBody?.text) {
          // Use most recent active host session if user pasted directly in UI
          const keys = [...sessionState.pendingHostSessions.keys()];
          session = sessionState.pendingHostSessions.get(keys[keys.length - 1]) || null;
        }

        let reviewInput;
        if (jsonBody?.review !== undefined) {
          reviewInput = jsonBody.review;
        } else if (jsonBody?.rawText !== undefined) {
          reviewInput = jsonBody.rawText;
        } else if (
          Array.isArray(jsonBody?.ballots)
          || Array.isArray(jsonBody?.r3FinalBallots)
          || Array.isArray(jsonBody?.r1BlindBallots)
        ) {
          reviewInput = jsonBody;
        } else {
          reviewInput = undefined;
        }
        const parsedPayload = extractReviewJsonPayload(reviewInput);

        let manuscript = session?.manuscript || sessionState.lastManuscript || null;
        if (!manuscript && (jsonBody?.manuscript || jsonBody?.text || jsonBody?.files || jsonBody?.contentBase64)) {
          manuscript = enrichManuscriptForUi(resolveIngestInput(jsonBody).manuscript);
        }
        if (!manuscript) {
          manuscript = enrichManuscriptForUi(ingestManuscript({
            filename: 'imported-review.md',
            text: `# ${parsedPayload.title || 'Imported Manuscript Review'}\n\n## Introduction\nImported from external host-agent review.`,
          }));
        }

        const venueMatches = session?.venueMatches || matchVenues(manuscript, { top: 8, rootDir });
        const explicitVenueId = String(jsonBody?.venueId || parsedPayload.venueId || '').trim().toLowerCase();
        if (authMode === 'scoped-import' && session?.venueSpec?.id && explicitVenueId && explicitVenueId !== session.venueSpec.id) {
          sendJson(res, 400, {
            error: `Venue mismatch: session "${session.sessionId}" is bound to "${session.venueSpec.id}", got "${explicitVenueId}".`,
            code: 'VENUE_MISMATCH',
          });
          return;
        }
        const requestedVenueId = (authMode === 'scoped-import' && session?.venueSpec?.id)
          ? session.venueSpec.id
          : (explicitVenueId || session?.venueSpec?.id || venueMatches.matches[0]?.venueId || 'iclr');
        const sessionVenueMatched = Boolean(session && session.venueSpec?.id === requestedVenueId);
        const venueSpec = sessionVenueMatched
          ? session.venueSpec
          : getVenue(requestedVenueId, rootDir);
        if (!venueSpec) {
          sendJson(res, 404, { error: `Unknown venue "${requestedVenueId}"`, code: 'VENUE_NOT_FOUND' });
          return;
        }

        const tier0 = sessionVenueMatched && session.tier0
          ? session.tier0
          : await runTier0Preflight(manuscript, venueSpec);
        const deai = sessionVenueMatched && session.deai
          ? session.deai
          : scanDeAi(manuscript, { subfield: venueSpec.subfield, venueSpec });
        const deaiRewritePlan = sessionVenueMatched && session.deaiRewritePlan
          ? session.deaiRewritePlan
          : buildRewritePlan(deai, venueSpec);
        const storyAudit = sessionVenueMatched && session.storyAudit
          ? session.storyAudit
          : analyzeStorytelling(manuscript, venueSpec);
        const dossier = sessionVenueMatched && session.dossier
          ? session.dossier
          : buildDossier(manuscript, venueSpec, tier0, {
              maxChars: 160_000,
              deaiReport: deai,
            });

        const rawResult = await buildImportedReport({
          parsedPayload,
          session: sessionVenueMatched ? session : null,
          manuscript,
          venueSpec,
          venueMatches,
          tier0,
          deai,
          deaiRewritePlan,
          storyAudit,
          dossier,
        });
        const fullResult = session?.importToken
          ? scrubTokenRecursive(rawResult, session.importToken)
          : rawResult;

        if (authMode === 'scoped-import' && session) {
          session.consumedAt = new Date().toISOString();
        }

        const isCurrentSession = Boolean(
          authMode === 'master'
          || (session?.sessionId && session.sessionId === sessionState.activeHostSessionId),
        );

        if (isCurrentSession) {
          sessionState.lastReport = fullResult;
          sessionState.lastManuscript = manuscript;
        }

        broadcast('host_review_imported', {
          runId: fullResult.runId,
          sessionId: session?.sessionId || null,
          isCurrentSession,
          venueId: venueSpec.id,
          venueName: venueSpec.name,
          verdict: fullResult.mathGate?.verdict || fullResult.status,
          venueNativeDecision: fullResult.mathGate?.venueNativeDecision || fullResult.status,
          seatsCount: (fullResult.r3FinalBallots || []).length,
          agentModel: fullResult.model,
        });

        if (typeof searchParams?.get === 'function' && searchParams.get('compact') === '1') {
          sendJson(res, 200, {
            schemaVersion: '1.0.0',
            ok: true,
            syncedToStudio: isCurrentSession,
            sessionId: session?.sessionId || null,
            runId: fullResult.runId,
            venue: fullResult.venue?.name || fullResult.venue?.id || 'n/a',
            verdict: fullResult.mathGate?.verdict || fullResult.status,
            venueNativeDecision: fullResult.mathGate?.venueNativeDecision || fullResult.status,
            seatsCount: (fullResult.r3FinalBallots || []).length,
            revisionItems: (fullResult.revisionPlan?.items || []).length,
          });
          return;
        }

        sendJson(res, 200, fullResult);
      } catch (err) {
        sendJson(res, err?.statusCode || 400, {
          error: redactSecrets(err?.message || 'Failed to import host-agent review'),
          code: err?.code || 'HOST_IMPORT_FAILED',
        });
      }
      return;
    }

    // POST /api/review
    if (method === 'POST' && pathname === '/api/review') {
      const apiConfig = sanitizeApiConfig(jsonBody?.apiConfig);
      const seatModels = sanitizeStringMap(jsonBody?.seatModels);
      const rawSessionApiKey = apiConfig?.apiKey || null;

      try {
        const { manuscript } = resolveIngestInput(jsonBody);
        const venueMatches = matchVenues(manuscript, { top: 8, rootDir });
        const requestedVenueId = jsonBody.venueId || venueMatches.matches[0]?.venueId || 'iclr';
        const venueSpec = getVenue(requestedVenueId, rootDir);
        if (!venueSpec) {
          sendJson(res, 404, { error: `Unknown venue "${requestedVenueId}"`, code: 'VENUE_NOT_FOUND' });
          return;
        }

        const model = String(jsonBody.model || 'mock/deterministic').trim();
        const tier = String(jsonBody.tier || 'standard').trim();
        const roundtableMode = jsonBody.roundtableMode === 'none' ? 'none' : 'api';

        broadcast('review_started', {
          venueId: venueSpec.id,
          title: manuscript.title,
          model,
          tier,
          roundtableMode,
          seatOverridesCount: seatModels ? Object.keys(seatModels).length : 0,
        });

        const tier0 = await runTier0Preflight(manuscript, venueSpec, {
          verifyCitations: Boolean(jsonBody.verifyCitations),
          extension: Boolean(jsonBody.extension),
        });
        broadcast('tier0_complete', {
          venueId: venueSpec.id,
          verdict: tier0.verdict,
          blockers: tier0.summary.blockers,
          warnings: tier0.summary.warnings,
        });

        const deai = scanDeAi(manuscript, { subfield: venueSpec.subfield, venueSpec });
        const deaiRewritePlan = buildRewritePlan(deai, venueSpec);
        broadcast('deai_complete', {
          overallFlavorIndex: deai.overallFlavorIndex,
          riskBand: deai.riskBand,
          findingsCount: deai.findings.length,
        });

        const storyAudit = analyzeStorytelling(manuscript, venueSpec);

        const report = await runApiRoundtable({
          manuscript,
          venueSpec,
          tier0Report: tier0,
          deaiReport: deai,
          tier,
          roundtableMode,
          model,
          weakModel: jsonBody.weakModel || null,
          maxBudgetUsd: Number.isFinite(Number(jsonBody.maxBudgetUsd)) ? Number(jsonBody.maxBudgetUsd) : 0.5,
          dryRun: Boolean(jsonBody.dryRun),
          forcePastTier0: Boolean(jsonBody.forcePastTier0),
          confirmNonConfidential: Boolean(jsonBody.confirmNonConfidential),
          apiConfig: apiConfig || undefined,
          seatModels: seatModels || undefined,
          revisionPlanBuilder: (ctx) => buildRevisionPlan({ ...ctx, storyAudit }),
        });

        for (const ev of report.roundtableTrace?.events || []) {
          if (ev.type === 'r1_sealed' || ev.type === 'gate_blocked' || ev.type === 'position_flipped' || ev.type === 'ac_gate_computed') {
            broadcast('roundtable_event', {
              seq: ev.seq,
              type: ev.type,
              phase: ev.phase,
              seatId: ev.seatId || null,
              killCam: ev.killCam || null,
              positionFlip: ev.positionFlip || null,
            });
          }
        }

        const fullResult = {
          ...report,
          manuscript: enrichManuscriptForUi(manuscript),
          venueSpec,
          venueMatches,
          storyAudit,
          deaiRewritePlan,
        };

        if (!jsonBody.dryRun) {
          sessionState.lastReport = fullResult;
          sessionState.lastManuscript = fullResult.manuscript;
        }

        broadcast('review_complete', {
          runId: report.runId,
          status: report.status,
          verdict: report.mathGate?.verdict || report.status,
          venueNativeDecision: report.mathGate?.venueNativeDecision || report.status,
          killCamStrikes: report.roundtableTrace?.killCamStrikes || 0,
          positionFlips: (report.roundtableTrace?.positionFlips || []).length,
        });

        sendJson(res, 200, fullResult);
      } catch (err) {
        const status = err?.code === 'PRIVACY_CONFIRM_REQUIRED'
          ? 403
          : err?.code === 'MISSING_API_KEY'
            ? 400
            : (err?.statusCode || 500);
        sendJson(res, status, {
          error: scrubExplicitSecret(err?.message || 'Review execution failed', rawSessionApiKey),
          code: err?.code || 'REVIEW_FAILED',
        });
      }
      return;
    }

    // POST /api/rebuttal
    if (method === 'POST' && pathname === '/api/rebuttal') {
      try {
        const reviewReport = jsonBody.reviewReport || jsonBody.report || sessionState.lastReport;
        if (!reviewReport) {
          sendJson(res, 400, { error: 'Provide reviewReport or run a review/demo first.', code: 'MISSING_REVIEW_REPORT' });
          return;
        }
        const venueId = jsonBody.venueId || reviewReport.venue?.id || reviewReport.venueSpec?.id;
        const venueSpec = venueId ? getVenue(venueId, rootDir) : reviewReport.venueSpec || null;
        const perSeatDrafts = sanitizeStringMap(jsonBody.perSeatDrafts, 16, 16000);
        const sim = simulateRebuttal({
          manuscript: jsonBody.manuscript || sessionState.lastManuscript || null,
          reviewReport,
          rebuttalDraft: String(jsonBody.rebuttalDraft || ''),
          globalResponse: typeof jsonBody.globalResponse === 'string' ? jsonBody.globalResponse : '',
          perSeatDrafts,
          venueSpec,
          model: String(jsonBody.model || 'mock/deterministic'),
          maxBudgetUsd: Number.isFinite(Number(jsonBody.maxBudgetUsd)) ? Number(jsonBody.maxBudgetUsd) : 0.2,
          dryRun: Boolean(jsonBody.dryRun),
        });
        broadcast('rebuttal_complete', {
          venueId: sim.venueId,
          decisionFlipped: sim.decisionFlipped,
          flipProbability: sim.flipProbability,
          predictedVerdict: sim.predictedAfterDecision?.verdict || null,
        });
        sendJson(res, 200, sim);
      } catch (err) {
        sendJson(res, err?.statusCode || 400, {
          error: redactSecrets(err?.message || 'Rebuttal simulation failed'),
          code: err?.code || 'REBUTTAL_FAILED',
        });
      }
      return;
    }

    // POST /api/diff
    if (method === 'POST' && pathname === '/api/diff') {
      try {
        const fromId = jsonBody.fromVenueId || jsonBody.from;
        const toId = jsonBody.toVenueId || jsonBody.to;
        if (!fromId || !toId) {
          sendJson(res, 400, { error: 'Both fromVenueId and toVenueId are required.', code: 'MISSING_VENUE_IDS' });
          return;
        }
        const diff = diffVenues(String(fromId), String(toId), rootDir);
        sendJson(res, 200, diff);
      } catch (err) {
        const status = err?.code === 'VENUE_NOT_FOUND' ? 404 : 400;
        sendJson(res, status, {
          error: redactSecrets(err?.message || 'Venue diff failed'),
          code: err?.code || 'DIFF_FAILED',
        });
      }
      return;
    }

    // POST /api/deai/verify
    if (method === 'POST' && pathname === '/api/deai/verify') {
      try {
        const orig = String(jsonBody.originalText || '');
        const rew = String(jsonBody.rewrittenText || '');
        if (!orig.trim() || !rew.trim()) {
          sendJson(res, 400, { error: 'Both originalText and rewrittenText are required.', code: 'MISSING_TEXT' });
          return;
        }
        const verification = verifyRewriteFidelity(orig, rew);
        sendJson(res, 200, { schemaVersion: '1.0.0', ...verification });
      } catch (err) {
        sendJson(res, 400, {
          error: redactSecrets(err?.message || 'Fidelity verification failed'),
          code: 'VERIFY_FAILED',
        });
      }
      return;
    }

    // POST /api/export/html
    if (method === 'POST' && pathname === '/api/export/html') {
      const targetReport = jsonBody.report || sessionState.lastReport;
      if (!targetReport) {
        sendJson(res, 400, { error: 'No report available to export.', code: 'MISSING_REPORT' });
        return;
      }
      const html = exportHtmlReport(targetReport);
      const fname = makeDownloadFilename(`areachair-${targetReport.venue?.id || 'report'}`, 'html');
      sendText(res, 200, html, 'text/html; charset=utf-8', {
        'Content-Disposition': `attachment; filename="${fname}"`,
      });
      return;
    }

    // POST /api/export/badge
    if (method === 'POST' && pathname === '/api/export/badge') {
      const targetReport = jsonBody.report || sessionState.lastReport;
      if (!targetReport) {
        sendJson(res, 400, { error: 'No report available for badge export.', code: 'MISSING_REPORT' });
        return;
      }
      const kind = String(jsonBody.kind || 'readiness').toLowerCase();
      const svg = kind === 'deai'
        ? renderDeAiBadgeSvg(targetReport.deai || targetReport)
        : renderReadinessBadgeSvg(targetReport);
      const fname = makeDownloadFilename(`areachair-${kind}-badge`, 'svg');
      sendText(res, 200, svg, 'image/svg+xml; charset=utf-8', {
        'Content-Disposition': `attachment; filename="${fname}"`,
      });
      return;
    }

    sendJson(res, 404, { error: `Route not found: ${method} ${pathname}`, code: 'NOT_FOUND' });
  }

  handleStudioRoute.hasImportToken = hasImportToken;
  return handleStudioRoute;
}
