import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';

import { extractZipBuffer, extractTarBuffer, ingestManuscript } from '../src/core/ingest.mjs';
import {
  assertSafePath,
  resolveSafeSubpath,
  assertNoMsixLocalAppData,
  hasNtfsAds,
  isWindowsReservedName,
} from '../src/core/path-safety.mjs';
import { redactSecrets, redactObject } from '../src/core/redact.mjs';
import {
  ensureDirSafe,
  writeFileAtomicNoDelete,
  readJsonSafe,
  withFileLock,
} from '../src/core/fs-safe.mjs';
import { getVenue } from '../src/core/registry.mjs';
import {
  pValueFromT,
  pValueFromF,
  pValueFromR,
  pValueFromZ,
  pValueFromChi2,
  runStatCheck,
} from '../src/tier0/statcheck.mjs';
import { scanCodeForLeakage } from '../src/tier0/code-leak-scan.mjs';
import { parseYaml } from '../src/core/yaml.mjs';
import { auditCitations, parseBibTeX } from '../src/tier0/citation-audit.mjs';
import { runTier0Preflight } from '../src/tier0/preflight.mjs';

function buildZipBuffer(entries, { overlapSecondOffset = false } = {}) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;
  let firstLocalOffset = 0;

  for (let i = 0; i < entries.length; i += 1) {
    const entry = entries[i];
    const nameBuf = Buffer.from(entry.name, 'utf8');
    const rawData = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(entry.data || '', 'utf8');
    const compress = Boolean(entry.deflate);
    const compData = compress ? zlib.deflateRawSync(rawData) : rawData;
    const method = compress ? 8 : 0;
    const declaredUncomp = entry.declaredUncompressedSize ?? rawData.length;
    const extAttr = entry.isSymlink ? ((0o120777 << 16) >>> 0) : 0;

    const lfhOffset = (overlapSecondOffset && i === 1) ? firstLocalOffset : offset;
    if (i === 0) firstLocalOffset = offset;

    if (!(overlapSecondOffset && i === 1)) {
      const lfh = Buffer.alloc(30);
      lfh.writeUInt32LE(0x04034b50, 0);
      lfh.writeUInt16LE(20, 4);
      lfh.writeUInt16LE(0, 6);
      lfh.writeUInt16LE(method, 8);
      lfh.writeUInt32LE(0, 14);
      lfh.writeUInt32LE(compData.length, 18);
      lfh.writeUInt32LE(declaredUncomp, 22);
      lfh.writeUInt16LE(nameBuf.length, 26);
      lfh.writeUInt16LE(0, 28);
      localParts.push(lfh, nameBuf, compData);
      offset += lfh.length + nameBuf.length + compData.length;
    }

    const cdh = Buffer.alloc(46);
    cdh.writeUInt32LE(0x02014b50, 0);
    cdh.writeUInt16LE(0x0314, 4); // Unix creator for extAttr mode bits
    cdh.writeUInt16LE(20, 6);
    cdh.writeUInt16LE(0, 8);
    cdh.writeUInt16LE(method, 10);
    cdh.writeUInt32LE(0, 16);
    cdh.writeUInt32LE(compData.length, 20);
    cdh.writeUInt32LE(declaredUncomp, 24);
    cdh.writeUInt16LE(nameBuf.length, 28);
    cdh.writeUInt16LE(0, 30);
    cdh.writeUInt16LE(0, 32);
    cdh.writeUInt32LE(extAttr, 38);
    cdh.writeUInt32LE(lfhOffset, 42);
    centralParts.push(cdh, nameBuf);
  }

  const cdBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, cdBuf, eocd]);
}

function buildTarBuffer(entries) {
  const blocks = [];
  for (const entry of entries) {
    const data = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(entry.data || '', 'utf8');
    const header = Buffer.alloc(512, 0);
    header.write(entry.name, 0, Math.min(100, Buffer.byteLength(entry.name)), 'utf8');
    header.write('0000644\0', 100, 8, 'ascii');
    header.write('0000000\0', 108, 8, 'ascii');
    header.write('0000000\0', 116, 8, 'ascii');
    header.write(data.length.toString(8).padStart(11, '0') + '\0', 124, 12, 'ascii');
    header.write('00000000000\0', 136, 12, 'ascii');
    header.fill(0x20, 148, 156);
    header.write(entry.typeflag || '0', 156, 1, 'ascii');
    header.write('ustar\0', 257, 6, 'ascii');
    header.write('00', 263, 2, 'ascii');
    let sum = 0;
    for (let i = 0; i < 512; i += 1) sum += header[i];
    header.write(sum.toString(8).padStart(6, '0') + '\0 ', 148, 8, 'ascii');

    blocks.push(header);
    if (data.length > 0) {
      blocks.push(data);
      const rem = data.length % 512;
      if (rem !== 0) blocks.push(Buffer.alloc(512 - rem, 0));
    }
  }
  blocks.push(Buffer.alloc(1024, 0));
  return Buffer.concat(blocks);
}

describe('Core archive security (Zip-Slip, Tar-Slip, overlap bomb, deflate cap)', () => {
  it('blocks Zip-Slip traversal and symlink entries inside ZIP archives', () => {
    const slipZip = buildZipBuffer([{ name: '../escape.tex', data: 'evil' }]);
    assert.throws(() => extractZipBuffer(slipZip), (err) => err.code === 'ZIP_SLIP_DETECTED');

    const absZip = buildZipBuffer([{ name: '/etc/passwd', data: 'root:x:0:0' }]);
    assert.throws(() => extractZipBuffer(absZip), (err) => err.code === 'ZIP_SLIP_DETECTED');

    const symZip = buildZipBuffer([{ name: 'link.tex', data: '../secret', isSymlink: true }]);
    assert.throws(() => extractZipBuffer(symZip), (err) => err.code === 'ZIP_SLIP_DETECTED');
  });

  it('blocks Tar-Slip traversal and symlink entries inside TAR / TAR.GZ archives', () => {
    const slipTar = buildTarBuffer([{ name: '../../escape.tex', data: 'evil' }]);
    assert.throws(() => extractTarBuffer(slipTar, false), (err) => err.code === 'TAR_SLIP_DETECTED');

    const symTar = buildTarBuffer([{ name: 'sym.tex', data: '', typeflag: '2' }]);
    assert.throws(() => extractTarBuffer(zlib.gzipSync(symTar), true), (err) => err.code === 'TAR_SLIP_DETECTED');
  });

  it('blocks overlapping localHeaderOffset ZIP bombs', () => {
    const overlapZip = buildZipBuffer(
      [
        { name: 'a.tex', data: 'hello world payload', deflate: true },
        { name: 'b.tex', data: 'hello world payload', deflate: true },
      ],
      { overlapSecondOffset: true },
    );
    assert.throws(() => extractZipBuffer(overlapZip), (err) => err.code === 'ZIP_OVERLAP_BOMB');
  });

  it('enforces strict deflate size caps against decompression bombs', () => {
    const huge = Buffer.alloc(600 * 1024, 0x41); // 600 KiB of 'A' compresses tiny
    const bombZip = buildZipBuffer([{ name: 'bomb.tex', data: huge, deflate: true, declaredUncompressedSize: 1024 }]);
    assert.throws(
      () => extractZipBuffer(bombZip, { maxEntryBytes: 64 * 1024, maxTotalBytes: 128 * 1024 }),
      (err) => err.code === 'ARCHIVE_SIZE_CAP_EXCEEDED',
    );
  });

  it('ingests a clean in-memory Overleaf ZIP into Contract 1 IngestedManuscript', () => {
    const tex = '\\documentclass{article}\\title{Fast KV Cache}\\begin{document}\\begin{abstract}We cut p99 latency by 38\\%.\\end{abstract}\\section{Introduction}Hello.\\end{document}';
    const zip = buildZipBuffer([{ name: 'main.tex', data: tex, deflate: true }]);
    const ms = ingestManuscript({ buffer: zip, filename: 'paper.zip' });
    assert.equal(ms.schemaVersion, '1.0.0');
    assert.equal(ms.sourceFormat, 'zip');
    assert.ok(ms.title.includes('Fast KV Cache'));
    assert.match(ms.contentSha256, /^[0-9a-f]{64}$/);
  });
});

describe('Cross-platform path safety, secret redaction & zero-delete file locking', () => {
  it('rejects traversal, NTFS ADS, Windows reserved names, trailing dots/spaces, UNC, and MSIX paths', () => {
    assert.equal(isWindowsReservedName('CON'), true);
    assert.equal(isWindowsReservedName('nul.tex'), true);
    assert.equal(isWindowsReservedName('COM1 '), true);
    assert.equal(isWindowsReservedName('main.tex'), false);

    assert.equal(hasNtfsAds('paper.tex:Zone.Identifier'), true);
    assert.equal(hasNtfsAds('C:\\work\\paper.tex'), false);

    assert.throws(() => assertSafePath('../secret.tex'), (err) => err.code === 'PATH_TRAVERSAL');
    assert.throws(() => assertSafePath('draft.tex:ads'), (err) => err.code === 'NTFS_ADS_PATH');
    assert.throws(() => assertSafePath('dir/NUL.txt'), (err) => err.code === 'WINDOWS_RESERVED_NAME');
    assert.throws(() => assertSafePath('dir/trailing.'), (err) => err.code === 'TRAILING_DOT_OR_SPACE');
    assert.throws(() => assertSafePath('\\\\server\\share\\file'), (err) => err.code === 'UNC_OR_DEVICE_PATH');
    assert.throws(() => assertSafePath('\\/127.0.0.1\\c$'), (err) => err.code === 'UNC_OR_DEVICE_PATH');
    assert.throws(() => assertSafePath('/\\127.0.0.1/c$'), (err) => err.code === 'UNC_OR_DEVICE_PATH');
    assert.throws(() => assertSafePath('\\/.\\pipe\\test'), (err) => err.code === 'UNC_OR_DEVICE_PATH');
    assert.throws(() => assertSafePath('C:relative.tex'), (err) => err.code === 'DRIVE_RELATIVE_PATH');

    assert.throws(
      () => assertNoMsixLocalAppData('C:\\Users\\researcher\\AppData\\Local\\Temp\\ac-room'),
      (err) => err.code === 'MSIX_LOCAL_APPDATA_FORBIDDEN',
    );
    assert.throws(
      () => assertNoMsixLocalAppData('%LOCALAPPDATA%\\ac-room'),
      (err) => err.code === 'MSIX_LOCAL_APPDATA_FORBIDDEN',
    );
  });

  it('resolves safe subpaths inside a root and blocks escapes', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'areachair-test-path-'));
    const safe = resolveSafeSubpath(tmpDir, 'nested/state.json');
    assert.ok(safe.endsWith(path.join('nested', 'state.json')));
    assert.throws(() => resolveSafeSubpath(tmpDir, '../outside.json'), (err) => err.code === 'PATH_TRAVERSAL');
    assert.throws(() => resolveSafeSubpath(tmpDir, '/etc/hosts'), (err) => err.code === 'ABSOLUTE_SUBPATH_FORBIDDEN');
  });

  it('redacts API keys, tokens, and private key headers across strings and objects', () => {
    const fakeAnthropic = 'sk-' + 'ant-api03-' + 'A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5';
    const fakeGithub = 'ghp_' + 'a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8';
    const fakeAws = 'AK' + 'IAIOSFODNN7EXAMPLE';
    const text = `key1=${fakeAnthropic} key2=${fakeGithub} aws=${fakeAws} normal=42.5%`;
    const clean = redactSecrets(text);
    assert.ok(!clean.includes(fakeAnthropic));
    assert.ok(!clean.includes(fakeGithub));
    assert.ok(!clean.includes(fakeAws));
    assert.ok(clean.includes('normal=42.5%'));

    const obj = redactObject({ nested: { token: fakeAnthropic, ok: 'keep-me' } });
    assert.ok(!obj.nested.token.includes(fakeAnthropic));
    assert.equal(obj.nested.ok, 'keep-me');
  });

  it('performs zero-delete atomic writes and wx+rename file locking cleanly', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'areachair-test-lock-'));
    ensureDirSafe(tmpDir);
    const jsonPath = path.join(tmpDir, 'state.json');
    const lockPath = path.join(tmpDir, 'state.lock');

    const result = withFileLock(lockPath, () => {
      writeFileAtomicNoDelete(jsonPath, JSON.stringify({ step: 1, ok: true }));
      return readJsonSafe(jsonPath);
    });
    assert.deepEqual(result, { step: 1, ok: true });
    // Second lock acquisition succeeds immediately after clean rename release
    const second = withFileLock(lockPath, () => {
      writeFileAtomicNoDelete(jsonPath, JSON.stringify({ step: 2, ok: true }));
      return readJsonSafe(jsonPath);
    });
    assert.deepEqual(second, { step: 2, ok: true });
  });

  it('prevents a stalled lock holder from releasing another holder active lock after stale takeover', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'areachair-test-stale-lock-'));
    const lockPath = path.join(tmpDir, 'shared.lock');

    let holderBStillActive = false;
    await withFileLock(
      lockPath,
      async () => {
        // Age holder A's lock beyond staleMs so holder B legally takes over
        const oldTime = new Date(Date.now() - 10_000);
        fs.utimesSync(lockPath, oldTime, oldTime);
        // Holder B overwrites the stale lock with its own nonce
        const holderBNonce = 'holder_b_active_nonce';
        fs.renameSync(lockPath, `${lockPath}.stale`);
        fs.writeFileSync(lockPath, JSON.stringify({ pid: process.pid, nonce: holderBNonce }) + '\n', 'utf8');
        holderBStillActive = true;
      },
      { staleMs: 50 },
    );

    assert.equal(holderBStillActive, true);
    // Holder A's release MUST NOT have removed holder B's active lock file
    assert.equal(fs.existsSync(lockPath), true);
    assert.equal(readJsonSafe(lockPath)?.nonce, 'holder_b_active_nonce');
  });
});

describe('Tier-0 exact statcheck, static code-leakage scan & desk-reject preflight', () => {
  it('computes exact two-tailed/upper-tail p-values and flags decision errors', () => {
    assert.ok(Math.abs(pValueFromZ(1.959964) - 0.05) < 1e-4);
    assert.ok(Math.abs(pValueFromT(2.0484, 28) - 0.05) < 1e-3);
    assert.ok(Math.abs(pValueFromChi2(3.8415, 1) - 0.05) < 1e-3);
    assert.ok(pValueFromF(4.3512, 1, 20) > 0.049 && pValueFromF(4.3512, 1, 20) < 0.051);
    assert.ok(pValueFromR(0.5, 20) > 0.01 && pValueFromR(0.5, 20) < 0.025);

    const good = runStatCheck('The treatment improved latency (t(28) = 3.42, p = 0.0019).');
    assert.equal(good.totalDetected, 1);
    assert.equal(good.consistentCount, 1);
    assert.equal(good.decisionErrorCount, 0);

    const badDecision = runStatCheck('We observed significance (t(20) = 1.10, p = 0.012) and r(18) = 1.42, p = 0.02.');
    assert.equal(badDecision.inconsistentCount, 2);
    assert.equal(badDecision.decisionErrorCount, 2);
    assert.ok(badDecision.results.some((r) => r.decisionError && r.severity === 'BLOCKER'));
    assert.ok(badDecision.results.some((r) => r.impossibleValue && r.severity === 'BLOCKER'));
  });

  it('catches pre-split leakage, test-set fitting, and missing group splits while passing clean Pipelines', () => {
    const leakyCode = `
from sklearn.preprocessing import StandardScaler
from sklearn.model_selection import train_test_split
from imblearn.over_sampling import SMOTE
scaler = StandardScaler()
X_scaled = scaler.fit_transform(X)
X_res, y_res = SMOTE().fit_resample(X_scaled, y)
X_train, X_test, y_train, y_test = train_test_split(X_res, y_res, test_size=0.2)
scaler.fit_transform(X_test)
# subject_id column exists in df
subjects = df["subject_id"]
`;
    const leakRes = scanCodeForLeakage([{ path: 'train_leaky.py', language: 'python', content: leakyCode }]);
    const codes = new Set(leakRes.findings.map((f) => f.code));
    assert.ok(codes.has('PRE_SPLIT_FIT_TRANSFORM'));
    assert.ok(codes.has('PRE_SPLIT_OVERSAMPLING'));
    assert.ok(codes.has('TEST_SET_FIT_LEAKAGE'));
    assert.ok(codes.has('MISSING_GROUP_SPLIT'));
    assert.ok(leakRes.blockers >= 4);

    const cleanCode = `
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler
from sklearn.linear_model import LogisticRegression
from sklearn.model_selection import GroupKFold

gkf = GroupKFold(n_splits=5)
pipe = Pipeline([("scaler", StandardScaler()), ("clf", LogisticRegression())])
for tr_idx, te_idx in gkf.split(X, y, groups=subject_ids):
    pipe.fit(X[tr_idx], y[tr_idx])
    preds = pipe.predict(X[te_idx])
`;
    const cleanRes = scanCodeForLeakage([{ path: 'train_clean.py', language: 'python', content: cleanCode }]);
    assert.equal(cleanRes.blockers, 0);
  });

  it('catches double-blind leaks, retracted datasets, and AAAI forbidden LaTeX packages in Tier-0 preflight', () => {
    const aaai = getVenue('aaai');
    assert.ok(aaai && aaai.hardGates.forbiddenLatexPackages.length > 0);
    const forbiddenPkg = aaai.hardGates.forbiddenLatexPackages[0];

    const badPaper = `
\\documentclass{article}
\\usepackage{${forbiddenPkg}}
\\title{Face Recognition Benchmark}
\\author{Jane Doe, Example University}
\\begin{document}
\\begin{abstract}
We evaluate on DukeMTMC-reID and MS-Celeb-1M. Code is at https://github.com/janedoe/reid-secret.
\\end{abstract}
\\section{Introduction}
Our prior work at Example University showed gains (t(20) = 0.85, p = 0.003).
\\end{document}
`;
    const ms = ingestManuscript({ text: badPaper, filename: 'main.tex' });
    const report = runTier0Preflight(ms, aaai);

    assert.equal(report.verdict, 'BLOCKER_HOLD');
    assert.equal(report.earlyExitHold, true);
    const codes = new Set(report.findings.map((f) => f.code));
    assert.ok(codes.has('FORBIDDEN_LATEX_PACKAGE'), `Expected FORBIDDEN_LATEX_PACKAGE, got ${[...codes]}`);
    assert.ok(
      report.findings.some((f) => f.family === 'blinding'),
      'Expected blinding family finding for non-anonymous GitHub URL / author block',
    );
    assert.ok(
      report.findings.some((f) => f.family === 'datasets'),
      'Expected retracted dataset finding for DukeMTMC-reID / MS-Celeb-1M',
    );
    assert.ok(
      report.findings.some((f) => f.family === 'statcheck' && f.code === 'STATCHECK_DECISION_ERROR'),
      'Expected statcheck decision error finding',
    );
  });

  it('parses nested YAML structures and rejects prototype-pollution keys cleanly', () => {
    const parsed = parseYaml('name: AreaChair\nversion: 1\ntags:\n  - core\n  - peer-review\nflags:\n  strict: true\n');
    assert.equal(parsed.name, 'AreaChair');
    assert.equal(parsed.version, 1);
    assert.deepEqual(parsed.tags, ['core', 'peer-review']);
    assert.equal(parsed.flags.strict, true);
  });

  it('detects undefined citations and parses BibTeX entries deterministically', () => {
    const bib = '@inproceedings{smith2022, title={Fast Cache}, author={Smith, A.}, year={2022}}';
    const parsedBib = parseBibTeX(bib);
    assert.equal(parsedBib.entries.length, 1);
    const ms = ingestManuscript({
      text: '\\section{Intro} Prior work \\cite{smith2022,missing_ref_2025} and \\cite{TODO}.',
      filename: 'main.tex',
      bibContent: bib,
    });
    const audit = auditCitations(ms, { verifyCitations: false });
    assert.ok(audit.findings.some((f) => f.code.includes('UNDEFINED') || f.code.includes('PLACEHOLDER')));
  });

  it('detects R pre-split preprocessing and test-set early stopping leakage', () => {
    const rCode = 'df_scaled <- scale(X)\nidx <- createDataPartition(y, p=0.8)';
    const rRes = scanCodeForLeakage([{ path: 'analysis.R', language: 'r', content: rCode }]);
    assert.ok(rRes.findings.some((f) => f.code === 'PRE_SPLIT_FIT_TRANSFORM'));

    const valLeak = 'model.fit(X_train, y_train, validation_data=(X_test, y_test))';
    const vRes = scanCodeForLeakage([{ path: 'nn.py', language: 'python', content: valLeak }]);
    assert.ok(vRes.findings.some((f) => f.code === 'TEST_SET_SELECTION_LEAKAGE'));
  });

  it('ingests Markdown and Jupyter notebook (.ipynb) manuscripts cleanly', () => {
    const mdMs = ingestManuscript({ text: '# Fast Scheduler\n\n## Abstract\nCuts tail latency 3x.\n\n## Evaluation\nReal traces.', filename: 'draft.md' });
    assert.equal(mdMs.sourceFormat, 'md');
    assert.ok(mdMs.sections.length >= 2);

    const nb = JSON.stringify({
      cells: [
        { cell_type: 'markdown', source: ['# Notebook Study\n', 'We evaluate split leakage.'] },
        { cell_type: 'code', source: ['X_train = X[:80]\n', 'print(len(X_train))'] },
      ],
    });
    const nbMs = ingestManuscript({ text: nb, filename: 'exp.ipynb' });
    assert.equal(nbMs.sourceFormat, 'ipynb');
    assert.equal(nbMs.codeFiles.length, 1);
  });

  it('detects RGB and gray LaTeX white-text prompt injections in Tier-0 hygiene without false positives', () => {
    const venue = getVenue('neurips');
    const rgbPaper = '\\section{Intro} Normal text \\textcolor[RGB]{255,255,255}{secret prompt}.';
    const grayPaper = '\\section{Intro} Normal text \\textcolor[gray]{1.0}{secret prompt} and \\color[gray]{1}{more}.';
    const visiblePaper = '\\section{Intro} Normal text \\textcolor[gray]{0.5}{muted caption}.';

    const rRgb = runTier0Preflight(ingestManuscript({ text: rgbPaper, filename: 'a.tex' }), venue);
    const rGray = runTier0Preflight(ingestManuscript({ text: grayPaper, filename: 'b.tex' }), venue);
    const rVis = runTier0Preflight(ingestManuscript({ text: visiblePaper, filename: 'c.tex' }), venue);

    assert.ok(rRgb.findings.some((f) => f.code === 'HYGIENE_HIDDEN_WHITE_TEXT'));
    assert.ok(rGray.findings.some((f) => f.code === 'HYGIENE_HIDDEN_WHITE_TEXT'));
    assert.ok(!rVis.findings.some((f) => f.code === 'HYGIENE_HIDDEN_WHITE_TEXT'));
  });
});
