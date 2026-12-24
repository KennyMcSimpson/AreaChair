function escapeXml(raw) {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function estimateTextPx(text) {
  let width = 0;
  for (const ch of String(text || '')) {
    if ('ilIjtfr1|.,:;! '.includes(ch)) width += 4.6;
    else if (ch === '·') width += 5.4;
    else if ('MWQO@#%&'.includes(ch)) width += 9.2;
    else if (ch >= 'A' && ch <= 'Z') width += 8.2;
    else if (ch >= '0' && ch <= '9') width += 7.2;
    else width += 6.8;
  }
  return Math.ceil(width);
}

function buildFlatSquareBadge({ leftText, rightText, leftBg = '#2c2925', rightBg = '#266948', ariaLabel }) {
  const cleanLeft = String(leftText || 'AreaChair').trim();
  const cleanRight = String(rightText || 'READY').trim();
  const leftW = Math.max(68, estimateTextPx(cleanLeft) + 24);
  const rightW = Math.max(84, estimateTextPx(cleanRight) + 30);
  const totalW = leftW + rightW;
  const height = 22;

  const leftCenterX = Math.round(leftW / 2);
  const rightCenterX = Math.round(leftW + rightW / 2);
  const titleText = ariaLabel || `${cleanLeft}: ${cleanRight}`;

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${totalW}" height="${height}" viewBox="0 0 ${totalW} ${height}" role="img" aria-label="${escapeXml(titleText)}">`,
    `  <title>${escapeXml(titleText)}</title>`,
    `  <clipPath id="ac-badge-clip"><rect width="${totalW}" height="${height}" rx="3" fill="#fff"/></clipPath>`,
    `  <g clip-path="url(#ac-badge-clip)">`,
    `    <rect width="${leftW}" height="${height}" fill="${escapeXml(leftBg)}"/>`,
    `    <rect x="${leftW}" width="${rightW}" height="${height}" fill="${escapeXml(rightBg)}"/>`,
    `    <rect width="${totalW}" height="1" fill="#ffffff" fill-opacity="0.08"/>`,
    `  </g>`,
    `  <g fill="#faf8f5" text-anchor="middle" font-family="Verdana,DejaVu Sans,Geneva,sans-serif" font-size="11" font-weight="600">`,
    `    <text x="${leftCenterX}" y="15" fill="#000000" fill-opacity="0.28">${escapeXml(cleanLeft)}</text>`,
    `    <text x="${leftCenterX}" y="14">${escapeXml(cleanLeft)}</text>`,
    `    <text x="${rightCenterX}" y="15" fill="#000000" fill-opacity="0.28">${escapeXml(cleanRight)}</text>`,
    `    <text x="${rightCenterX}" y="14">${escapeXml(cleanRight)}</text>`,
    `  </g>`,
    `</svg>`,
    '',
  ].join('\n');
}

function formatVerdictLabel(verdict) {
  const v = String(verdict || 'PENDING').toUpperCase();
  const map = {
    ACCEPT: 'ACCEPT',
    MINOR_REVISION: 'MINOR REV',
    MAJOR_REVISION: 'MAJOR REV',
    REJECT: 'REJECT',
    EARLY_EXIT_TIER0_HOLD: 'TIER-0 HOLD',
    BLOCKER_HOLD: 'TIER-0 HOLD',
    PASS: 'TIER-0 PASS',
    WARN: 'TIER-0 WARN',
    PARTIAL_HALTED: 'HALTED',
    CONDITIONAL_INCOMPLETE_PACKAGE: 'INCOMPLETE',
  };
  return map[v] || v.replace(/_/g, ' ');
}

function pickVerdictColor(verdict, hasVeto) {
  const v = String(verdict || '').toUpperCase();
  if (v === 'ACCEPT' || v === 'PASS') return '#266948';
  if (v === 'MINOR_REVISION' || v === 'WARN') return '#2f5a8a';
  if (v === 'MAJOR_REVISION' || v === 'CONDITIONAL_INCOMPLETE_PACKAGE') return hasVeto ? '#b85a3a' : '#b87a1c';
  return '#c93b3b';
}

/**
 * Renders a crisp flat-square SVG readiness badge showing Venue + Verdict + Gate Status.
 */
export function renderReadinessBadgeSvg(report) {
  const r = report && typeof report === 'object' ? report : {};
  const venueName = r.venue?.name || r.venueSpec?.name || r.venueId || 'CS CORE A*';
  const gate = r.mathGate || null;
  const tier0 = r.tier0 || (r.summary && r.verdict ? r : null);

  let verdict = gate?.verdict || r.status || tier0?.verdict || 'UNSCORED';
  if (verdict === 'COMPLETED' && !gate) {
    verdict = tier0?.verdict || 'PASS';
  }

  let gateStatus = 'Gate Ready';
  if (gate) {
    if (gate.highConfidenceRejectVeto) {
      gateStatus = 'Veto Active';
    } else if (Number.isFinite(gate.globalDMin) && gate.globalDMin < 1) {
      gateStatus = `D_min=${gate.globalDMin}`;
    } else if (Array.isArray(gate.blockReasons) && gate.blockReasons.length > 0) {
      gateStatus = `${gate.blockReasons.length} Gate Block`;
    } else if (Number.isFinite(gate.meanEffectiveScore)) {
      const sign = gate.meanEffectiveScore > 0 ? '+' : '';
      gateStatus = `Mean ${sign}${gate.meanEffectiveScore}`;
    }
  } else if (tier0?.summary) {
    const b = Number(tier0.summary.blockers || 0);
    const w = Number(tier0.summary.warnings || 0);
    gateStatus = b > 0 ? `${b} Blocker` : w > 0 ? `${w} Warn` : 'Clean';
  }

  const leftText = `AreaChair | ${venueName}`;
  const rightText = `${formatVerdictLabel(verdict)} · ${gateStatus}`;
  const rightBg = pickVerdictColor(verdict, Boolean(gate?.highConfidenceRejectVeto));

  return buildFlatSquareBadge({
    leftText,
    rightText,
    leftBg: '#24211d',
    rightBg,
    ariaLabel: `AreaChair ${venueName} Readiness: ${formatVerdictLabel(verdict)} (${gateStatus})`,
  });
}

/**
 * Renders a crisp flat-square SVG badge showing Pre-2023 De-AI Risk Band & Flavor Index.
 */
export function renderDeAiBadgeSvg(deaiReport) {
  const d = (deaiReport && typeof deaiReport === 'object')
    ? (deaiReport.deai && typeof deaiReport.deai === 'object' ? deaiReport.deai : deaiReport)
    : {};

  const index = Number.isFinite(Number(d.overallFlavorIndex)) ? Math.round(Number(d.overallFlavorIndex)) : 0;
  const band = String(d.riskBand || (index >= 55 ? 'HIGH_REVIEWER_FATIGUE' : index >= 25 ? 'MODERATE' : 'LOW')).toUpperCase();
  const hasSnakeOil = Array.isArray(d.blockedSnakeOilWarnings) && d.blockedSnakeOilWarnings.length > 0;

  let bandLabel = 'LOW';
  let rightBg = '#266948';
  if (hasSnakeOil) {
    bandLabel = 'TIER-D ALERT';
    rightBg = '#a61e22';
  } else if (band === 'HIGH_REVIEWER_FATIGUE' || band === 'HIGH') {
    bandLabel = 'HIGH FATIGUE';
    rightBg = '#c93b3b';
  } else if (band === 'MODERATE') {
    bandLabel = 'MODERATE';
    rightBg = '#b87a1c';
  }

  const leftText = 'Pre-2023 De-AI';
  const rightText = `${bandLabel} · ${index}/100`;

  return buildFlatSquareBadge({
    leftText,
    rightText,
    leftBg: '#24211d',
    rightBg,
    ariaLabel: `Pre-2023 CS De-AI Audit: ${bandLabel}, Flavor Index ${index} out of 100`,
  });
}
