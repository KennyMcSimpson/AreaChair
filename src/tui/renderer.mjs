function makeStylizer(useColor) {
  if (!useColor) {
    const id = (s) => String(s ?? '');
    return {
      bold: id, dim: id, red: id, green: id, yellow: id, cyan: id, magenta: id,
      bgRed: id, bgGreen: id, bgYellow: id, accent: id,
    };
  }
  const wrap = (open, close = '\x1b[0m') => (s) => `${open}${String(s ?? '')}${close}`;
  return {
    bold: wrap('\x1b[1m'),
    dim: wrap('\x1b[2m'),
    red: wrap('\x1b[31m'),
    green: wrap('\x1b[32m'),
    yellow: wrap('\x1b[33m'),
    cyan: wrap('\x1b[36m'),
    magenta: wrap('\x1b[35m'),
    accent: wrap('\x1b[38;5;167m'),
    bgRed: wrap('\x1b[41;97;1m'),
    bgGreen: wrap('\x1b[42;30;1m'),
    bgYellow: wrap('\x1b[43;30;1m'),
  };
}

function fmtSigned(n) {
  const v = Number(n);
  if (!Number.isFinite(v)) return 'n/a';
  return v > 0 ? `+${v}` : String(v);
}

function asciiBar(val, max = 100, width = 18) {
  const clamped = Math.max(0, Math.min(max, Number(val) || 0));
  const filled = Math.round((clamped / Math.max(1, max)) * width);
  return `[${'#'.repeat(filled)}${'-'.repeat(Math.max(0, width - filled))}]`;
}

function padRight(str, len) {
  const s = String(str ?? '');
  return s.length >= len ? s.slice(0, len) : s + ' '.repeat(len - s.length);
}

function verdictChip(verdict, c) {
  const v = String(verdict || 'UNKNOWN').toUpperCase();
  if (v === 'ACCEPT' || v === 'PASS') return c.bgGreen(` ${v} `);
  if (v === 'MINOR_REVISION' || v === 'WARN') return c.bgYellow(` ${v} `);
  return c.bgRed(` ${v} `);
}

/**
 * Crisp instant ANSI terminal dashboard for SSH, headless CLI, and `areachair demo --tui`.
 */
export function renderTuiReport(report, opts = { color: true }) {
  const colorFlag = opts?.color !== false && !process.env.NO_COLOR;
  const c = makeStylizer(colorFlag);
  const r = report && typeof report === 'object' ? report : {};
  const lines = [];
  const hr = c.dim('='.repeat(78));
  const subHr = c.dim('-'.repeat(78));

  const venueName = r.venue?.name || r.venueSpec?.name || r.venueId || 'CS CORE A*';
  const venueSubfield = r.venue?.subfield || r.venueSpec?.subfield || 'cs';
  const title = r.manuscript?.title || r.dossier?.title || 'AreaChair Peer-Review Report';
  const verdict = r.mathGate?.verdict || r.status || r.tier0?.verdict || 'COMPLETED';
  const nativeDecision = r.mathGate?.venueNativeDecision || verdict;

  lines.push(hr);
  lines.push(`${c.accent(c.bold('AREACHAIR'))} ${c.dim('|')} ${c.bold(venueName)} ${c.dim(`(${venueSubfield})`)}  ${verdictChip(verdict, c)}  ${c.bold(nativeDecision)}`);
  lines.push(`${c.bold('Paper:')} ${title}`);
  const metaParts = [
    `Run: ${r.runId || 'local'}`,
    r.seal?.sealSha256 ? `R1 Seal: ${String(r.seal.sealSha256).slice(0, 12)}` : null,
    r.budget ? `Calls: ${r.budget.callsMade ?? 0}/${r.budget.maxCallsDag ?? 0} · Cost: $${Number(r.budget.actualCostUsd || 0).toFixed(4)}` : null,
  ].filter(Boolean);
  lines.push(c.dim(metaParts.join('  |  ')));
  lines.push(hr);

  // 1. Tier-0 Preflight Summary
  if (r.tier0) {
    const s = r.tier0.summary || {};
    const t0Color = r.tier0.verdict === 'PASS' ? c.green : r.tier0.verdict === 'WARN' ? c.yellow : c.red;
    lines.push(`${c.bold('[1] TIER-0 PREFLIGHT')}  ${t0Color(c.bold(r.tier0.verdict))}  ${c.dim(`blockers=${s.blockers ?? 0} warnings=${s.warnings ?? 0} info=${s.info ?? 0} pages=${s.estimatedBodyPages ?? 'n/a'} words=${s.bodyWords ?? 'n/a'}`)}`);
    for (const f of (r.tier0.findings || []).slice(0, 4)) {
      const tag = f.severity === 'BLOCKER' ? c.red('BLOCKER') : f.severity === 'WARNING' ? c.yellow('WARN   ') : c.cyan('INFO   ');
      lines.push(`    ${tag} ${c.dim(padRight(f.anchor, 9))} ${f.code}: ${f.message}`);
    }
    lines.push(subHr);
  }

  // 2. Empirical Pre-2023 De-AI Radar
  if (r.deai) {
    const d = r.deai;
    const layers = d.layerScores || {};
    const riskColor = d.riskBand === 'LOW' ? c.green : d.riskBand === 'MODERATE' ? c.yellow : c.red;
    lines.push(`${c.bold('[2] PRE-2023 DE-AI RADAR')}  ${riskColor(c.bold(`${d.riskBand} (${d.overallFlavorIndex ?? 0}/100)`))}  ${c.dim(`corpus=${d.baselineComparison?.baselineSubfield || d.subfield}`)}`);
    lines.push(`    Lexical   ${asciiBar(layers.lexical, 100, 14)} ${padRight(`${layers.lexical ?? 0}/100`, 7)}  Syntactic ${asciiBar(layers.syntacticCadence, 100, 14)} ${layers.syntacticCadence ?? 0}/100`);
    lines.push(`    Discourse ${asciiBar(layers.discourseRhetorical, 100, 14)} ${padRight(`${layers.discourseRhetorical ?? 0}/100`, 7)}  Substance ${asciiBar(layers.scientificSubstance, 100, 14)} ${layers.scientificSubstance ?? 0}/100`);
    const bc = d.baselineComparison || {};
    lines.push(c.dim(`    Burstiness CV: ${bc.sentenceLengthBurstinessCv?.manuscript ?? 'n/a'} (pre-2023 ${bc.sentenceLengthBurstinessCv?.pre2023Mean ?? 'n/a'}) | AI/10k: ${bc.aiLexicalRatePer10k?.manuscript ?? 'n/a'} (pre-2023 ${bc.aiLexicalRatePer10k?.pre2023Mean ?? 'n/a'}) | Em-dash/1k: ${bc.emDashPer1kWords?.manuscript ?? 'n/a'}`));
    if (Array.isArray(d.blockedSnakeOilWarnings) && d.blockedSnakeOilWarnings.length > 0) {
      lines.push(`    ${c.bgRed(' TIER-D SNAKE-OIL ')} ${c.red(d.blockedSnakeOilWarnings.map((w) => w.methodId).join(', '))}`);
    }
    lines.push(subHr);
  }

  // 3. Blind R1 vs R3 Ballots & Position Flips
  const r1 = Array.isArray(r.r1BlindBallots) ? r.r1BlindBallots : [];
  const r3 = Array.isArray(r.r3FinalBallots) ? r.r3FinalBallots : [];
  if (r1.length > 0) {
    const r3BySeat = new Map(r3.map((b) => [b.seatId, b]));
    lines.push(`${c.bold('[3] BLIND R1 -> R3 PANEL BALLOTS')}  ${c.dim(`(${r1.length} seats, forced non-zero stance {-3..+3})`)}`);
    for (const b1 of r1) {
      const b3 = r3BySeat.get(b1.seatId) || b1;
      const s1 = b1.mathGateBallot?.overallScore;
      const s3 = b3.mathGateBallot?.overallScore;
      const flipped = Number.isInteger(s1) && Number.isInteger(s3) && s1 !== s3;
      const ratingStr = flipped
        ? c.green(`${fmtSigned(s1)} -> ${fmtSigned(s3)} FLIP!`)
        : (s3 >= 1 ? c.green(fmtSigned(s3)) : c.red(fmtSigned(s3)));
      const venueRating = b3.venueNative?.primaryRating ?? b1.venueNative?.primaryRating ?? 'n/a';
      const conf = b3.mathGateBallot?.confidence ?? b1.mathGateBallot?.confidence ?? '?';
      const minDim = Math.min(...Object.values(b3.mathGateBallot?.dimensions || { a: 1 }));
      lines.push(`    ${padRight(b1.seatId, 20)} Venue:${padRight(venueRating, 4)} Conf:${conf}/5  D_min:${minDim}  Gate:${ratingStr}`);
    }
    lines.push(subHr);
  }

  // 4. Mini-Roundtable Kill Cam & Position Flips
  if (r.roundtableTrace) {
    const tr = r.roundtableTrace;
    const flips = Array.isArray(tr.positionFlips) ? tr.positionFlips : [];
    const killEvents = (tr.events || []).filter((e) => e.type === 'gate_blocked');
    lines.push(`${c.bold('[4] MINI-ROUNDTABLE & KILL CAM')}  ${c.dim(`events=${tr.eventsCount ?? 0}`)}  ${tr.killCamStrikes > 0 ? c.red(c.bold(`Kill Cam Strikes: ${tr.killCamStrikes}`)) : c.green('Kill Cam Strikes: 0')}  ${flips.length > 0 ? c.green(c.bold(`Position Flips: ${flips.length}`)) : c.dim('Position Flips: 0')}`);
    for (const ke of killEvents.slice(0, 3)) {
      const gates = (ke.killCam?.gates || []).join(',').toUpperCase();
      lines.push(`    ${c.bgRed(` STRUCK · ${gates || 'FLUFF'} `)} #${ke.seq} ${ke.seatId}: ${c.dim(String(ke.killCam?.attemptedText || '').slice(0, 74))}...`);
    }
    for (const fl of flips) {
      lines.push(`    ${c.bgGreen(' POSITION FLIP ')} ${fl.seatId} (${fmtSigned(fl.fromScore)} -> ${fmtSigned(fl.toScore)}) @ seq #${fl.triggerSeq}: ${fl.triggerReason}`);
    }
    lines.push(subHr);
  }

  // 5. Area Chair Mathematical Gate Trace
  if (r.mathGate) {
    const mg = r.mathGate;
    lines.push(`${c.bold('[5] AC MATHEMATICAL GATE')}  Mean:${c.bold(fmtSigned(mg.meanEffectiveScore))}  Spread:${mg.scoreSpread ?? 0}  D_min:${mg.globalDMin ?? 0}/3  Veto:${mg.highConfidenceRejectVeto ? c.red('ACTIVE') : c.green('NONE')}`);
    for (const rule of mg.ruleTrace || []) {
      const badge = rule.status === 'PASS' ? c.green('[PASS]') : rule.status === 'INFO' ? c.cyan('[INFO]') : c.red(`[${padRight(rule.status, 4)}]`);
      lines.push(`    ${badge} ${padRight(rule.id, 28)} ${rule.summary}`);
    }
    if (r.acMetaReview?.summary) {
      lines.push(`    ${c.bold('AC Summary:')} ${r.acMetaReview.summary}`);
    }
    lines.push(subHr);
  }

  // 6. Top P0/P1 Revision Plan Items
  const revItems = Array.isArray(r.revisionPlan?.items) ? r.revisionPlan.items : [];
  if (revItems.length > 0) {
    const topItems = revItems.filter((it) => it.priority === 'P0' || it.priority === 'P1').slice(0, 6);
    const displayItems = topItems.length > 0 ? topItems : revItems.slice(0, 4);
    lines.push(`${c.bold('[6] TOP REVISION ACTION ITEMS')}  ${c.dim(`(showing ${displayItems.length} of ${revItems.length})`)}`);
    for (const it of displayItems) {
      const pTag = it.priority === 'P0' ? c.red(c.bold(it.priority)) : it.priority === 'P1' ? c.yellow(c.bold(it.priority)) : c.cyan(it.priority);
      lines.push(`    ${padRight(it.id, 6)} ${pTag} ${c.dim(`[${it.route}]`)} ${c.cyan(padRight(it.anchor, 8))} ${String(it.issue).slice(0, 74)}`);
    }
    lines.push(hr);
  }

  return `${lines.join('\n')}\n`;
}
