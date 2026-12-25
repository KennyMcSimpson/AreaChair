import { scoreReviewAiSlop } from '../coach/deai-scanner.mjs';
import { DIMENSIONS_10 } from './seats.mjs';

export const QUALITY_SCHEMA_VERSION = '1.0.0';
export const QUALITY_CALIBRATION_VERSION = 'iclr-2018-2026-stratified-v0.3.1';

export const QUALITY_FLAGS = Object.freeze({
  EFFORT_SHALLOW: 'EFFORT_SHALLOW',
  ROGUE_OUTLIER: 'ROGUE_OUTLIER',
  SUBSCORE_CONTRADICTION: 'SUBSCORE_CONTRADICTION',
  CONFIDENCE_MISCALIBRATION: 'CONFIDENCE_MISCALIBRATION',
  REBUTTAL_GHOST: 'REBUTTAL_GHOST',
  AI_SLOP_REVIEW: 'AI_SLOP_REVIEW',
});

export const QUALITY_TIERS = Object.freeze({
  HIGH: 'HIGH',
  STANDARD: 'STANDARD',
  LOW_QUALITY: 'LOW_QUALITY',
  EXCLUDED: 'EXCLUDED',
});

const FORBIDDEN_PROTO_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

// 9-Year Cluster-Atomic Per-Year-Stratified Dev (ICLR 2018-2026; 24,950 papers / 95,179 reviews) calibrated
// and frozen Val (ICLR 2018-2026; 8,314 papers / 31,819 reviews) verified; temporal 2018-2023->2024 audited.
export const DEFAULT_QUALITY_CONFIG = Object.freeze({
  calibrationVersion: QUALITY_CALIBRATION_VERSION,
  effortShallow: Object.freeze({
    word_low: 80.0,
    word_ok: 300.0,
    critique_low: 40.0,
    critique_ok: 150.0,
    bigram_min: 0.45,
    bigram_ok: 0.72,
    cliche_low: 0.8,
    cliche_high: 3.0,
    w_length: 0.42,
    w_evidence: 0.30,
    w_cliche: 0.14,
    w_diversity: 0.14,
    flag_threshold: 0.55,
  }),
  rogueOutlier: Object.freeze({
    min_panel_size: 3,
    mad_scale_factor: 1.4826,
    sigma_floor_10pt: 1.0,
    min_abs_gap_10pt: 2.5,
    z_start: 1.5,
    z_full: 3.5,
    pos_evidence_shield_gamma: 0.0,
    neg_evidence_shield_gamma: 0.8,
    lone_wolf_min_evidence: 0.2,
    lone_wolf_min_words: 120.0,
    lone_wolf_deep_words: 220.0,
    lone_wolf_min_anchors: 1,
    lone_wolf_surgical_min_words: 45.0,
    lone_wolf_surgical_min_anchors: 4,
    lone_wolf_surgical_min_distinct_types: 3,
    lone_wolf_surgical_min_evidence: 0.50,
    lone_wolf_surgical_min_trigram: 0.75,
    lone_wolf_min_conf: 3.0,
    lone_wolf_max_ai_slop: 44.0,
    lone_wolf_max_cliche_per_100w: 2.5,
    lone_wolf_max_contra: 0.5,
    lone_wolf_anchored_blocker_max_contra: 0.85,
    lone_wolf_outlier_cap: 0.05,
    flag_threshold: 0.5,
  }),
  subscoreContradiction: Object.freeze({
    beta_0: -0.6811,
    beta_soundness: 0.7633,
    beta_contribution: 1.4755,
    beta3_0: -0.9958,
    beta3_soundness: 0.7562,
    beta3_presentation: 0.4398,
    beta3_contribution: 1.1555,
    residual_start: 2.345,
    residual_full: 4.137,
    extreme_mismatch_boost: 0.25,
    flag_threshold: 0.5,
  }),
  confidenceMiscalibration: Object.freeze({
    low_conf_1_risk: 0.55,
    low_conf_2_risk: 0.28,
    overconf_min_conf: 4.0,
    overconf_effort_start: 0.35,
    overconf_effort_full: 0.8,
    conf5_multiplier: 1.0,
    conf4_multiplier: 0.65,
    flag_threshold: 0.45,
  }),
  rebuttalGhost: Object.freeze({
    min_engaged_peers: 2,
    min_engaged_peer_ratio: 0.5,
    negative_rating_cutoff_10pt: 5.5,
    negative_ghost_risk: 0.8,
    positive_ghost_risk: 0.3,
    flag_threshold: 0.5,
  }),
  aiSlopReview: Object.freeze({
    score_start: 20.0,
    score_full: 65.0,
    flag_score_100: 45.0,
    min_words_for_flag: 40,
    flag_threshold: 0.55,
  }),
  composite: Object.freeze({
    mode: 'multiplicative_survival',
    q_min: 0.05,
    beta_effort: 0.55,
    beta_outlier: 0.70,
    beta_contra: 0.50,
    beta_conf: 0.35,
    beta_ghost: 0.35,
    beta_slop: 0.15,
    bad_threshold_q: 0.44,
    moderate_threshold_q: 0.72,
    min_flags_for_bad: 2,
    max_excluded_fraction: 0.49,
    min_retained_seats: 2,
    loneWolfQualityFloor: 0.65,
    minWeightMultiplier: 0.05,
  }),
  weighting: Object.freeze({
    gamma_quality: 0.5,
    gamma_confidence: 0.25,
  }),
});

// Linear-time O(N) JS regexes (1:1 port of model_bad_reviewers.py)
const MAX_ANALYZED_CHARS = 60000;

const TEMPLATE_HEADER_RE = /(?:^|\n)[ \t]*(?:#{1,4}[ \t]*|\*{1,2})?(?:summary|strengths?|weaknesses?|questions?|limitations?|soundness|presentation|contribution|flag\s+for\s+ethics\s+review|ethics\s+review|rating|confidence|code\s+of\s+conduct|summary\s+of\s+the\s+paper|main\s+review|correctness|technical\s+novelty\s+and\s+significance|empirical\s+novelty\s+and\s+significance|clarity,?\s+quality,?\s+novelty\s+and\s+reproducibility|summary\s+of\s+the\s+review|paper\s+summary|review\s+summary)(?:\*{1,2})?[ \t]*:?[ \t]*(?=\n|$)/gi;

const WORD_RE = /[A-Za-z][A-Za-z0-9'-]{0,40}/g;
const URL_RE = /https?:\/\/\S{1,200}/g;

const STRUCTURAL_ANCHOR_COMBINED_RE = /\b(?:(section|sec\.?|§)\s*(\d+(?:\.\d+){0,2}|[A-H](?:\.\d+)?)|(table|tab\.?)\s*(\d+[a-z]?|[A-H]\.?\d+)|(figure|fig\.?)\s*(\d+[a-z]?|[A-H]\.?\d+)|(equation|eq\.?|eqn\.?)\s*\(?(\d+(?:\.\d+)?)\)?|(theorem|thm\.?|lemma|lem\.?|proposition|prop\.?|corollary|cor\.?|definition|def\.?|assumption|assump\.?|claim|remark)\s*(\d+(?:\.\d+)?)|(algorithm|alg\.?)\s*(\d+)|(appendix|app\.?|supp(?:lement(?:ary)?)?\.?)\s*([A-H](?:\.\d+)?|\d+)|(line|lines|l\.)\s*(\d{1,4})|(page|p\.|pp\.)\s*(\d{1,2}))\b|\[(SEC|FIG|TAB|EQ|THM|ALG|TIER0|DEAI|LEDGER)(?::([A-Za-z0-9._-]{1,24}))?\]/gi;

const STRUCTURAL_ANCHOR_KINDS = Object.freeze([
  'section',
  'table',
  'figure',
  'equation',
  'theorem',
  'algorithm',
  'appendix',
  'line',
  'page',
  'areachair',
]);

const GENERIC_CLICHE_COMBINED_RE = /\b(?:(?:limited|marginal|incremental|insufficient|lacks?)\s+(?:novelty|originality|contribution|significance)|experiments?\s+(?:are|seem|appear)\s+(?:weak|insufficient|not\s+convincing|unconvincing|limited|lacking|incomplete)|(?:needs?|requires?)\s+(?:more|additional|further|stronger)\s+(?:experiments?|baselines?|ablations?|analysis|justification)|(?:well[- ]written|clearly\s+written|easy\s+to\s+follow|well[- ]organized|clear\s+and\s+concise)|(?:interesting|good|nice|promising|solid|important|timely)\s+(?:idea|paper|work|problem|direction|topic|results?)|(?:not\s+ready\s+for\s+(?:publication|acceptance)|below\s+the\s+(?:bar|threshold)\s+for|above\s+the\s+(?:bar|threshold))|(?:lacks?|missing)\s+(?:theoretical|empirical|experimental|technical)\s+(?:justification|motivation|depth|rigor|support|analysis)|(?:could|can|should)\s+be\s+(?:improved|strengthened|clarified|better\s+motivated)|(?:overall|in\s+summary),?\s+(?:this\s+is\s+a\s+)?(?:good|nice|solid|weak|borderline)\s+(?:paper|work|submission)|(?:writing|presentation|clarity)\s+(?:is|can\s+be|could\s+be)\s+(?:poor|unclear|confusing|improved))\b/gi;

const NUMERIC_METRIC_RE = /(?:\b\d{1,4}(?:\.\d{1,4})?\s*(?:%|ms|gb|mb|kb|fps|hz|flops?|params?|epochs?|steps?|layers?|heads?|seeds?)\b|\b\d+(?:\.\d+)?x\b|\bp\s*[<>=]\s*0?\.\d+\b|\bO\([A-Za-z0-9^_+\-*/\s]{1,24}\))/gi;
const INLINE_MATH_RE = /\$[^$\n]{2,120}\$|\\[a-zA-Z]{2,20}\{[^{}\n]{1,40}\}/g;
const QUOTED_SPAN_RE = /["\u201c]([^"\u201d\n]{6,90})["\u201d]/g;
const CITATION_YEAR_RE = /\b[A-Z][a-z]{2,20}\s+et\s+al\.?(?:\s*,?\s*\(?(?:19|20)\d{2}\)?)?|\[\d{1,3}\]/g;
const BULLET_ITEM_RE = /(?:^|\n)[ \t]*(?:[-*\u2022]|\d+[.)]|[a-z][.)])[ \t]+\S/g;
const QUESTION_MARK_RE = /\?/g;
const VALID_EVIDENCE_ANCHOR_RE = /(?:\[(?:SEC|FIG|TAB|EQ|THM|ALG|TIER0|DEAI|LEDGER)(?::[A-Za-z0-9._-]+)?\]|\b[A-Za-z0-9_./-]+\.(?:tex|py|r|mjs|js|md|ipynb):\d+\b)/i;

const STOPWORDS = new Set([
  'the', 'and', 'for', 'that', 'this', 'with', 'are', 'was', 'were', 'have', 'has',
  'had', 'not', 'but', 'from', 'they', 'their', 'them', 'been', 'being', 'will',
  'would', 'could', 'should', 'can', 'may', 'might', 'also', 'such', 'more', 'most',
  'very', 'some', 'any', 'all', 'into', 'over', 'than', 'then', 'when', 'where',
  'which', 'while', 'who', 'how', 'what', 'why', 'its', "it's", 'our', 'your',
  'paper', 'authors', 'author', 'work', 'method', 'approach', 'results', 'model',
]);

const OVERALL_TO_ICLR10 = Object.freeze({
  '-3': 1,
  '-2': 3,
  '-1': 5,
  '1': 6,
  '2': 8,
  '3': 10,
});

function clamp(value, lo = 0, hi = 1) {
  if (!Number.isFinite(value)) return lo;
  return Math.max(lo, Math.min(hi, value));
}

function round3(value) {
  return Number(Number(value || 0).toFixed(3));
}

function round4(value) {
  return Number(Number(value || 0).toFixed(4));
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

function ramp(x, x0, x1) {
  if (!Number.isFinite(x) || x0 === x1) return 0;
  return clamp((x - x0) / (x1 - x0), 0, 1);
}

function computeMedian(values) {
  if (!Array.isArray(values) || values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function mergeConfig(base, override) {
  if (!override || typeof override !== 'object') return base;
  const out = {};
  for (const key of Object.keys(base)) {
    const baseVal = base[key];
    const ovVal = Object.prototype.hasOwnProperty.call(override, key) ? override[key] : undefined;
    if (baseVal && typeof baseVal === 'object' && !Array.isArray(baseVal)) {
      out[key] = ovVal && typeof ovVal === 'object' && !Array.isArray(ovVal)
        ? { ...baseVal, ...ovVal }
        : { ...baseVal };
    } else {
      out[key] = ovVal !== undefined ? ovVal : baseVal;
    }
  }
  return out;
}

function safeSeatId(seat, fallbackIndex = 0) {
  const raw = seat && typeof seat === 'object'
    ? (seat.seatId ?? seat.reviewer_id ?? seat.review_id ?? seat.id)
    : null;
  const str = typeof raw === 'string' ? raw.trim() : '';
  if (!str || FORBIDDEN_PROTO_KEYS.has(str)) {
    return `seat-${fallbackIndex + 1}`;
  }
  return str;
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

function isFindingAnchorValid(anchor, validAnchorsSet = null) {
  if (typeof anchor !== 'string') return false;
  const trimmed = anchor.trim();
  if (!trimmed || !VALID_EVIDENCE_ANCHOR_RE.test(trimmed)) return false;
  if (validAnchorsSet) {
    return validAnchorsSet.has(trimmed.toUpperCase());
  }
  return true;
}

/**
 * Exact bijection from AreaChair forced stance {-3,-2,-1,+1,+2,+3} to ICLR 10-pt scale {1,3,5,6,8,10},
 * with smooth linear interpolation for fractional mean scores on [-3, +3].
 */
export function mapOverallScoreToRating10(overallScore) {
  const num = toFiniteNumberOrNull(overallScore);
  if (num === null) return null;
  const exactKey = String(num);
  if (Object.prototype.hasOwnProperty.call(OVERALL_TO_ICLR10, exactKey)) {
    return OVERALL_TO_ICLR10[exactKey];
  }
  const clamped = clamp(num, -3, 3);
  if (clamped <= -2) return round3(1 + (clamped + 3) * 2);
  if (clamped <= -1) return round3(3 + (clamped + 2) * 2);
  if (clamped <= 1) return round3(5 + (clamped + 1) * 0.5);
  if (clamped <= 2) return round3(6 + (clamped - 1) * 2);
  return round3(8 + (clamped - 2) * 2);
}

const EVEN6_TO_FORCED_STANCE = Object.freeze({
  '0': -3,
  '2': -2,
  '4': -1,
  '6': 1,
  '8': 2,
  '10': 3,
});

/**
 * Maps a 0..10 OpenReview/ICLR rating cleanly to AreaChair forced stance {-3,-2,-1,+1,+2,+3}.
 * Treats rating === 0 (ICLR 2026 Strong Reject) as a valid finite numeric rating.
 */
export function mapRating10ToOverallScore(rating10, opts = {}) {
  const num = toFiniteNumberOrNull(rating10);
  if (num === null) return null;
  const r = clamp(num, 0, 10);
  if (opts?.scaleHint === 'even6') {
    const exactKey = String(Math.round(r));
    if (Object.prototype.hasOwnProperty.call(EVEN6_TO_FORCED_STANCE, exactKey)) {
      return EVEN6_TO_FORCED_STANCE[exactKey];
    }
  }
  if (r <= 2.0) return -3;
  if (r <= 4.0) return -2;
  if (r < 5.5) return -1;
  if (r < 7.0) return 1;
  if (r < 9.0) return 2;
  return 3;
}

function extractRating10(seat) {
  if (!seat || typeof seat !== 'object') return null;
  // Prefer explicit normalized 10-pt rating (preserves continuous/integer 0..10 precision for OpenReview/ICLR)
  const r10 = toFiniteNumberOrNull(seat.rating_norm_10 ?? seat.final_rating_norm_10 ?? seat.ratingNorm10);
  if (r10 !== null) return clamp(r10, 0, 10);

  const mb = seat.mathGateBallot && typeof seat.mathGateBallot === 'object' ? seat.mathGateBallot : null;
  if (mb) {
    const mbR10 = toFiniteNumberOrNull(mb.ratingNorm10);
    if (mbR10 !== null) return clamp(mbR10, 0, 10);
    const oscore = toFiniteNumberOrNull(mb.overallScore);
    if (oscore !== null) return mapOverallScoreToRating10(oscore);
  }

  const topScore = toFiniteNumberOrNull(seat.overallScore);
  if (topScore !== null && topScore >= -3 && topScore <= 3) {
    return mapOverallScoreToRating10(topScore);
  }

  const raw = toFiniteNumberOrNull(seat.rating_raw);
  const smax = toFiniteNumberOrNull(seat.rating_scale_max);
  if (raw !== null) {
    if (smax !== null && smax > 1 && smax !== 10) {
      return clamp(1 + 9 * ((raw - 1) / (smax - 1)), 0, 10);
    }
    return clamp(raw, 0, 10);
  }
  return null;
}

function extractConfidence5(seat) {
  if (!seat || typeof seat !== 'object') return null;
  let c = toFiniteNumberOrNull(seat.confidence_raw);
  if (c === null && seat.mathGateBallot && typeof seat.mathGateBallot === 'object') {
    c = toFiniteNumberOrNull(seat.mathGateBallot.confidence);
  }
  if (c === null && seat.venueNative && typeof seat.venueNative === 'object') {
    c = toFiniteNumberOrNull(seat.venueNative.confidence);
  }
  if (c === null) {
    c = toFiniteNumberOrNull(seat.confidence);
  }
  if (c === null) return null;

  const cmax = toFiniteNumberOrNull(seat.confidence_scale_max);
  if (cmax !== null && cmax > 1 && cmax !== 5) {
    return clamp(1 + 4 * ((c - 1) / (cmax - 1)), 1, 5);
  }
  return clamp(c, 1, 5);
}

function extractSubscores4(seat) {
  if (!seat || typeof seat !== 'object') {
    return { available: false, source: null, soundness: null, presentation: null, contribution: null };
  }
  let s = toFiniteNumberOrNull(seat.soundness);
  let p = toFiniteNumberOrNull(seat.presentation);
  let c = toFiniteNumberOrNull(seat.contribution);

  if (s === null && seat.venueNative && typeof seat.venueNative === 'object') {
    const subs = seat.venueNative.subscores;
    if (subs && typeof subs === 'object') {
      s = toFiniteNumberOrNull(subs.soundness ?? subs.quality ?? subs.technical_soundness);
      p = toFiniteNumberOrNull(subs.presentation ?? subs.clarity);
      c = toFiniteNumberOrNull(subs.contribution ?? subs.significance ?? subs.originality ?? subs.novelty_originality);
    }
  }

  if (s !== null && c !== null) {
    return {
      available: true,
      source: 'venue_subscores',
      soundness: clamp(s, 1, 4),
      presentation: p !== null ? clamp(p, 1, 4) : null,
      contribution: clamp(c, 1, 4),
    };
  }

  // AreaChair 10-dimension [0..3] fallback -> [1..4]
  const dims = seat.mathGateBallot?.dimensions;
  if (dims && typeof dims === 'object') {
    const sKeys = ['methodological_rigor', 'statistical_validity', 'evidence_grounding', 'baseline_fairness', 'reproducibility'];
    const cKeys = ['novelty_contribution', 'scope_venue_fit'];
    const sVals = sKeys.map((k) => toFiniteNumberOrNull(dims[k])).filter((v) => v !== null);
    const pVal = toFiniteNumberOrNull(dims.presentation_clarity);
    const cVals = cKeys.map((k) => toFiniteNumberOrNull(dims[k])).filter((v) => v !== null);
    if (sVals.length > 0 && pVal !== null && cVals.length > 0) {
      const sMean = sVals.reduce((a, b) => a + b, 0) / sVals.length;
      const cMean = cVals.reduce((a, b) => a + b, 0) / cVals.length;
      return {
        available: true,
        source: 'charter_dimensions',
        soundness: clamp(1 + sMean, 1, 4),
        presentation: clamp(1 + pVal, 1, 4),
        contribution: clamp(1 + cMean, 1, 4),
      };
    }
  }

  return { available: false, source: null, soundness: null, presentation: null, contribution: null };
}

function fieldToText(value) {
  if (typeof value === 'string') return value.trim();
  if (Array.isArray(value)) {
    return value.map((v) => (typeof v === 'string' ? v.trim() : '')).filter(Boolean).join('\n');
  }
  return '';
}

/**
 * Extracts review text and section breakdown from either an AreaChair Contract-5 BlindSeatBallot
 * or a normalized OpenReview/ICLR review object.
 */
export function extractReviewText(seat) {
  if (typeof seat === 'string') {
    const fullText = seat.slice(0, MAX_ANALYZED_CHARS);
    return {
      fullText,
      critiqueText: '',
      summaryText: '',
      strengthsText: '',
      weaknessesText: '',
      questionsText: '',
      findingsText: '',
    };
  }
  if (!seat || typeof seat !== 'object') {
    return {
      fullText: '',
      critiqueText: '',
      summaryText: '',
      strengthsText: '',
      weaknessesText: '',
      questionsText: '',
      findingsText: '',
    };
  }

  let summaryText = fieldToText(seat.summary);
  let strengthsText = fieldToText(seat.strengths);
  let weaknessesText = fieldToText(seat.weaknesses);
  let questionsText = fieldToText(seat.questions);
  let fullText = fieldToText(seat.text) || fieldToText(seat.body);

  const sections = seat.venueNative?.sections;
  if (!fullText && sections && typeof sections === 'object') {
    const secParts = [];
    for (const [k, v] of Object.entries(sections)) {
      if (FORBIDDEN_PROTO_KEYS.has(k)) continue;
      const sv = fieldToText(v);
      if (!sv) continue;
      secParts.push(`${k}: ${sv}`);
      const kl = k.toLowerCase();
      if (kl.includes('summary') && !summaryText) summaryText = sv;
      else if (kl.includes('weakness') && !weaknessesText) weaknessesText = sv;
      else if (kl.includes('strength') && !strengthsText) strengthsText = sv;
      else if (kl.includes('question') && !questionsText) questionsText = sv;
    }
    fullText = secParts.join('\n');
  }

  if (!fullText) {
    fullText = [summaryText, strengthsText, weaknessesText, questionsText].filter(Boolean).join('\n');
  }

  const findings = Array.isArray(seat.mathGateBallot?.findings) ? seat.mathGateBallot.findings : [];
  const findingsParts = [];
  for (const f of findings) {
    if (!f || typeof f !== 'object') continue;
    const line = [f.evidenceAnchor, f.summary, f.remediation].filter((x) => typeof x === 'string' && x.trim()).join(' ');
    if (line) findingsParts.push(line);
  }
  const findingsText = findingsParts.join('\n');
  if (!fullText && findingsText) {
    fullText = findingsText;
  }

  const critiqueText = [weaknessesText, questionsText].filter(Boolean).join('\n');
  return {
    fullText: fullText.slice(0, MAX_ANALYZED_CHARS),
    critiqueText: critiqueText.slice(0, MAX_ANALYZED_CHARS),
    summaryText: summaryText.slice(0, MAX_ANALYZED_CHARS),
    strengthsText: strengthsText.slice(0, MAX_ANALYZED_CHARS),
    weaknessesText: weaknessesText.slice(0, MAX_ANALYZED_CHARS),
    questionsText: questionsText.slice(0, MAX_ANALYZED_CHARS),
    findingsText: findingsText.slice(0, MAX_ANALYZED_CHARS),
  };
}

function dedupeReviewText(rawText) {
  const text = String(rawText || '').slice(0, MAX_ANALYZED_CHARS);
  const cleaned = text.replace(URL_RE, ' ');
  const cleanedNoTpl = cleaned.replace(TEMPLATE_HEADER_RE, '\n');

  const rawLines = cleanedNoTpl.split(/\r?\n/).map((ln) => ln.trim()).filter(Boolean);
  const seenLines = new Set();
  const dedupLines = [];
  for (const ln of rawLines) {
    const key = ln.toLowerCase().replace(/\s+/g, ' ');
    if (key.length >= 12 && seenLines.has(key)) continue;
    seenLines.add(key);
    dedupLines.push(ln);
  }
  const dedupText = dedupLines.join('\n');
  return { cleanedNoTpl, dedupText };
}

/**
 * Extracts deduplicated paper-specific structural & technical anchors (defeats copy-paste anchor spam).
 */
export function extractPaperSpecificAnchors(text, seat = null, opts = {}) {
  const sourceText = typeof text === 'string' ? text : extractReviewText(seat).fullText;
  const { dedupText } = dedupeReviewText(sourceText);
  const validAnchorsSet = normalizeValidAnchorsSet(opts.validAnchors);

  const structAnchors = new Set();
  const structAnchorKinds = new Set();
  STRUCTURAL_ANCHOR_COMBINED_RE.lastIndex = 0;
  let m;
  let guard = 0;
  while ((m = STRUCTURAL_ANCHOR_COMBINED_RE.exec(dedupText)) !== null) {
    guard += 1;
    if (guard > 4000) break;
    for (let pairIdx = 0; pairIdx < STRUCTURAL_ANCHOR_KINDS.length; pairIdx += 1) {
      const g1 = m[1 + pairIdx * 2];
      if (g1 !== undefined) {
        const g2 = m[2 + pairIdx * 2] || '';
        const kind = STRUCTURAL_ANCHOR_KINDS[pairIdx];
        if (kind === 'areachair') {
          const fullTag = g2 ? `[${g1}:${g2}]` : `[${g1}]`;
          if (validAnchorsSet && !validAnchorsSet.has(fullTag.toUpperCase())) {
            break;
          }
          structAnchors.add(g2 ? `areachair:${g1.toLowerCase()}:${g2.toLowerCase()}` : `areachair:${g1.toLowerCase()}`);
        } else {
          structAnchors.add(`${kind}:${g2.toLowerCase()}`);
        }
        structAnchorKinds.add(kind);
        break;
      }
    }
  }
  STRUCTURAL_ANCHOR_COMBINED_RE.lastIndex = 0;

  const techAnchors = new Set();
  const techAnchorKinds = new Set();

  const collectTech = (re, prefix, kind, capGroup = 0, sliceLen = 0) => {
    re.lastIndex = 0;
    let hit;
    let c = 0;
    while ((hit = re.exec(dedupText)) !== null) {
      c += 1;
      if (c > 2000) break;
      const rawVal = (capGroup > 0 ? hit[capGroup] : hit[0]) || '';
      const norm = sliceLen > 0 ? rawVal.trim().toLowerCase().slice(0, sliceLen) : rawVal.trim().toLowerCase();
      if (norm) {
        techAnchors.add(`${prefix}:${norm}`);
        techAnchorKinds.add(kind);
      }
    }
    re.lastIndex = 0;
  };

  collectTech(NUMERIC_METRIC_RE, 'num', 'numeric');
  collectTech(INLINE_MATH_RE, 'math', 'math', 0, 24);
  collectTech(QUOTED_SPAN_RE, 'quote', 'quote', 1, 24);
  collectTech(CITATION_YEAR_RE, 'cite', 'citation');

  let anchoredFindingsCount = 0;
  let anchoredP0P1Findings = 0;
  const findings = Array.isArray(seat?.mathGateBallot?.findings) ? seat.mathGateBallot.findings : [];
  for (const f of findings) {
    if (!f || typeof f !== 'object' || f.resolved === true) continue;
    const anc = typeof f.evidenceAnchor === 'string' ? f.evidenceAnchor.trim() : '';
    if (anc && isFindingAnchorValid(anc, validAnchorsSet)) {
      anchoredFindingsCount += 1;
      const sev = String(f.severity || '').toUpperCase();
      if (sev === 'P0' || sev === 'P1') {
        anchoredP0P1Findings += 1;
      }
    }
  }

  const allKinds = new Set([...structAnchorKinds, ...techAnchorKinds]);
  return {
    structAnchorCount: structAnchors.size,
    techAnchorCount: techAnchors.size,
    uniqueAnchorCount: structAnchors.size + techAnchors.size,
    distinctAnchorTypes: allKinds.size,
    anchorTypes: [...allKinds],
    anchoredFindingsCount,
    anchoredP0P1Findings,
  };
}

/**
 * Computes deterministic [0, 1] evidence specificity, lexical diversity, cliche ratio,
 * and anti-copy-paste spam padding diagnostics.
 */
export function computeEvidenceSpecificity(seat, text = null, opts = {}) {
  const extracted = typeof text === 'string'
    ? { fullText: text.slice(0, MAX_ANALYZED_CHARS), critiqueText: '', summaryText: '' }
    : extractReviewText(seat);

  const { cleanedNoTpl, dedupText } = dedupeReviewText(extracted.fullText);

  const rawWords = cleanedNoTpl.match(WORD_RE) || [];
  const subWords = dedupText.match(WORD_RE) || [];
  const wordCount = rawWords.length;
  const subWordCount = subWords.length;

  const lowerWords = subWords.map((w) => w.toLowerCase());
  const contentWords = lowerWords.filter((w) => w.length >= 3 && !STOPWORDS.has(w));
  const uniqueWordRatio = lowerWords.length > 0 ? new Set(lowerWords).size / lowerWords.length : 0;

  let uniqueBigramRatio = 0;
  let uniqueTrigramRatio = 0;
  let guiraudR = 0;
  if (lowerWords.length >= 6) {
    const bigrams = new Set();
    for (let i = 0; i < lowerWords.length - 1; i += 1) {
      bigrams.add(`${lowerWords[i]}\u0000${lowerWords[i + 1]}`);
    }
    uniqueBigramRatio = bigrams.size / Math.max(1, lowerWords.length - 1);

    const trigrams = new Set();
    for (let i = 0; i < lowerWords.length - 2; i += 1) {
      trigrams.add(`${lowerWords[i]}\u0000${lowerWords[i + 1]}\u0000${lowerWords[i + 2]}`);
    }
    uniqueTrigramRatio = trigrams.size / Math.max(1, lowerWords.length - 2);
    guiraudR = new Set(contentWords).size / Math.sqrt(Math.max(1, contentWords.length));
  }

  const rawLower = rawWords.map((w) => w.toLowerCase());
  let rawUniqueTrigramRatio = uniqueTrigramRatio;
  if (rawLower.length >= 6) {
    const rawTrigrams = new Set();
    for (let i = 0; i < rawLower.length - 2; i += 1) {
      rawTrigrams.add(`${rawLower[i]}\u0000${rawLower[i + 1]}\u0000${rawLower[i + 2]}`);
    }
    rawUniqueTrigramRatio = rawTrigrams.size / Math.max(1, rawLower.length - 2);
  }
  const effectiveTrigramRatio = Math.min(uniqueTrigramRatio, rawUniqueTrigramRatio);

  const spamPaddingDetected = Boolean(
    (wordCount >= 60 && effectiveTrigramRatio < 0.35)
    || (wordCount >= 50 && subWordCount < 0.55 * wordCount)
    || (subWordCount >= 40 && uniqueBigramRatio < 0.45)
  );

  const anchors = extractPaperSpecificAnchors(extracted.fullText, seat, opts);
  const bulletCount = (dedupText.match(BULLET_ITEM_RE) || []).length;
  const questionCount = (dedupText.match(QUESTION_MARK_RE) || []).length;
  const clicheHits = (dedupText.match(GENERIC_CLICHE_COMBINED_RE) || []).length;
  const clichePer100w = clicheHits / Math.max(subWordCount / 100.0, 0.5);

  let antiStuffFactor = spamPaddingDetected ? 0.0 : 1.0;
  if (subWordCount < 80) {
    antiStuffFactor *= clamp(subWordCount / 80.0, 0, 1);
  }
  if (effectiveTrigramRatio < 0.65) {
    antiStuffFactor *= clamp((effectiveTrigramRatio - 0.35) / 0.30, 0, 1);
  }
  const effectiveStruct = Math.min(anchors.structAnchorCount, Math.max(0, subWordCount / 15.0));
  const effectiveTech = Math.min(anchors.techAnchorCount, Math.max(0, subWordCount / 12.0));
  const rawEvidence = (2.0 * effectiveStruct + 1.0 * effectiveTech + 1.5 * anchors.anchoredFindingsCount) * antiStuffFactor;
  const specificityScore = clamp(Math.log1p(rawEvidence) / Math.log1p(14.0), 0, 1);

  return {
    wordCount,
    subWordCount,
    uniqueWordRatio: round4(uniqueWordRatio),
    uniqueBigramRatio: round4(uniqueBigramRatio),
    uniqueTrigramRatio: round4(effectiveTrigramRatio),
    guiraudR: round4(guiraudR),
    spamPaddingDetected,
    structAnchorCount: anchors.structAnchorCount,
    techAnchorCount: anchors.techAnchorCount,
    uniqueAnchorCount: anchors.uniqueAnchorCount,
    distinctAnchorTypes: anchors.distinctAnchorTypes,
    anchoredFindingsCount: anchors.anchoredFindingsCount,
    anchoredP0P1Findings: anchors.anchoredP0P1Findings,
    bulletCount,
    questionCount,
    clicheHits,
    clichePer100w: round3(clichePer100w),
    genericClicheRatio: round4(subWordCount > 0 ? clicheHits / subWordCount : 0),
    specificityScore: round4(specificityScore),
  };
}

/**
 * Audits consistency between sub-scores (soundness, contribution, optional presentation)
 * and overall rating on the normalized 0..10 scale.
 */
export function computeSubscoreContradiction(seat, config = DEFAULT_QUALITY_CONFIG) {
  const cfg = config?.subscoreContradiction || DEFAULT_QUALITY_CONFIG.subscoreContradiction;
  const rating10 = extractRating10(seat);
  const subs = extractSubscores4(seat);

  if (rating10 === null || !subs.available || subs.soundness === null || subs.contribution === null) {
    return {
      flagged: false,
      penalty: 0,
      available: false,
      source: null,
      expectedRating10: null,
      observedRating10: rating10 !== null ? round3(rating10) : null,
      residual: null,
      absResidual: null,
      direction: null,
      subscoresUsed: null,
    };
  }

  const use3Sub = subs.presentation !== null
    && Number.isFinite(cfg.beta3_0)
    && Number.isFinite(cfg.beta3_soundness)
    && Number.isFinite(cfg.beta3_presentation)
    && Number.isFinite(cfg.beta3_contribution);
  const expected = use3Sub
    ? (cfg.beta3_0 + cfg.beta3_soundness * subs.soundness + cfg.beta3_presentation * subs.presentation + cfg.beta3_contribution * subs.contribution)
    : (cfg.beta_0 + cfg.beta_soundness * subs.soundness + cfg.beta_contribution * subs.contribution);
  const signedResidual = rating10 - expected;
  const absResidual = Math.abs(signedResidual);
  let penalty = ramp(absResidual, cfg.residual_start, cfg.residual_full);

  const availSubs = [subs.soundness, subs.presentation, subs.contribution].filter((v) => v !== null);
  const minSub = Math.min(...availSubs);
  const maxSub = Math.max(...availSubs);
  if ((minSub >= 3.0 && rating10 <= 3.0) || (maxSub <= 2.0 && rating10 >= 8.0)) {
    penalty = clamp(penalty + cfg.extreme_mismatch_boost, 0, 1);
  }

  const flagged = penalty >= cfg.flag_threshold;
  const direction = signedResidual > 0 ? 'inflated_rating' : (signedResidual < 0 ? 'harsh_rating' : 'aligned');

  return {
    flagged,
    penalty: round4(penalty),
    available: true,
    source: subs.source,
    expectedRating10: round3(expected),
    observedRating10: round3(rating10),
    residual: round3(signedResidual),
    absResidual: round3(absResidual),
    direction,
    subscoresUsed: {
      soundness: subs.soundness,
      presentation: subs.presentation,
      contribution: subs.contribution,
    },
  };
}

/**
 * Deterministic Substantiated Lone-Wolf Protection guardrail.
 * Shields high-evidence negative dissenting reviewers from false rogue-outlier exclusion.
 */
export function computeLoneWolfEvidenceGuard(seat, signals, config = DEFAULT_QUALITY_CONFIG) {
  const pOut = config?.rogueOutlier || DEFAULT_QUALITY_CONFIG.rogueOutlier;
  const spec = signals?.specificity || computeEvidenceSpecificity(seat);
  const aiSlopScore = toFiniteNumberOrNull(signals?.aiSlopScore) ?? 0;
  const conf5 = signals?.confidence5 !== undefined ? signals.confidence5 : extractConfidence5(seat);
  const contraPenalty = signals?.subscoreContradiction?.available ? signals.subscoreContradiction.penalty : null;

  const confOk = conf5 === null || conf5 >= pOut.lone_wolf_min_conf;
  const unanchoredAiSlop = aiSlopScore > pOut.lone_wolf_max_ai_slop && spec.uniqueAnchorCount < 2;
  const baseHealthy = !spec.spamPaddingDetected && !unanchoredAiSlop && confOk;

  const noHardPathology = baseHealthy && (contraPenalty === null || contraPenalty <= pOut.lone_wolf_max_contra);
  const anchoredBlockerMaxContra = pOut.lone_wolf_anchored_blocker_max_contra ?? 0.85;
  const hasAnchoredBlocker = spec.anchoredP0P1Findings >= 1
    && baseHealthy
    && (contraPenalty === null || contraPenalty < anchoredBlockerMaxContra);

  const surgicalMinWords = pOut.lone_wolf_surgical_min_words ?? 45.0;
  const surgicalMinAnchors = pOut.lone_wolf_surgical_min_anchors ?? 4;
  const surgicalMinDistinctTypes = pOut.lone_wolf_surgical_min_distinct_types ?? pOut.lone_wolf_surgical_min_anchor_types ?? 3;
  const surgicalMinEvidence = pOut.lone_wolf_surgical_min_evidence ?? 0.50;
  const surgicalMinTrigram = pOut.lone_wolf_surgical_min_trigram ?? 0.75;

  const hasSubstantiatedProse = noHardPathology
    && spec.clichePer100w <= pOut.lone_wolf_max_cliche_per_100w
    && spec.uniqueTrigramRatio >= 0.65
    && (
      (
        spec.subWordCount >= pOut.lone_wolf_min_words
        && (spec.uniqueAnchorCount + spec.anchoredFindingsCount) >= pOut.lone_wolf_min_anchors
        && spec.specificityScore >= pOut.lone_wolf_min_evidence
      )
      || (
        spec.subWordCount >= surgicalMinWords
        && spec.uniqueTrigramRatio >= surgicalMinTrigram
        && (spec.uniqueAnchorCount + spec.anchoredFindingsCount) >= surgicalMinAnchors
        && spec.distinctAnchorTypes >= surgicalMinDistinctTypes
        && spec.specificityScore >= surgicalMinEvidence
      )
      || spec.subWordCount >= pOut.lone_wolf_deep_words
    );

  const isNegativeOutlier = signals?.outlierDirection === 'negative' && (signals?.rawOutlier ?? 0) > 0;
  const eligible = hasAnchoredBlocker || hasSubstantiatedProse;
  const isProtected = isNegativeOutlier && eligible;

  let reason = null;
  if (isProtected) {
    if (hasAnchoredBlocker) {
      reason = `Protected dissenting critique backed by ${spec.anchoredP0P1Findings} anchored P0/P1 finding(s).`;
    } else if (spec.uniqueAnchorCount > 0) {
      reason = `Protected dissenting critique grounded in ${spec.uniqueAnchorCount} paper-specific anchor(s) across ${spec.subWordCount} substantive words (specificity=${spec.specificityScore}).`;
    } else {
      reason = `Protected deep dissenting critique (${spec.subWordCount} non-repetitive substantive words, low cliche ratio).`;
    }
  }

  return {
    protected: isProtected,
    eligible,
    noHardPathology,
    reason,
    evidenceScore: spec.specificityScore,
    anchoredBlockers: spec.anchoredP0P1Findings,
    uniqueAnchorCount: spec.uniqueAnchorCount,
    wordCount: spec.subWordCount,
    specificityScore: spec.specificityScore,
  };
}

function runAiSlopAudit(seat, panelContext, opts) {
  const precomputed = toFiniteNumberOrNull(seat?.aiSlopScore ?? seat?.ai_slop_score_100);
  if (precomputed !== null) {
    const score = clamp(Math.round(precomputed), 0, 100);
    return {
      score,
      flagged: Boolean(seat?.aiSlopFlagged ?? (score >= 45)),
      markerHits: Array.isArray(seat?.aiSlopMarkerHits) ? seat.aiSlopMarkerHits : [],
      genericFillerCount: toFiniteNumberOrNull(seat?.genericFillerCount) ?? 0,
      unicodeEmDashCount: toFiniteNumberOrNull(seat?.unicodeEmDashCount) ?? 0,
      substantiatedGuardrailApplied: false,
      wordCount: toFiniteNumberOrNull(seat?.word_count) ?? 0,
    };
  }

  const scorer = typeof opts?.aiSlopScorer === 'function'
    ? opts.aiSlopScorer
    : (typeof panelContext?.scoreReviewAiSlop === 'function' ? panelContext.scoreReviewAiSlop : scoreReviewAiSlop);

  try {
    const raw = scorer(seat, { validAnchors: opts?.validAnchors || panelContext?.validAnchors });
    if (typeof raw === 'number' && Number.isFinite(raw)) {
      const score = clamp(Math.round(raw), 0, 100);
      return { score, flagged: score >= 45, markerHits: [], genericFillerCount: 0, unicodeEmDashCount: 0, substantiatedGuardrailApplied: false, wordCount: 0 };
    }
    if (raw && typeof raw === 'object') {
      const score = clamp(Math.round(toFiniteNumberOrNull(raw.score ?? raw.aiSlopScore) ?? 0), 0, 100);
      const markerHits = Array.isArray(raw.signals?.tier1ReviewMarkerHits)
        ? raw.signals.tier1ReviewMarkerHits
        : (Array.isArray(raw.markerHits) ? raw.markerHits : []);
      const genericFillerCount = toFiniteNumberOrNull(raw.signals?.genericFillerCritiqueHits) ?? 0;
      const unicodeEmDashCount = toFiniteNumberOrNull(raw.signals?.unicodeEmDashCount) ?? 0;
      return {
        score,
        flagged: Boolean(raw.flagged),
        markerHits,
        genericFillerCount,
        unicodeEmDashCount,
        substantiatedGuardrailApplied: Boolean(raw.signals?.substantiatedGuardrailApplied),
        wordCount: toFiniteNumberOrNull(raw.wordCount) ?? 0,
      };
    }
  } catch {
    // Fall back safely on unexpected custom scorer errors
  }

  return { score: 0, flagged: false, markerHits: [], genericFillerCount: 0, unicodeEmDashCount: 0, substantiatedGuardrailApplied: false, wordCount: 0 };
}

/**
 * Audits a single reviewer seat across 6 orthogonal zero-LLM quality signals,
 * applying Substantiated Lone-Wolf Protection and Multiplicative Survival scoring.
 */
export function auditReviewerQuality(seat, panelContext = {}, opts = {}) {
  const cfg = mergeConfig(DEFAULT_QUALITY_CONFIG, opts.config);
  const pEff = cfg.effortShallow;
  const pOut = cfg.rogueOutlier;
  const pCnf = cfg.confidenceMiscalibration;
  const pGho = cfg.rebuttalGhost;
  const pSlp = cfg.aiSlopReview;
  const pCmp = cfg.composite;
  const pWgt = cfg.weighting;

  const seatId = safeSeatId(seat, opts.seatIndex || 0);
  const validAnchors = opts.validAnchors || panelContext?.validAnchors || null;

  const spec = computeEvidenceSpecificity(seat, null, { validAnchors });
  const rating10 = extractRating10(seat);
  const confidence5 = extractConfidence5(seat);

  // Determine whether EFFORT_SHALLOW applies (panelHasProseGuard protects compact Mode A / unit-test ballots)
  const isOpenReviewInput = opts.inputFormat === 'openreview' || panelContext?.inputFormat === 'openreview';
  const expectFullProse = opts.expectFullProse === true
    || panelContext?.expectFullProse === true
    || isOpenReviewInput;
  const effortApplicable = expectFullProse
    ? true
    : (panelContext?.panelHasProse !== undefined ? Boolean(panelContext.panelHasProse) : true);

  // Signal 1: EFFORT_SHALLOW
  let sEffort = null;
  let flagEffort = false;
  if (effortApplicable) {
    if (spec.subWordCount < 5) {
      sEffort = 1.0;
    } else {
      const pLen = ramp(spec.subWordCount, pEff.word_ok, pEff.word_low);
      const pEv = 1.0 - spec.specificityScore;
      let pCli = ramp(spec.clichePer100w, pEff.cliche_low, pEff.cliche_high);
      pCli *= (1.0 - 0.65 * spec.specificityScore);
      const pDiv = ramp(spec.uniqueBigramRatio, pEff.bigram_ok, pEff.bigram_min);
      sEffort = clamp(
        pEff.w_length * pLen
        + pEff.w_evidence * pEv
        + pEff.w_cliche * pCli
        + pEff.w_diversity * pDiv,
        0,
        1
      );
      if (spec.spamPaddingDetected) {
        sEffort = Math.max(sEffort, 0.88);
      }
    }
    flagEffort = sEffort >= pEff.flag_threshold;
  }

  // Signal 3: SUBSCORE_CONTRADICTION
  const subContra = computeSubscoreContradiction(seat, cfg);
  const sContra = subContra.available ? subContra.penalty : null;
  const flagContra = subContra.flagged;

  // Signal 6: AI_SLOP_REVIEW
  const aiAudit = runAiSlopAudit(seat, panelContext, { ...opts, validAnchors });
  const aiSlopScore = aiAudit.score;
  const effectiveWordsForSlop = Math.max(spec.wordCount, aiAudit.wordCount);
  const sSlop = ramp(aiSlopScore, pSlp.score_start, pSlp.score_full);
  const flagSlop = Boolean(
    effectiveWordsForSlop >= pSlp.min_words_for_flag
    && (aiSlopScore >= pSlp.flag_score_100 || sSlop >= pSlp.flag_threshold)
  );

  // Signal 5: REBUTTAL_GHOST
  const ghostAvailable = Boolean(panelContext?.rebuttalAvailable) && panelContext?.reviewerParticipated !== undefined;
  let sGhost = null;
  let flagGhost = false;
  let reviewerParticipated = null;
  const peersEngaged = toFiniteNumberOrNull(panelContext?.peersEngagedOrUpdated) ?? 0;
  const totalPeers = Math.max(1, toFiniteNumberOrNull(panelContext?.peerCount) ?? 0);
  if (ghostAvailable) {
    reviewerParticipated = Boolean(panelContext.reviewerParticipated);
    const peerRatio = peersEngaged / totalPeers;
    const peersActive = (peersEngaged >= pGho.min_engaged_peers)
      || (totalPeers <= 2 && peerRatio >= pGho.min_engaged_peer_ratio && peersEngaged >= 1);
    if (!reviewerParticipated && peersActive) {
      const isNeg = rating10 !== null && rating10 <= pGho.negative_rating_cutoff_10pt;
      sGhost = isNeg ? pGho.negative_ghost_risk : pGho.positive_ghost_risk;
    } else {
      sGhost = 0.0;
    }
    flagGhost = sGhost >= pGho.flag_threshold;
  }

  // Signal 2: ROGUE_OUTLIER (Two-Sided Asymmetric + Substantiated Lone-Wolf Shield)
  const peerRatings = Array.isArray(panelContext?.peerRatings10)
    ? panelContext.peerRatings10.map(toFiniteNumberOrNull).filter((v) => v !== null)
    : [];
  const totalRatedSeats = peerRatings.length + (rating10 !== null ? 1 : 0);
  const outlierAvailable = totalRatedSeats >= pOut.min_panel_size && rating10 !== null && peerRatings.length >= 2;

  let sOutlier = null;
  let flagOutlier = false;
  let looMedian10 = null;
  let looMad10 = null;
  let modifiedZ = null;
  let deviation = null;
  let outlierDirection = 'none';
  let loneWolfProtected = false;
  let loneWolfProtectionReason = null;

  if (outlierAvailable) {
    looMedian10 = computeMedian(peerRatings);
    looMad10 = computeMedian(peerRatings.map((r) => Math.abs(r - looMedian10)));
    const sigma = Math.max(pOut.mad_scale_factor * looMad10, pOut.sigma_floor_10pt);
    deviation = rating10 - looMedian10;
    const absGap = Math.abs(deviation);
    modifiedZ = absGap / sigma;
    outlierDirection = deviation < 0 ? 'negative' : (deviation > 0 ? 'positive' : 'none');

    const rawOutlier = absGap >= pOut.min_abs_gap_10pt
      ? ramp(modifiedZ, pOut.z_start, pOut.z_full)
      : 0.0;

    const lwGuard = computeLoneWolfEvidenceGuard(
      seat,
      {
        specificity: spec,
        aiSlopScore,
        confidence5,
        subscoreContradiction: subContra,
        outlierDirection,
        rawOutlier,
      },
      cfg
    );

    const evidenceShield = spec.specificityScore * (1.0 - 0.5 * sSlop);
    if (lwGuard.protected) {
      loneWolfProtected = true;
      loneWolfProtectionReason = lwGuard.reason;
      sOutlier = Math.min(rawOutlier * (1.0 - pOut.neg_evidence_shield_gamma * evidenceShield), pOut.lone_wolf_outlier_cap);
      flagOutlier = false;
    } else if (outlierDirection === 'positive') {
      const effGamma = lwGuard.noHardPathology ? pOut.pos_evidence_shield_gamma : 0.0;
      sOutlier = clamp(rawOutlier * (1.0 - effGamma * evidenceShield), 0, 1);
      flagOutlier = sOutlier >= pOut.flag_threshold;
    } else {
      sOutlier = clamp(rawOutlier * (1.0 - 0.35 * pOut.neg_evidence_shield_gamma * evidenceShield), 0, 1);
      flagOutlier = sOutlier >= pOut.flag_threshold;
    }
  }

  // Signal 4: CONFIDENCE_MISCALIBRATION
  let sConf = null;
  let flagConf = false;
  let confMode = null;
  if (confidence5 !== null) {
    const effForConf = sEffort !== null ? sEffort : 0.0;
    if (confidence5 <= 1.5) {
      sConf = clamp(pCnf.low_conf_1_risk + 0.25 * effForConf, 0, 1);
      confMode = 'LOW_CONF_GUESS';
    } else if (confidence5 <= 2.5) {
      sConf = clamp(pCnf.low_conf_2_risk + 0.25 * effForConf, 0, 1);
      confMode = 'LOW_CONF_SHALLOW';
    } else if (confidence5 >= pCnf.overconf_min_conf && sEffort !== null) {
      const shallowExcess = ramp(sEffort, pCnf.overconf_effort_start, pCnf.overconf_effort_full);
      const mult = confidence5 >= 4.5 ? pCnf.conf5_multiplier : pCnf.conf4_multiplier;
      sConf = clamp(shallowExcess * mult, 0, 1);
      if (sConf > 0) confMode = 'OVERCONFIDENT_SHALLOW';
    } else {
      sConf = 0.0;
    }
    flagConf = sConf >= pCnf.flag_threshold;
  }

  // Composite Multiplicative Survival Score q_i in [q_min, 1.0]
  const activeSignals = [
    [QUALITY_FLAGS.EFFORT_SHALLOW, sEffort, flagEffort, pCmp.beta_effort],
    [QUALITY_FLAGS.ROGUE_OUTLIER, sOutlier, flagOutlier, pCmp.beta_outlier],
    [QUALITY_FLAGS.SUBSCORE_CONTRADICTION, sContra, flagContra, pCmp.beta_contra],
    [QUALITY_FLAGS.CONFIDENCE_MISCALIBRATION, sConf, flagConf, pCmp.beta_conf],
    [QUALITY_FLAGS.REBUTTAL_GHOST, sGhost, flagGhost, pCmp.beta_ghost],
    [QUALITY_FLAGS.AI_SLOP_REVIEW, sSlop, flagSlop, pCmp.beta_slop],
  ];

  let q = 1.0;
  for (const [, sval, , beta] of activeSignals) {
    if (sval !== null) {
      q *= Math.max(0.01, 1.0 - clamp(beta, 0, 0.95) * clamp(sval, 0, 1));
    }
  }
  q = clamp(q, pCmp.q_min, 1.0);

  if (loneWolfProtected) {
    const floor = Math.max(pCmp.bad_threshold_q + 0.12, pCmp.loneWolfQualityFloor ?? 0.65);
    q = Math.max(q, floor);
  }

  const flags = activeSignals.filter(([, , flg]) => flg).map(([name]) => name);
  const flaggedBad = !loneWolfProtected && (q < pCmp.bad_threshold_q || flags.length >= pCmp.min_flags_for_bad);
  const qualityTier = flaggedBad
    ? QUALITY_TIERS.LOW_QUALITY
    : (q < pCmp.moderate_threshold_q ? QUALITY_TIERS.STANDARD : QUALITY_TIERS.HIGH);

  const recommendedWeightMultiplier = round4(
    Math.max(pCmp.minWeightMultiplier ?? 0.05, Math.pow(q, pWgt.gamma_quality))
  );
  const downweighted = !loneWolfProtected && (recommendedWeightMultiplier < 0.88 || flaggedBad || flags.length > 0);

  // Human-readable English explanations
  const reasons = [];
  if (flagEffort) {
    if (spec.spamPaddingDetected) {
      reasons.push(`Copy-paste or repetitive padding detected (${spec.wordCount} raw words, unique trigram ratio ${spec.uniqueTrigramRatio}).`);
    } else {
      reasons.push(`Shallow review depth (${spec.subWordCount} substantive words, ${spec.uniqueAnchorCount} paper-specific anchors).`);
    }
  }
  if (flagOutlier) {
    const dirLabel = outlierDirection === 'positive' ? 'inflated high' : 'harsh';
    reasons.push(`Unsubstantiated ${dirLabel} outlier (rating ${round3(rating10)} vs LOO peer median ${round3(looMedian10)}, z=${round3(modifiedZ)}).`);
  }
  if (flagContra) {
    reasons.push(`Sub-scores predict ${subContra.expectedRating10}/10 (soundness=${subContra.subscoresUsed.soundness}, contribution=${subContra.subscoresUsed.contribution}) but overall rating is ${subContra.observedRating10}/10.`);
  }
  if (flagConf) {
    if (confMode === 'OVERCONFIDENT_SHALLOW') {
      reasons.push(`High confidence (${confidence5}/5) paired with shallow, lightly anchored review prose.`);
    } else {
      reasons.push(`Very low reviewer confidence (${confidence5}/5) indicates limited familiarity with the topic.`);
    }
  }
  if (flagGhost) {
    reasons.push(`No rebuttal participation despite author reply and ${peersEngaged} engaged peer reviewer(s).`);
  }
  if (flagSlop) {
    reasons.push(`Elevated LLM-slop review style (${aiSlopScore}/100; markers: ${aiAudit.markerHits.slice(0, 4).join(', ') || 'template/phrase cues'}).`);
  }
  if (loneWolfProtected && loneWolfProtectionReason) {
    reasons.push(loneWolfProtectionReason);
  }

  return {
    schemaVersion: QUALITY_SCHEMA_VERSION,
    seatId,
    qualityScore: round3(q),
    qualityTier,
    recommendedWeightMultiplier,
    downweighted,
    excludedFromClean: false,
    flaggedBad,
    loneWolfProtected,
    loneWolfProtectionReason,
    flags,
    reasons,
    signals: {
      effortShallow: {
        flagged: flagEffort,
        penalty: sEffort !== null ? round4(sEffort) : 0,
        applicable: effortApplicable,
        wordCount: spec.wordCount,
        subWordCount: spec.subWordCount,
        uniqueWordRatio: spec.uniqueWordRatio,
        uniqueBigramRatio: spec.uniqueBigramRatio,
        uniqueTrigramRatio: spec.uniqueTrigramRatio,
        spamPaddingDetected: spec.spamPaddingDetected,
        uniqueAnchorCount: spec.uniqueAnchorCount,
        distinctAnchorTypes: spec.distinctAnchorTypes,
        specificityScore: spec.specificityScore,
      },
      rogueOutlier: {
        flagged: flagOutlier,
        penalty: sOutlier !== null ? round4(sOutlier) : 0,
        available: outlierAvailable,
        rating10: rating10 !== null ? round3(rating10) : null,
        looMedian10: looMedian10 !== null ? round3(looMedian10) : null,
        looMad10: looMad10 !== null ? round3(looMad10) : null,
        modifiedZ: modifiedZ !== null ? round3(modifiedZ) : null,
        deviation: deviation !== null ? round3(deviation) : null,
        direction: outlierDirection,
        suppressedByLoneWolfGuard: loneWolfProtected,
      },
      subscoreContradiction: subContra,
      confidenceMiscalibration: {
        flagged: flagConf,
        penalty: sConf !== null ? round4(sConf) : 0,
        available: confidence5 !== null,
        confidence: confidence5 !== null ? round3(confidence5) : null,
        confidenceNorm5: confidence5 !== null ? round3(confidence5) : null,
        mode: confMode,
      },
      rebuttalGhost: {
        flagged: flagGhost,
        penalty: sGhost !== null ? round4(sGhost) : 0,
        available: ghostAvailable,
        authorReplied: Boolean(panelContext?.authorReplied),
        reviewerParticipated,
        peersEngagedOrUpdated: peersEngaged,
      },
      aiSlopReview: {
        flagged: flagSlop,
        penalty: round4(sSlop),
        available: true,
        aiSlopScore,
        markerHits: aiAudit.markerHits,
        genericClicheRatio: spec.genericClicheRatio,
        unicodeEmDashCount: aiAudit.unicodeEmDashCount,
        substantiatedGuardrailApplied: aiAudit.substantiatedGuardrailApplied,
      },
    },
  };
}

function buildPanelDiscussionContext(seats, panelContext) {
  const discussions = Array.isArray(panelContext?.discussions) ? panelContext.discussions : null;
  const activeById = Object.create(null);

  // Explicit per-seat participation flags (e.g. from custom callers/tests)
  let explicitParticipationSeen = false;
  for (let i = 0; i < seats.length; i += 1) {
    const s = seats[i];
    const sid = safeSeatId(s, i);
    const initR = toFiniteNumberOrNull(s?.initial_rating_norm_10);
    const finalR = toFiniteNumberOrNull(s?.final_rating_norm_10);
    const scoreUpdated = initR !== null && finalR !== null && Math.abs(finalR - initR) >= 0.5;
    if (typeof s?.participatedInRebuttal === 'boolean') {
      explicitParticipationSeen = true;
      activeById[sid] = s.participatedInRebuttal || scoreUpdated;
    } else if (toFiniteNumberOrNull(s?.rebuttalReplyCount) !== null) {
      explicitParticipationSeen = true;
      activeById[sid] = Number(s.rebuttalReplyCount) > 0 || scoreUpdated;
    } else {
      activeById[sid] = scoreUpdated;
    }
  }

  if (explicitParticipationSeen && panelContext?.authorReplied === true) {
    const totalActive = Object.values(activeById).filter(Boolean).length;
    return {
      available: totalActive >= 1,
      authorReplied: true,
      activeById,
      totalActive,
    };
  }

  if (!discussions || discussions.length === 0) {
    return { available: false, authorReplied: Boolean(panelContext?.authorReplied), activeById, totalActive: 0 };
  }

  let authorPosts = 0;
  let authorWords = 0;
  const revPosts = Object.create(null);
  const knownIds = new Set(seats.map((s, i) => safeSeatId(s, i)));

  for (const msg of discussions) {
    if (!msg || typeof msg !== 'object') continue;
    const role = String(msg.author_role || '').toLowerCase();
    const aid = typeof msg.author_id === 'string' ? msg.author_id.trim() : '';
    const wc = toFiniteNumberOrNull(msg.word_count) ?? (String(msg.text || '').match(WORD_RE) || []).length;
    if (role === 'author') {
      authorPosts += 1;
      authorWords += wc;
    } else if (role === 'reviewer' && aid && !FORBIDDEN_PROTO_KEYS.has(aid)) {
      revPosts[aid] = (revPosts[aid] || 0) + 1;
    }
  }

  let matchedRevPosts = 0;
  for (const rid of knownIds) {
    if (revPosts[rid] > 0) matchedRevPosts += revPosts[rid];
  }
  const hasIdAlignment = knownIds.size >= 2 && (matchedRevPosts > 0 || Object.keys(revPosts).length === 0);

  for (const rid of knownIds) {
    if (revPosts[rid] > 0) activeById[rid] = true;
  }
  const totalActive = Object.values(activeById).filter(Boolean).length;
  const authorReplied = authorPosts >= 1 && authorWords >= 40;
  const available = authorReplied && hasIdAlignment && totalActive >= 1;

  return { available, authorReplied, activeById, totalActive };
}

/**
 * Audits an entire review panel, computing Leave-One-Out peer statistics, panel prose
 * availability, rebuttal ghosting context, and Panel Collapse Safety Floor enforcement.
 */
export function auditPanelQuality(seats, panelContext = {}, opts = {}) {
  const list = Array.isArray(seats) ? seats : [];
  const cfg = mergeConfig(DEFAULT_QUALITY_CONFIG, opts.config);
  const pCmp = cfg.composite;
  const m = list.length;

  const flagCounts = {
    EFFORT_SHALLOW: 0,
    ROGUE_OUTLIER: 0,
    SUBSCORE_CONTRADICTION: 0,
    CONFIDENCE_MISCALIBRATION: 0,
    REBUTTAL_GHOST: 0,
    AI_SLOP_REVIEW: 0,
  };

  if (m === 0) {
    return {
      schemaVersion: QUALITY_SCHEMA_VERSION,
      calibrationVersion: cfg.calibrationVersion || QUALITY_CALIBRATION_VERSION,
      seatCount: 0,
      cleanSeatCount: 0,
      flaggedSeatCount: 0,
      downweightedSeatCount: 0,
      excludedSeatCount: 0,
      loneWolfProtectedCount: 0,
      meanQualityScore: 0,
      minQualityScore: 0,
      panelHasProse: false,
      lowPanelQualityWarning: false,
      panelSafetyFallbackApplied: false,
      flaggedSeatIds: [],
      excludedSeatIds: [],
      loneWolfProtectedSeatIds: [],
      flagCounts,
      seatAudits: [],
      bySeatId: Object.create(null),
    };
  }

  // Detect whether the panel actually carries review prose (protects compact Mode A / unit-test ballots)
  const isOpenReviewInput = opts.inputFormat === 'openreview' || panelContext?.inputFormat === 'openreview';
  let maxSeatWords = 0;
  const seatRatings10 = [];
  for (let i = 0; i < m; i += 1) {
    const s = list[i];
    const txt = extractReviewText(s).fullText;
    const wc = (txt.match(WORD_RE) || []).length;
    if (wc > maxSeatWords) maxSeatWords = wc;
    seatRatings10.push(extractRating10(s));
  }
  const panelHasProse = opts.expectFullProse === true
    || panelContext?.expectFullProse === true
    || isOpenReviewInput
    || maxSeatWords >= 40;

  const discCtx = buildPanelDiscussionContext(list, panelContext);

  const seatAudits = [];
  for (let i = 0; i < m; i += 1) {
    const s = list[i];
    const sid = safeSeatId(s, i);
    const peerRatings10 = [];
    for (let j = 0; j < m; j += 1) {
      if (j !== i && seatRatings10[j] !== null) {
        peerRatings10.push(seatRatings10[j]);
      }
    }

    let peersEngaged = 0;
    if (discCtx.available) {
      for (const [k, active] of Object.entries(discCtx.activeById)) {
        if (k !== sid && active) peersEngaged += 1;
      }
    }

    const audit = auditReviewerQuality(
      s,
      {
        ...panelContext,
        panelHasProse,
        peerRatings10,
        peerCount: Math.max(0, m - 1),
        rebuttalAvailable: discCtx.available,
        authorReplied: discCtx.authorReplied,
        reviewerParticipated: discCtx.available ? Boolean(discCtx.activeById[sid]) : undefined,
        peersEngagedOrUpdated: peersEngaged,
      },
      { ...opts, config: cfg, seatIndex: i }
    );
    seatAudits.push(audit);
  }

  // Panel Collapse Safety Floor for hard exclusion: never drop below min_retained_seats!
  const minRetained = Math.min(m, Math.max(1, pCmp.min_retained_seats));
  const maxExcl = Math.max(0, Math.min(Math.floor(m * pCmp.max_excluded_fraction), m - minRetained));
  const badIndices = seatAudits
    .map((a, idx) => ({ idx, a }))
    .filter(({ a }) => a.flaggedBad && !a.loneWolfProtected)
    .sort((x, y) => x.a.qualityScore - y.a.qualityScore)
    .map(({ idx }) => idx);

  const panelSafetyFallbackApplied = badIndices.length > maxExcl && badIndices.length > 0;
  for (const idx of badIndices.slice(0, maxExcl)) {
    seatAudits[idx].excludedFromClean = true;
    seatAudits[idx].qualityTier = QUALITY_TIERS.EXCLUDED;
  }

  const bySeatId = Object.create(null);
  let sumQ = 0;
  let minQ = 1;
  let flaggedSeatCount = 0;
  let downweightedSeatCount = 0;
  let excludedSeatCount = 0;
  let loneWolfProtectedCount = 0;
  const flaggedSeatIds = [];
  const excludedSeatIds = [];
  const loneWolfProtectedSeatIds = [];

  for (const audit of seatAudits) {
    bySeatId[audit.seatId] = audit;
    sumQ += audit.qualityScore;
    if (audit.qualityScore < minQ) minQ = audit.qualityScore;
    if (audit.flags.length > 0 || audit.flaggedBad) {
      flaggedSeatCount += 1;
      flaggedSeatIds.push(audit.seatId);
    }
    if (audit.downweighted) downweightedSeatCount += 1;
    if (audit.excludedFromClean) {
      excludedSeatCount += 1;
      excludedSeatIds.push(audit.seatId);
    }
    if (audit.loneWolfProtected) {
      loneWolfProtectedCount += 1;
      loneWolfProtectedSeatIds.push(audit.seatId);
    }
    for (const flg of audit.flags) {
      if (Object.prototype.hasOwnProperty.call(flagCounts, flg)) {
        flagCounts[flg] += 1;
      }
    }
  }

  const meanQualityScore = round3(sumQ / m);
  const lowPanelQualityWarning = panelSafetyFallbackApplied || meanQualityScore < 0.55;

  return {
    schemaVersion: QUALITY_SCHEMA_VERSION,
    calibrationVersion: cfg.calibrationVersion || QUALITY_CALIBRATION_VERSION,
    seatCount: m,
    cleanSeatCount: m - excludedSeatCount,
    flaggedSeatCount,
    downweightedSeatCount,
    excludedSeatCount,
    loneWolfProtectedCount,
    meanQualityScore,
    minQualityScore: round3(minQ),
    panelHasProse,
    lowPanelQualityWarning,
    panelSafetyFallbackApplied,
    flaggedSeatIds,
    excludedSeatIds,
    loneWolfProtectedSeatIds,
    flagCounts,
    seatAudits,
    bySeatId,
  };
}

/**
 * Adapts an OpenReview / ICLR unified JSONL review object into an AreaChair-compatible ballot
 * while preserving exact rating_norm_10, subscores, confidence, text, and rebuttal metadata.
 */
export function adaptExternalReviewToBallot(review, venueSpec = null, opts = {}) {
  const r = review && typeof review === 'object' ? review : {};
  const seatId = safeSeatId(r, opts.seatIndex || 0);
  const rating10 = extractRating10(r);
  const overallScore = rating10 !== null ? mapRating10ToOverallScore(rating10, { scaleHint: opts.scaleHint }) : -1;
  const conf5 = extractConfidence5(r);
  const confidence = conf5 !== null ? Math.max(1, Math.min(5, Math.round(conf5))) : 3;

  const s4 = toFiniteNumberOrNull(r.soundness);
  const p4 = toFiniteNumberOrNull(r.presentation);
  const c4 = toFiniteNumberOrNull(r.contribution);

  // Derive 10-dimension charter scores faithfully from sub-scores or rating when unavailable
  const defaultDim = overallScore >= 1 ? 2 : (overallScore <= -2 ? 1 : 1);
  const soundDim = s4 !== null ? Math.max(0, Math.min(3, Math.round(s4) - 1)) : defaultDim;
  const presDim = p4 !== null ? Math.max(0, Math.min(3, Math.round(p4) - 1)) : defaultDim;
  const contribDim = c4 !== null ? Math.max(0, Math.min(3, Math.round(c4) - 1)) : defaultDim;

  const dimensions = {};
  for (const dim of DIMENSIONS_10) {
    if (dim === 'presentation_clarity') dimensions[dim] = presDim;
    else if (dim === 'novelty_contribution' || dim === 'scope_venue_fit') dimensions[dim] = contribDim;
    else if (dim === 'methodological_rigor' || dim === 'statistical_validity' || dim === 'evidence_grounding') dimensions[dim] = soundDim;
    else dimensions[dim] = Math.max(1, defaultDim);
  }

  const subscores = {};
  if (s4 !== null) subscores.soundness = clamp(s4, 1, 4);
  if (p4 !== null) subscores.presentation = clamp(p4, 1, 4);
  if (c4 !== null) subscores.contribution = clamp(c4, 1, 4);

  const sections = {};
  if (typeof r.summary === 'string' && r.summary.trim()) sections.Summary = r.summary;
  if (typeof r.strengths === 'string' && r.strengths.trim()) sections.Strengths = r.strengths;
  if (typeof r.weaknesses === 'string' && r.weaknesses.trim()) sections.Weaknesses = r.weaknesses;
  if (typeof r.questions === 'string' && r.questions.trim()) sections.Questions = r.questions;

  return {
    schemaVersion: '1.0.0',
    seatId,
    roleTitle: String(r.roleTitle || seatId),
    reviewer_id: typeof r.reviewer_id === 'string' ? r.reviewer_id : seatId,
    review_id: typeof r.review_id === 'string' ? r.review_id : seatId,
    round: 'r1_blind',
    blindIsolated: true,
    model: 'openreview/human',
    body: typeof r.text === 'string' ? r.text : '',
    text: typeof r.text === 'string' ? r.text : '',
    summary: typeof r.summary === 'string' ? r.summary : '',
    strengths: typeof r.strengths === 'string' ? r.strengths : '',
    weaknesses: typeof r.weaknesses === 'string' ? r.weaknesses : '',
    questions: typeof r.questions === 'string' ? r.questions : '',
    word_count: toFiniteNumberOrNull(r.word_count),
    rating_raw: toFiniteNumberOrNull(r.rating_raw),
    rating_scale_max: toFiniteNumberOrNull(r.rating_scale_max) ?? 10,
    rating_norm_10: rating10,
    initial_rating_norm_10: toFiniteNumberOrNull(r.initial_rating_norm_10),
    final_rating_norm_10: toFiniteNumberOrNull(r.final_rating_norm_10),
    confidence_raw: conf5,
    confidence_scale_max: toFiniteNumberOrNull(r.confidence_scale_max) ?? 5,
    soundness: s4 !== null ? clamp(s4, 1, 4) : null,
    presentation: p4 !== null ? clamp(p4, 1, 4) : null,
    contribution: c4 !== null ? clamp(c4, 1, 4) : null,
    venueNative: {
      venueId: String(venueSpec?.id || 'iclr'),
      primaryRating: toFiniteNumberOrNull(r.rating_raw) ?? rating10,
      subscores,
      confidence,
      sections,
    },
    mathGateBallot: {
      overallScore,
      ratingNorm10: rating10,
      confidence,
      dimensions,
      findings: [],
      flipIf: 'Address primary reviewer concerns with quantitative evidence.',
    },
  };
}
