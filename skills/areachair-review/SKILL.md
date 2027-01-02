---
name: areachair-review
description: Blind multi-seat CS CORE A/A* peer review using authentic per-venue review forms and an un-overridable Area Chair mathematical gate. Supports $0 local Ollama, budget-capped BYOK API (mandatory --dry-run first), and zero-key isolated host subagent seats.
---

# AreaChair Review — Blind Multi-Seat Panel & Un-Overridable AC Math Gate

Simulate an authentic CS CORE A/A* program committee review with cryptographically sealed Round-1 blind ballots, optional Mini-Roundtable cross-examination, and a deterministic Area Chair mathematical gate that no reviewer or LLM prose can override.

## Dynamic `<pluginRoot>` & CLI Resolution

Resolve `<cli>` dynamically (never hardcode user paths):
1. From `skills/areachair-review/SKILL.md`, check `../../bin/areachair.mjs`.
2. On skill-only hosts, read `.local-config.json` in this skill's folder and use `cliPath`.
3. Otherwise invoke `areachair` if on `PATH`.

## Pre-Flight Gate (Mandatory)

0. **Verbatim Raw-File Rule**: ALWAYS pass the user's original `.pdf`, `.tex`, `.zip`, `.tar.gz`, or `.docx` verbatim to AreaChair (`check`/`review` CLI path, or `POST /api/host-packet` using `contentBase64` + original `filename`). NEVER hand-summarize or compress appendices/tables into a shorter Markdown proxy before generating the blind dossier.
1. Run `$0` Tier-0 preflight first (`node "<cli>" check "<paper>" --venue "<id>" --json`).
2. If `earlyExitHold: true` (`BLOCKER_HOLD`), stop and present blockers. Only pass `--force-past-tier0` if the user explicitly instructs you to review despite desk-reject blockers.
3. Inspect the authentic venue form and culture (`node "<cli>" info "<id>" --json`) so your summary speaks the exact native rating scale (e.g., NeurIPS `1-6`, ICLR `{1,3,5,6,8,10}`, OSDI `1-5`, ACL ARR `1.0-5.0`, CHI `A/ARR/RR/RRX/X`).

## Choose the Right Execution Lane

### Lane 1 — Budget-Capped BYOK API or `$0` Local Ollama (`review`)
- **Step 1 (MANDATORY `--dry-run` before any paid API call)**:
  ```bash
  node "<cli>" review "<paper>" --venue "<id>" --tier standard --roundtable api --model "<provider/model>" --max-budget-usd 0.35 --dry-run --json
  ```
  Show the user: seat roster, `maxCallsDag`, `worstCaseCapUsd`, Tier-0 status, and De-AI risk band. Wait for explicit approval before executing a paid run.
- **Step 2 (Live Run)**:
  Remove `--dry-run`. Set `--max-budget-usd` and `--daily-cap-usd`.
  - For `$0` local inference, use `--model ollama/<installed-model>` (verify via `doctor --json`).
  - For offline pipeline dry testing, use `--model mock/deterministic`.
  - **Privacy Circuit Breaker**: Never pass `--confirm-non-confidential` on `:free` cloud endpoints for unpublished manuscripts unless the user explicitly accepts data-retention risk.
  - Optional deliverables: `--html "<report.html>" --badge "<badge.svg>"`.
- **Step 3 (Post-Revision Delta Recheck)**:
  After genuine manuscript edits, save cost by waking only prior veto/critical seats:
  ```bash
  node "<cli>" review "<revised-paper>" --venue "<id>" --tier delta --revision-of "<prior-dossier-sha256>" --json
  ```

### Lane 2 — Zero-Key Single-Agent Isolated Subagent Panel (`$0` API Keys)
When the user has NO external API key and NO local Ollama, run an authentic blind panel using your host's isolated subagents backed by AreaChair's deterministic room ledger & math gate:

1. Initialize an isolated embedded room (never under Windows `%LOCALAPPDATA%`):
   ```bash
   node "<cli>" review "<paper>" --venue "<id>" --tier standard --roundtable embedded --room "<safe-room-dir>" --json
   ```
2. Spawn one **isolated read-only subagent per seat** listed in `room.seats` (`r1_blind` phase):
   - Give each subagent ONLY its own `seats/<seat>/JOIN.md`, `venue.json`, and `dossier.json` (wrapped in `<<<DOSSIER ...>>>`).
   - **STRICT BLIND ISOLATION**: Never leak another seat's draft, score, or commentary into a subagent's prompt during `r1_blind`.
   - Have each seat submit its Contract 5 `BlindSeatBallot` JSON via `roundtable submit --room "<dir>" --seat "<id>" --token "<token>" --file "<ballot.json>"`.
3. Once all seats seal (`r1Sealed: true` with `r1SealSha256`), either advance through `r2_cross_exam` and `r3_rescore` (via `areachair-roundtable`) OR advance directly to `ac_meta`:
   ```bash
   node "<cli>" roundtable advance --room "<safe-room-dir>" --json
   ```
   Entering `ac_meta` runs `evaluateMathGate` deterministically and records `ac_gate_computed` in `events.jsonl`.
4. Read the final gate from `roundtable replay --room "<safe-room-dir>" --json` and write the Area Chair meta-review strictly bound by `mathGate.verdict`.

## The 6 Un-Overridable AC Mathematical Gate Invariants

Always explain the exact gate mechanics transparently — never mask or override them:
1. **Forced Stance**: `overallScore` MUST be in `{-3, -2, -1, +1, +2, +3}`. Neutral `0` is rejected.
2. **10-Dimension Weakest-Link Floor**: Every seat scores 10 orthogonal dimensions (`0..3`); unconditional `ACCEPT` requires global `D_min >= 1`.
3. **Severity Score Cap**: Any unresolved anchored `P0` clamps seat score `<= -3`; `P1` clamps `<= -1`; `P2` clamps `<= +1`.
4. **High-Confidence Reject Veto**: Any seat with `effectiveScore <= -2` AND `confidence >= 4` holding an anchored unresolved `P0`/`P1` mechanically blocks `ACCEPT`.
5. **Divergence Arbitration**: Spread `max - min >= 4` forces explicit AC disagreement resolution (and R2 cross-exam when enabled).
6. **Anti-Reviewer-Shopping & Rubber-Stamp Health**: Duplicate `(dossierSha256, venueId)` rerolls halt with exit code `3` unless `--allow-recheck` is explicit; `N_min = 14` trailing consecutive non-rejections raises `RUBBER_STAMP_ALERT` (`< 14` honestly reports `UNDETERMINED`).

## Verification Criteria

Before presenting a review report, confirm:
1. Every reported exit code is handled accurately (`0` accept/minor/dry-run, `1` tier0-hold/reject/major, `3` budget/shopping/privacy halt).
2. Both `mathGate.verdict` AND `mathGate.venueNativeDecision` are shown verbatim with all `blockReasons` and `capViolations`.
3. Every `P0`/`P1` finding includes its manuscript anchor and distinguishes `valid-fixable` vs `author-required` work.
