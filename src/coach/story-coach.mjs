import { resolveBaselineSubfield } from './deai-protocol.mjs';
import { stripLatexForProse } from './deai-scanner.mjs';

const SUBFIELD_RHETORICAL_PROFILES = Object.freeze({
  ai_ml: {
    label: 'AI / Machine Learning',
    preferredOpenings: ['problem_gap_hook', 'direct_contribution_we', 'neutral_domain_setup'],
    signatureRe: /\b(?:gradient|backprop|loss\s+function|generalization|ablation|hyperparameter|epoch|batch\s+size|multi[- ]seed|variance|error\s+bar|representation|transformer|diffusion|reinforcement\s+learning|convergence|regret|benchmark|pretrain|fine[- ]tun)\b/gi,
    mustHaveChecks: [
      { id: 'ml_ablations', label: 'Controlled component ablations', re: /\b(?:ablation|ablat(?:e|ed|ing)|without\s+the\s+[a-z]+\s+(?:module|loss|term|branch)|component\s+analysis)\b/i },
      { id: 'ml_variance', label: 'Multi-seed variance / error bars', re: /\b(?:\d+\s*(?:random\s+)?seeds?|std\.?|standard\s+deviation|confidence\s+interval|error\s+bars?|±|\\pm|\+\/-)\b/i },
      { id: 'ml_compute_fairness', label: 'Compute / parameter parity', re: /\b(?:flops?|parameters?|vram|gpu\s+hours?|wall[- ]clock|compute\s+budget|training\s+time|inference\s+latency|same\s+backbone|fair\s+comparison)\b/i },
    ],
  },
  cv: {
    label: 'Computer Vision',
    preferredOpenings: ['direct_contribution_we', 'problem_gap_hook', 'neutral_domain_setup'],
    signatureRe: /\b(?:pixel|image|video|3d|point\s+cloud|detection|segmentation|diffusion|rendering|nerf|gaussian\s+splatting|backbone|resolution|fps|mAP|IoU|PSNR|SSIM|FID|qualitative|visual|teaser)\b/gi,
    mustHaveChecks: [
      { id: 'cv_qualitative', label: 'Qualitative visual comparisons and failure cases', re: /\b(?:qualitative|visual\s+comparison|failure\s+case|artifact|figure\s+1|teaser|fig\.?\s*1)\b/i },
      { id: 'cv_efficiency', label: 'Runtime / FLOPs / resolution parity', re: /\b(?:fps|flops?|resolution|backbone|pretrain(?:ed|ing)|latency|vram|parameters?)\b/i },
    ],
  },
  nlp: {
    label: 'Natural Language Processing',
    preferredOpenings: ['neutral_domain_setup', 'problem_gap_hook'],
    signatureRe: /\b(?:language\s+model|llm|token|prompt|corpus|syntax|semantic|translation|summarization|qa|bleu|rouge|perplexity|hallucination|annotator|inter[- ]annotator|krippendorff|cohen'?s\s+kappa|error\s+analysis|multilingual|contamination)\b/gi,
    mustHaveChecks: [
      { id: 'nlp_error_analysis', label: 'Linguistic error analysis or human validation', re: /\b(?:error\s+analysis|case\s+stud(?:y|ies)|human\s+eval(?:uation)?|annotator|agreement|kappa|typolog|failure\s+categor)\b/i },
      { id: 'nlp_limitations_ethics', label: 'Dedicated Limitations and Ethics scope', re: /\b(?:limitations?|ethical\s+considerations?|ethics|contamination|prompt\s+sensitivity|statistical\s+significance|bootstrap|paired\s+t[- ]test)\b/i },
    ],
  },
  systems: {
    label: 'Systems, Networking & Architecture',
    preferredOpenings: ['problem_gap_hook', 'system_artifact_named', 'direct_contribution_we'],
    signatureRe: /\b(?:kernel|os|scheduler|cache|memory\s+hierarchy|nvme|ssd|rdma|nic|ebpf|container|microservice|throughput|tail\s+latency|p99|p95|workload|production\s+trace|fault\s+tolerance|consensus|replication|lock[- ]free|hardware|asic|fpga|cpu|gpu\s+cluster|iops|bandwidth|syscall)\b/gi,
    mustHaveChecks: [
      { id: 'sys_real_workloads', label: 'Real-world applications or production traces (not microbenchmarks only)', re: /\b(?:production\s+trace|real[- ]world\s+(?:workload|application|deployment|trace)|end[- ]to[- ]end|ycsb|spec|redis|rocksdb|memcached|nginx|spark|postgresql|linux\s+kernel|cluster\s+trace|datacenter)\b/i },
      { id: 'sys_tail_overhead', label: 'Tail latency (p95/p99), resource cost, and overhead breakdown', re: /\b(?:p99|p95|tail\s+latency|throughput|cpu\s+overhead|memory\s+overhead|energy|power|area|breakdown|bottleneck|scalability)\b/i },
    ],
  },
  security: {
    label: 'Security & Privacy',
    preferredOpenings: ['problem_gap_hook', 'neutral_domain_setup'],
    signatureRe: /\b(?:adversary|attacker|threat\s+model|vulnerability|exploit|side[- ]channel|cryptograph|zero[- ]knowledge|differential\s+privacy|authentication|sandbox|privilege\s+escalation|malware|fuzzing|attestation|disclosure|trust\s+boundary|enclave|sgx|tls|cipher)\b/gi,
    mustHaveChecks: [
      { id: 'sec_threat_model', label: 'Explicit formal Threat Model and trust boundaries', re: /\b(?:threat\s+model|adversary\s+model|attacker\s+(?:capabilit|goal|model)|trust\s+boundar|out[- ]of[- ]scope\s+attack)\b/i },
      { id: 'sec_adaptive_ethics', label: 'Adaptive attacker evaluation and responsible disclosure / ethics', re: /\b(?:adaptive\s+attack(?:er)?|responsible\s+disclosure|coordinated\s+disclosure|ethics|irb|non[- ]harm|false\s+positive|false\s+negative|evasion)\b/i },
    ],
  },
  se_pl: {
    label: 'Software Engineering & Programming Languages',
    preferredOpenings: ['system_artifact_named', 'neutral_domain_setup', 'problem_gap_hook'],
    signatureRe: /\b(?:compiler|type\s+system|static\s+analysis|program\s+verification|soundness|completeness|semantics|smt|symbolic\s+execution|fuzzing|test\s+suite|refactoring|bug\s+fix|pull\s+request|developer|repository|threats?\s+to\s+validity|coq|isabelle|lean|ast|bytecode|llvm)\b/gi,
    mustHaveChecks: [
      { id: 'sepl_running_example', label: 'Motivating code example or formal operational semantics', re: /\b(?:motivating\s+example|running\s+example|listing\s+\d+|operational\s+semantics|type\s+rules?|inference\s+rules?|soundness\s+theorem|real[- ]world\s+(?:projects?|repositories|bugs?))\b/i },
      { id: 'sepl_threats_artifact', label: 'Threats to Validity / proof mechanization / replication package', re: /\b(?:threats?\s+to\s+validity|internal\s+validity|external\s+validity|replication\s+package|mechanized\s+proof|artifact|coq|lean|isabelle)\b/i },
    ],
  },
  db_dm_ir: {
    label: 'Databases, Data Mining & Information Retrieval',
    preferredOpenings: ['direct_contribution_we', 'problem_gap_hook', 'neutral_domain_setup'],
    signatureRe: /\b(?:query\s+optimi|index(?:ing)?|b[- ]?tree|lsm|sql|transaction|oltp|olap|concurrency\s+control|mvcc|join|storage\s+engine|tpc[- ]?[ch]|ycsb|bm25|ndcg|mrr|beir|trec|retrieval|ranking|graph\s+mining|anomaly\s+detection|streaming)\b/gi,
    mustHaveChecks: [
      { id: 'dbir_standard_bench', label: 'Standard community benchmarks (TPC-C/H, YCSB, BEIR, TREC, etc.)', re: /\b(?:tpc[- ]?[ch]|ycsb|ssb|job|imdb|beir|trec|ms\s+marco|ogb|bm25|postgresql|rocksdb|duckdb|clickhouse)\b/i },
      { id: 'dbir_skew_updates', label: 'Skew, update workload, or latency/recall trade-off analysis', re: /\b(?:skew|zipf|update|insert|throughput|latency|recall@|ndcg|buffer\s+pool|memory\s+footprint|scalability)\b/i },
    ],
  },
  hci_graphics: {
    label: 'HCI & Computer Graphics',
    preferredOpenings: ['direct_contribution_we', 'neutral_domain_setup', 'problem_gap_hook'],
    signatureRe: /\b(?:participant|interview|user\s+study|usability|accessibility|design\s+implication|qualitative|thematic\s+analysis|irb|co[- ]design|workflow|stakeholder|shader|ray\s+tracing|mesh|rendering|fluid\s+simulation|frame\s+rate|perceptual|visualization)\b/gi,
    mustHaveChecks: [
      { id: 'hci_eval_fit', label: 'User study / IRB / perceptual or interactive artifact evaluation', re: /\b(?:participants?|n\s*=\s*\d+|irb|ethics|interviews?|usability|perceptual\s+study|frame\s+rate|interactive|design\s+implications?|contribution\s+type)\b/i },
    ],
  },
  theory: {
    label: 'Theoretical Computer Science',
    preferredOpenings: ['direct_contribution_we', 'formal_definition_context', 'problem_gap_hook'],
    signatureRe: /\b(?:theorem|lemma|corollary|proposition|proof|lower\s+bound|upper\s+bound|np[- ]hard|np[- ]complete|polynomial[- ]time|sublinear|approximation\s+ratio|asymptotic|oracle|query\s+complexity|tight\s+bound|reduction|combinatorial|randomized\s+algorithm|streaming\s+algorithm)\b/gi,
    mustHaveChecks: [
      { id: 'theory_overview', label: 'Self-contained Technical Overview explaining proof intuition and barrier breaking', re: /\b(?:technical\s+overview|proof\s+overview|proof\s+sketch|proof\s+idea|key\s+technique|barrier|main\s+theorem|theorem\s+1)\b/i },
      { id: 'theory_formal_bounds', label: 'Crisp formal bounds and theorem statements', re: /\b(?:theorem|lemma|proof|O\(|\\Omega\(|\\Theta\(|lower\s+bound|upper\s+bound|polylog|polynomial)\b/i },
    ],
  },
  robotics: {
    label: 'Robotics',
    preferredOpenings: ['direct_contribution_we', 'problem_gap_hook', 'neutral_domain_setup'],
    signatureRe: /\b(?:robot|manipulation|locomotion|gripper|actuator|sim[- ]to[- ]real|real[- ]world\s+robot|hardware\s+experiment|trajectory|kinematics|dynamics|quadruped|arm|franka|ur5|lidar|slam|control\s+policy|teleoperation|success\s+rate|episode|contact[- ]rich)\b/gi,
    mustHaveChecks: [
      { id: 'robo_hardware', label: 'Real-world physical robot hardware validation across multiple trials', re: /\b(?:real[- ]world\s+(?:robot|hardware|deployment|trial|experiment)|physical\s+robot|franka|ur5|unitree|spot|drone|quadrotor|hardware\s+eval|sim[- ]to[- ]real|trials?|episodes?)\b/i },
      { id: 'robo_failure_safety', label: 'Physical failure modes, safety limits, and control frequency/latency', re: /\b(?:failure\s+(?:mode|case)|safety|control\s+frequency|hz|real[- ]time|collision|contact|sim[- ]to[- ]real\s+gap|limitation)\b/i },
    ],
  },
});

// Empirical opening-move calibration across 9-year stratified ICLR 2018-2026 decided submissions
// (n=33,264 decided papers across 43,360 zero-overlap strat_dev + strat_val papers; zero Test leakage).
const OPENING_MOVE_EMPIRICAL = Object.freeze({
  direct_contribution_we: Object.freeze({ devAcceptLift: 1.05, valAcceptLift: 1.08, valOralSpotLift: 1.23, note: 'Top-performing opening across 9-year ICLR 2018-2026 (+8% Val accept lift, +23% Val Oral/Spotlight lift).' }),
  problem_gap_hook: Object.freeze({ devAcceptLift: 1.01, valAcceptLift: 1.01, valOralSpotLift: 0.97, note: 'Solid opening when grounded in a specific failure case and quantified stakes.' }),
  neutral_domain_setup: Object.freeze({ devAcceptLift: 0.99, valAcceptLift: 0.97, valOralSpotLift: 1.02, note: 'Baseline neutral setup; tighten sentence 1 toward concrete technical stakes.' }),
  broad_background_trend: Object.freeze({ devAcceptLift: 1.01, valAcceptLift: 1.07, valOralSpotLift: 0.57, note: 'Macro trend openings ("In recent years...") suffer a -9% Dev / -43% Val Oral/Spotlight penalty (0.566x).' }),
  system_artifact_named: Object.freeze({ devAcceptLift: 0.97, valAcceptLift: 0.94, valOralSpotLift: 1.33, note: 'Strong Oral/Spotlight signal (+33% Val OS/P lift) for systems/SE artifacts; pair immediately with the concrete bottleneck solved.' }),
  formal_definition_context: Object.freeze({ devAcceptLift: 1.13, valAcceptLift: 1.27, valOralSpotLift: 1.00, note: 'Effective for theory papers (+27% Val accept lift) when paired with crisp main theorem bounds.' }),
});

const ORAL_SPOTLIGHT_TIER_THRESHOLDS = Object.freeze({
  ORAL_SPOTLIGHT_CONTENDER: 80,
  POSTER_COMPETITIVE: 60,
  BORDERLINE_RISK: 42,
});

// Negation guards prevent false credit on "we do not include ablations" or "limitations are left for future work"
const NEGATED_ABLATION_RE = /\b(?:no|not|without|lack(?:s|ing)?|omit(?:s|ted|ting)?|skip(?:s|ped|ping)?|defer(?:s|red|ring)?)\s+(?:\w+\s+){0,3}ablation/i;
const POSITIVE_ABLATION_RE = /\b(?:ablation|ablat(?:e|ed|ing)|component\s+analysis|w\/o\s+|without\s+the\s+[a-z]+\s+(?:module|loss|term|branch))\b/i;
const NEGATED_LIMITATION_ONLY_RE = /\b(?:limitations?\s+(?:are|is)\s+(?:left|deferred)\s+(?:for|to)\s+future\s+work|we\s+do\s+not\s+discuss\s+limitations?)\b/i;

function hasPositiveAblations(text) {
  const s = String(text || '');
  if (!POSITIVE_ABLATION_RE.test(s)) return false;
  const sentences = s.split(/(?<=[.!?])\s+|\n+/);
  return sentences.some((sent) => POSITIVE_ABLATION_RE.test(sent) && !NEGATED_ABLATION_RE.test(sent));
}

function hasSubstantiveLimitations(text) {
  const s = String(text || '');
  const limRe = /\b(?:limitations?|threats?\s+to\s+validity|failure\s+(?:modes?|cases?|regimes?)|degrades?\s+(?:when|by|under)|overhead\s+of\s+\d|assumes?\s+(?:that|uniform|reliable)|trade[- ]?offs?|negative\s+transfer|out\s+of\s+scope)\b/i;
  if (!limRe.test(s)) return false;
  const sentences = s.split(/(?<=[.!?])\s+|\n+/);
  return sentences.some((sent) => limRe.test(sent) && !NEGATED_LIMITATION_ONLY_RE.test(sent));
}

function evaluateChampionTriggerStructured(trigger, ctx) {
  const low = String(trigger || '').toLowerCase();
  const { fullProse, rawFull, hasAbl, hasVar, hasLim, hasTheory, hasEmpirics, hasAnonRepro, hasBroadEval, hasCrispGap } = ctx;
  let evidenced = false;
  let partial = false;

  if (/theory|proof|formal|bound|principled|theorem|synergy/.test(low)) {
    evidenced = hasTheory && hasEmpirics;
    partial = hasTheory || hasEmpirics;
  } else if (/ablation|control|diagnos|isolate|mechanis/.test(low)) {
    evidenced = hasAbl && hasVar;
    partial = hasAbl || hasVar;
  } else if (/limitation|honest|failure|negative|boundar|trade[- ]?off/.test(low)) {
    evidenced = hasLim;
    partial = /\bfuture\s+work\b/i.test(fullProse);
  } else if (/reproduc|artifact|open|code|replicat/.test(low)) {
    evidenced = hasAnonRepro;
    partial = /\bhyperparameter|implementation\s+details?\b/i.test(fullProse);
  } else if (/general|broad|multi[- ]?(?:dataset|benchmark|workload|domain)|real[- ]world|scale/.test(low)) {
    evidenced = hasBroadEval;
    partial = /\bbenchmark|dataset|workload|trace\b/i.test(fullProse);
  } else if (/insight|novel|surpris|elegance|simple|falsifiable|problem|framing|gap/.test(low)) {
    evidenced = hasCrispGap && /\b(?:key\s+insight|core\s+insight|central\s+insight|surprising|counterintuitive|we\s+(?:propose|design|prove|show))\b/i.test(fullProse);
    partial = hasCrispGap;
  } else if (/gain|sota|outperform|speedup|latency|accuracy|improv/.test(low)) {
    const nums = (fullProse.match(/(?<![A-Za-z0-9_])\d+(?:\.\d+)?\s*(?:%|x|×|pp|ms|s|f1|auc|ndcg|psnr)(?![A-Za-z0-9_])/gi) || []).length;
    evidenced = nums >= 3 && /\b(?:outperform|improv|reduc|lower|faster|speedup|gain|cuts?)\b/i.test(fullProse);
    partial = nums >= 1;
  } else {
    const words = low.match(/[a-z]{5,}/g) || [];
    const hitCount = words.filter((w) => fullProse.toLowerCase().includes(w)).length;
    const coverage = words.length > 0 ? hitCount / words.length : 0;
    evidenced = coverage >= 0.5;
    partial = coverage >= 0.25;
  }

  return {
    trigger,
    status: evidenced ? 'EVIDENCED' : partial ? 'PARTIAL' : 'OPPORTUNITY',
    suggestion: evidenced
      ? 'Reinforce this verified champion signal in the Abstract and Section 1 contribution bullets so an Area Chair or PC Champion can quote it directly.'
      : `Explicitly substantiate this Champion signal with concrete evidence: ${trigger}`,
  };
}

function buildOralSpotlightAudit({
  abstractSec,
  introSec,
  evalSec,
  fullProse,
  rawFull,
  detectedOpeningMove,
  beatAudits,
  subfieldMismatch,
  baselineSubfield,
}) {
  const absIntroText = `${abstractSec?.text || ''}\n${introSec?.text || ''}`.trim() || fullProse.slice(0, 3000);
  const absQuantCount = (absIntroText.match(/(?<![A-Za-z0-9_])\d+(?:\.\d+)?\s*(?:%|x|×|pp|ms|s|gb|mb|kb|f1|auc|ece|ndcg|psnr|points?|fold|times)(?![A-Za-z0-9_])/gi) || []).length;
  const hasAbl = hasPositiveAblations(fullProse);
  const hasBaselines = /\b(?:baselines?|compared\s+(?:with|against)|state[- ]of[- ]the[- ]art|sota|outperforms?|prior\s+(?:methods?|file\s+systems?|systems?|work)|ycsb|rocksdb|vllm|ext4|tpc-[ch])\b/i.test(fullProse);
  const hasVar = /\b(?:\d+\s*(?:random\s+)?(?:seeds?|runs?|trials?|episodes?)|std\.?|standard\s+deviation|confidence\s+interval|error\s+bars?|±|\\pm|\+\/-|p\s*[<>=]\s*0?\.\d+|bootstrap|wilcoxon|t[- ]test)\b/i.test(rawFull);
  const hasLim = hasSubstantiveLimitations(fullProse);
  const hasTheory = /\b(?:theorem|lemma|proposition|corollary|proof|convergence\s+(?:rate|bound)|upper\s+bound|lower\s+bound|complexity\s+O\(|sample\s+complexity|guarantees?|crash[- ]consistent|lock[- ]free|linearizab|soundness|invariant)\b/i.test(rawFull);
  const hasEmpirics = Boolean(evalSec) || (fullProse.match(/(?<![A-Za-z0-9_])\d+(?:\.\d+)?\s*(?:%|x|×|ms|s|pp|f1|auc|ndcg|psnr|iops)(?![A-Za-z0-9_])/gi) || []).length >= 3;
  const hasBroadEval = (fullProse.match(/\b(?:datasets?|benchmarks?|workloads?|traces?|environments?|tasks?|domains?)\b/gi) || []).length >= 3
    && /\b(?:across\s+\d+|multiple\s+(?:datasets?|benchmarks?|workloads?|domains?)|real[- ]world|production\s+trace)\b/i.test(fullProse);
  // Sanitized reproducibility cue: NEVER reward de-anonymized personal github.com links!
  const hasDeanonGithub = /github\.com\/(?!anonymous\b)[A-Za-z0-9_-]+/i.test(rawFull);
  const hasAnonRepro = (!hasDeanonGithub && /\b(?:anonymous\.4open\.science|anonymized\s+(?:code|repo|repository)|supplementary\s+(?:code|material)|replication\s+package|artifact|hyperparameters?|reproducib)\b/i.test(rawFull))
    || /\b(?:hyperparameters?|learning\s+rate|batch\s+size|implementation\s+details?|hardware|gpu\s+hours?|compute\s+budget)\b/i.test(fullProse);
  const hasCrispGap = beatAudits.some((b) => /gap|failure|diagnosis|tension|barrier|threat/i.test(b.beat) && b.status === 'STRONG')
    || /\b(?:bottleneck|failure\s+(?:case|mode)|paradox|tension|breaks?\s+down|degrades?\s+by\s+\d|serialize|contention)\b/i.test(absIntroText);
  const hasOverclaimBuzz = /\b(?:universally\s+(?:solves?|effective|superior)|completely\s+eliminates?|paradigm\s+shift|groundbreaking|revolutionary|unprecedented\s+breakthrough)\b/i.test(fullProse);
  const figTabCount = (rawFull.match(/\\begin\{(?:figure|table)\*?\}|(?:^|\n)[ \t]*(?:Figure|Fig\.?|Table|Tab\.?)\s+\d+\s*[:.—–-]/gim) || []).length;

  const openingCal = OPENING_MOVE_EMPIRICAL[detectedOpeningMove] || OPENING_MOVE_EMPIRICAL.neutral_domain_setup;
  const openingStatus = detectedOpeningMove === 'broad_background_trend'
    ? 'WEAK'
    : (detectedOpeningMove === 'direct_contribution_we' || detectedOpeningMove === 'problem_gap_hook' || (baselineSubfield === 'theory' && detectedOpeningMove === 'formal_definition_context'))
      ? 'STRONG'
      : 'ADEQUATE';

  const separators = [
    {
      id: 'opening_move_calibration',
      label: 'Opening Move Calibration (Direct Contribution / Problem Hook)',
      status: openingStatus,
      manuscriptValue: detectedOpeningMove,
      targetBenchmark: 'direct_contribution_we / problem_gap_hook',
      empiricalLift: openingCal.valOralSpotLift,
      weight: 10,
      action: openingStatus === 'STRONG'
        ? openingCal.note
        : `Replace "${detectedOpeningMove}" opening ("In recent years..." suffers -43% Val OS/P lift) with a direct contribution or concrete technical failure hook.`,
    },
    {
      id: 'problem_gap_sharpness',
      label: 'Crisp Motivation & Prior-Work Failure Diagnosis',
      status: hasCrispGap && absQuantCount >= 2 ? 'STRONG' : (hasCrispGap || absQuantCount >= 1) ? 'ADEQUATE' : 'MISSING',
      manuscriptValue: absQuantCount,
      targetBenchmark: '>=2 concrete stakes metrics + explicit prior failure',
      empiricalLift: 1.84,
      weight: 16,
      action: 'Diagnose one concrete failure case of the strongest prior method with quantified stakes (weak motivation carries 1.84x Val reject lift, -0.96 pts across 9-year ICLR).',
    },
    {
      id: 'theory_empirics_synergy',
      label: 'Theory-Empirics Synergy & Conceptual Depth',
      status: (hasTheory && hasEmpirics) ? 'STRONG' : (hasTheory || hasEmpirics) ? 'ADEQUATE' : 'MISSING',
      manuscriptValue: hasTheory && hasEmpirics ? 'both' : (hasTheory ? 'theory_only' : (hasEmpirics ? 'empirics_only' : 'neither')),
      targetBenchmark: 'Formal analysis/insight paired with decisive experiments',
      empiricalLift: 2.16,
      weight: 16,
      action: 'Connect formal analysis/intuition tightly to experiments (Theory-Empirics Synergy carries 2.16x Oral/Poster lift; theory-empirics disconnect carries 1.65x-1.80x reject lift).',
    },
    {
      id: 'controlled_ablations_baselines',
      label: 'Controlled Ablations & Fair Strong Baselines',
      status: (hasAbl && hasBaselines) ? 'STRONG' : (hasAbl || hasBaselines) ? 'ADEQUATE' : 'MISSING',
      manuscriptValue: `${hasAbl ? 'ablations' : 'no-ablations'} / ${hasBaselines ? 'baselines' : 'no-baselines'}`,
      targetBenchmark: 'Both controlled ablations + matched-compute baselines',
      empiricalLift: 2.49,
      weight: 18,
      action: 'Include negation-safe controlled component ablations (2.49x champion lift) and fair recent baselines (missing baselines carry 1.72x-1.78x reject lift).',
    },
    {
      id: 'statistical_rigor_variance',
      label: 'Statistical Rigor (Multi-Seed Variance / CIs / p-Values)',
      status: hasVar ? 'STRONG' : 'MISSING',
      manuscriptValue: hasVar ? 'reported' : 'missing',
      targetBenchmark: 'Multi-seed mean +/- std, CIs, or significance tests',
      empiricalLift: 1.51,
      weight: 12,
      action: 'Report multi-seed variance, confidence intervals, or significance tests (missing statistical rigor climbed to 1.51x reject lift in ICLR 2026).',
    },
    {
      id: 'honest_limitations_boundaries',
      label: 'Candid Mechanistic Limitations & Failure Regimes',
      status: hasLim ? 'STRONG' : 'MISSING',
      manuscriptValue: hasLim ? 'present' : 'missing',
      targetBenchmark: 'Concrete failure modes, overhead, or assumptions',
      empiricalLift: 3.52,
      weight: 12,
      action: 'Add a concrete Limitations/Boundaries section naming exact failure regimes and compute/memory trade-offs (3.52x Oral/Spotlight champion trigger).',
    },
    {
      id: 'reproducibility_evidence_density',
      label: 'Reproducibility & Structural Evidence Density (Tables/Figs/Details)',
      status: (hasAnonRepro && (figTabCount >= 2 || hasBroadEval)) ? 'STRONG' : (hasAnonRepro || figTabCount >= 1) ? 'ADEQUATE' : 'MISSING',
      manuscriptValue: `tables_figs=${figTabCount}, repro=${hasAnonRepro ? 'yes' : 'no'}`,
      targetBenchmark: 'Complete hyperparameters/anonymous artifact + >=2 clear tables/figures',
      empiricalLift: 1.46,
      weight: 10,
      action: hasDeanonGithub
        ? 'Replace de-anonymized GitHub URL with an anonymized artifact link and report complete hyperparameters/compute specs.'
        : 'Ensure readable tables/figures (poor figures carry 2.31x Val reject lift) and full hyperparameter/artifact details.',
    },
    {
      id: 'overclaim_discipline',
      label: 'Claim-to-Evidence Discipline (Zero Hype Overclaiming)',
      status: !hasOverclaimBuzz ? 'STRONG' : 'WEAK',
      manuscriptValue: hasOverclaimBuzz ? 'overclaim_detected' : 'bounded',
      targetBenchmark: 'Claims strictly bounded to tested regimes',
      empiricalLift: 1.47,
      weight: 6,
      action: 'Remove universal superlatives and bind every claim to tested datasets, workloads, or theorem assumptions (overclaiming carries 1.47x Val reject lift).',
    },
  ];

  let score = 0;
  for (const sep of separators) {
    const mult = sep.status === 'STRONG' ? 1.0 : sep.status === 'ADEQUATE' ? 0.55 : sep.status === 'WEAK' ? 0.25 : 0.0;
    score += sep.weight * mult;
  }
  if (subfieldMismatch?.detected) {
    score -= subfieldMismatch.severity === 'HIGH' ? 18 : 10;
  }
  score = Math.max(0, Math.min(100, Math.round(score)));

  const predictedNarrativeTier = score >= ORAL_SPOTLIGHT_TIER_THRESHOLDS.ORAL_SPOTLIGHT_CONTENDER
    ? 'ORAL_SPOTLIGHT_CONTENDER'
    : score >= ORAL_SPOTLIGHT_TIER_THRESHOLDS.POSTER_COMPETITIVE
      ? 'POSTER_COMPETITIVE'
      : score >= ORAL_SPOTLIGHT_TIER_THRESHOLDS.BORDERLINE_RISK
        ? 'BORDERLINE_RISK'
        : 'HIGH_REJECT_RISK';

  const missingOralPillars = separators
    .filter((s) => s.status !== 'STRONG')
    .sort((a, b) => b.empiricalLift - a.empiricalLift)
    .slice(0, 4)
    .map((s) => `${s.label}: ${s.action}`);

  const borderlineRiskDrivers = separators
    .filter((s) => s.status === 'MISSING' || s.status === 'WEAK')
    .map((s) => `[${s.id}] ${s.action}`);

  return {
    score,
    predictedNarrativeTier,
    tierThresholds: ORAL_SPOTLIGHT_TIER_THRESHOLDS,
    calibrationSource: 'iclr-2018-2026-stratified-paper-anatomy (n=43,360 papers, 126,998 reviews, 424 test-disjoint PDFs)',
    honestScopeNote: 'Structural narrative signals catch under-documented drafts ($0 full-text 9-year Val AUROC 0.630); true Oral/Spotlight vs Poster separation depends on blind peer-review Contribution (d=1.03 Val OS/P, #1 in 5/5 subscore years) and Soundness.',
    separators,
    missingOralPillars,
    borderlineRiskDrivers,
    signalsContext: { hasAbl, hasVar, hasLim, hasTheory, hasEmpirics, hasAnonRepro, hasBroadEval, hasCrispGap },
  };
}

const CANONICAL_BEATS = Object.freeze([
  'Opening Move & Concrete Stakes',
  'Concrete Failure Case / Gap Diagnosis',
  'Core Technical Insight & Falsifiable Contributions',
  'Principled Method / Formulation',
  'Decisive Evaluation & Ablations',
  'Honest Limitations & Scope Boundaries',
]);

function extractSectionsMap(manuscript) {
  const rawFull = typeof manuscript === 'string'
    ? manuscript
    : String(manuscript?.manuscriptText || manuscript?.abstract || '');

  const sections = [];
  if (typeof manuscript === 'object' && manuscript?.abstract) {
    sections.push({ anchor: '[SEC:0]', title: 'Abstract', text: stripLatexForProse(manuscript.abstract), raw: String(manuscript.abstract) });
  }
  if (typeof manuscript === 'object' && Array.isArray(manuscript?.sections) && manuscript.sections.length > 0) {
    for (const sec of manuscript.sections) {
      const slice = typeof sec.text === 'string'
        ? sec.text
        : rawFull.slice(sec.startOffset || 0, sec.endOffset || rawFull.length);
      sections.push({
        anchor: sec.anchor || `[SEC:${sec.index ?? sections.length + 1}]`,
        title: sec.title || `Section ${sections.length + 1}`,
        text: stripLatexForProse(slice),
        raw: slice,
      });
    }
  } else {
    const absMatch = rawFull.match(/\\begin\{abstract\}([\s\S]*?)\\end\{abstract\}/i);
    if (absMatch) {
      sections.push({ anchor: '[SEC:0]', title: 'Abstract', text: stripLatexForProse(absMatch[1]), raw: absMatch[1] });
    }
    const headingRe = /^(?:\\section\*?\{([^{}\n]+)\}|(#{1,2})\s+([^\n]+))$/gm;
    const marks = [];
    for (const m of rawFull.matchAll(headingRe)) {
      const title = (m[1] || m[3] || '').trim();
      if (title) marks.push({ title, index: m.index, len: m[0].length });
    }
    for (let i = 0; i < marks.length; i += 1) {
      const start = marks[i].index + marks[i].len;
      const end = i + 1 < marks.length ? marks[i + 1].index : rawFull.length;
      const slice = rawFull.slice(start, end);
      const isAbs = /^abstract$/i.test(marks[i].title);
      if (isAbs && sections.some((s) => s.anchor === '[SEC:0]')) continue;
      const idx = isAbs ? 0 : sections.filter((s) => s.anchor !== '[SEC:0]').length + 1;
      sections.push({ anchor: `[SEC:${idx}]`, title: marks[i].title, text: stripLatexForProse(slice), raw: slice });
    }
    if (sections.length === 0) {
      sections.push({ anchor: '[SEC:0]', title: 'Abstract / Full Draft', text: stripLatexForProse(rawFull), raw: rawFull });
    }
  }
  return { rawFull, sections, fullProse: stripLatexForProse(rawFull) };
}

function classifyOpeningMove(firstSentence) {
  const s = String(firstSentence || '').trim();
  const low = s.toLowerCase();
  if (/^(?:in\s+this\s+(?:paper|work|study|article)|this\s+(?:paper|work|study|article)|we\s+(?:study|present|propose|introduce|design|show|prove|develop|investigate|examine|analyze|explore|consider|construct|build|describe|report|address|tackle|formulate|characterize))\b/.test(low)) {
    return 'direct_contribution_we';
  }
  if (/^(?:given\s+(?:a|an|the)|consider\s+(?:a|an|the)|let\s+|suppose\s+|for\s+(?:a|any|every)\s+|a\s+fundamental\s+(?:problem|question)|in\s+the\s+(?:classical|standard|online|streaming|distributed|quantum)\s+)/.test(low)) {
    return 'formal_definition_context';
  }
  if (/^(?:in\s+recent\s+years|recent\s+(?:advances|progress|work|developments|years)|recently|today|modern|increasingly|over\s+the\s+past|with\s+the\s+(?:rapid|growing|rise|advent|proliferation))/.test(low)
    || /\b(?:have\s+become|has\s+become|have\s+shown|have\s+achieved|are\s+widely\s+used|play\s+a\s+(?:key|central|crucial|vital|major|important)\s+role)\b/.test(low)) {
    return 'broad_background_trend';
  }
  if (/\b(?:challenging|bottleneck|vulnerable|vulnerability|vulnerabilities|attack|attacks|difficult|problem|bug|bugs|error|errors|overhead|fail|fails|failure|limit|limited|limitations?|despite|however|unfortunately|suffer|suffers|threat|threats|malicious|costly|lose|loses|waste|wastes|contention|serialize|degrade|degrades|stall|stalls|slow)\b/.test(low)) {
    return 'problem_gap_hook';
  }
  if (/^[A-Z][A-Za-z0-9_-]{1,22}\s+(?:is|provides|enables|offers|combines|supports|presents|allows)\b/.test(s)) {
    return 'system_artifact_named';
  }
  return 'neutral_domain_setup';
}

function findSection(sections, pattern) {
  return sections.find((s) => pattern.test(s.title)) || null;
}

function evaluateOpeningBeat(beatLabel, context) {
  const { abstractSec, introSec, fullProse, venueName } = context;
  const introOrFull = introSec?.text || abstractSec?.text || fullProse;
  const introAnchor = introSec?.anchor || abstractSec?.anchor || '[SEC:1]';
  const hasQuantStakes = /\b\d+(?:\.\d+)?\s*(?:%|x|ms|s|gb|mb|tb|usd|\$|times|fold|points?|pp|ghz|mbps|gbps)\b/i.test(introOrFull);
  const hasSpecificPain = /\b(?:bottleneck|latency|memory\s+bandwidth|vulnerability|exploit|overhead|fail(?:s|ure)|costly|degrade|timeout|error|infeasib|NP-hard|open\s+problem|phenomenon|representation|risk|attack|challenge)\b/i.test(introOrFull);
  const grandioseStart = /^(?:in\s+recent\s+years|with\s+the\s+rapid|in\s+today'?s)/i.test(introOrFull.trim());
  if (hasQuantStakes && hasSpecificPain && !grandioseStart) {
    return {
      beat: beatLabel,
      status: 'STRONG',
      anchor: introAnchor,
      evidenceFound: 'Opening states concrete technical stakes with quantitative grounding and avoids grandiose filler.',
      coachingAction: 'Keep the opening sharp; ensure the very first sentence hooks a tired midnight reviewer.',
    };
  }
  return {
    beat: beatLabel,
    status: hasSpecificPain ? 'PARTIAL' : 'MISSING',
    anchor: introAnchor,
    evidenceFound: grandioseStart
      ? 'Opening starts with a generic macro-trend cliche ("In recent years...").'
      : hasSpecificPain
        ? 'Problem is named qualitatively but lacks immediate quantified stakes.'
        : 'No concrete bottleneck or quantified problem stakes detected in opening.',
    coachingAction: `Delete macro scene-setting and open ${venueName} directly with a quantified pain point or concrete technical bottleneck (John Wilkes four-sentence rule).`,
  };
}

function evaluateFailureDiagnosisBeat(beatLabel, context) {
  const { abstractSec, introSec, fullProse, rawFull } = context;
  const introOrFull = introSec?.text || abstractSec?.text || fullProse;
  const introAnchor = introSec?.anchor || abstractSec?.anchor || '[SEC:1]';
  const hasFailure = /\b(?:fail(?:s|ed|ure)|break(?:s|down)|collapse|diverge|suffer(?:s|ing)?\s+from|cannot\s+handle|degrad(?:e|es|ing)\s+(?:by|under|when|p99|tail|latency|accuracy)|lock\s+contention|serialize|tension|threat\s+model|adversary|bottleneck|counterexample|barrier)\b/i.test(introOrFull);
  const hasCitationOrNum = /\\cite|\([A-Z][a-z]+[^)]{0,30}(?:19|20)\d{2}\)|\b\d+(?:\.\d+)?%/.test(introSec?.raw || rawFull.slice(0, 3500));
  if (hasFailure && hasCitationOrNum) {
    return {
      beat: beatLabel,
      status: 'STRONG',
      anchor: introAnchor,
      evidenceFound: 'Concrete prior failure mode or threat/barrier diagnosis is anchored to citations or measurements.',
      coachingAction: 'Verify the failure example leads cleanly into your single core insight.',
    };
  }
  return {
    beat: beatLabel,
    status: hasFailure ? 'PARTIAL' : 'MISSING',
    anchor: introAnchor,
    evidenceFound: hasFailure
      ? 'Failure of prior work is mentioned broadly without an explicit baseline failure measurement or concrete counterexample.'
      : 'No explicit failure-case diagnosis of existing methods found in Introduction.',
    coachingAction: 'Add one concrete failure case showing specifically where the strongest prior baseline breaks (with a number, trace, code snippet, or theorem barrier).',
  };
}

function evaluateInsightBeat(beatLabel, context) {
  const { abstractSec, introSec, fullProse, rawFull } = context;
  const introOrFull = introSec?.text || abstractSec?.text || fullProse;
  const introRaw = introSec?.raw || rawFull.slice(0, 6500);
  const introAnchor = introSec?.anchor || abstractSec?.anchor || '[SEC:1]';
  const hasBulletContribution = /(?:^|\n)[ \t]*(?:\u2022|[-*]|\\item)\s+[^\n]{12,}/m.test(introRaw)
    && /\b(?:contribut|introduce|propose|design|formulate|derive|show|prove|validate|evaluate|present|establish|characterize)\w*/i.test(introOrFull);
  const hasInsight = hasBulletContribution
    || /\b(?:key\s+insight|core\s+insight|core\s+idea|our\s+key\s+observation|we\s+observe\s+that|central\s+insight|fundamental\s+insight|we\s+design|we\s+propose|we\s+prove|our\s+contributions?|in\s+summary,\s+we)\b/i.test(introOrFull);
  const hasForwardRefs = /(?:\b(?:Section|Sections|Sec\.?|Secs\.?)\s+(?:\d|\\ref)|\u00A7\s*\d+)/i.test(introRaw)
    || /(?:\b(?:Section|Sections|Sec\.?|Secs\.?)\s+\d+|\u00A7\s*\d+)/i.test(introOrFull);
  if (hasInsight && hasForwardRefs) {
    return {
      beat: beatLabel,
      status: 'STRONG',
      anchor: introAnchor,
      evidenceFound: 'Core insight and explicit contributions with forward section references detected.',
      coachingAction: 'Ensure every contribution bullet is falsifiable (not an abstract adjective).',
    };
  }
  return {
    beat: beatLabel,
    status: hasInsight ? 'PARTIAL' : 'MISSING',
    anchor: introAnchor,
    evidenceFound: hasInsight
      ? 'Contribution is stated, but explicit forward-referenced section roadmap ("Section 3 proves...", "Section 5 evaluates...") is weak or missing.'
      : 'Core unifying technical insight is not foregrounded explicitly in Section 1.',
    coachingAction: 'Nail 2-3 falsifiable contribution bullets at the end of Section 1 and forward-reference the exact section or theorem that proves each claim (Simon Peyton Jones rule).',
  };
}

function evaluateMethodBeat(beatLabel, context) {
  const { methodSec, fullProse } = context;
  const targetText = methodSec?.text || fullProse;
  const anchor = methodSec?.anchor || '[SEC:3]';
  const hasFormalOrAlgo = /\b(?:algorithm|equation|objective|loss|architecture|protocol|semantics|theorem|lemma|pipeline|module|step\s+1|complexity|O\(|partition|queue|scheduler|ring\s+buffer|lock[- ]free|cache|index|layer|component|interface|mechanism|controller|policy|proof|memory\s+hierarchy|defense|routing|remapping)\b/i.test(targetText);
  return {
    beat: beatLabel,
    status: methodSec && hasFormalOrAlgo ? 'STRONG' : hasFormalOrAlgo ? 'PARTIAL' : 'MISSING',
    anchor,
    evidenceFound: methodSec
      ? `Dedicated method/design section (${methodSec.title}) presents technical formulation.`
      : 'No clearly titled Method/Design/Approach section detected.',
    coachingAction: 'Motivate every equation or architectural component with intuition or a running example before heavy notation.',
  };
}

function evaluateEvalBeat(beatLabel, context) {
  const { evalSec, fullProse, venueName, baselineSubfield } = context;
  const targetText = evalSec?.text || fullProse;
  const anchor = evalSec?.anchor || '[SEC:4]';
  const hasNums = (targetText.match(/\b\d+(?:\.\d+)?\s*(?:%|x|ms|s|pp|ndcg|f1|map|psnr|iops|gb|mb|cycles?)\b/gi) || []).length >= 2;
  const hasAblationOrProof = baselineSubfield === 'theory'
    ? /\b(?:theorem|lemma|proof|lower\s+bound|upper\s+bound)\b/i.test(targetText)
    : /\b(?:ablation|baseline|outperform|speedup|error\s+analysis|diagnostic|variance|std|seed|real[- ]world|workload|trace|hardware|participant|attack|evasion|overhead|benchmark)\b/i.test(targetText);
  if (evalSec && hasNums && hasAblationOrProof) {
    return {
      beat: beatLabel,
      status: 'STRONG',
      anchor,
      evidenceFound: `Evaluation section (${evalSec.title}) includes quantitative evidence and analytical controls/ablations.`,
      coachingAction: 'Pair every main table with causal diagnosis explaining WHY gains occur and WHICH slices fail.',
    };
  }
  return {
    beat: beatLabel,
    status: hasNums || hasAblationOrProof ? 'PARTIAL' : 'MISSING',
    anchor,
    evidenceFound: 'Evaluation lacks strong quantitative grounding, diagnostic ablations, or subfield-expected validation artifacts.',
    coachingAction: `Strengthen evaluation to match ${venueName} standards (fair baselines, variance/error bars, ablations, and causal error analysis).`,
  };
}

function evaluateRelatedWorkBeat(beatLabel, context) {
  const { relatedSec, introSec } = context;
  const anchor = relatedSec?.anchor || introSec?.anchor || '[SEC:2]';
  return {
    beat: beatLabel,
    status: relatedSec ? 'STRONG' : 'MISSING',
    anchor,
    evidenceFound: relatedSec
      ? `Dedicated literature section (${relatedSec.title}) situates prior work.`
      : 'No dedicated Related Work / Background synthesis section detected.',
    coachingAction: 'Organize prior work by technical assumptions and end each theme with an explicit contrast sentence.',
  };
}

function evaluateLimitationsBeat(beatLabel, context) {
  const { limitSec, boundarySecs = [], conclSec, fullProse } = context;
  const matchedBoundarySec = limitSec || boundarySecs[0] || null;
  const combinedBoundaryText = boundarySecs.length > 0
    ? boundarySecs.map((s) => `${s.title}. ${s.text}`).join('\n')
    : '';
  const limText = matchedBoundarySec
    ? `${matchedBoundarySec.title}. ${matchedBoundarySec.text}${conclSec && conclSec !== matchedBoundarySec ? `\n${conclSec.text}` : ''}`
    : (combinedBoundaryText || conclSec?.text || fullProse);
  const limAnchor = matchedBoundarySec?.anchor || conclSec?.anchor || '[SEC:5]';
  const hasMechanisticLim = /\b(?:limitation|limitations|threat(?:s)?\s+to\s+validity|boundar(?:y|ies)|analytical\s+boundar|degrades?\s+when|fails?\s+when|trade[- ]?off|calibration.{0,12}ranking|overhead|compute\s+cost|out\s+of\s+scope|assumes?\s+that|negative\s+transfer|failure\s+mode|impact\s+statement|disclosure|ethics|future\s+work)\b/i.test(limText);
  const hasDedicatedBoundaryHeading = Boolean(
    matchedBoundarySec && /limitation|threat(?:s)?\s+to\s+validity|boundar|analytical\s+boundar|calibration.{0,12}ranking|trade[- ]?off|impact\s+statement|ethics|broader\s+impact|discussion/i.test(matchedBoundarySec.title),
  );
  const hasApologyOnly = /\b(?:we\s+must\s+admit|somewhat\s+limited|merely\s+an\s+initial\s+step)\b/i.test(limText);
  if (hasMechanisticLim && !hasApologyOnly) {
    return {
      beat: beatLabel,
      status: hasDedicatedBoundaryHeading ? 'STRONG' : 'PARTIAL',
      anchor: limAnchor,
      evidenceFound: hasDedicatedBoundaryHeading
        ? `Dedicated ${matchedBoundarySec.title} section states concrete mechanistic boundaries or trade-offs.`
        : 'Mechanistic limitations appear in prose, though a clearly signposted Limitations / Threats to Validity subsection helps Area Chairs verify honesty quickly.',
      coachingAction: 'Keep limitations concrete and quantified (failure regimes, overhead, assumptions) rather than apologetic.',
    };
  }
  return {
    beat: beatLabel,
    status: 'MISSING',
    anchor: limAnchor,
    evidenceFound: hasApologyOnly
      ? 'Limitations read as apologetic boilerplate rather than concrete technical scope bounds.'
      : 'No concrete limitations, failure regimes, or threats to validity detected.',
    coachingAction: 'Add an honest Limitations / Scope section naming exact failure regimes, computational/memory trade-offs, and assumptions.',
  };
}

function evaluateBeat(beatLabel, context, beatIndex = 0, totalBeats = 6) {
  const low = String(beatLabel || '').toLowerCase();

  // 1. Explicit Limitations / Ethics / Scope / Archival Conclusions
  if (/\b(?:limitations?|threats?\s+to\s+validity|ethics|ethical|responsible\s+disclosure|broader\s+impact|future\s+work|archival\s+conclusions?|lessons?\s+learned|reproducibility\s+assurance|artifact\s+availability|positionality|generality\s+across|operational\s+limitations?|trade[- ]?offs?\s*&\s*scope|clear\s+scope)\b/.test(low)
    && !/\b(?:eval(?:uation)?s?|benchmarks?|ablations?|experiments?|validations?|proofs?|security\s+analysis)\b/.test(low)) {
    return evaluateLimitationsBeat(beatLabel, context);
  }

  // 2. Explicit Literature / Related Work synthesis
  if (/\b(?:related\s+work|literature\s+synthesis|literature\s+taxonomy)\b/.test(low)) {
    return evaluateRelatedWorkBeat(beatLabel, context);
  }

  // 3. Explicit Evaluation / Benchmarks / Ablations / Diagnostic & Security Analysis / Proofs / Trials / Deployment Overhead
  if (/\b(?:eval(?:uation)?s?|benchmarks?|microbenchmarks?|experiments?|ablations?|results?|proofs?|workloads?|hardware\s+(?:eval|trials?)|real[- ]hardware|user\s+stud(?:y|ies)|human\s+eval(?:uation)?|human\s+evidence|perceptual\s+(?:study|evidence)|case\s+stud(?:y|ies)|diagnostic\s+analysis|error\s+analysis|error\s+taxonomy|security\s+analysis|adaptive\s+attacker|failure\s+analysis|failure\s+modes?|failure\s+cases?|failure\s+taxonomy|sensitivity|scalability|bottleneck\s+breakdown|empirical\s+(?:verification|validation|evidence|study)|statistical|quantitativ\w*|qualitativ\w*|multi[- ](?:dataset|task|setting|model|trial|environment)|deployment\s+overhead|mitigations?|findings?|comparisons?|validation)\b/.test(low)
    && !/\b(?:diagnostic\s+observation|why\s+existing|threat\s+model)\b/.test(low)) {
    return evaluateEvalBeat(beatLabel, context);
  }

  // 4. Explicit Threat Model / Failure Diagnosis / Tension / Why Existing Fail / Barrier
  if (/\b(?:threat\s+model|failure\s+cases?|why\s+existing|why\s+single|why\s+idealized|why\s+naive|diagnosis|diagnostic\s+observation|tensions?|existing\s+systems|structural\s+gap|conceptual\s+gap|semantic\s+gap|barriers?|obstructions?|fundamental\s+limitation\s+of\s+prior|root\s+causes?|data\s+challenge)\b/.test(low)) {
    return evaluateFailureDiagnosisBeat(beatLabel, context);
  }

  // 5. Explicit Core Insight / Contributions / Hypotheses / Overview
  if (/\b(?:insights?|contributions?|core\s+idea|unifying\s+principle|clean\s+principle|key\s+techniques?|technical\s+overview|roadmap|hypothes(?:is|es)|research\s+questions?|main\s+theorems?|bounds?\s+comparison|positioning|motivation|delta\s+table)\b/.test(low)
    && !/\b(?:method\s+derivation|algorithms?|architectures?|implementations?|prototypes?|formulations?)\b/.test(low)) {
    return evaluateInsightBeat(beatLabel, context);
  }

  // 6. Explicit Method / Mechanism / Architecture / Formulation / Design / Algorithm / System / Defense
  if (/\b(?:methods?|methodology|mechanisms?|formulations?|formalisms?|formalizations?|protocols?|architectures?|designs?|semantics|algorithms?|implementations?|frameworks?|prototypes?|interfaces?|co[- ]designed|defenses?|attack\s+discovery|techniques?|visual\s+encoding|preliminaries|definitions?|abstractions?)\b/.test(low)) {
    return evaluateMethodBeat(beatLabel, context);
  }

  // 7. Explicit Opening / Problem / Phenomenon / Stakes / Risk / Challenge / Pain / Teaser
  if (/\b(?:openings?|problems?|phenomen(?:on|a)|stakes|teasers?|bottlenecks?|pains?|gaps?|hooks?|challenges?|risks?|questions?|puzzles?|framing|capabilit(?:y|ies)|takeaways?)\b/.test(low)) {
    return evaluateOpeningBeat(beatLabel, context);
  }

  // 8. Positional arc fallback (never blindly dump all unrecognized beats onto Limitations!)
  const ratio = totalBeats > 1 ? beatIndex / (totalBeats - 1) : 0;
  if (ratio < 0.34) return evaluateOpeningBeat(beatLabel, context);
  if (ratio < 0.62) return evaluateMethodBeat(beatLabel, context);
  if (ratio < 0.88) return evaluateEvalBeat(beatLabel, context);
  return evaluateLimitationsBeat(beatLabel, context);
}

function checkTriggerAgainstText(triggerText, fullProse, rawFull, venueSpec) {
  const t = String(triggerText || '').toLowerCase();
  // Heuristic check mapping fatal rejection triggers to concrete manuscript cues
  if (/single[- ]seed|variance|error\s+bar|significance/.test(t)) {
    const ok = /\b(?:\d+\s*(?:random\s+)?seeds?|std\.?|standard\s+deviation|confidence\s+interval|error\s+bars?|±|\\pm|\+\/-|p\s*[<>=]\s*0?\.\d+|wilcoxon|bootstrap|t[- ]test)\b/i.test(rawFull);
    return { triggered: !ok, reason: ok ? 'Variance/statistical reporting signals found.' : 'No multi-seed variance, error bars, or statistical significance indicators found.' };
  }
  if (/ablation|kitchen[- ]sink|isolate/.test(t)) {
    const ok = hasPositiveAblations(fullProse);
    return { triggered: !ok, reason: ok ? 'Ablation analysis signals present.' : 'No controlled ablation study isolating component contributions detected.' };
  }
  if (/limitation|ethics|disclosure|checklist|threats?\s+to\s+validity/.test(t)) {
    const ok = hasSubstantiveLimitations(fullProse) || /\b(?:ethical\s+considerations?|ethics|responsible\s+disclosure|irb|impact\s+statement)\b/i.test(fullProse);
    return { triggered: !ok, reason: ok ? 'Limitations/Ethics/Threats/Boundary signals present.' : 'Missing explicit Limitations, Ethics, or Threats to Validity discussion.' };
  }
  if (/synthetic[- ]only|microbenchmark|real[- ]world\s+workload|production\s+trace/.test(t)) {
    const ok = /\b(?:production\s+trace|real[- ]world\s+(?:workload|application|trace|deployment)|end[- ]to[- ]end|ycsb|spec|redis|rocksdb|nginx|linux\s+kernel|datacenter)\b/i.test(fullProse);
    return { triggered: !ok, reason: ok ? 'Real-world workload or trace evaluation detected.' : 'Evaluation shows no real-world application workloads or production traces (synthetic-only risk).' };
  }
  if (/threat\s+model|adaptive\s+attack/.test(t)) {
    const ok = /\b(?:threat\s+model|adversary\s+model|adaptive\s+attack(?:er)?)\b/i.test(fullProse);
    return { triggered: !ok, reason: ok ? 'Threat model / adaptive attacker cues present.' : 'Missing explicit formal Threat Model or adaptive-attacker evaluation.' };
  }
  if (/technical\s+overview|proof|lemma|theorem/.test(t)) {
    const ok = /\b(?:technical\s+overview|proof\s+overview|proof\s+sketch|theorem|lemma|proof)\b/i.test(fullProse);
    return { triggered: !ok, reason: ok ? 'Formal theorem/proof overview cues present.' : 'Missing self-contained Technical Overview or formal theorem/proof structure.' };
  }
  if (/real[- ]world\s+robot|hardware|sim[- ]to[- ]real/.test(t)) {
    const ok = /\b(?:real[- ]world\s+(?:robot|hardware|experiment)|physical\s+robot|hardware\s+eval|sim[- ]to[- ]real)\b/i.test(fullProse);
    return { triggered: !ok, reason: ok ? 'Real-world hardware evaluation cues present.' : 'No real-world physical robot hardware validation detected.' };
  }
  if (/convenience\s+sample|irb|participant|user\s+study/.test(t)) {
    const ok = /\b(?:participants?|irb|ethics|interviews?|user\s+study|recruitment|demographics)\b/i.test(fullProse);
    return { triggered: !ok, reason: ok ? 'Participant/IRB study details present.' : 'Missing participant recruitment, demographics, or IRB/ethics grounding.' };
  }
  if (/double[- ]blind|anonym/.test(t)) {
    const hasLeak = /\b(?:github\.com\/(?!anonymous)[A-Za-z0-9_-]+|our\s+university|funded\s+by\s+grant|acknowledg(?:e)?ments?)\b/i.test(rawFull);
    const isDoubleBlind = venueSpec?.hardGates?.blinding === 'double-blind';
    return { triggered: Boolean(isDoubleBlind && hasLeak), reason: hasLeak ? 'Potential double-blind identity leak (non-anonymous GitHub URL or acknowledgments) detected.' : 'No obvious double-blind identity leaks detected.' };
  }
  if (/baseline|sota|backbone|fair/.test(t)) {
    const ok = /\b(?:baseline|baselines|compared\s+(?:with|against)|state[- ]of[- ]the[- ]art|sota|same\s+backbone|compute\s+budget)\b/i.test(fullProse);
    return { triggered: !ok, reason: ok ? 'Baseline comparison signals present.' : 'No explicit strong baseline comparisons detected.' };
  }
  return { triggered: false, reason: 'Requires reviewer domain check during blind panel.' };
}

function isCleanProseSentence(s) {
  if (!s || s.length < 36) return false;
  // Reject figure-diagram labels, bullet dumps, table fragments, and unmatched parens
  if (/[•⇒|←→]{1,}/.test(s) && (s.match(/[•⇒|←→]/g) || []).length >= 2) return false;
  if (/^\s*(?:\d+\)|\([a-z]\)|[a-z]\)|Table\s+\d|Figure\s+\d|Algorithm\s+\d)/i.test(s)) return false;
  if (!/^[A-Z]/.test(s)) return false;
  if (!/[.!?]$/.test(s)) return false;
  const openParens = (s.match(/\(/g) || []).length;
  const closeParens = (s.match(/\)/g) || []).length;
  if (Math.abs(openParens - closeParens) > 1) return false;
  const alphaWords = (s.match(/\b[A-Za-z]{3,}\b/g) || []).length;
  if (alphaWords < 6) return false;
  // Require at least one real prose verb/auxiliary so bare headings like "Analytical Boundaries & Cross-Modality ExG" are skipped
  if (!/\b(?:is|are|was|were|be|has|have|had|can|may|fail\w*|show\w*|reveal\w*|lift\w*|win\w*|beat\w*|repair\w*|yield\w*|improv\w*|reduc\w*|drop\w*|degrad\w*|caus\w*|propos\w*|introduc\w*|present\w*|evaluat\w*|confirm\w*|demonstrat\w*|trade\w*|remain\w*|requir\w*|exhibit\w*|trace\w*|factor\w*|saturat\w*|prevent\w*|preserve\w*|transfer\w*)\b/i.test(s)) {
    return false;
  }
  return true;
}

function splitStorySentences(text) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  return clean
    .split(/(?<=[.!?])\s+(?=[A-Z])/)
    .map((s) => s.trim())
    .filter(isCleanProseSentence);
}

function clipExcerpt(text, maxLen = 260) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLen) return clean;
  const cut = clean.slice(0, maxLen - 1);
  const lastSpace = cut.lastIndexOf(' ');
  return `${(lastSpace > maxLen * 0.6 ? cut.slice(0, lastSpace) : cut).trim()}...`;
}

function pickBestSentence(sectionsList, scoreFn) {
  let best = null;
  for (const sec of sectionsList) {
    if (!sec || !sec.text) continue;
    const sents = splitStorySentences(sec.text);
    for (let idx = 0; idx < sents.length; idx += 1) {
      const s = sents[idx];
      const sc = scoreFn(s, sec, idx);
      if (!best || sc > best.score) {
        best = { score: sc, text: s, anchor: sec.anchor, title: sec.title };
      }
    }
  }
  return best;
}

function extractCurrentStoryArc({
  abstractSec,
  introSec,
  relatedSec,
  methodSec,
  evalSec,
  limitSec,
  boundarySecs,
  conclSec,
}) {
  const hookPick = pickBestSentence([introSec, abstractSec].filter(Boolean), (s, _sec, idx) => {
    let sc = idx === 0 ? 1.5 : 0;
    if (/\b(?:bottleneck\w*|problem\w*|challenge\w*|spike\w*|degrad\w*|fail\w*|costly|risk\w*|latency|error\w*|noise|shift\w*|uncertainty|calibration|overhead|leakage|limit\w*)\b/i.test(s)) sc += 3;
    if (/\b\d+(?:\.\d+)?\s*(?:%|x|ms|s|pp|gb|mb|points?)\b/i.test(s)) sc += 2;
    return sc;
  });

  const gapPick = pickBestSentence([introSec, relatedSec, abstractSec].filter(Boolean), (s) => {
    let sc = 0;
    if (/\b(?:however|despite|yet|whereas|unlike|fail(?:s|ed|ure)?|break(?:s|down)?|trade[- ]?offs?|paradox\w*|tension\w*|suffer\w*|serializ\w*|degrad\w*|collaps\w*|cannot|struggl\w*|gaps?|limitation\w*|prior|existing)\b/i.test(s)) sc += 3.5;
    if (/\b(?:but|still|only|overfit\w*|overconfiden\w*|underperform\w*|mismatch\w*|variance)\b/i.test(s)) sc += 1.5;
    if (/\b\d+(?:\.\d+)?\s*(?:%|x|pp|ms|points?)\b/i.test(s)) sc += 1;
    return sc;
  });

  const mechPick = pickBestSentence([methodSec, introSec, abstractSec].filter(Boolean), (s, sec) => {
    let sc = sec === methodSec ? 1.5 : 0;
    if (/\b(?:we\s+(?:propose|design|introduce|present|formulate|derive|define|develop)|key\s+insight|core\s+idea|our\s+(?:method|approach|framework|layer|model|objective|algorithm|system))\b/i.test(s)) sc += 3.5;
    if (/\b(?:equation|theorem|lemma|proposition|architecture|module|queue|partition\w*|regulariz\w*|align\w*|loss|estimator|adapter|router|kernel|bound\w*|objective|calibrat\w*)\b/i.test(s)) sc += 2;
    return sc;
  });

  const proofPick = pickBestSentence([evalSec, abstractSec, introSec].filter(Boolean), (s, sec) => {
    let sc = sec === evalSec ? 2 : 0;
    const nums = (s.match(/\b\d+(?:\.\d+)?\s*(?:%|x|ms|s|pp|points?|db|f1|auc|ece|nll|ndcg|map|psnr|iops|gb|mb|seeds?|runs?|subjects?|datasets?|benchmarks?)\b/gi) || []).length;
    sc += Math.min(3, nums) * 1.8;
    if (/\b(?:outperform\w*|improv\w*|reduc\w*|cuts?|rais\w*|lower\w*|achiev\w*|baselines?|ablations?|tables?|figures?|statistically|significant|bootstrap|ci|p\s*[<>=])\b/i.test(s)) sc += 2;
    return sc;
  });

  const boundarySources = [limitSec, ...boundarySecs, conclSec].filter(Boolean).filter((s, i, arr) => arr.indexOf(s) === i);
  const boundaryPick = pickBestSentence(boundarySources, (s, sec) => {
    let sc = sec === limitSec ? 1.5 : 0;
    if (/\b(?:limitation\w*|boundar\w*|trade[- ]?offs?|assum\w*|overhead|degrad\w*|fail\w*|costs?|negative|constraint\w*|regime\w*|scope|open\s+problem|future\s+work|threats?|validity|when\s+fewer|calibration.{0,12}ranking)\b/i.test(s)) sc += 3.5;
    if (/\b\d+(?:\.\d+)?\s*(?:%|x|ms|s|pp|tokens?|kb|mb|gb|subjects?|trials?)\b/i.test(s)) sc += 1.5;
    return sc;
  });

  const toStage = (stage, pick, strongThreshold, weakThreshold, fallbackAnchor, fallbackText) => {
    if (!pick || pick.score < weakThreshold) {
      return {
        stage,
        anchor: fallbackAnchor,
        extractedSummary: fallbackText,
        status: 'MISSING',
      };
    }
    return {
      stage,
      anchor: pick.anchor,
      extractedSummary: clipExcerpt(pick.text),
      status: pick.score >= strongThreshold ? 'CLEAR' : 'WEAK',
    };
  };

  return [
    toStage(
      'hook_problem',
      hookPick,
      3.5,
      1.5,
      introSec?.anchor || abstractSec?.anchor || '[SEC:0]',
      'No concrete problem stakes sentence detected in Abstract or Introduction.',
    ),
    toStage(
      'gap_paradox',
      gapPick,
      3.5,
      1.5,
      introSec?.anchor || relatedSec?.anchor || '[SEC:1]',
      'No explicit prior-work failure mode, gap, or paradox detected.',
    ),
    toStage(
      'core_mechanism',
      mechPick,
      3.5,
      2.0,
      methodSec?.anchor || introSec?.anchor || '[SEC:3]',
      'No crisp core mechanism or key-insight sentence detected.',
    ),
    toStage(
      'empirical_proof',
      proofPick,
      4.0,
      1.8,
      evalSec?.anchor || abstractSec?.anchor || '[SEC:4]',
      'No decisive quantitative evaluation sentence detected.',
    ),
    toStage(
      'scope_boundaries',
      boundaryPick,
      3.5,
      1.5,
      limitSec?.anchor || conclSec?.anchor || '[SEC:5]',
      'No explicit limitation, trade-off, or scope-boundary sentence detected.',
    ),
  ];
}

function mapFindingToStoryStage(finding) {
  const txt = `${finding?.category || ''} ${finding?.summary || ''}`.toLowerCase();
  if (/limitation|scope|trade[- ]?off|overclaim|boundary|ethics/.test(txt)) return 'scope_boundaries';
  if (/novel|insight|theory|proof|theorem|formulat|mechanism|method/.test(txt)) return 'core_mechanism';
  if (/baseline|ablation|empirical|stat|variance|seed|eval|benchmark|experiment|result/.test(txt)) return 'empirical_proof';
  if (/related|prior|gap|motivat|problem|framing|story|position/.test(txt)) return 'gap_paradox';
  return 'empirical_proof';
}

function buildStoryRewritePlan({
  venueName,
  targetProfile,
  currentStoryArc,
  subfieldMismatch,
  openingFitsVenue,
  detectedOpeningMove,
  venueSpec,
  fatalTriggerAudit,
  championTriggerAudit,
  ballots = [],
}) {
  const items = [];
  const seenKeys = new Set();
  const addItem = (item) => {
    const key = `${item.stage}|${String(item.currentIssue || '').toLowerCase().slice(0, 48)}`;
    if (seenKeys.has(key)) return;
    seenKeys.add(key);
    items.push(item);
  };

  if (subfieldMismatch?.detected) {
    addItem({
      priority: 'P1',
      anchor: '[SEC:1]',
      stage: 'gap_paradox',
      currentIssue: subfieldMismatch.diagnosis,
      howToRevise: (subfieldMismatch.reframingSteps || []).join(' ') || `Reframe motivation and evaluation around ${targetProfile.label} stakes.`,
      whyItMattersForVenue: `${venueName} PC reviewers expect ${targetProfile.label} framing and core community artifacts before trusting headline metrics.`,
    });
  }

  // Incorporate P0/P1 findings from blind-review ballots when supplied
  if (Array.isArray(ballots) && ballots.length > 0) {
    const ballotFindings = [];
    for (const b of ballots) {
      const seatLabel = b?.roleTitle || b?.seatId || 'Reviewer';
      const findings = Array.isArray(b?.mathGateBallot?.findings) ? b.mathGateBallot.findings : [];
      for (const f of findings) {
        if (f?.resolved === true) continue;
        const sev = String(f?.severity || 'P2').toUpperCase();
        if (sev === 'P0' || sev === 'P1') {
          ballotFindings.push({ seatLabel, finding: f, sev });
        }
      }
    }
    ballotFindings.sort((a, b) => (a.sev === 'P0' ? -1 : b.sev === 'P0' ? 1 : 0));
    for (const entry of ballotFindings.slice(0, 3)) {
      const f = entry.finding;
      const stage = mapFindingToStoryStage(f);
      const anc = f.evidenceAnchor || f.anchor || (stage === 'scope_boundaries' ? '[SEC:5]' : '[SEC:4]');
      addItem({
        priority: 'P1',
        anchor: anc,
        stage,
        currentIssue: `[${entry.seatLabel} ${f.id || entry.sev}] ${String(f.summary || '').trim()}`,
        howToRevise: `${String(f.remediation || 'Resolve this concern directly in the text and evidence tables.').trim()} State the exact claim boundary clearly without inflating unsupported gains.`,
        whyItMattersForVenue: `Directly cited as a blocking ${entry.sev} objection by ${entry.seatLabel}; resolving it in the narrative removes the primary reason ${venueName} reviewers hold back support.`,
      });
    }
  }

  // Convert WEAK / MISSING currentStoryArc stages into concrete rewrite steps
  const stageMeta = {
    hook_problem: {
      issue: 'Opening stakes lack a crisp quantified bottleneck before diving into terminology.',
      revise: 'Lead Paragraph 1 with the exact failure cost or regime constraint (1 number + 1 concrete workload/setting) before introducing your method name.',
      why: `${venueName} reviewers skim Page 1 first; concrete stakes win attention faster than broad scene-setting.`,
    },
    gap_paradox: {
      issue: 'The failure mode or paradox separating prior work from your insight is understated.',
      revise: 'Pin down one sharp technical trade-off or failure case showing why the strongest prior baseline breaks under your target condition.',
      why: `Making the gap falsifiable lets ${venueName} PC Champions defend your novelty in one sentence during rebuttal.`,
    },
    core_mechanism: {
      issue: 'The unifying mechanism is not distilled into an immediately memorable principle.',
      revise: 'Add a 2-sentence conceptual preview linking your core insight to the exact equation/module and forward-referencing the proving section or proposition.',
      why: `Clear conceptual hierarchy prevents ${venueName} readers from dismissing the work as incremental engineering.`,
    },
    empirical_proof: {
      issue: 'Headline results read without enough causal diagnosis or controlled baseline symmetry.',
      revise: 'Pair main metrics with variance/CI, matched-compute controls, and one sentence diagnosing why gains occur and on which slices they vanish.',
      why: `${venueName} reviewers scrutinize statistical rigor and fairness of baselines before endorsing claims.`,
    },
    scope_boundaries: {
      issue: 'Boundary conditions, negative results, or trade-offs are absent or buried.',
      revise: 'Surface concrete failure regimes, calibration-vs-ranking or overhead costs, and explicit assumptions in a clearly titled Limitations or Boundaries section.',
      why: `Candid, mechanistic boundaries boost reviewer trust and neutralize defensive-tone objections at ${venueName}.`,
    },
  };

  for (const arc of currentStoryArc) {
    if (arc.status === 'CLEAR') continue;
    const meta = stageMeta[arc.stage];
    if (!meta) continue;
    addItem({
      priority: arc.status === 'MISSING' ? 'P1' : 'P2',
      anchor: arc.anchor,
      stage: arc.stage,
      currentIssue: `${arc.stage.replace(/_/g, ' ')} (${arc.status}): ${meta.issue}`,
      howToRevise: meta.revise,
      whyItMattersForVenue: meta.why,
    });
  }

  if (!openingFitsVenue) {
    addItem({
      priority: 'P2',
      anchor: '[SEC:0]',
      stage: 'hook_problem',
      currentIssue: `Abstract opens with "${detectedOpeningMove}", outside ${venueName}'s preferred openings (${targetProfile.preferredOpenings.join(', ')}).`,
      howToRevise: venueSpec?.communityCulture?.storytellingArc?.openingMove
        || `Rewrite Sentence 1 to open directly with a concrete ${targetProfile.label} problem or direct contribution.`,
      whyItMattersForVenue: `Matching ${venueName}'s native opening move aligns first-impression expectations for busy area reviewers.`,
    });
  }

  for (const trig of fatalTriggerAudit.filter((f) => f.riskTriggered).slice(0, 2)) {
    addItem({
      priority: 'P1',
      anchor: '[SEC:4]',
      stage: 'empirical_proof',
      currentIssue: `Fatal ${venueName} rejection trigger risk: ${trig.trigger}.`,
      howToRevise: `Neutralize this risk explicitly in Experiments/Discussion (${trig.diagnostic}).`,
      whyItMattersForVenue: `Documented high-frequency desk or committee rejection cause at ${venueName}.`,
    });
  }

  // Ensure at least 3 high-signal concrete items even on polished drafts (champion polish)
  if (items.length < 3) {
    const oppTriggers = championTriggerAudit.filter((c) => c.status !== 'EVIDENCED');
    const extras = [
      {
        priority: 'P2',
        anchor: '[SEC:0]',
        stage: 'hook_problem',
        currentIssue: 'Abstract-to-Introduction handoff can sharpen championable takeaway.',
        howToRevise: 'Mirror your exact headline trade-off (main gain + honest caveat) across the final sentence of the Abstract and the opening paragraph of Section 1.',
        whyItMattersForVenue: `Gives ${venueName} Area Chairs a ready-to-quote summary sentence for meta-review.`,
      },
      {
        priority: 'P2',
        anchor: '[SEC:1]',
        stage: 'core_mechanism',
        currentIssue: oppTriggers[0] ? `Champion opportunity: ${oppTriggers[0].trigger}.` : 'Contribution bullets can be tightened to falsifiable claims.',
        howToRevise: oppTriggers[0]
          ? oppTriggers[0].suggestion
          : 'Bind every contribution bullet in Section 1 directly to a theorem, table, or ablation pointer.',
        whyItMattersForVenue: `Strengthens PC Champion advocacy during ${venueName} reviewer discussion.`,
      },
      {
        priority: 'P2',
        anchor: '[SEC:5]',
        stage: 'scope_boundaries',
        currentIssue: 'Closing boundary framing can pre-empt camera-ready skepticism.',
        howToRevise: 'End Discussion with one falsifiable failure regime and one concrete follow-up technical question instead of generic future-work phrasing.',
        whyItMattersForVenue: `Signals scientific maturity aligned with ${venueName} reviewing culture.`,
      },
    ];
    for (const ex of extras) {
      if (items.length >= 3) break;
      addItem(ex);
    }
  }

  items.sort((a, b) => (a.priority === b.priority ? 0 : (a.priority === 'P1' ? -1 : 1)));
  return items.slice(0, 6);
}

/**
 * Evaluate how well a manuscript matches a target venue's storytelling arc,
 * fatal rejection triggers, champion triggers, and subfield rhetorical culture,
 * producing an actionable "How to Tell a Winning Story at <Venue>" blueprint.
 */
export function analyzeStorytelling(manuscript, venueSpec = null, opts = {}) {
  const { rawFull, sections, fullProse } = extractSectionsMap(manuscript);
  const venueId = venueSpec?.id || 'generic-cs';
  const venueName = venueSpec?.name || 'Target CS Venue';
  const venueSubfield = venueSpec?.subfield || 'ai-ml';
  const baselineSubfield = resolveBaselineSubfield(venueSubfield, venueSpec, fullProse);
  const targetProfile = SUBFIELD_RHETORICAL_PROFILES[baselineSubfield] || SUBFIELD_RHETORICAL_PROFILES.ai_ml;

  const abstractSec = findSection(sections, /^abstract/i) || sections[0] || null;
  const introSec = findSection(sections, /intro/i) || sections[1] || abstractSec;
  const relatedSec = findSection(sections, /related\s+work|background|prior\s+work/i);
  const methodSec = sections.find(
    (s) => /method|approach|design|architecture|formulation|system|algorithm|threat\s+model|overview|preliminar/i.test(s.title)
      && !/related\s+work|background|prior\s+work/i.test(s.title),
  ) || findSection(sections, /method|approach|design|architecture|formulation|system|algorithm|threat\s+model|overview|preliminar/i);
  const evalSec = findSection(sections, /eval|experiment|result|empirical|user\s+study|proof|benchmark/i);
  const boundaryTitleRe = /limitation|threat(?:s)?\s+to\s+validity|boundar|analytical\s+boundar|calibration.{0,12}ranking|trade[- ]?off|impact\s+statement|discussion|ethics|broader\s+impact|future\s+work/i;
  const boundarySecs = sections.filter((s) => boundaryTitleRe.test(s.title));
  const limitSec = boundarySecs[0] || null;
  const conclSec = findSection(sections, /conclu|summary|future\s+work/i);

  // 1. Opening move analysis
  const firstSentence = (abstractSec?.text || fullProse).split(/(?<=[.!?])\s+/)[0] || '';
  const detectedOpeningMove = classifyOpeningMove(firstSentence);
  const openingFitsVenue = targetProfile.preferredOpenings.includes(detectedOpeningMove);

  // 2. Evaluate venue required narrative beats
  const venueBeats = venueSpec?.communityCulture?.storytellingArc?.requiredNarrativeBeats?.length
    ? venueSpec.communityCulture.storytellingArc.requiredNarrativeBeats
    : [...CANONICAL_BEATS];

  const beatAudits = venueBeats.map((beat, idx) =>
    evaluateBeat(
      beat,
      { abstractSec, introSec, relatedSec, methodSec, evalSec, limitSec, boundarySecs, conclSec, fullProse, rawFull, venueName, baselineSubfield },
      idx,
      venueBeats.length,
    ),
  );

  // 3. Check venue-specific fatalRejectionTriggers & subfield must-haves
  const rawFatalTriggers = Array.isArray(venueSpec?.communityCulture?.fatalRejectionTriggers)
    ? venueSpec.communityCulture.fatalRejectionTriggers
    : [];
  const fatalTriggerAudit = rawFatalTriggers.map((trigger) => {
    const res = checkTriggerAgainstText(trigger, fullProse, rawFull, venueSpec);
    return { trigger, riskTriggered: res.triggered, diagnostic: res.reason };
  });

  const subfieldCheckResults = targetProfile.mustHaveChecks.map((chk) => {
    const present = chk.re.test(rawFull) || chk.re.test(fullProse);
    return { id: chk.id, label: chk.label, present };
  });

  // 4. Oral/Spotlight calibrated structural audit + structured championTriggers (replaces naive word overlap)
  const oralSpotlightAudit = buildOralSpotlightAudit({
    abstractSec,
    introSec,
    evalSec,
    fullProse,
    rawFull,
    detectedOpeningMove,
    beatAudits,
    subfieldMismatch: null,
    baselineSubfield,
  });

  const rawChampionTriggers = Array.isArray(venueSpec?.communityCulture?.championTriggers)
    ? venueSpec.communityCulture.championTriggers
    : [
      'Clean, falsifiable core insight backed by decisive controls and ablations',
      'Honest failure-mode analysis and open reproducible artifact',
    ];
  const championTriggerAudit = rawChampionTriggers.map((trigger) =>
    evaluateChampionTriggerStructured(trigger, {
      fullProse,
      rawFull,
      ...oralSpotlightAudit.signalsContext,
    }),
  );

  // 5. Subfield-mismatched storytelling detector across all 10 rhetorical profiles
  const subfieldScores = {};
  for (const [sfId, prof] of Object.entries(SUBFIELD_RHETORICAL_PROFILES)) {
    prof.signatureRe.lastIndex = 0;
    const hits = (fullProse.match(prof.signatureRe) || []).length;
    prof.signatureRe.lastIndex = 0;
    subfieldScores[sfId] = hits;
  }
  const rankedSubfields = Object.entries(subfieldScores).sort((a, b) => b[1] - a[1]);
  const dominantSubfield = rankedSubfields[0] ? rankedSubfields[0][0] : baselineSubfield;
  const dominantScore = rankedSubfields[0] ? rankedSubfields[0][1] : 0;
  const targetScore = subfieldScores[baselineSubfield] || 0;
  const missingTargetMustHaves = subfieldCheckResults.filter((c) => !c.present);

  const isRelatedPair = (a, b) => (
    (a === 'ai_ml' && (b === 'cv' || b === 'nlp' || b === 'robotics')) ||
    (b === 'ai_ml' && (a === 'cv' || a === 'nlp' || a === 'robotics'))
  );

  let subfieldMismatch = {
    detected: false,
    targetSubfield: baselineSubfield,
    detectedNarrativeStyle: dominantSubfield,
    targetSignalCount: targetScore,
    dominantSignalCount: dominantScore,
    severity: 'NONE',
    diagnosis: `Narrative rhetoric aligns cleanly with ${targetProfile.label} (${venueName}) expectations.`,
    reframingSteps: [],
  };

  if (dominantSubfield !== baselineSubfield && dominantScore >= 4 && dominantScore >= targetScore * 1.8 && !isRelatedPair(dominantSubfield, baselineSubfield)) {
    const domLabel = SUBFIELD_RHETORICAL_PROFILES[dominantSubfield]?.label || dominantSubfield;
    subfieldMismatch = {
      detected: true,
      targetSubfield: baselineSubfield,
      detectedNarrativeStyle: dominantSubfield,
      targetSignalCount: targetScore,
      dominantSignalCount: dominantScore,
      severity: missingTargetMustHaves.length > 0 ? 'HIGH' : 'MODERATE',
      diagnosis: `Subfield storytelling mismatch: this draft targets ${venueName} (${targetProfile.label}) but reads like a ${domLabel} paper (${dominantScore} ${domLabel} rhetorical cues vs ${targetScore} ${targetProfile.label} cues).`,
      reframingSteps: [
        `Reframe Section 1 around ${targetProfile.label} stakes rather than ${domLabel} framing.`,
        ...missingTargetMustHaves.map((m) => `Add missing ${venueName} core pillar: ${m.label}.`),
        `Adopt the expected ${venueName} opening move: ${String(venueSpec?.communityCulture?.storytellingArc?.openingMove || targetProfile.preferredOpenings.join(' or ')).replace(/\.+$/, '')}.`,
      ],
    };
  } else if (missingTargetMustHaves.length === targetProfile.mustHaveChecks.length && targetScore <= 2) {
    subfieldMismatch = {
      detected: true,
      targetSubfield: baselineSubfield,
      detectedNarrativeStyle: dominantSubfield,
      targetSignalCount: targetScore,
      dominantSignalCount: dominantScore,
      severity: 'HIGH',
      diagnosis: `Low ${targetProfile.label} rhetorical alignment for ${venueName}: missing all key community pillars (${missingTargetMustHaves.map((m) => m.label).join('; ')}).`,
      reframingSteps: missingTargetMustHaves.map((m) => `Explicitly establish: ${m.label}.`),
    };
  }

  // 6. Concrete "How to Tell a Winning Story at <Venue>" section-by-section blueprint
  const sectionBySectionCoaching = [
    {
      section: 'Abstract',
      anchor: abstractSec?.anchor || '[SEC:0]',
      currentState: `Opens with "${detectedOpeningMove}" (${openingFitsVenue ? 'fits venue norms' : 'weak fit for venue'}).`,
      targetState: venueSpec?.communityCulture?.storytellingArc?.openingMove
        || `Four-sentence arc: (1) concrete ${targetProfile.label} bottleneck, (2) quantified stakes, (3) single core insight, (4) decisive measured consequence.`,
      concreteUpgradeSteps: [
        openingFitsVenue
          ? 'Keep the opening direct and tighten any filler words before the concrete problem.'
          : `Rewrite Sentence 1 to eliminate "${detectedOpeningMove}" framing and lead with a concrete ${targetProfile.label} problem or direct contribution.`,
        'State exact headline gains alongside the dataset/workload/theorem regime and one honest boundary condition.',
      ],
    },
    {
      section: 'Introduction',
      anchor: introSec?.anchor || '[SEC:1]',
      currentState: beatAudits.slice(0, 3).map((b) => `${b.beat}: ${b.status}`).join(' | '),
      targetState: `Concrete failure case of strongest prior work -> single unifying insight -> 2-3 falsifiable contribution bullets forward-referencing exact sections.`,
      concreteUpgradeSteps: [
        'Anchor motivation in one concrete failure trace, counterexample, or quantified bottleneck within the first page.',
        'Close Section 1 with falsifiable contributions tied to Section/Theorem/Table pointers.',
      ],
    },
    {
      section: 'Related Work',
      anchor: relatedSec?.anchor || '[SEC:2]',
      currentState: relatedSec ? `Section "${relatedSec.title}" present.` : 'No dedicated Related Work section detected.',
      targetState: 'Comparative taxonomy organized by technical assumptions and failure modes, explicitly contrasting how your paper differs.',
      concreteUpgradeSteps: [
        'Replace chronological "Author A proposed X; Author B proposed Y" lists with 2-3 technical axes.',
        'End every subsection with one sharp contrast sentence ("Unlike X, which assumes Y, our approach...").',
      ],
    },
    {
      section: 'Method / Design',
      anchor: methodSec?.anchor || '[SEC:3]',
      currentState: methodSec ? `Section "${methodSec.title}" present.` : 'Method/Design section not clearly demarcated.',
      targetState: `Intuition and running example first, then crisp notation/architecture/threat-model/semantics tailored to ${venueName}.`,
      concreteUpgradeSteps: [
        'Ensure every equation, module, or theorem symbol is defined once and actively used in the algorithm or evaluation.',
        ...(missingTargetMustHaves.length > 0 ? [`Address missing ${targetProfile.label} methodological pillar: ${missingTargetMustHaves[0].label}.`] : []),
      ],
    },
    {
      section: 'Evaluation / Proof',
      anchor: evalSec?.anchor || '[SEC:4]',
      currentState: evalSec ? `Section "${evalSec.title}" present.` : 'Evaluation/Proof section not clearly demarcated.',
      targetState: `Decisive ${venueName} validation proving your central thesis, diagnosing WHY gains hold, and showing where performance degrades.`,
      concreteUpgradeSteps: [
        ...fatalTriggerAudit.filter((f) => f.riskTriggered).slice(0, 3).map((f) => `Defuse fatal trigger: ${f.trigger}`),
        'Replace raw table cell narration with causal diagnosis, variance/error bars, and overhead/cost accounting.',
      ],
    },
    {
      section: 'Limitations & Conclusion',
      anchor: limitSec?.anchor || conclSec?.anchor || '[SEC:5]',
      currentState: limitSec ? `Limitations/Discussion section ("${limitSec.title}") present.` : 'No dedicated Limitations / Threats to Validity section detected.',
      targetState: 'Non-apologetic, mechanistic scope boundaries, concrete failure regimes, and crisp closing takeaway.',
      concreteUpgradeSteps: [
        'State exact conditions under which your method fails or incurs nontrivial overhead.',
        'Delete generic "opens new avenues for future work" filler and name one concrete open technical bottleneck.',
      ],
    },
  ];

  // 7. Compute overall narrative readiness score (0..100)
  const beatScore = beatAudits.length > 0
    ? (beatAudits.reduce((acc, b) => acc + (b.status === 'STRONG' ? 1 : b.status === 'PARTIAL' ? 0.5 : 0), 0) / beatAudits.length) * 55
    : 30;
  const triggerPenalty = fatalTriggerAudit.filter((f) => f.riskTriggered).length * 9;
  const mismatchPenalty = subfieldMismatch.detected ? (subfieldMismatch.severity === 'HIGH' ? 24 : 14) : 0;
  const openingBonus = openingFitsVenue ? 12 : 4;
  const mustHaveScore = targetProfile.mustHaveChecks.length > 0
    ? (subfieldCheckResults.filter((c) => c.present).length / targetProfile.mustHaveChecks.length) * 33
    : 20;

  const overallNarrativeScore = Math.max(0, Math.min(100, Math.round(beatScore + openingBonus + mustHaveScore - triggerPenalty - mismatchPenalty)));
  const readinessBand = subfieldMismatch.detected && subfieldMismatch.severity === 'HIGH'
    ? 'SUBFIELD_MISMATCH_RISK'
    : overallNarrativeScore >= 78
      ? 'CHAMPION_READY'
      : overallNarrativeScore >= 55
        ? 'SOLID_NEEDS_SHARPENING'
        : 'BORDERLINE_NARRATIVE';

  const currentStoryArc = extractCurrentStoryArc({
    abstractSec,
    introSec,
    relatedSec,
    methodSec,
    evalSec,
    limitSec,
    boundarySecs,
    conclSec,
  });

  const storyRewritePlan = buildStoryRewritePlan({
    venueName,
    targetProfile,
    currentStoryArc,
    subfieldMismatch,
    openingFitsVenue,
    detectedOpeningMove,
    venueSpec,
    fatalTriggerAudit,
    championTriggerAudit,
    ballots: opts?.ballots || [],
  });

  // Finalize oralSpotlightAudit with subfieldMismatch penalty applied & strip internal helper context
  const finalOralSpotlightAudit = (() => {
    const adjusted = subfieldMismatch.detected
      ? Math.max(0, oralSpotlightAudit.score - (subfieldMismatch.severity === 'HIGH' ? 18 : 10))
      : oralSpotlightAudit.score;
    const tier = adjusted >= ORAL_SPOTLIGHT_TIER_THRESHOLDS.ORAL_SPOTLIGHT_CONTENDER
      ? 'ORAL_SPOTLIGHT_CONTENDER'
      : adjusted >= ORAL_SPOTLIGHT_TIER_THRESHOLDS.POSTER_COMPETITIVE
        ? 'POSTER_COMPETITIVE'
        : adjusted >= ORAL_SPOTLIGHT_TIER_THRESHOLDS.BORDERLINE_RISK
          ? 'BORDERLINE_RISK'
          : 'HIGH_REJECT_RISK';
    const { signalsContext: _unused, ...cleanAudit } = oralSpotlightAudit;
    return {
      ...cleanAudit,
      score: adjusted,
      predictedNarrativeTier: tier,
    };
  })();

  const openingEmpirical = OPENING_MOVE_EMPIRICAL[detectedOpeningMove] || OPENING_MOVE_EMPIRICAL.neutral_domain_setup;

  return {
    schemaVersion: '1.0.0',
    venueId,
    venueName,
    subfield: venueSubfield,
    baselineSubfield,
    overallNarrativeScore,
    readinessBand,
    oralSpotlightAudit: finalOralSpotlightAudit,
    currentStoryArc,
    storyRewritePlan,
    openingMoveAudit: {
      detectedMove: detectedOpeningMove,
      preferredMoves: targetProfile.preferredOpenings,
      fitsVenueNorms: openingFitsVenue,
      empiricalAcceptLift: openingEmpirical.valAcceptLift,
      empiricalOralSpotLift: openingEmpirical.valOralSpotLift,
      empiricalNote: openingEmpirical.note,
      venueOpeningAdvice: venueSpec?.communityCulture?.storytellingArc?.openingMove || null,
      firstSentenceExcerpt: firstSentence.slice(0, 220),
    },
    narrativeBeatAudits: beatAudits,
    fatalRejectionTriggerAudit: fatalTriggerAudit,
    subfieldMustHaveAudit: subfieldCheckResults,
    championTriggerAudit,
    subfieldMismatch,
    classicPitfallsToAvoid: venueSpec?.communityCulture?.storytellingArc?.classicPitfalls || [],
    winningStoryBlueprint: {
      headline: `How to Tell a Winning Story at ${venueName}`,
      coreCommunityRule: venueSpec?.communityCulture?.unwrittenNorms?.[0]
        || `Win at ${venueName} by pairing one sharp ${targetProfile.label} insight with undeniable empirical/formal evidence and candid boundaries.`,
      sectionBySectionCoaching,
      championMakeoverChecklist: championTriggerAudit.slice(0, 4).map((c) => c.suggestion),
    },
  };
}
