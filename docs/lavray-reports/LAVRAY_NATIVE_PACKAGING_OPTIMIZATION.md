# LAVRAY Browser — Native Dependency & Source-Map Packaging Optimization

- **Timestamp (UTC):** `2026-12-28T15:03:50Z`
- **Repository:** `/Users/mouuuryan/LAVRAY`
- **Branch:** `main`
- **Starting / Ending HEAD:** `0ad75ad037f920b2630fe55f6bdd5ff624c4044` (uncommitted `package.json` edits)
- **Status:** **`FIXED AND VERIFIED`**

---

## 1. Native `better-sqlite3` Prebuild Investigation & Fix

### Findings
- `better-sqlite3@13.2.0` declares `"gypfile": false` and has **no** compiled `build/Release/better_sqlite3.node`.
- At runtime, `node_modules/better-sqlite3/lib/binding.js` loads:
  `prebuilds/${isLinuxMusl() ? 'linuxmusl' : process.platform}-${process.arch}.node`
- Previously, all **8** cross-platform prebuilds (~16 MB) were unpacked into `release/mac-arm64/LAVRAY Browser.app/Contents/Resources/app.asar.unpacked/node_modules/better-sqlite3/prebuilds/`:
  - `darwin-arm64.node` (`1.9M`) — **required on Apple Silicon**
  - `darwin-x64.node` (`1.9M`)
  - `linux-arm64.node` (`2.0M`), `linux-x64.node` (`2.2M`)
  - `linuxmusl-arm64.node` (`2.3M`), `linuxmusl-x64.node` (`2.4M`)
  - `win32-arm64.node` (`1.9M`), `win32-x64.node` (`1.9M`)

### Architecture-Safe Fix (`package.json` → `build.mac.files`)
Verified directly in `node_modules/app-builder-lib/out/fileMatcher.js`:
- `getNodeModuleFileMatcher()` collects `!` exclusion patterns from **both** `build.files` and `build.mac.files` and expands `${arch}` (`arm64` / `x64`) via `macroExpander`.
- **Important electron-builder subtlety discovered & fixed:** When `build.mac.files` contained *only* `!` exclusion patterns, `fileMatcher.js:120` saw `matcher.containsOnlyIgnore() === true` and prepended `**/*`, sweeping the entire repository root (`src/`, `tests/`, `training/`, `dist/e2e/`, `*.md`) into `app.asar` (`72.7 MB` / `4,627` entries). Adding `"package.json"` as an explicit positive entry in `build.mac.files` eliminated that bug completely and kept `build.files` as the single source of truth for app assets.

```json
"mac": {
  "files": [
    "package.json",
    "!node_modules/better-sqlite3/prebuilds/win32-*.node",
    "!node_modules/better-sqlite3/prebuilds/linux-*.node",
    "!node_modules/better-sqlite3/prebuilds/linuxmusl-*.node",
    "!node_modules/better-sqlite3/prebuilds/darwin-!(${arch}).node"
  ]
}
```

### Verification Results
- `minimatch` check: `darwin-!(arm64).node` matches `darwin-x64.node` (`true`), skips `darwin-arm64.node` (`false`).
- Rebuilt `app.asar.unpacked/node_modules/better-sqlite3/prebuilds/`:
  - **Only 1 binary present:** `node_modules/better-sqlite3/prebuilds/darwin-arm64.node` (`1.9M`, down from `16M`).
  - All 7 non-host binaries verified absent via `fs.existsSync`.
- **Note on optional future optimization:** `better-sqlite3/deps` (`9.9M`) and `better-sqlite3/src` (`200K`) remain unpacked; `better-sqlite3/lib/` has zero runtime references to them. Left intact for minimal change scope; excluding them later could save another ~10.1 MB in `app.asar.unpacked`.

---

## 2. Dependency Source-Map (`node_modules/**/*.map`) Investigation & Fix

### Breakdown in Previous Build (`2,092` files, `21,089,069` bytes / ~20.1 MB)
Top contributors:
- `lucide-react`: `1,751` files (`17,369,576` bytes)
- `luxon`: `6` files (`2,770,018` bytes)
- `htmlparser2`: `132` files (`400,209` bytes)
- `ajv`: `106` files (`280,018` bytes)
- `entities`: `16`, `domutils`: `17`, `css-select`: `28`, `pg-protocol`: `9`, `css-what`: `8`, `nth-check`: `6`, `dom-serializer`: `5`, `domhandler`: `3`, `domelementtype`: `2`, `pg-cloudflare`: `2`, `boolbase`: `1`.

### Safety Check
- Verified references are debugging-only `//# sourceMappingURL=...` comments.
- Zero `readFile` / `require` calls loading `.map` files in `src/`, `ajv/dist/`, or `pg-protocol/dist/`.
- Added `"!node_modules/**/*.map"` to `package.json` `build.files`.

### Verification Results
- `ALL_MAP_FILES` in rebuilt `app.asar`: **`0`** (`DIST_MAP_FILES: 0`, `NM_MAP_FILES: 0`).
- Runtime module checks inside packaged Electron binary (`Node v24.19.0`, `arm64`, `darwin`):
  - `better-sqlite3` (WAL, DDL, FTS5 virtual table, transaction, insert/select/update/delete, close) — **`PASS`**
  - `linkedom` (`parseHTML` + DOM query) — **`PASS`**
  - `lucide-react` (`typeof lucide.Search !== 'undefined'`) — **`PASS`**
  - `ajv` (`typeof ajv === 'function'`) — **`PASS`**
- Isolated packaged GUI launch smoke test (`--remote-debugging-port=9235`): **`PACKAGED_SMOKE_PASS`** (`app.asar/dist/renderer/index.html` + `about:blank`).

---

## 3. Size Reduction Summary

| Artifact | Dec 22 Baseline | Dec 27 (dist exclusions) | Dec 28 Final (optimized) | Reduction vs Dec 22 |
|---|---:|---:|---:|---:|
| `app.asar` | `79M` | `55M` (`57,316,952` B) | **`34M`** (`35,680,159` B) | **`-45M` (`~-57%`)** |
| `app.asar` file count | `5,822` | `5,813` | **`3,714`** | **`-2,108` entries** |
| `better-sqlite3/prebuilds/` | `16M` (`8` `.node`) | `16M` (`8` `.node`) | **`1.9M`** (`1` `.node`) | **`-14.1M` (`-88%`)** |
| Total `.app` bundle | — | `387M` *(intermediate)* | **`341M`** | **`-46M`** *(vs intermediate)* |
