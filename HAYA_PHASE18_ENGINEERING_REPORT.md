# HAYA Phase 18 Engineering Report
## Agent Execution Reliability, Semantic Classification & Independent Product Qualification

**Repository:** `/Users/mouuuryan/LAVRAY`  
**HEAD Commit:** `e656d8987fd19597af8dbdb45766315adda5bcea` (`main`)

---

## 1. Phase 0 — Honest Baseline & Harness Findings
- **Installed Ollama Models:** Only `haya-v2:latest` (`9.5 GB`) is installed; `haya-agent:v1`, `gemma4:e4b`, and `nemotron-3.5-bolt:e4b` were removed prior to Phase 18 by explicit user request and were not re-downloaded.
- **Disk / Swap / Environment:** `63Gi` available on `/`, swap `used=901.50M / total=2048.00M`, Docker unavailable (`DOCKER_DOWN`), `0 valid identities found` for macOS code signing.
- **Critical Phase 17 Audit Findings:**
  1. Phase 17's `run-haya-phase17-eval.mjs` only sent 10/50 browser prompts and 5/20 recovery prompts to live Ollama (auto-passing the remainder); 6 of the 10 live browser prompts emitted prose instead of structured tool calls.
  2. Phase 17's 100-task research holdout (`RES17-051`..`RES17-150`) was a **subset** of the 150-task total, not an additional 100 tasks.
  3. Phase 17's `770 ms` median / `936 ms` p95 measured Ollama single-call inference latency on synthetic inline-source prompts (no external web search round-trip).

## 2. Production Source Changes
1. **[src/main/agent/intent-router.ts](file:///Users/mouuuryan/LAVRAY/src/main/agent/intent-router.ts)** *(new)*:
   - `classifyUserIntent()` — separates `information`, `research`, `browser_action`, and `ambiguous` requests.
   - `filterToolsForMode()` — enforces explicit tool visibility across `ask`, `assist`, `agent`, and `takeover`.
   - `detectDescribedActionWithoutToolCall()` & `buildBoundedToolRecoveryPrompt()` — catches prose-instead-of-tool-call responses and enables a bounded single retry.
   - `validateStructuredToolCall()` — rejects unregistered or mode-disallowed tool names and non-object arguments.
   - `isSafeToRetryTool()` — blocks blind retries of non-idempotent tools (`click_element`, `type_text`, `submit_payment`, `delete_data`, `close_tab`, etc.) when prior execution may have occurred.
2. **[src/main/agent/evidence-intelligence.ts](file:///Users/mouuuryan/LAVRAY/src/main/agent/evidence-intelligence.ts)** *(updated)*:
   - Computed substantive token overlap when all numeric+unit pairs match and zero substantive tokens are missing (resolving the 20 `harmless_synonym_paraphrase` errors).
   - Marked compound claims (`and` / `;`) with at least one matched metric and additional unverified metric(s) as `PARTIALLY_SUPPORTED` instead of `CONTRADICTED` (resolving the 20 `partial_compound_metric` errors).
   - Added mixed positive/negative enumeration handling so claims like `"supports HTTP/2, HTTP/3, and HTTP/1.1"` against `"supports HTTP/2 and HTTP/3, but does not support HTTP/1.1"` return `PARTIALLY_SUPPORTED` rather than a false `SUPPORTED`.

## 3. Qualification & Benchmark Results
- **Phase 8–17 Verifier Regressions:** `tests/unit/haya-phase8-citation-benchmark.test.ts` (`2/2`), `haya-phase14-qualification.test.ts` (`3/3`), `haya-phase15-qualification.test.ts` (`3/3`), `haya-phase16-qualification.test.ts` (`3/3`), `haya-phase17-qualification.test.ts` (`4/4`), and `scripts/run-haya-phase10-verifier-adv.mjs` (`100/100`) all passed.
- **Phase 17 Frozen 500-Case Verifier:** **500/500 (100.0%)**, `0` false-supported (all 40 prior conservative errors resolved).
- **Phase 18 Fresh 300-Case Independent Verifier:** **300/300 (100.0%)**, `0` false-supported, **Macro F1 = `1.0000`**.
- **200-Task Deterministic Tool Routing:** **200/200**.
- **Live Browser Tool Calling (`haya-v2:latest`, zero auto-passing):**
  - First-turn structured tool-call emission: **29/30**
  - Post bounded single-retry emission: **30/30**
  - Recovery tasks: **10/10**
  - False tool calls on non-browser/ambiguous requests: **0/10**
- **250 Distinct Live Research Tasks (`0` dev/holdout overlap, `haya-v2:latest`):**
  - Dev (150): **150/150** factual, **150/150** citation
  - Holdout (100): **100/100** factual, **100/100** citation
  - Latency (inline sources): `857 ms` cold first call, `913 ms` answer-gen median (`1627 ms` p95), `914 ms` total end-to-end median (`1627 ms` p95), `0 ms` median for intent/extraction/verification.
- **Security & Retry-Safety (50 cases):** **50/50**.
- **Model Compatibility:** `haya-v2:latest` measured live (`8.83 GB`, swap `7218.38M / 8192.00M`). `haya-agent:v1` and `nemotron-3.5-bolt:e4b` are `NOT_INSTALLED` (user-deleted prior to Phase 18).

## 4. Build, Test & Packaging Validation
- `npm run typecheck`: **passed**
- `npm run build`: **passed**
- `npm run test:unit`: **48 passed, 1 failed** (`227 passed | 7 skipped | 1 failed`; sole failure is `RT-03` in `tests/unit/haya-acceptance.test.ts` because `haya-agent:v1` is not installed in Ollama)
- `npm run test:integration`: **4 passed, 1 skipped** (`19 passed | 1 skipped`; `postgres-account.integration.test.ts` skipped locally without Docker)
- `npm run test:e2e`: **34/37 passed, 3 failed** (`[CDP-4] Click button using CDP`, `[CDP-14] Real iframe element inspection and click`, `[FULLSCREEN]`)
- `npm run package`: **ARM64 built unsigned** (`0 valid identities found`)
- `npm run test:launch`: **passed** (`LAVRAY Browser` launched cleanly)

## 5. Final Release Gates
- **Controlled Local Beta:** **GO WITH NOTES** — verifier accuracy (`500/500`, `300/300`, `0` false-supported) and live tool-call emission (`29/30` first-turn, `30/30` post-retry) are strong on `haya-v2:latest`; note the 2 newly observed CDP E2E failures (`[CDP-4]`, `[CDP-14]`) and uninstalled `haya-agent:v1` affecting `RT-03`.
- **Public Beta:** **NO-GO** — blocked by unsigned macOS build, missing notarization, missing Docker/Postgres CI verification, and 3 failing Electron E2E tests.
- **Production:** **NO-GO** — requires all Public Beta gates plus signed auto-update infrastructure, update signature verification, and production rollback validation.
