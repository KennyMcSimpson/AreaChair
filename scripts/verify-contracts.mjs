#!/usr/bin/env node
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ingestManuscript } from '../src/core/ingest.mjs';
import { getVenue, VALID_SUBFIELDS } from '../src/core/registry.mjs';
import { runTier0Preflight } from '../src/tier0/preflight.mjs';
import { scanDeAi } from '../src/coach/deai-scanner.mjs';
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

  if (process.argv.includes('--json')) {
    console.log(JSON.stringify({ ok: true, contractsVerified: results.length, results }, null, 2));
  } else {
    console.log(`[verify-contracts] PASS — Verified all ${results.length}/7 inter-module JSON contracts (schemaVersion 1.0.0).`);
    for (const r of results) {
      console.log(`  - ${r.contract}: ${r.status}`);
    }
  }
}

main().catch((err) => {
  console.error(`[verify-contracts] FAIL — ${err.stack || err.message}`);
  process.exit(1);
});
