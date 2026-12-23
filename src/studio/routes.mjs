import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ingestManuscript } from '../core/ingest.mjs';
import { getVenue, loadRegistry } from '../core/registry.mjs';
import { matchVenues } from '../core/venue-matcher.mjs';
import { diffVenues } from '../core/venue-diff.mjs';
import { redactObject, redactSecrets } from '../core/redact.mjs';
import { runTier0Preflight } from '../tier0/preflight.mjs';
import { listSupportedProviders } from '../council/providers.mjs';
import { runApiRoundtable } from '../roundtable/orchestrator.mjs';
import { auditDeAiMethods, scanDeAi } from '../coach/deai-scanner.mjs';
import { buildRewritePlan, verifyRewriteFidelity } from '../coach/deai-protocol.mjs';
import { analyzeStorytelling } from '../coach/story-coach.mjs';
import { buildRevisionPlan } from '../coach/revision-planner.mjs';
import { simulateRebuttal } from '../coach/rebuttal-sim.mjs';
import { renderDeAiBadgeSvg, renderReadinessBadgeSvg } from './badge-svg.mjs';
import { exportHtmlReport } from './html-export.mjs';
import { buildSectionExcerpts, listDemoCases, runDemoCase } from './demo-fixtures.mjs';

const MODULE_DIR = path.dirname(fileURLToPath(import.meta.url));
const UI_DIR = path.resolve(MODULE_DIR, '../ui');

const STATIC_ASSETS = Object.freeze({
  '/': { file: 'index.html', contentType: 'text/html; charset=utf-8' },
  '/index.html': { file: 'index.html', contentType: 'text/html; charset=utf-8' },
  '/app.css': { file: 'app.css', contentType: 'text/css; charset=utf-8' },
  '/app.js': { file: 'app.js', contentType: 'application/javascript; charset=utf-8' },
  '/markdown.js': { file: 'markdown.js', contentType: 'application/javascript; charset=utf-8' },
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

export function createStudioRouter({ defaultDemoCase = 'ml-iclr', sseHub = null, rootDir = undefined } = {}) {
  const sessionState = {
    lastReport: null,
    lastManuscript: null,
  };

  const broadcast = (event, data) => {
    if (sseHub && typeof sseHub.broadcast === 'function') {
      sseHub.broadcast(event, redactObject(data));
    }
  };

  return async function handleStudioRoute(req, res, { pathname, searchParams, jsonBody }) {
    const method = String(req.method || 'GET').toUpperCase();

    // Static UI assets (strict allowlist)
    if (method === 'GET' && Object.prototype.hasOwnProperty.call(STATIC_ASSETS, pathname)) {
      const asset = STATIC_ASSETS[pathname];
      const fullPath = path.join(UI_DIR, asset.file);
      try {
        const content = fs.readFileSync(fullPath);
        sendText(res, 200, content, asset.contentType);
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

    // GET /api/health
    if (method === 'GET' && pathname === '/api/health') {
      const reg = loadRegistry(rootDir);
      sendJson(res, 200, {
        ok: true,
        schemaVersion: '1.0.0',
        name: 'AreaChair Editorial Review Studio',
        version: '1.0.0',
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

    // POST /api/review
    if (method === 'POST' && pathname === '/api/review') {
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

        sessionState.lastReport = fullResult;
        sessionState.lastManuscript = fullResult.manuscript;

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
          error: redactSecrets(err?.message || 'Review execution failed'),
          code: err?.code || 'REVIEW_FAILED',
        });
      }
      return;
    }

    // POST /api/rebuttal
    if (method === 'POST' && pathname === '/api/rebuttal') {
      try {
        const reviewReport = jsonBody.reviewReport || sessionState.lastReport;
        if (!reviewReport) {
          sendJson(res, 400, { error: 'Provide reviewReport or run a review/demo first.', code: 'MISSING_REVIEW_REPORT' });
          return;
        }
        const venueId = jsonBody.venueId || reviewReport.venue?.id || reviewReport.venueSpec?.id;
        const venueSpec = venueId ? getVenue(venueId, rootDir) : reviewReport.venueSpec || null;
        const sim = simulateRebuttal({
          manuscript: jsonBody.manuscript || sessionState.lastManuscript || null,
          reviewReport,
          rebuttalDraft: String(jsonBody.rebuttalDraft || ''),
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

    // POST /api/deai/verify (live scientific-fidelity lock check for Surgical De-AI workbench)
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
  };
}
