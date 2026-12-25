#!/usr/bin/env node
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ingestManuscript } from '../src/core/ingest.mjs';
import { getVenue, VALID_SUBFIELDS } from '../src/core/registry.mjs';
import { runTier0Preflight } from '../src/tier0/preflight.mjs';
import {
  READINESS_SCHEMA_VERSION,
  READINESS_SIGNAL_IDS,
  assessManuscriptReadiness,
} from '../src/tier0/readiness-signals.mjs';
import { scanDeAi, scoreReviewAiSlop } from '../src/coach/deai-scanner.mjs';
import {
  QUALITY_SCHEMA_VERSION,
  auditPanelQuality,
} from '../src/council/reviewer-quality.mjs';
import { evaluateOpenReviewPanel } from '../src/council/math-gate.mjs';
import {
  BENCHMARK_METHODS,
  BENCHMARK_SCHEMA_VERSION,
  runIclrBenchmark,
} from '../src/bench/iclr-benchmark.mjs';
import { runApiRoundtable } from '../src/roundtable/orchestrator.mjs';
import { validateBallotShape, VALID_EVENT_TYPES, ROUNDTABLE_PHASES } from '../src/roundtable/schema.mjs';
import { lintSubmission } from '../src/roundtable/protocol.mjs';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const SAMPLE_LATEX = `
\\documentclass{article}
\\title{Adaptive Cache Partitioning for Low-Latency Inference Clusters}
\\begin{document}
\\begin{abstract}
Serving multi-tenant transformer workloads on shared GPU clusters suffers from 3.4x tail-latency spikes due to uncoordinated KV-cache eviction. We design QuotaKV, a lightweight page-level cache partitioner that isolates memory pressure across concurrent tenants. Evaluated on production traces across 64 GPUs, QuotaKV reduces p99 time-to-first-token by 41.2\\% while sustaining 98.4\\% throughput relative to an unpartitioned baseline.
\\end{abstract}

\\section{Introduction}
Production inference clusters co-locate interactive chat and batch summarization requests on the same GPU pool \\cite{kwon2023vllm}. When bursty batch requests saturate HBM capacity, interactive p99 latency degrades by 3.4x. Our key insight is to separate reservation floors from opportunistic elastic pools in Section~\\ref{sec:method} and evaluate end-to-end traces in Section~\\ref{sec:eval}.

\\section{Method}
\\label{sec:method}
Each tenant $i$ receives a dynamic reservation quota $q_i(t)$ updated every 50 ms:
\\begin{equation}
q_i(t+1) = \\max\\left(q_i^{\\min}, \\alpha \\cdot d_i(t) + (1 - \\alpha) q_i(t)\\right)
\\end{equation}

\\section{Evaluation}
\\label{sec:eval}
Across 5 random seeds on ShareGPT and BurstGPT traces, QuotaKV lowers p99 latency from 412 ms to 242 ms ($t(28) = 3.42, p = 0.0019$). Figure~1 shows the latency CDF across load levels and Table~1 reports component ablations.
\\begin{figure}
\\caption{Tail latency CDF comparing QuotaKV against vLLM FIFO and fair queuing under bursty arrivals.}
\\end{figure}
\\begin{table}
\\caption{Ablation of reservation floors and elastic stealing across 5 seeds.}
\\end{table}

\\section{Limitations}
QuotaKV assumes uniform KV-block sizes and incurs a 1.8\\% metadata overhead when serving sequences shorter than 64 tokens.

\\section{Ethics Statement}
All experiments use public anonymized trace workloads with zero personally identifiable user prompts.
\\end{document}
`;

const SAMPLE_BIB = `
@inproceedings{kwon2023vllm,
  title={Efficient Memory Management for Large Language Model Serving with PagedAttention},
  author={Kwon, Woosuk and Li, Zhuohan and Zhuang, Siyuan and Sheng, Ying and Zheng, Lianmin and Yu, Cody Hao and Gonzalez, Joseph and Zhang, Hao and Stoica, Ion},
  booktitle={Proceedings of the 29th Symposium on Operating Systems Principles (SOSP)},
  year={2023}
}
`;

async function main() {
  const results = [];
  const check = (name, fn) => {
    fn();
    results.push({ contract: name, status: 'PASS' });
  };

  // Contract 1: IngestedManuscript
  const manuscript = ingestManuscript(
    { text: SAMPLE_LATEX, filename: 'main.tex', bibContent: SAMPLE_BIB },
  );
  check('Contract 1: IngestedManuscript', () => {
    assert.equal(manuscript.schemaVersion, '1.0.0');
    assert.equal(typeof manuscript.sourceFormat, 'string');
    assert.equal(typeof manuscript.rootFile, 'string');
    assert.ok(manuscript.title.includes('Adaptive Cache Partitioning'));
    assert.ok(manuscript.abstract.includes('QuotaKV'));
    assert.equal(typeof manuscript.manuscriptText, 'string');
    assert.ok(Array.isArray(manuscript.sections) && manuscript.sections.length >= 4);
    assert.ok(manuscript.sections.every((s) => typeof s.anchor === 'string' && s.anchor.startsWith('[SEC:')));
    assert.ok(Array.isArray(manuscript.captions) && manuscript.captions.length >= 2);
    assert.equal(typeof manuscript.metrics.bodyWords, 'number');
    assert.equal(typeof manuscript.metrics.estimatedBodyPages, 'number');
    assert.equal(typeof manuscript.metrics.bibEntryCount, 'number');
    assert.match(manuscript.contentSha256, /^[0-9a-f]{64}$/);
  });

  // Contract 2: VenueSpec
  const venueSpec = getVenue('neurips', ROOT_DIR);
  check('Contract 2: VenueSpec', () => {
    assert.ok(venueSpec, 'NeurIPS venue must resolve');
    assert.equal(venueSpec.schemaVersion, '1.0.0');
    assert.equal(venueSpec.id, 'neurips');
    assert.ok(VALID_SUBFIELDS.includes(venueSpec.subfield));
    assert.ok(['conference', 'journal'].includes(venueSpec.kind));
    assert.ok(['A*', 'A'].includes(venueSpec.rankings.core));
    assert.match(venueSpec.provenance.officialUrl, /^https:\/\//);
    assert.equal(typeof venueSpec.hardGates.blinding, 'string');
    assert.ok(Array.isArray(venueSpec.reviewForm.sections) && venueSpec.reviewForm.sections.length >= 3);
    assert.ok(Array.isArray(venueSpec.reviewForm.primaryRating.scale) && venueSpec.reviewForm.primaryRating.scale.length >= 2);
    assert.ok(Array.isArray(venueSpec.reviewForm.decisionTiers) && venueSpec.reviewForm.decisionTiers.length >= 2);
    assert.ok(Array.isArray(venueSpec.communityCulture.fatalRejectionTriggers) && venueSpec.communityCulture.fatalRejectionTriggers.length >= 1);
    assert.ok(Array.isArray(venueSpec.communityCulture.storytellingArc.requiredNarrativeBeats));
  });

  // Contract 3: Tier0PreflightReport
  const tier0 = runTier0Preflight(manuscript, venueSpec);
  check('Contract 3: Tier0PreflightReport', () => {
    assert.equal(tier0.schemaVersion, '1.0.0');
    assert.equal(tier0.venueId, 'neurips');
    assert.ok(['PASS', 'WARN', 'BLOCKER_HOLD'].includes(tier0.verdict));
    assert.equal(typeof tier0.earlyExitHold, 'boolean');
    assert.equal(typeof tier0.summary.blockers, 'number');
    assert.equal(typeof tier0.summary.warnings, 'number');
    assert.equal(typeof tier0.summary.info, 'number');
    assert.equal(typeof tier0.summary.statInconsistencies, 'number');
    assert.equal(typeof tier0.summary.codeLeakFindings, 'number');
    assert.equal(typeof tier0.summary.citationIssues, 'number');
    assert.ok(Array.isArray(tier0.findings));
    for (const f of tier0.findings) {
      assert.match(f.id, /^T0-\d{3}$/);
      assert.ok(['BLOCKER', 'WARNING', 'INFO'].includes(f.severity));
      assert.equal(typeof f.family, 'string');
      assert.equal(typeof f.code, 'string');
      assert.equal(typeof f.anchor, 'string');
      assert.equal(typeof f.message, 'string');
      assert.equal(typeof f.remediation, 'string');
    }
  });

  // Contract 4: DeAiAuditReport
  const deai = scanDeAi(manuscript, { venueSpec });
  check('Contract 4: DeAiAuditReport', () => {
    assert.equal(deai.schemaVersion, '1.0.0');
    assert.equal(typeof deai.subfield, 'string');
    assert.equal(deai.baselineComparison.baselineCorpus, 'pre2023-cs-verified (<=2022-11-30)');
    assert.equal(typeof deai.baselineComparison.sentenceLengthMean.manuscript, 'number');
    assert.equal(typeof deai.baselineComparison.sentenceLengthBurstinessCv.manuscript, 'number');
    assert.equal(typeof deai.baselineComparison.lexicalDiversityGuiraud.manuscript, 'number');
    assert.equal(typeof deai.baselineComparison.emDashPer1kWords.manuscript, 'number');
    assert.equal(typeof deai.baselineComparison.aiLexicalRatePer10k.pre2023Mean, 'number');
    assert.equal(typeof deai.layerScores.lexical, 'number');
    assert.equal(typeof deai.layerScores.syntacticCadence, 'number');
    assert.equal(typeof deai.layerScores.discourseRhetorical, 'number');
    assert.equal(typeof deai.layerScores.scientificSubstance, 'number');
    assert.equal(typeof deai.overallFlavorIndex, 'number');
    assert.ok(['LOW', 'MODERATE', 'HIGH_REVIEWER_FATIGUE'].includes(deai.riskBand));
    assert.ok(Array.isArray(deai.findings));
    assert.ok(Array.isArray(deai.blockedSnakeOilWarnings));
  });

  // Run full Mode B offline roundtable to verify Contracts 5, 6, 7
  const decisionReport = await runApiRoundtable({
    manuscript,
    venueSpec,
    tier0Report: tier0,
    deaiReport: deai,
    tier: 'fast',
    roundtableMode: 'api',
    model: 'mock/deterministic',
    forcePastTier0: true,
  });

  // Contract 5: BlindSeatBallot
  check('Contract 5: BlindSeatBallot', () => {
    assert.ok(Array.isArray(decisionReport.r1BlindBallots) && decisionReport.r1BlindBallots.length >= 2);
    for (const ballot of decisionReport.r1BlindBallots) {
      const valid = validateBallotShape(ballot);
      assert.equal(valid.ok, true, `R1 ballot invalid: ${JSON.stringify(valid.errors)}`);
      assert.equal(ballot.schemaVersion, '1.0.0');
      assert.equal(ballot.round, 'r1_blind');
      assert.equal(ballot.blindIsolated, true);
      assert.match(ballot.dossierSha256, /^[0-9a-f]{64}$/);
    }
    assert.ok(Array.isArray(decisionReport.r3FinalBallots) && decisionReport.r3FinalBallots.length >= 2);
    for (const ballot of decisionReport.r3FinalBallots) {
      const valid = validateBallotShape(ballot);
      assert.equal(valid.ok, true, `R3 ballot invalid: ${JSON.stringify(valid.errors)}`);
      assert.equal(ballot.round, 'r3_rescore');
    }
  });

  // Contract 6: RoundtableEvent & AntiFluffLintResult
  check('Contract 6: RoundtableEvent & AntiFluffLintResult', () => {
    const trace = decisionReport.roundtableTrace;
    assert.ok(trace && Array.isArray(trace.events) && trace.events.length >= 4);
    assert.equal(trace.eventsCount, trace.events.length);
    for (const ev of trace.events) {
      assert.equal(typeof ev.seq, 'number');
      assert.equal(typeof ev.ts, 'string');
      assert.ok(VALID_EVENT_TYPES.includes(ev.type), `Invalid event type: ${ev.type}`);
      if (ev.phase) {
        assert.ok(ROUNDTABLE_PHASES.includes(ev.phase), `Invalid phase: ${ev.phase}`);
      }
    }
    const lintRes = lintSubmission('Great point! I completely agree with Reviewer 1.', { phase: 'r2_cross_exam' });
    assert.equal(lintRes.blocked, true);
    assert.ok(lintRes.gates.includes('fluff_pleasantry'));
  });

  // Contract 7: AreaChairDecisionReport
  check('Contract 7: AreaChairDecisionReport', () => {
    assert.equal(decisionReport.schemaVersion, '1.0.0');
    assert.equal(decisionReport.status, 'COMPLETED');
    assert.equal(typeof decisionReport.runId, 'string');
    assert.equal(decisionReport.venue.id, 'neurips');
    assert.match(decisionReport.dossier.dossierSha256, /^[0-9a-f]{64}$/);
    assert.equal(decisionReport.seal.sealed, true);
    assert.match(decisionReport.seal.sealSha256, /^[0-9a-f]{64}$/);
    assert.ok(['ACCEPT', 'MINOR_REVISION', 'MAJOR_REVISION', 'REJECT', 'PARTIAL_HALTED', 'CONDITIONAL_INCOMPLETE_PACKAGE'].includes(decisionReport.mathGate.verdict));
    assert.equal(typeof decisionReport.mathGate.meanEffectiveScore, 'number');
    assert.equal(typeof decisionReport.mathGate.globalDMin, 'number');
    assert.equal(decisionReport.acMetaReview.cannotOverrideMathGate, true);
    assert.equal(typeof decisionReport.acMetaReview.summary, 'string');
    assert.ok(Array.isArray(decisionReport.revisionPlan.items));
    assert.ok(['HEALTHY', 'UNDETERMINED', 'RUBBER_STAMP_ALERT'].includes(decisionReport.rubberStampHealth.status));
    assert.equal(decisionReport.rubberStampHealth.thresholdNMin, 14);
    assert.equal(typeof decisionReport.budget.callsMade, 'number');
    assert.equal(typeof decisionReport.budget.actualCostUsd, 'number');
  });

  // Contract 8: ManuscriptReadinessReport (standalone & wired non-breakingly on tier0.readinessSignals)
  check('Contract 8: ManuscriptReadinessReport', () => {
    const standalone = assessManuscriptReadiness(manuscript, venueSpec);
    for (const rdy of [standalone, tier0.readinessSignals]) {
      assert.ok(rdy, 'readinessSignals must be populated');
      assert.equal(rdy.schemaVersion, READINESS_SCHEMA_VERSION);
      assert.equal(rdy.venueId, 'neurips');
      assert.ok(['full_text', 'abstract_only'].includes(rdy.inputScope));
      assert.ok(typeof rdy.overallScore === 'number' && rdy.overallScore >= 0 && rdy.overallScore <= 100);
      assert.equal(rdy.overallScore, rdy.readinessScore);
      assert.ok(typeof rdy.rejectionRiskScore === 'number' && rdy.rejectionRiskScore >= 0 && rdy.rejectionRiskScore <= 100);
      assert.ok(['STRONG', 'COMPETITIVE', 'BORDERLINE', 'HIGH_RISK'].includes(rdy.readinessBand));
      assert.ok(Array.isArray(rdy.signals) && rdy.signals.length === READINESS_SIGNAL_IDS.length);
      assert.ok(Array.isArray(rdy.topStrengths) && Array.isArray(rdy.topRisks));
      assert.equal(typeof rdy.calibrationNote, 'string');
    }
    assert.equal(tier0.summary.readinessScore, tier0.readinessSignals.overallScore);
  });

  // Contract 9: ReviewerQualityAudit, ReviewAiSlop & v0.3.0 Calibrated AC Math Gate
  const iclrSpec = getVenue('iclr', ROOT_DIR);
  const sampleIclrReviews = [
    {
      review_id: 'r1',
      reviewer_id: 'Rev_1',
      rating_raw: 8,
      rating_scale_max: 10,
      rating_norm_10: 8,
      confidence_raw: 4,
      confidence_scale_max: 5,
      soundness: 3,
      presentation: 3,
      contribution: 4,
      text: 'Section 3 derives Eq. (1) cleanly and Table 1 ablations across 5 seeds validate the 41.2% tail-latency gain on 64 GPUs. Figure 1 clearly illustrates the latency CDF across load regimes. Minor question: what is metadata overhead below 64 tokens?',
      word_count: 140,
    },
    {
      review_id: 'r2',
      reviewer_id: 'Rev_2',
      rating_raw: 6,
      rating_scale_max: 10,
      rating_norm_10: 6,
      confidence_raw: 4,
      confidence_scale_max: 5,
      soundness: 3,
      presentation: 3,
      contribution: 3,
      text: 'The cache partitioning formulation in Section 3 is practical and Table 1 confirms consistent improvements across ShareGPT and BurstGPT traces with t(28)=3.42, p=0.0019. Clarifying dynamic block sizes in Section 4 would help.',
      word_count: 130,
    },
    {
      review_id: 'r3',
      reviewer_id: 'Rev_3',
      rating_raw: 3,
      rating_scale_max: 10,
      rating_norm_10: 3,
      confidence_raw: 5,
      confidence_scale_max: 5,
      soundness: 3,
      presentation: 3,
      contribution: 3,
      text: 'Too incremental. Needs more experiments.',
      word_count: 5,
    },
  ];
  check('Contract 9: ReviewerQualityAudit & v0.3.0 Calibrated AC Math Gate', () => {
    const slop = scoreReviewAiSlop(sampleIclrReviews[0].text);
    assert.equal(slop.schemaVersion, '1.0.0');
    assert.ok(typeof slop.score === 'number' && slop.score >= 0 && slop.score <= 100);
    assert.ok(['LOW', 'MODERATE', 'HIGH_AI_SLOP'].includes(slop.riskBand));
    assert.equal(typeof slop.flagged, 'boolean');

    const panelAudit = auditPanelQuality(sampleIclrReviews, { expectFullProse: true }, { inputFormat: 'openreview' });
    assert.equal(panelAudit.schemaVersion, QUALITY_SCHEMA_VERSION);
    assert.equal(panelAudit.seatCount, 3);
    assert.ok(Array.isArray(panelAudit.seatAudits) && panelAudit.seatAudits.length === 3);
    assert.ok(panelAudit.flaggedSeatIds.includes('Rev_3') || panelAudit.excludedSeatIds.includes('Rev_3'), 'Shallow contradictory outlier Rev_3 must be flagged/excluded');

    const v03Gate = evaluateOpenReviewPanel({ year: 2024, reviews: sampleIclrReviews, discussions: [] }, iclrSpec, { denoiseMode: 'weighted' });
    assert.ok(typeof v03Gate.acceptProbability === 'number' && v03Gate.acceptProbability >= 0 && v03Gate.acceptProbability <= 1);
    assert.ok(['oral', 'spotlight', 'poster', 'reject', 'halted'].includes(v03Gate.tierPrediction));
    const tp = v03Gate.tierProbabilities;
    assert.ok(tp && Math.abs(tp.oral + tp.spotlight + tp.poster + tp.reject - 1) < 1e-4, 'tierProbabilities must form a valid simplex');
    assert.ok(Array.isArray(v03Gate.ruleTrace) && v03Gate.ruleTrace.length >= 9);
    assert.ok(v03Gate.qualityAudit && v03Gate.qualityAudit.schemaVersion === QUALITY_SCHEMA_VERSION);
  });

  // Contract 10: IclrBenchmarkReport (live end-to-end 6-method dual-regime run)
  const benchFixtures = [
    { paper_id: 'iclr2024:c1', forum_id: 'c1', venue: 'ICLR', year: 2024, decision_binary: 'accept', decision_tier: 'spotlight', reviews: sampleIclrReviews, discussions: [] },
    {
      paper_id: 'iclr2026:c2',
      forum_id: 'c2',
      venue: 'ICLR',
      year: 2026,
      decision_binary: 'reject',
      decision_tier: 'reject',
      reviews: [
        { review_id: 'b1', reviewer_id: 'R1', rating_raw: 0, rating_scale_max: 10, rating_norm_10: 0, confidence_raw: 4, confidence_scale_max: 5, soundness: 1, presentation: 2, contribution: 1, text: 'Theorem 1 proof breaks on step 3 because assumption A2 contradicts Eq. (4) and Table 2 leaks test labels.', word_count: 140 },
        { review_id: 'b2', reviewer_id: 'R2', rating_raw: 2, rating_scale_max: 10, rating_norm_10: 2, confidence_raw: 4, confidence_scale_max: 5, soundness: 2, presentation: 2, contribution: 2, text: 'Section 4 lacks strong baselines and Table 1 shows no variance across random seeds.', word_count: 120 },
        { review_id: 'b3', reviewer_id: 'R3', rating_raw: 4, rating_scale_max: 10, rating_norm_10: 4, confidence_raw: 3, confidence_scale_max: 5, soundness: 2, presentation: 3, contribution: 2, text: 'Borderline reject due to incomplete ablations in Section 4.2 and Figure 2.', word_count: 110 },
      ],
      discussions: [],
    },
  ];
  const benchReport = await runIclrBenchmark(benchFixtures, { denoise: true, bootstrapResamples: 20, seed: 20261225, venueSpec: iclrSpec });
  check('Contract 10: IclrBenchmarkReport', () => {
    assert.equal(benchReport.schemaVersion, BENCHMARK_SCHEMA_VERSION);
    assert.deepEqual(benchReport.methods, [...BENCHMARK_METHODS]);
    assert.equal(benchReport.dataset.evaluated, 2);
    assert.ok(benchReport.regimes.all_reviewers && benchReport.regimes.clean_consensus);
    assert.equal(benchReport.regimes.all_reviewers.methodsEvaluated.length, 6);
    assert.equal(benchReport.regimes.clean_consensus.methodsEvaluated.length, 6);
    assert.ok(benchReport.badReviewerAudit && benchReport.badReviewerAudit.reviewsAudited === 6);
  });

  if (process.argv.includes('--json')) {
    console.log(JSON.stringify({ ok: true, contractsVerified: results.length, results }, null, 2));
  } else {
    console.log(`[verify-contracts] PASS — Verified all ${results.length}/${results.length} inter-module JSON contracts (schemaVersion 1.0.0).`);
    for (const r of results) {
      console.log(`  - ${r.contract}: ${r.status}`);
    }
  }
}

main().catch((err) => {
  console.error(`[verify-contracts] FAIL — ${err.stack || err.message}`);
  process.exit(1);
});
