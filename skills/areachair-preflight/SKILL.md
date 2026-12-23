---
name: areachair-preflight
description: Zero-cost ($0) CS CORE A/A* Tier-0 desk-reject preflight across 10 check families (length, forbidden packages, mandatory sections, blinding, citations, retracted datasets, statcheck, code split-leakage, LaTeX syntax, hygiene), 52-venue auto-matching, and cross-venue retargeting diffs.
---

# AreaChair Preflight — `$0` Desk-Reject Gate, Venue Match & Retarget Diff

Run fast, 100% local, zero-token deterministic checks before spending a single cent on LLM review or submitting to a CS CORE A/A* venue.

## Dynamic `<pluginRoot>` & CLI Resolution

Resolve `<cli>` dynamically (never hardcode user paths):
1. From `skills/areachair-preflight/SKILL.md`, check `../../bin/areachair.mjs`.
2. On skill-only hosts, read `.local-config.json` in this skill's folder and use `cliPath`.
3. Otherwise invoke `areachair` if available on `PATH`.

## Decision Tree

### Branch A — Find the Right Venue (`match`, `$0`)
Use when the user has a draft (`.tex`, `.zip`, `.tar.gz`, `.pdf`, `.docx`, `.md`, `.ipynb`, or directory) and wants venue recommendations across 52 flagship venues in 9 CS subfields:
```bash
node "<cli>" match "<paper>" --kind all --top 6 --json
```
Optional filters: `--kind conference|journal`, `--subfield ai-ml|cv|nlp|systems-net-arch|security-privacy|se-pl|db-dm-ir|hci-graphics|theory-robotics`, `--bib <refs.bib>`.
Report:
- Detected subfield distribution and manuscript metrics (estimated body pages, body words).
- Top ranked venues with `fitScore`, CORE/CCF tier, `whyItFits`, and `whatBlocksIt`.

### Branch B — Run 10-Family Desk-Reject Gate (`check`, `$0`)
Use whenever a target venue is known:
```bash
node "<cli>" check "<paper>" --venue "<venue-id>" [--bib "<refs.bib>"] [--log "<build.log>"] [--code "<code-dir>"] [--extension] --json
```
- Pass `--code <dir>` whenever training/evaluation Python/R scripts or notebooks exist to catch preprocessing and split leakage.
- Pass `--extension` when extending a published conference paper to a journal (checks `>= 30%` substantive delta rule).
- **Offline Privacy Rule**: Do NOT pass `--verify-citations` (which queries OpenAlex online) unless the user explicitly asks for online citation lookup.
- Optional artifacts: `--html <preflight.html>` and `--badge <readiness.svg>`.

### Branch C — Cross-Venue Retargeting Diff (`diff`, `$0`)
Use when moving a manuscript between venues (e.g., `neurips` -> `tpami`, `osdi` -> `acm-tocs`, `cvpr` -> `eccv`, `ieee-sp` -> `acm-ccs`):
```bash
node "<cli>" diff "<from-venue>" "<to-venue>" --json
```
Present the prioritized `P0 -> P1 -> P2` migration checklist covering page/word deltas, blinding transitions, mandatory sections, extension-percentage rules, and community storytelling shifts.

## Triage Protocol for the 10 Tier-0 Check Families

Group all findings from `check` by severity (`BLOCKER` -> `WARNING` -> `INFO`) and handle each family strictly:

1. **`length`**: Exceeding `maxBodyPages` or `maxWords` is a hard desk-reject blocker. Recommend structural tightening or moving proofs/tables to supplementary material — NEVER recommend margin hacks, `\vspace` squeezing, or font shrinking.
2. **`packages`**: Forbidden venue LaTeX packages (e.g., `hyperref` / layout-breaking macros where banned). Remove cleanly.
3. **`sections`**: Missing venue-mandatory sections (e.g., `Limitations`, `Ethics`, `Broader Impact`, `Reproducibility`, `Open Science`). Draft an honest placeholder outline — never fabricate ethics approvals or artifacts.
4. **`blinding`**: Author names, affiliations, funding grants, personal URLs, non-anonymous GitHub links, or local user paths in double-blind venues. Redact/anonymize every hit.
5. **`citations`**: Undefined `\cite` keys, duplicate BibTeX entries, `et al.` in author fields, placeholder refs, or missing metadata. Fix bibliography hygiene.
6. **`datasets`**: Retracted or deprecated benchmark datasets flagged by the venue/community. Escalate to the author (`author-required`) — never silently rename a dataset.
7. **`statcheck`**: Exact mathematical recomputation of reported `t`, `F`, `r`, `z`, and `chi2` p-values. Any numerical or decision inconsistency MUST be audited against raw logs/scripts (`author-required`); never fudge a test statistic or p-value to make it match.
8. **`code_leakage`**: Pre-split `fit_transform`, global normalization, SMOTE before split, test-set fitting/selection, missing `GroupKFold` for subject/patient IDs, or seed cherry-picking. Classify strictly as `author-required` pipeline repair.
9. **`latex_syntax`**: Fatal compile errors in `.log`, broken `\ref`, duplicate `\label`, unclosed environments. Fix directly if source is editable.
10. **`hygiene`**: Residual `TODO`/`FIXME`/`TBD`, embedded secrets/API keys, or hidden white-text/zero-width/prompt-injection markers. Strip placeholders, rotate leaked secrets, and remove any hidden prompt immediately.

## Exit Codes & Verification

- Exit `0` (`PASS` or `WARN`): Safe to proceed to `areachair-deai` or `areachair-review`.
- Exit `1` (`BLOCKER_HOLD`): Report all blockers clearly and block downstream paid review until fixed (unless the user explicitly confirms `--force-past-tier0`).
- Exit `2`: Fix missing file path or invalid venue ID (verify via `node "<cli>" list`).
- **Verification**: After any source fix, re-run `check` and confirm `summary.blockers === 0` before reporting clean.
