# LAVRAY Browser — Build-Toolchain Compatibility Audit

- **Timestamp (UTC):** `2026-12-28T17:54:46Z`
- **Repository:** `/Users/mouuuryan/LAVRAY`
- **Branch:** `main` · **HEAD:** `b966d1efadfd7235098534a395f47bdc17c1250f`
- **Status:** **`PASS`** (macOS ARM64 prebuild packaging); native C++ source compile and non-ARM64 targets **`NOT TESTED`**.

---

## 1. Consumer-by-Consumer Verification

| Package | Consumers Verified | Actual API Pattern Tested | Result |
|---|---|---|---|
| `tar@8.2.3` | `app-builder-lib/out/util/electronGet.js:217,234` | `await tar.extract({ file, cwd, strip: 1 })` | **`PASS`** (`TAR8_BOTH_CONSUMER_PATTERNS_PASS`) |
| `tar@8.2.3` | `node-gyp@13.2.0/lib/install.js:234-245` | `pipeline(rs, async (src) => tar.extract({ input: src.iterator({ destroyOnReturn: false }), strip: 1, cwd }))` | **`PASS`** (`TAR8_BOTH_CONSUMER_PATTERNS_PASS`) |
| `minimatch@11.0.28` | `app-builder-lib/out/fileMatcher.js:10,69,76,82` | `new Minimatch(pattern, { dot: true })` incl. extglob `darwin-!(arm64).node` and `dist/e2e/**/*` | **`PASS`** (`ALL_CONSUMER_API_PROBES_PASS`) |
| `minimatch@11.0.28` | `@electron/universal/dist/{esm,cjs}/{index,asar-utils}.js` | `minimatch(path, pattern, { matchBase: true })` | **`PASS`** (`ALL_CONSUMER_API_PROBES_PASS`) |
| `semver@7.8.6` | `app-builder-lib/out/` (9 modules) | `valid`, `coerce`, `satisfies`, `gt`, `lt`, `gte`, `major` | **`PASS`** (`ALL_CONSUMER_API_PROBES_PASS`) |
| `node-gyp@13.2.0` | `@electron/rebuild@4.2.1` | Engines: `^22.22.2 \|\| ^24.15.0 \|\| >=26.0.0` (compatible with Node `v22.24.0` & Electron Node `v24.19.0`; narrower than `>=22.12.0`). | **`PASS`** (prebuild) / **`NOT TESTED`** (source compile) |

---

## 2. Prebuild vs Native Source Compilation Distinction

- During `./node_modules/.bin/electron-builder --dir`, `@electron/rebuild` ran with `buildFromSource=false` and reused `better-sqlite3@13.2.0`'s shipped N-API prebuild (`darwin-arm64.node`).
- **Actual native C++ source compilation through `node-gyp@13.2.0` was NOT executed** (`NOT TESTED`).
- **Windows, Linux, and macOS x64 packaging builds were NOT executed** (`NOT TESTED`).
