# LAVRAY Test Qualification

- **Date:** `2027-01-02`
- **Runtime:** Node.js `v22.24.0` LTS | npm `10.9.9` | Electron `42.11.18` | macOS Apple Silicon M4 (16 GiB RAM)

| Suite / Check | Status | Exact Output |
| --- | --- | --- |
| `npm audit` (full) | **PASS** | `{"info":0,"low":0,"moderate":0,"high":0,"critical":0,"total":0}` |
| `npm audit --omit=dev` (production) | **PASS** | `{"info":0,"low":0,"moderate":0,"high":0,"critical":0,"total":0}` |
| `npm run typecheck` | **PASS** | Exit 0 |
| `npm run build` | **PASS** | Exit 0 (`vite build` `1.31s`, `1,631` modules) |
| `git diff --check` | **PASS** | Clean |
| `HAYA_EVAL_MODEL=haya-v2:latest npm run test:unit` (full sequential) | **PASS (after fix)** | **78/78 files, 387/387 tests passed** (incl. 7 live `haya-v2:latest` checks). Initial run flagged 1 unhandled rejection from `work.finally()` cleanup in `FastFetchEngine.fetch()`; fixed via `work.then(cleanup, cleanup)` and verified **3/3 files, 19/19 tests, 0 errors** in `348ms`. |
| `npm run test:integration` (sequential) | **PASS (partial)** | **4 passed \| 1 skipped (5)** files; **19 passed \| 1 skipped (20)** tests (`1.67s`; `SCALE_BENCHMARK`: `histMs: 2.19, topMs: 3.90, bmMs: 1.46, omniMs: 1.62`; `postgres-account.integration.test.ts` skipped due to Docker down). |
| Live external `claude`/`codex` CLI → MCP | **NOT TESTED** | CLIs not installed on host |
| PostgreSQL 16 live integration | **BLOCKED** | Docker unavailable |
