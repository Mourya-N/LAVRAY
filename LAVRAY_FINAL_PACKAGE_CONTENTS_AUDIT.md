# LAVRAY Browser — Final Package Contents Audit

- **Timestamp (UTC):** `2026-12-28T15:03:50Z`
- **Repository:** `/Users/mouuuryan/LAVRAY`
- **Branch:** `main`
- **Starting / Ending HEAD:** `0ad75ad037f920b2630fe55f6bdd5ff624c4044` (uncommitted `package.json` optimization edits)
- **Inspected Fresh Artifact:** `/Users/mouuuryan/LAVRAY/release/mac-arm64/LAVRAY Browser.app`
  - **Build Command:** `./node_modules/.bin/electron-builder --dir` (exit `0`, rebuilt fresh after final `package.json` edit)
  - **`app.asar` Mtime (UTC):** `2026-12-28T15:02:46.828341+00:00`
  - **Total `.app` Size:** `341M`
  - **`app.asar` Size:** **`34M`** (`35,680,159` bytes)
  - **`app.asar.unpacked` Size:** `12M`
  - **`better-sqlite3/prebuilds` Size:** `1.9M`

---

## 1. Raw `app.asar` Header Audit

| Check | Expected | Actual | Status |
|---|---|---|---|
| Total archived entries | Minimal runtime set | **`3,714`** (down from `5,822` Dec 22 / `5,813` Dec 27) | **`PASS`** |
| Top-level entries | `['assets', 'dist', 'node_modules', 'package.json']` | `['assets', 'dist', 'node_modules', 'package.json']` | **`PASS`** |
| `dist/` top-level dirs | `['backend', 'main', 'preload', 'renderer']` | `['backend', 'main', 'preload', 'renderer']` | **`PASS`** |
| `dist/e2e/` files | `0` | `0` (`[]`) | **`PASS`** |
| `dist/phase*-runner.cjs` / `career-bundle.cjs` | `0` | `0` (`[]`) | **`PASS`** |
| `dist/**/*.map` | `0` | `0` | **`PASS`** |
| `node_modules/**/*.map` | `0` | `0` | **`PASS`** |
| Total `*.map` files anywhere in `app.asar` | `0` | **`0`** | **`PASS`** |
| Sensitive files (`.env`, `.pem`, `.key`, `.p12`, `.conf`) | `0` | `0` (`[]`) | **`PASS`** |
| Dev/build dependencies in `app.asar/node_modules` | `0` | `0` (`[]`) | **`PASS`** |
| Required production deps present | All `True` | `linkedom`, `htmlparser2`, `domutils`, `better-sqlite3`, `zod`, `pg`, `ioredis`, `cron-parser` all `True` | **`PASS`** |
| Unpacked `.node` binaries | Only `darwin-arm64.node` | `['node_modules/better-sqlite3/prebuilds/darwin-arm64.node']` | **`FIXED AND VERIFIED`** |

---

## 2. Functional Verification on Fresh Packaged Artifact

| Check | Result | Status |
|---|---|---|
| Isolated packaged GUI launch (`--remote-debugging-port=9235`) | `PACKAGED_SMOKE_PASS` (`app.asar/dist/renderer/index.html` + `about:blank`) | **`PASS`** |
| Packaged `better-sqlite3` (`Node v24.19.0`, `arm64`, `darwin`) | Physical `darwin-arm64.node` confirmed in `app.asar.unpacked`; 7 foreign binaries confirmed absent; WAL + DDL + FTS5 + transaction + CRUD passed | **`PASS`** |
| Packaged `linkedom`, `lucide-react`, `ajv` load checks | All loaded and exercised without source maps | **`PASS`** |
| Code signing / Gatekeeper | Skipped (`0 valid identities found`; unsigned local ad-hoc build) | **`BLOCKED`** (external cert required) |

---

## 3. Intermediate Defect Caught & Resolved During Audit

An initial build attempt placed only `!` exclusion patterns inside `build.mac.files`. Inspection of `app.asar` immediately caught an `electron-builder` quirk (`fileMatcher.js:120` prepends `**/*` when `defaultMatcher.containsOnlyIgnore()` is `true`), which swept repo-root files and `dist/e2e/` back into `app.asar` (`72.7 MB` / `4,627` entries). Adding `"package.json"` to `build.mac.files` resolved it completely, producing the clean `34M` / `3,714`-entry archive above.
