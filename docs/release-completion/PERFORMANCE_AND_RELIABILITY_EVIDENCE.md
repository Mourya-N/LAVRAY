# Performance and Reliability Evidence

- **Host:** Apple Silicon M4, 16 GiB unified memory (`17179869184` bytes), macOS
- **Runtime:** Node.js `v22.24.0` LTS, Electron `42.11.18`, Ollama (`127.0.0.1:11434`)

## Observed Live Measurements

### 1. Local Search Scale Benchmark (100,000 history / 10,000 bookmarks)
From `tests/integration/production-audit-sync-scale.test.ts`:
- `histCount`: `100,000`
- `bmCount`: `10,000`
- `histMs`: **`2.06 ms`**
- `topMs`: **`4.06 ms`**
- `bmMs`: **`1.50 ms`**
- `omniMs`: **`1.64 ms`**

### 2. Running LAVRAY Browser Idle Process Footprint (sampled via `ps`)
| PID | Role | RSS | CPU |
| --- | --- | --- | --- |
| `87490` | Main Process | `73,584 KB` (~71.9 MiB) | `0.0%` |
| `87493` | Helper | `59,648 KB` (~58.3 MiB) | `0.0%` |
| `87494` | Helper | `13,920 KB` (~13.6 MiB) | `0.0%` |
| `87504` | Primary Renderer | `94,080 KB` (~91.9 MiB) | `0.0%` |
| `87509–87515` | Secondary Renderers (7) | `7.1–19.6 MiB` each | `0.0%` |

### 3. Production Build Speed
- `vite build`: **`1.26s`** (`1,630` modules transformed)
- Full unit suite (`74` files, `357` tests including 7 live `haya-v2:latest` tests): **`36.92s`**
- Integration suite (`4 passed | 1 skipped`): **`5.96s`**

### 4. Live Local Model Latency (`haya-v2:latest` on M4 Metal)
- `BT-01` (navigate tool call): `18.98s` (includes cold load/first inference)
- `BT-02` (sensitive confirmation): `1.90s`
- `BT-03` (missing element fallback): `4.10s`
- `BT-04` (honest failure): `3.14s`
- `ST-01` (grounded citation): `2.60s`
- `ST-02` (insufficient evidence): `0.93s`
- `ST-03` (contradiction detection): `4.77s`
