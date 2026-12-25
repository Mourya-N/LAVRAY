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

# Run the Phase 18 agent execution & semantic verifier suite
node scripts/run-haya-phase18-eval.mjs

# Run the Phase 23 real Electron Chromium ATS fixture & live DOM harness
node scripts/run-haya-phase23-electron.mjs
```

On Apple Silicon M4 (16 GB unified memory), Phases 18–23 measured:
- **HAYA Phase 18 (Routing & Semantic Verifier)**: **500/500 (100.0%)** on the frozen Phase 17 verifier (`0` false-supported), **300/300 (100.0%)** on the fresh Phase 18 independent verifier (`macroF1 = 1.0000`, `0` false-supported), **200/200** deterministic routing, **29/30** first-turn & **30/30** post-retry live browser tool calls (`haya-v2:latest`, `0/10` false calls), and **250/250** distinct live research tasks (`150` dev + `100` separate holdout, `914 ms` median / `1627 ms` p95 on inline sources). See [HAYA_PHASE18_ENGINEERING_REPORT.md](HAYA_PHASE18_ENGINEERING_REPORT.md).
- **HAYA Phase 19 (CDP Fixes & Autonomous Career Agent Core)**: Repaired **`CDP-4`** and **`CDP-14`** (`36/37` Electron E2E; `FULLSCREEN` blocked in headless WindowServer), audited Free Fall reference patterns (`haya-phase19-freefall-reference-audit.md`), and delivered the local-first career agent (`src/main/agent/career/` + `CareerAgentView.tsx`) with TXT/PDF/DOCX extraction, provenance, interactive missing-info Q&A, persistent 12-state workflows, duplicate blocking, CAPTCHA/MFA handoff, and explicit approval before every submission. See [HAYA_PHASE19_ENGINEERING_REPORT.md](HAYA_PHASE19_ENGINEERING_REPORT.md).
- **HAYA Phase 20 (Live Public ATS Job Discovery & Batch Orchestration)**: Verified **6/6** live public ATS boards (`Stripe`, `Databricks`, `Cloudflare`, `Coinbase`, `Palantir`, `Linear`) retrieving **2,587** raw real listings (**140** India/Remote SDE & Software Engineer matches: `strong: 36`, `potential: 44`, `weak: 10`, `ineligible: 40`, `unknown: 10` in `9,479 ms`; `0` real employer submissions), plus **100/100** controlled multi-application batch scenarios and salary/LPA ambiguity protection. See [HAYA_PHASE20_ENGINEERING_REPORT.md](HAYA_PHASE20_ENGINEERING_REPORT.md).
- **HAYA Phase 21 (Readiness Engine, Approval Snapshot & Public ATS Inspection)**: Added `readiness-engine.ts` (16 deterministic states, 5 answer provenance categories, SHA-256 approval snapshot invalidation, safe fill plans, PII log redaction), upgraded `ats-adapters.ts` (`gh_jid=` detection + per-element custom dropdown counting), and inspected **12/12** real public application pages (`greenhouse: 4`, `lever: 4`, `ashby: 4`; `8/12` static HTML fields extracted, `0` real submissions). See [HAYA_PHASE21_ENGINEERING_REPORT.md](HAYA_PHASE21_ENGINEERING_REPORT.md).
- **HAYA Phase 22 (Live DOM Inspector & Verified Field Filler)**: Added `live-dom-inspector.ts` (secret-safe `RENDERED_FORM_INSPECTION_SCRIPT`, `diffFormSnapshots`, `classifyStepButton`) and `verified-filler.ts` (read-back verification, legal/sensitive blocking, `canResumeFromPersistedSnapshot`), inspected **10/10** real public pages (`greenhouse: 5`, `ashby: 5`), and passed **150** controlled fixture/recovery/approval-invalidation scenarios. See [HAYA_PHASE22_ENGINEERING_REPORT.md](HAYA_PHASE22_ENGINEERING_REPORT.md).
- **HAYA Phase 23 (Framework-Aware Filler, Form Identity & Real Electron Harness)**: Added `form-identity.ts` (canonical SHA-256 form hash + duplicate-ID detection) and `framework-filler.ts` (native prototype setters + `input`/`change`/`blur` events, fixing unfocused Chromium `FocusEvent('blur')` dispatch to lift real Electron fixtures from **`0/30` → `30/30`**), passed **200** identity/approval/isolation scenarios, and loaded **2/6** live public ATS pages inside shared Electron `BrowserWindow` (`Stripe` Greenhouse & `Linear` Ashby; 4 hit redirect aborts). See [HAYA_PHASE23_ENGINEERING_REPORT.md](HAYA_PHASE23_ENGINEERING_REPORT.md).
- **HAYA Phases 24–25 (Isolated Navigation & Recovery)**: Isolated ephemeral `BrowserWindow` navigation lifted public ATS loads (`2/6` → `6/6` & `12/12`) with observable cookie/storage isolation, `0` orphaned windows, and `250+` qualification scenarios.
- **HAYA Phases 26–28 (General-Purpose Execution Core & Orchestrator Integration)**: Built domain-agnostic core under `src/main/agent/core/` (`authorization-policy.ts`, `skill-registry.ts`, `memory-store.ts`, `task-engine.ts`, `execution-verifier.ts`, `tool-orchestrator.ts`, `skill-executor.ts`) covering **6 skill families**, **8-state verification**, **9 tool outcome categories**, dynamic multi-clause planning, and cross-process recovery; wired directly into `AgentOrchestrator` and `AgentPanel.tsx` UI states.
- **HAYA Phase 29 (Live Ollama Restoration & HTTP 501 Fix)**: Restored live `haya-v2:latest` (`9.5 GB`, MLX, `100% GPU` on Apple M4), fixed a real production defect in `self-hosted-provider.ts` where Ollama MLX returned **HTTP 501 (`structured output is unavailable`)** on `response_format` (bounded fallback for HTTP `400` & `501`, even when `maxRetries === 0`), and achieved **`12/12`** first-turn structured tool calls, **`4/4`** no-tool/refusal accuracy, and verified multi-turn continuation. See [HAYA_PHASE29_ENGINEERING_REPORT.md](HAYA_PHASE29_ENGINEERING_REPORT.md).
- **HAYA Phases 30–35 & Final RC Closure**: Completed multi-turn, cross-domain, security (`300/300` adversarial blocked), and acceptance qualification suites, including **`6/6`** live 2-turn `haya-v2:latest` workflows across all six skill families.
- **Latest Verified Baseline (`a4d87cf`)**: `typecheck` & `build` passed, **`66/66`** unit files passed (**`295/295`** tests, **`0` skipped**, including **`7/7`** live `haya-v2:latest` checks), **`4/5`** integration (`19 passed | 1 skipped`; Docker daemon stopped locally for `postgres-account.integration.test.ts`), **`36/37`** real Electron GUI E2E (`[FULLSCREEN]` timed out on `document.exitFullscreen()` in non-foreground WindowServer session), and unsigned ARM64 bundle verified (`release/mac-arm64/LAVRAY Browser.app`, `Mach-O 64-bit executable arm64`).
- **Release Decisions**: **Controlled Local Beta:** `GO WITH NOTES` · **Public Beta / Production:** `NO-GO` (open blockers: `[FULLSCREEN]` E2E in active foreground Space, live PostgreSQL CI verification, Developer ID signing certificate, Apple notarization, and signed auto-update feed). See [LAVRAY_FINAL_RC_CLOSURE_REPORT.md](LAVRAY_FINAL_RC_CLOSURE_REPORT.md).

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

- [LAVRAY_FINAL_RC_CLOSURE_REPORT.md](LAVRAY_FINAL_RC_CLOSURE_REPORT.md) — Final Release Candidate closure report (`FULLSCREEN` root cause, PostgreSQL & signing status)
- [HAYA_PHASE35_ENGINEERING_REPORT.md](HAYA_PHASE35_ENGINEERING_REPORT.md) — Phase 35 final RC proof, ARM64 binary check & live regressions
- [HAYA_PHASE29_ENGINEERING_REPORT.md](HAYA_PHASE29_ENGINEERING_REPORT.md) — Phase 29 live Ollama `haya-v2:latest` restoration, HTTP 501 fallback fix & tool-calling results
- [HAYA_PHASE28_ENGINEERING_REPORT.md](HAYA_PHASE28_ENGINEERING_REPORT.md) — Phase 28 orchestrator core integration & UI task observability
- [HAYA_PHASE23_ENGINEERING_REPORT.md](HAYA_PHASE23_ENGINEERING_REPORT.md) — Phase 23 framework-aware filler, canonical form identity & real Electron qualification (`30/30`)
- [HAYA_PHASE22_ENGINEERING_REPORT.md](HAYA_PHASE22_ENGINEERING_REPORT.md) — Phase 22 live rendered-DOM inspector, verified field filler & 150-scenario qualification
- [HAYA_PHASE21_ENGINEERING_REPORT.md](HAYA_PHASE21_ENGINEERING_REPORT.md) — Phase 21 readiness engine, SHA-256 approval snapshot hash & 12-page real ATS inspection
- [HAYA_PHASE20_ENGINEERING_REPORT.md](HAYA_PHASE20_ENGINEERING_REPORT.md) — Phase 20 live public ATS job discovery (Greenhouse/Lever/Ashby), ATS adapters & batch orchestration
- [HAYA_PHASE19_ENGINEERING_REPORT.md](HAYA_PHASE19_ENGINEERING_REPORT.md) — Phase 19 CDP-4/CDP-14 fixes, Free Fall audit & Autonomous Career Agent core/UI
- [HAYA_PHASE18_ENGINEERING_REPORT.md](HAYA_PHASE18_ENGINEERING_REPORT.md) — Phase 18 intent-to-action router, 500/500 & 300/300 verifier fixes & live browser qualification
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
