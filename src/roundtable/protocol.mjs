import { randomBytes } from 'node:crypto';
import { scoreReviewAiSlop } from '../coach/deai-scanner.mjs';
import {
  FORBIDDEN_PROTO_KEYS,
  PHASE_ALLOWED_DIRECTIVES,
  PHASE_WORD_CAPS,
  VALID_OVERALL_SCORES,
  createSafeMap,
  isDirectiveAllowedInPhase,
  isValidPhase,
} from './schema.mjs';

const MANUSCRIPT_ANCHOR_RE = /\[(?:SEC|FIG|TAB|EQ|THM|ALG|TIER0|LEDGER)(?::[A-Za-z0-9._-]+)?\]|\b(?:Section|Sec\.?|Table|Tab\.?|Figure|Fig\.?|Equation|Eq\.?|Theorem|Thm\.?|Lemma|Proposition|Algorithm|Alg\.?|Appendix)\s*(?:\(?\d+(?:\.\d+)*\)?|[A-Z]\b(?:\.\d+)*)|\b[A-Za-z0-9_./-]+\.(?:tex|py|r|R|mjs|js|ts|md|bib|json|yaml|yml|c|cpp|rs|go|java|sh):\d+\b/i;
const BRACKET_ANCHOR_RE = /\[(?:SEC|FIG|TAB|EQ|THM|ALG|TIER0|LEDGER)(?::[A-Za-z0-9._-]+)?\]/g;
const CONCRETE_QUANT_RE = /(?<![A-Za-z0-9_])\d+(?:\.\d+)?\s*(?:%|pp|ms|us|ns|gb|mb|flops?|fps|db|f1|auc|ece|nll|x|seeds?|runs?|epochs?|layers?|gpus?)(?![A-Za-z0-9_])|\bp\s*[<>=]\s*0?\.\d+\b|(?:±|\+\/-|\\pm)\s*\d/i;

const PLEASANTRY_LEADIN_RE = /^(?:(?:overall|honestly|frankly|indeed|personally|actually|well|yes|sure|agreed|first(?:ly)?|second(?:ly)?|third(?:ly)?|finally|to\s+begin\s+with)\s*[,:\-]\s*|(?:i\s+(?:think|believe|feel|would\s+say)\s+(?:that\s+)?)|(?:(?:reviewer|seat)\s+[a-z0-9_-]+\s+(?:makes?|raises?|has|offers?|brings?\s+up|gave|gives?)\s+))+/i;

const PLEASANTRY_PATTERNS = [
  /^(?:that'?s\s+a\s+|that\s+is\s+a\s+|this\s+is\s+a\s+|a\s+)?(?:really\s+|very\s+|super\s+)?(?:great|good|excellent|wonderful|fantastic|insightful|valid|fair|strong|interesting|helpful|thoughtful|smart|sharp)\s+(?:point|catch|observation|question|analysis|review|feedback|comment|suggestion|critique|insight)\b/i,
  /^i\s+(?:completely|totally|fully|strongly|wholeheartedly|largely|broadly|generally|definitely)?\s*agree\b/i,
  /^(?:thank\s+you|thanks|many\s+thanks|thx)(?:\s*,\s*[^.!?\n]{1,36}\s*,)?\s+(?:for|so\s+much|everyone|all|to)\b/i,
  /^i\s+(?:really\s+|truly\s+|greatly\s+)?appreciate\b/i,
  /^(?:lgtm|looks\s+good\s+to\s+me|sounds\s+good|makes\s+sense|well\s+said|spot\s+on|couldn'?t\s+agree\s+more|nicely\s+put|well\s+put|good\s+stuff|nice\s+work)\b/i,
  /^(?:happy\s+to\s+agree|glad\s+you\s+(?:raised|brought|mentioned)|echoing\s+(?:reviewer|seat|what))\b/i,
];

const MID_BODY_SYCOPHANCY_RE = /\b(?:i\s+(?:completely|totally|fully|wholeheartedly|strongly)\s+agree\s+with\s+(?:reviewer|seat|the\s+previous|everyone|all)\b|(?:thank\s+you|thanks)(?:\s*,\s*[^.!?\n]{1,30}\s*,)?\s+(?:so\s+much\s+)?for\s+(?:this|the|raising|your)\s+(?:great|excellent|wonderful|insightful|thoughtful|brilliant|fantastic)\s+(?:paper|point|comment|review|question|feedback|analysis)\b|(?:that'?s|that\s+is)\s+a\s+(?:really\s+|very\s+)?(?:great|excellent|wonderful|fantastic|insightful)\s+(?:point|catch|observation|question|comment)\b|couldn'?t\s+agree\s+more\b)/i;

const GENERIC_SHALLOW_CRITIQUE_RE = /\b(?:(?:more|additional|further)\s+(?:experiments?|evaluations?|ablation\s+stud(?:y|ies)|baselines?|analysis|discussion|details?|explanations?|clarifications?)\s+(?:are\s+needed|would\s+(?:be\s+helpful|strengthen|improve)|should\s+be\s+(?:included|provided|added|conducted))|(?:experiments?|evaluation|validation|analysis)\s+(?:could|should)\s+be\s+(?:more\s+)?(?:comprehensive|thorough|extensive|stronger)|limited\s+(?:novelty|originality|generalizability|scope|evaluation|experimental\s+validation)|(?:lacks?|missing)\s+(?:sufficient\s+)?(?:clarity|detail|depth|rigor|theoretical\s+analysis|comprehensive\s+evaluation|strong\s+baselines?)|(?:writing|presentation|clarity)\s+(?:could|should)\s+be\s+(?:further\s+)?improved|compare\s+(?:with|against)\s+(?:more|stronger|recent)\s+(?:baselines?|sota|methods?)|would\s+(?:greatly\s+)?benefit\s+from\s+(?:more|additional|further|a\s+more\s+comprehensive|clearer|deeper))\b/i;

const BANNED_VOTE_TOKENS = new Set([
  '0',
  '+0',
  '-0',
  'neutral',
  'abstain',
  'borderline',
  'maybe',
  'it_depends',
  'it depends',
  'undecided',
  'unsure',
  'none',
  'n/a',
  'na',
]);

const BANNED_FLIP_HEDGE_RE = /^(?:none|n\/a|na|nothing|maybe|it[\s_-]?depends|unsure|undecided|borderline|tbd|todo)\.?$/i;

const STYLE_NIT_RE = /\b(?:style\s+nit|typo\s+nit|formatting\s+nit|minor\s+nit|nitpick|trivial\s+typo)\b/i;

const CONTROL_AND_BIDI_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/g;

export function parseDirectives(text) {
  if (typeof text !== 'string' || text.length === 0) {
    return [];
  }

  const results = [];
  const prefix = '<<ROOM:';
  let cursor = 0;

  while (cursor < text.length) {
    const start = text.indexOf(prefix, cursor);
    if (start === -1) {
      break;
    }

    let pos = start + prefix.length;
    const tagStart = pos;
    while (pos < text.length && /[A-Z0-9_]/.test(text[pos])) {
      pos += 1;
    }
    const tag = text.slice(tagStart, pos);
    if (!tag || (pos < text.length && !/[\s>]/.test(text[pos]))) {
      cursor = start + prefix.length;
      continue;
    }

    const attrs = createSafeMap();
    let closed = false;
    let end = pos;

    while (pos < text.length) {
      while (pos < text.length && /\s/.test(text[pos])) {
        pos += 1;
      }

      if (text[pos] === '>' && text[pos + 1] === '>') {
        end = pos + 2;
        closed = true;
        break;
      }

      const keyStart = pos;
      while (pos < text.length && /[a-zA-Z0-9_-]/.test(text[pos])) {
        pos += 1;
      }
      const key = text.slice(keyStart, pos);
      if (!key) {
        pos += 1;
        continue;
      }

      while (pos < text.length && /\s/.test(text[pos])) {
        pos += 1;
      }

      let value = 'true';
      if (text[pos] === '=') {
        pos += 1;
        while (pos < text.length && /\s/.test(text[pos])) {
          pos += 1;
        }
        const quote = text[pos];
        if (quote === '"' || quote === "'") {
          pos += 1;
          let buf = '';
          let terminated = false;
          while (pos < text.length) {
            const ch = text[pos];
            if (ch === '\\' && pos + 1 < text.length) {
              const next = text[pos + 1];
              if (next === 'n') {
                buf += '\n';
              } else if (next === 't') {
                buf += '\t';
              } else if (next === 'r') {
                buf += '\r';
              } else {
                buf += next;
              }
              pos += 2;
              continue;
            }
            if (ch === quote) {
              pos += 1;
              terminated = true;
              break;
            }
            buf += ch;
            pos += 1;
          }
          if (!terminated) {
            closed = false;
            break;
          }
          value = buf;
        } else {
          const valStart = pos;
          while (pos < text.length && !/\s/.test(text[pos]) && !(text[pos] === '>' && text[pos + 1] === '>')) {
            pos += 1;
          }
          value = text.slice(valStart, pos);
        }
      }

      if (!FORBIDDEN_PROTO_KEYS.has(key)) {
        attrs[key] = value;
      }
    }

    if (closed) {
      results.push({
        tag,
        attrs,
        raw: text.slice(start, end),
        start,
        end,
      });
      cursor = end;
    } else {
      cursor = start + prefix.length;
    }
  }

  return results;
}

export function sanitizePeerBody(body, nonce = '') {
  const original = typeof body === 'string' ? body : String(body ?? '');
  let cleaned = original.replace(CONTROL_AND_BIDI_RE, '');

  // Neutralize any complete or unclosed attempt to forge [ROOM:...] or [/ROOM:...] envelope tags
  cleaned = cleaned.replace(/\[\s*(\/?)\s*ROOM\s*:[^\]]*\]/gi, '($1ESCAPED_ROOM_MARKER)');
  cleaned = cleaned.replace(/\[\s*(\/?)\s*ROOM\s*:/gi, '($1ESCAPED_ROOM_TAG:');
  // Neutralize any attempt to forge <<<DOSSIER ...>>> boundary markers
  cleaned = cleaned.replace(/<<<\s*DOSSIER[^>]*>>>/gi, '(((ESCAPED_DOSSIER_MARKER)))');
  cleaned = cleaned.replace(/<<<\s*DOSSIER/gi, '(((ESCAPED_DOSSIER');
  cleaned = cleaned.replace(/DOSSIER\s+[^>]*>>>/gi, 'ESCAPED_DOSSIER)))');
  // Neutralize literal fresh nonce if it appeared by chance or injection attempt
  if (nonce && nonce.length >= 8) {
    const escapedNonce = nonce.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    cleaned = cleaned.replace(new RegExp(escapedNonce, 'gi'), '[REDACTED_NONCE]');
  }

  return {
    text: cleaned,
    sanitized: cleaned !== original,
  };
}

export function wrapPeerNonceEnvelope(messages) {
  const nonce = randomBytes(6).toString('hex');
  const list = Array.isArray(messages) ? messages : (messages ? [messages] : []);
  const envelopes = [];
  let sanitizedCount = 0;

  for (const item of list) {
    if (!item || typeof item !== 'object') {
      continue;
    }
    const rawSeq = Number.isInteger(item.seq) ? item.seq : Number.parseInt(String(item.seq ?? 0), 10) || 0;
    const rawSeat = String(item.seatId ?? item.seat ?? 'unknown').replace(/[^a-zA-Z0-9._-]/g, '_');
    const rawBody = typeof item.body === 'string' ? item.body : String(item.text ?? '');
    const { text: safeBody, sanitized } = sanitizePeerBody(rawBody, nonce);
    if (sanitized) {
      sanitizedCount += 1;
    }

    const openTag = `[ROOM:${nonce}:msg seq=${rawSeq} seat=${rawSeat} authority=none]`;
    const closeTag = `[/ROOM:${nonce}:msg]`;
    const envelope = `${openTag}\n${safeBody}\n${closeTag}`;

    envelopes.push({
      seq: rawSeq,
      seatId: rawSeat,
      envelope,
      sanitized,
    });
  }

  return {
    nonce,
    text: envelopes.map((entry) => entry.envelope).join('\n\n'),
    envelopes,
    sanitizedCount,
  };
}

function stripDirectives(text) {
  const directives = parseDirectives(text);
  if (directives.length === 0) {
    return text;
  }
  let out = '';
  let last = 0;
  for (const d of directives) {
    out += text.slice(last, d.start);
    out += ' ';
    last = d.end;
  }
  out += text.slice(last);
  return out;
}

function prototypeSafeReviver(key, value) {
  if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
    return undefined;
  }
  return value;
}

function stripLeadingMarkdown(text) {
  let s = String(text ?? '').replace(CONTROL_AND_BIDI_RE, '');
  let prev = null;
  while (s !== prev) {
    prev = s;
    s = s.replace(/^\s+/, '');
    if (s.startsWith('<<ROOM:') || /^\[(?:SEC|FIG|TAB|EQ|TIER0)\b/i.test(s)) {
      break;
    }
    s = s.replace(/^(?:>+|\#+|\*+|_+|~+|-+|\+|`+|"+|'+|\(+|\[+|[\u201c\u201d\u2018\u2019\u2014\u2013]+|\d+[.)]\s+)/, '');
  }
  return s.trimStart();
}

function tryParseJsonBallot(text) {
  if (typeof text !== 'string') {
    return null;
  }
  const trimmed = text.trim();
  if (!trimmed.startsWith('{') || !trimmed.endsWith('}')) {
    return null;
  }
  try {
    const parsed = JSON.parse(trimmed, prototypeSafeReviver);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed) && parsed.mathGateBallot) {
      return parsed;
    }
  } catch {
    return null;
  }
  return null;
}

function extractBallotProse(ballot) {
  const parts = [];
  if (ballot.venueNative && ballot.venueNative.sections && typeof ballot.venueNative.sections === 'object') {
    for (const val of Object.values(ballot.venueNative.sections)) {
      if (typeof val === 'string') {
        parts.push(val);
      } else if (Array.isArray(val)) {
        for (const item of val) {
          if (typeof item === 'string') {
            parts.push(item);
          }
        }
      }
    }
  }
  if (ballot.mathGateBallot && Array.isArray(ballot.mathGateBallot.findings)) {
    for (const f of ballot.mathGateBallot.findings) {
      if (f && typeof f.summary === 'string') {
        parts.push(f.summary);
      }
      if (f && typeof f.remediation === 'string') {
        parts.push(f.remediation);
      }
    }
  }
  if (ballot.mathGateBallot && typeof ballot.mathGateBallot.flipIf === 'string') {
    parts.push(ballot.mathGateBallot.flipIf);
  }
  if (typeof ballot.flipReason === 'string') {
    parts.push(ballot.flipReason);
  }
  return parts.join(' ');
}

function countWords(text) {
  const trimmed = String(text ?? '').trim();
  if (!trimmed) {
    return 0;
  }
  return trimmed.split(/\s+/).filter(Boolean).length;
}

function tokenizeNormalized(text) {
  const noDir = stripDirectives(String(text ?? ''));
  return noDir
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}

function build3Grams(tokens) {
  const set = new Set();
  if (tokens.length < 3) {
    if (tokens.length > 0) {
      set.add(tokens.join(' '));
    }
    return set;
  }
  for (let i = 0; i <= tokens.length - 3; i += 1) {
    set.add(`${tokens[i]} ${tokens[i + 1]} ${tokens[i + 2]}`);
  }
  return set;
}

export function compute3GramJaccard(textA, textB) {
  const gramsA = build3Grams(tokenizeNormalized(textA));
  const gramsB = build3Grams(tokenizeNormalized(textB));
  if (gramsA.size === 0 || gramsB.size === 0) {
    return 0;
  }
  let intersection = 0;
  for (const g of gramsA) {
    if (gramsB.has(g)) {
      intersection += 1;
    }
  }
  const union = gramsA.size + gramsB.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

function parseForcedScore(rawValue) {
  if (rawValue === undefined || rawValue === null) {
    return { valid: false, hedged: false, value: null, reason: 'missing' };
  }
  const str = String(rawValue).trim();
  if (str.length === 0) {
    return { valid: false, hedged: false, value: null, reason: 'missing' };
  }
  if (BANNED_VOTE_TOKENS.has(str.toLowerCase())) {
    return { valid: false, hedged: true, value: null, reason: `banned_hedge:${str}` };
  }
  if (!/^[+-]?\d+$/.test(str)) {
    return { valid: false, hedged: true, value: null, reason: `non_integer:${str}` };
  }
  const num = Number.parseInt(str, 10);
  if (!VALID_OVERALL_SCORES.includes(num)) {
    return { valid: false, hedged: num === 0, value: num, reason: `out_of_set:${num}` };
  }
  return { valid: true, hedged: false, value: num, reason: 'ok' };
}

function hasAnchorOrSubstantiveLead(leadText) {
  return MANUSCRIPT_ANCHOR_RE.test(leadText.slice(0, 60));
}

function isSubstantiveDirective(directive) {
  if (!directive || !['CLAIM', 'CHALLENGE', 'CONCEDE', 'REBUT'].includes(directive.tag)) {
    return false;
  }
  const attrs = directive.attrs || {};
  const payload = String(
    attrs.summary ?? attrs.claim ?? attrs.reason ?? attrs.text ?? attrs.target ?? attrs.anchor ?? attrs.id ?? '',
  ).trim();
  return payload.length >= 6;
}

function directiveFingerprint(directive) {
  const attrs = directive.attrs || {};
  const keys = Object.keys(attrs).sort();
  return `${directive.tag}:${keys.map((k) => `${k}=${String(attrs[k]).trim().toLowerCase()}`).join('|')}`;
}

function stripPleasantryLeadIn(text) {
  let s = String(text ?? '').trimStart();
  let prev = null;
  let guard = 0;
  while (s !== prev && guard < 4) {
    prev = s;
    guard += 1;
    s = s.replace(PLEASANTRY_LEADIN_RE, '').trimStart();
  }
  return s;
}

/**
 * Reusable deterministic substance & AI-slop audit for peer-review turns.
 */
export function lintReviewSubstance(text, context = {}) {
  const raw = typeof text === 'string' ? text : String(text ?? '');
  const prose = stripDirectives(raw).trim();
  const slopInput = context.parsedBallot || prose;
  const slop = scoreReviewAiSlop(slopInput, {
    flagThreshold: Number.isFinite(context.aiSlopFlagThreshold) ? context.aiSlopFlagThreshold : undefined,
  });
  const hasManuscriptAnchor = MANUSCRIPT_ANCHOR_RE.test(raw);
  const hasConcreteQuant = CONCRETE_QUANT_RE.test(prose);
  const genericCritiqueMatches = prose.match(GENERIC_SHALLOW_CRITIQUE_RE) || [];
  const wordCount = countWords(prose);

  // Per calibrated ICLR Track B + Red-Team P1-CC-2 defense: block on AI slop when flagged AND
  // (< 2 paper-specific anchors OR high slop >= 70 with zero unique structural manuscript anchors)
  const uniqueStructAnchors = Number(slop.signals.uniqueStructuralAnchors ?? 0);
  const aiSlopBlocked = Boolean(
    slop.flagged
    && (slop.signals.paperSpecificAnchorCount < 2 || (slop.score >= 70 && uniqueStructAnchors === 0)),
  );
  return {
    wordCount,
    hasManuscriptAnchor,
    hasConcreteQuant,
    genericCritiqueCount: genericCritiqueMatches.length,
    genericCritiqueExamples: genericCritiqueMatches.slice(0, 3),
    aiSlopBlocked,
    aiSlopAudit: {
      score: slop.score,
      riskBand: slop.riskBand,
      flagged: slop.flagged,
      blocked: aiSlopBlocked,
      unicodeEmDashCount: Number(slop.signals.unicodeEmDashCount ?? 0),
      uniqueStructuralAnchors: uniqueStructAnchors,
      paperSpecificAnchorCount: slop.signals.paperSpecificAnchorCount,
      genericFillerCount: slop.signals.genericFillerCritiqueHits,
      tier1MarkerCount: slop.signals.tier1ReviewMarkerHits.length,
    },
  };
}

export function lintSubmission(text, context = {}) {
  const rawText = typeof text === 'string' ? text : String(text ?? '');
  const phase = typeof context.phase === 'string' ? context.phase : 'r2_cross_exam';
  const seatId = typeof context.seatId === 'string' ? context.seatId : null;
  const priorEvents = Array.isArray(context.priorEvents) ? context.priorEvents : [];
  const wordCaps = context.wordCaps && typeof context.wordCaps === 'object' ? context.wordCaps : PHASE_WORD_CAPS;

  const violations = [];
  const addViolation = (gate, message) => {
    violations.push({ gate, message });
  };

  const directives = parseDirectives(rawText);
  const parsedBallot = tryParseJsonBallot(rawText);

  // Build map of prior events by seq for exact QUOTE byte-verification
  const priorBySeq = createSafeMap();
  const priorTexts = [];
  const priorDirectiveFingerprints = new Set();

  for (const ev of priorEvents) {
    if (!ev || typeof ev !== 'object') {
      continue;
    }
    if (Number.isInteger(ev.seq) && typeof ev.body === 'string') {
      priorBySeq[String(ev.seq)] = ev;
    }
    if (ev.type === 'submission' && typeof ev.body === 'string' && ev.body.trim().length > 0) {
      if (ev.phase === phase || phase === 'r2_cross_exam') {
        priorTexts.push(ev.body);
      }
      const evDirs = Array.isArray(ev.directives) ? ev.directives : parseDirectives(ev.body);
      for (const d of evDirs) {
        priorDirectiveFingerprints.add(directiveFingerprint(d));
      }
    }
  }

  if (Array.isArray(context.priorSeatTexts)) {
    for (const s of context.priorSeatTexts) {
      if (typeof s === 'string' && s.trim().length > 0) {
        priorTexts.push(s);
      }
    }
  }
  if (Array.isArray(context.priorPeerTexts)) {
    for (const s of context.priorPeerTexts) {
      if (typeof s === 'string' && s.trim().length > 0) {
        priorTexts.push(s);
      }
    }
  }

  // Gate 5: Phase-to-directive authorization (checked first to prevent cross-phase hijacking)
  if (!isValidPhase(phase) || phase === 'closed') {
    addViolation('phase_directive_forbidden', `Submissions are not allowed in phase "${phase}".`);
  } else {
    const allowed = PHASE_ALLOWED_DIRECTIVES[phase] || [];
    for (const d of directives) {
      if (!isDirectiveAllowedInPhase(phase, d.tag)) {
        addViolation(
          'phase_directive_forbidden',
          `Directive <<ROOM:${d.tag}>> is forbidden in phase "${phase}" (allowed: ${allowed.join(', ') || 'none'}).`,
        );
      }
      if (d.tag === 'VERDICT' && seatId && seatId !== 'area-chair' && seatId !== 'ac') {
        addViolation(
          'phase_directive_forbidden',
          `Seat "${seatId}" is not authorized to emit <<ROOM:VERDICT>>.`,
        );
      }
    }
  }

  // Gate 1: fluff_pleasantry (opening pleasantries, short lead-in bypasses, and mid-body hollow sycophancy)
  const proseOnly = parsedBallot ? extractBallotProse(parsedBallot) : stripDirectives(rawText);
  const candidateStarts = [
    stripLeadingMarkdown(rawText),
    stripLeadingMarkdown(proseOnly),
  ].filter(Boolean);

  let pleasantryHit = null;
  for (const candidate of candidateStarts) {
    if (candidate.startsWith('<<ROOM:')) {
      continue;
    }
    const variants = [candidate, stripPleasantryLeadIn(candidate)].filter(Boolean);
    for (const variant of variants) {
      for (const pattern of PLEASANTRY_PATTERNS) {
        const m = variant.match(pattern);
        if (m) {
          // Allow only if the opener is immediately anchored to a concrete stance/claim/section within the opening clause
          const openingClause = candidate.slice(0, Math.min(candidate.length, 90));
          const hasImmediateAnchor = hasAnchorOrSubstantiveLead(openingClause)
            && /\b(?:concede|rebut|challenge|disagree|reject|maintain|hold|score|finding|F\d+|P[012])\b/i.test(openingClause);
          if (!hasImmediateAnchor) {
            pleasantryHit = m[0];
            break;
          }
        }
      }
      if (pleasantryHit) {
        break;
      }
    }
    if (pleasantryHit) {
      break;
    }
  }

  // Mid-body hollow sycophancy check (prevents placing [SEC:1] first to smuggle empty praise)
  if (!pleasantryHit && !parsedBallot && proseOnly) {
    const hasConcedeDirective = directives.some((d) => d.tag === 'CONCEDE');
    if (!hasConcedeDirective) {
      const midMatch = proseOnly.match(MID_BODY_SYCOPHANCY_RE);
      if (midMatch) {
        pleasantryHit = midMatch[0];
      }
    }
  }

  if (pleasantryHit) {
    addViolation(
      'fluff_pleasantry',
      `Blocked sycophantic phrasing "${pleasantryHit}". Lead directly with your stance, finding ID, or manuscript anchor ([SEC:n]/[TAB:n]/[FIG:n]/[EQ:n]).`,
    );
  }

  // Gate 2a: over_budget
  const wordCount = parsedBallot ? countWords(extractBallotProse(parsedBallot)) : countWords(rawText);
  const cap = Number.isFinite(wordCaps[phase]) ? wordCaps[phase] : null;
  if (cap !== null && wordCount > cap) {
    addViolation(
      'over_budget',
      `Submission has ${wordCount} words, exceeding the "${phase}" ceiling of ${cap} words.`,
    );
  }

  // Gate 2b: low_novelty (3-gram Jaccard >= 0.45 against prior turns unless introducing a new substantive directive)
  let maxJaccardSimilarity = 0;
  if (!parsedBallot && priorTexts.length > 0 && proseOnly.trim().length > 0) {
    for (const prev of priorTexts) {
      const sim = compute3GramJaccard(proseOnly, prev);
      if (sim > maxJaccardSimilarity) {
        maxJaccardSimilarity = sim;
      }
    }
    if (maxJaccardSimilarity >= 0.45) {
      const hasNewSubstantiveDirective = directives.some(
        (d) => isSubstantiveDirective(d) && !priorDirectiveFingerprints.has(directiveFingerprint(d)),
      );
      if (!hasNewSubstantiveDirective || maxJaccardSimilarity >= 0.85) {
        addViolation(
          'low_novelty',
          `Submission 3-gram Jaccard similarity (${maxJaccardSimilarity.toFixed(2)}) is >= 0.45 against prior turns without introducing a new substantive CLAIM/CHALLENGE/CONCEDE/REBUT.`,
        );
      }
    }
  }

  // Verify all QUOTE directives (byte-exact substring >= 8 chars against prior event seq=N)
  const verifiedQuotes = [];
  const quoteDirectives = directives.filter((d) => d.tag === 'QUOTE');
  for (const q of quoteDirectives) {
    const seqNum = Number.parseInt(String(q.attrs.seq ?? ''), 10);
    const excerpt = String(q.attrs.text ?? q.attrs.excerpt ?? '');
    if (!Number.isInteger(seqNum) || seqNum <= 0) {
      verifiedQuotes.push({ seq: seqNum || 0, excerpt, verified: false, reason: 'invalid_seq' });
      continue;
    }
    if (excerpt.trim().length < 8) {
      verifiedQuotes.push({ seq: seqNum, excerpt, verified: false, reason: 'quote_too_short_min_8_chars' });
      continue;
    }
    const targetEvent = priorBySeq[String(seqNum)];
    if (!targetEvent || typeof targetEvent.body !== 'string') {
      verifiedQuotes.push({ seq: seqNum, excerpt, verified: false, reason: 'seq_not_found' });
      continue;
    }
    if (!targetEvent.body.includes(excerpt)) {
      verifiedQuotes.push({ seq: seqNum, excerpt, verified: false, reason: 'exact_substring_mismatch' });
      continue;
    }
    verifiedQuotes.push({ seq: seqNum, excerpt, verified: true, reason: 'ok' });
  }

  // Gate 3: unanchored_challenge
  const challengeDirectives = directives.filter((d) => d.tag === 'CHALLENGE');
  const validQuoteList = verifiedQuotes.filter((q) => q.verified);
  const textHasManuscriptAnchor = MANUSCRIPT_ANCHOR_RE.test(rawText);

  for (const ch of challengeDirectives) {
    const sev = String(ch.attrs.severity ?? ch.attrs.kind ?? ch.attrs.category ?? ch.attrs.type ?? '').trim().toLowerCase();
    const challengeBody = String(ch.attrs.reason ?? ch.attrs.summary ?? ch.attrs.text ?? '');
    if (sev === 'nit' || sev === 'style_nit' || STYLE_NIT_RE.test(challengeBody) || STYLE_NIT_RE.test(ch.raw)) {
      addViolation(
        'unanchored_challenge',
        'Style nit challenges are forbidden during substantive peer-review deliberation.',
      );
      continue;
    }

    const attrAnchor = String(ch.attrs.anchor ?? ch.attrs.ref ?? ch.attrs.target ?? '');
    const hasManuscriptAnchor = MANUSCRIPT_ANCHOR_RE.test(attrAnchor) || textHasManuscriptAnchor;

    // Optional dossier anchor existence check (blocks hallucinated [SEC:99] when validAnchors is supplied)
    if (Array.isArray(context.validAnchors) && context.validAnchors.length > 0) {
      const validSet = new Set(context.validAnchors.map((a) => String(a).trim()));
      const citedBrackets = (attrAnchor.match(BRACKET_ANCHOR_RE) || []);
      const invalidAnchor = citedBrackets.find((a) => !validSet.has(a));
      if (invalidAnchor) {
        addViolation(
          'unanchored_challenge',
          `Challenge cites non-existent dossier anchor "${invalidAnchor}" (not in valid dossier anchor index).`,
        );
        continue;
      }
    }

    let hasVerifiedQuote = validQuoteList.length > 0;
    if (ch.attrs.seq !== undefined || ch.attrs.quote_seq !== undefined) {
      const targetSeq = Number.parseInt(String(ch.attrs.quote_seq ?? ch.attrs.seq), 10);
      hasVerifiedQuote = validQuoteList.some((q) => q.seq === targetSeq);
    }

    if (!hasManuscriptAnchor && !hasVerifiedQuote) {
      addViolation(
        'unanchored_challenge',
        'Every <<ROOM:CHALLENGE>> must pair with either a valid manuscript anchor ([SEC:n]/[FIG:n]/[TAB:n]/[EQ:n]/[THM:n]/[TIER0]/file:line) or a byte-verified <<ROOM:QUOTE seq=N text="...">> (>= 8 chars).',
      );
    }
  }

  // Also block fabricated QUOTE directives explicitly when a QUOTE fails verification
  const failedQuotes = verifiedQuotes.filter((q) => !q.verified);
  if (failedQuotes.length > 0 && !violations.some((v) => v.gate === 'unanchored_challenge')) {
    const firstFail = failedQuotes[0];
    addViolation(
      'unanchored_challenge',
      `Unverified <<ROOM:QUOTE seq=${firstFail.seq}>> (${firstFail.reason}): quotes must be exact >= 8-character substrings of prior event seq=${firstFail.seq}.`,
    );
  }

  // Gate 4: vote_hedge_forbidden
  const voteDirectives = directives.filter((d) => d.tag === 'VOTE');
  const mustCheckVote = phase === 'r1_blind' || phase === 'r3_rescore' || voteDirectives.length > 0 || Boolean(parsedBallot);

  if (mustCheckVote && phase !== 'r2_cross_exam' && phase !== 'ac_meta') {
    if (parsedBallot) {
      const mg = parsedBallot.mathGateBallot || {};
      const scoreCheck = parseForcedScore(mg.overallScore);
      if (!scoreCheck.valid) {
        addViolation(
          'vote_hedge_forbidden',
          `Neutral/hedged or out-of-range overallScore (${scoreCheck.reason}); must be in {-3, -2, -1, +1, +2, +3}.`,
        );
      }
      if (!Number.isInteger(mg.confidence) || mg.confidence < 1 || mg.confidence > 5) {
        addViolation('vote_hedge_forbidden', 'confidence must be an integer in 1..5.');
      }
      const flipIf = String(mg.flipIf ?? mg.flip_if ?? '').trim();
      if (flipIf.length < 8 || BANNED_FLIP_HEDGE_RE.test(flipIf)) {
        addViolation('vote_hedge_forbidden', 'flipIf must be a concrete falsification condition of at least 8 characters.');
      }
    } else if (voteDirectives.length > 0) {
      for (const v of voteDirectives) {
        const rawScore = v.attrs.score ?? v.attrs.overallScore ?? v.attrs.vote ?? v.attrs.stance;
        const scoreCheck = parseForcedScore(rawScore);
        if (!scoreCheck.valid) {
          addViolation(
            'vote_hedge_forbidden',
            `Forbidden hedged/neutral VOTE score (${scoreCheck.reason}); must be in {-3, -2, -1, +1, +2, +3}.`,
          );
        }
        const rawConf = v.attrs.confidence ?? v.attrs.conf;
        const confNum = Number.parseInt(String(rawConf ?? ''), 10);
        if (!/^\d+$/.test(String(rawConf ?? '').trim()) || confNum < 1 || confNum > 5) {
          addViolation('vote_hedge_forbidden', 'VOTE directive requires integer confidence in 1..5.');
        }
        const flipIf = String(v.attrs.flip_if ?? v.attrs.flipIf ?? '').trim();
        if (flipIf.length < 8 || BANNED_FLIP_HEDGE_RE.test(flipIf)) {
          addViolation('vote_hedge_forbidden', 'VOTE directive requires a concrete flip_if condition (>= 8 chars).');
        }
      }
    } else {
      addViolation(
        'vote_hedge_forbidden',
        `Phase "${phase}" requires a forced-stance <<ROOM:VOTE score=... confidence=... flip_if="...">> directive or BlindSeatBallot JSON.`,
      );
    }
  } else if (voteDirectives.length > 0) {
    // Also flag any hedged score inside an illegal cross-phase VOTE directive
    for (const v of voteDirectives) {
      const rawScore = v.attrs.score ?? v.attrs.overallScore ?? v.attrs.vote ?? v.attrs.stance;
      const scoreCheck = parseForcedScore(rawScore);
      if (!scoreCheck.valid) {
        addViolation(
          'vote_hedge_forbidden',
          `Forbidden hedged/neutral VOTE score (${scoreCheck.reason}); must be in {-3, -2, -1, +1, +2, +3}.`,
        );
      }
    }
  }

  // Gate 6 (ai_slop_filler) & Gate 7 (unanchored_shallow_critique)
  const substance = lintReviewSubstance(rawText, {
    parsedBallot,
    aiSlopFlagThreshold: context.aiSlopFlagThreshold,
  });

  if (context.disableAiSlopGate !== true && substance.aiSlopBlocked) {
    addViolation(
      'ai_slop_filler',
      `Blocked LLM-slop filler review (AI-slop score ${substance.aiSlopAudit.score}/100 with only ${substance.aiSlopAudit.paperSpecificAnchorCount} paper-specific anchor(s)). Replace generic praise/filler with concrete anchored findings.`,
    );
  }

  const isPassOrConcedeOnly = directives.length > 0 && directives.every((d) => d.tag === 'PASS' || d.tag === 'CONCEDE');
  if (
    context.disableShallowCritiqueGate !== true
    && (phase === 'r1_blind' || phase === 'r2_cross_exam')
    && !isPassOrConcedeOnly
  ) {
    const hasVerifiedQuote = validQuoteList.length > 0;
    const hasAnyGrounding = substance.hasManuscriptAnchor || hasVerifiedQuote || substance.hasConcreteQuant;

    if (substance.genericCritiqueCount >= 1 && !hasAnyGrounding) {
      addViolation(
        'unanchored_shallow_critique',
        `Blocked unanchored generic critique ("${substance.genericCritiqueExamples[0]}"). Anchor every weakness to a concrete Section/Table/Fig/Eq/Theorem or specific quantitative/method evidence.`,
      );
    } else if (phase === 'r1_blind' && !hasAnyGrounding) {
      let isNegativeR1 = false;
      if (parsedBallot && Number(parsedBallot.mathGateBallot?.overallScore) <= -1) {
        isNegativeR1 = true;
      } else if (voteDirectives.length > 0) {
        for (const v of voteDirectives) {
          const sc = parseForcedScore(v.attrs.score ?? v.attrs.overallScore ?? v.attrs.vote ?? v.attrs.stance);
          if (sc.valid && sc.value <= -1) {
            isNegativeR1 = true;
            break;
          }
        }
      }
      if (isNegativeR1 && substance.wordCount < 35) {
        addViolation(
          'unanchored_shallow_critique',
          'Blocked brief unanchored negative Round 1 review (< 35 words with zero manuscript anchors or quantitative evidence). Cite specific sections, tables, equations, or baseline failures.',
        );
      }
    }
  }

  const uniqueGates = [...new Set(violations.map((v) => v.gate))];

  return {
    ok: violations.length === 0,
    blocked: violations.length > 0,
    gates: uniqueGates,
    violations,
    directives,
    verifiedQuotes,
    wordCount,
    maxJaccardSimilarity: Number(maxJaccardSimilarity.toFixed(4)),
    aiSlopAudit: substance.aiSlopAudit,
  };
}
