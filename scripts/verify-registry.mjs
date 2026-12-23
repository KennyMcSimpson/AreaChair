#!/usr/bin/env node
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { VALID_SUBFIELDS, validateRegistry, listVenues } from '../src/core/registry.mjs';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA_DIR = path.join(ROOT_DIR, 'data');

function sha256File(filePath) {
  const buf = fs.readFileSync(filePath);
  return {
    bytes: buf.length,
    sha256: crypto.createHash('sha256').update(buf).digest('hex'),
  };
}

function main() {
  const errors = [];
  const warnings = [];

  // 1. Validate 3D YAML registry (publishers x subfield souls x 52 venues)
  const regResult = validateRegistry(ROOT_DIR);
  if (!regResult.valid) {
    errors.push(...regResult.errors);
  }
  warnings.push(...regResult.warnings);

  if (regResult.venueCount !== 52) {
    errors.push(`Expected exactly 52 venues, got ${regResult.venueCount}`);
  }
  if (regResult.subfieldCount !== 9) {
    errors.push(`Expected exactly 9 CS subfields, got ${regResult.subfieldCount}`);
  }
  if (regResult.uniqueReviewFormCount !== 52) {
    errors.push(`Expected 52/52 unique review forms, got ${regResult.uniqueReviewFormCount}`);
  }
  if (regResult.staleCount > 0) {
    errors.push(`Registry contains ${regResult.staleCount} expired provenance TTL venue(s).`);
  }

  // Verify every subfield has >= 4 registered venues
  const perSubfield = {};
  for (const sf of VALID_SUBFIELDS) {
    const count = listVenues({ subfield: sf }, ROOT_DIR).length;
    perSubfield[sf] = count;
    if (count < 4) {
      errors.push(`Subfield "${sf}" has only ${count} venue(s) (expected >= 4).`);
    }
  }

  // 2. Verify data/corpus-manifest.json and SHA-256 checksums of all frozen data files
  const manifestPath = path.join(DATA_DIR, 'corpus-manifest.json');
  const verifiedDataFiles = [];

  if (!fs.existsSync(manifestPath)) {
    errors.push('Missing data/corpus-manifest.json');
  } else {
    let manifest;
    try {
      manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    } catch (err) {
      errors.push(`Invalid JSON in data/corpus-manifest.json: ${err.message}`);
    }

    if (manifest) {
      if (manifest.schemaVersion !== '1.0.0') {
        errors.push(`Unexpected corpus-manifest schemaVersion: ${manifest.schemaVersion}`);
      }
      const preCount = manifest.corpora?.pre2023_clean_baseline?.paper_count;
      const postCount = manifest.corpora?.post2023_comparison?.paper_count;
      const orCount = manifest.corpora?.openreview_review_cohort?.paper_count;
      if (preCount !== 656) errors.push(`Expected 656 pre-2023 baseline papers in manifest, got ${preCount}`);
      if (postCount !== 424) errors.push(`Expected 424 post-2023 comparison papers in manifest, got ${postCount}`);
      if (orCount !== 143) errors.push(`Expected 143 OpenReview cohort papers in manifest, got ${orCount}`);

      const frozen = manifest.frozen_data_files || {};
      const expectedFiles = Object.keys(frozen);
      if (expectedFiles.length < 5) {
        errors.push(`Expected at least 5 frozen data files in corpus-manifest.json, found ${expectedFiles.length}`);
      }

      for (const filename of expectedFiles) {
        const expected = frozen[filename];
        const fullPath = path.join(DATA_DIR, filename);
        if (!fs.existsSync(fullPath)) {
          errors.push(`Missing frozen data file: data/${filename}`);
          continue;
        }
        const actual = sha256File(fullPath);
        if (actual.sha256 !== expected.sha256) {
          errors.push(`SHA-256 mismatch for data/${filename}: expected ${expected.sha256}, got ${actual.sha256}`);
        }
        if (typeof expected.bytes === 'number' && actual.bytes !== expected.bytes) {
          errors.push(`Byte size mismatch for data/${filename}: expected ${expected.bytes}, got ${actual.bytes}`);
        }
        try {
          JSON.parse(fs.readFileSync(fullPath, 'utf8'));
        } catch (err) {
          errors.push(`JSON parse failure in data/${filename}: ${err.message}`);
        }
        verifiedDataFiles.push({
          file: filename,
          bytes: actual.bytes,
          sha256: actual.sha256,
        });
      }

      // Verify all JSON files present in data/ are accounted for
      const onDisk = fs.readdirSync(DATA_DIR).filter((f) => f.endsWith('.json')).sort();
      for (const file of onDisk) {
        if (file !== 'corpus-manifest.json' && !Object.prototype.hasOwnProperty.call(frozen, file)) {
          errors.push(`Unmanifested JSON file in data/: ${file}`);
        }
      }
    }
  }

  const report = {
    ok: errors.length === 0,
    venueCount: regResult.venueCount,
    subfieldCount: regResult.subfieldCount,
    publisherCount: regResult.publisherCount,
    uniqueReviewFormCount: regResult.uniqueReviewFormCount,
    staleCount: regResult.staleCount,
    perSubfield,
    verifiedDataFilesCount: verifiedDataFiles.length,
    verifiedDataFiles,
    warnings,
    errors,
  };

  if (process.argv.includes('--json')) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(
      `[verify-registry] Venues: ${regResult.venueCount}/52 | Subfields: ${regResult.subfieldCount}/9 | Unique Forms: ${regResult.uniqueReviewFormCount}/52 | Frozen Data Files Verified: ${verifiedDataFiles.length} (+ manifest).`,
    );
    if (errors.length === 0) {
      console.log('[verify-registry] PASS — All 52 CORE A/A* venues, provenance URLs, TTLs, and empirical dataset SHA-256 hashes verified.');
    } else {
      console.error(`[verify-registry] FAIL — ${errors.length} error(s):`);
      for (const e of errors) {
        console.error(`  - ${e}`);
      }
    }
  }

  process.exit(errors.length === 0 ? 0 : 1);
}

main();
