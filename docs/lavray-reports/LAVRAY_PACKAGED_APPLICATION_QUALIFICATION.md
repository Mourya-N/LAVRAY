# LAVRAY Browser — Packaged Application Qualification (macOS ARM64)

- **Timestamp (UTC):** `2026-12-28T16:45:02Z`
- **Repository:** `/Users/mouuuryan/LAVRAY`
- **Branch:** `main`
- **HEAD:** `51e154c5dcad1a294d29613789e924b649ddd88c`
- **Build Runtime:** Node.js **`v22.24.0` LTS** / npm **`10.9.9`** (`./node_modules/.bin/electron-builder --dir`, exit `0`)
- **Artifact:** `release/mac-arm64/LAVRAY Browser.app` (`app.asar` mtime `2026-12-28T16:45:02.452293+00:00`)
- **Platform Scope:** **macOS ARM64 only** (Windows, Linux, and macOS x64 packages are **`NOT TESTED`** locally).

---

## 1. Archive & Unpacked Native Binary Audit

| Check | Result | Status |
|---|---|---|
| Total `.app` bundle size | **`341M`** | `VERIFIED` |
| `app.asar` size | **`34M`** (`35,680,159` bytes; matches Node 20 and Node 25 builds byte-for-byte) | `VERIFIED` |
| `app.asar` entry count | **`3,714`** | `VERIFIED` |
| Top-level `app.asar` entries | `['assets', 'dist', 'node_modules', 'package.json']` | `VERIFIED` |
| `dist/` top-level dirs | `['backend', 'main', 'preload', 'renderer']` | `VERIFIED` |
| `dist/e2e/` entries | **`0`** | `VERIFIED` |
| `*.map` files (entire `app.asar`) | **`0`** | `VERIFIED` |
| Runner bundles (`phase*-runner.cjs`, `career-bundle.cjs`) | **`0`** | `VERIFIED` |
| Secrets / keys (`.env`, `.pem`, `.key`, `.p12`, `.p8`, `.pfx`, `.conf`) | **`0`** (`[]`) | `VERIFIED` |
| Dev dependencies in `app.asar/node_modules` | **`0`** (`[]`) | `VERIFIED` |
| Required prod dependencies present | `linkedom`, `htmlparser2`, `domutils`, `better-sqlite3`, `zod`, `pg`, `ioredis`, `cron-parser`, `lucide-react`, `ajv` all **`True`** | `VERIFIED` |
| `app.asar.unpacked` size | `12M` (`prebuilds/`: **`1.9M`**) | `VERIFIED` |
| Unpacked `.node` binaries | **`['node_modules/better-sqlite3/prebuilds/darwin-arm64.node']`** (7 foreign binaries verified absent via `fs.existsSync`) | `VERIFIED` |

---

## 2. Packaged Functional Verification

| Test | Result | Status |
|---|---|---|
| Application launch & renderer load (`--remote-debugging-port=9238`) | `targets: 2` (`app.asar/dist/renderer/index.html` + `about:blank`) | `VERIFIED` |
| Main / renderer preload IPC bridge (`window.lavray`) | `hasLavrayBridge: true` (evaluated via CDP WebSocket using Node `v22.24.0`) | `VERIFIED` |
| Clean application shutdown (`SIGTERM`) | `exited: { code: 0, sig: null }` | `VERIFIED` |
| `better-sqlite3` native load, DB init & WAL mode | `electronNode: '24.19.0', arch: 'arm64', platform: 'darwin', walMode: 'wal'` | `VERIFIED` |
| SQLite FTS5 virtual table + transaction + query | Passed (`items_fts MATCH 'Node22'` returned `rowid: 1`) | `VERIFIED` |
| `linkedom` runtime availability | `parseHTML("<article><h1>LAVRAY</h1></article>")` returned `"LAVRAY"` | `VERIFIED` |
| `lucide-react` runtime availability | `typeof lucide.Search !== "undefined"` | `VERIFIED` |
| Code signing / notarization / stapling / Gatekeeper | Skipped (`0 valid identities found`; ad-hoc local bundle) | **`BLOCKED`** |
