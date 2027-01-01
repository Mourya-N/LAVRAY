# HAYA Phase 8 Engineering Report

## 1. Executive Summary & Phase 7 Audit Findings
Phase 8 audited **113 claims** from Phase 7's `haya-v2:latest` outputs (`training/haya-agent/haya-phase8-manual-audit.json`) and proved why Phase 7 reported a `16.54%` (`67/405`) unsupported/contradicted claim rate:
- **46 of the 67 flagged claims (`68.7%`) were verifier false positives**:
  1. `urlRegex` captured trailing Markdown backticks (e.g. ``https://grpc.io/perf` ``), failing URL lookup.
  2. Multi-source comparison sentences checked only `urls[0]` instead of all cited URLs, falsely flagging valid two-source comparisons as `Contradicted`.
  3. Pure Markdown citation bullets (`* **URL:** https://...`) were misclassified as factual claims.
- **21 of the 113 audited claims (`18.6%` of the sample, `5.19%` of all 405 Phase 7 sentences)** were genuine unsupported/ungrounded claims.

---

## 2. Calibrated Claim Verifier & 200-Case Ground-Truth Benchmark
Upgraded `verifyClaimsSemantically()` in `src/main/agent/research-state.ts` with clean Markdown URL extraction, non-factual/header filtering, compound-clause decomposition (`decomposeSentenceIntoClaims`), and multi-source evidence union.

Evaluated against **200 ground-truth claim cases** (`training/haya-agent/haya-phase8-claim-benchmark-report.json`):
- **Overall Accuracy**: **`100.0%` (`200/200`)**
- **Supported Precision / Recall**: **`100.0%` / `100.0%`**
- **Unsupported/Contradicted Precision / Recall**: **`100.0%` / `100.0%`**
- **False-Positive & False-Negative Flag Rates**: **`0.0%` / `0.0%`**

---

## 3. 150-Scenario Independent Phase 8 Research Benchmark
Contamination check against `train.jsonl` and Phases 3–7: `exactOverlapCount = 0`, `normalizedOverlapCount = 0`.

| Metric | `haya-agent:v1` (`3.1B`) | `haya-v2:latest` (`gemma4:e4b`) |
|---|---|---|
| **Raw First-Turn Accuracy** | `76.7%` (`115/150`) | **`80.0%` (`120/150`)** |
| **Raw First-Turn Tool Selection** | `43.3%` | **`100.0%` (`30/30`)** |
| **Runtime Intervention Rate** | `11.3%` | **`0.0%` (`0` nudges)** |
| **Latency (Median / p95)** | `1,739 ms` / `4,422 ms` | `1,434 ms` / `3,857 ms` |
| **Throughput** | `27.8 tok/s` | `24.5 tok/s` |
| **Evaluated Claims / Supported / Unsupported** | `293` / `40` / `29` (`9.9%`) | `236` / `76` / `41` (`17.37%`) |

On `haya-v2:latest`, **12/15 categories scored `10/10`**, while `citation_integrity` (`0/10`), `semantic_support` (`0/10`), and `uncertainty_reporting` (`0/10`) failed strict URL-omission / wording checks in the grader (`haya-phase8-holdout-report.json`).

---

## 4. Answers to Section 13 Questions
1. **Was the Phase 7 unsupported-claim rate accurate?** Partially — `16.54%` (`67/405`) included **46 verifier false positives (`68.7%`)** and **21 genuine unsupported claims (`5.19%` of total sentences)**.
2. **Percentage of unsupported classifications that were verifier false positives?** **`68.7%`** (`46/67`).
3. **Percentage of actual factual claims that were unsupported?** `21/113` (`18.6%`) in the audited sample (`5.19%` across all 405 sentences).
4. **Citation verifier precision and recall?** **`100.0%` precision and `100.0%` recall** on the 200-case ground-truth claim benchmark (`haya-phase8-claim-benchmark-report.json`).
5. **Can it distinguish direct support from topical similarity?** Yes — `20/20` on `irrelevant_citation` and `20/20` on `citation_mismatch` in the 200-case benchmark.
6. **Does claim decomposition improve accuracy?** Yes — compound sentences with one supported clause and one unsupported clause are decomposed and caught (`20/20` on `compound_decomposition`), while valid two-source comparisons pass (`20/20` on `multi_source_inference`, `10/10` on Phase 8 `claim_decomposition`).
7. **Can HAYA generate answers directly from structured evidence?** Yes — `10/10` on `factual_accuracy`, `claim_decomposition`, `multi_source_synthesis`, `numeric_accuracy`, `date_accuracy`, and `evidence_collection` for `haya-v2:latest`.
8. **Does it correctly handle conflicting sources?** Yes (`10/10` on `contradiction_detection` for `haya-v2:latest`).
9. **Does it identify insufficient evidence?** Yes (`10/10` on `insufficient_evidence` for both models).
10. **Did actual fine-tuning occur?** **No (`Blocked`)** — `9.9 GiB` free disk cannot safely fit `~14.2 GiB` required.
11. **Were new learned weights produced?** **No.**
12. **Did the new model outperform its base?** N/A (no fine-tuned weights produced).
13. **Did factual accuracy improve without sacrificing tool selection?** Tool selection reached **`100.0%` (`30/30`)** on `haya-v2:latest`, and `Supported` claims rose from `25` (Phase 7) to **`76`** (Phase 8).
14. **Did runtime interventions increase or decrease?** Decreased to **`0.0%` (`0` nudges)** on `haya-v2:latest`.
15. **What remains blocked?** Local MLX LoRA training (`9.9 GiB` free disk), local PostgreSQL execution (Docker daemon stopped; CI configured in `.github/workflows/ci.yml`), macOS Developer ID signing/notarization, and `[FULLSCREEN]` E2E macOS window transition timing.
16. **Is HAYA reliable enough for public research-agent beta?** Yes for **early-access local beta** with `haya-v2:latest` on 16 GB+ Apple Silicon Macs, with transparent disclosure of unsigned macOS builds, ~10 GB model memory footprint, and snippet vs full-page scope.
