import { evaluateMathGate } from '../council/math-gate.mjs';

const FORCED_SCORES = Object.freeze([-3, -2, -1, 1, 2, 3]);
const FORBIDDEN_PROTO_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

const CONCRETE_EVIDENCE_PATTERNS = Object.freeze([
  /(?<![A-Za-z0-9_])\d+(?:\.\d+)?\s*(?:%|×|pp|points?|x|ms|us|ns|s|gb|mb|flops?|fps|iops|hz|db|ndcg|f1|auc|ece|nll|map|psnr|ssim)(?![A-Za-z0-9_])/gi,
  /(?<![A-Za-z0-9_])(?:table\s*(?:r?\d+|[a-z]\d*)|tab\.?\s*(?:r?\d+|[a-z]\d*)|figure\s*(?:r?\d+|[a-z]\d*)|fig\.?\s*(?:r?\d+|[a-z]\d*)|section\s*\d+(?:\.\d+)?|sec\.?\s*\d+(?:\.\d+)?|appendix\s*[a-z\d]+|app\.?\s*[a-z\d]+|theorem\s*\d+|thm\.?\s*\d+|lemma\s*\d+|lem\.?\s*\d+|proposition\s*\d+|prop\.?\s*\d+|corollary\s*\d+|cor\.?\s*\d+|alg\.?\s*\d+|eq\.?\s*\(?\d+\)?)(?![A-Za-z0-9_])/gi,
  /\[SEC:\d+\]/gi,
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

  // (b) Evidence Grounding (0..100)
  const evidenceHits = countConcreteEvidenceHits(seg);
  const promiseHits = (seg.match(BARE_PROMISE_RE) || []).length;
  const barePromiseOnly = promiseHits > 0 && evidenceHits === 0;

  let evidenceGrounding = 20 + Math.min(4, evidenceHits) * 20;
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
    defensiveDetected: defensiveHits > 0,
    sycophanticDetected: sycophanticHits > 0,
    overclaimDetected: overclaimHits > 0,
    suggestedWordingUpgrade: composite >= 78 && status === 'RESOLVED'
      ? 'Response is direct, evidence-grounded, and well-calibrated; keep concise and highlight exact table/section anchors for the Area Chair.'
      : buildRebuttalRewriteSuggestion(concern, status, { barePromiseOnly, defensiveHits, sycophanticHits, overclaimHits }),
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

  // 2. Audit every concern on the 4 axes
  const concernAudits = concerns.map((c) => {
    const scoped = c.seatId === 'area-chair'
      ? { segments: allSegments, dedicatedPerSeat: false }
      : getSegmentsForSeat(c.seatId);
    const matchInfo = matchBestRebuttalSegment(c, scoped.segments, { dedicatedPerSeat: scoped.dedicatedPerSeat });
    const evalRes = evaluateRebuttalResponse(c, matchInfo);
    return {
      source: c.source,
      seatId: c.seatId,
      findingId: c.findingId,
      severity: c.severity,
      anchor: c.anchor,
      concernSummary: c.summary,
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
        defensiveDetected: evalRes.defensiveDetected,
        sycophanticDetected: evalRes.sycophanticDetected,
        overclaimDetected: evalRes.overclaimDetected,
      },
      suggestedWordingUpgrade: evalRes.suggestedWordingUpgrade,
    };
  });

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
      confidence: conf,
      flipIf: String(mg.flipIf || ''),
      beforeScore: origScore,
      predictedAfterScore: predictedScore,
      scoreStepsMoved: stepDelta,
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

  // Calibrated flip probability (0.00..0.95)
  let flipProbability = 0.08;
  if (decisionFlipped && remainingVetoBlockers.length === 0) {
    flipProbability = Math.min(0.92, 0.55 + (overallRebuttalScores.composite / 100) * 0.37);
  } else if (decisionFlipped) {
    flipProbability = Math.min(0.75, 0.40 + (overallRebuttalScores.composite / 100) * 0.30);
  } else if (afterRank === beforeRank && beforeRank >= 2) {
    flipProbability = Math.min(0.88, 0.50 + (overallRebuttalScores.composite / 100) * 0.35);
  } else {
    const resolvedRatio = concernAudits.length > 0
      ? concernAudits.filter((a) => a.resolutionStatus === 'RESOLVED').length / concernAudits.length
      : 0;
    flipProbability = Math.max(0.05, Math.min(0.45, resolvedRatio * 0.40 + (overallRebuttalScores.evidenceGrounding / 100) * 0.12));
  }
  flipProbability = Math.round(flipProbability * 100) / 100;

  const highLeverageNextSteps = concernAudits
    .filter((a) => a.resolutionStatus !== 'RESOLVED')
    .sort((a, b) => (a.severity === 'P0' ? -1 : b.severity === 'P0' ? 1 : a.compositeScore - b.compositeScore))
    .slice(0, 5)
    .map((a) => `[${a.seatId} ${a.findingId} (${a.severity})] ${a.suggestedWordingUpgrade}`);

  return {
    schemaVersion: '1.0.0',
    venueId: venueSpec?.id || reviewReport?.venue?.id || null,
    venueName: venueSpec?.name || reviewReport?.venue?.name || 'Target Venue',
    model,
    manuscriptProvided: Boolean(manuscript),
    estimatedCostUsd,
    decisionFlipped,
    flipProbability,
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
