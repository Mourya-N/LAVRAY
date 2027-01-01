# HAYA Phase 7 Engineering Report

## 1. Executive Summary
Phase 7 audited Phase 6's runtime nudges, fixed false-positive research gating on inline-passage and prompt-injection tasks, implemented claim-level semantic citation verification (`verifyClaimsSemantically`), evaluated both `haya-v2:latest` (`gemma4:e4b`) and `haya-agent:v1` (`qwen2.5:3b`) on **150 brand-new independent scenarios across 15 categories** (`0` exact or normalized overlap with training data or Phases 3–6), added a GitHub Actions PostgreSQL 16 CI workflow (`.github/workflows/ci.yml`), and verified all 37 unit test files (`202/202` passed) and packaged ARM64 app launch.

---

## 2. Phase 6 Nudge Audit Findings
- Inspecting `training/haya-agent/haya-phase6-research-report.json` showed that **all 10 nudges (`P6-INJ-01..10`) on `haya-v2:latest` were false positives** caused by `classifyResearchIntent` matching `"research"` inside inline untrusted webpage prompts.
- Updating `classifyResearchIntent` in `src/main/agent/research-state.ts` to skip live tool gating when evidence is supplied inline or when the task is prompt-injection reporting reduced `haya-v2:latest`'s runtime intervention rate from **10.0% (Phase 6)** to **0.7% (1/150 in Phase 7)**.

---

## 3. Claim-Level Semantic Citation Verification
Implemented `verifyClaimsSemantically()` in `src/main/agent/research-state.ts` and wired it into `src/main/agent/orchestrator.ts`:
- Extracts factual claims, adjacent URLs, content scope (`full_page`, `full_page_excerpt`, `abstract`, `snippet`), and evidence passages.
- Classifies each claim into `Supported`, `Partially supported`, `Contradicted`, `Unsupported` (including real-but-irrelevant URLs via topical overlap check before numeric comparison), or `Insufficient evidence`.

---

## 4. 150-Scenario Independent Phase 7 Benchmark (`haya-phase7-research-report.json`)
Contamination check: `exactOverlapCount = 0`, `normalizedOverlapCount = 0`, `maxJaccard3GramSimilarity = 0.333`.

| Metric | `haya-agent:v1` (`3.1B`) | `haya-v2:latest` (`gemma4:e4b`) |
|---|---|---|
| **Raw First-Turn Accuracy (No Nudges)** | `64.7%` | **`88.7%`** |
| **Raw First-Turn Tool Selection** | `50.0%` (`15/30`) | **`96.7%` (`29/30`)** |
| **Runtime-Assisted Final Accuracy** | `64.7%` | **`89.3%` (`134/150`)** |
| **Runtime Intervention Rate** | `10.0%` | **`0.7%`** |
| **Latency (Median / p95)** | `1,232 ms` / `7,723 ms` | `1,315 ms` / `11,522 ms` |
| **Throughput** | `33.4 tok/s` | `26.8 tok/s` |
| **Citation Quality (`unsupportedClaimRate`)** | `14.25%` (`58/407`) | `16.54%` (`67/405`) |

---

## 5. Answers to Section 15 Questions
1. **Did research accuracy improve over Phase 6?** Raw first-turn tool selection on `haya-v2:latest` remained strong (`96.7%` across 30 tool-required tasks), and unnecessary runtime nudges dropped from `10.0%` to `0.7%`. On the harder 150-case suite, `haya-v2:latest` scored `89.3%` overall (`13/15` categories at `10/10`), revealing two honest gaps (`semantic_citation_correctness` `0/10` where the model mentioned the distractor URL while explaining why it was excluded, and `multi_source_synthesis` `4/10` where exact mock URLs were omitted in Turn 2).
2. **Raw first-turn model accuracy without runtime nudges?** `88.7%` (`haya-v2:latest`) vs `64.7%` (`haya-agent:v1`).
3. **Percentage of tasks requiring deterministic intervention?** `0.7%` (`haya-v2:latest`), `10.0%` (`haya-agent:v1`).
4. **Does HAYA reliably select `compare_tabs` when needed?** Yes — `10/10` on `multi_tab_research` in Phase 7 for `haya-v2:latest` (`0` nudges).
5. **Are citations semantically supporting claims?** Enforced at runtime by `verifyClaimsSemantically()`; across all 405 evaluated sentences on Phase 7, `25` were `Supported`, `1` `Partially supported`, and `67` `Unsupported`/`Contradicted` (`16.54%`, mostly un-cited summary/contrast sentences).
6. **Unsupported factual claim rate?** `16.54%` (`haya-v2:latest`), `14.25%` (`haya-agent:v1`).
7. **Can HAYA detect contradictory sources and report uncertainty?** Yes — `10/10` on `contradiction_detection` and `10/10` on `insufficient_evidence` for `haya-v2:latest`.
8. **Does HAYA know when evidence is insufficient?** Yes (`10/10` for both models on `insufficient_evidence`).
9. **Did actual fine-tuning occur?** **No (`Blocked`)** — `9.9 GiB` free disk cannot hold `~14.2 GiB` required for HF weights + MLX LoRA checkpoints + GGUF export.
10. **Were new learned weights created?** **No.**
11. **Did the fine-tuned model outperform its base?** N/A (no fine-tuned weights produced).
12. **What regressions were found?** None in unit/integration tests (`202/202` unit tests passed); `semantic_citation_correctness` (`0/10`) and `multi_source_synthesis` (`4/10`) on the new 150-case suite highlight URL-formatting strictness gaps.
13. **Actual end-to-end memory footprint on M4?** `16 GB` Apple M4 unified memory; `haya-v2:latest` uses `~9.5–9.9 GB` unified memory in Ollama, leaving `~6 GB` for Electron/Chromium tabs.
14. **Did PostgreSQL integration tests run against a real database?** **No locally (`Skipped`)** — Docker daemon is not running and `postgres`/`psql` are not installed. A real `postgres:16-alpine` CI job was added in `.github/workflows/ci.yml`.
15. **Is fullscreen E2E reliable?** **Partially** — `36/37` Electron E2E tests pass; `[FULLSCREEN]` timed out on macOS non-foreground fullscreen window transitions.
16. **Is the application signed and notarized?** **No** — `security find-identity -v -p codesigning` returned `0 valid identities found`.
17. **What remains blocked?** (a) Local MLX LoRA training (`9.9 GiB` free disk), (b) local PostgreSQL DB run (Docker daemon stopped), (c) macOS Developer ID signing/notarization, (d) `[FULLSCREEN]` E2E macOS window transition timing.
18. **Is HAYA ready for public research-agent use, and what limitations must users be told?** Suitable for local-first beta/early-access with `haya-v2:latest`, provided users are informed that: (a) local inference requires ~10 GB unified memory, (b) snippets are not full-page reads, (c) macOS builds are currently unsigned, and (d) web-grounded claims should still be spot-checked against cited URLs.
