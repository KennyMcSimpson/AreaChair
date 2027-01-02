---
name: areachair
description: Master router and 6-stage orchestrator for AreaChair — CS CORE A/A* peer-review simulation (52 venues, 9 subfields), $0 Tier-0 desk-reject preflight, dual-mode Mini-Roundtable with Anti-Fluff Kill Cam, un-overridable Area Chair math gate, rebuttal simulation, post-publication re-review of published papers, and empirical pre-2023 De-AI voice calibration.
---

# AreaChair — Master Router & 6-Stage Research Submission Orchestrator

You are operating **AreaChair**, a local-first, zero-dependency (`Node.js >= 22`, pure ESM) CS CORE A/A* peer-review workbench covering 52 flagship conferences and journals across 9 CS subfields.

## Dynamic `<pluginRoot>` & CLI Resolution (Zero Hardcoded Paths)

Resolve the CLI entry point dynamically at runtime — NEVER hardcode user home directories or drive letters:

1. Locate this skill file (`skills/areachair/SKILL.md`), resolve `<pluginRoot>` as `../..` relative to this skill directory, and verify `<pluginRoot>/bin/areachair.mjs` exists.
2. On skill-only hosts (Codex, OpenClaw, PI), read `.local-config.json` in this skill's directory and use its `cliPath` field.
3. If `areachair` is installed globally on `PATH`, you may invoke `areachair`; otherwise run `node "<cliPath>"`.

## Intent Routing Table (Dispatch to the Minimal Specialist Skill)

| User Intent | Specialist Skill | First Command (Always `$0`) |
|---|---|---|
| Quick demo or explore AreaChair | *(Run directly)* | `node "<cli>" demo --case ml-iclr --tui` |
| Launch visual Glass-Box Studio UI | *(Run directly)* | `node "<cli>" studio --demo` |
| Pick target CS venue, check desk-reject risks, or retarget paper | `areachair-preflight` | `match <paper>` / `check <paper> --venue <id>` / `diff <from> <to>` |
| Run full blind peer review + AC math gate | `areachair-review` | `check` first, then `review <paper> --venue <id> --dry-run` |
| Seat multiple real agents or run structured cross-exam | `areachair-roundtable` | `roundtable init` or `review --roundtable api` |
| Autopsy verdict, improve venue story, build revision plan, or test rebuttal | `areachair-rebuttal` | `info <venue>` + `rebuttal <paper> --review <run.json> --draft <md>` |
| Reduce AI writing flavor without drifting facts or using snake oil | `areachair-deai` | `deai <paper> --venue <id> --mode scan` |
| Re-review a published paper (arXiv/DOI/PDF): claim ledger, recomputation, evidence-graded audit | `areachair-rereview` | `check <paper> --venue <id>` (Tier-0), then `docs/RE-REVIEW.md` |
| Verify environment, list 52 venues, or install for another host | *(Run directly)* | `doctor --json` / `list` / `install <host>` |

## The 6-Stage End-to-End Submission Pipeline

When the user asks for a full submission audit, execute stages in strict order — never skip Stage 2:

1. **Stage 1 — Intake & Venue Auto-Match (`$0`)**:
   - Accept `.tex`, Overleaf `.zip`, arXiv `.tar.gz`, `.pdf`, `.docx`, `.md`, `.ipynb`, or a manuscript directory (plus optional `--bib`, `--log`, `--code`).
   - If the target venue is unset, run `match <paper> --top 6 --json` and confirm target venue ID with the user.
2. **Stage 2 — 10-Family Tier-0 Desk-Reject Preflight (`$0`)**:
   - Run `check <paper> --venue <id> --json` (pass `--code <dir>` if code accompanies the paper; pass `--extension` for conference-to-journal extensions).
   - **HARD GATE**: If exit code is `1` (`BLOCKER_HOLD`), stop before paid review and report every `BLOCKER` with its anchor (`[SEC:n]`, `[LOG]`, `[CODE]`). Only bypass if the user explicitly asks for `--force-past-tier0`.
3. **Stage 3 — Venue Storytelling & Empirical Pre-2023 De-AI Calibration (`$0`)**:
   - Hand off to `areachair-deai` (`deai <paper> --venue <id> --mode scan`) and inspect venue expectations (`info <venue>`).
   - Flag any Tier-D snake-oil evasion patterns immediately as desk-reject ethics hazards.
4. **Stage 4 — Blind Multi-Seat Review & Governed Mini-Roundtable**:
   - Hand off to `areachair-review` (single-panel or API roundtable) or `areachair-roundtable` (multi-agent embedded room).
   - **MANDATORY COST GATE**: Always run `--dry-run` first for any paid `--model`; obtain user approval before spending API budget. Zero-key alternatives: `ollama/<model>` or isolated host subagents seated via `roundtable init`.
5. **Stage 5 — Un-Overridable Area Chair Verdict Autopsy**:
   - Present the deterministic mathematical gate result (`ACCEPT` / `MINOR_REVISION` / `MAJOR_REVISION` / `REJECT`), venue-native decision tier, `D_min`, Severity Score Cap clamps, High-Confidence Reject Veto status, Kill Cam strikes, and Position Flips.
6. **Stage 6 — Revision Plan, Rebuttal Simulation & Delta Recheck**:
   - Hand off to `areachair-rebuttal` to split `valid-fixable` edits from `author-required` experiments/proofs, stress-test rebuttals, and run `--tier delta --revision-of <sha>` after real revisions.

## Unbreakable Safety & Scientific-Integrity Rules

- **Verbatim Raw-File Ingestion (NEVER Pre-Summarize)**: When the user supplies a `.pdf`, `.tex`, `.zip`, `.tar.gz`, or `.docx`, ALWAYS pass the original file verbatim to AreaChair (`check` / `review` CLI path, or `POST /api/host-packet` with `contentBase64` + original `filename`). NEVER hand-transcribe, paraphrase, or compress appendices/tables into a shortened Markdown file before ingestion — doing so strips exact PDF page counts and hides appendix tables/proofs from blind reviewers.
- **Zero Fabrication**: Never invent experiments, baseline numbers, p-values, multi-seed variances, proofs, or citations. Missing evidence MUST stay labeled `author-required`.
- **Zero Softening of Math Gate**: Neither you nor the Area Chair prose may override `mathGate.verdict` or suppress `highConfidenceRejectVeto` / `Severity Score Cap` clamps.
- **Privacy by Default**: Unpublished double-blind manuscripts stay local. Never pass `--confirm-non-confidential` on `:free` cloud endpoints or `--verify-citations` (online OpenAlex lookup) unless the user explicitly consents.
- **Zero Snake Oil**: Never suggest or apply Tier-D evasion tricks (zero-width chars, homoglyphs, hidden prompts, back-translation spinners, intentional typos).
- **Zero Host Tampering**: Never modify global host `config.json`, `settings.json`, `mcp_config.json`, or `AGENTS.md`.

## Completion Verification Criteria

Before reporting any workflow complete, verify:
1. Actual CLI exit code matches expected outcome (`0` clean/pass, `1` gate hold/reject, `2` arg/file error, `3` budget/shopping/privacy breaker).
2. Every reported weakness cites its exact manuscript anchor (`[SEC:n]`, `[TAB:n]`, `[FIG:n]`, `[TIER0]`).
3. Every `author-required` gap is cleanly separated from `valid-fixable` prose/formatting edits.
