# LAVRAY Browser — Attack Surface & Trust Boundary Report

**Date:** 2026-12-27  
**Repository:** `/Users/mouuuryan/LAVRAY`

| Surface | Input / Controller | Trust Boundary | Validation / Auth | Failure Behavior | Evidence |
|---|---|---|---|---|---|
| Electron Main & Preload | Renderer IPC (`window.lavray`) | Renderer → Main | `validateIpcSender()` + Zod `validateIpcPayload()` | Throws/rejects | `register-handlers.ts`, `[SEC-1]` |
| Remote WebContentsView | Arbitrary websites | Internet → Chromium tab | `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, `isAllowedPageInitiatedUrl()` (`IND-04`) | Blocks `file://`/`data:` & denies preload | `tab-manager.ts`, `[SEC-1]`, `independent-adversarial-fuzz.test.ts` |
| Reader View HTML | Remote article HTML | Internet → Privileged Renderer | 2 MB cap + O(n) guard + `sanitizeReaderHtml()` (`SEC-01`) | Strips active tags/handlers/URIs | `master-security-audit.test.ts`, `independent-adversarial-fuzz.test.ts` |
| API Workbench HTTP | User/script URLs & secrets | Renderer → Outbound Network | `SsrfGuard` + CRLF header check + cross-origin redirect credential strip (`IND-01`) | Blocks private IPs / strips secrets | `independent-adversarial-fuzz.test.ts` |
| Backend SSRF Guard | Research/fetch URLs | Untrusted URL → Backend | Bracket-stripped IPv4/IPv6 checks (`SEC-02`), manual redirects, DNS rebinding check | Throws `SsrfBlockedError` | `master-security-audit.test.ts` |
| Local MCP Server | Localhost JSON-RPC client | External client → Main | `127.0.0.1`, `Host`/`Origin`, `timingSafeEqual` Bearer, plain-object & proto-key filter, metadata block (`IND-02`) | `400`/`401`/`403`/`429` | `mcp-server.ts`, `[SEC-5]` |
| File Attachments | User/dragged PDFs/images | Filesystem → Main/LLM | Size caps, `%PDF-`/image magic bytes, bounded `zlib.inflateSync` (`SEC-03`) | Rejects cleanly | `master-security-audit.test.ts` |
| Resume Parser | Uploaded TXT/PDF/DOCX | Filesystem → Career Profile | 15 MB cap, `%PDF-` header, null/bidi strip (`IND-03`) | Throws clean error | `independent-adversarial-fuzz.test.ts`, `haya-phase19-career-agent.test.ts` |
| Extensions | ZIP/CRX packages | Untrusted archive → Profile | Zip-Slip check, symlink reject, 5,000-entry/200 MB cap, `resolvedRoot + path.sep` icon check (`SEC-05`) | Rejects package/icon | `extension-service.ts`, `[PROFILE-GROUPS-EXT]` |
| Search Backgrounds | User image picker | Filesystem → Renderer | Magic-byte header inspect (rejects SVG/HTML/HEIC), 20 MB cap | Rejects file | `search-background-service.ts`, `[SEARCH-BG]` E2E |
| Downloads | Remote server files | Internet → Disk | `path.basename`, null/control/bidi strip (`SEC-06`), dangerous-ext confirmation | Prompts / sanitizes | `master-security-audit.test.ts` |
| SQLite / PostgreSQL | Queries & sync records | App → DB | Parameterized `?` / `$1..$n` SQL | Literal match only | `master-security-audit.test.ts`, `production-audit-sync-scale.test.ts` |
| VPN / PF | `.conf` & tunnel state | User/OS → Network | Hook rejection, `0600` `O_NOFOLLOW`, `SecretVault`, evaluated child anchor (`VPN-SEC-01..06`) | Fails closed | `vpn-system.test.ts`, `vpn-pf-lifecycle.test.ts` |
| Permissions (`PermissionGate`) | Agent tool calls | LLM → Browser/FS | Mode check (`ask` read-only), domain rules, mandatory `sensitive` confirmation, `KillSwitch` | Denies / cancels | `master-security-audit.test.ts`, `[SEC-3]`, `[CDP-20]` |
