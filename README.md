# LAVRAY Browser

> **"Search Beyond. The browser that thinks with you."**

LAVRAY Browser is an AI-native desktop web browser built with Electron (`WebContentsView`), TypeScript (strict), React, Tailwind CSS, Zustand, SQLite (`better-sqlite3`), and Chrome DevTools Protocol (`webContents.debugger`).

---

## Core Capabilities

- **Full Desktop Browser**: Multi-tab `WebContentsView` architecture, horizontal & vertical tabs, color-coded tab groups, pinning, muting, renaming, duplicate, closed-tab restore, tab search, command palette (`Cmd/Ctrl+K`), omnibox with history/bookmark/search suggestions, HTTPS security indicator, zoom, find-in-page, HTML5 video fullscreen support, print, DevTools, view source, Readability-based Reading Mode, crash-safe Session Restore, isolated Private Windows, Download Manager with safety checks, and `webRequest` + cosmetic/scriptlet Ad & Tracker Blocker.
- **HAYAGRIVA (HAYA) Autonomous AI Agent**: Operates real browser tabs via CDP (`webContents.debugger`), Accessibility Tree, DOM (including Shadow DOM & same-origin iframes), and Set-of-Marks screenshots across **Ask**, **Assist**, **Agent**, and **Takeover** modes, with voice input, multimodal vision (`haya-v2:latest` / `gemma4:e4b`), hybrid model routing, time-sensitive live retrieval, profile-scoped bookmark/history/tab-group tools, and multi-tab cross-tab intelligence.
- **LAVRAY Intelligent Search**: Hybrid local-first SQLite FTS5 personal index combined with web discovery, controlled web crawling, instant tools, voice search, and grounded AI answers with citations.
- **Browser-Wide Studio & Image-Adaptive Themes**: Includes Light, Dark, System, 8 built-in Studio Color Themes (`Midnight Horizon`, `Lavender Dusk`, `Nordic Slate`, `Orchid Glow`, `Emerald Aurora`, `Crimson Velvet`, `Lavender Mist`, `Ocean Frost`), and automatic **Image-Adaptive Theming** that calibrates the entire browser palette from any uploaded Search/New Tab background image.
- **Customizable Search & New Tab Page**: Upload custom PNG/JPG/WebP/GIF/AVIF wallpapers with live preview, dimming, and blur controls, plus dynamic **Search Page Cards** toggles in **Customize** for **Frequently Visited**, **Workspaces**, **Ads & Tracker Stats**, and **Quick Shortcuts** (with custom shortcut add/remove).
- **Built-In WireGuard VPN & Leak Shield**: Main-process VPN engine with WireGuard CLI and macOS System VPN adapters, safe `.conf` import/export, OS keychain private-key storage, Kill Switch, DNS/IPv6/WebRTC leak protection, split tunneling, and self-hosted Docker Compose WireGuard blueprint *(bring-your-own-config / self-hosted ready)*.
- **LAVRAY Account & Encrypted Sync**: Email/password and Google/Microsoft/GitHub OAuth sign-in, E2EE sync, device/session management, and automatic account persistence for browser themes, Search Page cards, uploaded background images, and profile avatars (with clean Guest Mode isolation on sign-out).
- **Built-In Developer Platform & Local MCP Server**: API Composer with `{{var}}` environment interpolation and SSRF protection, 50,000-node JSON Tree Viewer, live CDP DOM/CSS Inspector, and localhost Bearer-authenticated MCP server.
- **Multi-Agent Research, Skills, Memory & Scheduler**: Parallel research reports with citation integrity, record/replay JSON workflow Skills, TF-IDF local memory with secret filtering, cron Job Scheduler, prompt-injection defense, Permission Gate, and global Kill Switch (`Cmd/Ctrl+Shift+Esc`).

---

## Prerequisites

- **Node.js**: `>=22.12.0`
- **npm**: v10.x
- **macOS / Windows / Linux** native build tools for `better-sqlite3` (Xcode Command Line Tools on macOS)

## Setup & Development

```bash
# 1. Install dependencies
npm install

# 2. Rebuild native better-sqlite3 for Electron's Node ABI
npm run rebuild

# 3. Typecheck (strict) & build (desktop + backend)
npm run typecheck
npm run build

# 4. Start LAVRAY Cloud Backend (optional for Account & Cloud Search)
npm run backend:start

# 5. Run in development mode (Vite HMR + Electron)
npm run dev

# 6. Launch production build
npm start
```

## API Key Configuration

1. Open **Menu → Settings** inside LAVRAY Browser (or set `GEMINI_API_KEY` in the environment for CLI/development).
2. Configure **Google Gemini** or a **Self-Hosted OpenAI-Compatible** endpoint (e.g. Ollama / vLLM / llama.cpp).
3. LAVRAY encrypts API keys and VPN/account secrets using Electron `safeStorage` (`lavray-secrets.enc` in `userData`) and never writes them to `localStorage`, cookies, logs, or plaintext config.

## HAYA Local Model, Dataset & Benchmark

LAVRAY supports local Ollama inference with deterministic memory-aware model routing, automatic vision routing, and `reasoning_effort: "none"` handling for thinking-capable models (`gemma4:e4b`, `haya-v2:latest`, `nemotron-3.5-bolt:e4b`).

```bash
# Build the upgraded local HAYA v2 Ollama model (from gemma4:e4b, Apache 2.0)
ollama create haya-v2:latest -f training/haya-agent/Modelfile.haya-v2

# Regenerate the unified 207-example multi-domain v3 dataset (train / valid / eval)
npm run haya:dataset

# Run the 20-case live Ollama intelligence, coding, tool-use, vision & safety benchmark
node scripts/eval-haya-benchmark.mjs

# Run the Phase 17 semantic citation & blind benchmark suite (500 blind verifier, 150 live research, 70 browser+recovery, 3-model memory/routing)
node scripts/run-haya-phase17-eval.mjs
```

On Apple Silicon M4 (16 GB unified memory), Phase 17 certification measured:
- **Semantic Citation Verifier & Live Research (`haya-v2:latest`)**: **460/500 (92.0%)** on the frozen 500-case blind verifier (`0` false-supported predictions), **150/150 (100.0%)** factual and **150/150 (100.0%)** citation accuracy on fresh live research (**100/100** factual and **100/100** citation on the 100-task holdout; `770 ms` median / `936 ms` p95), **44/50** browser actions, **20/20** element recovery, **20/20** factual completeness regressions, and **30/30** runtime auth/cancellation checks.
- **Unified Memory & Model Routing**: `haya-agent:v1` (`2.16 GB`, `2786 ms`), `nemotron-3.5-bolt:e4b` (`6.68 GB`, `6168 ms`), `haya-v2:latest` (`8.74 GB`, `8150 ms`).
- **Tests**: `48/48` unit files (`231/231` tests), `19/20` integration (`postgres` skipped locally without Docker), `36/37` Electron E2E (`FULLSCREEN` blocked in background WindowServer), and unsigned ARM64 packaged launch verified. See [HAYA_PHASE17_ENGINEERING_REPORT.md](HAYA_PHASE17_ENGINEERING_REPORT.md).

## Testing & Packaging

```bash
# Run Vitest unit & integration suites
npm test

# Individual suites
npm run test:unit
npm run test:integration
npm run test:eval
npm run test:e2e      # Real-Chromium Electron E2E suite

# Package desktop application
npm run package       # unpacked directory in release/
npm run dist          # platform installer (dmg / nsis / AppImage)
```

## Documentation Index

- [HAYA_PHASE17_ENGINEERING_REPORT.md](HAYA_PHASE17_ENGINEERING_REPORT.md) — Phase 17 semantic citation intelligence, 500-case blind verifier & 150-task live research qualification
- [HAYA_PHASE16_ENGINEERING_REPORT.md](HAYA_PHASE16_ENGINEERING_REPORT.md) — Phase 16 independent reliability certification, 250-case adversarial verifier & release gates
- [HAYA_PHASE14_ENGINEERING_REPORT.md](HAYA_PHASE14_ENGINEERING_REPORT.md) — Phase 14 release-candidate qualification, citation reliability, Apple Silicon swap stability & RC gates
- [HAYA_PHASE11_ENGINEERING_REPORT.md](HAYA_PHASE11_ENGINEERING_REPORT.md) — Phase 11 independent audit, 150-task 3-model evaluation & beta readiness gate
- [ARCHITECTURE.md](ARCHITECTURE.md) — Multi-process architecture & data flow
- [SECURITY.md](SECURITY.md) — Threat model, IPC hardening, permissions, secrets
- [TESTING.md](TESTING.md) — Test strategy & evaluation harness
- [docs/AGENT.md](docs/AGENT.md) — Planner → Executor → Verifier & multi-agent loop
- [docs/TOOLS.md](docs/TOOLS.md) — Typed tool registry & CDP perception
- [docs/PERMISSIONS.md](docs/PERMISSIONS.md) — Permission tiers, domain rules & HITL
- [docs/MEMORY.md](docs/MEMORY.md) — Local memory categories, retrieval & secret guard
- [docs/SKILLS.md](docs/SKILLS.md) — Record/replay JSON schema & scheduler
- [docs/MCP.md](docs/MCP.md) — Localhost MCP server protocol & authentication
- [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) — Packaging for macOS, Windows, and Linux
