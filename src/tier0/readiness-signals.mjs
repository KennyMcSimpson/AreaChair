import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseLatexStructure } from './latex-parser.mjs';

/**
 * $0 deterministic Manuscript Readiness & Rejection-Risk Diagnostic.
 *
 * Measures structural, quantitative and rhetorical acceptance correlates (quantitative specificity,
 * overclaiming, ablation/baseline density, statistical rigor, structural evidence, reproducibility,
 * limitations honesty, gap positioning). These are empirical correlates of acceptance, NOT a judgment
 * of semantic novelty or correctness, which belongs to blind review.
 *
 * All regexes are linear-time (no nested quantifiers) and every input is length-capped.
 */

export const READINESS_SCHEMA_VERSION = '1.0.0';

const MAX_INPUT_CHARS = 2_000_000;
const MAX_MATCHES_PER_PATTERN = 20_000;

const DATA_FILE_URL = new URL('../../data/openreview-calibration.json', import.meta.url);

export const READINESS_SIGNAL_IDS = Object.freeze([
  'RDY_QUANT_SPECIFICITY',
  'RDY_OVERCLAIM_RISK',
  'RDY_ABLATION_BASELINE',
  'RDY_STATISTICAL_RIGOR',
  'RDY_STRUCTURAL_EVIDENCE',
  'RDY_REPRODUCIBILITY',
  'RDY_LIMITATIONS_HONESTY',
  'RDY_GAP_POSITIONING',
]);

const SIGNAL_META = Object.freeze({
  RDY_QUANT_SPECIFICITY: { name: 'Quantitative Result Specificity', category: 'evidence', fullTextOnly: false },
  RDY_OVERCLAIM_RISK: { name: 'Claim Calibration (Overclaiming Risk)', category: 'claims', fullTextOnly: false },
  RDY_ABLATION_BASELINE: { name: 'Ablation, Baseline & Compute Parity Evidence', category: 'rigor', fullTextOnly: false },
  RDY_STATISTICAL_RIGOR: { name: 'Statistical Rigor & Uncertainty Reporting', category: 'rigor', fullTextOnly: false },
  RDY_STRUCTURAL_EVIDENCE: { name: 'Structural Evidence Density (Tables, Figures, Formalism, Citations)', category: 'structure', fullTextOnly: true },
  RDY_REPRODUCIBILITY: { name: 'Reproducibility & Implementation Detail', category: 'reproducibility', fullTextOnly: false },
  RDY_LIMITATIONS_HONESTY: { name: 'Mechanistic Limitations & Failure-Mode Honesty', category: 'honesty', fullTextOnly: true },
  RDY_GAP_POSITIONING: { name: 'Problem Gap Sharpness & Contrastive Positioning', category: 'positioning', fullTextOnly: false },
});

/**
 * Built-in fallback calibration. Wave-2 multi-year ICLR Dev/Val calibration is merged automatically from
 * `data/openreview-calibration.json -> manuscript_readiness_calibration` when present, or via `opts.calibration`.
 */
export const DEFAULT_READINESS_CALIBRATION = Object.freeze({
  version: 'iclr-2018-2026-stratified-v0.3.1',
  source: 'ICLR 2018-2026 stratified Dev (n=24,950 abstracts / 315 full-text PDFs) validated on stratified Val (n=8,314 / 109; full-text 8-signal Val AUROC 0.619, abstract-only Val AUROC 0.558)',
  weights: Object.freeze({
    full_text: Object.freeze({
      RDY_QUANT_SPECIFICITY: 0.0508,
      RDY_OVERCLAIM_RISK: 0.0671,
      RDY_ABLATION_BASELINE: 0.1289,
      RDY_STATISTICAL_RIGOR: 0.0828,
      RDY_STRUCTURAL_EVIDENCE: 0.2303,
      RDY_REPRODUCIBILITY: 0.226,
      RDY_LIMITATIONS_HONESTY: 0.1089,
      RDY_GAP_POSITIONING: 0.1051,
    }),
    abstract_only: Object.freeze({
      RDY_QUANT_SPECIFICITY: 0.2007,
      RDY_OVERCLAIM_RISK: 0.1189,
      RDY_ABLATION_BASELINE: 0.1631,
      RDY_STATISTICAL_RIGOR: 0.1944,
      RDY_REPRODUCIBILITY: 0.1189,
      RDY_GAP_POSITIONING: 0.2042,
    }),
  }),
  targets: Object.freeze({
    abstractQuantStrong: 3,
    bodyQuantPer1kWeak: 0.5,
    bodyQuantPer1kStrong: 4,
    overclaimPer1kFail: 1.2,
    abstractOverclaimFail: 3,
    ablationStrong: 4,
    baselineWeak: 1,
    baselineStrong: 8,
    parityStrong: 2,
    statStrong: 5,
    tablesStrong: 3,
    figuresStrong: 4,
    formalStrong: 5,
    citationsWeak: 5,
    citationsStrong: 30,
    reproStrong: 6,
    limitationCuesStrong: 4,
    gapCuesStrong: 3,
    theoremStrong: 4,
  }),
  lifts: Object.freeze({
    RDY_QUANT_SPECIFICITY: 1,
    RDY_OVERCLAIM_RISK: 1.037,
    RDY_ABLATION_BASELINE: 1.204,
    RDY_STATISTICAL_RIGOR: 1.093,
    RDY_STRUCTURAL_EVIDENCE: 1.636,
    RDY_REPRODUCIBILITY: 1.429,
    RDY_LIMITATIONS_HONESTY: 1.185,
    RDY_GAP_POSITIONING: 1.099,
  }),
  effectSizes: Object.freeze({
    RDY_QUANT_SPECIFICITY: -0.045,
    RDY_OVERCLAIM_RISK: 0.043,
    RDY_ABLATION_BASELINE: 0.205,
    RDY_STATISTICAL_RIGOR: 0.084,
    RDY_STRUCTURAL_EVIDENCE: 0.471,
    RDY_REPRODUCIBILITY: 0.46,
    RDY_LIMITATIONS_HONESTY: 0.152,
    RDY_GAP_POSITIONING: 0.142,
  }),
  bands: Object.freeze({ strong: 80, competitive: 62, borderline: 42 }),
  statusThresholds: Object.freeze({ strong: 75, adequate: 50, weak: 25 }),
  fullTextMinBodyWords: 450,
  fullTextMinSections: 3,
});

// ---------- Linear-time patterns ----------
const QUANT_RE = /\d+(?:\.\d+)?\s?(?:%|\\%|x\b|\u00D7|pp\b|points?\b|ms\b|dB\b|fold\b|times\b)|(?:\u00B1|\\pm|\+\/-)\s?\d/gi;
const OVERCLAIM_RE = /\b(?:universally|solves?\s+(?:all|every)|completely\s+(?:solves?|eliminates?)|always\s+outperforms?|outperforms?\s+all\s+(?:existing|prior|previous|other)|guarantees?\s+(?:optimal|perfect|universal)|groundbreaking|revolutionary|paradigm\s+shift|unprecedented|first[- ]ever|dramatically\s+outperforms?|perfect\s+accuracy|game[- ]chang(?:ing|er)|solves?\s+the\s+problem\s+of|definitively\s+(?:proves?|establishes?|solves?))\b/gi;
const ABLATION_RE = /\b(?:ablations?|ablated?|ablating|w\/o|sensitivity\s+analysis|component\s+analysis|removing\s+the|without\s+the\s+[a-z-]{2,30}\s+(?:module|loss|term|component|branch|layer))\b/gi;
const BASELINE_RE = /\b(?:baselines?|compared?\s+(?:with|against|to)|outperform(?:s|ed|ing)?|state[- ]of[- ]the[- ]art|SOTA)\b/gi;
const PARITY_RE = /\b(?:FLOPs?|parameter\s+counts?|number\s+of\s+parameters|wall[- ]clock|GPU[- ]hours?|same\s+(?:backbone|budget|compute|architecture)|matched\s+(?:compute|budget|parameters?)|compute[- ]matched|fair\s+comparison)\b/gi;
const STAT_WORD_RE = /\b(?:standard\s+deviations?|std\.?|standard\s+errors?|confidence\s+intervals?|error\s+bars?|random\s+seeds?|\d+\s+(?:random\s+)?seeds|\d+\s+(?:independent\s+)?runs|bootstrap(?:ped)?|wilcoxon|mann[- ]whitney|t[- ]tests?|statistically\s+significant|p\s?[<=\u2264]\s?0?\.\d+|95\s?%\s?CI)\b/gi;
const STAT_SYMBOL_RE = /(?:\u00B1|\\pm|\+\/-)/g;
const REPRO_RE = /\b(?:hyper-?parameters?|learning\s+rates?|batch\s+sizes?|implementation\s+details|training\s+details|code\s+(?:is|will\s+be)\s+(?:publicly\s+)?(?:available|released)|open[- ]source[ds]?|reproducib(?:le|ility)|appendix|supplementary\s+material|random\s+seed|data\s+splits?|train(?:ing)?\/(?:val(?:idation)?|test)\s+splits?)\b/gi;
const LIMITATION_CUE_RE = /\b(?:limitations?|fails?\s+(?:when|on|to\s+generalize)|failure\s+(?:modes?|cases?)|does\s+not\s+(?:generalize|scale|hold)|negative\s+results?|computational\s+overhead|memory\s+overhead|trade-?offs?|out\s+of\s+scope|threats?\s+to\s+validity|assumes?\s+that)\b/gi;
const APOLOGY_RE = /\b(?:we\s+must\s+admit|somewhat\s+limited|merely\s+an\s+initial\s+step|highlighting\s+the\s+need\s+for\s+further\s+research)\b/gi;
const GAP_RE = /\b(?:however|unlike|whereas|in\s+contrast|fail(?:s|ed)?\s+to|suffers?\s+from|bottlenecks?|limitations?\s+of\s+(?:existing|prior|current)|struggles?\s+(?:to|with)|remains?\s+(?:unclear|unknown|open)|cannot\s+(?:handle|scale|capture))\b/gi;
const ABLATION_NEGATION_RE = /\b(?:no|without|lack(?:s|ing)?|skip(?:ped|ping)?|omit(?:ted|ting)?|not\s+(?:perform|conduct|include|run|report)\w*)\s+(?:an?\s+|any\s+|further\s+|detailed\s+)?(?:ablations?|sensitivity\s+analysis|component\s+analysis)\b/gi;
const LIMITATION_NEGATION_RE = /\b(?:no|zero|without|free\s+of|have\s+no|has\s+no)\s+(?:major\s+|known\s+|significant\s+)?(?:limitations?|failure\s+(?:modes?|cases?)|threats?\s+to\s+validity)\b/gi;
const THEOREM_RE = /\b(?:theorem|lemma|proposition|corollary|proof)\b/gi;
// Never reward de-anonymized github.com/<user>/<repo> URLs (double-blind leak + 12x camera-ready confound).
const DEANONYMIZED_REPO_URL_RE = /https?:\/\/(?:www\.)?(?:github\.com|gitlab\.com|bitbucket\.org|huggingface\.co)\/(?!anonymous\b|anon[-_a-z0-9]*\b)[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+/gi;
const CODE_AVAIL_RE = /\b(?:code|implementation|artifact|supplementary)\b[^.\n]{0,70}\b(?:anonymous\.4open\.science|github\.com\/anonymous|will\s+be\s+(?:publicly\s+)?(?:released|made\s+available)|anonymized\s+(?:code|repository|link)|in\s+the\s+supplementary)\b/gi;
const TABLE_REF_RE = /\b(?:Table|Tab\.)\s?(\d{1,3})\b/g;
const FIGURE_REF_RE = /\b(?:Figure|Fig\.)\s?(\d{1,3})\b/g;
const NUMERIC_CITE_RE = /\[(\d{1,3}(?:\s?[,\u2013-]\s?\d{1,3}){0,8})\]/g;
const AUTHOR_YEAR_CITE_RE = /\bet\s+al\.?,?\s?\(?(?:19|20)\d{2}|\([A-Z][A-Za-z'-]{1,30}(?:\s(?:and|&)\s[A-Z][A-Za-z'-]{1,30})?,\s?(?:19|20)\d{2}/g;
const REFERENCES_HEADING_RE = /(?:^|\n)[ \t]*(?:\d{1,2}\.?[ \t]+)?(?:References|Bibliography)[ \t]*(?:\n|$)|\\bibliography\{|\\begin\{thebibliography\}|\\printbibliography/i;
const THEORY_SUBFIELD_RE = /^(?:theory|theory-robotics|theory_robotics)$/i;
const THEORY_VENUE_RE = /^(?:stoc|focs|soda|icalp|colt|ccc|esa|itcs)$/i;

let cachedFileCalibration;

function round1(v) {
  return Math.round(Number(v || 0) * 10) / 10;
}

function round3(v) {
  return Math.round(Number(v || 0) * 1000) / 1000;
}

function clamp01(v) {
  if (!Number.isFinite(v)) return 0;
  return v < 0 ? 0 : (v > 1 ? 1 : v);
}

/** Piecewise-linear ramp: 0 at or below `lo`, 1 at or above `hi`. */
function ramp(value, lo, hi) {
  const v = Number(value);
  if (!Number.isFinite(v)) return 0;
  if (hi <= lo) return v >= hi ? 1 : 0;
  return clamp01((v - lo) / (hi - lo));
}

function countMatches(re, text) {
  if (!text) return 0;
  re.lastIndex = 0;
  let count = 0;
  let m;
  while ((m = re.exec(text)) !== null) {
    count += 1;
    if (m[0].length === 0) re.lastIndex += 1;
    if (count >= MAX_MATCHES_PER_PATTERN) break;
  }
  re.lastIndex = 0;
  return count;
}

function distinctGroupValues(re, text) {
  const set = new Set();
  if (!text) return set;
  re.lastIndex = 0;
  let m;
  let guard = 0;
  while ((m = re.exec(text)) !== null) {
    set.add(m[1]);
    guard += 1;
    if (guard >= MAX_MATCHES_PER_PATTERN) break;
  }
  re.lastIndex = 0;
  return set;
}

function countWords(text) {
  if (!text) return 0;
  const m = String(text).match(/[A-Za-z0-9]+(?:[-'][A-Za-z0-9]+)*/g);
  return m ? m.length : 0;
}

function isPlainObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function safeMergeCalibration(base, override) {
  if (!isPlainObject(override)) return base;
  const out = {
    ...base,
    weights: {
      full_text: { ...base.weights.full_text },
      abstract_only: { ...base.weights.abstract_only },
    },
    targets: { ...base.targets },
    lifts: { ...base.lifts },
    effectSizes: { ...base.effectSizes },
    bands: { ...base.bands },
    statusThresholds: { ...base.statusThresholds },
  };
  const isSafeKey = (k) => k !== '__proto__' && k !== 'constructor' && k !== 'prototype';
  const mergeNumbers = (target, src, allowedKeys = null) => {
    if (!isPlainObject(src)) return;
    for (const [k, v] of Object.entries(src)) {
      if (!isSafeKey(k)) continue;
      if (allowedKeys && !allowedKeys.includes(k)) continue;
      if (typeof v === 'number' && Number.isFinite(v)) target[k] = v;
    }
  };
  if (isPlainObject(override.weights)) {
    mergeNumbers(out.weights.full_text, override.weights.full_text, READINESS_SIGNAL_IDS);
    mergeNumbers(out.weights.abstract_only, override.weights.abstract_only, READINESS_SIGNAL_IDS);
  }
  mergeNumbers(out.targets, override.targets);
  mergeNumbers(out.lifts, override.lifts, READINESS_SIGNAL_IDS);
  mergeNumbers(out.effectSizes, override.effectSizes, READINESS_SIGNAL_IDS);
  mergeNumbers(out.bands, override.bands, ['strong', 'competitive', 'borderline']);
  mergeNumbers(out.statusThresholds, override.statusThresholds, ['strong', 'adequate', 'weak']);
  if (typeof override.version === 'string') out.version = override.version.slice(0, 80);
  if (typeof override.source === 'string') out.source = override.source.slice(0, 240);
  if (typeof override.fullTextMinBodyWords === 'number' && override.fullTextMinBodyWords > 0) {
    out.fullTextMinBodyWords = override.fullTextMinBodyWords;
  }
  if (typeof override.fullTextMinSections === 'number' && override.fullTextMinSections > 0) {
    out.fullTextMinSections = override.fullTextMinSections;
  }
  return out;
}

function loadFileCalibration() {
  if (cachedFileCalibration !== undefined) return cachedFileCalibration;
  cachedFileCalibration = null;
  try {
    const raw = fs.readFileSync(fileURLToPath(DATA_FILE_URL), 'utf8');
    const parsed = JSON.parse(raw);
    if (isPlainObject(parsed?.manuscript_readiness_calibration)) {
      cachedFileCalibration = parsed.manuscript_readiness_calibration;
    }
  } catch {
    cachedFileCalibration = null;
  }
  return cachedFileCalibration;
}

/** Resolve effective calibration: builtin defaults <- data file block <- explicit `override`. */
export function resolveReadinessCalibration(override = null, opts = {}) {
  let cal = DEFAULT_READINESS_CALIBRATION;
  if (opts.useDataFile !== false) {
    cal = safeMergeCalibration(cal, loadFileCalibration());
  }
  return safeMergeCalibration(cal, override);
}

function sliceSectionText(text, sec) {
  if (!sec) return '';
  if (typeof sec.text === 'string') return sec.text;
  const start = Number.isInteger(sec.startOffset) ? sec.startOffset : 0;
  const end = Number.isInteger(sec.endOffset) && sec.endOffset > start ? sec.endOffset : text.length;
  return text.slice(start, Math.min(end, text.length));
}

function findSection(sections, re) {
  return sections.find((s) => re.test(String(s?.title || ''))) || null;
}

/**
 * Extract deterministic linear-time readiness features from an IngestedManuscript, a raw string,
 * or an abstract-only record (e.g. `{ title, abstract }` from an ICLR JSONL corpus).
 */
export function extractManuscriptReadinessFeatures(manuscript, opts = {}) {
  const cal = opts.calibration && opts.calibration.targets ? opts.calibration : resolveReadinessCalibration(opts.calibration, opts);
  const isObj = isPlainObject(manuscript);
  let text = typeof manuscript === 'string'
    ? manuscript
    : (isObj ? String(manuscript.manuscriptText || manuscript.text || manuscript.full_text || '') : '');
  const warnings = [];
  if (text.length > MAX_INPUT_CHARS) {
    text = text.slice(0, MAX_INPUT_CHARS);
    warnings.push(`Input truncated to ${MAX_INPUT_CHARS} characters for linear-time safety.`);
  }

  let parsed = opts.parsedStructure || null;
  if (!parsed && text) {
    try {
      parsed = parseLatexStructure(text, { sourceFormat: isObj ? manuscript.sourceFormat : undefined });
    } catch {
      parsed = null;
    }
  }

  const sections = (isObj && Array.isArray(manuscript.sections) && manuscript.sections.length > 0)
    ? manuscript.sections
    : (parsed?.sections || []);

  let abstract = String((isObj ? manuscript.abstract : '') || parsed?.abstract || '');
  if (abstract.length > 20_000) abstract = abstract.slice(0, 20_000);

  const refMatch = REFERENCES_HEADING_RE.exec(text);
  const bodyText = refMatch && refMatch.index > text.length * 0.3 ? text.slice(0, refMatch.index) : text;

  const parsedBodyWords = Number(isObj ? manuscript?.metrics?.bodyWords : NaN);
  const bodyWords = Number.isFinite(parsedBodyWords) && parsedBodyWords > 0
    ? parsedBodyWords
    : (parsed?.metrics?.bodyWords || countWords(bodyText));
  const abstractWords = countWords(abstract);

  const nonTrivialSections = sections.filter((s) => !/^(?:body|abstract|manuscript|abstract \/ draft)$/i.test(String(s?.title || '').trim()));
  let inputScope = (bodyWords >= cal.fullTextMinBodyWords || nonTrivialSections.length >= cal.fullTextMinSections) ? 'full_text' : 'abstract_only';
  if (opts.inputScope === 'full_text' || opts.inputScope === 'abstract_only') inputScope = opts.inputScope;
  if (inputScope === 'abstract_only' && !abstract) {
    abstract = text.slice(0, 6000);
  }

  const scanText = inputScope === 'full_text' ? bodyText : abstract;
  const scanWords = Math.max(1, inputScope === 'full_text' ? bodyWords : abstractWords);

  const introSec = findSection(sections, /\bintroduction\b/i);
  const introText = introSec ? sliceSectionText(text, introSec) : '';
  const gapText = `${abstract}\n${introText || (inputScope === 'full_text' ? bodyText.slice(0, 8000) : '')}`;

  // Captions / tables / figures
  const captions = (isObj && Array.isArray(manuscript.captions) && manuscript.captions.length > 0)
    ? manuscript.captions
    : (parsed?.captions || []);
  const captionTables = captions.filter((c) => c?.kind === 'table').length;
  const captionFigures = captions.filter((c) => c?.kind === 'figure').length;
  const tableCount = inputScope === 'full_text'
    ? Math.max(captionTables, distinctGroupValues(TABLE_REF_RE, bodyText).size)
    : 0;
  const figureCount = inputScope === 'full_text'
    ? Math.max(captionFigures, distinctGroupValues(FIGURE_REF_RE, bodyText).size)
    : 0;

  const equationCount = inputScope === 'full_text' ? Number(parsed?.equations?.count || 0) : 0;
  const theoremOrProofCount = countMatches(THEOREM_RE, scanText);

  let citationCount = 0;
  if (inputScope === 'full_text') {
    const latexCites = Array.isArray(parsed?.citations) ? new Set(parsed.citations.map((c) => c.key)).size : 0;
    const numericCites = countMatches(NUMERIC_CITE_RE, bodyText);
    const authorYear = countMatches(AUTHOR_YEAR_CITE_RE, bodyText);
    const bibEntries = Number(isObj ? manuscript?.metrics?.bibEntryCount : 0) || 0;
    citationCount = Math.max(latexCites, numericCites, authorYear, bibEntries);
  }

  const abstractQuantCount = countMatches(QUANT_RE, abstract);
  const quantResultCount = countMatches(QUANT_RE, scanText);
  const overclaimCount = countMatches(OVERCLAIM_RE, scanText);
  const abstractOverclaimCount = countMatches(OVERCLAIM_RE, abstract);
  const ablationCueCount = Math.max(0, countMatches(ABLATION_RE, scanText) - countMatches(ABLATION_NEGATION_RE, scanText));
  const baselineCueCount = countMatches(BASELINE_RE, scanText);
  const parityCueCount = countMatches(PARITY_RE, scanText);
  const statRigorCueCount = countMatches(STAT_WORD_RE, scanText) + countMatches(STAT_SYMBOL_RE, scanText);
  const reproCueCount = countMatches(REPRO_RE, scanText);
  const sanitizedCodeText = `${abstract}\n${scanText}`.replace(DEANONYMIZED_REPO_URL_RE, ' ');
  const codeAvailabilityCount = countMatches(CODE_AVAIL_RE, sanitizedCodeText);
  const limitationCueCount = inputScope === 'full_text'
    ? Math.max(0, countMatches(LIMITATION_CUE_RE, bodyText) - countMatches(LIMITATION_NEGATION_RE, bodyText))
    : 0;
  const apologyCount = countMatches(APOLOGY_RE, scanText);
  const gapContrastCueCount = countMatches(GAP_RE, gapText);

  const limitationsSection = findSection(sections, /\b(?:limitations?|threats?\s+to\s+validity|failure\s+(?:modes?|analysis|cases?)|broader\s+impacts?|scope\s+and\s+limitations)\b/i);

  return {
    inputScope,
    warnings,
    sections,
    introAnchor: introSec?.anchor || '[SEC:1]',
    evalAnchor: findSection(sections, /\b(?:experiments?|evaluation|results|empirical)\b/i)?.anchor || '[SEC:1]',
    methodAnchor: findSection(sections, /\b(?:method|methodology|approach|model|framework|design)\b/i)?.anchor || '[SEC:1]',
    limitationsAnchor: limitationsSection?.anchor || null,
    hasLimitationsSection: Boolean(limitationsSection),
    metrics: {
      bodyWords,
      abstractWords,
      sectionCount: nonTrivialSections.length,
      tableCount,
      figureCount,
      equationCount,
      theoremOrProofCount,
      citationCount,
      quantResultCount,
      abstractQuantCount,
      overclaimCount,
      abstractOverclaimCount,
      ablationCueCount,
      baselineCueCount,
      parityCueCount,
      statRigorCueCount,
      reproCueCount,
      codeAvailabilityCount,
      limitationCueCount,
      apologyCount,
      gapContrastCueCount,
      scanWords,
    },
  };
}

function statusFor(score, applicable, cal) {
  if (!applicable) return 'NOT_APPLICABLE';
  const t = cal.statusThresholds;
  if (score >= t.strong) return 'STRONG';
  if (score >= t.adequate) return 'ADEQUATE';
  if (score >= t.weak) return 'WEAK';
  return 'MISSING';
}

function bandFor(score, risky, cal) {
  const b = cal.bands;
  if (score >= b.strong && risky === 0) return 'STRONG';
  if (score >= b.competitive) return 'COMPETITIVE';
  if (score >= b.borderline) return 'BORDERLINE';
  return 'HIGH_RISK';
}

function tierHintFor(band) {
  switch (band) {
    case 'STRONG': return 'Spotlight / Oral structural contender';
    case 'COMPETITIVE': return 'Poster-competitive structure';
    case 'BORDERLINE': return 'Borderline: strengthen evidence before submission';
    default: return 'High structural rejection risk';
  }
}

function resolveSubfield(venueSpec, opts) {
  const raw = String(opts.subfield || venueSpec?.subfield || 'ai-ml').toLowerCase();
  const venueId = String(venueSpec?.id || opts.venueId || '').toLowerCase();
  const isTheory = THEORY_SUBFIELD_RE.test(raw) && (THEORY_VENUE_RE.test(venueId) || raw === 'theory');
  return { subfield: raw.replace(/-/g, '_'), isTheory: isTheory || THEORY_VENUE_RE.test(venueId) };
}

/**
 * Assess manuscript readiness. Returns ManuscriptReadinessReport (`schemaVersion: "1.0.0"`).
 * Never throws on null/empty/malformed input.
 */
export function assessManuscriptReadiness(manuscript, venueSpec = null, opts = {}) {
  const cal = resolveReadinessCalibration(opts.calibration || null, opts);
  const features = extractManuscriptReadinessFeatures(manuscript, { ...opts, calibration: cal });
  const m = features.metrics;
  const t = cal.targets;
  const full = features.inputScope === 'full_text';
  const { subfield, isTheory } = resolveSubfield(venueSpec, opts);
  const per1k = (count) => (count * 1000) / Math.max(1, m.scanWords);

  const raw = {};

  // 1. Quantitative specificity
  {
    const absPart = ramp(m.abstractQuantCount, 0, t.abstractQuantStrong);
    const bodyPart = ramp(per1k(m.quantResultCount), t.bodyQuantPer1kWeak, t.bodyQuantPer1kStrong);
    const theoryRelief = isTheory ? ramp(m.theoremOrProofCount, 0, t.theoremStrong) : 0;
    const score = full
      ? Math.max(0.5 * absPart + 0.5 * bodyPart, isTheory ? 0.4 * absPart + 0.6 * theoryRelief : 0)
      : Math.max(absPart, isTheory ? 0.6 * theoryRelief : 0);
    raw.RDY_QUANT_SPECIFICITY = {
      score: score * 100,
      value: m.abstractQuantCount,
      targetRange: full
        ? `>= ${t.abstractQuantStrong} quantified outcomes in abstract and >= ${t.bodyQuantPer1kStrong} per 1k body words`
        : `>= ${t.abstractQuantStrong} quantified outcomes in abstract`,
      evidenceFound: full
        ? `Detected ${m.abstractQuantCount} quantified outcome(s) in the abstract and ${m.quantResultCount} across the body (${round1(per1k(m.quantResultCount))} per 1k words).`
        : `Detected ${m.abstractQuantCount} quantified outcome(s) in the abstract.`,
      adviceWeak: 'State headline gains as concrete numbers (percent, x-speedup, points) with the dataset or regime they hold on, in both the abstract and results.',
      adviceStrong: 'Quantitative grounding meets top-venue norms; keep each headline number paired with variance or a confidence interval.',
      anchor: full ? features.evalAnchor : '[SEC:0]',
    };
  }

  // 2. Overclaiming risk (higher score = better calibrated claims)
  {
    let score;
    if (full) {
      const penalty = ramp(per1k(m.overclaimCount) + 0.5 * m.abstractOverclaimCount, 0, t.overclaimPer1kFail);
      const groundingRelief = ramp(m.quantResultCount, 4, 20) * 0.3;
      score = 1 - penalty * (1 - groundingRelief);
    } else {
      score = 1 - ramp(m.abstractOverclaimCount, 0, t.abstractOverclaimFail);
    }
    raw.RDY_OVERCLAIM_RISK = {
      score: score * 100,
      value: full ? m.overclaimCount : m.abstractOverclaimCount,
      targetRange: '0 unhedged universal or hype claims (e.g. "universally", "outperforms all", "groundbreaking")',
      evidenceFound: `Detected ${m.overclaimCount} unhedged universal/hype claim(s)${m.abstractOverclaimCount > 0 ? ` (${m.abstractOverclaimCount} in the abstract)` : ''}.`,
      adviceWeak: 'Bound every claim to the tested regime ("on 5 benchmarks", "under matched compute") and delete universal superlatives; overclaiming is the highest reject-vs-accept lift theme in OpenReview calibration.',
      adviceStrong: 'Claims are calibrated to evidence; keep scope qualifiers explicit.',
      anchor: m.abstractOverclaimCount > 0 ? '[SEC:0]' : features.introAnchor,
    };
  }

  // 3. Ablations, baselines & compute parity (theory: formal results)
  {
    let score;
    let evidence;
    let target;
    if (isTheory) {
      score = ramp(m.theoremOrProofCount, 0, t.theoremStrong);
      evidence = `Detected ${m.theoremOrProofCount} theorem/lemma/proof cue(s) (theory venue: formal results replace empirical ablations).`;
      target = `>= ${t.theoremStrong} formal theorem/lemma/proof statements`;
    } else if (full) {
      score = 0.4 * ramp(m.ablationCueCount, 0, t.ablationStrong)
        + 0.4 * ramp(m.baselineCueCount, t.baselineWeak, t.baselineStrong)
        + 0.2 * ramp(m.parityCueCount, 0, t.parityStrong);
      evidence = `Detected ${m.ablationCueCount} ablation cue(s), ${m.baselineCueCount} baseline comparison cue(s), and ${m.parityCueCount} compute/parameter parity cue(s).`;
      target = `>= ${t.ablationStrong} ablation cues, >= ${t.baselineStrong} baseline cues, >= ${t.parityStrong} parity cues`;
    } else {
      score = ramp(m.baselineCueCount + m.ablationCueCount, 0, 2);
      evidence = `Detected ${m.baselineCueCount + m.ablationCueCount} baseline/ablation mention(s) in the abstract.`;
      target = '>= 2 baseline or ablation mentions in the abstract';
    }
    raw.RDY_ABLATION_BASELINE = {
      score: score * 100,
      value: isTheory ? m.theoremOrProofCount : m.ablationCueCount + m.baselineCueCount,
      targetRange: target,
      evidenceFound: evidence,
      adviceWeak: isTheory
        ? 'State main results as explicit theorems with proof sketches and compare bounds against prior work.'
        : 'Add controlled component ablations and strong recent baselines under matched compute/parameters; reviewers reject unisolated gains.',
      adviceStrong: 'Ablation and baseline coverage is solid; make sure every named component has a matched ablation row.',
      anchor: features.evalAnchor,
    };
  }

  // 4. Statistical rigor
  {
    const score = full ? ramp(m.statRigorCueCount, 0, t.statStrong) : ramp(m.statRigorCueCount, 0, 1);
    raw.RDY_STATISTICAL_RIGOR = {
      score: (isTheory && full ? Math.max(score, ramp(m.theoremOrProofCount, 0, t.theoremStrong)) : score) * 100,
      value: m.statRigorCueCount,
      targetRange: full ? `>= ${t.statStrong} variance / CI / seed / significance cues` : '>= 1 uncertainty cue in the abstract',
      evidenceFound: `Detected ${m.statRigorCueCount} statistical rigor cue(s) (std, CI, error bars, seeds, significance tests).`,
      adviceWeak: 'Report mean +/- std over multiple seeds (or bootstrap CIs) for every headline result and state the number of runs.',
      adviceStrong: 'Uncertainty reporting is present; keep error bars on all main-table comparisons.',
      anchor: features.evalAnchor,
    };
  }

  // 5. Structural evidence (full text only)
  {
    const formal = Math.max(m.equationCount, m.theoremOrProofCount);
    const score = full
      ? (ramp(m.tableCount, 0, t.tablesStrong) + ramp(m.figureCount, 0, t.figuresStrong)
        + ramp(formal, 0, t.formalStrong) + ramp(m.citationCount, t.citationsWeak, t.citationsStrong)) / 4
      : 0;
    raw.RDY_STRUCTURAL_EVIDENCE = {
      score: score * 100,
      value: m.tableCount + m.figureCount,
      targetRange: `>= ${t.tablesStrong} tables, >= ${t.figuresStrong} figures, >= ${t.formalStrong} equations/theorems, >= ${t.citationsStrong} citations`,
      evidenceFound: full
        ? `Detected ${m.tableCount} table(s), ${m.figureCount} figure(s), ${m.equationCount} equation(s), ${m.theoremOrProofCount} theorem/proof cue(s), and ~${m.citationCount} citation(s).`
        : 'Not applicable to abstract-only input.',
      adviceWeak: 'Back the main claims with result tables, diagnostic figures, precise formalism, and a well-cited related-work synthesis.',
      adviceStrong: 'Structural evidence density is in line with accepted papers.',
      anchor: features.evalAnchor,
    };
  }

  // 6. Reproducibility
  {
    const score = full
      ? Math.max(ramp(m.reproCueCount, 0, t.reproStrong), m.codeAvailabilityCount > 0 ? 0.5 + 0.5 * ramp(m.reproCueCount, 0, t.reproStrong) : 0)
      : (m.codeAvailabilityCount > 0 ? 1 : 0.3);
    raw.RDY_REPRODUCIBILITY = {
      score: score * 100,
      value: m.reproCueCount,
      targetRange: full ? `>= ${t.reproStrong} implementation/hyperparameter/split/code cues` : 'Code or artifact availability statement',
      evidenceFound: `Detected ${m.reproCueCount} reproducibility cue(s) and ${m.codeAvailabilityCount} code/artifact availability statement(s).`,
      adviceWeak: 'Document hyperparameters, data splits, seeds and compute, and commit to an anonymized code release.',
      adviceStrong: 'Reproducibility detail is adequate; keep an anonymized artifact link in the submission.',
      anchor: features.methodAnchor,
    };
  }

  // 7. Limitations honesty (full text only)
  {
    let score = 0;
    if (full) {
      score = (features.hasLimitationsSection ? 0.55 : 0) + 0.45 * ramp(m.limitationCueCount, 0, t.limitationCuesStrong);
      if (m.apologyCount > 0 && m.limitationCueCount < 2) score *= 0.5;
    }
    raw.RDY_LIMITATIONS_HONESTY = {
      score: clamp01(score) * 100,
      value: m.limitationCueCount,
      targetRange: `Dedicated Limitations section with >= ${t.limitationCuesStrong} mechanistic failure/overhead/assumption cues`,
      evidenceFound: full
        ? `${features.hasLimitationsSection ? 'Dedicated limitations section found' : 'No dedicated limitations section'}; ${m.limitationCueCount} mechanistic limitation cue(s)${m.apologyCount > 0 ? `, ${m.apologyCount} apologetic boilerplate phrase(s)` : ''}.`
        : 'Not applicable to abstract-only input.',
      adviceWeak: 'Add a Limitations section naming concrete failure regimes, overheads and assumptions instead of apologetic boilerplate.',
      adviceStrong: 'Limitations are concrete and mechanistic.',
      anchor: features.limitationsAnchor || '[SEC:1]',
    };
  }

  // 8. Gap positioning
  {
    const score = ramp(m.gapContrastCueCount, 0, t.gapCuesStrong);
    raw.RDY_GAP_POSITIONING = {
      score: score * 100,
      value: m.gapContrastCueCount,
      targetRange: `>= ${t.gapCuesStrong} concrete failure-mode or contrastive positioning cues in abstract/introduction`,
      evidenceFound: `Detected ${m.gapContrastCueCount} gap/contrast cue(s) (e.g. "however", "unlike", "fails to", "bottleneck") in the abstract and introduction.`,
      adviceWeak: 'Name the concrete failure mode of the strongest prior method and contrast your mechanism against it explicitly.',
      adviceStrong: 'The gap is stated sharply and contrasted with prior work.',
      anchor: features.introAnchor,
    };
  }

  const weightSet = full ? cal.weights.full_text : cal.weights.abstract_only;
  let activeWeightSum = 0;
  for (const id of READINESS_SIGNAL_IDS) {
    const applicable = !(SIGNAL_META[id].fullTextOnly && !full);
    const w = applicable ? Number(weightSet[id] || 0) : 0;
    if (w > 0) activeWeightSum += w;
  }
  if (activeWeightSum <= 0) activeWeightSum = 1;

  const signals = [];
  let weighted = 0;
  for (const id of READINESS_SIGNAL_IDS) {
    const meta = SIGNAL_META[id];
    const r = raw[id];
    const applicable = !(meta.fullTextOnly && !full);
    const baseWeight = applicable ? Number(weightSet[id] || 0) : 0;
    const weight = baseWeight > 0 ? baseWeight / activeWeightSum : 0;
    const score = applicable ? Math.round(Math.max(0, Math.min(100, r.score))) : 0;
    const status = statusFor(score, applicable, cal);
    if (applicable) weighted += weight * score;
    signals.push({
      id,
      name: meta.name,
      category: meta.category,
      applicable,
      score,
      weight: round3(weight),
      status,
      value: r.value,
      targetRange: r.targetRange,
      effectSize: Number.isFinite(cal.effectSizes[id]) ? cal.effectSizes[id] : null,
      lift: Number.isFinite(cal.lifts[id]) ? cal.lifts[id] : null,
      evidenceFound: r.evidenceFound,
      advice: !applicable
        ? 'Not applicable to abstract-only input; supply the full manuscript to evaluate this signal.'
        : (status === 'STRONG' || status === 'ADEQUATE' ? r.adviceStrong : r.adviceWeak),
      anchor: r.anchor,
    });
  }

  const overallScore = round1(weighted);
  const risky = signals.filter((s) => s.applicable && (s.status === 'MISSING' || (s.status === 'WEAK' && s.weight >= 0.12))).length;
  const readinessBand = bandFor(overallScore, risky, cal);

  const topRisks = signals
    .filter((s) => s.applicable && (s.status === 'WEAK' || s.status === 'MISSING'))
    .sort((a, b) => (b.weight * (100 - b.score)) - (a.weight * (100 - a.score)))
    .slice(0, 3)
    .map((s) => ({ signalId: s.id, name: s.name, score: s.score, status: s.status, summary: s.advice, anchor: s.anchor }));

  const topStrengths = signals
    .filter((s) => s.applicable && (s.status === 'STRONG' || s.status === 'ADEQUATE'))
    .sort((a, b) => (b.weight * b.score) - (a.weight * a.score))
    .slice(0, 3)
    .map((s) => ({ signalId: s.id, name: s.name, score: s.score, status: s.status, summary: s.evidenceFound, anchor: s.anchor }));

  return {
    schemaVersion: READINESS_SCHEMA_VERSION,
    venueId: venueSpec?.id || opts.venueId || 'generic',
    subfield,
    inputScope: features.inputScope,
    overallScore,
    readinessScore: overallScore,
    rejectionRiskScore: round1(100 - overallScore),
    readinessBand,
    tierHint: tierHintFor(readinessBand),
    calibrationVersion: cal.version,
    calibrationNote: `Pre-submission $0 text/structural signals measure manuscript completeness, evidence rigor, reproducibility readiness, and claim calibration — NOT scientific truth or unpublished novelty. Calibration: ${cal.source}. Use the Readiness Score as an actionable pre-flight diagnostic before running AreaChair's multi-seat blind peer-review council, never as a standalone accept/reject oracle.`,
    metrics: {
      bodyWords: m.bodyWords,
      abstractWords: m.abstractWords,
      sectionCount: m.sectionCount,
      tableCount: m.tableCount,
      figureCount: m.figureCount,
      equationCount: m.equationCount,
      theoremOrProofCount: m.theoremOrProofCount,
      citationCount: m.citationCount,
      quantResultCount: m.quantResultCount,
      abstractQuantCount: m.abstractQuantCount,
      overclaimCount: m.overclaimCount,
      ablationCueCount: m.ablationCueCount,
      baselineCueCount: m.baselineCueCount,
      parityCueCount: m.parityCueCount,
      statRigorCueCount: m.statRigorCueCount,
      reproCueCount: m.reproCueCount,
      limitationCueCount: m.limitationCueCount,
      gapContrastCueCount: m.gapContrastCueCount,
    },
    signals,
    topStrengths,
    topRisks,
    warnings: features.warnings,
  };
}
