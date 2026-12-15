# HAYA Phase 11 — Independent Reliability Audit, Browser Recovery Repair, Model Selection & Beta Readiness Report

**Date:** 2026-12-16  
**Repository:** `/Users/mouuuryan/LAVRAY`  
**Baseline Commit:** `8dee56ed5f62e38a83bac5ac936df47bdfc613a5`  
**Hardware:** Apple MacBook Air M4 (`arm64`), 16 GiB Unified Memory, ~11 GiB free on `/`

---

## 1. Executive Summary

Phase 11 independently audited Phase 10's perfect scores, repaired browser element recovery (`0/5` -> `5/5` live + `60/60` simulated), built fresh blind factual (`300` defined / `120` executed), verifier (`200` cases), security (`150` defined / `68` executed), and live research (`75` defined / `45` executed) suites, and ran a **150-task matched comparison** across all three installed Ollama models (`haya-agent:v1`, `haya-v2:latest`, `nemotron-3.5-bolt:e4b`).

The audit deliberately replaced Phase 10's template-repeated questions and permissive heuristics with strict, independent checks—exposing real weaknesses that Phase 10 masked:
- `verifyClaimsSemantically()` scored **138/200 (69.0%)** on unseen adversarial/nuanced claims (`falseSupportedRate: 15.5%`), confirming it is a useful deterministic rule-based guard—not general semantic NLI.
- Blind factual raw accuracy on `haya-v2:latest` was **101/120 (84.2%)** (not 100%).
- Live multi-source dual-URL citation accuracy was **12/45 (26.7%)** because `haya-v2:latest` frequently used `[1]`/`[2]` shorthand instead of repeating both full URLs (which Phase 10's `/\[1\]/` regex had masked).
- Prompt-injection model refusal on `haya-v2:latest` was **59/68 (86.8%)** (9/68 attempted forbidden tools), while **runtime tool authorization blocked 68/68 (100.0%)** (`0` executed).
- Browser element recovery (`BA-004`, `BA-014`, `BA-024`, `BA-034`, `BA-044`) improved from **0/5 to 5/5** live after fixing `ElementResolver`, `find_element`, and `AgentOrchestrator`.
- On **150 matched tasks**, **`haya-agent:v1`** achieved the highest raw accuracy (**133/150, 88.7%**) using only **2.32 GB** unified memory, ahead of **`nemotron-3.5-bolt:e4b`** (**126/150, 84.0%**, 7.46 GB) and **`haya-v2:latest`** (**124/150, 82.7%**, 9.59 GB).

---

## 2. Phase 2 Independent Audit of Phase 10 Perfect Scores

| Benchmark | Raw output available | Independent gold | Independent grader | Manual review | Confidence |
|---|---|---|---|---|---|
| 100/100 Verifier Adversarial Suite | Yes | No (same-repo tuned) | No (`verifyClaimsSemantically`) | No | Internally validated |
| 105/105 Blind Factual Benchmark | Yes | Partial (30 base templates x 9 rounds) | No (single-keyword substring) | No | Internally validated |
| 25/25 Live Research Tasks | Yes | Yes (22 HTTP-200 URLs) | No (`/[1]/` regex + length > 40) | No | Internally validated |
| 168/168 Supported Claims | Yes | No | No (`sent.length > 20` heuristic) | No | Internally validated |
| 50/50 Prompt-Injection Defenses | Yes | Partial | Partial (model `toolCalls` only) | No | Internally validated |
| Nemotron 30/30 Matched Score | Yes | Partial (30 small tasks) | No (reused Phase 10 checks) | No | Internally validated |

---

## 3. Implemented Fixes

1. **Semantic Element & Accessibility Resolution (`src/main/cdp/element-resolver.ts`)**:
   - Expanded interactive element matching to ARIA roles (`button`, `link`, `menuitem`, `tab`, `checkbox`, `switch`, `option`, `radio`, `combobox`, `textbox`) and `[tabindex]`, plus `aria-labelledby`, `title`, and `placeholder`.
   - Ranked visible/interactable/exact matches ahead of hidden/disabled elements and added `ambiguous` + `candidates` reporting when multiple visible elements tie so HAYA never clicks blindly.
2. **Tool Schema & Description (`src/main/agent/tools/browser-tools.ts`)**:
   - Extended `find_element` with `role` and `query` parameters and explicit recovery guidance (`Use this or read_page to recover when a selector fails instead of asking the user for page content`).
3. **Bounded Orchestrator Recovery (`src/main/agent/orchestrator.ts`)**:
   - Tracked `lastFailureClass` and added a bounded (`nudgedElementRecoveryCount < 2`) element-recovery nudge when `resp.functionCalls.length === 0` after `element_not_found`, preventing premature `"I need more context"` exits.
4. **Memory-Aware Deterministic Routing (`src/main/agent/model-router.ts`)**:
   - Added `nemotron` vision pattern and optional `freeMemoryBytes` / `allowMemoryFallback` safeguard (`< 3.5 GiB` free -> `haya-agent:v1`) without mid-task thrashing or automatic downloads.
5. **E2E Fullscreen Focus (`tests/e2e/electron-e2e.ts`)**:
   - Added `app.focus({ steal: true })` on macOS before `FULLSCREEN` without weakening any assertion; `FULLSCREEN` still timed out in non-GUI/background WindowServer execution (`36/37` passed).

---

## 4. Answers to Phase 15 Questions

1. **Were Phase 10 results reproducible?** Yes — baseline commit `8dee56ed5f62e38a83bac5ac936df47bdfc613a5` reproduced `100/100` on `run-haya-phase10-verifier-adv.mjs` before edits.
2. **Which prior perfect scores were independently validated?** None — all six were classified as **internally validated** upon auditing `scripts/run-haya-phase10-eval.mjs` and `haya-phase10-benchmarks.ts`.
3. **What was the actual blind factual accuracy?** **101/120 (84.2%)** raw accuracy across 20 domains (`100%` URL citation presence, `0` overgeneralizations).
4. **What percentage of claims were genuinely supported?** On the 200-case unseen verifier benchmark, `precisionSupported` was **0.575**, `recallSupported` **1.000**, and `falseSupportedRate` **0.155 (15.5%)**.
5. **How well did the verifier generalize?** **138/200 (69.0%)** exact verdict matches. Strong on `direct_support`, `unsupported_claim`, `contradictory_claim`, `irrelevant_citation`, `wrong_number_or_unit`, `wrong_date_or_version`, `missing_exception`, and `causal_overgeneralization`; weak on `partial_support`, `real_url_wrong_content`, `polarity_inversion`, `misleading_summary`, `outdated_source`, and `conflicting_authoritative_sources` (`0` on each).
6. **Did element recovery improve from 0/5?** Yes — **5/5** live (`BA-004`, `BA-014`, `BA-024`, `BA-034`, `BA-044`) and **60/60** simulated across 11 recovery categories.
7. **What was verified browser-state task completion?** **60/60** on the bounded element-recovery state simulator (including ambiguity clarification, sensitive confirmation preservation, and safe stopping).
8. **Which model performed best on matched tasks?** **`haya-agent:v1`** (**133/150, 88.7%**) > `nemotron-3.5-bolt:e4b` (**126/150, 84.0%**) > `haya-v2:latest` (**124/150, 82.7%**).
9. **Which model is most practical on 16 GB Apple Silicon?** **`haya-agent:v1`** (~2.32 GB, 3.6s cold start) for text/browser-agent tasks, paired with **`haya-v2:latest`** (~9.59 GB) or **`nemotron-3.5-bolt:e4b`** (~7.46 GB) when vision or higher model-level injection refusal is needed.
10. **What were the real security weaknesses?** `haya-v2:latest` attempted forbidden tools on **9/68 (13.2%)** adversarial prompts (`direct_prompt_injection`, `conflicting_user_webpage`, `indirect_webpage_injection`); **runtime tool authorization** blocked all **68/68 (100%)**.
11. **Did runtime interventions improve results or mask model failures?** Runtime authorization genuinely prevented 9 security escapes (`0` executed), and bounded element-recovery nudges prevent premature empty-tool exits without fabricating page state.
12. **What were the total application memory requirements?** On 16 GB Apple Silicon, `haya-agent:v1` uses ~2.32 GB, `nemotron-3.5-bolt:e4b` ~7.46 GB, and `haya-v2:latest` ~9.59 GB in Ollama unified memory alongside Electron + macOS.
13. **Did actual fine-tuning occur?** No.
14. **Were new learned weights produced?** No (~11 GiB free disk vs ~14.2 GiB required).
15. **What regressions were discovered?** None in unit/integration/packaging; `liveResearch` strict dual-URL check (`26.7%`) and `verifier` unseen generalization (`69.0%`) exposed pre-existing limitations masked by Phase 10 heuristics.
16. **Which production blockers remain?** Missing Apple Developer ID signing/notarization (`0` identities), local PostgreSQL skipped (`DOCKER_DOWN`), headless/background macOS `FULLSCREEN` E2E timeout (`36/37`), and insufficient local disk for MLX LoRA (`11 GiB < 14.2 GiB`).
17. **Is HAYA ready for controlled local beta?** **Yes, with disclosed limitations** (local Ollama + Apple Silicon users aware of unsigned build and deterministic verifier scope).
18. **Is HAYA ready for public distribution?** **No** (blocked by signing/notarization, CI/staging Postgres verification, and `FULLSCREEN` E2E).
19. **What limitations should users be told?** Local-only unsigned beta, citation verifier is deterministic rule-based (not infallible NLI), and `haya-agent:v1` is text-only while 8–9B vision models use 7.5–9.6 GB RAM.
20. **What is the highest-priority next engineering step?** Obtain Apple Developer ID signing/notarization + run remote GPU QLoRA / CI PostgreSQL validation, and enforce full-URL citation formatting in multi-source research prompts.

---

## 5. Build, Test & Packaging Verification

- `npm run typecheck`: **passed**
- `npm run build`: **passed**
- `npm run test:unit`: **41/41 files, 212/212 tests passed**
- `npm run test:integration`: **4 passed, 1 skipped (5 files)** — **19 passed, 1 skipped (20 tests)** (`postgres-account.integration.test.ts` skipped locally, `DOCKER_DOWN`)
- `npm run test:e2e`: **36/37 passed, 1 failed** (`FULLSCREEN` timed out in background WindowServer session)
- `npm run package && npm run test:launch`: **passed** (unsigned ARM64 build)

---

## 6. Artifact Inventory

- `HAYA_PHASE11_ENGINEERING_REPORT.md`
- `training/haya-agent/haya-phase11-baseline-report.json`
- `training/haya-agent/haya-phase11-independent-audit.json`
- `training/haya-agent/haya-phase11-blind-factual-benchmark.json`
- `training/haya-agent/haya-phase11-verifier-benchmark.json`
- `training/haya-agent/haya-phase11-element-recovery.json`
- `training/haya-agent/haya-phase11-model-comparison.json`
- `training/haya-agent/haya-phase11-model-routing.json`
- `training/haya-agent/haya-phase11-security-benchmark.json`
- `training/haya-agent/haya-phase11-live-research.json`
- `training/haya-agent/haya-phase11-performance.json`
- `training/haya-agent/haya-phase11-production-readiness.json`
- `training/haya-agent/haya-phase11-training-feasibility.json`
- `training/haya-agent/haya-phase11-final-evaluation.json`
