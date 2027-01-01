# LAVRAY Browser — Final Dependency Override Review

- **Timestamp (UTC):** `2026-12-28T17:54:46Z`
- **Repository:** `/Users/mouuuryan/LAVRAY`
- **Branch:** `main`
- **Prompt Expected HEAD:** `1e164c6ff421e4c4e45a0db01c9d7dfed69a2a3b`
- **Actual HEAD:** `b966d1efadfd7235098534a395f47bdc17c1250f` *(already committed & pushed prior to this review; clean working tree).*
- **Review Scope:** All 7 entries in `package.json` `"overrides"` (diff `1e164c6..b966d1e`).

---

## 1. Per-Override Consumer & Scope Audit

| Override | Parent Consumer(s) | Original Resolved | Current Resolved | Broader Than Needed? | API Verified? | Unrelated Consumers Affected? | Upstream Parent Eliminates Override? | Verdict |
|---|---|---|---|---|---|---|---|---|
| `"cross-spawn": "^7.1.2"` | `builder-util@26.16.0` (`^7.0.6`), `@malept/cross-spawn-promise@2.0.0` (`^7.0.1`) | `7.0.6` | `7.1.2` | No (within both parent ranges) | Yes (full `electron-builder --dir`) | None | No (wait for lockfile bump) | **`PASS`** |
| `"tar": "^8.2.3"` | `app-builder-lib@26.18.0` (`^7.5.7`), `node-gyp@13.2.0` (`^8.0.2`) | `7.5.24` | `8.2.3` | No (only 2 consumers) | Yes — both `tar.extract({ file })` and `tar.extract({ input })` tested | None | No (`app-builder-lib@26.18.0` is latest) | **`PASS`** |
| `"htmlparser2": "^12.0.0"` | `linkedom@0.18.15` (`^10.1.0`) | `10.1.0` | `12.0.0` | No (only consumer in tree) | Yes — all 7 callbacks + XML/CDATA + `Readability` + Unicode/SVG/XSS | None | No (`linkedom@0.18.15` is latest) | **`PASS`** |
| `"node-gyp": "^13.2.0"` | `@electron/rebuild@4.2.1` (`^12.2.0`) | `12.4.0` | `13.2.0` | No (only consumer in tree) | Partial (`tar.extract({ input })` verified; C++ source compile **`NOT TESTED`**) | None | No (`@electron/rebuild@4.2.1` is latest) | **`PASS`** *(note engine caveat below)* |
| `"minimatch@9": "^11.0.28"` | `@electron/universal@2.0.3` (`^9.0.3`) | `9.0.9` | `11.0.28` | No (version-scoped) | Yes (`minimatch()`, `{ matchBase: true }`) | None (`3.1.5` & `5.1.9` untouched) | No | **`PASS`** |
| `"minimatch@10": "^11.0.28"` | `app-builder-lib@26.18.0` (`^10.2.5`) | `10.2.6` | `11.0.28` | No (version-scoped) | Yes (`new Minimatch(p, { dot: true })`, extglob) | None (`3.1.5` & `5.1.9` untouched) | No | **`PASS`** |
| `"semver@7.7": "^7.8.6"` | `app-builder-lib@26.18.0` (`~7.7.3`) | `7.7.4` | `7.8.6` | No (version-scoped) | Yes (`valid`, `coerce`, `satisfies`, `gt`, `lt`, `gte`, `major`) | None (`6.3.2` & `5.7.3` untouched) | No | **`PASS`** |

---

## 2. Maintainability Finding (Non-Blocking Caveat)

- **`node-gyp@13.2.0` engine range is narrower than `package.json`:**
  - `node-gyp@13.2.0` declares `"engines": { "node": "^22.22.2 || ^24.15.0 || >=26.0.0" }`.
  - `lavray-browser` declares `"engines": { "node": ">=22.12.0" }`.
  - Both **Node `v22.24.0` LTS** (`^22.22.2`) and **Electron `42.11.18` bundled Node `v24.19.0`** (`^24.15.0`) satisfy it cleanly, whereas older Node 22.12–22.22.1 or odd Node 25.x releases fall outside `node-gyp@13.2.0`'s declared range.
  - **Recommendation:** Keep the override (safe on Node 22 LTS CI and Electron 42), and document `>=22.22.2` / Node 22 LTS for contributors; revisit overrides once upstream `linkedom`, `electron-builder`, and `@electron/rebuild` publish native bumps.
