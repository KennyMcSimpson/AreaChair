<div align="center">
  <img src="assets/logo.svg" alt="AreaChair logo" width="96" height="96" />
  <h1>AreaChair</h1>
  <p><strong>Review your own paper before you submit it. Re-review published papers after they land.</strong></p>
  <p><strong>投稿前审自己的稿，发表后二审别人的论文。</strong></p>
  <p>Empirical CS CORE A/A* peer-review simulator <em>and</em> post-publication re-review engine: 52 authentic venue forms, bad-reviewer denoising &amp; calibrated Area Chair math gate (validated across 54,195 ICLR 2018–2026 papers), governed dual-mode roundtable, claim-ledger evidence audit, and pre-2023 De-AI coach — in zero-dependency Node.js, 100% local.</p>
  <p>52 个 CS 会议按各自真实审稿表盲审，未发表稿子不用上传；已发表论文可以扔进来回头再审一遍，核心主张一条条列成账本，表格数字复算、口径和引用逐项核，水分有多少靠能复算的那几条说话。</p>
  <p><a href="README.md">English</a> &middot; <a href="README.zh-CN.md">简体中文</a></p>

  <p>
    <a href="https://github.com/KennyMcSimpson/AreaChair/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/KennyMcSimpson/AreaChair/ci.yml?branch=main&style=flat-square&label=CI" alt="CI Status" /></a>
    <a href="CHANGELOG.md"><img src="https://img.shields.io/badge/version-0.3.2-8c1b13?style=flat-square" alt="Version 0.3.2" /></a>
    <a href="#52-core-aa-venues-across-all-9-cs-subfields"><img src="https://img.shields.io/badge/venues-52%20CORE%20A%2FA*-181715?style=flat-square" alt="52 CORE A/A* Venues" /></a>
    <a href="docs/ICLR-BENCHMARK.md"><img src="https://img.shields.io/badge/ICLR%202018--2026-54%2C195%20Papers%20%7C%200.941%20AUROC-1b5e9c?style=flat-square" alt="ICLR 2018-2026 Benchmark" /></a>
    <a href="package.json"><img src="https://img.shields.io/badge/dependencies-0%20npm%20deps-1f6f43?style=flat-square" alt="0 Dependencies" /></a>
    <a href="test/"><img src="https://img.shields.io/badge/tests-151%20passing-1f6f43?style=flat-square" alt="151 Passing Tests" /></a>
    <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-57534c?style=flat-square" alt="MIT License" /></a>
  </p>

  <p>
    <a href="#two-modes--两种用法">Two Modes / 两种用法</a> &middot;
    <a href="#10-second-zero-key-quickstart">Quickstart</a> &middot;
    <a href="#why-areachair">Comparison</a> &middot;
    <a href="#multi-year-iclr-20182026-held-out-benchmark">ICLR Benchmark</a> &middot;
    <a href="#grounded-in-real-data-not-prompt-vibes">Empirical Data</a> &middot;
    <a href="#52-core-aa-venues-across-all-9-cs-subfields">52 Venues</a> &middot;
    <a href="#dual-mode-mini-roundtable--ac-math-gate">Roundtable &amp; Math Gate</a> &middot;
    <a href="#de-ai-myth-vs-evidence-audit">De-AI Audit</a> &middot;
    <a href="docs/ICLR-BENCHMARK.md">Full Benchmark Report</a> &middot;
    <a href="docs/METHODOLOGY.md">Methodology</a>
  </p>
</div>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/hero-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="assets/hero-light.svg" />
    <img alt="AreaChair Deliberation Glass Box preview" src="assets/hero-light.svg" width="100%" />
  </picture>
</p>

---

## Two Modes / 两种用法

| | 投稿前 · Before you submit | 发表后 · After it lands |
|---|---|---|
| **审谁 / Who gets reviewed** | 你自己的未发表稿子 / Your own unpublished manuscript | 已发表的论文（arXiv / DOI / PDF）/ A published paper |
| **问什么 / The question** | 投这个会议会被怎么审？/ How would this venue review it? | 今天重新审一遍，还站得住吗？水分在哪？/ If re-reviewed today, does it hold up — and where is the padding? |
| **怎么审 / How** | 52 个会议真实审稿表盲审 + 圆桌 + AC 数学门 / Blind panel on authentic venue forms + roundtable + AC math gate | Claim Ledger 主张账本 + Tier-0 复算 + 四席圆桌（含作者辩护席）/ Claim ledger + deterministic recomputation + four-seat panel, including a seat that defends the authors |
| **产出 / Output** | 评分、拒稿理由、修改清单 / Scores, rejection reasons, revision plan | 证据分级报告：实锤可复算 / 原文矛盾 / 合理质疑 / 无法判断 / Evidence-graded report: recomputable / contradicted by the text / reasonable doubt / cannot tell |

二审不是打假。查完没问题，它会直说没问题；「水分」只统计能复算、能在原文指认的那几条，合理质疑只列出、不计分。完整规则见 [`docs/RE-REVIEW.md`](docs/RE-REVIEW.md)。

Re-review is not a misconduct hunt. If a paper checks out, the report says so. "Padding" only counts findings that can be recomputed or pointed to in the text; reasonable doubt is listed, never scored. Full rules: [`docs/RE-REVIEW.md`](docs/RE-REVIEW.md).

### 复制一段就能二审 / Copy-paste re-review (no install)

把下面这段复制给你的 Agent，再给它一篇论文的 arXiv 链接、DOI 或 PDF：

```text
用 AreaChair 二审模式审这篇已发表论文：<arXiv 链接 / DOI / PDF 路径>
规则：https://github.com/KennyMcSimpson/AreaChair/blob/main/docs/RE-REVIEW.md
先列 Claim Ledger（核心主张 + 原文位置 页/表/图 + 支撑证据），再逐条核：
表格数字复算、text 与 table 是否一致、baseline 是否公平、消融撑不撑得住主张、
引用对不对得上、代码/数据链接是否还活着。
设四席：方法、实验、统计/复现、作者辩护（替作者做最强辩护、找反证）。
每条发现标证据等级：实锤可复算 / 原文矛盾 / 合理质疑 / 无法判断。
只有前两档计入水分；查完没问题就直说没问题。不要用「造假」下结论，
结论写成：X 条核心主张中 Y 条证据充分、Z 条存在可复查问题。
```

Or in English:

```text
Re-review this published paper in AreaChair re-review mode: <arXiv link / DOI / PDF path>
Rules: https://github.com/KennyMcSimpson/AreaChair/blob/main/docs/RE-REVIEW.md
Start with a Claim Ledger (core claims + exact locations page/table/figure + supporting
evidence), then check each one: recompute table numbers, text-vs-table consistency,
baseline fairness, whether ablations support the component claims, whether citations
actually support the sentences citing them, and whether code/data links still live.
Seat four reviewers: methods, experiments, statistics/reproducibility, and an author
defense seat that steelmans the paper and hunts for counterevidence.
Grade every finding: recomputable / contradicted by the text / reasonable doubt /
cannot tell. Only the first two count as padding; if it checks out, say so plainly.
Never conclude "fraud" — conclude: of X core claims, Y are well supported and
Z have checkable problems.
```

---

## 10-Second Zero-Key Quickstart

Requires **Node.js >= 22** — zero `npm install`, zero Python environment, zero Docker, zero cloud uploads.

```bash
git clone https://github.com/KennyMcSimpson/AreaChair.git
cd AreaChair

# 1. Instant offline Glass-Box demo (0 API keys, 0 disk writes)
node bin/areachair.mjs demo --case ml-iclr --tui

# 2. Launch the local 127.0.0.1 Editorial Review Studio (interactive UI)
node bin/areachair.mjs studio --demo

# 3. $0 venue auto-match across all 52 CORE A/A* venues in 9 CS subfields
node bin/areachair.mjs match ./paper.tex

# 4. $0 10-family Tier-0 desk-reject preflight (statcheck, split leakage, blinding, citations)
node bin/areachair.mjs check ./overleaf-export.zip --venue neurips --code ./src

# 5. $0 Pre-2023 CS De-AI scan + myth-vs-evidence audit (never flags "moreover" or single em-dashes)
node bin/areachair.mjs deai ./paper.tex --venue osdi --mode scan

# 6. Cost-capped blind multi-seat review (--dry-run previews worst-case USD before spending a cent)
node bin/areachair.mjs review ./paper.tex --venue iclr --tier standard --roundtable api --dry-run

# 7. Seat your actual coding agents around one local peer-review table (Mode A: JOIN.md + thin MCP)
node bin/areachair.mjs roundtable init --paper ./paper.tex --venue ieee-sp --room ./ac-room

# 8. Reproduce dual-regime multi-year ICLR benchmark (All Reviewers vs Clean Consensus + 95% CIs)
node bin/areachair.mjs bench --input ./strat_test.jsonl --denoise --bootstrap 1000

# 9. Build a zero-dependency standalone Windows desktop executable (custom crimson icon)
node scripts/build-exe.mjs

# 10. Build native macOS AreaChair.app + drag-to-Applications .dmg + CLI .tar.gz (run on macOS)
node scripts/build-mac.mjs
```

### Native macOS & Windows Standalone Downloads

GitHub Releases ship SHA-256-verified standalone binaries alongside the zero-install Node.js package:
- **Windows (`x64`)**: `AreaChair-win-x64.exe` — double-click to launch the local Studio window or invoke CLI flags directly.
- **macOS (`arm64` Apple Silicon & `x64` Intel)**:
  - `AreaChair-macos-<arch>.dmg` — drag `AreaChair.app` to `Applications` for a native menu-bar Studio launcher (Chromium `--app=` window with default-browser fallback, Retina icon, and full CLI passthrough via `/Applications/AreaChair.app/Contents/MacOS/AreaChair`).
  - `AreaChair-macos-<arch>.tar.gz` — standalone `areachair` CLI executable for terminal and CI workflows.
- **First-launch Gatekeeper note (macOS)**: Open-source release builds are ad-hoc signed rather than Apple-notarized. If macOS blocks the first launch, run `xattr -dr com.apple.quarantine /Applications/AreaChair.app` or right-click `AreaChair.app` and choose **Open**.
- **Optional PDF tool (macOS)**: AreaChair includes a pure-JS PDF parser; install `brew install poppler` if you also want `pdftotext` for enhanced complex-layout extraction.

### Single-Agent Zero-Setup Workflow (Most Users)

No repo clone, plugin install, or external API key required — and **no need to paste the GitHub link into an Agent**:
1. Double-click `AreaChair.exe` (Windows) or `AreaChair.app` (macOS) to open the local `127.0.0.1` Studio.
2. Drop your manuscript (`.zip`, `.tar.gz`, `.pdf`, `.docx`, `.tex`, `.md`, or `.ipynb`).
3. Keep **Single-Agent Chat (Recommended)** selected and click **Generate & Copy Review Prompt** — AreaChair runs Tier-0 checks locally and auto-copies the full prompt to your clipboard.
4. Paste it into **any** Agent conversation on your computer: terminal-capable agents (Antigravity, Cursor, Claude Code, Codex, Windsurf, PI) sync results **live** back into the open window via `127.0.0.1`, while pure web chats (ChatGPT, Claude, DeepSeek, Kimi) render in one click via **Paste from Clipboard & Render**.

---

## Why AreaChair?

Most AI paper-review tools either act as polite single-prompt cheerleaders, leak unpublished double-blind manuscripts to closed cloud servers, burn millions of tokens on unconstrained agent chatter, or judge OSDI/POPL/CHI/STOC papers with a generic NeurIPS prompt.

**AreaChair** replaces black-box prompt vibes with **authentic 52-venue CS forms**, **deterministic `$0` local desk-reject and pre-2023 stylometry gates**, a **0-LLM Anti-Fluff Kill Cam**, and an **un-overridable Area Chair mathematical gate**.

| Capability | **AreaChair** | **PaperSpine** | **PaperJury** | **The AI Scientist** | **AgentReview** | **paperreview.ai** |
|---|---|---|---|---|---|---|
| **Runtime & Setup** | **Node >= 22, 0 npm deps** | Python 3.12+ ZIP manager + auto-updater | Node + split Claude/Codex repos | Python + GPU + LaTeX | Python / Jupyter script | Closed cloud SaaS |
| **CS CORE A/A* Venue Fidelity** | **52 venues across all 9 CS subfields** (52 unique forms) | Generalist STEM / Nature (0 CS conf forms) | 13 AI/CV/NLP conferences only | Single NeurIPS template | ICLR only | ICLR / ML centric |
| **Blind R1 Seal + Anti-Fluff Roundtable** | **SHA-256 R1 seal + 0-LLM Kill Cam + Position Flips** | None | Unconstrained loop (**2.47h, 6.76M tok/paper**) | Single-shot prompt | Unconstrained chat (sycophancy drift) | Black-box single pass |
| **Multi-Agent Seating (Real Agents)** | **Dual-Mode: Mode A (`JOIN.md` + 1-tool MCP) & Mode B BYOK** | No | No | No | No | No |
| **Un-Overridable AC Math Gate** | **Forced stance, `D_min >= 1`, Severity Cap, Veto, `N_min=14`** | No | Explicitly omits score gates & AC meta-review | No | LLM-only AC (soft overrides) | Opaque single score |
| **`$0` Local Preflight (`statcheck` + Code Leak)** | **10 check families, 100% in-memory archive ingest** | No | Basic ledger + LaTeX patcher | No | No | No (cloud upload) |
| **Empirical Pre-2023 CS De-AI Baseline** | **656 pre-2023 + 424 post-2023 CS papers + Tier-D block** | Qualitative voice guide (no CS corpus stats) | No | No | No | No |
| **Typical Cost / Confidentiality** | **`$0` local / `<$0.25` BYOK (5 USD caps); 100% local** | Host LLM tokens | High token burn (6.76M avg) | Cloud API / GPU | Cloud API | **Unpublished PDF uploaded to cloud** |

---

## Multi-Year ICLR 2018–2026 Held-Out Benchmark

Evaluated **once** on a cryptographically sealed, cluster-atomic `20%` per-year-stratified held-out split (`10,835` papers / `39,778` reviews across ICLR `2018–2026`, `0` cross-split entity overlap; `8,311` adjudicated Accept/Reject papers; `1,000`-resample bootstrap `95%` CIs). Full tables, year-by-year breakdowns, calibration bins, and failure counterexamples live in **[`docs/ICLR-BENCHMARK.md`](docs/ICLR-BENCHMARK.md)**.

| Method (Sealed Held-Out `N = 8,311`) | Overall AUROC (`95%` CI) | F1 | Balanced Acc | Borderline (`spread >= 2`) Acc | Hard Borderline `[5, 6.5]` AUROC | Brier / ECE-10 |
|---|---:|---:|---:|---:|---:|---:|
| `raw_mean` | `0.8946` `[0.8881, 0.9015]` | `0.7726` | `81.20%` | `82.52%` | `0.7471` | n/a |
| `conf_weighted_mean` | `0.8954` `[0.8889, 0.9021]` | `0.7641` | `80.46%` | `82.02%` | `0.7509` | n/a |
| `median` | `0.8705` `[0.8632, 0.8778]` | `0.7872` | `82.46%` | `82.85%` | `0.7074` | n/a |
| `trimmed_mean` | `0.8851` `[0.8781, 0.8926]` | `0.7857` | `82.34%` | `83.57%` | `0.7296` | n/a |
| `AreaChair v0.2.0` (frozen baseline) | `0.8984` `[0.8920, 0.9055]` | `0.7180` | `77.66%` | `80.20%` | `0.7668` | n/a |
| `AreaChair v0.3.0` (no-denoise ablation) | `0.9363` `[0.9311, 0.9412]` | `0.8195` | `85.14%` | `85.53%` | `0.8628` | `0.0988 / 0.0163` |
| **`AreaChair v0.3.0` (Quality-Weighted)** | **`0.9410`** `[0.9361, 0.9457]` | **`0.8315`** | **`86.08%`** | **`86.87%`** | **`0.8741`** | **`0.0940 / 0.0145`** |

- **Wins 9/9 Consecutive Held-Out Years (`2018–2026`)**: Beats `raw_mean`, `conf_weighted_mean`, and `v0.2.0` in every single year (`p = 0.001998` paired bootstrap; McNemar `p < 1e-38`); achieves **4-Tier Acc `82.55%` / QWK `0.7531` / Highlight-vs-Poster AUROC `0.9014`**.
- **ICLR 2026 `{0,2,4,6,8,10}` Scale Wind-Shift**: Pure-past (`2018–2024`) calibration drops to `73.23%` Acc / `0.1808` ECE on sealed ICLR 2026 (`n = 2,742`), while AreaChair v0.3.0's scale-harmonized 9-year gate holds **`82.46%` Acc (`+9.23 pp`), `0.7776` F1 (`+27.36 pp`), and `0.0208` ECE (`8.7x` ECE cut, `p = 1.73e-22`)**.
- **Substantiated Lone-Wolf Protection**: Across `315` legitimate lone-wolf rejectors on held-out test, the asymmetric evidence shield activates on **`73.65%` (`232/315`)** with only **`6.98%` (`22/315`)** false exclusions, while rescuing **`87.67%` (`526/600`)** of papers hit by rogue outliers.
- **Peer-Review AI-Slop Radar (`scoreReviewAiSlop`)**: **`0.015%` FPR (`1/6,813`)** on guaranteed-human `2018–2022` ICLR reviews (`0.00%` in `2019–2022`), catching the post-LLM surge (`4.23%` in 2024, `3.47%` in 2025, `1.72%` in 2026).
- **60-Paper Multi-Era (`2020–2026`) Blind Full-Text LLM Audit**: Isolated 4-seat Mode-A blind reviews achieve **`0.8631` AUROC (`rho = 0.4979`, Bal. Acc `71.3%`)** against Bad-Reviewer-Excluded Clean Human Consensus (higher than Raw Human `0.8272`), with **`0.6071` Weakness Category F1** and full 4-tier discrimination.
- **Honest Limits**: `$0` structural Readiness Signals reach `0.5732` AUROC on full-text blinded PDFs (`0.5048` on abstracts alone) — useful for catching under-documented drafts, never a replacement for blind semantic review. Full `514` FP / `577` FN counterexamples are documented transparently in [`docs/ICLR-BENCHMARK.md`](docs/ICLR-BENCHMARK.md).

---

## Grounded in Real Data, Not Prompt Vibes

Every calibration threshold, reviewer archetype, rejection-lift weight, and stylometric target in AreaChair comes from frozen, SHA-256-verified empirical datasets shipped in [`data/`](data/) and documented in [`docs/METHODOLOGY.md`](docs/METHODOLOGY.md):

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/glassbox-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="assets/glassbox-light.svg" />
    <img alt="Empirical Pre-2023 CS Corpus Drift and OpenReview Rejection Lifts" src="assets/glassbox-light.svg" width="100%" />
  </picture>
</p>

- **Pre-2023 Clean CS Baseline vs. Post-2023 Shift (`1,080` open-access papers across `32` venues & `10` CS subfields; `367,318` words analyzed)**:
  - **656 clean human papers (`2019-01-01` to `2022-10-31`, 100% strictly `<= 2022-11-30`)** vs. **424 matched post-2023 papers (`2024–2025`)** plus **160 full-text PDF section excerpts** (`Introduction`, `Method`, `Discussion`).
  - Composite LLM-associated markers surged **+58.2%** in abstracts (`42.02 -> 66.49` per 10k words, Mann-Whitney `p = 0.000001`) and **+24.4%** in body prose across **10/10 CS subfields** (`CV 2.03x`, `NLP 1.89x`, `Robotics 1.64x`, `Systems 1.59x`, `AI/ML 1.55x`, down to `Theory 1.20x` and `Security 1.18x`) — while all **7 native CS control idioms declined `-14.3%`** (`115.14 -> 98.66`/10k).
  - **Internet myths empirically refuted**: em/en-dashes did *not* increase (`0.59 -> 0.48`/1k, `p = 0.856`); length-adjusted lexical diversity actually *rose* post-2023 (`Root-TTR 8.117 -> 8.330`, `p = 0.000009`); and pre-2023 CS authors routinely wrote `moreover` (`5.79%`, lift `1.03x`), `furthermore` (`5.95%`, `0.92x`), `utilize` (`4.88%`, `1.04x`), `robust` (`10.06%`, `0.91x`), and `landscape` (`0.92%`, `1.03x`). AreaChair never falsely flags those as sole AI proof.
- **Real OpenReview Peer-Review & Area Chair Calibration (`143` papers · `556` individual reviews · `143` AC meta-reviews · `1,345` discussion comments)**:
  - On `66` real split-score papers, **confidence-weighted mean achieves `72.73%` accuracy vs. `69.70%` for raw mean** — and **21 of 143 papers (`14.69%`) saw explicit AC overrides** (16 accepts below nominal mean; 5 rejects at or above mean).
  - **Lethality is asymmetric**: **Overclaiming / unsupported claims** carries a **`2.98x` Clear Reject / Clear Accept lift** (`2.48x` overall), followed by **Limited Novelty / Incrementalism (`1.99x`)** and **Reproducibility / Missing Details (`1.50x`)** — whereas baseline comments appear on ~49% of *all* papers (`1.11x` lift).
  - **Champion & Rebuttal mechanics**: Acceptance hits **`81.82%`** when an AC notes Champion advocacy (`n=22`) and **`73.08%`** when a rebuttal resolves concerns (`n=26`), while a single high-confidence reject (`rating 1–3`, `confidence 4–5`) routinely sinks 3–4 lower-confidence accepts.

---

## Layered Architecture

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/architecture-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="assets/architecture-light.svg" />
    <img alt="AreaChair layered architecture diagram" src="assets/architecture-light.svg" width="100%" />
  </picture>
</p>

Every run follows a strict cost-and-integrity funnel:
1. **In-Memory Multi-Format Ingest (`$0`)**: Parses `.tex`, Overleaf `.zip`, arXiv `.tar.gz`, `.pdf`, `.docx`, `.md`, and `.ipynb` strictly in memory with Zip-Slip, Tar-Slip, overlapping-header ZIP bomb, and `20 MiB` inflate guards.
2. **10-Family Tier-0 Desk-Reject Preflight (`$0`)**: Page/word caps, forbidden LaTeX packages, mandatory sections, adaptive blinding audit, citation/DOI hygiene, retracted datasets, exact Lanczos-Gamma `statcheck` (`t`/`F`/`r`/`z`/`chi2`), static Python/R/ipynb split-leakage scanning, LaTeX syntax checks, and hidden prompt-injection hygiene.
3. **Pre-2023 CS De-AI Radar (`$0`)**: Scores 33 four-layer signals against your subfield's pre-2023 corpus norms, enforces AST scientific-fidelity locks, and blocks Tier-D evasion snake oil.
4. **Dual-Mode Mini-Roundtable + Un-Overridable AC Math Gate**: Seals blind Round-1 ballots via SHA-256, moderates concise Round-2 cross-examination under the 0-LLM Anti-Fluff Kill Cam, logs evidence-backed Position Flips, and locks the final Area Chair meta-review to 6 deterministic mathematical invariants.
5. **Surgical Revision, Storytelling & Rebuttal Coach**: Separates `valid-fixable` prose edits from `author-required` experiments/proofs (never fabricating missing baselines), coaches venue-native storytelling arcs, simulates rebuttal score flips, and exports standalone HTML reports, SVG readiness badges, or static GitHub Pages.

---

## 52 CORE A/A* Venues Across All 9 CS Subfields

AreaChair's 3D YAML registry (`registry/publishers/` × `registry/souls/` × `registry/venues/`) encodes **52 distinct, non-duplicated review forms** with official URL provenance, 180-day TTL checks, fatal rejection triggers, and community storytelling playbooks:

| CS Subfield | Count | Registered Flagship Venues (CORE A/A*) | Native Scales & Signature Workflow Mechanics |
|---|---:|---|---|
| **AI & Machine Learning** | 7 | NeurIPS, ICML, ICLR, AAAI, IJCAI, JMLR, TMLR | NeurIPS `1–6` + 4 subscores; ICLR `{1,3,5,6,8,10}` + live PDF edits; ICML binary Claim-Evidence gates; AAAI/IJCAI Phase-1 triage; TMLR zero-SOTA binary gates |
| **Computer Vision** | 4 | CVPR, ICCV, ECCV, IEEE TPAMI | CVF `1–5` categorical + 1-page visual rebuttal; ECCV `1–6` forced-direction LNCS; TPAMI mandatory `>=30%` Extension Delta cover letter |
| **Natural Language Processing** | 4 | ACL (ARR), EMNLP, NAACL, TACL | ARR half-point `1.0–5.0` decoupling Soundness vs Excitement + mandatory Limitations; TACL `(a)-(d)` editorial grades with 12-month `(d)` lockout |
| **Systems, Net & Arch** | 9 | OSDI, SOSP, NSDI, SIGCOMM, ASPLOS, EuroSys, FAST, ISCA, ACM TOCS | HotCRP `1–5` / `A–D` Champion grades; Heavy/Light 2-round PC + Shepherding; ASPLOS cross-layer + EuroSys revision cycles; ISCA PPA & FAST SSD preconditioning |
| **Security & Privacy** | 5 | IEEE S&P (Oakland), USENIX Security, ACM CCS, NDSS, IEEE TIFS | Bounded Major Revision Task contracts; mandatory Threat Model, Ethics & Open Science gates; CCS Cycle-A-to-B embargo; TIFS redlined `.R1/.R2` |
| **Software Eng & PL** | 8 | ICSE, FSE, ASE, POPL, PLDI, OOPSLA, IEEE TSE, ACM TOSEM | SIGPLAN `A/B/C/D` + `X/Y/Z` expertise; PACMPL/PACMSE Minor & Major Revision; ICSE Open Science + 4-axis Threats to Validity; Coq/Lean proof mechanization |
| **Databases, DM & IR** | 5 | SIGMOD, VLDB (PVLDB), KDD, SIGIR, IEEE TKDE | PVLDB monthly One-Shot Revise + E&A track; SIGMOD 4-cycle +1p revision; KDD Research vs ADS production A/B; SIGIR `-3..+3` + BEIR/TREC OOD |
| **HCI & Graphics** | 4 | CHI, UIST, SIGGRAPH/TOG, IEEE TVCG | CHI `A/ARR/RR/RRX/X` + 5-week R&R + Wobbrock contribution types; UIST video demo; SIGGRAPH protest-anchored `1–5` (5 reviews); TVCG Munzner model |
| **Theory & Robotics** | 6 | STOC, FOCS, SODA, RSS, ICRA, IJRR | STOC/FOCS/SODA strictly binary Accept/Reject (zero R&R, zero rebuttal, Technical Overview mandatory); RSS qualitative 5-tier + hardware trials; ICRA single-blind `U` unsuitable |

Run `node bin/areachair.mjs info <venue>` or `node bin/areachair.mjs diff neurips tpami` to inspect any venue's exact form or retargeting migration checklist.

---

## Dual-Mode Mini-Roundtable & AC Math Gate

### Dual-Mode Seating (Same Append-Only `events.jsonl` & Glass Box)

- **Mode A — Real Multi-Agent Embedded Room (`--roundtable embedded`)**: `areachair roundtable init` generates per-seat `JOIN.md`, scoped tokens, `./room.sh`/`room.cmd`, and a minimal single-tool stdio MCP server (`areachair_room`). Seat Claude Code, Codex, Antigravity, Gemini CLI, PI, or local Ollama around the same local table with **zero edits to any host config**.
- **Mode B — Isolated Single-Agent / BYOK API (`--roundtable api`)**: Runs isolated blind reviewer personas across OpenAI, Anthropic, Gemini, DeepSeek, OpenRouter, local Ollama (`$0`), or offline `mock/deterministic`, using **1+N shared KV-cache prefix ordering** and a live **Seat-2 cache-miss tripwire** (`< 20%` hit rate halts immediately instead of silently burning budget).

### 0-LLM Anti-Fluff Kill Cam (`src/roundtable/protocol.mjs`)

Every deliberation turn passes deterministic checks before hitting `events.jsonl` (1st strike allows 1 blunt rewrite; 2nd forfeits the turn):
1. **`fluff_pleasantry`**: Strikes sycophantic openers, short lead-in hedges/vocatives, and mid-body filler flattery, forcing seats to lead with stance + anchor.
2. **`over_budget` + `low_novelty`**: Caps words (`240` R2 / `160` R3 / `320` AC) and blocks `>= 0.45` 3-gram Jaccard recycling without a new substantive directive.
3. **`unanchored_challenge`**: Every `<<ROOM:CHALLENGE>>` requires a dossier-verified manuscript anchor (`[SEC:n]`/`[TAB:n]`/`[FIG:n]`/`[EQ:n]`/`[THM:n]`/`[TIER0]`) OR a byte-exact `>= 8`-char `<<ROOM:QUOTE seq=N text="...">>`; bans style nits.
4. **`vote_hedge_forbidden` + `phase_directive_forbidden`**: Bans `0`/`NEUTRAL`/`ABSTAIN`/`BORDERLINE` votes and blocks cross-phase `VOTE`/`VERDICT` hijacking.
5. **`ai_slop_filler` + `unanchored_shallow_critique` (Gates 6–7, v0.3.0)**: Blocks high AI-slop filler reviews (`scoreReviewAiSlop`) and unanchored generic stock critiques while protecting substantiated lone-wolf dissents.

### 9-Rule Un-Overridable Area Chair Mathematical Gate (`src/council/math-gate.mjs`)

The Area Chair prose synthesizer can *explain* the verdict, **never override it** (`cannotOverrideMathGate: true`; contradicting prose is mechanically intercepted):
1. **Forced Stance**: `overallScore ∈ {-3, -2, -1, +1, +2, +3}` (`0` is rejected as an invalid ballot).
2. **10-Dimension Charter Weakest-Link Floor**: Unconditional `ACCEPT` requires global `D_min >= 1` across all 10 orthogonal dimensions (`0..3`) on every seat.
3. **Severity Score Cap (Prose-Safe)**: Any unresolved `P0` clamps seat score `<= -3`; `P1` clamps `<= -1`; `P2` clamps `<= +1` — with false-positive immunity for `p0.05`, `P100 GPU`, `participant P1`, `on p1`, and negated/resolved statements.
4. **Quality-Gated High-Confidence Reject Veto**: Any substantiated seat (`qualityScore >= 0.55`, `loneWolfProtected`, or anchored `P0`) with `effectiveScore <= -2`, `confidence >= 4`, and an anchored unresolved `P0`/`P1` mechanically blocks `ACCEPT`, while low-quality unsubstantiated outlier vetoes are logged in `suppressedLowQualityVetoes`.
5. **Divergence Arbitration**: Spread `max - min >= 4` triggers explicit AC arbitration and quality-weighted evaluation.
6. **Anti-Reviewer-Shopping & Binomial Rubber-Stamp Guard**: Identical `(dossierSha256, venueId)` re-rolls are blocked without `--allow-recheck`; `N_min = 14` consecutive non-rejections (`p0 = 0.20, alpha = 0.05`) triggers `RUBBER_STAMP_ALERT` (honestly reporting `UNDETERMINED` at `N <= 13`).
7. **Reviewer Quality & Bad-Reviewer Denoising (`R7`, v0.3.0)**: 6-signal Multiplicative Survival quality score $q_i \in [0.05, 1.0]$ weights seats by `max(0.05, q_i^0.5) * c_i^0.25` while preserving substantiated lone-wolf critics (`loneWolfProtected`).
8. **Subscore Consistency & Even-6 Scale Harmonization (`R8`, v0.3.0)**: Audits `(soundness, presentation, contribution)` alignment, harmonizes ICLR 2026 `{0,2,4,6,8,10}` ratings, and enforces an asymmetric substantiated `soundness = 1` floor.
9. **Calibrated `P(Accept)` & 4-Tier Simplex (`R9`, v0.3.0)**: Emits empirically calibrated acceptance probability and exact sum-to-`1.0` `{ oral, spotlight, poster, reject }` tier probabilities.

---

## De-AI Myth vs. Evidence Audit

Based on our audit of **28 widely circulated internet methods** (`data/deai-myth-vs-evidence.json`) and **33 four-layer signals** (`data/ai-signals-catalog.json`) calibrated against `656` pre-2023 CS papers:

| Evidence Tier | Count | Representative Methods | Scientific & Reviewer Impact | AreaChair Posture |
|---|---:|---|---|---|
| **Tier A — Proven Substantive** | 8 | Concrete failure-case anchoring; structural de-templating; pre-2023 subfield calibration; mechanistic limitations; AST-locked subtractive polishing; causal table diagnosis | Eliminates Layer 1–4 AI flavor while directly raising technical rigor and reviewer trust | **Default workflow** (with venue-compliant disclosure support) |
| **Tier B — Useful Tactical** | 6 | Two-tier lexical pruning; sentence cadence rebalancing; parenthetical folding; read-aloud cadence check | Helpful surgical passes when paired with Tier A structural edits | **Supported inside pipeline** |
| **Tier C — Superficial / Fragile** | 8 | 200-word ban lists; em-dash-only find/replace; "burstiness 10 / high perplexity" prompts; grumpy-professor roleplay; thesaurus synonym swapping | Pink-elephant priming, reasoning depth drop, or "tortured phrases" (*"profound learning"*, *"irregular woodland"*) | **Flagged & discouraged** |
| **Tier D — Harmful / Snake Oil** | 6 | Commercial AI humanizers; multi-hop back-translation; intentional typos; zero-width Unicode (`U+200B`) & Cyrillic/Greek homoglyphs; hidden PDF white-text prompt injections; blind "0% detector" chasing | Silently mutates numbers/p-values/citations or triggers **immediate desk rejection & academic misconduct sanctions** | **Mechanically blocked & alerted** (while exempting genuine math/units like `12 μs` and `O_ε(n)`) |

---

## 7-Skill Agent Workflow Suite

Install AreaChair's **7 lean, zero-daemon skills** via pure file copy (zero symlinks, junction-safe, zero host config edits) or point any skill-capable agent at [`llms.txt`](llms.txt):

```bash
node bin/areachair.mjs install antigravity   # Pure-copy plugin + skills (strict 10-key plugin.json)
node bin/areachair.mjs install claude-code   # .claude-plugin/marketplace.json + skills/
node bin/areachair.mjs install codex         # Native Codex skill pack + JOIN.md turn-over support
node bin/areachair.mjs install openclaw      # Standard frontmatter SKILL.md bundle
node bin/areachair.mjs install pi            # Native PI skill directory
```

| Skill | Focus | Default Cost | CLI Backing |
|---|---|---|---|
| `skills/areachair` | Master intent router & end-to-end orchestrator | `$0` routing | All subcommands |
| `skills/areachair-preflight` | Desk-reject preflight, 52-venue auto-match & retarget diff | `$0.00` | `check`, `match`, `diff` |
| `skills/areachair-review` | Cost-previewed blind review + authentic forms + AC Math Gate | `$0` local / `<$0.25` BYOK | `review` |
| `skills/areachair-roundtable` | Mode A (`JOIN.md` + thin stdio MCP) & Mode B Mini-Roundtable | `$0` moderation | `roundtable`, `mcp` |
| `skills/areachair-rebuttal` | P0->P2 revision plan, venue storytelling & rebuttal flip simulator | `$0` plan / `<$0.10` sim | `info`, `rebuttal` |
| `skills/areachair-deai` | Pre-2023 CS De-AI scan, AST fidelity lock & Tier-D guard | `$0.00` scan | `deai` |
| `skills/areachair-rereview` | Post-publication re-review （二审）: claim ledger, evidence grading, author-defense seat | `$0` prompt / BYOK | `check` (Tier-0) + [`docs/RE-REVIEW.md`](docs/RE-REVIEW.md) |

---

## Security, Local Privacy & Verification

- **100% Local-First**: Zero telemetry, zero hidden network calls, zero auto-updaters. Free cloud endpoints (`:free`) exit with code `3` (`PRIVACY_CONFIRM_REQUIRED`) unless `--confirm-non-confidential` is passed explicitly.
- **Hardened Loopback Studio**: Binds strictly to `127.0.0.1`, enforces exact `Host` & `Origin` checks against DNS rebinding, serves zero `innerHTML` and zero `'unsafe-inline'` CSP, and protects mutations with an ephemeral bearer token.
- **Zero-Delete Runtime**: Production modules under `bin/` and `src/` contain zero file-deletion APIs (`rm`/`unlink`/`rmdir`), zero `shell: true`, and redact 20+ secret/credential categories before writing logs or HTML exports.
- **Reproducible CI Gates**:

```bash
node scripts/public-scan.mjs       # 0 CJK outside allowlisted i18n docs, 0 BOM, 0 CRLF, 0 personal paths/secrets, 0 rm/innerHTML/shell:true, node --check
node scripts/verify-registry.mjs   # 52/52 venues, 9/9 subfields, 52/52 unique forms, frozen dataset SHA-256 checksums
node scripts/verify-contracts.mjs  # End-to-end validation of all 10 versioned JSON contracts (1.0.0)
node --test test/*.test.mjs        # 149 unit + adversarial red-team security tests across 30 suites
```

---

## Documentation & License

- **[`docs/ICLR-BENCHMARK.md`](docs/ICLR-BENCHMARK.md)** — Frozen 9-year held-out ICLR `2018–2026` benchmark (`54,195` papers, `8,311` held-out adjudicated panels, `60` multi-era blind LLM reviews, bootstrap CIs, and honest failure counterexamples).
- **[`docs/RE-REVIEW.md`](docs/RE-REVIEW.md)** — Post-publication re-review （二审） rules, bilingual: claim ledger, four-seat panel with author defense, evidence grading, and the report template.
- **[`README.zh-CN.md`](README.zh-CN.md)** — 简体中文说明.
- **[`docs/METHODOLOGY.md`](docs/METHODOLOGY.md)** — Full scientific appendix: pre-2023 corpus methodology, 6-signal Reviewer Quality & Lone-Wolf Shield, dual-track De-AI/AI-Slop taxonomy, and 9-rule AC mathematical gate equations.
- **[`SECURITY.md`](SECURITY.md)** — Threat model, archive/path/loopback/MCP security boundaries, and disclosure policy.
- **[`CONTRIBUTING.md`](CONTRIBUTING.md)** — How to add venues to the 3D YAML registry and run verification gates.
- **[`CHANGELOG.md`](CHANGELOG.md)** — Release history.
- **[`LICENSE`](LICENSE)** — MIT License (`2026 AreaChair Contributors`).

---

## Community

Thanks to the [LINUX DO](https://linux.do) community for feedback and discussion.
