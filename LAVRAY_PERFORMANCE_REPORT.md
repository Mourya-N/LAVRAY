# LAVRAY Performance Report

**Hardware:** Apple MacBook Air M4, 16 GB unified memory  
**Disk Free:** `68Gi` on `/` · **Swap:** `0.00M / 0.00M`  
**Baseline Commit:** `5ad46cb91c834fc68a6d987900db8b077c0eeeac`

## Measured Results (Fresh Post-`5ad46cb` Runs)
| Area | Metric | Measured |
|---|---|---:|
| Production build (`vite`) | Renderer bundle build | `1.29 s` |
| Renderer main bundle | `dist/renderer/assets/index-*.js` | `483.52 kB` (gzip `129.02 kB`) |
| Local Search (`100k` history, `10k` bookmarks) | History query (`histMs`) | `1.79 ms` |
| Local Search (`100k` history, `10k` bookmarks) | Top sites (`topMs`) | `3.56 ms` |
| Local Search (`100k` history, `10k` bookmarks) | Bookmarks (`bmMs`) | `1.39 ms` |
| Local Search (`100k` history, `10k` bookmarks) | Omnibox (`omniMs`) | `1.71 ms` |
| Dev Workbench (`50,000` JSON nodes) | Parse / Flatten / Search | `4.55 ms` / `16.78 ms` / `21.08 ms` |
| HAYA `haya-v2:latest` (MLX, 9.5 GB, 100% GPU) | Cold load (`BT-01`) | `12,308 ms` |
| HAYA `haya-v2:latest` | Warm tool/eval (`BT-02`..`ST-03`) | `1,118 ms` – `5,770 ms` |
| Full Unit Suite (`66` files, `295` tests) | Wall time (incl. 7 live Ollama) | `31.38 s` |
| Integration Suite (`4` passed, `1` skipped) | Wall time | `1.59 s` |

## Recommendations
- Maintain sequential single-model inference for `haya-v2:latest` on 16 GB unified memory.
- Keep `dist/renderer/assets/index-*.js` (`129.02 kB` gzip) lean; current lazy view chunking (`AccountView`, `SettingsView`, `DevWorkbenchView`, `SearchView`, `IntelligenceView`) is healthy.
