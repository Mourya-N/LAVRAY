# LAVRAY Browser — Dependency and Supply-Chain Remediation Audit

- **Timestamp (UTC):** `2026-12-27T17:36:43Z`
- **Repository:** `/Users/mouuuryan/LAVRAY`
- **Branch:** `main`
- **Baseline HEAD:** `08228044cc77c24a06b9a725c0998a13effa5820`
- **`npm audit fix --force` Policy:** **Not executed** (would propose destructive downgrades: `linkedom@0.0.2` and `electron-builder@26.0.20`).

---

## 1. Summary of `npm audit --json`

| Scope | Dependencies | Critical | High | Moderate | Low | Info | Total | Status |
|---|---:|---:|---:|---:|---:|---:|---:|---|
| Production (`npm audit --json --omit=dev`) | `65` | `0` | `3` | `0` | `0` | `0` | `3` | `MITIGATED` (`DEP-01`) |
| Full tree (`npm audit --json`) | `552` (`65` prod, `487` dev) | `1` | `4` | `7` | `0` | `0` | `12` | `OPEN` (`DEP-02`) |

---

## 2. Production Dependency Finding — `DEP-01` (`MITIGATED`, Upstream Unresolved)

### Affected Chain

- `linkedom@0.18.15` (direct production dependency; latest upstream release, no patched version available)
  - → `htmlparser2@10.1.0` (`range: 3.4.0 - 10.1.0`)
    - → `domutils@3.2.2` (nested at `node_modules/htmlparser2/node_modules/domutils`; `range: <=4.0.2`)

Note: Top-level `node_modules/domutils` is already `4.1.2`, which is newer than the vulnerable range, but `htmlparser2@10.1.0` pins its nested `domutils` at `3.2.2`.

### Advisories Reported on `domutils` (6 Advisories)

| Severity | Advisory | Summary |
|---|---|---|
| High | `GHSA-42h4-gpjh-8xhf` | Many nodes from deeply nested or wide documents cause excessive CPU use in `removeSubsets()` (CVSS 7.5, CWE-407) |
| High | `GHSA-67qx-9g9r-35qr` | Nested feed items multiply media objects in `getFeed()` (CVSS 7.5, CWE-770) |
| Moderate | `GHSA-qx47-vpjg-465w` | Deeply nested documents make `find()` and `findAll()` take quadratic time (CVSS 5.3, CWE-407) |
| Moderate | `GHSA-f3vc-4w2g-4762` | Deeply nested documents overflow the call stack during text extraction (CVSS 5.3, CWE-674) |
| Moderate | `GHSA-5pwf-qwq7-cwxj` | Deeply nested documents overflow the call stack in `findOne()`, `existsOne()`, and `getElementById()` (CVSS 5.3, CWE-674) |
| Moderate | `GHSA-pvqx-4ghw-x6gp` | Comparing the positions of deeply nested nodes takes quadratic time (CVSS 5.3, CWE-407) |

### Implemented Compensating Mitigations

Both production call sites calling `parseHTML` from `linkedom` enforce strict pre-parse guards before invoking `linkedom`:

1. **`src/main/browser/reader-extractor.ts`**
   - `MAX_READER_HTML_BYTES = 2_000_000` (2 MB UTF-8 cap)
   - `isSafeHtmlStructure(html, 50_000, 128)` — linear O(n) pre-parse check rejecting HTML exceeding `50_000` tags or `128` nesting depth
   - Output caps: `MAX_CONTENT_HTML_CHARS = 500_000`, `MAX_TEXT_CONTENT_CHARS = 100_000`
   - Post-extraction HTML sanitization via allowlisted tags and attributes (`sanitizeReaderHtml()`)
2. **`src/backend/modules/research/research-extractor.ts`**
   - `MAX_RESEARCH_HTML_BYTES = 2_000_000` (2 MB UTF-8 cap via `Buffer.byteLength(html, 'utf8')`)
   - `isSafeHtmlStructure(html)` — linear O(n) pre-parse check rejecting HTML exceeding `50_000` tags or `128` nesting depth

### Residual Risk

These mitigations substantially bound real-world DoS exposure (and `getFeed()` is not called), **but they do not eliminate the underlying vulnerable transitive packages** from `node_modules` or `app.asar`. `npm audit --omit=dev` will continue to exit `1` until `linkedom` updates past `htmlparser2@10.1.0` / `domutils<=4.0.2`, or `linkedom` is replaced.

---

## 3. Dev/Build-Only Findings — `DEP-02` (`OPEN`, Not Shipped in `app.asar`)

Direct inspection of `release/mac-arm64/LAVRAY Browser.app/Contents/Resources/app.asar` confirmed that **none** of the following dev/build packages are present inside the runtime bundle (`DEV_DEPS_IN_ASAR: []`). They execute only on developer and CI build machines.

| Package | Installed / Range | Severity | Direct? | Advisory Summary |
|---|---|---|---|---|
| `cross-spawn` | `7.0.6` (`7.0.0 - 7.1.0`) | **Critical** | No | 3 advisories: `GHSA-ghv9-86vm-4v8m` (Windows batch command injection, critical), `GHSA-m6qr-m48x-3xhh` (Windows argument injection, high), `GHSA-w3gc-668g-rf8f` (Windows command injection, high). `fixAvailable: true`. |
| `tar` | `7.5.23` (`<=8.0.1`) at `app-builder-lib/node_modules/tar` and `node-gyp/node_modules/tar` | **High** | No | 23 advisories including symlink containment bypasses, non-finite PAX size, decompression buffering without backpressure, and quadratic path-reservation DoS. `fixAvailable: true`. |
| `electron-builder` | `26.18.0` (`26.1.0 - 27.0.0-alpha.17`) | Moderate | Yes | Transitive via `app-builder-lib`, `dmg-builder`. Latest release; npm proposes destructive downgrade to `26.0.20`. |
| `app-builder-lib` | transitive | Moderate | No | Transitive via `@electron/universal`, `dmg-builder`, `electron-builder-squirrel-windows`, `minimatch`, `semver`. |
| `dmg-builder` | transitive | Moderate | No | Transitive via `app-builder-lib`. |
| `electron-builder-squirrel-windows` | transitive | Moderate | No | Transitive via `app-builder-lib`. `fixAvailable: true`. |
| `@electron/universal` | transitive | Moderate | No | Transitive via `minimatch`. |
| `minimatch` | `7.0.0 - 11.0.7` | Moderate | No | `GHSA-g3hv-75wg-m249` (globparts DoS), `GHSA-c859-jr93-m5j4` (`minimatch.escape()` mismatch). |
| `semver` | `7.0.0 - 7.8.5` | Moderate | No | `GHSA-rfgr-cjwv-66j6` (ReDoS in range parsing). |

---

## 4. Verified Safe Runtime Packages

Key production dependencies verified installed in `node_modules` and present in `app.asar`:

- `better-sqlite3`: `13.2.0`
- `cron-parser`: `5.12.0` (0 advisories)
- `zod`: `4.6.7` (0 advisories)
- `pg`: `8.13.1` (0 advisories)
- `ioredis`: `5.4.1` (0 advisories)
- `linkedom`: `0.18.15` (see `DEP-01` above)
- `htmlparser2`: `10.1.0` (see `DEP-01` above)
- `domutils`: top-level `4.1.2`; nested under `htmlparser2` at `3.2.2` (see `DEP-01` above)

---

## 5. Recommended Next Remediation Steps

1. Evaluate upgrading or replacing `linkedom` when an upstream release ships `htmlparser2 >= 12.x` / `domutils >= 4.1.x` (eliminates `DEP-01`).
2. When upgrading build tooling, bump `cross-spawn` and `tar` via verified `overrides` or updated `electron-builder` / `@electron/rebuild` releases and re-run `npm run package` + `npm run build` to confirm build compatibility (especially on Windows CI where `cross-spawn` advisories apply directly).
3. Add CI lockfile auditing to fail on new critical production advisories while tracking `DEP-01` and `DEP-02` exceptions explicitly.
