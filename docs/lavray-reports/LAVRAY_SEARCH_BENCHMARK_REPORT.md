# LAVRAY Search Benchmark Report

**Baseline Commit:** `5ad46cb91c834fc68a6d987900db8b077c0eeeac`  
**Command:** `npm run test:integration` & `npm run test:unit`

## 100,000 History + 10,000 Bookmarks Scale Benchmark
| Metric | Target | Measured | Status |
|---|---:|---:|---|
| History search (`histMs`) | ≤ 30 ms | **`1.79 ms`** | **PASS** |
| Top sites (`topMs`) | ≤ 30 ms | **`3.56 ms`** | **PASS** |
| Bookmark search (`bmMs`) | ≤ 30 ms | **`1.39 ms`** | **PASS** |
| Omnibox autocomplete (`omniMs`) | ≤ 150 ms | **`1.71 ms`** | **PASS** |

## Search Quality Suites
- `tests/unit/search-pipeline-comprehensive.test.ts` — **PASS**
- `tests/unit/search-eval.test.ts` — **PASS**
- `tests/unit/independent-search-and-self-hosted-ai.test.ts` — **PASS**
- `tests/integration/search-background.integration.test.ts` — **PASS**
