import { callProvider, parseModelSpec } from './providers.mjs';

const SEVERITY_ORDER = Object.freeze({ P0: 3, P1: 2, P2: 1 });

function normalizeVerdictToken(value) {
  return String(value || '')
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, '_');
}

const NEGATION_BEFORE_RE = /\b(?:not|no|cannot|can't|couldn't|never|unable\s+to|decline(?:s|d)?\s+to|refuse(?:s|d)?\s+to|do\s+not|does\s+not|did\s+not|will\s+not|won't|would\s+not|should\s+not|must\s+not|blocked\s+from|fails?\s+to)\s+(?:be\s+|currently\s+|unconditionally\s+)?$/i;

function hasUnnegatedMatch(text, regex) {
  regex.lastIndex = 0;
  let m;
  while ((m = regex.exec(text)) !== null) {
    const before = text.slice(Math.max(0, m.index - 48), m.index);
    const clauseBefore = before.split(/[.;!?\n]/).pop() || before;
    if (!NEGATION_BEFORE_RE.test(clauseBefore)) {
      return true;
    }
  }
  return false;
}

export function detectVerdictContradiction(proposedVerdict, summaryText, boundVerdict) {
  const bound = normalizeVerdictToken(boundVerdict);
  const proposed = normalizeVerdictToken(proposedVerdict);

  if (proposed && proposed !== bound) {
    return {
      contradicted: true,
      reason: `Synthesizer proposed verdict "${proposed}" contradicting binding mathGate.verdict "${bound}".`
    };
  }

  const prose = String(summaryText || '');
  if (!prose) return { contradicted: false, reason: null };

  const positiveClaimRe = /\b(?:recommend(?:s|ed|ing)?\s+(?:clear\s+|strong\s+|unconditional\s+|oral\s+|spotlight\s+|poster\s+)?accept(?:ance|ing)?|paper\s+should\s+be\s+accepted|we\s+(?:unconditionally\s+|strongly\s+|hereby\s+)?accept\s+this\s+(?:paper|manuscript|submission|work)|(?:final\s+)?decision\s*:\s*(?:clear\s+|strong\s+)?accept(?:\s*\([^)]*\))?)\b/gi;
  const rejectClaimRe = /\b(?:recommend(?:s|ed|ing)?\s+(?:outright\s+|clear\s+|strong\s+)?reject(?:ion|ing)?|paper\s+should\s+be\s+rejected|we\s+(?:hereby\s+)?reject\s+this\s+(?:paper|manuscript|submission|work)|(?:final\s+)?decision\s*:\s*(?:clear\s+|strong\s+|outright\s+)?reject)\b/gi;

  if ((bound === 'REJECT' || bound === 'MAJOR_REVISION' || bound === 'PARTIAL_HALTED') && hasUnnegatedMatch(prose, positiveClaimRe)) {
    return {
      contradicted: true,
      reason: `Synthesizer prose recommended acceptance despite binding mathGate.verdict "${bound}".`
    };
  }

  if (bound === 'ACCEPT' && hasUnnegatedMatch(prose, rejectClaimRe)) {
    return {
      contradicted: true,
      reason: `Synthesizer prose recommended rejection despite binding mathGate.verdict "${bound}".`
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

function buildDeterministicAcSynthesis({ ballots, mathGate, roundtableTrace, venueSpec, dossier }) {
  const list = Array.isArray(ballots) ? ballots : [];
  const gate = mathGate || {};
  const venueName = venueSpec?.name || 'target venue';
  const title = dossier?.title || 'the submission';
  const { flips, seqBySeat } = collectRoundtableProvenance(roundtableTrace);

  // Deduplicate unresolved findings into decisive weaknesses with provenance
  const grouped = new Map();
  for (const b of list) {
    const seatId = String(b?.seatId || 'unknown');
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
          seatIds: new Set([seatId])
        });
      } else {
        grouped.get(key).seatIds.add(seatId);
      }
    }
  }

  const sortedFindings = [...grouped.values()].sort(
    (a, b) => (SEVERITY_ORDER[b.severity] || 0) - (SEVERITY_ORDER[a.severity] || 0)
  );

  const decisiveWeaknesses = sortedFindings.slice(0, 6).map((item) => {
    const seats = [...item.seatIds].join(', ');
    return `[${item.severity}] (${item.anchor}; seats: ${seats}) ${item.summary}`;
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
      anchors: [item.anchor]
    };
  });

  // Add Position Flip provenance links when roundtable shifts occurred
  for (const flip of flips) {
    provenanceLinks.push({
      claim: `Position Flip (${flip.seatId}: ${flip.fromScore} -> ${flip.toScore}): ${flip.triggerReason}`,
      seatIds: [flip.seatId],
      round: 'r3_rescore',
      eventSeqs: Number.isInteger(flip.triggerSeq) ? [flip.triggerSeq] : [],
      anchors: []
    });
  }

  // Disagreement resolution narrative
  const resolutionParts = [];
  resolutionParts.push(
    `Confidence-weighted effective mean is ${gate.meanEffectiveScore ?? 0} (raw mean ${gate.rawMeanEffectiveScore ?? 0}; score spread ${gate.scoreSpread ?? 0} across ${list.length} seat(s)).`
  );
  if (gate.highConfidenceRejectVeto) {
    resolutionParts.push(
      `High-Confidence Reject Veto was triggered by ${(gate.vetoSeats || []).join(', ')} with anchored unresolved P0/P1 evidence, mechanically blocking acceptance.`
    );
  }
  if (gate.arbitrationTriggered) {
    resolutionParts.push(
      `Because score spread (${gate.scoreSpread}) met the >= 4 polarization threshold, the Area Chair weighed argument specificity, confidence asymmetry, and anchored defects rather than averaging raw scores.`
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
  if (roundtableTrace) {
    const strikes = Number(roundtableTrace.killCamStrikes || 0);
    resolutionParts.push(
      `Mini-Roundtable logged ${roundtableTrace.eventsCount ?? 0} event(s), ${strikes} Anti-Fluff Kill Cam strike(s), and ${flips.length} evidence-backed Position Flip(s).`
    );
  }

  // What would flip the decision
  const flipConditions = [];
  for (const item of sortedFindings.filter((f) => f.severity === 'P0' || f.severity === 'P1').slice(0, 4)) {
    if (item.remediation) {
      flipConditions.push(`Resolve [${item.severity}] at ${item.anchor}: ${item.remediation}`);
    }
  }
  for (const b of list) {
    const flipIf = b?.mathGateBallot?.flipIf;
    if (typeof flipIf === 'string' && flipIf.trim().length >= 8) {
      const seatEff = gate.seatEvaluations?.find((s) => s.seatId === b.seatId)?.effectiveScore ?? b?.mathGateBallot?.overallScore;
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

  const dedupedFlips = [...new Set(flipConditions)].slice(0, 6);
  const summary = [
    `Area Chair Meta-Review for "${title}" at ${venueName}: binding mathematical gate verdict is ${gate.verdict || 'UNKNOWN'} (mapped venue tier: ${gate.venueNativeDecision || 'n/a'}).`,
    gate.verdict === 'ACCEPT'
      ? `All 10 charter dimensions cleared D_min = ${gate.globalDMin} >= 1 with zero unresolved P0/P1 defects and no high-confidence reject veto.`
      : `Acceptance is blocked by ${(gate.blockReasons || []).length > 0 ? gate.blockReasons.join('; ') : 'insufficient consensus margin'}.`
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
    provenanceLinks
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
  confirmNonConfidential = false
} = {}) {
  const deterministic = buildDeterministicAcSynthesis({
    ballots,
    mathGate,
    roundtableTrace,
    venueSpec,
    dossier
  });

  const parsedModel = parseModelSpec(model);
  if (dryRun === true || parsedModel.provider === 'mock') {
    return {
      ...deterministic,
      synthesisMode: 'deterministic',
      usage: { inputTokens: 0, cachedInputTokens: 0, cacheWriteTokens: 0, outputTokens: 0 }
    };
  }

  const systemPrompt = [
    'You are the Area Chair writing the final meta-review for a CS CORE A/A* program committee.',
    `BINDING CONSTRAINT: The deterministic mathematical gate verdict is "${mathGate?.verdict}" (venue tier: "${mathGate?.venueNativeDecision}").`,
    'You CANNOT override, soften, or contradict mathGate.verdict. Explain WHY the gate produced this decision using concrete seat IDs and manuscript anchors.',
    'Return ONE strict JSON object with keys: "proposedVerdict", "summary", "disagreementResolution", "decisiveWeaknesses" (string[]), "whatWouldFlipDecision" (string[]).'
  ].join('\n');

  const compactContext = JSON.stringify({
    venue: { id: venueSpec?.id, name: venueSpec?.name, subfield: venueSpec?.subfield },
    title: dossier?.title || null,
    mathGate: {
      verdict: mathGate?.verdict,
      venueNativeDecision: mathGate?.venueNativeDecision,
      meanEffectiveScore: mathGate?.meanEffectiveScore,
      rawMeanEffectiveScore: mathGate?.rawMeanEffectiveScore,
      scoreSpread: mathGate?.scoreSpread,
      globalDMin: mathGate?.globalDMin,
      highConfidenceRejectVeto: mathGate?.highConfidenceRejectVeto,
      vetoSeats: mathGate?.vetoSeats,
      blockReasons: mathGate?.blockReasons,
      capViolations: mathGate?.capViolations
    },
    ballots: (Array.isArray(ballots) ? ballots : []).map((b) => ({
      seatId: b?.seatId,
      roleTitle: b?.roleTitle,
      overallScore: b?.mathGateBallot?.overallScore,
      confidence: b?.mathGateBallot?.confidence,
      findings: b?.mathGateBallot?.findings,
      flipIf: b?.mathGateBallot?.flipIf
    })),
    positionFlips: roundtableTrace?.positionFlips || [],
    killCamStrikes: roundtableTrace?.killCamStrikes || 0
  });

  try {
    const res = await callProvider({
      model,
      system: systemPrompt,
      user: `Synthesize the Area Chair meta-review strictly bound to mathGate.verdict:\n${compactContext}`,
      maxTokens: 1200,
      temperature: 0.2,
      confirmNonConfidential,
      mockContext: { kind: 'ac_meta', mathGate }
    });

    const data = res?.parsedJson;
    if (!data || typeof data !== 'object') {
      return {
        ...deterministic,
        synthesisMode: 'deterministic_fallback',
        fallbackReason: 'Provider returned non-JSON AC synthesis.',
        usage: res?.usage || { inputTokens: 0, cachedInputTokens: 0, cacheWriteTokens: 0, outputTokens: 0 }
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
        usage: res.usage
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
      synthesisMode: 'llm_bound',
      usage: res.usage
    };
  } catch (err) {
    if (err?.code === 'PRIVACY_CONFIRM_REQUIRED') {
      throw err;
    }
    return {
      ...deterministic,
      synthesisMode: 'deterministic_fallback',
      fallbackReason: err?.message || 'LLM AC synthesis failed',
      usage: { inputTokens: 0, cachedInputTokens: 0, cacheWriteTokens: 0, outputTokens: 0 }
    };
  }
}
