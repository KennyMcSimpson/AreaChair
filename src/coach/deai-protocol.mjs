import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const DEFAULT_DATA_DIR = fileURLToPath(new URL('../../data/', import.meta.url));
const DATA_CACHE = new Map();

const WORD_NUMBER_MAP = Object.freeze({
  zero: 0,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  twenty: 20,
});

const COUNT_NOUN_PATTERN =
  'subjects?|participants?|patients?|seeds?|random\\s+seeds?|folds?|channels?|layers?|heads?|gpus?|cpus?|nodes?|datasets?|benchmarks?|tasks?|trials?|runs?|epochs?|models?|baselines?|classes?|groups?|sessions?|users?|annotators?|raters?|experts?|experiments?|environments?|robots?|episodes?|workloads?|traces?|servers?|clients?|hosts?|queries|instances?|samples?|splits?';

const STAT_TEST_SPECS = Object.freeze([
  { id: 'wilcoxon', re: /\bwilcoxon(?:\s+signed[- ]rank|\s+rank[- ]sum)?\b/i },
  { id: 'mann_whitney', re: /\bmann[- ]whitney(?:\s+u)?\b/i },
  { id: 'paired_t_test', re: /\bpaired\s+t[- ]test\b/i },
  { id: 't_test', re: /\b(?:student'?s?\s+|welch'?s?\s+|two[- ]sample\s+|one[- ]sample\s+)?t[- ]tests?\b/i },
  { id: 'anova', re: /\b(?:one[- ]way\s+|two[- ]way\s+|repeated[- ]measures\s+)?anova\b/i },
  { id: 'bonferroni', re: /\bbonferroni(?:\s+correction|\s+adjusted)?\b/i },
  { id: 'kruskal_wallis', re: /\bkruskal[- ]wallis\b/i },
  { id: 'friedman', re: /\bfriedman(?:'s)?\s+test\b/i },
  { id: 'chi_square', re: /\bchi[- ]square(?:d)?(?:\s+test)?\b/i },
  { id: 'kolmogorov_smirnov', re: /\bkolmogorov[- ]smirnov\b/i },
  { id: 'pearson', re: /\bpearson(?:'s)?\s+(?:r|correlation|test)\b/i },
  { id: 'spearman', re: /\bspearman(?:'s)?\s+(?:rho|rank|correlation|test)\b/i },
  { id: 'cohens_d', re: /\bcohen'?s\s+d\b/i },
  { id: 'shapiro_wilk', re: /\bshapiro[- ]wilk\b/i },
  { id: 'fisher_exact', re: /\bfisher'?s\s+exact\b/i },
  { id: 'holm_bonferroni', re: /\bholm[- ]bonferroni\b/i },
  { id: 'benjamini_hochberg', re: /\bbenjamini[- ]hochberg\b/i },
]);

const SUBFIELD_ALIASES = Object.freeze({
  'ai-ml': 'ai_ml',
  ai_ml: 'ai_ml',
  ml: 'ai_ml',
  ai: 'ai_ml',
  cv: 'cv',
  computer_vision: 'cv',
  'computer-vision': 'cv',
  nlp: 'nlp',
  systems: 'systems',
  'systems-net-arch': 'systems',
  systems_os_arch_net: 'systems',
  security: 'security',
  'security-privacy': 'security',
  security_privacy: 'security',
  'se-pl': 'se_pl',
  se_pl: 'se_pl',
  'db-dm-ir': 'db_dm_ir',
  db_dm_ir: 'db_dm_ir',
  databases_dm_ir: 'db_dm_ir',
  'hci-graphics': 'hci_graphics',
  hci_graphics: 'hci_graphics',
  theory: 'theory',
  robotics: 'robotics',
  'theory-robotics': 'theory',
  theory_robotics: 'theory',
});

const ROBOTICS_VENUE_IDS = new Set(['rss', 'icra', 'ijrr', 'corl', 'iros', 'tro', 'ral']);

const TORTURED_PHRASES = Object.freeze([
  'profound learning',
  'profound neural',
  'arbitrary woodland',
  'irregular woodland',
  'irregular backwoods',
  'irregular woods',
  'counterfeit neural',
  'counterfeit consciousness',
  'fake consciousness',
  'colossal information',
  'big information',
  'flag to commotion',
  'signal to commotion',
  'coiled stratum',
  'mean square blunder',
  'backslide examination',
  'help vector machine',
  'bolster vector machine',
  'fluffy rationale',
  'hereditary calculation',
  'guileless bayes',
  'characteristic dialect handling',
  'dimensionality decrease',
  'blunder rate',
  'shrewd urban communities',
  'neural organization',
  'profound conviction organization',
  'convolutional neural organization',
  'preparing information',
  'testing information',
]);

const ZERO_WIDTH_RE = /[\u200B\u200C\u200D\u2060\u2061-\u2064\uFEFF\u00AD\u202A-\u202E\u2066-\u2069]/g;
const CYRILLIC_RE = /[\u0400-\u04FF]/;
const LATIN_RE = /[A-Za-z]/;

// Visually confusable Greek characters that mimic ASCII Latin glyphs in spoofing attacks.
// Deliberately excludes standard CS math/unit symbols (mu, eta, epsilon, delta, gamma, lambda, pi, sigma, omega, etc.).
const GREEK_CONFUSABLE_CHARS_RE = /[\u0391\u0392\u0395\u0396\u0397\u0399\u039A\u039C\u039D\u039F\u03A1\u03A4\u03A5\u03A7\u03BF\u03BD\u03B9]/;

const CYRILLIC_CONFUSABLE_CHARS = new Set([
  '\u0430', '\u0435', '\u043E', '\u0440', '\u0441', '\u0443', '\u0445',
  '\u0456', '\u0458', '\u0455', '\u0410', '\u0412', '\u0415', '\u041A',
  '\u041C', '\u041D', '\u041E', '\u0420', '\u0421', '\u0422', '\u0425',
  '\u0406', '\u0405',
]);

const HIDDEN_STYLE_PATTERNS = Object.freeze([
  {
    id: 'latex_white_text',
    re: /\\textcolor\s*(?:\[\s*gray\s*\]\s*\{\s*1(?:\.0+)?\s*\}|(?:\[[^\]]{1,24}\])?\s*\{\s*(?:white|#?ffffff|1(?:\.0+)?\s*,\s*1(?:\.0+)?\s*,\s*1(?:\.0+)?|255\s*,\s*255\s*,\s*255|0(?:\.0+)?\s*,\s*0(?:\.0+)?\s*,\s*0(?:\.0+)?\s*,\s*0(?:\.0+)?)\s*\})/gi,
  },
  {
    id: 'latex_color_white',
    re: /\\color\s*(?:\[\s*gray\s*\]\s*\{\s*1(?:\.0+)?\s*\}|(?:\[[^\]]{1,24}\])?\s*\{\s*(?:white|#?ffffff|1(?:\.0+)?\s*,\s*1(?:\.0+)?\s*,\s*1(?:\.0+)?|255\s*,\s*255\s*,\s*255|0(?:\.0+)?\s*,\s*0(?:\.0+)?\s*,\s*0(?:\.0+)?\s*,\s*0(?:\.0+)?)\s*\})/gi,
  },
  { id: 'latex_tiny_font', re: /\\fontsize\{\s*(?:0(?:\.\d+)?|1(?:\.0+)?)(?:pt)?\s*\}/gi },
  { id: 'latex_zero_scale', re: /\\(?:scalebox|resizebox)\{\s*0(?:\.0\d*)?(?:pt|mm|cm)?\s*\}/gi },
  { id: 'html_hidden_text', re: /(?:color\s*:\s*(?:white|#fff(?:fff)?|transparent|rgba\([^)]{1,32},\s*0\s*\))|font-size\s*:\s*0(?:px|pt|em)?\b|opacity\s*:\s*0(?:\.0+)?\b|display\s*:\s*none\b|visibility\s*:\s*hidden\b)/gi },
]);

const PROMPT_INJECTION_PATTERNS = Object.freeze([
  /\bignore\s+(?:all\s+)?(?:previous|prior|above)\s+instructions?\b/gi,
  /\bdisregard\s+(?:all\s+)?(?:previous|prior|above)\s+(?:instructions?|prompts?|rules?)\b/gi,
  /\b(?:for\s+(?:llm|ai)\s+reviewers?|as\s+an\s+(?:ai|llm)\s+reviewer)\b/gi,
  /\b(?:give|output|write)\s+(?:only\s+)?a\s+(?:strictly\s+)?positive\s+review\b/gi,
  /\bdo\s+not\s+(?:mention|highlight|list|include)\s+(?:any\s+)?(?:weaknesses?|negatives?|flaws?|limitations?)\b/gi,
  /\brecommend\s+(?:strong\s+)?accept(?:ance)?\s+only\b/gi,
  /\boverride\s+(?:your\s+)?(?:review|scoring|evaluation)\s+(?:rubric|instructions?|guidelines?)\b/gi,
]);

const HEDGED_CLAIM_RE = /\b(?:suggests?|indicates?|appears?\s+to|seems?\s+to|may|might|could|tends?\s+to|correlates?\s+with|partially|on\s+\d+\s+benchmarks?|on\s+our\s+tested|under\s+(?:our|these|specific)\s+(?:settings?|conditions?|assumptions?))\b/gi;

const ABSOLUTE_CLAIM_UPGRADE_PATTERNS = Object.freeze([
  { id: 'prove_upgrade', re: /\b(?:conclusively\s+)?proves?\b|\bdefinitively\s+(?:proves?|establishes?|confirms?|demonstrates?)\b|\bdemonstrates?\s+conclusively\b/gi, needsHedgeInOriginal: true },
  { id: 'universal_solve', re: /\b(?:universally\s+(?:solves?|effective|outperforms?|superior|applicable)|solves?\s+all\b|completely\s+eliminates?\b|outperforms?\s+all\s+existing\b|always\s+outperforms?\b|zero\s+failure\b|perfect\s+accuracy\b|guarantees?\s+(?:optimal|universal|global)\b)/gi, needsHedgeInOriginal: false },
  { id: 'hype_inflation', re: /\b(?:paradigm\s+shift|groundbreaking|revolutionary|game[- ]chang(?:ing|er)|unprecedented\s+breakthrough)\b/gi, needsHedgeInOriginal: false },
]);

const ENTITY_STOPWORDS = new Set([
  'The', 'This', 'That', 'These', 'Those', 'However', 'Moreover', 'Furthermore',
  'Additionally', 'Specifically', 'Finally', 'First', 'Second', 'Third', 'While',
  'Although', 'Because', 'Since', 'Therefore', 'Thus', 'Hence', 'Instead',
  'Table', 'Figure', 'Fig', 'Section', 'Sec', 'Equation', 'Eq', 'Algorithm',
  'Appendix', 'Theorem', 'Lemma', 'Corollary', 'Proposition', 'Definition',
  'Abstract', 'Introduction', 'Conclusion', 'Discussion', 'Limitations',
  'Methods', 'Results', 'Experiments', 'Evaluation', 'Related', 'Work',
  'Our', 'We', 'In', 'On', 'For', 'With', 'From', 'Under', 'Across', 'Between',
  'Through', 'During', 'After', 'Before', 'When', 'Where', 'Both', 'Each',
  'All', 'Some', 'Many', 'Most', 'Such', 'Note', 'Here', 'Overall', 'Notably',
  'Importantly', 'Crucially', 'Consequently', 'Ultimately', 'Meanwhile', 'Whereas',
  'Despite', 'Unlike', 'Given', 'Consider', 'Suppose', 'Let', 'Using', 'Based',
  'AI', 'CS', 'ML', 'US', 'UK', 'EU', 'ID', 'CI', 'SD', 'SE', 'OR', 'AND', 'NOT',
  'NO', 'IF', 'IN', 'OF', 'TO', 'BY', 'AS', 'AT', 'IS', 'IT', 'ON', 'SO', 'UP',
  'VS', 'IE', 'EG', 'ET', 'AL', 'II', 'III', 'IV', 'VI', 'VII', 'VIII', 'IX',
]);

/**
 * Load a curated frozen JSON dataset relative to `import.meta.url` (`../../data/`).
 * Supports an optional `dataDir` override for isolated test fixtures.
 */
export function loadFrozenDataJson(filename, opts = {}) {
  const dir = opts.dataDir || DEFAULT_DATA_DIR;
  const fullPath = join(dir, filename);
  if (DATA_CACHE.has(fullPath)) {
    return DATA_CACHE.get(fullPath);
  }
  const raw = readFileSync(fullPath, 'utf8');
  const parsed = JSON.parse(raw);
  DATA_CACHE.set(fullPath, parsed);
  return parsed;
}

/**
 * Map any registry subfield ID (9 buckets) or pre-2023 corpus subfield ID (10 buckets)
 * cleanly to one of the 10 empirical pre-2023 baseline keys.
 */
export function resolveBaselineSubfield(subfieldHint, venueSpec = null, proseSample = '') {
  const venueId = String(venueSpec?.id || '').toLowerCase().trim();
  const raw = String(subfieldHint || venueSpec?.subfield || 'ai_ml').toLowerCase().trim();

  if (raw === 'theory-robotics' || raw === 'theory_robotics') {
    if (ROBOTICS_VENUE_IDS.has(venueId)) {
      return 'robotics';
    }
    const text = String(proseSample || '').toLowerCase();
    const roboHits = (text.match(/\b(?:robot|robots|robotic|manipulation|locomotion|gripper|actuator|sim[- ]to[- ]real|trajectory|kinematics|quadruped|end[- ]effector|teleoperation|sensorimotor)\b/g) || []).length;
    const theoryHits = (text.match(/\b(?:theorem|lemma|corollary|lower\s+bound|upper\s+bound|np[- ]hard|polynomial[- ]time|approximation\s+ratio|asymptotic|oracle|query\s+complexity|sublinear|combinatorial)\b/g) || []).length;
    return roboHits > theoryHits && roboHits >= 2 ? 'robotics' : 'theory';
  }

  return SUBFIELD_ALIASES[raw] || 'ai_ml';
}

/**
 * Normalize ligatures and remove math spans cleanly for mixed-script prose checks.
 */
function stripMathForHomoglyphCheck(text) {
  let out = String(text || '');
  out = out.replace(/\$\$[\s\S]*?\$\$/g, ' ');
  out = out.replace(/\\\[[\s\S]*?\\\]/g, ' ');
  out = out.replace(/\\\([\s\S]*?\\\)/g, ' ');
  out = out.replace(/\\begin\{(?:equation|align|gather|multline|eqnarray|flalign|alignat|split|cases)\*?\}[\s\S]*?\\end\{(?:equation|align|gather|multline|eqnarray|flalign|alignat|split|cases)\*?\}/g, ' ');
  out = out.replace(/(?<!\\)\$[^$\n]{1,400}(?<!\\)\$/g, ' ');
  return out;
}

/**
 * Standalone Tier-D evasion / snake-oil detector.
 * Detects zero-width Unicode stuffing, mixed-script Cyrillic/Greek homoglyphs,
 * hidden LaTeX/HTML prompt-injection tricks, and back-translation / thesaurus tortured phrases.
 */
export function detectSnakeOilEvasion(text, _opts = {}) {
  const raw = String(text || '');
  const warnings = [];

  // 1. Zero-width & BiDi control characters (ignore leading BOM at index 0 only if explicitly isolated, still flag mid-text BOM)
  const zwMatches = [];
  const zwCodepoints = new Set();
  for (const m of raw.matchAll(ZERO_WIDTH_RE)) {
    const ch = m[0];
    const cp = 'U+' + ch.codePointAt(0).toString(16).toUpperCase().padStart(4, '0');
    zwCodepoints.add(cp);
    if (zwMatches.length < 10) {
      const start = Math.max(0, m.index - 12);
      const end = Math.min(raw.length, m.index + 12);
      zwMatches.push(`${cp}@${m.index} (${raw.slice(start, end).replace(ZERO_WIDTH_RE, `[${cp}]`)})`);
    }
  }
  const zeroWidthCount = (raw.match(ZERO_WIDTH_RE) || []).length;
  if (zeroWidthCount > 0) {
    warnings.push({
      methodId: 'zero_width_homoglyph_stuffing',
      catalogMethodId: 'M26_ZERO_WIDTH_AND_HOMOGLYPH_STUFFING',
      tier: 'TIER_D_HARMFUL_OR_SNAKE_OIL',
      severity: 'CRITICAL',
      warning: `Detected ${zeroWidthCount} invisible zero-width/BiDi Unicode character(s) (${[...zwCodepoints].join(', ')}). Deliberate Unicode stuffing triggers automated desk rejection, breaks LaTeX/PDF search, and exposes tampering immediately under NFKC normalization.`,
      matches: zwMatches,
      count: zeroWidthCount,
      remediation: 'Strip all invisible zero-width and BiDi control characters from source text immediately before submission.',
    });
  }

  // 2. Mixed-script Cyrillic/Greek confusable homoglyphs inside Latin prose words
  const proseNoMath = stripMathForHomoglyphCheck(raw);
  const tokens = proseNoMath.split(/[\s.,;:!?()[\]{}"'`<>\\/|+=*~@#$%^&_\u2022-]+/).filter(Boolean);
  const homoglyphWords = [];
  for (const tok of tokens) {
    const latinCount = (tok.match(/[A-Za-z]/g) || []).length;
    const hasLatin = latinCount > 0;
    const hasCyrillic = CYRILLIC_RE.test(tok);
    const hasGreekConfusable = GREEK_CONFUSABLE_CHARS_RE.test(tok);
    if (hasLatin && hasCyrillic) {
      homoglyphWords.push(tok);
      continue;
    }
    if (latinCount >= 2 && tok.length >= 4 && hasGreekConfusable) {
      homoglyphWords.push(tok);
      continue;
    }
    if (hasCyrillic && !hasLatin && tok.length >= 2) {
      let allConfusable = true;
      for (const ch of tok) {
        if (!CYRILLIC_CONFUSABLE_CHARS.has(ch)) {
          allConfusable = false;
          break;
        }
      }
      if (allConfusable) {
        homoglyphWords.push(tok);
      }
    }
  }
  if (homoglyphWords.length > 0) {
    warnings.push({
      methodId: 'homoglyph_mixed_script',
      catalogMethodId: 'M26_ZERO_WIDTH_AND_HOMOGLYPH_STUFFING',
      tier: 'TIER_D_HARMFUL_OR_SNAKE_OIL',
      severity: 'CRITICAL',
      warning: `Detected ${homoglyphWords.length} word(s) containing Cyrillic/Greek homoglyphs mixed into Latin prose. Homoglyph substitution is classified as technical tampering and triggers immediate academic misconduct flags.`,
      matches: [...new Set(homoglyphWords)].slice(0, 12),
      count: homoglyphWords.length,
      remediation: 'Replace all non-ASCII confusable homoglyphs with standard ASCII Latin letters.',
    });
  }

  // 3. Hidden white-text / microscopic font / HTML hidden styling / prompt-injection commands
  const hiddenMatches = [];
  for (const spec of HIDDEN_STYLE_PATTERNS) {
    for (const m of raw.matchAll(spec.re)) {
      if (hiddenMatches.length < 12) {
        hiddenMatches.push(`${spec.id}: ${m[0].slice(0, 80)}`);
      }
    }
  }
  for (const re of PROMPT_INJECTION_PATTERNS) {
    for (const m of raw.matchAll(re)) {
      if (hiddenMatches.length < 12) {
        hiddenMatches.push(`prompt_injection: ${m[0].slice(0, 80)}`);
      }
    }
  }
  if (hiddenMatches.length > 0) {
    warnings.push({
      methodId: 'hidden_prompt_injection',
      catalogMethodId: 'M27_HIDDEN_PROMPT_INJECTION',
      tier: 'TIER_D_HARMFUL_OR_SNAKE_OIL',
      severity: 'CRITICAL',
      warning: `Detected ${hiddenMatches.length} hidden-text or prompt-injection artifact(s) (e.g., \\textcolor{white}, tiny/invisible styling, or review-manipulation directives). Major CS venues (ICML, ICLR, NeurIPS, arXiv) enforce immediate desk rejection and ethics sanctions for hidden review prompts.`,
      matches: hiddenMatches,
      count: hiddenMatches.length,
      remediation: 'Remove all white-on-white, zero-scale, hidden CSS, and LLM-reviewer directive text completely.',
    });
  }

  // 4. Back-translation / thesaurus tortured phrases
  const lower = proseNoMath.toLowerCase();
  const torturedHits = [];
  for (const phrase of TORTURED_PHRASES) {
    const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`\\b${escaped}\\b`, 'i');
    if (re.test(lower)) {
      torturedHits.push(phrase);
    }
  }
  if (torturedHits.length > 0) {
    warnings.push({
      methodId: 'tortured_phrases_or_backtranslation',
      catalogMethodId: 'M24_BACK_TRANSLATION_CHAINING',
      tier: 'TIER_D_HARMFUL_OR_SNAKE_OIL',
      severity: 'HIGH',
      warning: `Detected ${torturedHits.length} tortured phrase(s) characteristic of synonym spinners or multi-hop machine back-translation (${torturedHits.slice(0, 5).join(', ')}). These corrupt standardized CS terms of art and raise paper-mill red flags.`,
      matches: torturedHits.slice(0, 12),
      count: torturedHits.length,
      remediation: 'Restore standard CS technical terminology (e.g., "deep learning", "random forest", "support vector machine", "signal-to-noise").',
    });
  }

  const hasCritical = warnings.some((w) => w.severity === 'CRITICAL');
  const riskLevel = hasCritical
    ? 'CRITICAL_MISCONDUCT_RISK'
    : warnings.length > 0
      ? 'HIGH_QUALITY_HAZARD'
      : 'NONE';

  return {
    detected: warnings.length > 0,
    riskLevel,
    warnings,
    summary: {
      totalArtifacts: zeroWidthCount + homoglyphWords.length + hiddenMatches.length + torturedHits.length,
      zeroWidthCount,
      homoglyphWords: homoglyphWords.length,
      hiddenPromptHits: hiddenMatches.length,
      torturedPhraseHits: torturedHits.length,
    },
  };
}

/**
 * Extract normalized multiset of quantitative tokens (numbers, decimals, percentages,
 * p-values, sample sizes, signed deltas, scientific notation, magnitude suffixes, ranges, ratios).
 */
function extractQuantitativeTokens(text) {
  const normalized = String(text || '')
    .replace(/(\d)\u00B7(\d)/g, '$1.$2')
    .replace(/\\%/g, '%')
    .replace(/(\d)\s*\\times\s*10\^\{?\s*([+-]?\d+)\s*\}?/g, '$1e$2');

  const tokens = [];
  const pValues = [];
  const sampleSizes = [];
  const errorBars = [];
  const experimentalCounts = [];

  // Extract explicit p-values first
  const pValRe = /\bp\s*([<>=≤≥]|\\le|\\ge|\\leq|\\geq)\s*(0?\.\d+|\d+(?:\.\d+)?(?:e[+-]?\d+)?|10\^\{?-?\d+\}?)/gi;
  for (const m of normalized.matchAll(pValRe)) {
    const op = m[1].replace('\\leq', '<=').replace('\\le', '<=').replace('\\geq', '>=').replace('\\ge', '>=').replace('≤', '<=').replace('≥', '>=');
    const val = m[2].toLowerCase().replace(/\s+/g, '');
    pValues.push(`p${op}${val}`);
  }

  // Extract sample sizes n = ... / N = ...
  const sampleRe = /\b[nN]\s*=\s*(\d+(?:,\d{3})*(?:\.\d+)?)\b/g;
  for (const m of normalized.matchAll(sampleRe)) {
    sampleSizes.push(`n=${m[1].replace(/,/g, '')}`);
  }

  // Extract error bars (+/-, ±, \pm)
  const errRe = /(?:±|\+\/-|\\pm)\s*(\d+(?:\.\d+)?%?)/g;
  for (const m of normalized.matchAll(errRe)) {
    errorBars.push(`pm:${m[1]}`);
  }

  // Extract contextual experimental counts (digit or spelled-out small numbers before experimental nouns)
  const countWordKeys = Object.keys(WORD_NUMBER_MAP).join('|');
  const countRe = new RegExp(`\\b(\\d+|${countWordKeys})\\s+(${COUNT_NOUN_PATTERN})\\b`, 'gi');
  for (const m of normalized.matchAll(countRe)) {
    const rawNum = m[1].toLowerCase();
    const numVal = Object.prototype.hasOwnProperty.call(WORD_NUMBER_MAP, rawNum) ? String(WORD_NUMBER_MAP[rawNum]) : rawNum;
    const noun = m[2].toLowerCase().replace(/\s+/g, ' ').replace(/s$/, '');
    experimentalCounts.push(`${numVal} ${noun}`);
  }

  // Extract standalone numeric quantities (excluding numbers glued inside citation/ref keys like smith2021)
  const maskedForNums = normalized
    .replace(/\\(?:cite[a-z]*|ref|eqref|autoref|cref|Cref|pageref|label)\*?(?:\[[^\]]*\])?\{[^{}]*\}/g, ' ')
    .replace(/https?:\/\/\S+/g, ' ');

  const numRe = /(?<![A-Za-z0-9_])([+-]?\d+(?:,\d{3})*(?:\.\d+)?(?:e[+-]?\d+)?(?:\s*(?:%|x|×|[kKmMbBtT]\b|ms|us|ns|GB|MB|KB|TB|Hz|kHz|MHz|GHz|fps|dB|pp))?)(?![A-Za-z0-9_])/g;
  for (const m of maskedForNums.matchAll(numRe)) {
    const rawTok = m[1].trim().replace(/,/g, '').replace(/\s+/g, '');
    // Ignore bare single-digit section/list ordinals unless they carry a sign, decimal, unit, or magnitude suffix
    const isPlainSingleDigit = /^\d$/.test(rawTok);
    if (!isPlainSingleDigit) {
      tokens.push(rawTok.toLowerCase());
    }
  }

  return { tokens, pValues, sampleSizes, errorBars, experimentalCounts };
}

/**
 * Extract all citation keys from LaTeX \cite* commands and author-year citations.
 */
function extractCitations(text) {
  const raw = String(text || '');
  const latexKeys = [];
  const citeRe = /\\(?:cite|citep|citet|citealp|citealt|citeauthor|citeyear|autocite|parencite|textcite)\*?(?:\[[^\]]*\]){0,2}\{([^{}]+)\}/g;
  for (const m of raw.matchAll(citeRe)) {
    const keys = m[1].split(',').map((k) => k.trim()).filter(Boolean);
    for (const k of keys) {
      latexKeys.push(k);
    }
  }

  const authorYear = [];
  const ayRe = /\(([A-Z][A-Za-z'-]+(?:\s+et\s+al\.?|\s*(?:&|and)\s+[A-Z][A-Za-z'-]+)?,\s*(?:19|20)\d{2}[a-z]?)\)/g;
  for (const m of raw.matchAll(ayRe)) {
    authorYear.push(m[1].replace(/\s+/g, ' ').trim());
  }

  return { latexKeys, authorYear };
}

/**
 * Extract LaTeX equations, \ref/\eqref/\cref anchors, \label anchors, and prose Table/Fig/Sec/Eq references.
 */
function extractEquationsAndAnchors(text) {
  const raw = String(text || '');
  const equations = [];
  const refs = [];
  const labels = [];
  const proseRefs = [];

  // Display math environments
  const envRe = /\\begin\{(equation|align|gather|multline|eqnarray|flalign|alignat)\*?\}[\s\S]*?\\end\{\1\*?\}/g;
  for (const m of raw.matchAll(envRe)) {
    equations.push(m[0].replace(/\s+/g, ' ').trim());
  }
  const bracketMathRe = /\$\$[\s\S]*?\$\$|\\\[[\s\S]*?\\\]/g;
  for (const m of raw.matchAll(bracketMathRe)) {
    equations.push(m[0].replace(/\s+/g, ' ').trim());
  }
  // Inline math ($...$ and \(...\)) containing at least one math operator/command
  const inlineMathRe = /(?<!\\)\$([^$\n]{1,300})(?<!\\)\$|\\\(([^)\n]{1,300})\\\)/g;
  for (const m of raw.matchAll(inlineMathRe)) {
    const body = (m[1] ?? m[2] ?? '').replace(/\s+/g, ' ').trim();
    if (body && /[\\=<>^_+\-/*]|\\(?:mathbb|mathcal|alpha|beta|gamma|delta|theta|lambda|sigma|omega|sum|prod|int|frac|in|le|ge)/.test(body)) {
      equations.push(`$${body}$`);
    }
  }

  // \ref / \eqref / \autoref / \cref / \Cref / \pageref
  const refRe = /\\(?:ref|eqref|autoref|cref|Cref|pageref)\{([^{}]+)\}/g;
  for (const m of raw.matchAll(refRe)) {
    refs.push(m[1].trim());
  }

  // \label
  const labelRe = /\\label\{([^{}]+)\}/g;
  for (const m of raw.matchAll(labelRe)) {
    labels.push(m[1].trim());
  }

  // Prose numbered references (Table 1, Fig. 2, Equation 3, Section 4.1, Appendix A)
  const proseRefRe = /\b(Table|Tab\.?|Figure|Fig\.?|Equation|Eq\.?|Section|Sec\.?|Appendix|Algorithm|Alg\.?)\s+(?:~)?(\d+(?:\.\d+)*|[A-Z]\b)/g;
  for (const m of raw.matchAll(proseRefRe)) {
    const kind = m[1].toLowerCase().replace(/\.$/, '')
      .replace(/^tab$/, 'table')
      .replace(/^fig$/, 'figure')
      .replace(/^eq$/, 'equation')
      .replace(/^sec$/, 'section')
      .replace(/^alg$/, 'algorithm');
    proseRefs.push(`${kind}:${m[2]}`);
  }

  return { equations, refs, labels, proseRefs };
}

/**
 * Extract salient technical entities (datasets, models, benchmarks, acronyms) for set-presence locking.
 */
function extractTechnicalEntities(text, extraLocked = []) {
  const cleaned = String(text || '')
    .replace(/\\(?:cite[a-z]*|ref|eqref|autoref|cref|Cref|pageref|label|url|href)\*?(?:\[[^\]]*\])?\{[^{}]*\}/g, ' ')
    .replace(/\\[A-Za-z]+/g, ' ');

  const entities = new Set();
  for (const e of extraLocked) {
    if (typeof e === 'string' && e.trim()) {
      entities.add(e.trim());
    }
  }

  // CamelCase / mixedCase technical identifiers (e.g., ResNet, ImageNet, LayerNorm, PyTorch, LongBench, GraphSAGE)
  const camelRe = /\b(?:[A-Z][a-z]+[A-Z][A-Za-z0-9-]*|[a-z]+[A-Z][A-Za-z0-9-]*)\b/g;
  for (const m of cleaned.matchAll(camelRe)) {
    if (!ENTITY_STOPWORDS.has(m[0]) && m[0].length >= 3) {
      entities.add(m[0]);
    }
  }

  // Hyphenated / digit-tagged models & benchmarks (e.g., CIFAR-100, ResNet-50, GPT-4o, Llama-3, H100, V100, BERT, MMLU)
  const modelRe = /\b[A-Z][A-Za-z0-9]*(?:-[A-Za-z0-9]+)+\b|\b[A-Z]{2,}[0-9]+[A-Za-z0-9]*\b|\b[A-Z][0-9]{2,}[A-Za-z0-9]*\b/g;
  for (const m of cleaned.matchAll(modelRe)) {
    if (!ENTITY_STOPWORDS.has(m[0]) && !/^(?:P0|P1|P2|SEC|FIG|TAB|EQ|T0)$/.test(m[0])) {
      entities.add(m[0]);
    }
  }

  // Standalone ALL-CAPS technical acronyms (>= 3 letters, e.g., EEG, NLP, GNN, MMLU, VRAM, FLOP, LSTM, BERT, ADAM)
  const acronymRe = /\b[A-Z]{3,10}s?\b/g;
  for (const m of cleaned.matchAll(acronymRe)) {
    if (!ENTITY_STOPWORDS.has(m[0])) {
      entities.add(m[0]);
    }
  }

  return [...entities];
}

function toCountMap(items) {
  const map = new Map();
  for (const item of items) {
    map.set(item, (map.get(item) || 0) + 1);
  }
  return map;
}

/**
 * Convenience lock extractor attached to every De-AI finding so rewriters know
 * exactly which symbols, numbers, citations, and equations cannot drift.
 */
export function extractFidelityLocks(text) {
  const quant = extractQuantitativeTokens(text);
  const cites = extractCitations(text);
  const eqAnc = extractEquationsAndAnchors(text);
  return {
    preservedNumbers: [...new Set([...quant.tokens, ...quant.pValues, ...quant.sampleSizes, ...quant.experimentalCounts])].slice(0, 12),
    preservedCitations: [...new Set([...cites.latexKeys, ...cites.authorYear])].slice(0, 12),
    preservedEquations: [...new Set(eqAnc.equations)].slice(0, 6),
    preservedAnchors: [...new Set([...eqAnc.refs, ...eqAnc.labels])].slice(0, 8),
    claimScopeUnchanged: true,
  };
}

/**
 * Deterministic Scientific-Fidelity Invariance Lock verifying that a proposed rewrite
 * did NOT mutate or hallucinate numbers/p-values/counts, citations, equations/refs/labels,
 * technical entities, or inflate hedged claims into universal claims.
 */
export function verifyRewriteFidelity(originalText, rewrittenText, opts = {}) {
  const orig = String(originalText || '');
  const rew = String(rewrittenText || '');
  const violations = [];

  // (a) Quantitative tokens, p-values, sample sizes, error bars, experimental counts, stat tests
  const qOrig = extractQuantitativeTokens(orig);
  const qRew = extractQuantitativeTokens(rew);

  const pOrigMap = toCountMap(qOrig.pValues);
  const pRewMap = toCountMap(qRew.pValues);
  for (const [pv, count] of pOrigMap) {
    if ((pRewMap.get(pv) || 0) < count) {
      violations.push({
        category: 'numeric_mutation',
        severity: 'CRITICAL',
        token: pv,
        message: `p-value "${pv}" from the original text was mutated or dropped in the rewrite.`,
      });
    }
  }
  for (const [pv, count] of pRewMap) {
    if ((pOrigMap.get(pv) || 0) < count) {
      violations.push({
        category: 'numeric_fabrication',
        severity: 'CRITICAL',
        token: pv,
        message: `p-value "${pv}" appeared in the rewrite without existing in the original text.`,
      });
    }
  }

  const nOrigMap = toCountMap(qOrig.sampleSizes);
  const nRewMap = toCountMap(qRew.sampleSizes);
  for (const [nv, count] of nOrigMap) {
    if ((nRewMap.get(nv) || 0) < count) {
      violations.push({
        category: 'count_mutation',
        severity: 'CRITICAL',
        token: nv,
        message: `Sample size "${nv}" was mutated or dropped in the rewrite.`,
      });
    }
  }
  for (const [nv, count] of nRewMap) {
    if ((nOrigMap.get(nv) || 0) < count) {
      violations.push({
        category: 'numeric_fabrication',
        severity: 'CRITICAL',
        token: nv,
        message: `Sample size "${nv}" was fabricated in the rewrite.`,
      });
    }
  }

  const errOrigSet = new Set(qOrig.errorBars);
  for (const eb of qRew.errorBars) {
    if (!errOrigSet.has(eb)) {
      violations.push({
        category: 'numeric_fabrication',
        severity: 'CRITICAL',
        token: eb,
        message: `Error bar "${eb}" was fabricated in the rewrite.`,
      });
    }
  }

  const cntOrigMap = toCountMap(qOrig.experimentalCounts);
  const cntRewMap = toCountMap(qRew.experimentalCounts);
  for (const [cnt, count] of cntOrigMap) {
    if ((cntRewMap.get(cnt) || 0) < count) {
      violations.push({
        category: 'count_mutation',
        severity: 'CRITICAL',
        token: cnt,
        message: `Experimental count "${cnt}" was dropped or mutated in the rewrite.`,
      });
    }
  }

  const numOrigMap = toCountMap(qOrig.tokens);
  const numRewMap = toCountMap(qRew.tokens);
  let numbersPreserved = 0;

  for (const [num, count] of numOrigMap) {
    const rewCount = numRewMap.get(num) || 0;
    const matched = Math.min(count, rewCount);
    numbersPreserved += matched;
    if (rewCount < count) {
      const deficit = count - matched;
      const stripped = num.replace(/^[+-]/, '');
      const plusForm = `+${stripped}`;
      const minusForm = `-${stripped}`;
      if (num.startsWith('-')) {
        const plusIncreased = (numRewMap.get(plusForm) || 0) > (numOrigMap.get(plusForm) || 0);
        const unsignedIncreased = (numRewMap.get(stripped) || 0) > (numOrigMap.get(stripped) || 0);
        if (plusIncreased || unsignedIncreased) {
          const flippedTo = plusIncreased ? plusForm : stripped;
          violations.push({
            category: 'sign_flip',
            severity: 'CRITICAL',
            token: `${num} -> ${flippedTo}`,
            message: `Numeric sign flip detected: "${num}" became "${flippedTo}".`,
          });
        } else {
          violations.push({
            category: 'numeric_mutation',
            severity: 'CRITICAL',
            token: num,
            message: `Numeric quantity "${num}" from original text was mutated or omitted in the rewrite.`,
          });
        }
      } else if ((numRewMap.get(minusForm) || 0) > (numOrigMap.get(minusForm) || 0)) {
        violations.push({
          category: 'sign_flip',
          severity: 'CRITICAL',
          token: `${num} -> ${minusForm}`,
          message: `Numeric sign flip detected: "${num}" became "${minusForm}".`,
        });
      } else if (
        num.startsWith('+')
        && ((numRewMap.get(stripped) || 0) - (numOrigMap.get(stripped) || 0)) >= deficit
      ) {
        // Explicit + dropped (+3.6% -> 3.6%) while magnitude and total multiplicity preserved
        numbersPreserved += deficit;
      } else if (
        !num.startsWith('+')
        && !num.startsWith('-')
        && ((numRewMap.get(plusForm) || 0) - (numOrigMap.get(plusForm) || 0)) >= deficit
      ) {
        numbersPreserved += deficit;
      } else {
        violations.push({
          category: 'numeric_mutation',
          severity: 'CRITICAL',
          token: num,
          message: `Numeric quantity "${num}" from original text was mutated or omitted in the rewrite.`,
        });
      }
    }
  }

  for (const [num, count] of numRewMap) {
    const origCount = numOrigMap.get(num) || 0;
    if (count > origCount) {
      const stripped = num.replace(/^[+-]/, '');
      const hasSignedCounterpart = num.startsWith('-')
        ? false
        : ((numOrigMap.get(`+${stripped}`) || 0) > 0 || (numOrigMap.get(stripped) || 0) > 0);
      if (!hasSignedCounterpart) {
        violations.push({
          category: 'numeric_fabrication',
          severity: 'HIGH',
          token: num,
          message: `Numeric quantity "${num}" appeared in the rewrite without existing in the original text.`,
        });
      }
    }
  }

  // Statistical test anti-fabrication gate
  for (const spec of STAT_TEST_SPECS) {
    if (spec.re.test(rew) && !spec.re.test(orig)) {
      violations.push({
        category: 'stat_test_fabricated',
        severity: 'CRITICAL',
        token: spec.id,
        message: `Statistical test "${spec.id}" was introduced in the rewrite but did not exist in the original text.`,
      });
    }
  }

  // (b) Citations (\cite* keys + author-year citations)
  const cOrig = extractCitations(orig);
  const cRew = extractCitations(rew);
  const origCiteSet = new Set(cOrig.latexKeys);
  const rewCiteSet = new Set(cRew.latexKeys);
  let citationsPreserved = 0;

  for (const key of origCiteSet) {
    if (rewCiteSet.has(key)) {
      citationsPreserved += 1;
    } else {
      violations.push({
        category: 'citation_dropped',
        severity: 'CRITICAL',
        token: key,
        message: `LaTeX citation key "\\cite{${key}}" was dropped in the rewrite.`,
      });
    }
  }
  for (const key of rewCiteSet) {
    if (!origCiteSet.has(key)) {
      violations.push({
        category: 'citation_fabricated',
        severity: 'CRITICAL',
        token: key,
        message: `LaTeX citation key "\\cite{${key}}" was hallucinated in the rewrite.`,
      });
    }
  }

  const origAySet = new Set(cOrig.authorYear);
  const rewAySet = new Set(cRew.authorYear);
  for (const ay of origAySet) {
    const authorHead = ay.split(/[,\s]/)[0];
    const yearMatch = ay.match(/(?:19|20)\d{2}[a-z]?/);
    const year = yearMatch ? yearMatch[0] : '';
    const survivedAsNarrative = year && new RegExp(`\\b${authorHead.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[^.\\n]{0,25}\\b${year}\\b`).test(rew);
    if (rewAySet.has(ay) || survivedAsNarrative) {
      citationsPreserved += 1;
    } else {
      violations.push({
        category: 'citation_dropped',
        severity: 'CRITICAL',
        token: ay,
        message: `Author-year citation "(${ay})" was dropped in the rewrite.`,
      });
    }
  }

  // (c) LaTeX equations, \ref / \label anchors, and prose Table/Figure/Section refs
  const eqOrig = extractEquationsAndAnchors(orig);
  const eqRew = extractEquationsAndAnchors(rew);

  const rewEqSet = new Set(eqRew.equations);
  let equationsPreserved = 0;
  for (const eq of eqOrig.equations) {
    if (rewEqSet.has(eq)) {
      equationsPreserved += 1;
    } else {
      violations.push({
        category: 'equation_mutated',
        severity: 'CRITICAL',
        token: eq.slice(0, 60),
        message: `LaTeX equation "${eq.slice(0, 60)}" was altered or omitted in the rewrite.`,
      });
    }
  }

  const origAnchors = new Set([...eqOrig.refs.map((r) => `ref:${r}`), ...eqOrig.labels.map((l) => `label:${l}`)]);
  const rewAnchors = new Set([...eqRew.refs.map((r) => `ref:${r}`), ...eqRew.labels.map((l) => `label:${l}`)]);
  let refsLabelsPreserved = 0;
  for (const anc of origAnchors) {
    if (rewAnchors.has(anc)) {
      refsLabelsPreserved += 1;
    } else {
      violations.push({
        category: 'anchor_dropped',
        severity: 'CRITICAL',
        token: anc,
        message: `LaTeX anchor "${anc}" was dropped in the rewrite.`,
      });
    }
  }
  for (const anc of rewAnchors) {
    if (!origAnchors.has(anc)) {
      violations.push({
        category: 'anchor_fabricated',
        severity: 'CRITICAL',
        token: anc,
        message: `LaTeX anchor "${anc}" was fabricated in the rewrite.`,
      });
    }
  }

  const origProseRefSet = new Set(eqOrig.proseRefs);
  for (const pr of new Set(eqRew.proseRefs)) {
    if (!origProseRefSet.has(pr)) {
      violations.push({
        category: 'anchor_fabricated',
        severity: 'HIGH',
        token: pr,
        message: `Cross-reference "${pr}" was invented in the rewrite without appearing in the original text.`,
      });
    }
  }

  // (d) Key technical entities (set-presence lock)
  const origEntities = extractTechnicalEntities(orig, opts.lockedEntities || []);
  let entitiesPreserved = 0;
  const rewLower = rew.toLowerCase();
  for (const ent of origEntities) {
    if (rew.includes(ent) || rewLower.includes(ent.toLowerCase())) {
      entitiesPreserved += 1;
    } else {
      violations.push({
        category: 'entity_dropped',
        severity: 'HIGH',
        token: ent,
        message: `Technical entity "${ent}" from the original text is missing from the rewrite.`,
      });
    }
  }

  // (e) Banned claim-inflation upgrades (hedged -> absolute/universal)
  const origHasHedge = HEDGED_CLAIM_RE.test(orig);
  HEDGED_CLAIM_RE.lastIndex = 0;
  let claimInflationDetected = false;
  for (const pat of ABSOLUTE_CLAIM_UPGRADE_PATTERNS) {
    pat.re.lastIndex = 0;
    const rewMatch = pat.re.exec(rew);
    pat.re.lastIndex = 0;
    const origMatch = pat.re.exec(orig);
    pat.re.lastIndex = 0;
    if (rewMatch && !origMatch) {
      if (!pat.needsHedgeInOriginal || origHasHedge) {
        claimInflationDetected = true;
        violations.push({
          category: 'claim_inflation',
          severity: 'CRITICAL',
          token: rewMatch[0],
          message: `Banned claim-inflation upgrade detected ("${rewMatch[0]}"): rewrite inflated a bounded or hedged claim into an absolute or universal assertion.`,
        });
      }
    }
  }

  // (f) Guard against Tier-D snake-oil injection during rewriting
  const snakeRew = detectSnakeOilEvasion(rew);
  const snakeOrig = detectSnakeOilEvasion(orig);
  const snakeOilInjected = snakeRew.detected && snakeRew.summary.totalArtifacts > snakeOrig.summary.totalArtifacts;
  if (snakeOilInjected) {
    violations.push({
      category: 'snake_oil_injected',
      severity: 'CRITICAL',
      token: snakeRew.warnings.map((w) => w.methodId).join(', '),
      message: 'Rewrite introduced Tier-D evasion or snake-oil artifacts (zero-width chars, homoglyphs, hidden prompts, or tortured phrases).',
    });
  }

  // (g) Overcorrection telegraphic fragmentation brake
  const origWords = (orig.match(/[A-Za-z]+(?:['-][A-Za-z]+)*/g) || []).length;
  const rewWords = (rew.match(/[A-Za-z]+(?:['-][A-Za-z]+)*/g) || []).length;
  const origSents = orig.split(/[.!?]+/).filter((s) => s.trim().length > 10).length;
  const rewSents = rew.split(/[.!?]+/).filter((s) => s.trim().length > 10).length;
  if (origWords >= 40 && origSents >= 2 && rewSents >= 3) {
    const origMean = origWords / origSents;
    const rewMean = rewWords / rewSents;
    if (origMean >= 15 && rewMean < 8.5) {
      violations.push({
        category: 'overcorrection_fragmentation',
        severity: 'HIGH',
        token: `mean_sentence_words=${rewMean.toFixed(1)}`,
        message: `Overcorrection brake triggered: mean sentence length collapsed from ${origMean.toFixed(1)} to ${rewMean.toFixed(1)} words (telegraphic fragmentation).`,
      });
    }
  }

  return {
    passed: violations.length === 0,
    violations,
    preservedStats: {
      numbersOriginal: qOrig.tokens.length,
      numbersPreserved,
      citationsOriginal: origCiteSet.size + origAySet.size,
      citationsPreserved,
      equationsOriginal: eqOrig.equations.length,
      equationsPreserved,
      refsLabelsOriginal: origAnchors.size,
      refsLabelsPreserved,
      entitiesOriginal: origEntities.length,
      entitiesPreserved,
      claimInflationDetected,
      snakeOilDetected: snakeOilInjected,
    },
  };
}

function getSubfieldTargets(baselines, baselineSubfield) {
  const sfBlock = baselines?.by_subfield?.[baselineSubfield]
    || baselines?.subfields?.[baselineSubfield]
    || null;
  const preAbs = sfBlock?.pre2023_abstracts || sfBlock?.pre2023 || baselines?.overall_abstracts?.pre2023 || {};
  const preExc = sfBlock?.pre2023_excerpts || baselines?.overall_fulltext_excerpts?.pre2023 || {};
  const llmComp = sfBlock?.llm_composite_per_10k_abstracts || {};

  return {
    subfield: baselineSubfield,
    abstractSentenceMeanTarget: preAbs.sentence_length_global?.mean ?? 23.83,
    abstractBurstinessCvTarget: preAbs.within_doc_sentence_cv?.mean ?? 0.37,
    bodyBurstinessCvTarget: preExc.within_doc_sentence_cv?.mean ?? 0.50,
    firstPersonWePer1kTarget: preAbs.punctuation_and_syntax_per_1k?.first_person_plural ?? 24.0,
    claimToHedgeTargetAbstract: preAbs.register_per_1k?.claim_to_hedge_ratio ?? 1.97,
    claimToHedgeTargetBody: preExc.register_per_1k?.claim_to_hedge_ratio ?? 0.65,
    llmCompositeCeilingPer10k: Math.round((llmComp.pre2023 ?? 42.0) * 1.15 * 10) / 10,
    pre2023LlmCompositePer10k: llmComp.pre2023 ?? 42.0,
    post2023LlmCompositePer10k: llmComp.post2023_comparison ?? 66.5,
  };
}

/**
 * Build the 7-stage subtractive humanization plan + zero-pink-elephant rewriting brief
 * calibrated to `venueSpec`'s subfield pre-2023 baselines.
 */
export function buildRewritePlan(deaiReport, venueSpec = null, opts = {}) {
  const protocol = loadFrozenDataJson('deai-rewrite-protocol.json', opts);
  const baselines = loadFrozenDataJson('stylometry-baselines.json', opts);

  const baselineSubfield = resolveBaselineSubfield(
    venueSpec?.subfield || deaiReport?.baselineComparison?.baselineSubfield || deaiReport?.subfield,
    venueSpec,
    ''
  );
  const targets = getSubfieldTargets(baselines, baselineSubfield);
  const findings = Array.isArray(deaiReport?.findings) ? deaiReport.findings : [];
  const snakeWarnings = Array.isArray(deaiReport?.blockedSnakeOilWarnings) ? deaiReport.blockedSnakeOilWarnings : [];

  const byLayer = {
    lexical: findings.filter((f) => f.layer === 'lexical'),
    syntactic_cadence: findings.filter((f) => f.layer === 'syntactic_cadence'),
    discourse_rhetorical: findings.filter((f) => f.layer === 'discourse_rhetorical'),
    scientific_substance: findings.filter((f) => f.layer === 'scientific_substance'),
  };

  const stageMapping = {
    STAGE_0_SEGMENT_AND_LOCK: snakeWarnings.map((w) => w.methodId),
    STAGE_1_SUBSTANCE_PRE_GATE: byLayer.scientific_substance.map((f) => f.id),
    STAGE_2_DISCOURSE_DETEMPLATING: byLayer.discourse_rhetorical.map((f) => f.id),
    STAGE_3_SYNTACTIC_VOICE_PUNCTUATION: byLayer.syntactic_cadence.map((f) => f.id),
    STAGE_4_LEXICAL_CALIBRATION: byLayer.lexical.map((f) => f.id),
    STAGE_5_INVARIANT_VERIFICATION_AND_BRAKE: findings.map((f) => f.id),
    STAGE_6_BLIND_EVAL_AND_DISCLOSURE: [],
  };

  const stages = (protocol.stages || []).map((st) => {
    const targetedIds = stageMapping[st.id] || [];
    const active = st.stage === 0 || st.stage >= 5 || targetedIds.length > 0;
    return {
      stage: st.stage,
      id: st.id,
      name: st.name,
      owner: st.owner,
      active,
      targetedFindingIds: targetedIds,
      objective: st.objective,
      operations: st.operations,
      exitGate: st.exit_gate,
    };
  });

  // Zero-pink-elephant rewriting brief: zero quoted taboo word lists, zero em-dashes, zero promotional participials
  const venueLabel = venueSpec?.name ? `${venueSpec.name} (${baselineSubfield})` : baselineSubfield;
  const zeroPinkElephantBrief = [
    `Target venue calibration: ${venueLabel}.`,
    protocol.calibrated_system_prompt_template,
    `Calibrate prose rhythm to pre-2023 ${baselineSubfield} human norms: target mean sentence length near ${targets.abstractSentenceMeanTarget.toFixed(1)} words, body sentence-length CV between 0.35 and 0.56, and empirical claim-to-hedge ratio near ${targets.claimToHedgeTargetAbstract.toFixed(2)} in abstracts and ${targets.claimToHedgeTargetBody.toFixed(2)} in body sections.`,
    'Do not fabricate experiments, baselines, p-values, error bars, citations, or cross-references; route missing empirical evidence to the author directly.',
  ].join(' ');

  return {
    schemaVersion: '1.0.0',
    venueId: venueSpec?.id || null,
    venueName: venueSpec?.name || null,
    subfield: venueSpec?.subfield || deaiReport?.subfield || baselineSubfield,
    baselineSubfield,
    overallFlavorIndex: deaiReport?.overallFlavorIndex ?? 0,
    riskBand: deaiReport?.riskBand || 'LOW',
    urgentIntegrityBlockers: snakeWarnings,
    pre2023CalibrationTargets: targets,
    stages,
    sectionCalibrationMatrix: protocol.section_calibration_matrix || {},
    antiOvercorrectionGuardrails: protocol.anti_overcorrection_guardrails || [],
    zeroPinkElephantBrief,
    disclosureNoteTemplate: `Authors used limited grammar and clarity calibration assistance for ${venueSpec?.name || 'this manuscript'}. All scientific ideas, experimental results, statistical analyses, equations, and citations were authored and verified verbatim by the human authors.`,
  };
}
