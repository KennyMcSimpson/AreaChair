import { randomBytes, timingSafeEqual } from 'node:crypto';
import {
  appendJsonlSafe,
  ensureDirSafe,
  readJsonSafe,
  readJsonlSafe,
  withFileLock,
  writeFileAtomicNoDelete,
} from '../core/fs-safe.mjs';
import {
  assertNoMsixLocalAppData,
  assertSafePath,
  resolveSafeSubpath,
} from '../core/path-safety.mjs';
import { redactObject, redactSecrets } from '../core/redact.mjs';
import { evaluateMathGate } from '../council/math-gate.mjs';
import {
  NEXT_PHASE_MAP,
  PHASE_ALLOWED_DIRECTIVES,
  PHASE_WORD_CAPS,
  REQUIRED_DIMENSIONS,
  SCHEMA_VERSION,
  createSafeMap,
  isValidSeatId,
  sha256Hex,
  validateBallotShape,
} from './schema.mjs';
import { lintSubmission, parseDirectives } from './protocol.mjs';
import { computeR1SealSha256, maskStateForSeat, reduceRoomEvents } from './reducer.mjs';

function assertValidRoomPath(roomDir) {
  if (typeof roomDir !== 'string' || roomDir.trim().length === 0) {
    throw new Error('roomDir must be a non-empty path string.');
  }
  assertNoMsixLocalAppData(roomDir);
  assertSafePath(roomDir);
}

function normalizeSeatsList(seats) {
  const list = Array.isArray(seats) && seats.length > 0
    ? seats
    : ['senior-area-veteran', 'methods-rigor', 'empirical-skeptic'];
  return list.map((item) => {
    if (typeof item === 'string') {
      return { id: item, roleTitle: item };
    }
    const id = String(item?.id ?? item?.seatId ?? '');
    return {
      id,
      roleTitle: String(item?.roleTitle ?? item?.title ?? id),
    };
  }).filter((s) => isValidSeatId(s.id));
}

function constantTimeHexEquals(hexA, hexB) {
  if (typeof hexA !== 'string' || typeof hexB !== 'string' || hexA.length !== hexB.length) {
    return false;
  }
  const bufA = Buffer.from(hexA, 'utf8');
  const bufB = Buffer.from(hexB, 'utf8');
  if (bufA.length !== bufB.length) {
    return false;
  }
  return timingSafeEqual(bufA, bufB);
}

function buildSeatJoinMarkdown({ roomId, venueSpec, seat, token, allSeats }) {
  const venueName = venueSpec?.name || venueSpec?.id || 'Target CS Venue';
  const isAc = seat.id === 'area-chair';
  return [
    `# AreaChair Roundtable Join Kit — ${seat.roleTitle} (\`${seat.id}\`)`,
    '',
    `- **Room ID**: \`${roomId}\``,
    `- **Target Venue**: ${venueName} (\`${venueSpec?.id || 'generic-cs'}\`)`,
    `- **Assigned Seat**: \`${seat.id}\` (${isAc ? 'Non-voting Area Chair synthesizer' : 'Blind voting reviewer'})`,
    `- **Panel Seats**: ${allSeats.map((s) => `\`${s.id}\``).join(', ')}`,
    `- **Scoped Seat Token**: \`${token}\``,
    '',
    '## Zero-Interference Participation',
    'This room never modifies your host configuration, hooks, or persistent memory.',
    'Choose either the thin stdio MCP server OR the local room CLI helper:',
    '',
    '### Option 1 — Thin Stdio MCP (Single Tool: `areachair_room`)',
    '```bash',
    `areachair mcp --room "." --seat "${seat.id}"`,
    '```',
    '',
    '### Option 2 — Local CLI Helper (`./room.sh` or `room.cmd`)',
    '```bash',
    `./room.sh status --seat "${seat.id}"`,
    `./room.sh submit --seat "${seat.id}" --token "${token}" --file response.md`,
    '```',
    '',
    '## Phase & Anti-Fluff Kill Cam Rules',
    `- **r1_blind** (max ${PHASE_WORD_CAPS.r1_blind} words): Submit your blind ballot JSON or forced-stance \`<<ROOM:VOTE score=-1 confidence=4 flip_if="...">>\`. Peer ballots are cryptographically hidden until all seats seal.`,
    `- **r2_cross_exam** (max ${PHASE_WORD_CAPS.r2_cross_exam} words): Allowed directives: ${PHASE_ALLOWED_DIRECTIVES.r2_cross_exam.join(', ')}.`,
    '  - Zero sycophantic openers ("Great point", "I completely agree", "Thanks for raising"). Lead with your stance or manuscript anchor (`[SEC:n]`, `[TAB:n]`, `[FIG:n]`, `[TIER0]`).',
    '  - Every `<<ROOM:CHALLENGE ...>>` MUST pair with a manuscript anchor OR a byte-exact `<<ROOM:QUOTE seq=N text="...">>` (>= 8 chars).',
    '  - 1st Kill Cam violation allows 1 blunt rewrite; 2nd violation forfeits the turn.',
    `- **r3_rescore** (max ${PHASE_WORD_CAPS.r3_rescore} words): Submit blind final score (` + '`overallScore`' + ' in `{-3,-2,-1,+1,+2,+3}`, never `0`).',
    `- **ac_meta** (max ${PHASE_WORD_CAPS.ac_meta} words): Area Chair synthesizes meta-review strictly bound by the deterministic mathematical gate.`,
    '',
  ].join('\n');
}

function buildRoomCmdScript() {
  return [
    '@echo off',
    'setlocal',
    'set "ROOM_DIR=%~dp0"',
    'if "%ROOM_DIR:~-1%"=="\\" set "ROOM_DIR=%ROOM_DIR:~0,-1%"',
    'if defined AREACHAIR_BIN (',
    '  node "%AREACHAIR_BIN%" roundtable %* --room "%ROOM_DIR%"',
    ') else (',
    '  areachair roundtable %* --room "%ROOM_DIR%"',
    ')',
    '',
  ].join('\n');
}

function buildRoomShScript() {
  return [
    '#!/usr/bin/env sh',
    'set -eu',
    'ROOM_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"',
    'if [ -n "${AREACHAIR_BIN:-}" ]; then',
    '  exec node "$AREACHAIR_BIN" roundtable "$@" --room "$ROOM_DIR"',
    'else',
    '  exec areachair roundtable "$@" --room "$ROOM_DIR"',
    'fi',
    '',
  ].join('\n');
}

function synthesizeBallotFromEntry(entry, seatId, round, venueSpec, dossierSha256) {
  if (entry?.ballot && validateBallotShape(entry.ballot).ok) {
    return entry.ballot;
  }
  const score = Number.isInteger(entry?.overallScore) ? entry.overallScore : -1;
  const confidence = Number.isInteger(entry?.confidence) ? entry.confidence : 4;
  const flipIf = typeof entry?.flipIf === 'string' && entry.flipIf.trim().length >= 8
    ? entry.flipIf.trim()
    : 'Provide quantitative evidence anchored to the manuscript sections.';
  const defaultDim = score >= 1 ? 2 : 1;
  const dimensions = {};
  for (const dim of REQUIRED_DIMENSIONS) {
    dimensions[dim] = defaultDim;
  }
  const findings = [];
  if (score <= -2) {
    findings.push({
      id: 'F1',
      severity: score === -3 ? 'P0' : 'P1',
      category: 'soundness',
      evidenceAnchor: '[SEC:1]',
      summary: 'Substantive unresolved weakness flagged during embedded roundtable review.',
      remediation: flipIf,
      resolved: false,
    });
  }
  return {
    schemaVersion: SCHEMA_VERSION,
    seatId,
    roleTitle: seatId,
    round,
    blindIsolated: true,
    model: 'embedded/agent',
    dossierSha256: dossierSha256 || '0'.repeat(64),
    venueNative: {
      venueId: venueSpec?.id || 'generic-cs',
      primaryRating: Math.max(1, Math.min(6, Math.round((score + 4) * 0.85))),
      subscores: {},
      confidence,
      sections: {
        Summary: typeof entry?.body === 'string' ? entry.body.slice(0, 400) : '',
      },
    },
    mathGateBallot: {
      overallScore: score,
      confidence,
      dimensions,
      findings,
      flipIf,
    },
  };
}

function buildFinalBallotsForGate(state, venueSpec) {
  const ballots = [];
  for (const seatId of state.seats) {
    const r3 = state.r3Ballots[seatId];
    const r1 = state.r1Ballots[seatId];
    if (r3) {
      ballots.push(synthesizeBallotFromEntry(r3, seatId, 'r3_rescore', venueSpec, state.dossierSha256));
    } else if (r1) {
      ballots.push(synthesizeBallotFromEntry(r1, seatId, 'r1_blind', venueSpec, state.dossierSha256));
    }
  }
  return ballots;
}

export function initEmbeddedRoom({ roomDir, dossier, venueSpec, seats, roomId } = {}) {
  assertValidRoomPath(roomDir);

  const normalizedSeats = normalizeSeatsList(seats);
  if (normalizedSeats.length === 0) {
    throw new Error('At least one valid seat identifier is required to initialize an embedded room.');
  }

  const activeVenue = venueSpec || {
    id: 'generic-cs',
    name: 'CS CORE A*',
    subfield: 'ai-ml',
    reviewForm: {
      primaryRating: { scale: [1, 2, 3, 4, 5, 6] },
      decisionTiers: ['Accept', 'Borderline', 'Reject'],
    },
  };
  const safeVenueSlug = String(activeVenue.id || 'venue').replace(/[^a-zA-Z0-9_-]/g, '-');
  const activeRoomId = typeof roomId === 'string' && roomId.trim().length > 0
    ? roomId.trim()
    : `ac-${safeVenueSlug}-${randomBytes(3).toString('hex')}`;

  ensureDirSafe(roomDir);
  const seatsDir = resolveSafeSubpath(roomDir, 'seats');
  ensureDirSafe(seatsDir);

  const tokens = createSafeMap();
  const tokenHashes = createSafeMap();
  const createdFiles = [];

  const allParticipants = [
    ...normalizedSeats,
    { id: 'area-chair', roleTitle: 'Area Chair' },
  ];

  for (const participant of allParticipants) {
    const token = randomBytes(18).toString('hex');
    tokens[participant.id] = token;
    tokenHashes[participant.id] = sha256Hex(token);

    const seatSubdir = resolveSafeSubpath(roomDir, `seats/${participant.id}`);
    ensureDirSafe(seatSubdir);

    const joinPath = resolveSafeSubpath(roomDir, `seats/${participant.id}/JOIN.md`);
    const joinContent = buildSeatJoinMarkdown({
      roomId: activeRoomId,
      venueSpec: activeVenue,
      seat: participant,
      token,
      allSeats: normalizedSeats,
    });
    writeFileAtomicNoDelete(joinPath, joinContent);
    createdFiles.push(joinPath);
  }

  const dossierPath = resolveSafeSubpath(roomDir, 'dossier.json');
  const safeDossier = redactObject(dossier || {
    dossierSha256: sha256Hex(activeRoomId),
    envelopeHash16: sha256Hex(activeRoomId).slice(0, 16),
    envelopedText: '',
    incompletePackage: true,
  });
  writeFileAtomicNoDelete(dossierPath, `${JSON.stringify(safeDossier, null, 2)}\n`);
  createdFiles.push(dossierPath);

  const venuePath = resolveSafeSubpath(roomDir, 'venue.json');
  writeFileAtomicNoDelete(venuePath, `${JSON.stringify(redactObject(activeVenue), null, 2)}\n`);
  createdFiles.push(venuePath);

  const tokensPath = resolveSafeSubpath(roomDir, 'tokens.json');
  writeFileAtomicNoDelete(tokensPath, `${JSON.stringify(tokenHashes, null, 2)}\n`);
  createdFiles.push(tokensPath);

  const initialEvent = {
    seq: 1,
    ts: new Date().toISOString(),
    type: 'room_created',
    roomId: activeRoomId,
    venueId: activeVenue.id,
    dossierSha256: safeDossier.dossierSha256 || null,
    phase: 'r1_blind',
    seats: normalizedSeats.map((s) => s.id),
  };

  const eventsPath = resolveSafeSubpath(roomDir, 'events.jsonl');
  writeFileAtomicNoDelete(eventsPath, `${JSON.stringify(initialEvent)}\n`);
  createdFiles.push(eventsPath);

  const initialState = reduceRoomEvents([initialEvent]);
  const statePath = resolveSafeSubpath(roomDir, 'state.json');
  writeFileAtomicNoDelete(statePath, `${JSON.stringify(initialState, null, 2)}\n`);
  createdFiles.push(statePath);

  const cmdPath = resolveSafeSubpath(roomDir, 'room.cmd');
  writeFileAtomicNoDelete(cmdPath, buildRoomCmdScript());
  createdFiles.push(cmdPath);

  const shPath = resolveSafeSubpath(roomDir, 'room.sh');
  writeFileAtomicNoDelete(shPath, buildRoomShScript());
  createdFiles.push(shPath);

  return {
    schemaVersion: SCHEMA_VERSION,
    roomId: activeRoomId,
    roomDir,
    venueId: activeVenue.id,
    seats: normalizedSeats.map((s) => s.id),
    tokens,
    files: createdFiles,
  };
}

export function readRoomStatus(roomDir, seatId = null) {
  assertValidRoomPath(roomDir);
  if (seatId !== null && seatId !== undefined && !isValidSeatId(seatId)) {
    throw new Error(`Invalid seatId "${seatId}".`);
  }

  const eventsPath = resolveSafeSubpath(roomDir, 'events.jsonl');
  const events = readJsonlSafe(eventsPath);
  const fullState = reduceRoomEvents(events);
  const view = seatId ? maskStateForSeat(fullState, seatId) : fullState;

  return {
    schemaVersion: SCHEMA_VERSION,
    roomId: view.roomId,
    venueId: view.venueId,
    phase: view.phase,
    r1Sealed: view.r1Sealed,
    r1SealSha256: view.r1SealSha256,
    blindMasked: Boolean(view.blindMasked),
    maskedForSeat: seatId ?? null,
    state: view,
  };
}

function prototypeSafeReviver(key, value) {
  if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
    return undefined;
  }
  return value;
}

export function submitSeatTurn({ roomDir, seatId, token = null, body, requireToken = true } = {}) {
  assertValidRoomPath(roomDir);
  if (!isValidSeatId(seatId)) {
    return { ok: false, error: 'INVALID_SEAT_ID', message: 'seatId must be a valid identifier.' };
  }
  if (typeof body !== 'string' || body.trim().length === 0) {
    return { ok: false, error: 'EMPTY_BODY', message: 'Submission body must be a non-empty string.' };
  }

  const lockPath = resolveSafeSubpath(roomDir, 'room.lock');
  const eventsPath = resolveSafeSubpath(roomDir, 'events.jsonl');
  const statePath = resolveSafeSubpath(roomDir, 'state.json');
  const tokensPath = resolveSafeSubpath(roomDir, 'tokens.json');

  return withFileLock(lockPath, () => {
    const events = readJsonlSafe(eventsPath);
    if (!Array.isArray(events) || events.length === 0) {
      return { ok: false, error: 'ROOM_NOT_INITIALIZED', message: 'Room events.jsonl is missing or empty.' };
    }

    // Authoritative phase is NEVER taken from caller; strictly reduced from events.jsonl under lock
    const state = reduceRoomEvents(events);

    // Scoped seat token verification
    const tokenHashes = readJsonSafe(tokensPath, null);
    if (tokenHashes && typeof tokenHashes === 'object') {
      if (token !== null && token !== undefined) {
        const expected = tokenHashes[seatId];
        if (typeof expected !== 'string' || !constantTimeHexEquals(sha256Hex(String(token)), expected)) {
          return { ok: false, error: 'INVALID_SEAT_TOKEN', message: `Invalid scoped token for seat "${seatId}".` };
        }
      } else if (requireToken) {
        return { ok: false, error: 'MISSING_SEAT_TOKEN', message: `Scoped token is required for seat "${seatId}".` };
      }
    }

    // Authorization by seat membership and current authoritative phase
    if (state.phase === 'closed' || state.closed) {
      return { ok: false, error: 'ROOM_CLOSED', phase: state.phase, message: 'Room is already closed.' };
    }
    if (state.phase === 'ac_meta') {
      if (seatId !== 'area-chair') {
        return { ok: false, error: 'AC_ONLY_PHASE', phase: state.phase, message: 'Only area-chair may submit during ac_meta.' };
      }
    } else if (!state.seats.includes(seatId)) {
      return { ok: false, error: 'SEAT_NOT_REGISTERED', phase: state.phase, message: `Seat "${seatId}" is not seated in this room.` };
    }

    if (state.phase === 'r1_blind' && Object.prototype.hasOwnProperty.call(state.r1Ballots, seatId)) {
      return { ok: false, error: 'ALREADY_SUBMITTED_R1', phase: state.phase, message: `Seat "${seatId}" already submitted its blind R1 ballot.` };
    }
    if (state.phase === 'r3_rescore' && Object.prototype.hasOwnProperty.call(state.r3Ballots, seatId)) {
      return { ok: false, error: 'ALREADY_SUBMITTED_R3', phase: state.phase, message: `Seat "${seatId}" already submitted its blind R3 rescore.` };
    }
    if (state.phase === 'r2_cross_exam' && (state.r2TurnCounts[seatId] || 0) >= 2) {
      return { ok: false, error: 'R2_TURN_LIMIT_REACHED', phase: state.phase, message: `Seat "${seatId}" has reached the 2-turn Round 2 ceiling.` };
    }

    const cleanBody = redactSecrets(body);

    // Filter prior events visible to this seat for accurate QUOTE verification without leaking blind peers
    const visiblePriorEvents = state.phase === 'r1_blind'
      ? []
      : events.filter((e) => !(state.phase === 'r3_rescore' && e.phase === 'r3_rescore' && e.seatId !== seatId));

    const lint = lintSubmission(cleanBody, {
      phase: state.phase,
      seatId,
      priorEvents: visiblePriorEvents,
    });

    const nextSeq = state.lastSeq + 1;
    const now = new Date().toISOString();

    if (!lint.ok) {
      let strikesInWindow = 0;
      for (let idx = events.length - 1; idx >= 0; idx -= 1) {
        const ev = events[idx];
        if (!ev || ev.phase !== state.phase || ev.seatId !== seatId) {
          continue;
        }
        if (ev.type === 'submission') {
          break;
        }
        if (ev.type === 'gate_blocked') {
          if (ev.killCam?.forfeited === true) {
            break;
          }
          strikesInWindow += 1;
        }
      }
      const forfeited = strikesInWindow >= 1;

      const blockedEvent = {
        seq: nextSeq,
        ts: now,
        type: 'gate_blocked',
        roomId: state.roomId,
        phase: state.phase,
        seatId,
        body: cleanBody,
        directives: lint.directives,
        verifiedQuotes: lint.verifiedQuotes,
        violations: lint.violations,
        killCam: {
          blocked: true,
          gates: lint.gates,
          attemptedText: cleanBody,
          forfeited,
        },
      };

      appendJsonlSafe(eventsPath, blockedEvent);
      const updatedState = reduceRoomEvents([...events, blockedEvent]);
      writeFileAtomicNoDelete(statePath, `${JSON.stringify(updatedState, null, 2)}\n`);

      return {
        ok: false,
        blockedByAntiFluff: true,
        forfeited,
        seq: nextSeq,
        phase: state.phase,
        gates: lint.gates,
        violations: lint.violations,
      };
    }

    // Parse optional JSON ballot in blind phases
    let parsedBallot = null;
    if (cleanBody.trim().startsWith('{') && cleanBody.trim().endsWith('}')) {
      try {
        const maybe = JSON.parse(cleanBody.trim(), prototypeSafeReviver);
        if (maybe && typeof maybe === 'object' && maybe.mathGateBallot) {
          const check = validateBallotShape(maybe);
          if (!check.ok) {
            return {
              ok: false,
              error: 'INVALID_BALLOT_SHAPE',
              phase: state.phase,
              errors: check.errors,
            };
          }
          if (maybe.seatId !== seatId || maybe.round !== state.phase) {
            return {
              ok: false,
              error: 'BALLOT_IDENTITY_MISMATCH',
              phase: state.phase,
              message: `Ballot identity mismatch: expected seatId="${seatId}" and round="${state.phase}", got seatId="${maybe.seatId}" and round="${maybe.round}".`,
            };
          }
          parsedBallot = maybe;
        }
      } catch {
        // Non-JSON prose submission with directives
      }
    }

    const subEvent = {
      seq: nextSeq,
      ts: now,
      type: 'submission',
      roomId: state.roomId,
      phase: state.phase,
      seatId,
      body: cleanBody,
      directives: lint.directives,
      verifiedQuotes: lint.verifiedQuotes,
      killCam: {
        blocked: false,
        gates: [],
        forfeited: false,
      },
    };
    if (parsedBallot) {
      subEvent.ballot = parsedBallot;
    }

    appendJsonlSafe(eventsPath, subEvent);
    const updatedEvents = [...events, subEvent];
    let updatedState = reduceRoomEvents(updatedEvents);

    let r1SealedNow = false;
    let r1SealSha256 = updatedState.r1SealSha256;

    // Auto-seal r1_blind once every registered seat has submitted
    if (
      updatedState.phase === 'r1_blind'
      && !updatedState.r1Sealed
      && updatedState.seats.length > 0
      && updatedState.seats.every((s) => Object.prototype.hasOwnProperty.call(updatedState.r1Ballots, s))
    ) {
      r1SealSha256 = computeR1SealSha256(updatedState.r1Ballots, updatedState.seats);
      const sealEvent = {
        seq: updatedState.lastSeq + 1,
        ts: new Date().toISOString(),
        type: 'r1_sealed',
        roomId: updatedState.roomId,
        phase: 'r1_blind',
        sealSha256: r1SealSha256,
        seatCount: updatedState.seats.length,
      };
      appendJsonlSafe(eventsPath, sealEvent);
      updatedEvents.push(sealEvent);
      updatedState = reduceRoomEvents(updatedEvents);
      r1SealedNow = true;
    }

    // Auto-emit position_flipped when r3_rescore shifts score from r1_blind
    let positionFlip = null;
    if (updatedState.phase === 'r3_rescore') {
      const r1Entry = updatedState.r1Ballots[seatId];
      const r3Entry = updatedState.r3Ballots[seatId];
      if (
        r1Entry && r3Entry
        && Number.isInteger(r1Entry.overallScore)
        && Number.isInteger(r3Entry.overallScore)
        && r1Entry.overallScore !== r3Entry.overallScore
      ) {
        const flipReason = r3Entry.flipReason
          || parseDirectives(cleanBody).find((d) => d.tag === 'CONCEDE')?.attrs?.reason
          || 'Score updated during Round 3 blind rescore.';
        const lastR2 = updatedState.r2Turns.length > 0
          ? updatedState.r2Turns[updatedState.r2Turns.length - 1].seq
          : subEvent.seq;
        positionFlip = {
          seatId,
          fromScore: r1Entry.overallScore,
          toScore: r3Entry.overallScore,
          triggerSeq: lastR2,
          triggerReason: String(flipReason),
        };
        const flipEvent = {
          seq: updatedState.lastSeq + 1,
          ts: new Date().toISOString(),
          type: 'position_flipped',
          roomId: updatedState.roomId,
          phase: 'r3_rescore',
          seatId,
          positionFlip,
        };
        appendJsonlSafe(eventsPath, flipEvent);
        updatedEvents.push(flipEvent);
        updatedState = reduceRoomEvents(updatedEvents);
      }
    }

    writeFileAtomicNoDelete(statePath, `${JSON.stringify(updatedState, null, 2)}\n`);

    return {
      ok: true,
      seq: subEvent.seq,
      phase: updatedState.phase,
      r1Sealed: updatedState.r1Sealed,
      r1SealedNow,
      r1SealSha256,
      directives: lint.directives,
      verifiedQuotes: lint.verifiedQuotes,
      positionFlip,
    };
  });
}

export function advanceRoomPhase(roomDir) {
  assertValidRoomPath(roomDir);

  const lockPath = resolveSafeSubpath(roomDir, 'room.lock');
  const eventsPath = resolveSafeSubpath(roomDir, 'events.jsonl');
  const statePath = resolveSafeSubpath(roomDir, 'state.json');
  const venuePath = resolveSafeSubpath(roomDir, 'venue.json');
  const dossierPath = resolveSafeSubpath(roomDir, 'dossier.json');

  return withFileLock(lockPath, () => {
    const events = readJsonlSafe(eventsPath);
    if (!Array.isArray(events) || events.length === 0) {
      return { ok: false, error: 'ROOM_NOT_INITIALIZED', message: 'Room events.jsonl is missing or empty.' };
    }

    let state = reduceRoomEvents(events);
    const fromPhase = state.phase;
    const toPhase = NEXT_PHASE_MAP[fromPhase];

    if (!toPhase) {
      return { ok: false, error: 'ALREADY_CLOSED', fromPhase, toPhase: null, message: 'Room is already closed.' };
    }

    const updatedEvents = [...events];
    let mathGate = state.mathGate;

    if (fromPhase === 'r1_blind') {
      const submittedCount = Object.getOwnPropertyNames(state.r1Ballots).length;
      if (submittedCount === 0) {
        return {
          ok: false,
          error: 'NO_R1_SUBMISSIONS',
          fromPhase,
          message: 'Cannot advance out of r1_blind before at least one seat submits a ballot.',
        };
      }
      if (!state.r1Sealed) {
        const sealSha256 = computeR1SealSha256(state.r1Ballots, state.seats);
        const sealEvent = {
          seq: state.lastSeq + 1,
          ts: new Date().toISOString(),
          type: 'r1_sealed',
          roomId: state.roomId,
          phase: 'r1_blind',
          sealSha256,
          seatCount: submittedCount,
        };
        appendJsonlSafe(eventsPath, sealEvent);
        updatedEvents.push(sealEvent);
        state = reduceRoomEvents(updatedEvents);
      }
    }

    if (toPhase === 'ac_meta') {
      const venueSpec = readJsonSafe(venuePath, {
        id: state.venueId || 'generic-cs',
        name: state.venueId || 'CS Venue',
        reviewForm: { decisionTiers: ['Accept', 'Borderline', 'Reject'] },
      });
      const dossier = readJsonSafe(dossierPath, {});
      const finalBallots = buildFinalBallotsForGate(state, venueSpec);

      mathGate = evaluateMathGate(finalBallots, venueSpec, {
        incompletePackage: Boolean(dossier?.incompletePackage),
      });

      const gateEvent = {
        seq: state.lastSeq + 1,
        ts: new Date().toISOString(),
        type: 'ac_gate_computed',
        roomId: state.roomId,
        phase: 'ac_meta',
        mathGate,
      };
      appendJsonlSafe(eventsPath, gateEvent);
      updatedEvents.push(gateEvent);
      state = reduceRoomEvents(updatedEvents);
    }

    if (toPhase === 'closed') {
      const closeEvent = {
        seq: state.lastSeq + 1,
        ts: new Date().toISOString(),
        type: 'room_closed',
        roomId: state.roomId,
        phase: 'closed',
        mathGate,
      };
      appendJsonlSafe(eventsPath, closeEvent);
      updatedEvents.push(closeEvent);
      state = reduceRoomEvents(updatedEvents);
    } else {
      const phaseEvent = {
        seq: state.lastSeq + 1,
        ts: new Date().toISOString(),
        type: 'phase_changed',
        roomId: state.roomId,
        phase: toPhase,
        fromPhase,
        toPhase,
      };
      appendJsonlSafe(eventsPath, phaseEvent);
      updatedEvents.push(phaseEvent);
      state = reduceRoomEvents(updatedEvents);
    }

    writeFileAtomicNoDelete(statePath, `${JSON.stringify(state, null, 2)}\n`);

    return {
      ok: true,
      fromPhase,
      toPhase,
      r1Sealed: state.r1Sealed,
      r1SealSha256: state.r1SealSha256,
      mathGate: toPhase === 'ac_meta' || toPhase === 'closed' ? mathGate : null,
    };
  });
}
