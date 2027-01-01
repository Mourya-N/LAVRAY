# LAVRAY Browser — Dependency & Lockfile Verification

- **Timestamp (UTC):** `2026-12-28T15:46:32Z`
- **Repository:** `/Users/mouuuryan/LAVRAY`
- **Diff Verified:** `git diff 0ad75ad..87efb4d -- package.json package-lock.json`
- **Runtime Used:** Node `v25.6.1` / npm `11.9.0` (`/opt/homebrew/bin`)
- **`npm audit fix --force`:** Not executed.

---

## 1. Lockfile Integrity & Tree Verification

- `package-lock.json` changes in `0ad75ad..87efb4d`: **`63 insertions(+), 133 deletions(-)`** — **strictly** limited to:
  1. `node_modules/cross-spawn`: `7.0.6` → **`7.1.2`** (integrity `sha512-8BPK2r+sKWC8sDinRwLwrFMq2lXTBBwzYYEB9LiCznfMurOi4FOvQflq3XOLGG+HPdMSVpe+k/s96+AtDEOgPg==`)
  2. `node_modules/tar`: duplicated `7.5.23` under `app-builder-lib` and `node-gyp` → single hoisted **`7.5.24`** (integrity `sha512-to/OxuCk5DeVONcjjODT7aeoRq5NIPPlfPc0tNML+wLlnf6u5BcJz97Uukv3pT3jzorkFhUevylkAiBr+ZmV2w==`), hoisting shared `chownr@3.0.0`, `minipass@7.1.3`, `minizlib@3.1.0`, and `yallist@5.0.0`.
  - **Zero unrelated dependency changes.**
- `npm ls cross-spawn tar --all`:
  - `cross-spawn@7.1.2` (deduped across `@malept/cross-spawn-promise@2.0.0` and `builder-util@26.16.0`)
  - `tar@7.5.24` (deduped across `node-gyp@12.4.0` and `app-builder-lib@26.18.0`)
- `npm ci --dry-run --no-audit --no-fund` (Node `v25.6.1` / npm `11.9.0`): exit `0`, **`up to date in 187ms`** (lockfile reproducible).

---

## 2. Exact `npm audit --json` Results (Under npm `11.9.0`)

### Production (`npm audit --json --omit=dev`)
- **Counts:** `65` prod deps · `0` critical · `3` high · `0` moderate · `0` low · total **`3`** (`exit 1`)
- **Status:** **`Mitigated`** (upstream unresolved; no safe compatible update)

| Package | Path | Advisories | Status |
|---|---|---|---|
| `domutils@3.2.2` | `node_modules/htmlparser2/node_modules/domutils` | `GHSA-42h4-gpjh-8xhf` (high), `GHSA-67qx-9g9r-35qr` (high), `GHSA-qx47-vpjg-465w` (mod), `GHSA-f3vc-4w2g-4762` (mod), `GHSA-5pwf-qwq7-cwxj` (mod), `GHSA-pvqx-4ghw-x6gp` (mod) | **`Mitigated`** |
| `htmlparser2@10.1.0` | `node_modules/htmlparser2` | Transitive via `domutils@3.2.2` | **`Mitigated`** |
| `linkedom@0.18.15` | `node_modules/linkedom` | Transitive via `htmlparser2@10.1.0` | **`Mitigated`** |

Mitigations verified in `reader-extractor.ts` and `research-extractor.ts`: 2 MB UTF-8 cap, O(n) `isSafeHtmlStructure(50_000 tags, 128 depth)` pre-parse guard, output size bounds, and `sanitizeReaderHtml()` allowlist (`getFeed()` unreachable).

### Full Tree (`npm audit --json`)
- **Counts (`npm 11.9.0`):** `546` deps (`65` prod, `481` dev) · **`0` critical** · **`6` high** · **`6` moderate** · `0` low · total **`12`** (`exit 1`)
- *(Under `npm 10.8.2`, same advisories rendered as `0` critical, `4` high, `7` moderate = `11` total because `npm 10.8.2` did not propagate `tar` up `effects`.)*
- **`cross-spawn`:** **absent** (`0` advisories — **`Fixed`**).
- **All dev/build-only packages confirmed absent from `app.asar`.**

| Package | Severity (`npm 11.9.0`) | Exposure | Advisories / Cause | Status |
|---|---|---|---|---|
| `tar@7.5.24` | High | Build/dev only (`app-builder-lib`, `node-gyp`) | `22` advisories (`<8.0.0` / `<8.0.2`); `GHSA-ph3c-p786-j4rp` closed by `7.5.24` | **`Open`** |
| `app-builder-lib@26.18.0` | High | Build/dev only | Transitive (`tar`, `@electron/universal`, `dmg-builder`, `electron-builder-squirrel-windows`, `minimatch`, `semver`) | **`Open`** |
| `node-gyp@12.4.0` | High | Build/dev only | Transitive (`tar@7.5.24`) | **`Open`** |
| `electron-builder@26.18.0` | Moderate | Build/dev only | Transitive (`app-builder-lib`, `dmg-builder`) | **`Open`** |
| `dmg-builder@26.18.0` | Moderate | Build/dev only | Transitive (`app-builder-lib`) | **`Open`** |
| `electron-builder-squirrel-windows@26.18.0` | Moderate | Build/dev only | Transitive (`app-builder-lib`) | **`Open`** |
| `@electron/universal@2.0.3` | Moderate | Build/dev only | Transitive (`minimatch@9.0.9`) | **`Open`** |
| `minimatch` (`3.1.5`, `5.1.9`, `9.0.9`, `10.2.6`) | Moderate | Build/dev only | `GHSA-g3hv-75wg-m249`, `GHSA-c859-jr93-m5j4` (fixed only in `11.x`) | **`Open`** |
| `semver@7.7.4` | Moderate | Build/dev only (`app-builder-lib`) | `GHSA-rfgr-cjwv-66j6` (fixed in `>=7.8.6`) | **`Open`** |

**Not all vulnerabilities are resolved.** Only `cross-spawn` (3 advisories incl. 1 critical) and `tar`'s `GHSA-ph3c-p786-j4rp` are closed; `DEP-01` (3 prod high nodes) remains **`Mitigated`**, and build-time `DEP-02` (9 dev nodes under `npm 11.9.0`) remains **`Open`**.
