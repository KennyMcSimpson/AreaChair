const VERBATIM_ENVS = new Set(['verbatim', 'verbatim*', 'lstlisting', 'minted', 'Verbatim', 'comment']);

const SECTION_CMD_LEVELS = {
  chapter: 1,
  section: 1,
  subsection: 2,
  subsubsection: 3,
};

const KNOWN_PUBLIC_FRAMEWORK_REPOS = [
  /github\.com\/pytorch\/pytorch\b/i,
  /github\.com\/tensorflow\/tensorflow\b/i,
  /github\.com\/huggingface\/transformers\b/i,
  /github\.com\/scikit-learn\/scikit-learn\b/i,
  /github\.com\/numpy\/numpy\b/i,
  /github\.com\/scipy\/scipy\b/i,
  /github\.com\/google\/jax\b/i,
  /github\.com\/llvm\/llvm-project\b/i,
];

const ANONYMOUS_HOST_PATTERNS = [
  /anonymous\.4open\.science/i,
  /github\.com\/anonymous\b/i,
  /github\.com\/anon[-_a-z0-9]*\b/i,
  /osf\.io\/[a-z0-9]+\/?\?view_only=/i,
  /example\.com/i,
  /example\.org/i,
];

/**
 * Replaces unescaped LaTeX "%" comments with spaces while preserving exact character offsets and newlines.
 */
export function stripLatexCommentsPreserveOffsets(text) {
  if (typeof text !== 'string' || text.length === 0) return '';
  const chars = text.split('');
  let i = 0;
  while (i < chars.length) {
    if (chars[i] === '%') {
      // Count preceding backslashes to distinguish escaped \% from a real comment.
      let bs = 0;
      let k = i - 1;
      while (k >= 0 && chars[k] === '\\') {
        bs += 1;
        k -= 1;
      }
      if (bs % 2 === 0) {
        while (i < chars.length && chars[i] !== '\n' && chars[i] !== '\r') {
          chars[i] = ' ';
          i += 1;
        }
        continue;
      }
    }
    i += 1;
  }
  return chars.join('');
}

/**
 * Reads a balanced delimiter group starting at openIndex (e.g. "{" ... "}").
 * Returns { content, start, end } where end is index immediately after closing delimiter, or null.
 */
export function readBalancedGroup(text, openIndex, openCh = '{', closeCh = '}') {
  if (openIndex < 0 || openIndex >= text.length || text[openIndex] !== openCh) {
    return null;
  }
  let depth = 0;
  for (let i = openIndex; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === '\\') {
      i += 1;
      continue;
    }
    if (ch === openCh) {
      depth += 1;
    } else if (ch === closeCh) {
      depth -= 1;
      if (depth === 0) {
        return {
          content: text.slice(openIndex + 1, i),
          start: openIndex,
          end: i + 1,
        };
      }
    }
  }
  return null;
}

/**
 * Strips common LaTeX markup to estimate readable prose word count.
 */
export function countWordsPlain(text) {
  if (typeof text !== 'string' || text.trim().length === 0) return 0;
  const cleaned = text
    .replace(/\\(?:cite|citep|citet|ref|eqref|label|cref|Cref|autoref|usepackage|documentclass|bibliographystyle|bibliography|includegraphics)(?:\[[^\]]*\])?\{[^}]*\}/g, ' ')
    .replace(/\\(?:begin|end)\{[^}]*\}/g, ' ')
    .replace(/\\[A-Za-z@]+\*?/g, ' ')
    .replace(/[{}$\\~^_#&]/g, ' ');
  const tokens = cleaned.match(/[A-Za-z0-9]+(?:[-'][A-Za-z0-9]+)*/g);
  return tokens ? tokens.length : 0;
}

function cleanLatexText(raw) {
  if (!raw) return '';
  return raw
    .replace(/\\(?:textbf|textit|emph|texttt|textrm|textsc|underline)\{([^{}]*)\}/g, '$1')
    .replace(/\\(?:footnote|thanks)\{[^{}]*\}/g, '')
    .replace(/\\\\/g, ' ')
    .replace(/\\[~,; ]/g, ' ')
    .replace(/[{}]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeRelKey(p) {
  return String(p || '').replace(/\\/g, '/').replace(/^\.\//, '');
}

function dirnamePosix(p) {
  const idx = p.lastIndexOf('/');
  return idx === -1 ? '' : p.slice(0, idx);
}

function joinPosix(dir, rel) {
  const cleanRel = normalizeRelKey(rel);
  if (!dir) return cleanRel;
  const parts = `${dir}/${cleanRel}`.split('/');
  const out = [];
  for (const part of parts) {
    if (part === '' || part === '.') continue;
    if (part === '..') {
      if (out.length > 0) out.pop();
    } else {
      out.push(part);
    }
  }
  return out.join('/');
}

/**
 * Flattens \input{...}, \include{...}, and \subfile{...} references across an in-memory file map
 * with strict cycle detection, depth limits, and total size caps.
 */
export function flattenLatexFiles(rootFile, fileMap, opts = {}) {
  const maxDepth = opts.maxDepth ?? 20;
  const maxOutputChars = opts.maxOutputChars ?? 8 * 1024 * 1024;
  const warnings = [];
  const includedFiles = [];

  const normalizedMap = new Map();
  for (const [k, v] of fileMap.entries()) {
    normalizedMap.set(normalizeRelKey(k), v);
  }

  function resolveTexTarget(currentFile, rawArg) {
    const cleaned = rawArg.trim().replace(/^["']|["']$/g, '');
    if (!cleaned || cleaned.includes('..') || cleaned.startsWith('/') || /^[A-Za-z]:/.test(cleaned)) {
      return null;
    }
    const baseDir = dirnamePosix(currentFile);
    const candidates = [
      joinPosix(baseDir, cleaned),
      joinPosix(baseDir, `${cleaned}.tex`),
      normalizeRelKey(cleaned),
      normalizeRelKey(`${cleaned}.tex`),
    ];
    for (const c of candidates) {
      if (normalizedMap.has(c)) return c;
    }
    return null;
  }

  let totalChars = 0;

  function expand(fileKey, stack, depth) {
    const content = normalizedMap.get(fileKey);
    if (typeof content !== 'string') return '';
    if (depth > maxDepth) {
      warnings.push(`Maximum LaTeX \\input nesting depth (${maxDepth}) exceeded at "${fileKey}".`);
      return '';
    }
    if (stack.has(fileKey)) {
      warnings.push(`Circular LaTeX \\input cycle detected at "${fileKey}" — skipped recursive expansion.`);
      return '';
    }

    stack.add(fileKey);
    includedFiles.push(fileKey);

    const stripped = stripLatexCommentsPreserveOffsets(content);
    const inputRe = /\\(?:input|include|subfile)\s*(?:\{([^}]+)\}|([^\s%{}]+))/g;
    let out = '';
    let lastPos = 0;
    let match;

    while ((match = inputRe.exec(stripped)) !== null) {
      const start = match.index;
      const end = inputRe.lastIndex;
      const targetArg = (match[1] || match[2] || '').trim();

      out += content.slice(lastPos, start);
      lastPos = end;

      const resolved = resolveTexTarget(fileKey, targetArg);
      if (resolved) {
        const expanded = expand(resolved, stack, depth + 1);
        totalChars += expanded.length;
        if (totalChars > maxOutputChars) {
          warnings.push(`Flattened LaTeX exceeded ${maxOutputChars} character safety cap — truncated.`);
          stack.delete(fileKey);
          return out;
        }
        out += `\n% [AreaChair expanded: ${resolved}]\n${expanded}\n`;
      } else {
        out += content.slice(start, end);
      }
    }

    out += content.slice(lastPos);
    stack.delete(fileKey);
    return out;
  }

  const normRoot = normalizeRelKey(rootFile);
  const text = expand(normRoot, new Set(), 0);
  return { text, includedFiles, warnings };
}

/**
 * Maps a character offset in the manuscript to its enclosing section anchor (e.g. "[SEC:2]").
 */
export function offsetToSectionAnchor(sections, offset) {
  if (!Array.isArray(sections) || sections.length === 0) return '[SEC:1]';
  if (typeof offset !== 'number' || offset < 0) return sections[0].anchor || '[SEC:1]';
  for (let i = sections.length - 1; i >= 0; i -= 1) {
    const sec = sections[i];
    if (offset >= sec.startOffset && offset <= sec.endOffset) {
      return sec.anchor;
    }
  }
  return sections[0].anchor || '[SEC:1]';
}

function getLineNumber(text, offset) {
  let line = 1;
  const bound = Math.min(offset, text.length);
  for (let i = 0; i < bound; i += 1) {
    if (text.charCodeAt(i) === 10) line += 1;
  }
  return line;
}

function findCommandArg(stripped, original, cmdName) {
  const re = new RegExp(`\\\\${cmdName}\\*?(?:\\s*\\[[^\\]]*\\])?\\s*\\{`, 'g');
  const m = re.exec(stripped);
  if (!m) return null;
  const braceIdx = m.index + m[0].length - 1;
  const grp = readBalancedGroup(stripped, braceIdx, '{', '}');
  if (!grp) return null;
  return {
    raw: original.slice(grp.start + 1, grp.end - 1),
    cleaned: cleanLatexText(original.slice(grp.start + 1, grp.end - 1)),
    start: m.index,
    end: grp.end,
  };
}

function extractSectionsLatex(stripped, original) {
  const appendixMatch = /\\appendix\b/.exec(stripped);
  const appendixOffset = appendixMatch ? appendixMatch.index : Number.POSITIVE_INFINITY;
  const bibMatch = /\\(?:bibliography|begin\{thebibliography\}|printbibliography)\b/.exec(stripped);
  const bibOffset = bibMatch ? bibMatch.index : stripped.length;

  const headingRe = /\\(chapter|section|subsection|subsubsection)\*?(?:\s*\[[^\]]*\])?\s*\{/g;
  const rawHeadings = [];
  let m;

  while ((m = headingRe.exec(stripped)) !== null) {
    const cmd = m[1];
    const openBrace = m.index + m[0].length - 1;
    const grp = readBalancedGroup(stripped, openBrace, '{', '}');
    if (!grp) continue;
    rawHeadings.push({
      title: cleanLatexText(original.slice(grp.start + 1, grp.end - 1)) || 'Untitled Section',
      level: SECTION_CMD_LEVELS[cmd] || 1,
      startOffset: m.index,
      contentStart: grp.end,
      isAppendix: m.index >= appendixOffset,
    });
  }

  const sections = [];
  for (let i = 0; i < rawHeadings.length; i += 1) {
    const cur = rawHeadings[i];
    const nextStart = i + 1 < rawHeadings.length ? rawHeadings[i + 1].startOffset : stripped.length;
    const slice = stripped.slice(cur.contentStart, nextStart);
    sections.push({
      index: i + 1,
      anchor: `[SEC:${i + 1}]`,
      title: cur.title,
      level: cur.level,
      startOffset: cur.startOffset,
      endOffset: nextStart,
      wordCount: countWordsPlain(slice),
      isAppendix: cur.isAppendix,
    });
  }

  return { sections, appendixOffset, bibOffset };
}

function collectRepeatedRunningHeaders(text) {
  const counts = new Map();
  const lines = String(text || '').split('\n');
  for (const raw of lines) {
    const line = raw.trim();
    if (line.length < 10 || line.length > 140) continue;
    counts.set(line, (counts.get(line) || 0) + 1);
  }
  const repeated = new Set();
  for (const [line, cnt] of counts.entries()) {
    if (cnt >= 3) repeated.add(line);
  }
  return repeated;
}

function isBoilerplateTitleLine(line) {
  if (!line || line.length <= 4) return true;
  if (!/[A-Za-z]{3,}/.test(line)) return true;
  if (/^\d+(?:\.\d+)?$/.test(line)) return true;
  return /^(?:preliminary\s+work\b|under\s+review\b|published\s+as\b|preprint\b|paper\s+under\b|anonymous\s+author|do\s+not\s+distribute\b|proceedings\s+of\b|accepted\s+(?:at|to|by)\b|submitted\s+to\b|camera[- ]ready\b|copyright\b|arXiv:\d|running\s+head\b|icml\s+\d{4}|neurips\s+\d{4}|iclr\s+\d{4}|acl\s+\d{4}|cvpr\s+\d{4})/i.test(line);
}

function looksLikeAuthorOrMetaLine(line) {
  if (/^(?:anonymous\b|abstract\b|keywords\b|index\s+terms\b|1\.?\s+introduction\b|introduction\b|[\w.+-]+@|university\b|department\b|school\s+of\b|institute\b|\*?\s*equal\s+contribution|correspondence\s+to\b|preprint\b|under\s+review\b)/i.test(line)) {
    return true;
  }
  if (/[†‡∗]/.test(line) && line.length < 110) return true;
  // Two or more comma-separated person names without a colon (e.g., "Alice Smith, Bob Jones, Carol Lee")
  if (!line.includes(':') && /^[A-Z][a-z]+\s+[A-Z][a-z]+(?:\s*,\s*[A-Z][a-z]+\s+[A-Z][a-z]+){1,}/.test(line)) {
    return true;
  }
  return false;
}

function extractSectionsPlainOrMarkdown(text, opts = {}) {
  const isPdf = Boolean(opts.isPdf);
  const rawHeadings = [];

  // Never run Markdown '#' heading matching on PDF-extracted text (LaTeX summation/bracket glyphs
  // frequently extract as standalone '#' followed by math symbols like 'X'). Even in Markdown,
  // restrict whitespace after '#' to horizontal spaces/tabs so '#' never matches across newlines.
  if (!isPdf) {
    const mdRe = /^(#{1,4})[ \t]+(.+?)[ \t]*#*$/gm;
    let m;
    while ((m = mdRe.exec(text)) !== null) {
      const headingTitle = m[2].trim();
      if (!headingTitle) continue;
      rawHeadings.push({
        title: headingTitle,
        level: Math.min(3, m[1].length),
        startOffset: m.index,
        contentStart: m.index + m[0].length,
        isAppendix: /^appendix\b/i.test(headingTitle),
      });
    }
  }

  if (rawHeadings.length === 0) {
    const repeatedHeaders = isPdf ? collectRepeatedRunningHeaders(text) : new Set();

    // Locate the real References/Bibliography heading by checking nearby citation years or [n] refs
    // strictly before the next section heading (avoids mistaking a checklist/ToC "References" for bibliography).
    const refCandidateRe = /^[ \t]*(?:(?:\d{1,2}\.?\s+)?(?:References|Bibliography))[ \t]*$/gim;
    let refOffset = Number.POSITIVE_INFINITY;
    let fallbackRefOffset = Number.POSITIVE_INFINITY;
    let refM;
    while ((refM = refCandidateRe.exec(text)) !== null) {
      fallbackRefOffset = refM.index;
      const afterHead = text.slice(refM.index + refM[0].length, refM.index + refM[0].length + 1600);
      const nextHeading = /\n[ \t]*(?:\d{1,2}\.?\s+[A-Z][^\n]{1,80}|Appendix\b|References\b|Bibliography\b)/.exec(afterHead);
      const lookahead = nextHeading ? afterHead.slice(0, nextHeading.index) : afterHead;
      const yearHits = lookahead.match(/\b(?:19\d{2}|20[0-3]\d)\b/g);
      const bracketHits = lookahead.match(/^\[\d+\]\s+\S/gm);
      if ((yearHits && yearHits.length >= 2) || (bracketHits && bracketHits.length >= 2)) {
        refOffset = refM.index;
        break;
      }
    }
    if (!Number.isFinite(refOffset)) refOffset = fallbackRefOffset;

    const DANGLING_TRAILING_WORD_RE = /\b(?:a|an|the|in|on|of|to|for|with|and|or|can|may|will|would|could|should|still|never|that|which|from|by|as|at|is|are|was|were|be|have|has|had|its|their|our)$/i;
    const APPENDIX_PROSE_AFTER_ID_RE = /^Appendix(?:\s+[A-Z0-9](?:\.\d{1,2})?)?\s+(?:report|reports|show|shows|list|lists|give|gives|provide|provides|present|presents|contain|contains|summarize|summarizes|detail|details|compare|compares|illustrate|illustrates|verify|verifies|evaluate|evaluates|describe|describes|document|documents|is|are|was|were|also|further|includes?|examines?|explores?)\b/;
    const GENERIC_TABLE_LABEL_RE = /^(?:Visible|Blocked|Base|Total|Mean|Model|Task|Method|Metric|Suite|Dataset|Control|Protocol|Condition|Qwen\s*[\d.]+B?|Llama\s*[\d.]+B?|GPT[\w.-]*|Gemini[\w.-]*)$/i;
    const LATER_MAIN_SECTION_RE = /^[ \t]*(?:\d{1,2}\.?\s+(?:Discussion|Related\s+Works?|Conclusion|Conclusions|Limitations|Ethical\s+Considerations)|Conclusion|Conclusions)[ \t]*$/im;

    let explicitAppendixOffset = Number.POSITIVE_INFINITY;

    const plainHeadingRe = /^(?:(\d{1,2}(?:\.\d{1,2})*)\.?[ \t]+([A-Z][^\n]{2,115})|([A-H](?:\.\d{1,2})?)\.?[ \t]+([A-Z][^\n]{2,115})|(Abstract|Introduction|Background|Related Works?|Preliminaries|Problem Formulation|Problem Statement|Methodology|Method|Methods|Approach|Theoretical Analysis|Theory|System Design|Design|Implementation|Evaluation|Experiments|Experiments and Results|Experimental Setup|Experimental Setup and Protocol|Ablation Study|Results|Discussion|Discussion and Limitations|Limitations|Ethics|Ethical Considerations|Ethics Statement|Broader Impact|Impact Statement|Societal Impact|Reproducibility Statement|Acknowledgments?|Acknowledgements?|Conclusion|Conclusions|Conclusions? and Future Work|References|Bibliography|Appendix(?:[ \t]+(?:[A-Z0-9]|(?:for|of|to)[ \t]+[A-Z])[^\n]{0,60})?|Supplementary Material))[ \t]*$/gm;
    let m;
    while ((m = plainHeadingRe.exec(text)) !== null) {
      const num = m[1];
      const appCode = m[3];
      let title = (m[2] || m[4] || m[5] || '').trim();
      let contentStart = m.index + m[0].length;
      if (!title) continue;
      if (isPdf && repeatedHeaders.has(title)) continue;

      const afterReferences = m.index > refOffset;

      // Reject mid-sentence prose lines that happen to start with "Appendix F report ..."
      // while preserving legitimate "Appendix A. Proofs", "Appendix A and B: Tables", and pre-References Appendices.
      if (/^appendix\b/i.test(title)) {
        if (APPENDIX_PROSE_AFTER_ID_RE.test(title)) continue;
        if (/[,;.-]$/.test(title)) continue;
        const bodyAfterPrefix = title.replace(/^Appendix(?:\s+[A-Z0-9](?:\.\d{1,2})?)?\.?\s*/i, '');
        if (bodyAfterPrefix && /[.!?]\s+[A-Z]/.test(bodyAfterPrefix)) continue;
        // Reject bare prose fragments like "Appendix E and" ending in a dangling connector
        if (DANGLING_TRAILING_WORD_RE.test(title)) continue;
        // Before References, reject non-bare "Appendix ..." prose fragments if a numbered main-body section or Conclusion still follows
        if (!afterReferences && !/^appendix$/i.test(title) && LATER_MAIN_SECTION_RE.test(text.slice(contentStart, Math.min(text.length, refOffset)))) {
          continue;
        }
        if (m.index < explicitAppendixOffset) explicitAppendixOffset = m.index;
      }

      // Filter out sentence fragments, prompt lists, and mid-sentence numbers
      if (num) {
        const major = parseInt(num.split('.')[0], 10);
        if (!Number.isFinite(major) || major < 1 || major > 20) continue;
        // After References, plain 1./2./3. numbered lines are almost always enumerated prompt/list items, not top-level sections
        if (afterReferences && !num.includes('.')) continue;
        const wordCnt = title.split(/\s+/).length;
        if (wordCnt > 14) continue;
        if (/^(?:Table|Figure|Fig\.|Tab\.|Eq\.|Equation)\s+\d/i.test(title)) continue;
        if (/[=≤≥±|]/.test(title)) continue;
        if (/[.!]$/.test(title)) continue;
        // Reject inline numbered list items with internal sentence breaks (e.g., "3. Replay impact (§5). In")
        if (/[.!?]\s+[A-Z]/.test(title)) continue;
        if (/\?$/.test(title) && wordCnt > 10 && !/^RQ\d/i.test(title)) continue;
        if (/^(?:List|Who|Name|Write|Which|What|Give|Tell|Explain|Describe|Excluding|Including|With|For|The|This|These|Each|All|Both|When|After|Before|Once)\s+/i.test(title) && wordCnt >= 4 && !/^RQ\d/i.test(title)) {
          continue;
        }
        // Handle wrapped 2-line PDF headings ending in conjunction/preposition (e.g., "4.2 Prompt Relays, Coupled Gradients, and\nMLP Roles")
        if (DANGLING_TRAILING_WORD_RE.test(title)) {
          let mergedWrap = false;
          if (isPdf) {
            const afterSlice = text.slice(contentStart, contentStart + 100);
            const wrapMatch = /^\n([A-Z][A-Za-z0-9 ,:'/-]{1,55})(?:\n|$)/.exec(afterSlice);
            if (wrapMatch) {
              const nextLine = wrapMatch[1].trim();
              const nextWords = nextLine.split(/\s+/).length;
              if (nextWords <= 6 && !/[.!?]$/.test(nextLine) && !/[=≤≥±|]/.test(nextLine) && !DANGLING_TRAILING_WORD_RE.test(nextLine)) {
                title = `${title} ${nextLine}`;
                contentStart += 1 + wrapMatch[1].length;
                mergedWrap = true;
              }
            }
          }
          if (!mergedWrap) continue;
        }
      }
      if (appCode) {
        // Treat "A. Proofs" / "A.1. Gradient..." as appendix headings after References OR after an explicit "Appendix" heading
        const inAppRegion = afterReferences || m.index > explicitAppendixOffset;
        if (!inAppRegion) continue;
        const wordCnt = title.split(/\s+/).length;
        if (wordCnt > 16 || /[!]$/.test(title) || /[|]/.test(title)) continue;
        if (/[.]$/.test(title) && !/\b(?:Proof|Theorem|Lemma|Proposition|Corollary|Audit|Ablation)\b/i.test(title)) continue;
        // Skip author bibliography entries like "A. Smith, B. Jones (2024)"
        if (/\b(?:19\d{2}|20[0-3]\d)\b/.test(title) && /,\s+[A-Z]\./.test(title)) continue;
        // Merge wrapped second line on appendix headings when the first line explicitly continues
        // (dangling word or trailing comma) OR is long enough to wrap (>= 26 chars) into a strict Title-Case
        // non-table heading continuation (never swallowing table column headers like "Model" or body prose).
        if (isPdf && (DANGLING_TRAILING_WORD_RE.test(title) || title.endsWith(',') || title.length >= 26)) {
          const afterSlice = text.slice(contentStart, contentStart + 80);
          const wrapMatch = /^\n((?:[A-Z]|(?:and|or|of|for|in|with|on|to)\s+[A-Z])[A-Za-z0-9 ,:'/-]{1,48})(?:\n|$)/.exec(afterSlice);
          if (wrapMatch) {
            const nextLine = wrapMatch[1].trim();
            const nextWordsArr = nextLine.split(/\s+/);
            const nextWords = nextWordsArr.length;
            const nextContentWords = nextWordsArr.filter((w) => w.replace(/[^A-Za-z]/g, '').length >= 4);
            const allContentTitleCase =
              nextContentWords.length === 0
                ? /^[A-Z]/.test(nextLine)
                : nextContentWords.every((w) => /^[A-Z]/.test(w.replace(/^[^A-Za-z]+/, '')));
            const explicitContinuation = DANGLING_TRAILING_WORD_RE.test(title) || title.endsWith(',');
            const implicitTitleWrap =
              allContentTitleCase && (nextWords === 1 || /\b(?:and|or)\b/i.test(nextLine));
            if (
              nextWords <= 5 &&
              !/[.!?:=|±%]$/.test(nextLine) &&
              !/[=|±%]/.test(nextLine) &&
              !GENERIC_TABLE_LABEL_RE.test(nextLine) &&
              !/^(?:Table|Figure|Fig\.|Tab\.|Appendix|This|We|The|In|For|Our|All|On|At|Under)\b/.test(nextLine) &&
              (explicitContinuation || implicitTitleWrap)
            ) {
              title = `${title} ${nextLine}`;
              contentStart += 1 + wrapMatch[1].length;
            }
          }
        }
      }

      const isRef = /^(?:references|bibliography)\b/i.test(title);
      if (isRef && Number.isFinite(refOffset) && m.index < refOffset) continue;
      const isApp = !isRef && (Boolean(appCode) || /^(?:appendix|supplementary\s+material)\b/i.test(title));
      const level = num ? Math.min(3, num.split('.').length) : (appCode && appCode.includes('.') ? 2 : 1);
      rawHeadings.push({
        title: appCode ? `${appCode} ${title}` : title,
        level,
        startOffset: m.index,
        contentStart,
        isAppendix: isApp,
        isReferences: isRef,
      });
    }

    // In PDFs (especially ACL / NeurIPS pdftotext output), section numbers often sit on their own
    // line followed by 1-2 newlines and the heading title (e.g., "3\n\nRQ1: What Survives...").
    if (isPdf) {
      const splitNumRe = /^[ \t]*(\d{1,2}(?:\.\d{1,2})?)\.?[ \t]*\n{1,2}[ \t]*([A-Z][^\n]{2,95})[ \t]*$/gm;
      const existingOffsets = new Set(rawHeadings.map((h) => h.startOffset));
      const existingEnds = rawHeadings.map((h) => [h.startOffset, h.contentStart]);
      let lastMajor = 0;
      while ((m = splitNumRe.exec(text)) !== null) {
        if (m.index >= refOffset) break;
        const num = m[1];
        const title = m[2].trim();
        if (!title || repeatedHeaders.has(title) || isBoilerplateTitleLine(title) || GENERIC_TABLE_LABEL_RE.test(title)) continue;
        if (existingOffsets.has(m.index)) continue;
        const overlaps = existingEnds.some(([s, e]) => m.index >= s && m.index < e);
        if (overlaps) continue;

        const major = parseInt(num.split('.')[0], 10);
        const isDotted = num.includes('.');
        if (!Number.isFinite(major) || major < 1 || major > 12) continue;
        // Guard against page numbers ("2\nRunning Header") by requiring monotonic small integers for top-level split headings
        if (!isDotted) {
          if (major > lastMajor + 2) continue;
          if (major <= lastMajor) continue;
        }

        const wordCnt = title.split(/\s+/).length;
        if (wordCnt > 12) continue;
        if (/^(?:Table|Figure|Fig\.|Tab\.|Eq\.|Equation)\s+\d/i.test(title)) continue;
        if (/[,;.!]$/.test(title)) continue;
        if (/[=≤≥±|]/.test(title)) continue;
        // Reject wrapped body sentences: internal sentence breaks (". A" / "? A"), dangling function words, or sentence-case prose
        if (/[.!?]\s+[A-Z]/.test(title)) continue;
        if (DANGLING_TRAILING_WORD_RE.test(title)) continue;
        const words = title.split(/\s+/);
        const contentWords = words.filter((w) => w.replace(/[^A-Za-z]/g, '').length >= 4);
        if (contentWords.length >= 2) {
          const capCount = contentWords.filter((w) => /^[A-Z]/.test(w.replace(/^[^A-Za-z]+/, ''))).length;
          if (capCount / contentWords.length < 0.5) continue;
        }
        if (/^(?:The|This|These|We|In|For|However|Because|Although|While|Since|Each|All|Both|When|After|Before|Once)\s+/i.test(title) && wordCnt >= 5) {
          continue;
        }

        if (!isDotted) lastMajor = major;
        rawHeadings.push({
          title,
          level: isDotted ? 2 : 1,
          startOffset: m.index,
          contentStart: m.index + m[0].length,
          isAppendix: false,
          isReferences: false,
        });
      }

      // Also recover post-References split appendix letters (e.g., "C\n\nAnswer-Only Controls...")
      const splitAppStart = Math.min(refOffset, explicitAppendixOffset);
      if (Number.isFinite(splitAppStart)) {
        const priorAppLetters = rawHeadings
          .filter((h) => h.isAppendix && h.startOffset >= splitAppStart)
          .map((h) => {
            const lm = /^([A-H])(?:\.\d{1,2})?\b/.exec(h.title);
            return lm ? { offset: h.startOffset, code: lm[1].charCodeAt(0) } : null;
          })
          .filter(Boolean);
        const splitAppRe = /^[ \t]*([A-H](?:\.\d{1,2})?)\.?[ \t]*\n{1,2}[ \t]*([A-Z][^\n]{3,95})[ \t]*$/gm;
        splitAppRe.lastIndex = splitAppStart;
        let lastAppCharCode = 64; // '@' before 'A'
        while ((m = splitAppRe.exec(text)) !== null) {
          for (const prevApp of priorAppLetters) {
            if (prevApp.offset < m.index && prevApp.code > lastAppCharCode) {
              lastAppCharCode = prevApp.code;
            }
          }
          const appCode = m[1];
          const title = m[2].trim();
          if (!title || repeatedHeaders.has(title) || isBoilerplateTitleLine(title) || GENERIC_TABLE_LABEL_RE.test(title)) continue;
          const overlaps = rawHeadings.some((h) => m.index >= h.startOffset && m.index < h.contentStart);
          if (overlaps) continue;
          const wordCnt = title.split(/\s+/).length;
          if (wordCnt > 14 || /[!|]$/.test(title) || /[.!?]\s+[A-Z]/.test(title)) continue;
          if (DANGLING_TRAILING_WORD_RE.test(title)) continue;
          if (/\b(?:19\d{2}|20[0-3]\d)\b/.test(title) && /,\s+[A-Z]\./.test(title)) continue;
          // Require Title-Case majority on multi-word split appendix headings so MCQ options ("A Alpha option") are rejected
          const tWords = title.split(/\s+/);
          const tContent = tWords.filter((w) => w.replace(/[^A-Za-z]/g, '').length >= 4);
          if (tContent.length >= 2) {
            const capCnt = tContent.filter((w) => /^[A-Z]/.test(w.replace(/^[^A-Za-z]+/, ''))).length;
            if (capCnt / tContent.length < 0.6) continue;
          }
          const letterCode = appCode.charCodeAt(0);
          const isSub = appCode.includes('.');
          if (!isSub) {
            if (letterCode < lastAppCharCode || letterCode > lastAppCharCode + 2) continue;
            lastAppCharCode = letterCode;
          } else if (letterCode > lastAppCharCode + 1) {
            continue;
          }
          rawHeadings.push({
            title: `${appCode} ${title}`,
            level: isSub ? 2 : 1,
            startOffset: m.index,
            contentStart: m.index + m[0].length,
            isAppendix: true,
            isReferences: false,
          });
        }
      }
      rawHeadings.sort((a, b) => a.startOffset - b.startOffset);
    }
  }

  let inAppendix = false;
  const sections = [];
  for (let i = 0; i < rawHeadings.length; i += 1) {
    const cur = rawHeadings[i];
    const isRef = Boolean(cur.isReferences) || /^(?:references|bibliography)\b/i.test(cur.title);
    if (cur.isAppendix) inAppendix = true;
    const nextStart = i + 1 < rawHeadings.length ? rawHeadings[i + 1].startOffset : text.length;
    const slice = text.slice(cur.contentStart, nextStart);
    sections.push({
      index: i + 1,
      anchor: `[SEC:${i + 1}]`,
      title: cur.title,
      level: cur.level,
      startOffset: cur.startOffset,
      endOffset: nextStart,
      wordCount: countWordsPlain(slice),
      isAppendix: isRef ? false : inAppendix,
    });
  }

  if (sections.length === 0 && text.trim().length > 0) {
    sections.push({
      index: 1,
      anchor: '[SEC:1]',
      title: 'Body',
      level: 1,
      startOffset: 0,
      endOffset: text.length,
      wordCount: countWordsPlain(text),
      isAppendix: false,
    });
  }

  return sections;
}

function extractCaptions(stripped, original, isLatex) {
  const captions = [];
  let figCount = 0;
  let tabCount = 0;

  if (isLatex) {
    const envRe = /\\begin\{(figure|table|subfigure|subtable|algorithm)\*?\}([\s\S]*?)\\end\{\1\*?\}/g;
    let m;
    while ((m = envRe.exec(stripped)) !== null) {
      const envKind = m[1];
      const bodyStart = m.index + m[0].indexOf('}') + 1;
      const bodyStr = m[2];
      const capRe = /\\caption\*?(?:\s*\[[^\]]*\])?\s*\{/g;
      const capMatch = capRe.exec(bodyStr);
      if (!capMatch) continue;
      const absOpen = bodyStart + capMatch.index + capMatch[0].length - 1;
      const grp = readBalancedGroup(stripped, absOpen, '{', '}');
      if (!grp) continue;

      const labelMatch = /\\label\{([^}]+)\}/.exec(bodyStr);
      const kind = envKind.startsWith('table') || envKind === 'subtable' ? 'table' : 'figure';
      const idx = kind === 'table' ? (tabCount += 1) : (figCount += 1);
      const anchor = kind === 'table' ? `[TAB:${idx}]` : `[FIG:${idx}]`;

      captions.push({
        index: idx,
        kind,
        anchor,
        text: cleanLatexText(original.slice(grp.start + 1, grp.end - 1)),
        label: labelMatch ? labelMatch[1].trim() : null,
        offset: m.index,
      });
    }
  }

  if (captions.length === 0) {
    const plainCapRe = /^[ \t]*(Figure|Fig\.|Table|Tab\.)\s+(\d+)\s*[:.]\s*(.+)$/gim;
    let m;
    while ((m = plainCapRe.exec(original)) !== null) {
      const kind = /^tab/i.test(m[1]) ? 'table' : 'figure';
      const idx = kind === 'table' ? (tabCount += 1) : (figCount += 1);
      const anchor = kind === 'table' ? `[TAB:${idx}]` : `[FIG:${idx}]`;
      captions.push({
        index: idx,
        kind,
        anchor,
        text: m[3].trim(),
        label: null,
        offset: m.index,
      });
    }
  }

  return captions;
}

function extractEquations(stripped) {
  let displayCount = 0;
  let inlineCount = 0;
  const anchors = [];

  const displayEnvRe = /\\begin\{(equation|align|gather|multline|eqnarray|flalign|alignat)\*?\}([\s\S]*?)\\end\{\1\*?\}/g;
  let m;
  while ((m = displayEnvRe.exec(stripped)) !== null) {
    displayCount += 1;
    anchors.push({ index: displayCount, anchor: `[EQ:${displayCount}]`, offset: m.index });
  }

  const bracketEqRe = /\\\[[\s\S]*?\\\]|\$\$[\s\S]*?\$\$/g;
  while ((m = bracketEqRe.exec(stripped)) !== null) {
    displayCount += 1;
    anchors.push({ index: displayCount, anchor: `[EQ:${displayCount}]`, offset: m.index });
  }

  // Inline math $...$ (ignoring escaped \$ and display $$)
  let i = 0;
  while (i < stripped.length) {
    if (stripped[i] === '\\') {
      i += 2;
      continue;
    }
    if (stripped[i] === '$') {
      if (stripped[i + 1] === '$') {
        i += 2;
        continue;
      }
      const close = stripped.indexOf('$', i + 1);
      if (close > i + 1 && close - i < 400 && stripped[close - 1] !== '\\') {
        inlineCount += 1;
        i = close + 1;
        continue;
      }
    }
    i += 1;
  }

  return {
    count: displayCount + inlineCount,
    displayCount,
    inlineCount,
    anchors,
  };
}

function checkLatexSyntax(stripped) {
  // Mask verbatim environments before checking braces & env stacks
  let masked = stripped;
  for (const vEnv of VERBATIM_ENVS) {
    const escaped = vEnv.replace('*', '\\*');
    const re = new RegExp(`\\\\begin\\{${escaped}\\}[\\s\\S]*?\\\\end\\{${escaped}\\}`, 'g');
    masked = masked.replace(re, (seg) => ' '.repeat(seg.length));
  }

  // Mask \verb|...| inline verbatim commands
  masked = masked.replace(/\\verb\*?(.)(?:(?!\1).)*\1/g, (seg) => ' '.repeat(seg.length));

  let braceDepth = 0;
  let unmatchedCloseBraces = 0;
  for (let i = 0; i < masked.length; i += 1) {
    const ch = masked[i];
    if (ch === '\\') {
      i += 1;
      continue;
    }
    if (ch === '{') {
      braceDepth += 1;
    } else if (ch === '}') {
      if (braceDepth > 0) braceDepth -= 1;
      else unmatchedCloseBraces += 1;
    }
  }

  const envStack = [];
  const mismatchedEnvironments = [];
  const envTokenRe = /\\(begin|end)\{([^}]+)\}/g;
  let em;
  while ((em = envTokenRe.exec(masked)) !== null) {
    const kind = em[1];
    const name = em[2].trim();
    const line = getLineNumber(masked, em.index);
    if (kind === 'begin') {
      envStack.push({ name, line, offset: em.index });
    } else if (envStack.length === 0) {
      mismatchedEnvironments.push({ expected: null, found: name, line, offset: em.index });
    } else {
      const top = envStack[envStack.length - 1];
      if (top.name === name) {
        envStack.pop();
      } else {
        mismatchedEnvironments.push({ expected: top.name, found: name, line, offset: em.index });
        // Attempt resync if matching env exists deeper in stack
        const deepIdx = envStack.findLastIndex((e) => e.name === name);
        if (deepIdx !== -1) {
          envStack.splice(deepIdx, 1);
        }
      }
    }
  }

  const layoutHacks = [];
  const vspaceRe = /\\vspace\*?\{\s*-(\d+(?:\.\d+)?)\s*(pt|mm|cm|em|ex|in)\s*\}/gi;
  let vm;
  while ((vm = vspaceRe.exec(stripped)) !== null) {
    const val = parseFloat(vm[1]);
    const unit = vm[2].toLowerCase();
    const ptApprox = unit === 'pt' ? val
      : unit === 'mm' ? val * 2.83
      : unit === 'cm' ? val * 28.35
      : unit === 'in' ? val * 72
      : val * 10;
    if (ptApprox >= 10) {
      layoutHacks.push({
        kind: 'negative_vspace',
        raw: vm[0],
        offset: vm.index,
        line: getLineNumber(stripped, vm.index),
      });
    }
  }

  const stretchRe = /\\renewcommand\{\\baselinestretch\}\{\s*(0?\.\d+)\s*\}/g;
  let sm;
  while ((sm = stretchRe.exec(stripped)) !== null) {
    if (parseFloat(sm[1]) < 0.95) {
      layoutHacks.push({
        kind: 'compressed_baselinestretch',
        raw: sm[0],
        offset: sm.index,
        line: getLineNumber(stripped, sm.index),
      });
    }
  }

  const todoPlaceholders = [];
  const todoRe = /\b(TODO|FIXME|XXX|TBD|INSERT\s+FIGURE|INSERT\s+TABLE|LOREM\s+IPSUM)\b|\[(?:citation\s+needed|cite\?|TBD|TODO)\]|\\textcolor\{red\}\{([^}]{1,120})\}/gi;
  let tm;
  while ((tm = todoRe.exec(stripped)) !== null) {
    todoPlaceholders.push({
      raw: tm[0],
      offset: tm.index,
      line: getLineNumber(stripped, tm.index),
    });
  }

  return {
    unmatchedOpenBraces: braceDepth,
    unmatchedCloseBraces,
    unclosedEnvironments: envStack,
    mismatchedEnvironments,
    layoutHacks,
    todoPlaceholders,
  };
}

function detectBlindingSignals(stripped, original, packages, sections) {
  const signals = [];

  // 1. Non-anonymous \author{...}
  const authorCmd = findCommandArg(stripped, original, 'author');
  if (authorCmd) {
    const cleaned = authorCmd.cleaned;
    const looksAnonymous = /\banonymous\b|\bblind\b|\bunder\s+review\b|\bpaper\s+id\b|\bsubmission\s+id\b/i.test(cleaned);
    if (cleaned.length > 2 && !looksAnonymous) {
      signals.push({
        code: 'BLIND_AUTHOR_LEAK',
        severity: 'BLOCKER',
        offset: authorCmd.start,
        anchor: offsetToSectionAnchor(sections, authorCmd.start),
        excerpt: cleaned.slice(0, 120),
        message: 'Non-anonymous \\author{...} block detected in manuscript.',
        remediation: 'Replace \\author{...} with "Anonymous Author(s)" or enable the venue anonymous template option.',
      });
    }
  }

  // 2. Camera-ready / final macros and package options
  const finalMacroRe = /\\(?:iclrfinalcopy|cvprfinalcopy|iccvfinalcopy|eccvfinalcopy|wacvfinalcopy|icmlauthor|acmDOI|copyrightyear)\b/g;
  let fm;
  while ((fm = finalMacroRe.exec(stripped)) !== null) {
    signals.push({
      code: 'BLIND_FINAL_OPTION_LEAK',
      severity: 'BLOCKER',
      offset: fm.index,
      anchor: offsetToSectionAnchor(sections, fm.index),
      excerpt: fm[0],
      message: `Camera-ready macro "${fm[0]}" is active and may de-anonymize the submission.`,
      remediation: `Comment out or remove "${fm[0]}" for double-blind submission.`,
    });
  }

  for (const pkg of packages) {
    const lowerName = pkg.name.toLowerCase();
    const isVenuePkg = /(?:neurips|icml|acl|emnlp|naacl|coling|cvpr|iccv|eccv|aaai|iclr)/.test(lowerName);
    if (isVenuePkg && pkg.options.some((o) => /^(?:final|accepted|preprint)$/i.test(o.trim()))) {
      signals.push({
        code: 'BLIND_FINAL_OPTION_LEAK',
        severity: 'BLOCKER',
        offset: pkg.offset,
        anchor: '[SEC:1]',
        excerpt: `\\usepackage[${pkg.options.join(',')}]{${pkg.name}}`,
        message: `Venue style package "${pkg.name}" uses non-anonymous option (${pkg.options.join(', ')}).`,
        remediation: `Switch "${pkg.name}" package options to anonymous/review mode for double-blind submission.`,
      });
    }
  }

  // 3. Non-anonymous GitHub / GitLab / Bitbucket / HuggingFace repository URLs
  const repoUrlRe = /https?:\/\/(?:www\.)?(?:github\.com|gitlab\.com|bitbucket\.org|huggingface\.co)\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+/gi;
  let um;
  while ((um = repoUrlRe.exec(stripped)) !== null) {
    const url = um[0];
    if (ANONYMOUS_HOST_PATTERNS.some((p) => p.test(url))) continue;
    if (KNOWN_PUBLIC_FRAMEWORK_REPOS.some((p) => p.test(url))) continue;
    signals.push({
      code: 'BLIND_GITHUB_URL_LEAK',
      severity: 'BLOCKER',
      offset: um.index,
      anchor: offsetToSectionAnchor(sections, um.index),
      excerpt: url,
      message: `Non-anonymous repository URL detected: ${url}`,
      remediation: 'Host supplementary code on anonymous.4open.science or submit as anonymized supplementary archive.',
    });
  }

  // 4. Explicit Acknowledgments or funding grant numbers
  const ackRe = /\\(?:section\*?\{Acknowledgments?\}|begin\{acknowledgments?\}|acks\b)|(?:supported\s+by|funded\s+by)\s+(?:NSF|NIH|DARPA|ERC|NSFC|ONR|ARO|AFOSR|grant\s+(?:no\.?|number|#)?)\b/gi;
  let am;
  while ((am = ackRe.exec(stripped)) !== null) {
    signals.push({
      code: 'BLIND_ACK_GRANT_LEAK',
      severity: 'BLOCKER',
      offset: am.index,
      anchor: offsetToSectionAnchor(sections, am.index),
      excerpt: stripped.slice(am.index, Math.min(stripped.length, am.index + 100)).trim(),
      message: 'Acknowledgments or funding grant identifier detected, risking author/institution identification.',
      remediation: 'Remove acknowledgments and grant numbers until camera-ready acceptance.',
    });
  }

  // 5. Author email addresses (exempt standard anonymous submission template placeholders)
  const emailRe = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;
  let em;
  while ((em = emailRe.exec(stripped)) !== null) {
    const addr = em[0];
    if (
      /^(?:anonymous|anon|author|authors|user|placeholder|noreply|no-reply|test|first\.last|your\.?name)(?:[._-][a-z0-9]+)*@/i.test(addr)
      || /@(?:example\.(?:com|org|edu)|domain\.(?:com|org|edu)|institution\.(?:edu|org|com)|university\.(?:edu|org)|anonymous\.|anon\.)/i.test(addr)
    ) {
      continue;
    }
    signals.push({
      code: 'BLIND_EMAIL_LEAK',
      severity: 'BLOCKER',
      offset: em.index,
      anchor: offsetToSectionAnchor(sections, em.index),
      excerpt: addr,
      message: `Non-anonymous email address detected: ${addr}`,
      remediation: 'Remove author email addresses from double-blind manuscripts.',
    });
  }

  // 6. Self-identifying first-person prior-work references
  const selfCiteRe = /\b(?:in\s+our\s+(?:previous|prior|earlier)\s+(?:work|paper|study)|we\s+previously\s+(?:proposed|showed|introduced|demonstrated))\b/gi;
  let scm;
  while ((scm = selfCiteRe.exec(stripped)) !== null) {
    signals.push({
      code: 'BLIND_SELF_CITATION_RISK',
      severity: 'WARNING',
      offset: scm.index,
      anchor: offsetToSectionAnchor(sections, scm.index),
      excerpt: stripped.slice(scm.index, Math.min(stripped.length, scm.index + 90)).trim(),
      message: 'First-person reference to prior work can reveal author identity in double-blind review.',
      remediation: 'Cite your prior work in third person (e.g. "Smith et al. [X] proposed...").',
    });
  }

  return signals;
}

/**
 * Parses LaTeX or plain/Markdown manuscript text into structured sections, captions,
 * packages, citations, labels/refs, equations, page/word estimates, blinding signals, and syntax checks.
 */
export function parseLatexStructure(text, opts = {}) {
  const original = typeof text === 'string' ? text : '';
  const sourceFormat = String(opts.sourceFormat || '').toLowerCase();
  const isPdf = sourceFormat === 'pdf';
  const isLatex = !isPdf && /\\(?:documentclass|begin\{document\}|section\*?\{|usepackage|begin\{abstract\})/.test(original);
  const stripped = isLatex ? stripLatexCommentsPreserveOffsets(original) : original;

  // Document class
  let documentClass = null;
  if (isLatex) {
    const dcMatch = /\\documentclass(?:\s*\[([^\]]*)\])?\s*\{([^}]+)\}/.exec(stripped);
    if (dcMatch) {
      documentClass = {
        name: dcMatch[2].trim(),
        options: dcMatch[1] ? dcMatch[1].split(',').map((s) => s.trim()).filter(Boolean) : [],
      };
    }
  }

  // Packages
  const packages = [];
  if (isLatex) {
    const pkgRe = /\\usepackage(?:\s*\[([^\]]*)\])?\s*\{([^}]+)\}/g;
    let pm;
    while ((pm = pkgRe.exec(stripped)) !== null) {
      const options = pm[1] ? pm[1].split(',').map((s) => s.trim()).filter(Boolean) : [];
      const names = pm[2].split(',').map((s) => s.trim()).filter(Boolean);
      const line = getLineNumber(stripped, pm.index);
      for (const name of names) {
        packages.push({ name, options, line, offset: pm.index });
      }
    }
  }

  // Title
  let title = '';
  if (isLatex) {
    const titleCmd = findCommandArg(stripped, original, 'title');
    if (titleCmd) title = titleCmd.cleaned;
  }
  if (!title && !isPdf) {
    // Use horizontal whitespace [ \t]+ so a stray '#' followed by newline never steals a title
    const mdTitle = /^#[ \t]+(.+)$/m.exec(original);
    if (mdTitle && mdTitle[1].trim().length > 2) {
      title = mdTitle[1].trim();
    }
  }
  if (!title) {
    const rawLines = original.split(/\r?\n/);
    const titleLines = [];
    let started = false;
    for (let i = 0; i < Math.min(rawLines.length, 60); i += 1) {
      const line = rawLines[i].trim();
      if (!line) {
        if (started) {
          // Allow joining a subtitle separated by a single blank line when line 1 ends with ":"
          const nextNonEmpty = rawLines.slice(i + 1, i + 4).map((l) => l.trim()).find(Boolean) || '';
          if (titleLines.length === 1 && titleLines[0].endsWith(':') && nextNonEmpty && !isBoilerplateTitleLine(nextNonEmpty) && !looksLikeAuthorOrMetaLine(nextNonEmpty) && nextNonEmpty.length <= 100) {
            continue;
          }
          break;
        }
        continue;
      }
      if (line.startsWith('%') || line.startsWith('\\')) continue;
      if (!started) {
        if (isBoilerplateTitleLine(line)) continue;
        if (/^abstract\b/i.test(line)) break;
        titleLines.push(line);
        started = true;
        continue;
      }
      if (looksLikeAuthorOrMetaLine(line) || isBoilerplateTitleLine(line)) {
        break;
      }
      if (titleLines.length < 3 && (titleLines[titleLines.length - 1].endsWith(':') || line.length <= 95)) {
        titleLines.push(line);
      } else {
        break;
      }
    }
    title = titleLines.length > 0 ? titleLines.join(' ').replace(/\s+/g, ' ').trim().slice(0, 220) : 'Untitled Manuscript';
  }

  // Abstract
  let abstract = '';
  if (isLatex) {
    const absMatch = /\\begin\{abstract\}([\s\S]*?)\\end\{abstract\}/.exec(stripped);
    if (absMatch) {
      abstract = cleanLatexText(original.slice(absMatch.index + '\\begin{abstract}'.length, absMatch.index + absMatch[0].length - '\\end{abstract}'.length));
    }
  }
  if (!abstract) {
    const plainAbs = /(?:^|\n)(?:#{1,3}[ \t]*)?Abstract[ \t]*\n+([\s\S]{30,3500}?)(?=\n(?:(?:#{1,3}[ \t]+)?(?:1\.?[ \t]+Introduction\b|Introduction\b|Keywords\b|Index Terms\b)|1\.?[ \t]*\n+[ \t]*Introduction\b)|$)/i.exec(original);
    if (plainAbs) {
      let rawAbs = plainAbs[1].trim();
      // Recover two-column PDF abstract column-wrap inversion (e.g., ICML pdftotext emitting
      // column-2 tail starting lowercase before column-1 opening sentence ending mid-sentence).
      if (isPdf && /^[a-z]/.test(rawAbs) && !/[.!?)"']$/.test(rawAbs)) {
        const splitMatch = /([.!?])[ \t]*\n+([A-Z])/.exec(rawAbs);
        if (splitMatch) {
          const splitAt = splitMatch.index + splitMatch[1].length;
          const tailPart = rawAbs.slice(0, splitAt).trim();
          const headPart = rawAbs.slice(splitAt).trim();
          if (headPart.length >= 60 && tailPart.length >= 30) {
            rawAbs = `${headPart} ${tailPart}`;
          }
        }
      }
      abstract = rawAbs.replace(/\s+/g, ' ').trim();
    }
  }

  // Sections
  let sections;
  let appendixOffset = Number.POSITIVE_INFINITY;
  let bibOffset = stripped.length;
  if (isLatex) {
    const res = extractSectionsLatex(stripped, original);
    sections = res.sections;
    appendixOffset = res.appendixOffset;
    bibOffset = res.bibOffset;
    if (sections.length === 0 && original.trim().length > 0) {
      sections = extractSectionsPlainOrMarkdown(original, { isPdf });
    }
  } else {
    sections = extractSectionsPlainOrMarkdown(original, { isPdf });
    const appSec = sections.find((s) => s.isAppendix);
    if (appSec) appendixOffset = appSec.startOffset;
    const refSec = sections.find((s) => /^(?:references|bibliography)\b/i.test(s.title));
    if (refSec) bibOffset = refSec.startOffset;
  }

  // Captions
  const captions = extractCaptions(stripped, original, isLatex);

  // Citations
  const citations = [];
  if (isLatex) {
    const citeRe = /\\(cite[a-z]*|autocite|textcite|parencite|nocite)\*?(?:\s*\[[^\]]*\]){0,2}\s*\{([^}]+)\}/g;
    let cm;
    while ((cm = citeRe.exec(stripped)) !== null) {
      const command = cm[1];
      const keys = cm[2].split(',').map((k) => k.trim()).filter(Boolean);
      const anchor = offsetToSectionAnchor(sections, cm.index);
      for (const key of keys) {
        citations.push({ key, command, offset: cm.index, anchor });
      }
    }
  }

  // Labels & Refs
  const labels = [];
  const labelCounts = new Map();
  const refs = [];
  if (isLatex) {
    const labelRe = /\\label\{([^}]+)\}/g;
    let lm;
    while ((lm = labelRe.exec(stripped)) !== null) {
      const key = lm[1].trim();
      labelCounts.set(key, (labelCounts.get(key) || 0) + 1);
      labels.push({ key, offset: lm.index, anchor: offsetToSectionAnchor(sections, lm.index) });
    }

    const refRe = /\\(ref|eqref|cref|Cref|autoref|pageref|nameref)\{([^}]+)\}/g;
    let rm;
    while ((rm = refRe.exec(stripped)) !== null) {
      const command = rm[1];
      const keys = rm[2].split(',').map((k) => k.trim()).filter(Boolean);
      const anchor = offsetToSectionAnchor(sections, rm.index);
      for (const key of keys) {
        refs.push({ key, command, offset: rm.index, anchor });
      }
    }
  }

  const labelSet = new Set(labels.map((l) => l.key));
  const duplicateLabels = [...labelCounts.entries()].filter(([, c]) => c > 1).map(([k]) => k);
  const undefinedRefs = refs.filter((r) => !labelSet.has(r.key));

  // Equations
  const equations = extractEquations(stripped);

  // Word and page estimates (exclude Appendix, References, and post-body mandatory Ethics/Limitations/Impact statements)
  const conclusionSec = sections.findLast((s) =>
    !s.isAppendix && s.startOffset < bibOffset && /^(?:conclusions?(?:\s+and\s+(?:future\s+work|discussion))?)\b/i.test(String(s.title || '').trim()),
  );
  const conclusionEnd = conclusionSec ? conclusionSec.startOffset : -1;
  const postBodySec = sections.find((s) => {
    if (s.isAppendix) return true;
    const t = String(s.title || '').trim();
    if (/^(?:references|bibliography)\b/i.test(t)) return true;
    if (/^(?:limitations|ethical\s+considerations|ethics\s+statement|impact\s+statement|broader\s+impact|societal\s+impact|reproducibility\s+statement|acknowledgments?|acknowledgements?)\b/i.test(t)) {
      // Only treat Limitations/Impact as post-body if no Conclusion follows it
      return conclusionEnd < 0 || s.startOffset > conclusionEnd;
    }
    return false;
  });
  const postBodyOffset = postBodySec ? postBodySec.startOffset : Number.POSITIVE_INFINITY;
  const bodyEnd = Math.min(appendixOffset, bibOffset, postBodyOffset);
  const docStartMatch = isLatex ? /\\begin\{document\}/.exec(stripped) : null;
  const bodyStart = docStartMatch ? docStartMatch.index + docStartMatch[0].length : 0;
  const bodySlice = stripped.slice(bodyStart, Math.max(bodyStart, bodyEnd));
  const appendixSlice = Number.isFinite(appendixOffset) ? stripped.slice(appendixOffset) : '';
  const bodyWords = countWordsPlain(bodySlice);
  const appendixWords = countWordsPlain(appendixSlice);
  const totalWords = countWordsPlain(stripped.slice(bodyStart));

  const twoColumn = Boolean(
    (documentClass && (
      documentClass.options.some((o) => /twocolumn|sigconf|conference|compsoc|journal/i.test(o)) ||
      /IEEEtran|acmart|sig-alternate/i.test(documentClass.name)
    )) ||
    packages.some((p) => /^(?:cvpr|iccv|eccv|icml\d*|acl|emnlp|aaai\d*|usenix|sp|ccs)/i.test(p.name)),
  );

  const wordsPerPage = twoColumn ? 780 : 540;
  const bodyCaptions = captions.filter((c) => c.offset < bodyEnd).length;
  const rawPages = (bodyWords / wordsPerPage) + (bodyCaptions * 0.22);
  let estimatedBodyPages = Math.round(Math.max(bodyWords > 0 ? 0.5 : 0, rawPages) * 10) / 10;

  let compiledLogPages = null;
  if (typeof opts.logContent === 'string' && opts.logContent.length > 0) {
    const logPageMatch = /Output written on .+? \((\d+) pages?,/i.exec(opts.logContent);
    if (logPageMatch) {
      compiledLogPages = parseInt(logPageMatch[1], 10);
    }
  }

  // Blinding signals
  const blindingSignals = detectBlindingSignals(stripped, original, packages, sections);

  // Syntax & draft markers
  const syntaxBase = isLatex
    ? checkLatexSyntax(stripped)
    : {
        unmatchedOpenBraces: 0,
        unmatchedCloseBraces: 0,
        unclosedEnvironments: [],
        mismatchedEnvironments: [],
        layoutHacks: [],
        todoPlaceholders: checkLatexSyntax(original).todoPlaceholders,
      };

  return {
    isLatex,
    title,
    abstract,
    documentClass,
    packages,
    sections,
    captions,
    citations,
    labels,
    refs,
    equations,
    metrics: {
      bodyWords,
      appendixWords,
      totalWords,
      estimatedBodyPages,
      compiledLogPages,
      twoColumn,
    },
    blindingSignals,
    syntax: {
      ...syntaxBase,
      undefinedRefs,
      duplicateLabels,
    },
  };
}
