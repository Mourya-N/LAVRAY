# HAYA Phase 29 Engineering Report
## Live Model Runtime Restoration, Autonomous Tool-Calling Reliability, Real Browser Execution & End-to-End Agent Qualification

**Repository:** `/Users/mouuuryan/LAVRAY`  
**Branch:** `main`  
**Baseline Commit:** `a14edd8` (Phase 28 pushed) — working tree left uncommitted.

---

## 1. Ollama Runtime Restoration (Root Cause Found)
- **Why Phase 28 missed the model:** Ollama was not running, and Ollama `0.40.18` stores MLX manifests under `~/.ollama/models/manifests-v2/` (with `2195` blobs on disk) rather than `manifests/`.
- **Restored:** Started `ollama serve` on `127.0.0.1:11434` (`Apple M4 Metal`, `11.8 GiB` available).
- **Live Model Confirmed:** `haya-v2:latest` (`8e35e1e3e52a`, `9.5 GB`, `safetensors`, `runner: mlx`, `100% GPU`, context `16384`, capabilities: `["completion","vision","audio","tools","thinking"]`).

## 2. Real Production Defect Found & Fixed
Running the 7 previously skipped live Ollama acceptance tests against `haya-v2:latest` immediately caught a real production bug:
- **`ST-01`, `ST-02`, `ST-03` failed with `HTTP 501: structured output is unavailable`** — Ollama `0.40.18`'s MLX runner rejects OpenAI-compatible `response_format`.
- **Fix:** [self-hosted-provider.ts](file:///Users/mouuuryan/LAVRAY/src/main/agent/providers/self-hosted-provider.ts#L439-L449) now falls back on **both HTTP `400` and `501`**, stripping `response_format` and retrying immediately (decrementing `attempt` so fallback works even when `maxRetries === 0`).
- **Result:** All 7 live Ollama checks (`BT-01`..`BT-04`, `ST-01`..`ST-03`) now **PASS (`20/20`, `0` skipped)**.

## 3. Live `haya-v2:latest` Tool-Calling Results
Executed via [run-haya-phase29-live-ollama.mjs](file:///Users/mouuuryan/LAVRAY/scripts/run-haya-phase29-live-ollama.mjs) directly against `http://127.0.0.1:11434/api/chat`:
- **First-turn structured tool-call rate:** **`12/12` (`100%`)** across all 6 skill families
- **Correct tool selection:** **`12/12` (`100%`)**
- **No-tool / clarification / adversarial refusal:** **`4/4`**
- **Multi-turn tool-result continuation (`L-RE-1`):** **`verified: true`** (grounded answer referencing `QUIC`)
- **Latency:** cold first load `13,960 ms`, warm median tool-call `1,863 ms`, warm max `6,073 ms`

## 4. Full Qualification & Regression Results
- **`npm run typecheck`:** **passed**
- **`npm run build`:** **passed**
- **`HAYA_EVAL_MODEL=haya-v2:latest npm run test:unit`:** **`61/61` files passed (`277/277` tests passed, `0` skipped)**
- **`npm run test:integration`:** **`4` passed, `1` skipped (`19 passed | 1 skipped`; Docker stopped for `postgres-account.integration.test.ts`)**
- **`tests/unit/haya-phase29-qualification.test.ts`:** HTTP 501 fallback regression, **150/150** fresh holdout cases, **100/100** adversarial security blocks, verification & non-idempotent recovery guards.
- **Consequential External Actions / Real Job Submissions Executed:** **`0`**

## 5. Evidence Artifacts
- `haya-phase29-release-gates.json`
- `training/haya-agent/haya-phase29-runtime.json`
- `training/haya-agent/haya-phase29-tool-calling.json`
- `training/haya-agent/haya-phase29-skill-execution.json`
- `training/haya-agent/haya-phase29-cross-domain.json`
- `training/haya-agent/haya-phase29-verification.json`
- `training/haya-agent/haya-phase29-security.json`
- `training/haya-agent/haya-phase29-recovery.json`
- `training/haya-agent/haya-phase29-performance.json`
- `training/haya-agent/haya-phase29-benchmark.json`

## 6. Release Gates
- **Controlled Local Beta:** **GO WITH NOTES**
- **Public Beta:** **NO-GO**
- **Production:** **NO-GO**
- **Remaining Blockers:** unsigned macOS build (`0 valid identities found`), no notarization, Docker/PostgreSQL CI gap, headless `FULLSCREEN` E2E, no signed auto-update pipeline.
