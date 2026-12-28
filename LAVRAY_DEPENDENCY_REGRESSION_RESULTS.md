# LAVRAY Browser — Post-Remediation Regression Results

- **Timestamp (UTC):** `2026-12-28T17:48:38Z`
- **Repository:** `/Users/mouuuryan/LAVRAY`
- **Branch:** `main`
- **HEAD:** `1e164c6ff421e4c4e45a0db01c9d7dfed69a2a3b`
- **Runtime:** Isolated Node.js **`v22.24.0` LTS** / npm **`10.9.9`** + Electron `42.11.18` (Node `v24.19.0`)
- **HAYA Evaluation Model:** `HAYA_EVAL_MODEL=haya-v2:latest`

---

## 1. Full Verification Matrix

| Check | Exit Code | Result | Status |
|---|---:|---|---|
| Real clean `npm ci` in isolated scratch (`Node v22.24.0`) | `0` | `added 483 packages in 2s` · `npm ls` clean · `npm audit` **`0` total** | **`FIXED`** |
| `npm audit --json` (`npm 10.9.9` & `npm 11.9.0`) | `0` | **`0` critical, `0` high, `0` moderate, `0` low, `0` total** | **`FIXED`** |
| `npm audit --json --omit=dev` (`npm 10.9.9` & `npm 11.9.0`) | `0` | **`0` critical, `0` high, `0` moderate, `0` low, `0` total** | **`FIXED`** |
| `npm run typecheck` | `0` | 0 TypeScript errors across 3 tsconfigs | **`FIXED`** |
| `npm run build` | `0` | Renderer built in `1.41s` + main/preload/backend | **`FIXED`** |
| `HAYA_EVAL_MODEL=haya-v2:latest npm run test:unit` | `0` | **`72/72` files · `334/334` tests · `0` skipped** (`61.25s`; includes new `htmlparser2@12`/Unicode/SVG/tag-flood & Linux mock PF tests) | **`FIXED`** |
| `npm run test:integration` | `0` | **`4/5` files · `19/20` tests · `1` skipped** (`postgres-account.integration.test.ts`); `SCALE_BENCHMARK`: `histMs: 1.81, topMs: 3.64, bmMs: 1.39, omniMs: 1.45` | **`BLOCKED`** (PG) |
| `npm run test:e2e` | `0` | **`37/37` passed, `0` failed** (`15s`) | **`FIXED`** |
| `./node_modules/.bin/electron-builder --dir` | `0` | **`340M`** app · **`33M`** (`34,773,014` B) `app.asar` · **`3,628`** entries (`-907 KB`, `-86` entries vs prior) · `nestedDomutils: false` · `0` `dist/e2e`, `0` `*.map`, `0` runners, `0` secrets, `0` dev deps · only `darwin-arm64.node` (`1.9M`) | **`FIXED`** |
| Packaged SQLite/WAL/FTS5/`htmlparser2@12`/`domutils@4`/`linkedom`/`lucide-react` | `0` | `PACKAGED_ZEROVULN_RUNTIME_PASS` (`electronNode: '24.19.0', arch: 'arm64', walMode: 'wal', htmlparser2: '12.0.0', domutils: '4.1.2'`) | **`FIXED`** |
| Packaged GUI launch + IPC preload + clean `SIGTERM` shutdown (`--remote-debugging-port=9239`) | `0` | `PACKAGED_ZEROVULN_SMOKE_IPC_PASS { targets: 2, hasLavrayBridge: true, exited: { code: 0, sig: null } }` | **`FIXED`** |
| `git diff --check` | `0` | Clean (no whitespace errors) | **`FIXED`** |
| Windows / Linux / macOS x64 packaging & `node-gyp@13` C++ source compile | — | Not executed on this ARM64 host | **`NOT TESTED`** |
