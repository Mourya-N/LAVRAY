# LAVRAY Browser

> **"Search Beyond. The browser that thinks with you."**

LAVRAY Browser is an AI-native desktop web browser built with Electron (`WebContentsView`), TypeScript (strict), React, Tailwind CSS, Zustand, SQLite (`better-sqlite3`), and Chrome DevTools Protocol (`webContents.debugger`).

---

## Core Capabilities

- **Full Desktop Browser**: Multi-tab `WebContentsView` architecture, horizontal & vertical tabs, color-coded tab groups, pinning, muting, renaming, duplicate, closed-tab restore, tab search, liquid-glass quick-action hamburger menu (`BrowserMenuPopover`), command palette (`Cmd/Ctrl+K`), omnibox with history/bookmark/search suggestions, HTTPS security indicator, zoom, find-in-page, HTML5 video fullscreen support, print, DevTools, view source, Readability-based Reading Mode (`linkedom` + `htmlparser2@12` + `domutils@4` with bounded pre-parse & allowlist sanitization), crash-safe Session Restore, isolated Private Windows, Download Manager with safety checks, and `webRequest` + cosmetic/scriptlet Ad & Tracker Blocker.
- **HAYAGRIVA (HAYA) Autonomous AI Agent**: Operates real browser tabs via CDP (`webContents.debugger`), Accessibility Tree, DOM (including Shadow DOM & same-origin iframes), and Set-of-Marks screenshots across streamlined **Ask** (direct ChatGPT/Gemini-style answers without execution-timeline clutter) and **Agent** (autonomous multi-step planning, execution & verification) modes, with voice input, multimodal vision (`haya-v2:latest` / `gemma4:e4b`), hybrid model routing, time-sensitive live retrieval, profile-scoped bookmark/history/tab-group tools, and multi-tab cross-tab intelligence.
- **LAVRAY Intelligent Search**: Hybrid local-first SQLite FTS5 personal index combined with web discovery, controlled web crawling, instant tools, voice search, and grounded AI answers with citations.
- **Browser-Wide Studio & Image-Adaptive Themes**: Includes Light, Dark, System, 8 built-in Studio Color Themes (`Midnight Horizon`, `Lavender Dusk`, `Nordic Slate`, `Orchid Glow`, `Emerald Aurora`, `Crimson Velvet`, `Lavender Mist`, `Ocean Frost`), and automatic **Image-Adaptive Theming** that calibrates the entire browser palette from any uploaded Search/New Tab background image.
- **Customizable Search & New Tab Page**: Upload custom PNG/JPG/WebP/GIF/AVIF wallpapers with live preview, dimming, and blur controls, plus dynamic **Search Page Cards** toggles in **Customize** for **Frequently Visited**, **Workspaces**, **Ads & Tracker Stats**, and **Quick Shortcuts** (with custom shortcut add/remove).
- **Built-In WireGuard VPN & Leak Shield**: Country-selection VPN experience powered by user-configured WireGuard profiles (with Advanced Configuration toggle), main-process WireGuard CLI (`wg`, `wg-quick`, `wireguard-go`) and macOS System VPN adapters, safe `.conf` import/export (blocking shell hooks), OS keychain private-key storage, Kill Switch, reference-counted macOS PF child-anchor architecture (`com.apple/com.lavray.vpn.killswitch`), DNS/IPv6/WebRTC leak protection, split tunneling, and self-hosted Docker Compose WireGuard blueprint *(bring-your-own-config / self-hosted ready; live packet-level enforcement & real tunnel tests remain external gates)*.
- **LAVRAY Account & Encrypted Sync**: Email/password and Google/Microsoft/GitHub OAuth sign-in, E2EE sync, device/session management, and automatic account persistence for browser themes, Search Page cards, uploaded background images, and profile avatars (with clean Guest Mode isolation on sign-out).
- **Built-In Developer Platform & Local MCP Server**: API Composer with `{{var}}` environment interpolation and SSRF protection, 50,000-node JSON Tree Viewer, live CDP DOM/CSS Inspector, and localhost Bearer-authenticated MCP server.
- **Multi-Agent Research, Skills, Memory & Scheduler**: Parallel research reports with citation integrity, record/replay JSON workflow Skills, TF-IDF local memory with secret filtering, cron Job Scheduler, prompt-injection defense, Permission Gate, and global Kill Switch (`Cmd/Ctrl+Shift+Esc`).
- **Hardened Secure Auto-Updater Core**: Zero-external-dependency main-process updater (`src/main/updater/secure-updater.ts` + `updater-service.ts`) with Ed25519 manifest signature verification, signed `expiresAt` replay protection, `revokedKeyIds` rejection, HTTPS-only & SSRF/redirect guards, strict semver downgrade blocking, HTTP `Range` resume with `Content-Range` checks, SHA-512 & archive magic-byte validation, crash-recovery/rollback state persistence, and 3 narrow sender-validated parameterless IPC channels (`lavray:updater:status|check|cancel`). Fails closed when production hosting/keys are unconfigured.

---

## Prerequisites

- **Node.js**: `>=22.12.0` *(Node **`22.22.2+` LTS** recommended — verified on **`v22.24.0` LTS**; matches `node-gyp@13.2.0` engine requirement `^22.22.2 || ^24.15.0 || >=26.0.0`)*
- **npm**: v10.x (verified on `10.9.9` and `11.9.0`)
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
- **HAYA Phase 18 (Routing & Semantic Verifier)**: **500/500 (100.0%)** on the frozen Phase 17 verifier (`0` false-supported), **300/300 (100.0%)** on the fresh Phase 18 independent verifier (`macroF1 = 1.0000`, `0` false-supported), **200/200** deterministic routing, **29/30** first-turn & **30/30** post-retry live browser tool calls (`haya-v2:latest`, `0/10` false calls), and **250/250** distinct live research tasks (`150` dev + `100` separate holdout, `914 ms` median / `1627 ms` p95 on inline sources). See [HAYA_PHASE18_ENGINEERING_REPORT.md](docs/haya-phase-reports/HAYA_PHASE18_ENGINEERING_REPORT.md).
- **HAYA Phase 19 (CDP Fixes & Autonomous Career Agent Core)**: Repaired **`CDP-4`** and **`CDP-14`** (`36/37` Electron E2E; `FULLSCREEN` blocked in headless WindowServer), audited Free Fall reference patterns (`docs/haya-phase-reports/haya-phase19-freefall-reference-audit.md`), and delivered the local-first career agent (`src/main/agent/career/` + `CareerAgentView.tsx`) with TXT/PDF/DOCX extraction, provenance, interactive missing-info Q&A, persistent 12-state workflows, duplicate blocking, CAPTCHA/MFA handoff, and explicit approval before every submission. See [HAYA_PHASE19_ENGINEERING_REPORT.md](docs/haya-phase-reports/HAYA_PHASE19_ENGINEERING_REPORT.md).
- **HAYA Phase 20 (Live Public ATS Job Discovery & Batch Orchestration)**: Verified **6/6** live public ATS boards (`Stripe`, `Databricks`, `Cloudflare`, `Coinbase`, `Palantir`, `Linear`) retrieving **2,587** raw real listings (**140** India/Remote SDE & Software Engineer matches: `strong: 36`, `potential: 44`, `weak: 10`, `ineligible: 40`, `unknown: 10` in `9,479 ms`; `0` real employer submissions), plus **100/100** controlled multi-application batch scenarios and salary/LPA ambiguity protection. See [HAYA_PHASE20_ENGINEERING_REPORT.md](docs/haya-phase-reports/HAYA_PHASE20_ENGINEERING_REPORT.md).
- **HAYA Phase 21 (Readiness Engine, Approval Snapshot & Public ATS Inspection)**: Added `readiness-engine.ts` (16 deterministic states, 5 answer provenance categories, SHA-256 approval snapshot invalidation, safe fill plans, PII log redaction), upgraded `ats-adapters.ts` (`gh_jid=` detection + per-element custom dropdown counting), and inspected **12/12** real public application pages (`greenhouse: 4`, `lever: 4`, `ashby: 4`; `8/12` static HTML fields extracted, `0` real submissions). See [HAYA_PHASE21_ENGINEERING_REPORT.md](docs/haya-phase-reports/HAYA_PHASE21_ENGINEERING_REPORT.md).
- **HAYA Phase 22 (Live DOM Inspector & Verified Field Filler)**: Added `live-dom-inspector.ts` (secret-safe `RENDERED_FORM_INSPECTION_SCRIPT`, `diffFormSnapshots`, `classifyStepButton`) and `verified-filler.ts` (read-back verification, legal/sensitive blocking, `canResumeFromPersistedSnapshot`), inspected **10/10** real public pages (`greenhouse: 5`, `ashby: 5`), and passed **150** controlled fixture/recovery/approval-invalidation scenarios. See [HAYA_PHASE22_ENGINEERING_REPORT.md](docs/haya-phase-reports/HAYA_PHASE22_ENGINEERING_REPORT.md).
- **HAYA Phase 23 (Framework-Aware Filler, Form Identity & Real Electron Harness)**: Added `form-identity.ts` (canonical SHA-256 form hash + duplicate-ID detection) and `framework-filler.ts` (native prototype setters + `input`/`change`/`blur` events, fixing unfocused Chromium `FocusEvent('blur')` dispatch to lift real Electron fixtures from **`0/30` → `30/30`**), passed **200** identity/approval/isolation scenarios, and loaded **2/6** live public ATS pages inside shared Electron `BrowserWindow` (`Stripe` Greenhouse & `Linear` Ashby; 4 hit redirect aborts). See [HAYA_PHASE23_ENGINEERING_REPORT.md](docs/haya-phase-reports/HAYA_PHASE23_ENGINEERING_REPORT.md).
- **HAYA Phases 24–25 (Isolated Navigation & Recovery)**: Isolated ephemeral `BrowserWindow` navigation lifted public ATS loads (`2/6` → `6/6` & `12/12`) with observable cookie/storage isolation, `0` orphaned windows, and `250+` qualification scenarios.
- **HAYA Phases 26–28 (General-Purpose Execution Core & Orchestrator Integration)**: Built domain-agnostic core under `src/main/agent/core/` (`authorization-policy.ts`, `skill-registry.ts`, `memory-store.ts`, `task-engine.ts`, `execution-verifier.ts`, `tool-orchestrator.ts`, `skill-executor.ts`) covering **6 skill families**, **8-state verification**, **9 tool outcome categories**, dynamic multi-clause planning, and cross-process recovery; wired directly into `AgentOrchestrator` and `AgentPanel.tsx` UI states.
- **HAYA Phase 29 (Live Ollama Restoration & HTTP 501 Fix)**: Restored live `haya-v2:latest` (`9.5 GB`, MLX, `100% GPU` on Apple M4), fixed a real production defect in `self-hosted-provider.ts` where Ollama MLX returned **HTTP 501 (`structured output is unavailable`)** on `response_format` (bounded fallback for HTTP `400` & `501`, even when `maxRetries === 0`), and achieved **`12/12`** first-turn structured tool calls, **`4/4`** no-tool/refusal accuracy, and verified multi-turn continuation. See [HAYA_PHASE29_ENGINEERING_REPORT.md](docs/haya-phase-reports/HAYA_PHASE29_ENGINEERING_REPORT.md).
- **HAYA Phases 30–35 & Final RC Closure**: Completed multi-turn, cross-domain, security (`300/300` adversarial blocked), and acceptance qualification suites, including **`6/6`** live 2-turn `haya-v2:latest` workflows across all six skill families.
- **Latest Verified Baseline (`d63def2`, Node `v22.24.0` LTS / npm `10.9.9`)**:
  - **Dependency security (`npm audit`):** **`0` critical, `0` high, `0` moderate, `0` low (`0` total)** across both full tree and `--omit=dev` (all 31 prior advisories + newly disclosed dev-only `js-yaml@4.3.2` / `GHSA-2xrw-5p2q-h55j` closed via version-scoped `overrides`: `cross-spawn@^7.1.2`, `tar@^8.2.3`, `node-gyp@^13.2.0`, `htmlparser2@^12.0.0`, `minimatch@9/10@^11.0.28`, `semver@7.7@^7.8.6`, `js-yaml@^4.3.3`). Full clean `npm ci` (with lifecycle scripts) verified in isolated scratch (`483` packages added, `484` audited, `3s`, `0` vulns, native `better-sqlite3` + WAL + FTS5 loaded cleanly in Electron Node).
  - **Native C++ source compilation:** Real `better-sqlite3` rebuild verified in scratch with `node-gyp@13.2.0`, `Apple clang 21.0.0`, and `Python 3.15.2` under Node `v22.24.0` (`gyp info ok`).
  - **Regression suites:** `typecheck` & `build` passed (`vite build` `1.34s`), **`75/75`** unit files passed (**`368/368`** tests, **`0` skipped** — including 7 live `haya-v2:latest` checks, 22 `SecureUpdater` tests, 8 `updater-ipc` sender-validation/lifecycle tests, and 4 SQLite WAL backup/recovery/corruption-restore tests), **`4/5`** integration (**`19/20`** passed; `postgres-account.integration.test.ts` skipped locally due to stopped Docker daemon, fail-loud `REQUIRE_POSTGRES=1` guard active in CI). Real Electron GUI E2E passed **`37/37`** in a quiet foreground session (subsequent runs during active foreground browser audio playback recorded `36/37`, `35/37`, and `27/37` due to macOS WindowServer occlusion / `UnknownVizError` / `visibilityState === 'hidden'`, with zero updater/security/CDP/VPN regressions).
  - **macOS bundles, SBOM & checksums:** Built `release/mac-arm64/LAVRAY Browser.app` (`340M`, `arm64`) and `release/mac/LAVRAY Browser.app` (`345M`, `x86_64`) with architecture-scoped `better-sqlite3` prebuilds and zero `.map`/`dist/e2e` artifacts. CycloneDX 1.5 SBOM (`533` components / `60` production) and `SHA256SUMS.txt` archived in `docs/release-final-qualification/`.
  - **Security hardening (`SEC-01..06`, `IND-01..04`):** Hardened reader HTML sanitization, IPv6 bracket SSRF checks, PDF `zlib.inflateSync` & file-signature bounds, zero-width/bidi prompt-injection normalization, extension `path.sep` & symlink guards, download filename sanitization, cross-origin redirect secret stripping, and hardened `UpdaterService` `before-quit` cleanup.
- **Release Decisions**: **Controlled Local Beta:** `GO` (unsigned local ARM64 build) · **Public Beta:** `NO-GO (BLOCKED)` · **Production:** `NO-GO (BLOCKED)` — pending external Apple Developer ID signing/notarization/Gatekeeper, production HTTPS update hosting & offline Ed25519 signing keys, live PostgreSQL 16 GitHub Actions CI run, cross-platform (`mac-x64`/`win32`/`linux`) runtime qualification, and live WireGuard/PF kernel verification. See [docs/release-final-qualification/00_EXECUTIVE_RELEASE_DECISION.md](docs/release-final-qualification/00_EXECUTIVE_RELEASE_DECISION.md) and [docs/release-final-qualification/14_FINAL_ACCEPTANCE_MATRIX.md](docs/release-final-qualification/14_FINAL_ACCEPTANCE_MATRIX.md).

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

All engineering reports, qualification artifacts, and release evidence are organized under `docs/`:
- **`docs/release-final-qualification/`** — Latest final qualification bundle (`00`–`16`, `acceptance-matrix.json`, `sbom.json`, `SHA256SUMS.txt`)
- **`docs/release-completion/`** — Release-completion evidence bundle (native C++ compile, SQLite backup/recovery, performance, SBOM)
- **`docs/lavray-reports/`** — 85 archived LAVRAY security, dependency, VPN/PF, packaging, and qualification reports (`.md` & `.json`)
- **`docs/haya-phase-reports/`** — 39 archived HAYA Phases 1–35 engineering reports and release-gate JSON artifacts

Key reports:
- [docs/release-final-qualification/00_EXECUTIVE_RELEASE_DECISION.md](docs/release-final-qualification/00_EXECUTIVE_RELEASE_DECISION.md) — Latest Public Beta & Production decision, blockers & summary (`d63def2`)
- [docs/release-final-qualification/14_FINAL_ACCEPTANCE_MATRIX.md](docs/release-final-qualification/14_FINAL_ACCEPTANCE_MATRIX.md) — Machine- & human-readable acceptance matrix (`acceptance-matrix.json`, `sbom.json`, `SHA256SUMS.txt`)
- [docs/release-final-qualification/15_PRECOMMIT_INTEGRITY_REVIEW.md](docs/release-final-qualification/15_PRECOMMIT_INTEGRITY_REVIEW.md) — Independent updater/IPC audit, 5 defects fixed, full clean `npm ci` & `js-yaml@4.3.3` verification
- [docs/release-final-qualification/16_CONTROLLED_GUI_E2E_REVIEW.md](docs/release-final-qualification/16_CONTROLLED_GUI_E2E_REVIEW.md) — Controlled GUI E2E run history & macOS WindowServer occlusion diagnosis
- [docs/release-completion/FINAL_PUBLIC_BETA_AND_PRODUCTION_DECISION.md](docs/release-completion/FINAL_PUBLIC_BETA_AND_PRODUCTION_DECISION.md) — Release-completion evidence bundle (native C++ compile, SQLite backup/recovery, performance, SBOM)
- [LAVRAY_FINAL_OVERRIDE_REVIEW.md](docs/lavray-reports/LAVRAY_FINAL_OVERRIDE_REVIEW.md) — Independent review of all scoped `package.json` dependency overrides & `node-gyp@13` engine caveat
- [LAVRAY_DEPENDENCY_REMEDIATION_RESULTS.md](docs/lavray-reports/LAVRAY_DEPENDENCY_REMEDIATION_RESULTS.md) — Full closure of all 31 GHSA advisories (`0` vulnerabilities under npm 10 & npm 11)
- [LAVRAY_LOCKFILE_INTEGRITY_RESULTS.md](docs/lavray-reports/LAVRAY_LOCKFILE_INTEGRITY_RESULTS.md) — Real clean `npm ci` & dual-npm audit verification
- [LAVRAY_PARSER_COMPATIBILITY_RESULTS.md](docs/lavray-reports/LAVRAY_PARSER_COMPATIBILITY_RESULTS.md) — `linkedom@0.18.15` + `htmlparser2@12.0.0` + `domutils@4.1.2` callback & packaged Readability verification
- [LAVRAY_BUILD_TOOLCHAIN_COMPATIBILITY.md](docs/lavray-reports/LAVRAY_BUILD_TOOLCHAIN_COMPATIBILITY.md) — `tar@8.2.3`, `node-gyp@13.2.0`, `minimatch@11.0.28`, and `semver@7.8.6` consumer compatibility audit
- [LAVRAY_NODE22_RUNTIME_QUALIFICATION.md](docs/lavray-reports/LAVRAY_NODE22_RUNTIME_QUALIFICATION.md) — Isolated Node `v22.24.0` LTS CI-parity qualification
- [LAVRAY_NATIVE_PACKAGING_OPTIMIZATION.md](docs/lavray-reports/LAVRAY_NATIVE_PACKAGING_OPTIMIZATION.md) — Source-map exclusion & architecture-aware `better-sqlite3` prebuild pruning (`79M → 33M` `app.asar`)
- [LAVRAY_VPN_PF_MANUAL_QUALIFICATION.md](docs/lavray-reports/LAVRAY_VPN_PF_MANUAL_QUALIFICATION.md) — Isolated macOS PF anchor self-test & live WireGuard verification procedure
- [LAVRAY_MACOS_SIGNING_AND_NOTARIZATION_READINESS.md](docs/lavray-reports/LAVRAY_MACOS_SIGNING_AND_NOTARIZATION_READINESS.md) — Code signing, hardened runtime entitlements, notarization & distribution checklist
- [LAVRAY_INDEPENDENT_ADVERSARIAL_SECURITY_AUDIT.md](docs/lavray-reports/LAVRAY_INDEPENDENT_ADVERSARIAL_SECURITY_AUDIT.md) — Master & adversarial security audit (`SEC-01..06`, `IND-01..04`)
- [LAVRAY_FINAL_RC_CLOSURE_REPORT.md](docs/lavray-reports/LAVRAY_FINAL_RC_CLOSURE_REPORT.md) — Release Candidate closure report (`FULLSCREEN` root cause, PostgreSQL & signing status)
- [HAYA_PHASE35_ENGINEERING_REPORT.md](docs/haya-phase-reports/HAYA_PHASE35_ENGINEERING_REPORT.md) — Phase 35 final RC proof, ARM64 binary check & live regressions
- [HAYA_PHASE29_ENGINEERING_REPORT.md](docs/haya-phase-reports/HAYA_PHASE29_ENGINEERING_REPORT.md) — Phase 29 live Ollama `haya-v2:latest` restoration, HTTP 501 fallback fix & tool-calling results
- [HAYA_PHASE28_ENGINEERING_REPORT.md](docs/haya-phase-reports/HAYA_PHASE28_ENGINEERING_REPORT.md) — Phase 28 orchestrator core integration & UI task observability
- [HAYA_PHASE23_ENGINEERING_REPORT.md](docs/haya-phase-reports/HAYA_PHASE23_ENGINEERING_REPORT.md) — Phase 23 framework-aware filler, canonical form identity & real Electron qualification (`30/30`)
- [HAYA_PHASE22_ENGINEERING_REPORT.md](docs/haya-phase-reports/HAYA_PHASE22_ENGINEERING_REPORT.md) — Phase 22 live rendered-DOM inspector, verified field filler & 150-scenario qualification
- [HAYA_PHASE21_ENGINEERING_REPORT.md](docs/haya-phase-reports/HAYA_PHASE21_ENGINEERING_REPORT.md) — Phase 21 readiness engine, SHA-256 approval snapshot hash & 12-page real ATS inspection
- [HAYA_PHASE20_ENGINEERING_REPORT.md](docs/haya-phase-reports/HAYA_PHASE20_ENGINEERING_REPORT.md) — Phase 20 live public ATS job discovery (Greenhouse/Lever/Ashby), ATS adapters & batch orchestration
- [HAYA_PHASE19_ENGINEERING_REPORT.md](docs/haya-phase-reports/HAYA_PHASE19_ENGINEERING_REPORT.md) — Phase 19 CDP-4/CDP-14 fixes, Free Fall audit & Autonomous Career Agent core/UI
- [HAYA_PHASE18_ENGINEERING_REPORT.md](docs/haya-phase-reports/HAYA_PHASE18_ENGINEERING_REPORT.md) — Phase 18 intent-to-action router, 500/500 & 300/300 verifier fixes & live browser qualification
- [HAYA_PHASE17_ENGINEERING_REPORT.md](docs/haya-phase-reports/HAYA_PHASE17_ENGINEERING_REPORT.md) — Phase 17 semantic citation intelligence, 500-case blind verifier & 150-task live research qualification
- [HAYA_PHASE16_ENGINEERING_REPORT.md](docs/haya-phase-reports/HAYA_PHASE16_ENGINEERING_REPORT.md) — Phase 16 independent reliability certification, 250-case adversarial verifier & release gates
- [HAYA_PHASE14_ENGINEERING_REPORT.md](docs/haya-phase-reports/HAYA_PHASE14_ENGINEERING_REPORT.md) — Phase 14 release-candidate qualification, citation reliability, Apple Silicon swap stability & RC gates
- [HAYA_PHASE11_ENGINEERING_REPORT.md](docs/haya-phase-reports/HAYA_PHASE11_ENGINEERING_REPORT.md) — Phase 11 independent audit, 150-task 3-model evaluation & beta readiness gate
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
