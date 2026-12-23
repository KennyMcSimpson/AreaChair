import {
  FORBIDDEN_PROTO_KEYS,
  SCHEMA_VERSION,
  createSafeMap,
  isBlindPhase,
  isValidPhase,
  sha256Hex,
} from './schema.mjs';
import { parseDirectives } from './protocol.mjs';

function prototypeSafeReviver(key, value) {
  if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
    return undefined;
  }
  return value;
}

function isSafeSeatKey(seatId) {
  return typeof seatId === 'string' && seatId.length > 0 && !FORBIDDEN_PROTO_KEYS.has(seatId);
}

function tryExtractBallotAndScore(event) {
  if (event.ballot && typeof event.ballot === 'object') {
    const score = event.ballot.mathGateBallot?.overallScore;
    const confidence = event.ballot.mathGateBallot?.confidence;
    const flipIf = event.ballot.mathGateBallot?.flipIf ?? event.ballot.mathGateBallot?.flip_if ?? null;
    return {
      ballot: event.ballot,
      overallScore: Number.isInteger(score) ? score : null,
      confidence: Number.isInteger(confidence) ? confidence : null,
      flipIf: typeof flipIf === 'string' ? flipIf : null,
      flipReason: typeof event.ballot.flipReason === 'string' ? event.ballot.flipReason : null,
    };
  }

  if (typeof event.body === 'string') {
    const trimmed = event.body.trim();
    if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
      try {
        const parsed = JSON.parse(trimmed, prototypeSafeReviver);
        if (parsed && typeof parsed === 'object' && parsed.mathGateBallot) {
          const score = parsed.mathGateBallot.overallScore;
          const confidence = parsed.mathGateBallot.confidence;
          const flipIf = parsed.mathGateBallot.flipIf ?? parsed.mathGateBallot.flip_if ?? null;
          return {
            ballot: parsed,
            overallScore: Number.isInteger(score) ? score : null,
            confidence: Number.isInteger(confidence) ? confidence : null,
            flipIf: typeof flipIf === 'string' ? flipIf : null,
            flipReason: typeof parsed.flipReason === 'string' ? parsed.flipReason : null,
          };
        }
      } catch {
        // Fall through to directive parsing
      }
    }
  }

  const dirs = Array.isArray(event.directives)
    ? event.directives
    : (typeof event.body === 'string' ? parseDirectives(event.body) : []);

  const vote = dirs.find((d) => d && d.tag === 'VOTE');
  if (vote && vote.attrs) {
    const rawScore = vote.attrs.score ?? vote.attrs.overallScore ?? vote.attrs.vote;
    const rawConf = vote.attrs.confidence ?? vote.attrs.conf;
    const score = Number.parseInt(String(rawScore ?? ''), 10);
    const confidence = Number.parseInt(String(rawConf ?? ''), 10);
    const flipIf = vote.attrs.flip_if ?? vote.attrs.flipIf ?? null;
    const flipReason = vote.attrs.reason ?? vote.attrs.flip_reason ?? null;
    return {
      ballot: null,
      overallScore: Number.isInteger(score) ? score : null,
      confidence: Number.isInteger(confidence) ? confidence : null,
      flipIf: typeof flipIf === 'string' ? flipIf : null,
      flipReason: typeof flipReason === 'string' ? flipReason : null,
    };
  }

  if (Number.isInteger(event.overallScore)) {
    return {
      ballot: null,
      overallScore: event.overallScore,
      confidence: Number.isInteger(event.confidence) ? event.confidence : null,
      flipIf: typeof event.flipIf === 'string' ? event.flipIf : null,
      flipReason: typeof event.flipReason === 'string' ? event.flipReason : null,
    };
  }

  return { ballot: null, overallScore: null, confidence: null, flipIf: null, flipReason: null };
}

function deepCloneSafe(value) {
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => deepCloneSafe(item));
  }
  const out = Object.getPrototypeOf(value) === null ? createSafeMap() : {};
  for (const key of Object.getOwnPropertyNames(value)) {
    if (FORBIDDEN_PROTO_KEYS.has(key)) {
      continue;
    }
    out[key] = deepCloneSafe(value[key]);
  }
  return out;
}

export function computeR1SealSha256(r1Ballots, seats = []) {
  const seatSet = new Set();
  for (const s of seats) {
    if (isSafeSeatKey(s)) {
      seatSet.add(s);
    }
  }
  if (r1Ballots && typeof r1Ballots === 'object') {
    for (const key of Object.getOwnPropertyNames(r1Ballots)) {
      if (isSafeSeatKey(key)) {
        seatSet.add(key);
      }
    }
  }
  const orderedSeats = [...seatSet].sort();
  const canonicalPayload = orderedSeats.map((seatId) => {
    const entry = r1Ballots ? r1Ballots[seatId] : null;
    return {
      seatId,
      seq: entry?.seq ?? null,
      overallScore: entry?.overallScore ?? null,
      bodySha256: entry?.body ? sha256Hex(entry.body) : null,
    };
  });
  return sha256Hex(JSON.stringify(canonicalPayload));
}

export function reduceRoomEvents(events) {
  const list = Array.isArray(events) ? events : [];

  const r1Ballots = createSafeMap();
  const r3Ballots = createSafeMap();
  const r2TurnCounts = createSafeMap();
  const killCamStrikesBySeat = createSafeMap();
  const positionFlipMap = createSafeMap();

  const state = {
    schemaVersion: SCHEMA_VERSION,
    roomId: null,
    venueId: null,
    dossierSha256: null,
    phase: 'r1_blind',
    seats: [],
    r1Ballots,
    r1Sealed: false,
    r1SealSha256: null,
    r1SealedAt: null,
    r2Turns: [],
    r2TurnCounts,
    r3Ballots,
    killCamStrikes: 0,
    killCamStrikesBySeat,
    killCamEvents: [],
    positionFlips: [],
    mathGate: null,
    acMeta: null,
    closed: false,
    closedAt: null,
    lastSeq: 0,
    eventsCount: 0,
    events: [],
  };

  let lastR2Seq = 0;

  for (const rawEvent of list) {
    if (!rawEvent || typeof rawEvent !== 'object') {
      continue;
    }
    const ev = deepCloneSafe(rawEvent);
    state.eventsCount += 1;
    state.events.push(ev);

    if (Number.isInteger(ev.seq) && ev.seq > state.lastSeq) {
      state.lastSeq = ev.seq;
    }
    if (typeof ev.roomId === 'string' && !state.roomId) {
      state.roomId = ev.roomId;
    }

    switch (ev.type) {
      case 'room_created': {
        if (typeof ev.roomId === 'string') {
          state.roomId = ev.roomId;
        }
        if (typeof ev.venueId === 'string') {
          state.venueId = ev.venueId;
        }
        if (typeof ev.dossierSha256 === 'string') {
          state.dossierSha256 = ev.dossierSha256;
        }
        if (isValidPhase(ev.phase)) {
          state.phase = ev.phase;
        }
        if (Array.isArray(ev.seats)) {
          state.seats = ev.seats.filter((s) => isSafeSeatKey(s));
        }
        break;
      }

      case 'phase_changed': {
        const nextPhase = ev.toPhase ?? ev.phase;
        if (isValidPhase(nextPhase)) {
          state.phase = nextPhase;
          if (nextPhase === 'closed') {
            state.closed = true;
            state.closedAt = ev.ts ?? state.closedAt;
          }
        }
        break;
      }

      case 'r1_sealed': {
        state.r1Sealed = true;
        state.r1SealSha256 = typeof ev.sealSha256 === 'string' && ev.sealSha256.length > 0
          ? ev.sealSha256
          : computeR1SealSha256(state.r1Ballots, state.seats);
        state.r1SealedAt = typeof ev.ts === 'string' ? ev.ts : null;
        break;
      }

      case 'gate_blocked': {
        state.killCamStrikes += 1;
        const seatId = ev.seatId;
        const evPhase = ev.phase ?? state.phase;
        const isForfeited = Boolean(ev.killCam?.forfeited);
        if (isSafeSeatKey(seatId)) {
          state.killCamStrikesBySeat[seatId] = (state.killCamStrikesBySeat[seatId] || 0) + 1;
          if (evPhase === 'r2_cross_exam' && isForfeited) {
            state.r2TurnCounts[seatId] = (state.r2TurnCounts[seatId] || 0) + 1;
          }
        }
        state.killCamEvents.push({
          seq: ev.seq ?? state.eventsCount,
          ts: ev.ts ?? null,
          phase: evPhase,
          seatId: seatId ?? 'unknown',
          gates: Array.isArray(ev.killCam?.gates) ? ev.killCam.gates : (Array.isArray(ev.gates) ? ev.gates : []),
          violations: Array.isArray(ev.violations) ? ev.violations : [],
          attemptedText: ev.killCam?.attemptedText ?? ev.body ?? '',
          forfeited: isForfeited,
        });
        break;
      }

      case 'submission': {
        const evPhase = isValidPhase(ev.phase) ? ev.phase : state.phase;
        const seatId = ev.seatId;
        if (!isSafeSeatKey(seatId)) {
          break;
        }

        if (evPhase === 'r1_blind') {
          if (!state.seats.includes(seatId) && seatId !== 'area-chair') {
            state.seats.push(seatId);
          }
          const extracted = tryExtractBallotAndScore(ev);
          state.r1Ballots[seatId] = {
            seq: ev.seq ?? state.eventsCount,
            ts: ev.ts ?? null,
            seatId,
            body: typeof ev.body === 'string' ? ev.body : '',
            directives: Array.isArray(ev.directives) ? ev.directives : [],
            verifiedQuotes: Array.isArray(ev.verifiedQuotes) ? ev.verifiedQuotes : [],
            ballot: extracted.ballot,
            overallScore: extracted.overallScore,
            confidence: extracted.confidence,
            flipIf: extracted.flipIf,
          };
        } else if (evPhase === 'r2_cross_exam') {
          state.r2TurnCounts[seatId] = (state.r2TurnCounts[seatId] || 0) + 1;
          const seq = ev.seq ?? state.eventsCount;
          lastR2Seq = seq;
          state.r2Turns.push({
            seq,
            ts: ev.ts ?? null,
            seatId,
            body: typeof ev.body === 'string' ? ev.body : '',
            directives: Array.isArray(ev.directives) ? ev.directives : [],
            verifiedQuotes: Array.isArray(ev.verifiedQuotes) ? ev.verifiedQuotes : [],
          });
        } else if (evPhase === 'r3_rescore') {
          const extracted = tryExtractBallotAndScore(ev);
          const record = {
            seq: ev.seq ?? state.eventsCount,
            ts: ev.ts ?? null,
            seatId,
            body: typeof ev.body === 'string' ? ev.body : '',
            directives: Array.isArray(ev.directives) ? ev.directives : [],
            verifiedQuotes: Array.isArray(ev.verifiedQuotes) ? ev.verifiedQuotes : [],
            ballot: extracted.ballot,
            overallScore: extracted.overallScore,
            confidence: extracted.confidence,
            flipIf: extracted.flipIf,
            flipReason: extracted.flipReason,
          };
          state.r3Ballots[seatId] = record;

          // Automatically compute Position Flip whenever r3_rescore score differs from r1_blind
          const r1Entry = state.r1Ballots[seatId];
          const fromScore = r1Entry ? r1Entry.overallScore : null;
          const toScore = record.overallScore;
          if (Number.isInteger(fromScore) && Number.isInteger(toScore) && fromScore !== toScore) {
            const quoteSeq = record.verifiedQuotes.find((q) => q && q.verified)?.seq;
            const concedeDir = record.directives.find((d) => d && d.tag === 'CONCEDE');
            const reason = record.flipReason
              || concedeDir?.attrs?.reason
              || concedeDir?.attrs?.summary
              || ev.positionFlip?.triggerReason
              || 'Evidence-based rescore adjustment after Round 2 cross-examination.';
            positionFlipMap[seatId] = {
              seatId,
              fromScore,
              toScore,
              triggerSeq: ev.positionFlip?.triggerSeq ?? quoteSeq ?? (lastR2Seq || record.seq),
              triggerReason: String(reason),
            };
          }
        } else if (evPhase === 'ac_meta') {
          state.acMeta = ev.acMetaReview ?? {
            seq: ev.seq ?? state.eventsCount,
            ts: ev.ts ?? null,
            seatId,
            body: typeof ev.body === 'string' ? ev.body : '',
            directives: Array.isArray(ev.directives) ? ev.directives : [],
          };
        }
        break;
      }

      case 'position_flipped': {
        const pf = ev.positionFlip ?? ev;
        const seatId = pf.seatId ?? ev.seatId;
        if (isSafeSeatKey(seatId) && Number.isInteger(pf.fromScore) && Number.isInteger(pf.toScore) && pf.fromScore !== pf.toScore) {
          positionFlipMap[seatId] = {
            seatId,
            fromScore: pf.fromScore,
            toScore: pf.toScore,
            triggerSeq: Number.isInteger(pf.triggerSeq) ? pf.triggerSeq : (ev.seq ?? state.eventsCount),
            triggerReason: typeof pf.triggerReason === 'string' && pf.triggerReason.trim().length > 0
              ? pf.triggerReason.trim()
              : 'Recorded evidence-based position flip.',
          };
        }
        break;
      }

      case 'ac_gate_computed': {
        state.mathGate = ev.mathGate ?? null;
        break;
      }

      case 'room_closed': {
        state.phase = 'closed';
        state.closed = true;
        state.closedAt = ev.ts ?? null;
        if (ev.acMetaReview) {
          state.acMeta = ev.acMetaReview;
        }
        if (ev.mathGate && !state.mathGate) {
          state.mathGate = ev.mathGate;
        }
        break;
      }

      default:
        break;
    }
  }

  state.positionFlips = Object.getOwnPropertyNames(positionFlipMap).map((k) => positionFlipMap[k]);
  return state;
}

export function maskStateForSeat(state, seatId) {
  const cloned = deepCloneSafe(state);
  const viewerSeat = isSafeSeatKey(seatId) ? seatId : null;
  const hideR1Peers = !cloned.r1Sealed || cloned.phase === 'r1_blind';
  const hideR3Peers = cloned.phase === 'r3_rescore' && !cloned.closed;

  if (hideR1Peers) {
    const submittedCount = Object.getOwnPropertyNames(cloned.r1Ballots).length;
    const maskedR1 = createSafeMap();
    if (viewerSeat && Object.prototype.hasOwnProperty.call(cloned.r1Ballots, viewerSeat)) {
      maskedR1[viewerSeat] = cloned.r1Ballots[viewerSeat];
    }
    cloned.r1Ballots = maskedR1;
    cloned.r1BlindProgress = {
      submittedCount,
      totalSeats: cloned.seats.length,
      selfSubmitted: Boolean(viewerSeat && Object.prototype.hasOwnProperty.call(maskedR1, viewerSeat)),
    };
  }

  if (hideR3Peers) {
    const submittedCount = Object.getOwnPropertyNames(cloned.r3Ballots).length;
    const maskedR3 = createSafeMap();
    if (viewerSeat && Object.prototype.hasOwnProperty.call(cloned.r3Ballots, viewerSeat)) {
      maskedR3[viewerSeat] = cloned.r3Ballots[viewerSeat];
    }
    cloned.r3Ballots = maskedR3;
    cloned.positionFlips = cloned.positionFlips.filter((pf) => viewerSeat && pf.seatId === viewerSeat);
    cloned.r3BlindProgress = {
      submittedCount,
      totalSeats: cloned.seats.length,
      selfSubmitted: Boolean(viewerSeat && Object.prototype.hasOwnProperty.call(maskedR3, viewerSeat)),
    };
  }

  // Mask raw event stream and Kill Cam history during blind phases so peer text cannot leak via events/killCamEvents
  if (hideR1Peers || hideR3Peers) {
    cloned.events = cloned.events.filter((ev) => {
      if (!ev || typeof ev !== 'object') {
        return false;
      }
      if (hideR1Peers && ev.phase === 'r1_blind' && (ev.type === 'submission' || ev.type === 'gate_blocked')) {
        return Boolean(viewerSeat && ev.seatId === viewerSeat);
      }
      if (hideR3Peers && ev.phase === 'r3_rescore' && (ev.type === 'submission' || ev.type === 'gate_blocked' || ev.type === 'position_flipped')) {
        return Boolean(viewerSeat && ev.seatId === viewerSeat);
      }
      return true;
    });

    cloned.killCamEvents = cloned.killCamEvents.filter((ev) => {
      if (hideR1Peers && ev.phase === 'r1_blind') {
        return Boolean(viewerSeat && ev.seatId === viewerSeat);
      }
      if (hideR3Peers && ev.phase === 'r3_rescore') {
        return Boolean(viewerSeat && ev.seatId === viewerSeat);
      }
      return true;
    });
  }

  cloned.maskedForSeat = viewerSeat;
  cloned.blindMasked = isBlindPhase(cloned.phase) || hideR1Peers;
  return cloned;
}
