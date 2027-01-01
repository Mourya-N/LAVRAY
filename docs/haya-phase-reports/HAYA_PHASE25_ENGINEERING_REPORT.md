# HAYA Phase 25 Engineering Report
## End-to-End Career Agent Reliability, ATS Form Compatibility, Persistent Recovery & Approval Integrity

**Repository:** `/Users/mouuuryan/LAVRAY`  
**Baseline HEAD:** `0d990562ddd76e3bbd1082e38f61f9ef9f23e13c` (`main`, Phase 24 + Phase 25 left uncommitted)

---

## 1. Workstreams Verified & Hardened
- **Workstreams A & B (Navigation Lifecycle & Observable Isolation):** Verified in real Electron Chromium via [run-haya-phase25-electron.mjs](file:///Users/mouuuryan/LAVRAY/scripts/run-haya-phase25-electron.mjs) that ephemeral partitions provide **actual observable isolation**: `cookieIsolated: true`, `localStorageIsolated: true`, `sessionStorageIsolated: true`, and **`orphanedWindows: 0`** after cleanup. Verified `50+` lifecycle transition checks including terminal-state immutability (`FAILED`, `CANCELLED`, `TIMED_OUT`, `DESTROYED`) and duplicate redirect handling. Global `window-all-closed` no-op handler is scoped solely to the test harness script — production app shutdown code was untouched.
- **Workstream D (Framework-Aware Rerender Persistence):** Real Electron Chromium test confirmed both text and textarea values survive `input`, `change`, `FocusEvent('blur')`, and simulated framework rerender (`fillSurvivedRerender: true`).
- **Workstreams E, F, H, & I (`250+` Controlled Scenarios):** Verified in [haya-phase25-qualification.test.ts](file:///Users/mouuuryan/LAVRAY/tests/unit/haya-phase25-qualification.test.ts) (`3/3` passed): deterministic reordered-field canonical hashing, employer/jobId/formAction/legal invalidation, approval replay blocking, prompt-injection safety, path-traversal rejection, PII log redaction, and zero invented resume fields.
- **Workstream J (M4 16 GB Resource Qualification):** Across `20` sequential + `5` two-context concurrent runs: `memBeforeMB: 96 MB`, `peakSingleMB: 150 MB`, `peakConcurrentMB: 159 MB`, `memAfterCleanupMB: 158 MB`, `orphanedWindows: 0`. Note: RSS remains elevated at warm V8 heap level; zero-leak is not claimed from a single run.

## 2. Full Regression Results
- **`npm run typecheck`:** **passed**
- **`npm run build`:** **passed**
- **`npm run test:unit`:** **`57/57` files passed** (`252 passed | 7 skipped`; 7 live Ollama checks skipped while Ollama was stopped).
- **`npm run test:integration`:** **`4` passed, `1` skipped** (`19 passed | 1 skipped`; Docker unavailable).
- **Real Employer Submissions:** **`0`** (strictly prohibited during qualification).

## 3. Final Release Decisions
- **Controlled Local Career-Agent Beta:** **GO WITH NOTES**
- **Public Beta / Production Readiness:** **NO-GO** (unsigned macOS build, no notarization, Docker/Postgres CI gap, headless `FULLSCREEN` E2E, no signed auto-update pipeline)
- **Safe to Enable Locally:** Read-only discovery, isolated ATS inspection, provenance-backed form preparation, interactive Q&A, explicit per-application review, verified controlled filling.
- **Remains Prohibited:** Automatic real employer submission, legal-declaration autofill, CAPTCHA/MFA/auth bypass, arbitrary file uploads, blind post-submit retries.
