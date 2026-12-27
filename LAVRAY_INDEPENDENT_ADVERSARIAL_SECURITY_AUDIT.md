# LAVRAY Browser — Independent Adversarial Security Audit

**Date:** 2026-12-27  
**Repository:** `/Users/mouuuryan/LAVRAY`  
**Branch:** `main`  
**HEAD:** `d92e40b270cfe72e26035a76cff38ebc5a814dfe` (all audit fixes & reports uncommitted)

---

## 1. Executive Summary

This independent assessment audited surfaces **not** covered deeply by the prior audit (`api-workbench-service.ts`, `mcp-server.ts`, `tab-manager.ts`, `career/resume-parser.ts`, `career/job-discovery.ts`, `career/readiness-engine.ts`, `navigation.ts`, `session-permissions.ts`, `search-background-service.ts`), independently red-teamed prior fixes (`sanitizeReaderHtml`, `SsrfGuard`, `AttachmentService`), ran deterministic seeded fuzzing (`200` iterations), and verified dependency paths via `npm ls`.

We uncovered and fixed **4 brand-new vulnerabilities (`IND-01`..`IND-04`, including 3 HIGH)** on top of the 6 prior fixes (`SEC-01`..`SEC-06`).

---

## 2. Combined Vulnerability Inventory

| ID | Severity | Component | Attack Scenario | Status |
|---|---|---|---|---|
| **IND-01** | **HIGH** | `src/main/cloud/api-workbench-service.ts` | Cross-origin `3xx` redirect leaks `Authorization` & vault-injected `secretHeaderRefs` headers; CRLF header injection via `\r\n`. | **FIXED AND VERIFIED** |
| **IND-02** | **HIGH** | `src/main/mcp/mcp-server.ts` | Non-object JSON-RPC (`null`/`[]`) triggers `TypeError`; `__proto__`/`constructor`/`prototype` keys unfiltered; MCP `navigate` allowed cloud metadata / link-local targets (`169.254.169.254`). | **FIXED AND VERIFIED** |
| **IND-03** | **MEDIUM** | `src/main/agent/career/resume-parser.ts` | Missing file-size cap, missing `%PDF-` signature validation, and missing null/bidi sanitization in `extractTextFromResumeBuffer()`. | **FIXED AND VERIFIED** |
| **IND-04** | **HIGH** | `src/main/browser/tab-manager.ts` | Remote `http:`/`https:` pages could `window.open()` or navigate to `file://`, `view-source:file://`, or `data:` targets via `isAllowedNavigationUrl()`. | **FIXED AND VERIFIED** |
| **SEC-01** | **HIGH** | `src/main/browser/reader-extractor.ts` | Unsanitized Readability HTML rendered via `dangerouslySetInnerHTML`. Red-teamed against entity-encoded `&#106;avascript:`, tab-split `java\tscript:`, mixed-case `<ScRiPt>`, `data:text/html`, and `data:image/svg+xml`. | **FIXED AND VERIFIED** |
| **SEC-02** | **HIGH** | `src/backend/security/ssrf-guard.ts` | IPv6 bracket bypass (`'[::1]'`, `'[::ffff:127.0.0.1]'`). | **FIXED AND VERIFIED** |
| **SEC-03** | **HIGH** | `src/main/agent/attachment-service.ts` | Unbounded PDF `zlib.inflateSync`, missing `%PDF-`/image magic bytes, null bytes. | **FIXED AND VERIFIED** |
| **SEC-04** | **MEDIUM** | `src/main/security/injection-guard.ts` | Zero-width/bidi obfuscation, expanded indirect-injection rules, `label` breakout. | **FIXED AND VERIFIED** |
| **SEC-05** | **MEDIUM** | `src/main/browser/extension-service.ts` | Sibling-prefix traversal & symlink read in `readIconAsDataUrl()`. | **FIXED AND VERIFIED** |
| **SEC-06** | **LOW** | `src/main/browser/download-manager.ts` | Null bytes, control chars, bidi RTLO filename spoofing. | **FIXED AND VERIFIED** |
| **DEP-01** | **HIGH (prod)** | `linkedom@0.18.15` → `htmlparser2@10.1.0` → `domutils@3.2.2` | Algorithmic/stack DoS on deeply nested HTML. | **MITIGATED** (2 MB cap + O(n) `isSafeHtmlStructure(50_000, 128)` + `sanitizeReaderHtml()`) |
| **DEP-02** | **CRITICAL (dev)** | `@electron/rebuild@4.2.1`, `electron-builder@26.18.0` → `cross-spawn@7.0.6`, `tar@7.5.23` | Windows cmd injection (`cross-spawn`); symlink containment (`tar`). | **OPEN** (dev/build-time tooling only; no safe non-breaking fix without semver-major break) |
