import { DIMENSIONS_10 } from './seats.mjs';

export const VALID_OVERALL_SCORES = Object.freeze([-3, -2, -1, 1, 2, 3]);
export const REQUIRED_DIMENSIONS = DIMENSIONS_10;

const VALID_EVIDENCE_ANCHOR_RE = /(?:\[(?:SEC|FIG|TAB|EQ|TIER0|DEAI)(?::[A-Za-z0-9._-]+)?\]|\b[A-Za-z0-9_./-]+\.(?:tex|py|r|mjs|js|md|ipynb):\d+\b)/i;

// Prose-safe P0/P1/P2 detector helpers
const NEGATION_CONTEXT_RE = /\b(?:no|zero|0|none|without|free\s+of|not\s+a|neither|nor|resolved|addressed|fixed|cleared|lacks|absent|eliminated)\s+(?:remaining\s+|unresolved\s+|outstanding\s+|blocking\s+|new\s+|open\s+)?(?:P[012]\s*(?:\/|,|\bor\b|\band\b|\bnor\b)\s*)*$/i;
const PARTICIPANT_OR_HW_BEFORE_RE = /\b(?:participant|participants|subject|subjects|patient|patients|user|users|person|annotator|rater|coder|reviewer|speaker|player|phase|part|problem|prompt|point|port|pin|gpu|nvidia|tesla|quadro|protocol|paragraph|patch|paper|pipeline|page|period)\s*$/i;
const RANGE_OR_UNIT_AFTER_RE = /^(?:\.\d|\d|['’]s\b|\s*[-–—]\s*P\d|\s+(?:gpu|gpus|card|cards|accelerator|reported|stated|noted|said|answered|completed|scored|preferred|mentioned)\b)/i;
const SEVERITY_CUE_BEFORE_RE = /(?:[\[\(\*]|(?:severity|priority|tag|level|tier|flag(?:ged)?\s+as)\s*[:=]?\s*|(?:unresolved|blocking|critical|major|minor|remaining|open)\s+|^\s*[-*•]\s*)$/i;
const SEVERITY_CUE_AFTER_RE = /^(?:[\]\)\*:\-—–]|(?:\s+(?:blocker|blockers|defect|defects|flaw|flaws|issue|issues|finding|findings|bug|bugs|error|errors|concern|concerns|gap|gaps|violation|violations|weakness|weaknesses|critical|major|minor|polish|veto|must-?fix|rejection)\b))/i;

const SEVERITY_RANK = Object.freeze({ P0: 3, P1: 2, P2: 1 });
const SEVERITY_CAP = Object.freeze({ P0: -3, P1: -1, P2: 1 });

function fmtSigned(score) {
  return score > 0 ? `+${score}` : String(score);
}

function round3(value) {
  return Number(Number(value || 0).toFixed(3));
}

export function isValidEvidenceAnchor(anchor) {
  if (typeof anchor !== 'string') return false;
  const trimmed = anchor.trim();
  if (!trimmed) return false;
  return VALID_EVIDENCE_ANCHOR_RE.test(trimmed);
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
      const before = line.slice(Math.max(0, idx - 48), idx);
      const after = line.slice(idx + 2, Math.min(line.length, idx + 36));
      const immediateCharBefore = idx > 0 ? line[idx - 1] : '';
      const immediateCharAfter = idx + 2 < line.length ? line[idx + 2] : '';

      // Reject decimal / identifier attachment (e.g. P0.05, foo_P1, P100)
      if (immediateCharBefore === '.' || immediateCharBefore === '_' || immediateCharAfter === '.') {
        ignoredCandidates.push({ severity, line: lineIdx + 1, reason: 'decimal_or_identifier' });
        continue;
      }

      // Reject range/unit/GPU/participant verbs after tag (e.g. P100 GPU, P1-P5, P1 reported)
      if (RANGE_OR_UNIT_AFTER_RE.test(after)) {
        ignoredCandidates.push({ severity, line: lineIdx + 1, reason: 'unit_range_or_participant_after' });
        continue;
      }

      // Reject participant/subject/phase/GPU nouns before tag (e.g. participant P1, Phase 1)
      if (PARTICIPANT_OR_HW_BEFORE_RE.test(before)) {
        ignoredCandidates.push({ severity, line: lineIdx + 1, reason: 'participant_or_hardware_before' });
        continue;
      }

      // Reject negated or already-resolved references (e.g. "no P0 issues", "zero P1 blockers")
      const clauseBefore = before.split(/[.;!?]/).pop() || before;
      if (NEGATION_CONTEXT_RE.test(clauseBefore)) {
        ignoredCandidates.push({ severity, line: lineIdx + 1, reason: 'negated_or_resolved_context' });
        continue;
      }

      // Reject math-like assignments and tuples (e.g. "P0 = 0.05", "p1 < 0.01", "P2(x)", "(p0, p1)", "(p0, p1, p2)")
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
        line: lineIdx + 1
      });
    }
  }

  let highestSeverity = null;
  if (counts.P0 > 0) highestSeverity = 'P0';
  else if (counts.P1 > 0) highestSeverity = 'P1';
  else if (counts.P2 > 0) highestSeverity = 'P2';

  return { tags, counts, highestSeverity, ignoredCandidates };
}

function logFactorial(n) {
  let acc = 0;
  for (let i = 2; i <= n; i += 1) {
    acc += Math.log(i);
  }
  return acc;
}

function binomialCdf(k, n, p) {
  if (n <= 0) return 1;
  if (k < 0) return 0;
  if (k >= n) return 1;
  let total = 0;
  const logN = logFactorial(n);
  const logP = Math.log(p);
  const logQ = Math.log(1 - p);
  for (let i = 0; i <= k; i += 1) {
    const logProb = logN - logFactorial(i) - logFactorial(n - i) + i * logP + (n - i) * logQ;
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
  const p0 = Number.isFinite(opts.p0) ? Number(opts.p0) : 0.20;
  const alpha = Number.isFinite(opts.alpha) ? Number(opts.alpha) : 0.05;
  const thresholdNMin = Number.isFinite(opts.thresholdNMin)
    ? Math.max(1, Math.floor(opts.thresholdNMin))
    : Math.ceil(Math.log(alpha) / Math.log(1 - p0)); // 14 for p0=0.20, alpha=0.05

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
    exactCumulativePValue
  };
}

function mapVerdictToVenueNativeDecision(verdict, meanScore, venueSpec) {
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
    if (meanScore >= 2.5) {
      return findTier([/\boral\b/i, /\baward\b/i, /\baccept\b/i]) || 'Accept (Oral)';
    }
    if (meanScore >= 2.0) {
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
      /\bborderline\b/i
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
      /\bborderline\b/i
    ]) || 'Borderline (Reject-leaning)';
  }

  // REJECT
  return findTier([
    /^reject$/i,
    /\br2\s+reject\b/i,
    /\bphase-?2\s+reject\b/i,
    /^\(d\)/i,
    /\breject\b(?!.*desk)/i
  ]) || 'Reject';
}

function collectProseForSeverityScan(ballot) {
  const parts = [];
  if (typeof ballot?.body === 'string') parts.push(ballot.body);
  const sections = ballot?.venueNative?.sections;
  if (sections && typeof sections === 'object') {
    for (const [key, val] of Object.entries(sections)) {
      if (typeof val === 'string') parts.push(`${key}: ${val}`);
      else if (Array.isArray(val)) parts.push(`${key}: ${val.join('\n')}`);
    }
  }
  return parts.join('\n');
}

export function evaluateMathGate(ballots, venueSpec = null, opts = {}) {
  const list = Array.isArray(ballots) ? ballots : [];
  const blockReasons = [];
  const capViolations = [];
  const anchorViolations = [];
  const ballotErrors = [];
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
      inputs: { ballotCount: 0 }
    });
    return {
      verdict: 'PARTIAL_HALTED',
      venueNativeDecision: mapVerdictToVenueNativeDecision('PARTIAL_HALTED', 0, venueSpec),
      meanEffectiveScore: 0,
      rawMeanEffectiveScore: 0,
      confidenceWeightedMean: 0,
      scoreSpread: 0,
      globalDMin: 0,
      dimensionFloors: { ...dimensionFloors },
      highConfidenceRejectVeto: false,
      vetoSeats: [],
      arbitrationTriggered: false,
      championSeats: [],
      blockReasons,
      capViolations,
      anchorViolations,
      ballotErrors,
      seatEvaluations: [],
      ruleTrace
    };
  }

  const seatEvaluations = [];
  let totalUnresolvedP0 = 0;
  let totalAnchoredP0 = 0;
  let totalUnresolvedP1 = 0;
  let totalAnchoredP1 = 0;
  let totalUnresolvedP2 = 0;

  for (let i = 0; i < list.length; i += 1) {
    const ballot = list[i] || {};
    const seatId = String(ballot.seatId || `seat-${i + 1}`);
    const mb = ballot.mathGateBallot || ballot;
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

    const rawConf = Number(mb.confidence ?? ballot.venueNative?.confidence ?? 3);
    const confidence = Number.isFinite(rawConf) ? Math.max(1, Math.min(5, Math.round(rawConf))) : 3;

    // Rule 2: 10-Dimension weakest-link floor
    const dims = mb.dimensions && typeof mb.dimensions === 'object' ? mb.dimensions : {};
    const normalizedDims = {};
    let seatDMin = 3;
    for (const dim of REQUIRED_DIMENSIONS) {
      const rawVal = dims[dim];
      const val = Number.isFinite(Number(rawVal)) ? Math.max(0, Math.min(3, Math.round(Number(rawVal)))) : 0;
      normalizedDims[dim] = val;
      if (val < seatDMin) seatDMin = val;
      if (dimensionFloors[dim] === null || val < dimensionFloors[dim]) {
        dimensionFloors[dim] = val;
      }
    }

    // Rule 3: Severity Score Cap + Evidence Anchor verification
    const structuredFindings = Array.isArray(mb.findings) ? mb.findings : [];
    let highestUnresolvedSeverity = null;
    let seatAnchoredP0 = 0;
    let seatAnchoredP1 = 0;
    let seatUnresolvedP0 = 0;
    let seatUnresolvedP1 = 0;
    let seatUnresolvedP2 = 0;

    for (const finding of structuredFindings) {
      if (!finding || finding.resolved === true) continue;
      const sev = String(finding.severity || '').toUpperCase();
      if (!SEVERITY_RANK[sev]) continue;

      const anchorValid = isValidEvidenceAnchor(finding.evidenceAnchor);
      if ((sev === 'P0' || sev === 'P1') && !anchorValid) {
        anchorViolations.push(
          `${seatId}: finding ${finding.id || 'unnamed'} (${sev}) missing valid evidence anchor (${JSON.stringify(finding.evidenceAnchor || '')})`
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

    // Prose-safe severity scan on free text when structured findings did not already declare higher severity
    const proseScan = parseSeverityTagsSafe(collectProseForSeverityScan(ballot));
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

    // Rule 4: High-Confidence Reject Veto per seat
    const hasAnchoredBlocker = seatAnchoredP0 > 0 || seatAnchoredP1 > 0;
    const triggersVeto = effectiveScore <= -2 && confidence >= 4 && hasAnchoredBlocker;
    const isChampion = effectiveScore >= 2 && confidence >= 3 && seatUnresolvedP0 === 0 && seatUnresolvedP1 === 0;

    seatEvaluations.push({
      seatId,
      rawScore: numericScore,
      effectiveScore,
      confidence,
      seatDMin,
      dimensions: normalizedDims,
      highestUnresolvedSeverity,
      unresolvedCounts: { P0: seatUnresolvedP0, P1: seatUnresolvedP1, P2: seatUnresolvedP2 },
      anchoredBlockerCounts: { P0: seatAnchoredP0, P1: seatAnchoredP1 },
      triggersVeto,
      isChampion,
      proseSeverityScan: proseScan.counts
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

  // Rule 5: Confidence-weighted mean & score spread
  let rawSum = 0;
  let weightedSum = 0;
  let confSum = 0;
  let minEff = Infinity;
  let maxEff = -Infinity;

  for (const s of seatEvaluations) {
    rawSum += s.effectiveScore;
    weightedSum += s.effectiveScore * s.confidence;
    confSum += s.confidence;
    if (s.effectiveScore < minEff) minEff = s.effectiveScore;
    if (s.effectiveScore > maxEff) maxEff = s.effectiveScore;
  }

  const validCount = seatEvaluations.length;
  const rawMeanEffectiveScore = validCount > 0 ? round3(rawSum / validCount) : 0;
  const confidenceWeightedMean = confSum > 0 ? round3(weightedSum / confSum) : 0;
  const meanEffectiveScore = confidenceWeightedMean;
  const scoreSpread = validCount > 0 ? maxEff - minEff : 0;
  const arbitrationTriggered = scoreSpread >= 4;

  const vetoSeats = seatEvaluations.filter((s) => s.triggersVeto).map((s) => s.seatId);
  const highConfidenceRejectVeto = vetoSeats.length > 0;
  const championSeats = seatEvaluations.filter((s) => s.isChampion).map((s) => s.seatId);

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
  if (highConfidenceRejectVeto) {
    blockReasons.push(`HIGH_CONFIDENCE_REJECT_VETO (${vetoSeats.join(', ')})`);
  }
  if (opts.incompletePackage === true) {
    blockReasons.push('INCOMPLETE_MANUSCRIPT_PACKAGE');
  }

  // Deterministic verdict decision
  let verdict = 'ACCEPT';
  const strongRejectCount = seatEvaluations.filter((s) => s.effectiveScore <= -2).length;

  if (ballotErrors.length > 0 || validCount === 0 || opts.partialHalted === true) {
    verdict = 'PARTIAL_HALTED';
  } else if (
    (totalAnchoredP0 > 0 && (highConfidenceRejectVeto || meanEffectiveScore <= -0.5 || globalDMin === 0 || totalAnchoredP0 >= 2)) ||
    (totalUnresolvedP0 > 0 && meanEffectiveScore <= -1.0) ||
    meanEffectiveScore <= -1.25 ||
    (highConfidenceRejectVeto && meanEffectiveScore < 0) ||
    strongRejectCount > validCount / 2
  ) {
    verdict = 'REJECT';
  } else if (opts.incompletePackage === true) {
    verdict = 'CONDITIONAL_INCOMPLETE_PACKAGE';
  } else if (
    highConfidenceRejectVeto ||
    totalUnresolvedP0 > 0 ||
    totalUnresolvedP1 > 0 ||
    globalDMin < 1 ||
    meanEffectiveScore < 0.5
  ) {
    verdict = 'MAJOR_REVISION';
  } else if (meanEffectiveScore < 1.25 || (totalUnresolvedP2 >= validCount && meanEffectiveScore < 1.5)) {
    verdict = 'MINOR_REVISION';
  } else {
    verdict = 'ACCEPT';
  }

  const venueNativeDecision = mapVerdictToVenueNativeDecision(verdict, meanEffectiveScore, venueSpec);

  // Build transparent Glass-Box ruleTrace for all 6 deterministic rules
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
      details: ballotErrors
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
      details: Object.entries(resolvedFloors).filter(([, v]) => v < 1).map(([k, v]) => `${k}=${v}`)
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
        unanchoredViolations: anchorViolations.length
      },
      details: [...capViolations, ...anchorViolations]
    },
    {
      id: 'R4_HIGH_CONF_REJECT_VETO',
      name: 'High-Confidence Reject Veto (effective <= -2 & conf >= 4 & anchored P0/P1)',
      passed: !highConfidenceRejectVeto,
      status: highConfidenceRejectVeto ? 'TRIGGERED' : 'PASS',
      summary: highConfidenceRejectVeto
        ? `ACCEPT mechanically blocked by high-confidence reject veto from seat(s): ${vetoSeats.join(', ')}.`
        : 'No seat met the High-Confidence Reject Veto threshold.',
      inputs: { highConfidenceRejectVeto, vetoSeats },
      details: vetoSeats
    },
    {
      id: 'R5_CONF_WEIGHTED_DIVERGENCE',
      name: 'Confidence-Weighted Mean & Divergence Arbitration (spread >= 4)',
      passed: !arbitrationTriggered,
      status: arbitrationTriggered ? 'TRIGGERED' : 'PASS',
      summary: arbitrationTriggered
        ? `Score spread ${scoreSpread} >= 4 triggered AC divergence arbitration (conf-weighted mean=${meanEffectiveScore}, raw mean=${rawMeanEffectiveScore}).`
        : `Score spread ${scoreSpread} < 4 (conf-weighted mean=${meanEffectiveScore}, raw mean=${rawMeanEffectiveScore}).`,
      inputs: {
        confidenceWeightedMean,
        rawMeanEffectiveScore,
        scoreSpread,
        arbitrationTriggered,
        championSeats
      },
      details: seatEvaluations.map((s) => `${s.seatId}: raw=${fmtSigned(s.rawScore)}, eff=${fmtSigned(s.effectiveScore)}, conf=${s.confidence}`)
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
        incompletePackage: Boolean(opts.incompletePackage)
      },
      details: blockReasons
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
    scoreSpread,
    globalDMin,
    dimensionFloors: resolvedFloors,
    highConfidenceRejectVeto,
    vetoSeats,
    arbitrationTriggered,
    championSeats,
    blockReasons,
    capViolations,
    anchorViolations,
    ballotErrors,
    seatEvaluations,
    ruleTrace
  };
}
