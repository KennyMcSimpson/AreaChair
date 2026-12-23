import { loadRegistry, listVenues, VALID_SUBFIELDS } from './registry.mjs';

const SUBFIELD_DISCRIMINATORS = Object.freeze({
  'ai-ml': [
    'neural network', 'deep learning', 'machine learning', 'reinforcement learning', 'policy gradient',
    'gradient descent', 'stochastic gradient', 'optimization', 'convergence rate', 'sample complexity',
    'generalization bound', 'pac bound', 'loss landscape', 'variational inference', 'bayesian',
    'diffusion model', 'generative model', 'representation learning', 'contrastive learning',
    'self-supervised', 'foundation model', 'fine-tuning', 'rlhf', 'scaling law', 'meta-learning',
    'transformer', 'attention mechanism', 'in-context learning', 'world model', 'gaussian process',
    'offline rl', 'markov decision', 'bandit', 'minimax', 'kernel method', 'regularization',
    'neurips', 'icml', 'iclr', 'aaai', 'ijcai', 'jmlr', 'tmlr',
  ],
  cv: [
    'computer vision', 'image classification', 'object detection', 'semantic segmentation',
    'instance segmentation', 'panoptic segmentation', '3d reconstruction', 'nerf', 'neural radiance',
    'gaussian splatting', 'point cloud', 'pose estimation', 'optical flow', 'depth estimation',
    'super-resolution', 'image generation', 'video generation', 'text-to-image', 'vision transformer',
    'vision-language', 'multimodal', 'imagenet', 'coco', 'ade20k', 'scannet', 'psnr', 'ssim',
    'lpips', 'fid', 'miou', 'stereo matching', 'visual tracking', 'novel view synthesis',
    'cvpr', 'iccv', 'eccv', 'tpami',
  ],
  nlp: [
    'natural language', 'computational linguistics', 'language model', 'large language model',
    'machine translation', 'question answering', 'summarization', 'dependency parsing',
    'named entity', 'coreference', 'tokenization', 'prompting', 'chain-of-thought',
    'retrieval-augmented', 'multilingual', 'cross-lingual', 'dialogue', 'hallucination',
    'instruction tuning', 'corpus', 'human evaluation', 'annotator', 'inter-annotator',
    'bleu', 'rouge', 'bertscore', 'perplexity', 'mmlu', 'gsm8k', 'linguistic', 'semantics',
    'pragmatics', 'discourse', 'morphological', 'acl', 'emnlp', 'naacl', 'tacl',
  ],
  'systems-net-arch': [
    'operating system', 'linux kernel', 'distributed system', 'consensus protocol', 'raft', 'paxos',
    'file system', 'storage system', 'ssd', 'nvme', 'flash translation', 'write amplification',
    'crash consistency', 'fsync', 'tail latency', 'p99', 'p999', 'throughput', 'rdma', 'ebpf',
    'datacenter network', 'congestion control', 'bgp', 'routing', 'programmable switch', 'smartnic',
    'p4', 'microarchitecture', 'cache coherence', 'dram', 'hbm', 'cxl', 'memory hierarchy',
    'gpu cluster', 'llm serving', 'kv cache', 'kv-cache', 'virtualization', 'container',
    'serverless', 'scheduling', 'systolic array', 'rtl', 'verilog', 'gem5', 'area and power',
    'osdi', 'sosp', 'nsdi', 'sigcomm', 'asplos', 'eurosys', 'fast', 'isca', 'tocs',
  ],
  'security-privacy': [
    'threat model', 'adversary', 'adaptive adversary', 'vulnerability', 'exploit', 'zero-day',
    'responsible disclosure', 'side-channel', 'spectre', 'meltdown', 'cache timing', 'fuzzing',
    'malware', 'intrusion detection', 'authentication', 'tls', 'dns security', 'trusted execution',
    'enclave', 'sgx', 'memory safety', 'buffer overflow', 'sandbox', 'isolation',
    'cryptography', 'encryption', 'zero-knowledge', 'zk-snark', 'multi-party computation',
    'differential privacy', 'membership inference', 'model extraction', 'data poisoning',
    'backdoor attack', 'adversarial example', 'watermarking', 'deepfake detection', 'forensics',
    'oakland', 'usenix security', 'ccs', 'ndss', 'tifs',
  ],
  'se-pl': [
    'software engineering', 'programming language', 'type system', 'type inference', 'gradual typing',
    'operational semantics', 'denotational semantics', 'separation logic', 'lambda calculus',
    'soundness proof', 'progress and preservation', 'mechanized proof', 'coq', 'lean', 'isabelle',
    'compiler', 'compiler pass', 'llvm', 'mlir', 'bytecode', 'garbage collection', 'jit compiler',
    'static analysis', 'abstract interpretation', 'symbolic execution', 'smt solver', 'z3',
    'program synthesis', 'program repair', 'automated testing', 'test generation', 'bug detection',
    'bug localization', 'code review', 'pull request', 'refactoring', 'developer study',
    'threats to validity', 'replication package', 'software repository', 'mutation testing',
    'icse', 'fse', 'ase', 'popl', 'pldi', 'oopsla', 'tse', 'tosem',
  ],
  'db-dm-ir': [
    'database', 'relational database', 'sql', 'query optimization', 'query optimizer', 'query engine',
    'b-tree', 'lsm-tree', 'index structure', 'learned index', 'transaction processing',
    'concurrency control', 'mvcc', 'serializability', 'oltp', 'olap', 'tpc-c', 'tpc-h', 'ycsb',
    'postgresql', 'rocksdb', 'duckdb', 'lakehouse', 'vector search', 'approximate nearest neighbor',
    'hnsw', 'graph mining', 'data mining', 'recommender system', 'collaborative filtering',
    'anomaly detection', 'information retrieval', 'search engine', 'document ranking', 'bm25',
    'splade', 'dense retrieval', 'ms marco', 'beir', 'trec', 'ndcg', 'mrr', 'online a/b test',
    'sigmod', 'vldb', 'pvldb', 'kdd', 'sigir', 'tkde',
  ],
  'hci-graphics': [
    'human-computer interaction', 'user study', 'participants', 'usability', 'accessibility',
    'ethnography', 'semi-structured interview', 'thematic analysis', 'participatory design',
    'co-design', 'human-ai interaction', 'positionality', 'irb', 'likert', 'wizard-of-oz',
    'interactive system', 'user interface', 'authoring tool', 'haptics', 'fabrication',
    'mixed reality', 'virtual reality', 'augmented reality', 'visualization', 'visual analytics',
    'colormap', 'perceptual study', 'rendering', 'ray tracing', 'path tracing', 'monte carlo rendering',
    'geometry processing', 'triangle mesh', 'cloth simulation', 'fluid simulation', 'character animation',
    'shader', 'brdf', 'inverse rendering', 'chi', 'uist', 'siggraph', 'tvcg',
  ],
  'theory-robotics': [
    'theorem', 'lemma', 'corollary', 'hardness', 'lower bound', 'upper bound', 'approximation ratio',
    'approximation algorithm', 'competitive ratio', 'online algorithm', 'streaming algorithm',
    'sublinear algorithm', 'dynamic graph', 'spectral graph', 'expander graph', 'circuit complexity',
    'fine-grained complexity', 'seth', '3-sum', 'unique games', 'np-hard', 'polynomial time',
    'fpt', 'quantum complexity', 'mechanism design', 'proof technique', 'technical overview',
    'stoc', 'focs', 'soda',
    'robotics', 'real robot', 'physical robot', 'robot manipulation', 'dexterous manipulation',
    'legged locomotion', 'quadruped', 'humanoid', 'grasping', 'sim-to-real', 'motion planning',
    'trajectory optimization', 'model predictive control', 'slam', 'lidar', 'odometry',
    'kinematics', 'inverse kinematics', 'tactile sensing', 'visuomotor', 'drone', 'uav',
    'actuator', 'hardware trial', 'rss', 'icra', 'ijrr',
  ],
});

const SUB_TRACK_SPLITS = Object.freeze({
  theory: [
    'theorem', 'lemma', 'corollary', 'lower bound', 'upper bound', 'approximation algorithm',
    'approximation ratio', 'competitive ratio', 'online algorithm', 'streaming algorithm',
    'sublinear', 'dynamic graph', 'spectral graph', 'expander', 'circuit complexity',
    'fine-grained complexity', 'seth', 'unique games', 'np-hard', 'polynomial time',
    'proof technique', 'technical overview', 'stoc', 'focs', 'soda',
  ],
  robotics: [
    'robotics', 'robot', 'manipulation', 'locomotion', 'quadruped', 'humanoid', 'grasping',
    'sim-to-real', 'motion planning', 'trajectory optimization', 'mpc', 'slam', 'lidar',
    'odometry', 'kinematics', 'tactile', 'visuomotor', 'drone', 'uav', 'actuator',
    'hardware trial', 'real-world robot', 'rss', 'icra', 'ijrr',
  ],
  pl: [
    'type system', 'type inference', 'operational semantics', 'denotational semantics',
    'separation logic', 'lambda calculus', 'soundness proof', 'progress and preservation',
    'coq', 'lean', 'isabelle', 'compiler', 'llvm', 'mlir', 'garbage collection', 'jit',
    'abstract interpretation', 'program synthesis', 'popl', 'pldi', 'oopsla',
  ],
  se: [
    'software engineering', 'developer study', 'threats to validity', 'replication package',
    'pull request', 'code review', 'program repair', 'bug localization', 'bug detection',
    'automated testing', 'test generation', 'mutation testing', 'software repository',
    'icse', 'fse', 'ase', 'tse', 'tosem',
  ],
  hci: [
    'human-computer interaction', 'user study', 'participants', 'usability', 'accessibility',
    'ethnography', 'interview', 'thematic analysis', 'participatory design', 'positionality',
    'irb', 'likert', 'human-ai interaction', 'interactive system', 'haptics', 'fabrication',
    'chi', 'uist',
  ],
  graphics: [
    'rendering', 'ray tracing', 'path tracing', 'geometry processing', 'mesh', 'cloth simulation',
    'fluid simulation', 'animation', 'shader', 'brdf', 'inverse rendering', 'visualization',
    'visual analytics', 'colormap', 'perceptual study', 'siggraph', 'tvcg',
  ],
  systems_net: ['nsdi', 'sigcomm', 'congestion control', 'bgp', 'routing', 'p4', 'programmable switch', 'smartnic', 'rdma', 'datacenter network', 'packet'],
  systems_storage: ['fast', 'storage', 'file system', 'ssd', 'nvme', 'flash', 'write amplification', 'crash consistency', 'fsync', 'erasure coding'],
  systems_arch: ['isca', 'asplos', 'microarchitecture', 'cache coherence', 'dram', 'hbm', 'cxl', 'rtl', 'verilog', 'asic', 'ppa', 'systolic array', 'gem5', 'isa'],
  systems_os: ['osdi', 'sosp', 'eurosys', 'tocs', 'operating system', 'kernel', 'distributed system', 'consensus', 'raft', 'paxos', 'tail latency', 'ebpf', 'virtualization'],
  db: ['sigmod', 'vldb', 'pvldb', 'tkde', 'database', 'sql', 'query optimizer', 'query engine', 'b-tree', 'lsm-tree', 'transaction', 'mvcc', 'oltp', 'olap', 'tpc-c', 'tpc-h', 'ycsb', 'postgresql', 'rocksdb'],
  dm_ir: ['kdd', 'sigir', 'data mining', 'recommender', 'graph mining', 'anomaly detection', 'information retrieval', 'bm25', 'dense retrieval', 'ms marco', 'beir', 'trec', 'ndcg', 'ranking', 'search'],
});

const VENUE_SUBTRACK = Object.freeze({
  stoc: 'theory', focs: 'theory', soda: 'theory',
  rss: 'robotics', icra: 'robotics', ijrr: 'robotics',
  popl: 'pl', pldi: 'pl', oopsla: 'pl',
  icse: 'se', fse: 'se', ase: 'se', tse: 'se', tosem: 'se',
  chi: 'hci', uist: 'hci',
  siggraph: 'graphics', tvcg: 'graphics',
  nsdi: 'systems_net', sigcomm: 'systems_net',
  fast: 'systems_storage',
  isca: 'systems_arch', asplos: 'systems_arch',
  osdi: 'systems_os', sosp: 'systems_os', eurosys: 'systems_os', tocs: 'systems_os',
  sigmod: 'db', vldb: 'db', tkde: 'db',
  kdd: 'dm_ir', sigir: 'dm_ir',
});

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function countTermHits(text, term) {
  if (!text || !term) return 0;
  const clean = term.trim().toLowerCase();
  if (!clean) return 0;
  const pattern = new RegExp(`(?<![a-z0-9])${escapeRegex(clean)}(?![a-z0-9])`, 'g');
  const matches = text.match(pattern);
  return matches ? matches.length : 0;
}

function normalizeManuscriptInput(manuscript) {
  if (typeof manuscript === 'string') {
    const words = manuscript.trim().split(/\s+/).filter(Boolean).length;
    return {
      title: '',
      abstract: manuscript,
      bodyText: manuscript,
      sectionTitles: [],
      codeFiles: [],
      bodyWords: words,
      estimatedBodyPages: words > 450 ? Number((words / 700).toFixed(1)) : null,
      exactPdfPages: null,
      lengthMode: words > 450 ? 'full' : 'abstract_only',
    };
  }

  const obj = manuscript && typeof manuscript === 'object' ? manuscript : {};
  const title = String(obj.title || '');
  const abstract = String(obj.abstract || '');
  const bodyText = String(obj.manuscriptText || obj.text || '');
  const sectionTitles = Array.isArray(obj.sections)
    ? obj.sections.map((s) => String((s && s.title) || '')).filter(Boolean)
    : [];
  const codeFiles = Array.isArray(obj.codeFiles) ? obj.codeFiles : [];

  const combined = `${title}\n${abstract}\n${bodyText}`.trim();
  const countedWords = combined ? combined.split(/\s+/).filter(Boolean).length : 0;
  const metrics = obj.metrics || {};
  const bodyWords = Number.isFinite(metrics.bodyWords)
    ? metrics.bodyWords
    : Number.isFinite(obj.bodyWords)
      ? obj.bodyWords
      : countedWords;
  const exactPdfPages = Number.isFinite(metrics.exactPdfPages) ? metrics.exactPdfPages : null;
  const estimatedBodyPages = Number.isFinite(metrics.estimatedBodyPages)
    ? metrics.estimatedBodyPages
    : Number.isFinite(obj.estimatedBodyPages)
      ? obj.estimatedBodyPages
      : bodyWords > 450
        ? Number((bodyWords / 700).toFixed(1))
        : null;

  const lengthMode =
    exactPdfPages !== null || (estimatedBodyPages !== null && bodyWords >= 500)
      ? 'full'
      : 'abstract_only';

  return {
    title,
    abstract,
    bodyText,
    sectionTitles,
    codeFiles,
    bodyWords,
    estimatedBodyPages: exactPdfPages ?? estimatedBodyPages,
    exactPdfPages,
    lengthMode,
  };
}

function detectStructuralSignals(norm) {
  const full = `${norm.title}\n${norm.abstract}\n${norm.bodyText}`.toLowerCase();
  const secJoined = norm.sectionTitles.join(' \n ').toLowerCase();

  const hasPattern = (re) => re.test(full);
  const hasSec = (re) => re.test(secJoined) || re.test(full);

  return {
    hasMathProofs: hasPattern(/\\begin\{(?:theorem|lemma|proof|proposition)\}|\b(?:theorem|lemma|corollary|lower bound|upper bound|proof technique|soundness proof|convergence rate|polynomial time)\b/),
    hasEmpiricalBenchmarks: hasPattern(/\b(?:ablation|baseline|benchmark|accuracy|f1|bleu|psnr|ssim|fid|miou|ndcg|tpc-c|tpc-h|ycsb|imagenet|ms marco|beir|outperforms|speedup)\b/),
    hasSystemPrototype: norm.codeFiles.length > 0 || hasPattern(/\b(?:prototype|implementation|throughput|tail latency|p99|kernel|rdma|ebpf|nvme|ssd|hardware testbed|cluster|serving|compiler|runtime)\b/),
    hasThreatModel: hasPattern(/\b(?:threat model|adversary|attacker|vulnerability|exploit|responsible disclosure|adaptive attack|differential privacy|side-channel|zero-knowledge|cryptograph)\b/),
    hasUserStudy: hasPattern(/\b(?:user study|participants|irb|semi-structured interview|thematic analysis|usability|likert|ethnograph|participatory design|human-computer interaction|positionality)\b/),
    hasRobotHardware: hasPattern(/\b(?:real robot|physical robot|hardware trial|sim-to-real|manipulation|locomotion|quadruped|humanoid|grasping|actuator|motion planning|slam|lidar)\b/),
    hasVisualEvidence: hasPattern(/\b(?:figure 1|teaser|rendering|ray tracing|mesh|qualitative comparison|video figure|visual analytics|colormap|shader|3d reconstruction|gaussian splatting)\b/),
    hasBlindingLeak: hasPattern(/github\.com\/[a-z0-9_-]+\/[a-z0-9._-]+|our\s+previous\s+work\s+in|university\s+of\s+|supported\s+by\s+(?:nsf|grant|darpa)/),
    sectionsPresent: {
      limitations: hasSec(/\blimitations?\b/),
      ethics: hasSec(/\bethic(?:s|al)\b|\bbroader\s+impact\b|\birb\b|\bresponsible\s+disclosure\b/),
      threat_model: hasSec(/\bthreat\s+model\b|\badversary\s+model\b|\bsecurity\s+model\b/),
      open_science: hasSec(/\bopen\s+science\b|\bartifact\s+availability\b|\breplication\s+package\b|\bdata\s+availability\b/),
      threats_to_validity: hasSec(/\bthreats?\s+to\s+validity\b/),
      data_availability: hasSec(/\bdata\s+availability\b|\breplication\s+package\b|\bartifact\s+availability\b|\bopen\s+science\b/),
      artifact_availability: hasSec(/\bartifact\s+availability\b|\bcode\s+availability\b|\breplication\s+package\b/),
      technical_overview: hasSec(/\btechnical\s+overview\b|\bproof\s+overview\b|\boverview\s+of\s+(?:our\s+)?(?:techniques|proofs)\b/),
      impact_statement: hasSec(/\bimpact\s+statement\b|\bbroader\s+impact\b/),
      broader_impact: hasSec(/\bbroader\s+impact\b|\bimpact\s+statement\b/),
      checklist: hasSec(/\bchecklist\b|\breproducibility\s+checklist\b/),
      reproducibility_checklist: hasSec(/\breproducibility\s+checklist\b|\bchecklist\b/),
      extension_cover_letter: hasSec(/\bextension\b|\b30%\b|\bconference\s+version\b/),
      supplemental_materials: hasSec(/\bsupplemental\b|\bsupplementary\b|\bappendix\b/),
    },
  };
}

function scoreTermSet(titleLow, abstractLow, bodyLow, terms) {
  let raw = 0;
  const matched = [];
  for (const term of terms) {
    const tHits = countTermHits(titleLow, term);
    const aHits = countTermHits(abstractLow, term);
    const bHits = countTermHits(bodyLow, term);
    if (tHits + aHits + bHits > 0) {
      // Saturate repeated single-term occurrences so broad coverage beats one repeated buzzword
      const contribution =
        Math.min(tHits, 2) * 3.2 +
        Math.min(aHits, 3) * 1.8 +
        Math.min(bHits, 4) * 0.8;
      // Multi-word domain phrases carry stronger specificity
      const phraseBoost = term.includes(' ') || term.includes('-') ? 1.45 : 1.0;
      raw += contribution * phraseBoost;
      matched.push(term);
    }
  }
  return { raw, matched };
}

function computeLengthReadiness(norm, venue) {
  const hg = venue.hardGates;
  const notesFit = [];
  const notesBlock = [];

  if (norm.lengthMode === 'abstract_only') {
    if (venue.kind === 'journal') {
      return {
        score: 68,
        notesFit: [],
        notesBlock: ['Abstract-only input: full archival depth cannot yet be verified for a journal target.'],
      };
    }
    return { score: 74, notesFit: [], notesBlock: [] };
  }

  const pages = norm.estimatedBodyPages;
  const words = norm.bodyWords;

  if (hg.pageLimitType === 'word_limit' && hg.maxWords) {
    const ratio = words / hg.maxWords;
    if (ratio >= 0.45 && ratio <= 1.05) {
      notesFit.push(`Word count (~${words}w) fits ${venue.name}'s proportionate word cap (${hg.maxWords}w).`);
      return { score: 94, notesFit, notesBlock };
    }
    if (ratio > 1.05 && ratio <= 1.25) {
      notesBlock.push(`Length (~${words}w) slightly exceeds ${venue.name}'s ${hg.maxWords}w guideline.`);
      return { score: 66, notesFit, notesBlock };
    }
    if (ratio > 1.25) {
      notesBlock.push(`Length (~${words}w) exceeds ${venue.name}'s ${hg.maxWords}w cap by >25%.`);
      return { score: 40, notesFit, notesBlock };
    }
    notesBlock.push(`Draft (~${words}w) appears shorter than typical ${venue.name} full papers.`);
    return { score: 58, notesFit, notesBlock };
  }

  if (hg.maxBodyPages === null) {
    // Open-ended archival journal like JMLR
    if (pages >= 15) {
      notesFit.push(`Manuscript depth (~${pages}p) aligns well with ${venue.name}'s archival canvas.`);
      return { score: 92, notesFit, notesBlock };
    }
    notesBlock.push(`Draft (~${pages}p) is conference-length; ${venue.name} expects deeper archival completeness.`);
    return { score: 56, notesFit, notesBlock };
  }

  const ratio = pages / hg.maxBodyPages;
  if (venue.kind === 'journal') {
    if (pages >= Math.min(10, hg.maxBodyPages * 0.5) && ratio <= 1.1) {
      notesFit.push(`Length (~${pages}p) fits ${venue.name}'s archival scope (cap ${hg.maxBodyPages}p).`);
      return { score: 90, notesFit, notesBlock };
    }
    if (pages < 8) {
      notesBlock.push(`At ~${pages}p, manuscript looks conference-sized; ${venue.name} expects archival depth${hg.extensionRequirementPct ? ` (>=${hg.extensionRequirementPct}% new content if extending a conference paper)` : ''}.`);
      return { score: 54, notesFit, notesBlock };
    }
    if (ratio > 1.15) {
      notesBlock.push(`Length (~${pages}p) exceeds ${venue.name}'s ${hg.maxBodyPages}p initial submission limit.`);
      return { score: 52, notesFit, notesBlock };
    }
    return { score: 78, notesFit, notesBlock };
  }

  // Conference length fit
  if (ratio >= 0.65 && ratio <= 1.03) {
    notesFit.push(`Body length (~${pages}p) matches ${venue.name}'s ${hg.maxBodyPages}-page limit.`);
    return { score: 95, notesFit, notesBlock };
  }
  if (ratio > 1.03 && ratio <= 1.2) {
    notesBlock.push(`Body length (~${pages}p) is ~${(pages - hg.maxBodyPages).toFixed(1)}p over ${venue.name}'s ${hg.maxBodyPages}p cap (tightening needed).`);
    return { score: 65, notesFit, notesBlock };
  }
  if (ratio > 1.2) {
    notesBlock.push(`Body length (~${pages}p) substantially exceeds ${venue.name}'s strict ${hg.maxBodyPages}p limit.`);
    return { score: 35, notesFit, notesBlock };
  }
  if (ratio < 0.45) {
    notesBlock.push(`Body length (~${pages}p) is noticeably thin for ${venue.name}'s ${hg.maxBodyPages}p full-paper bar.`);
    return { score: 58, notesFit, notesBlock };
  }
  return { score: 80, notesFit, notesBlock };
}

function computeArtifactSignalFit(signals, venue) {
  let score = 62;
  const fit = [];
  const block = [];
  const sf = venue.subfield;
  const subtrack = VENUE_SUBTRACK[venue.id] || null;

  if (sf === 'ai-ml') {
    if (signals.hasEmpiricalBenchmarks) { score += 18; fit.push('Contains benchmark/ablation evaluation signals expected in AI/ML.'); }
    if (signals.hasMathProofs) { score += 14; fit.push('Includes formal theoretical analysis valued by ML reviewers.'); }
    if (!signals.hasEmpiricalBenchmarks && !signals.hasMathProofs) {
      score -= 18; block.push('Lacks clear empirical benchmark/ablation or theoretical proof signals.');
    }
  } else if (sf === 'cv') {
    if (signals.hasVisualEvidence) { score += 20; fit.push('Visual/qualitative evidence signals match CV community expectations.'); }
    if (signals.hasEmpiricalBenchmarks) { score += 15; }
    if (!signals.hasVisualEvidence) { score -= 12; block.push('Ensure high-contrast Figure 1 teaser and zoomed qualitative visual comparisons.'); }
  } else if (sf === 'nlp') {
    if (signals.hasEmpiricalBenchmarks) { score += 18; }
    if (signals.sectionsPresent.limitations) { score += 12; fit.push('Includes explicit Limitations framing required across ACL/ARR venues.'); }
  } else if (sf === 'systems-net-arch') {
    if (signals.hasSystemPrototype) { score += 26; fit.push('Real-system prototype/throughput/latency signals align with systems PC standards.'); }
    else { score -= 22; block.push('Systems PCs heavily penalize papers without a real prototype and end-to-end workload evaluation.'); }
    if (signals.hasEmpiricalBenchmarks) { score += 8; }
  } else if (sf === 'security-privacy') {
    if (signals.hasThreatModel) { score += 26; fit.push('Explicit threat-model / adversarial framing aligns with Top-4 Security venues.'); }
    else { score -= 26; block.push('Missing explicit Threat Model / adversary framing — a primary Security rejection trigger.'); }
    if (signals.hasSystemPrototype || signals.hasMathProofs) { score += 10; }
  } else if (sf === 'se-pl') {
    if (subtrack === 'pl') {
      if (signals.hasMathProofs) { score += 22; fit.push('Formal semantics/proof signals match SIGPLAN expectations.'); }
      else { score -= 14; block.push('SIGPLAN venues expect clear formalism/soundness arguments paired with a motivating example.'); }
      if (venue.id === 'pldi' && signals.hasSystemPrototype) { score += 14; }
    } else {
      if (signals.hasSystemPrototype || signals.hasEmpiricalBenchmarks) { score += 18; }
      if (signals.sectionsPresent.threats_to_validity) { score += 14; fit.push('Addresses Threats to Validity expected by SE committees.'); }
      else { score -= 8; block.push('SE venues strictly audit 4-axis Threats to Validity and replication packages.'); }
    }
  } else if (sf === 'db-dm-ir') {
    if (signals.hasEmpiricalBenchmarks) { score += 20; fit.push('Benchmarking and scalability signals fit DB/DM/IR expectations.'); }
    if (signals.hasSystemPrototype) { score += 14; }
  } else if (sf === 'hci-graphics') {
    if (subtrack === 'hci') {
      if (signals.hasUserStudy) { score += 28; fit.push('Human-centered study / IRB / participant signals fit CHI/UIST norms.'); }
      else { score -= 22; block.push('HCI venues require clear participant methodology or declared Wobbrock contribution alignment.'); }
    } else {
      if (signals.hasVisualEvidence) { score += 24; fit.push('Visual/rendering/perceptual evidence aligns with Graphics/Vis review criteria.'); }
      else { score -= 18; block.push('Graphics/Vis venues require compelling visual proof and supplemental video comparisons.'); }
    }
  } else if (sf === 'theory-robotics') {
    if (subtrack === 'theory') {
      if (signals.hasMathProofs) { score += 30; fit.push('Theorem/proof structure aligns with STOC/FOCS/SODA standards.'); }
      else { score -= 35; block.push('Theory conferences require rigorous theorems, full proofs, and a self-contained Technical Overview.'); }
    } else {
      if (signals.hasRobotHardware) { score += 28; fit.push('Embodied physical/sim-to-real robotics signals align with RSS/ICRA/IJRR.'); }
      else { score -= 25; block.push('Top robotics venues penalize simulation-only results without physical robot hardware validation.'); }
    }
  }

  return { score: Math.max(0, Math.min(100, score)), fit, block };
}

function computeGateReadiness(norm, signals, venue) {
  let score = 92;
  const block = [];
  const hg = venue.hardGates;

  if (hg.blinding === 'double-blind' && signals.hasBlindingLeak) {
    score -= 22;
    block.push(`Double-blind requirement: detected potential identifying URL/acknowledgment text that must be anonymized.`);
  }

  if (norm.lengthMode === 'full') {
    const missing = [];
    for (const req of hg.mandatorySections || []) {
      if (req === 'extension_cover_letter' && venue.kind === 'journal') continue;
      if (!signals.sectionsPresent[req]) {
        missing.push(req);
      }
    }
    if (missing.length > 0) {
      score -= Math.min(40, missing.length * 14);
      block.push(`Missing mandatory ${venue.name} section(s): ${missing.join(', ')}.`);
    }
  }

  if (hg.artifactEvaluation === 'mandatory' && !signals.hasSystemPrototype && !signals.sectionsPresent.open_science) {
    score -= 12;
    block.push(`${venue.name} mandates artifact/replication availability upon acceptance.`);
  }

  return { score: Math.max(10, Math.min(100, score)), block };
}

function computePrestigeScore(venue) {
  let score = venue.rankings.core === 'A*' ? 94 : 84;
  if (venue.rankings.ccf === 'A') score += 6;
  else if (venue.rankings.ccf === 'B') score += 2;
  return Math.min(100, score);
}

/**
 * $0 deterministic multi-signal venue matcher across all 52 CORE A/A* CS venues.
 */
export function matchVenues(manuscript, opts = {}) {
  const reg = loadRegistry(opts.rootDir);
  const norm = normalizeManuscriptInput(manuscript);
  const signals = detectStructuralSignals(norm);

  const titleLow = norm.title.toLowerCase();
  const abstractLow = norm.abstract.toLowerCase();
  const bodyLow = norm.bodyText.toLowerCase();

  // Score all 9 subfields first
  const subfieldRawScores = new Map();
  const subfieldMatchedTerms = new Map();
  let maxSubfieldRaw = 0;

  for (const sf of VALID_SUBFIELDS) {
    const soul = reg.souls.get(sf);
    const terms = Array.from(
      new Set([
        ...(SUBFIELD_DISCRIMINATORS[sf] || []),
        ...((soul && soul.matcherKeywords) || []),
      ])
    );
    const { raw, matched } = scoreTermSet(titleLow, abstractLow, bodyLow, terms);
    subfieldRawScores.set(sf, raw);
    subfieldMatchedTerms.set(sf, matched);
    if (raw > maxSubfieldRaw) maxSubfieldRaw = raw;
  }

  // Score sub-tracks for finer disambiguation within multi-community subfields
  const subtrackScores = new Map();
  for (const [track, terms] of Object.entries(SUB_TRACK_SPLITS)) {
    subtrackScores.set(track, scoreTermSet(titleLow, abstractLow, bodyLow, terms));
  }

  const detectedSubfields = VALID_SUBFIELDS.map((sf) => {
    const raw = subfieldRawScores.get(sf) || 0;
    const soul = reg.souls.get(sf);
    const normalized = maxSubfieldRaw > 0 ? Math.round((raw / maxSubfieldRaw) * 1000) / 10 : 0;
    return {
      subfield: sf,
      displayName: (soul && soul.displayName) || sf,
      score: normalized,
      rawScore: Math.round(raw * 100) / 100,
      matchedTerms: (subfieldMatchedTerms.get(sf) || []).slice(0, 10),
    };
  }).sort((a, b) => b.rawScore - a.rawScore);

  const candidates = listVenues(
    {
      kind: opts.kind || 'all',
      subfield: opts.subfield || 'all',
      core: opts.core || 'all',
      ccf: opts.ccf || 'all',
    },
    opts.rootDir
  );

  const scored = candidates.map((venue) => {
    const sfRaw = subfieldRawScores.get(venue.subfield) || 0;
    const sfNorm = maxSubfieldRaw > 0 ? (sfRaw / maxSubfieldRaw) * 100 : 20;

    const venueTerms = (venue.matcherSignals && venue.matcherSignals.venueKeywords) || [];
    const { raw: venueRaw, matched: venueMatched } = scoreTermSet(titleLow, abstractLow, bodyLow, venueTerms);

    // Sub-track precision adjustment (separates Theory vs Robotics, PL vs SE, HCI vs Graphics, DB vs IR, OS vs Net vs Storage vs Arch)
    let subtrackBoost = 0;
    const track = VENUE_SUBTRACK[venue.id];
    let trackMatched = [];
    if (track) {
      const ownTrack = subtrackScores.get(track) || { raw: 0, matched: [] };
      trackMatched = ownTrack.matched;
      const siblingGroups = {
        theory: ['robotics'],
        robotics: ['theory'],
        pl: ['se'],
        se: ['pl'],
        hci: ['graphics'],
        graphics: ['hci'],
        systems_net: ['systems_storage', 'systems_arch', 'systems_os'],
        systems_storage: ['systems_net', 'systems_arch', 'systems_os'],
        systems_arch: ['systems_net', 'systems_storage', 'systems_os'],
        systems_os: ['systems_net', 'systems_storage', 'systems_arch'],
        db: ['dm_ir'],
        dm_ir: ['db'],
      };
      const siblings = siblingGroups[track] || [];
      let siblingMax = 0;
      for (const sib of siblings) {
        const sibScore = (subtrackScores.get(sib) || { raw: 0 }).raw;
        if (sibScore > siblingMax) siblingMax = sibScore;
      }
      if (ownTrack.raw > 0 && ownTrack.raw >= siblingMax) {
        subtrackBoost = Math.min(20, 8 + ownTrack.raw * 1.2);
      } else if (siblingMax > 0 && ownTrack.raw === 0) {
        // Wrong half of a dual-culture subfield (e.g., Robotics paper vs STOC, or Graphics paper vs CHI)
        subtrackBoost = -42;
      } else if (siblingMax > ownTrack.raw * 2.2) {
        subtrackBoost = -22;
      }
    }

    const venueBonus = Math.min(24, venueRaw * 2.4);
    const domainFit = Math.max(0, Math.min(100, Math.round((sfNorm * 0.78 + venueBonus + subtrackBoost) * 10) / 10));

    const lengthRes = computeLengthReadiness(norm, venue);
    const signalRes = computeArtifactSignalFit(signals, venue);
    const gateRes = computeGateReadiness(norm, signals, venue);
    const prestigeScore = computePrestigeScore(venue);

    // Weighted overall score; gate total score smoothly if domainFit is very low
    let fitScore =
      domainFit * 0.50 +
      lengthRes.score * 0.14 +
      signalRes.score * 0.16 +
      gateRes.score * 0.10 +
      prestigeScore * 0.10;

    if (domainFit < 25) {
      fitScore = Math.min(fitScore, domainFit + 20);
    }
    fitScore = Math.round(fitScore * 10) / 10;

    const allMatched = Array.from(
      new Set([...venueMatched, ...trackMatched, ...(subfieldMatchedTerms.get(venue.subfield) || [])])
    ).slice(0, 12);

    const whyItFits = [];
    if (domainFit >= 70) {
      whyItFits.push(
        `Strong ${venue.subfieldDisplayName} alignment (${allMatched.slice(0, 5).join(', ')}).`
      );
    } else if (domainFit >= 45) {
      whyItFits.push(`Moderate topical overlap with ${venue.name} (${allMatched.slice(0, 4).join(', ')}).`);
    }
    whyItFits.push(...lengthRes.notesFit, ...signalRes.fit);
    if (whyItFits.length === 0) {
      whyItFits.push(`${venue.rankings.core} ${venue.kind} in ${venue.subfieldDisplayName} (${venue.platform}).`);
    }

    const whatBlocksIt = [...lengthRes.notesBlock, ...signalRes.block, ...gateRes.block];
    if (domainFit < 40) {
      whatBlocksIt.unshift(`Weak topical keyword fit for ${venue.name}; verify scope alignment before submitting.`);
    }

    return {
      venueId: venue.id,
      name: venue.name,
      fullName: venue.fullName,
      subfield: venue.subfield,
      subfieldDisplayName: venue.subfieldDisplayName,
      kind: venue.kind,
      isHybridJournalConference: venue.isHybridJournalConference,
      platform: venue.platform,
      rankings: venue.rankings,
      fitScore,
      subscores: {
        domainFit,
        lengthReadiness: lengthRes.score,
        artifactSignalFit: signalRes.score,
        gateReadiness: gateRes.score,
        prestigeCalibration: prestigeScore,
      },
      matchedKeywords: allMatched,
      whyItFits,
      whatBlocksIt,
    };
  });

  scored.sort((a, b) => {
    if (b.fitScore !== a.fitScore) return b.fitScore - a.fitScore;
    if (b.subscores.domainFit !== a.subscores.domainFit) return b.subscores.domainFit - a.subscores.domainFit;
    return b.subscores.prestigeCalibration - a.subscores.prestigeCalibration;
  });

  const topN = Number.isFinite(opts.top) && opts.top > 0 ? Math.floor(opts.top) : 6;
  const matches = scored.slice(0, topN).map((item, idx) => ({
    rank: idx + 1,
    ...item,
  }));

  return {
    schemaVersion: '1.0.0',
    detectedSubfields: detectedSubfields.slice(0, 4),
    detectedSignals: {
      hasMathProofs: signals.hasMathProofs,
      hasEmpiricalBenchmarks: signals.hasEmpiricalBenchmarks,
      hasSystemPrototype: signals.hasSystemPrototype,
      hasThreatModel: signals.hasThreatModel,
      hasUserStudy: signals.hasUserStudy,
      hasRobotHardware: signals.hasRobotHardware,
      hasVisualEvidence: signals.hasVisualEvidence,
      hasBlindingLeak: signals.hasBlindingLeak,
    },
    manuscriptMetrics: {
      bodyWords: norm.bodyWords,
      estimatedBodyPages: norm.estimatedBodyPages,
      exactPdfPages: norm.exactPdfPages,
      lengthMode: norm.lengthMode,
    },
    totalVenuesEvaluated: candidates.length,
    matches,
  };
}
