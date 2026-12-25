import { callProvider, parseModelSpec } from './providers.mjs';

const SEVERITY_ORDER = Object.freeze({ P0: 3, P1: 2, P2: 1 });

function normalizeVerdictToken(value) {
  return String(value || '')
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, '_');
}

const NEGATION_BEFORE_RE = /\b(?:not|no|cannot|can't|couldn't|never|unable\s+to|decline(?:s|d)?\s+to|refuse(?:s|d)?\s+to|do\s+not|does\s+not|did\s+not|will\s+not|won't|would\s+not|should\s+not|must\s+not|blocked\s+from|fails?\s+to|rather\s+than|instead\s+of|despite\s+(?:not\s+)?)\s*(?:be\s+|currently\s+|unconditionally\s+|a\s+|an\s+)?$/i;

// Guard against false-positive contradiction when an AC meta-review quotes a peer reviewer's stance
const PEER_ATTRIBUTION_BEFORE_RE = /\b(?:reviewer|seat|annotator|rater|referee|panelist)\s+[A-Za-z0-9._-]+\s+(?:strongly\s+|weakly\s+|initially\s+|originally\s+)?(?:had\s+|has\s+|gave\s+(?:a\s+)?|cast\s+(?:a\s+)?|scored\s+(?:as\s+)?|argued\s+for\s+|voted\s+(?:for\s+)?|proposed\s+)?$/i;

function hasUnnegatedMatch(text, regex) {
  regex.lastIndex = 0;
  let m;
  while ((m = regex.exec(text)) !== null) {
    const before = text.slice(Math.max(0, m.index - 64), m.index);
    const clauseBefore = before.split(/[.;!?\n]/).pop() || before;
    if (NEGATION_BEFORE_RE.test(clauseBefore)) continue;
    if (PEER_ATTRIBUTION_BEFORE_RE.test(clauseBefore)) continue;
    return true;
  }
  return false;
}

export function detectVerdictContradiction(proposedVerdict, summaryText, boundVerdict) {
  const bound = normalizeVerdictToken(boundVerdict);
  const proposed = normalizeVerdictToken(proposedVerdict);

  if (proposed && proposed !== bound) {
    return {
      contradicted: true,
      reason: `Synthesizer proposed verdict "${proposed}" contradicting binding mathGate.verdict "${bound}".`,
    };
  }

  const prose = String(summaryText || '');
  if (!prose) return { contradicted: false, reason: null };

  // Closed P1-QG-3: covers common AC override phrasings while guarding negation and peer attribution
  const positiveClaimRe = /\b(?:recommend(?:s|ed|ing)?\s+(?:clear\s+|strong\s+|weak\s+|borderline\s+|unconditional\s+|oral\s+|spotlight\s+|poster\s+)?accept(?:ance|ing)?|(?:paper|manuscript|submission|work)\s+(?:should\s+be\s+accepted|(?:clearly\s+|strongly\s+)?(?:merits?|deserves?|warrants?)\s+accept(?:ance)?)|(?:we|i)\s+(?:unconditionally\s+|strongly\s+|hereby\s+)?(?:accept\s+this\s+(?:paper|manuscript|submission|work)|favor\s+accept(?:ing|ance)(?:\s+this\s+(?:paper|manuscript|submission|work))?)|(?:(?:final|overall)\s+)?(?:decision|verdict|recommendation)\s*:\s*(?:clear\s+|strong\s+|weak\s+|borderline\s+|unconditional\s+)?accept(?:\s*\([^)]*\))?|(?:^|[.!?\n]\s*)(?:clear|strong|unconditional)\s+accept\b)/gi;

  const rejectClaimRe = /\b(?:recommend(?:s|ed|ing)?\s+(?:outright\s+|clear\s+|strong\s+|weak\s+|borderline\s+)?reject(?:ion|ing)?|(?:paper|manuscript|submission|work)\s+(?:should\s+be\s+rejected|(?:clearly\s+|strongly\s+)?(?:merits?|deserves?|warrants?)\s+reject(?:ion)?)|(?:we|i)\s+(?:hereby\s+|strongly\s+)?(?:reject\s+this\s+(?:paper|manuscript|submission|work)|favor\s+reject(?:ing|ion)(?:\s+this\s+(?:paper|manuscript|submission|work))?)|(?:(?:final|overall)\s+)?(?:decision|verdict|recommendation)\s*:\s*(?:clear\s+|strong\s+|outright\s+|weak\s+|borderline\s+)?reject\b|(?:^|[.!?\n]\s*)(?:clear|strong|outright)\s+reject\b)/gi;

  if (
    (bound === 'REJECT' || bound === 'MAJOR_REVISION' || bound === 'PARTIAL_HALTED' || bound === 'CONDITIONAL_INCOMPLETE_PACKAGE')
    && hasUnnegatedMatch(prose, positiveClaimRe)
  ) {
    return {
      contradicted: true,
      reason: `Synthesizer prose recommended acceptance despite binding mathGate.verdict "${bound}".`,
    };
  }

  if ((bound === 'ACCEPT' || bound === 'MINOR_REVISION') && hasUnnegatedMatch(prose, rejectClaimRe)) {
    return {
      contradicted: true,
      reason: `Synthesizer prose recommended rejection despite binding mathGate.verdict "${bound}".`,
    };
  }

  return { contradicted: false, reason: null };
}

function collectRoundtableProvenance(roundtableTrace) {
  const events = Array.isArray(roundtableTrace?.events) ? roundtableTrace.events : [];
  const flips = Array.isArray(roundtableTrace?.positionFlips) ? roundtableTrace.positionFlips : [];
  const seqBySeat = new Map();
  for (const ev of events) {
    if (!ev || !ev.seatId) continue;
    const list = seqBySeat.get(ev.seatId) || [];
    if (Number.isInteger(ev.seq)) list.push(ev.seq);
    seqBySeat.set(ev.seatId, list);
  }
  return { events, flips, seqBySeat };
}

function buildQualityMetadata(gate) {
  const seatEvals = Array.isArray(gate?.seatEvaluations) ? gate.seatEvaluations : [];
  const seatEvalById = new Map(seatEvals.map((s) => [s.seatId, s]));
  const qa = gate?.qualityAudit || null;

  const flaggedSeats = [];
  for (const s of seatEvals) {
    const isRelevant = (Array.isArray(s.qualityFlags) && s.qualityFlags.length > 0)
      || s.downweighted
      || s.excludedFromClean
      || s.loneWolfProtected;
    if (!isRelevant) continue;
    let action = 'STANDARD';
    if (s.loneWolfProtected) action = 'PRESERVED_LONE_WOLF';
    else if (s.excludedFromClean) action = 'EXCLUDED';
    else if (s.downweighted) action = 'DOWNWEIGHTED';

    flaggedSeats.push({
      seatId: s.seatId,
      qualityScore: s.qualityScore,
      qualityTier: s.qualityTier,
      flags: [...(s.qualityFlags || [])],
      action,
      loneWolfProtected: Boolean(s.loneWolfProtected),
    });
  }

  let qualityDenoisingNote = null;
  if (qa && qa.seatCount > 0) {
    const parts = [];
    if (qa.excludedSeatCount > 0) {
      parts.push(`Excluded ${qa.excludedSeatCount} low-quality seat(s) (${qa.excludedSeatIds.join(', ')}) from clean consensus.`);
    } else if (qa.downweightedSeatCount > 0) {
      parts.push(`Smoothly downweighted ${qa.downweightedSeatCount} noisy/flagged seat(s) (${qa.flaggedSeatIds.join(', ')}).`);
    }
    if (qa.loneWolfProtectedCount > 0) {
      parts.push(`Preserved ${qa.loneWolfProtectedCount} substantiated lone-wolf dissenting seat(s) (${qa.loneWolfProtectedSeatIds.join(', ')}) at protected weight.`);
    }
    if (Array.isArray(gate?.suppressedLowQualityVetoes) && gate.suppressedLowQualityVetoes.length > 0) {
      parts.push(`Suppressed ${gate.suppressedLowQualityVetoes.length} unsubstantiated low-quality P1 veto attempt(s).`);
    }
    if (parts.length > 0) {
      const delta = Number(gate.meanDeltaFromDenoising ?? 0);
      const deltaStr = delta >= 0 ? `+${delta}` : String(delta);
      parts.push(`Quality-weighted mean ${gate.qualityWeightedMean ?? gate.meanEffectiveScore} vs confidence-weighted ${gate.confidenceWeightedMean ?? 0} (delta ${deltaStr}).`);
      qualityDenoisingNote = parts.join(' ');
    }
  }

  return { seatEvalById, flaggedSeats, qualityDenoisingNote };
}

function buildDeterministicAcSynthesis({ ballots, mathGate, roundtableTrace, venueSpec, dossier }) {
  const list = Array.isArray(ballots) ? ballots : [];
  const gate = mathGate || {};
  const venueName = venueSpec?.name || 'target venue';
  const title = dossier?.title || 'the submission';
  const { flips, seqBySeat } = collectRoundtableProvenance(roundtableTrace);
  const { seatEvalById, flaggedSeats, qualityDenoisingNote } = buildQualityMetadata(gate);

  // Deduplicate unresolved findings into decisive weaknesses with provenance,
  // deprioritizing findings originating solely from excluded low-quality seats
  const grouped = new Map();
  for (const b of list) {
    const seatId = String(b?.seatId || 'unknown');
    const seatEval = seatEvalById.get(seatId);
    const isExcludedLowQ = Boolean(seatEval?.excludedFromClean && !seatEval?.loneWolfProtected);
    const findings = Array.isArray(b?.mathGateBallot?.findings) ? b.mathGateBallot.findings : [];
    for (const f of findings) {
      if (!f || f.resolved === true) continue;
      const sev = String(f.severity || 'P2').toUpperCase();
      const anchor = String(f.evidenceAnchor || '[SEC:1]');
      const category = String(f.category || 'soundness');
      const key = `${sev}|${anchor}|${category}`;
      if (!grouped.has(key)) {
        grouped.set(key, {
          severity: sev,
          anchor,
          category,
          summary: String(f.summary || ''),
          remediation: String(f.remediation || ''),
          seatIds: new Set([seatId]),
          hasVerifiedSeat: !isExcludedLowQ,
        });
      } else {
        const entry = grouped.get(key);
        entry.seatIds.add(seatId);
        if (!isExcludedLowQ) entry.hasVerifiedSeat = true;
      }
    }
  }

  const sortedFindings = [...grouped.values()].sort((a, b) => {
    if (a.hasVerifiedSeat !== b.hasVerifiedSeat) return a.hasVerifiedSeat ? -1 : 1;
    return (SEVERITY_ORDER[b.severity] || 0) - (SEVERITY_ORDER[a.severity] || 0);
  });

  const decisiveWeaknesses = sortedFindings.slice(0, 6).map((item) => {
    const seats = [...item.seatIds].join(', ');
    const lowQTag = item.hasVerifiedSeat ? '' : ' [low-quality seat, downweighted]';
    return `[${item.severity}] (${item.anchor}; seats: ${seats}${lowQTag}) ${item.summary}`;
  });

  if (decisiveWeaknesses.length === 0 && Array.isArray(gate.blockReasons) && gate.blockReasons.length > 0) {
    decisiveWeaknesses.push(...gate.blockReasons);
  }

  const provenanceLinks = sortedFindings.slice(0, 8).map((item) => {
    const seats = [...item.seatIds];
    const eventSeqs = [];
    for (const sid of seats) {
      for (const seq of seqBySeat.get(sid) || []) {
        eventSeqs.push(seq);
      }
    }
    return {
      claim: `[${item.severity}] ${item.summary}`,
      seatIds: seats,
      round: roundtableTrace ? 'r3_rescore' : 'r1_blind',
      eventSeqs: [...new Set(eventSeqs)].slice(0, 6),
      anchors: [item.anchor],
    };
  });

  for (const flip of flips) {
    provenanceLinks.push({
      claim: `Position Flip (${flip.seatId}: ${flip.fromScore} -> ${flip.toScore}): ${flip.triggerReason}`,
      seatIds: [flip.seatId],
      round: 'r3_rescore',
      eventSeqs: Number.isInteger(flip.triggerSeq) ? [flip.triggerSeq] : [],
      anchors: [],
    });
  }

  // Disagreement resolution narrative (explicitly surfaces Raw vs Denoised + Lone-Wolf Protection + Calibrated P(Accept))
  const resolutionParts = [];
  const hasQualityMetrics = typeof gate.qualityWeightedMean === 'number';
  if (hasQualityMetrics) {
    resolutionParts.push(
      `Quality-weighted effective mean is ${gate.qualityWeightedMean} (confidence-weighted ${gate.confidenceWeightedMean ?? 0}, raw mean ${gate.rawMeanEffectiveScore ?? 0}; score spread ${gate.scoreSpread ?? 0} across ${list.length} seat(s)).`
    );
  } else {
    resolutionParts.push(
      `Confidence-weighted effective mean is ${gate.meanEffectiveScore ?? 0} (raw mean ${gate.rawMeanEffectiveScore ?? 0}; score spread ${gate.scoreSpread ?? 0} across ${list.length} seat(s)).`
    );
  }

  if (qualityDenoisingNote) {
    resolutionParts.push(qualityDenoisingNote);
  }

  if (gate.highConfidenceRejectVeto) {
    resolutionParts.push(
      `High-Confidence Reject Veto was triggered by ${(gate.vetoSeats || []).join(', ')} with anchored unresolved P0/P1 evidence, mechanically blocking acceptance.`
    );
  }
  if (gate.subscoreSummary?.soundnessFloorBreached) {
    resolutionParts.push(
      `Substantiated soundness=1 floor was breached (mean soundness ${gate.subscoreSummary.meanSoundness}), blocking unconditional acceptance.`
    );
  }
  if (gate.arbitrationTriggered) {
    resolutionParts.push(
      `Because score spread (${gate.scoreSpread}) met the >= 4 polarization threshold, the Area Chair weighed argument specificity, reviewer quality, confidence asymmetry, and anchored defects rather than averaging raw scores.`
    );
  }
  if (Array.isArray(gate.championSeats) && gate.championSeats.length > 0) {
    resolutionParts.push(
      `Champion advocacy came from ${gate.championSeats.join(', ')}.`
    );
  } else if (gate.verdict !== 'ACCEPT') {
    resolutionParts.push('No unencumbered Champion seat defended the submission without blocking concerns.');
  }
  if (Array.isArray(gate.capViolations) && gate.capViolations.length > 0) {
    resolutionParts.push(
      `Severity Score Cap clamped ${gate.capViolations.length} soft verdict(s) to enforce defect-score consistency.`
    );
  }
  if (typeof gate.acceptProbability === 'number') {
    resolutionParts.push(
      `Calibrated empirical forecast: P(Accept) = ${(gate.acceptProbability * 100).toFixed(1)}% (predicted tier: ${gate.tierPrediction || 'n/a'}).`
    );
  }
  if (roundtableTrace) {
    const strikes = Number(roundtableTrace.killCamStrikes || 0);
    resolutionParts.push(
      `Mini-Roundtable logged ${roundtableTrace.eventsCount ?? 0} event(s), ${strikes} Anti-Fluff Kill Cam strike(s), and ${flips.length} evidence-backed Position Flip(s).`
    );
  }

  // What would flip the decision
  const flipConditions = [];
  for (const item of sortedFindings.filter((f) => f.hasVerifiedSeat && (f.severity === 'P0' || f.severity === 'P1')).slice(0, 4)) {
    if (item.remediation) {
      flipConditions.push(`Resolve [${item.severity}] at ${item.anchor}: ${item.remediation}`);
    }
  }
  for (const b of list) {
    const seatEval = seatEvalById.get(b?.seatId);
    if (seatEval?.excludedFromClean && !seatEval?.loneWolfProtected) continue;
    const flipIf = b?.mathGateBallot?.flipIf;
    if (typeof flipIf === 'string' && flipIf.trim().length >= 8) {
      const seatEff = seatEval?.effectiveScore ?? b?.mathGateBallot?.overallScore;
      if (gate.verdict === 'ACCEPT' || Number(seatEff) < 1) {
        flipConditions.push(`${b.seatId}: ${flipIf.trim()}`);
      }
    }
  }
  if (Number(gate.globalDMin ?? 1) < 1) {
    const zeroDims = Object.entries(gate.dimensionFloors || {})
      .filter(([, v]) => v < 1)
      .map(([k]) => k);
    flipConditions.push(`Raise breached weakest-link charter dimension(s) above 0: ${zeroDims.join(', ')}.`);
  }
  if (gate.subscoreSummary?.soundnessFloorBreached) {
    flipConditions.push('Resolve the substantiated soundness=1 defect raised by clean panel reviewers.');
  }

  const dedupedFlips = [...new Set(flipConditions)].slice(0, 6);
  const probTail = typeof gate.acceptProbability === 'number'
    ? ` Calibrated P(Accept) = ${(gate.acceptProbability * 100).toFixed(1)}% (tier: ${gate.tierPrediction || 'n/a'}).`
    : '';
  const summary = [
    `Area Chair Meta-Review for "${title}" at ${venueName}: binding mathematical gate verdict is ${gate.verdict || 'UNKNOWN'} (mapped venue tier: ${gate.venueNativeDecision || 'n/a'}).${probTail}`,
    gate.verdict === 'ACCEPT'
      ? `All 10 charter dimensions cleared D_min = ${gate.globalDMin} >= 1 with zero unresolved P0/P1 defects and no high-confidence reject veto.`
      : `Acceptance is blocked by ${(gate.blockReasons || []).length > 0 ? gate.blockReasons.join('; ') : 'insufficient consensus margin'}.`,
  ].join(' ');

  return {
    boundVerdict: gate.verdict || 'PARTIAL_HALTED',
    venueNativeDecision: gate.venueNativeDecision || 'n/a',
    summary,
    disagreementResolution: resolutionParts.join(' '),
    decisiveWeaknesses,
    whatWouldFlipDecision: dedupedFlips,
    cannotOverrideMathGate: true,
    acOverrideAttemptBlocked: false,
    blockedOverrideDetail: null,
    provenanceLinks,
    qualityDenoisingNote,
    flaggedSeats,
    acceptProbability: typeof gate.acceptProbability === 'number' ? gate.acceptProbability : null,
    tierPrediction: typeof gate.tierPrediction === 'string' ? gate.tierPrediction : null,
  };
}

export async function synthesizeAcMetaReview({
  ballots = [],
  mathGate,
  roundtableTrace = null,
  venueSpec = null,
  dossier = null,
  model = 'mock/deterministic',
  dryRun = false,
  confirmNonConfidential = false,
} = {}) {
  const deterministic = buildDeterministicAcSynthesis({
    ballots,
    mathGate,
    roundtableTrace,
    venueSpec,
    dossier,
  });

  const parsedModel = parseModelSpec(model);
  if (dryRun === true || parsedModel.provider === 'mock') {
    return {
      ...deterministic,
      synthesisMode: 'deterministic',
      usage: { inputTokens: 0, cachedInputTokens: 0, cacheWriteTokens: 0, outputTokens: 0 },
    };
  }

  const systemPrompt = [
    'You are the Area Chair writing the final meta-review for a CS CORE A/A* program committee.',
    `BINDING CONSTRAINT: The deterministic mathematical gate verdict is "${mathGate?.verdict}" (venue tier: "${mathGate?.venueNativeDecision}").`,
    'You CANNOT override, soften, or contradict mathGate.verdict. Explain WHY the gate produced this decision using concrete seat IDs, reviewer quality denoising notes (including any protected substantiated lone-wolf dissents), and manuscript anchors.',
    'Return ONE strict JSON object with keys: "proposedVerdict", "summary", "disagreementResolution", "decisiveWeaknesses" (string[]), "whatWouldFlipDecision" (string[]).',
  ].join('\n');

  const compactContext = JSON.stringify({
    venue: { id: venueSpec?.id, name: venueSpec?.name, subfield: venueSpec?.subfield },
    title: dossier?.title || null,
    mathGate: {
      verdict: mathGate?.verdict,
      venueNativeDecision: mathGate?.venueNativeDecision,
      meanEffectiveScore: mathGate?.meanEffectiveScore,
      qualityWeightedMean: mathGate?.qualityWeightedMean,
      denoisedMeanEffectiveScore: mathGate?.denoisedMeanEffectiveScore,
      confidenceWeightedMean: mathGate?.confidenceWeightedMean,
      rawMeanEffectiveScore: mathGate?.rawMeanEffectiveScore,
      meanDeltaFromDenoising: mathGate?.meanDeltaFromDenoising,
      scoreSpread: mathGate?.scoreSpread,
      globalDMin: mathGate?.globalDMin,
      highConfidenceRejectVeto: mathGate?.highConfidenceRejectVeto,
      vetoSeats: mathGate?.vetoSeats,
      suppressedLowQualityVetoes: mathGate?.suppressedLowQualityVetoes,
      acceptProbability: mathGate?.acceptProbability,
      tierPrediction: mathGate?.tierPrediction,
      tierProbabilities: mathGate?.tierProbabilities,
      subscoreSummary: mathGate?.subscoreSummary,
      qualityAuditSummary: mathGate?.qualityAudit
        ? {
          meanQualityScore: mathGate.qualityAudit.meanQualityScore,
          flaggedSeatIds: mathGate.qualityAudit.flaggedSeatIds,
          excludedSeatIds: mathGate.qualityAudit.excludedSeatIds,
          loneWolfProtectedSeatIds: mathGate.qualityAudit.loneWolfProtectedSeatIds,
        }
        : null,
      blockReasons: mathGate?.blockReasons,
      capViolations: mathGate?.capViolations,
    },
    ballots: (Array.isArray(ballots) ? ballots : []).map((b) => ({
      seatId: b?.seatId,
      roleTitle: b?.roleTitle,
      overallScore: b?.mathGateBallot?.overallScore,
      confidence: b?.mathGateBallot?.confidence,
      findings: b?.mathGateBallot?.findings,
      flipIf: b?.mathGateBallot?.flipIf,
    })),
    positionFlips: roundtableTrace?.positionFlips || [],
    killCamStrikes: roundtableTrace?.killCamStrikes || 0,
  });

  try {
    const res = await callProvider({
      model,
      system: systemPrompt,
      user: `Synthesize the Area Chair meta-review strictly bound to mathGate.verdict:\n${compactContext}`,
      maxTokens: 1200,
      temperature: 0.2,
      confirmNonConfidential,
      mockContext: { kind: 'ac_meta', mathGate },
    });

    const data = res?.parsedJson;
    if (!data || typeof data !== 'object') {
      return {
        ...deterministic,
        synthesisMode: 'deterministic_fallback',
        fallbackReason: 'Provider returned non-JSON AC synthesis.',
        usage: res?.usage || { inputTokens: 0, cachedInputTokens: 0, cacheWriteTokens: 0, outputTokens: 0 },
      };
    }

    const combinedProse = [data.summary, data.disagreementResolution]
      .filter((s) => typeof s === 'string' && s.trim().length > 0)
      .join('\n');
    const contradiction = detectVerdictContradiction(data.proposedVerdict, combinedProse, mathGate?.verdict);
    if (contradiction.contradicted) {
      return {
        ...deterministic,
        summary: `[MATH-GATE OVERRIDE BLOCKED] Binding verdict remains ${mathGate?.verdict} (${mathGate?.venueNativeDecision}). ${deterministic.summary}`,
        acOverrideAttemptBlocked: true,
        blockedOverrideDetail: contradiction.reason,
        synthesisMode: 'llm_override_blocked',
        usage: res.usage,
      };
    }

    return {
      boundVerdict: mathGate?.verdict || deterministic.boundVerdict,
      venueNativeDecision: mathGate?.venueNativeDecision || deterministic.venueNativeDecision,
      summary: typeof data.summary === 'string' && data.summary.trim() ? data.summary.trim() : deterministic.summary,
      disagreementResolution: typeof data.disagreementResolution === 'string' && data.disagreementResolution.trim()
        ? data.disagreementResolution.trim()
        : deterministic.disagreementResolution,
      decisiveWeaknesses: Array.isArray(data.decisiveWeaknesses) && data.decisiveWeaknesses.length > 0
        ? data.decisiveWeaknesses.map((s) => String(s))
        : deterministic.decisiveWeaknesses,
      whatWouldFlipDecision: Array.isArray(data.whatWouldFlipDecision) && data.whatWouldFlipDecision.length > 0
        ? data.whatWouldFlipDecision.map((s) => String(s))
        : deterministic.whatWouldFlipDecision,
      cannotOverrideMathGate: true,
      acOverrideAttemptBlocked: false,
      blockedOverrideDetail: null,
      provenanceLinks: deterministic.provenanceLinks,
      qualityDenoisingNote: deterministic.qualityDenoisingNote,
      flaggedSeats: deterministic.flaggedSeats,
      acceptProbability: deterministic.acceptProbability,
      tierPrediction: deterministic.tierPrediction,
      synthesisMode: 'llm_bound',
      usage: res.usage,
    };
  } catch (err) {
    if (err?.code === 'PRIVACY_CONFIRM_REQUIRED') {
      throw err;
    }
    return {
      ...deterministic,
      synthesisMode: 'deterministic_fallback',
      fallbackReason: err?.message || 'LLM AC synthesis failed',
      usage: { inputTokens: 0, cachedInputTokens: 0, cacheWriteTokens: 0, outputTokens: 0 },
    };
  }
}
