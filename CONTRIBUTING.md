# Contributing to AreaChair

Thank you for helping make top-tier computer science peer review more transparent, rigorous, and accessible.

---

## Core Engineering Rules

Before opening a pull request, please verify that your changes respect AreaChair's mechanical invariants (all enforced automatically by `node scripts/public-scan.mjs`):

1. **Zero Runtime Dependencies**: Pure Node.js `>= 22.0.0` ESM (`.mjs`) with `"dependencies": {}`. No build step, no native addons, no external npm packages.
2. **100% Pure English**: All source code, YAML entries, documentation, SVG labels, tests, and Conventional Commit titles/bodies must be pure English (`0` CJK characters).
3. **UTF-8 (No BOM) & LF Line Endings**: All text files except `.cmd` scripts use LF (`\n`) endings without a UTF-8 BOM.
4. **Zero Delete APIs in Production Code**: Files under `bin/` and `src/` must never call `rm`, `rmSync`, `unlink`, `unlinkSync`, `rmdir`, or `rmdirSync`. Use `writeFileAtomicNoDelete` and `withFileLock` from `src/core/fs-safe.mjs`.
5. **Zero Shell Execution**: Never pass `shell: true` to `child_process` or construct `cmd /c` / `sh -c` command strings.
6. **Zero `innerHTML` in UI**: Files under `src/ui/` must construct DOM nodes safely (`textContent`, `createElement`) and keep strict CSP with zero `'unsafe-inline'`.
7. **Zero Personal Paths or Secrets**: Never commit personal home paths, usernames, email addresses, or API tokens.

---

## How to Add or Update a CS Venue

AreaChair models venues in a 3-layer YAML registry under `registry/`:

1. **Layer 1 — Publisher (`registry/publishers/*.yaml`)**: Shared template defaults, column counts, default blinding policy, and extension guidelines.
2. **Layer 2 — Subfield Soul (`registry/souls/*.yaml`)**: Shared community culture, storytelling beats, and matcher signals across the 9 CS subfields.
3. **Layer 3 — Venue Edition (`registry/venues/01-*.yaml` .. `09-*.yaml`)**: Exact edition metadata, official CFP/reviewer-guideline HTTPS URL, `verifiedAt` ISO date (`ttlDays: 180`), `hardGates`, **authentic venue-specific `reviewForm`** (must be unique — never copy-paste another venue's form), and `communityCulture` (`unwrittenNorms`, `fatalRejectionTriggers`, `championTriggers`, `storytellingArc`).

After editing any YAML file, verify integrity:

```bash
node scripts/verify-registry.mjs
node --test test/registry-matcher-diff.test.mjs
```

---

## Running the Full Verification Suite

Run all four CI gates locally before submitting a PR:

```bash
node scripts/public-scan.mjs
node scripts/verify-registry.mjs
node scripts/verify-contracts.mjs
node --test test/*.test.mjs
node bin/areachair.mjs demo --case ml-iclr --json
```

All four commands must exit with status `0`.

---

## Commit Convention

Use English [Conventional Commits](https://www.conventionalcommits.org/):

- `feat(registry): add SIGMETRICS venue form and provenance`
- `fix(statcheck): tighten two-tailed rounding tolerance for F-tests`
- `test(roundtable): add negative control for forged nonce breakout`
- `docs(methodology): clarify pre-2023 corpus date bounds`
