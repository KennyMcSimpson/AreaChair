import fs from 'node:fs';
import path from 'node:path';
import { assertSafePath } from '../core/path-safety.mjs';
import { getVenue } from '../core/registry.mjs';
import * as mathGateModule from '../council/math-gate.mjs';
import { pValueFromChi2 } from '../tier0/statcheck.mjs';

/**
 * Zero-dependency, deterministic, streaming multi-year ICLR benchmark engine.
 *
 * Compares Raw Mean vs Confidence-Weighted Mean vs Median vs Trimmed Mean vs AreaChair v0.2.0 vs
 * AreaChair v0.3.0 under two regimes (All Reviewers and Bad-Reviewer-Excluded Clean Consensus) with
 * tie-aware AUROC, Accuracy, Balanced Accuracy, Precision, Recall, F1, Brier score, ECE (+ reliability
 * bins), Borderline-Split accuracy, seeded paper-level bootstrap 95% CIs, paired bootstrap deltas and
 * McNemar tests, per-year tables, tier ranking, and honest error analysis.
 *
 * JSONL files are split strictly on LF bytes (never `node:readline`, which also splits on U+2028/U+2029
 * inside valid JSON strings). Papers are evaluated while streaming so only numeric predictions are kept.
 */

export const BENCHMARK_SCHEMA_VERSION = '1.0.0';
export const BENCHMARK_METHODS = Object.freeze([
  'raw_mean',
  'confidence_weighted',
  'median',
  'trimmed_mean',
  'areachair_v02',
  'areachair_v03',
]);
export const BENCHMARK_REGIMES = Object.freeze(['all_reviewers', 'clean_consensus']);

export const DEFAULT_BENCH_CONFIG = Object.freeze({
  seed: 20261225,
  bootstrapResamples: 1000,
  eceBins: 10,
  ratingProbabilityCenter: 5.75,
  ratingProbabilitySlope: 1.8,
  v02ProbabilityCenter: 0.25,
  v02ProbabilitySlope: 1.5,
  borderlineSpread: 2,
  borderlineMeanLow: 4.5,
  borderlineMeanHigh: 6.5,
  maxReviewTextChars: 20_000,
  maxLineBytes: 256 * 1024 * 1024,
  chunkBytes: 4 * 1024 * 1024,
});

const TIER_ORDINAL = Object.freeze({ reject: 0, poster: 1, spotlight: 2, oral: 3 });
const ACCEPT_VERDICTS = new Set(['ACCEPT', 'MINOR_REVISION']);
const RATING_METHODS = new Set(['raw_mean', 'confidence_weighted', 'median', 'trimmed_mean']);

const DIMENSIONS_FROM_SOUNDNESS = ['methodological_rigor', 'evidence_grounding', 'statistical_validity', 'reproducibility', 'baseline_fairness'];
const DIMENSIONS_FROM_CONTRIBUTION = ['novelty_contribution', 'scope_venue_fit'];
const ALL_DIMENSIONS = [
  'evidence_grounding', 'methodological_rigor', 'statistical_validity', 'reproducibility', 'scope_venue_fit',
  'novelty_contribution', 'baseline_fairness', 'limitations_honesty', 'ethics_compliance', 'presentation_clarity',
];

function makeBenchError(message, code = 'BENCH_ERROR') {
  const err = new Error(message);
  err.code = code;
  err.exitCode = 2;
  return err;
}

function round4(v) {
  return Number.isFinite(v) ? Math.round(v * 10000) / 10000 : null;
}

function isFiniteNumber(v) {
  return typeof v === 'number' && Number.isFinite(v);
}

function sigmoid(z) {
  if (z >= 0) {
    const e = Math.exp(-z);
    return 1 / (1 + e);
  }
  const e = Math.exp(z);
  return e / (1 + e);
}

function clampProb(p) {
  if (!Number.isFinite(p)) return 0.5;
  return p < 0 ? 0 : (p > 1 ? 1 : p);
}

/** Deterministic Mulberry32 PRNG returning floats in [0, 1). */
export function createSeededRng(seed = DEFAULT_BENCH_CONFIG.seed) {
  let a = (Number.isFinite(Number(seed)) ? Math.trunc(Number(seed)) : DEFAULT_BENCH_CONFIG.seed) >>> 0;
  return function next() {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------- Record normalization ----------

function finiteInRange(v, lo, hi) {
  return isFiniteNumber(v) && v >= lo && v <= hi ? v : null;
}

function normalizeRating10(review) {
  const norm = finiteInRange(review?.final_rating_norm_10, 0, 10) ?? finiteInRange(review?.rating_norm_10, 0, 10);
  if (norm !== null) return norm;
  const raw = review?.rating_raw;
  const max = review?.rating_scale_max;
  if (isFiniteNumber(raw) && isFiniteNumber(max) && max > 0 && raw >= 0 && raw <= max) {
    return (raw * 10) / max;
  }
  return null;
}

function normalizeConfidence5(review) {
  const raw = review?.confidence_raw;
  if (!isFiniteNumber(raw)) return null;
  const max = isFiniteNumber(review?.confidence_scale_max) && review.confidence_scale_max > 1 ? review.confidence_scale_max : 5;
  if (raw < 0 || raw > max) return null;
  const scaled = max === 5 ? raw : 1 + ((raw - 1) * 4) / (max - 1);
  return Math.max(1, Math.min(5, Math.round(scaled)));
}

function normalizeSubscore(v) {
  return finiteInRange(v, 1, 4);
}

function capText(v, maxChars) {
  if (typeof v !== 'string' || v.length === 0) return '';
  return v.length > maxChars ? v.slice(0, maxChars) : v;
}

function classifyDecision(raw) {
  const bin = String(raw?.decision_binary || '').toLowerCase().trim();
  if (bin === 'accept' || bin === 'reject' || bin === 'withdrawn' || bin === 'desk_reject') return bin;
  const dr = String(raw?.decision_raw || raw?.decision || '').toLowerCase();
  if (/desk/.test(dr)) return 'desk_reject';
  if (/withdraw/.test(dr)) return 'withdrawn';
  if (/accept|oral|spotlight|poster|talk|notable/.test(dr)) return 'accept';
  if (/reject/.test(dr)) return 'reject';
  return 'unknown';
}

function classifyTier(raw, decisionBinary) {
  const t = String(raw?.decision_tier || '').toLowerCase().trim();
  if (t === 'oral' || t === 'spotlight' || t === 'poster' || t === 'reject') return t;
  if (decisionBinary === 'reject') return 'reject';
  const dr = String(raw?.decision_raw || '').toLowerCase();
  if (/oral|talk|top-5%/.test(dr)) return 'oral';
  if (/spotlight|top-25%/.test(dr)) return 'spotlight';
  if (decisionBinary === 'accept') return 'poster';
  return null;
}

/**
 * Validate and normalize one unified ICLR JSONL record. Never throws.
 * ICLR 2026 rating `0` (Strong Reject) is valid; ICLR 2020 `confidence: null` is preserved as null.
 */
export function normalizeIclrRecord(rawRecord, opts = {}) {
  const maxChars = opts.maxReviewTextChars || DEFAULT_BENCH_CONFIG.maxReviewTextChars;
  const raw = rawRecord && typeof rawRecord === 'object' && !Array.isArray(rawRecord) ? rawRecord : {};
  const decisionBinary = classifyDecision(raw);
  const decisionTier = classifyTier(raw, decisionBinary);
  const label = decisionBinary === 'accept' ? 1 : (decisionBinary === 'reject' ? 0 : null);
  const year = Number.isInteger(raw.year) ? raw.year : (Number.isFinite(Number(raw.year)) ? Math.trunc(Number(raw.year)) : null);

  const reviews = [];
  const rawReviews = Array.isArray(raw.reviews) ? raw.reviews : [];
  for (let i = 0; i < rawReviews.length; i += 1) {
    const r = rawReviews[i];
    if (!r || typeof r !== 'object') continue;
    const rating10 = normalizeRating10(r);
    if (rating10 === null) continue;
    const text = capText(r.text, maxChars)
      || capText([r.summary, r.strengths, r.weaknesses, r.questions].filter((x) => typeof x === 'string' && x).join('\n\n'), maxChars);
    reviews.push({
      reviewId: String(r.review_id || r.reviewer_id || `review-${i + 1}`).slice(0, 80),
      reviewerId: String(r.reviewer_id || r.review_id || `reviewer-${i + 1}`).slice(0, 80),
      rating10,
      ratingRaw: isFiniteNumber(r.rating_raw) ? r.rating_raw : rating10,
      ratingScaleMax: isFiniteNumber(r.rating_scale_max) && r.rating_scale_max > 0 ? r.rating_scale_max : 10,
      confidence: normalizeConfidence5(r),
      soundness: normalizeSubscore(r.soundness),
      presentation: normalizeSubscore(r.presentation),
      contribution: normalizeSubscore(r.contribution),
      initialRating10: finiteInRange(r.initial_rating_norm_10, 0, 10),
      text,
      summary: capText(r.summary, 4000),
      strengths: capText(r.strengths, 6000),
      weaknesses: capText(r.weaknesses, 8000),
      questions: capText(r.questions, 4000),
      wordCount: isFiniteNumber(r.word_count) && r.word_count >= 0 ? r.word_count : null,
    });
  }

  const discussions = [];
  if (Array.isArray(raw.discussions)) {
    for (const d of raw.discussions) {
      if (!d || typeof d !== 'object') continue;
      discussions.push({
        author_role: String(d.author_role || 'other').slice(0, 20),
        author_id: String(d.author_id || '').slice(0, 80),
        word_count: isFiniteNumber(d.word_count) ? d.word_count : 0,
        timestamp: d.timestamp ?? null,
      });
      if (discussions.length >= 400) break;
    }
  }

  const ratings = reviews.map((r) => r.rating10);
  const spread = ratings.length > 0 ? Math.max(...ratings) - Math.min(...ratings) : 0;

  return {
    paperId: String(raw.paper_id || raw.forum_id || '').slice(0, 120) || null,
    forumId: String(raw.forum_id || '').slice(0, 80) || null,
    year,
    title: typeof raw.title === 'string' ? raw.title.slice(0, 300) : '',
    decisionBinary,
    decisionTier,
    label,
    reviews,
    discussions,
    ratingSpread: spread,
  };
}

// ---------- Streaming JSONL loader (strict LF split) ----------

function listInputFiles(inputSpec) {
  const specs = Array.isArray(inputSpec) ? inputSpec : [inputSpec];
  const files = [];
  for (const spec of specs) {
    if (typeof spec !== 'string' || !spec.trim()) {
      throw makeBenchError('Benchmark input path must be a non-empty string.', 'INVALID_INPUT');
    }
    assertSafePath(spec);
    const abs = path.resolve(spec);
    if (!fs.existsSync(abs)) {
      throw makeBenchError(`Benchmark input not found: ${spec}`, 'FILE_NOT_FOUND');
    }
    const st = fs.statSync(abs);
    if (st.isDirectory()) {
      const entries = fs.readdirSync(abs, { withFileTypes: true })
        .filter((e) => e.isFile() && e.name.toLowerCase().endsWith('.jsonl'))
        .map((e) => path.join(abs, e.name))
        .sort();
      files.push(...entries);
    } else if (st.isFile()) {
      files.push(abs);
    }
  }
  if (files.length === 0) {
    throw makeBenchError('No .jsonl benchmark input files found.', 'FILE_NOT_FOUND');
  }
  return files;
}

/**
 * Synchronously stream a JSONL file with constant memory, splitting strictly on LF (0x0A) bytes.
 * Calls `onRecord(obj, lineNo)` for each parsed JSON line; returns `{ lines, malformedLines, bytes }`.
 */
export function streamJsonlFileSync(filePath, onRecord, opts = {}) {
  const chunkBytes = opts.chunkBytes || DEFAULT_BENCH_CONFIG.chunkBytes;
  const maxLineBytes = opts.maxLineBytes || DEFAULT_BENCH_CONFIG.maxLineBytes;
  const stats = { lines: 0, malformedLines: 0, bytes: 0 };
  const fd = fs.openSync(filePath, 'r');
  const buf = Buffer.allocUnsafe(chunkBytes);
  let leftover = null;
  let first = true;

  const emit = (lineBuf) => {
    let end = lineBuf.length;
    if (end > 0 && lineBuf[end - 1] === 0x0d) end -= 1;
    let start = 0;
    if (first) {
      first = false;
      if (end >= 3 && lineBuf[0] === 0xef && lineBuf[1] === 0xbb && lineBuf[2] === 0xbf) start = 3;
    }
    if (end <= start) return;
    const line = lineBuf.toString('utf8', start, end);
    if (!line.trim()) return;
    stats.lines += 1;
    let obj;
    try {
      obj = JSON.parse(line);
    } catch {
      stats.malformedLines += 1;
      return;
    }
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
      stats.malformedLines += 1;
      return;
    }
    onRecord(obj, stats.lines);
  };

  try {
    for (;;) {
      const n = fs.readSync(fd, buf, 0, chunkBytes, null);
      if (n <= 0) break;
      stats.bytes += n;
      const chunk = buf.subarray(0, n);
      let pos = 0;
      for (;;) {
        const idx = chunk.indexOf(0x0a, pos);
        if (idx === -1) break;
        let lineBuf = chunk.subarray(pos, idx);
        if (leftover) {
          lineBuf = Buffer.concat([leftover, lineBuf]);
          leftover = null;
        }
        emit(lineBuf);
        pos = idx + 1;
      }
      if (pos < n) {
        const rest = Buffer.from(chunk.subarray(pos));
        leftover = leftover ? Buffer.concat([leftover, rest]) : rest;
        if (leftover.length > maxLineBytes) {
          throw makeBenchError(`JSONL line exceeds ${maxLineBytes} bytes in ${path.basename(filePath)}.`, 'LINE_TOO_LARGE');
        }
      }
    }
    if (leftover && leftover.length > 0) emit(leftover);
  } finally {
    fs.closeSync(fd);
  }
  return stats;
}

/**
 * Load and normalize ICLR JSONL records from a file, array of files, or directory (non-recursive).
 * Intended for small/medium inputs; `runIclrBenchmark` streams large inputs without materializing texts.
 */
export function loadIclrJsonl(inputSpec, opts = {}) {
  const files = listInputFiles(inputSpec);
  const records = [];
  const fileStats = [];
  for (const file of files) {
    const st = streamJsonlFileSync(file, (obj) => {
      records.push(normalizeIclrRecord(obj, opts));
    }, opts);
    fileStats.push({ file: path.basename(file), bytes: st.bytes, lines: st.lines, malformedLines: st.malformedLines });
  }
  return { records, files: fileStats };
}

// ---------- Panel aggregation & ballot conversion ----------

function mean(arr) {
  return arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : NaN;
}

function median(arr) {
  if (!arr.length) return NaN;
  const s = [...arr].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

function trimmedMean(arr) {
  if (arr.length <= 2) return mean(arr);
  const s = [...arr].sort((a, b) => a - b);
  return mean(s.slice(1, -1));
}

function confidenceWeightedMean(reviews) {
  let num = 0;
  let den = 0;
  for (const r of reviews) {
    const w = r.confidence ?? 3;
    num += r.rating10 * w;
    den += w;
  }
  return den > 0 ? num / den : NaN;
}

const EVEN6_STANCE_MAP = Object.freeze({ 0: -3, 2: -2, 4: -1, 6: 1, 8: 2, 10: 3 });

/** Map a 0..10 rating onto AreaChair's forced non-zero stance {-3,-2,-1,+1,+2,+3}.
 * Supports ICLR 2026 even-6 scale {0,2,4,6,8,10} via `opts.year === 2026` or `opts.scale === 'even6'`. */
export function ratingToForcedStance(rating10, opts = {}) {
  const r = Number(rating10);
  if (!Number.isFinite(r)) return -1;
  const isEven6 = opts.scale === 'even6' || opts.year === 2026;
  if (isEven6) {
    const roundedEven = Math.round(r / 2) * 2;
    const clamped = Math.max(0, Math.min(10, roundedEven));
    return EVEN6_STANCE_MAP[clamped] ?? -1;
  }
  if (r <= 2) return -3;
  if (r <= 4) return -2;
  if (r <= 5.5) return -1;
  if (r < 7) return 1;
  if (r < 9) return 2;
  return 3;
}

function subscoreToDim(v) {
  return v === null ? 2 : Math.max(0, Math.min(3, Math.round(v) - 1));
}

/** Convert a normalized ICLR review into an AreaChair Contract-5 style ballot (no prose fed to severity scans). */
export function convertIclrReviewToBallot(review, paperContext = {}) {
  const r = review || {};
  const stance = ratingToForcedStance(r.rating10, { year: paperContext.year, scale: paperContext.scale });
  const confidence = r.confidence ?? 3;
  const dims = {};
  for (const d of ALL_DIMENSIONS) dims[d] = 2;
  if (r.soundness !== null && r.soundness !== undefined) {
    for (const d of DIMENSIONS_FROM_SOUNDNESS) dims[d] = subscoreToDim(r.soundness);
  }
  if (r.contribution !== null && r.contribution !== undefined) {
    for (const d of DIMENSIONS_FROM_CONTRIBUTION) dims[d] = subscoreToDim(r.contribution);
  }
  if (r.presentation !== null && r.presentation !== undefined) {
    dims.presentation_clarity = subscoreToDim(r.presentation);
  }
  return {
    schemaVersion: '1.0.0',
    seatId: String(r.reviewId || 'reviewer'),
    roleTitle: `${paperContext.venueName || 'ICLR'} Reviewer`,
    venueNative: {
      primaryRating: r.rating10,
      confidence,
      subscores: {
        soundness: r.soundness ?? null,
        presentation: r.presentation ?? null,
        contribution: r.contribution ?? null,
      },
    },
    mathGateBallot: {
      overallScore: stance,
      confidence,
      dimensions: dims,
      findings: [],
    },
    rating_norm_10: r.rating10,
    confidence_raw: r.confidence,
    soundness: r.soundness ?? null,
    presentation: r.presentation ?? null,
    contribution: r.contribution ?? null,
    text: r.text || '',
    word_count: r.wordCount,
  };
}

function toUnifiedReview(r) {
  return {
    review_id: r.reviewId,
    reviewer_id: r.reviewerId,
    rating_norm_10: r.rating10,
    rating_raw: r.ratingRaw ?? r.rating10,
    rating_scale_max: r.ratingScaleMax ?? 10,
    confidence_raw: r.confidence,
    confidence_scale_max: r.confidence === null ? null : 5,
    soundness: r.soundness,
    presentation: r.presentation,
    contribution: r.contribution,
    text: r.text,
    summary: r.summary,
    strengths: r.strengths,
    weaknesses: r.weaknesses,
    questions: r.questions,
    word_count: r.wordCount,
    initial_rating_norm_10: r.initialRating10,
  };
}

function ratingAggregates(reviews) {
  const ratings = reviews.map((r) => r.rating10);
  return {
    raw_mean: mean(ratings),
    confidence_weighted: confidenceWeightedMean(reviews),
    median: median(ratings),
    trimmed_mean: trimmedMean(ratings),
  };
}

function hasV03Fields(gate) {
  return Boolean(gate && isFiniteNumber(gate.acceptProbability));
}

function runGateV02(record, reviews, venueSpec, ctx) {
  const ballots = reviews.map((r) => convertIclrReviewToBallot(r, { ...ctx, year: record.year }));
  const evaluator = ctx.v02Evaluator || mathGateModule.evaluateMathGate;
  const gate = evaluator(ballots, venueSpec, {
    denoiseMode: 'off',
    enableQualityWeighting: false,
    scanProseSeverity: false,
  });
  return {
    score: isFiniteNumber(gate?.meanEffectiveScore) ? gate.meanEffectiveScore : 0,
    verdict: gate?.verdict || 'PARTIAL_HALTED',
  };
}

function runGateV03(record, fullReviews, cleanReviews, venueSpec, ctx, denoiseMode) {
  const scaleHint = record.year === 2026 ? 'even6' : undefined;
  const opts = {
    denoiseMode,
    enableQualityWeighting: true,
    scanProseSeverity: false,
    scaleHint,
    panelContext: { discussions: record.discussions, expectFullProse: true, inputFormat: 'openreview' },
  };
  let gate = null;
  if (typeof ctx.v03Evaluator === 'function') {
    const targetPanel = denoiseMode === 'exclude_flagged' && cleanReviews ? cleanReviews : fullReviews;
    gate = ctx.v03Evaluator(record, targetPanel, venueSpec, opts);
  } else if (typeof mathGateModule.evaluateOpenReviewPanel === 'function') {
    // Always pass the full panel to evaluateOpenReviewPanel so denoiseMode='exclude_flagged'
    // runs a single-pass quality audit and excludes bad seats once (no double-exclusion).
    gate = mathGateModule.evaluateOpenReviewPanel(
      { year: record.year, venue: 'ICLR', reviews: fullReviews.map(toUnifiedReview), discussions: record.discussions },
      venueSpec,
      opts,
    );
  } else {
    const targetPanel = denoiseMode === 'exclude_flagged' && cleanReviews ? cleanReviews : fullReviews;
    const ballots = targetPanel.map((r) => convertIclrReviewToBallot(r, { ...ctx, year: record.year }));
    gate = mathGateModule.evaluateMathGate(ballots, venueSpec, opts);
  }
  if (!hasV03Fields(gate)) return null;
  return {
    score: gate.acceptProbability,
    probability: clampProb(gate.acceptProbability),
    verdict: gate.verdict || null,
    tier: typeof gate.tierPrediction === 'string' ? gate.tierPrediction.toLowerCase() : null,
    qualityAudit: gate.qualityAudit || null,
  };
}

async function loadQualityAuditor(opts) {
  if (typeof opts.qualityAuditor === 'function') return opts.qualityAuditor;
  if (opts.qualityAuditor === false) return null;
  try {
    const mod = await import('../council/reviewer-quality.mjs');
    if (typeof mod.auditPanelQuality === 'function') {
      return (seats, panelContext, auditOpts) => mod.auditPanelQuality(seats, panelContext, auditOpts);
    }
  } catch {
    return null;
  }
  return null;
}

function cleanPanelFromAudit(reviews, audit) {
  if (!audit || !Array.isArray(audit.seatAudits)) return { clean: reviews, excluded: [] };
  const excludedIds = new Set(Array.isArray(audit.excludedSeatIds) ? audit.excludedSeatIds.map(String) : []);
  const clean = [];
  const excluded = [];
  reviews.forEach((r, i) => {
    const a = audit.seatAudits[i];
    const isExcluded = (a && a.excludedFromClean === true) || excludedIds.has(String(r.reviewId)) || excludedIds.has(String(r.reviewerId));
    if (isExcluded) excluded.push(r);
    else clean.push(r);
  });
  if (clean.length === 0) {
    // Panel collapse safety: never evaluate an empty panel
    let bestIdx = 0;
    let best = -Infinity;
    audit.seatAudits.forEach((a, i) => {
      const q = isFiniteNumber(a?.qualityScore) ? a.qualityScore : 0;
      if (q > best) {
        best = q;
        bestIdx = i;
      }
    });
    return { clean: [reviews[bestIdx]], excluded: reviews.filter((_, i) => i !== bestIdx) };
  }
  return { clean, excluded };
}

function evaluatePaper(record, venueSpec, ctx) {
  const reviews = record.reviews;
  const out = {
    paperId: record.paperId,
    year: record.year,
    label: record.label,
    tier: record.decisionTier,
    nReviews: reviews.length,
    spread: record.ratingSpread,
    regimes: {},
    quality: null,
  };
  const ratings = reviews.map((r) => r.rating10);
  out.rawMean = mean(ratings);
  out.minRating = Math.min(...ratings);
  out.maxRating = Math.max(...ratings);

  let v03Weighted = null;
  try {
    v03Weighted = runGateV03(record, reviews, null, venueSpec, ctx, 'weighted');
  } catch (err) {
    ctx.warnings.add(`AreaChair v0.3 gate failed on at least one paper: ${err?.message || err}`);
    v03Weighted = null;
  }

  let audit = null;
  if (ctx.customQualityAuditor) {
    try {
      audit = ctx.qualityAuditor(reviews.map(toUnifiedReview), {
        discussions: record.discussions,
        expectFullProse: true,
        authorReplied: record.discussions.some((d) => d.author_role === 'author'),
      }, { inputFormat: 'openreview' });
    } catch (err) {
      ctx.warnings.add(`Quality audit failed on at least one paper: ${err?.message || err}`);
      audit = null;
    }
  } else if (v03Weighted?.qualityAudit) {
    audit = v03Weighted.qualityAudit;
  } else if (ctx.qualityAuditor) {
    try {
      audit = ctx.qualityAuditor(reviews.map(toUnifiedReview), {
        discussions: record.discussions,
        expectFullProse: true,
        authorReplied: record.discussions.some((d) => d.author_role === 'author'),
      }, { inputFormat: 'openreview' });
    } catch (err) {
      ctx.warnings.add(`Quality audit failed on at least one paper: ${err?.message || err}`);
      audit = null;
    }
  }

  const evalBaselines = (panel) => {
    const agg = ratingAggregates(panel);
    const res = {};
    for (const m of RATING_METHODS) res[m] = { s: agg[m] };
    try {
      const v02 = runGateV02(record, panel, venueSpec, ctx);
      res.areachair_v02 = { s: v02.score, verdict: v02.verdict };
    } catch (err) {
      ctx.warnings.add(`AreaChair v0.2 gate failed on at least one paper: ${err?.message || err}`);
      res.areachair_v02 = null;
    }
    return res;
  };

  out.regimes.all_reviewers = {
    ...evalBaselines(reviews),
    areachair_v03: v03Weighted
      ? { s: v03Weighted.score, p: v03Weighted.probability, verdict: v03Weighted.verdict, tier: v03Weighted.tier }
      : null,
  };

  if (audit) {
    const { clean, excluded } = cleanPanelFromAudit(reviews, audit);
    let v03Clean = null;
    try {
      v03Clean = runGateV03(record, reviews, clean, venueSpec, ctx, 'exclude_flagged');
    } catch (err) {
      ctx.warnings.add(`AreaChair v0.3 clean gate failed on at least one paper: ${err?.message || err}`);
      v03Clean = null;
    }
    out.regimes.clean_consensus = {
      ...evalBaselines(clean),
      areachair_v03: v03Clean
        ? { s: v03Clean.score, p: v03Clean.probability, verdict: v03Clean.verdict, tier: v03Clean.tier }
        : null,
    };
    const flagCounts = {};
    let flaggedReviews = 0;
    let protectedCount = 0;
    for (const a of audit.seatAudits || []) {
      const flags = Array.isArray(a?.flags) ? a.flags : [];
      if (flags.length > 0) flaggedReviews += 1;
      if (a?.loneWolfProtected === true) protectedCount += 1;
      for (const f of flags) flagCounts[f] = (flagCounts[f] || 0) + 1;
    }
    out.quality = {
      excludedCount: excluded.length,
      flaggedReviews,
      protectedCount,
      flagCounts,
      fallbackApplied: audit.panelSafetyFallbackApplied === true,
    };
  }
  return out;
}

// ---------- Probability mapping & calibration ----------

/** Fit a 1-D logistic regression p = sigmoid(a + b*s) by Newton-Raphson with light L2 regularization. */
export function fitLogistic1D(scores, labels, opts = {}) {
  const n = Math.min(scores.length, labels.length);
  const xs = [];
  const ys = [];
  for (let i = 0; i < n; i += 1) {
    if (isFiniteNumber(scores[i]) && (labels[i] === 0 || labels[i] === 1)) {
      xs.push(scores[i]);
      ys.push(labels[i]);
    }
  }
  if (xs.length < 4 || ys.every((y) => y === ys[0])) return null;
  const mu = mean(xs);
  const sd = Math.sqrt(mean(xs.map((x) => (x - mu) ** 2))) || 1;
  const zs = xs.map((x) => (x - mu) / sd);
  const lambda = opts.l2 ?? 1e-4;
  let a = 0;
  let b = 0;
  for (let iter = 0; iter < 60; iter += 1) {
    let ga = 0;
    let gb = 0;
    let haa = lambda;
    let hab = 0;
    let hbb = lambda;
    for (let i = 0; i < zs.length; i += 1) {
      const p = sigmoid(a + b * zs[i]);
      const r = p - ys[i];
      const w = Math.max(p * (1 - p), 1e-9);
      ga += r;
      gb += r * zs[i];
      haa += w;
      hab += w * zs[i];
      hbb += w * zs[i] * zs[i];
    }
    gb += lambda * b;
    ga += lambda * a;
    const det = haa * hbb - hab * hab;
    if (!(Math.abs(det) > 1e-12)) break;
    const da = (hbb * ga - hab * gb) / det;
    const db = (haa * gb - hab * ga) / det;
    a -= da;
    b -= db;
    if (Math.abs(da) < 1e-10 && Math.abs(db) < 1e-10) break;
  }
  return { intercept: a - (b * mu) / sd, slope: b / sd, n: xs.length };
}

function heuristicProbability(method, s, cfg) {
  if (!isFiniteNumber(s)) return 0.5;
  if (RATING_METHODS.has(method)) return sigmoid(cfg.ratingProbabilitySlope * (s - cfg.ratingProbabilityCenter));
  if (method === 'areachair_v02') return sigmoid(cfg.v02ProbabilitySlope * (s - cfg.v02ProbabilityCenter));
  return clampProb(s);
}

// ---------- Weighted metrics ----------

function buildOrder(scores) {
  const idx = new Array(scores.length);
  for (let i = 0; i < scores.length; i += 1) idx[i] = i;
  idx.sort((i, j) => scores[i] - scores[j]);
  return idx;
}

function weightedAuroc(y, s, w, order) {
  let pos = 0;
  let neg = 0;
  for (let k = 0; k < order.length; k += 1) {
    const i = order[k];
    if (!w[i]) continue;
    if (y[i] === 1) pos += w[i];
    else neg += w[i];
  }
  if (pos === 0 || neg === 0) return null;
  let auc = 0;
  let negBelow = 0;
  let k = 0;
  while (k < order.length) {
    const v = s[order[k]];
    let gPos = 0;
    let gNeg = 0;
    let j = k;
    while (j < order.length && s[order[j]] === v) {
      const i = order[j];
      const wi = w[i] || 0;
      if (wi) {
        if (y[i] === 1) gPos += wi;
        else gNeg += wi;
      }
      j += 1;
    }
    auc += gPos * (negBelow + 0.5 * gNeg);
    negBelow += gNeg;
    k = j;
  }
  return auc / (pos * neg);
}

function weightedClassification(y, p, d, w, mask, eceBins, withBins = false) {
  let tp = 0;
  let fp = 0;
  let tn = 0;
  let fn = 0;
  let brier = 0;
  let total = 0;
  const binCount = new Float64Array(eceBins);
  const binPred = new Float64Array(eceBins);
  const binPos = new Float64Array(eceBins);
  for (let i = 0; i < y.length; i += 1) {
    const wi = w[i];
    if (!wi || (mask && !mask[i])) continue;
    total += wi;
    const yi = y[i];
    if (d[i] === 1) {
      if (yi === 1) tp += wi;
      else fp += wi;
    } else if (yi === 1) fn += wi;
    else tn += wi;
    const pi = p[i];
    brier += wi * (pi - yi) * (pi - yi);
    let b = Math.floor(pi * eceBins);
    if (b >= eceBins) b = eceBins - 1;
    if (b < 0) b = 0;
    binCount[b] += wi;
    binPred[b] += wi * pi;
    binPos[b] += wi * yi;
  }
  if (total === 0) return null;
  const tpr = tp + fn > 0 ? tp / (tp + fn) : null;
  const tnr = tn + fp > 0 ? tn / (tn + fp) : null;
  const precision = tp + fp > 0 ? tp / (tp + fp) : null;
  const recall = tpr;
  const f1 = precision !== null && recall !== null && precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : (precision === null && recall === null ? null : 0);
  let ece = 0;
  const bins = [];
  for (let b = 0; b < eceBins; b += 1) {
    if (binCount[b] > 0) {
      const mp = binPred[b] / binCount[b];
      const er = binPos[b] / binCount[b];
      ece += (binCount[b] / total) * Math.abs(mp - er);
      if (withBins) {
        bins.push({ binLow: round4(b / eceBins), binHigh: round4((b + 1) / eceBins), count: binCount[b], meanPred: round4(mp), empiricalRate: round4(er), absGap: round4(Math.abs(mp - er)) });
      }
    } else if (withBins) {
      bins.push({ binLow: round4(b / eceBins), binHigh: round4((b + 1) / eceBins), count: 0, meanPred: null, empiricalRate: null, absGap: null });
    }
  }
  return {
    n: total,
    accuracy: (tp + tn) / total,
    balancedAccuracy: tpr !== null && tnr !== null ? 0.5 * (tpr + tnr) : null,
    precision,
    recall,
    f1,
    brier: brier / total,
    ece,
    confusion: { tp, fp, tn, fn },
    ...(withBins ? { reliabilityBins: bins } : {}),
  };
}

const METRIC_KEYS = ['auroc', 'accuracy', 'balancedAccuracy', 'precision', 'recall', 'f1', 'brier', 'ece', 'borderlineSplitAccuracy'];

function computeAllMetrics(series, w, cfg, withBins = false) {
  const { y, s, p, d, order, borderlineMask } = series;
  const cls = weightedClassification(y, p, d, w, null, cfg.eceBins, withBins);
  if (!cls) return null;
  const bl = weightedClassification(y, p, d, w, borderlineMask, cfg.eceBins, false);
  return {
    auroc: weightedAuroc(y, s, w, order),
    accuracy: cls.accuracy,
    balancedAccuracy: cls.balancedAccuracy,
    precision: cls.precision,
    recall: cls.recall,
    f1: cls.f1,
    brier: cls.brier,
    ece: cls.ece,
    borderlineSplitAccuracy: bl ? bl.accuracy : null,
    borderlineSplitN: bl ? bl.n : 0,
    n: cls.n,
    confusion: cls.confusion,
    ...(withBins ? { reliabilityBins: cls.reliabilityBins } : {}),
  };
}

/**
 * Point-estimate classification metrics for binary labels, continuous scores (AUROC), probabilities
 * (Brier / ECE) and hard decisions. Tie-aware AUROC; returns null fields when undefined (e.g. single class).
 */
export function computeClassificationMetrics(yTrue, scores, probs, preds, opts = {}) {
  const n = Math.min(yTrue.length, scores.length, probs.length, preds.length);
  const y = [];
  const s = [];
  const p = [];
  const d = [];
  for (let i = 0; i < n; i += 1) {
    if ((yTrue[i] !== 0 && yTrue[i] !== 1) || !isFiniteNumber(scores[i])) continue;
    y.push(yTrue[i]);
    s.push(scores[i]);
    p.push(clampProb(probs[i]));
    d.push(preds[i] === 1 || preds[i] === true ? 1 : 0);
  }
  const w = new Float64Array(y.length).fill(1);
  const mask = Array.isArray(opts.borderlineMask) ? opts.borderlineMask : null;
  const cfg = { eceBins: opts.eceBins || DEFAULT_BENCH_CONFIG.eceBins };
  const series = { y, s, p, d, order: buildOrder(s), borderlineMask: mask };
  const m = computeAllMetrics(series, w, cfg, true);
  if (!m) return null;
  const outRounded = {};
  for (const [k, v] of Object.entries(m)) {
    outRounded[k] = typeof v === 'number' ? round4(v) : v;
  }
  return outRounded;
}

function percentile(sorted, q) {
  if (!sorted.length) return null;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  if (lo === hi) return sorted[lo];
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

function ciFromSamples(samples) {
  const finite = samples.filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  if (finite.length < 2) return null;
  return [round4(percentile(finite, 0.025)), round4(percentile(finite, 0.975))];
}

function logBinomCoeff(n, k) {
  let s = 0;
  for (let i = 1; i <= k; i += 1) s += Math.log(n - k + i) - Math.log(i);
  return s;
}

/** McNemar test on paired binary correctness (exact binomial when b + c < 25, else continuity-corrected chi-square). */
export function mcnemarTest(correctA, correctB) {
  let b = 0;
  let c = 0;
  const n = Math.min(correctA.length, correctB.length);
  for (let i = 0; i < n; i += 1) {
    if (correctA[i] && !correctB[i]) b += 1;
    else if (!correctA[i] && correctB[i]) c += 1;
  }
  const m = b + c;
  if (m === 0) return { b, c, method: 'none', chi2: 0, pValue: 1 };
  if (m < 25) {
    const k = Math.min(b, c);
    let tail = 0;
    for (let i = 0; i <= k; i += 1) tail += Math.exp(logBinomCoeff(m, i) - m * Math.LN2);
    return { b, c, method: 'exact_binomial', chi2: null, pValue: round4(Math.min(1, 2 * tail)) };
  }
  const chi2 = ((Math.abs(b - c) - 1) ** 2) / m;
  return { b, c, method: 'chi2_continuity', chi2: round4(chi2), pValue: round4(pValueFromChi2(chi2, 1)) };
}

/**
 * Paired paper-level bootstrap comparison between two methods sharing labels.
 * `methodA` / `methodB`: `{ scores, probs, preds }`. Returns point metrics, 95% CIs, delta CIs and McNemar.
 */
export function computePairedBootstrapComparison(yTrue, methodA, methodB, opts = {}) {
  const resamples = Number.isInteger(opts.bootstrapResamples) ? opts.bootstrapResamples : DEFAULT_BENCH_CONFIG.bootstrapResamples;
  const rng = createSeededRng(opts.seed ?? DEFAULT_BENCH_CONFIG.seed);
  const cfg = { eceBins: opts.eceBins || DEFAULT_BENCH_CONFIG.eceBins };
  const idx = [];
  for (let i = 0; i < yTrue.length; i += 1) {
    if ((yTrue[i] === 0 || yTrue[i] === 1) && isFiniteNumber(methodA.scores[i]) && isFiniteNumber(methodB.scores[i])) idx.push(i);
  }
  const mk = (m) => {
    const s = idx.map((i) => m.scores[i]);
    return {
      y: idx.map((i) => yTrue[i]),
      s,
      p: idx.map((i) => clampProb(m.probs[i])),
      d: idx.map((i) => (m.preds[i] === 1 || m.preds[i] === true ? 1 : 0)),
      order: buildOrder(s),
      borderlineMask: Array.isArray(opts.borderlineMask) ? idx.map((i) => opts.borderlineMask[i]) : null,
    };
  };
  const A = mk(methodA);
  const B = mk(methodB);
  const n = idx.length;
  const ones = new Float64Array(n).fill(1);
  const pointA = computeAllMetrics(A, ones, cfg);
  const pointB = computeAllMetrics(B, ones, cfg);
  const samplesA = Object.fromEntries(METRIC_KEYS.map((k) => [k, []]));
  const samplesB = Object.fromEntries(METRIC_KEYS.map((k) => [k, []]));
  const samplesD = Object.fromEntries(METRIC_KEYS.map((k) => [k, []]));
  const w = new Float64Array(n);
  for (let b = 0; b < resamples && n > 0; b += 1) {
    w.fill(0);
    for (let k = 0; k < n; k += 1) w[Math.floor(rng() * n)] += 1;
    const ma = computeAllMetrics(A, w, cfg);
    const mb = computeAllMetrics(B, w, cfg);
    if (!ma || !mb) continue;
    for (const key of METRIC_KEYS) {
      samplesA[key].push(ma[key]);
      samplesB[key].push(mb[key]);
      if (Number.isFinite(ma[key]) && Number.isFinite(mb[key])) samplesD[key].push(ma[key] - mb[key]);
    }
  }
  const delta = {};
  for (const key of METRIC_KEYS) {
    const ds = samplesD[key];
    const point = pointA && pointB && Number.isFinite(pointA[key]) && Number.isFinite(pointB[key]) ? pointA[key] - pointB[key] : null;
    let pBoot = null;
    if (ds.length > 0) {
      const le = ds.filter((v) => v <= 0).length / ds.length;
      const ge = ds.filter((v) => v >= 0).length / ds.length;
      pBoot = round4(Math.min(1, 2 * Math.min(le, ge)));
    }
    delta[key] = { point: round4(point), ci95: ciFromSamples(ds), bootstrapPValue: pBoot };
  }
  const correctA = A.y.map((yi, i) => A.d[i] === yi);
  const correctB = B.y.map((yi, i) => B.d[i] === yi);
  const summarize = (point, samples) => Object.fromEntries(METRIC_KEYS.map((k) => [k, {
    point: point ? round4(point[k]) : null,
    ci95: ciFromSamples(samples[k]),
  }]));
  return {
    n,
    resamples,
    methodA: summarize(pointA, samplesA),
    methodB: summarize(pointB, samplesB),
    delta,
    mcnemar: mcnemarTest(correctA, correctB),
  };
}

// ---------- Report assembly ----------

function spearman(xs, ys) {
  const n = Math.min(xs.length, ys.length);
  if (n < 3) return null;
  const rank = (arr) => {
    const order = arr.map((v, i) => [v, i]).sort((a, b) => a[0] - b[0]);
    const r = new Array(arr.length);
    let k = 0;
    while (k < order.length) {
      let j = k;
      while (j + 1 < order.length && order[j + 1][0] === order[k][0]) j += 1;
      const avg = (k + j) / 2 + 1;
      for (let t = k; t <= j; t += 1) r[order[t][1]] = avg;
      k = j + 1;
    }
    return r;
  };
  const rx = rank(xs);
  const ry = rank(ys);
  const mx = mean(rx);
  const my = mean(ry);
  let num = 0;
  let dx = 0;
  let dy = 0;
  for (let i = 0; i < n; i += 1) {
    num += (rx[i] - mx) * (ry[i] - my);
    dx += (rx[i] - mx) ** 2;
    dy += (ry[i] - my) ** 2;
  }
  return dx > 0 && dy > 0 ? round4(num / Math.sqrt(dx * dy)) : null;
}

function buildSeries(rows, regime, method, calibrators, cfg) {
  const y = [];
  const s = [];
  const p = [];
  const d = [];
  const keep = [];
  for (let i = 0; i < rows.length; i += 1) {
    const r = rows[i];
    const res = r.regimes[regime]?.[method];
    if (!res || !isFiniteNumber(res.s)) continue;
    y.push(r.label);
    s.push(res.s);
    let prob;
    const cal = calibrators?.[regime]?.[method];
    if (method === 'areachair_v03' && !cal) prob = clampProb(res.p ?? res.s);
    else if (cal) prob = sigmoid(cal.intercept + cal.slope * res.s);
    else prob = heuristicProbability(method, res.s, cfg);
    p.push(prob);
    let dec;
    if (method === 'areachair_v02' && !cal) dec = ACCEPT_VERDICTS.has(res.verdict) ? 1 : 0;
    else dec = prob >= 0.5 ? 1 : 0;
    d.push(dec);
    keep.push(i);
  }
  return { y, s, p, d, keep };
}

function paperIsBorderlineSplit(row, cfg) {
  return row.spread >= cfg.borderlineSpread;
}

function seriesSubset(series, mask) {
  const out = { y: [], s: [], p: [], d: [] };
  for (let i = 0; i < series.y.length; i += 1) {
    if (!mask[i]) continue;
    out.y.push(series.y[i]);
    out.s.push(series.s[i]);
    out.p.push(series.p[i]);
    out.d.push(series.d[i]);
  }
  return out;
}

function pointMetrics(series, cfg, borderlineMask = null) {
  if (series.y.length === 0) return null;
  const w = new Float64Array(series.y.length).fill(1);
  const m = computeAllMetrics({ ...series, order: buildOrder(series.s), borderlineMask }, w, cfg);
  if (!m) return null;
  const out = {};
  for (const [k, v] of Object.entries(m)) out[k] = typeof v === 'number' ? round4(v) : v;
  return out;
}

function evaluateRegimeWithBootstrap(rows, regime, methods, calibrators, cfg) {
  // Align all methods on the same paper set (intersection) for apples-to-apples comparison
  const perMethod = {};
  for (const m of methods) perMethod[m] = buildSeries(rows, regime, m, calibrators, cfg);
  const available = methods.filter((m) => perMethod[m].y.length > 0);
  if (available.length === 0) return null;
  let common = null;
  for (const m of available) {
    const set = new Set(perMethod[m].keep);
    common = common === null ? set : new Set([...common].filter((i) => set.has(i)));
  }
  const commonIdx = [...common].sort((a, b) => a - b);
  const aligned = {};
  for (const m of available) {
    const pos = new Map(perMethod[m].keep.map((rowIdx, k) => [rowIdx, k]));
    const ser = { y: [], s: [], p: [], d: [] };
    for (const rowIdx of commonIdx) {
      const k = pos.get(rowIdx);
      ser.y.push(perMethod[m].y[k]);
      ser.s.push(perMethod[m].s[k]);
      ser.p.push(perMethod[m].p[k]);
      ser.d.push(perMethod[m].d[k]);
    }
    ser.order = buildOrder(ser.s);
    ser.borderlineMask = commonIdx.map((rowIdx) => paperIsBorderlineSplit(rows[rowIdx], cfg));
    aligned[m] = ser;
  }

  const n = commonIdx.length;
  const ones = new Float64Array(n).fill(1);
  const point = {};
  for (const m of available) point[m] = computeAllMetrics(aligned[m], ones, cfg, true);

  const samples = {};
  for (const m of available) samples[m] = Object.fromEntries(METRIC_KEYS.map((k) => [k, []]));
  const ref = available.includes('areachair_v03') ? 'areachair_v03' : null;
  const deltaSamples = {};
  if (ref) {
    for (const m of available) if (m !== ref) deltaSamples[m] = Object.fromEntries(METRIC_KEYS.map((k) => [k, []]));
  }

  const rng = createSeededRng(cfg.seed + (regime === 'clean_consensus' ? 7919 : 0));
  const w = new Float64Array(n);
  for (let b = 0; b < cfg.bootstrapResamples && n > 0; b += 1) {
    w.fill(0);
    for (let k = 0; k < n; k += 1) w[Math.floor(rng() * n)] += 1;
    const bm = {};
    for (const m of available) bm[m] = computeAllMetrics(aligned[m], w, cfg);
    for (const m of available) {
      if (!bm[m]) continue;
      for (const key of METRIC_KEYS) samples[m][key].push(bm[m][key]);
    }
    if (ref && bm[ref]) {
      for (const m of Object.keys(deltaSamples)) {
        if (!bm[m]) continue;
        for (const key of METRIC_KEYS) {
          const a = bm[ref][key];
          const c = bm[m][key];
          if (Number.isFinite(a) && Number.isFinite(c)) deltaSamples[m][key].push(a - c);
        }
      }
    }
  }

  const methodsOut = {};
  for (const m of available) {
    const pm = point[m];
    const entry = {
      n: pm.n,
      confusion: pm.confusion,
      borderlineSplitN: pm.borderlineSplitN,
      reliabilityBins: pm.reliabilityBins,
    };
    for (const key of METRIC_KEYS) {
      entry[key] = { point: round4(pm[key]), ci95: cfg.bootstrapResamples > 0 ? ciFromSamples(samples[m][key]) : null };
    }
    methodsOut[m] = entry;
  }

  const pairwise = {};
  if (ref) {
    const correctRef = aligned[ref].y.map((yi, i) => aligned[ref].d[i] === yi);
    for (const m of Object.keys(deltaSamples)) {
      const delta = {};
      for (const key of METRIC_KEYS) {
        const a = point[ref][key];
        const c = point[m][key];
        const ds = deltaSamples[m][key];
        let pBoot = null;
        if (ds.length > 0) {
          const le = ds.filter((v) => v <= 0).length / ds.length;
          const ge = ds.filter((v) => v >= 0).length / ds.length;
          pBoot = round4(Math.min(1, 2 * Math.min(le, ge)));
        }
        delta[key] = {
          point: Number.isFinite(a) && Number.isFinite(c) ? round4(a - c) : null,
          ci95: cfg.bootstrapResamples > 0 ? ciFromSamples(ds) : null,
          bootstrapPValue: pBoot,
        };
      }
      const correctOther = aligned[m].y.map((yi, i) => aligned[m].d[i] === yi);
      pairwise[`${ref}_vs_${m}`] = { delta, mcnemar: mcnemarTest(correctRef, correctOther) };
    }
  }

  return {
    n,
    accept: aligned[available[0]].y.filter((v) => v === 1).length,
    reject: aligned[available[0]].y.filter((v) => v === 0).length,
    borderlineSplitN: aligned[available[0]].borderlineMask.filter(Boolean).length,
    methodsEvaluated: available,
    methods: methodsOut,
    pairwise,
    alignedRowIndex: commonIdx,
    aligned,
  };
}

function buildByYear(rows, regimeResult, cfg) {
  if (!regimeResult) return {};
  const out = {};
  const years = new Set(regimeResult.alignedRowIndex.map((i) => rows[i].year));
  for (const year of [...years].sort((a, b) => (a ?? 0) - (b ?? 0))) {
    const mask = regimeResult.alignedRowIndex.map((i) => rows[i].year === year);
    const entry = { n: mask.filter(Boolean).length, methods: {} };
    for (const m of regimeResult.methodsEvaluated) {
      const sub = seriesSubset(regimeResult.aligned[m], mask);
      const bl = regimeResult.aligned[m].borderlineMask.filter((_, i) => mask[i]);
      const pm = pointMetrics(sub, cfg, bl);
      if (pm) {
        entry.methods[m] = {
          auroc: pm.auroc,
          accuracy: pm.accuracy,
          balancedAccuracy: pm.balancedAccuracy,
          f1: pm.f1,
          brier: pm.brier,
          ece: pm.ece,
          borderlineSplitAccuracy: pm.borderlineSplitAccuracy,
        };
      }
    }
    out[String(year)] = entry;
  }
  return out;
}

function buildStrata(rows, regimeResult, cfg) {
  if (!regimeResult) return {};
  const idx = regimeResult.alignedRowIndex;
  const strata = {
    borderline_split: (r) => r.spread >= cfg.borderlineSpread,
    borderline_mean: (r) => r.rawMean >= cfg.borderlineMeanLow && r.rawMean <= cfg.borderlineMeanHigh,
    ac_override_accept: (r) => r.label === 1 && r.rawMean < 5.5,
    ac_override_reject: (r) => r.label === 0 && r.rawMean >= 6,
    lone_low_outlier: (r) => r.nReviews >= 3 && r.minRating <= 3 && r.minRating < r.rawMean - 2,
    lone_high_outlier: (r) => r.nReviews >= 3 && r.maxRating >= 8 && r.maxRating > r.rawMean + 2,
  };
  const out = {};
  for (const [name, fn] of Object.entries(strata)) {
    const mask = idx.map((i) => Boolean(fn(rows[i])));
    const count = mask.filter(Boolean).length;
    const entry = { n: count, methods: {} };
    if (count > 0) {
      for (const m of regimeResult.methodsEvaluated) {
        const sub = seriesSubset(regimeResult.aligned[m], mask);
        const pm = pointMetrics(sub, cfg);
        if (pm) entry.methods[m] = { accuracy: pm.accuracy, auroc: pm.auroc, f1: pm.f1, confusion: pm.confusion };
      }
    }
    out[name] = entry;
  }
  return out;
}

function buildTierRanking(rows, regimeResult) {
  if (!regimeResult) return null;
  const idx = regimeResult.alignedRowIndex;
  const out = { methods: {} };
  const tiers = idx.map((i) => rows[i].tier);
  const ordinal = tiers.map((t) => (t && TIER_ORDINAL[t] !== undefined ? TIER_ORDINAL[t] : null));
  const acceptedTop = idx.map((i, k) => (rows[i].label === 1 && (tiers[k] === 'oral' || tiers[k] === 'spotlight') ? 1 : (rows[i].label === 1 && tiers[k] === 'poster' ? 0 : null)));
  out.n = ordinal.filter((v) => v !== null).length;
  out.topTierN = acceptedTop.filter((v) => v === 1).length;
  out.posterN = acceptedTop.filter((v) => v === 0).length;
  for (const m of regimeResult.methodsEvaluated) {
    const s = regimeResult.aligned[m].s;
    const xs = [];
    const ys = [];
    const ty = [];
    const ts = [];
    for (let k = 0; k < s.length; k += 1) {
      if (ordinal[k] !== null) {
        xs.push(s[k]);
        ys.push(ordinal[k]);
      }
      if (acceptedTop[k] !== null) {
        ty.push(acceptedTop[k]);
        ts.push(s[k]);
      }
    }
    const w = new Float64Array(ty.length).fill(1);
    out.methods[m] = {
      spearmanVsTierOrdinal: spearman(xs, ys),
      topTierVsPosterAuroc: ty.length > 0 ? round4(weightedAuroc(ty, ts, w, buildOrder(ts))) : null,
    };
  }
  return out;
}

function buildTierPredictionAccuracy(rows, regime) {
  let total = 0;
  let correct = 0;
  const confusion = {};
  for (const r of rows) {
    const res = r.regimes[regime]?.areachair_v03;
    if (!res || !res.tier || !r.tier) continue;
    total += 1;
    if (res.tier === r.tier) correct += 1;
    const key = `${r.tier}->${res.tier}`;
    confusion[key] = (confusion[key] || 0) + 1;
  }
  return total > 0 ? { n: total, exactTierAccuracy: round4(correct / total), confusion } : null;
}

function buildErrorAnalysis(rows, regimeResult) {
  if (!regimeResult) return null;
  const out = {};
  const idx = regimeResult.alignedRowIndex;
  const raw = regimeResult.aligned.raw_mean;
  const v03 = regimeResult.aligned.areachair_v03;
  for (const m of regimeResult.methodsEvaluated) {
    const ser = regimeResult.aligned[m];
    let fp = 0;
    let fn = 0;
    for (let k = 0; k < ser.y.length; k += 1) {
      if (ser.d[k] === 1 && ser.y[k] === 0) fp += 1;
      if (ser.d[k] === 0 && ser.y[k] === 1) fn += 1;
    }
    out[m] = { falsePositives: fp, falseNegatives: fn };
  }
  if (raw && v03) {
    let rawRightV03Wrong = 0;
    let v03RightRawWrong = 0;
    const examples = [];
    for (let k = 0; k < raw.y.length; k += 1) {
      const rawOk = raw.d[k] === raw.y[k];
      const v03Ok = v03.d[k] === v03.y[k];
      if (rawOk && !v03Ok) {
        rawRightV03Wrong += 1;
        if (examples.length < 25) examples.push(rows[idx[k]].paperId);
      } else if (!rawOk && v03Ok) v03RightRawWrong += 1;
    }
    out.areachair_v03_vs_raw_mean = {
      rawMeanCorrectV03Wrong: rawRightV03Wrong,
      v03CorrectRawMeanWrong: v03RightRawWrong,
      exampleRegressionPaperIds: examples,
    };
  }
  return out;
}

function stripInternal(regimeResult) {
  if (!regimeResult) return null;
  const { alignedRowIndex, aligned, ...rest } = regimeResult;
  void alignedRowIndex;
  void aligned;
  return rest;
}

function fitCalibrators(calRows, methods) {
  const out = {};
  for (const regime of BENCHMARK_REGIMES) {
    out[regime] = {};
    for (const m of methods) {
      if (m === 'areachair_v03') continue;
      const xs = [];
      const ys = [];
      for (const r of calRows) {
        const res = r.regimes[regime]?.[m];
        if (res && isFiniteNumber(res.s) && (r.label === 0 || r.label === 1)) {
          xs.push(res.s);
          ys.push(r.label);
        }
      }
      const fit = fitLogistic1D(xs, ys);
      if (fit) out[regime][m] = fit;
    }
  }
  return out;
}

async function collectPredictions(input, ctx, opts, datasetStats) {
  const rows = [];
  const yearFilter = opts.yearFilter === null || opts.yearFilter === undefined
    ? null
    : new Set((Array.isArray(opts.yearFilter) ? opts.yearFilter : [opts.yearFilter]).map(Number));
  const handle = (raw) => {
    datasetStats.papersRead += 1;
    const rec = raw && raw.reviews !== undefined && raw.paperId === undefined ? normalizeIclrRecord(raw, opts) : (raw?.paperId !== undefined && Array.isArray(raw?.reviews) && raw.reviews.every((r) => 'rating10' in r) ? raw : normalizeIclrRecord(raw, opts));
    if (yearFilter && !yearFilter.has(rec.year)) {
      datasetStats.excludedYearFilter += 1;
      return;
    }
    if (rec.decisionBinary === 'withdrawn') {
      datasetStats.excludedWithdrawn += 1;
      return;
    }
    if (rec.decisionBinary === 'desk_reject') {
      datasetStats.excludedDeskReject += 1;
      return;
    }
    if (rec.label === null) {
      datasetStats.excludedUnknownDecision += 1;
      return;
    }
    if (rec.reviews.length === 0) {
      datasetStats.excludedNoReviews += 1;
      return;
    }
    datasetStats.reviewsTotal += rec.reviews.length;
    const yKey = String(rec.year ?? 'unknown');
    datasetStats.years[yKey] = (datasetStats.years[yKey] || 0) + 1;
    rows.push(evaluatePaper(rec, ctx.venueSpec, ctx));
  };

  if (Array.isArray(input) && input.every((x) => x && typeof x === 'object')) {
    datasetStats.files.push({ file: '<in-memory>', bytes: 0, lines: input.length, malformedLines: 0 });
    for (const raw of input) handle(raw);
  } else {
    const files = listInputFiles(input);
    for (const file of files) {
      const st = streamJsonlFileSync(file, handle, opts);
      datasetStats.malformedLines += st.malformedLines;
      datasetStats.files.push({ file: path.basename(file), bytes: st.bytes, lines: st.lines, malformedLines: st.malformedLines });
    }
  }
  return rows;
}

function newDatasetStats() {
  return {
    files: [],
    papersRead: 0,
    evaluated: 0,
    accept: 0,
    reject: 0,
    reviewsTotal: 0,
    malformedLines: 0,
    excludedWithdrawn: 0,
    excludedDeskReject: 0,
    excludedNoReviews: 0,
    excludedUnknownDecision: 0,
    excludedYearFilter: 0,
    years: {},
  };
}

/**
 * Run the full multi-year ICLR benchmark. `input`: JSONL path | path[] | directory | in-memory raw records.
 * Options: `denoise`, `bootstrapResamples`, `seed`, `yearFilter`, `eceBins`, `venueSpec`, `calibrationInput`
 * (Dev records/paths used ONLY to fit per-method Platt probabilities), `qualityAuditor`, `v02Evaluator`,
 * `v03Evaluator`, `includePredictions`.
 */
export async function runIclrBenchmark(input, opts = {}) {
  const cfg = {
    ...DEFAULT_BENCH_CONFIG,
    seed: Number.isFinite(Number(opts.seed)) ? Math.trunc(Number(opts.seed)) : DEFAULT_BENCH_CONFIG.seed,
    bootstrapResamples: Number.isInteger(opts.bootstrapResamples) && opts.bootstrapResamples >= 0
      ? Math.min(opts.bootstrapResamples, 10000)
      : DEFAULT_BENCH_CONFIG.bootstrapResamples,
    eceBins: Number.isInteger(opts.eceBins) && opts.eceBins >= 2 && opts.eceBins <= 50 ? opts.eceBins : DEFAULT_BENCH_CONFIG.eceBins,
  };
  if (input === undefined || input === null || (typeof input === 'string' && !input.trim())) {
    throw makeBenchError('runIclrBenchmark requires an input JSONL path, directory, path array, or record array.', 'MISSING_INPUT');
  }
  const venueSpec = opts.venueSpec || getVenue('iclr') || { id: 'iclr', name: 'ICLR', reviewForm: { decisionTiers: ['Accept (Oral)', 'Accept (Spotlight)', 'Accept (Poster)', 'Reject'] } };
  const warnings = new Set();
  const qualityAuditor = await loadQualityAuditor(opts);
  if (!qualityAuditor) warnings.add('Reviewer quality auditor unavailable: clean_consensus regime skipped.');
  const ctx = {
    venueSpec,
    venueName: venueSpec?.name || 'ICLR',
    qualityAuditor,
    customQualityAuditor: typeof opts.qualityAuditor === 'function',
    v02Evaluator: typeof opts.v02Evaluator === 'function' ? opts.v02Evaluator : null,
    v03Evaluator: typeof opts.v03Evaluator === 'function' ? opts.v03Evaluator : null,
    warnings,
  };

  const datasetStats = newDatasetStats();
  const rows = await collectPredictions(input, ctx, opts, datasetStats);
  datasetStats.evaluated = rows.length;
  datasetStats.accept = rows.filter((r) => r.label === 1).length;
  datasetStats.reject = rows.filter((r) => r.label === 0).length;

  let calibrators = null;
  let calibrationStats = null;
  if (opts.calibrationInput) {
    calibrationStats = newDatasetStats();
    const calRows = await collectPredictions(opts.calibrationInput, ctx, { ...opts, yearFilter: null }, calibrationStats);
    calibrationStats.evaluated = calRows.length;
    calibrators = fitCalibrators(calRows, BENCHMARK_METHODS);
  }

  const methodAvailability = {};
  for (const m of BENCHMARK_METHODS) {
    methodAvailability[m] = {};
    for (const regime of BENCHMARK_REGIMES) {
      methodAvailability[m][regime] = rows.some((r) => r.regimes[regime]?.[m] && isFiniteNumber(r.regimes[regime][m].s));
    }
  }
  if (!methodAvailability.areachair_v03.all_reviewers) {
    warnings.add('AreaChair v0.3 calibrated gate fields (acceptProbability) unavailable: areachair_v03 skipped.');
  }

  const regimes = {};
  const byYear = {};
  const strata = {};
  const tierRanking = {};
  const tierPrediction = {};
  const errorAnalysis = {};
  for (const regime of BENCHMARK_REGIMES) {
    const res = rows.length > 0 ? evaluateRegimeWithBootstrap(rows, regime, BENCHMARK_METHODS, calibrators, cfg) : null;
    if (!res) continue;
    byYear[regime] = buildByYear(rows, res, cfg);
    strata[regime] = buildStrata(rows, res, cfg);
    tierRanking[regime] = buildTierRanking(rows, res);
    tierPrediction[regime] = buildTierPredictionAccuracy(rows, regime);
    errorAnalysis[regime] = buildErrorAnalysis(rows, res);
    regimes[regime] = stripInternal(res);
  }

  let badReviewerAudit = null;
  const withQuality = rows.filter((r) => r.quality);
  if (withQuality.length > 0) {
    const flagCounts = {};
    let flagged = 0;
    let excluded = 0;
    let protectedCount = 0;
    let fallback = 0;
    let papersWithExcluded = 0;
    for (const r of withQuality) {
      flagged += r.quality.flaggedReviews;
      excluded += r.quality.excludedCount;
      protectedCount += r.quality.protectedCount;
      if (r.quality.fallbackApplied) fallback += 1;
      if (r.quality.excludedCount > 0) papersWithExcluded += 1;
      for (const [k, v] of Object.entries(r.quality.flagCounts)) flagCounts[k] = (flagCounts[k] || 0) + v;
    }
    const totalReviews = withQuality.reduce((a, r) => a + r.nReviews, 0);
    badReviewerAudit = {
      papersAudited: withQuality.length,
      reviewsAudited: totalReviews,
      flaggedReviews: flagged,
      flaggedRate: round4(totalReviews ? flagged / totalReviews : 0),
      excludedReviews: excluded,
      excludedRate: round4(totalReviews ? excluded / totalReviews : 0),
      papersWithExcludedReviewer: papersWithExcluded,
      loneWolfProtectedReviews: protectedCount,
      panelSafetyFallbacks: fallback,
      flagCounts,
    };
  }

  const report = {
    schemaVersion: BENCHMARK_SCHEMA_VERSION,
    generatedBy: 'areachair-bench',
    venueId: venueSpec?.id || 'iclr',
    seed: cfg.seed,
    bootstrapResamples: cfg.bootstrapResamples,
    eceBins: cfg.eceBins,
    primaryRegime: opts.denoise && regimes.clean_consensus ? 'clean_consensus' : 'all_reviewers',
    methods: [...BENCHMARK_METHODS],
    methodAvailability,
    probabilityMode: calibrators ? 'platt_fitted_on_calibration_input' : 'heuristic_fixed_mapping',
    decisionRules: {
      ratingBaselines: calibrators ? 'Platt probability >= 0.5 (fitted on calibration input only)' : `logistic(${cfg.ratingProbabilitySlope} * (rating - ${cfg.ratingProbabilityCenter})) >= 0.5`,
      areachair_v02: calibrators ? 'Platt probability on meanEffectiveScore >= 0.5 (fitted on calibration input only)' : 'verdict in {ACCEPT, MINOR_REVISION}',
      areachair_v03: 'native calibrated acceptProbability >= 0.5',
      borderlineSplit: `rating spread >= ${cfg.borderlineSpread}`,
    },
    calibration: calibrators ? { stats: calibrationStats, coefficients: calibrators } : null,
    dataset: datasetStats,
    regimes,
    byYear,
    strata,
    tierRanking,
    tierPrediction,
    badReviewerAudit,
    errorAnalysis,
    warnings: [...warnings],
  };

  if (opts.includePredictions) {
    report.predictions = rows.map((r) => ({
      paperId: r.paperId,
      year: r.year,
      label: r.label,
      tier: r.tier,
      nReviews: r.nReviews,
      spread: round4(r.spread),
      regimes: Object.fromEntries(Object.entries(r.regimes).map(([reg, res]) => [reg, Object.fromEntries(
        Object.entries(res).filter(([, v]) => v).map(([m, v]) => [m, { s: round4(v.s), ...(v.p !== undefined ? { p: round4(v.p) } : {}), ...(v.verdict ? { verdict: v.verdict } : {}), ...(v.tier ? { tier: v.tier } : {}) }]),
      )])),
    }));
  }
  return report;
}

function fmt(v, digits = 3) {
  return Number.isFinite(v) ? v.toFixed(digits) : '  -  ';
}

function fmtCi(entry) {
  if (!entry) return '-';
  const base = fmt(entry.point);
  return entry.ci95 ? `${base} [${fmt(entry.ci95[0])}, ${fmt(entry.ci95[1])}]` : base;
}

/** Render a deterministic human-readable ASCII summary of an IclrBenchmarkReport. */
export function formatIclrBenchmarkTable(report, opts = {}) {
  const lines = [];
  const ds = report?.dataset || {};
  lines.push(`AreaChair ICLR Benchmark (schema ${report?.schemaVersion || '?'}) | seed ${report?.seed} | bootstrap ${report?.bootstrapResamples}`);
  lines.push(`Papers evaluated: ${ds.evaluated ?? 0} (accept ${ds.accept ?? 0} / reject ${ds.reject ?? 0}) | reviews ${ds.reviewsTotal ?? 0} | excluded withdrawn ${ds.excludedWithdrawn ?? 0}, desk-reject ${ds.excludedDeskReject ?? 0}, no-reviews ${ds.excludedNoReviews ?? 0}, malformed ${ds.malformedLines ?? 0}`);
  lines.push(`Probability mode: ${report?.probabilityMode}`);
  const order = opts.regimeOrder || (report?.primaryRegime === 'clean_consensus' ? ['clean_consensus', 'all_reviewers'] : ['all_reviewers', 'clean_consensus']);
  for (const regime of order) {
    const res = report?.regimes?.[regime];
    if (!res) continue;
    lines.push('');
    lines.push(`== Regime: ${regime}${regime === report.primaryRegime ? ' (primary)' : ''} | n=${res.n} | borderline split n=${res.borderlineSplitN} ==`);
    lines.push(`${'METHOD'.padEnd(20)} ${'AUROC [95% CI]'.padEnd(26)} ${'ACC'.padEnd(7)} ${'BAL-ACC'.padEnd(8)} ${'F1'.padEnd(7)} ${'BRIER'.padEnd(7)} ${'ECE'.padEnd(7)} BORDERLINE-ACC`);
    for (const m of res.methodsEvaluated) {
      const e = res.methods[m];
      lines.push(`${m.padEnd(20)} ${fmtCi(e.auroc).padEnd(26)} ${fmt(e.accuracy.point).padEnd(7)} ${fmt(e.balancedAccuracy.point).padEnd(8)} ${fmt(e.f1.point).padEnd(7)} ${fmt(e.brier.point).padEnd(7)} ${fmt(e.ece.point).padEnd(7)} ${fmt(e.borderlineSplitAccuracy.point)}`);
    }
    const pw = Object.entries(res.pairwise || {});
    if (pw.length > 0) {
      lines.push('Paired comparisons (delta = areachair_v03 - other; bootstrap 95% CI; McNemar p):');
      for (const [name, cmp] of pw) {
        lines.push(`  ${name.padEnd(42)} dAUROC ${fmtCi(cmp.delta.auroc).padEnd(26)} dACC ${fmtCi(cmp.delta.accuracy).padEnd(26)} McNemar p=${fmt(cmp.mcnemar.pValue, 4)}`);
      }
    }
  }
  if (report?.badReviewerAudit) {
    const b = report.badReviewerAudit;
    lines.push('');
    lines.push(`Bad-reviewer audit: ${b.flaggedReviews}/${b.reviewsAudited} reviews flagged (${fmt(b.flaggedRate * 100, 1)}%), ${b.excludedReviews} excluded from clean panels, ${b.loneWolfProtectedReviews} lone-wolf protected.`);
  }
  for (const w of report?.warnings || []) lines.push(`WARNING: ${w}`);
  return `${lines.join('\n')}\n`;
}
