# LAVRAY Electron Security Audit

**Baseline:** `d44d424` (`main`)

## 1. Electron Isolation & IPC Boundaries (Verified in Source)
- `src/main/browser/tab-manager.ts`: `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, `setWindowOpenHandler`, `will-navigate`.
- `src/main/window-manager.ts`: `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, `will-navigate`, `setWindowOpenHandler(() => ({ action: 'deny' }))`.
- `src/main/browser/session-permissions.ts`: `setPermissionRequestHandler` enforced.
- `src/main/index.ts`: `uncaughtException` & `unhandledRejection` handlers registered.
- Live E2E `[SEC-1]`..`[SEC-5]` **all passed × 5 consecutive runs** (zero `window.lavray` leakage to remote sites, `InjectionGuard`, `PermissionGate`, upload confirmation, API key redaction, MCP Bearer auth).

## 2. Production Dependency Audit (`npm audit --omit=dev`)
- **Critical:** `0` · **Moderate:** `0` · **Low:** `0` · **High:** `3`
  - `linkedom@0.18.15` → `htmlparser2@10.1.0` → **`domutils@3.2.2`** (`GHSA-42h4-gpjh-8xhf`, `GHSA-qx47-vpjg-465w`, `GHSA-f3vc-4w2g-4762`, `GHSA-5pwf-qwq7-cwxj`, `GHSA-pvqx-4ghw-x6gp`, `GHSA-67qx-9g9r-35qr`).
  - Note: second branch (`css-select@7.0.0`) already resolves patched **`domutils@4.1.2`** and **`css-what@8.1.0`**.
  - **Do NOT apply `npm audit fix --force`:** proposes breaking downgrade `linkedom@0.18.15` → `0.0.2`.

## 3. HTML Parser Mitigations Implemented
- `MAX_READER_HTML_BYTES = 2_000_000` + `MAX_RESEARCH_HTML_BYTES = 2_000_000` (UTF-8 byte length, verified with >2.4 MB multi-byte emoji test).
- O(n) pre-parse `isSafeHtmlStructure` (`maxTags = 50_000`, `maxDepth = 128`) blocks deeply nested DOM bombs before `parseHTML()`.
- **Residual Risk:** Upstream `domutils@3.2.2` advisories remain open until a non-breaking `htmlparser2`/`linkedom` update ships.
