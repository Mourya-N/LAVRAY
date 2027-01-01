# LAVRAY Browser — Dependency Security Remediation Results

- **Timestamp (UTC):** `2026-12-28T17:48:38Z`
- **Repository:** `/Users/mouuuryan/LAVRAY`
- **Branch:** `main`
- **Starting / Ending HEAD:** `1e164c6ff421e4c4e45a0db01c9d7dfed69a2a3b` *(all changes remain uncommitted).*
- **Node / npm Qualification Runtime:** Node.js **`v22.24.0` LTS** / npm **`10.9.9`** (also cross-verified with Homebrew npm **`11.9.0`**).

---

## 1. Before / After Audit Comparison

| Metric | Before (`1e164c6`, `npm 11.9.0`) | After (`npm 10.9.9` & `npm 11.9.0`) | Status |
|---|---:|---:|---|
| Production audit nodes (`--omit=dev`) | `3` (`65` prod deps) | **`0`** (`60` prod deps) | **`FIXED`** |
| Production unique GHSAs | **`6`** (`2` high, `4` mod) | **`0`** | **`FIXED`** |
| Full-tree audit nodes | `12` (`546` total deps) | **`0`** (`533` total deps) | **`FIXED`** |
| Full-tree unique GHSAs | **`31`** (`0` crit, `23` high, `8` mod) | **`0`** | **`FIXED`** |
| `npm ls --all` (`npm 10.9.9` & `npm 11.9.0`) | exit `0` | exit **`0`** (zero `ELSPROBLEMS`, zero `invalid`) | **`FIXED`** |
| Clean `npm ci` in isolated scratch (`Node v22.24.0`) | not run on new lockfile | exit **`0`**, `added 483 packages in 2s`, **`0` vulns** | **`FIXED`** |

---

## 2. Exact `overrides` Applied (`package.json`)

```json
"overrides": {
  "cross-spawn": "^7.1.2",
  "tar": "^8.2.3",
  "htmlparser2": "^12.0.0",
  "node-gyp": "^13.2.0",
  "minimatch@9": "^11.0.28",
  "minimatch@10": "^11.0.28",
  "semver@7.7": "^7.8.6"
}
```

### Version Changes Verified in Installed Tree & `app.asar`

| Package | Before | After | Scope | Unique GHSAs Eliminated | Status |
|---|---|---|---|---:|---|
| `htmlparser2` *(under `linkedom@0.18.15`)* | `10.1.0` | **`12.0.0`** | **Production** (in `app.asar`) | transitive chain | **`FIXED`** |
| `domutils` *(nested under `htmlparser2`)* | `3.2.2` | **`4.1.2` deduped** (`nested: false`) | **Production** (in `app.asar`) | **`6`** (`GHSA-42h4-gpjh-8xhf`, `GHSA-67qx-9g9r-35qr`, `GHSA-5pwf-qwq7-cwxj`, `GHSA-f3vc-4w2g-4762`, `GHSA-pvqx-4ghw-x6gp`, `GHSA-qx47-vpjg-465w`) | **`FIXED`** |
| `tar` | `7.5.24` | **`8.2.3`** | Build/dev only | **`22`** (all `<8.0.0` / `<8.0.2` advisories) | **`FIXED`** |
| `node-gyp` | `12.4.0` | **`13.2.0`** | Build/dev only | pairs natively with `tar@^8.0.2` | **`FIXED`** |
| `minimatch` (`app-builder-lib`, `@electron/universal`) | `10.2.6`, `9.0.9` | **`11.0.28` deduped** (`3.1.5` & `5.1.9` untouched) | Build/dev only | **`2`** (`GHSA-c859-jr93-m5j4`, `GHSA-g3hv-75wg-m249`) | **`FIXED`** |
| `semver` (`app-builder-lib`) | `7.7.4` | **`7.8.6` deduped** (`6.3.2` & `5.7.3` untouched) | Build/dev only | **`1`** (`GHSA-rfgr-cjwv-66j6`) | **`FIXED`** |
| `cross-spawn` *(from `87efb4d`, reconfirmed)* | `7.1.2` | **`7.1.2`** | Build/dev only | `0` remaining (3 previously closed) | **`FIXED`** |

---

## 3. Compatibility Problems Caught & Resolved During Engineering

1. **`node-gyp@12.4.0` incompatible with `tar@8.2.3`:** Scratch API test proved `tar@8`'s `tar.extract()` returns a `Promise` (not a `Writable` stream) when called without `file`, causing `pipeline(..., tar.extract(...))` in `node-gyp@12.4.0` to throw `TypeError [ERR_MISSING_ARGS]`. Resolved by pairing `"tar": "^8.2.3"` with `"node-gyp": "^13.2.0"` (which natively requires `"tar": "^8.0.2"`).
2. **Over-broad scoped override on `app-builder-lib`:** An initial `"app-builder-lib": { "semver": "^7.8.6" }` override erroneously matched `@electron/get`'s `semver@6.3.2` and `tiny-async-pool`'s `semver@5.7.3`, and `"app-builder-lib": { "minimatch": "^11.0.28" }` matched `glob@7`'s `3.1.5`. Replaced with version-scoped `"semver@7.7": "^7.8.6"`, `"minimatch@9": "^11.0.28"`, and `"minimatch@10": "^11.0.28"`.
3. **Stale locked nested `semver@7.7.4`:** Removed the stale `node_modules/app-builder-lib/node_modules/semver` entry from `package-lock.json` and confirmed clean resolution via both `npm install`, `npm ls --all`, and a real clean `npm ci` in scratch.

---

## 4. Residual Risks & Caveats (`NOT TESTED` / `MITIGATED`)

- **Cross-platform build-chain coverage (`NOT TESTED`):** `tar@8.2.3`, `node-gyp@13.2.0`, `minimatch@11.0.28`, and `semver@7.8.6` were verified on macOS ARM64 (`electron-builder --dir` with `better-sqlite3` prebuild, `buildFromSource=false`) and real clean `npm ci`. Windows, Linux, macOS x64 packaging, and `node-gyp@13` native C++ source-compile fallback remain **`NOT TESTED`**.
- **Override maintenance:** Revisit `package.json` `overrides` whenever `linkedom`, `electron-builder`, or `@electron/rebuild` publish upstream updates that satisfy these versions natively.
- **Defense-in-depth retained:** Production HTML input limits (`2 MB`, `50,000` tags, `128` depth) and `sanitizeReaderHtml()` remain active even after upgrading to `domutils@4.1.2`.
