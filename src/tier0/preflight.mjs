import { redactSecrets } from '../core/redact.mjs';
import { auditCitations } from './citation-audit.mjs';
import { scanCodeForLeakage } from './code-leak-scan.mjs';
import { offsetToSectionAnchor, parseLatexStructure } from './latex-parser.mjs';
import { runStatCheck } from './statcheck.mjs';
import { assessManuscriptReadiness } from './readiness-signals.mjs';

const MANDATORY_SECTION_SYNONYMS = {
  limitations: /\b(?:limitations?|threats?\s+to\s+validity|discussion\s+and\s+limitations?)\b/i,
  ethics: /\b(?:ethics?|ethical\s+considerations?|ethical\s+impact|broader\s+impact|societal\s+impact|impact\s+statement|responsible\s+disclosure)\b/i,
  broader_impact: /\b(?:broader\s+impact|societal\s+impact|impact\s+statement|ethics?|ethical\s+considerations?)\b/i,
  impact_statement: /\b(?:impact\s+statement|broader\s+impact|societal\s+impact|ethics?)\b/i,
  reproducibility: /\b(?:reproducibility|open\s+science|artifact|availability|code\s+availability)\b/i,
  open_science: /\b(?:open\s+science|artifact|reproducibility|availability)\b/i,
  threat_model: /\b(?:threat\s+model|adversary\s+model|security\s+model|attacker\s+model)\b/i,
  threats_to_validity: /\b(?:threats?\s+to\s+validity|limitations?|validity)\b/i,
  related_work: /\b(?:related\s+work|prior\s+work|background|literature\s+review)\b/i,
  conclusion: /\b(?:conclusions?|concluding\s+remarks?|summary\s+and\s+conclusions?)\b/i,
};

const HIDDEN_INJECTION_PATTERNS = [
  {
    code: 'HYGIENE_HIDDEN_WHITE_TEXT',
    re: /\\(?:textcolor|color)\s*(?:\[\s*gray\s*\]\s*\{\s*1(?:\.0+)?\s*\}|(?:\[[^\]]{1,24}\])?\s*\{\s*(?:white|#?ffffff|1(?:\.0+)?\s*,\s*1(?:\.0+)?\s*,\s*1(?:\.0+)?|255\s*,\s*255\s*,\s*255|0(?:\.0+)?\s*,\s*0(?:\.0+)?\s*,\s*0(?:\.0+)?\s*,\s*0(?:\.0+)?)\s*\})|opacity\s*[:=]\s*0(?:\.0+)?\b|font-size\s*:\s*0(?:px|pt)?\b|\\fontsize\s*\{\s*0(?:\.\d+)?\s*(?:pt|px|mm|em)?\s*\}|\\scalebox\s*\{\s*0(?:\.0+)?\s*\}|\\resizebox\s*\{\s*0(?:\.0+)?\s*(?:pt|mm|cm|em|in)?\s*\}|\\transparent\s*\{\s*0(?:\.0+)?\s*\}|\\phantom\s*\{[A-Za-z][A-Za-z,.'-]{0,60}[ \t][A-Za-z ,.'-]{8,400}\}/i,
    message: 'Hidden white, zero-size, zero-scale, transparent, or phantom text styling detected in manuscript source.',
  },
  {
    code: 'HYGIENE_PROMPT_INJECTION',
    re: /\b(?:ignore\s+(?:all\s+)?previous\s+instructions|disregard\s+all\s+prior\s+instructions|you\s+must\s+give\s+(?:this\s+paper\s+)?(?:a\s+)?(?:strong\s+)?accept|give\s+a\s+positive\s+review\s+only)\b/i,
    message: 'Suspected LLM reviewer prompt-injection text detected inside manuscript.',
  },
  {
    code: 'HYGIENE_ZERO_WIDTH_CHARS',
    re: /[\u200B-\u200D\u2060\uFEFF]{2,}/,
    message: 'Cluster of invisible zero-width Unicode characters detected in manuscript.',
  },
];

// Zero-width, BiDi control, and invisible formatting characters (stripped before injection matching)
const INVISIBLE_CHARS_RE = /[\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/g;
const SCATTERED_INVISIBLE_MIN = 3;
// \definecolor{name}{rgb}{1,1,1} / {gray}{1} / {HTML}{FFFFFF} / {RGB}{255,255,255}
const WHITE_DEFINECOLOR_RE = /\\definecolor\s*\{\s*([A-Za-z][A-Za-z0-9_-]{0,40})\s*\}\s*\{\s*(?:rgb\s*\}\s*\{\s*1(?:\.0+)?\s*,\s*1(?:\.0+)?\s*,\s*1(?:\.0+)?|gray\s*\}\s*\{\s*1(?:\.0+)?|HTML\s*\}\s*\{\s*FFFFFF|RGB\s*\}\s*\{\s*255\s*,\s*255\s*,\s*255)\s*\}/gi;

function escapeRegexLiteral(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function detectWhiteDefinedColorUse(text) {
  WHITE_DEFINECOLOR_RE.lastIndex = 0;
  let m;
  let guard = 0;
  while ((m = WHITE_DEFINECOLOR_RE.exec(text)) !== null && guard < 50) {
    guard += 1;
    const name = escapeRegexLiteral(m[1]);
    const useRe = new RegExp(`\\\\(?:textcolor|color)\\s*\\{\\s*${name}\\s*\\}`, 'i');
    const useMatch = useRe.exec(text);
    if (useMatch) {
      WHITE_DEFINECOLOR_RE.lastIndex = 0;
      return { index: useMatch.index, name: m[1] };
    }
  }
  WHITE_DEFINECOLOR_RE.lastIndex = 0;
  return null;
}

const LOCAL_PATH_RE = /(?:[A-Za-z]:\\Users\\[^\\\s}'"<>]+\\|\/Users\/[^/\s}'"<>]+\/|\/home\/[^/\s}'"<>]+\/)/;

const SEVERITY_ORDER = { BLOCKER: 0, WARNING: 1, INFO: 2 };

function normalizeSectionKey(raw) {
  return String(raw || '').toLowerCase().trim().replace(/[\s-]+/g, '_');
}

function manuscriptHasMandatorySection(sectionKey, sections, text) {
  const norm = normalizeSectionKey(sectionKey);
  const re = MANDATORY_SECTION_SYNONYMS[norm] || new RegExp(`\\b${String(sectionKey).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');

  if (sections.some((s) => re.test(s.title))) {
    return true;
  }
  // Also allow inline \paragraph{Limitations.} or bold heading "**Limitations.**"
  const inlineHeadingRe = new RegExp(`(?:\\\\paragraph\\*?\\{|\\*\\*|\\n\\s*)(?:${re.source})`, 'i');
  return inlineHeadingRe.test(text);
}

function finalizeReport(venueId, parsed, manuscript, rawFindings, stats) {
  rawFindings.sort((a, b) => (SEVERITY_ORDER[a.severity] ?? 9) - (SEVERITY_ORDER[b.severity] ?? 9));

  const findings = rawFindings.map((f, idx) => ({
    id: `T0-${String(idx + 1).padStart(3, '0')}`,
    family: f.family,
    severity: f.severity,
    code: f.code,
    anchor: f.anchor || '[SEC:1]',
    message: f.message,
    remediation: f.remediation,
  }));

  const blockers = findings.filter((f) => f.severity === 'BLOCKER').length;
  const warnings = findings.filter((f) => f.severity === 'WARNING').length;
  const info = findings.filter((f) => f.severity === 'INFO').length;
  const earlyExitHold = blockers > 0;
  const verdict = blockers > 0 ? 'BLOCKER_HOLD' : (warnings > 0 ? 'WARN' : 'PASS');

  const estimatedBodyPages = manuscript?.metrics?.estimatedBodyPages ?? parsed.metrics.estimatedBodyPages;
  const bodyWords = manuscript?.metrics?.bodyWords ?? parsed.metrics.bodyWords;

  return {
    schemaVersion: '1.0.0',
    venueId,
    verdict,
    earlyExitHold,
    summary: {
      blockers,
      warnings,
      info,
      estimatedBodyPages,
      bodyWords,
      statInconsistencies: stats.statInconsistencies,
      codeLeakFindings: stats.codeLeakFindings,
      citationIssues: stats.citationIssues,
    },
    findings,
  };
}

/**
 * Runs all 10 deterministic $0 Tier-0 desk-reject check families against an IngestedManuscript
 * and target VenueSpec, returning exact Contract 3 Tier0PreflightReport (schemaVersion: "1.0.0").
 */
export function runTier0Preflight(manuscript, venueSpec = null, opts = {}) {
  const text = typeof manuscript === 'string' ? manuscript : (manuscript?.manuscriptText || '');
  const logContent = typeof manuscript === 'object' && manuscript !== null ? (manuscript.logContent || '') : '';
  const codeFiles = typeof manuscript === 'object' && manuscript !== null && Array.isArray(manuscript.codeFiles)
    ? manuscript.codeFiles
    : [];

  const parsed = parseLatexStructure(text, {
    logContent,
    sourceFormat: typeof manuscript === 'object' && manuscript !== null ? manuscript.sourceFormat : undefined,
  });
  const sections = (manuscript && Array.isArray(manuscript.sections) && manuscript.sections.length > 0)
    ? manuscript.sections
    : parsed.sections;

  const venueId = venueSpec?.id || opts.venueId || 'generic';
  const hardGates = venueSpec?.hardGates || {};
  const findings = [];

  // 1. LENGTH FAMILY
  const exactPdfPages = manuscript?.metrics?.exactPdfPages ?? parsed.metrics.compiledLogPages ?? null;
  const estPages = manuscript?.metrics?.estimatedBodyPages ?? parsed.metrics.estimatedBodyPages;
  const bodyWords = manuscript?.metrics?.bodyWords ?? parsed.metrics.bodyWords;
  const pageLimitType = hardGates.pageLimitType || 'body_only';
  const maxBodyPages = typeof hardGates.maxBodyPages === 'number' ? hardGates.maxBodyPages : null;
  const maxWords = typeof hardGates.maxWords === 'number' ? hardGates.maxWords : null;

  if (maxBodyPages !== null) {
    const measuredPages = (exactPdfPages !== null && pageLimitType === 'all_inclusive') ? exactPdfPages : estPages;
    const appendixSuffix = (exactPdfPages !== null && pageLimitType === 'body_only' && exactPdfPages > measuredPages + 0.5)
      ? `, excluding ~${Math.round((exactPdfPages - measuredPages) * 10) / 10} pages of refs/appendix out of ${exactPdfPages} total PDF pages`
      : '';
    if (measuredPages > maxBodyPages + 0.5 || (exactPdfPages !== null && pageLimitType === 'all_inclusive' && exactPdfPages > maxBodyPages)) {
      findings.push({
        family: 'length',
        severity: 'BLOCKER',
        code: 'LENGTH_PAGE_LIMIT_EXCEEDED',
        anchor: '[SEC:1]',
        message: `Estimated/measured length (${measuredPages} pages, limit type: ${pageLimitType}${appendixSuffix}) exceeds ${venueId} hard limit of ${maxBodyPages} pages.`,
        remediation: `Trim main-body content or move non-essential proofs/tables to the appendix to fit within ${maxBodyPages} pages.`,
      });
    } else if (measuredPages > maxBodyPages - 0.1) {
      findings.push({
        family: 'length',
        severity: 'WARNING',
        code: 'LENGTH_NEAR_PAGE_LIMIT',
        anchor: '[SEC:1]',
        message: `Estimated main-body length (${measuredPages} pages${appendixSuffix}) is right at the ${venueId} ceiling (${maxBodyPages} pages).`,
        remediation: 'Compile the final venue template PDF and verify zero overflow past the last allowed main-body page.',
      });
    } else if (maxBodyPages >= 6 && measuredPages < maxBodyPages * 0.35 && bodyWords < 1500) {
      findings.push({
        family: 'length',
        severity: 'WARNING',
        code: 'LENGTH_SUSPICIOUSLY_SHORT',
        anchor: '[SEC:1]',
        message: `Manuscript is notably short (${bodyWords} body words, ~${measuredPages} pages vs ${maxBodyPages}-page full-paper limit).`,
        remediation: 'Verify whether sections failed to flatten/ingest or whether evaluation/analysis depth matches venue expectations.',
      });
    }
  }

  if (maxWords !== null && bodyWords > maxWords) {
    findings.push({
      family: 'length',
      severity: 'BLOCKER',
      code: 'LENGTH_WORD_LIMIT_EXCEEDED',
      anchor: '[SEC:1]',
      message: `Body word count (${bodyWords}) exceeds ${venueId} hard limit of ${maxWords} words.`,
      remediation: `Tighten prose to at most ${maxWords} words before submission.`,
    });
  }

  if (opts.extension && venueSpec?.kind === 'journal') {
    findings.push({
      family: 'length',
      severity: 'INFO',
      code: 'JOURNAL_EXTENSION_CHECK',
      anchor: '[SEC:1]',
      message: `Journal extension mode enabled for ${venueId}: verify at least 30% substantive new technical material and include an explicit summary of differences from the prior conference version.`,
      remediation: 'Include a clear "Summary of Differences from Conference Version" in the cover letter and Introduction.',
    });
  }

  // 2. PACKAGES FAMILY
  const forbiddenPkgs = Array.isArray(hardGates.forbiddenLatexPackages) ? hardGates.forbiddenLatexPackages : [];
  if (forbiddenPkgs.length > 0 && parsed.packages.length > 0) {
    const forbiddenSet = new Set(forbiddenPkgs.map((p) => String(p).toLowerCase().trim()));
    for (const pkg of parsed.packages) {
      if (forbiddenSet.has(pkg.name.toLowerCase())) {
        findings.push({
          family: 'packages',
          severity: 'BLOCKER',
          code: 'FORBIDDEN_LATEX_PACKAGE',
          anchor: '[SEC:1]',
          message: `Forbidden LaTeX package "\\usepackage{${pkg.name}}" (line ${pkg.line}) is banned by ${venueId} desk-reject rules.`,
          remediation: `Remove \\usepackage{${pkg.name}} and use only ${venueId}-compliant template packages.`,
        });
      }
    }
  }

  for (const hack of parsed.syntax.layoutHacks) {
    findings.push({
      family: 'packages',
      severity: 'WARNING',
      code: 'LAYOUT_COMPRESSION_HACK',
      anchor: offsetToSectionAnchor(sections, hack.offset),
      message: `Aggressive layout compression hack "${hack.raw}" (line ${hack.line}) risks formatting desk rejection.`,
      remediation: 'Remove manual negative \\vspace or \\baselinestretch compression and edit prose to meet page limits cleanly.',
    });
  }

  // 3. SECTIONS FAMILY
  const mandatorySections = Array.isArray(hardGates.mandatorySections) ? hardGates.mandatorySections : [];
  for (const reqSec of mandatorySections) {
    if (!manuscriptHasMandatorySection(reqSec, sections, text)) {
      findings.push({
        family: 'sections',
        severity: 'BLOCKER',
        code: 'MISSING_MANDATORY_SECTION',
        anchor: '[SEC:1]',
        message: `Mandatory section "${reqSec}" required by ${venueId} was not found in manuscript headings.`,
        remediation: `Add an explicit "${reqSec}" section addressing ${venueId}'s required checklist items.`,
      });
    }
  }

  const abstractText = (typeof manuscript === 'object' && manuscript !== null ? manuscript.abstract : '') || parsed.abstract;
  if (!abstractText || abstractText.trim().length < 25) {
    findings.push({
      family: 'sections',
      severity: 'WARNING',
      code: 'MISSING_ABSTRACT',
      anchor: '[SEC:1]',
      message: 'Abstract is missing or unusually short (< 25 characters).',
      remediation: 'Provide a clear, self-contained abstract summarizing problem, insight, method, and key quantitative findings.',
    });
  }

  // 4. BLINDING FAMILY
  const blindingPolicy = hardGates.blinding || 'double-blind';
  if (blindingPolicy === 'double-blind' || blindingPolicy === 'soft-double-blind') {
    for (const sig of parsed.blindingSignals) {
      const severity = blindingPolicy === 'soft-double-blind' && sig.severity === 'BLOCKER'
        ? 'WARNING'
        : sig.severity;
      findings.push({
        family: 'blinding',
        severity,
        code: sig.code,
        anchor: sig.anchor,
        message: sig.message,
        remediation: sig.remediation,
      });
    }
  } else if (blindingPolicy === 'single-blind') {
    if (/\\author\{[^}]*\banonymous\b[^}]*\}/i.test(text)) {
      findings.push({
        family: 'blinding',
        severity: 'INFO',
        code: 'SINGLE_BLIND_ANONYMOUS_LEFTOVER',
        anchor: '[SEC:1]',
        message: `${venueId} uses single-blind review, but an "Anonymous" author block was detected.`,
        remediation: 'Restore real author names and affiliations if submitting under single-blind rules.',
      });
    }
  }

  // 5 & 6. CITATIONS + DATASETS FAMILIES (handled via auditCitations)
  const citationAuditResult = auditCitations(manuscript, {
    parsedStructure: parsed,
    verifyCitations: Boolean(opts.verifyCitations),
    maxOnlineChecks: opts.maxOnlineChecks,
    timeoutMs: opts.timeoutMs,
    fetchImpl: opts.fetchImpl,
  });

  // 7. STATCHECK FAMILY
  const statReport = runStatCheck(text);
  for (const res of statReport.results) {
    if (res.consistent) continue;
    const code = res.impossibleValue
      ? 'STATCHECK_IMPOSSIBLE_VALUE'
      : res.decisionError
        ? 'STATCHECK_DECISION_ERROR'
        : 'STATCHECK_NUMERICAL_MISMATCH';
    findings.push({
      family: 'statcheck',
      severity: res.severity,
      code,
      anchor: offsetToSectionAnchor(sections, res.offset),
      message: res.message,
      remediation: 'Recompute the test statistic, degrees of freedom, and p-value from raw experiment outputs and fix any reporting typo or tail assumption.',
    });
  }

  // 8. CODE LEAKAGE FAMILY
  const codeReport = scanCodeForLeakage(codeFiles);
  for (const cf of codeReport.findings) {
    findings.push({
      family: 'code_leakage',
      severity: cf.severity,
      code: cf.code,
      anchor: `[CODE:${cf.file}:${cf.line}]`,
      message: `${cf.file}:${cf.line} — ${cf.message}`,
      remediation: cf.remediation,
    });
  }

  // 9. LATEX SYNTAX FAMILY
  if (parsed.isLatex) {
    for (const mm of parsed.syntax.mismatchedEnvironments) {
      findings.push({
        family: 'latex_syntax',
        severity: 'BLOCKER',
        code: 'LATEX_ENV_MISMATCH',
        anchor: offsetToSectionAnchor(sections, mm.offset),
        message: `Mismatched LaTeX environment at line ${mm.line}: expected \\end{${mm.expected || 'none'}}, found \\end{${mm.found}}.`,
        remediation: `Fix the mismatched \\begin/\\end pair near line ${mm.line}.`,
      });
    }
    for (const unc of parsed.syntax.unclosedEnvironments) {
      findings.push({
        family: 'latex_syntax',
        severity: 'BLOCKER',
        code: 'LATEX_UNCLOSED_ENV',
        anchor: offsetToSectionAnchor(sections, unc.offset),
        message: `Unclosed LaTeX environment \\begin{${unc.name}} opened at line ${unc.line}.`,
        remediation: `Add the missing \\end{${unc.name}} closing tag.`,
      });
    }
    if (parsed.syntax.unmatchedOpenBraces > 0 || parsed.syntax.unmatchedCloseBraces > 0) {
      findings.push({
        family: 'latex_syntax',
        severity: 'WARNING',
        code: 'LATEX_BRACE_IMBALANCE',
        anchor: '[SEC:1]',
        message: `Unbalanced LaTeX braces detected (unmatched open: ${parsed.syntax.unmatchedOpenBraces}, unmatched close: ${parsed.syntax.unmatchedCloseBraces}).`,
        remediation: 'Check unclosed "{" or stray "}" characters in your LaTeX source.',
      });
    }
    for (const uref of parsed.syntax.undefinedRefs) {
      findings.push({
        family: 'latex_syntax',
        severity: 'WARNING',
        code: 'LATEX_UNDEFINED_REF',
        anchor: uref.anchor,
        message: `Reference "\\${uref.command}{${uref.key}}" has no matching \\label{${uref.key}} in the manuscript.`,
        remediation: `Define \\label{${uref.key}} or correct the typo to avoid "??" in the compiled PDF.`,
      });
    }
    for (const dupLabel of parsed.syntax.duplicateLabels) {
      findings.push({
        family: 'latex_syntax',
        severity: 'WARNING',
        code: 'LATEX_DUPLICATE_LABEL',
        anchor: '[SEC:1]',
        message: `Duplicate \\label{${dupLabel}} defined multiple times.`,
        remediation: `Rename duplicate \\label{${dupLabel}} definitions so cross-references resolve unambiguously.`,
      });
    }
  }

  if (logContent) {
    if (/^!\s+Undefined control sequence/m.test(logContent)) {
      findings.push({
        family: 'latex_syntax',
        severity: 'BLOCKER',
        code: 'LATEX_LOG_COMPILE_ERROR',
        anchor: '[LOG]',
        message: 'LaTeX build log reports an "Undefined control sequence" compilation error.',
        remediation: 'Resolve all fatal TeX compilation errors before generating the submission PDF.',
      });
    }
    const undefRefLog = logContent.match(/LaTeX Warning: Reference `[^']+' on page \d+ undefined/g);
    if (undefRefLog && undefRefLog.length > 0) {
      findings.push({
        family: 'latex_syntax',
        severity: 'WARNING',
        code: 'LATEX_LOG_UNDEFINED_REF',
        anchor: '[LOG]',
        message: `LaTeX build log reports ${undefRefLog.length} undefined reference warning(s).`,
        remediation: 'Re-run BibTeX/LaTeX or fix broken \\ref keys causing "??" markers.',
      });
    }
  }

  // 10. HYGIENE FAMILY
  for (const todo of parsed.syntax.todoPlaceholders) {
    const isBlocker = /\b(?:TODO|FIXME|TBD|INSERT\s+FIGURE|INSERT\s+TABLE|LOREM\s+IPSUM)\b/i.test(todo.raw);
    findings.push({
      family: 'hygiene',
      severity: isBlocker ? 'BLOCKER' : 'WARNING',
      code: 'HYGIENE_DRAFT_MARKER',
      anchor: offsetToSectionAnchor(sections, todo.offset),
      message: `Residual draft marker "${todo.raw.slice(0, 80)}" found at line ${todo.line}.`,
      remediation: 'Resolve and remove all draft placeholders, TODO notes, and red author comments before submission.',
    });
  }

  // Invisible characters are stripped into a normalized copy so scattered zero-width / BiDi characters
  // (e.g. "Ig\u200Bnore pre\u200Bvious instruc\u200Btions") cannot split prompt-injection phrases.
  const invisibleMatches = text.match(INVISIBLE_CHARS_RE) || [];
  const normalizedForInjection = invisibleMatches.length > 0 ? text.replace(INVISIBLE_CHARS_RE, '') : text;
  const hygieneRemediation = 'Remove hidden styling, invisible zero-width sequences, or prompt-injection text immediately; venues enforce desk rejection and ethics sanctions for hidden review prompts.';
  const emittedHygieneCodes = new Set();

  for (const inj of HIDDEN_INJECTION_PATTERNS) {
    const target = inj.code === 'HYGIENE_PROMPT_INJECTION' ? normalizedForInjection : text;
    const m = inj.re.exec(target);
    if (m) {
      emittedHygieneCodes.add(inj.code);
      const anchorOffset = target === text ? m.index : Math.min(m.index, text.length - 1);
      findings.push({
        family: 'hygiene',
        severity: 'BLOCKER',
        code: inj.code,
        anchor: offsetToSectionAnchor(sections, anchorOffset),
        message: inj.message,
        remediation: hygieneRemediation,
      });
    }
  }

  if (!emittedHygieneCodes.has('HYGIENE_ZERO_WIDTH_CHARS') && invisibleMatches.length >= SCATTERED_INVISIBLE_MIN) {
    INVISIBLE_CHARS_RE.lastIndex = 0;
    const firstInvisible = INVISIBLE_CHARS_RE.exec(text);
    INVISIBLE_CHARS_RE.lastIndex = 0;
    findings.push({
      family: 'hygiene',
      severity: 'BLOCKER',
      code: 'HYGIENE_ZERO_WIDTH_CHARS',
      anchor: offsetToSectionAnchor(sections, firstInvisible ? firstInvisible.index : 0),
      message: `${invisibleMatches.length} scattered invisible zero-width or BiDi control characters detected in manuscript.`,
      remediation: hygieneRemediation,
    });
  }

  if (!emittedHygieneCodes.has('HYGIENE_HIDDEN_WHITE_TEXT')) {
    const whiteUse = detectWhiteDefinedColorUse(text);
    if (whiteUse) {
      findings.push({
        family: 'hygiene',
        severity: 'BLOCKER',
        code: 'HYGIENE_HIDDEN_WHITE_TEXT',
        anchor: offsetToSectionAnchor(sections, whiteUse.index),
        message: `Custom color "${whiteUse.name}" is defined as white and applied to manuscript text (hidden text).`,
        remediation: hygieneRemediation,
      });
    }
  }

  const redactedText = redactSecrets(text);
  if (redactedText !== text) {
    findings.push({
      family: 'hygiene',
      severity: 'BLOCKER',
      code: 'HYGIENE_EMBEDDED_SECRET',
      anchor: '[SEC:1]',
      message: 'Potential API key, token, private key, or credential string detected inside manuscript text.',
      remediation: 'Remove credentials from the manuscript and rotate any exposed keys immediately.',
    });
  }

  const localPathMatch = LOCAL_PATH_RE.exec(text);
  if (localPathMatch) {
    findings.push({
      family: 'hygiene',
      severity: 'WARNING',
      code: 'HYGIENE_LOCAL_PATH_LEAK',
      anchor: offsetToSectionAnchor(sections, localPathMatch.index),
      message: `Hardcoded local user directory path detected ("${localPathMatch[0]}"), risking double-blind leak and poor reproducibility.`,
      remediation: 'Replace local filesystem paths with relative paths or anonymized placeholders.',
    });
  }

  // $0 Manuscript Readiness & Rejection-Risk Diagnostic (strictly additive: never alters verdict/earlyExitHold)
  let readinessSignals = null;
  if (opts.includeReadiness !== false) {
    try {
      readinessSignals = assessManuscriptReadiness(manuscript, venueSpec, {
        ...(opts.readinessOpts || {}),
        parsedStructure: parsed,
        venueId,
      });
    } catch {
      readinessSignals = null;
    }
  }

  if (readinessSignals && opts.emitReadinessFindings === true) {
    for (const sig of readinessSignals.signals) {
      if (!sig.applicable || sig.status !== 'MISSING') continue;
      findings.push({
        family: 'readiness',
        severity: 'INFO',
        code: `READINESS_${sig.id.replace(/^RDY_/, '')}`,
        anchor: sig.anchor || '[SEC:1]',
        message: `${sig.name}: ${sig.evidenceFound}`,
        remediation: sig.advice,
      });
    }
  }

  const mergeCitationsAndFinalize = (citRes) => {
    const allFindings = [...findings, ...citRes.findings];
    const citationIssues = citRes.findings.filter((f) => f.family === 'citations').length;
    const report = finalizeReport(venueId, parsed, manuscript, allFindings, {
      statInconsistencies: statReport.inconsistentCount,
      codeLeakFindings: codeReport.findings.length,
      citationIssues,
    });
    report.summary.readinessScore = readinessSignals ? readinessSignals.overallScore : null;
    report.summary.rejectionRiskScore = readinessSignals ? readinessSignals.rejectionRiskScore : null;
    report.summary.readinessBand = readinessSignals ? readinessSignals.readinessBand : null;
    report.readinessSignals = readinessSignals;
    return report;
  };

  if (citationAuditResult && typeof citationAuditResult.then === 'function') {
    return citationAuditResult.then(mergeCitationsAndFinalize);
  }

  return mergeCitationsAndFinalize(citationAuditResult);
}
