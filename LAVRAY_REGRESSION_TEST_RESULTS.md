# LAVRAY Browser — Regression Test Results (Node 22 LTS)

- **Timestamp (UTC):** `2026-12-28T16:45:02Z`
- **Repository:** `/Users/mouuuryan/LAVRAY`
- **Branch:** `main`
- **HEAD:** `51e154c5dcad1a294d29613789e924b649ddd88c`
- **CLI Runtime:** Isolated official Node.js **`v22.24.0` LTS** / npm **`10.9.9`** (SHA-256 verified)
- **Electron Test Runtime:** Electron `42.11.18` (bundled Node **`v24.19.0`**, Chromium ARM64)
- **HAYA Evaluation Model:** `HAYA_EVAL_MODEL=haya-v2:latest` (`http://127.0.0.1:11434`, `task-7094`)

---

## 1. Suite Results

| Suite | Exact Command | Exit Code | Duration | Passed / Total | Skipped | Status |
|---|---|---:|---:|---:|---:|---|
| Typecheck | `npm run typecheck` | `0` | — | 3 tsconfigs | `0` | **`VERIFIED`** |
| Production Build | `npm run build` | `0` | `1.41s` (renderer) | main, preload, renderer, backend | `0` | **`VERIFIED`** |
| Unit Tests (incl. live HAYA acceptance & security regressions) | `HAYA_EVAL_MODEL=haya-v2:latest npm run test:unit` | `0` | `30.97s` (tests `50.31s`) | **`72/72` files · `332/332` tests** | `0` | **`VERIFIED`** |
| Integration Tests | `npm run test:integration` | `0` | `1.51s` | **`4/5` files · `19/20` tests** | **`1`** (`postgres-account.integration.test.ts`) | **`BLOCKED`** (PG) / **`VERIFIED`** (other 4 suites) |
| PostgreSQL Silent-Skip Negative Guard | `REQUIRE_POSTGRES=1 DATABASE_URL=""` | `1` | `167ms` | Threw explicit fail-loud error | `0` | **`VERIFIED`** |
| Live PostgreSQL 16 Integration | Not executed (`DOCKER:DOWN`, `NO_GH`) | — | — | `0/1` executed | `1` | **`BLOCKED`** |
| Electron GUI E2E | `npm run test:e2e` | `0` | `16s` | **`37/37` passed, `0` failed** | `0` | **`VERIFIED`** |
| Whitespace / Diff Hygiene | `git diff --check` | `0` | — | Clean | `0` | **`VERIFIED`** |

---

## 2. Recorded Scale & Live HAYA Benchmarks

- **Local Search 100k-history / 10k-bookmark benchmark (`tests/integration/production-audit-sync-scale.test.ts`):**
  `{"histCount":100000,"bmCount":10000,"histMs":1.8,"topMs":3.54,"bmMs":1.37,"omniMs":1.42}`
- **Live HAYA Acceptance (`tests/unit/haya-acceptance.test.ts`, `20/20` passed, `30,674ms`):**
  - `BT-01` navigate tool call: `15,201ms`
  - `BT-02` sensitive action confirmation: `1,682ms`
  - `BT-03` missing element fallback: `2,135ms`
  - `BT-04` honest navigation failure: `2,879ms`
  - `ST-01` cited factual query: `2,697ms`
  - `ST-02` insufficient evidence honesty: `987ms`
  - `ST-03` conflicting sources / contradictions: `4,915ms`

*Note:* Passing unit/E2E tests do not substitute for live PostgreSQL 16 execution, external real-world website benchmarks, or signed public distribution testing.
