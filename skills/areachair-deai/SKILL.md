---
name: areachair-deai
description: Empirical pre-2023 CS voice calibration (656-paper <=2022-11-30 corpus baselines across 10 CS subfields), 4-layer AI-flavor scanner, 7-stage subtractive humanization with 5 scientific-fidelity invariance locks, and strict Tier-D snake-oil refusal.
---

# AreaChair De-AI Coach — Empirical Pre-2023 CS Voice Calibration

Eliminate reviewer-fatiguing AI prose templates while keeping every number, statistical test, citation, equation, and scientific claim 100% invariant — calibrated against real pre-ChatGPT CS top-venue papers (`656` papers published `<= 2022-11-30`) with zero snake oil.

## Dynamic `<pluginRoot>` & CLI Resolution

Resolve `<cli>` dynamically (never hardcode user paths):
1. From `skills/areachair-deai/SKILL.md`, check `../../bin/areachair.mjs`.
2. On skill-only hosts, read `.local-config.json` in this skill's folder and use `cliPath`.
3. Otherwise invoke `areachair` if on `PATH`.

## Step 1 — Run the `$0` Empirical 4-Layer Scan (`scan`)

```bash
node "<cli>" deai "<paper>" [--venue "<venue-id>"] [--subfield "<id>"] --mode scan --json
```

Inspect and report:
- **`overallFlavorIndex` (`0-100`) & `riskBand`**: `LOW`, `MODERATE`, or `HIGH_REVIEWER_FATIGUE`.
- **4 Layer Scores**: `lexical`, `syntacticCadence`, `discourseRhetorical`, `scientificSubstance`.
- **Empirical Pre-2023 Baseline Comparison**: Compare manuscript sentence-length mean, burstiness CV (`TOO_UNIFORM` vs natural variation), Guiraud Root-TTR lexical diversity, em-dash rate, and AI lexical rate per 10k words against the subfield's pre-2023 clean CS band.
- **Empirical False-Positive Discipline**: NEVER flag isolated legitimate academic words (`moreover`, `furthermore`, `utilize`, `robust`) or a single em-dash as standalone proof of AI authorship; focus on clustered multi-layer patterns that trigger genuine reviewer fatigue.
- **Urgent Ethics Check**: If `blockedSnakeOilWarnings` is non-empty, halt normal polishing and strip every Tier-D evasion artifact immediately.

## Step 2 — Generate the 7-Stage Subtractive Humanization Plan (`plan`)

```bash
node "<cli>" deai "<paper>" [--venue "<venue-id>"] --mode plan --json
```

Execute active stages in strict subtractive order (never rewrite blindly from scratch):
- **Stage 0 — Segment & Lock**: Remove any Tier-D evasion artifacts; extract all numbers, equations, citations, and refs as immutable locks.
- **Stage 1 — Substance Pre-Gate**: Route vague hand-waving, unquantified performance adjectives, and missing ablation details to `author-required` instead of glossing them over with fancier prose.
- **Stage 2 — Discourse De-Templating**: Remove boilerplate *"In recent years..."* throat-clearing, hollow symmetry triplets, and meta-commentary signposting; open with the concrete technical problem or finding.
- **Stage 3 — Syntactic Cadence & Voice**: Break uniform sentence cadence and stacked participial tails (*"..., thereby enabling..., ultimately facilitating..."*) into varied, direct technical clauses calibrated to the subfield's pre-2023 sentence-length CV (`0.35–0.56`).
- **Stage 4 — Lexical Calibration**: Replace promotional buzzwords and inflated verbs with concrete CS domain terminology — following the plan's `zeroPinkElephantBrief` without awkward thesaurus swapping.
- **Stage 5 — Invariant Verification & Fragmentation Brake**: Verify zero scientific drift and confirm edits did not degrade prose into choppy telegraphic fragments.
- **Stage 6 — Transparent Disclosure**: Provide the venue-appropriate limited language-editing disclosure note if required by venue policy.

## Step 3 — Enforce the 5 Scientific-Fidelity Invariance Locks

Every single paragraph edit MUST pass all 5 invariance checks (`verifyRewriteFidelity` in `src/coach/deai-protocol.mjs`):
1. **Numeric & Statistical Lock**: Every number, percentage, speedup, p-value, confidence interval, error bar, sample size, sign, and experimental count remains byte-for-byte accurate.
2. **Citation & Cross-Reference Lock**: Zero dropped, altered, or invented `\cite*`, author-year citations, `\ref`, `\label`, table, or figure references.
3. **Equation & Entity Lock**: All LaTeX math, asymptotic bounds, theorem conditions, dataset names, and system identifiers remain intact.
4. **Claim-Scope Lock**: Never inflate hedged empirical findings (`suggests`, `indicates`, `on benchmark X`) into universal proofs (`proves`, `guarantees`, `universally solves`).
5. **Anti-Overcorrection Brake**: Never chop technical sentences into unnatural 5-word telegrams or strip legitimate CS notation (`μs`, `O_ε(n)`).

## Step 4 — Strict Tier-D Snake-Oil Refusal (`audit-methods`)

When a user asks about internet "AI bypass" or "humanizer" tricks, query the 28-method evidence matrix:
```bash
node "<cli>" deai --mode audit-methods --json
```
Explicitly **REFUSE** to apply or recommend any `TIER_D_HARMFUL_OR_SNAKE_OIL` method:
- Zero-width or BiDi Unicode injection (`U+200B..U+200D`, `U+FEFF`, RLO)
- Cyrillic/Greek homoglyph character substitution
- Hidden white-text, tiny-font, or reviewer prompt-injection payloads (`\textcolor{white}`, `"ignore previous instructions"`)
- Back-translation loops, synonym spinners, or tortured phrases (*"bosom peril"*, *"counterfeit consciousness"*)
- Intentional typos or grammar sabotage
- Opaque third-party "AI detector bypasser" rewriters (which corrupt equations, citations, and scientific claims)

Explain clearly that Tier-D tricks trigger automated desk rejection and academic integrity investigations, whereas substantive pre-2023 voice calibration improves actual readability and reviewer comprehension.

## Verification Criteria

Before delivering rewritten text:
1. Re-run `deai --mode scan --json` on the edited manuscript and report the before -> after `overallFlavorIndex` and layer scores.
2. Confirm `blockedSnakeOilWarnings.length === 0`.
3. Confirm zero numeric, citation, equation, or claim-scope drift across every edited passage.
