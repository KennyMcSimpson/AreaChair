import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  BENCHMARK_METHODS,
  BENCHMARK_SCHEMA_VERSION,
  computeClassificationMetrics,
  computePairedBootstrapComparison,
  convertIclrReviewToBallot,
  createSeededRng,
  formatIclrBenchmarkTable,
  mcnemarTest,
  normalizeIclrRecord,
  runIclrBenchmark,
  streamJsonlFileSync,
} from '../src/bench/iclr-benchmark.mjs';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CLI_BIN = path.join(ROOT_DIR, 'bin', 'areachair.mjs');

function makePaper({ id, year = 2024, decision = 'accept', tier = 'poster', ratings = [6, 6, 8], confs = [4, 4, 3], texts = null, spc = null }) {
  return {
    paper_id: `iclr${year}:${id}`,
    forum_id: id,
    venue: 'ICLR',
    year,
    split: 'val',
    title: `Paper ${id}`,
    abstract: 'Abstract text.',
    decision_raw: decision === 'accept' ? `Accept (${tier})` : (decision === 'withdrawn' ? 'Withdrawn' : 'Reject'),
    decision_binary: decision,
    decision_tier: decision === 'accept' ? tier : decision,
    reviews: ratings.map((r, i) => ({
      review_id: `${id}_r${i + 1}`,
      reviewer_id: `Reviewer_${i + 1}`,
      rating_raw: r,
      rating_scale_max: 10,
      rating_norm_10: r,
      confidence_raw: confs ? confs[i] : null,
      confidence_scale_max: confs ? 5 : null,
      soundness: spc ? spc[i][0] : (r >= 6 ? 3 : 2),
      presentation: spc ? spc[i][1] : 3,
      contribution: spc ? spc[i][2] : (r >= 8 ? 4 : (r >= 6 ? 3 : 2)),
      text: texts ? texts[i] : `Detailed review referencing Section 3 and Table 1 with rating ${r}.`,
      word_count: texts ? texts[i].split(/\s+/).length : 120,
    })),
    discussions: [{ author_role: 'author', author_id: 'Authors', text: 'Thanks', word_count: 50 }],
  };
}

describe('ICLR benchmark record normalization & strict-LF JSONL streaming', () => {
  it('preserves ICLR 2026 rating 0 (Strong Reject) and ICLR 2020 null confidence cleanly', () => {
    const rec2026 = normalizeIclrRecord(makePaper({
      id: 'p2026', year: 2026, decision: 'reject', tier: 'reject', ratings: [0, 2, 4], confs: [4, 3, 4],
    }));
    assert.equal(rec2026.label, 0);
    assert.deepEqual(rec2026.reviews.map((r) => r.rating10), [0, 2, 4]);
    assert.deepEqual(
      rec2026.reviews.map((r) => convertIclrReviewToBallot(r, { year: 2026 }).mathGateBallot.overallScore),
      [-3, -2, -1],
    );

    const rec2020 = normalizeIclrRecord(makePaper({
      id: 'p2020', year: 2020, decision: 'accept', tier: 'oral', ratings: [6, 8, 8], confs: null,
    }));
    assert.equal(rec2020.label, 1);
    assert.equal(rec2020.decisionTier, 'oral');
    assert.deepEqual(rec2020.reviews.map((r) => r.confidence), [null, null, null]);
  });

  it('sanitizes NaN/Infinity/malformed reviews without throwing', () => {
    const rec = normalizeIclrRecord({
      paper_id: 'bad',
      decision_binary: 'reject',
      reviews: [
        { review_id: 'r1', rating_norm_10: Number.NaN, confidence_raw: Number.POSITIVE_INFINITY },
        { review_id: 'r2', rating_norm_10: 999 },
        { review_id: 'r3', rating_norm_10: 3, confidence_raw: 4 },
      ],
    });
    assert.equal(rec.reviews.length, 1);
    assert.equal(rec.reviews[0].rating10, 3);
  });

  it('splits JSONL strictly on LF bytes so literal U+2028/U+2029 inside JSON strings never corrupt records', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'areachair-bench-lf-'));
    const jsonlPath = path.join(tmpDir, 'u2028.jsonl');
    const p1 = makePaper({
      id: 'sep1',
      texts: ['Line with literal\u2028line separator and\u2029para separator inside string.', 'Second review', 'Third review'],
    });
    const p2 = makePaper({ id: 'sep2', decision: 'reject', tier: 'reject', ratings: [3, 3, 5] });
    // Write raw literal U+2028/U+2029 (not \u2028 escaped) to mirror real Python ensure_ascii=False JSONL
    const raw = `${JSON.stringify(p1)}\n{malformed json line\n${JSON.stringify(p2)}\n`;
    fs.writeFileSync(jsonlPath, raw, 'utf8');

    const parsed = [];
    const stats = streamJsonlFileSync(jsonlPath, (obj) => parsed.push(obj));
    assert.equal(parsed.length, 2, 'Literal U+2028/U+2029 must NOT split JSON lines');
    assert.equal(stats.malformedLines, 1);
    assert.ok(parsed[0].reviews[0].text.includes('\u2028'));
  });
});

describe('Exact statistical metrics (tie-aware AUROC, Brier, ECE, McNemar, seeded bootstrap)', () => {
  it('computes exact tie-aware AUROC, Balanced Acc, F1, Brier, ECE and reliability bins', () => {
    // 2 pos (scores 0.8, 0.5) vs 2 neg (scores 0.5, 0.2): pairs = (0.8>0.5, 0.8>0.2, 0.5==0.5, 0.5>0.2) = 3.5 / 4 = 0.875
    const m = computeClassificationMetrics(
      [1, 1, 0, 0],
      [0.8, 0.5, 0.5, 0.2],
      [0.8, 0.5, 0.5, 0.2],
      [1, 1, 0, 0],
      { eceBins: 5 },
    );
    assert.equal(m.auroc, 0.875);
    assert.equal(m.accuracy, 1);
    assert.equal(m.balancedAccuracy, 1);
    assert.equal(m.f1, 1);
    // Brier = ((0.2^2)+(0.5^2)+(0.5^2)+(0.2^2))/4 = 0.58/4 = 0.145
    assert.equal(m.brier, 0.145);
    assert.equal(m.reliabilityBins.length, 5);
    assert.ok(m.ece >= 0 && m.ece <= 1);
  });

  it('computes exact binomial McNemar for small discordant counts and continuity-corrected chi2 for >= 25', () => {
    const small = mcnemarTest([true, true, true, true, true, true, true, true, false, false], [false, false, false, false, false, false, false, false, false, false]);
    assert.equal(small.method, 'exact_binomial');
    assert.equal(small.b, 8);
    assert.equal(small.c, 0);
    // 2 * (1/2^8) = 1/128 = 0.0078125
    assert.ok(Math.abs(small.pValue - 0.0078) < 0.0002);

    const a = Array(40).fill(true);
    const b = Array(40).fill(false);
    const large = mcnemarTest(a, b);
    assert.equal(large.method, 'chi2_continuity');
    assert.ok(large.pValue < 1e-6);
  });

  it('produces bit-identical seeded bootstrap CIs across repeated runs', () => {
    const r1 = createSeededRng(42);
    const r2 = createSeededRng(42);
    for (let i = 0; i < 20; i += 1) assert.equal(r1(), r2());

    const y = [1, 1, 1, 1, 1, 0, 0, 0, 0, 0];
    const mA = { scores: [0.9, 0.8, 0.7, 0.65, 0.55, 0.45, 0.4, 0.3, 0.2, 0.1], probs: [0.9, 0.8, 0.7, 0.65, 0.55, 0.45, 0.4, 0.3, 0.2, 0.1], preds: [1, 1, 1, 1, 1, 0, 0, 0, 0, 0] };
    const mB = { scores: [0.8, 0.7, 0.4, 0.6, 0.45, 0.55, 0.4, 0.3, 0.6, 0.2], probs: [0.8, 0.7, 0.4, 0.6, 0.45, 0.55, 0.4, 0.3, 0.6, 0.2], preds: [1, 1, 0, 1, 0, 1, 0, 0, 1, 0] };
    const cmp1 = computePairedBootstrapComparison(y, mA, mB, { bootstrapResamples: 200, seed: 12345 });
    const cmp2 = computePairedBootstrapComparison(y, mA, mB, { bootstrapResamples: 200, seed: 12345 });
    assert.deepEqual(cmp1, cmp2);
    assert.ok(cmp1.delta.auroc.point > 0);
  });
});

describe('End-to-end multi-year ICLR benchmark engine & CLI `areachair bench`', () => {
  const fixturePapers = [
    makePaper({ id: 'a1', year: 2023, decision: 'accept', tier: 'oral', ratings: [8, 8, 10], confs: [4, 5, 4] }),
    makePaper({ id: 'a2', year: 2023, decision: 'accept', tier: 'spotlight', ratings: [6, 8, 8, 3], confs: [4, 4, 4, 5], texts: ['Strong analysis of Eq. 2 and Table 1.', 'Solid proof in Section 3.', 'Good ablations in Table 2.', 'Too short.'] }),
    makePaper({ id: 'a3', year: 2024, decision: 'accept', tier: 'poster', ratings: [6, 6, 8, 5], confs: [4, 3, 4, 3] }),
    makePaper({ id: 'a4', year: 2024, decision: 'accept', tier: 'poster', ratings: [6, 6, 6], confs: [3, 4, 3] }),
    makePaper({ id: 'r1', year: 2023, decision: 'reject', tier: 'reject', ratings: [3, 3, 5], confs: [4, 4, 3] }),
    makePaper({ id: 'r2', year: 2024, decision: 'reject', tier: 'reject', ratings: [3, 5, 5, 8], confs: [4, 4, 4, 2], texts: ['Missing baselines in Table 1.', 'Proof gap in Theorem 2.', 'Evaluation lacks ablation rows in Table 2.', 'Looks fine.'] }),
    makePaper({ id: 'r3', year: 2024, decision: 'reject', tier: 'reject', ratings: [1, 3, 3], confs: [5, 4, 4] }),
    makePaper({ id: 'r4', year: 2026, decision: 'reject', tier: 'reject', ratings: [0, 2, 4], confs: [4, 4, 3] }),
    makePaper({ id: 'w1', year: 2024, decision: 'withdrawn', tier: 'withdrawn', ratings: [3, 3, 3] }),
  ];

  it('evaluates all methods across both all_reviewers and clean_consensus regimes with mock quality auditor & v0.3 gate', async () => {
    const mockQualityAuditor = (reviews) => {
      const seatAudits = reviews.map((r) => {
        const shallow = String(r.text || '').split(/\s+/).length < 5;
        return {
          seatId: r.review_id,
          qualityScore: shallow ? 0.2 : 0.9,
          flags: shallow ? ['EFFORT_SHALLOW'] : [],
          excludedFromClean: shallow,
          loneWolfProtected: false,
        };
      });
      return {
        seatAudits,
        excludedSeatIds: seatAudits.filter((s) => s.excludedFromClean).map((s) => s.seatId),
        panelSafetyFallbackApplied: false,
      };
    };

    const mockV03 = (_rec, reviews) => {
      const meanR = reviews.reduce((a, r) => a + r.rating10, 0) / reviews.length;
      const prob = 1 / (1 + Math.exp(-1.5 * (meanR - 5.5)));
      return {
        verdict: prob >= 0.5 ? 'ACCEPT' : 'REJECT',
        acceptProbability: prob,
        tierPrediction: meanR >= 8.5 ? 'oral' : (meanR >= 7 ? 'spotlight' : (prob >= 0.5 ? 'poster' : 'reject')),
      };
    };

    const report = await runIclrBenchmark(fixturePapers, {
      denoise: true,
      bootstrapResamples: 100,
      seed: 20261225,
      qualityAuditor: mockQualityAuditor,
      v03Evaluator: mockV03,
    });

    assert.equal(report.schemaVersion, BENCHMARK_SCHEMA_VERSION);
    assert.deepEqual(report.methods, [...BENCHMARK_METHODS]);
    assert.equal(report.dataset.evaluated, 8);
    assert.equal(report.dataset.excludedWithdrawn, 1);
    assert.equal(report.primaryRegime, 'clean_consensus');
    assert.ok(report.regimes.all_reviewers && report.regimes.clean_consensus);
    assert.equal(report.regimes.all_reviewers.methodsEvaluated.length, 6);
    assert.ok(report.regimes.all_reviewers.pairwise.areachair_v03_vs_raw_mean);
    assert.ok(report.byYear.all_reviewers['2023'] && report.byYear.all_reviewers['2024'] && report.byYear.all_reviewers['2026']);
    assert.equal(report.badReviewerAudit.excludedReviews, 2);
    assert.ok(report.regimes.clean_consensus.methods.raw_mean.auroc.point >= report.regimes.all_reviewers.methods.raw_mean.auroc.point);

    const ascii = formatIclrBenchmarkTable(report);
    assert.ok(ascii.includes('clean_consensus (primary)'));
    assert.ok(ascii.includes('areachair_v03'));
  });

  it('runs CLI `areachair bench --input <jsonl> --denoise --json` with exit 0 and errors cleanly with exit 2', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'areachair-bench-cli-'));
    const jsonlPath = path.join(tmpDir, 'iclr_sample.jsonl');
    const outPath = path.join(tmpDir, 'bench_out.json');
    fs.writeFileSync(jsonlPath, fixturePapers.map((p) => JSON.stringify(p)).join('\n') + '\n', 'utf8');

    const stdout = execFileSync(
      process.execPath,
      [CLI_BIN, 'bench', '--input', jsonlPath, '--denoise', '--bootstrap', '50', '--seed', '7', '--out', outPath, '--json'],
      { cwd: ROOT_DIR, encoding: 'utf8', shell: false, windowsHide: true },
    );
    const parsed = JSON.parse(stdout);
    assert.equal(parsed.schemaVersion, '1.0.0');
    assert.equal(parsed.dataset.evaluated, 8);
    assert.equal(fs.existsSync(outPath), true);

    assert.throws(
      () => execFileSync(process.execPath, [CLI_BIN, 'bench'], { cwd: ROOT_DIR, stdio: 'pipe', shell: false, windowsHide: true }),
      (err) => err.status === 2,
    );
  });

  it('integrates live reviewer-quality.mjs & upgraded math-gate.mjs v0.3 across all 6 methods & both regimes', async () => {
    const loneWolfReject = makePaper({
      id: 'lw1',
      year: 2024,
      decision: 'reject',
      tier: 'reject',
      ratings: [6, 6, 6, 1],
      confs: [3, 3, 3, 4],
      spc: [[3, 3, 3], [3, 3, 3], [3, 3, 2], [1, 2, 2]],
      texts: [
        'Section 2 and Table 1 look reasonable overall with modest empirical improvements on benchmark datasets.',
        'The method in Section 3 is clear and Figure 1 illustrates the main pipeline adequately.',
        'Results in Table 2 improve slightly over baselines across three tasks.',
        'Summary: The paper proposes a sparse regularization layer for vision backbones and evaluates on CIFAR-100 and ImageNet-1K. Strengths: The presentation in Section 2 is easy to follow and Figure 1 clearly sketches the architecture. Weaknesses: Critical soundness flaw in Theorem 1 (Section 3.2, Eq. 4): the authors assume global L-smoothness of the composite objective, whereas Eq. (2) adds a non-smooth L1 penalty whose subgradient norm diverges near zero, breaking step 3 of the convergence proof in Appendix A.2 (Lemma 2). Second, Table 1 reports 92.4% accuracy using statistics computed across the combined train and test partitions (Appendix B.1, Algorithm 1 line 4), introducing direct data leakage that accounts for the +3.8% margin over ResNet-50 and ViT-B in Table 2 and Figure 3. Third, Section 4.1 omits multi-seed variance and hyperparameter budgets for the baseline methods. Questions: Can the authors supply a valid proximal-gradient proof for Theorem 1 without smoothness and re-run Table 1 and Table 2 across 5 random seeds strictly using training-fold normalization statistics?',
      ],
    });
    const surgicalLoneWolf = makePaper({
      id: 'lw2',
      year: 2026,
      decision: 'reject',
      tier: 'reject',
      ratings: [8, 8, 8, 0],
      confs: [3, 3, 3, 4],
      spc: [[3, 3, 3], [3, 3, 3], [3, 3, 3], [1, 2, 2]],
      texts: [
        'Section 2 and Table 1 look promising on standard image benchmarks with clear presentation.',
        'The method in Section 3 is intuitive and Figure 1 clearly summarizes the pipeline.',
        'Results in Table 2 improve slightly over prior baselines across three datasets.',
        'Critical flaw in Theorem 1 (Section 3.2, Eq. 4): the proof assumes global convexity while Eq. (2) introduces a non-convex log-barrier that invalidates Lemma 2 in Appendix A.1. Furthermore, Table 1 computes feature normalization across train and test splits (Algorithm 1, line 4), leaking 4.1% accuracy on CIFAR-100 and reversing the gain shown in Figure 2. Re-run Table 2 without leakage.',
      ],
    });
    const livePapers = [...fixturePapers, loneWolfReject, surgicalLoneWolf];
    const report = await runIclrBenchmark(livePapers, {
      denoise: true,
      bootstrapResamples: 50,
      seed: 20261225,
    });

    assert.equal(report.dataset.evaluated, 10);
    assert.equal(report.primaryRegime, 'clean_consensus');
    assert.equal(report.regimes.all_reviewers.methodsEvaluated.length, 6);
    assert.equal(report.regimes.clean_consensus.methodsEvaluated.length, 6);
    assert.ok(report.regimes.all_reviewers.methods.areachair_v03.auroc.point > 0.7);
    assert.ok(report.regimes.all_reviewers.pairwise.areachair_v03_vs_raw_mean);
    assert.ok(report.badReviewerAudit && report.badReviewerAudit.reviewsAudited >= 32);
    assert.ok(report.badReviewerAudit.loneWolfProtectedReviews >= 2, 'Both full-length and concise surgical lone-wolf rejectors must be protected');
  });
});
