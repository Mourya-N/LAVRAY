# LAVRAY HAYA Production Qualification

**Baseline:** `d44d424` (`main`)

## 1. Modes & UX
- Simplified exclusively to **`ASK`** (conversational ChatGPT/Gemini-style Markdown, read-only, no execution timeline clutter) and **`AGENT`** (controlled multi-step execution with authorization and verification).
- Zero legacy `'assist'` or `'takeover'` mode literals across `src/` and `tests/`.

## 2. Live Local Models Detected on Host (`http://127.0.0.1:11434`, Ollama `0.40.18`)
1. **`haya-v2:latest`** — `9.5 GB` (`safetensors`, `mlx`, `100% GPU` Apple M4 Metal, `completion/vision/audio/tools/thinking`). Best for **16 GB+ Apple Silicon** (sequential single-model inference).
2. **`qwen3-vl:4b-instruct`** — `3.3 GB` (`gguf`, `Q4_K_M`, `completion/vision/tools`, `262144` context). Compact alternative for tighter unified memory budgets.

## 3. Live Qualification Results
- **`BT-01`..`BT-04`, `ST-01`..`ST-03` (`haya-v2:latest`):** **`7/7` PASSED** (`BT-01`: `12,186 ms` cold load, `BT-02`: `1,595 ms`, `BT-03`: `2,601 ms`, `BT-04`: `3,083 ms`, `ST-01`: `2,676 ms`, `ST-02`: `998 ms`, `ST-03`: `5,756 ms`).
- **HTTP 400/501 `response_format` fallback** verified against Ollama MLX runner.
- **Browser works without Ollama:** Local FTS5 search, tabs, ad blocker, and Dev Workbench operate independently.
- **Hardware disclaimer:** Apple Silicon shares unified memory across macOS, Electron, Chromium, and Ollama — never describe 9.5 GB as dedicated VRAM.
