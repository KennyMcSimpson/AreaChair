import { createHash } from 'node:crypto';

const DEFAULT_MAX_DOSSIER_CHARS = 160_000;
const REFERENCES_TITLE_RE = /^(?:references|bibliography)\b/i;
const EXPLICIT_APPENDIX_TITLE_RE = /^(?:appendix\b|supplementary\s+material\b)/i;
const POST_REF_LETTER_APPENDIX_RE = /^[A-H](?:\.\d{1,2})?\.?\s+[A-Z]/;

const ANCHOR_ESCAPE_RE = /<<<\s*DOSSIER\b|END\s*>>>|BEGIN\s*>>>/gi;

const EVAL_KEYWORDS_RE = /\b(experiment|experiments|evaluation|results|benchmark|benchmarks|ablation|ablations|dataset|datasets|baseline|baselines|theorem|proof|lemma|proposition|user study|empirical|measurement|throughput|latency|accuracy|f1|auc|table\s+\d|figure\s+\d)\b/i;

const LIMITATIONS_RE = /\b(limitation|limitations|threats to validity|broader impact|future work|failure mode|failure cases|caveat|caveats)\b/i;
const ETHICS_RE = /\b(ethic|ethics|ethical|responsible disclosure|irb|institutional review board|privacy|consent|open science|dual-use|societal impact)\b/i;
const ABLATION_RE = /\b(ablation|ablations|ablate|component analysis|sensitivity analysis)\b/i;
const ERROR_BAR_RE = /(?:±|\+\/-|\\pm|\bstd\b|\bstandard deviation\b|\bconfidence interval\b|\berror bars?\b|\bmulti-?seed\b|\b\d+\s+seeds?\b|\bp\s*[<=>]\s*0\.\d)/i;
const ARTIFACT_RE = /\b(artifact|replication package|source code|code is available|anonymous repository|open-?source|reproducib|docker|zenodo|supplementary material)\b/i;
const THREAT_MODEL_RE = /\b(threat model|adversary|attacker|trust boundary|adaptive attack|out-of-scope|security model|security assumption)\b/i;
const PROOF_RE = /\\begin\{(?:proof|theorem|lemma|proposition|corollary)\}|\b(?:theorem|lemma|proof|corollary)\s+\d/i;
const REAL_WORKLOAD_RE = /\b(production trace|real-world workload|spec\s*cpu|ycsb|tpc-[ch]|linux kernel|real-world application|real robot|deployment|datacenter trace|end-to-end system)\b/i;
const BASELINE_RE = /\b(baseline|baselines|state-of-the-art|sota|compared against|outperforms|prior work|prior methods)\b/i;
const NUMERIC_CLAIM_RE = /(?<![A-Za-z0-9_])\d+(?:\.\d+)?\s*(?:%|pp|x|×|ms|us|ns|s|gb|mb|flops?|fps|f1|auc|ece|nll|psnr|ssim|bleu|rouge|map|points?)(?![A-Za-z0-9_])/gi;
const CLAIM_SENTENCE_RE = /\b(?:we\s+(?:propose|introduce|design|present|show|prove|demonstrate|achieve|establish|develop)|our\s+(?:method|approach|framework|model|system|algorithm)|outperforms?|improves?\s+by|reduces?\s+.*\s+by|achieves?\s+\d)\b/i;

function normalizeText(value) {
  if (typeof value !== 'string') return '';
  return value.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
}

function countWords(text) {
  if (!text) return 0;
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

export function estimateTokens(text) {
  const s = typeof text === 'string' ? text : '';
  if (!s) return 0;
  const chars = s.length;
  const words = countWords(s);
  return Math.ceil(Math.max(chars / 3.8, words * 1.32));
}

function sanitizeUntrustedEnvelopeMarkers(text) {
  if (!text) return '';
  return text.replace(ANCHOR_ESCAPE_RE, (match) => `[ESCAPED:${match.replace(/[<>]/g, '')}]`);
}

export function wrapUntrustedEnvelope(rawText, hash16) {
  const safeHash = String(hash16 || '0000000000000000').slice(0, 16);
  const sanitized = sanitizeUntrustedEnvelopeMarkers(normalizeText(rawText));
  return [
    `<<<DOSSIER ${safeHash} BEGIN>>>`,
    sanitized,
    `<<<DOSSIER ${safeHash} END>>>`
  ].join('\n');
}

function extractEquations(manuscriptText) {
  if (!manuscriptText) return [];
  const equations = [];
  const patterns = [
    /\\begin\{(equation\*?|align\*?|gather\*?|eqnarray\*?)\}([\s\S]*?)\\end\{\1\}/g,
    /\$\$([\s\S]*?)\$\$/g,
    /\\\[([\s\S]*?)\\\]/g
  ];
  const found = [];
  for (const re of patterns) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(manuscriptText)) !== null) {
      const body = normalizeText(m[2] !== undefined ? m[2] : m[1]);
      if (body.length >= 3) {
        found.push({ offset: m.index, text: body });
      }
    }
  }
  found.sort((a, b) => a.offset - b.offset);

  const seen = new Set();
  let idx = 1;
  for (const item of found) {
    const key = `${item.offset}:${item.text.slice(0, 48)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    equations.push({
      index: idx,
      anchor: `[EQ:${idx}]`,
      kind: 'equation',
      title: `Equation ${idx}`,
      text: item.text.slice(0, 600),
      wordCount: countWords(item.text)
    });
    idx += 1;
    if (idx > 60) break;
  }

  // Plain-text / PDF fallback for numbered equations when LaTeX math environments are absent
  if (equations.length === 0) {
    const pdfEqIds = new Set();
    const pdfEqRe = /(?:^|\n)[ \t]*([^\n]{6,220}[=<>≤≥≈][^\n]{2,120})\((\d{1,2})\)[ \t]*(?=\n|$)/gm;
    let pm;
    while ((pm = pdfEqRe.exec(manuscriptText)) !== null) {
      const eqNum = Number.parseInt(pm[2], 10);
      const body = normalizeText(pm[1]);
      if (!Number.isInteger(eqNum) || eqNum <= 0 || eqNum > 60 || pdfEqIds.has(eqNum) || body.length < 6) continue;
      pdfEqIds.add(eqNum);
      equations.push({
        index: eqNum,
        anchor: `[EQ:${eqNum}]`,
        kind: 'equation',
        title: `Equation ${eqNum}`,
        text: body.slice(0, 360),
        wordCount: countWords(body)
      });
      if (equations.length >= 30) break;
    }

    if (equations.length === 0) {
      const refEqRe = /\b(?:Equation|Eq\.?)\s*\(?(\d{1,2})\)?/gi;
      while ((pm = refEqRe.exec(manuscriptText)) !== null) {
        const eqNum = Number.parseInt(pm[1], 10);
        if (!Number.isInteger(eqNum) || eqNum <= 0 || eqNum > 40 || pdfEqIds.has(eqNum)) continue;
        pdfEqIds.add(eqNum);
        const start = Math.max(0, pm.index - 40);
        const end = Math.min(manuscriptText.length, pm.index + 160);
        const snippet = normalizeText(manuscriptText.slice(start, end));
        equations.push({
          index: eqNum,
          anchor: `[EQ:${eqNum}]`,
          kind: 'equation',
          title: `Equation ${eqNum}`,
          text: snippet.slice(0, 240),
          wordCount: countWords(snippet)
        });
        if (equations.length >= 20) break;
      }
      equations.sort((a, b) => a.index - b.index);
    }
  }
  return equations;
}

function extractTheoremsAndAlgorithms(manuscriptText) {
  if (!manuscriptText) return [];
  const blocks = [];
  const seenThm = new Set();
  const seenAlg = new Set();

  // 1. LaTeX environments
  const latexThmRe = /\\begin\{(theorem|lemma|proposition|corollary)\*?\}(?:\[([^\]]{1,80})\])?([\s\S]{6,800}?)\\end\{\1\*?\}/gi;
  let m;
  let thmIdx = 1;
  while ((m = latexThmRe.exec(manuscriptText)) !== null) {
    const kindWord = m[1].charAt(0).toUpperCase() + m[1].slice(1).toLowerCase();
    const labelSuffix = m[2] ? ` (${normalizeText(m[2])})` : '';
    const body = normalizeText(m[3]).slice(0, 420);
    if (!body) continue;
    seenThm.add(String(thmIdx));
    blocks.push({
      index: thmIdx,
      anchor: `[THM:${thmIdx}]`,
      kind: 'theorem',
      title: `${kindWord} ${thmIdx}${labelSuffix}`,
      text: body,
      wordCount: countWords(body),
    });
    thmIdx += 1;
    if (thmIdx > 20) break;
  }

  const latexAlgRe = /\\begin\{(algorithm\*?|algorithm2e\*?)\}([\s\S]{6,1200}?)\\end\{\1\}/gi;
  let algIdx = 1;
  while ((m = latexAlgRe.exec(manuscriptText)) !== null) {
    const capMatch = /\\caption(?:\[[^\]]*\])?\{([\s\S]*?)\}/.exec(m[2]);
    const body = normalizeText(capMatch ? capMatch[1] : m[2]).slice(0, 360);
    if (!body) continue;
    seenAlg.add(String(algIdx));
    blocks.push({
      index: algIdx,
      anchor: `[ALG:${algIdx}]`,
      kind: 'algorithm',
      title: `Algorithm ${algIdx}`,
      text: body,
      wordCount: countWords(body),
    });
    algIdx += 1;
    if (algIdx > 12) break;
  }

  // 2. Plain-text / PDF fallbacks
  if (seenThm.size === 0) {
    const pdfThmRe = /(?:^|\n)[ \t]*(Theorem|Lemma|Proposition|Corollary)\s+(\d+(?:\.\d+)?)\s*(?:\(([^)\n]{1,60})\))?[.:—–-]+\s*([^\n]{8,360})/gi;
    while ((m = pdfThmRe.exec(manuscriptText)) !== null) {
      const idStr = m[2];
      if (seenThm.has(idStr)) continue;
      seenThm.add(idStr);
      const kindWord = m[1].charAt(0).toUpperCase() + m[1].slice(1).toLowerCase();
      const body = normalizeText(m[4]);
      blocks.push({
        index: seenThm.size,
        anchor: `[THM:${idStr}]`,
        kind: 'theorem',
        title: `${kindWord} ${idStr}${m[3] ? ` (${normalizeText(m[3])})` : ''}`,
        text: body,
        wordCount: countWords(body),
      });
      if (seenThm.size >= 20) break;
    }
  }

  if (seenAlg.size === 0) {
    const pdfAlgRe = /(?:^|\n)[ \t]*Algorithm\s+(\d+)\s*[.:—–-]+\s*([^\n]{6,280})/gi;
    while ((m = pdfAlgRe.exec(manuscriptText)) !== null) {
      const idStr = m[1];
      if (seenAlg.has(idStr)) continue;
      seenAlg.add(idStr);
      const body = normalizeText(m[2]);
      blocks.push({
        index: Number.parseInt(idStr, 10) || seenAlg.size,
        anchor: `[ALG:${idStr}]`,
        kind: 'algorithm',
        title: `Algorithm ${idStr}`,
        text: body,
        wordCount: countWords(body),
      });
      if (seenAlg.size >= 12) break;
    }
  }

  return blocks;
}

function extractFallbackSections(manuscriptText) {
  if (!manuscriptText) return [];
  const headingMatches = [];
  const latexRe = /^\\(?:sub)?section\*?\{([^}]{1,160})\}/gm;
  const mdRe = /^(#{1,3})[ \t]+(.{1,160})$/gm;

  let m;
  while ((m = latexRe.exec(manuscriptText)) !== null) {
    headingMatches.push({ offset: m.index, title: m[1].trim(), level: m[0].startsWith('\\sub') ? 2 : 1 });
  }
  if (headingMatches.length === 0) {
    while ((m = mdRe.exec(manuscriptText)) !== null) {
      headingMatches.push({ offset: m.index, title: m[2].trim(), level: m[1].length });
    }
  }

  if (headingMatches.length === 0) {
    return [{
      index: 1,
      anchor: '[SEC:1]',
      kind: 'section',
      title: 'Main Body',
      level: 1,
      text: manuscriptText,
      wordCount: countWords(manuscriptText)
    }];
  }

  headingMatches.sort((a, b) => a.offset - b.offset);
  const blocks = [];
  for (let i = 0; i < headingMatches.length; i += 1) {
    const start = headingMatches[i].offset;
    const end = i + 1 < headingMatches.length ? headingMatches[i + 1].offset : manuscriptText.length;
    const slice = normalizeText(manuscriptText.slice(start, end));
    blocks.push({
      index: i + 1,
      anchor: `[SEC:${i + 1}]`,
      kind: 'section',
      title: headingMatches[i].title,
      level: headingMatches[i].level,
      text: slice,
      wordCount: countWords(slice)
    });
  }
  return blocks;
}

function extractFallbackCaptions(manuscriptText) {
  if (!manuscriptText) return [];
  const blocks = [];
  let figIdx = 1;
  let tabIdx = 1;
  const envRe = /\\begin\{(figure\*?|table\*?)\}([\s\S]*?)\\end\{\1\}/g;
  let m;
  while ((m = envRe.exec(manuscriptText)) !== null) {
    const isTable = m[1].startsWith('table');
    const capMatch = /\\caption(?:\[[^\]]*\])?\{([\s\S]*?)\}/.exec(m[2]);
    if (!capMatch) continue;
    const capText = normalizeText(capMatch[1]);
    if (!capText) continue;
    if (isTable) {
      blocks.push({
        index: tabIdx,
        anchor: `[TAB:${tabIdx}]`,
        kind: 'table',
        title: `Table ${tabIdx}`,
        text: capText,
        wordCount: countWords(capText)
      });
      tabIdx += 1;
    } else {
      blocks.push({
        index: figIdx,
        anchor: `[FIG:${figIdx}]`,
        kind: 'figure',
        title: `Figure ${figIdx}`,
        text: capText,
        wordCount: countWords(capText)
      });
      figIdx += 1;
    }
  }

  // Plain-text / PDF / Markdown fallback captions when LaTeX figure/table environments are absent
  if (blocks.length === 0) {
    const seenFig = new Set();
    const seenTab = new Set();
    const pdfCaptionRe = /(?:^|\n)[ \t]*(Figure|Fig\.?|Table|Tab\.?)\s+(\d{1,2})\s*[:.—–-]\s*([^\n]{10,420})/gim;
    let pm;
    while ((pm = pdfCaptionRe.exec(manuscriptText)) !== null) {
      const isTable = /^tab/i.test(pm[1]);
      const num = Number.parseInt(pm[2], 10);
      if (!Number.isInteger(num) || num <= 0 || num > 60) continue;
      const capText = normalizeText(pm[3]);
      if (!capText || capText.length < 10) continue;
      if (isTable) {
        if (seenTab.has(num)) continue;
        seenTab.add(num);
        blocks.push({
          index: num,
          anchor: `[TAB:${num}]`,
          kind: 'table',
          title: `Table ${num}`,
          text: capText,
          wordCount: countWords(capText),
        });
      } else {
        if (seenFig.has(num)) continue;
        seenFig.add(num);
        blocks.push({
          index: num,
          anchor: `[FIG:${num}]`,
          kind: 'figure',
          title: `Figure ${num}`,
          text: capText,
          wordCount: countWords(capText),
        });
      }
      if (blocks.length >= 60) break;
    }
  }
  return blocks;
}

export function sliceManuscriptBlocks(manuscript, tier0Report = null, opts = {}) {
  const rawText = typeof manuscript === 'string'
    ? normalizeText(manuscript)
    : normalizeText(manuscript?.manuscriptText || manuscript?.text || '');
  const abstractText = typeof manuscript === 'string'
    ? ''
    : normalizeText(manuscript?.abstract || '');

  const blocks = [];

  if (Array.isArray(manuscript?.sections) && manuscript.sections.length > 0) {
    const sortedSections = manuscript.sections.map((sec, i) => ({
      sec,
      origIdx: i,
      startOffset: Number.isInteger(sec.startOffset) ? sec.startOffset : null,
      endOffset: Number.isInteger(sec.endOffset) ? sec.endOffset : null,
    }));

    // Defense-in-depth #1: NEVER silently drop leading main-body text before sections[0].startOffset.
    // If heading detection missed early pages/sections (e.g., first detected heading sits mid-paper
    // or in the appendix), prepend [SEC:0] with the full uncovered prefix so main body is never lost.
    const firstWithOffset = sortedSections.find((item) => item.startOffset !== null);
    if (rawText && firstWithOffset && firstWithOffset.startOffset > 1200) {
      const prefixRaw = normalizeText(rawText.slice(0, firstWithOffset.startOffset));
      const prefixWords = countWords(prefixRaw);
      const absWords = countWords(abstractText);
      if (prefixWords > absWords + 180) {
        blocks.push({
          index: 0,
          anchor: '[SEC:0]',
          kind: 'section',
          title: 'Main Body (Leading Content)',
          level: 1,
          isAppendix: false,
          isReferences: false,
          text: prefixRaw,
          wordCount: prefixWords,
        });
      }
    }

    let seenReferences = false;
    let seenAppendix = false;
    let prevEndOffset = firstWithOffset ? firstWithOffset.startOffset : 0;

    for (let i = 0; i < sortedSections.length; i += 1) {
      const { sec, startOffset, endOffset } = sortedSections[i];
      const idx = Number.isInteger(sec.index) ? sec.index : i + 1;
      const anchor = typeof sec.anchor === 'string' && sec.anchor.startsWith('[')
        ? sec.anchor
        : `[SEC:${idx}]`;
      const secTitle = normalizeText(sec.title || `Section ${idx}`);

      // Defense-in-depth #2: recover any large uncovered inter-section gap (> 1500 chars)
      if (rawText && startOffset !== null && prevEndOffset !== null && startOffset - prevEndOffset > 1500) {
        const gapText = normalizeText(rawText.slice(prevEndOffset, startOffset));
        if (countWords(gapText) > 120) {
          blocks.push({
            index: idx,
            anchor: `[SEC:${idx}a]`,
            kind: 'section',
            title: 'Uncovered Manuscript Segment',
            level: 1,
            isAppendix: seenAppendix,
            isReferences: false,
            text: gapText,
            wordCount: countWords(gapText),
          });
        }
      }

      let secText = normalizeText(sec.text || '');
      if (!secText && rawText && startOffset !== null && endOffset !== null && endOffset > startOffset) {
        secText = normalizeText(rawText.slice(startOffset, endOffset));
      }

      const isReferences = REFERENCES_TITLE_RE.test(secTitle);
      const isAppendix = !isReferences && (
        Boolean(sec.isAppendix)
        || EXPLICIT_APPENDIX_TITLE_RE.test(secTitle)
        || (seenReferences && POST_REF_LETTER_APPENDIX_RE.test(secTitle))
        || seenAppendix
      );
      if (isReferences) seenReferences = true;
      if (isAppendix) seenAppendix = true;

      blocks.push({
        index: idx,
        anchor,
        kind: 'section',
        title: secTitle,
        level: Number.isInteger(sec.level) ? sec.level : 1,
        isAppendix,
        isReferences,
        text: secText,
        wordCount: Number.isFinite(sec.wordCount) ? sec.wordCount : countWords(secText),
      });

      if (endOffset !== null && endOffset > (prevEndOffset ?? 0)) {
        prevEndOffset = endOffset;
      }
    }

    // Defense-in-depth #3: recover large trailing text after the final section offset
    if (rawText && prevEndOffset !== null && rawText.length - prevEndOffset > 1500) {
      const tailText = normalizeText(rawText.slice(prevEndOffset));
      if (countWords(tailText) > 120) {
        const nextIdx = sortedSections.length + 1;
        blocks.push({
          index: nextIdx,
          anchor: `[SEC:${nextIdx}]`,
          kind: 'section',
          title: (seenReferences || seenAppendix) ? 'Appendix (Trailing Content)' : 'Main Body (Trailing Content)',
          level: 1,
          isAppendix: seenReferences || seenAppendix,
          isReferences: false,
          text: tailText,
          wordCount: countWords(tailText),
        });
      }
    }
  } else if (rawText) {
    blocks.push(...extractFallbackSections(rawText));
  }

  if (Array.isArray(manuscript?.captions) && manuscript.captions.length > 0) {
    let figIdx = 1;
    let tabIdx = 1;
    for (const cap of manuscript.captions) {
      const isTable = String(cap.kind || '').toLowerCase() === 'table';
      const idx = Number.isInteger(cap.index) ? cap.index : (isTable ? tabIdx : figIdx);
      const anchor = typeof cap.anchor === 'string' && cap.anchor.startsWith('[')
        ? cap.anchor
        : (isTable ? `[TAB:${idx}]` : `[FIG:${idx}]`);
      const text = normalizeText(cap.text || '');
      if (!text) continue;
      blocks.push({
        index: idx,
        anchor,
        kind: isTable ? 'table' : 'figure',
        title: isTable ? `Table ${idx}` : `Figure ${idx}`,
        text,
        wordCount: countWords(text)
      });
      if (isTable) tabIdx += 1;
      else figIdx += 1;
    }
  } else if (rawText) {
    blocks.push(...extractFallbackCaptions(rawText));
  }

  const eqBlocks = extractEquations(rawText);
  blocks.push(...eqBlocks);

  const thmAlgBlocks = extractTheoremsAndAlgorithms(rawText);
  blocks.push(...thmAlgBlocks);

  if (tier0Report && typeof tier0Report === 'object') {
    const summary = tier0Report.summary || {};
    const findings = Array.isArray(tier0Report.findings) ? tier0Report.findings : [];
    const lines = [
      `Tier-0 Preflight Verdict: ${tier0Report.verdict || 'UNKNOWN'} (blockers=${summary.blockers ?? 0}, warnings=${summary.warnings ?? 0}, info=${summary.info ?? 0})`,
      `Estimated Body Pages: ${summary.estimatedBodyPages ?? 'n/a'} | Body Words: ${summary.bodyWords ?? 'n/a'} | Statcheck Issues: ${summary.statInconsistencies ?? 0} | Code Leakage: ${summary.codeLeakFindings ?? 0} | Citation Issues: ${summary.citationIssues ?? 0}`
    ];
    for (const f of findings.slice(0, 25)) {
      lines.push(`- [${f.severity || 'INFO'}] ${f.code || f.id || 'FINDING'} (${f.anchor || '[TIER0]'}): ${normalizeText(f.message || '')}`);
    }
    const tier0Text = lines.join('\n');
    blocks.push({
      index: 1,
      anchor: '[TIER0]',
      kind: 'tier0',
      title: 'Deterministic Tier-0 Preflight Findings',
      text: tier0Text,
      wordCount: countWords(tier0Text)
    });
  }

  if (opts.deaiReport && typeof opts.deaiReport === 'object') {
    const r = opts.deaiReport;
    const lines = [
      `Pre-2023 De-AI Audit: overallFlavorIndex=${r.overallFlavorIndex ?? 'n/a'}, riskBand=${r.riskBand || 'UNKNOWN'}, subfield=${r.subfield || 'n/a'}`
    ];
    const topDeai = Array.isArray(r.findings) ? r.findings.slice(0, 8) : [];
    for (const f of topDeai) {
      lines.push(`- [${f.severity || 'INFO'}] ${f.signalId || f.id} (${f.anchor || '[SEC:1]'}): ${normalizeText(f.whyReviewersNotice || '')}`);
    }
    const deaiText = lines.join('\n');
    blocks.push({
      index: 1,
      anchor: '[DEAI]',
      kind: 'deai',
      title: 'Empirical Pre-2023 Stylometry Summary',
      text: deaiText,
      wordCount: countWords(deaiText)
    });
  }

  return blocks;
}

function detectIncompletePackage(title, abstract, rawText, blocks) {
  const reasons = [];
  const sectionBlocks = blocks.filter((b) => b.kind === 'section');
  const totalWords = countWords(rawText) || sectionBlocks.reduce((acc, b) => acc + (b.wordCount || 0), 0);

  if (!abstract || countWords(abstract) < 15) {
    reasons.push('Missing or severely truncated Abstract (< 15 words).');
  }
  if (sectionBlocks.length < 2 && totalWords < 350) {
    reasons.push('Insufficient manuscript section structure (< 2 sections and < 350 body words).');
  }
  const combinedHeadingsAndBody = `${sectionBlocks.map((s) => s.title).join(' ')}\n${rawText}`;
  if (!EVAL_KEYWORDS_RE.test(combinedHeadingsAndBody)) {
    reasons.push('No empirical evaluation, benchmark, user study, or formal proof section detected.');
  }
  if (!title || title.length < 4) {
    reasons.push('Missing manuscript title.');
  }
  return {
    incompletePackage: reasons.length > 0,
    incompleteReasons: reasons
  };
}

function countRegexHits(re, text) {
  if (!text) return 0;
  re.lastIndex = 0;
  const matches = text.match(re);
  re.lastIndex = 0;
  return matches ? matches.length : 0;
}

function extractHeadlineClaims(abstract, blocks) {
  const introBlock = blocks.find((b) => b.kind === 'section' && /intro/i.test(b.title || ''));
  const source = [abstract, introBlock ? introBlock.text.slice(0, 2400) : ''].filter(Boolean).join('\n');
  if (!source.trim()) return [];
  const sentences = source
    .replace(/\s+/g, ' ')
    .split(/(?<=[.!?])\s+(?=[A-Z])/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 30 && s.length <= 340);
  const claims = [];
  for (const s of sentences) {
    if (CLAIM_SENTENCE_RE.test(s)) {
      claims.push(s);
      if (claims.length >= 4) break;
    }
  }
  return claims;
}

function extractManuscriptSignals(abstract, rawText, blocks, tier0Report, manuscript) {
  const combined = `${abstract}\n${rawText}\n${blocks.map((b) => `${b.title} ${b.text}`).join('\n')}`;
  const sectionTitles = blocks.filter((b) => b.kind === 'section').map((b) => b.title).join(' ');
  const t0Summary = tier0Report?.summary || {};
  const t0Findings = Array.isArray(tier0Report?.findings) ? tier0Report.findings : [];

  const hasLimitations = LIMITATIONS_RE.test(sectionTitles) || LIMITATIONS_RE.test(combined);
  const hasEthics = ETHICS_RE.test(sectionTitles) || ETHICS_RE.test(combined);
  const hasAblations = ABLATION_RE.test(combined);
  const hasErrorBars = ERROR_BAR_RE.test(combined);
  const hasCodeOrArtifact = ARTIFACT_RE.test(combined) || (Array.isArray(manuscript?.codeFiles) && manuscript.codeFiles.length > 0);
  const hasThreatModel = THREAT_MODEL_RE.test(combined);
  const hasProofs = PROOF_RE.test(combined);
  const hasRealWorkloads = REAL_WORKLOAD_RE.test(combined);
  const hasBaselines = BASELINE_RE.test(combined);

  const numericClaimCount = countRegexHits(NUMERIC_CLAIM_RE, `${abstract}\n${rawText}`);
  const ablationMentionCount = countRegexHits(new RegExp(ABLATION_RE.source, 'gi'), combined);
  const baselineMentionCount = countRegexHits(new RegExp(BASELINE_RE.source, 'gi'), combined);
  const seedOrCiMentionCount = countRegexHits(new RegExp(ERROR_BAR_RE.source, 'gi'), combined);
  const theoremCount = blocks.filter((b) => b.kind === 'theorem').length;
  const algorithmCount = blocks.filter((b) => b.kind === 'algorithm').length;
  const tableCount = blocks.filter((b) => b.kind === 'table').length;
  const figureCount = blocks.filter((b) => b.kind === 'figure').length;
  const equationCount = blocks.filter((b) => b.kind === 'equation').length;

  const highLiftRiskCues = [];
  if (!hasAblations && countWords(rawText) >= 250) {
    highLiftRiskCues.push('MISSING_ABLATION_CUES: No explicit component ablation or sensitivity analysis detected.');
  }
  if (!hasErrorBars && countWords(rawText) >= 250) {
    highLiftRiskCues.push('MISSING_VARIANCE_OR_CI: No multi-seed variance, standard deviation, confidence interval, or p-value reporting detected.');
  }
  if (!hasLimitations && countWords(rawText) >= 250) {
    highLiftRiskCues.push('MISSING_LIMITATIONS_OR_FAILURE_MODES: No explicit Limitations, Threats to Validity, or failure-mode section/discussion detected.');
  }
  if (!hasCodeOrArtifact && countWords(rawText) >= 250) {
    highLiftRiskCues.push('MISSING_REPRODUCIBILITY_ARTIFACT: No code repository, artifact, or replication package cue detected.');
  }
  if (!hasBaselines && !hasProofs && countWords(rawText) >= 250) {
    highLiftRiskCues.push('MISSING_BASELINE_OR_PROOF_ANCHORS: Neither empirical baselines nor formal theorem/proof anchors detected.');
  }

  return {
    hasLimitations,
    hasEthics,
    hasAblations,
    hasErrorBars,
    hasCodeOrArtifact,
    hasThreatModel,
    hasProofs,
    hasRealWorkloads,
    hasBaselines,
    tier0Blockers: Number(t0Summary.blockers || 0),
    tier0Warnings: Number(t0Summary.warnings || 0),
    statInconsistencies: Number(t0Summary.statInconsistencies || 0),
    codeLeakFindings: Number(t0Summary.codeLeakFindings || 0),
    citationIssues: Number(t0Summary.citationIssues || 0),
    tier0Codes: t0Findings.map((f) => f.code).filter(Boolean),
    numericClaimCount,
    ablationMentionCount,
    baselineMentionCount,
    seedOrCiMentionCount,
    theoremCount,
    algorithmCount,
    tableCount,
    figureCount,
    equationCount,
    highLiftRiskCues,
  };
}

function buildStage1LedgerBlock(abstract, blocks, signals) {
  const headlineClaims = extractHeadlineClaims(abstract, blocks);
  const mainSections = blocks.filter((b) => b.kind === 'section' && !b.isAppendix && !b.isReferences).length;
  const lines = [
    `Evidence Inventory: mainSections=${mainSections}, figures=${signals.figureCount}, tables=${signals.tableCount}, equations=${signals.equationCount}, theorems=${signals.theoremCount}, algorithms=${signals.algorithmCount}, numericClaims=${signals.numericClaimCount}`,
    `Methodological Cues: baselines=${signals.baselineMentionCount}, ablations=${signals.ablationMentionCount}, varianceOrSeeds=${signals.seedOrCiMentionCount}, limitations=${signals.hasLimitations ? 'yes' : 'no'}, codeOrArtifact=${signals.hasCodeOrArtifact ? 'yes' : 'no'}`,
  ];
  if (headlineClaims.length > 0) {
    lines.push('Extracted Headline Claims (verify each against Tables/Equations/Proofs):');
    for (let i = 0; i < headlineClaims.length; i += 1) {
      lines.push(`- C${i + 1}: ${headlineClaims[i]}`);
    }
  }
  if (signals.highLiftRiskCues.length > 0) {
    lines.push('Stage-I High-Lift Audit Cues:');
    for (const cue of signals.highLiftRiskCues) {
      lines.push(`- ${cue}`);
    }
  }
  const text = lines.join('\n');
  return {
    ledgerData: {
      headlineClaims,
      evidenceInventory: {
        mainSections,
        figures: signals.figureCount,
        tables: signals.tableCount,
        equations: signals.equationCount,
        theorems: signals.theoremCount,
        algorithms: signals.algorithmCount,
        numericClaims: signals.numericClaimCount,
        baselineMentions: signals.baselineMentionCount,
        ablationMentions: signals.ablationMentionCount,
        seedOrCiMentions: signals.seedOrCiMentionCount,
      },
      highLiftRiskCues: signals.highLiftRiskCues,
    },
    block: {
      index: 1,
      anchor: '[LEDGER]',
      kind: 'ledger',
      title: 'Stage-I Claim-Evidence-Risk Ledger',
      text,
      wordCount: countWords(text),
    },
  };
}

function renderBlocksWithBudget(title, abstract, blocks, maxChars, rawText = '', manuscript = null) {
  const headerLines = [
    `TITLE: ${title || '(Untitled Manuscript)'}`,
    `ABSTRACT:\n${abstract || '(No abstract provided)'}`,
    ''
  ];
  const headerText = headerLines.join('\n');

  const sectionBlocks = blocks.filter((b) => b.kind === 'section');
  const mainBodySections = sectionBlocks.filter((b) => !b.isAppendix && !b.isReferences);
  const appendixSections = sectionBlocks.filter((b) => b.isAppendix && !b.isReferences);
  const refSections = sectionBlocks.filter((b) => b.isReferences);

  const mainBodyChars = mainBodySections.reduce((acc, b) => acc + b.text.length, 0) + abstract.length;
  const totalSectionChars = sectionBlocks.reduce((acc, b) => acc + b.text.length, 0);
  const totalSourceChars = Math.max(rawText.length, totalSectionChars + abstract.length);

  const renderedBlocks = blocks.map((b) => {
    const label = b.title ? `${b.anchor} ${b.title}` : b.anchor;
    return `${label}\n${b.text}`;
  });

  const fullText = `${headerText}${renderedBlocks.join('\n\n')}`.trim();

  const buildCoverage = (includedMainChars, includedAllSectionChars, truncated, omittedAnchors) => {
    const mainBodyCoveragePct = mainBodyChars > 0
      ? Math.min(100, Math.round((includedMainChars / mainBodyChars) * 1000) / 10)
      : 100;
    const denomTotal = Math.max(1, totalSourceChars);
    const totalCoveragePct = Math.min(100, Math.round(((includedAllSectionChars + abstract.length) / denomTotal) * 1000) / 10);

    const exactPdfPages = (manuscript && typeof manuscript === 'object' && Number.isFinite(manuscript?.metrics?.exactPdfPages))
      ? manuscript.metrics.exactPdfPages
      : null;
    const extractionWarnings = [];
    if (mainBodyCoveragePct < 95) {
      extractionWarnings.push(`Main body coverage is ${mainBodyCoveragePct}% (< 95%) due to dossier character budget.`);
    }
    if (mainBodySections.length === 0 && rawText.length > 500) {
      extractionWarnings.push('Zero main-body sections were detected; only appendix or backmatter blocks were indexed.');
    }
    if (exactPdfPages !== null && exactPdfPages >= 6 && mainBodyChars < 4000) {
      extractionWarnings.push(`PDF has ${exactPdfPages} pages but only ${mainBodyChars} main-body characters were extracted (possible scanned/image PDF or column-extraction failure).`);
    }
    if (!title || title.length <= 3 || title === 'Untitled Manuscript') {
      if (rawText.length > 500) {
        extractionWarnings.push(`Suspicious extracted title ("${title || ''}"); verify PDF text layer.`);
      }
    }
    if (manuscript?.sourceFormat === 'pdf' && rawText.length >= 600) {
      // Sample head, middle, and tail windows so late-page gluing or control corruption is never missed
      const winLen = 6000;
      const windows = rawText.length <= winLen * 2
        ? [rawText]
        : [
            rawText.slice(0, winLen),
            rawText.slice(Math.floor((rawText.length - winLen) / 2), Math.floor((rawText.length - winLen) / 2) + winLen),
            rawText.slice(rawText.length - winLen),
          ];
      let gluedDetected = null;
      let totalCtrl = 0;
      let totalSampledChars = 0;
      for (const win of windows) {
        totalSampledChars += win.length;
        const ctrlMatches = win.match(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g);
        if (ctrlMatches) totalCtrl += ctrlMatches.length;

        // Strip bounded-length URLs linearly (no backtracking) BEFORE spacing checks
        const urlStripped = win.replace(/(?:https?:\/\/|www\.)[^\s]{1,220}/gi, ' ').trim();
        if (urlStripped.length < 400) continue;

        // Step 1: Catch extreme single-token / near-zero-whitespace gluing BEFORE exempting paths/compounds
        // (prevents 6000-char glued tokens containing a stray '/' or '-' from bypassing detection)
        const rawTokens = urlStripped.split(/\s+/).filter(Boolean);
        const rawWsCount = (urlStripped.match(/\s/g) || []).length;
        const rawWsRatio = rawWsCount / urlStripped.length;
        if (rawTokens.length < 15 && rawWsRatio < 0.04) {
          gluedDetected = `only ${rawTokens.length} tokens across ${urlStripped.length} chars`;
          break;
        }

        // Step 2: Filter out bounded legitimate file/code paths and lowercase multi-hyphen scientific compounds
        // in strictly linear O(n) time (zero regex backtracking)
        const proseTokens = rawTokens.filter((t) => {
          if (t.length <= 160 && /[\/\\_]/.test(t)) return false;
          if (t.length <= 80 && t.includes('-')) {
            const parts = t.split('-');
            const camelJumps = (t.match(/[a-z][A-Z]/g) || []).length;
            if (parts.length >= 3 && camelJumps <= 1 && parts.every((p) => p.length <= 18)) {
              return false;
            }
          }
          return true;
        });
        const alphaTokens = proseTokens.filter((t) => /[A-Za-z]{4}/.test(t));
        if (alphaTokens.length >= 20) {
          const avgLen = alphaTokens.reduce((acc, t) => acc + t.length, 0) / alphaTokens.length;
          if (avgLen > 14.5 && rawWsRatio < 0.09) {
            gluedDetected = `avg token length ${avgLen.toFixed(1)} chars, space ratio ${(rawWsRatio * 100).toFixed(1)}%`;
            break;
          }
        }
      }
      if (gluedDetected) {
        extractionWarnings.push(`Extracted PDF text appears glued without normal word spacing (${gluedDetected}); install pdftotext or supply LaTeX source.`);
      }
      if (totalCtrl >= 20 || (totalSampledChars > 0 && totalCtrl / totalSampledChars > 0.002)) {
        extractionWarnings.push(`Extracted PDF text contains high control-character density (${totalCtrl} control chars); verify font encoding or supply LaTeX source.`);
      }
    }

    return {
      totalSourceChars,
      includedChars: includedAllSectionChars + abstract.length,
      mainBodyChars,
      includedMainBodyChars: includedMainChars,
      mainBodyCoveragePct,
      totalCoveragePct,
      mainBodySectionCount: mainBodySections.length,
      appendixSectionCount: appendixSections.length,
      referencesSectionCount: refSections.length,
      truncated,
      omittedAnchors,
      extractionSuspicious: extractionWarnings.length > 0,
      extractionWarnings,
    };
  };

  if (fullText.length <= maxChars) {
    return {
      plainText: fullText,
      truncated: false,
      coverage: buildCoverage(mainBodyChars, totalSectionChars, false, []),
    };
  }

  // Priority-tiered budget allocation:
  //   Tier 1: ALL Main-Body sections + Figures/Tables/Equations (100% preserved first!)
  //   Tier 2: Appendix sections (preserved in order while budget lasts)
  //   Tier 3: References sections (trimmed first so main paper & proofs are never starved)
  const reservedTail = blocks
    .filter((b) => b.kind === 'tier0' || b.kind === 'deai' || b.kind === 'ledger')
    .map((b) => `${b.anchor} ${b.title}\n${b.text}`)
    .join('\n\n');

  const availableForContent = Math.max(2000, maxChars - headerText.length - reservedTail.length - 400);

  const tier1 = blocks.filter((b) =>
    (b.kind === 'section' && !b.isAppendix && !b.isReferences)
    || b.kind === 'figure'
    || b.kind === 'table'
    || b.kind === 'equation'
    || b.kind === 'theorem'
    || b.kind === 'algorithm',
  );
  const tier2 = blocks.filter((b) => b.kind === 'section' && b.isAppendix && !b.isReferences);
  const tier3 = blocks.filter((b) => b.kind === 'section' && b.isReferences);

  const orderedTiers = [...tier1, ...tier2, ...tier3];
  const kept = [];
  const omittedAnchors = [];
  let used = 0;
  let includedMainChars = abstract.length;
  let includedAllSectionChars = 0;

  // Check if Tier 1 alone exceeds budget; if so, allocate proportional shares across Tier 1 sections
  const tier1TotalLen = tier1.reduce((acc, b) => acc + b.text.length + (b.title ? b.title.length : 0) + b.anchor.length + 4, 0);
  const tier1SectionFloor = tier1TotalLen > availableForContent
    ? Math.max(300, Math.floor(availableForContent / Math.max(1, tier1.length)))
    : null;

  for (const b of orderedTiers) {
    const label = b.title ? `${b.anchor} ${b.title}` : b.anchor;
    const rawBlock = `${label}\n${b.text}`;
    const remainingBudget = availableForContent - used;

    if (remainingBudget <= label.length + 60) {
      omittedAnchors.push(b.anchor);
      continue;
    }

    const capForThis = (tier1SectionFloor !== null && !b.isAppendix && !b.isReferences && b.kind === 'section')
      ? Math.min(rawBlock.length, Math.max(tier1SectionFloor, Math.floor(remainingBudget * 0.5)))
      : rawBlock.length;

    if (rawBlock.length <= remainingBudget && rawBlock.length <= capForThis) {
      kept.push(rawBlock);
      used += rawBlock.length + 2;
      if (b.kind === 'section') {
        includedAllSectionChars += b.text.length;
        if (!b.isAppendix && !b.isReferences) includedMainChars += b.text.length;
      }
    } else {
      const sliceLen = Math.max(120, Math.min(remainingBudget, capForThis) - label.length - 48);
      if (sliceLen <= 0) {
        omittedAnchors.push(b.anchor);
        continue;
      }
      const trimmedBody = b.text.slice(0, sliceLen);
      const tag = b.isReferences
        ? '[REFERENCES TRIMMED FOR TOKEN BUDGET]'
        : (b.isAppendix ? '[APPENDIX TRIMMED FOR TOKEN BUDGET]' : '[TRUNCATED FOR TOKEN BUDGET]');
      kept.push(`${label}\n${trimmedBody}\n${tag}`);
      used += trimmedBody.length + label.length + tag.length + 6;
      if (b.kind === 'section') {
        includedAllSectionChars += trimmedBody.length;
        if (!b.isAppendix && !b.isReferences) includedMainChars += trimmedBody.length;
      }
    }
  }

  const assembled = [headerText.trim(), ...kept, reservedTail].filter(Boolean).join('\n\n');
  return {
    plainText: assembled,
    truncated: true,
    coverage: buildCoverage(includedMainChars, includedAllSectionChars, true, omittedAnchors),
  };
}

export function buildDossier(manuscript, venueSpec = null, tier0Report = null, opts = {}) {
  const maxChars = Number.isFinite(opts.maxChars) && opts.maxChars >= 2000
    ? Math.floor(opts.maxChars)
    : DEFAULT_MAX_DOSSIER_CHARS;

  const isStringInput = typeof manuscript === 'string';
  const rawText = isStringInput
    ? normalizeText(manuscript)
    : normalizeText(manuscript?.manuscriptText || manuscript?.text || '');
  const title = isStringInput
    ? 'Untitled Manuscript'
    : normalizeText(manuscript?.title || 'Untitled Manuscript');
  const abstract = isStringInput
    ? ''
    : normalizeText(manuscript?.abstract || '');

  const blocks = sliceManuscriptBlocks(manuscript, tier0Report, opts);
  const manuscriptSignals = extractManuscriptSignals(abstract, rawText, blocks, tier0Report, manuscript);
  const stage1Ledger = buildStage1LedgerBlock(abstract, blocks, manuscriptSignals);
  blocks.push(stage1Ledger.block);

  const { plainText, truncated, coverage } = renderBlocksWithBudget(title, abstract, blocks, maxChars, rawText, manuscript);

  const canonicalDigestInput = JSON.stringify({
    title,
    abstract,
    contentSha256: (!isStringInput && manuscript?.contentSha256) ? manuscript.contentSha256 : null,
    blocks: blocks.map((b) => ({ anchor: b.anchor, kind: b.kind, title: b.title, text: b.text }))
  });
  const dossierSha256 = createHash('sha256').update(canonicalDigestInput, 'utf8').digest('hex');
  const envelopeHash16 = dossierSha256.slice(0, 16);
  const envelopedText = wrapUntrustedEnvelope(plainText, envelopeHash16);
  const estimatedTokens = estimateTokens(envelopedText);

  const baseIncomplete = detectIncompletePackage(title, abstract, rawText, blocks);
  const incompleteReasons = [...baseIncomplete.incompleteReasons];
  if (coverage.extractionSuspicious) {
    for (const w of coverage.extractionWarnings) {
      if (!incompleteReasons.includes(w)) incompleteReasons.push(w);
    }
  }
  const incompletePackage = incompleteReasons.length > 0;

  const sectionCount = blocks.filter((b) => b.kind === 'section').length;
  const figureCount = blocks.filter((b) => b.kind === 'figure').length;
  const tableCount = blocks.filter((b) => b.kind === 'table').length;
  const equationCount = blocks.filter((b) => b.kind === 'equation').length;
  const theoremCount = blocks.filter((b) => b.kind === 'theorem').length;
  const algorithmCount = blocks.filter((b) => b.kind === 'algorithm').length;
  const bodyWords = (!isStringInput && Number.isFinite(manuscript?.metrics?.bodyWords))
    ? manuscript.metrics.bodyWords
    : countWords(rawText);

  const anchorCatalog = blocks.map((b) => ({
    anchor: b.anchor,
    kind: b.kind,
    title: sanitizeUntrustedEnvelopeMarkers(b.title || b.anchor),
    preview: sanitizeUntrustedEnvelopeMarkers(normalizeText(b.text || '').replace(/\s+/g, ' ')).slice(0, 140),
  }));

  return {
    schemaVersion: '1.0.0',
    dossierSha256,
    envelopeHash16,
    estimatedTokens,
    incompletePackage,
    incompleteReasons,
    truncated,
    coverage,
    venueId: venueSpec?.id || null,
    title,
    abstract,
    blocks,
    anchorIndex: blocks.map((b) => b.anchor),
    anchorCatalog,
    claimEvidenceLedger: stage1Ledger.ledgerData,
    sectionsSummary: blocks
      .filter((b) => b.kind === 'section')
      .map((b) => ({
        anchor: b.anchor,
        title: b.title,
        wordCount: b.wordCount,
        isAppendix: Boolean(b.isAppendix),
        isReferences: Boolean(b.isReferences),
      })),
    tier0Summary: tier0Report?.summary || null,
    metrics: {
      bodyWords,
      estimatedBodyPages: (!isStringInput && Number.isFinite(manuscript?.metrics?.estimatedBodyPages))
        ? manuscript.metrics.estimatedBodyPages
        : Number((bodyWords / 650).toFixed(1)),
      sectionCount,
      figureCount,
      tableCount,
      equationCount,
      theoremCount,
      algorithmCount,
      codeFileCount: Array.isArray(manuscript?.codeFiles) ? manuscript.codeFiles.length : 0,
      bibEntryCount: (!isStringInput && Number.isFinite(manuscript?.metrics?.bibEntryCount))
        ? manuscript.metrics.bibEntryCount
        : 0
    },
    manuscriptSignals,
    plainText,
    envelopedText
  };
}
