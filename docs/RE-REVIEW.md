# Post-Publication Re-Review / 已发表论文二审

**Review your own paper before you submit it. Re-review published papers after they land.**
**投稿前审自己的稿，发表后二审别人的论文。**

Re-review takes a published paper (arXiv / DOI / PDF) and asks one question: if this
were reviewed again today, claim by claim, would it hold up — and where is the padding?

二审只问一个问题：这篇已发表的论文，如果今天逐条主张重新审一遍，还站得住吗？水分在哪？

Re-review is **not** a misconduct hunt and never concludes "fraud". It produces an
evidence-graded report. If the paper checks out, the report says so plainly.

二审**不是**打假，永远不下「造假」结论。它产出的是证据分级报告；查完没问题，就直说没问题。

---

## How to run it / 怎么跑

### Option A — copy-paste prompt, no install / 复制一段 prompt，不用装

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

### Option B — skill / 用 skill

Point any skill-capable agent at [`skills/areachair-rereview/SKILL.md`](../skills/areachair-rereview/SKILL.md),
or install the pack: `node bin/areachair.mjs install <antigravity|claude-code|codex|openclaw|pi>`.

把 Agent 指到 [`skills/areachair-rereview/SKILL.md`](../skills/areachair-rereview/SKILL.md)，
或直接装整包：`node bin/areachair.mjs install <antigravity|claude-code|codex|openclaw|pi>`。

### Option C — deterministic Tier-0 first / 先跑 $0 确定性检查

```bash
node bin/areachair.mjs check ./published-paper.pdf --venue <venue-id> --json
```

Tier-0 covers statcheck, split leakage, blinding, and citation families at $0 before
any LLM seat is seated. Tier-0 先把 statcheck、数据泄漏、引用这几类确定性检查跑掉，不花 token。

---

## The procedure / 流程

### 1. Claim Ledger / 主张账本

Extract the paper's core claims before judging anything. Every later finding must
attach to a ledger row. 先列账本再下判断，每条发现必须挂到具体主张上。

| # | Claim / 主张 | Location / 原文位置 | Supporting evidence / 支撑证据 |
|---|---|---|---|
| C1 | … | p.5, Table 2 | … |

### 2. Deterministic checks / 确定性复算

Recompute before opining. 先复算，后表态。

- Table arithmetic: row/column sums, percentages, improvement deltas / 表格算术、百分比、提升幅度
- Text vs. table vs. figure consistency / 正文、表格、图三处数字是否一致
- Statistical reporting: test statistics, p-values, CIs (statcheck) / 统计量与 p 值复算
- Citations exist and support the citing sentence / 引用是否存在、是否支撑该句
- Code/data/config links resolve / 代码、数据、配置链接是否还活着

### 3. Four-seat panel / 四席圆桌

| Seat / 席位 | Hunts for / 盯什么 |
|---|---|
| Methods / 方法 | Design flaws, leakage, contamination, unfalsifiable framing / 设计缺陷、泄漏、污染、不可证伪的表述 |
| Experiments / 实验 | Baseline fairness, tuning-budget asymmetry, metric/split switches, ablations that do not isolate the claimed component / baseline 公平性、调参不对称、口径偷换、消融不隔离变量 |
| Statistics & reproducibility / 统计与复现 | Seed picking, missing CIs/significance, missing code/data/config / 挑种子、无置信区间、复现材料缺失 |
| **Author defense / 作者辩护** | The strongest steelman of the paper; counterevidence to every other seat's finding / 替作者做最强辩护，逐条找其他席位发现的反证 |

The defense seat is not optional. A panel without it is a fault-finding machine, and
one false public accusation costs more than ten missed findings.
辩护席不是可选的。没有它的圆桌就是找茬机，误伤一次的代价比漏掉十条都大。

### 4. Evidence grading / 证据分级

Every finding gets exactly one grade. 每条发现只标一档：

| Grade / 等级 | Meaning / 含义 | Counts as padding? / 计入水分 |
|---|---|---|
| **Recomputable / 实锤可复算** | Anyone can redo the arithmetic or click the dead link / 谁都能复算或点开验证 | Yes / 是 |
| **Contradicted by the text / 原文矛盾** | The paper's own text, tables, or appendix disagree / 论文自己前后对不上 | Yes / 是 |
| **Reasonable doubt / 合理质疑** | A real concern that the published record cannot settle / 真问题，但公开材料定不了案 | No — listed only / 否，只列出 |
| **Cannot tell / 无法判断** | Full text, code, or data unavailable / 材料拿不到 | No / 否 |

Padding is decomposed, never a single vibes percentage:
水分必须拆开报，永远不给一个凭感觉的百分比：

- **Numbers / 数字水分** — arithmetic, text/table mismatch
- **Protocol / 口径水分** — metric or split switches, weakened baselines, asymmetric tuning
- **Leakage / 泄漏水分** — train/test overlap, pretraining contamination, prompt leakage
- **Ablation / 消融水分** — component claims without isolating ablations
- **Statistics / 统计水分** — no CIs, single seed, missing significance
- **Reproducibility / 复现水分** — missing code/data/config, dead links
- **Citations / 引用水分** — citations that do not support the claim, or do not exist

### 5. Verdict / 结论

The Area Chair verdict is a count, not an accusation:
AC 结论是计数，不是定罪：

> Of X core claims, Y are well supported, Z have checkable problems
> (list them with grades), and W cannot be settled from the published record.
>
> X 条核心主张中，Y 条证据充分，Z 条存在可复查问题（逐条标等级），
> W 条凭公开材料无法定案。

If Z = 0, say the paper checks out. Z = 0 就直说这篇查完没问题。

---

## Report template / 报告模板

```markdown
# Re-Review / 二审报告: <paper title>
- Venue & year / 会议与年份:
- Input / 输入: <arXiv / DOI / PDF>
- Method / 方法: Claim Ledger + Tier-0 recomputation + four-seat panel (incl. author defense)
- Verdict / 结论: Of X core claims, Y well supported, Z with checkable problems, W unsettled.

## Claim Ledger / 主张账本
| # | Claim | Location | Evidence | Grade |
|---|---|---|---|---|

## Findings / 发现（only recomputable + contradicted count as padding）
### F1 — <one-line finding> [grade]
- Location / 位置:
- Check / 怎么核的: <recomputation script or exact quote>
- Defense seat response / 辩护席回应:
- Why it survives the defense / 为什么辩护不掉:

## Reasonable doubt (listed, not scored) / 合理质疑（只列不计分）
- …

## What checked out / 查完没问题的部分
- …

## Limits / 局限
- Full text / code / data availability; what was not read; model and date.
```

---

## Ground rules / 红线

1. **No fraud verdicts.** Re-review grades evidence; it does not attribute intent or misconduct.
   **不下造假结论。** 二审只评证据，不揣测动机、不定性学术不端。
2. **Recompute or quote.** A "recomputable" finding ships with the script or the exact
   numbers; a "contradicted" finding quotes both locations. No script, no grade.
   **要么复算，要么引原文。** 实锤级发现必须附复算过程，矛盾级必须引出两处原文。
3. **Defense seat always seated**, and its strongest counterargument is printed next to
   every finding that survives it.
   **辩护席永远在场**，它最强的反驳要和每条留下的发现印在一起。
4. **Per paper, not per person.** No author leaderboards, no name-and-shame lists.
   **按论文审，不按人审。** 不做作者排行榜，不做挂人名单。
5. **Human check before publishing.** A draft report is private until a human has
   verified every graded finding against the original paper.
   **公开前人工复核。** 报告在人工逐条对过原文之前，都是草稿。
6. **Say what you did not read.** Unread full text, missing code, and paywalled
   appendices are listed as limits, never silently folded into a grade.
   **没读的要明说。** 全文、代码、附录拿不到，就写进局限，不许悄悄算进等级里。

---

*AreaChair — 投稿前审自己的稿，发表后二审别人的论文。*
*Review your own paper before you submit it. Re-review published papers after they land.*
