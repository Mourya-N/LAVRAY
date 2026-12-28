# LAVRAY Browser — Final Release Baseline

- **Timestamp (UTC):** `2026-12-28T15:46:32Z`
- **Repository:** `/Users/mouuuryan/LAVRAY`
- **Branch:** `main`
- **Actual Starting / Ending HEAD:** `87efb4d503f6d22eb44b7254a24940a8c571217b` *(uncommitted deliverables only; no commits, pushes, tags, or releases created).*
- **Verification Runtime:** Node `v25.6.1` / npm `11.9.0` (`/opt/homebrew/bin`) + Electron `42.11.18` bundled Node `v24.19.0`
- **Active Processes Preserved:** `ollama serve` (`task-7094`) and `LAVRAY Browser` (`task-7775`)

---

## 1. Readiness Verdicts

| Tier | Verdict | Summary |
|---|---|---|
| **Local development readiness** | **`PASS`** | Typecheck, build, `72/72` unit (`332/332`), `4/5` integration (`19/20`), and `37/37` Electron GUI E2E all pass under compatible Node `v25.6.1` / npm `11.9.0` with zero `EBADENGINE` warnings. |
| **Controlled local beta readiness** | **`PASS`** | Freshly rebuilt ARM64 bundle (`341M` app, `34M` `app.asar`, `3,714` entries, `0` `.map`, `0` `dist/e2e`, `1` `darwin-arm64.node`) passes isolated GUI smoke test and packaged SQLite/runtime tests. Unsigned ad-hoc build with documented caveats. |
| **Public release readiness** | **`BLOCKED`** | Blocked strictly by external/release-engineering gates listed in Section 3 below. |

---

## 2. Verified Baseline Summary

| Gate | Result | Status |
|---|---|---|
| `npm run typecheck` (`Node v25.6.1`) | Exit `0` | **`Verified`** |
| `npm run build` (`Node v25.6.1`) | Exit `0` (`1.25s` renderer) | **`Verified`** |
| `HAYA_EVAL_MODEL=haya-v2:latest npm run test:unit` | Exit `0` — `72/72` files, `332/332` tests, `0` skipped (`29.81s`) | **`Verified`** |
| `npm run test:integration` | Exit `0` — `4 passed \| 1 skipped (5)`, `19/20` tests (`1.73s`); `SCALE_BENCHMARK`: `histMs: 1.94, topMs: 3.78, bmMs: 1.43, omniMs: 1.55` | **`Verified`** (PG skipped) |
| `npm run test:e2e` | Exit `0` — `37/37 PASSED, 0 FAILED` (`16s`) | **`Verified`** |
| `npm ci --dry-run` (`Node v25.6.1` / `npm 11.9.0`) | Exit `0` — `up to date in 187ms` | **`Verified`** |
| Rebuilt ARM64 `.app` (`2026-12-28T15:46:32Z`) | `341M` app, `34M` (`35,680,159` B) `app.asar`, `3,714` entries, `0` `dist/e2e`, `0` `*.map`, `0` runners, `0` secrets, `0` dev deps, `1` `darwin-arm64.node` (`1.9M`); deterministic match vs Node 20 build | **`Verified`** |
| Packaged SQLite + runtime (`Node v24.19.0`, `arm64`) | `PACKAGED_SQLITE_AND_RUNTIME_PASS` | **`Verified`** |
| Packaged GUI smoke test (`--remote-debugging-port=9236`) | `PACKAGED_SMOKE_PASS` | **`Verified`** |
| `cross-spawn` (`7.0.6 → 7.1.2`) & `tar` (`7.5.23 → 7.5.24`) | `0` critical advisories; `PH3C` closed | **`Fixed`** |
| `REQUIRE_POSTGRES=1 DATABASE_URL=""` guard | Throws explicit error, exit `1` | **`Fixed`** |
| Node `22.x` LTS exact local parity | Only `v20.19.6` (`nvm`) and `v25.6.1` (Homebrew) installed | **`Not tested`** |
| `DEP-01` (`linkedom@0.18.15` / `htmlparser2@10.1.0` / `domutils@3.2.2`) | 2 MB cap + O(n) guard + `sanitizeReaderHtml()` | **`Mitigated`** |
| `DEP-02` (`tar` 22 advisories, `minimatch`, `semver`, `electron-builder` chain) | Build/dev only; absent from `app.asar` | **`Open`** |

---

## 3. Exact Remaining External Release Gates

1. **Apple Developer ID signing, notarization, stapling & Gatekeeper (`Blocked`)** — `0 valid identities found`; `spctl -a -vv` fails on ad-hoc bundle.
2. **Signed auto-update & rollback pipeline (`Blocked`)** — no `autoUpdater` / `electron-updater` implemented yet.
3. **Live PostgreSQL 16 integration verification (`Blocked`)** — `DOCKER:DOWN` locally; `NO_GH` prevents inspecting remote GitHub Actions CI run logs for `verify-and-postgres`.
4. **Live WireGuard tunnel & privileged macOS PF kernel enforcement (`Blocked`)** — no live `.conf` endpoint supplied; `SUDO_NOPASS:NO`.
5. **Upstream dependency advisories (`Mitigated` / `Open`)** — `DEP-01` (`linkedom` → `htmlparser2` → `domutils`) and `DEP-02` (`tar` v8, `minimatch` v11, `semver` `>=7.8.6` under `electron-builder` / `node-gyp`).
