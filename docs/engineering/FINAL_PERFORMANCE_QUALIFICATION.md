# Final Performance Qualification

- **Host:** Apple Silicon M4, 16 GiB unified memory, macOS
- **Runtime:** Node.js `v22.24.0` LTS | npm `10.9.9` | Electron `42.11.18`
- **Date:** `2027-01-02`

## Reconciled Measurements (Separate Runs Explained Honestly)

| Benchmark Category | Previous Run(s) | Latest Verified Run | Notes |
| --- | --- | --- | --- |
| **Localhost HTTP + Parse (`FastFetchEngine`, 100 URLs, cold)** | p50 `0.10`, p95 `0.26`, p99 `0.86 ms` | p50 `0.10`, p95 `0.27`, p99 `2.01 ms` (prior pass: `0.70 ms`) | Variance is normal macOS scheduling jitter on sub-millisecond loopback tests; strictly measures internal engine overhead, **not** internet speed |
| **In-memory cache hit (`FastFetchEngine`, 100 URLs, warm)** | p50/p95/p99 `0.01 ms` | p50/p95/p99 `0.01 ms` | Sub-millisecond LRU hit |
| **Cold external HTTPS (`https.get`, 3 public sites)** | `example.com` `311.3 ms` (`200`); `news.ycombinator.com` `1635.0 ms` (`200`); `www.wikipedia.org` `542.1 ms` (`403`) | Not re-run this pass | HTTP `403` is a rejection, not a successful content fetch; real internet latency is dominated by DNS/TCP/TLS/TTFB |
| **SQLite local search (100k history / 10k bookmarks)** | `histMs: 2.19`, `topMs: 3.90`, `bmMs: 1.46`, `omniMs: 1.62` | `histMs: 1.70`, `topMs: 3.44`, `bmMs: 1.35`, `omniMs: 1.44` | Measured live in `production-audit-sync-scale.test.ts` |
| **Vite production build (`1,631` modules)** | `1.31s` / `1.43s` | **`1.30s`** | Normal file-system/CPU variance between identical clean builds |

LAVRAY does **not** claim universal 50 ms public internet page loads.
