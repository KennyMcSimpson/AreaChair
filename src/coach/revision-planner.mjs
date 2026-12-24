const PRIORITY_RANK = Object.freeze({ P0: 0, P1: 1, P2: 2 });
const ROUTE_ORDER = Object.freeze({
  'author-required': 0,
  'valid-fixable': 1,
  'storytelling-upgrade': 2,
  'deai-calibration': 3,
});

// Explicit cues that genuinely require new experiments, proofs, baselines, hardware/workloads,
// data re-splits, or human studies — NEVER pretend prose edits can fabricate these!
const AUTHOR_REQUIRED_PATTERNS = Object.freeze([
  /\b(?:missing|additional|new|stronger|recent|modern|sota|fair)\s+(?:baselines?|comparators?|benchmarks?|datasets?|experiments?|ablations?|evaluations?|trials?|workloads?)\b/i,
  /\b(?:run|conduct|perform|collect|measure|execute|re-?run|re-?train|re-?split)\s+(?:a\s+|an\s+|the\s+)?(?:new\s+|additional\s+|more\s+|5-?seed|multi-?seed|controlled\s+)?(?:experiments?|ablations?|runs?|seeds?|benchmarks?|user\s+stud(?:y|ies)|human\s+eval|hardware|workloads?|traces?|adaptive\s+attack)/i,
  /\b(?:multi[- ]seed|\d+[- ]seed|additional\s+seeds?|error\s+bars?\s+across\s+seeds?|compute[- ]matched\s+ablation|ablation\s+(?:study|against|missing))\b/i,
  /\b(?:data\s+leakage|split\s+leakage|fit_transform|subject[- ]level\s+split|train\/test\s+leakage|contamination)\b/i,
  /\b(?:missing\s+proof|proof\s+gap|flawed\s+proof|prove\s+(?:theorem|lemma|convergence|bound)|formal\s+proof\s+(?:missing|needed|required))\b/i,
  /\b(?:real[- ]world\s+(?:workload|application|robot|hardware|trace)|production\s+trace|physical\s+robot|hardware\s+validation|sim[- ]to[- ]real)\b/i,
  /\b(?:adaptive\s+attack(?:er)?|user\s+stud(?:y|ies)|human\s+eval(?:uation)?|irb\s+approval|30%\s+extension|substantial\s+extension|replication\s+package|release\s+code|artifact\s+missing)\b/i,
  /\b(?:retracted\s+dataset|replace\s+dataset|duke\s*mtmc|ms-celeb-1m|tinyimages)\b/i,
]);

const VALID_ROUTES = new Set([
  'author-required',
  'valid-fixable',
  'storytelling-upgrade',
  'deai-calibration',
]);
const STORYTELLING_CATEGORIES = new Set(['storytelling', 'positioning', 'narrative', 'framing', 'venue_fit']);
const AUTHOR_REQUIRED_CATEGORIES = new Set(['baseline_fairness', 'empirical_validity', 'baseline', 'ablation']);

function classifyReviewerFindingRoute(finding) {
  const explicitRoute = String(finding?.route || '').trim();
  if (VALID_ROUTES.has(explicitRoute)) {
    return explicitRoute;
  }

  const category = String(finding?.category || '').toLowerCase();
  const text = `${finding?.summary || ''} ${finding?.remediation || ''}`;

  if (STORYTELLING_CATEGORIES.has(category)) {
    return 'storytelling-upgrade';
  }
  // Categories that inherently point to missing experiments/baselines/ablations unless remediation is purely prose clarification
  const pureProseFix = /\b(?:clarify\s+in\s+prose|reword|soften\s+claim|add\s+citation|fix\s+typo|move\s+to\s+appendix|define\s+notation|state\s+assumption|report\s+existing|include\s+already[- ]computed|rename\s+symbol)\b/i.test(text);
  const hitsAuthorRequired = AUTHOR_REQUIRED_PATTERNS.some((re) => re.test(text));

  if (hitsAuthorRequired) {
    return 'author-required';
  }
  if (AUTHOR_REQUIRED_CATEGORIES.has(category) && !pureProseFix) {
    return 'author-required';
  }
  if (/\b(?:ablation|baseline|grid|m_lr|drop_path|re-?run|5-?seed|proof|theorem|experiment|control|benchmark)\b/i.test(text) && !pureProseFix) {
    return 'author-required';
  }
  if (category === 'soundness' && /\b(?:proof|theorem|experiment|empirical|leakage|workload|attack|invalid\s+split)\b/i.test(text) && !pureProseFix) {
    return 'author-required';
  }
  return 'valid-fixable';
}

function classifyTier0Route(finding) {
  const fam = String(finding?.family || '').toLowerCase();
  const code = String(finding?.code || '').toUpperCase();
  if (fam === 'code_leakage' || code.includes('LEAKAGE') || code.includes('SPLIT')) {
    return 'author-required';
  }
  if (fam === 'datasets' || code.includes('RETRACTED_DATASET')) {
    return 'author-required';
  }
  if (fam === 'statcheck' && /GROSS|MISMATCH|DECISION/.test(code)) {
    return 'author-required';
  }
  return 'valid-fixable';
}

function normalizeAnchor(anchor) {
  const raw = String(anchor || '').trim();
  if (!raw) return '[SEC:1]';
  return raw;
}

function tokenizeTopic(text) {
  const stop = new Set([
    'the', 'and', 'for', 'with', 'that', 'this', 'from', 'into', 'your', 'our',
    'are', 'was', 'were', 'has', 'have', 'not', 'but', 'can', 'should', 'must',
    'paper', 'manuscript', 'section', 'author', 'authors', 'method', 'results',
    'add', 'fix', 'provide', 'missing', 'without', 'against', 'under', 'within',
  ]);
  const words = String(text || '').toLowerCase().match(/[a-z0-9]{3,}/g) || [];
  return new Set(words.filter((w) => !stop.has(w)));
}

function jaccardSimilarity(setA, setB) {
  if (setA.size === 0 || setB.size === 0) return 0;
  let inter = 0;
  for (const w of setA) {
    if (setB.has(w)) inter += 1;
  }
  const union = setA.size + setB.size - inter;
  return union > 0 ? inter / union : 0;
}

function mapTier0Severity(sev) {
  const s = String(sev || '').toUpperCase();
  if (s === 'BLOCKER') return 'P0';
  if (s === 'WARNING') return 'P1';
  return 'P2';
}

function normalizeSentencePunctuation(text) {
  const s = String(text ?? '').trim();
  if (!s) return s;
  // Collapse accidental double periods (e.g., "models.." or ". .") while preserving genuine "..." ellipses
  return s
    .replace(/\.\s+\./g, '.')
    .replace(/(?<!\.)\.\.(?!\.)/g, '.')
    .replace(/([^.])\.{2}$/g, '$1.');
}

function buildCloseCriterion(route, issue, anchor) {
  if (route === 'author-required') {
    return `Empirical or formal evidence added at ${anchor} with exact numbers/variance or proof steps updated in the main tables and text.`;
  }
  if (route === 'deai-calibration') {
    return `Revised prose at ${anchor} passes verifyRewriteFidelity() with 0 violations and clears the flagged AI signal.`;
  }
  if (route === 'storytelling-upgrade') {
    return `Section at ${anchor} incorporates the target venue narrative beat and clears analyzeStorytelling() warnings.`;
  }
  const shortIssue = normalizeSentencePunctuation(String(issue || '').slice(0, 72)).replace(/\.+$/, '');
  return shortIssue
    ? `Verified resolved at ${anchor}: "${shortIssue}" no longer appears in updated draft.`
    : `Verified resolved directly in the manuscript at ${anchor}.`;
}

/**
 * Synthesize all upstream diagnostic signals (`tier0`, `mathGate`, `ballots`, `roundtableTrace`,
 * `deai`, `storyAudit`, `venueSpec`) into ONE deduplicated, priority-ordered (`P0 -> P1 -> P2`)
 * surgical Action Plan (`REV-1`, `REV-2`, ...) with strict 4-way honest routing.
 */
export function buildRevisionPlan({
  tier0 = null,
  mathGate = null,
  ballots = [],
  roundtableTrace = null,
  deai = null,
  storyAudit = null,
  venueSpec = null,
} = {}) {
  const candidates = [];
  const venueName = venueSpec?.name || 'target venue';

  // Helper to check if a seat triggered a mathGate high-confidence veto or cap
  const vetoSeatReasons = new Set(
    (mathGate?.capViolations || []).map((v) => String(v).split(':')[0].trim())
  );
  const blockReasonsText = Array.isArray(mathGate?.blockReasons) ? mathGate.blockReasons.join('; ') : '';

  // 1. Tier-0 Deterministic Preflight Findings
  if (tier0 && Array.isArray(tier0.findings)) {
    for (const f of tier0.findings) {
      const priority = mapTier0Severity(f.severity);
      const route = classifyTier0Route(f);
      const anchor = normalizeAnchor(f.anchor || '[TIER0]');
      const isBlocker = priority === 'P0';
      candidates.push({
        priority,
        route,
        anchor,
        raisedBySeats: ['tier0-preflight'],
        issue: `[${f.code || f.family || 'TIER0'}] ${f.message || 'Preflight gate issue.'}`,
        whyItMatteredToAC: isBlocker
          ? `Hard Tier-0 desk-reject blocker at ${venueName}; prevents submission from surviving initial editorial screening.`
          : `Tier-0 preflight warning (${f.family || 'hygiene'}) that lowers reviewer trust or risks mechanical penalties.`,
        howToFix: f.remediation || 'Resolve this preflight check and re-run `areachair check`.',
        closeCriterion: route === 'author-required'
          ? `Fix underlying pipeline/dataset/stat discrepancy and re-run Tier-0 preflight at ${anchor} with 0 ${f.code || 'blocker'} findings.`
          : `Re-run Tier-0 preflight and confirm finding ${f.code || f.id || ''} clears cleanly at ${anchor}.`,
        blocksAcceptance: isBlocker,
        fidelityLocks: null,
      });
    }
  }

  // 2. Sealed Reviewer Ballots (R3 final preferred over R1 when passed)
  const seatList = Array.isArray(ballots) ? ballots : [];
  for (const ballot of seatList) {
    const seatId = ballot?.seatId || 'reviewer';
    const roleTitle = ballot?.roleTitle || seatId;
    const mg = ballot?.mathGateBallot || {};
    const seatScore = typeof mg.overallScore === 'number' ? mg.overallScore : 0;
    const seatConf = typeof mg.confidence === 'number' ? mg.confidence : 3;
    const isVetoSeat = seatScore <= -2 && seatConf >= 4;
    const wasCapped = vetoSeatReasons.has(seatId);

    const findings = Array.isArray(mg.findings) ? mg.findings : [];
    for (const f of findings) {
      if (f.resolved === true) continue;
      const priority = PRIORITY_RANK[f.severity] !== undefined ? f.severity : 'P1';
      const route = classifyReviewerFindingRoute(f);
      const anchor = normalizeAnchor(f.evidenceAnchor || f.anchor || '[SEC:1]');
      const blocksAcceptance = priority === 'P0' || priority === 'P1' || isVetoSeat;

      let whyAC = `Raised by ${roleTitle} (score ${seatScore >= 0 ? `+${seatScore}` : seatScore}, confidence ${seatConf}/5).`;
      if (isVetoSeat && (priority === 'P0' || priority === 'P1')) {
        whyAC += ' Directly triggers High-Confidence Reject Veto in the AC Mathematical Gate, mechanically blocking ACCEPT.';
      } else if (wasCapped && (priority === 'P0' || priority === 'P1')) {
        whyAC += ' Triggered Severity Score Cap clamping on this seat in the AC Mathematical Gate.';
      } else if (priority === 'P0' || priority === 'P1') {
        whyAC += ` Unresolved ${priority} defect blocks unconditional acceptance${blockReasonsText ? ` (${blockReasonsText})` : ''}.`;
      }

      const howToFix = f.remediation
        || (route === 'author-required'
          ? `Run the missing experiment, baseline, ablation, or proof requested for "${f.summary}" and incorporate verified results at ${anchor}.`
          : `Revise prose, notation, or framing at ${anchor} to resolve "${f.summary}".`);

      const flipCondition = mg.flipIf && (priority === 'P0' || priority === 'P1')
        ? normalizeSentencePunctuation(mg.flipIf)
        : null;

      candidates.push({
        priority,
        route,
        anchor,
        raisedBySeats: [seatId],
        issue: f.summary || 'Unresolved reviewer weakness.',
        whyItMatteredToAC: whyAC,
        howToFix,
        closeCriterion: buildCloseCriterion(route, f.summary, anchor),
        flipCondition,
        blocksAcceptance,
        fidelityLocks: null,
      });
    }

    // Check breached weakest-link charter dimensions (score === 0 breaches D_min >= 1!)
    if (mg.dimensions && typeof mg.dimensions === 'object') {
      for (const [dim, val] of Object.entries(mg.dimensions)) {
        if (val === 0) {
          const isExpDim = /evidence|method|statist|reproduc|baseline/.test(dim);
          const route = isExpDim ? 'author-required' : 'storytelling-upgrade';
          candidates.push({
            priority: 'P0',
            route,
            anchor: '[SEC:4]',
            raisedBySeats: [seatId],
            issue: `Charter dimension "${dim}" scored 0/3 (breaches global weakest-link floor D_min >= 1).`,
            whyItMatteredToAC: `Unconditional ACCEPT mechanically requires D_min >= 1 across all 10 charter dimensions; ${seatId} scored "${dim}" at 0/3.`,
            howToFix: mg.flipIf || `Address root ${dim.replace(/_/g, ' ')} deficiency raised by ${roleTitle}.`,
            closeCriterion: `Delta review lifts "${dim}" to >= 1/3 on ${seatId} so global D_min >= 1.`,
            blocksAcceptance: true,
            fidelityLocks: null,
          });
        }
      }
    }
  }

  // 3. Unresolved Contested Challenges from Mini-Roundtable Trace
  if (roundtableTrace && Array.isArray(roundtableTrace.events)) {
    for (const ev of roundtableTrace.events) {
      if (ev.type !== 'submission' || ev.killCam?.blocked) continue;
      const dirs = Array.isArray(ev.directives) ? ev.directives : [];
      for (const d of dirs) {
        if (d.tag === 'CHALLENGE' && d.attrs?.claim) {
          const text = `${d.attrs.claim} ${ev.body || ''}`;
          const route = AUTHOR_REQUIRED_PATTERNS.some((re) => re.test(text)) ? 'author-required' : 'valid-fixable';
          candidates.push({
            priority: 'P1',
            route,
            anchor: normalizeAnchor(d.attrs.anchor || '[SEC:4]'),
            raisedBySeats: [ev.seatId || 'roundtable-seat'],
            issue: `Roundtable challenge (turn #${ev.seq}): ${d.attrs.claim}`,
            whyItMatteredToAC: 'Surfaced as an anchored peer challenge during R2 cross-examination that shaped AC disagreement resolution.',
            howToFix: route === 'author-required'
              ? 'Provide concrete new empirical or formal evidence directly refuting this cross-examination challenge.'
              : 'Clarify the contested claim explicitly in the manuscript and anchor it to existing tables/proofs.',
            closeCriterion: `Contested claim "${d.attrs.claim}" resolved with verifiable manuscript evidence at ${normalizeAnchor(d.attrs.anchor || '[SEC:4]')}.`,
            blocksAcceptance: false,
            fidelityLocks: null,
          });
        }
      }
    }
  }

  // 4. De-AI Audit Report: Tier-D Snake-Oil (P0 urgent integrity!) + Layer 1-4 findings
  if (deai) {
    if (Array.isArray(deai.blockedSnakeOilWarnings)) {
      for (const w of deai.blockedSnakeOilWarnings) {
        candidates.push({
          priority: 'P0',
          route: 'valid-fixable',
          anchor: '[SEC:0]',
          raisedBySeats: ['deai-integrity-guard'],
          issue: `CRITICAL Tier-D integrity artifact (${w.methodId}): ${w.warning}`,
          whyItMatteredToAC: 'Triggers immediate automated desk rejection and academic misconduct investigation at CS venues.',
          howToFix: w.remediation || 'Strip all Tier-D invisible Unicode, homoglyphs, hidden text, or tortured phrases immediately.',
          closeCriterion: 'Re-running detectSnakeOilEvasion() returns detected: false with 0 Tier-D artifacts.',
          blocksAcceptance: true,
          fidelityLocks: null,
        });
      }
    }

    if (Array.isArray(deai.findings)) {
      for (const f of deai.findings) {
        const isSubstanceMissingWork = f.layer === 'scientific_substance'
          && /(?:VACUOUS_ABLATION|MISSING_NEGATIVE_RESULTS|FABRICATED_STATS)/.test(f.signalId || '');
        const route = isSubstanceMissingWork ? 'author-required' : 'deai-calibration';
        const priority = f.severity === 'P1' ? 'P1' : 'P2';
        const anchor = normalizeAnchor(f.anchor || '[SEC:1]');
        candidates.push({
          priority,
          route,
          anchor,
          raisedBySeats: ['deai-coach'],
          issue: `[${f.signalId}] ${f.signalName || f.signalId}: "${String(f.excerpt || '').slice(0, 110)}"`,
          whyItMatteredToAC: f.whyReviewersNotice || 'Triggers reviewer fatigue and skepticism regarding authorial rigor.',
          howToFix: f.suggestedRewrite || 'Apply subtractive pre-2023 academic prose calibration while keeping all scientific facts invariant.',
          closeCriterion: buildCloseCriterion(route, f.signalName || f.signalId, anchor, f.suggestedRewrite),
          blocksAcceptance: false,
          fidelityLocks: f.fidelityLocks || null,
        });
      }
    }
  }

  // 5. Storytelling Coach Audit (Subfield Mismatch + Fatal Triggers + Missing Narrative Beats)
  if (storyAudit) {
    if (storyAudit.subfieldMismatch?.detected) {
      candidates.push({
        priority: storyAudit.subfieldMismatch.severity === 'HIGH' ? 'P0' : 'P1',
        route: 'storytelling-upgrade',
        anchor: '[SEC:1]',
        raisedBySeats: ['story-coach'],
        issue: storyAudit.subfieldMismatch.diagnosis,
        whyItMatteredToAC: `Submissions framed in the wrong CS subfield rhetoric routinely fail to win a PC Champion at ${venueName}.`,
        howToFix: (storyAudit.subfieldMismatch.reframingSteps || []).join(' '),
        closeCriterion: `Re-running analyzeStorytelling() for ${venueName} shows subfieldMismatch.detected === false.`,
        blocksAcceptance: storyAudit.subfieldMismatch.severity === 'HIGH',
        fidelityLocks: null,
      });
    }

    if (Array.isArray(storyAudit.fatalRejectionTriggerAudit)) {
      for (const trig of storyAudit.fatalRejectionTriggerAudit) {
        if (!trig.riskTriggered) continue;
        const route = AUTHOR_REQUIRED_PATTERNS.some((re) => re.test(`${trig.trigger} ${trig.diagnostic}`))
          ? 'author-required'
          : 'storytelling-upgrade';
        candidates.push({
          priority: 'P1',
          route,
          anchor: route === 'author-required' ? '[SEC:4]' : '[SEC:1]',
          raisedBySeats: ['story-coach'],
          issue: `${venueName} fatal rejection trigger risk: ${trig.trigger}`,
          whyItMatteredToAC: `${trig.diagnostic} This is a documented high-frequency rejection cause at ${venueName}.`,
          howToFix: route === 'author-required'
            ? `Collect and report the concrete evidence required to neutralize: "${trig.trigger}".`
            : `Revise manuscript framing and mandatory sections to address: "${trig.trigger}".`,
          closeCriterion: `Fatal trigger check "${trig.trigger}" evaluates to riskTriggered: false.`,
          blocksAcceptance: true,
          fidelityLocks: null,
        });
      }
    }

    if (Array.isArray(storyAudit.narrativeBeatAudits)) {
      for (const b of storyAudit.narrativeBeatAudits) {
        if (b.status !== 'MISSING') continue;
        candidates.push({
          priority: 'P2',
          route: 'storytelling-upgrade',
          anchor: normalizeAnchor(b.anchor || '[SEC:1]'),
          raisedBySeats: ['story-coach'],
          issue: `Missing ${venueName} narrative beat: ${b.beat}`,
          whyItMatteredToAC: `${b.evidenceFound} Clear narrative beats help Area Chairs and PC Champions synthesize acceptance rationale.`,
          howToFix: b.coachingAction,
          closeCriterion: `Narrative beat "${b.beat}" upgrades from MISSING to STRONG at ${normalizeAnchor(b.anchor || '[SEC:1]')}.`,
          blocksAcceptance: false,
          fidelityLocks: null,
        });
      }
    }
  }

  // 6. Deduplicate candidates cleanly across seats & tools
  const merged = [];
  for (const cand of candidates) {
    const candTokens = tokenizeTopic(`${cand.issue} ${cand.howToFix}`);
    let matchedExisting = null;

    for (const ex of merged) {
      if (ex.route !== cand.route) continue;
      const sameAnchor = ex.anchor === cand.anchor;
      const sim = jaccardSimilarity(ex._tokens, candTokens);
      if ((sameAnchor && sim >= 0.42) || sim >= 0.65) {
        matchedExisting = ex;
        break;
      }
    }

    if (matchedExisting) {
      if (PRIORITY_RANK[cand.priority] < PRIORITY_RANK[matchedExisting.priority]) {
        matchedExisting.priority = cand.priority;
      }
      matchedExisting.blocksAcceptance = matchedExisting.blocksAcceptance || cand.blocksAcceptance;
      for (const s of cand.raisedBySeats) {
        if (!matchedExisting.raisedBySeats.includes(s)) {
          matchedExisting.raisedBySeats.push(s);
        }
      }
      if (!matchedExisting.whyItMatteredToAC.includes(cand.whyItMatteredToAC.slice(0, 40))) {
        matchedExisting.whyItMatteredToAC = `${matchedExisting.whyItMatteredToAC} ${cand.whyItMatteredToAC}`.slice(0, 420);
      }
      if (!matchedExisting.flipCondition && cand.flipCondition) {
        matchedExisting.flipCondition = cand.flipCondition;
      }
      if (cand.howToFix.length > matchedExisting.howToFix.length) {
        matchedExisting.howToFix = cand.howToFix;
      }
      for (const t of candTokens) matchedExisting._tokens.add(t);
    } else {
      merged.push({ ...cand, raisedBySeats: [...cand.raisedBySeats], _tokens: candTokens });
    }
  }

  // 7. Sort strictly: P0 -> P1 -> P2, blocking first, route priority, multi-seat consensus first
  merged.sort((a, b) => {
    const pDiff = PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
    if (pDiff !== 0) return pDiff;
    if (a.blocksAcceptance !== b.blocksAcceptance) return a.blocksAcceptance ? -1 : 1;
    const rDiff = ROUTE_ORDER[a.route] - ROUTE_ORDER[b.route];
    if (rDiff !== 0) return rDiff;
    return b.raisedBySeats.length - a.raisedBySeats.length;
  });

  const items = merged.map((entry, idx) => ({
    id: `REV-${idx + 1}`,
    priority: entry.priority,
    route: entry.route,
    anchor: entry.anchor,
    raisedBySeats: entry.raisedBySeats.sort(),
    issue: normalizeSentencePunctuation(entry.issue),
    whyItMatteredToAC: normalizeSentencePunctuation(entry.whyItMatteredToAC),
    howToFix: normalizeSentencePunctuation(entry.howToFix),
    closeCriterion: normalizeSentencePunctuation(entry.closeCriterion),
    ...(entry.flipCondition ? { flipCondition: normalizeSentencePunctuation(entry.flipCondition) } : {}),
    blocksAcceptance: entry.blocksAcceptance,
    ...(entry.fidelityLocks ? { fidelityLocks: entry.fidelityLocks } : {}),
  }));

  const byPriority = { P0: 0, P1: 0, P2: 0 };
  const byRoute = {
    'valid-fixable': 0,
    'author-required': 0,
    'storytelling-upgrade': 0,
    'deai-calibration': 0,
  };
  let decisionBlockingCount = 0;

  for (const item of items) {
    byPriority[item.priority] = (byPriority[item.priority] || 0) + 1;
    byRoute[item.route] = (byRoute[item.route] || 0) + 1;
    if (item.blocksAcceptance) decisionBlockingCount += 1;
  }

  return {
    schemaVersion: '1.0.0',
    venueId: venueSpec?.id || null,
    venueName,
    summary: {
      totalItems: items.length,
      byPriority,
      byRoute,
      decisionBlockingCount,
      requiresNewExperimentsOrProofs: byRoute['author-required'] > 0,
    },
    items,
  };
}
