# Security & Local Privacy Policy

**AreaChair** is designed for researchers working on unpublished, confidential, double-blind manuscripts. Security and local privacy are enforced mechanically rather than left to documentation promises.

---

## Threat Model & Built-In Defenses

### 1. Local-First Confidentiality
- **Zero Telemetry & Zero Hidden Network Calls**: `$0` commands (`demo`, `match`, `check`, `deai`, `diff`, `list`, `info`, `doctor`, `roundtable`, `mcp`, `studio`) operate 100% locally without contacting external servers.
- **Explicit Opt-In for Online Features**: Online citation verification requires `--verify-citations`. Paid LLM review calls require explicit `--model` and API environment variables.
- **Confidentiality Gate on Free Cloud Endpoints**: Any `:free` cloud endpoint (such as OpenRouter free-tier models that may log prompts) exits immediately with exit code `3` (`PRIVACY_CONFIRM_REQUIRED`) unless the user explicitly passes `--confirm-non-confidential`.
- **Credential Redaction**: `src/core/redact.mjs` scrubs 20+ credential and token formats (OpenAI, Anthropic, Google, OpenRouter, GitHub, AWS, Slack, JWTs, private key blocks, bearer headers) before writing ledgers, room events, or HTML exports.

### 2. Archive & Filesystem Hardening (`src/core/ingest.mjs`, `src/core/path-safety.mjs`)
- **In-Memory Archive Parsing**: `.zip` and `.tar.gz` manuscripts are unpacked strictly in memory without writing untrusted archive entries to disk.
- **Archive Attack Guards**: Rejects Zip-Slip / Tar-Slip (`..`, absolute paths, symlinks/hardlinks), overlapping `localHeaderOffset` ZIP bombs, excessive entry counts (`> 2,000`), and decompression bombs (`4 MiB` per entry / `20 MiB` cumulative `maxOutputLength` cap).
- **Cross-Platform Path Safety**: Blocks null bytes, ASCII control chars, UNC/device prefixes (`\\.\`, `\\?\`, `//`), drive-relative paths (`C:foo`), NTFS Alternate Data Streams (`:`), Windows reserved device names (`CON`, `PRN`, `AUX`, `NUL`, `COM1..9`, `LPT1..9`), trailing dots/spaces, dangling or escaping symlinks/junctions (`lstatSync` + `realpathSync.native`), and Windows MSIX virtualized `%LOCALAPPDATA%` roundtable directories.
- **Zero Delete APIs & Zero Shell Execution**: Production code under `bin/` and `src/` never calls file-deletion APIs (`rm`/`unlink`/`rmdir`) and never spawns a shell (`shell: false, windowsHide: true`).

### 3. Prompt-Injection & Multi-Agent Isolation (`src/council/`, `src/roundtable/`)
- **SHA-256 Untrusted Dossier Envelopes**: Manuscript text is sanitized against delimiter forgery and enclosed in `<<<DOSSIER <hash16> BEGIN/END>>>`.
- **Paired-Nonce Peer Envelopes**: Cross-examination peer turns are sanitized against tag forgery and wrapped in per-call `[ROOM:<nonce>:msg ... authority=none]` fences.
- **Server-Bound MCP Identity & Phase**: `areachair_room` binds `seatId` from CLI argv and reads authoritative phase from `events.jsonl` under a kernel `openSync('wx')` lock. Client attempts to spoof `seatId`, override `phase`, or read peer ballots during blind rounds (`r1_blind`, `r3_rescore`) are mechanically rejected or masked.
- **Un-Overridable Math Gate**: The Area Chair prose synthesizer cannot override or contradict `mathGate.verdict`.

### 4. Loopback Editorial Studio Hardening (`src/studio/`, `src/ui/`)
- **Strict Loopback Binding**: HTTP/SSE binds exclusively to `127.0.0.1` (never `0.0.0.0`).
- **DNS-Rebinding & CSRF Protection**: Validates exact `Host` (bound `127.0.0.1:<port>`), `Origin`, `Sec-Fetch-Site`, and request body limits (`413` on oversized payloads), requiring an ephemeral `#fragment` bearer token for mutating endpoints.
- **XSS-Resistant UI**: Strict CSP (`script-src 'self'; style-src 'self'`, zero `'unsafe-inline'`), zero `innerHTML` / `outerHTML` / `insertAdjacentHTML` / `document.write`, bounded depth-16 Markdown parser, and strict URL scheme allowlisting.

---

## Reporting a Vulnerability

If you discover a security bug (archive bypass, path escape, XSS, DNS-rebinding bypass, MCP isolation flaw, or secret leak):

1. **Do not** open a public issue with exploit details for unpatched high-severity flaws.
2. Open a GitHub Security Advisory (Private Vulnerability Reporting) on the repository with reproduction steps, affected Node.js version, and OS.
3. Include a minimal negative-control test case if possible. Confirmed fixes will always ship with a permanent regression test in `test/` and an update to `scripts/public-scan.mjs` where applicable.
