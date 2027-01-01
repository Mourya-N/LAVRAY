# LAVRAY Production Blocker Remediation

**Baseline Commit:** `5ad46cb91c834fc68a6d987900db8b077c0eeeac` (`main`, uncommitted changes left for review)

## 1. Vulnerabilities Fixed vs. Still Present (`npm audit --omit=dev`: `5` → `3`)
- **Fixed:**
  - `css-what` → **`8.1.0`** (moderate) via safe `npm audit fix --omit=dev`.
  - `cron-parser` `4.9.0` → **`5.12.0`** (moderate, `GHSA-r9w7-75q6-r884` heap-exhaustion DoS). Migrated [job-scheduler.ts](file:///Users/mouuuryan/LAVRAY/src/main/scheduler/job-scheduler.ts#L2) to `CronExpressionParser.parse(...)`.
  - `linkedom@0.18.15` → `css-select@7.0.0` → **`domutils@4.1.2`** (already patched branch).
- **Still Present (`3` high, `0` moderate, `0` critical):**
  - `linkedom@0.18.15` → `htmlparser2@10.1.0` → **`domutils@3.2.2`**.
  - `npm audit` auto-fix would downgrade `linkedom` to **`0.0.2`** (breaking) — intentionally NOT applied.

## 2. Mitigations Actually Implemented (Not Just Recommended)
- **[reader-extractor.ts](file:///Users/mouuuryan/LAVRAY/src/main/browser/reader-extractor.ts):** Added `MAX_READER_HTML_BYTES = 2_000_000` byte guard before `parseHTML`, safe empty/non-string rejection (returns `null`), and output caps (`500_000` chars HTML / `100_000` chars text).
- **[research-extractor.ts](file:///Users/mouuuryan/LAVRAY/src/backend/modules/research/research-extractor.ts):** Added `MAX_RESEARCH_HTML_BYTES = 2_000_000` byte guard before `parseHTML` (throws explicit error on oversized input) and safe empty-HTML return without calling `parseHTML`.
- **New regression suite:** [security-remediation.test.ts](file:///Users/mouuuryan/LAVRAY/tests/unit/security-remediation.test.ts) covering empty, malformed, oversized, and normal HTML for both extractors, plus `cron-parser@5.12.0` daily/weekly/custom/timezone/invalid/once/event triggers.
- **Residual risk:** Strict byte bounds reduce DoS exposure from huge inputs, but do **not** eliminate the underlying `domutils@3.2.2` deeply-nested-document advisory until upstream `htmlparser2`/`linkedom` ships a non-breaking patch.

## 3. Qualification Results (Live `haya-v2:latest` Running)
- `npm run typecheck` — **PASS**
- `npm run build` — **PASS** (`1.15s` Vite build)
- `npm audit --omit=dev` — **`3` high, `0` moderate, `0` critical**
- `HAYA_EVAL_MODEL=haya-v2:latest npm run test:unit` — **`67/67` files passed (`298/298` tests passed, `0` skipped, `32.49s`)**
  - Includes **`7/7`** live `haya-v2:latest` checks (`BT-01`: `14,042 ms` cold load, `BT-02`: `1,592 ms`, `BT-03`: `2,776 ms`, `BT-04`: `3,102 ms`, `ST-01`: `2,802 ms`, `ST-02`: `940 ms`, `ST-03`: `4,863 ms`).

## 4. Remaining External Blockers
1. `Mourya-N/LR-Web` (`robots.txt` & `sitemap.xml` still reference `https://lavray.com/` + `#fragments`).
2. `[FULLSCREEN]` E2E in active foreground macOS Space (`36/37` prior run).
3. PostgreSQL 16 integration (`DOCKER_DOWN` locally; verify `.github/workflows/ci.yml` on GitHub Actions).
4. Apple Developer ID certificate, notarization, and signed HTTPS auto-update feed (`0 valid identities found`).
5. Browser Lighthouse / PageSpeed Insights CWV measurements.
