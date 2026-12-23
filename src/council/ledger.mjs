import path from 'node:path';
import {
  ensureDirSafe,
  appendJsonlSafe,
  readJsonlSafe,
  withFileLock
} from '../core/fs-safe.mjs';
import { redactObject, redactSecrets } from '../core/redact.mjs';

const FINALIZED_VERDICTS = new Set([
  'ACCEPT',
  'MINOR_REVISION',
  'MAJOR_REVISION',
  'REJECT'
]);

function normalizeVenueId(venueId) {
  return String(venueId || '').trim().toLowerCase();
}

function getTodayUtcPrefix() {
  return new Date().toISOString().slice(0, 10);
}

export function createLedger(dataDir) {
  if (!dataDir || typeof dataDir !== 'string') {
    throw new Error('createLedger requires a non-empty dataDir path.');
  }
  const resolvedDir = path.resolve(dataDir);
  ensureDirSafe(resolvedDir);
  return {
    schemaVersion: '1.0.0',
    dataDir: resolvedDir,
    runsFile: path.join(resolvedDir, 'runs.jsonl'),
    lockFile: path.join(resolvedDir, 'ledger.lock')
  };
}

export function checkReviewerShopping(ledger, dossierSha256, venueId, allowRecheck = false) {
  if (!ledger || !ledger.runsFile) {
    throw new Error('Invalid ledger handle.');
  }
  const sha = String(dossierSha256 || '').trim().toLowerCase();
  const venue = normalizeVenueId(venueId);
  if (!sha || !venue) {
    return { blocked: false, recheckAllowed: false, priorRunCount: 0 };
  }

  const entries = readJsonlSafe(ledger.runsFile);
  const matches = entries.filter((entry) => {
    if (!entry || typeof entry !== 'object') return false;
    if (entry.dryRun === true) return false;
    if (entry.status === 'BLOCKED_NO_REVIEWER_SHOPPING' || entry.status === 'HALTED_BUDGET_CAP') return false;
    const entrySha = String(entry.dossierSha256 || entry.dossier?.dossierSha256 || '').trim().toLowerCase();
    const entryVenue = normalizeVenueId(entry.venueId || entry.venue?.id);
    return entrySha === sha && entryVenue === venue;
  });

  if (matches.length === 0) {
    return {
      blocked: false,
      recheckAllowed: false,
      priorRunCount: 0
    };
  }

  const last = matches[matches.length - 1];
  const lastVerdict = last.verdict || last.mathGate?.verdict || null;

  if (allowRecheck === true) {
    return {
      blocked: false,
      recheckAllowed: true,
      priorRunCount: matches.length,
      lastRunId: last.runId || null,
      lastRunAt: last.recordedAt || null,
      lastVerdict
    };
  }

  return {
    blocked: true,
    code: 'BLOCKED_NO_REVIEWER_SHOPPING',
    exitCode: 3,
    priorRunCount: matches.length,
    lastRunId: last.runId || null,
    lastRunAt: last.recordedAt || null,
    lastVerdict,
    message:
      `Identical manuscript dossier (${sha.slice(0, 12)}) was already reviewed for venue "${venue}" ` +
      `(${matches.length} prior run(s); last verdict: ${lastVerdict || 'unknown'}). ` +
      'Re-rolling reviewers without revising the manuscript is blocked to prevent reviewer shopping. ' +
      'Edit the manuscript or pass --allow-recheck explicitly.'
  };
}

export function recordRun(ledger, entry) {
  if (!ledger || !ledger.runsFile || !ledger.lockFile) {
    throw new Error('Invalid ledger handle.');
  }
  if (!entry || typeof entry !== 'object') {
    throw new Error('recordRun requires an entry object.');
  }

  const safePayload = redactObject({
    schemaVersion: '1.0.0',
    recordedAt: entry.recordedAt || new Date().toISOString(),
    runId: entry.runId || `ac-${Date.now().toString(36)}`,
    status: entry.status || 'COMPLETED',
    dryRun: Boolean(entry.dryRun),
    backfill: Boolean(entry.backfill),
    dossierSha256: String(entry.dossierSha256 || entry.dossier?.dossierSha256 || '').toLowerCase(),
    revisionOfSha: entry.revisionOfSha ? String(entry.revisionOfSha).toLowerCase() : null,
    venueId: normalizeVenueId(entry.venueId || entry.venue?.id),
    tier: entry.tier || 'standard',
    roundtableMode: entry.roundtableMode || 'none',
    model: entry.model ? redactSecrets(String(entry.model)) : 'mock/deterministic',
    verdict: entry.verdict || entry.mathGate?.verdict || null,
    venueNativeDecision: entry.venueNativeDecision || entry.mathGate?.venueNativeDecision || null,
    meanEffectiveScore: entry.meanEffectiveScore ?? entry.mathGate?.meanEffectiveScore ?? null,
    actualCostUsd: Number(entry.actualCostUsd ?? entry.budget?.actualCostUsd ?? 0),
    callsMade: Number(entry.callsMade ?? entry.budget?.callsMade ?? 0),
    vetoSeats: Array.isArray(entry.vetoSeats)
      ? entry.vetoSeats
      : (Array.isArray(entry.mathGate?.vetoSeats) ? entry.mathGate.vetoSeats : []),
    seatScores: Array.isArray(entry.seatScores)
      ? entry.seatScores
      : (Array.isArray(entry.mathGate?.seatEvaluations)
          ? entry.mathGate.seatEvaluations.map((s) => ({
              seatId: s.seatId,
              effectiveScore: s.effectiveScore,
              confidence: s.confidence,
              triggersVeto: Boolean(s.triggersVeto)
            }))
          : [])
  });

  return withFileLock(ledger.lockFile, () => {
    appendJsonlSafe(ledger.runsFile, safePayload);
    return safePayload;
  });
}

export function getDailySpendUsd(ledger, utcDatePrefix = null) {
  if (!ledger || !ledger.runsFile) {
    throw new Error('Invalid ledger handle.');
  }
  const day = String(utcDatePrefix || getTodayUtcPrefix()).slice(0, 10);
  const entries = readJsonlSafe(ledger.runsFile);
  let total = 0;
  for (const entry of entries) {
    if (!entry || typeof entry !== 'object') continue;
    const ts = String(entry.recordedAt || '');
    if (!ts.startsWith(day)) continue;
    const cost = Number(entry.actualCostUsd ?? entry.budget?.actualCostUsd ?? 0);
    if (Number.isFinite(cost) && cost > 0) {
      total += cost;
    }
  }
  return Number(total.toFixed(6));
}

export function getAdjudicationHistory(ledger, opts = {}) {
  if (!ledger || !ledger.runsFile) {
    throw new Error('Invalid ledger handle.');
  }
  const filterVenue = opts.venueId ? normalizeVenueId(opts.venueId) : null;
  const entries = readJsonlSafe(ledger.runsFile);
  const history = [];
  for (const entry of entries) {
    if (!entry || typeof entry !== 'object') continue;
    if (entry.dryRun === true || entry.backfill === true) continue;
    if (entry.status && entry.status !== 'COMPLETED') continue;
    const verdict = String(entry.verdict || entry.mathGate?.verdict || '').toUpperCase();
    if (!FINALIZED_VERDICTS.has(verdict)) continue;
    if (filterVenue && normalizeVenueId(entry.venueId) !== filterVenue) continue;
    history.push({
      runId: entry.runId || null,
      recordedAt: entry.recordedAt || null,
      venueId: normalizeVenueId(entry.venueId),
      dossierSha256: entry.dossierSha256 || null,
      verdict,
      rejected: verdict === 'REJECT'
    });
  }
  return history;
}

export function getPriorBallotsForDelta(ledger, revisionOfSha, venueId = null) {
  if (!ledger || !ledger.runsFile || !revisionOfSha) return null;
  const sha = String(revisionOfSha).trim().toLowerCase();
  const venue = venueId ? normalizeVenueId(venueId) : null;
  const entries = readJsonlSafe(ledger.runsFile);
  for (let i = entries.length - 1; i >= 0; i -= 1) {
    const entry = entries[i];
    if (!entry || typeof entry !== 'object') continue;
    const entrySha = String(entry.dossierSha256 || '').toLowerCase();
    if (entrySha !== sha) continue;
    if (venue && normalizeVenueId(entry.venueId) !== venue) continue;
    return {
      runId: entry.runId || null,
      verdict: entry.verdict || null,
      vetoSeats: Array.isArray(entry.vetoSeats) ? entry.vetoSeats : [],
      seatScores: Array.isArray(entry.seatScores) ? entry.seatScores : []
    };
  }
  return null;
}
