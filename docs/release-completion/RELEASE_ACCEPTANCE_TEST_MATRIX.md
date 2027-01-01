# Release Acceptance Test Matrix

- **Evaluated Commit:** `e2f3946d346903463233c58de8b1897a32b9b3ea` (`main`) + local additions (`src/main/updater/secure-updater.ts`, `tests/unit/secure-updater.test.ts`, `tests/unit/sqlite-backup-recovery.test.ts`)
- **Node.js:** `v22.24.0` LTS | **Electron:** `42.11.18`

| Category | Check / Suite | Result | Details |
| --- | --- | --- | --- |
| Build | `npm run typecheck` | PASS | Exit 0 (app, node, backend tsconfigs) |
| Build | `npm run build` | PASS | Exit 0 (`vite build` 1.26s) |
| Security | `npm audit --omit=dev` | PASS | `0` vulnerabilities |
| Security | `npm audit` (full) | WARN | `1` dev-only high: `js-yaml@4.3.2` (`GHSA-2xrw-5p2q-h55j`) |
| Unit + Live HAYA | `HAYA_EVAL_MODEL=haya-v2:latest npm run test:unit` | PASS | **74/74 files, 357/357 tests** (`0` skipped, `36.92s`) |
| Auto-Updater | `tests/unit/secure-updater.test.ts` | PASS | **19/19 scenarios** (Ed25519, SHA-512, SSRF, resume, rollback) |
| Backup & Recovery | `tests/unit/sqlite-backup-recovery.test.ts` | PASS | **4/4 scenarios** (WAL `.backup()`, FTS5, corruption restore, FK) |
| Native Compilation | `node-gyp@13.2.0` rebuild of `better-sqlite3` | PASS | Real C++ compile (`Apple clang 21.0.0`, `Python 3.15.2`) |
| Integration | `npm run test:integration` | PASS (partial) | **4 passed, 1 skipped (5)**; **19 passed, 1 skipped (20)** (`postgres-account.integration.test.ts` skipped) |
| Scale Benchmark | 100k history / 10k bookmarks | PASS | `histMs: 2.06`, `topMs: 4.06`, `bmMs: 1.50`, `omniMs: 1.64` |
| GUI E2E | `npm run test:e2e` | NOT RE-RUN THIS PASS | Prior baseline `37/37` passed on `b966d1e` |
| PostgreSQL 16 CI | `postgres-account.integration.test.ts` | BLOCKED | `DOCKER:DOWN`, `NO_GH` |
| macOS Signing | `codesign` / `notarytool` / `spctl` | BLOCKED | `0 valid identities found` |
| Update Hosting | Production HTTPS CDN + Ed25519 keys | BLOCKED | Not provisioned |
| Cross-Platform | Intel x64 / Windows / Linux runtime | NOT TESTED | Only macOS ARM64 host present |
| Live VPN / PF | WireGuard tunnel + kernel PF | BLOCKED | No endpoint `.conf`; `SUDO_NOPASS:NO` |
