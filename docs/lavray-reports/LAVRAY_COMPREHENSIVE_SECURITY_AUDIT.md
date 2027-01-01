# LAVRAY Browser — Comprehensive Security Audit

**Date:** 2026-12-27  
**Repository:** `/Users/mouuuryan/LAVRAY`  
**Branch:** `main`  
**HEAD:** `d92e40b270cfe72e26035a76cff38ebc5a814dfe` (security fixes left uncommitted for review)

---

## 1. Architecture & Trust-Boundary Map

```mermaid
flowchart LR
  RemoteWeb["Untrusted Remote Web (WebContentsView)"]
  Uploads["Untrusted Files / PDFs / Images / Archives"]
  MCPClient["Localhost MCP Client (Bearer Auth)"]
  Renderer["Privileged React Renderer (window.lavray)"]
  Main["Electron Main Process (handleTrusted + Zod)"]
  Gate["PermissionGate + KillSwitch + InjectionGuard"]
  DB["SQLite (Parameterized) + SecretVault (safeStorage)"]
  Backend["Backend API + SsrfGuard + PostgreSQL"]

  RemoteWeb -- "Isolated: contextIsolation=true, sandbox=true, nodeIntegration=false" --> Main
  Uploads -- "AttachmentService (magic bytes, size & inflate caps)" --> Main
  MCPClient -- "127.0.0.1 + timingSafeEqual Bearer + Host/Origin check" --> Main
  Renderer -- "IPC via contextBridge (validateIpcSender + Zod)" --> Main
  Main --> Gate
  Gate --> DB
  Main --> Backend
```

---

## 2. Vulnerability Inventory & Remediation Status

| ID | Severity | Area | Root Cause | File | Status |
|---|---|---|---|---|---|
| **SEC-01** | **HIGH** | Stored/Reflected XSS | `ReaderView.tsx` passed Readability HTML directly into `dangerouslySetInnerHTML` inside the privileged renderer without an allowlist sanitizer. | `src/main/browser/reader-extractor.ts` | **FIXED & VERIFIED** (`sanitizeReaderHtml()`) |
| **SEC-02** | **HIGH** | SSRF (IPv6 Bracket Bypass) | `new URL('http://[::1]/').hostname` returns `'[::1]'`, causing `net.isIP('[::1]') === 0` in `validateUrlSyntax()` and `validateResolvedHost()`. | `src/backend/security/ssrf-guard.ts` | **FIXED & VERIFIED** (bracket stripping) |
| **SEC-03** | **HIGH** | DoS / File Spoofing | Unbounded `zlib.inflateSync(streamRaw)` in PDF parser (no `maxOutputLength` or cumulative cap); missing `%PDF-` and image magic-byte validation; null bytes in extracted text. | `src/main/agent/attachment-service.ts` | **FIXED & VERIFIED** |
| **SEC-04** | **MEDIUM** | Prompt Injection | Zero-width/bidi override smuggling bypassed regexes; missing prompt-extraction, authority-spoofing, and forced-submission rules; unsanitized `label` attribute in `wrapUntrustedContent()`. | `src/main/security/injection-guard.ts` | **FIXED & VERIFIED** |
| **SEC-05** | **MEDIUM** | Path Traversal / Symlink Read | `readIconAsDataUrl()` lacked `+ path.sep` on `startsWith(resolvedRoot)` (sibling-prefix collision) and did not reject symlinks via `lstatSync()`. | `src/main/browser/extension-service.ts` | **FIXED & VERIFIED** |
| **SEC-06** | **LOW** | Filename Spoofing | `resolveUniqueFilePath()` did not strip null bytes, ASCII control chars, or bidi RTLO characters (`\u202E`). | `src/main/browser/download-manager.ts` | **FIXED & VERIFIED** |
| **SEC-07** | **HIGH (prod) / CRITICAL (dev)** | Supply-Chain CVEs | Upstream `npm audit`: prod has `3` high (`linkedom`→`htmlparser2`→`domutils`, semver-major break to `0.0.2`); dev has `1` critical (`cross-spawn` Windows cmd injection), `1` high (`tar`), `7` moderate (`electron-builder`). | `package.json` / `package-lock.json` | **OPEN (UPSTREAM / MITIGATED)** — prod HTML guarded by O(n) pre-parse caps & 2 MB limit; `--force` NOT executed |

---

## 3. OWASP / Electron Surface Summary

- **SQL / SQLite injection:** Inspected parameterized queries in `browser-repo.ts` (`searchHistory` uses static literal clauses + `?`) and `postgres-repository.ts` (`$1..$5` placeholders). SQLi payload `"' OR '1'='1' --"` returned `0` rows.
- **Dynamic code execution / shell injection:** Zero `eval()`, zero `new Function`, zero `shell: true`, zero `execSync` in `src/`. All subprocesses use `execFile` / `execFileAsync`.
- **Electron renderer isolation:** Verified `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, `webSecurity: true`, `allowRunningInsecureContent: false` across `BrowserWindow` and `WebContentsView`. Remote pages have zero access to `window.lavray` (`[SEC-1]` E2E **PASS**).
- **IPC boundary:** `validateIpcSender()` checks exact `trustedWebContentsId()` and origin prefix; `validateIpcPayload()` validates inputs with Zod schemas.
- **Secrets & vault:** `SecretVault` uses OS keychain `safeStorage` (`SS01`) in production and refuses plaintext storage when unavailable. `redactSecrets()` / `redactObjectSecrets()` scrub keys/tokens from logs.
- **Local MCP server:** Disabled by default (`enabled: false`), strictly binds `127.0.0.1`, validates `Host` / `Origin` headers (DNS rebinding & CSRF guard), compares Bearer tokens using `timingSafeEqual`, enforces per-minute rate limiting, and defaults `allowNavigation` / `allowAutomation` to `false`.
- **Extension archive extraction:** `validateZipArchiveBeforeExtract()` rejects path traversal, Zip-Slip, symlinks, special files, >5,000 entries, and >200 MB uncompressed size.
