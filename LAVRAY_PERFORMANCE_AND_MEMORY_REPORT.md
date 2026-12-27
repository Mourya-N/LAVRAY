# LAVRAY Performance & Memory Report

**Hardware:** Apple MacBook Air M4, 16 GB unified memory · **Disk Free:** `63Gi` · **Swap:** `3598.44M / 5120.00M`

| Workload | Metric | Measured |
|---|---|---:|
| Production build (`vite`) | Renderer build time | `1.32 s` |
| Renderer main bundle | `dist/renderer/assets/index-*.js` | `483.52 kB` (gzip `129.02 kB`) |
| Local Search (`100k` history, `10k` bookmarks) | `histMs` / `topMs` / `bmMs` / `omniMs` | `1.82` / `3.66` / `1.43` / `1.61 ms` |
| Search Quality (`110`-query benchmark) | `ndcgAt10` / `mrr` / `p50` / `p95` | `0.9888` / `1.0000` / `0.744 ms` / `1.568 ms` |
| HAYA `haya-v2:latest` (MLX 9.5 GB) | Cold load (`BT-01`) | `12,186 ms` |
| HAYA `haya-v2:latest` | Warm checks (`BT-02`..`ST-03`) | `998` – `5,756 ms` |
| Full Electron GUI E2E (`37` cases) | Run wall time | `~12–19 s` per full run (`5/5` consecutive) |
| Full Unit Suite (`67` files, `298` tests) | Wall time (incl. `7` live Ollama) | `29.31 s` |
| Integration Suite (`4` passed, `1` skipped) | Wall time | `1.45 s` |

**Memory Policy:** Enforce sequential single-model inference when running `haya-v2:latest` (`9.5 GB`) on 16 GB unified-memory Macs.
