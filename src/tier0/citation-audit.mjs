import { parseLatexStructure, offsetToSectionAnchor, readBalancedGroup } from './latex-parser.mjs';

const RETRACTED_DATASETS = [
  {
    name: 'DukeMTMC / DukeMTMC-reID',
    re: /\bDukeMTMC(?:-reID|-VideoReID)?\b/i,
    severity: 'BLOCKER',
    message: 'DukeMTMC was withdrawn by Duke University due to lack of IRB approval and informed consent; it is banned at major CV/ML venues (CVPR, ICCV, ECCV, NeurIPS, TPAMI).',
    remediation: 'Remove DukeMTMC experiments and replace with ethically approved consented benchmarks.',
  },
  {
    name: 'MS-Celeb-1M (MS1M)',
    re: /\b(?:MS-?Celeb-?1M|MS1M(?:-ArcFace|-RetinaFace|-v2|-v3)?)\b/i,
    severity: 'BLOCKER',
    message: 'MS-Celeb-1M was withdrawn by Microsoft in 2019 due to privacy and non-consensual scraping concerns; banned at top CV/ML conferences.',
    remediation: 'Remove MS-Celeb-1M and substitute a consented or synthetic face recognition dataset.',
  },
  {
    name: '80 Million Tiny Images',
    re: /\b(?:80\s*Million\s*Tiny\s*Images|Tiny\s*Images\s*dataset|TinyImages)\b/i,
    severity: 'BLOCKER',
    message: '80 Million Tiny Images was permanently withdrawn by MIT in 2020 due to derogatory labels and offensive imagery.',
    remediation: 'Remove 80 Million Tiny Images and replace with a vetted public benchmark.',
  },
  {
    name: 'MegaFace',
    re: /\bMegaFace\b/i,
    severity: 'BLOCKER',
    message: 'MegaFace was decommissioned by the University of Washington due to non-consensual biometric scraping.',
    remediation: 'Remove MegaFace evaluation and replace with an ethically vetted benchmark.',
  },
  {
    name: 'Brainwash',
    re: /\bBrainwash\s+dataset\b/i,
    severity: 'BLOCKER',
    message: 'The Brainwash surveillance dataset was withdrawn over privacy and consent violations.',
    remediation: 'Replace Brainwash with an ethically sourced, consented benchmark.',
  },
  {
    name: 'VGGFace / VGGFace2',
    re: /\bVGGFace2?\b/i,
    severity: 'WARNING',
    message: 'VGGFace / VGGFace2 was taken down by Oxford VGG; verify venue ethics policy and licensing compliance before submission.',
    remediation: 'Document dataset provenance/ethics justification or migrate to an actively maintained consented benchmark.',
  },
  {
    name: 'Labeled Faces in the Wild (LFW)',
    re: /\b(?:Labeled\s+Faces\s+in\s+the\s+Wild|\bLFW\b(?=\s+(?:dataset|benchmark|accuracy|verification)))/i,
    severity: 'WARNING',
    message: 'LFW carries well-documented demographic skew and consent caveats at modern CV/ML venues.',
    remediation: 'Include demographic/consent limitations in the Ethics/Limitations section and supplement with balanced benchmarks.',
  },
  {
    name: 'Boston Housing',
    re: /\bBoston\s+Housing(?:\s+dataset)?\b/i,
    severity: 'WARNING',
    message: 'The Boston Housing dataset was deprecated in scikit-learn due to an unethical racial self-segregation feature.',
    remediation: 'Replace with California Housing or Ames Housing unless explicitly auditing historical bias.',
  },
  {
    name: 'ImageNet Person Subtree',
    re: /\bImageNet\s+Person\s+subtree\b/i,
    severity: 'WARNING',
    message: 'The ImageNet Person subtree was deprecated due to offensive and non-imageable categories.',
    remediation: 'Use the cleaned ImageNet subset with deprecated person synsets excluded.',
  },
];

const PLACEHOLDER_CITE_KEYS = /^(?:tbd|todo|xxx|ref|cite\??|\?+|placeholder|fixme|insert_?cite|author\d{4}|key\d*)$/i;

/**
 * Pure-JS brace-balanced BibTeX parser.
 */
export function parseBibTeX(bibContent) {
  if (typeof bibContent !== 'string' || bibContent.trim().length === 0) {
    return { entries: [], duplicateKeys: [] };
  }

  const entries = [];
  const seenKeys = new Map();
  const duplicateKeys = new Set();
  const len = bibContent.length;
  let i = 0;

  while (i < len) {
    const atIdx = bibContent.indexOf('@', i);
    if (atIdx === -1) break;

    const headMatch = /^@([A-Za-z]+)\s*([{(])/.exec(bibContent.slice(atIdx));
    if (!headMatch) {
      i = atIdx + 1;
      continue;
    }

    const type = headMatch[1].toLowerCase();
    const openCh = headMatch[2];
    const closeCh = openCh === '{' ? '}' : ')';
    const openPos = atIdx + headMatch[0].length - 1;
    const grp = readBalancedGroup(bibContent, openPos, openCh, closeCh);
    if (!grp) {
      i = openPos + 1;
      continue;
    }
    i = grp.end;

    if (type === 'comment' || type === 'preamble' || type === 'string') {
      continue;
    }

    const body = grp.content;
    const commaIdx = body.indexOf(',');
    if (commaIdx === -1) continue;

    const key = body.slice(0, commaIdx).trim();
    if (!key) continue;

    if (seenKeys.has(key)) {
      duplicateKeys.add(key);
    } else {
      seenKeys.set(key, true);
    }

    const fields = Object.create(null);
    let p = commaIdx + 1;
    while (p < body.length) {
      while (p < body.length && /[\s,]/.test(body[p])) p += 1;
      if (p >= body.length) break;

      const nameStart = p;
      while (p < body.length && /[A-Za-z0-9_-]/.test(body[p])) p += 1;
      const fieldName = body.slice(nameStart, p).toLowerCase();
      while (p < body.length && /\s/.test(body[p])) p += 1;
      if (!fieldName || body[p] !== '=') {
        while (p < body.length && body[p] !== ',') p += 1;
        continue;
      }
      p += 1; // skip '='
      while (p < body.length && /\s/.test(body[p])) p += 1;

      let val = '';
      if (body[p] === '{') {
        const fGrp = readBalancedGroup(body, p, '{', '}');
        if (fGrp) {
          val = fGrp.content.trim();
          p = fGrp.end;
        } else {
          break;
        }
      } else if (body[p] === '"') {
        p += 1;
        const valStart = p;
        let depth = 0;
        while (p < body.length) {
          if (body[p] === '\\') { p += 2; continue; }
          if (body[p] === '{') depth += 1;
          else if (body[p] === '}' && depth > 0) depth -= 1;
          else if (body[p] === '"' && depth === 0) break;
          p += 1;
        }
        val = body.slice(valStart, p).trim();
        p += 1;
      } else {
        const valStart = p;
        while (p < body.length && body[p] !== ',') p += 1;
        val = body.slice(valStart, p).trim();
      }
      if (fieldName !== '__proto__' && fieldName !== 'constructor' && fieldName !== 'prototype') {
        fields[fieldName] = val.replace(/\s+/g, ' ');
      }
    }

    entries.push({ key, type, fields, offset: atIdx });
  }

  return { entries, duplicateKeys: [...duplicateKeys] };
}

function extractInlineBibitems(text) {
  const keys = new Set();
  const re = /\\bibitem(?:\s*\[[^\]]*\])?\s*\{([^}]+)\}/g;
  let m;
  while ((m = re.exec(text)) !== null) {
    keys.add(m[1].trim());
  }
  return keys;
}

async function verifyEntriesOpenAlex(entries, opts) {
  const fetchImpl = opts.fetchImpl || globalThis.fetch;
  const maxChecks = Math.min(opts.maxOnlineChecks ?? 10, entries.length);
  const timeoutMs = opts.timeoutMs ?? 6000;

  const summary = {
    enabled: true,
    checked: 0,
    retracted: 0,
    unverified: 0,
    errors: [],
    findings: [],
  };

  if (typeof fetchImpl !== 'function') {
    summary.errors.push('Global fetch is unavailable in this runtime.');
    return summary;
  }

  for (let i = 0; i < maxChecks; i += 1) {
    const entry = entries[i];
    const doiRaw = entry.fields.doi ? entry.fields.doi.replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, '').trim() : '';
    const titleRaw = entry.fields.title ? entry.fields.title.replace(/[{}]/g, '').trim() : '';

    if (!doiRaw && titleRaw.length < 8) continue;

    const url = doiRaw
      ? `https://api.openalex.org/works/https://doi.org/${encodeURIComponent(doiRaw)}`
      : `https://api.openalex.org/works?search=${encodeURIComponent(titleRaw)}&per-page=1`;

    try {
      const resp = await fetchImpl(url, {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          'User-Agent': 'AreaChair-CitationAudit/1.0 (read-only)',
        },
        signal: AbortSignal.timeout(timeoutMs),
      });

      summary.checked += 1;
      if (resp.status === 404 && doiRaw) {
        summary.unverified += 1;
        summary.findings.push({
          family: 'citations',
          severity: 'WARNING',
          code: 'CITE_UNVERIFIED_DOI',
          anchor: '[BIB]',
          message: `BibTeX entry "${entry.key}" has DOI "${doiRaw}" that was not found in OpenAlex (HTTP 404).`,
          remediation: 'Verify the DOI spelling and confirm the referenced work exists.',
        });
        continue;
      }
      if (!resp.ok) {
        summary.errors.push(`OpenAlex returned HTTP ${resp.status} for "${entry.key}".`);
        continue;
      }

      const data = await resp.json();
      const work = doiRaw ? data : (Array.isArray(data.results) ? data.results[0] : null);
      if (work && work.is_retracted === true) {
        summary.retracted += 1;
        summary.findings.push({
          family: 'citations',
          severity: 'BLOCKER',
          code: 'CITE_RETRACTED_WORK',
          anchor: '[BIB]',
          message: `Cited work "${entry.key}" ("${titleRaw || doiRaw}") is flagged as RETRACTED in OpenAlex.`,
          remediation: 'Remove or explicitly discuss the retraction of this cited work.',
        });
      }
    } catch (err) {
      summary.errors.push(`OpenAlex check failed for "${entry.key}": ${err.message}`);
    }
  }

  return summary;
}

/**
 * Audits citations, BibTeX metadata hygiene, placeholder citations, retracted benchmark datasets,
 * and (only when opts.verifyCitations === true) read-only OpenAlex retraction/DOI verification.
 */
export function auditCitations(manuscript, opts = {}) {
  const text = typeof manuscript === 'string'
    ? manuscript
    : (manuscript?.manuscriptText || '');
  const bibContent = typeof manuscript === 'object' && manuscript !== null
    ? (manuscript.bibContent || '')
    : (opts.bibContent || '');

  const parsed = opts.parsedStructure || parseLatexStructure(text);
  const sections = (manuscript && Array.isArray(manuscript.sections) && manuscript.sections.length > 0)
    ? manuscript.sections
    : parsed.sections;

  const { entries: bibEntries, duplicateKeys } = parseBibTeX(bibContent);
  const inlineBibKeys = extractInlineBibitems(text);
  const definedKeys = new Set([...bibEntries.map((e) => e.key), ...inlineBibKeys]);

  const findings = [];
  const undefinedKeySet = new Set();

  // 1. Duplicate BibTeX keys
  for (const dupKey of duplicateKeys) {
    findings.push({
      family: 'citations',
      severity: 'BLOCKER',
      code: 'BIB_DUPLICATE_KEY',
      anchor: '[BIB]',
      message: `Duplicate BibTeX entry key "${dupKey}" found in bibliography.`,
      remediation: `Merge or deduplicate the repeated "${dupKey}" entry in your .bib file.`,
    });
  }

  // 2. Placeholder citations inside \cite{...} and prose
  const citedKeys = new Set();
  for (const cite of parsed.citations) {
    citedKeys.add(cite.key);
    if (PLACEHOLDER_CITE_KEYS.test(cite.key)) {
      findings.push({
        family: 'citations',
        severity: 'BLOCKER',
        code: 'CITE_PLACEHOLDER',
        anchor: cite.anchor,
        message: `Placeholder citation key "\\${cite.command}{${cite.key}}" detected.`,
        remediation: 'Replace the placeholder citation with a verified reference key.',
      });
    } else if (definedKeys.size > 0 && !definedKeys.has(cite.key)) {
      undefinedKeySet.add(cite.key);
      findings.push({
        family: 'citations',
        severity: 'BLOCKER',
        code: 'CITE_UNDEFINED_KEY',
        anchor: cite.anchor,
        message: `Citation key "${cite.key}" is not defined in the provided .bib file or \\bibitem entries.`,
        remediation: `Add "${cite.key}" to your .bib file or fix the typo in \\${cite.command}{${cite.key}}.`,
      });
    }
  }

  // Plain-text placeholder citations
  const prosePlaceholderRe = /\[(?:citation\s+needed|cite\?|ref\?|\?+)\]|(?:\(TBD\)|\(AUTHOR,\s*YEAR\))/gi;
  let pm;
  while ((pm = prosePlaceholderRe.exec(text)) !== null) {
    findings.push({
      family: 'citations',
      severity: 'BLOCKER',
      code: 'CITE_PLACEHOLDER',
      anchor: offsetToSectionAnchor(sections, pm.index),
      message: `Draft citation placeholder "${pm[0]}" found in manuscript prose.`,
      remediation: 'Replace all draft citation placeholders before submission.',
    });
  }

  // 3. BibTeX entry metadata quality checks
  const maxValidYear = new Date().getUTCFullYear() + 1;
  for (const entry of bibEntries) {
    const { key, type, fields } = entry;
    const author = fields.author || '';
    const yearStr = fields.year || '';
    const title = fields.title || '';

    if (/\bet\s+al\.?\b/i.test(author)) {
      findings.push({
        family: 'citations',
        severity: 'WARNING',
        code: 'BIB_ET_AL_IN_AUTHOR',
        anchor: '[BIB]',
        message: `BibTeX entry "${key}" contains literal "et al." in author field ("${author.slice(0, 80)}").`,
        remediation: 'List complete author names separated by "and" (or use BibTeX "and others").',
      });
    }

    if (!yearStr) {
      findings.push({
        family: 'citations',
        severity: 'WARNING',
        code: 'BIB_MISSING_YEAR',
        anchor: '[BIB]',
        message: `BibTeX entry "${key}" is missing a publication year.`,
        remediation: `Add the verified publication year to "${key}".`,
      });
    } else {
      const yearMatch = /\b(\d{4})\b/.exec(yearStr);
      const y = yearMatch ? parseInt(yearMatch[1], 10) : Number.NaN;
      if (!Number.isFinite(y) || y < 1930 || y > maxValidYear) {
        findings.push({
          family: 'citations',
          severity: 'WARNING',
          code: 'BIB_SUSPICIOUS_YEAR',
          anchor: '[BIB]',
          message: `BibTeX entry "${key}" has a suspicious year value ("${yearStr}").`,
          remediation: `Check and correct the publication year for "${key}".`,
        });
      }
    }

    if (!title) {
      findings.push({
        family: 'citations',
        severity: 'WARNING',
        code: 'BIB_MISSING_TITLE',
        anchor: '[BIB]',
        message: `BibTeX entry "${key}" is missing a title field.`,
        remediation: `Add the paper title to BibTeX entry "${key}".`,
      });
    }

    if (type === 'inproceedings' && !fields.booktitle) {
      findings.push({
        family: 'citations',
        severity: 'WARNING',
        code: 'BIB_MISSING_VENUE',
        anchor: '[BIB]',
        message: `Conference entry "@inproceedings{${key}}" is missing a "booktitle" venue field.`,
        remediation: `Add the conference proceedings name in "booktitle" for "${key}".`,
      });
    }
    if (type === 'article' && !fields.journal && !fields.journaltitle) {
      findings.push({
        family: 'citations',
        severity: 'WARNING',
        code: 'BIB_MISSING_VENUE',
        anchor: '[BIB]',
        message: `Journal entry "@article{${key}}" is missing a "journal" field.`,
        remediation: `Add the journal name (or switch entry type to @misc for preprints) for "${key}".`,
      });
    }
  }

  // 4. Retracted / withdrawn benchmark datasets
  const retractedDatasets = [];
  const combinedText = `${text}\n${bibContent}`;
  for (const ds of RETRACTED_DATASETS) {
    const m = ds.re.exec(combinedText);
    if (m) {
      const anchor = m.index < text.length ? offsetToSectionAnchor(sections, m.index) : '[BIB]';
      const hit = {
        dataset: ds.name,
        severity: ds.severity,
        anchor,
        message: ds.message,
        remediation: ds.remediation,
      };
      retractedDatasets.push(hit);
      findings.push({
        family: 'datasets',
        severity: ds.severity,
        code: 'RETRACTED_DATASET_HIT',
        anchor,
        message: `${ds.name}: ${ds.message}`,
        remediation: ds.remediation,
      });
    }
  }

  const baseResult = {
    bibEntryCount: bibEntries.length,
    citedKeyCount: citedKeys.size,
    undefinedKeys: [...undefinedKeySet],
    duplicateKeys,
    retractedDatasets,
    onlineVerification: {
      enabled: false,
      checked: 0,
      retracted: 0,
      unverified: 0,
      errors: [],
    },
    findings,
  };

  // Optional online OpenAlex check (STRICTLY disabled by default!)
  if (opts.verifyCitations === true && bibEntries.length > 0) {
    return verifyEntriesOpenAlex(bibEntries, opts).then((onlineSummary) => {
      const { findings: onlineFindings, ...onlineMeta } = onlineSummary;
      return {
        ...baseResult,
        onlineVerification: onlineMeta,
        findings: [...baseResult.findings, ...onlineFindings],
      };
    });
  }

  return baseResult;
}
