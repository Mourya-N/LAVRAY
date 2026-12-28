# LAVRAY Browser — Dependency Security Remediation & Deduplicated Advisory Inventory

- **Timestamp (UTC):** `2026-12-28T16:45:02Z`
- **Repository:** `/Users/mouuuryan/LAVRAY`
- **Branch:** `main`
- **Starting / Ending HEAD:** `51e154c5dcad1a294d29613789e924b649ddd88c`
- **Audit Command:** `PATH="/opt/homebrew/bin:$PATH" npm audit --json` (`npm 11.9.0`) & `npm audit --json --omit=dev`
- **`npm audit fix --force`:** **Not executed**.
- **Manifest / Lockfile Changes in This Task:** **None required** — no newer compatible upstream fixes exist since commit `87efb4d` (confirmed live via `npm view`).

---

## 1. Deduplicated Summary

| Scope | Nodes Flagged (`npm 11.9.0`) | Unique Underlying GHSAs | Critical | High | Moderate | Low | Status |
|---|---:|---:|---:|---:|---:|---:|---|
| Production (`--omit=dev`) | `3` (`65` prod deps) | **`6`** (all in `domutils@3.2.2`) | `0` | `2` | `4` | `0` | **`MITIGATED`** |
| Full tree (all deps) | `12` (`546` total deps) | **`31`** (`6` `domutils` + `22` `tar` + `2` `minimatch` + `1` `semver`) | **`0`** | `23` | `8` | `0` | **`OPEN`** (dev/build-only) |

*Previously fixed in `87efb4d` and reconfirmed absent:* **`cross-spawn@7.1.2`** (`0` advisories — `GHSA-ghv9-86vm-4v8m` critical, `GHSA-m6qr-m48x-3xhh` high, `GHSA-w3gc-668g-rf8f` high closed) and **`tar@7.5.24`** (`GHSA-ph3c-p786-j4rp` closed).

---

## 2. Live Upstream Release Check (No New Compatible Fixes Available)

| Package | Installed | Latest Upstream | Compatible Fix Available? |
|---|---:|---:|---|
| `linkedom` | `0.18.15` | `0.18.15` | No (still pins `htmlparser2: ^10.1.0`) |
| `electron-builder` | `26.18.0` | `26.18.0` | No (`audit fix --force` proposes downgrade `26.0.20`) |
| `app-builder-lib` | `26.18.0` | `26.18.0` | No |
| `@electron/rebuild` | `4.2.1` | `4.2.1` | No |
| `node-gyp` | `12.4.0` | `13.2.0` | Major bump (`12 → 13`) under `@electron/rebuild@4.2.1` |
| `tar` | `7.5.24` | `8.2.3` (`7.x` max: `7.5.24`) | Major bump (`7 → 8`, `type: "module"`) outside `^7.5.7` / `^7.5.4` |
| `minimatch` | `3.1.5` / `5.1.9` / `9.0.9` / `10.2.6` | `11.0.28` | Major bump (`11.x`) across 4 distinct parent ranges |
| `semver` | `7.7.4` (under `app-builder-lib`), `7.8.6` (top-level) | `7.8.6` | Minor bump outside `app-builder-lib`'s `~7.7.3` tilde pin |

---

## 3. Complete Inventory of All 31 Unique Underlying Advisories

### A. Production Runtime — `domutils@3.2.2` (`6` Unique Advisories · **`MITIGATED`**)
- **Dependency path:** `linkedom@0.18.15` (direct prod) → `htmlparser2@10.1.0` → `domutils@3.2.2` (nested; top-level `domutils` is `4.1.2`).
- **Included in `app.asar`:** **Yes**.
- **Reachability:** `reader-extractor.ts` and `research-extractor.ts` call `parseHTML()` from `linkedom`. `getFeed()` is not called.
- **Compensating mitigations (`VERIFIED` in source):** `2 MB` UTF-8 cap, O(n) `isSafeHtmlStructure(50_000 tags, 128 depth)` pre-parse guard, output size bounds, and `sanitizeReaderHtml()` allowlist.
- **Residual risk:** Does not eliminate the package from `app.asar`; malformed HTML below size/tag/depth thresholds could still exercise `domutils` helpers.

| GHSA | Severity | Vulnerable Range | CWE | Summary |
|---|---|---|---|---|
| `GHSA-42h4-gpjh-8xhf` | high | `>=1.3.0 <=4.0.2` | CWE-407 | Excessive CPU in `removeSubsets()` |
| `GHSA-67qx-9g9r-35qr` | high | `>=2.8.0 <=4.0.2` | CWE-770 | Nested feed items multiply media objects in `getFeed()` |
| `GHSA-5pwf-qwq7-cwxj` | moderate | `>=1.0.0 <=4.0.2` | CWE-674 | Call stack overflow in `findOne()`, `existsOne()`, `getElementById()` |
| `GHSA-f3vc-4w2g-4762` | moderate | `>=1.1.0 <=4.0.2` | CWE-674 | Call stack overflow during text extraction |
| `GHSA-pvqx-4ghw-x6gp` | moderate | `>=1.5.0 <=4.0.2` | CWE-407 | Quadratic node position comparison |
| `GHSA-qx47-vpjg-465w` | moderate | `>=3.1.0 <=4.0.2` | CWE-407 | Quadratic `find()` / `findAll()` |

### B. Build/Dev Only — `tar@7.5.24` (`22` Unique Advisories · **`OPEN`**)
- **Dependency path:** `electron-builder@26.18.0` → `app-builder-lib@26.18.0` → `tar@7.5.24`, and `@electron/rebuild@4.2.1` → `node-gyp@12.4.0` → `tar@7.5.24` (transitive dev, single hoisted copy).
- **Included in `app.asar`:** **No**.
- **Exposure:** Developer/CI build time only (extracts official Electron/Node header tarballs, not untrusted user archives). Note `npm 11.9.0` propagates `tar`'s severity onto `app-builder-lib` and `node-gyp` — these are not independent vulnerabilities.

`GHSA-25mm-r35j-6hgm` (high, `>=7.5.22 <8.0.0`), `GHSA-343g-5v7x-x325` (high, `<8.0.0`), `GHSA-3wwj-8j6r-q339` (high, `>=7.5.5 <8.0.0`), `GHSA-4pf9-5fpx-xmr6` (high, `>=7.5.5 <8.0.0`), `GHSA-5qxq-cgm8-6j7r` (high, `<8.0.0`), `GHSA-6wwr-g865-f46r` (high, `>=7.5.22 <8.0.0`), `GHSA-72fp-85cc-g945` (high, `>=7.5.22 <8.0.0`), `GHSA-7c32-79xj-j3jp` (high, `<8.0.2`), `GHSA-9239-v992-p74f` (high, `<8.0.0`), `GHSA-98v3-7xjr-fg83` (high, `>=7.5.22 <8.0.0`), `GHSA-9hmx-4f52-v64x` (high, `<8.0.0`), `GHSA-ffhw-4r4q-5cwv` (high, `<8.0.0`), `GHSA-gvrf-jx37-rjv5` (high, `<8.0.0`), `GHSA-hqgx-p3r3-2cfg` (high, `<8.0.0`), `GHSA-jmj2-9c5q-vw73` (high, `>=7.5.5 <8.0.0`), `GHSA-mhqm-9wj8-w7r4` (high, `<8.0.0`), `GHSA-mpg7-vg3p-wc3m` (high, `<8.0.0`), `GHSA-p96f-8xj2-g85p` (mod, `>=7.0.0 <8.0.0`), `GHSA-qv2w-fc3h-pm27` (high, `<8.0.0`), `GHSA-rgjp-p5j7-w36x` (high, `>=7.5.0 <8.0.0`), `GHSA-wpwg-r92p-fjjh` (high, `<8.0.0`), `GHSA-xm6h-2993-3ch9` (high, `<8.0.0`).

### C. Build/Dev Only — `minimatch` (`2` Unique Advisories · **`OPEN`**)
- **Dependency paths:** `app-builder-lib` (`10.2.6`), `@electron/universal` (`9.0.9`). (Transitive dev; absent from `app.asar`.)
- `GHSA-c859-jr93-m5j4` (moderate, `>=7.4.0 <=11.0.7`, CWE-116, `minimatch.escape()` mismatch).
- `GHSA-g3hv-75wg-m249` (moderate, `>=7.0.0 <11.0.1`, CWE-405, globparts amplification DoS).

### D. Build/Dev Only — `semver@7.7.4` (`1` Unique Advisory · **`OPEN`**)
- **Dependency path:** `electron-builder@26.18.0` → `app-builder-lib@26.18.0` → `semver@7.7.4` (pins `~7.7.3`). Top-level `semver` is already `7.8.6`. Absent from `app.asar`.
- `GHSA-rfgr-cjwv-66j6` (moderate, `>=7.0.0 <7.8.6`, CWE-400/CWE-770, ReDoS in range parsing).

---

## 4. Production Security Mitigations Re-Verified in Source (`VERIFIED`)

| File | Verified Controls |
|---|---|
| `src/main/browser/reader-extractor.ts` | `MAX_READER_HTML_BYTES = 2_000_000`, `isSafeHtmlStructure(50_000, 128)`, `MAX_CONTENT_HTML_CHARS`, `sanitizeReaderHtml()` |
| `src/backend/security/ssrf-guard.ts` | IPv4 CIDR masking, `::ffff:` IPv4-mapped IPv6 handling, WHATWG URL IPv6 bracket stripping (`[::1]`) |
| `src/main/agent/attachment-service.ts` | `%PDF-` signature validation, image magic-byte check (SVG/HTML blocked), `zlib.inflateSync` caps (`2 MB` per stream, `8 MB` total, `200` streams, `15 MB` PDF) |
| `src/main/security/injection-guard.ts` | `stripZeroWidthAndBidi()` (`\u200B-\u200F`, `\u202A-\u202E`, `\u2060-\u2069`, `\uFEFF`), delimiter tag stripping |
| `src/main/browser/extension-service.ts` | Root-prefix `path.sep` containment check, symlink & special-file rejection via `lstatSync()` |
| `src/main/browser/download-manager.ts` | Control / null / zero-width / bidi Unicode stripping in download filenames |

Note: These controls reduce risk meaningfully but do **not** guarantee complete prompt-injection immunity or zero vulnerabilities.
