// Lanczos approximation coefficients (g = 7, n = 9) for log-Gamma
const LANCZOS_COEFFS = [
  0.99999999999980993,
  676.5203681218851,
  -1259.1392167224028,
  771.32342877765313,
  -176.61502916214059,
  12.507343278686905,
  -0.13857109526572012,
  9.9843695780195716e-6,
  1.5056327351493116e-7,
];

const LOG_SQRT_2PI = 0.5 * Math.log(2 * Math.PI);

/**
 * Computes ln(Gamma(z)) for z > 0 using the Lanczos approximation (~15 digits accuracy).
 */
export function logGamma(z) {
  if (z <= 0) return Number.NaN;
  if (z < 0.5) {
    return Math.log(Math.PI / Math.sin(Math.PI * z)) - logGamma(1 - z);
  }
  const shifted = z - 1;
  let x = LANCZOS_COEFFS[0];
  for (let i = 1; i < LANCZOS_COEFFS.length; i += 1) {
    x += LANCZOS_COEFFS[i] / (shifted + i);
  }
  const t = shifted + 7.5;
  return LOG_SQRT_2PI + (shifted + 0.5) * Math.log(t) - t + Math.log(x);
}

/**
 * Continued fraction evaluation for regularized incomplete beta I_x(a, b) via modified Lentz algorithm.
 */
function betacf(x, a, b) {
  const MAX_ITER = 200;
  const EPS = 3e-12;
  const FPMIN = 1e-300;

  const qab = a + b;
  const qap = a + 1;
  const qam = a - 1;

  let c = 1;
  let d = 1 - (qab * x) / qap;
  if (Math.abs(d) < FPMIN) d = FPMIN;
  d = 1 / d;
  let h = d;

  for (let m = 1; m <= MAX_ITER; m += 1) {
    const m2 = 2 * m;

    // Even step
    let aa = (m * (b - m) * x) / ((qam + m2) * (a + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < FPMIN) d = FPMIN;
    c = 1 + aa / c;
    if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1 / d;
    h *= d * c;

    // Odd step
    aa = -((a + m) * (qab + m) * x) / ((a + m2) * (qap + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < FPMIN) d = FPMIN;
    c = 1 + aa / c;
    if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1 / d;
    const del = d * c;
    h *= del;

    if (Math.abs(del - 1) < EPS) break;
  }

  return h;
}

/**
 * Computes regularized incomplete beta function I_x(a, b) for 0 <= x <= 1, a > 0, b > 0.
 */
export function regularizedIncompleteBeta(x, a, b) {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  if (a <= 0 || b <= 0) return Number.NaN;

  const bt = Math.exp(
    logGamma(a + b) - logGamma(a) - logGamma(b) + a * Math.log(x) + b * Math.log(1 - x),
  );

  if (x < (a + 1) / (a + b + 2)) {
    return Math.min(1, Math.max(0, (bt * betacf(x, a, b)) / a));
  }
  return Math.min(1, Math.max(0, 1 - (bt * betacf(1 - x, b, a)) / b));
}

/**
 * Computes upper regularized incomplete gamma function Q(a, x) = Gamma(a, x) / Gamma(a).
 */
export function regularizedGammaQ(a, x) {
  if (a <= 0 || x < 0) return Number.NaN;
  if (x === 0) return 1;

  const MAX_ITER = 300;
  const EPS = 3e-12;
  const FPMIN = 1e-300;
  const gln = logGamma(a);

  if (x < a + 1) {
    // Series representation for P(a, x), then return 1 - P
    let ap = a;
    let sum = 1 / a;
    let del = sum;
    for (let n = 1; n <= MAX_ITER; n += 1) {
      ap += 1;
      del *= x / ap;
      sum += del;
      if (Math.abs(del) < Math.abs(sum) * EPS) break;
    }
    const p = sum * Math.exp(-x + a * Math.log(x) - gln);
    return Math.min(1, Math.max(0, 1 - p));
  }

  // Continued fraction representation for Q(a, x)
  let b = x + 1 - a;
  let c = 1 / FPMIN;
  let d = 1 / b;
  let h = d;
  for (let i = 1; i <= MAX_ITER; i += 1) {
    const an = -i * (i - a);
    b += 2;
    d = an * d + b;
    if (Math.abs(d) < FPMIN) d = FPMIN;
    c = b + an / c;
    if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < EPS) break;
  }
  return Math.min(1, Math.max(0, Math.exp(-x + a * Math.log(x) - gln) * h));
}

export function pValueFromT(t, df) {
  if (!Number.isFinite(t) || !Number.isFinite(df) || df <= 0) return Number.NaN;
  const x = df / (df + t * t);
  return regularizedIncompleteBeta(x, df / 2, 0.5);
}

export function pValueFromF(f, df1, df2) {
  if (!Number.isFinite(f) || !Number.isFinite(df1) || !Number.isFinite(df2) || f < 0 || df1 <= 0 || df2 <= 0) {
    return Number.NaN;
  }
  if (f === 0) return 1;
  const x = df2 / (df2 + df1 * f);
  return regularizedIncompleteBeta(x, df2 / 2, df1 / 2);
}

export function pValueFromR(r, df) {
  if (!Number.isFinite(r) || !Number.isFinite(df) || df <= 0 || Math.abs(r) > 1) return Number.NaN;
  if (Math.abs(r) === 1) return 0;
  const t = r * Math.sqrt(df / (1 - r * r));
  return pValueFromT(t, df);
}

export function pValueFromZ(z) {
  if (!Number.isFinite(z)) return Number.NaN;
  return regularizedGammaQ(0.5, (z * z) / 2);
}

export function pValueFromChi2(chi2, df) {
  if (!Number.isFinite(chi2) || !Number.isFinite(df) || chi2 < 0 || df <= 0) return Number.NaN;
  return regularizedGammaQ(df / 2, chi2 / 2);
}

function normalizeMathTextWithMap(text) {
  const src = String(text || '');
  const chars = [];
  const map = [];
  const push = (str, origIdx) => {
    for (let k = 0; k < str.length; k += 1) {
      chars.push(str[k]);
      map.push(origIdx);
    }
  };
  const len = src.length;
  let i = 0;
  while (i < len) {
    const ch = src[i];
    if (ch === '\u2212' || ch === '\u2013' || ch === '\u2014') {
      push('-', i);
      i += 1;
      continue;
    }
    if (ch === '\u2264') {
      push('<=', i);
      i += 1;
      continue;
    }
    if (ch === '\u2265') {
      push('>=', i);
      i += 1;
      continue;
    }
    if (ch === '*') {
      i += 1;
      continue;
    }
    if (ch === '\\') {
      const rest = src.slice(i);
      const leMatch = /^\\le\b/.exec(rest);
      if (leMatch) {
        push('<=', i);
        i += leMatch[0].length;
        continue;
      }
      const geMatch = /^\\ge\b/.exec(rest);
      if (geMatch) {
        push('>=', i);
        i += geMatch[0].length;
        continue;
      }
      const timesMatch = /^\\times\s*10\^\{?\s*([+-]?\d+)\s*\}?/.exec(rest);
      if (timesMatch) {
        push(`e${timesMatch[1]}`, i);
        i += timesMatch[0].length;
        continue;
      }
    }
    push(ch, i);
    i += 1;
  }
  return { text: chars.join(''), map };
}

function parseNumericToken(raw) {
  const s = String(raw || '').trim().replace(/^\+/, '');
  const val = Number(s);
  return Number.isFinite(val) ? val : Number.NaN;
}

function countDecimals(raw) {
  const s = String(raw || '').trim().toLowerCase();
  if (s.includes('e')) {
    const [mantissa, expPart] = s.split('e');
    const exp = parseInt(expPart, 10);
    const dot = mantissa.indexOf('.');
    const mantDec = dot === -1 ? 0 : mantissa.length - dot - 1;
    return Math.max(0, mantDec - (Number.isFinite(exp) ? exp : 0));
  }
  const dot = s.indexOf('.');
  return dot === -1 ? 0 : s.length - dot - 1;
}

function normalizeComparator(op) {
  if (op === '<=' || op === '>=' || op === '<' || op === '>' || op === '=') return op;
  return '=';
}

function computePInterval(testType, statVal, statRaw, df1, df2) {
  const dec = Math.min(6, countDecimals(statRaw));
  const halfStep = 0.5 * (10 ** -dec);

  const evalStat = (v) => {
    switch (testType) {
      case 't': return pValueFromT(v, df1);
      case 'F': return pValueFromF(Math.max(0, v), df1, df2);
      case 'r': return pValueFromR(Math.max(-0.9999999, Math.min(0.9999999, v)), df1);
      case 'z': return pValueFromZ(v);
      case 'chi2': return pValueFromChi2(Math.max(0, v), df1);
      default: return Number.NaN;
    }
  };

  const exact = evalStat(statVal);
  const pLo = evalStat(statVal - halfStep);
  const pHi = evalStat(statVal + halfStep);
  const pMin = Math.min(exact, Number.isFinite(pLo) ? pLo : exact, Number.isFinite(pHi) ? pHi : exact);
  const pMax = Math.max(exact, Number.isFinite(pLo) ? pLo : exact, Number.isFinite(pHi) ? pHi : exact);
  return { computedP: exact, pMin, pMax };
}

function isConsistentWithReported(pMin, pMax, comparator, reportedP, reportedRaw) {
  const dec = Math.min(6, countDecimals(reportedRaw));
  const pTol = 0.5 * (10 ** -dec) + 1e-6;

  if (comparator === '=') {
    return pMax >= reportedP - pTol && pMin <= reportedP + pTol;
  }
  if (comparator === '<' || comparator === '<=') {
    return pMin <= reportedP + 1e-6;
  }
  if (comparator === '>' || comparator === '>=') {
    return pMax >= reportedP - 1e-6;
  }
  return false;
}

function isDecisionError(pMin, pMax, comparator, reportedP, alpha = 0.05) {
  const reportedSig = (comparator === '<' || comparator === '<=')
    ? reportedP <= alpha + 1e-9
    : (comparator === '=' ? reportedP < alpha : false);
  const reportedNonSig = (comparator === '>' || comparator === '>=')
    ? reportedP >= alpha - 1e-9
    : (comparator === '=' ? reportedP >= alpha : false);

  if (reportedSig && pMin >= alpha) {
    return true;
  }
  if (reportedNonSig && pMax < alpha) {
    return true;
  }
  return false;
}

const NUM_RE = '[+-]?(?:\\d+\\.?\\d*|\\.\\d+)(?:[eE][+-]?\\d+)?';
const OP_RE = '(<=|>=|=|<|>)';
const P_TAIL = `[,;\\s]+\\$?\\s*p\\s*${OP_RE}\\s*(${NUM_RE})`;

const STAT_PATTERNS = [
  {
    testType: 't',
    re: new RegExp(`(?<![A-Za-z0-9_])t\\s*\\(\\s*(${NUM_RE})\\s*\\)\\s*=\\s*(${NUM_RE})\\$?${P_TAIL}`, 'g'),
    extract: (m) => ({ df1: parseNumericToken(m[1]), df2: null, statRaw: m[2], comparator: m[3], pRaw: m[4] }),
  },
  {
    testType: 'F',
    re: new RegExp(`(?<![A-Za-z0-9_])F\\s*\\(\\s*(${NUM_RE})\\s*,\\s*(${NUM_RE})\\s*\\)\\s*=\\s*(${NUM_RE})\\$?${P_TAIL}`, 'g'),
    extract: (m) => ({ df1: parseNumericToken(m[1]), df2: parseNumericToken(m[2]), statRaw: m[3], comparator: m[4], pRaw: m[5] }),
  },
  {
    testType: 'r',
    re: new RegExp(`(?<![A-Za-z0-9_])r\\s*\\(\\s*(${NUM_RE})\\s*\\)\\s*=\\s*(${NUM_RE})\\$?${P_TAIL}`, 'g'),
    extract: (m) => ({ df1: parseNumericToken(m[1]), df2: null, statRaw: m[2], comparator: m[3], pRaw: m[4] }),
  },
  {
    testType: 'z',
    re: new RegExp(`(?<![A-Za-z0-9_])[zZ]\\s*=\\s*(${NUM_RE})\\$?${P_TAIL}`, 'g'),
    extract: (m) => ({ df1: null, df2: null, statRaw: m[1], comparator: m[2], pRaw: m[3] }),
  },
  {
    testType: 'chi2',
    re: new RegExp(`(?:\\\\chi\\^\\{?2\\}?|chi2|chi\\^2|χ²|χ2)\\s*\\(\\s*(${NUM_RE})(?:\\s*,\\s*[nN]\\s*=\\s*\\d+)?\\s*\\)\\s*=\\s*(${NUM_RE})\\$?${P_TAIL}`, 'gi'),
    extract: (m) => ({ df1: parseNumericToken(m[1]), df2: null, statRaw: m[2], comparator: m[3], pRaw: m[4] }),
  },
];

/**
 * Detects reported APA/CS hypothesis tests (t, F, r, z, chi2) in manuscript prose or LaTeX,
 * recomputes exact mathematical p-values using Lanczos Gamma and regularized incomplete Beta/Gamma,
 * and flags numerical and decision-level inconsistencies.
 */
export function runStatCheck(text) {
  if (typeof text !== 'string' || text.length === 0) {
    return {
      totalDetected: 0,
      consistentCount: 0,
      inconsistentCount: 0,
      decisionErrorCount: 0,
      results: [],
    };
  }

  const { text: normalized, map: offsetMap } = normalizeMathTextWithMap(text);
  const toOrigOffset = (normIdx) => (normIdx >= 0 && normIdx < offsetMap.length ? offsetMap[normIdx] : normIdx);
  const results = [];
  const seenSpans = new Set();

  for (const spec of STAT_PATTERNS) {
    spec.re.lastIndex = 0;
    let m;
    while ((m = spec.re.exec(normalized)) !== null) {
      const spanKey = `${m.index}:${m[0].length}`;
      if (seenSpans.has(spanKey)) continue;
      seenSpans.add(spanKey);

      const { df1, df2, statRaw, comparator: rawComp, pRaw } = spec.extract(m);
      const statistic = parseNumericToken(statRaw);
      const reportedP = parseNumericToken(pRaw);
      const comparator = normalizeComparator(rawComp);

      const impossibleValue =
        !Number.isFinite(statistic) ||
        !Number.isFinite(reportedP) ||
        reportedP < 0 ||
        reportedP > 1 ||
        (spec.testType === 'r' && Math.abs(statistic) > 1) ||
        (spec.testType === 'F' && (statistic < 0 || !Number.isFinite(df1) || df1 <= 0 || !Number.isFinite(df2) || df2 <= 0)) ||
        (spec.testType === 'chi2' && (statistic < 0 || !Number.isFinite(df1) || df1 <= 0)) ||
        ((spec.testType === 't' || spec.testType === 'r') && (!Number.isFinite(df1) || df1 <= 0));

      if (impossibleValue) {
        results.push({
          testType: spec.testType,
          raw: m[0].trim(),
          df1,
          df2,
          statistic,
          comparator,
          reportedP,
          computedP: Number.NaN,
          consistent: false,
          decisionError: true,
          oneTailedMatch: false,
          impossibleValue: true,
          severity: 'BLOCKER',
          offset: toOrigOffset(m.index),
          message: `Mathematically impossible statistical value in "${m[0].trim()}".`,
        });
        continue;
      }

      const { computedP, pMin, pMax } = computePInterval(spec.testType, statistic, statRaw, df1, df2);
      const consistent = isConsistentWithReported(pMin, pMax, comparator, reportedP, pRaw);
      const oneTailedEligible = spec.testType === 't' || spec.testType === 'r' || spec.testType === 'z';
      const oneTailedMatch = !consistent && oneTailedEligible
        ? isConsistentWithReported(pMin / 2, pMax / 2, comparator, reportedP, pRaw)
        : false;
      const decisionError = !consistent && isDecisionError(pMin, pMax, comparator, reportedP, 0.05);

      const severity = consistent ? 'OK' : (decisionError ? 'BLOCKER' : 'WARNING');
      const computedFormatted = computedP < 0.0001 ? computedP.toExponential(2) : computedP.toFixed(4);
      const message = consistent
        ? `Consistent: reported p ${comparator} ${reportedP}, computed p = ${computedFormatted}.`
        : decisionError
          ? `Decision inconsistency at alpha=0.05: "${m[0].trim()}" reports p ${comparator} ${reportedP}, but exact two-tailed p = ${computedFormatted}${oneTailedMatch ? ' (matches one-tailed p/2)' : ''}.`
          : `Numerical p-value mismatch: "${m[0].trim()}" reports p ${comparator} ${reportedP}, but exact computed p = ${computedFormatted}${oneTailedMatch ? ' (matches one-tailed p/2)' : ''}.`;

      results.push({
        testType: spec.testType,
        raw: m[0].trim(),
        df1,
        df2,
        statistic,
        comparator,
        reportedP,
        computedP: Number(computedP.toPrecision(6)),
        consistent,
        decisionError,
        oneTailedMatch,
        impossibleValue: false,
        severity,
        offset: toOrigOffset(m.index),
        message,
      });
    }
  }

  results.sort((a, b) => a.offset - b.offset);

  const consistentCount = results.filter((r) => r.consistent).length;
  const inconsistentCount = results.length - consistentCount;
  const decisionErrorCount = results.filter((r) => r.decisionError).length;

  return {
    totalDetected: results.length,
    consistentCount,
    inconsistentCount,
    decisionErrorCount,
    results,
  };
}
