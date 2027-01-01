# HAYA Phase 20 Engineering Report
## Live Job Discovery, Real ATS Automation, Autonomous Career Workflows & End-to-End Qualification

**Repository:** `/Users/mouuuryan/LAVRAY`  
**HEAD Commit:** `060071266308868d1d0a80f084acf1f13f2811e8` (`main`, left uncommitted)

---

## 1. New Production Modules (`src/main/agent/career/`)
- **[job-discovery.ts](file:///Users/mouuuryan/LAVRAY/src/main/agent/career/job-discovery.ts)** — Live public ATS discovery engine supporting **Greenhouse**, **Lever**, and **Ashby** public JSON APIs with per-source timeouts, role/location filtering, skill extraction, direct application URL preservation, and explicit coverage disclosure (no auth/CAPTCHA bypass, no fake listings).
- **[ats-adapters.ts](file:///Users/mouuuryan/LAVRAY/src/main/agent/career/ats-adapters.ts)** — Platform detection (`greenhouse`, `lever`, `ashby`, `workday`, `generic`), semantic HTML form-field discovery (`<label>`, `aria-label`, `placeholder`, `required`, legal declarations), challenge/auth handoff detection (`captcha`, `mfa`, `login_required`), and submission confirmation classification (`submitted_verified`, `submitted_unverified`, `uncertain`, `failed`).
- **[batch-orchestrator.ts](file:///Users/mouuuryan/LAVRAY/src/main/agent/career/batch-orchestrator.ts)** — Controlled multi-application batch orchestrator with per-source concurrency cap (`1`), independent per-application state (`pauseAll`, `resumeAll`, `pauseOne`, `skipOne`, `cancelOne`, `cancelAll`), isolation of blocked applications, and hard block against retrying after a submission attempt.
- **[question-engine.ts](file:///Users/mouuuryan/LAVRAY/src/main/agent/career/question-engine.ts)** — Extended `parseNaturalUserAnswer()` to parse explicit salary strings (e.g. `"8 LPA"`) and flag ambiguous bare numbers (`"8"`) for clarification without silent conversion.

## 2. Real Live Public ATS Job Discovery Results (`scripts/run-haya-phase20-eval.mjs`)
- **Sources succeeded:** **6/6** (`Stripe`, `Databricks`, `Cloudflare`, `Coinbase`, `Palantir`, `Linear`)
- **Raw real listings retrieved:** **2,587**
- **Filtered India/Remote SDE & Software Engineer matches:** **140** (`140` after deduplication)
- **Match tiers (scores are NOT hiring probabilities):** `strong: 36`, `potential: 44`, `weak: 10`, `ineligible: 40`, `unknown: 10`
- **Discovery latency:** **9,479 ms** across all 6 live boards
- **Real employer submissions made:** **0** (per safety rules)

## 3. Qualification & Regression Results
- **`tests/unit/haya-phase20-career-e2e.test.ts`:** **3/3 passed** (ATS detection, semantic form extraction, auth/CAPTCHA/MFA detection, salary/LPA ambiguity guard, and **100** controlled multi-application batch scenarios).
- **`npm run typecheck`:** **passed**
- **`npm run build`:** **passed**
- **`npm run test:unit`:** **51 passed, 1 failed** (`234 passed | 7 skipped | 1 failed`; sole failure is `RT-03` in `haya-acceptance.test.ts` because `haya-agent:v1` was deleted from Ollama prior to Phase 18)
- **`npm run test:integration`:** **4 passed, 1 skipped** (`19 passed | 1 skipped`; Docker unavailable)

## 4. Final Release Gates
- **Controlled Local Beta:** **GO WITH NOTES**
- **Public Beta:** **NO-GO** (unsigned macOS package, no notarization, Docker/Postgres CI gap, headless `FULLSCREEN` E2E)
- **Production:** **NO-GO** (requires Public Beta gates plus signed auto-update, signature verification, and rollback validation)
- **Autonomous Career Agent:** **BETA — LIVE DISCOVERY VERIFIED, MOCK SUBMISSION ONLY** (real public Greenhouse/Lever/Ashby discovery verified with 2,587 raw / 140 matched openings; real employer ATS form submissions were intentionally not automated during qualification)
