import { DIMENSIONS_10 } from './seats.mjs';
import {
  QUALITY_FLAGS,
  adaptExternalReviewToBallot,
  auditPanelQuality,
  mapOverallScoreToRating10,
} from './reviewer-quality.mjs';

export const VALID_OVERALL_SCORES = Object.freeze([-3, -2, -1, 1, 2, 3]);
export const REQUIRED_DIMENSIONS = DIMENSIONS_10;

const VALID_EVIDENCE_ANCHOR_RE = /(?:\[(?:SEC|FIG|TAB|EQ|THM|ALG|TIER0|DEAI|LEDGER)(?::[A-Za-z0-9._-]+)?\]|\b[A-Za-z0-9_./-]+\.(?:tex|py|r|mjs|js|md|ipynb):\d+\b)/i;
const FORBIDDEN_PROTO_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

// Prose-safe P0/P1/P2 detector helpers (closed P1-QG-2, P1-QG-5 + 70,758-review ICLR empirical false-clamp audit)
const NEGATION_CONTEXT_RE = /\b(?:no|zero|0|none|without|free\s+of|not\s+a|neither|nor|resolved|addressed|fixed|cleared|lacks|absent|eliminated)\s+(?:remaining\s+|unresolved\s+|outstanding\s+|blocking\s+|new\s+|open\s+|active\s+)?(?:[\[\(\*_"'`\u2018\u201c]*P[012][\]\)\*_"'`\u2019\u201d]*\s*(?:\/|,|\bor\b|\band\b|\bnor\b)\s*)*[\[\(\*_"'`\u2018\u201c\s]*$/i;
const POST_TAG_RESOLVED_RE = /^[\]\)\*_"'`\u2019\u201d]*(?:\s+(?:[a-z0-9_-]+\s+){0,5}(?:have\s+been|has\s+been|were|was|are|is)\s+(?:fully\s+|already\s+|completely\s+|now\s+)?(?:resolved|fixed|addressed|cleared|eliminated|removed|closed)\b|\s*\([^)\n]{0,48}\b(?:resolved|fixed|addressed|cleared|eliminated)\b)/i;
const PARTICIPANT_OR_HW_BEFORE_RE = /\b(?:participant|participants|subject|subjects|patient|patients|user|users|person|annotator|rater|coder|reviewer|speaker|player|phase|part|problem|prompt|point|port|pin|gpu|nvidia|tesla|quadro|protocol|paragraph|patch|paper|pipeline|page|period|condition|conditions|property|properties|proposition|principle|premise|pillar)\s*$/i;
const PAGE_SHORTHAND_BEFORE_RE = /\b(?:bottom\s+of|top\s+of|middle\s+of|end\s+of|on|in|see|at)\s+$/i;
const SEVERITY_NOUN_AFTER_RE = /^\s+(?:blocker|blockers|defect|defects|flaw|flaws|issue|issues|finding|findings|bug|bugs|error|errors|concern|concerns|gap|gaps|violation|violations|weakness|weaknesses|severity|priority|critical|major|minor|polish|veto|must-?fix|rejection)\b/i;
const RANGE_OR_UNIT_AFTER_RE = /^(?:\.\d|\d|['\u2019]s\b|\s*[-–—]\s*P\d|\s*,\s*(?:intro(?:duction)?|sec(?:tion)?|fig(?:ure)?|tab(?:le)?|eq(?:uation)?|line|page|para(?:graph)?|§|appendix|abstract|related|method|eval|result)\b|\s+(?:gpu|gpus|card|cards|accelerator|reported|stated|noted|said|answered|completed|scored|preferred|mentioned)\b)/i;
const SEVERITY_CUE_BEFORE_RE = /(?:[\[\(\*]|(?:severity|priority|tag|level|tier|flag(?:ged)?\s+as)\s*[:=]?\s*|(?:unresolved|blocking|critical|major|minor|remaining|open)\s+|^\s*[-*\u2022]\s*)$/i;
const SEVERITY_CUE_AFTER_RE = /^(?:[\]\)\*:\-—–]|(?:\s+(?:blocker|blockers|defect|defects|flaw|flaws|issue|issues|finding|findings|bug|bugs|error|errors|concern|concerns|gap|gaps|violation|violations|weakness|weaknesses|critical|major|minor|polish|veto|must-?fix|rejection)\b))/i;

const SEVERITY_RANK = Object.freeze({ P0: 3, P1: 2, P2: 1 });
const SEVERITY_CAP = Object.freeze({ P0: -3, P1: -1, P2: 1 });

// 9-Year Cluster-Atomic Per-Year-Stratified Dev (ICLR 2018-2026; N=24,950) calibrated
// and frozen Val (ICLR 2018-2026; N=8,314) verified v0.3.0 calibration spec
export const DEFAULT_AC_GATE_CALIBRATION = Object.freeze({
  schemaVersion: '1.0.0',
  modelVersion: 'v0.3.0-stratified-2018-2026',
  calibrationProtocol: Object.freeze({
    primaryProtocol: 'per_year_stratified_60_20_20_cluster_atomic',
    devPaperCount: 24950,
    valPaperCount: 8314,
    devSelectedCalibrator: 'raw_logistic',
    scaleHarmonizationEnabled: true,
  }),
  aggregation: Object.freeze({
    defaultDenoiseMode: 'weighted',
    qualityExponentGamma: 0.5,
    confidenceExponentAlpha: 0.25,
    qualityWeightFloor: 0.05,
    loneWolfQualityFloor: 0.65,
    vetoQualityFloor: 0.55,
    soundnessFloorQualityMin: 0.55,
  }),
  acceptModelCore: Object.freeze({
    weights: Object.freeze({
      qw_r10: 0.800247,
      qw_stance: 1.232863,
      min_clean: 0.176057,
      max_clean: -0.116438,
      std_clean: 0.292874,
      pos_share: 2.268458,
      champ_share: 2.533046,
      strong_rej_share: -0.301583,
      conf_asym: 0.003199,
      quality_asym: -0.925281,
      mean_quality: -0.634598,
      scale_is_even6: 1.620556,
    }),
    intercept: -6.740356,
    platt: Object.freeze({ a: 0.999369, b: -0.000134 }),
    plattModernScale: Object.freeze({ a: 0.999369, b: -0.000134 }),
    isotonicKnots: Object.freeze([
      [0.0, 0.002], [0.0022, 0.002], [0.01, 0.01109], [0.02256, 0.02363],
      [0.04333, 0.03244], [0.1, 0.11059], [0.16, 0.18683], [0.24, 0.22462],
      [0.32, 0.3262], [0.4, 0.40462], [0.48451, 0.45686], [0.58205, 0.59172],
      [0.7, 0.68421], [0.78, 0.81381], [0.9, 0.86374], [0.94, 0.94893],
      [0.97, 0.96834], [0.99, 0.99257], [1.0, 0.998],
    ]),
    recommendedCalibration: 'raw_logistic',
  }),
  acceptModelWithSoundnessFloor: Object.freeze({
    weights: Object.freeze({
      qw_r10: 0.196938,
      qw_stance: 0.742668,
      min_clean: 0.094147,
      max_clean: -0.028962,
      std_clean: 0.094684,
      pos_share: 3.891503,
      champ_share: 3.871683,
      strong_rej_share: -2.277324,
      conf_asym: 0.001233,
      quality_asym: -1.089269,
      mean_quality: -0.603561,
      scale_is_even6: 1.54658,
      soundness_floor_1: -0.232332,
    }),
    intercept: -4.156727,
    platt: Object.freeze({ a: 0.999611, b: -0.000412 }),
    isotonicKnots: Object.freeze([
      [0.0, 0.002], [0.00271, 0.002], [0.01, 0.00778], [0.02781, 0.02996],
      [0.05994, 0.04639], [0.1, 0.11218], [0.16, 0.14685], [0.24, 0.24862],
      [0.32, 0.34595], [0.4, 0.35008], [0.51976, 0.47138], [0.59509, 0.57639],
      [0.7, 0.67692], [0.78, 0.79608], [0.9, 0.868], [0.94, 0.95102],
      [0.97, 0.96933], [0.99, 0.99239], [1.0, 0.998],
    ]),
  }),
  acceptModelWithFullSubscores: Object.freeze({
    weights: Object.freeze({
      qw_r10: 0.150038,
      qw_stance: 0.725925,
      min_clean: 0.125527,
      max_clean: -0.057794,
      std_clean: 0.11495,
      pos_share: 3.876997,
      champ_share: 3.696236,
      strong_rej_share: -1.98482,
      conf_asym: 0.000321,
      quality_asym: -1.111402,
      mean_quality: -0.600497,
      scale_is_even6: 1.471552,
      sound_qw: -0.057602,
      contrib_qw: 0.370411,
      pres_qw: 0.161988,
      sound_x_contrib: -0.560958,
      soundness_floor_1: -0.166413,
    }),
    intercept: -5.03036,
    platt: Object.freeze({ a: 0.998262, b: -0.000993 }),
    isotonicKnots: Object.freeze([
      [0.0, 0.002], [0.00343, 0.002], [0.01, 0.008], [0.03, 0.0303],
      [0.06, 0.0694], [0.1, 0.10946], [0.16, 0.15625], [0.24, 0.22581],
      [0.32, 0.32075], [0.4, 0.39086], [0.51868, 0.44828], [0.58399, 0.54296],
      [0.7, 0.70779], [0.78, 0.79242], [0.85908, 0.86502], [0.94, 0.95371],
      [0.97, 0.97166], [0.99, 0.9863], [1.0, 0.998],
    ]),
  }),
  tierHierarchy: Object.freeze({
    highlightGivenAccept: Object.freeze({
      weights: Object.freeze({
        qw_r10: 2.438312,
        qw_stance: 1.383534,
        min_clean: -0.578675,
        max_clean: -0.098404,
        std_clean: -0.408068,
        champ_share: 0.986263,
      }),
      intercept: -15.774403,
      isotonicKnots: Object.freeze([
        [0.0, 0.002], [0.00523, 0.00923], [0.0194, 0.02769], [0.02905, 0.02769],
        [0.06, 0.05], [0.08808, 0.06596], [0.16, 0.1306], [0.24, 0.20408],
        [0.32, 0.27103], [0.48347, 0.68459], [0.62, 0.68459], [0.78, 0.80537],
        [0.88856, 0.87251], [0.97, 0.96875], [1.0, 0.998],
      ]),
    }),
    oralGivenHighlight: Object.freeze({
      weights: Object.freeze({
        qw_r10: 0.72586,
        qw_stance: 0.037434,
        min_clean: 0.239454,
        max_clean: 0.498409,
        std_clean: -0.563158,
        champ_share: 0.337633,
      }),
      intercept: -11.814645,
      isotonicKnots: Object.freeze([
        [0.0, 0.07692], [0.03, 0.10345], [0.11065, 0.10638], [0.16579, 0.14179],
        [0.24, 0.19178], [0.32, 0.44], [0.49207, 0.55556], [0.62, 0.625],
        [0.78, 0.70968], [0.94, 0.8922], [1.0, 0.998],
      ]),
    }),
    highlightGivenAcceptWithSubscores: Object.freeze({
      weights: Object.freeze({
        qw_r10: 2.608477,
        qw_stance: 0.955871,
        min_clean: -0.572491,
        max_clean: -0.21906,
        std_clean: -0.382442,
        champ_share: 1.07576,
        contrib_qw: 0.841335,
        sound_qw: -0.004266,
        sound_x_contrib: -0.365245,
      }),
      intercept: -17.894903,
      isotonicKnots: Object.freeze([
        [0.0, 0.002], [0.0058, 0.00885], [0.01702, 0.02381], [0.02871, 0.03093],
        [0.05772, 0.06224], [0.0773, 0.06224], [0.16, 0.13553], [0.24, 0.21834],
        [0.32, 0.23109], [0.50704, 0.64138], [0.62, 0.67403], [0.78, 0.78641],
        [0.89818, 0.90625], [0.97, 0.95238], [1.0, 0.998],
      ]),
    }),
    oralGivenHighlightWithSubscores: Object.freeze({
      weights: Object.freeze({
        qw_r10: 0.511383,
        qw_stance: -0.675994,
        min_clean: 0.243526,
        max_clean: 0.637146,
        std_clean: -0.80225,
        champ_share: 0.829633,
        contrib_qw: 0.466083,
        sound_qw: -0.507305,
        sound_x_contrib: 0.277893,
      }),
      intercept: -10.298179,
      isotonicKnots: Object.freeze([
        [0.0, 0.09091], [0.04445, 0.09091], [0.11274, 0.12605], [0.16, 0.13043],
        [0.22061, 0.15789], [0.32, 0.32679], [0.48, 0.51948], [0.62, 0.66176],
        [0.78, 0.72727], [0.94, 0.998], [1.0, 0.998],
      ]),
    }),
    oralGivenAcceptDirect: Object.freeze({
      weights: Object.freeze({
        qw_r10: 1.576965,
        qw_stance: 0.0077,
        min_clean: -0.266479,
        max_clean: 0.331799,
        std_clean: -0.886744,
        champ_share: 1.217401,
      }),
      intercept: -14.408343,
      isotonicKnots: Object.freeze([
        [0.0, 0.002], [0.0028, 0.0035], [0.00723, 0.01224], [0.01, 0.01224],
        [0.02109, 0.02449], [0.03, 0.02476], [0.06, 0.04981], [0.1, 0.10909],
        [0.16, 0.18679], [0.4, 0.53933], [0.48, 0.53933], [0.7, 0.64706],
        [0.85, 0.83333], [0.97, 0.998], [1.0, 0.998],
      ]),
    }),
  }),
  verdictThresholds: Object.freeze({
    acceptProbMin: 0.5,
    minorRevisionProbMin: 0.35,
    majorRevisionProbMin: 0.15,
    rejectProbMax: 0.15,
    hardBlockerAcceptProbCap: 0.12,
    soundnessFloorAcceptProbCap: 0.35,
    oralTierMinProb: 0.3,
    spotlightTierMinProb: 0.35,
  }),
});

function fmtSigned(score) {
  return score > 0 ? `+${score}` : String(score);
}

function round3(value) {
  return Number(Number(value || 0).toFixed(3));
}

function round4(value) {
  return Number(Number(value || 0).toFixed(4));
}

function clamp(value, lo, hi) {
  if (!Number.isFinite(value)) return lo;
  return Math.max(lo, Math.min(hi, value));
}

function sigmoid(z) {
  if (!Number.isFinite(z)) return 0.5;
  if (z >= 35) return 1 / (1 + Math.exp(-35));
  if (z <= -35) return 1 / (1 + Math.exp(35));
  return 1 / (1 + Math.exp(-z));
}

function toFiniteNumberOrNull(value) {
  if (value === null || value === undefined || typeof value === 'boolean' || Array.isArray(value)) {
    return null;
  }
  if (typeof value === 'string' && value.trim() === '') {
    return null;
  }
  const num = Number(value);
  return Number.isFinite(num) ? num : null;
}

function applyIsotonicKnots(rawProb, knots) {
  if (!Array.isArray(knots) || knots.length === 0) {
    return clamp(rawProb, 0.002, 0.998);
  }
  const x = clamp(rawProb, knots[0][0], knots[knots.length - 1][0]);
  if (x <= knots[0][0]) return knots[0][1];
  for (let i = 1; i < knots.length; i += 1) {
    const [x0, y0] = knots[i - 1];
    const [x1, y1] = knots[i];
    if (x <= x1) {
      if (x1 === x0) return y1;
      const t = (x - x0) / (x1 - x0);
      return y0 + t * (y1 - y0);
    }
  }
  return knots[knots.length - 1][1];
}

function dotLinearModel(features, modelSpec) {
  let z = Number(modelSpec?.intercept || 0);
  const weights = modelSpec?.weights || {};
  for (const [key, w] of Object.entries(weights)) {
    const val = toFiniteNumberOrNull(features[key]);
    if (val !== null) {
      z += Number(w) * val;
    }
  }
  return z;
}

function normalizeValidAnchorsSet(validAnchors) {
  if (!validAnchors) return null;
  const set = new Set();
  const iter = validAnchors instanceof Set
    ? validAnchors
    : (Array.isArray(validAnchors) ? validAnchors : []);
  for (const item of iter) {
    if (typeof item === 'string' && item.trim()) {
      set.add(item.trim().toUpperCase());
    }
  }
  return set.size > 0 ? set : null;
}

export function isValidEvidenceAnchor(anchor, validAnchors = null) {
  if (typeof anchor !== 'string') return false;
  const trimmed = anchor.trim();
  if (!trimmed || !VALID_EVIDENCE_ANCHOR_RE.test(trimmed)) return false;
  const validSet = normalizeValidAnchorsSet(validAnchors);
  if (validSet) {
    return validSet.has(trimmed.toUpperCase());
  }
  return true;
}

export function parseSeverityTagsSafe(text) {
  const input = typeof text === 'string' ? text : '';
  const tags = [];
  const ignoredCandidates = [];
  const counts = { P0: 0, P1: 0, P2: 0 };

  if (!input) {
    return { tags, counts, highestSeverity: null, ignoredCandidates };
  }

  const lines = input.split(/\r?\n/);
  for (let lineIdx = 0; lineIdx < lines.length; lineIdx += 1) {
    const line = lines[lineIdx];
    const re = /\b(P[012])\b/gi;
    let m;
    while ((m = re.exec(line)) !== null) {
      const severity = m[1].toUpperCase();
      const idx = m.index;
      const before = line.slice(Math.max(0, idx - 56), idx);
      const after = line.slice(idx + 2, Math.min(line.length, idx + 72));
      const immediateCharBefore = idx > 0 ? line[idx - 1] : '';
      const immediateCharAfter = idx + 2 < line.length ? line[idx + 2] : '';

      // Reject decimal / identifier attachment (e.g. P0.05, foo_P1, P100)
      if (immediateCharBefore === '.' || immediateCharBefore === '_' || immediateCharAfter === '.') {
        ignoredCandidates.push({ severity, line: lineIdx + 1, reason: 'decimal_or_identifier' });
        continue;
      }

      // Reject range/unit/GPU/participant/page-ref shorthand after tag (e.g. P100 GPU, P1-P5, P1, intro)
      if (RANGE_OR_UNIT_AFTER_RE.test(after)) {
        ignoredCandidates.push({ severity, line: lineIdx + 1, reason: 'unit_range_or_participant_after' });
        continue;
      }

      // Reject participant/subject/phase/GPU/condition/property nouns before tag (e.g. participant P1, Condition P2)
      if (PARTICIPANT_OR_HW_BEFORE_RE.test(before)) {
        ignoredCandidates.push({ severity, line: lineIdx + 1, reason: 'participant_or_hardware_before' });
        continue;
      }

      // Reject unbracketed page-shorthand prepositions (e.g. "bottom of p1: 'sd'", "on p2:") while NEVER suppressing bracketed "[P0]" or explicit severity nouns ("See P0 blocker")
      const isWrappedTag = immediateCharBefore === '[' || immediateCharBefore === '(' || immediateCharBefore === '*';
      if (!isWrappedTag && !SEVERITY_NOUN_AFTER_RE.test(after) && PAGE_SHORTHAND_BEFORE_RE.test(before)) {
        ignoredCandidates.push({ severity, line: lineIdx + 1, reason: 'page_shorthand_before' });
        continue;
      }

      // Reject negated or already-resolved references BEFORE tag (including bracketed/bold: "no [P0] blockers", "zero (P1) issues", "no remaining **P0** flaws", "[RESOLVED P0]")
      const clauseBefore = before.split(/[.;!?]/).pop() || before;
      if (NEGATION_CONTEXT_RE.test(clauseBefore)) {
        ignoredCandidates.push({ severity, line: lineIdx + 1, reason: 'negated_or_resolved_context' });
        continue;
      }

      // Reject already-resolved statements AFTER tag (e.g. "All [P0] defects have been resolved", "[P0] ... (resolved in revision)")
      if (POST_TAG_RESOLVED_RE.test(after)) {
        ignoredCandidates.push({ severity, line: lineIdx + 1, reason: 'post_tag_resolved_context' });
        continue;
      }

      // Reject math-like assignments and tuples (e.g. "P0 = 0.05", "p1 < 0.01", "P2(x)", "(p0, p1)")
      if (
        /^\s*(?:[<>=]=?\s*-?(?:0?\.\d+|\d+(?:\.\d+)?)|\([^)]*\)|,\s*p[012]\b)/i.test(after)
        || /\(\s*(?:p[012]\s*,\s*)+$/i.test(before)
      ) {
        ignoredCandidates.push({ severity, line: lineIdx + 1, reason: 'math_expression' });
        continue;
      }

      // Require structural severity cue before OR after to prevent accidental bare-token matches
      const hasCueBefore = SEVERITY_CUE_BEFORE_RE.test(before);
      const hasCueAfter = SEVERITY_CUE_AFTER_RE.test(after);
      if (!hasCueBefore && !hasCueAfter) {
        ignoredCandidates.push({ severity, line: lineIdx + 1, reason: 'missing_severity_cue' });
        continue;
      }

      counts[severity] += 1;
      tags.push({
        severity,
        match: line.slice(Math.max(0, idx - 8), Math.min(line.length, idx + 24)).trim(),
        index: idx,
        line: lineIdx + 1,
      });
    }
  }

  let highestSeverity = null;
  if (counts.P0 > 0) highestSeverity = 'P0';
  else if (counts.P1 > 0) highestSeverity = 'P1';
  else if (counts.P2 > 0) highestSeverity = 'P2';

  return { tags, counts, highestSeverity, ignoredCandidates };
}

function buildLogFactorials(n) {
  const table = new Float64Array(n + 1);
  for (let i = 2; i <= n; i += 1) {
    table[i] = table[i - 1] + Math.log(i);
  }
  return table;
}

function binomialCdf(k, n, p) {
  if (n <= 0) return 1;
  if (k < 0) return 0;
  if (k >= n) return 1;
  if (!(p > 0 && p < 1)) return p <= 0 ? 1 : 0;
  const logFact = buildLogFactorials(n);
  const logN = logFact[n];
  const logP = Math.log(p);
  const logQ = Math.log(1 - p);
  let total = 0;
  for (let i = 0; i <= k; i += 1) {
    const logProb = logN - logFact[i] - logFact[n - i] + i * logP + (n - i) * logQ;
    total += Math.exp(logProb);
  }
  return Math.min(1, total);
}

function isRejectionRecord(entry) {
  if (typeof entry === 'string') {
    return entry.toUpperCase() === 'REJECT';
  }
  if (!entry || typeof entry !== 'object') return false;
  if (typeof entry.rejected === 'boolean') return entry.rejected;
  if (typeof entry.isRejection === 'boolean') return entry.isRejection;
  const v = String(entry.verdict || entry.mathGate?.verdict || '').toUpperCase();
  return v === 'REJECT';
}

export function evaluateRubberStampHealth(history = [], opts = {}) {
  const rawP0 = toFiniteNumberOrNull(opts?.p0);
  const p0 = rawP0 !== null && rawP0 > 0 && rawP0 < 1 ? rawP0 : 0.20;
  const rawAlpha = toFiniteNumberOrNull(opts?.alpha);
  const alpha = rawAlpha !== null && rawAlpha > 0 && rawAlpha < 1 ? rawAlpha : 0.05;
  const rawNMin = toFiniteNumberOrNull(opts?.thresholdNMin);
  const thresholdNMin = rawNMin !== null && rawNMin >= 1
    ? Math.floor(rawNMin)
    : Math.max(1, Math.ceil(Math.log(alpha) / Math.log(1 - p0))); // 14 for p0=0.20, alpha=0.05

  const records = Array.isArray(history)
    ? history.filter((item) => !(item && typeof item === 'object' && item.backfill === true))
    : [];

  const totalAdjudications = records.length;
  let rejectionsCount = 0;
  let trailingConsecutiveNonReject = 0;

  for (const item of records) {
    if (isRejectionRecord(item)) {
      rejectionsCount += 1;
      trailingConsecutiveNonReject = 0;
    } else {
      trailingConsecutiveNonReject += 1;
    }
  }

  const exactTrailingPValue = Number(Math.pow(1 - p0, trailingConsecutiveNonReject).toFixed(6));
  const exactCumulativePValue = totalAdjudications > 0
    ? Number(binomialCdf(rejectionsCount, totalAdjudications, p0).toFixed(6))
    : 1;
  const rejectionRatePct = totalAdjudications > 0
    ? Number(((rejectionsCount / totalAdjudications) * 100).toFixed(1))
    : 0;

  let status = 'HEALTHY';
  if (totalAdjudications === 0 || (totalAdjudications < thresholdNMin && rejectionsCount === 0)) {
    status = 'UNDETERMINED';
  } else if (trailingConsecutiveNonReject >= thresholdNMin) {
    status = 'RUBBER_STAMP_ALERT';
  } else if (totalAdjudications >= thresholdNMin && exactCumulativePValue < alpha && rejectionsCount === 0) {
    status = 'RUBBER_STAMP_ALERT';
  }

  return {
    status,
    totalAdjudications,
    rejectionsCount,
    rejectionRatePct,
    trailingConsecutiveNonReject,
    thresholdNMin,
    p0,
    alpha,
    exactTrailingPValue,
    exactCumulativePValue,
  };
}

/**
 * Predicts calibrated Accept probability P(Accept) and hierarchical 4-tier simplex
 * { oral, spotlight, poster, reject } (exact sum = 1.0) from panel features.
 */
export function predictCalibratedAcceptance(features, calibration = DEFAULT_AC_GATE_CALIBRATION, opts = {}) {
  const cal = calibration && typeof calibration === 'object' ? calibration : DEFAULT_AC_GATE_CALIBRATION;
  const core = cal.acceptModelCore || DEFAULT_AC_GATE_CALIBRATION.acceptModelCore;
  const floorModel = cal.acceptModelWithSoundnessFloor || DEFAULT_AC_GATE_CALIBRATION.acceptModelWithSoundnessFloor;
  const fullSubModel = cal.acceptModelWithFullSubscores || DEFAULT_AC_GATE_CALIBRATION.acceptModelWithFullSubscores;
  const tierH = cal.tierHierarchy || DEFAULT_AC_GATE_CALIBRATION.tierHierarchy;

  const hasAll3Subscores = toFiniteNumberOrNull(features?.sound_qw) !== null
    && toFiniteNumberOrNull(features?.contrib_qw) !== null
    && toFiniteNumberOrNull(features?.pres_qw) !== null
    && toFiniteNumberOrNull(features?.soundness_floor_1) !== null;
  const useFullSubscoresModel = Boolean(opts.useFullSubscoresModel === true && hasAll3Subscores && fullSubModel);
  const useSoundnessFloorModel = Boolean(
    !useFullSubscoresModel
    && opts.useSoundnessFloorModel === true
    && features?.soundness_floor_1 !== undefined
    && features?.soundness_floor_1 !== null
  );

  const calMethod = opts.calibrationMethod || core.recommendedCalibration || 'raw_logistic';
  let logit;
  let acceptProb;
  let probabilitySource;

  if (useFullSubscoresModel) {
    logit = dotLinearModel(features, fullSubModel);
    if (calMethod === 'isotonic' && Array.isArray(fullSubModel.isotonicKnots)) {
      acceptProb = applyIsotonicKnots(sigmoid(logit), fullSubModel.isotonicKnots);
      probabilitySource = 'full_3sub_isotonic_v0.3.0';
    } else if (calMethod === 'raw_logistic') {
      acceptProb = sigmoid(logit);
      probabilitySource = 'full_3sub_raw_logistic_v0.3.0';
    } else {
      const platt = fullSubModel.platt || { a: 1, b: 0 };
      acceptProb = sigmoid(platt.a * logit + platt.b);
      probabilitySource = 'full_3sub_platt_v0.3.0';
    }
  } else if (useSoundnessFloorModel) {
    logit = dotLinearModel(features, floorModel);
    if (calMethod === 'isotonic' && Array.isArray(floorModel.isotonicKnots)) {
      acceptProb = applyIsotonicKnots(sigmoid(logit), floorModel.isotonicKnots);
      probabilitySource = 'soundness_floor_isotonic_v0.3.0';
    } else if (calMethod === 'raw_logistic') {
      acceptProb = sigmoid(logit);
      probabilitySource = 'soundness_floor_raw_logistic_v0.3.0';
    } else {
      const platt = floorModel.platt || { a: 1, b: 0 };
      acceptProb = sigmoid(platt.a * logit + platt.b);
      probabilitySource = 'soundness_floor_platt_v0.3.0';
    }
  } else {
    logit = dotLinearModel(features, core);
    const knots = core.isotonicKnots || core.isotonicKnotsModernScale;
    if ((calMethod === 'isotonic' || calMethod === 'isotonic_modern_scale') && Array.isArray(knots)) {
      acceptProb = applyIsotonicKnots(sigmoid(logit), knots);
      probabilitySource = 'core_isotonic_v0.3.0';
    } else if (calMethod === 'platt' || calMethod === 'platt_modern_scale' || calMethod === 'platt_all_dev') {
      const platt = (calMethod === 'platt_all_dev' ? core.plattAllDev : null)
        || core.platt
        || core.plattModernScale
        || { a: 1, b: 0 };
      acceptProb = sigmoid(platt.a * logit + platt.b);
      probabilitySource = 'core_platt_v0.3.0';
    } else {
      acceptProb = sigmoid(logit);
      probabilitySource = 'core_raw_logistic_v0.3.0';
    }
  }

  acceptProb = clamp(acceptProb, 0.0001, 0.9999);

  // Hierarchical 4-tier simplex: P(Reject), P(Poster), P(Spotlight), P(Oral)
  // Supports Spotlight-free venues (e.g. ICLR 2026) via oralGivenAcceptDirect when requested.
  const hasSubscores = toFiniteNumberOrNull(features?.sound_qw) !== null
    && toFiniteNumberOrNull(features?.contrib_qw) !== null;
  const spotlightFree = Boolean(opts.spotlightFreeVenue === true && tierH.oralGivenAcceptDirect);

  let pHlGivenAcc = 0;
  let pOralGivenHl = 0;
  let pOralGivenAcc = null;
  let pPosterRaw;
  let pSpotlightRaw;
  let pOralRaw;

  if (spotlightFree) {
    const directSpec = tierH.oralGivenAcceptDirect;
    pOralGivenAcc = clamp(applyIsotonicKnots(sigmoid(dotLinearModel(features, directSpec)), directSpec.isotonicKnots), 0, 1);
    pOralRaw = acceptProb * pOralGivenAcc;
    pSpotlightRaw = 0;
    pPosterRaw = acceptProb * (1 - pOralGivenAcc);
  } else {
    const hlSpec = hasSubscores && tierH.highlightGivenAcceptWithSubscores
      ? tierH.highlightGivenAcceptWithSubscores
      : tierH.highlightGivenAccept;
    const oralSpec = hasSubscores && tierH.oralGivenHighlightWithSubscores
      ? tierH.oralGivenHighlightWithSubscores
      : tierH.oralGivenHighlight;

    pHlGivenAcc = clamp(applyIsotonicKnots(sigmoid(dotLinearModel(features, hlSpec)), hlSpec.isotonicKnots), 0, 1);
    pOralGivenHl = clamp(applyIsotonicKnots(sigmoid(dotLinearModel(features, oralSpec)), oralSpec.isotonicKnots), 0, 1);

    pPosterRaw = acceptProb * (1 - pHlGivenAcc);
    pSpotlightRaw = acceptProb * pHlGivenAcc * (1 - pOralGivenHl);
    pOralRaw = acceptProb * pHlGivenAcc * pOralGivenHl;
  }

  // Exact simplex rounding summing strictly to 1.0000
  const pOral = round4(pOralRaw);
  const pSpotlight = round4(pSpotlightRaw);
  const pPoster = round4(pPosterRaw);
  const pReject = round4(Math.max(0, 1 - pOral - pSpotlight - pPoster));

  const tierProbabilities = {
    oral: pOral,
    spotlight: pSpotlight,
    poster: pPoster,
    reject: pReject,
  };

  let tierPrediction = 'reject';
  let bestP = pReject;
  for (const [tierKey, pVal] of [['poster', pPoster], ['spotlight', pSpotlight], ['oral', pOral]]) {
    if (pVal > bestP) {
      bestP = pVal;
      tierPrediction = tierKey;
    }
  }

  return {
    acceptProbability: round4(acceptProb),
    rawAcceptProbability: round4(acceptProb),
    logit: round4(logit),
    probabilitySource,
    tierPrediction,
    tierProbabilities,
    conditionalTierProbs: {
      highlightGivenAccept: round4(pHlGivenAcc),
      oralGivenHighlight: round4(pOralGivenHl),
      oralGivenAccept: pOralGivenAcc !== null ? round4(pOralGivenAcc) : null,
      spotlightFree,
      usedSubscores: hasSubscores && !spotlightFree,
    },
  };
}

function buildTierSimplexForCappedAcceptProb(cappedAcceptProb, conditionalTierProbs) {
  const pAcc = clamp(cappedAcceptProb, 0, 1);
  if (conditionalTierProbs?.spotlightFree) {
    const pOralAcc = clamp(conditionalTierProbs.oralGivenAccept ?? 0, 0, 1);
    const oral = round4(pAcc * pOralAcc);
    const spotlight = 0;
    const poster = round4(pAcc * (1 - pOralAcc));
    const reject = round4(Math.max(0, 1 - oral - spotlight - poster));
    return { oral, spotlight, poster, reject };
  }
  const pHl = clamp(conditionalTierProbs?.highlightGivenAccept ?? 0, 0, 1);
  const pOralCond = clamp(conditionalTierProbs?.oralGivenHighlight ?? 0, 0, 1);
  const oral = round4(pAcc * pHl * pOralCond);
  const spotlight = round4(pAcc * pHl * (1 - pOralCond));
  const poster = round4(pAcc * (1 - pHl));
  const reject = round4(Math.max(0, 1 - oral - spotlight - poster));
  return { oral, spotlight, poster, reject };
}

function mapVerdictToVenueNativeDecision(verdict, meanScore, venueSpec, tierPrediction = null) {
  const tiers = Array.isArray(venueSpec?.reviewForm?.decisionTiers)
    ? venueSpec.reviewForm.decisionTiers.map((t) => String(t))
    : [];

  const findTier = (patterns) => {
    for (const pat of patterns) {
      const hit = tiers.find((t) => pat.test(t));
      if (hit) return hit;
    }
    return null;
  };

  if (verdict === 'PARTIAL_HALTED') {
    return 'Halted (Incomplete or Invalid Ballots)';
  }
  if (verdict === 'CONDITIONAL_INCOMPLETE_PACKAGE') {
    return 'Held (Incomplete Manuscript Package)';
  }

  if (verdict === 'ACCEPT') {
    if (tierPrediction === 'oral' || meanScore >= 2.5) {
      return findTier([/\boral\b/i, /\baward\b/i, /\baccept\b/i]) || 'Accept (Oral)';
    }
    if (tierPrediction === 'spotlight' || meanScore >= 2.0) {
      return findTier([/\bspotlight\b/i, /\bhighlight\b/i, /\boral\b/i, /\baccept\b/i]) || 'Accept (Spotlight)';
    }
    return findTier([/\bposter\b/i, /\bmain\b/i, /^\(a\)/i, /^accept$/i, /\baccept\b/i]) || 'Accept';
  }

  if (verdict === 'MINOR_REVISION') {
    return findTier([
      /\bminor\b/i,
      /\bshepherd/i,
      /\bconditional\b/i,
      /\bfindings\b/i,
      /^\(b\)/i,
      /\bborderline\b/i,
    ]) || 'Borderline (Accept-leaning)';
  }

  if (verdict === 'MAJOR_REVISION') {
    return findTier([
      /\bmajor\b/i,
      /\bone-?shot\s+revise\b/i,
      /\brevise\b/i,
      /\br&r\b/i,
      /\brevision\b/i,
      /^\(c\)/i,
      /\bborderline\b/i,
    ]) || 'Borderline (Reject-leaning)';
  }

  // REJECT
  return findTier([
    /^reject$/i,
    /\br2\s+reject\b/i,
    /\bphase-?2\s+reject\b/i,
    /^\(d\)/i,
    /\breject\b(?!.*desk)/i,
  ]) || 'Reject';
}

function lineMatchesResolvedFinding(line, resolvedFindings) {
  if (!line || resolvedFindings.length === 0) return false;
  const lower = line.toLowerCase();
  if (/\[resolved\s+p[012]\]/i.test(line)) return true;
  for (const rf of resolvedFindings) {
    const sevTag = `[${rf.severity}]`;
    const hasSameSev = lower.includes(sevTag.toLowerCase())
      || new RegExp(`\\b${rf.severity}\\b`, 'i').test(line);
    if (!hasSameSev) continue;
    const anchorMatch = rf.evidenceAnchor && lower.includes(rf.evidenceAnchor.toLowerCase());
    const summaryPrefix = rf.summary && rf.summary.length >= 8
      ? rf.summary.slice(0, 24).toLowerCase()
      : '';
    const summaryMatch = summaryPrefix && lower.includes(summaryPrefix);
    const idMatch = rf.id && lower.includes(rf.id.toLowerCase());
    if (anchorMatch || summaryMatch || idMatch) {
      return true;
    }
  }
  return false;
}

function collectProseForSeverityScan(ballot, structuredFindings = []) {
  const resolvedFindings = [];
  for (const f of structuredFindings) {
    if (f && typeof f === 'object' && f.resolved === true) {
      const sev = String(f.severity || '').toUpperCase();
      if (SEVERITY_RANK[sev]) {
        resolvedFindings.push({
          id: typeof f.id === 'string' ? f.id.trim() : '',
          severity: sev,
          evidenceAnchor: typeof f.evidenceAnchor === 'string' ? f.evidenceAnchor.trim() : '',
          summary: typeof f.summary === 'string' ? f.summary.trim() : '',
        });
      }
    }
  }

  const parts = [];
  const filterLines = (text) => {
    if (resolvedFindings.length === 0) return text;
    return String(text || '')
      .split(/\r?\n/)
      .filter((ln) => !lineMatchesResolvedFinding(ln, resolvedFindings))
      .join('\n');
  };

  if (typeof ballot?.body === 'string' && ballot.body.trim()) {
    parts.push(filterLines(ballot.body));
  }
  const sections = ballot?.venueNative?.sections;
  if (sections && typeof sections === 'object') {
    for (const [key, val] of Object.entries(sections)) {
      if (FORBIDDEN_PROTO_KEYS.has(key)) continue;
      if (typeof val === 'string') {
        const cleaned = filterLines(val);
        if (cleaned.trim()) parts.push(`${key}: ${cleaned}`);
      } else if (Array.isArray(val)) {
        const kept = val
          .filter((item) => typeof item === 'string' && !lineMatchesResolvedFinding(item, resolvedFindings));
        if (kept.length > 0) parts.push(`${key}: ${kept.join('\n')}`);
      }
    }
  }
  return parts.join('\n');
}

function extractExplicitVenueSubscores(ballot) {
  let s = toFiniteNumberOrNull(ballot?.soundness);
  let p = toFiniteNumberOrNull(ballot?.presentation);
  let c = toFiniteNumberOrNull(ballot?.contribution);
  const vnSubs = ballot?.venueNative?.subscores;
  if (vnSubs && typeof vnSubs === 'object') {
    if (s === null) s = toFiniteNumberOrNull(vnSubs.soundness ?? vnSubs.quality ?? vnSubs.technical_soundness);
    if (p === null) p = toFiniteNumberOrNull(vnSubs.presentation ?? vnSubs.clarity);
    if (c === null) c = toFiniteNumberOrNull(vnSubs.contribution ?? vnSubs.significance ?? vnSubs.originality ?? vnSubs.novelty_originality);
  }
  return {
    soundness: s !== null ? clamp(s, 1, 4) : null,
    presentation: p !== null ? clamp(p, 1, 4) : null,
    contribution: c !== null ? clamp(c, 1, 4) : null,
  };
}

function harmonizeRating10(rating10, isEven6) {
  const r = clamp(rating10, 0, 10);
  if (!isEven6) return r;
  if (r <= 0.5) return 1.0;
  if (r <= 2.5) return 3.0;
  if (r <= 4.5) return 5.0;
  if (r <= 6.5) return 6.0;
  if (r <= 8.5) return 8.0;
  return 10.0;
}

/**
 * Strict ICLR 2026 even-6 scale ({0,2,4,6,8,10}) detector.
 * NEVER guesses even-6 from [4,6,6,8] on 1..10 scales; requires explicit scaleHint,
 * year === 2026, venue scale containing 0, or an observed finite rating === 0.
 */
function isEven6Panel(ballotsOrReviews, venueSpec = null, opts = {}) {
  if (opts?.scaleHint === 'even6') return true;
  if (typeof opts?.scaleHint === 'string' && opts.scaleHint.trim() && opts.scaleHint !== 'even6') {
    return false;
  }
  const year = toFiniteNumberOrNull(opts?.year ?? opts?.panelContext?.year);
  if (year !== null) {
    return Math.round(year) === 2026;
  }
  const scaleArr = venueSpec?.reviewForm?.primaryRating?.scale;
  if (Array.isArray(scaleArr) && scaleArr.some((v) => toFiniteNumberOrNull(v) === 0)) {
    return true;
  }
  const list = Array.isArray(ballotsOrReviews) ? ballotsOrReviews : [];
  for (const r of list) {
    if (!r || typeof r !== 'object') continue;
    const candidates = [
      r.rating_raw,
      r.rating_norm_10,
      r.final_rating_norm_10,
      r.mathGateBallot?.ratingNorm10,
      r.venueNative?.primaryRating,
    ];
    for (const c of candidates) {
      const val = toFiniteNumberOrNull(c);
      if (val !== null && Math.abs(val) < 1e-6) {
        return true;
      }
    }
  }
  return false;
}

function extractRawRating10FromBallot(ballot, effectiveScore, highestUnresolvedSeverity = null, venueSpec = null) {
  const direct = toFiniteNumberOrNull(
    ballot?.rating_norm_10 ?? ballot?.final_rating_norm_10 ?? ballot?.mathGateBallot?.ratingNorm10
  );
  const rawScore = toFiniteNumberOrNull(ballot?.mathGateBallot?.overallScore ?? ballot?.overallScore);
  const vnPrimary = toFiniteNumberOrNull(ballot?.venueNative?.primaryRating);

  let venueNative10 = null;
  if (vnPrimary !== null) {
    const scaleArr = venueSpec?.reviewForm?.primaryRating?.scale;
    const numScale = Array.isArray(scaleArr)
      ? scaleArr.map(toFiniteNumberOrNull).filter((v) => v !== null)
      : [];
    if (numScale.length >= 2) {
      const sMin = Math.min(...numScale);
      const sMax = Math.max(...numScale);
      if (sMax === 10 && (sMin === 0 || sMin === 1)) {
        venueNative10 = clamp(vnPrimary, 0, 10);
      } else if (sMax > sMin) {
        venueNative10 = clamp(1 + 9 * ((vnPrimary - sMin) / (sMax - sMin)), 0, 10);
      }
    } else if (
      String(ballot?.venueNative?.venueId || '').toLowerCase() === 'iclr'
      || String(venueSpec?.id || '').toLowerCase() === 'iclr'
    ) {
      venueNative10 = clamp(vnPrimary, 0, 10);
    }
  }

  const baseRating10 = direct !== null
    ? clamp(direct, 0, 10)
    : (venueNative10 !== null ? venueNative10 : mapOverallScoreToRating10(rawScore !== null ? rawScore : effectiveScore));

  // Only blocking severities (P0 / P1) cap calibrated 10-pt rating; routine minor P2 polish still
  // clamps R3 effectiveScore (<= +1) for v0.2 Contract 5 compatibility without squashing Oral/Spotlight
  // panels (8/10) down to 6.0.
  const isBlockingCap = highestUnresolvedSeverity === 'P0' || highestUnresolvedSeverity === 'P1';
  if (isBlockingCap && rawScore !== null && effectiveScore < rawScore) {
    return Math.min(baseRating10, mapOverallScoreToRating10(effectiveScore));
  }
  return baseRating10;
}

function buildEmptyMathGateResult(venueSpec, dimensionFloors, blockReasons, ruleTrace, qualityAudit, denoiseMode) {
  return {
    verdict: 'PARTIAL_HALTED',
    venueNativeDecision: mapVerdictToVenueNativeDecision('PARTIAL_HALTED', 0, venueSpec),
    meanEffectiveScore: 0,
    rawMeanEffectiveScore: 0,
    confidenceWeightedMean: 0,
    qualityWeightedMean: 0,
    denoisedMeanEffectiveScore: 0,
    denoisedScoreSpread: 0,
    meanDeltaFromDenoising: 0,
    equivalentRating10: 0,
    rawEquivalentRating10: 0,
    denoisedEquivalentRating10: 0,
    scoreSpread: 0,
    globalDMin: 0,
    dimensionFloors: { ...dimensionFloors },
    highConfidenceRejectVeto: false,
    vetoSeats: [],
    suppressedLowQualityVetoes: [],
    arbitrationTriggered: false,
    championSeats: [],
    blockReasons,
    capViolations: [],
    anchorViolations: [],
    ballotErrors: [],
    seatEvaluations: [],
    subscoreSummary: {
      available: false,
      meanSoundness: null,
      minSoundness: null,
      meanPresentation: null,
      meanContribution: null,
      soundnessFloorBreached: false,
      suppressedBadSoundnessFloorSeatIds: [],
      presentationWarningSeats: [],
      contradictionSeatIds: [],
    },
    acceptProbability: 0,
    tierPrediction: 'halted',
    tierProbabilities: { oral: 0, spotlight: 0, poster: 0, reject: 1 },
    qualityAudit,
    calibration: {
      modelVersion: 'v0.3.0',
      denoiseMode,
      probabilitySource: 'halted_no_valid_ballots',
      logit: null,
      rawAcceptProbability: 0,
      featuresUsed: null,
    },
    ruleTrace,
  };
}

export function evaluateMathGate(ballots, venueSpec = null, opts = {}) {
  const list = Array.isArray(ballots) ? ballots : [];
  const cal = opts.calibrationConfig || DEFAULT_AC_GATE_CALIBRATION;
  const agg = cal.aggregation || DEFAULT_AC_GATE_CALIBRATION.aggregation;
  const thresholds = cal.verdictThresholds || DEFAULT_AC_GATE_CALIBRATION.verdictThresholds;

  const enableQualityWeighting = opts.enableQualityWeighting !== false;
  const denoiseMode = !enableQualityWeighting
    ? 'off'
    : (['weighted', 'exclude_flagged', 'off'].includes(String(opts.denoiseMode || ''))
      ? String(opts.denoiseMode)
      : (agg.defaultDenoiseMode || 'weighted'));
  const scanProseSeverity = opts.scanProseSeverity !== false;
  const validAnchorsSet = normalizeValidAnchorsSet(opts.validAnchors);
  const even6Panel = isEven6Panel(list, venueSpec, opts);
  const scaleIsEven6 = even6Panel ? 1 : 0;

  const blockReasons = [];
  const capViolations = [];
  const anchorViolations = [];
  const ballotErrors = [];
  const suppressedLowQualityVetoes = [];
  const ruleTrace = [];

  const dimensionFloors = Object.create(null);
  for (const dim of REQUIRED_DIMENSIONS) {
    dimensionFloors[dim] = null;
  }

  if (list.length === 0) {
    blockReasons.push('NO_VOTING_BALLOTS');
    ruleTrace.push({
      id: 'R1_FORCED_STANCE',
      name: 'Forced Non-Zero Stance',
      passed: false,
      status: 'FAIL',
      summary: 'No voting ballots provided.',
      inputs: { ballotCount: 0 },
    });
    const emptyQualityAudit = auditPanelQuality([], opts.panelContext || {}, { validAnchors: validAnchorsSet });
    return buildEmptyMathGateResult(venueSpec, dimensionFloors, blockReasons, ruleTrace, emptyQualityAudit, denoiseMode);
  }

  // Run 6-signal Reviewer Quality & Bad-Reviewer Audit across the full panel
  const qualityAudit = opts.qualityAudit && typeof opts.qualityAudit === 'object' && Array.isArray(opts.qualityAudit.seatAudits)
    ? opts.qualityAudit
    : auditPanelQuality(
      list,
      { ...(opts.panelContext || {}), venueSpec, validAnchors: validAnchorsSet },
      {
        validAnchors: validAnchorsSet,
        inputFormat: opts.inputFormat || opts.panelContext?.inputFormat,
        expectFullProse: opts.expectFullProse ?? opts.panelContext?.expectFullProse,
        aiSlopScorer: opts.aiSlopScorer,
      }
    );

  const seatEvaluations = [];
  let totalUnresolvedP0 = 0;
  let totalAnchoredP0 = 0;
  let totalUnresolvedP1 = 0;
  let totalAnchoredP1 = 0;
  let totalUnresolvedP2 = 0;

  const gamma = toFiniteNumberOrNull(agg.qualityExponentGamma) ?? 0.5;
  const alphaC = toFiniteNumberOrNull(agg.confidenceExponentAlpha) ?? 0.5;
  const qFloor = toFiniteNumberOrNull(agg.qualityWeightFloor) ?? 0.05;
  const vetoQFloor = toFiniteNumberOrNull(agg.vetoQualityFloor) ?? 0.55;
  const soundQMin = toFiniteNumberOrNull(agg.soundnessFloorQualityMin) ?? 0.55;

  for (let i = 0; i < list.length; i += 1) {
    const ballot = list[i] && typeof list[i] === 'object' ? list[i] : {};
    const rawSeatId = String(ballot.seatId || ballot.reviewer_id || `seat-${i + 1}`);
    const seatId = FORBIDDEN_PROTO_KEYS.has(rawSeatId) ? `seat-${i + 1}` : rawSeatId;
    const mb = ballot.mathGateBallot && typeof ballot.mathGateBallot === 'object' ? ballot.mathGateBallot : ballot;
    const rawScore = mb.overallScore;
    const rawScoreStr = typeof rawScore === 'string' ? rawScore.trim().toUpperCase() : '';

    // Rule 1: Forced Stance check
    const isForbiddenToken = ['0', 'NEUTRAL', 'ABSTAIN', 'BORDERLINE', 'MAYBE', 'IT_DEPENDS'].includes(rawScoreStr);
    const numericScore = typeof rawScore === 'number' ? rawScore : Number.NaN;
    const scoreValid = !isForbiddenToken && Number.isInteger(numericScore) && VALID_OVERALL_SCORES.includes(numericScore);

    if (!scoreValid) {
      const msg = `${seatId}: FORCED_STANCE_VIOLATION invalid overallScore=${JSON.stringify(rawScore)} (must be in {-3,-2,-1,+1,+2,+3})`;
      ballotErrors.push(msg);
      continue;
    }

    // P2-QG-4 fix: strict finite numeric parsing rejecting "", null, boolean
    const rawConf = toFiniteNumberOrNull(mb.confidence)
      ?? toFiniteNumberOrNull(ballot.venueNative?.confidence)
      ?? toFiniteNumberOrNull(ballot.confidence_raw)
      ?? 3;
    const confidence = Math.max(1, Math.min(5, Math.round(rawConf)));

    // Rule 2: 10-Dimension weakest-link floor
    const dims = mb.dimensions && typeof mb.dimensions === 'object' ? mb.dimensions : {};
    const normalizedDims = {};
    let seatDMin = 3;
    for (const dim of REQUIRED_DIMENSIONS) {
      const parsedVal = toFiniteNumberOrNull(dims[dim]);
      const val = parsedVal !== null ? Math.max(0, Math.min(3, Math.round(parsedVal))) : 0;
      normalizedDims[dim] = val;
      if (val < seatDMin) seatDMin = val;
      if (dimensionFloors[dim] === null || val < dimensionFloors[dim]) {
        dimensionFloors[dim] = val;
      }
    }

    // Rule 3: Severity Score Cap + Evidence Anchor verification (+ optional validAnchors check)
    const structuredFindings = Array.isArray(mb.findings) ? mb.findings : [];
    let highestUnresolvedSeverity = null;
    let seatAnchoredP0 = 0;
    let seatAnchoredP1 = 0;
    let seatUnresolvedP0 = 0;
    let seatUnresolvedP1 = 0;
    let seatUnresolvedP2 = 0;

    for (const finding of structuredFindings) {
      if (!finding || typeof finding !== 'object' || finding.resolved === true) continue;
      const sev = String(finding.severity || '').toUpperCase();
      if (!SEVERITY_RANK[sev]) continue;

      const syntaxValid = isValidEvidenceAnchor(finding.evidenceAnchor);
      const existsInDossier = validAnchorsSet ? isValidEvidenceAnchor(finding.evidenceAnchor, validAnchorsSet) : syntaxValid;
      const anchorValid = syntaxValid && existsInDossier;

      if ((sev === 'P0' || sev === 'P1') && !anchorValid) {
        const tag = syntaxValid && !existsInDossier ? 'HALLUCINATED_ANCHOR' : 'MISSING_OR_INVALID_ANCHOR';
        anchorViolations.push(
          `${seatId}: finding ${finding.id || 'unnamed'} (${sev}) ${tag} (${JSON.stringify(finding.evidenceAnchor || '')})`
        );
      }

      if (sev === 'P0') {
        seatUnresolvedP0 += 1;
        totalUnresolvedP0 += 1;
        if (anchorValid) {
          seatAnchoredP0 += 1;
          totalAnchoredP0 += 1;
        }
      } else if (sev === 'P1') {
        seatUnresolvedP1 += 1;
        totalUnresolvedP1 += 1;
        if (anchorValid) {
          seatAnchoredP1 += 1;
          totalAnchoredP1 += 1;
        }
      } else if (sev === 'P2') {
        seatUnresolvedP2 += 1;
        totalUnresolvedP2 += 1;
      }

      if (!highestUnresolvedSeverity || SEVERITY_RANK[sev] > SEVERITY_RANK[highestUnresolvedSeverity]) {
        highestUnresolvedSeverity = sev;
      }
    }

    // Prose-safe severity scan (P1-QG-1 fix: filters lines matching resolved structured findings!)
    let proseScan = { tags: [], counts: { P0: 0, P1: 0, P2: 0 }, highestSeverity: null, ignoredCandidates: [] };
    if (scanProseSeverity) {
      proseScan = parseSeverityTagsSafe(collectProseForSeverityScan(ballot, structuredFindings));
      if (proseScan.highestSeverity) {
        const proseSev = proseScan.highestSeverity;
        if (!highestUnresolvedSeverity || SEVERITY_RANK[proseSev] > SEVERITY_RANK[highestUnresolvedSeverity]) {
          highestUnresolvedSeverity = proseSev;
          if (proseSev === 'P0') {
            seatUnresolvedP0 += 1;
            totalUnresolvedP0 += 1;
          } else if (proseSev === 'P1') {
            seatUnresolvedP1 += 1;
            totalUnresolvedP1 += 1;
          } else if (proseSev === 'P2') {
            seatUnresolvedP2 += 1;
            totalUnresolvedP2 += 1;
          }
        }
      }
    }

    let effectiveScore = numericScore;
    if (highestUnresolvedSeverity) {
      const cap = SEVERITY_CAP[highestUnresolvedSeverity];
      if (effectiveScore > cap) {
        effectiveScore = cap;
        capViolations.push(
          `${seatId}: SEVERITY_SCORE_CAP clamped ${fmtSigned(numericScore)} -> ${fmtSigned(effectiveScore)} due to unresolved ${highestUnresolvedSeverity}`
        );
      }
    }

    // Attach Reviewer Quality audit for this seat
    const qa = qualityAudit.seatAudits[i] || qualityAudit.bySeatId?.[seatId] || null;
    const qualityScore = qa ? qa.qualityScore : 1.0;
    const qualityTier = qa ? qa.qualityTier : 'HIGH';
    const qualityFlags = qa ? [...qa.flags] : [];
    const qualityReasons = qa ? [...qa.reasons] : [];
    const aiSlopScore = qa?.signals?.aiSlopReview?.aiSlopScore ?? 0;
    const excludedFromClean = Boolean(qa?.excludedFromClean);
    const loneWolfProtected = Boolean(qa?.loneWolfProtected);
    const loneWolfProtectionReason = qa?.loneWolfProtectionReason || null;
    const downweighted = Boolean(qa?.downweighted);

    const qualityWeightMultiplier = round4(Math.max(qFloor, Math.pow(clamp(qualityScore, 0.01, 1), gamma)));
    const smoothWeight = qualityWeightMultiplier * Math.pow(confidence, alphaC);
    let effectiveWeight = smoothWeight;
    if (denoiseMode === 'off') {
      effectiveWeight = confidence;
    } else if (denoiseMode === 'exclude_flagged') {
      effectiveWeight = excludedFromClean ? 0 : smoothWeight;
    }

    // Rule 4: Quality-Gated High-Confidence Reject Veto (preserves anchored P0 & substantiated lone wolves!)
    const hasAnchoredBlocker = seatAnchoredP0 > 0 || seatAnchoredP1 > 0;
    const rawVetoEligible = effectiveScore <= -2 && confidence >= 4 && hasAnchoredBlocker;
    const hasDisqualifyingVetoFlags = qualityFlags.includes(QUALITY_FLAGS.EFFORT_SHALLOW)
      || qualityFlags.includes(QUALITY_FLAGS.AI_SLOP_REVIEW)
      || (qa?.signals?.subscoreContradiction?.penalty ?? 0) >= 0.85
      || Boolean(qa?.signals?.effortShallow?.spamPaddingDetected);

    let triggersVeto = false;
    if (rawVetoEligible) {
      const passesQualityGate = denoiseMode === 'off'
        || seatAnchoredP0 > 0
        || loneWolfProtected
        || (!excludedFromClean && qualityScore >= vetoQFloor && !hasDisqualifyingVetoFlags);

      if (passesQualityGate) {
        triggersVeto = true;
      } else {
        suppressedLowQualityVetoes.push({
          seatId,
          qualityScore,
          flags: qualityFlags,
          reason: `Suppressed low-quality P1 reject veto (qualityScore=${qualityScore} < ${vetoQFloor} or disqualifying flags: ${qualityFlags.join(', ') || 'low quality'}).`,
        });
      }
    }

    // Champion guard: excluded / low-quality rubber-stampers cannot qualify as unencumbered champions
    const qualityAllowsChampion = denoiseMode === 'off' || (!excludedFromClean && qualityScore >= 0.50);
    const isChampion = effectiveScore >= 2
      && confidence >= 3
      && seatUnresolvedP0 === 0
      && seatUnresolvedP1 === 0
      && qualityAllowsChampion;

    // Sub-score extraction & soundness=1 floor check
    const subscores = extractExplicitVenueSubscores(ballot);
    const subscoreFloorBreached = subscores.soundness !== null
      && subscores.soundness <= 1
      && (denoiseMode === 'off' || loneWolfProtected || (!excludedFromClean && qualityScore >= soundQMin));

    const rawSeatRating10 = extractRawRating10FromBallot(ballot, effectiveScore, highestUnresolvedSeverity, venueSpec);
    const equivalentRating10 = round3(rawSeatRating10);
    const harmonizedRating10 = round3(harmonizeRating10(rawSeatRating10, even6Panel));

    seatEvaluations.push({
      seatId,
      rawScore: numericScore,
      effectiveScore,
      equivalentRating10,
      harmonizedRating10,
      confidence,
      seatDMin,
      dimensions: normalizedDims,
      highestUnresolvedSeverity,
      unresolvedCounts: { P0: seatUnresolvedP0, P1: seatUnresolvedP1, P2: seatUnresolvedP2 },
      anchoredBlockerCounts: { P0: seatAnchoredP0, P1: seatAnchoredP1 },
      triggersVeto,
      isChampion,
      proseSeverityScan: proseScan.counts,
      qualityScore,
      qualityTier,
      qualityFlags,
      qualityReasons,
      aiSlopScore,
      qualityWeightMultiplier,
      effectiveWeight: round4(effectiveWeight),
      _smoothWeight: smoothWeight,
      downweighted,
      excludedFromClean,
      loneWolfProtected,
      loneWolfProtectionReason,
      subscores,
      subscoreFloorBreached,
    });
  }

  // Compute global dimension floor
  const resolvedFloors = {};
  let globalDMin = seatEvaluations.length > 0 ? 3 : 0;
  for (const dim of REQUIRED_DIMENSIONS) {
    const v = dimensionFloors[dim] === null ? 0 : dimensionFloors[dim];
    resolvedFloors[dim] = v;
    if (v < globalDMin) globalDMin = v;
  }

  // Rule 5 & Rule 7: Raw, Confidence-Weighted, Quality-Weighted & Clean-Excluded Means
  const validCount = seatEvaluations.length;
  let rawSum = 0;
  let rawR10Sum = 0;
  let confWeightedSum = 0;
  let confSum = 0;
  let smoothWeightedSum = 0;
  let smoothR10Sum = 0;
  let smoothWeightSum = 0;
  let cleanWeightedSum = 0;
  let cleanR10Sum = 0;
  let cleanWeightSum = 0;
  let minEff = Infinity;
  let maxEff = -Infinity;

  for (const s of seatEvaluations) {
    rawSum += s.effectiveScore;
    rawR10Sum += s.equivalentRating10;
    confWeightedSum += s.effectiveScore * s.confidence;
    confSum += s.confidence;
    smoothWeightedSum += s.effectiveScore * s._smoothWeight;
    smoothR10Sum += s.equivalentRating10 * s._smoothWeight;
    smoothWeightSum += s._smoothWeight;
    if (!s.excludedFromClean) {
      cleanWeightedSum += s.effectiveScore * s._smoothWeight;
      cleanR10Sum += s.equivalentRating10 * s._smoothWeight;
      cleanWeightSum += s._smoothWeight;
    }
    if (s.effectiveScore < minEff) minEff = s.effectiveScore;
    if (s.effectiveScore > maxEff) maxEff = s.effectiveScore;
  }

  // Panel safety fallback if every valid seat was marked excluded
  let cleanSeats = seatEvaluations.filter((s) => !s.excludedFromClean);
  if (cleanSeats.length === 0 && validCount > 0) {
    const keepK = validCount >= 3 ? 2 : 1;
    cleanSeats = [...seatEvaluations].sort((a, b) => b.qualityScore - a.qualityScore).slice(0, keepK);
    cleanWeightedSum = 0;
    cleanR10Sum = 0;
    cleanWeightSum = 0;
    for (const s of cleanSeats) {
      cleanWeightedSum += s.effectiveScore * s._smoothWeight;
      cleanR10Sum += s.equivalentRating10 * s._smoothWeight;
      cleanWeightSum += s._smoothWeight;
    }
  }

  const rawMeanEffectiveScore = validCount > 0 ? round3(rawSum / validCount) : 0;
  const confidenceWeightedMean = confSum > 0 ? round3(confWeightedSum / confSum) : 0;
  const qualityWeightedMean = smoothWeightSum > 0 ? round3(smoothWeightedSum / smoothWeightSum) : confidenceWeightedMean;
  const denoisedMeanEffectiveScore = cleanWeightSum > 0 ? round3(cleanWeightedSum / cleanWeightSum) : qualityWeightedMean;

  const rawEquivalentRating10 = validCount > 0 ? round3(rawR10Sum / validCount) : 0;
  const smoothEquivalentRating10 = smoothWeightSum > 0 ? round3(smoothR10Sum / smoothWeightSum) : rawEquivalentRating10;
  const denoisedEquivalentRating10 = cleanWeightSum > 0 ? round3(cleanR10Sum / cleanWeightSum) : smoothEquivalentRating10;

  let meanEffectiveScore = qualityWeightedMean;
  let equivalentRating10 = smoothEquivalentRating10;
  if (denoiseMode === 'off') {
    meanEffectiveScore = confidenceWeightedMean;
    equivalentRating10 = confSum > 0
      ? round3(seatEvaluations.reduce((acc, s) => acc + s.equivalentRating10 * s.confidence, 0) / confSum)
      : rawEquivalentRating10;
  } else if (denoiseMode === 'exclude_flagged') {
    meanEffectiveScore = denoisedMeanEffectiveScore;
    equivalentRating10 = denoisedEquivalentRating10;
  }

  const meanDeltaFromDenoising = round3(qualityWeightedMean - confidenceWeightedMean);
  const scoreSpread = validCount > 0 ? maxEff - minEff : 0;
  const denoisedScoreSpread = cleanSeats.length > 0
    ? Math.max(...cleanSeats.map((s) => s.effectiveScore)) - Math.min(...cleanSeats.map((s) => s.effectiveScore))
    : 0;
  const arbitrationTriggered = (denoiseMode === 'exclude_flagged' ? denoisedScoreSpread : scoreSpread) >= 4;

  const vetoSeats = seatEvaluations.filter((s) => s.triggersVeto).map((s) => s.seatId);
  const highConfidenceRejectVeto = vetoSeats.length > 0;
  const championSeats = seatEvaluations.filter((s) => s.isChampion).map((s) => s.seatId);

  // Rule 8: Sub-Score Summary & Asymmetric Soundness=1 Floor
  const activeWeightOf = (s) => {
    if (denoiseMode === 'off') return s.confidence;
    if (denoiseMode === 'exclude_flagged') return cleanSeats.includes(s) ? s._smoothWeight : 0;
    return s._smoothWeight;
  };

  let soundWSum = 0;
  let soundW = 0;
  let presWSum = 0;
  let presW = 0;
  let contribWSum = 0;
  let contribW = 0;
  let minCleanSoundness = null;
  let minAllSoundness = null;
  const suppressedBadSoundnessFloorSeatIds = [];
  const presentationWarningSeats = [];
  const contradictionSeatIds = [];

  for (const s of seatEvaluations) {
    const w = activeWeightOf(s);
    if (s.qualityFlags.includes(QUALITY_FLAGS.SUBSCORE_CONTRADICTION)) {
      contradictionSeatIds.push(s.seatId);
    }
    if (s.subscores.soundness !== null) {
      if (minAllSoundness === null || s.subscores.soundness < minAllSoundness) {
        minAllSoundness = s.subscores.soundness;
      }
      soundWSum += s.subscores.soundness * w;
      soundW += w;
      const isCleanSeat = cleanSeats.includes(s);
      if (isCleanSeat) {
        if (minCleanSoundness === null || s.subscores.soundness < minCleanSoundness) {
          minCleanSoundness = s.subscores.soundness;
        }
      } else if (s.subscores.soundness <= 1) {
        suppressedBadSoundnessFloorSeatIds.push(s.seatId);
      }
    }
    if (s.subscores.presentation !== null) {
      presWSum += s.subscores.presentation * w;
      presW += w;
      if (s.subscores.presentation <= 1 && cleanSeats.includes(s)) {
        presentationWarningSeats.push(s.seatId);
      }
    }
    if (s.subscores.contribution !== null) {
      contribWSum += s.subscores.contribution * w;
      contribW += w;
    }
  }

  const subscoresAvailable = soundW > 0 && contribW > 0;
  const meanSoundness = soundW > 0 ? round3(soundWSum / soundW) : null;
  const meanPresentation = presW > 0 ? round3(presWSum / presW) : null;
  const meanContribution = contribW > 0 ? round3(contribWSum / contribW) : null;
  const soundnessFloorBreached = seatEvaluations.some((s) => s.subscoreFloorBreached);

  const subscoreSummary = {
    available: subscoresAvailable,
    meanSoundness,
    minSoundness: minCleanSoundness ?? minAllSoundness,
    meanPresentation,
    meanContribution,
    soundnessFloorBreached,
    suppressedBadSoundnessFloorSeatIds,
    presentationWarningSeats,
    contradictionSeatIds,
  };

  // Rule 9: Extract Exact 12 Core + 5 Sub-Score Features & Predict Calibrated P(Accept) + 4-Tier Simplex
  let activeWSum = 0;
  let activeR10Sum = 0;
  let activeStanceSum = 0;
  let posW = 0;
  let negW = 0;
  let champW = 0;
  let strongRejW = 0;
  let posConfSum = 0;
  let negConfSum = 0;
  let posQSum = 0;
  let posQCount = 0;
  let negQSum = 0;
  let negQCount = 0;

  for (const s of seatEvaluations) {
    const w = activeWeightOf(s);
    const rFeat = s.harmonizedRating10;
    activeWSum += w;
    activeR10Sum += w * rFeat;
    activeStanceSum += w * s.effectiveScore;
    if (rFeat >= 5.5) {
      posW += w;
      posConfSum += w * s.confidence;
      posQSum += s.qualityScore;
      posQCount += 1;
    } else {
      negW += w;
      negConfSum += w * s.confidence;
      negQSum += s.qualityScore;
      negQCount += 1;
    }
    if (rFeat >= 7.5) champW += w;
    if (rFeat <= 3.5) strongRejW += w;
  }

  const safeW = activeWSum > 0 ? activeWSum : 1;
  const qwR10 = activeR10Sum / safeW;
  const qwStance = activeStanceSum / safeW;
  const cleanR10s = cleanSeats.map((s) => s.harmonizedRating10);
  const minClean = cleanR10s.length > 0 ? Math.min(...cleanR10s) : 0;
  const maxClean = cleanR10s.length > 0 ? Math.max(...cleanR10s) : 0;
  const cleanR10Mean = cleanR10s.length > 0 ? cleanR10s.reduce((a, b) => a + b, 0) / cleanR10s.length : 0;
  const stdClean = cleanR10s.length > 0
    ? Math.sqrt(cleanR10s.reduce((acc, v) => acc + (v - cleanR10Mean) ** 2, 0) / cleanR10s.length)
    : 0;

  const posShare = posW / safeW;
  const champShare = champW / safeW;
  const strongRejShare = strongRejW / safeW;
  let confAsym = 0;
  let qualityAsym = 0;
  if (posQCount > 0 && negQCount > 0) {
    const cp = posW > 0 ? posConfSum / posW : 3.0;
    const cn = negW > 0 ? negConfSum / negW : 3.0;
    confAsym = cp - cn;
    qualityAsym = (posQSum / posQCount) - (negQSum / negQCount);
  }
  const meanQuality = validCount > 0
    ? seatEvaluations.reduce((acc, s) => acc + s.qualityScore, 0) / validCount
    : 0;

  const modelSoundFloor1 = subscoresAvailable
    ? ((minCleanSoundness ?? minAllSoundness ?? 4) <= 1.0 ? 1 : 0)
    : null;

  const modelFeatures = {
    qw_r10: qwR10,
    qw_stance: qwStance,
    min_clean: minClean,
    max_clean: maxClean,
    std_clean: stdClean,
    pos_share: posShare,
    champ_share: champShare,
    strong_rej_share: strongRejShare,
    conf_asym: confAsym,
    quality_asym: qualityAsym,
    mean_quality: meanQuality,
    scale_is_even6: scaleIsEven6,
    sound_qw: meanSoundness,
    contrib_qw: meanContribution,
    pres_qw: meanPresentation,
    sound_x_contrib: meanSoundness !== null && meanContribution !== null
      ? (meanSoundness - 2.5) * (meanContribution - 2.5)
      : null,
    soundness_floor_1: modelSoundFloor1,
  };

  const venueDecisionTiers = Array.isArray(venueSpec?.reviewForm?.decisionTiers)
    ? venueSpec.reviewForm.decisionTiers.map((t) => String(t))
    : [];
  const venueHasOralNoSpotlight = venueDecisionTiers.length > 0
    && venueDecisionTiers.some((t) => /\boral\b/i.test(t))
    && !venueDecisionTiers.some((t) => /\b(?:spotlight|highlight)\b/i.test(t));
  const spotlightFreeVenue = opts.spotlightFreeVenue !== undefined
    ? Boolean(opts.spotlightFreeVenue)
    : venueHasOralNoSpotlight;

  const pred = validCount > 0
    ? predictCalibratedAcceptance(modelFeatures, cal, {
      calibrationMethod: opts.calibrationMethod,
      useFullSubscoresModel: opts.useFullSubscoresModel,
      useSoundnessFloorModel: opts.useSoundnessFloorModel,
      spotlightFreeVenue,
    })
    : {
      acceptProbability: 0,
      rawAcceptProbability: 0,
      logit: null,
      probabilitySource: 'halted_no_valid_ballots',
      tierPrediction: 'halted',
      tierProbabilities: { oral: 0, spotlight: 0, poster: 0, reject: 1 },
      conditionalTierProbs: { highlightGivenAccept: 0, oralGivenHighlight: 0, oralGivenAccept: null, spotlightFree: false, usedSubscores: false },
    };

  // Assemble deterministic block reasons
  if (ballotErrors.length > 0) {
    blockReasons.push(`FORCED_STANCE_VIOLATION (${ballotErrors.length} invalid ballot(s))`);
  }
  if (totalUnresolvedP0 > 0) {
    blockReasons.push(`UNRESOLVED_P0_DEFECT (${totalUnresolvedP0})`);
  }
  if (totalUnresolvedP1 > 0) {
    blockReasons.push(`UNRESOLVED_P1_DEFECT (${totalUnresolvedP1})`);
  }
  if (globalDMin < 1) {
    const zeroDims = Object.entries(resolvedFloors).filter(([, v]) => v < 1).map(([k]) => k);
    blockReasons.push(`CHARTER_BUCKET_FLOOR_BREACHED (D_min < 1: ${zeroDims.join(', ')})`);
  }
  if (soundnessFloorBreached) {
    blockReasons.push('SUBSTANTIATED_SOUNDNESS_FLOOR_BREACHED (soundness = 1)');
  }
  if (highConfidenceRejectVeto) {
    blockReasons.push(`HIGH_CONFIDENCE_REJECT_VETO (${vetoSeats.join(', ')})`);
  }
  if (opts.incompletePackage === true) {
    blockReasons.push('INCOMPLETE_MANUSCRIPT_PACKAGE');
  }

  // Deterministic verdict decision (100% preserves AreaChair non-overridable safety invariants!)
  let verdict = 'ACCEPT';
  const strongRejectCount = seatEvaluations.filter((s) => s.effectiveScore <= -2 && (denoiseMode === 'off' || !s.excludedFromClean)).length;
  const activeSeatCountForMajority = denoiseMode === 'off' ? validCount : Math.max(1, cleanSeats.length);

  if (ballotErrors.length > 0 || validCount === 0 || opts.partialHalted === true) {
    verdict = 'PARTIAL_HALTED';
  } else if (opts.verdictMode === 'calibrated') {
    // OpenReview benchmark calibrated verdict mode (still obeys explicit P0/P1/veto if present)
    if (totalAnchoredP0 > 0 || (highConfidenceRejectVeto && meanEffectiveScore < 0)) {
      verdict = 'REJECT';
    } else if (opts.incompletePackage === true) {
      verdict = 'CONDITIONAL_INCOMPLETE_PACKAGE';
    } else if (pred.acceptProbability >= thresholds.acceptProbMin) {
      verdict = 'ACCEPT';
    } else if (pred.acceptProbability >= thresholds.minorRevisionProbMin) {
      verdict = 'MINOR_REVISION';
    } else if (pred.acceptProbability >= thresholds.majorRevisionProbMin) {
      verdict = 'MAJOR_REVISION';
    } else {
      verdict = 'REJECT';
    }
  } else if (
    (totalAnchoredP0 > 0 && (highConfidenceRejectVeto || meanEffectiveScore <= -0.5 || globalDMin === 0 || totalAnchoredP0 >= 2))
    || (totalUnresolvedP0 > 0 && meanEffectiveScore <= -1.0)
    || meanEffectiveScore <= -1.25
    || (highConfidenceRejectVeto && meanEffectiveScore < 0)
    || strongRejectCount > activeSeatCountForMajority / 2
  ) {
    verdict = 'REJECT';
  } else if (opts.incompletePackage === true) {
    verdict = 'CONDITIONAL_INCOMPLETE_PACKAGE';
  } else if (
    highConfidenceRejectVeto
    || totalUnresolvedP0 > 0
    || totalUnresolvedP1 > 0
    || globalDMin < 1
    || soundnessFloorBreached
    || meanEffectiveScore < 0.5
  ) {
    verdict = 'MAJOR_REVISION';
  } else if (meanEffectiveScore < 1.25 || (totalUnresolvedP2 >= validCount && meanEffectiveScore < 1.5)) {
    verdict = 'MINOR_REVISION';
  } else {
    verdict = 'ACCEPT';
  }

  // Probability-Verdict consistency caps (only applied in native strict-gate mode, never distorting benchmark AUC)
  const applyHardProbCaps = opts.applyHardProbCaps !== false && opts.verdictMode !== 'calibrated';
  let acceptProbability = pred.acceptProbability;
  let tierProbabilities = pred.tierProbabilities;
  let tierPrediction = pred.tierPrediction;

  if (verdict === 'PARTIAL_HALTED') {
    acceptProbability = 0;
    tierProbabilities = { oral: 0, spotlight: 0, poster: 0, reject: 1 };
    tierPrediction = 'halted';
  } else if (applyHardProbCaps) {
    const hasHardBlocker = verdict === 'REJECT' || highConfidenceRejectVeto || totalUnresolvedP0 > 0;
    if (hasHardBlocker && acceptProbability > thresholds.hardBlockerAcceptProbCap) {
      acceptProbability = round4(thresholds.hardBlockerAcceptProbCap);
      tierProbabilities = buildTierSimplexForCappedAcceptProb(acceptProbability, pred.conditionalTierProbs);
      tierPrediction = 'reject';
    } else if (
      (soundnessFloorBreached || globalDMin < 1 || totalUnresolvedP1 > 0)
      && acceptProbability > thresholds.soundnessFloorAcceptProbCap
    ) {
      acceptProbability = round4(thresholds.soundnessFloorAcceptProbCap);
      tierProbabilities = buildTierSimplexForCappedAcceptProb(acceptProbability, pred.conditionalTierProbs);
      tierPrediction = 'reject';
    }
  }

  const venueNativeDecision = mapVerdictToVenueNativeDecision(verdict, meanEffectiveScore, venueSpec, tierPrediction);

  // Strip internal _smoothWeight from public seatEvaluations
  const cleanSeatEvaluations = seatEvaluations.map(({ _smoothWeight, ...rest }) => rest);

  // Build transparent Glass-Box ruleTrace (R1..R6 preserved + R7..R9 added)
  ruleTrace.push(
    {
      id: 'R1_FORCED_STANCE',
      name: 'Forced Non-Zero Stance',
      passed: ballotErrors.length === 0,
      status: ballotErrors.length === 0 ? 'PASS' : 'FAIL',
      summary: ballotErrors.length === 0
        ? `All ${validCount} seat(s) cast valid forced non-zero stances in {-3,-2,-1,+1,+2,+3}.`
        : `${ballotErrors.length} ballot(s) violated forced-stance requirement (0/NEUTRAL/ABSTAIN forbidden).`,
      inputs: { totalBallots: list.length, validBallots: validCount, invalidBallots: ballotErrors.length },
      details: ballotErrors,
    },
    {
      id: 'R2_DIMENSION_FLOOR',
      name: '10-Dimension Charter Weakest-Link Floor (D_min >= 1)',
      passed: globalDMin >= 1,
      status: globalDMin >= 1 ? 'PASS' : 'FAIL',
      summary: globalDMin >= 1
        ? `Global weakest-link floor D_min = ${globalDMin} >= 1 across all 10 dimensions.`
        : `Weakest-link floor breached (D_min = ${globalDMin} < 1); unconditional ACCEPT blocked.`,
      inputs: { globalDMin, dimensionFloors: resolvedFloors },
      details: Object.entries(resolvedFloors).filter(([, v]) => v < 1).map(([k, v]) => `${k}=${v}`),
    },
    {
      id: 'R3_SEVERITY_SCORE_CAP',
      name: 'Severity Score Cap & Evidence Anchor Enforcement',
      passed: capViolations.length === 0 && anchorViolations.length === 0,
      status: (capViolations.length > 0 || anchorViolations.length > 0) ? 'TRIGGERED' : 'PASS',
      summary: capViolations.length > 0
        ? `Clamped ${capViolations.length} soft-verdict score(s) (unresolved P0=${totalUnresolvedP0}, P1=${totalUnresolvedP1}, P2=${totalUnresolvedP2}).`
        : `No soft-verdict clamps needed (unresolved P0=${totalUnresolvedP0}, P1=${totalUnresolvedP1}, P2=${totalUnresolvedP2}).`,
      inputs: {
        unresolvedP0: totalUnresolvedP0,
        unresolvedP1: totalUnresolvedP1,
        unresolvedP2: totalUnresolvedP2,
        clampedSeats: capViolations.length,
        unanchoredViolations: anchorViolations.length,
      },
      details: [...capViolations, ...anchorViolations],
    },
    {
      id: 'R4_HIGH_CONF_REJECT_VETO',
      name: 'Quality-Gated High-Confidence Reject Veto (eff <= -2 & conf >= 4 & anchored P0/P1)',
      passed: !highConfidenceRejectVeto,
      status: highConfidenceRejectVeto ? 'TRIGGERED' : (suppressedLowQualityVetoes.length > 0 ? 'INFO' : 'PASS'),
      summary: highConfidenceRejectVeto
        ? `ACCEPT mechanically blocked by substantiated high-confidence reject veto from seat(s): ${vetoSeats.join(', ')}.`
        : (suppressedLowQualityVetoes.length > 0
          ? `Suppressed ${suppressedLowQualityVetoes.length} low-quality/unsubstantiated P1 veto attempt(s); no valid veto active.`
          : 'No seat met the High-Confidence Reject Veto threshold.'),
      inputs: { highConfidenceRejectVeto, vetoSeats, suppressedLowQualityVetoes },
      details: vetoSeats.length > 0 ? vetoSeats : suppressedLowQualityVetoes.map((v) => `${v.seatId}: ${v.reason}`),
    },
    {
      id: 'R5_CONF_WEIGHTED_DIVERGENCE',
      name: 'Quality x Confidence Weighted Mean & Divergence Arbitration (spread >= 4)',
      passed: !arbitrationTriggered,
      status: arbitrationTriggered ? 'TRIGGERED' : 'PASS',
      summary: arbitrationTriggered
        ? `Score spread ${scoreSpread} >= 4 triggered AC divergence arbitration (active mean=${meanEffectiveScore}, quality-weighted=${qualityWeightedMean}, conf-weighted=${confidenceWeightedMean}, raw=${rawMeanEffectiveScore}).`
        : `Score spread ${scoreSpread} < 4 (active mean=${meanEffectiveScore}, quality-weighted=${qualityWeightedMean}, conf-weighted=${confidenceWeightedMean}, raw=${rawMeanEffectiveScore}).`,
      inputs: {
        meanEffectiveScore,
        qualityWeightedMean,
        denoisedMeanEffectiveScore,
        confidenceWeightedMean,
        rawMeanEffectiveScore,
        scoreSpread,
        denoisedScoreSpread,
        arbitrationTriggered,
        championSeats,
      },
      details: cleanSeatEvaluations.map(
        (s) => `${s.seatId}: raw=${fmtSigned(s.rawScore)}, eff=${fmtSigned(s.effectiveScore)}, conf=${s.confidence}, q=${s.qualityScore}, w=${s.effectiveWeight}`
      ),
    },
    {
      id: 'R6_VENUE_TIER_MAPPING',
      name: 'Venue-Native Decision Tier Mapping',
      passed: true,
      status: 'INFO',
      summary: `Mapped deterministic verdict ${verdict} -> "${venueNativeDecision}" for ${venueSpec?.name || 'target venue'}.`,
      inputs: {
        verdict,
        venueId: venueSpec?.id || null,
        venueNativeDecision,
        tierPrediction,
        incompletePackage: Boolean(opts.incompletePackage),
      },
      details: blockReasons,
    },
    {
      id: 'R7_REVIEWER_QUALITY_DENOISING',
      name: '6-Signal Reviewer Quality Audit & Bad-Reviewer Denoising',
      passed: qualityAudit.flaggedSeatCount === 0,
      status: qualityAudit.flaggedSeatCount > 0 ? 'TRIGGERED' : (qualityAudit.loneWolfProtectedCount > 0 ? 'INFO' : 'PASS'),
      summary: qualityAudit.flaggedSeatCount > 0 || qualityAudit.loneWolfProtectedCount > 0
        ? `Mode=${denoiseMode}: flagged ${qualityAudit.flaggedSeatCount}/${validCount} seat(s) (${qualityAudit.excludedSeatCount} clean-excluded), protected ${qualityAudit.loneWolfProtectedCount} substantiated lone-wolf seat(s); mean delta ${fmtSigned(meanDeltaFromDenoising)}.`
        : `Mode=${denoiseMode}: all ${validCount} seat(s) passed 6-signal quality screening (mean q=${qualityAudit.meanQualityScore}).`,
      inputs: {
        denoiseMode,
        meanQualityScore: qualityAudit.meanQualityScore,
        flaggedSeatIds: qualityAudit.flaggedSeatIds,
        excludedSeatIds: qualityAudit.excludedSeatIds,
        loneWolfProtectedSeatIds: qualityAudit.loneWolfProtectedSeatIds,
        meanDeltaFromDenoising,
        panelSafetyFallbackApplied: qualityAudit.panelSafetyFallbackApplied,
      },
      details: cleanSeatEvaluations
        .filter((s) => s.qualityFlags.length > 0 || s.loneWolfProtected)
        .map((s) => `${s.seatId} [q=${s.qualityScore}, ${s.qualityTier}${s.loneWolfProtected ? ', LONE_WOLF_PROTECTED' : ''}]: ${s.qualityFlags.join(', ') || 'protected dissent'}`),
    },
    {
      id: 'R8_SUBSCORE_CONSISTENCY_FLOOR',
      name: 'Asymmetric Sub-Score Consistency & Substantiated Soundness Floor',
      passed: !soundnessFloorBreached && contradictionSeatIds.length === 0,
      status: soundnessFloorBreached ? 'FAIL' : (contradictionSeatIds.length > 0 || presentationWarningSeats.length > 0 ? 'TRIGGERED' : 'PASS'),
      summary: !subscoresAvailable
        ? 'Venue sub-scores (soundness/contribution) not present on ballots; relied on 10-dimension charter floor.'
        : (soundnessFloorBreached
          ? `Substantiated soundness=1 floor breached (meanSoundness=${meanSoundness}, meanContribution=${meanContribution}); unconditional ACCEPT blocked.`
          : `Sub-scores passed floor check (meanSoundness=${meanSoundness}, meanContribution=${meanContribution}, contradictions=${contradictionSeatIds.length}).`),
      inputs: subscoreSummary,
      details: [
        ...contradictionSeatIds.map((id) => `${id}: SUBSCORE_CONTRADICTION`),
        ...suppressedBadSoundnessFloorSeatIds.map((id) => `${id}: soundness=1 excluded (bad-reviewer seat)`),
        ...presentationWarningSeats.map((id) => `${id}: presentation=1 (soft revision advisory)`),
      ],
    },
    {
      id: 'R9_CALIBRATED_ACCEPT_TIER',
      name: 'Calibrated Accept Probability & 4-Tier Hierarchy (ICLR 2018-2026 v0.3.0)',
      passed: true,
      status: 'INFO',
      summary: `Calibrated P(Accept)=${(acceptProbability * 100).toFixed(1)}% -> tier "${tierPrediction}" (Oral ${(tierProbabilities.oral * 100).toFixed(1)}% · Spotlight ${(tierProbabilities.spotlight * 100).toFixed(1)}% · Poster ${(tierProbabilities.poster * 100).toFixed(1)}% · Reject ${(tierProbabilities.reject * 100).toFixed(1)}%).`,
      inputs: {
        acceptProbability,
        rawAcceptProbability: pred.rawAcceptProbability,
        tierPrediction,
        tierProbabilities,
        probabilitySource: pred.probabilitySource,
        scaleIsEven6,
      },
      details: [],
    }
  );

  if (opts.throwOnInvalidBallot === true && ballotErrors.length > 0) {
    const err = new Error(ballotErrors.join('; '));
    err.code = 'INVALID_BALLOT_NEUTRAL_SCORE';
    err.exitCode = 2;
    err.mathGate = { verdict, ballotErrors, ruleTrace };
    throw err;
  }

  return {
    verdict,
    venueNativeDecision,
    meanEffectiveScore,
    rawMeanEffectiveScore,
    confidenceWeightedMean,
    qualityWeightedMean,
    denoisedMeanEffectiveScore,
    denoisedScoreSpread,
    meanDeltaFromDenoising,
    equivalentRating10,
    rawEquivalentRating10,
    denoisedEquivalentRating10,
    scoreSpread,
    globalDMin,
    dimensionFloors: resolvedFloors,
    highConfidenceRejectVeto,
    vetoSeats,
    suppressedLowQualityVetoes,
    arbitrationTriggered,
    championSeats,
    blockReasons,
    capViolations,
    anchorViolations,
    ballotErrors,
    seatEvaluations: cleanSeatEvaluations,
    subscoreSummary,
    acceptProbability,
    tierPrediction,
    tierProbabilities,
    qualityAudit,
    calibration: {
      modelVersion: cal.modelVersion || 'v0.3.0',
      denoiseMode,
      probabilitySource: pred.probabilitySource,
      logit: pred.logit,
      rawAcceptProbability: pred.rawAcceptProbability,
      featuresUsed: {
        meanRating10: round3(qwR10),
        harmonizedMeanRating10: round3(qwR10),
        rawMeanRating10: rawEquivalentRating10,
        denoisedMeanRating10: denoisedEquivalentRating10,
        minRating10: round3(minClean),
        maxRating10: round3(maxClean),
        spread10: round3(maxClean - minClean),
        scaleIsEven6,
        meanConfidence: validCount > 0 ? round3(confSum / validCount) : 0,
        meanSoundness,
        meanContribution,
        meanPresentation,
        meanQualityScore: round3(meanQuality),
        excludedSeatCount: qualityAudit.excludedSeatCount,
        soundnessFloorBreached,
      },
    },
    ruleTrace,
  };
}

/**
 * Convenience adapter for benchmarking OpenReview / ICLR unified JSONL papers directly
 * through AreaChair's 6-signal Reviewer Quality Engine and v0.3.0 Calibrated AC Math Gate.
 */
export function evaluateOpenReviewPanel(paperOrReviews, venueSpec = null, opts = {}) {
  const isPaperObj = paperOrReviews && typeof paperOrReviews === 'object' && !Array.isArray(paperOrReviews);
  const rawReviews = isPaperObj
    ? (Array.isArray(paperOrReviews.reviews) ? paperOrReviews.reviews : [])
    : (Array.isArray(paperOrReviews) ? paperOrReviews : []);
  const discussions = isPaperObj && Array.isArray(paperOrReviews.discussions)
    ? paperOrReviews.discussions
    : opts.panelContext?.discussions;
  const year = toFiniteNumberOrNull(opts.year ?? (isPaperObj ? paperOrReviews.year : null));

  const even6 = isEven6Panel(rawReviews, venueSpec, { ...opts, year });
  const scaleHint = opts.scaleHint || (even6 ? 'even6' : null);
  const adaptedBallots = rawReviews
    .filter((r) => r && typeof r === 'object' && toFiniteNumberOrNull(r.rating_norm_10 ?? r.rating_raw) !== null)
    .map((r, idx) => adaptExternalReviewToBallot(r, venueSpec, { seatIndex: idx, scaleHint }));

  return evaluateMathGate(adaptedBallots, venueSpec, {
    denoiseMode: opts.denoiseMode || 'weighted',
    enableQualityWeighting: opts.enableQualityWeighting !== false,
    scanProseSeverity: opts.scanProseSeverity === true, // default false for raw OpenReview prose
    verdictMode: opts.verdictMode || 'calibrated',
    applyHardProbCaps: opts.applyHardProbCaps === true, // default false to preserve pure calibrated AUROC/Brier/ECE
    calibrationMethod: opts.calibrationMethod,
    useFullSubscoresModel: opts.useFullSubscoresModel,
    useSoundnessFloorModel: opts.useSoundnessFloorModel,
    spotlightFreeVenue: opts.spotlightFreeVenue,
    calibrationConfig: opts.calibrationConfig,
    scaleHint,
    year,
    inputFormat: 'openreview',
    expectFullProse: true,
    panelContext: {
      ...(opts.panelContext || {}),
      discussions,
      year,
      inputFormat: 'openreview',
      expectFullProse: true,
    },
  });
}
