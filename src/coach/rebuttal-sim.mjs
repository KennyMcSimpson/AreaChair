import { evaluateMathGate } from '../council/math-gate.mjs';

const FORCED_SCORES = Object.freeze([-3, -2, -1, 1, 2, 3]);
const FORBIDDEN_PROTO_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

// 9-Year Stratified Dev (60% per year ICLR 2018-2026) fitted & Val (20% per year) validated empirical rebuttal parameters
// Source: analysis/rebuttal_empirical_model.json (31,010 strat_dev + 10,357 strat_val papers; 21,069 active rebuttal threads; ZERO strat_test access)
export const REBUTTAL_EMPIRICAL_CALIBRATION = Object.freeze({
  version: '0.3.1',
  source: 'iclr-2018-2026-stratified-rebuttal-threads',
  devPapers: 31010,
  valPapers: 10357,
  activeThreads: 21069,
  // 9-year stratified PreM1 logistic model (Dev AUROC 0.8895, Val AUROC 0.8875, Borderline Val AUROC 0.8028)
  // Sign-preserving guardrails applied on collinear tactic terms so positive tactics never penalize and bare promises never reward.
  preM1Intercept: -15.300178,
  preM1Coefs: Object.freeze({
    init_mean: 3.050297,
    init_spread: -0.008162,
    init_min: -0.340163,
    init_max: -0.332085,
    mean_conf: -0.127736,
    n_reviews: -0.134852,
    new_experiments_ablations: 0.115686,
    quantitative_tables_numbers: 0.08,
    point_by_point_quoting: 0.200505,
    new_proof_theory_clarification: 0.0215,
    revised_pdf_manuscript_edits: 0.28344,
    bare_future_promise_only: -0.55,
    respectful_scope_concession: 0.151437,
    defensive_pushback_friction: -0.160578,
    sycophantic_flattery: -0.227393,
    overclaim_language: -0.334011,
    direct_ac_or_general_summary: 0.193756,
    code_artifact_provided: 0.05,
    multi_turn_author_followup: 0.593163,
    log_author_words: 0.315757,
  }),
  lengthSweetSpot: Object.freeze({
    tooShortBelow: 300,
    optimalMin: 800,
    optimalMax: 3500,
    diminishingReturnsAbove: 6000,
  }),
});

const ARCHETYPE_EMPIRICAL = Object.freeze({
  baseline_evaluation_skeptic: Object.freeze({
    baseRaiseProb: 0.2972,
    unconditionalDelta10pt: 0.4582,
    conditionalDeltaIfRaised10pt: 1.5815,
    engagementRate: 0.4416,
    ghostingRate: 0.5584,
  }),
  methodological_theoretical_rigorist: Object.freeze({
    baseRaiseProb: 0.3182,
    unconditionalDelta10pt: 0.5408,
    conditionalDeltaIfRaised10pt: 1.7296,
    engagementRate: 0.4651,
    ghostingRate: 0.5349,
  }),
  novelty_incrementalism_critic: Object.freeze({
    baseRaiseProb: 0.2608,
    unconditionalDelta10pt: 0.4410,
    conditionalDeltaIfRaised10pt: 1.7087,
    engagementRate: 0.4344,
    ghostingRate: 0.5656,
  }),
  clarity_scope_gatekeeper: Object.freeze({
    baseRaiseProb: 0.3113,
    unconditionalDelta10pt: 0.5149,
    conditionalDeltaIfRaised10pt: 1.6833,
    engagementRate: 0.4589,
    ghostingRate: 0.5411,
  }),
  constructive_champion_mentor: Object.freeze({
    baseRaiseProb: 0.1500,
    unconditionalDelta10pt: 0.2250,
    conditionalDeltaIfRaised10pt: 1.6000,
    engagementRate: 0.3636,
    ghostingRate: 0.6364,
  }),
  brief_generic_low_effort: Object.freeze({
    baseRaiseProb: 0.1048,
    unconditionalDelta10pt: 0.1810,
    conditionalDeltaIfRaised10pt: 1.7273,
    engagementRate: 0.1905,
    ghostingRate: 0.8095,
  }),
});

const CONFIDENCE_INERTIA = Object.freeze({ 1: 0.993, 2: 0.934, 3: 1.0, 4: 0.979, 5: 0.882 });

const EMPIRICAL_TACTIC_SPECS = Object.freeze([
  {
    id: 'new_experiments_ablations',
    label: 'New Experiments & Ablations Added',
    empiricalDelta10pt: 0.1762,
    empiricalAcceptLiftPct: 4.97,
    borderlineLiftPct: 5.87,
    recommendation: 'Run and report concrete requested experiments, ablations, or new baselines with matched compute budgets.',
    patterns: [
      /\b(?:we\s+(?:have\s+)?(?:added|ran|conducted|performed|executed|carried\s+out|completed|included|evaluated|measured|tested)|additional\s+experiments?\s+(?:show|demonstrate|confirm|reveal|indicate)|new\s+(?:experiments?|ablations?|baselines?|results?)\s+(?:show|confirm|in\s+table|in\s+appendix|below))\b/gi,
      /\b(?:ablation\s+(?:study|results?|experiments?)\s+(?:in\s+table|below|show|confirm|added)|added\s+(?:a\s+|an\s+|the\s+)?(?:new\s+|additional\s+)?(?:experiment|ablation|baseline|benchmark|dataset|comparison|sensitivity|multi-?seed))\b/gi,
      /\b(?:we\s+(?:also\s+)?(?:compared|benchmarked|re-?ran|trained|fine-?tuned)\s+(?:against|with|on)\s+(?:the\s+)?(?:new\s+|additional\s+|requested\s+|suggested\s+)?(?:baseline|dataset|model|method|benchmark))\b/gi,
    ],
  },
  {
    id: 'revised_pdf_manuscript_edits',
    label: 'Revised PDF & Highlighted Manuscript Edits',
    empiricalDelta10pt: 0.1065,
    empiricalAcceptLiftPct: 6.43,
    borderlineLiftPct: 5.85,
    recommendation: 'Upload a revised PDF with edits clearly highlighted in color and cite exact updated section/table numbers.',
    patterns: [
      /\b(?:uploaded\s+(?:a\s+|the\s+)?(?:revised|updated|new)\s+(?:pdf|paper|manuscript|version|draft)|revised\s+(?:pdf|manuscript|version)\s+(?:has\s+been\s+|is\s+)?uploaded)\b/gi,
      /\b(?:highlighted\s+in\s+(?:blue|red|green|orange|purple|magenta|cyan|teal|brown|yellow)|marked\s+in\s+(?:blue|red|green|orange|purple|color)|colored\s+(?:in\s+)?(?:blue|red|green)|blue\s+(?:text|font|highlights?))\b/gi,
      /\b(?:we\s+have\s+(?:updated|revised|modified|rewritten|expanded|clarified|added\s+this\s+to)\s+(?:the\s+)?(?:manuscript|paper|pdf|section\s*\d+|appendix\s*[a-z\d]+|table\s*\d+|figure\s*\d+))\b/gi,
    ],
  },
  {
    id: 'code_artifact_provided',
    label: 'Anonymous Code / Artifact Provided',
    empiricalDelta10pt: 0.0089,
    empiricalAcceptLiftPct: 0.55,
    borderlineLiftPct: 2.99,
    recommendation: 'Provide an anonymized repository or supplementary code package to neutralize reproducibility concerns.',
    patterns: [
      /\b(?:anonymous\.4open\.science|anonymized\s+(?:github|repo|repository|code)|supplementary\s+(?:material|code|zip)|we\s+(?:have\s+)?(?:provided|released|uploaded|included)\s+(?:the\s+)?(?:anonymized\s+|anonymous\s+)?(?:source\s+)?code)\b/gi,
    ],
  },
  {
    id: 'quantitative_tables_numbers',
    label: 'Concrete Tables, Variance & Metrics',
    empiricalDelta10pt: 0.1308,
    empiricalAcceptLiftPct: 2.87,
    borderlineLiftPct: 5.85,
    recommendation: 'Present compact Markdown tables with exact metrics, +/- std/CI, and random-seed counts directly in the rebuttal.',
    patterns: [
      /(?:^|\n)[ \t]*\|[ \t:-]{3,}\|/g,
      /(?<![A-Za-z0-9_])\d+(?:\.\d+)?[ \t]*(?:%|pp|points?|x|×|ms|us|ns|gb|mb|flops?|fps|db|f1|auc|ece|nll|fid|psnr|ssim|bleu|rouge|map)(?![A-Za-z0-9_])/gi,
      /(?:±|\+\/-|\\pm|\+-)[ \t]*\d+(?:\.\d+)?/g,
      /\b(?:table[ \t]*(?:r?\d+|[a-z]\d*)|fig(?:ure)?\.?[ \t]*(?:r?\d+|[a-z]\d*))\b/gi,
    ],
  },
  {
    id: 'direct_ac_or_general_summary',
    label: 'Global Response / Direct AC Summary',
    empiricalDelta10pt: 0.0689,
    empiricalAcceptLiftPct: 4.82,
    borderlineLiftPct: 6.02,
    recommendation: 'Include a crisp Global Response / General Summary highlighting resolved blockers (worth +6.0 pp on borderline panels).',
    patterns: [
      /\b(?:dear\s+(?:area\s+chair|ac\b|program\s+chair|senior\s+area\s+chair|sac\b)|to\s+the\s+(?:area\s+chair|ac\b)|general\s+response|common\s+response|global\s+response|global\s+rebuttal|summary\s+of\s+(?:all\s+)?(?:revisions?|changes?|updates?))\b/gi,
    ],
  },
  {
    id: 'respectful_scope_concession',
    label: 'Respectful Scope Narrowing / Limitation Concession',
    empiricalDelta10pt: 0.0725,
    empiricalAcceptLiftPct: 3.00,
    borderlineLiftPct: 4.05,
    recommendation: 'Candidly narrow overbroad claims and document measured overhead/failure regimes in Limitations.',
    patterns: [
      /\b(?:(?:narrow|narrowed|bound|bounded|qualify|qualified|temper|tempered|tone\s+down|toned\s+down|soften|softened|revise|revised|adjust|adjusted)\s+(?:our|the)\s+(?:claim|claims|statement|statements|scope)|added\s+(?:this\s+|a\s+)?(?:to\s+(?:the\s+)?)?limitations?|limitations?\s+section)\b/gi,
      /\b(?:valid\s+point|good\s+catch|fair\s+point|great\s+catch|we\s+(?:fully\s+)?agree\s+(?:with\s+the\s+reviewer|that\s+this\s+is\s+a\s+limitation)|acknowledg(?:e|ing|ed)\s+(?:this|the)\s+(?:limitation|constraint|overhead|gap|weakness|trade[- ]?off))\b/gi,
    ],
  },
  {
    id: 'new_proof_theory_clarification',
    label: 'New Proof / Theoretical Clarification',
    empiricalDelta10pt: 0.0585,
    empiricalAcceptLiftPct: 0.78,
    borderlineLiftPct: 1.54,
    recommendation: 'Provide explicit derivations, tightened theorem assumptions, or proof sketches anchored to Appendix lemmas.',
    patterns: [
      /\b(?:we\s+(?:have\s+)?(?:added|provided|included|completed|formalized|tightened|corrected|fixed)\s+(?:a\s+|the\s+)?(?:formal\s+|complete\s+|rigorous\s+|new\s+|detailed\s+)?(?:proof|derivation|theorem|lemma|proposition|corollary|bound|theoretical\s+analysis|convergence\s+analysis))\b/gi,
      /\b(?:theorem\s*(?:r?\d+|[a-z]\d*)|lemma\s*(?:r?\d+|[a-z]\d*)|proposition\s*(?:r?\d+|[a-z]\d*)|corollary\s*(?:r?\d+|[a-z]\d*))\b/gi,
      /\b(?:proof\s+(?:sketch|is\s+provided|can\s+be\s+found|in\s+appendix)|upper\s+bound|lower\s+bound|convergence\s+rate|sample\s+complexity|asymptotic)\b/gi,
    ],
  },
  {
    id: 'point_by_point_quoting',
    label: 'Structured Point-by-Point Quoting (W1/Q1)',
    empiricalDelta10pt: 0.0598,
    empiricalAcceptLiftPct: 3.15,
    borderlineLiftPct: 4.66,
    recommendation: 'Map every response explicitly to W1/Q1/F1 headers or quoted reviewer points for fast AC verification.',
    patterns: [
      /(?:^|\n)[ \t]*(?:\*\*|#+[ \t]+)?(?:[WQCRF]\d+|Weakness[ \t]*\d+|Question[ \t]*\d+|Concern[ \t]*\d+|Comment[ \t]*\d+|Point[ \t]*\d+|Issue[ \t]*\d+|Response[ \t]+to[ \t]+(?:[WQCRF]\d+|Weakness|Question|Concern|Comment|Point|[a-z0-9_-]+))[ \t]*(?:\*\*)?[ \t]*[:.)\]-]/gim,
      /(?:^|\n)[ \t]*>[ \t]*\S+/gm,
    ],
  },
  {
    id: 'bare_future_promise_only',
    label: 'Bare Camera-Ready Promise (Negative Tactic)',
    empiricalDelta10pt: -0.1960,
    empiricalAcceptLiftPct: -4.52,
    borderlineLiftPct: -4.31,
    isNegative: true,
    recommendation: 'Eliminate bare "we will add in camera-ready" promises; execute the experiment or narrow the claim now.',
    patterns: [],
  },
  {
    id: 'defensive_pushback_friction',
    label: 'Defensive / Dismissive Pushback (Negative Tactic)',
    empiricalDelta10pt: -0.08,
    empiricalAcceptLiftPct: -2.60,
    borderlineLiftPct: -2.60,
    isNegative: true,
    recommendation: 'Remove "reviewer misunderstood" / "already stated" language; treat confusion as an exposition upgrade.',
    patterns: [
      /\b(?:reviewer\s+(?:misunderstood|misread|missed|failed\s+to\s+read|overlooked|confused|did\s+not\s+read)|the\s+reviewer\s+seems\s+to\s+have\s+(?:misunderstood|missed))\b/gi,
      /\b(?:as\s+we\s+clearly\s+stated|as\s+(?:we\s+)?already\s+(?:explained|stated|noted|showed|mentioned)\s+in|we\s+strongly\s+disagree|this\s+criticism\s+is\s+(?:unfair|unfounded|incorrect|misplaced)|unfair(?:ly)?|unreasonable|irrelevant|obviously|trivially)\b/gi,
    ],
  },
  {
    id: 'overclaim_language',
    label: 'Unbounded Overclaim Language (Negative Tactic)',
    empiricalDelta10pt: -0.0609,
    empiricalAcceptLiftPct: -4.46,
    borderlineLiftPct: -2.51,
    isNegative: true,
    recommendation: 'Strip universal superlatives ("universally solves", "zero overhead") and cite exact measured bounds.',
    patterns: [
      /\b(?:universally\s+(?:solves?|effective|superior)|completely\s+(?:eliminates?|solves?|resolves?\s+every)|zero\s+overhead|negligible\s+overhead\s+in\s+all\s+cases|proves?\s+conclusively\s+across\s+all|guarantees?\s+optimal)\b/gi,
    ],
  },
  {
    id: 'sycophantic_flattery',
    label: 'Excessive Sycophantic Flattery (Negative Tactic)',
    empiricalDelta10pt: -0.03,
    empiricalAcceptLiftPct: -1.78,
    borderlineLiftPct: -1.78,
    isNegative: true,
    recommendation: 'Cut fawning praise and lead Sentence 1 directly with concrete evidence.',
    patterns: [
      /\b(?:brilliant|extraordinary|phenomenal|meticulous\s+review|deeply\s+grateful|thank\s+you\s+(?:so\s+much|immensely|profusely)\s+for\s+this\s+(?:wonderful|insightful|brilliant|fantastic)|we\s+wholeheartedly\s+agree\s+with\s+every)\b/gi,
    ],
  },
]);

const OBJECTION_WINNABILITY_SPECS = Object.freeze([
  {
    category: 'fundamental_method_flaw_or_premise',
    tier: 'LOW_WINNABLE_STRUCTURAL',
    winnabilityIndex: -2.63,
    scoreDeltaMultiplier: 0.55,
    bestCounterTactic: 'new_proof_theory_clarification',
    rationale: 'Bottom-ranked in 9-year ICLR Dev & Val (-3.00 pp raise lift, 0.55x delta): structural premise/method flaws rarely flip via prose alone without decisive theoretical proof or core algorithmic repair (+6.30 pp rescue).',
    re: /\b(?:fundamental(?:ly)?\s+(?:[a-z-]+\s+){0,2}(?:flaw|flawed|issue|limitation|problem|weakness|questionable|broken)|flawed\s+(?:methodology|method|premise|design|formulation|setup|evaluation|assumption|logic)|invalidates?\s+(?:the\s+)?(?:main|core|central)\s+(?:premise|claim|theorem|conclusion|result)|unmotivated|weak\s+motivation|motivation\s+(?:is|seems)\s+(?:weak|unclear|unconvincing|lacking)|central\s+(?:claim|premise|hypothesis|idea)\s+(?:is|seems)\s+(?:flawed|questionable|unconvincing|weak)|does\s+not\s+make\s+sense|not\s+(?:well[- ]?)?motivated|not\s+convinc(?:ed|ing)|unconvincing)\b/i,
  },
  {
    category: 'limited_novelty_incremental',
    tier: 'LOW_WINNABLE_STRUCTURAL',
    winnabilityIndex: -3.15,
    scoreDeltaMultiplier: 0.55,
    bestCounterTactic: 'new_experiments_ablations',
    rationale: '9-year ICLR novelty/incrementalism objections show stark resistance (-3.58 pp raise lift, 0.55x delta); only decisive new comparative experiments (+10.38 pp rescue) or sharp counterexamples overcome them.',
    re: /\b(?:(?:limited|low|weak|marginal|lack(?:s|ing)?|little|insufficient|unclear|questionable)\s+(?:\w+\s+){0,2}(?:novelty|originality|contribution)|incremental|not\s+(?:very\s+|sufficiently\s+|particularly\s+)?novel|straightforward\s+(?:combination|application|extension|adaptation)|obvious\s+(?:extension|combination|idea)|trivial\s+(?:extension|modification|variation)|novelty\s+(?:is|seems|appears)\s+(?:limited|low|weak|marginal|unclear|modest|incremental))\b/i,
  },
  {
    category: 'insufficient_ablations_analysis',
    tier: 'MODERATE_WINNABLE',
    winnabilityIndex: -1.46,
    scoreDeltaMultiplier: 0.95,
    bestCounterTactic: 'new_experiments_ablations',
    rationale: 'Highest counter-tactic rescue lift in 9-year ICLR (+13.37 pp when answered with a concrete component ablation table), though unaddressed ablation gaps penalize raise rates.',
    re: /\b(?:ablation|ablations?|missing\s+ablation|lack(?:s|ing)?\s+(?:of\s+)?ablation|insufficient\s+(?:ablation|analysis)|sensitivity\s+(?:analysis|to\s+hyperparameters)|which\s+component\s+contributes|disentangle\s+the\s+effect)\b/i,
  },
  {
    category: 'overclaiming_unsupported_claims',
    tier: 'MODERATE_WINNABLE',
    winnabilityIndex: -0.36,
    scoreDeltaMultiplier: 0.95,
    bestCounterTactic: 'respectful_scope_concession',
    rationale: 'Winnable via candid scope narrowing and revised manuscript wording (+9.31 pp counter-tactic rescue lift in 9-year ICLR).',
    re: /\b(?:overclaim|over-?claim|overstat(?:e|ed|ing|ement)|unsupported\s+claims?|unsubstantiated\s+claims?|claims?\s+(?:are|seem)\s+(?:too\s+strong|not\s+(?:well[- ]?)?supported|exaggerated|unsubstantiated|unjustified|overstated)|exaggerat(?:e|ed|ing|ion)|stronger\s+claims?\s+than|not\s+supported\s+by\s+(?:the\s+)?(?:experiments?|results?|evidence))\b/i,
  },
  {
    category: 'reproducibility_missing_details',
    tier: 'MODERATE_WINNABLE',
    winnabilityIndex: 1.33,
    scoreDeltaMultiplier: 0.95,
    bestCounterTactic: 'code_artifact_provided',
    rationale: 'Positive baseline winnability (+1.88 pp matched accept lift; +6.30 pp rescue lift when authors provide anonymized code and exact hyperparameters).',
    re: /\b(?:reproducib(?:le|ility)|missing\s+(?:implementation\s+)?details?|implementation\s+details?\s+(?:are\s+)?(?:missing|unclear|insufficient|lacking)|hyperparameters?\s+(?:are\s+)?(?:missing|not\s+reported|unclear)|no\s+code|code\s+(?:is\s+)?not\s+(?:provided|released|available)|experimental\s+(?:details?|setup)\s+(?:are\s+)?(?:missing|unclear|insufficient))\b/i,
  },
  {
    category: 'statistical_rigor_variance',
    tier: 'MODERATE_WINNABLE',
    winnabilityIndex: 0.06,
    scoreDeltaMultiplier: 0.95,
    bestCounterTactic: 'quantitative_tables_numbers',
    rationale: 'Strong raise responsiveness (+3.57 pp raise lift; +4.62 pp rescue with multi-seed mean +/- std tables and p-values).',
    re: /\b(?:error\s+bars?|standard\s+deviation|confidence\s+interval|statistical\s+significan|p-?value|multiple\s+(?:seeds?|runs?)|random\s+seeds?|variance\s+(?:is\s+)?(?:missing|not\s+reported|high)|single\s+(?:seed|run))\b/i,
  },
  {
    category: 'eval_scale_synthetic_toy',
    tier: 'MODERATE_WINNABLE',
    winnabilityIndex: 0.93,
    scoreDeltaMultiplier: 0.95,
    bestCounterTactic: 'new_experiments_ablations',
    rationale: 'Winnable when answered with a real-world/larger-scale experiment during rebuttal (+9.18 pp rescue lift), but hard if only promised for camera-ready.',
    re: /\b(?:toy\s+(?:dataset|example|experiment|task|problem|setting)|synthetic\s+(?:only|data|dataset|benchmark|experiments?)|small[- ]scale\s+(?:dataset|experiment|benchmark)|limited\s+(?:datasets?|benchmarks?|evaluation|experiments?)|only\s+evaluated\s+on|real[- ]world\s+(?:dataset|data|task|benchmark|application))\b/i,
  },
  {
    category: 'theoretical_proof_flaw',
    tier: 'HIGH_WINNABLE',
    winnabilityIndex: 1.98,
    scoreDeltaMultiplier: 1.2,
    bestCounterTactic: 'new_proof_theory_clarification',
    rationale: 'High-winnability objection in 9-year ICLR (+2.42 pp raise lift; +4.38 pp rescue when answered with explicit derivations or tightened assumptions).',
    re: /\b(?:proof|theorem|lemma|proposition|corollary|derivation|convergence\s+(?:proof|analysis|guarantee)|theoretical\s+(?:justification|grounding|guarantee|analysis|result)|assumptions?\s+(?:are|seem|appear|too|strong|unrealistic|restrictive|violated|unclear))\b/i,
  },
  {
    category: 'missing_or_weak_baselines',
    tier: 'MODERATE_WINNABLE',
    winnabilityIndex: -1.33,
    scoreDeltaMultiplier: 0.95,
    bestCounterTactic: 'new_experiments_ablations',
    rationale: 'Moderate baseline winnability unless answered with actual new baseline runs — adding requested baselines yields +10.15 pp counter-tactic rescue lift.',
    re: /\b(?:(?:missing|weak|stronger|additional|more|recent|relevant|existing|other|fair|unfair|outdated|sota|state[- ]of[- ]the[- ]art)\s+(?:\w+\s+){0,2}(?:baselines?|comparators?)|baselines?\s+(?:are|seem|appear|is)\s+(?:weak|missing|outdated|limited|insufficient|unfair|old|lacking)|compare(?:d|s|ing)?\s+(?:with|against|to)\s+(?:more|stronger|recent|other|existing|sota|relevant)\s+(?:baselines?|methods?|approaches?|models?|works?)|lack(?:s|ing)?\s+(?:comparison|baselines?)|unfair\s+comparison)\b/i,
  },
  {
    category: 'missing_limitations_ethics',
    tier: 'HIGH_WINNABLE',
    winnabilityIndex: 5.02,
    scoreDeltaMultiplier: 1.2,
    bestCounterTactic: 'respectful_scope_concession',
    rationale: 'Top-ranked high-winnability objection in 9-year ICLR (+5.93 pp raise lift; +3.90 pp rescue via concrete Limitations/Ethics additions).',
    re: /\b(?:limitations?|failure\s+(?:cases?|modes?)|broader\s+impact|ethical\s+(?:concerns?|implications?|issues?)|societal\s+impact|computational\s+(?:cost|overhead|complexity|burden))\b/i,
  },
  {
    category: 'clarity_writing_notation',
    tier: 'MODERATE_WINNABLE',
    winnabilityIndex: -0.25,
    scoreDeltaMultiplier: 0.95,
    bestCounterTactic: 'revised_pdf_manuscript_edits',
    rationale: 'Presentation-only deficits raise 47.2% of the time (+0.757 pts) when accompanied by a revised highlighted PDF (+9.66 pp rescue).',
    re: /\b(?:unclear|hard\s+to\s+follow|difficult\s+to\s+follow|poorly\s+written|writing\s+(?:is\s+|needs\s+|could\s+be\s+)?(?:unclear|improved|confusing)|confusing\s+(?:notation|presentation|writing)|typos?|grammatical|organization\s+(?:is\s+|could\s+be\s+)?(?:poor|improved|unclear)|presentation\s+(?:is\s+|needs\s+)?(?:weak|unclear|confusing|improved))\b/i,
  },
  {
    category: 'out_of_scope_venue_fit',
    tier: 'HIGH_WINNABLE',
    winnabilityIndex: 3.41,
    scoreDeltaMultiplier: 1.2,
    bestCounterTactic: 'direct_ac_or_general_summary',
    rationale: 'High-winnability objection (+11.91 pp raise lift): map contributions directly to community benchmarks in a crisp Global/AC summary.',
    re: /\b(?:out\s+of\s+scope|not\s+(?:a\s+good\s+)?fit\s+for|better\s+suited\s+(?:for|to)\s+(?:a\s+different|another)|not\s+relevant\s+to\s+(?:the\s+)?\w+\s+community|outside\s+the\s+scope)\b/i,
  },
]);

const CONCRETE_EVIDENCE_PATTERNS = Object.freeze([
  /(?<![A-Za-z0-9_])\d+(?:\.\d+)?\s*(?:%|×|pp|points?|x|ms|us|ns|s|gb|mb|flops?|fps|iops|hz|db|ndcg|f1|auc|ece|nll|map|psnr|ssim)(?![A-Za-z0-9_])/gi,
  /(?<![A-Za-z0-9_])(?:table\s*(?:r?\d+|[a-z]\d*)|tab\.?\s*(?:r?\d+|[a-z]\d*)|figure\s*(?:r?\d+|[a-z]\d*)|fig\.?\s*(?:r?\d+|[a-z]\d*)|section\s*\d+(?:\.\d+)?|sec\.?\s*\d+(?:\.\d+)?|appendix\s*[a-z\d]+|app\.?\s*[a-z\d]+|theorem\s*\d+|thm\.?\s*\d+|lemma\s*\d+|lem\.?\s*\d+|proposition\s*\d+|prop\.?\s*\d+|corollary\s*\d+|cor\.?\s*\d+|alg\.?\s*\d+|eq\.?\s*\(?\d+\)?)(?![A-Za-z0-9_])/gi,
  /\[(?:SEC|FIG|TAB|EQ|THM|ALG):\d+[A-Za-z0-9._-]*\]/gi,
  /(?<![A-Za-z0-9_])M\d+(?![A-Za-z0-9_])/g,
  /(?:±|\+\/-|\\pm|\+-)\s*\d+(?:\.\d+)?/g,
  /(?<![A-Za-z0-9_])p\s*[<>=]\s*0?\.\d+/gi,
  /(?<![A-Za-z0-9_])(?:\d+\s*(?:random\s+)?seeds?|seeds?\s*(?:=\s*\d+|\d+(?:\s*-\s*\d+)?))(?![A-Za-z0-9_])/gi,
  /\b(?:added|ran|conducted|measured|evaluated|proved|verified|updated|included)\s+(?:a\s+|an\s+|the\s+)?(?:new\s+|additional\s+|controlled\s+|5-?seed\s+|multi-?seed\s+)?(?:experiment|ablation|baseline|proof|lemma|table|workload|trace|analysis|evaluation|hardware\s+trial)/gi,
]);

const BARE_PROMISE_RE = /\b(?:we\s+will\s+(?:add|include|run|conduct|explore|investigate|clarify|expand|address|fix|evaluate|provide)|in\s+the\s+(?:camera[- ]ready|final\s+version|revision|future\s+work)|we\s+plan\s+to|left\s+(?:for|as)\s+future\s+work|beyond\s+the\s+scope\s+of\s+this\s+paper)\b/gi;
const DEFLECTION_RE = /\b(?:out\s+of\s+scope|orthogonal\s+to\s+our\s+work|left\s+for\s+future\s+work|we\s+respectfully\s+disagree\s+that\s+this\s+is\s+needed|not\s+the\s+focus\s+of\s+our\s+paper)\b/gi;
const DEFENSIVE_TONE_RE = /\b(?:reviewer\s+(?:misunderstood|missed|failed\s+to\s+read|overlooked|confused)|as\s+we\s+clearly\s+stated|as\s+already\s+explained|obviously|trivially|unfair(?:ly)?|unreasonable|irrelevant|this\s+is\s+incorrect)\b/gi;
const SYCOPHANTIC_TONE_RE = /\b(?:brilliant|extraordinary|phenomenal|meticulous\s+review|deeply\s+grateful|thank\s+you\s+(?:so\s+much|immensely|profusely)\s+for\s+this\s+(?:wonderful|insightful|brilliant|fantastic)|we\s+wholeheartedly\s+agree\s+with\s+every)\b/gi;
const OVERCLAIM_RE = /\b(?:universally\s+(?:solves?|effective|superior)|completely\s+(?:eliminates?|solves?|resolves?\s+every)|zero\s+overhead|negligible\s+overhead\s+in\s+all\s+cases|proves?\s+conclusively\s+across\s+all|guarantees?\s+optimal)\b/gi;
const HONEST_SCOPE_RE = /\b(?:we\s+(?:narrow|bound|qualify|temper|tone\s+down|revise)\s+(?:our|the)\s+claim|limited\s+to|degrades?\s+(?:when|under|by)|trade[- ]?off|overhead\s+of\s+\d|remains?\s+an\s+open|boundary\s+condition|valid\s+point|good\s+catch|acknowledg(?:e|ing)\s+(?:this|the)\s+(?:limitation|constraint|overhead|gap))\b/gi;

const VERDICT_RANK = Object.freeze({
  REJECT: 0,
  MAJOR_REVISION: 1,
  CONDITIONAL_INCOMPLETE_PACKAGE: 1,
  PARTIAL_HALTED: 1,
  MINOR_REVISION: 2,
  ACCEPT: 3,
});

function tokenize(text) {
  const stop = new Set([
    'the', 'and', 'for', 'with', 'that', 'this', 'from', 'into', 'your', 'our',
    'are', 'was', 'were', 'has', 'have', 'not', 'but', 'can', 'will', 'would',
    'should', 'must', 'paper', 'reviewer', 'authors', 'section', 'method',
    'results', 'please', 'thank', 'thanks', 'comment', 'question', 'issue',
    'to', 'of', 'in', 'on', 'is', 'at', 'by', 'as', 'an', 'we', 'or', 'it',
    'be', 'no', 'if', 'so', 'up', 'do', 'my', 'us', 'vs',
  ]);
  const words = String(text || '').toLowerCase().match(/[a-z0-9]{2,}/g) || [];
  return new Set(words.filter((w) => !stop.has(w)));
}

function sanitizePerSeatDrafts(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const out = Object.create(null);
  let count = 0;
  for (const [k, v] of Object.entries(raw)) {
    if (count >= 16) break;
    const key = String(k || '').trim();
    if (!key || FORBIDDEN_PROTO_KEYS.has(key) || key.length > 64) continue;
    if (typeof v !== 'string') continue;
    const val = v.trim();
    if (!val) continue;
    out[key] = val;
    count += 1;
  }
  return count > 0 ? out : null;
}

function countConcreteEvidenceHits(text) {
  const s = String(text || '');
  let hits = 0;
  for (const re of CONCRETE_EVIDENCE_PATTERNS) {
    re.lastIndex = 0;
    hits += (s.match(re) || []).length;
    re.lastIndex = 0;
  }
  return hits;
}

const EVIDENCE_CONTAINER_STOPWORDS = new Set([
  'table', 'tables', 'tab', 'figure', 'figures', 'fig', 'appendix', 'app',
  'seed', 'seeds', 'random', 'run', 'runs', 'ran', 'add', 'added', 'provide',
  'provided', 'report', 'reported', 'include', 'included', 'missing', 'new',
  'additional', 'show', 'shows', 'note', 'experiment', 'experiments', 'std',
  'mean', 'across', 'under', 'against', 'with',
]);

function countCooccurringEvidenceHits(segment, concern) {
  const s = String(segment || '');
  const rawHits = countConcreteEvidenceHits(s);
  if (rawHits === 0) return { rawHits: 0, topicalHits: 0, stuffingSuspected: false };
  const rawSummaryTokens = tokenize(`${concern?.summary || ''} ${concern?.category || ''}`);
  const concernTokens = new Set([...rawSummaryTokens].filter((t) => !EVIDENCE_CONTAINER_STOPWORDS.has(t)));
  const idToken = concern?.findingId ? String(concern.findingId).toLowerCase() : '';
  const anchorToken = concern?.anchor && concern.anchor !== '[SEC:1]' ? String(concern.anchor).toLowerCase() : '';
  const sentences = s.split(/(?<=[.!?])\s+|\n+/).map((x) => x.trim()).filter(Boolean);
  if (sentences.length === 0) return { rawHits, topicalHits: rawHits, stuffingSuspected: false };

  const isBarePromiseSentence = (txt) => {
    if (!txt) return false;
    BARE_PROMISE_RE.lastIndex = 0;
    const matched = BARE_PROMISE_RE.test(txt);
    BARE_PROMISE_RE.lastIndex = 0;
    return matched;
  };

  let topicalHits = 0;
  for (let i = 0; i < sentences.length; i += 1) {
    const sentHits = countConcreteEvidenceHits(sentences[i]);
    if (sentHits === 0) continue;
    // Never allow an adjacent bare-promise sentence to lend topical overlap to unrelated metrics
    const prevSent = sentences[i - 1] && !isBarePromiseSentence(sentences[i - 1]) ? sentences[i - 1] : '';
    const nextSent = sentences[i + 1] && !isBarePromiseSentence(sentences[i + 1]) ? sentences[i + 1] : '';
    const windowText = [prevSent, sentences[i], nextSent].filter(Boolean).join(' ');
    const windowLower = windowText.toLowerCase();
    const windowTokens = tokenize(windowText);
    let overlap = 0;
    for (const t of concernTokens) {
      if (windowTokens.has(t)) overlap += 1;
    }
    const explicitLink = Boolean((idToken && windowLower.includes(idToken)) || (anchorToken && windowLower.includes(anchorToken)));
    if (overlap >= 1 || explicitLink || concernTokens.size === 0) {
      topicalHits += sentHits;
    }
  }
  const stuffingSuspected = rawHits >= 2 && topicalHits === 0;
  return { rawHits, topicalHits, stuffingSuspected };
}

function forcedScoreToRating10(score) {
  const map = { '-3': 1, '-2': 3, '-1': 5, '1': 6, '2': 8, '3': 10 };
  return map[String(score)] ?? 5;
}

function resolveSeatArchetype(ballot) {
  const sid = String(ballot?.seatId || '').toLowerCase();
  const title = String(ballot?.roleTitle || '').toLowerCase();
  if (sid.includes('empirical') || sid.includes('systems') || title.includes('baseline') || title.includes('empirical')) {
    return 'baseline_evaluation_skeptic';
  }
  if (sid.includes('method') || sid.includes('rigor') || title.includes('theory') || title.includes('method')) {
    return 'methodological_theoretical_rigorist';
  }
  if (sid.includes('domain') || sid.includes('novelty') || title.includes('domain') || title.includes('novelty')) {
    return 'novelty_incrementalism_critic';
  }
  if (sid.includes('adjacent') || sid.includes('clarity') || sid.includes('ethics') || title.includes('clarity') || title.includes('story')) {
    return 'clarity_scope_gatekeeper';
  }
  if (sid.includes('veteran') || sid.includes('champion') || title.includes('veteran') || title.includes('champion')) {
    return 'constructive_champion_mentor';
  }
  const summaryText = String(ballot?.venueNative?.sections?.Summary || ballot?.body || '');
  const words = (summaryText.match(/[A-Za-z]+/g) || []).length;
  if (words > 0 && words < 60 && !(ballot?.mathGateBallot?.findings?.length)) {
    return 'brief_generic_low_effort';
  }
  return 'baseline_evaluation_skeptic';
}

function sigmoid(x) {
  if (x >= 30) return 1;
  if (x <= -30) return 0;
  return 1 / (1 + Math.exp(-x));
}

/**
 * Empirically classify whether a reviewer objection is HIGH_WINNABLE, MODERATE_WINNABLE,
 * or LOW_WINNABLE_STRUCTURAL based on 9-year stratified ICLR 2018-2026 (33,264 decided papers).
 */
export function classifyObjectionWinnability(concern, seatContext = null) {
  const text = `${concern?.summary || ''} ${concern?.remediation || ''}`.trim();
  const severity = String(concern?.severity || 'P1').toUpperCase();
  const subscores = seatContext?.venueNative?.subscores || seatContext?.subscores || null;
  const soundness = Number(subscores?.soundness);
  const contribution = Number(subscores?.contribution);
  const presentation = Number(subscores?.presentation);

  if (severity === 'P0' || (Number.isFinite(soundness) && soundness === 1)) {
    return {
      category: 'soundness_1_or_p0_fatal',
      tier: 'LOW_WINNABLE_STRUCTURAL',
      winnabilityIndex: -1.5,
      scoreDeltaMultiplier: 0.55,
      bestCounterTactic: 'new_proof_theory_clarification',
      rationale: 'Fatal P0 defect or soundness=1 (replicated across ICLR 2024-2026: only 9.3%-13.5% accept rate); requires verifiable bug/proof/leakage fix rather than prose defense.',
    };
  }
  if (Number.isFinite(contribution) && contribution === 1) {
    return {
      category: 'contribution_1_fatal',
      tier: 'LOW_WINNABLE_STRUCTURAL',
      winnabilityIndex: -1.2,
      scoreDeltaMultiplier: 0.55,
      bestCounterTactic: 'new_experiments_ablations',
      rationale: 'Contribution=1 structural objection (replicated across ICLR 2024-2026: only 10.7%-13.2% accept rate); requires decisive new empirical or theoretical payoff.',
    };
  }

  for (const spec of OBJECTION_WINNABILITY_SPECS) {
    if (spec.re.test(text)) {
      return {
        category: spec.category,
        tier: spec.tier,
        winnabilityIndex: spec.winnabilityIndex,
        scoreDeltaMultiplier: spec.scoreDeltaMultiplier,
        bestCounterTactic: spec.bestCounterTactic,
        rationale: spec.rationale,
      };
    }
  }

  // Fallback by concern.category or presentation-only subscore deficit
  const cat = String(concern?.category || '').toLowerCase();
  if (cat === 'ablation') {
    const s = OBJECTION_WINNABILITY_SPECS.find((x) => x.category === 'insufficient_ablations_analysis');
    return { category: s.category, tier: s.tier, winnabilityIndex: s.winnabilityIndex, scoreDeltaMultiplier: s.scoreDeltaMultiplier, bestCounterTactic: s.bestCounterTactic, rationale: s.rationale };
  }
  if (cat === 'baseline') {
    const s = OBJECTION_WINNABILITY_SPECS.find((x) => x.category === 'missing_or_weak_baselines');
    return { category: s.category, tier: s.tier, winnabilityIndex: s.winnabilityIndex, scoreDeltaMultiplier: s.scoreDeltaMultiplier, bestCounterTactic: s.bestCounterTactic, rationale: s.rationale };
  }
  if (cat === 'overclaim') {
    const s = OBJECTION_WINNABILITY_SPECS.find((x) => x.category === 'overclaiming_unsupported_claims');
    return { category: s.category, tier: s.tier, winnabilityIndex: s.winnabilityIndex, scoreDeltaMultiplier: s.scoreDeltaMultiplier, bestCounterTactic: s.bestCounterTactic, rationale: s.rationale };
  }
  if (cat === 'reproducibility') {
    const s = OBJECTION_WINNABILITY_SPECS.find((x) => x.category === 'reproducibility_missing_details');
    return { category: s.category, tier: s.tier, winnabilityIndex: s.winnabilityIndex, scoreDeltaMultiplier: s.scoreDeltaMultiplier, bestCounterTactic: s.bestCounterTactic, rationale: s.rationale };
  }
  if (Number.isFinite(presentation) && presentation <= 2 && Number.isFinite(soundness) && soundness >= 3 && Number.isFinite(contribution) && contribution >= 3) {
    return {
      category: 'presentation_only_deficit',
      tier: 'HIGH_WINNABLE',
      winnabilityIndex: 6.2,
      scoreDeltaMultiplier: 1.25,
      bestCounterTactic: 'revised_pdf_manuscript_edits',
      rationale: 'Presentation-only deficit with soundness>=3 & contribution>=3 (ICLR 2024: 46.8% raise rate, E[Δ]=+0.740 pts with a clean revised PDF).',
    };
  }

  return {
    category: 'general_technical_concern',
    tier: 'MODERATE_WINNABLE',
    winnabilityIndex: 2.0,
    scoreDeltaMultiplier: 1.0,
    bestCounterTactic: 'new_experiments_ablations',
    rationale: 'Standard technical concern; winnable when answered directly with verifiable numbers, tables, or manuscript revisions.',
  };
}

function analyzeRebuttalTactics(draftText, { hasGlobalAndPerSeat = false, barePromiseOnlyCount = 0 } = {}) {
  const s = String(draftText || '');
  const tacticBreakdown = [];
  const detectedMap = Object.create(null);

  for (const spec of EMPIRICAL_TACTIC_SPECS) {
    let evidenceCount = 0;
    if (spec.id === 'bare_future_promise_only') {
      evidenceCount = barePromiseOnlyCount;
    } else {
      for (const re of spec.patterns) {
        re.lastIndex = 0;
        evidenceCount += (s.match(re) || []).length;
        re.lastIndex = 0;
      }
    }
    const detected = evidenceCount > 0;
    detectedMap[spec.id] = detected;
    tacticBreakdown.push({
      id: spec.id,
      tacticId: spec.id,
      name: spec.label,
      label: spec.label,
      detected,
      evidenceCount,
      isNegative: Boolean(spec.isNegative),
      expectedLift: spec.empiricalDelta10pt,
      empiricalDelta10pt: spec.empiricalDelta10pt,
      empiricalAcceptLiftPct: spec.empiricalAcceptLiftPct,
      borderlineLiftPct: spec.borderlineLiftPct,
      note: spec.recommendation,
      recommendation: spec.recommendation,
    });
  }

  // Add multi-turn / threaded structure tactic
  const multiTurnDetected = Boolean(hasGlobalAndPerSeat);
  detectedMap.multi_turn_author_followup = multiTurnDetected;
  tacticBreakdown.push({
    id: 'multi_turn_author_followup',
    tacticId: 'multi_turn_author_followup',
    name: 'Global + Per-Seat Threaded Follow-Up Structure',
    label: 'Global + Per-Seat Threaded Follow-Up Structure',
    detected: multiTurnDetected,
    evidenceCount: multiTurnDetected ? 1 : 0,
    isNegative: false,
    expectedLift: 0.2179,
    empiricalDelta10pt: 0.2179,
    empiricalAcceptLiftPct: 10.83,
    borderlineLiftPct: 6.55,
    note: 'Combine a Global Response with tailored per-seat follow-ups to maximize reviewer engagement (+10.8 pp Dev / +11.5 pp Val).',
    recommendation: 'Combine a Global Response with tailored per-seat follow-ups to maximize reviewer engagement (+10.8 pp Dev / +11.5 pp Val).',
  });

  return { tacticBreakdown, detectedMap };
}

function buildSimulatedReply({ resolvedIds, remainingIds, stepDelta, beforeNativeRating, afterNativeRating, origScore, predictedScore, backfireCount, barePromiseFound }) {
  const ratingBefore = beforeNativeRating !== null && beforeNativeRating !== undefined ? String(beforeNativeRating) : (origScore > 0 ? `+${origScore}` : String(origScore));
  const ratingAfter = afterNativeRating !== null && afterNativeRating !== undefined ? String(afterNativeRating) : (predictedScore > 0 ? `+${predictedScore}` : String(predictedScore));
  const remVerb = remainingIds.length === 1 ? 'remains' : 'remain';
  if (backfireCount > 0) {
    return `The response appears defensive or overclaiming and does not resolve ${remainingIds.slice(0, 3).join(', ') || 'core objections'}. ${stepDelta < 0 ? `I lower my rating from ${ratingBefore} to ${ratingAfter}.` : `I keep my rating at ${ratingAfter}.`}`;
  }
  if (resolvedIds.length > 0 && remainingIds.length === 0) {
    const moveText = stepDelta > 0 ? `I raise my rating from ${ratingBefore} to ${ratingAfter}.` : `I maintain my rating at ${ratingAfter}.`;
    return `Thank you for the concrete evidence resolving ${resolvedIds.slice(0, 4).join(', ')}. With blocking objections addressed, ${moveText}`;
  }
  if (resolvedIds.length > 0 && remainingIds.length > 0) {
    const moveText = stepDelta > 0 ? `I move my rating from ${ratingBefore} to ${ratingAfter}, pending full resolution.` : `I hold my rating at ${ratingAfter} until the remaining points are settled.`;
    return `Thank you for addressing ${resolvedIds.slice(0, 3).join(', ')}. However, ${remainingIds.slice(0, 3).join(', ')} ${remVerb} open; ${moveText}`;
  }
  if (barePromiseFound) {
    return `Future camera-ready promises alone cannot resolve ${remainingIds.slice(0, 3).join(', ') || 'the main concerns'}. I hold my rating at ${ratingAfter}.`;
  }
  if (remainingIds.length === 0) {
    return `No unresolved blocking findings remain for this seat. I maintain my rating at ${ratingAfter}.`;
  }
  return `Thank you for the reply, though ${remainingIds.slice(0, 3).join(', ')} ${remVerb} unaddressed with verifiable evidence. I hold my rating at ${ratingAfter}.`;
}

function stepForcedScore(score, deltaSteps) {
  const idx = FORCED_SCORES.indexOf(score);
  const baseIdx = idx >= 0 ? idx : (score < 0 ? 2 : 3);
  const nextIdx = Math.max(0, Math.min(FORCED_SCORES.length - 1, baseIdx + deltaSteps));
  return FORCED_SCORES[nextIdx];
}

function splitRebuttalSegments(rebuttalDraft) {
  const raw = String(rebuttalDraft || '').trim();
  if (!raw) return [];
  // Split on Markdown headers, "Reviewer X", "@seat-id", "W1:", "Q1:", or double newlines
  const chunks = raw.split(/\n(?=#{1,4}\s+|(?:To\s+)?Reviewer\s+[A-Za-z0-9_-]+|@[a-z0-9_-]+|(?:Response\s+to\s+)?[WQFC]\d+\s*[:.)-]|\*\*(?:Reviewer|To\s+Reviewer|Response|General|W\d+|Q\d+))/i);
  const segments = [];
  for (const ch of chunks) {
    const trimmed = ch.trim();
    if (!trimmed) continue;
    if (trimmed.length > 1200) {
      const subParas = trimmed.split(/\n\s*\n+/).map((p) => p.trim()).filter(Boolean);
      for (const p of subParas) segments.push(p);
    } else {
      segments.push(trimmed);
    }
  }
  return segments.length > 0 ? segments : [raw];
}

function matchBestRebuttalSegment(concern, segments, opts = {}) {
  if (segments.length === 0) {
    return { segment: '', overlapScore: 0, addressedExplicitly: false };
  }
  const concernTokens = tokenize(`${concern.summary} ${concern.remediation || ''} ${concern.category || ''}`);
  const seatRe = concern.seatId
    ? new RegExp(`(?<![A-Za-z0-9_])${concern.seatId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![A-Za-z0-9_])`, 'i')
    : null;
  const idRe = concern.findingId
    ? new RegExp(`(?<![A-Za-z0-9_])${concern.findingId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![A-Za-z0-9_])`, 'i')
    : null;
  const anchorMatch = concern.anchor && concern.anchor !== '[SEC:1]' ? concern.anchor : null;
  const dedicatedPerSeat = Boolean(opts.dedicatedPerSeat);

  let bestSeg = '';
  let bestScore = -1;
  let addressedExplicitly = false;

  for (const segObj of segments) {
    const seg = typeof segObj === 'string' ? segObj : segObj.text;
    const isSeatThread = typeof segObj === 'object' && Boolean(segObj.fromPerSeat);
    const segTokens = tokenize(seg);
    let overlap = 0;
    for (const t of concernTokens) {
      if (segTokens.has(t)) overlap += 1;
    }
    const tokenRatio = concernTokens.size > 0 ? overlap / Math.min(concernTokens.size, 8) : 0;
    const evidenceBoost = countConcreteEvidenceHits(seg) > 0 && isSeatThread ? 0.16 : 0;
    const explicitHit = Boolean(
      (seatRe && seatRe.test(seg)) ||
      (idRe && idRe.test(seg)) ||
      (anchorMatch && seg.includes(anchorMatch))
    );
    const threadBonus = isSeatThread && dedicatedPerSeat && (overlap > 0 || explicitHit || evidenceBoost > 0) ? 0.25 : 0;
    const totalScore = tokenRatio + (explicitHit ? 0.35 : 0) + threadBonus + evidenceBoost;
    if (totalScore > bestScore) {
      bestScore = totalScore;
      bestSeg = seg;
      addressedExplicitly = explicitHit || tokenRatio >= 0.25 || (isSeatThread && dedicatedPerSeat && evidenceBoost > 0);
    }
  }

  return {
    segment: bestScore >= 0.14 ? bestSeg : '',
    overlapScore: Math.min(1, Math.max(0, bestScore)),
    addressedExplicitly: bestScore >= 0.25 || addressedExplicitly,
  };
}

function evaluateRebuttalResponse(concern, matchInfo) {
  const seg = matchInfo.segment;
  if (!seg) {
    return {
      directness: 0,
      evidenceGrounding: 0,
      toneCalibration: 50,
      scopeHonesty: 30,
      composite: 18,
      status: 'UNADDRESSED',
      barePromiseOnly: false,
      defensiveDetected: false,
      sycophanticDetected: false,
      overclaimDetected: false,
      suggestedWordingUpgrade: buildRebuttalRewriteSuggestion(concern, 'UNADDRESSED'),
    };
  }

  // (a) Directness (0..100)
  const firstSentence = seg.split(/(?<=[.!?])\s+/)[0] || seg;
  const deflectionHits = (seg.match(DEFLECTION_RE) || []).length;
  let directness = Math.round(35 + Math.min(1, matchInfo.overlapScore) * 55);
  if (/^(?:yes|no|we\s+(?:added|ran|measured|proved|revised|narrowed|agree|clarify|confirm)|in\s+(?:table|section|appendix))/i.test(firstSentence.replace(/^(?:#{1,4}\s+|(?:\*\*[^*]+\*\*\s*[:.-]?\s*)|(?:Response\s+to\s+[^:]+:\s*))/i, '').trim())) {
    directness += 10;
  }
  directness -= deflectionHits * 28;
  directness = Math.max(0, Math.min(100, directness));

  // (b) Evidence Grounding (0..100) with anti-number-stuffing co-occurrence check
  const cooc = countCooccurringEvidenceHits(seg, concern);
  const evidenceHits = cooc.stuffingSuspected ? 0 : cooc.topicalHits;
  const promiseHits = (seg.match(BARE_PROMISE_RE) || []).length;
  const barePromiseOnly = promiseHits > 0 && evidenceHits === 0;

  let evidenceGrounding = 20 + Math.min(4, evidenceHits) * 20;
  if (cooc.stuffingSuspected) {
    evidenceGrounding = Math.min(evidenceGrounding, 32);
  }
  if (barePromiseOnly) {
    evidenceGrounding = Math.min(evidenceGrounding, 28);
  } else if (promiseHits > 0 && evidenceHits < 2) {
    evidenceGrounding = Math.max(20, evidenceGrounding - 15);
  }
  evidenceGrounding = Math.max(0, Math.min(100, evidenceGrounding));

  // (c) Tone Calibration (0..100)
  const defensiveHits = (seg.match(DEFENSIVE_TONE_RE) || []).length;
  const sycophanticHits = (seg.match(SYCOPHANTIC_TONE_RE) || []).length;
  let toneCalibration = 95 - defensiveHits * 30 - sycophanticHits * 20;
  toneCalibration = Math.max(10, Math.min(100, toneCalibration));

  // (d) Scope Honesty (0..100)
  const overclaimHits = (seg.match(OVERCLAIM_RE) || []).length;
  const honestScopeHits = (seg.match(HONEST_SCOPE_RE) || []).length;
  let scopeHonesty = 72 + Math.min(2, honestScopeHits) * 14 - overclaimHits * 35;
  scopeHonesty = Math.max(5, Math.min(100, scopeHonesty));

  const composite = Math.round(
    directness * 0.30 +
    evidenceGrounding * 0.35 +
    toneCalibration * 0.15 +
    scopeHonesty * 0.20
  );

  let status = 'PARTIALLY_ADDRESSED';
  if (defensiveHits > 0 && overclaimHits > 0) {
    status = 'BACKFIRED_OVERCLAIM_OR_TONE';
  } else if (defensiveHits >= 2 || overclaimHits >= 2) {
    status = 'BACKFIRED_OVERCLAIM_OR_TONE';
  } else if (directness >= 65 && evidenceGrounding >= 60 && toneCalibration >= 65 && scopeHonesty >= 60 && !barePromiseOnly) {
    status = 'RESOLVED';
  } else if (directness < 35 && evidenceGrounding < 35) {
    status = 'UNADDRESSED';
  }

  return {
    directness,
    evidenceGrounding,
    toneCalibration,
    scopeHonesty,
    composite,
    status,
    barePromiseOnly,
    evidenceStuffingDetected: cooc.stuffingSuspected,
    defensiveDetected: defensiveHits > 0,
    sycophanticDetected: sycophanticHits > 0,
    overclaimDetected: overclaimHits > 0,
    suggestedWordingUpgrade: composite >= 78 && status === 'RESOLVED'
      ? 'Response is direct, evidence-grounded, and well-calibrated; keep concise and highlight exact table/section anchors for the Area Chair.'
      : buildRebuttalRewriteSuggestion(concern, status, { barePromiseOnly, defensiveHits, sycophanticHits, overclaimHits, stuffingSuspected: cooc.stuffingSuspected }),
  };
}

function buildRebuttalRewriteSuggestion(concern, status, flags = {}) {
  const anc = concern.anchor || '[SEC:4]';
  if (status === 'UNADDRESSED') {
    return `Add an explicit point-by-point response for ${concern.seatId || 'the reviewer'} (${concern.findingId || 'concern'} at ${anc}): Sentence 1 answers the objection directly; Sentence 2 presents concrete author-verified numbers, ablations, or proof steps (not a bare camera-ready promise); Sentence 3 states the exact manuscript revision location.`;
  }
  const tips = [];
  if (flags.barePromiseOnly) {
    tips.push('Replace bare "we will add in camera-ready" promises with concrete completed numbers, table rows, or bounded scope narrowing.');
  }
  if (flags.stuffingSuspected) {
    tips.push('Tie concrete numbers, seeds, or tables directly in the same sentence as the specific concern rather than appending unrelated metrics.');
  }
  if (flags.defensiveHits > 0) {
    tips.push('Remove defensive phrasing ("reviewer misunderstood", "already stated"); treat every confusion as an exposition fix and point calmly to the revised text.');
  }
  if (flags.sycophanticHits > 0) {
    tips.push('Cut fawning flattery ("brilliant, meticulous review") and lead Sentence 1 straight with the technical answer and evidence.');
  }
  if (flags.overclaimHits > 0) {
    tips.push('Strip universal overclaims ("universally solves", "zero overhead") and state the exact tested regime and measured overhead.');
  }
  if (tips.length === 0) {
    tips.push(`Lead Sentence 1 with a direct answer to "${String(concern.summary).slice(0, 80)}", attach concrete new metrics or theorem citations, and specify the exact revision at ${anc}.`);
  }
  return tips.join(' ');
}

function adjustVenuePrimaryRating(primaryRating, scoreDelta, venueSpec) {
  const scale = venueSpec?.reviewForm?.primaryRating?.scale;
  if (!Array.isArray(scale) || scale.length === 0 || primaryRating === undefined || primaryRating === null) {
    return primaryRating ?? null;
  }
  const idx = scale.findIndex((v) => String(v) === String(primaryRating));
  if (idx < 0) return primaryRating;
  // Note: letter scales like ['A', 'B', 'C', 'D'] are often descending; numeric scales are ascending
  const isAscending = typeof scale[0] === 'number' && typeof scale[scale.length - 1] === 'number'
    ? scale[scale.length - 1] > scale[0]
    : false;
  const shift = isAscending ? scoreDelta : -scoreDelta;
  const nextIdx = Math.max(0, Math.min(scale.length - 1, idx + shift));
  return scale[nextIdx];
}

function categoryToDimensionKeys(category) {
  const cat = String(category || '').toLowerCase();
  if (cat === 'baseline') return ['baseline_fairness', 'evidence_grounding'];
  if (cat === 'ablation') return ['evidence_grounding', 'statistical_validity'];
  if (cat === 'soundness') return ['methodological_rigor', 'statistical_validity'];
  if (cat === 'reproducibility') return ['reproducibility'];
  if (cat === 'threat_model') return ['methodological_rigor', 'ethics_compliance'];
  if (cat === 'overclaim') return ['limitations_honesty', 'evidence_grounding'];
  if (cat === 'clarity' || cat === 'storytelling') return ['presentation_clarity', 'scope_venue_fit'];
  return ['evidence_grounding'];
}

/**
 * Stress-test an author's rebuttal draft against every sealed reviewer concern and AC decisive
 * weakness, score each response on 4 axes, simulate per-seat score movements, and re-run
 * `evaluateMathGate` from `../council/math-gate.mjs` to forecast decision flips.
 */
export function simulateRebuttal({
  manuscript = null,
  reviewReport = null,
  rebuttalDraft = '',
  globalResponse = '',
  perSeatDrafts = null,
  venueSpec = null,
  model = 'mock/deterministic',
  maxBudgetUsd = 0.2,
  dryRun = false,
} = {}) {
  const seatDraftMap = sanitizePerSeatDrafts(perSeatDrafts);
  const effectiveGlobal = [String(globalResponse || '').trim(), String(rebuttalDraft || '').trim()].filter(Boolean).join('\n\n');
  const seatDraftSections = seatDraftMap
    ? Object.entries(seatDraftMap).map(([sid, txt]) => `### Response to ${sid}\n${txt}`).join('\n\n')
    : '';
  const draftText = [effectiveGlobal, seatDraftSections].filter(Boolean).join('\n\n');
  const draftTokensEst = Math.ceil(draftText.length / 4);
  const estimatedCostUsd = model === 'mock/deterministic' || String(model).startsWith('ollama/')
    ? 0
    : Math.round(((draftTokensEst + 2500) * 0.000003) * 10000) / 10000;

  if (dryRun) {
    return {
      schemaVersion: '1.0.0',
      dryRun: true,
      model,
      estimatedCostUsd,
      maxBudgetUsd,
      withinBudget: estimatedCostUsd <= maxBudgetUsd,
      rebuttalWordCount: (draftText.match(/[A-Za-z]+/g) || []).length,
      message: 'Dry-run preview complete; zero external LLM calls were made.',
    };
  }

  if (estimatedCostUsd > maxBudgetUsd) {
    return {
      schemaVersion: '1.0.0',
      status: 'HALTED_BUDGET_CAP',
      model,
      estimatedCostUsd,
      maxBudgetUsd,
      message: `Estimated rebuttal simulation cost ($${estimatedCostUsd}) exceeds maxBudgetUsd ($${maxBudgetUsd}).`,
    };
  }

  const rawBallots = (
    Array.isArray(reviewReport?.r3FinalBallots) && reviewReport.r3FinalBallots.length > 0
      ? reviewReport.r3FinalBallots
      : Array.isArray(reviewReport?.r1BlindBallots) && reviewReport.r1BlindBallots.length > 0
        ? reviewReport.r1BlindBallots
        : Array.isArray(reviewReport?.ballots)
          ? reviewReport.ballots
          : []
  );

  const globalSegments = splitRebuttalSegments(effectiveGlobal).map((text) => ({ text, fromPerSeat: false }));
  const allSegments = [
    ...globalSegments,
    ...(seatDraftMap
      ? Object.entries(seatDraftMap).flatMap(([sid, txt]) => splitRebuttalSegments(txt).map((text) => ({ text, fromPerSeat: true, seatId: sid })))
      : []),
  ];

  const getSegmentsForSeat = (seatId) => {
    if (seatDraftMap && seatDraftMap[seatId]) {
      const seatOnly = splitRebuttalSegments(seatDraftMap[seatId]).map((text) => ({ text, fromPerSeat: true, seatId }));
      return { segments: [...seatOnly, ...globalSegments], dedicatedPerSeat: true };
    }
    return { segments: allSegments, dedicatedPerSeat: false };
  };

  // 1. Collect EVERY sealed reviewer finding & AC decisive weakness
  const concerns = [];
  for (const b of rawBallots) {
    const findings = Array.isArray(b?.mathGateBallot?.findings) ? b.mathGateBallot.findings : [];
    for (const f of findings) {
      if (f.resolved === true) continue;
      concerns.push({
        source: 'reviewer_finding',
        seatId: b.seatId,
        roleTitle: b.roleTitle || b.seatId,
        findingId: f.id || 'F?',
        severity: f.severity || 'P1',
        category: f.category || 'soundness',
        anchor: f.evidenceAnchor || f.anchor || '[SEC:1]',
        summary: f.summary || '',
        remediation: f.remediation || '',
      });
    }
  }

  const acWeaknesses = Array.isArray(reviewReport?.acMetaReview?.decisiveWeaknesses)
    ? reviewReport.acMetaReview.decisiveWeaknesses
    : [];
  for (let i = 0; i < acWeaknesses.length; i += 1) {
    concerns.push({
      source: 'ac_decisive_weakness',
      seatId: 'area-chair',
      roleTitle: 'Area Chair Meta-Review',
      findingId: `AC-W${i + 1}`,
      severity: 'P1',
      category: 'soundness',
      anchor: '[AC]',
      summary: acWeaknesses[i],
      remediation: reviewReport?.acMetaReview?.whatWouldFlipDecision?.[i] || '',
    });
  }

  // 2. Audit every concern on the 4 axes + empirical winnability classification
  const ballotBySeatId = Object.create(null);
  for (const b of rawBallots) {
    if (b?.seatId && !FORBIDDEN_PROTO_KEYS.has(b.seatId)) {
      ballotBySeatId[b.seatId] = b;
    }
  }

  const concernAudits = concerns.map((c) => {
    const scoped = c.seatId === 'area-chair'
      ? { segments: allSegments, dedicatedPerSeat: false }
      : getSegmentsForSeat(c.seatId);
    const matchInfo = matchBestRebuttalSegment(c, scoped.segments, { dedicatedPerSeat: scoped.dedicatedPerSeat });
    const evalRes = evaluateRebuttalResponse(c, matchInfo);
    const winInfo = classifyObjectionWinnability(c, ballotBySeatId[c.seatId] || null);
    const concernExpectedDelta10pt = evalRes.status === 'BACKFIRED_OVERCLAIM_OR_TONE'
      ? -0.35
      : evalRes.status === 'RESOLVED'
        ? Math.round((0.45 * winInfo.scoreDeltaMultiplier) * 100) / 100
        : evalRes.status === 'PARTIALLY_ADDRESSED'
          ? Math.round((0.18 * winInfo.scoreDeltaMultiplier) * 100) / 100
          : 0;
    return {
      source: c.source,
      seatId: c.seatId,
      findingId: c.findingId,
      severity: c.severity,
      anchor: c.anchor,
      concernSummary: c.summary,
      objectionCategory: winInfo.category,
      winnability: winInfo.tier,
      winnabilityTier: winInfo.tier,
      winnabilityRationale: winInfo.rationale,
      recommendedCounterTactic: winInfo.bestCounterTactic,
      expectedDelta10pt: concernExpectedDelta10pt,
      matchedExcerpt: matchInfo.segment ? matchInfo.segment.slice(0, 220) : '',
      axes: {
        directness: evalRes.directness,
        evidenceGrounding: evalRes.evidenceGrounding,
        toneCalibration: evalRes.toneCalibration,
        scopeHonesty: evalRes.scopeHonesty,
      },
      compositeScore: evalRes.composite,
      resolutionStatus: evalRes.status,
      flags: {
        barePromiseOnly: evalRes.barePromiseOnly,
        evidenceStuffingDetected: Boolean(evalRes.evidenceStuffingDetected),
        defensiveDetected: evalRes.defensiveDetected,
        sycophanticDetected: evalRes.sycophanticDetected,
        overclaimDetected: evalRes.overclaimDetected,
      },
      suggestedWordingUpgrade: evalRes.suggestedWordingUpgrade,
    };
  });

  const barePromiseOnlyCount = concernAudits.filter((a) => a.flags?.barePromiseOnly).length;
  const { tacticBreakdown, detectedMap: globalTacticMap } = analyzeRebuttalTactics(draftText, {
    hasGlobalAndPerSeat: Boolean(effectiveGlobal && seatDraftMap),
    barePromiseOnlyCount,
  });
  const totalTacticDelta10pt = tacticBreakdown.reduce(
    (acc, t) => acc + (t.detected ? t.empiricalDelta10pt : 0),
    0,
  );

  // 3. Simulate per-seat predicted score movements & clone updated ballots for Math Gate re-evaluation
  const beforeGate = rawBallots.length > 0
    ? evaluateMathGate(rawBallots, venueSpec)
    : (reviewReport?.mathGate || null);

  const predictedBallots = [];
  const seatMovements = [];

  for (const b of rawBallots) {
    const cloned = structuredClone(b);
    const mg = cloned.mathGateBallot || {};
    const origScore = typeof mg.overallScore === 'number' && mg.overallScore !== 0 ? mg.overallScore : -1;
    const conf = typeof mg.confidence === 'number' ? mg.confidence : 3;

    const seatAudits = concernAudits.filter((a) => a.seatId === b.seatId);
    const resolvedIds = new Set();
    const remainingBlockers = [];
    let backfireCount = 0;

    for (const a of seatAudits) {
      if (a.resolutionStatus === 'RESOLVED') {
        resolvedIds.add(a.findingId);
      } else {
        if (a.resolutionStatus === 'BACKFIRED_OVERCLAIM_OR_TONE') {
          backfireCount += 1;
        }
        if (a.severity === 'P0' || a.severity === 'P1') {
          remainingBlockers.push(`${a.findingId} (${a.severity} @ ${a.anchor}): ${a.concernSummary}`);
        }
      }
    }

    // Update findings' resolved flags & lift breached 0 dimensions only when evidence-grounded
    if (Array.isArray(mg.findings)) {
      for (const f of mg.findings) {
        if (resolvedIds.has(f.id)) {
          f.resolved = true;
          const dimKeys = categoryToDimensionKeys(f.category);
          if (mg.dimensions) {
            for (const dk of dimKeys) {
              if (typeof mg.dimensions[dk] === 'number' && mg.dimensions[dk] < 2) {
                mg.dimensions[dk] = Math.min(3, mg.dimensions[dk] + 1);
              }
            }
          }
        }
      }
    }

    // Check flipIf satisfaction
    const scopedForFlip = getSegmentsForSeat(b.seatId);
    const flipIfMatch = mg.flipIf ? matchBestRebuttalSegment({ summary: mg.flipIf, seatId: b.seatId }, scopedForFlip.segments, { dedicatedPerSeat: scopedForFlip.dedicatedPerSeat }) : null;
    const flipIfEval = flipIfMatch ? evaluateRebuttalResponse({ summary: mg.flipIf || '' }, flipIfMatch) : null;
    const flipIfSatisfied = Boolean(flipIfEval && flipIfEval.status === 'RESOLVED');

    // Compute realistic score step movement along forced stance {-3,-2,-1,+1,+2,+3}
    const p0p1Audits = seatAudits.filter((a) => a.severity === 'P0' || a.severity === 'P1');
    const resolvedP0P1 = p0p1Audits.filter((a) => a.resolutionStatus === 'RESOLVED').length;
    const allP0P1Resolved = p0p1Audits.length > 0 && resolvedP0P1 === p0p1Audits.length;

    let stepDelta = 0;
    let rationale = '';

    if (backfireCount > 0) {
      stepDelta = origScore > -3 ? -1 : 0;
      rationale = 'Defensive or overclaiming rebuttal tone alienated this reviewer and failed to resolve core concerns.';
    } else if (allP0P1Resolved && (flipIfSatisfied || conf <= 3)) {
      stepDelta = origScore <= -2 ? 2 : 1;
      rationale = `All blocking P0/P1 concerns (${resolvedP0P1}/${p0p1Audits.length}) resolved with concrete evidence${flipIfSatisfied ? ' and flipIf condition satisfied' : ''}.`;
    } else if (allP0P1Resolved) {
      stepDelta = 1;
      rationale = `All P0/P1 concerns resolved with grounded evidence; high confidence (${conf}/5) tempers movement to +1 tier.`;
    } else if (resolvedP0P1 > 0 && remainingBlockers.length > 0) {
      stepDelta = origScore <= -2 ? 1 : 0;
      rationale = `Partial progress (${resolvedP0P1}/${p0p1Audits.length} P0/P1 resolved), but ${remainingBlockers.length} blocking concern(s) remain unresolved and still cap this seat.`;
    } else if (seatAudits.length === 0 && draftText.trim().length > 80) {
      stepDelta = 0;
      rationale = 'Seat had no unresolved defects; score remains steady.';
    } else {
      stepDelta = 0;
      rationale = 'Core objections remain unaddressed or backed only by bare camera-ready promises; score holds unchanged.';
    }

    const predictedScore = stepForcedScore(origScore, stepDelta);
    mg.overallScore = predictedScore;

    const beforeVenueRating = b.venueNative?.primaryRating ?? null;
    const predictedVenueRating = adjustVenuePrimaryRating(beforeVenueRating, stepDelta, venueSpec);
    if (cloned.venueNative && predictedVenueRating !== null) {
      cloned.venueNative.primaryRating = predictedVenueRating;
    }

    const remainingIds = seatAudits.filter((a) => a.resolutionStatus !== 'RESOLVED').map((a) => a.findingId);
    const barePromiseFound = seatAudits.some((a) => a.flags?.barePromiseOnly);

    // Empirical archetype responsiveness, confidence inertia & expected 10-pt score delta (ICLR 2018-2024)
    const archetype = resolveSeatArchetype(b);
    const archStats = ARCHETYPE_EMPIRICAL[archetype] || ARCHETYPE_EMPIRICAL.baseline_evaluation_skeptic;
    const inertiaMult = CONFIDENCE_INERTIA[conf] ?? 1.0;
    const seatDraftSlice = seatDraftMap && seatDraftMap[b.seatId]
      ? `${seatDraftMap[b.seatId]}\n${effectiveGlobal}`
      : draftText;
    const { tacticBreakdown: seatTacticList } = analyzeRebuttalTactics(seatDraftSlice, {
      hasGlobalAndPerSeat: Boolean(effectiveGlobal && seatDraftMap && seatDraftMap[b.seatId]),
      barePromiseOnlyCount: barePromiseFound ? 1 : 0,
    });
    const tacticsDetected = seatTacticList.filter((t) => t.detected && !t.isNegative).map((t) => t.id);
    const seatTacticDelta = seatTacticList.reduce((acc, t) => acc + (t.detected ? t.empiricalDelta10pt : 0), 0);

    const hasStructuralUnwinnable = seatAudits.some((a) => a.winnabilityTier === 'LOW_WINNABLE_STRUCTURAL');
    const seatWinnabilityTier = hasStructuralUnwinnable
      ? 'LOW_WINNABLE_STRUCTURAL'
      : seatAudits.every((a) => a.winnabilityTier === 'HIGH_WINNABLE') && seatAudits.length > 0
        ? 'HIGH_WINNABLE'
        : 'MODERATE_WINNABLE';
    const seatWinMult = seatWinnabilityTier === 'LOW_WINNABLE_STRUCTURAL'
      ? 0.72
      : seatWinnabilityTier === 'HIGH_WINNABLE'
        ? 1.2
        : 1.0;
    const unwinnableAudit = seatAudits.find((a) => a.winnabilityTier === 'LOW_WINNABLE_STRUCTURAL') || null;

    let seatExpectedDelta10pt = 0;
    if (backfireCount > 0) {
      seatExpectedDelta10pt = Math.max(-1.5, -0.45 * backfireCount + Math.min(0, seatTacticDelta));
    } else if (origScore < 0) {
      const resolutionFraction = seatAudits.length > 0 ? resolvedIds.size / seatAudits.length : 0;
      const baseExpected = archStats.unconditionalDelta10pt * inertiaMult * seatWinMult;
      const evidenceBoost = resolutionFraction * (archStats.conditionalDeltaIfRaised10pt * 0.55) * seatWinMult;
      const flipBonus = flipIfSatisfied ? 0.25 : 0;
      const headroomCap = Math.max(0, 10 - forcedScoreToRating10(origScore));
      seatExpectedDelta10pt = Math.max(
        -1.0,
        Math.min(3.0, headroomCap, baseExpected * 0.65 + evidenceBoost + flipBonus + seatTacticDelta),
      );
      if (barePromiseFound && resolvedIds.size === 0) {
        seatExpectedDelta10pt = Math.min(seatExpectedDelta10pt, 0.08);
      }
    } else {
      // Positive seat holds or slightly nudges up on strong evidence
      seatExpectedDelta10pt = backfireCount > 0 ? -0.3 : Math.min(0.25, Math.max(0, seatTacticDelta * 0.25));
    }
    seatExpectedDelta10pt = Math.round(seatExpectedDelta10pt * 100) / 100;
    const seatExpectedForcedDelta = Math.round((seatExpectedDelta10pt * 0.55) * 100) / 100;
    const engagementRisk = archetype === 'brief_generic_low_effort' || archStats.ghostingRate >= 0.78
      ? 'HIGH'
      : archStats.ghostingRate >= 0.56
        ? 'MODERATE'
        : 'LOW';

    const simulatedReply = buildSimulatedReply({
      resolvedIds: [...resolvedIds],
      remainingIds,
      stepDelta,
      beforeNativeRating: beforeVenueRating,
      afterNativeRating: predictedVenueRating,
      origScore,
      predictedScore,
      backfireCount,
      barePromiseFound,
    });

    predictedBallots.push(cloned);
    seatMovements.push({
      seatId: b.seatId,
      roleTitle: b.roleTitle || b.seatId,
      archetype,
      confidence: conf,
      flipIf: String(mg.flipIf || ''),
      beforeScore: origScore,
      predictedAfterScore: predictedScore,
      scoreStepsMoved: stepDelta,
      expectedScoreDelta: seatExpectedForcedDelta,
      expectedNativeDelta: seatExpectedDelta10pt,
      expectedScoreDelta10pt: seatExpectedDelta10pt,
      conditionalDeltaIfRaised10pt: archStats.conditionalDeltaIfRaised10pt,
      winnability: seatWinnabilityTier === 'LOW_WINNABLE_STRUCTURAL'
        ? 'HARD_TO_FLIP'
        : seatWinnabilityTier === 'HIGH_WINNABLE'
          ? 'WINNABLE'
          : 'BORDERLINE',
      winnabilityTier: seatWinnabilityTier,
      unwinnableReason: unwinnableAudit ? unwinnableAudit.winnabilityRationale : null,
      tacticsDetected,
      engagementRisk,
      ghostingRate: archStats.ghostingRate,
      beforeVenueRating,
      predictedVenueRating,
      beforeNativeRating: beforeVenueRating,
      afterNativeRating: predictedVenueRating,
      resolvedCount: resolvedIds.size,
      totalConcerns: seatAudits.length,
      simulatedReply,
      rationale,
      resolvedFindings: [...resolvedIds],
      remainingBlockers,
    });
  }

  // 4. Re-run un-overridable evaluateMathGate on predicted ballots
  const predictedAfterGate = predictedBallots.length > 0
    ? evaluateMathGate(predictedBallots, venueSpec)
    : beforeGate;

  const beforeRank = VERDICT_RANK[beforeGate?.verdict] ?? 0;
  const afterRank = VERDICT_RANK[predictedAfterGate?.verdict] ?? 0;
  const decisionFlipped = Boolean(beforeGate && predictedAfterGate && afterRank > beforeRank);

  // 5. Aggregate 4-axis rebuttal scores & remaining veto blockers
  const avgAxis = (key) => (
    concernAudits.length > 0
      ? Math.round(concernAudits.reduce((acc, a) => acc + a.axes[key], 0) / concernAudits.length)
      : 0
  );
  const overallRebuttalScores = {
    directness: avgAxis('directness'),
    evidenceGrounding: avgAxis('evidenceGrounding'),
    toneCalibration: avgAxis('toneCalibration'),
    scopeHonesty: avgAxis('scopeHonesty'),
    composite: concernAudits.length > 0
      ? Math.round(concernAudits.reduce((acc, a) => acc + a.compositeScore, 0) / concernAudits.length)
      : 0,
  };

  const remainingVetoBlockers = [];
  if (predictedAfterGate?.highConfidenceRejectVeto) {
    remainingVetoBlockers.push('HIGH_CONFIDENCE_REJECT_VETO still active on at least one seat (score <= -2, confidence >= 4, unresolved P0/P1).');
  }
  if (typeof predictedAfterGate?.globalDMin === 'number' && predictedAfterGate.globalDMin < 1) {
    remainingVetoBlockers.push(`CHARTER_WEAKEST_LINK_FLOOR breached (global D_min = ${predictedAfterGate.globalDMin} < 1).`);
  }
  for (const br of predictedAfterGate?.blockReasons || []) {
    if (!remainingVetoBlockers.includes(br)) remainingVetoBlockers.push(br);
  }
  for (const sm of seatMovements) {
    for (const rb of sm.remainingBlockers) {
      remainingVetoBlockers.push(`[${sm.seatId}] ${rb}`);
    }
  }

  // Empirical ICLR PreM1 logistic acceptance probability + expected panel score delta
  const rebuttalWordCount = (draftText.match(/[A-Za-z]+/g) || []).length;
  const lengthSweetSpotStatus = rebuttalWordCount < REBUTTAL_EMPIRICAL_CALIBRATION.lengthSweetSpot.tooShortBelow
    ? 'TOO_SHORT'
    : rebuttalWordCount < REBUTTAL_EMPIRICAL_CALIBRATION.lengthSweetSpot.optimalMin
      ? 'COMPACT'
      : rebuttalWordCount <= REBUTTAL_EMPIRICAL_CALIBRATION.lengthSweetSpot.optimalMax
        ? 'OPTIMAL'
        : rebuttalWordCount <= REBUTTAL_EMPIRICAL_CALIBRATION.lengthSweetSpot.diminishingReturnsAbove
          ? 'THOROUGH'
          : 'VERBOSE_DIMINISHING_RETURNS';

  const expectedScoreDelta10pt = seatMovements.length > 0
    ? Math.round((seatMovements.reduce((acc, s) => acc + s.expectedScoreDelta10pt, 0) / seatMovements.length) * 100) / 100
    : 0;
  const expectedScoreDelta = seatMovements.length > 0
    ? Math.round((seatMovements.reduce((acc, s) => acc + s.expectedScoreDelta, 0) / seatMovements.length) * 100) / 100
    : 0;
  const deltaLow10pt = Math.round(Math.max(-1.5, expectedScoreDelta10pt - 0.35) * 100) / 100;
  const deltaHigh10pt = Math.round(Math.min(3.0, expectedScoreDelta10pt + 0.55) * 100) / 100;

  const primaryScale = venueSpec?.reviewForm?.primaryRating?.scale;
  const isEvenZeroScale = Array.isArray(primaryScale)
    && primaryScale.includes(0)
    && primaryScale.includes(2)
    && !primaryScale.includes(1);
  const evenToOddAligned = (r) => {
    if (!isEvenZeroScale) return r;
    if (r <= 0) return 1;
    if (r === 2) return 3;
    if (r === 4) return 5;
    return r;
  };
  const initRatings10 = rawBallots.map((b) => {
    const rawVal = b?.venueNative?.primaryRating;
    if (rawVal !== null && rawVal !== undefined && rawVal !== '') {
      const rawNum = Number(rawVal);
      // Supports both odd {1,3,5,6,8,10} and ICLR 2026 even {0,2,4,6,8,10} where 0 is a valid Strong Reject
      if (Number.isFinite(rawNum) && rawNum >= 0 && rawNum <= 10) return evenToOddAligned(rawNum);
    }
    return forcedScoreToRating10(b?.mathGateBallot?.overallScore ?? -1);
  });
  const initMean10 = initRatings10.length > 0
    ? initRatings10.reduce((a, x) => a + x, 0) / initRatings10.length
    : 5.0;
  const initMin10 = initRatings10.length > 0 ? Math.min(...initRatings10) : 5.0;
  const initMax10 = initRatings10.length > 0 ? Math.max(...initRatings10) : 5.0;
  const initSpread10 = initMax10 - initMin10;
  const meanConf = rawBallots.length > 0
    ? rawBallots.reduce((a, b) => a + (Number(b?.mathGateBallot?.confidence) || 3), 0) / rawBallots.length
    : 3.5;

  const C = REBUTTAL_EMPIRICAL_CALIBRATION.preM1Coefs;
  const baseLogit = REBUTTAL_EMPIRICAL_CALIBRATION.preM1Intercept
    + C.init_mean * initMean10
    + C.init_spread * initSpread10
    + C.init_min * initMin10
    + C.init_max * initMax10
    + C.mean_conf * meanConf
    + C.n_reviews * Math.min(6, Math.max(1, rawBallots.length));
  const beforeAcceptProb = Math.round(sigmoid(baseLogit) * 1000) / 1000;

  const afterMean10 = Math.max(0, Math.min(10, initMean10 + expectedScoreDelta10pt));
  const afterMin10 = Math.max(0, Math.min(10, initMin10 + Math.max(0, expectedScoreDelta10pt * 1.4)));
  const afterSpread10 = Math.max(0, initMax10 - afterMin10);
  let tacticLogitShift = C.log_author_words * Math.log(1 + rebuttalWordCount);
  for (const [tid, detected] of Object.entries(globalTacticMap)) {
    if (detected && typeof C[tid] === 'number') {
      tacticLogitShift += C[tid];
    }
  }
  const afterLogit = REBUTTAL_EMPIRICAL_CALIBRATION.preM1Intercept
    + C.init_mean * afterMean10
    + C.init_spread * afterSpread10
    + C.init_min * afterMin10
    + C.init_max * initMax10
    + C.mean_conf * meanConf
    + C.n_reviews * Math.min(6, Math.max(1, rawBallots.length))
    + tacticLogitShift;
  let afterAcceptProb = sigmoid(afterLogit);
  // Apply hard Math Gate veto penalty when blocking defects still remain unresolved
  if (remainingVetoBlockers.length > 0 && !decisionFlipped) {
    afterAcceptProb = Math.min(afterAcceptProb, 0.42);
  }
  if (concernAudits.some((a) => a.resolutionStatus === 'BACKFIRED_OVERCLAIM_OR_TONE')) {
    afterAcceptProb = Math.min(afterAcceptProb, 0.20);
  }
  afterAcceptProb = Math.round(Math.max(0.01, Math.min(0.95, afterAcceptProb)) * 1000) / 1000;

  // Calibrated flipProbability (grounded in empirical PreM1 acceptance posterior + Math Gate resolution)
  let flipProbability;
  if (decisionFlipped && remainingVetoBlockers.length === 0) {
    flipProbability = Math.max(afterAcceptProb, Math.min(0.88, 0.42 + afterAcceptProb * 0.46 + (overallRebuttalScores.composite / 100) * 0.12));
  } else if (decisionFlipped) {
    flipProbability = Math.max(afterAcceptProb * 0.85, Math.min(0.68, 0.30 + afterAcceptProb * 0.35));
  } else if (afterRank === beforeRank && beforeRank >= 2) {
    flipProbability = Math.min(0.85, Math.max(afterAcceptProb, 0.45));
  } else {
    flipProbability = Math.max(0.03, Math.min(0.42, afterAcceptProb));
  }
  flipProbability = Math.round(flipProbability * 100) / 100;
  const conditionalAcceptLiftPct = Math.round(((afterAcceptProb - beforeAcceptProb) * 100) * 10) / 10;

  const winnableCount = concernAudits.filter((a) => a.winnabilityTier === 'HIGH_WINNABLE').length;
  const moderateCount = concernAudits.filter((a) => a.winnabilityTier === 'MODERATE_WINNABLE').length;
  const unwinnableCount = concernAudits.filter((a) => a.winnabilityTier === 'LOW_WINNABLE_STRUCTURAL').length;
  const unwinnableFlags = concernAudits
    .filter((a) => a.winnabilityTier === 'LOW_WINNABLE_STRUCTURAL')
    .map((a) => `[${a.seatId} ${a.findingId}] ${a.objectionCategory}: ${a.winnabilityRationale}`);
  const overallWinnability = unwinnableCount > 0 && winnableCount === 0
    ? 'HARD_TO_FLIP'
    : (unwinnableCount > 0 || remainingVetoBlockers.length > 0)
      ? 'BORDERLINE'
      : 'WINNABLE';

  const winnabilitySummary = {
    winnableCount,
    moderateCount,
    unwinnableCount,
    winnabilityRatio: concernAudits.length > 0
      ? Math.round(((winnableCount + moderateCount * 0.5) / concernAudits.length) * 100) / 100
      : 1,
    acMetaSummaryDetected: Boolean(globalTacticMap.direct_ac_or_general_summary),
    rebuttalWordCount,
    lengthSweetSpotStatus,
    totalEmpiricalTacticDelta10pt: Math.round(totalTacticDelta10pt * 100) / 100,
  };

  const highLeverageNextSteps = concernAudits
    .filter((a) => a.resolutionStatus !== 'RESOLVED')
    .sort((a, b) => (a.severity === 'P0' ? -1 : b.severity === 'P0' ? 1 : a.compositeScore - b.compositeScore))
    .slice(0, 5)
    .map((a) => `[${a.seatId} ${a.findingId} (${a.severity}, ${a.winnabilityTier})] ${a.suggestedWordingUpgrade}`);

  return {
    schemaVersion: '1.0.0',
    venueId: venueSpec?.id || reviewReport?.venue?.id || null,
    venueName: venueSpec?.name || reviewReport?.venue?.name || 'Target Venue',
    model,
    manuscriptProvided: Boolean(manuscript),
    estimatedCostUsd,
    decisionFlipped,
    flipProbability,
    expectedScoreDelta,
    expectedNativeDelta: expectedScoreDelta10pt,
    expectedScoreDelta10pt,
    expectedDeltaRange: [deltaLow10pt, deltaHigh10pt],
    expectedScoreDeltaRange10pt: [deltaLow10pt, deltaHigh10pt],
    beforeAcceptProb,
    afterAcceptProb,
    conditionalAcceptLiftPct,
    winnability: overallWinnability,
    winnabilitySummary,
    tacticBreakdown,
    tacticAudit: tacticBreakdown,
    unwinnableFlags,
    empiricalCalibration: {
      source: REBUTTAL_EMPIRICAL_CALIBRATION.source,
      version: REBUTTAL_EMPIRICAL_CALIBRATION.version,
      devPapers: REBUTTAL_EMPIRICAL_CALIBRATION.devPapers,
      valPapers: REBUTTAL_EMPIRICAL_CALIBRATION.valPapers,
      activeThreads: REBUTTAL_EMPIRICAL_CALIBRATION.activeThreads,
    },
    beforeDecision: beforeGate
      ? {
        verdict: beforeGate.verdict,
        venueNativeDecision: beforeGate.venueNativeDecision || null,
        meanEffectiveScore: beforeGate.meanEffectiveScore ?? null,
        globalDMin: beforeGate.globalDMin ?? null,
      }
      : null,
    predictedAfterDecision: predictedAfterGate
      ? {
        verdict: predictedAfterGate.verdict,
        venueNativeDecision: predictedAfterGate.venueNativeDecision || null,
        meanEffectiveScore: predictedAfterGate.meanEffectiveScore ?? null,
        globalDMin: predictedAfterGate.globalDMin ?? null,
      }
      : null,
    overallRebuttalScores,
    seatMovements,
    seatSimulations: seatMovements.map((s) => ({ ...s })),
    concernAudits,
    remainingVetoBlockers,
    highLeverageNextSteps,
    predictedMathGate: predictedAfterGate,
  };
}
