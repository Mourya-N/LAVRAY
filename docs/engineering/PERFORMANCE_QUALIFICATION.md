# LAVRAY Performance Qualification

- **Host:** Apple Silicon M4, 16 GiB RAM, macOS, Node `v22.24.0` LTS, Electron `42.11.18`

| Benchmark Category | Requests | Conditions | Measured Latency |
| --- | --- | --- | --- |
| **Localhost HTTP + Parse** (`FastFetchEngine`) | 100 | Cold loopback (`127.0.0.1`), keep-alive, HTML→Markdown + metadata + links | p50 **`0.10 ms`**, p95 **`0.26 ms`**, p99 **`0.86 ms`** |
| **In-Memory Cache Hit** (`FastFetchEngine`) | 100 | Warm LRU cache | p50 **`0.01 ms`**, p95 **`0.01 ms`**, p99 **`0.01 ms`** |
| **Cold External HTTPS** (`https.get`) | 3 | Public internet (no browser UA) | `example.com`: **`311.3 ms`** (`200`, `577 B`); `news.ycombinator.com`: **`1635.0 ms`** (`200`, `32,072 B`); `www.wikipedia.org`: **`542.1 ms`** (`403`, `126 B`) |
| **Local SQLite Search** (100k history / 10k bookmarks) | — | Local FTS5 + B-tree | `histMs: 1.77`, `topMs: 3.47`, `bmMs: 1.43`, `omniMs: 1.81` |

## Methodology Note

- Localhost benchmarks strictly measure LAVRAY's internal engine overhead (HTTP framing, HTML parsing, Markdown conversion, metadata extraction, caching).
- Real internet navigation is dominated by external DNS, TCP, TLS, and origin server TTFB, plus Chromium CSS/JS/GPU work in Full Browser Mode. LAVRAY does **not** claim universal 50 ms public internet load times.
