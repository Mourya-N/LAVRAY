# LAVRAY Browser — Final Dependency Remediation Audit

- **Timestamp (UTC):** `2026-12-28T15:03:50Z`
- **Repository:** `/Users/mouuuryan/LAVRAY`
- **Branch:** `main`
- **Reported Baseline:** `08228044cc77c24a06b9a725c0998a13effa5820`
- **Actual Starting HEAD:** `0ad75ad037f920b2630fe55f6bdd5ff624c4044` *(already pushed prior commit containing the initial `package.json` `dist/e2e` / `dist/**/*.map` exclusions and the 7 prior release-gate reports; clean working tree before this task).*
- **Ending HEAD:** `0ad75ad037f920b2630fe55f6bdd5ff624c4044` *(all changes in this task remain uncommitted).*
- **`npm audit fix --force` Policy:** **Not executed** (avoids destructive downgrades such as `linkedom@0.0.2` and `electron-builder@26.0.20`).
- **Environment Observation:** Shell `node` is `v20.19.6` (`npm 10.8.2`) while `package.json` declares `"engines": { "node": ">=22.12.0" }` (`EBADENGINE` warnings during `npm install`). Electron `42.11.18` runtime executes Node `v24.19.0` internally.

---

## 1. Before / After Audit Summary

| Audit Scope | Before (`npm audit --json`) | After (`npm audit --json`) | Delta |
|---|---|---|---|
| **Production (`--omit=dev`)** | `65` prod deps · `0` critical · `3` high · `0` moderate · `0` low · total **`3`** | `65` prod deps · `0` critical · `3` high · `0` moderate · `0` low · total **`3`** | Unchanged (`DEP-01` `MITIGATED`, no safe upstream patch) |
| **Full Tree (all deps)** | `552` deps (`65` prod, `487` dev) · **`1` critical** · `4` high · `7` moderate · `0` low · total **`12`** | `546` deps (`65` prod, `481` dev) · **`0` critical** · `4` high · `7` moderate · `0` low · total **`11`** | **`-1` critical, `-1` total vuln, `-6` dev deps** (`cross-spawn` eliminated; `tar` `23 → 22` advisories) |

`package-lock.json` diff: `1 file changed, 63 insertions(+), 133 deletions(-)`.

---

## 2. Targeted `overrides` Applied (`package.json`)

```json
"overrides": {
  "cross-spawn": "^7.1.2",
  "tar": "^7.5.24"
}
```

Both overrides strictly satisfy the declared semver ranges of every parent package:

- `cross-spawn`: `7.0.6` → **`7.1.2`** (satisfies `builder-util@26.16.0` `^7.0.6` and `@malept/cross-spawn-promise@2.0.0` `^7.0.1`).
- `tar`: `7.5.23` → **`7.5.24`** (satisfies `app-builder-lib@26.18.0` `^7.5.7` and `node-gyp@12.4.0` `^7.5.4`).

---

## 3. Package-by-Package Advisory Disposition

### A. Fixed & Verified

| Package | Before | After | Scope | Advisories Closed | Status |
|---|---|---|---|---|---|
| `cross-spawn` | `7.0.6` | **`7.1.2`** | Build/dev only (`@electron/rebuild` → `@malept/cross-spawn-promise`, `electron-builder` → `builder-util`; absent from `app.asar`) | `GHSA-ghv9-86vm-4v8m` (**critical**, Windows batch command injection), `GHSA-m6qr-m48x-3xhh` (high, Windows arg injection), `GHSA-w3gc-668g-rf8f` (high, Windows command injection) | **`FIXED AND VERIFIED`** |
| `tar` *(partial)* | `7.5.23` | **`7.5.24`** | Build/dev only (`app-builder-lib`, `node-gyp`; absent from `app.asar`) | `GHSA-ph3c-p786-j4rp` (high, non-finite PAX size `Infinity` bypass) | **`FIXED AND VERIFIED`** *(22 advisories remain `OPEN` below)* |

### B. Production Dependencies — Retained & Mitigated (`DEP-01`)

| Package | Installed | Latest Upstream | Advisories | Reachability & Mitigations | Status |
|---|---|---|---|---|---|
| `linkedom` | `0.18.15` | `0.18.15` (pins `htmlparser2: ^10.1.0`) | Transitive via `htmlparser2` → `domutils` | **Runtime** (`reader-extractor.ts`, `research-extractor.ts`). `htmlparser2@12.0.0` requires breaking changes across `domelementtype` (2→3), `domhandler` (5→6), `entities` (7→8), and `domutils` (3→4), violating `linkedom`'s declared `^10.1.0` range. Compensating controls active: 2 MB UTF-8 pre-parse cap, linear O(n) `isSafeHtmlStructure(50_000 tags, 128 depth)` guard, output caps, and `sanitizeReaderHtml()` allowlist. `getFeed()` is not called. | **`MITIGATED`** (upstream unresolved) |
| `htmlparser2` | `10.1.0` | `12.0.0` | Transitive via nested `domutils@3.2.2` | Used internally by `linkedom` (`parseFromString`). Not forced to `12.0.0` to avoid breaking `linkedom@0.18.15`. | **`MITIGATED`** (upstream unresolved) |
| `domutils` | `3.2.2` *(nested under `htmlparser2`)*; top-level `4.1.2` | `4.1.2` | `GHSA-42h4-gpjh-8xhf` (high), `GHSA-67qx-9g9r-35qr` (high), `GHSA-qx47-vpjg-465w` (mod), `GHSA-f3vc-4w2g-4762` (mod), `GHSA-5pwf-qwq7-cwxj` (mod), `GHSA-pvqx-4ghw-x6gp` (mod) | Same bounded HTML parsing guard applies. `getFeed()` unreachable. Residual risk: theoretical DoS if malformed HTML slips under tag/depth/size limits; does not eliminate package from `app.asar`. | **`MITIGATED`** (upstream unresolved) |

**Upstream tracking condition for `DEP-01`:** Re-evaluate immediately when `linkedom` publishes a release depending on `htmlparser2 >= 12.x` (or `domutils >= 4.0.3`), or plan a dedicated migration away from `linkedom`.

### C. Remaining Dev/Build-Only Advisories (`OPEN`, Not Shipped in `app.asar`)

Build-time supply-chain exposure is assessed separately from runtime exposure. None of these packages exist in `app.asar`, but they execute on developer and CI machines during `npm install` and `electron-builder` packaging.

| Package | Installed / Range | Remaining Advisories | Why Not Forced Now | Status |
|---|---|---|---|---|
| `tar` | `7.5.24` (from `7.5.23`) | **22 advisories** (`<8.0.0` / `<8.0.2`): `GHSA-25mm-r35j-6hgm`, `GHSA-mhqm-9wj8-w7r4`, `GHSA-jmj2-9c5q-vw73`, `GHSA-hqgx-p3r3-2cfg`, `GHSA-gvrf-jx37-rjv5`, `GHSA-6wwr-g865-f46r`, `GHSA-4pf9-5fpx-xmr6`, `GHSA-3wwj-8j6r-q339`, `GHSA-98v3-7xjr-fg83`, `GHSA-wpwg-r92p-fjjh`, `GHSA-rgjp-p5j7-w36x`, `GHSA-qv2w-fc3h-pm27`, `GHSA-p96f-8xj2-g85p`, `GHSA-mpg7-vg3p-wc3m`, `GHSA-ffhw-4r4q-5cwv`, `GHSA-7c32-79xj-j3jp`, `GHSA-72fp-85cc-g945`, `GHSA-xm6h-2993-3ch9`, `GHSA-9hmx-4f52-v64x`, `GHSA-5qxq-cgm8-6j7r`, `GHSA-343g-5v7x-x325`, `GHSA-9239-v992-p74f` | `tar@8.2.3` is a **major** jump (`7 → 8`, `type: "module"`, `engines: >=22`) outside `app-builder-lib@26.18.0` (`^7.5.7`) and `node-gyp@12.4.0` (`^7.5.4`). Note: `tar` extracts trusted Electron / Node header tarballs during build, not untrusted user archives. Track upstream `app-builder-lib` / `node-gyp` bumps adopting `tar >= 8.0.2`. | **`OPEN`** |
| `electron-builder` (+ `app-builder-lib`, `dmg-builder`, `electron-builder-squirrel-windows`, `@electron/universal`) | `26.18.0` (latest upstream) | Transitive via `minimatch` and `semver` | `npm audit fix --force` proposes downgrading to `26.0.20` (rejected). | **`OPEN`** |
| `minimatch` | `3.1.5`, `5.1.9`, `9.0.9`, `10.2.6` (under build tools) | `GHSA-g3hv-75wg-m249` (mod, `<11.0.1`), `GHSA-c859-jr93-m5j4` (mod, `<=11.0.7`) | Fixed only in `minimatch@11.x`, major bump across 4 distinct parent ranges. | **`OPEN`** |
| `semver` | `7.7.4` under `app-builder-lib` (`~7.7.3`); top-level `7.8.6` | `GHSA-rfgr-cjwv-66j6` (mod, `<7.8.6`, ReDoS in range parsing) | Left inside `app-builder-lib`'s `~7.7.3` tilde range; build-time only. | **`OPEN`** |

---

## 4. Verification Status

- `npm run typecheck` — **`PASS`** (exit `0`)
- `npm run build` — **`PASS`** (exit `0`)
- `HAYA_EVAL_MODEL=haya-v2:latest npm run test:unit` — **`PASS`** (`72/72` files, `332/332` tests, `42.44s`, exit `0`)
- `npm run test:integration` — **`PASS`** (`4 passed | 1 skipped` files, `19 passed | 1 skipped` tests, `1.58s`, exit `0`)
- `npm run test:e2e` — **`PASS`** (`37/37 PASSED, 0 FAILED`, `12s`, exit `0`)
- Packaged runtime test (`linkedom`, `better-sqlite3`, `lucide-react`, `ajv`) — **`PASS`** (exit `0`)
