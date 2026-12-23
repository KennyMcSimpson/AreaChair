# AreaChair Scientific Methodology & Empirical Appendix

This appendix documents the empirical corpora, statistical tests, frozen SHA-256 verification manifests, reviewer calibration models, 4-layer AI-flavor taxonomy, 28-method myth-vs-evidence audit, and deterministic mathematical gate equations underlying **AreaChair**.

---

## 1. Pre-2023 Clean CS Stylometry Corpus vs. Post-2023 Drift

### 1.1 Corpus Construction & Anti-Contamination Design

To calibrate academic writing diagnostics against genuine human computer science prose rather than subjective prompt folklore, we assembled **1,080 real, verifiable open-access CS papers** (`367,318` analyzed words) across **9 unauthenticated public scholarly archives** (`hal_open_archive`, `usenix`, `drops_lipics`, `acl_anthology`, `pmlr`, `ecva`, `rss_proceedings`, `neurips_proceedings`, `ndss`), covering **10 CS subfields** and **32 premier CORE A/A* venues**:

| Slice | Papers | Verified Date Bounds | Full-Text PDF Excerpts | Abstract Words | Excerpt Words | Source SHA-256 |
|---|---:|---|---:|---:|---:|---|
| **Clean Pre-2023 Baseline** | **656** | `2019-01-01` .. `2022-10-31` (`100% <= 2022-11-30`) | **100** (10 / subfield) | 116,384 | 107,418 | `dbfe5e213e...bd65cd3` |
| **Matched Post-2023 Comparison** | **424** | `2024-01-05` .. `2025-12-15` | **60** (6 / subfield) | 78,959 | 64,557 | `78ce0493a3...2c5d2129` |
| **Total Analyzed** | **1,080** | Strict 30-day safety buffer before ChatGPT | **160** (`2,026` paragraphs) | **195,343** | **171,975** | Verified in `data/corpus-manifest.json` |

Borderline December 2022 venues (e.g., NeurIPS 2022, EMNLP 2022) were intentionally excluded from the pre-2023 baseline. All PDF extractions normalized Unicode ligatures (`ff/fi/fl/ffi/ffl` across 148 pre-2023 and 14 post-2023 fields) and stripped publisher copyright footers to remove `pdflatex`-era confounds. **The post-2023 comparison slice is never mixed into human reference baselines** (`allowed_as_human_ground_truth: false`); it is used exclusively to measure empirical lift ratios and falsify myths.

### 1.2 Global Pre-2023 vs. Post-2023 Empirical Findings

1. **Composite LLM-Associated Marker Surge (`+58.25%` Abstracts, `+24.4%` Body)**:
   - Abstracts rose from `42.02` to `66.49` per 10,000 words (`1.582x` lift; per-document Mann-Whitney `p = 0.000001`, rank-biserial `r = +0.164`).
   - Full-text body excerpts (`Introduction`, `Method`, `Discussion`) rose from `30.63` to `38.11` per 10k (`1.244x` lift).
   - **10 out of 10 CS subfields increased** (two-sided sign test `p = 0.0020`), with steepest growth in **CV (`2.03x`: `56.96 -> 115.44`)**, **NLP (`1.89x`: `62.79 -> 118.43`)**, and **Robotics (`1.64x`: `51.50 -> 84.44`)**, and lowest drift in **SE/PL (`1.28x`)**, **Theory (`1.20x`)**, and **Security (`1.18x`)**.
2. **Negative Controls Confirm Signal Specificity**:
   - All **7 pre-existing native CS human control expressions** (`we propose/present`, `we show/prove`, `in this paper we`, `state-of-the-art`, `robust`, `extensive experiments`, `in recent years`) stayed flat or declined: **`115.14 -> 98.66` per 10k in abstracts (`-14.31%`, lift `0.857x`)** and **`31.75 -> 28.50` in excerpts (`-10.2%`, lift `0.898x`)**.
3. **Section-Level Rhetorical Architecture**:
   - Pre-2023 CS writing is strongly section-dependent: claim-to-hedge ratios drop from **`1.97`** in Abstracts to **`0.66`** in Introductions, **`0.53`** in Methods, and **`0.78`** in Discussions; within-document sentence-length burstiness CV jumps from **`0.371`** in Abstracts to **`0.500`** in body sections.
   - Post-2023 LLM editing inflated **Introduction** claim-to-hedge assertiveness by **+32%** (`0.66 -> 0.87`) while leaving **Methods** virtually untouched (`0.53 -> 0.51`).
4. **Empirical Refutation of Popular Internet Myths**:
   - *Lexical diversity myth*: Post-2023 abstracts show *higher* Root-TTR (`8.117 -> 8.330`, `p = 0.000009`) and MATTR-50 (`0.8066 -> 0.8121`, `p = 0.00356`) due to ornamental modifiers (`surpass` `14.74x`, `underscore` `8.85x`, `versatile` `4.91x`, `notably` `2.95x`, `address_this_gap` `2.74x`, `enhance` `2.60x`, `crucial` `2.29x`).
   - *Em-dash myth*: Em/en-dashes showed zero post-2023 surge in CS (`0.59 -> 0.48` per 1k abstracts, `p = 0.856`; `1.04 -> 1.05` in body prose).
   - *Banned-transition myth*: `moreover` (`5.79%`, lift `1.03x`), `furthermore` (`5.95%`, `0.92x`), `utilize` (`4.88%`, `1.04x`), `landscape` (`0.92%`, `1.03x`), and `robust` (`10.06%`, `0.91x`) are established pre-2023 human CS idioms and are gated against false positives in `src/coach/deai-scanner.mjs`.

### 1.3 Frozen Data Manifest Integrity

All five frozen JSON datasets under `data/` are pinned by exact byte length and SHA-256 hash inside `data/corpus-manifest.json` and continuously verified by `node scripts/verify-registry.mjs`:

- `data/stylometry-baselines.json` — Subfield and section-level pre-2023 vs. post-2023 metrics & Tier 1–3 lexical lifts.
- `data/openreview-calibration.json` — Real OpenReview score distributions, weakness lifts, AC override rates, and reviewer archetypes.
- `data/ai-signals-catalog.json` — 33 machine-readable 4-layer AI-paper flavor signals with linear $O(N)$ detection hints and technical false-positive exemptions.
- `data/deai-myth-vs-evidence.json` — 28 audited de-AI methods and evasion tricks stratified across Tiers A, B, C, and D.
- `data/deai-rewrite-protocol.json` — 7-stage subtractive AST-locked rewrite protocol, section calibration matrix, and anti-overcorrection guardrails.

---

## 2. Real OpenReview Peer-Review & Area Chair Calibration

### 2.1 Stratified Cohort & Anti-Bot Compliance

Direct unauthenticated API queries to OpenReview return HTTP `403 ChallengeRequiredError`. In strict adherence to ethical data collection, no challenge was bypassed; instead, our stratified corpus was collected from published, open Hugging Face scholarly archives (`nhop/OpenReview` and `smallari/openreview-iclr2024-peer-reviews-RAW`), with 1:1 scale decoding verified directly against verbatim OpenReview rating strings (e.g., ICLR `{1, 3, 5, 6, 8, 10}` and confidence `1..5` matched exactly on shared forum `BIglOUjfXX`).

- **Scale**: **143 papers** (`92` Accept, `51` Reject) across 8 conference cohorts (ICLR 2022–2024, NeurIPS 2022–2024, COLM 2024, CoRL 2024), **556 individual peer reviews** (mean `3.89`/paper), **143 Area Chair meta-reviews (100% coverage)**, and **1,345 rebuttal/discussion comments**.
- **Strata**: Accept Oral (`5`), Accept Spotlight (`8`), Clear Accept / Poster (`39`), Borderline/Split Accept (`40`), Borderline/Split Reject (`27`), Clear Reject (`24`).

### 2.2 Key Empirical Findings Encoding AreaChair's Committee & AC Rules

| Empirical Observation | Measured Value | AreaChair Architectural Rule |
|---|---|---|
| Confidence-weighted mean vs. raw mean on `66` split papers | **`72.73%`** vs. `69.70%` (`+3.03 pp`) | Primary AC gate mean uses confidence weighting (`sum(eff * conf) / sum(conf)`) |
| Explicit Area Chair score overrides across `143` papers | **`21 / 143` (`14.69%`)**: `16` accepts below mean, `5` rejects at/above mean | AC meta-review resolves splits by evidence & veto rules rather than naive score averaging |
| High-confidence reject sinking positive majority (e.g., `[6,6,6,8,3]` rejected) | Clear Reject mean confidence **`3.839/5`** vs. Accept `3.567/5`; reject reviews average **`463.3` words** (`499.4` on borderline rejects) vs. `413.7` | **High-Confidence Reject Veto**: any seat with `effectiveScore <= -2`, `confidence >= 4`, and anchored unresolved `P0`/`P1` mechanically blocks `ACCEPT` |
| Champion advocacy noted in AC meta-review (`n=22`) | **`81.82%`** acceptance (`71.43%` on splits) | Tracks `championSeats` and exposes Champion triggers per venue in `story-coach.mjs` |
| Rebuttal resolved reviewer concerns (`n=26`) | **`73.08%`** acceptance (`70.59%` on splits) | `rebuttal-sim.mjs` scores Directness, Evidence Grounding, Tone, and Scope Honesty before re-running `evaluateMathGate` |
| Weakness theme Clear Reject / Clear Accept lift | **Overclaiming `2.98x`**, **Novelty `1.99x`**, **Reproducibility `1.50x`**, **Ablations `1.23x`** (overall), **Baselines `1.11x`** | Reviewer epistemologies prioritize claim-evidence gaps, novelty delta, and reproducibility defects |
| Brief / Generic Low-Effort Reviewers (`31 / 556`) | **`5.58%`** of real reviews (`114.3` words mean, confidence `3.258/5`) | 0-LLM Anti-Fluff Kill Cam rejects vague pleasantries and unanchored critiques |

### 2.3 Six Empirical Reviewer Archetypes

1. **Baseline & Evaluation Skeptic (`36.15%`, mean `5.21/10`, `454` w)**
2. **Methodological & Theoretical Rigorist (`20.50%`, mean `5.68/10`, `491` w)**
3. **Constructive Champion / Mentor (`18.71%`, mean `7.37/10`, `349` w)**
4. **Novelty & Incrementalism Critic (`11.51%`, mean `4.21/10`, `550` w, highest confidence `3.80/5`)**
5. **Clarity & Scope Gatekeeper (`7.55%`, mean `5.81/10`, `428` w)**
6. **Brief / Generic Low-Effort Reviewer (`5.58%`, `114` w, lowest confidence `3.26/5`) — explicitly modeled as an anti-pattern blocked by the Kill Cam**

---

## 3. Four-Layer AI-Flavor Taxonomy & 28-Method Audit

Literature synthesis across Kobak et al. (*Science Advances* 2025), Liang et al. (2024a, 2024b; *Patterns* 2023), Reinhart et al. (*PNAS* 2025: `2x–5x` present participial clauses and `1.5x–2x` nominalizations in instruction-tuned LLMs), Shaib et al. (EMNLP 2024: `~76%` syntactic template reuse vs. `~35%` human), Russell, Karpinska & Iyyer (ACL 2025: 5-expert majority vote misclassified only `1/300` articles even after paraphrasing/humanizers), Lipton & Steinhardt (ICML 2018), DAMAGE (Masrour et al., 2025), SciDet-Bench (Cai et al., 2026), SilverSpeak (Creo & Pudasaini, 2024), RAID (Dugan et al., ACL 2024), and Lin (2025) yields **33 structured signals across 4 layers**:

- **Layer 1 — Lexical (`6` signals)**: Tier-1 post-2023 excess verbs/adjectives/metaphor nouns, Tier-2 stacked drift (`>= 3`/paragraph), copula-avoidance puffery, hype collocations.
- **Layer 2 — Syntactic & Cadence (`12` signals)**: Promotional participial tails, stacked nominalizations, low sentence-length burstiness, staged antithetical contrasts (`not just X, it is Y`), formulaic `While X, Y` openers, triadic lists, syntactic template recycling, reveal-colon clutter, chatty parentheticals, stacked semicolons, bold-lead bullet spam, monolithic register.
- **Layer 3 — Discourse & Rhetorical (`7` signals)**: Grandiose macro-openings, announcement throat-clearing, symmetrical topic-triad-summary paragraphs, formulaic connective scaffolds, hollow conclusions, apologetic self-sabotaging limitations, consultant fence-sitting.
- **Layer 4 — Scientific Substance (`8` signals)**: Ungrounded adjective-only motivation, chronological Wikipedia-style Related Work lists, decorative equations ("mathiness"), unanalyzed table number dumps, missing negative results/failure modes, fabricated stats/refs, vacuous ablations/weak baselines, disconnected infographic labels.

### Scientific-Fidelity Invariance Lock (`src/coach/deai-protocol.mjs`)

Every candidate rewrite is checked deterministically by `verifyRewriteFidelity(original, rewritten)` across seven lock families:
1. **Strict-Multiset Quantitative Lock**: Numbers, percentages, signed deltas (`+3.6%` vs `-3.6%`), scientific notation (`1e-4`), magnitude suffixes (`70B`), `p`-values, sample sizes (`n = 64`), and experimental counts must survive with exact multiplicity.
2. **Statistical Test Anti-Fabrication Lock**: Blocks newly invented tests (`Wilcoxon`, `Mann-Whitney`, `t-test`, `ANOVA`, `Bonferroni`, `Cohen's d`, etc.).
3. **Citation Preservation Lock**: Zero dropped or hallucinated `\cite{...}` keys or author-year citations.
4. **Equation & Anchor Lock**: Exact preservation of LaTeX math spans, `\ref`/`\label` anchors, and Table/Figure/Section cross-references.
5. **Set-Presence Entity Lock**: Technical entities, model names, and dataset names must remain present.
6. **Claim-Scope Inflation Brake**: Blocks upgrading hedged claims (`suggests`, `may`, `under tested regimes`) into universal absolutes (`conclusively proves`, `universally solves`).
7. **Tier-D Snake-Oil & Overcorrection Brake**: Rejects zero-width Unicode (`U+200B`/`U+200D`), mixed-script Cyrillic/Greek homoglyphs (while preserving legitimate math/unit glyphs like `12 μs` and `O_ε(n)`), hidden white-text/tiny-font prompt injections, tortured phrases, and telegraphic sentence-length collapse.

---

## 4. Area Chair Mathematical Gate Equations (`src/council/math-gate.mjs`)

Given $M$ voting seats ($i \in \{1, \dots, M\}$), each submitting forced stance $s_i \in \{-3, -2, -1, +1, +2, +3\}$, integer confidence $c_i \in \{1, 2, 3, 4, 5\}$, 10 orthogonal charter dimension scores $d_{i,k} \in \{0, 1, 2, 3\}$ ($k \in \{1, \dots, 10\}$), and anchored unresolved findings $F_i$:

1. **Forced Non-Zero Stance Validation**:
   $$s_i \in \{-3, -2, -1, +1, +2, +3\} \quad (\text{any } s_i = 0 \text{ or hedged token forces } \texttt{PARTIAL\_HALTED})$$

2. **Severity Score Cap (Anti-Soft-Verdict Clamping)**:
   $$e_i = \begin{cases} \min(s_i, -3) & \text{if seat } i \text{ has unresolved } P_0 \\ \min(s_i, -1) & \text{if seat } i \text{ has unresolved } P_1 \\ \min(s_i, +1) & \text{if seat } i \text{ has unresolved } P_2 \\ s_i & \text{otherwise} \end{cases}$$
   Free-text prose is additionally checked with `parseSeverityTagsSafe()`, which ignores decimal p-values (`p0.05`), GPU models (`P100 GPU`), study participants (`participant P1`), and negated statements (`no P0 issues`).

3. **Global Weakest-Link Charter Floor**:
   $$D_{\min} = \min_{i \in \{1..M\},\; k \in \{1..10\}} d_{i,k}$$
   Unconditional `ACCEPT` strictly requires $D_{\min} \ge 1$.

4. **Confidence-Weighted Effective Mean & Divergence Spread**:
   $$\bar{e}_w = \frac{\sum_{i=1}^M c_i e_i}{\sum_{i=1}^M c_i}, \qquad \Delta = \max_i e_i - \min_i e_i$$
   If $\Delta \ge 4$, AC divergence arbitration is automatically flagged (`arbitrationTriggered = true`).

5. **High-Confidence Reject Veto**:
   $$\text{Veto} = \exists i : \left(e_i \le -2\right) \land \left(c_i \ge 4\right) \land \left(\text{anchored unresolved } P_0 \text{ or } P_1 \text{ on seat } i\right)$$
   When $\text{Veto} = \text{true}$, `ACCEPT` is mechanically unreachable.

6. **Binomial Rubber-Stamp Health Detector**:
   Under null minimum rejection rate $p_0 = 0.20$ at significance $\alpha = 0.05$:
   $$N_{\min} = \left\lceil \frac{\ln(\alpha)}{\ln(1 - p_0)} \right\rceil = \left\lceil \frac{\ln(0.05)}{\ln(0.80)} \right\rceil = 14$$
   - If total adjudications $N < 14$ with $0$ rejections: status is honestly **`UNDETERMINED`** (insufficient statistical power).
   - If trailing consecutive non-rejections $\ge 14$ (exact tail $p = 0.8^{14} = 0.04398 < 0.05$): status fires **`RUBBER_STAMP_ALERT`**.
