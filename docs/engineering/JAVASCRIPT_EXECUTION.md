# LAVRAY JavaScript Execution & Isolation

- **Interactive Web Execution:** Standard Chromium V8 renderer isolates inside sandboxed `WebContentsView` tabs (`contextIsolation: true`, `nodeIntegration: false`, `app.enableSandbox()`).
- **Main-Process Protection:** Untrusted web content has zero access to `window.lavray`, Electron APIs, or local files. Verified by GUI security checks `[SEC-1..5]`.
- **IPC Boundary:** All privileged renderer calls pass through `handleTrusted(...)` (`src/main/ipc/register-handlers.ts` + `src/main/security/ipc-validator.ts`), validating trusted `webContents.id` and frame origin.
- **Cancellation & Watchdogs:** Abort controllers and explicit timeouts bound Fast Fetch requests, batch pools (`fetchBatch`), AI provider requests (`ClaudeProvider`, `CodexProvider`, `SelfHostedOpenAiProvider`), and updater operations (`SecureUpdater`).
