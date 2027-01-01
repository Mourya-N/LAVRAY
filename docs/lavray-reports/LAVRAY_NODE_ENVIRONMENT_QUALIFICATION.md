# LAVRAY Browser — Node.js Environment Qualification

- **Timestamp (UTC):** `2026-12-28T15:46:32Z`
- **Repository:** `/Users/mouuuryan/LAVRAY`
- **Declared Engine (`package.json`):** `"engines": { "node": ">=22.12.0" }`
- **CI Runtime (`.github/workflows/ci.yml`):** `actions/setup-node@v4` with `node-version: '22'`
- **Repository Version Dotfiles:** None present (`NO_NODE_VERSION_DOTFILES`: no `.nvmrc`, `.node-version`, or Volta config).

---

## 1. Installed Runtimes Discovered (No System Config Modified)

| Location | Node Version | npm Version | Satisfies `>=22.12.0`? | Notes |
|---|---|---|---|---|
| `/Users/mouuuryan/.nvm/versions/node/v20.19.6/bin/node` *(default shell `PATH`)* | `v20.19.6` | `10.8.2` | **No** (`EBADENGINE` warnings) | Default shell binary from prior turns |
| `/opt/homebrew/bin/node` *(Homebrew; also linked at `/opt/homebrew/opt/node@24`)* | **`v25.6.1`** | **`11.9.0`** | **Yes** | Used for all verification runs below via per-command `PATH="/opt/homebrew/bin:$PATH"` |
| Electron `42.11.18` bundled runtime | **`v24.19.0`** | N/A | **Yes** | Executes all `test:unit`, `test:integration`, `test:e2e`, and packaged runtime code |
| Node `22.x` LTS | *Not installed locally* | — | — | CI targets `22`; local Node `22` alignment is **`Not tested`** |

No global `nvm` default, Homebrew link, or shell profile was modified.

---

## 2. Verification Results Under Compatible Node `v25.6.1` / npm `11.9.0`

| Command (`PATH="/opt/homebrew/bin:$PATH"`) | Exit Code | Result | `EBADENGINE` Warnings? |
|---|---:|---|---|
| `node -v && npm -v` | `0` | `v25.6.1` / `11.9.0` | None |
| `npm ls cross-spawn tar --all` | `0` | `cross-spawn@7.1.2`, `tar@7.5.24` (deduped) | None |
| `npm ci --dry-run --no-audit --no-fund` | `0` | `up to date in 187ms` | None |
| `REQUIRE_POSTGRES=1 DATABASE_URL=""` guard test | `1` | Explicit fail-loud error (expected) | None |
| `npm run typecheck` | `0` | 0 TypeScript errors | None |
| `npm run build` | `0` | Renderer built in `1.25s` + main/preload/backend | None |
| `HAYA_EVAL_MODEL=haya-v2:latest npm run test:unit` | `0` | `72/72` files, `332/332` tests, `0` skipped (`29.81s`) | None |
| `npm run test:integration` | `0` | `4 passed \| 1 skipped (5)` files, `19/20` tests (`1.73s`); `SCALE_BENCHMARK`: `histMs: 1.94, topMs: 3.78, bmMs: 1.43, omniMs: 1.55` | None |
| `npm run test:e2e` | `0` | `37/37 PASSED, 0 FAILED` (`16s`) | None |
| `./node_modules/.bin/electron-builder --dir` | `0` | Byte-for-byte identical `app.asar`: `35,680,159` bytes, `3,714` entries, `darwin-arm64.node` only | None |
| Packaged SQLite / runtime check | `0` | `PACKAGED_SQLITE_AND_RUNTIME_PASS` (`node: 24.19.0, arch: arm64`) | None |
| Packaged GUI launch smoke test | `0` | `PACKAGED_SMOKE_PASS` (`--remote-debugging-port=9236`) | None |

---

## 3. Notable Environment Difference Found (`npm 11.9.0` vs `npm 10.8.2`)

Running `npm audit --json` under `npm 11.9.0` revealed a severity propagation difference compared to `npm 10.8.2`:
- **`npm 10.8.2`:** `0` critical, `4` high, `7` moderate (`11` total) — did not propagate `tar` up `effects`.
- **`npm 11.9.0`:** **`0` critical, `6` high, `6` moderate (`12` total)** — propagates `tar`'s `high` severity up `effects: ["app-builder-lib", "node-gyp"]`.
- **Underlying advisories are identical** (`0` `cross-spawn`, `22` `tar`, `6` `domutils`, `2` `minimatch`, `1` `semver`).

---

## 4. Alignment Status & Recommendation

- **Compatible runtime verified (`>=22.12.0`):** **`Verified`** (Node `v25.6.1` / npm `11.9.0` + Electron Node `v24.19.0`, zero `EBADENGINE` warnings).
- **Exact Node `22.x` LTS parity with CI:** **`Not tested`** locally because Node `22` is not installed on this Mac (only `v20.19.6` in `nvm` and `v25.6.1` in Homebrew). Optionally install Node `22` LTS via `nvm install 22` and add `.nvmrc` when desired for exact CI/local parity.
