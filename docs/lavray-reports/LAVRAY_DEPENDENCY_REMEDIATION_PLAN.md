# LAVRAY Browser — Dependency Security Closure Plan

- **Timestamp (UTC):** `2026-12-28T17:48:38Z`
- **Repository:** `/Users/mouuuryan/LAVRAY`
- **Branch:** `main`
- **Actual Starting / Ending HEAD:** `1e164c6ff421e4c4e45a0db01c9d7dfed69a2a3b` *(commit `1e164c6` followed `51e154c` to fix Linux CI PF mock tests; working tree was clean before this task).*
- **Qualified Runtime:** Isolated official Node.js **`v22.24.0` LTS** / npm **`10.9.9`** (SHA-256 verified) + Electron `42.11.18` (bundled Node `v24.19.0`).

---

## 1. Prioritized Remediation Strategy

| Priority | Dependency Family | Baseline State (`audit-full-before.json`) | Strategy Evaluated | Chosen Engineering Approach |
|---|---|---|---|---|
| **A (Prod)** | `linkedom@0.18.15 → htmlparser2@10.1.0 → domutils@3.2.2` | `3` prod nodes, **`6` unique GHSAs** (`2` high, `4` mod); shipped in `app.asar` | Checked upstream `linkedom` (`0.18.15`, latest), `happy-dom@21.0.4`, `jsdom@31.3.0`, and `htmlparser2@12.0.0` compatibility. `linkedom` only imports `{ Parser }` from `htmlparser2` (`new Parser(handlers)`). | **Override `"htmlparser2": "^12.0.0"`** (dedupes to `domutils@4.1.2`, drops nested `domutils@3.2.2`, zero extra direct deps, preserves `linkedom` + all existing guards). Verified with Unicode/SVG/tag-flood/adversarial DOM regression tests. |
| **B (Build)** | `tar@7.5.24` (`app-builder-lib`, `node-gyp`) | `3` flagged nodes (`tar`, `app-builder-lib`, `node-gyp`), **`22` unique GHSAs** (`21` high, `1` mod); absent from `app.asar` | Tested `tar@8.2.3` in scratch against **both** parent call patterns: `app-builder-lib/out/util/electronGet.js` (`tar.extract({ file, cwd, strip: 1 })`) **PASSED**; `node-gyp@12.4.0` (`pipeline(..., tar.extract({ strip: 1, cwd, filter, onwarn }))`) **FAILED** (`tar@8` returns a `Promise`, not a `Writable` stream!). Confirmed `node-gyp@13.2.0` natively depends on `"tar": "^8.0.2"`. | **Pair `"tar": "^8.2.3"` with `"node-gyp": "^13.2.0"`** so both parents use compatible APIs. Verified full `electron-builder --dir` packaging on macOS ARM64. |
| **C (Build)** | `minimatch` (`app-builder-lib@10.2.6`, `@electron/universal@9.0.9`) | `2` vulnerable copies, **`2` unique GHSAs** (`2` mod, range `7.0.0 - 11.0.7`); `3.1.5` & `5.1.9` NOT in range; absent from `app.asar` | Verified `minimatch@11.0.28` CJS `require('minimatch').minimatch` & `Minimatch` constructor compatibility and `darwin-!(arm64).node` extglob matching. | **Version-scoped overrides `"minimatch@9": "^11.0.28"` and `"minimatch@10": "^11.0.28"`** — leaves `3.1.5` (`glob@7`, `dir-compare`, `@electron/asar`) and `5.1.9` (`filelist`) completely untouched. |
| **D (Build)** | `semver@7.7.4` (`app-builder-lib` pins `~7.7.3`) | `1` copy, **`1` unique GHSA** (`1` mod, range `7.0.0 - 7.8.5`); top-level already `7.8.6`; absent from `app.asar` | Verified minor upgrade `7.7.4 → 7.8.6` is backwards-compatible. Avoided blanket `"app-builder-lib": { "semver": "^7.8.6" }` after `npm ls` caught it erroneously overriding `semver@6.3.2` and `5.7.3` descendants. | **Version-scoped override `"semver@7.7": "^7.8.6"`** (hoists to top-level `7.8.6`, leaves `6.3.2` and `5.7.3` untouched). |

---

## 2. Explicit Safety Boundaries

- **No `npm audit fix --force`** executed.
- **No advisories suppressed** and no packages downgraded.
- **No extra direct runtime dependencies** added (`prod` deps actually shrank `65 → 60`; total `546 → 533`).
- **Existing production security mitigations retained** (`2 MB` HTML cap, `50,000` tag limit, `128` depth limit, `sanitizeReaderHtml()`, SSRF/PDF/InjectionGuard/extension/download protections).
- **No commits, pushes, tags, or releases** created.
- **Running daemons untouched:** `ollama serve` (`task-7094`) and `LAVRAY Browser` (`task-7775`).
