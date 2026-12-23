import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  VALID_SUBFIELDS,
  validateRegistry,
  listVenues,
  getVenue,
  getSubfieldSoul,
} from '../src/core/registry.mjs';
import { matchVenues } from '../src/core/venue-matcher.mjs';
import { diffVenues } from '../src/core/venue-diff.mjs';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

describe('52-venue 3D YAML registry, aliases, and provenance TTL negative control', () => {
  it('validates all 52 CORE A/A* venues across all 9 CS subfields with 52/52 unique review forms', () => {
    const res = validateRegistry(ROOT_DIR);
    assert.equal(res.valid, true, `Registry errors: ${res.errors.join('; ')}`);
    assert.equal(res.venueCount, 52);
    assert.equal(res.subfieldCount, 9);
    assert.equal(res.uniqueReviewFormCount, 52);
    assert.equal(res.staleCount, 0);
    assert.equal(res.errors.length, 0);

    for (const sf of VALID_SUBFIELDS) {
      const soul = getSubfieldSoul(sf, ROOT_DIR);
      assert.ok(soul, `Missing soul for ${sf}`);
      const venues = listVenues({ subfield: sf }, ROOT_DIR);
      assert.ok(venues.length >= 4, `Subfield ${sf} has fewer than 4 venues`);
    }
  });

  it('resolves canonical IDs and community aliases cleanly', () => {
    assert.equal(getVenue('oakland', ROOT_DIR)?.id, 'ieee-sp');
    assert.equal(getVenue('IEEE S&P', ROOT_DIR)?.id, 'ieee-sp');
    assert.equal(getVenue('pvldb', ROOT_DIR)?.id, 'vldb');
    assert.equal(getVenue('NeurIPS', ROOT_DIR)?.id, 'neurips');
    assert.equal(getVenue('usenix-sec', ROOT_DIR)?.id || getVenue('usenix-security', ROOT_DIR)?.id, 'usenix-security');
    assert.equal(getVenue('nonexistent-venue-xyz', ROOT_DIR), null);
  });

  it('triggers stale provenance warnings when current time exceeds 180-day TTL (negative control)', () => {
    const futureCheck = validateRegistry(ROOT_DIR, { now: '2030-01-01T00:00:00Z' });
    assert.equal(futureCheck.staleCount, 52);
    assert.ok(futureCheck.warnings.length >= 52);
  });
});

describe('9-subfield zero-cost venue auto-matcher accuracy', () => {
  const SUBFIELD_PROBES = [
    {
      expectedSubfield: 'ai-ml',
      text: 'We prove minimax convergence rates and PAC generalization bounds for offline reinforcement learning with transformer policy gradients and multi-seed ablations across standard benchmarks.',
    },
    {
      expectedSubfield: 'cv',
      text: 'We introduce a 3D Gaussian splatting and neural radiance field method for real-time novel view synthesis and semantic segmentation on ScanNet and COCO, improving PSNR, SSIM, LPIPS, and mIoU.',
    },
    {
      expectedSubfield: 'nlp',
      text: 'We study multilingual chain-of-thought hallucination and inter-annotator agreement in large language models across machine translation and question answering benchmarks with BLEU, ROUGE, and human evaluation.',
    },
    {
      expectedSubfield: 'systems-net-arch',
      text: 'We design a Linux kernel eBPF and RDMA-accelerated NVMe storage system that cuts p99 tail latency and SSD write amplification under datacenter production traces while preserving crash consistency across fsync.',
    },
    {
      expectedSubfield: 'security-privacy',
      text: 'We formalize an adaptive adversary threat model for cache timing side-channel exploits against trusted execution enclaves, report vulnerabilities via responsible disclosure, and prove differential privacy guarantees.',
    },
    {
      expectedSubfield: 'se-pl',
      text: 'We present a gradual type system with operational semantics and mechanized progress and preservation soundness proofs in Coq, plus an LLVM static analysis compiler pass validated on real-world pull requests.',
    },
    {
      expectedSubfield: 'db-dm-ir',
      text: 'We build an MVCC LSM-tree relational database query optimizer evaluated on TPC-C, TPC-H, and YCSB against tuned PostgreSQL and RocksDB, alongside dense retrieval ranking evaluated on MS MARCO and BEIR with NDCG.',
    },
    {
      expectedSubfield: 'hci-graphics',
      text: 'We ran an IRB-approved semi-structured interview and thematic analysis user study with 32 participants co-designing an accessible interactive authoring tool, reporting usability and positionality.',
    },
    {
      expectedSubfield: 'theory-robotics',
      text: 'We prove tight upper and lower bounds for sublinear dynamic graph approximation algorithms under the Strong Exponential Time Hypothesis (SETH) and 3-SUM hardness barriers, with a full technical overview.',
    },
  ];

  for (const probe of SUBFIELD_PROBES) {
    it(`routes ${probe.expectedSubfield} manuscript accurately to its CS subfield`, () => {
      const res = matchVenues(probe.text, { top: 6, rootDir: ROOT_DIR });
      assert.ok(res.matches.length > 0);
      assert.equal(
        res.detectedSubfields[0]?.subfield,
        probe.expectedSubfield,
        `Expected detectedSubfields[0]=${probe.expectedSubfield}, got ${res.detectedSubfields[0]?.subfield} (top match: ${res.matches[0]?.venueId})`,
      );
      assert.ok(
        res.matches.slice(0, 3).some((m) => m.subfield === probe.expectedSubfield),
        `Expected top-3 venues to include ${probe.expectedSubfield}`,
      );
    });
  }
});

describe('Cross-venue retargeting structural diff engine', () => {
  it('flags >=30% extension requirement and double-to-single blind flip for conference -> archival journal', () => {
    const diff = diffVenues('cvpr', 'tpami', ROOT_DIR);
    assert.equal(diff.from.id, 'cvpr');
    assert.equal(diff.to.id, 'tpami');
    assert.equal(diff.kindTransition.type, 'conference_to_journal');
    assert.equal(diff.kindTransition.extensionRequirement.required, true);
    assert.ok(diff.kindTransition.extensionRequirement.minNewContentPct >= 30);
    assert.equal(diff.blindingFlip.changed, true);
    assert.equal(diff.blindingFlip.from, 'double-blind');
    assert.equal(diff.blindingFlip.to, 'single-blind');
    assert.ok(diff.migrationChecklist.some((c) => c.category === 'journal_extension' && c.priority === 'P0'));
  });

  it('flags prohibited conference-extension policy when targeting TMLR from a conference', () => {
    const diff = diffVenues('neurips', 'tmlr', ROOT_DIR);
    assert.equal(diff.kindTransition.extensionRequirement.prohibited, true);
    assert.ok(diff.migrationChecklist.some((c) => c.category === 'policy_blocker' && c.priority === 'P0'));
  });

  it('detects single-blind to double-blind anonymization flip (ICRA -> RSS)', () => {
    const diff = diffVenues('icra', 'rss', ROOT_DIR);
    assert.equal(diff.blindingFlip.changed, true);
    assert.equal(diff.blindingFlip.from, 'single-blind');
    assert.equal(diff.blindingFlip.to, 'double-blind');
    assert.ok(diff.migrationChecklist.some((c) => c.category === 'blinding' && c.priority === 'P0'));
  });

  it('throws VENUE_NOT_FOUND for unknown venue IDs', () => {
    assert.throws(() => diffVenues('neurips', 'unknown-conf-99', ROOT_DIR), (err) => err.code === 'VENUE_NOT_FOUND');
  });

  it('filters venues cleanly by kind (conference vs journal), CORE rank, and keyword query', () => {
    const journals = listVenues({ kind: 'journal' }, ROOT_DIR);
    const conferences = listVenues({ kind: 'conference' }, ROOT_DIR);
    assert.equal(journals.length + conferences.length, 52);
    assert.ok(journals.length >= 9);

    const aStar = listVenues({ core: 'A*' }, ROOT_DIR);
    assert.ok(aStar.length >= 40);

    const secQuery = listVenues({ query: 'oakland' }, ROOT_DIR);
    assert.ok(secQuery.some((v) => v.id === 'ieee-sp'));
  });

  it('detects length compression when retargeting longer conference to tighter AAAI 7-page cap', () => {
    const diff = diffVenues('osdi', 'aaai', ROOT_DIR);
    assert.equal(diff.lengthDelta.direction, 'shrink');
    assert.ok(diff.lengthDelta.pageDelta < 0);
    assert.ok(diff.migrationChecklist.some((c) => c.category === 'length_cut' && c.priority === 'P0'));
  });
});
