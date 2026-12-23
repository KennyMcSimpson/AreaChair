import { createHash } from 'node:crypto';

export const SCHEMA_VERSION = '1.0.0';

export const ROUNDTABLE_PHASES = Object.freeze([
  'r1_blind',
  'r2_cross_exam',
  'r3_rescore',
  'ac_meta',
  'closed',
]);

export const BLIND_PHASES = Object.freeze(['r1_blind', 'r3_rescore']);

export const DIRECTIVE_TAGS = Object.freeze([
  'QUOTE',
  'CLAIM',
  'CHALLENGE',
  'CONCEDE',
  'REBUT',
  'VOTE',
  'VERDICT',
  'PASS',
]);

export const PHASE_ALLOWED_DIRECTIVES = Object.freeze({
  r1_blind: Object.freeze(['VOTE', 'CLAIM', 'QUOTE']),
  r2_cross_exam: Object.freeze(['QUOTE', 'CLAIM', 'CHALLENGE', 'CONCEDE', 'REBUT', 'PASS']),
  r3_rescore: Object.freeze(['VOTE', 'QUOTE', 'CONCEDE', 'CLAIM']),
  ac_meta: Object.freeze(['VERDICT', 'QUOTE', 'CLAIM']),
  closed: Object.freeze([]),
});

export const PHASE_WORD_CAPS = Object.freeze({
  r1_blind: 650,
  r2_cross_exam: 240,
  r3_rescore: 160,
  ac_meta: 320,
});

export const NEXT_PHASE_MAP = Object.freeze({
  r1_blind: 'r2_cross_exam',
  r2_cross_exam: 'r3_rescore',
  r3_rescore: 'ac_meta',
  ac_meta: 'closed',
  closed: null,
});

export const VALID_OVERALL_SCORES = Object.freeze([-3, -2, -1, 1, 2, 3]);

export const REQUIRED_DIMENSIONS = Object.freeze([
  'evidence_grounding',
  'methodological_rigor',
  'statistical_validity',
  'reproducibility',
  'scope_venue_fit',
  'novelty_contribution',
  'baseline_fairness',
  'limitations_honesty',
  'ethics_compliance',
  'presentation_clarity',
]);

export const VALID_SEVERITIES = Object.freeze(['P0', 'P1', 'P2']);

export const VALID_EVENT_TYPES = Object.freeze([
  'room_created',
  'phase_changed',
  'r1_sealed',
  'submission',
  'gate_blocked',
  'position_flipped',
  'ac_gate_computed',
  'room_closed',
]);

export const FORBIDDEN_PROTO_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

const VALID_SEAT_ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/;
const BANNED_FLIP_IF_RE = /^(?:none|n\/a|na|nothing|maybe|it depends|unsure|undecided|borderline|tbd|todo)\.?$/i;

export function createSafeMap() {
  return Object.create(null);
}

export function isPlainObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

export function findUnsafeProtoKey(value, path = '$', seen = new WeakSet()) {
  if (value === null || typeof value !== 'object') {
    return null;
  }
  if (seen.has(value)) {
    return null;
  }
  seen.add(value);

  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) {
      const hit = findUnsafeProtoKey(value[i], `${path}[${i}]`, seen);
      if (hit) {
        return hit;
      }
    }
    return null;
  }

  for (const key of Object.getOwnPropertyNames(value)) {
    if (FORBIDDEN_PROTO_KEYS.has(key)) {
      return `${path}.${key}`;
    }
    const hit = findUnsafeProtoKey(value[key], `${path}.${key}`, seen);
    if (hit) {
      return hit;
    }
  }
  return null;
}

export function isValidPhase(phase) {
  return typeof phase === 'string' && ROUNDTABLE_PHASES.includes(phase);
}

export function isBlindPhase(phase) {
  return typeof phase === 'string' && BLIND_PHASES.includes(phase);
}

export function isDirectiveAllowedInPhase(phase, tag) {
  if (!isValidPhase(phase) || typeof tag !== 'string') {
    return false;
  }
  const allowed = PHASE_ALLOWED_DIRECTIVES[phase];
  return Array.isArray(allowed) && allowed.includes(tag);
}

export function isValidSeatId(seatId) {
  return typeof seatId === 'string' && !FORBIDDEN_PROTO_KEYS.has(seatId) && VALID_SEAT_ID_RE.test(seatId);
}

export function sha256Hex(text) {
  return createHash('sha256').update(String(text), 'utf8').digest('hex');
}

export function validateBallotShape(ballot) {
  const errors = [];
  const pushError = (path, code, message) => {
    errors.push({ path, code, message });
  };

  if (!isPlainObject(ballot)) {
    pushError('$', 'INVALID_ROOT', 'Ballot must be a plain object.');
    return { ok: false, errors };
  }

  const unsafePath = findUnsafeProtoKey(ballot);
  if (unsafePath) {
    pushError(unsafePath, 'PROTOTYPE_POLLUTION_KEY', `Forbidden object key detected at ${unsafePath}.`);
    return { ok: false, errors };
  }

  if (ballot.schemaVersion !== SCHEMA_VERSION) {
    pushError('$.schemaVersion', 'INVALID_SCHEMA_VERSION', `schemaVersion must equal "${SCHEMA_VERSION}".`);
  }

  if (!isValidSeatId(ballot.seatId)) {
    pushError('$.seatId', 'INVALID_SEAT_ID', 'seatId must be a valid non-empty identifier.');
  }

  if (typeof ballot.roleTitle !== 'string' || ballot.roleTitle.trim().length < 2) {
    pushError('$.roleTitle', 'INVALID_ROLE_TITLE', 'roleTitle must be a non-empty string.');
  }

  if (ballot.round !== 'r1_blind' && ballot.round !== 'r3_rescore') {
    pushError('$.round', 'INVALID_ROUND', 'round must be "r1_blind" or "r3_rescore".');
  }

  if (typeof ballot.blindIsolated !== 'boolean') {
    pushError('$.blindIsolated', 'INVALID_BLIND_FLAG', 'blindIsolated must be a boolean.');
  }

  if (typeof ballot.model !== 'string' || ballot.model.trim().length === 0) {
    pushError('$.model', 'INVALID_MODEL', 'model must be a non-empty string.');
  }

  if (typeof ballot.dossierSha256 !== 'string' || !/^[a-f0-9]{16,64}$/i.test(ballot.dossierSha256)) {
    pushError('$.dossierSha256', 'INVALID_DOSSIER_SHA256', 'dossierSha256 must be a hex digest string.');
  }

  if (!isPlainObject(ballot.venueNative)) {
    pushError('$.venueNative', 'INVALID_VENUE_NATIVE', 'venueNative must be a plain object.');
  } else {
    const vn = ballot.venueNative;
    if (typeof vn.venueId !== 'string' || vn.venueId.trim().length === 0) {
      pushError('$.venueNative.venueId', 'INVALID_VENUE_ID', 'venueNative.venueId must be a non-empty string.');
    }
    const validPrimary = (typeof vn.primaryRating === 'number' && Number.isFinite(vn.primaryRating))
      || (typeof vn.primaryRating === 'string' && vn.primaryRating.trim().length > 0);
    if (!validPrimary) {
      pushError('$.venueNative.primaryRating', 'INVALID_PRIMARY_RATING', 'venueNative.primaryRating must be a finite number or non-empty rating code.');
    }
    if (!Number.isInteger(vn.confidence) || vn.confidence < 1 || vn.confidence > 5) {
      pushError('$.venueNative.confidence', 'INVALID_CONFIDENCE', 'venueNative.confidence must be an integer in 1..5.');
    }
    if (vn.subscores !== undefined && !isPlainObject(vn.subscores)) {
      pushError('$.venueNative.subscores', 'INVALID_SUBSCORES', 'venueNative.subscores must be a plain object when provided.');
    }
    if (!isPlainObject(vn.sections)) {
      pushError('$.venueNative.sections', 'INVALID_SECTIONS', 'venueNative.sections must be a plain object.');
    }
  }

  if (!isPlainObject(ballot.mathGateBallot)) {
    pushError('$.mathGateBallot', 'INVALID_MATH_GATE_BALLOT', 'mathGateBallot must be a plain object.');
  } else {
    const mg = ballot.mathGateBallot;
    if (!Number.isInteger(mg.overallScore) || !VALID_OVERALL_SCORES.includes(mg.overallScore)) {
      pushError(
        '$.mathGateBallot.overallScore',
        'INVALID_OVERALL_SCORE',
        'mathGateBallot.overallScore must be an integer in {-3, -2, -1, +1, +2, +3} (0 is forbidden).',
      );
    }
    if (!Number.isInteger(mg.confidence) || mg.confidence < 1 || mg.confidence > 5) {
      pushError('$.mathGateBallot.confidence', 'INVALID_CONFIDENCE', 'mathGateBallot.confidence must be an integer in 1..5.');
    }

    if (!isPlainObject(mg.dimensions)) {
      pushError('$.mathGateBallot.dimensions', 'INVALID_DIMENSIONS', 'mathGateBallot.dimensions must be a plain object.');
    } else {
      for (const dim of REQUIRED_DIMENSIONS) {
        const val = mg.dimensions[dim];
        if (!Number.isInteger(val) || val < 0 || val > 3) {
          pushError(
            `$.mathGateBallot.dimensions.${dim}`,
            'INVALID_DIMENSION_SCORE',
            `Dimension "${dim}" must be an integer in 0..3.`,
          );
        }
      }
    }

    if (!Array.isArray(mg.findings)) {
      pushError('$.mathGateBallot.findings', 'INVALID_FINDINGS', 'mathGateBallot.findings must be an array.');
    } else {
      for (let i = 0; i < mg.findings.length; i += 1) {
        const finding = mg.findings[i];
        const fPath = `$.mathGateBallot.findings[${i}]`;
        if (!isPlainObject(finding)) {
          pushError(fPath, 'INVALID_FINDING_ITEM', 'Each finding must be a plain object.');
          continue;
        }
        if (typeof finding.id !== 'string' || finding.id.trim().length === 0) {
          pushError(`${fPath}.id`, 'INVALID_FINDING_ID', 'Finding id must be a non-empty string.');
        }
        if (!VALID_SEVERITIES.includes(finding.severity)) {
          pushError(`${fPath}.severity`, 'INVALID_SEVERITY', 'Finding severity must be P0, P1, or P2.');
        }
        if (typeof finding.summary !== 'string' || finding.summary.trim().length < 4) {
          pushError(`${fPath}.summary`, 'INVALID_SUMMARY', 'Finding summary must be a non-empty string.');
        }
        const unresolved = finding.resolved !== true;
        if ((finding.severity === 'P0' || finding.severity === 'P1') && unresolved) {
          if (typeof finding.evidenceAnchor !== 'string' || finding.evidenceAnchor.trim().length < 3) {
            pushError(
              `${fPath}.evidenceAnchor`,
              'MISSING_EVIDENCE_ANCHOR',
              `Unresolved ${finding.severity} finding requires a non-empty evidenceAnchor.`,
            );
          }
        }
      }
    }

    const flipIf = typeof mg.flipIf === 'string' ? mg.flipIf.trim() : '';
    if (flipIf.length < 8 || BANNED_FLIP_IF_RE.test(flipIf)) {
      pushError(
        '$.mathGateBallot.flipIf',
        'INVALID_FLIP_IF',
        'mathGateBallot.flipIf must be a concrete falsification condition of at least 8 characters.',
      );
    }
  }

  return { ok: errors.length === 0, errors };
}
