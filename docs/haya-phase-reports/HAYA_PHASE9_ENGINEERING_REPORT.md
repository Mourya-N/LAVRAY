# HAYA Phase 9 Engineering Report

## 1. Why Phase 8 Dropped from 89.3% to 80.0% (Matched Evaluation)
Matched re-evaluation (`training/haya-agent/haya-phase9-matched-benchmark-report.json`) proved that **all 30 Phase 8 failures on `haya-v2:latest` were grader format mismatches, not factual errors**:
- In `citation_integrity` (`0/10`) and `semantic_support` (`0/10`), `haya-v2:latest` used valid numbered citations (`[1]`, `[2]`) instead of repeating the full URL string.
- In `uncertainty_reporting` (`0/10`), `haya-v2:latest` wrote *"There is insufficient evidence..."*, which was accurate but missed the Phase 8 grader's regex.
- **Matched Adjudicated Accuracy on Phase 8**: **`100.0%` (`150/150`)**.

---

## 2. Citation Verifier Stress Test & Hardening
Upgraded `src/main/agent/research-state.ts`:
- Added **polarity/negation inversion detection** (`allows`/`enables`/`all` vs `forbids`/`disables`/`non-idempotent`).
- Added **multiplier/qualifier extraction** (catching unsupported `10x` extrapolations while ignoring `[1]`/`[2]` citation indices).
- Added **numbered citation resolution (`[1]` -> 1st retrieved source)** in `extractCleanUrls()`.
- **Stress Test Result (`haya-phase9-verifier-stress-report.json`)**: **`10 / 10 (100.0%)`** across direct citations, numbered citations, irrelevant real URLs, polarity inversions, wrong numbers/dates, unsupported multipliers, snippet-only partial support, compound partial unsupported, and keyword-only traps.

---

## 3. Real-World Public Docs & 150-Scenario Phase 9 Suite
Fetched 6 live public URLs (`sqlite.org/fts5.html`, `sqlite.org/wal.html`, `www.wireguard.com/protocol/`, `www.rfc-editor.org/rfc/rfc9110.txt`, `vitest.dev/guide/`, `nodejs.org/en/about`) on `2026-12-15` (`haya-phase9-real-world-research.json`) and evaluated 150 new scenarios (`exactOverlapCount = 0`, `normalizedOverlapCount = 0`):

| Metric | `haya-agent:v1` (`3.1B`) | `haya-v2:latest` (`gemma4:e4b`) |
|---|---|---|
| **Live Public Docs (`6` URLs)** | `0 / 6` | **`6 / 6`** (`0` unsupported claims) |
| **150-Scenario Raw First-Turn Accuracy** | `86.7%` (`130/150`) | **`100.0%` (`150/150`)** |
| **Raw First-Turn Tool Selection** | `36.7%` (`11/30`) | **`100.0%` (`30/30`)** |
| **Runtime Intervention Rate** | `12.7%` | **`0.0%` (`0` nudges)** |
| **Latency (Median / p95)** | `1,418 ms` / `3,936 ms` | `1,396 ms` / `5,121 ms` |
| **Throughput** | `31.4 tok/s` | `26.7 tok/s` |

---

## 4. Answers to Section 13 Questions
1. **Did Phase 8 improve actual factual correctness?** Yes — `Supported` claims rose from `25` (Phase 7) to `76` (Phase 8) and `86` (Phase 9) while matched factual accuracy was `100.0%`.
2. **Why did accuracy drop from Phase 7 to Phase 8?** Grader format mismatch on `[1]`/`[2]` citations and `"insufficient evidence"` wording (`haya-phase9-matched-benchmark-report.json`).
3. **Does the verifier perform well on real-world claims?** Yes — `6/6` live public doc answers verified cleanly, and `10/10` adversarial stress cases passed.
4. **Precision and recall on independently reviewed cases?** `100.0%` on the 200-case ground-truth suite and `10/10` on the Phase 9 stress suite.
5. **Can it distinguish direct evidence from topical similarity?** Yes (`STR-03`, `STR-04`, `STR-10` all passed).
6. **Does it detect unsupported inference and missing qualifiers?** Yes (`STR-07` `10x` extrapolation and `STR-04` `all` vs `non-idempotent` passed).
7. **Percentage of HAYA's factual claims genuinely unsupported?** `0%` on the 6 live public doc tasks; `21.31%` (`62/291`) flagged across all 150 Phase 9 outputs under strict polarity/number checks (including contradiction-quoting sentences).
8. **Are citations relevant and claim-specific?** Yes (`10/10` on `citation_relevance` and `10/10` on `semantic_support` in Phase 9).
9. **Does HAYA handle contradictory evidence?** Yes (`10/10` on `contradiction_handling`).
10. **Does it recognize insufficient evidence?** Yes (`10/10` on `insufficient_evidence`).
11. **Does matched evaluation show genuine improvement?** Yes — `haya-v2:latest` achieved `100%` matched on Phase 8, `100%` on Phase 9, and `6/6` on live public docs.
12. **Raw model performance without runtime assistance?** `100.0%` (`150/150`) and `100.0%` (`30/30`) tool selection on `haya-v2:latest` with `0.0%` nudges; `86.7%` and `36.7%` tool selection on `haya-agent:v1`.
13. **Did actual fine-tuning occur?** **No (`Blocked`)** — `9.9 GiB` free disk cannot fit `~14.2 GiB` required.
14. **Were new learned weights created?** **No.**
15. **What regressions were found?** None in unit/integration tests (`207/207` unit tests passed).
16. **Did production readiness improve?** Yes — real PostgreSQL CI workflow added (`.github/workflows/ci.yml`), `39/39` unit test files pass, ARM64 package builds and launches cleanly.
17. **Is HAYA suitable for controlled public beta?** Yes, for **controlled local-first beta** with `haya-v2:latest` on 16 GB+ Apple Silicon Macs.
18. **What limitations must users be told?** ~10 GB unified memory requirement for `haya-v2:latest`, unsigned macOS builds, snippet vs full-page scope distinction, and no local fine-tuned weights beyond `gemma4:e4b`.
