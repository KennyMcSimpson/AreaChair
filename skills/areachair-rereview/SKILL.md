---
name: areachair-rereview
description: Post-publication re-review （二审） of a published paper (arXiv/DOI/PDF) — claim ledger, deterministic recomputation, four-seat panel with a mandatory author-defense seat, and evidence-graded verdict. Never concludes fraud; padding counts only recomputable or text-contradicted findings.
---

# AreaChair Re-Review — 已发表论文二审

Review your own paper before you submit it. Re-review published papers after they land.
投稿前审自己的稿，发表后二审别人的论文。

Full bilingual rules: `docs/RE-REVIEW.md` in the AreaChair repo
(https://github.com/KennyMcSimpson/AreaChair/blob/main/docs/RE-REVIEW.md).
This skill is the executable summary; when in doubt, the doc wins.

## Input

One published paper: arXiv link/ID, DOI, or a local PDF/tex/markdown file.
If the full text cannot be obtained, say so up front and grade affected claims
`cannot tell` — never silently fold unread material into a finding.

## Procedure

### 1. Claim Ledger first

Extract the core claims before judging anything:

| # | Claim | Location (page/table/figure) | Supporting evidence |
|---|---|---|---|

Every finding later must attach to a ledger row. Findings that attach to no
claim are commentary, not re-review.

### 2. Deterministic checks ($0, before any opinion)

If the AreaChair CLI is available, run Tier-0 first:
`node "<cli>" check "<paper>" --venue "<id>" --json`
(resolve `<cli>` as in `skills/areachair-review/SKILL.md`).

Regardless of CLI availability, recompute by hand/script:
- Table arithmetic: sums, percentages, improvement deltas
- Text vs. table vs. figure number consistency
- Statistical reporting (statcheck): test statistics, p-values, CIs
- Citations exist and actually support the citing sentence
- Code/data/config links resolve

### 3. Four-seat panel

Seat four reviewers (isolated subagents when available, otherwise sequential
passes with explicit seat labels):

1. **Methods** — design flaws, leakage, contamination, unfalsifiable framing.
2. **Experiments** — baseline fairness, tuning-budget asymmetry, metric/split
   switches, ablations that do not isolate the claimed component.
3. **Statistics & reproducibility** — seed picking, missing CIs/significance,
   missing code/data/config.
4. **Author defense (mandatory)** — steelman the paper; hunt counterevidence
   to every finding from seats 1–3. A panel without this seat is a
   fault-finding machine. Its strongest counterargument is printed next to
   every finding that survives it.

### 4. Evidence grading

Grade every finding with exactly one of:

- `recomputable` （实锤可复算） — ships with the recomputation script or exact numbers
- `contradicted-by-text` （原文矛盾） — quotes both conflicting locations
- `reasonable-doubt` （合理质疑） — real concern, published record cannot settle it
- `cannot-tell` （无法判断） — material unavailable

Only the first two count as padding （水分）. Decompose padding by type —
numbers / protocol / leakage / ablation / statistics / reproducibility /
citations — never a single vibes percentage.

### 5. Verdict

A count, not an accusation:

> Of X core claims, Y are well supported, Z have checkable problems
> (listed with grades), and W cannot be settled from the published record.

If Z = 0, say plainly that the paper checks out. 查完没问题就直说没问题。

Use the report template in `docs/RE-REVIEW.md`, including the
"What checked out" and "Limits" sections. Both are mandatory.

## Ground rules

- **Never conclude fraud** or attribute intent/misconduct. Grade evidence only.
- **Recompute or quote.** No script or exact quote, no top grade.
- **Per paper, not per person.** No author leaderboards or shame lists.
- **Draft until human-checked.** Tell the user the report needs a human pass
  against the original paper before anything is published or submitted anywhere.
- **Say what you did not read.** Unread text/code/appendices go in Limits.
