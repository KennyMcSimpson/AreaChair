<div align="center">
  <img src="assets/logo.svg" alt="AreaChair logo" width="96" height="96" />
  <h1>AreaChair</h1>
  <p><strong>投稿前审自己的稿，发表后二审别人的论文。</strong></p>
  <p>本地跑的审稿模拟器 + 已发表论文二审引擎。52 个 CS 会议按各自真实的审稿表盲审，未发表的稿子不用上传；已发表的论文也能扔进来回头再审一遍，看看还站不站得住。</p>
  <p><a href="README.md">English</a> &middot; <a href="README.zh-CN.md">简体中文</a></p>
</div>

---

## 两种用法

**投稿前，审自己的。** 论文扔进去选个会议，它按那个会议真实的审稿表找几个假审稿人盲审，吵完 area chair 拍板。52 个 CS 会议，NeurIPS、ICLR、OSDI 评分规则各不一样，都按原样来，不拿一套表糊弄所有会议。本地跑，稿子不用上传，demo 不要 key。被拒了换个会议一条命令再投，52 个总有一个看得上吧。

**发表后，二审别人的。** 给它一篇已发表论文的 arXiv 链接、DOI 或 PDF，它把核心主张一条条列成账本（Claim Ledger），表格数字复算、text 和 table 对不对得上、baseline 公不公平、消融撑不撑得住主张、引用对不对得上，逐项核。圆桌里专门有一席替作者辩护，免得变成纯找茬。

二审不是打假。查完没问题它会直说没问题；「水分」只算能复算、能在原文指认的那几条，合理质疑只列出、不计分。结论不写「造假」，写「X 条核心主张里 Y 条证据充分、Z 条有可复查的问题」。规则全文见 [`docs/RE-REVIEW.md`](docs/RE-REVIEW.md)。

## 复制一段就能二审（不用装东西）

把这段复制给你的 Agent，再给它一篇论文：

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

## 本地跑起来

需要 Node.js >= 22，零依赖，不用 `npm install`：

```bash
git clone https://github.com/KennyMcSimpson/AreaChair.git
cd AreaChair

# 离线 demo，不要 key
node bin/areachair.mjs demo --case ml-iclr --tui

# 本地审稿台（127.0.0.1）
node bin/areachair.mjs studio --demo

# $0 预检：desk-reject 检查（statcheck、数据泄漏、引用等 10 类）
node bin/areachair.mjs check ./paper.pdf --venue neurips

# 盲审（--dry-run 先看最坏花多少钱）
node bin/areachair.mjs review ./paper.tex --venue iclr --tier standard --roundtable api --dry-run
```

也有 Windows / macOS 独立下载包，见 [Releases](https://github.com/KennyMcSimpson/AreaChair/releases)。

## 它凭什么不是又一个 prompt 套壳

- **52 个会议的真实审稿表**，覆盖 9 个 CS 子方向，评分规则各按原样。
- **AC 数学门不可覆盖**：审稿人再会说，结论过不了确定性数学门就是过不了。校准数据是 54,195 篇 ICLR 2018–2026 论文，留出集 AUROC 0.941，方法与失败案例都公开在 [`docs/ICLR-BENCHMARK.md`](docs/ICLR-BENCHMARK.md)。
- **$0 本地预检**：statcheck、split 泄漏、匿名化、引用检查等 10 类确定性检查，不花 token 先筛一遍。
- **圆桌有治理**：盲审先封存再交叉质询，有 Anti-Fluff Kill Cam 拦套话。
- **未发表稿子不出本机**：零遥测、零隐藏网络调用，免费云端点默认拒绝处理未公开稿件。

## 文档

- [`docs/RE-REVIEW.md`](docs/RE-REVIEW.md) — 二审规则（中英双语）：主张账本、四席圆桌、证据分级、报告模板
- [`docs/ICLR-BENCHMARK.md`](docs/ICLR-BENCHMARK.md) — ICLR 2018–2026 基准报告
- [`docs/METHODOLOGY.md`](docs/METHODOLOGY.md) — 方法论附录
- [`README.md`](README.md) — English README（完整版）
- [`LICENSE`](LICENSE) — MIT

## 社区

感谢 [LINUX DO](https://linux.do) 社区的反馈与讨论。
