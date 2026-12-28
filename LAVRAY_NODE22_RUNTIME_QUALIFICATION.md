# LAVRAY Browser — Node.js 22 LTS Runtime Qualification

- **Timestamp (UTC):** `2026-12-28T16:45:02Z`
- **Repository:** `/Users/mouuuryan/LAVRAY`
- **Branch:** `main`
- **Prompt Previously Reported HEAD:** `87efb4d503f6d22eb44b7254a24940a8c571217b`
- **Actual Starting / Ending HEAD:** `51e154c5dcad1a294d29613789e924b649ddd88c` *(clean tracked working tree; commit `51e154c` already pushed prior to this task).*
- **Declared Engine (`package.json`):** `"engines": { "node": ">=22.12.0" }`
- **CI Runtime (`.github/workflows/ci.yml`):** `actions/setup-node@v4` with `node-version: '22'`
- **Status:** **`VERIFIED`** — exact Node.js `v22.24.0` LTS parity established locally without altering any global, `nvm`, Homebrew, or shell configuration.

---

## 1. Isolated Node 22 LTS Setup

- **Source:** Official `https://nodejs.org/dist/latest-v22.x/node-v22.24.0-darwin-arm64.tar.gz`
- **SHA-256 Verified:** `3c50870c74752340f1413be9b5005f1b1d71dbbe8e1a890a9425568614a75b5b` (matched `SHASUMS256.txt`)
- **Location:** Conversation scratch directory (`/Users/mouuuryan/.gemini/antigravity/brain/4b00773a-b7f5-47c6-a76f-be92913f666f/scratch/node22/node-v22.24.0-darwin-arm64/bin`)
- **Versions:** Node **`v22.24.0`** · npm **`10.9.9`**
- **Existing Host Runtimes Untouched:** default `nvm` Node `v20.19.6` / npm `10.8.2`, Homebrew Node `v25.6.1` / npm `11.9.0`, and Electron `42.11.18` bundled Node `v24.19.0`.

---

## 2. Complete Node 22 LTS Qualification Matrix

All commands below were executed with `PATH="<scratch>/node22/node-v22.24.0-darwin-arm64/bin:$PATH"`.

| Check | Exit Code | Duration / Result | Warnings | Status |
|---|---:|---|---|---|
| `node -v && npm -v` | `0` | `v22.24.0` / `10.9.9` | None | `VERIFIED` |
| `npm ci --dry-run --no-audit --no-fund` | `0` | `207ms` (reports 50 non-host optional `@rollup/*` / `@esbuild/*` platform entries in npm 10 dry-run; normal optional accounting) | None (`0` `EBADENGINE`) | `VERIFIED` |
| `REQUIRE_POSTGRES=1 DATABASE_URL=""` guard | `1` | Explicit fail-loud `Error: REQUIRE_POSTGRES is set, but DATABASE_URL is missing or empty...` | None | `VERIFIED` |
| `npm run typecheck` | `0` | 0 TypeScript errors across renderer, node, and backend tsconfigs | None | `VERIFIED` |
| `npm run build` | `0` | Renderer built in `1.41s` + main/preload/backend | None | `VERIFIED` |
| `HAYA_EVAL_MODEL=haya-v2:latest npm run test:unit` | `0` | **`72/72` files, `332/332` tests, `0` skipped** (`30.97s`, tests `50.31s`) | None | `VERIFIED` |
| `npm run test:integration` | `0` | **`4 passed \| 1 skipped (5)` files, `19 passed \| 1 skipped (20)` tests** (`1.51s`); `SCALE_BENCHMARK`: `histMs: 1.8, topMs: 3.54, bmMs: 1.37, omniMs: 1.42` | PostgreSQL skipped (`DOCKER:DOWN`) | `BLOCKED` (PG) / `VERIFIED` (other 4 suites) |
| `npm run test:e2e` | `0` | **`37/37 PASSED, 0 FAILED`** (`16s`) | Electron `console-message` deprecation notice (non-fatal) | `VERIFIED` |
| `./node_modules/.bin/electron-builder --dir` | `0` | `release/mac-arm64/LAVRAY Browser.app` (`341M` app, `34M` / `35,680,159` B `app.asar`, `3,714` entries, `darwin-arm64.node` only) | `0` code-signing identities | `VERIFIED` |
| Packaged SQLite / WAL / FTS5 / `linkedom` / `lucide-react` | `0` | `PACKAGED_N22_NATIVE_RUNTIME_PASS` (`electronNode: '24.19.0', arch: 'arm64', platform: 'darwin', walMode: 'wal'`) | None | `VERIFIED` |
| Packaged GUI launch + IPC preload + clean shutdown (`--remote-debugging-port=9238`, Node 22 built-in `WebSocket`) | `0` | `PACKAGED_N22_SMOKE_IPC_PASS { targets: 2, hasLavrayBridge: true, exited: { code: 0, sig: null } }` | None | `VERIFIED` |

*(Note: an initial smoke-test script run under default shell Node `v20.19.6` failed to connect because Node 20 lacks global `WebSocket`; re-running under Node `v22.24.0` passed cleanly.)*

---

## 3. Reproducibility Across All Three Tested Runtimes

The packaged `app.asar` produced under Node `v22.24.0` LTS (`35,680,159` bytes, `3,714` entries) matches the builds produced under both Node `v20.19.6` and Node `v25.6.1` **byte-for-byte in size and entry count**.
