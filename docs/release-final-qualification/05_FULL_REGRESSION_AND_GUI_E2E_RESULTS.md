# 05 — Full Regression and GUI E2E Results

- **Candidate:** `7b4b637` + local Track A/B changes
- **Environment:** Node `v22.24.0` LTS | npm `10.9.9` | Electron `42.11.18` | macOS ARM64 (M4, 16 GiB) | `HAYA_EVAL_MODEL=haya-v2:latest`

| Suite | Command | Result | Duration | Notes |
| --- | --- | --- | --- | --- |
| Clean Install | `npm ci --ignore-scripts` (scratch) | **PASS** | — | `CLEAN_NPM_CI:PASS` |
| Typecheck | `npm run typecheck` | **PASS** | — | Exit 0 (`tsc`, `tsconfig.node.json`, `tsconfig.backend.json`) |
| Production Build | `npm run build` | **PASS** | `1.28s` Vite | Exit 0 (main, preload, renderer, backend) |
| Unit + Live HAYA | `HAYA_EVAL_MODEL=haya-v2:latest npm run test:unit` | **PASS** | `36.75s` | **74/74 files, 360/360 tests, 0 skipped** (incl. 7 live `haya-v2:latest` tests, 22 updater tests, 4 SQLite backup tests) |
| Integration | `npm run test:integration` | **PASS (partial)** | `9.61s` | **4 passed \| 1 skipped (5)** files; **19 passed \| 1 skipped (20)** tests (`postgres-account.integration.test.ts` skipped) |
| Scale Benchmark | `production-audit-sync-scale.test.ts` | **PASS** | — | 100k history / 10k bookmarks: `histMs: 2.18, topMs: 4.69, bmMs: 2.06, omniMs: 3.00` |
| Electron GUI E2E | `npm run test:e2e` | **PASS** | `24s` | **`37/37 PASSED, 0 FAILED`** (UI, 20 CDP cases, Agent E2E 1-2, SEC 1-5, UI Search, AdBlock, DevTools, UI-HAYA-SUITE, VPN, Search BG, Fullscreen, Themes, Widgets, Profile/Groups/Extensions) |
| Diff Hygiene | `git diff --check` | **PASS** | — | Zero whitespace/conflict issues |

## Live Model Acceptance Timing (`haya-v2:latest`)
- `BT-01` (navigate): `19.64s` | `BT-02` (confirmation): `1.64s` | `BT-03` (fallback): `2.74s` | `BT-04` (honest failure): `2.99s`
- `ST-01` (citation): `2.59s` | `ST-02` (insufficient evidence): `1.06s` | `ST-03` (contradictions): `5.54s`
