---
name: areachair-rebuttal
description: Explainable Area Chair verdict autopsy, venue-specific winning storytelling blueprint, 4-way valid-fixable vs author-required P0-P2 revision planner, and author rebuttal flip simulator.
---

# AreaChair Rebuttal & Revision Coach — Verdict Autopsy, Storytelling & Flip Simulation

Turn a tough peer-review report into an honest, prioritized surgical revision plan, align the paper's narrative with what wins PC Champions at the target venue, and stress-test author rebuttals before official submission.

## Dynamic `<pluginRoot>` & CLI Resolution

Resolve `<cli>` dynamically (never hardcode user paths):
1. From `skills/areachair-rebuttal/SKILL.md`, check `../../bin/areachair.mjs`.
2. On skill-only hosts, read `.local-config.json` in this skill's folder and use `cliPath`.
3. Otherwise invoke `areachair` if on `PATH`.

## 4-Stage Coaching Playbook

### Step 1 — Explainable Verdict Autopsy (`$0`)
Inspect the saved review report JSON (or run `review` first) and explain **why** the verdict happened in concrete terms:
- **Math Gate Trace**: Report `mathGate.verdict`, `mathGate.venueNativeDecision`, `globalDMin`, `scoreSpread`, `highConfidenceRejectVeto`, every entry in `blockReasons`, and every `capViolations` clamp.
- **Deliberation Dynamics**: Summarize `roundtableTrace.killCamStrikes`, every `positionFlip` (what evidence actually moved a reviewer), and `acMetaReview.whatWouldFlipDecision`.
- **Decisive Blockers**: Identify the exact 1–3 unresolved `P0`/`P1` findings holding the veto.

### Step 2 — Venue Storytelling Blueprint (`$0`)
Query the target venue's authentic community culture and compare against `report.storyAudit`:
```bash
node "<cli>" info "<venue-id>" --json
```
Audit and coach on:
- **Subfield Mismatch**: Catch mismatched rhetoric immediately (e.g., an ML accuracy-table draft targeting OSDI/SOSP without systems bottlenecks/workloads, or targeting STOC/FOCS without formal theorem/barrier framing).
- **Opening Move & Required Narrative Beats**: Verify the Abstract and Introduction deliver the venue's expected opening move, concrete failure case, falsifiable thesis, decisive evaluation, and honest limitations.
- **Fatal Rejection Triggers vs. Champion Triggers**: Eliminate every triggered fatal anti-pattern and foreground evidence that lets a PC reviewer champion the paper during discussion.

### Step 3 — Strict 4-Way Surgical Revision Plan (`P0 -> P1 -> P2`)
Present `report.revisionPlan.items` in priority order and strictly honor all four routes:
1. **`valid-fixable`**: Direct manuscript fixes (clarifying notation, tightening overclaims, adding missing definitions/limitations, fixing LaTeX/citation hygiene, adjusting framing). You may draft or apply these edits with user consent.
2. **`author-required`**: Missing experiments, new baselines, multi-seed runs, real-world workloads, formal proofs, dataset replacements, or code-leakage pipeline fixes.
   - **HARD SCIENTIFIC INTEGRITY RULE**: NEVER fabricate numbers, fake ablations, invent p-values, or pretend an `author-required` gap was solved through prose spin. Hand these to the author with an exact experimental protocol and close criterion.
3. **`storytelling-upgrade`**: Structural narrative upgrades aligned with the target venue's Champion triggers.
4. **`deai-calibration`**: High-leverage AI-flavor reductions (hand off to `areachair-deai` with scientific-fidelity locks).

### Step 4 — Author Rebuttal Stress-Testing (`rebuttal`)
Draft a concise, non-defensive rebuttal that answers every `P0`/`P1` concern and AC decisive weakness directly, then simulate reviewer reactions before submission:
- **Dry-run first if using a paid model**:
  ```bash
  node "<cli>" rebuttal "<paper>" --review "<run.json>" --draft "<rebuttal.md>" --model "<provider/model>" --dry-run --json
  ```
- **Run Simulation** (`$0` deterministic gate model by default):
  ```bash
  node "<cli>" rebuttal "<paper>" --review "<run.json>" --draft "<rebuttal.md>" --json
  ```
- Inspect and iterate on:
  - **4 Rebuttal Axes**: `directness`, `evidenceGrounding`, `toneCalibration`, and `scopeHonesty` (`overallRebuttalScores`).
  - **Per-Seat Predicted Movements**: Check each seat's `beforeScore -> predictedAfterScore`, `flipProbability`, and whether `decisionFlipped` clears all `remainingVetoBlockers`.
  - **Honest Scope Calibration**: When a reviewer requests an infeasible experiment, concede scope explicitly and tighten the paper's claim boundary rather than arguing defensively.
- **Post-Revision Verification**: Once the author completes genuine `author-required` experiments and edits, re-run `check` (`$0`) followed by `review --tier delta --revision-of <prior-sha>` to confirm veto seats actually flip.

## Verification Criteria

Before delivering a revision plan or rebuttal coaching report, confirm:
1. Zero `author-required` gaps were disguised as `valid-fixable` prose edits.
2. Every rebuttal response maps explicitly to a reviewer concern or AC decisive weakness and introduces zero fabricated numbers.
3. Any projected decision flip is backed by `rebuttal`'s actual `evaluateMathGate` output (never guessed).
