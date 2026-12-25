import path from 'node:path';
import { ensureDirSafe, writeFileAtomicNoDelete } from '../core/fs-safe.mjs';
import { redactObject } from '../core/redact.mjs';
import { renderDeAiBadgeSvg, renderReadinessBadgeSvg } from './badge-svg.mjs';

function escapeHtml(raw) {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function fmtSigned(n) {
  const num = Number(n);
  if (!Number.isFinite(num)) return 'n/a';
  return num > 0 ? `+${num}` : String(num);
}

function verdictTone(verdict) {
  const v = String(verdict || '').toUpperCase();
  if ([
    'ACCEPT', 'PASS', 'PASSED', 'LOW', 'STRONG', 'CHAMPION_READY', 'COMPETITIVE',
    'HIGH', 'WINNABLE', 'HIGH_WINNABLE', 'ORAL', 'SPOTLIGHT', 'POSTER',
    'ORAL_SPOTLIGHT_CONTENDER', 'POSTER_COMPETITIVE',
  ].includes(v)) return 'good';
  if ([
    'MINOR_REVISION', 'WARN', 'WARNING', 'MODERATE', 'PARTIAL', 'ADEQUATE',
    'SOLID_NEEDS_SHARPENING', 'INFO', 'STANDARD', 'BORDERLINE', 'BORDERLINE_RISK',
    'MODERATE_WINNABLE', 'NOT_APPLICABLE',
  ].includes(v)) return 'warn';
  return 'bad';
}

function fmtPct(prob) {
  const num = Number(prob);
  if (!Number.isFinite(num)) return 'n/a';
  const pct = num <= 1.0001 && num >= 0 ? num * 100 : num;
  return `${pct.toFixed(1)}%`;
}

function pctBar(value, max = 100, tone = 'accent') {
  const safeVal = Number.isFinite(Number(value)) ? Number(value) : 0;
  const pct = Math.max(0, Math.min(100, Math.round((safeVal / Math.max(1, max)) * 100)));
  const fillMap = {
    good: '#266948',
    warn: '#b87a1c',
    bad: '#c93b3b',
    accent: '#b85a3a',
    info: '#2f5a8a',
  };
  const fill = fillMap[tone] || fillMap.accent;
  return `<svg class="bar-svg" viewBox="0 0 100 8" preserveAspectRatio="none" aria-hidden="true"><rect x="0" y="0" width="100" height="8" rx="4" fill="currentColor" opacity="0.14"/><rect x="0" y="0" width="${pct}" height="8" rx="4" fill="${fill}"/></svg>`;
}

function renderTier0Section(tier0) {
  if (!tier0) return '';
  const s = tier0.summary || {};
  const findings = Array.isArray(tier0.findings) ? tier0.findings : [];
  const rows = findings.length > 0
    ? findings.map((f) => `
      <tr>
        <td><span class="pill pill-${verdictTone(f.severity === 'BLOCKER' ? 'REJECT' : f.severity === 'WARNING' ? 'WARN' : 'PASS')}">${escapeHtml(f.severity)}</span></td>
        <td><code>${escapeHtml(f.family)}</code></td>
        <td><code>${escapeHtml(f.code)}</code></td>
        <td><code>${escapeHtml(f.anchor)}</code></td>
        <td><strong>${escapeHtml(f.message)}</strong><div class="muted">${escapeHtml(f.remediation)}</div></td>
      </tr>`).join('\n')
    : '<tr><td colspan="5" class="muted">Zero desk-reject blockers or warnings detected in Tier-0 preflight.</td></tr>';

  const readiness = tier0.readinessSignals || null;
  const readinessBlock = readiness && Array.isArray(readiness.signals) && readiness.signals.length > 0
    ? `
    <h3>Manuscript Readiness Signals ($0 Empirical Correlates)</h3>
    <p class="muted">
      Overall Readiness: <span class="pill pill-${verdictTone(readiness.readinessBand)}">${escapeHtml(readiness.readinessBand)} · ${escapeHtml(readiness.overallScore ?? readiness.readinessScore ?? 'n/a')}/100</span>
      · Scope: <code>${escapeHtml(readiness.inputScope || 'full_text')}</code>
      ${readiness.tierHint ? `· Signal: <strong>${escapeHtml(readiness.tierHint)}</strong>` : ''}
    </p>
    <div class="table-wrap">
      <table>
        <thead><tr><th>Signal</th><th>Status</th><th>Score</th><th>Anchor</th><th>Evidence &amp; Advice</th></tr></thead>
        <tbody>
          ${readiness.signals.map((sig) => `
            <tr>
              <td><strong>${escapeHtml(sig.name || sig.id)}</strong><div class="muted">${escapeHtml(sig.targetRange || '')}</div></td>
              <td><span class="pill pill-${verdictTone(sig.status)}">${escapeHtml(sig.status)}</span></td>
              <td><code>${escapeHtml(sig.applicable === false ? 'N/A' : `${sig.score}/100`)}</code></td>
              <td><code>${escapeHtml(sig.anchor || '[SEC:1]')}</code></td>
              <td><div>${escapeHtml(sig.evidenceFound || '')}</div><div class="muted">${escapeHtml(sig.advice || '')}</div></td>
            </tr>`).join('\n')}
        </tbody>
      </table>
    </div>
    ${readiness.calibrationNote ? `<p class="muted">${escapeHtml(readiness.calibrationNote)}</p>` : ''}`
    : '';

  return `
  <section class="panel" id="tier0">
    <div class="panel-head">
      <h2>1. Deterministic Tier-0 Desk-Reject Preflight ($0)</h2>
      <span class="pill pill-${verdictTone(tier0.verdict)}">${escapeHtml(tier0.verdict)}</span>
    </div>
    <div class="kpi-grid">
      <div class="kpi"><div class="kpi-label">Blockers</div><div class="kpi-val ${s.blockers > 0 ? 'txt-bad' : 'txt-good'}">${escapeHtml(s.blockers ?? 0)}</div></div>
      <div class="kpi"><div class="kpi-label">Warnings</div><div class="kpi-val">${escapeHtml(s.warnings ?? 0)}</div></div>
      <div class="kpi"><div class="kpi-label">Est. Body Pages</div><div class="kpi-val">${escapeHtml(s.estimatedBodyPages ?? 'n/a')}</div></div>
      <div class="kpi"><div class="kpi-label">Body Words</div><div class="kpi-val">${escapeHtml(s.bodyWords ?? 'n/a')}</div></div>
      <div class="kpi"><div class="kpi-label">Statcheck / Leaks</div><div class="kpi-val">${escapeHtml(s.statInconsistencies ?? 0)} / ${escapeHtml(s.codeLeakFindings ?? 0)}</div></div>
      ${readiness ? `<div class="kpi"><div class="kpi-label">Readiness ($0)</div><div class="kpi-val">${escapeHtml(readiness.overallScore ?? 'n/a')}/100</div></div>` : ''}
    </div>
    <div class="table-wrap">
      <table>
        <thead><tr><th>Severity</th><th>Family</th><th>Code</th><th>Anchor</th><th>Diagnostic &amp; Remediation</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
    ${readinessBlock}
  </section>`;
}

function renderDeAiSection(deai) {
  if (!deai) return '';
  const bc = deai.baselineComparison || {};
  const layers = deai.layerScores || {};
  const snakeWarnings = Array.isArray(deai.blockedSnakeOilWarnings) ? deai.blockedSnakeOilWarnings : [];
  const findings = Array.isArray(deai.findings) ? deai.findings : [];

  const snakeBanner = snakeWarnings.length > 0
    ? `<div class="alert-bad"><strong>Tier-D Snake-Oil / Integrity Alert:</strong> ${snakeWarnings.map((w) => `${escapeHtml(w.methodId)} — ${escapeHtml(w.warning)}`).join(' | ')}</div>`
    : '';

  const metrics = [
    ['Sentence Burstiness CV', bc.sentenceLengthBurstinessCv?.manuscript, bc.sentenceLengthBurstinessCv?.pre2023Mean, bc.sentenceLengthBurstinessCv?.status],
    ['Guiraud Lexical Diversity', bc.lexicalDiversityGuiraud?.manuscript, bc.lexicalDiversityGuiraud?.pre2023Mean, bc.lexicalDiversityGuiraud?.status],
    ['AI Markers / 10k Words', bc.aiLexicalRatePer10k?.manuscript, bc.aiLexicalRatePer10k?.pre2023Mean, bc.aiLexicalRatePer10k?.status],
    ['Em-Dash / 1k Words', bc.emDashPer1kWords?.manuscript, bc.emDashPer1kWords?.pre2023Mean, bc.emDashPer1kWords?.status],
    ['Claim-to-Hedge Ratio', bc.claimToHedgeRatio?.manuscript, bc.claimToHedgeRatio?.pre2023Mean, bc.claimToHedgeRatio?.status],
    ['First-Person We / 1k', bc.firstPersonWePer1k?.manuscript, bc.firstPersonWePer1k?.pre2023Mean, bc.firstPersonWePer1k?.status],
  ];

  const metricRows = metrics.map(([label, ms, pre, status]) => `
    <tr>
      <td>${escapeHtml(label)}</td>
      <td><strong>${escapeHtml(ms ?? 'n/a')}</strong></td>
      <td>${escapeHtml(pre ?? 'n/a')}</td>
      <td><span class="pill pill-${status === 'IN_BAND' ? 'good' : 'warn'}">${escapeHtml(status || 'N/A')}</span></td>
    </tr>`).join('\n');

  const layerCards = [
    ['Layer 1 · Lexical', layers.lexical ?? 0],
    ['Layer 2 · Syntactic & Cadence', layers.syntacticCadence ?? 0],
    ['Layer 3 · Discourse & Rhetoric', layers.discourseRhetorical ?? 0],
    ['Layer 4 · Scientific Substance', layers.scientificSubstance ?? 0],
  ].map(([label, score]) => `
    <div class="subcard">
      <div class="subcard-row"><span>${escapeHtml(label)}</span><strong>${escapeHtml(score)}/100</strong></div>
      ${pctBar(score, 100, score >= 55 ? 'bad' : score >= 25 ? 'warn' : 'good')}
    </div>`).join('\n');

  const findingRows = findings.slice(0, 12).map((f) => `
    <tr>
      <td><span class="pill pill-${f.severity === 'P1' ? 'bad' : 'warn'}">${escapeHtml(f.severity)}</span></td>
      <td><code>${escapeHtml(f.anchor)}</code></td>
      <td><code>${escapeHtml(f.signalId)}</code><div class="muted">"${escapeHtml(f.excerpt)}"</div></td>
      <td><div>${escapeHtml(f.whyReviewersNotice)}</div><div class="muted"><strong>Rewrite guidance:</strong> ${escapeHtml(f.suggestedRewrite)}</div></td>
    </tr>`).join('\n');

  return `
  <section class="panel" id="deai">
    <div class="panel-head">
      <h2>2. Empirical Pre-2023 CS De-AI Stylometry Radar ($0)</h2>
      <span class="pill pill-${verdictTone(deai.riskBand)}">${escapeHtml(deai.riskBand)} · ${escapeHtml(deai.overallFlavorIndex ?? 0)}/100</span>
    </div>
    <p class="muted">Calibrated against verified pre-ChatGPT CS papers (<code>${escapeHtml(bc.baselineCorpus || 'pre2023-cs-verified')}</code>, subfield: <code>${escapeHtml(bc.baselineSubfield || deai.subfield || 'ai-ml')}</code>).</p>
    ${snakeBanner}
    <div class="grid-4">${layerCards}</div>
    <div class="table-wrap">
      <table>
        <thead><tr><th>Stylometry Axis</th><th>Manuscript</th><th>Pre-2023 Clean Mean</th><th>Band Status</th></tr></thead>
        <tbody>${metricRows}</tbody>
      </table>
    </div>
    ${findings.length > 0 ? `
    <h3>Detected Stylistic &amp; Substance Signals (${findings.length})</h3>
    <div class="table-wrap">
      <table>
        <thead><tr><th>Sev</th><th>Anchor</th><th>Signal &amp; Excerpt</th><th>Why CS Reviewers Notice &amp; Fidelity-Locked Fix</th></tr></thead>
        <tbody>${findingRows}</tbody>
      </table>
    </div>` : '<p class="muted">No elevated AI-flavor signals detected above pre-2023 CS baselines.</p>'}
  </section>`;
}

function renderBallotCards(ballots, heading, seal, mathGate = null) {
  if (!Array.isArray(ballots) || ballots.length === 0) return '';
  const sealPill = seal?.sealSha256
    ? `<span class="mono-pill">SHA-256 Seal: ${escapeHtml(String(seal.sealSha256).slice(0, 16))}...</span>`
    : '';
  const evalBySeat = new Map((mathGate?.seatEvaluations || []).map((s) => [s.seatId, s]));
  const auditBySeat = mathGate?.qualityAudit?.bySeatId || {};

  const cards = ballots.map((b) => {
    const mg = b.mathGateBallot || {};
    const vn = b.venueNative || {};
    const dims = mg.dimensions || {};
    const findings = Array.isArray(mg.findings) ? mg.findings : [];
    const seatEval = evalBySeat.get(b.seatId) || null;
    const seatAudit = auditBySeat[b.seatId] || null;
    const qScore = seatEval?.qualityScore ?? seatAudit?.qualityScore ?? null;
    const qTier = seatEval?.qualityTier || seatAudit?.qualityTier || null;
    const qFlags = Array.isArray(seatEval?.qualityFlags) ? seatEval.qualityFlags : (Array.isArray(seatAudit?.flags) ? seatAudit.flags : []);
    const lwProtected = Boolean(seatEval?.loneWolfProtected || seatAudit?.loneWolfProtected);
    const aiSlop = seatEval?.aiSlopScore ?? seatAudit?.signals?.aiSlopReview?.aiSlopScore ?? null;

    let qualityHtml = '';
    if (qScore !== null && Number.isFinite(Number(qScore))) {
      const qBadgeTone = lwProtected ? 'good' : (qTier === 'LOW_QUALITY' || qTier === 'EXCLUDED' || qFlags.length > 0 ? 'bad' : 'good');
      const qLabel = lwProtected
        ? `Lone-Wolf Protected · Q ${Number(qScore).toFixed(2)}`
        : (qTier === 'EXCLUDED' || qTier === 'LOW_QUALITY'
          ? `${qTier} · Q ${Number(qScore).toFixed(2)}`
          : `Quality ${Number(qScore).toFixed(2)}`);
      const flagPills = qFlags.map((fl) => `<span class="pill pill-warn">${escapeHtml(fl)}</span>`).join(' ');
      const slopNote = Number.isFinite(Number(aiSlop)) && Number(aiSlop) >= 25
        ? ` <span class="mono-pill">AI-Slop ${escapeHtml(Math.round(Number(aiSlop)))}/100</span>`
        : '';
      qualityHtml = `<div class="ballot-quality-row muted"><span class="pill pill-${qBadgeTone}">${escapeHtml(qLabel)}</span> ${flagPills}${slopNote}</div>`;
    }

    const dimBars = Object.entries(dims).map(([k, v]) => `
      <div class="dim-row">
        <span class="dim-name">${escapeHtml(k.replace(/_/g, ' '))}</span>
        <span class="dim-bar">${pctBar(v, 3, v === 0 ? 'bad' : v === 1 ? 'warn' : 'good')}</span>
        <strong class="${v === 0 ? 'txt-bad' : ''}">${escapeHtml(v)}/3</strong>
      </div>`).join('\n');

    const findingsList = findings.length > 0
      ? `<ul class="finding-list">${findings.map((f) => `<li><span class="pill pill-${f.resolved ? 'good' : f.severity === 'P0' ? 'bad' : 'warn'}">${escapeHtml(f.severity)}${f.resolved ? ' RESOLVED' : ''}</span> <code>${escapeHtml(f.evidenceAnchor)}</code> ${escapeHtml(f.summary)}</li>`).join('')}</ul>`
      : '<p class="muted">No blocking defects logged by this seat.</p>';

    return `
    <article class="ballot-card">
      <div class="ballot-head">
        <div>
          <h3>${escapeHtml(b.roleTitle || b.seatId)}</h3>
          <div class="muted"><code>${escapeHtml(b.seatId)}</code> · ${escapeHtml(b.model || 'mock/deterministic')}</div>
        </div>
        <div class="score-stack">
          <span class="pill pill-${mg.overallScore >= 1 ? 'good' : 'bad'}">Gate ${escapeHtml(fmtSigned(mg.overallScore))}</span>
          <span class="mono-pill">Venue: ${escapeHtml(vn.primaryRating ?? 'n/a')} · Conf ${escapeHtml(mg.confidence ?? vn.confidence ?? 'n/a')}/5</span>
        </div>
      </div>
      ${qualityHtml}
      <div class="dim-grid">${dimBars}</div>
      <h4>Anchored Findings</h4>
      ${findingsList}
      <div class="flip-box"><strong>Flip Condition:</strong> ${escapeHtml(mg.flipIf || 'n/a')}</div>
    </article>`;
  }).join('\n');

  return `
  <section class="panel" id="blind-r1">
    <div class="panel-head">
      <h2>${escapeHtml(heading)}</h2>
      ${sealPill}
    </div>
    <div class="ballot-grid">${cards}</div>
  </section>`;
}

function renderRoundtableSection(trace) {
  if (!trace || !Array.isArray(trace.events) || trace.events.length === 0) return '';
  const flips = Array.isArray(trace.positionFlips) ? trace.positionFlips : [];
  const relevantEvents = trace.events.filter((ev) =>
    ev.type === 'r1_sealed'
    || ev.type === 'gate_blocked'
    || ev.type === 'position_flipped'
    || (ev.type === 'submission' && (ev.phase === 'r2_cross_exam' || ev.phase === 'ac_meta'))
  );

  const flipBanners = flips.map((fl) => `
    <div class="flip-banner">
      <span class="pill pill-good">POSITION FLIP</span>
      <strong>${escapeHtml(fl.seatId)}</strong> moved <code>${escapeHtml(fmtSigned(fl.fromScore))} -&gt; ${escapeHtml(fmtSigned(fl.toScore))}</code> (trigger seq #${escapeHtml(fl.triggerSeq)}): ${escapeHtml(fl.triggerReason)}
    </div>`).join('\n');

  const items = relevantEvents.map((ev) => {
    if (ev.type === 'r1_sealed') {
      return `<div class="tl-item tl-seal"><strong>#${escapeHtml(ev.seq)} · Round 1 Cryptographically Sealed</strong> — ${escapeHtml(ev.seatCount)} isolated ballots sealed with <code>${escapeHtml(String(ev.sealSha256 || '').slice(0, 20))}...</code></div>`;
    }
    if (ev.type === 'gate_blocked') {
      const gates = (ev.killCam?.gates || []).map((g) => g.toUpperCase()).join(', ') || 'ANTIFLUFF';
      return `
      <div class="tl-item tl-killcam">
        <div class="tl-meta">
          <span class="killcam-stamp">STRUCK · ${escapeHtml(gates)}</span>
          <strong>#${escapeHtml(ev.seq)} · ${escapeHtml(ev.seatId)}</strong>
          <span class="muted">Phase: ${escapeHtml(ev.phase)}</span>
        </div>
        <div class="struck-text">${escapeHtml(ev.killCam?.attemptedText || ev.body || '')}</div>
      </div>`;
    }
    if (ev.type === 'position_flipped' && ev.positionFlip) {
      const fl = ev.positionFlip;
      return `
      <div class="tl-item tl-flip">
        <span class="pill pill-good">POSITION FLIP</span>
        <strong>#${escapeHtml(ev.seq)} · ${escapeHtml(fl.seatId)}</strong> shifted <code>${escapeHtml(fmtSigned(fl.fromScore))} -&gt; ${escapeHtml(fmtSigned(fl.toScore))}</code> — ${escapeHtml(fl.triggerReason)}
      </div>`;
    }
    const quotes = Array.isArray(ev.verifiedQuotes) && ev.verifiedQuotes.length > 0
      ? `<div class="quote-row">${ev.verifiedQuotes.map((q) => `<span class="mono-pill">QUOTE seq=#${escapeHtml(q.seq)} ${q.verified ? 'VERIFIED' : 'UNVERIFIED'}: "${escapeHtml(String(q.excerpt || '').slice(0, 64))}"</span>`).join(' ')}</div>`
      : '';
    return `
    <div class="tl-item">
      <div class="tl-meta">
        <strong>#${escapeHtml(ev.seq)} · ${escapeHtml(ev.seatId)}</strong>
        <span class="mono-pill">${escapeHtml(ev.phase)}</span>
      </div>
      ${quotes}
      <pre class="prose-pre">${escapeHtml(ev.body || '')}</pre>
    </div>`;
  }).join('\n');

  return `
  <section class="panel" id="roundtable">
    <div class="panel-head">
      <h2>4. Mini-Roundtable Cross-Exam, Anti-Fluff Kill Cam &amp; Position Flips</h2>
      <span class="mono-pill">Events: ${escapeHtml(trace.eventsCount ?? trace.events.length)} · Kill Cam Strikes: ${escapeHtml(trace.killCamStrikes ?? 0)} · Flips: ${escapeHtml(flips.length)}</span>
    </div>
    ${flipBanners}
    <div class="timeline">${items}</div>
  </section>`;
}

function renderMathGateAndAcSection(mathGate, acMetaReview, rubberStamp) {
  if (!mathGate) return '';
  const rules = Array.isArray(mathGate.ruleTrace) ? mathGate.ruleTrace : [];
  const ruleRows = rules.map((r) => `
    <tr>
      <td><code>${escapeHtml(r.id)}</code></td>
      <td>${escapeHtml(r.name)}</td>
      <td><span class="pill pill-${r.status === 'PASS' ? 'good' : r.status === 'INFO' ? 'warn' : 'bad'}">${escapeHtml(r.status)}</span></td>
      <td>${escapeHtml(r.summary)}</td>
    </tr>`).join('\n');

  const hasDenoising = Number.isFinite(Number(mathGate.qualityWeightedMean)) || Number.isFinite(Number(mathGate.acceptProbability));
  const tierProbs = mathGate.tierProbabilities && typeof mathGate.tierProbabilities === 'object' ? mathGate.tierProbabilities : null;
  const denoisingStrip = hasDenoising ? `
    <div class="kpi-grid">
      <div class="kpi"><div class="kpi-label">Raw vs Denoised Mean</div><div class="kpi-val">${escapeHtml(fmtSigned(mathGate.confidenceWeightedMean ?? mathGate.rawMeanEffectiveScore))} -&gt; ${escapeHtml(fmtSigned(mathGate.qualityWeightedMean ?? mathGate.meanEffectiveScore))}</div><div class="muted">Delta ${escapeHtml(fmtSigned(mathGate.meanDeltaFromDenoising ?? 0))} · Clean ${escapeHtml(fmtSigned(mathGate.denoisedMeanEffectiveScore ?? mathGate.qualityWeightedMean))}</div></div>
      ${Number.isFinite(Number(mathGate.acceptProbability)) ? `<div class="kpi"><div class="kpi-label">Calibrated P(Accept)</div><div class="kpi-val">${escapeHtml(fmtPct(mathGate.acceptProbability))}</div><div class="muted">Predicted Tier: ${escapeHtml(String(mathGate.tierPrediction || 'n/a').toUpperCase())}</div></div>` : ''}
      ${tierProbs ? `<div class="kpi"><div class="kpi-label">Tier Probabilities</div><div class="muted">Oral ${escapeHtml(fmtPct(tierProbs.oral))} · Spot ${escapeHtml(fmtPct(tierProbs.spotlight))} · Poster ${escapeHtml(fmtPct(tierProbs.poster))} · Reject ${escapeHtml(fmtPct(tierProbs.reject))}</div></div>` : ''}
      ${mathGate.qualityAudit ? `<div class="kpi"><div class="kpi-label">Panel Denoising Audit</div><div class="kpi-val">${escapeHtml(mathGate.qualityAudit.flaggedSeatCount ?? 0)} Flagged</div><div class="muted">${escapeHtml(mathGate.qualityAudit.cleanSeatCount ?? 0)}/${escapeHtml(mathGate.qualityAudit.seatCount ?? 0)} clean · ${escapeHtml(mathGate.qualityAudit.loneWolfProtectedCount ?? 0)} lone-wolf protected</div></div>` : ''}
    </div>` : '';

  const acBlock = acMetaReview ? `
    <div class="ac-box">
      <div class="panel-head">
        <h3>Area Chair Meta-Review Synthesis</h3>
        <span class="mono-pill">cannotOverrideMathGate: ${escapeHtml(String(Boolean(acMetaReview.cannotOverrideMathGate)))}</span>
      </div>
      <p><strong>Executive Summary:</strong> ${escapeHtml(acMetaReview.summary)}</p>
      ${acMetaReview.qualityDenoisingNote ? `<p><strong>Reviewer Quality &amp; Denoising Audit:</strong> ${escapeHtml(acMetaReview.qualityDenoisingNote)}</p>` : ''}
      <p><strong>Disagreement Resolution:</strong> ${escapeHtml(acMetaReview.disagreementResolution)}</p>
      ${Array.isArray(acMetaReview.decisiveWeaknesses) && acMetaReview.decisiveWeaknesses.length > 0
        ? `<h4>Decisive Weaknesses</h4><ul>${acMetaReview.decisiveWeaknesses.map((w) => `<li>${escapeHtml(w)}</li>`).join('')}</ul>`
        : ''}
      ${Array.isArray(acMetaReview.whatWouldFlipDecision) && acMetaReview.whatWouldFlipDecision.length > 0
        ? `<h4>What Would Flip This Decision</h4><ul>${acMetaReview.whatWouldFlipDecision.map((w) => `<li>${escapeHtml(w)}</li>`).join('')}</ul>`
        : ''}
    </div>` : '';

  const rsNote = rubberStamp
    ? `<p class="muted">Rubber-Stamp Calibration Health (N_min=${escapeHtml(rubberStamp.thresholdNMin ?? 14)}): <strong>${escapeHtml(rubberStamp.status)}</strong> (${escapeHtml(rubberStamp.totalAdjudications ?? 0)} total adjudications, ${escapeHtml(rubberStamp.trailingConsecutiveNonReject ?? 0)} trailing non-rejects).</p>`
    : '';

  return `
  <section class="panel" id="ac-gate">
    <div class="panel-head">
      <h2>5. Area Chair Un-Overridable Mathematical Gate</h2>
      <span class="pill pill-${verdictTone(mathGate.verdict)}">${escapeHtml(mathGate.verdict)} · ${escapeHtml(mathGate.venueNativeDecision || '')}</span>
    </div>
    <div class="kpi-grid">
      <div class="kpi"><div class="kpi-label">Active Gate Mean</div><div class="kpi-val">${escapeHtml(fmtSigned(mathGate.meanEffectiveScore))}</div></div>
      <div class="kpi"><div class="kpi-label">Score Spread</div><div class="kpi-val">${escapeHtml(mathGate.scoreSpread ?? 0)}</div></div>
      <div class="kpi"><div class="kpi-label">Global D_min</div><div class="kpi-val ${(mathGate.globalDMin ?? 0) < 1 ? 'txt-bad' : 'txt-good'}">${escapeHtml(mathGate.globalDMin ?? 0)}/3</div></div>
      <div class="kpi"><div class="kpi-label">High-Conf Veto</div><div class="kpi-val ${mathGate.highConfidenceRejectVeto ? 'txt-bad' : 'txt-good'}">${mathGate.highConfidenceRejectVeto ? 'ACTIVE' : 'NONE'}</div></div>
      <div class="kpi"><div class="kpi-label">Spread Arbitration</div><div class="kpi-val">${mathGate.arbitrationTriggered ? 'TRIGGERED' : 'NO'}</div></div>
    </div>
    ${denoisingStrip}
    <div class="table-wrap">
      <table>
        <thead><tr><th>Rule ID</th><th>Invariant</th><th>Status</th><th>Deterministic Trace</th></tr></thead>
        <tbody>${ruleRows}</tbody>
      </table>
    </div>
    ${acBlock}
    ${rsNote}
  </section>`;
}

function renderStorySection(storyAudit) {
  if (!storyAudit) return '';
  const beats = Array.isArray(storyAudit.narrativeBeatAudits) ? storyAudit.narrativeBeatAudits : [];
  const triggers = Array.isArray(storyAudit.fatalRejectionTriggerAudit) ? storyAudit.fatalRejectionTriggerAudit : [];
  const mismatch = storyAudit.subfieldMismatch?.detected
    ? `<div class="alert-bad"><strong>Subfield Narrative Mismatch:</strong> ${escapeHtml(storyAudit.subfieldMismatch.diagnosis)}</div>`
    : '';

  const oralAudit = storyAudit.oralSpotlightAudit || null;
  const oralLine = oralAudit
    ? `<p class="muted"><strong>Oral/Spotlight Narrative Audit:</strong> <span class="pill pill-${verdictTone(oralAudit.predictedNarrativeTier)}">${escapeHtml(oralAudit.predictedNarrativeTier)} · ${escapeHtml(oralAudit.score ?? 'n/a')}/100</span></p>`
    : '';

  return `
  <section class="panel" id="storytelling">
    <div class="panel-head">
      <h2>6. Venue Storytelling Arc &amp; Champion Coaching</h2>
      <span class="pill pill-${verdictTone(storyAudit.readinessBand)}">${escapeHtml(storyAudit.readinessBand)} · ${escapeHtml(storyAudit.overallNarrativeScore ?? 0)}/100</span>
    </div>
    ${oralLine}
    ${mismatch}
    <p><strong>${escapeHtml(storyAudit.winningStoryBlueprint?.headline || 'Winning Story Blueprint')}:</strong> ${escapeHtml(storyAudit.winningStoryBlueprint?.coreCommunityRule || '')}</p>
    <div class="table-wrap">
      <table>
        <thead><tr><th>Narrative Beat</th><th>Status</th><th>Anchor</th><th>Evidence &amp; Coaching Action</th></tr></thead>
        <tbody>
          ${beats.map((b) => `<tr><td><strong>${escapeHtml(b.beat)}</strong></td><td><span class="pill pill-${verdictTone(b.status)}">${escapeHtml(b.status)}</span></td><td><code>${escapeHtml(b.anchor)}</code></td><td><div>${escapeHtml(b.evidenceFound)}</div><div class="muted">${escapeHtml(b.coachingAction)}</div></td></tr>`).join('\n')}
        </tbody>
      </table>
    </div>
    ${triggers.some((t) => t.riskTriggered) ? `
    <h3>Triggered Venue Fatal Risks</h3>
    <ul>${triggers.filter((t) => t.riskTriggered).map((t) => `<li><strong>${escapeHtml(t.trigger)}</strong> — ${escapeHtml(t.diagnostic)}</li>`).join('')}</ul>` : ''}
  </section>`;
}

function renderRevisionSection(revisionPlan) {
  const items = Array.isArray(revisionPlan?.items) ? revisionPlan.items : [];
  if (items.length === 0) return '';
  return `
  <section class="panel" id="revision-plan">
    <div class="panel-head">
      <h2>7. Prioritized Action &amp; Revision Plan (P0 -&gt; P1 -&gt; P2)</h2>
      <span class="mono-pill">${escapeHtml(items.length)} Action Item(s)</span>
    </div>
    <div class="table-wrap">
      <table>
        <thead><tr><th>ID / Prio</th><th>Route</th><th>Anchor</th><th>Issue &amp; Fix Plan</th><th>Close Criterion</th></tr></thead>
        <tbody>
          ${items.map((it) => `
            <tr>
              <td><strong>${escapeHtml(it.id)}</strong> <span class="pill pill-${it.priority === 'P0' ? 'bad' : it.priority === 'P1' ? 'warn' : 'good'}">${escapeHtml(it.priority)}</span></td>
              <td><code>${escapeHtml(it.route)}</code></td>
              <td><code>${escapeHtml(it.anchor)}</code></td>
              <td><strong>${escapeHtml(it.issue)}</strong><div class="muted">${escapeHtml(it.howToFix)}</div></td>
              <td class="muted">${escapeHtml(it.closeCriterion)}</td>
            </tr>`).join('\n')}
        </tbody>
      </table>
    </div>
  </section>`;
}

function renderRebuttalSection(sim) {
  if (!sim || !sim.overallRebuttalScores) return '';
  const delta10 = sim.expectedScoreDelta10pt ?? sim.expectedNativeDelta ?? null;
  const deltaRange = Array.isArray(sim.expectedScoreDeltaRange10pt) ? sim.expectedScoreDeltaRange10pt : (Array.isArray(sim.expectedDeltaRange) ? sim.expectedDeltaRange : null);
  const tactics = Array.isArray(sim.tacticBreakdown) ? sim.tacticBreakdown.filter((x) => x && x.detected) : [];
  const unwinnable = Array.isArray(sim.unwinnableFlags) ? sim.unwinnableFlags : [];
  return `
  <section class="panel" id="rebuttal">
    <div class="panel-head">
      <h2>8. Author Rebuttal Stress-Test Simulation</h2>
      <span class="pill pill-${sim.decisionFlipped ? 'good' : 'warn'}">${sim.decisionFlipped ? 'DECISION FLIPPED' : 'HELD'} · Flip Prob ${escapeHtml(Math.round((sim.flipProbability || 0) * 100))}%</span>
    </div>
    <div class="kpi-grid">
      <div class="kpi"><div class="kpi-label">Before -&gt; Predicted</div><div class="kpi-val">${escapeHtml(sim.beforeDecision?.verdict || 'n/a')} -&gt; ${escapeHtml(sim.predictedAfterDecision?.verdict || 'n/a')}</div></div>
      ${delta10 !== null ? `<div class="kpi"><div class="kpi-label">Expected Score Delta (10pt)</div><div class="kpi-val">${escapeHtml(fmtSigned(Number(delta10).toFixed(2)))}</div>${deltaRange ? `<div class="muted">Range [${escapeHtml(fmtSigned(deltaRange[0]))}, ${escapeHtml(fmtSigned(deltaRange[1]))}]</div>` : ''}</div>` : ''}
      ${Number.isFinite(Number(sim.beforeAcceptProb)) && Number.isFinite(Number(sim.afterAcceptProb)) ? `<div class="kpi"><div class="kpi-label">Accept Prob Shift</div><div class="kpi-val">${escapeHtml(fmtPct(sim.beforeAcceptProb))} -&gt; ${escapeHtml(fmtPct(sim.afterAcceptProb))}</div></div>` : ''}
      ${sim.winnability ? `<div class="kpi"><div class="kpi-label">Winnability</div><div class="kpi-val">${escapeHtml(sim.winnability)}</div></div>` : ''}
      <div class="kpi"><div class="kpi-label">Directness / Evidence</div><div class="kpi-val">${escapeHtml(sim.overallRebuttalScores.directness)} / ${escapeHtml(sim.overallRebuttalScores.evidenceGrounding)}</div></div>
      <div class="kpi"><div class="kpi-label">Tone / Scope</div><div class="kpi-val">${escapeHtml(sim.overallRebuttalScores.toneCalibration)} / ${escapeHtml(sim.overallRebuttalScores.scopeHonesty)}</div></div>
    </div>
    ${tactics.length > 0 ? `<p class="muted"><strong>Detected Empirical Tactics:</strong> ${tactics.map((tk) => `${escapeHtml(tk.label || tk.name || tk.tacticId)} (${escapeHtml(fmtSigned(Number(tk.empiricalDelta10pt ?? tk.expectedLift ?? 0).toFixed(2)))})`).join(' · ')}</p>` : ''}
    ${unwinnable.length > 0 ? `<div class="alert-bad"><strong>Structurally Hard / Unwinnable Objection(s):</strong> ${unwinnable.map((u) => escapeHtml(u)).join(' | ')}</div>` : ''}
  </section>`;
}

const STANDALONE_CSS = `
:root {
  --bg: #faf8f5; --surface: #ffffff; --recessed: #f2eee7; --ink: #181715;
  --muted: #5c574f; --border: #e4ddd2; --accent: #b85a3a; --good: #266948;
  --warn: #b87a1c; --bad: #c93b3b; --mono: "Cascadia Code", Consolas, ui-monospace, monospace;
}
@media (prefers-color-scheme: dark) {
  :root {
    --bg: #111113; --surface: #1a1a1f; --recessed: #222229; --ink: #f4f1ea;
    --muted: #a6a095; --border: #2f2f38; --accent: #de7b58; --good: #47a876;
    --warn: #e2a43b; --bad: #ef5b5b;
  }
}
* { box-sizing: border-box; }
body { margin: 0; background: var(--bg); color: var(--ink); font: 15px/1.6 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
.wrap { max-width: 1120px; margin: 0 auto; padding: 32px 24px 64px; }
header.hero { background: var(--surface); border: 1px solid var(--border); border-radius: 12px; padding: 28px; margin-bottom: 24px; }
h1 { margin: 8px 0 6px; font: 700 28px/1.25 Georgia, "Palatino Linotype", serif; letter-spacing: -0.01em; }
h2 { margin: 0; font: 700 19px/1.3 Georgia, "Palatino Linotype", serif; }
h3 { margin: 16px 0 8px; font: 600 16px/1.35 Georgia, serif; }
h4 { margin: 12px 0 6px; font-size: 13px; text-transform: uppercase; letter-spacing: 0.06em; color: var(--muted); }
.eyebrow { font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.1em; color: var(--accent); }
.badges { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; margin-top: 14px; }
.panel { background: var(--surface); border: 1px solid var(--border); border-radius: 12px; padding: 22px 24px; margin-bottom: 20px; }
.panel-head { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 12px; margin-bottom: 14px; border-bottom: 1px solid var(--border); padding-bottom: 12px; }
.kpi-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 12px; margin: 14px 0; }
.kpi { background: var(--recessed); border: 1px solid var(--border); border-radius: 8px; padding: 12px 14px; }
.kpi-label { font-size: 11px; text-transform: uppercase; letter-spacing: 0.06em; color: var(--muted); }
.kpi-val { font-size: 20px; font-weight: 700; margin-top: 2px; font-family: var(--mono); }
.grid-4 { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 12px; margin: 14px 0; }
.subcard { background: var(--recessed); border: 1px solid var(--border); border-radius: 8px; padding: 12px; }
.subcard-row { display: flex; justify-content: space-between; margin-bottom: 6px; font-size: 13px; }
.bar-svg { width: 100%; height: 8px; display: block; }
.table-wrap { overflow-x: auto; margin-top: 12px; }
table { width: 100%; border-collapse: collapse; font-size: 13.5px; }
th, td { text-align: left; padding: 10px 12px; border-bottom: 1px solid var(--border); vertical-align: top; }
th { font-size: 11px; text-transform: uppercase; letter-spacing: 0.06em; color: var(--muted); background: var(--recessed); }
code { font-family: var(--mono); font-size: 12.5px; background: var(--recessed); padding: 1px 5px; border-radius: 4px; }
.pill { display: inline-block; padding: 2px 9px; border-radius: 999px; font-size: 11.5px; font-weight: 700; letter-spacing: 0.03em; }
.pill-good { background: rgba(38,105,72,0.16); color: var(--good); }
.pill-warn { background: rgba(184,122,28,0.18); color: var(--warn); }
.pill-bad { background: rgba(201,59,59,0.16); color: var(--bad); }
.mono-pill { display: inline-block; font-family: var(--mono); font-size: 12px; background: var(--recessed); border: 1px solid var(--border); padding: 3px 8px; border-radius: 6px; }
.muted { color: var(--muted); font-size: 13px; }
.txt-good { color: var(--good); }
.txt-bad { color: var(--bad); }
.alert-bad { background: rgba(201,59,59,0.12); border-left: 4px solid var(--bad); padding: 12px 14px; border-radius: 6px; margin: 12px 0; }
.ballot-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(420px, 1fr)); gap: 16px; }
.ballot-card { background: var(--recessed); border: 1px solid var(--border); border-radius: 10px; padding: 16px; }
.ballot-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 10px; margin-bottom: 10px; }
.ballot-quality-row { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-bottom: 8px; }
.score-stack { display: flex; flex-direction: column; align-items: flex-end; gap: 6px; }
.dim-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 6px 14px; margin: 10px 0; font-size: 12px; }
.dim-row { display: grid; grid-template-columns: 1fr 56px 26px; align-items: center; gap: 6px; }
.dim-name { text-transform: capitalize; color: var(--muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.finding-list { margin: 6px 0; padding-left: 18px; font-size: 13px; }
.flip-box { margin-top: 10px; padding-top: 8px; border-top: 1px dashed var(--border); font-size: 12.5px; color: var(--muted); }
.timeline { display: flex; flex-direction: column; gap: 12px; margin-top: 12px; }
.tl-item { border: 1px solid var(--border); background: var(--recessed); border-radius: 8px; padding: 12px 14px; }
.tl-killcam { border-left: 4px solid var(--bad); background: rgba(201,59,59,0.07); }
.tl-flip { border-left: 4px solid var(--good); background: rgba(38,105,72,0.08); }
.tl-seal { border-left: 4px solid var(--accent); }
.tl-meta { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-bottom: 6px; }
.killcam-stamp { background: var(--bad); color: #fff; font: 700 11px/1.2 var(--mono); padding: 3px 8px; border-radius: 4px; letter-spacing: 0.05em; }
.struck-text { text-decoration: line-through; opacity: 0.78; font-size: 13px; white-space: pre-wrap; }
.prose-pre { margin: 6px 0 0; white-space: pre-wrap; font-family: inherit; font-size: 13.5px; }
.quote-row { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 6px; }
.flip-banner { background: rgba(38,105,72,0.12); border: 1px solid rgba(38,105,72,0.35); border-radius: 8px; padding: 10px 14px; margin-bottom: 10px; font-size: 13.5px; }
.ac-box { margin-top: 16px; padding: 16px; background: var(--recessed); border-radius: 10px; border: 1px solid var(--border); }
footer { text-align: center; color: var(--muted); font-size: 12px; margin-top: 28px; }
@media print { body { background: #fff; color: #000; } .panel, header.hero { break-inside: avoid; } }
`;

/**
 * Exports a self-contained single-file HTML5 Glass-Box peer-review report.
 * Zero external assets, strict HTML entity escaping, secret-redacted, adaptive light/dark CSS.
 */
export function exportHtmlReport(report) {
  const safe = redactObject(report || {});
  const venueName = safe.venue?.name || safe.venueSpec?.name || safe.venueId || 'CS CORE A*';
  const title = safe.manuscript?.title || safe.dossier?.title || 'AreaChair Peer-Review Dossier';
  const verdict = safe.mathGate?.verdict || safe.status || safe.tier0?.verdict || 'COMPLETED';
  const nativeDecision = safe.mathGate?.venueNativeDecision || verdict;
  const readinessSvg = renderReadinessBadgeSvg(safe);
  const deaiSvg = safe.deai ? renderDeAiBadgeSvg(safe.deai) : '';
  const finalBallots = Array.isArray(safe.r3FinalBallots) && safe.r3FinalBallots.length > 0
    ? safe.r3FinalBallots
    : safe.r1BlindBallots;

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>AreaChair Report — ${escapeHtml(title)}</title>
  <style>${STANDALONE_CSS}</style>
</head>
<body>
  <main class="wrap">
    <header class="hero">
      <div class="eyebrow">AreaChair · Glass-Box CS Peer-Review Report</div>
      <h1>${escapeHtml(title)}</h1>
      <div class="muted">
        Venue: <strong>${escapeHtml(venueName)}</strong> (${escapeHtml(safe.venue?.subfield || 'cs')})
        · Run ID: <code>${escapeHtml(safe.runId || 'standalone')}</code>
        · Dossier SHA-256: <code>${escapeHtml(String(safe.dossier?.dossierSha256 || '').slice(0, 16) || 'n/a')}</code>
        · Cost: <code>$${escapeHtml(Number(safe.budget?.actualCostUsd || 0).toFixed(4))}</code>
      </div>
      <div class="badges">
        <span class="pill pill-${verdictTone(verdict)}">${escapeHtml(verdict)} · ${escapeHtml(nativeDecision)}</span>
        ${readinessSvg}
        ${deaiSvg}
      </div>
    </header>
    ${renderTier0Section(safe.tier0)}
    ${renderDeAiSection(safe.deai)}
    ${renderBallotCards(safe.r1BlindBallots, '3. Act 1 — Blind Isolated Round-1 Ballots', safe.seal, safe.mathGate)}
    ${renderRoundtableSection(safe.roundtableTrace)}
    ${finalBallots && finalBallots !== safe.r1BlindBallots ? renderBallotCards(finalBallots, '4b. Round-3 Post-Deliberation Final Ballots', null, safe.mathGate) : ''}
    ${renderMathGateAndAcSection(safe.mathGate, safe.acMetaReview, safe.rubberStampHealth)}
    ${renderStorySection(safe.storyAudit)}
    ${renderRevisionSection(safe.revisionPlan)}
    ${renderRebuttalSection(safe.rebuttalSimulation)}
    <footer>Generated locally by AreaChair (zero-dependency Node.js ESM, zero telemetry, secret-redacted standalone export).</footer>
  </main>
</body>
</html>
`;
}

/**
 * Writes a zero-backend static GitHub Pages showcase bundle (`index.html`, `report.json`,
 * `badge.svg`, `deai-badge.svg`) using zero-delete atomic writes.
 */
export function exportStaticPages(report, outDir) {
  const safe = redactObject(report || {});
  const resolvedDir = ensureDirSafe(outDir);

  const htmlPath = path.join(resolvedDir, 'index.html');
  const jsonPath = path.join(resolvedDir, 'report.json');
  const badgePath = path.join(resolvedDir, 'badge.svg');
  const deaiBadgePath = path.join(resolvedDir, 'deai-badge.svg');

  writeFileAtomicNoDelete(htmlPath, exportHtmlReport(safe));
  writeFileAtomicNoDelete(jsonPath, `${JSON.stringify(safe, null, 2)}\n`);
  writeFileAtomicNoDelete(badgePath, renderReadinessBadgeSvg(safe));
  writeFileAtomicNoDelete(deaiBadgePath, renderDeAiBadgeSvg(safe.deai || safe));

  return {
    schemaVersion: '1.0.0',
    outDir: resolvedDir,
    files: {
      indexHtml: htmlPath,
      reportJson: jsonPath,
      badgeSvg: badgePath,
      deaiBadgeSvg: deaiBadgePath,
    },
  };
}
