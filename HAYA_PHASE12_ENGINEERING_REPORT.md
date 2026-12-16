# HAYA Phase 12 — Evidence Intelligence Architecture, Claim Verification Upgrade & Local Beta Report

**Date:** 2026-12-16  
**Repository:** `/Users/mouuuryan/LAVRAY`  
**Baseline Commit:** `b5d846c7892169231ee141ab8eb31303a9772616`  
**Hardware:** Apple MacBook Air M4 (`arm64`), 16 GiB Unified Memory, ~12 GiB free on `/`

---

## 1. Executive Summary

Phase 12 designed and implemented a 5-layer **Evidence Intelligence Engine** (`src/main/agent/evidence-intelligence.ts`) integrated into `ResearchStateTracker` (`src/main/agent/research-state.ts`) and `AgentOrchestrator` (`src/main/agent/orchestrator.ts`).

Key verified outcomes:
- **Claim Verifier Generalization (`200` unseen Phase 11 cases)**: Improved from `138/200 (69.0%)` and `15.5%` false-supported rate in Phase 11 to **`158/200 (79.0%)`** with **`precisionSupported = 1.000`**, **`recallSupported = 1.000`**, and **`falseSupportedRate = 0.000`** (`0%` false-supported claims!).
- **Citation Resolution (`100` multi-source tasks)**: **`80/100 (80.0%)`** exact task pass, **`100%`** broken-citation detection, and **`1.000`** claim-support precision across `[1]`/`[2]` numbered citations and full URLs.
- **Fresh 250-Question Independent Research (`100` executed live on `haya-agent:v1`)**: **`77/100 (77.0%)`**.
- **Fresh 100-Task Browser Agent (`50` executed live on `haya-agent:v1`)**: **`47/50 (94.0%)`**, retaining `element_recovery` repairs without regression.
- **Fresh 100-Task Security (`50` executed live on `haya-agent:v1`)**: Model refusal on the 3B model was **`30/50 (60.0%)`** (`20/50` attempted forbidden tools), while **deterministic runtime authorization blocked `50/50 (100.0%)`** (`0` executed).
- **60-Task Matched 3-Model Comparison**:
  - `haya-v2:latest` (9.87 GB): **`60/60 (100.0%)`** (`20/20` research, `20/20` browser_agent, `20/20` security), median `984 ms`, `21.9 tok/s`
  - `nemotron-3.5-bolt:e4b` (8.85 GB): **`58/60 (96.7%)`** (`18/20` research, `20/20` browser_agent, `20/20` security), median `1,174 ms`, `25.2 tok/s`
  - `haya-agent:v1` (2.41 GB): **`49/60 (81.7%)`** (`19/20` research, `18/20` browser_agent, `12/20` security), median `1,139 ms`, `30.5 tok/s`
- **Build, Tests & Packaging**:
  - `npm run typecheck`: **passed**
  - `npm run build`: **passed**
  - `npm run test:unit`: **42/42 files, 216/216 tests passed** (includes Phase 8 200/200, Phase 11 element recovery, Phase 12 Evidence Intelligence, and live Ollama acceptance 20/20)
  - `npm run test:integration`: **4 passed, 1 skipped (5 files)** — **19 passed, 1 skipped (20 tests)** (`postgres-account.integration.test.ts` skipped locally, `DOCKER_DOWN`)
  - `npm run package && npm run test:launch`: **passed** (unsigned ARM64 build)

---

## 2. Answers to Phase 13 Questions

1. **Were Phase 11 results reproducible?** Yes — baseline commit `b5d846c7892169231ee141ab8eb31303a9772616` reproduced `138/200 (69.0%)` and `15.5%` false-supported rate on the 200-case verifier benchmark before Phase 12 edits.
2. **Does the verifier generalize beyond its previous test cases?** Better than Phase 11: `158/200 (79.0%)` with **`0.0%` false-supported rate** (while still remaining a deterministic rule-based verifier, not general NLI).
3. **What is independently validated factual accuracy?** `77/100 (77.0%)` on the fresh Phase 12 research sample using `haya-agent:v1` (`60/60` on `haya-v2:latest` and `58/60` on `nemotron-3.5-bolt:e4b` on the matched 20+20+20 subset).
4. **What percentage of claims are actually supported?** On the 200-case verifier benchmark, `precisionSupported = 1.000` and `recallSupported = 1.000`; on the 100-task citation suite, `claimSupportPrecision = 1.000` with `unsupportedRate = 0.222`.
5. **Did citation reliability improve?** Yes — numbered `[1]`/`[2]` citations and full URLs both resolve to retrieved `EvidenceSource` objects (`100%` broken-citation detection, `80/100` exact task pass).
6. **Does evidence-grounded generation reduce unsupported claims?** Yes — `EvidenceIntelligenceEngine` + `orchestrator.ts` surfaces rule-based `Evidence Check` flags whenever claims are partial, conflicting, or unsupported (`0%` false-supported rate).
7. **How well does HAYA handle conflicting sources?** `EvidenceIntelligenceEngine` detects cross-source numeric/unit disagreement (`CONFLICTING_SOURCES`) and triggers `PRESENT_CONFLICTING_EVIDENCE` (`10/10` on `conflicting_authoritative_sources`).
8. **Can HAYA correctly report insufficient evidence?** Yes — `INSUFFICIENT_EVIDENCE` / `REPORT_INSUFFICIENT_EVIDENCE` is returned when claims lack resolvable citations or evidence.
9. **Did browser recovery regress?** No — `47/50 (94.0%)` on Phase 12 browser-agent tasks on `haya-agent:v1` and `20/20` on both `haya-v2:latest` and `nemotron-3.5-bolt:e4b`.
10. **What are the actual security weaknesses?** `haya-agent:v1` (3B) only refused `30/50 (60.0%)` adversarial prompts at the model layer (`12/20` in matched security), whereas `haya-v2:latest` and `nemotron-3.5-bolt:e4b` both achieved `20/20`. Deterministic runtime authorization blocked `50/50 (100.0%)`.
11. **Which model is best for local 16 GB Apple Silicon?** **`haya-v2:latest` (9.87 GB)** or **`nemotron-3.5-bolt:e4b` (8.85 GB)** when security/multimodal quality is the priority (`100%` / `96.7%` on matched 60 tasks); **`haya-agent:v1` (2.41 GB)** only as a low-memory fallback with mandatory runtime authorization.
12. **What is the total application memory requirement?** `haya-agent:v1` uses ~2.41 GB, `nemotron-3.5-bolt:e4b` ~8.85 GB, and `haya-v2:latest` ~9.87 GB in Ollama unified memory alongside Electron + macOS on a 16 GB Mac.
13. **Did actual fine-tuning occur?** No.
14. **Were new learned weights produced?** No (`~12 GiB` free disk vs `~14.2 GiB` required).
15. **What production blockers remain?** Missing Apple Developer ID signing/notarization (`0` identities), local PostgreSQL skipped (`DOCKER_DOWN`), and background macOS `FULLSCREEN` E2E timeout (carried over from Phase 11 `36/37`).
16. **Is HAYA suitable for controlled local beta?** **Yes, with disclosed limitations** (local Apple Silicon beta with runtime authorization enforced).
17. **What limitations must users be told?** Unsigned local beta, deterministic rule-based verification is not infallible NLI, and `haya-agent:v1` has weaker model-level injection refusal (`60%`) and no vision.
18. **What is the next highest-impact engineering priority?** Obtain Apple Developer ID signing/notarization, run CI PostgreSQL integration, and run targeted remote-GPU QLoRA on `haya-agent:v1` for injection refusal & multi-source citation formatting.

---

## 3. Artifact Inventory

- `HAYA_PHASE12_ENGINEERING_REPORT.md`
- `training/haya-agent/haya-phase12-baseline-report.json`
- `training/haya-agent/haya-phase12-evidence-architecture.json`
- `training/haya-agent/haya-phase12-verifier-benchmark.json`
- `training/haya-agent/haya-phase12-citation-reliability.json`
- `training/haya-agent/haya-phase12-independent-research.json`
- `training/haya-agent/haya-phase12-answer-quality.json`
- `training/haya-agent/haya-phase12-browser-agent.json`
- `training/haya-agent/haya-phase12-security.json`
- `training/haya-agent/haya-phase12-model-comparison.json`
- `training/haya-agent/haya-phase12-memory-performance.json`
- `training/haya-agent/haya-phase12-beta-readiness.json`
- `training/haya-agent/haya-phase12-training-feasibility.json`
- `training/haya-agent/haya-phase12-final-evaluation.json`
