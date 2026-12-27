# LAVRAY Browser — Security Remediation Report

**Date:** 2026-12-27  
**Repository:** `/Users/mouuuryan/LAVRAY`  
**HEAD:** `d92e40b270cfe72e26035a76cff38ebc5a814dfe` (uncommitted working-tree changes)

---

## Fixes Implemented & Retested

| ID | Severity | File Changed | Fix Summary | Regression Test |
|---|---|---|---|---|
| **SEC-01** | **HIGH** | `src/main/browser/reader-extractor.ts` | Added DOM-allowlist `sanitizeReaderHtml()` before `ReaderView.tsx` `dangerouslySetInnerHTML`. | `master-security-audit.test.ts` (`SEC-01`) **PASS** |
| **SEC-02** | **HIGH** | `src/backend/security/ssrf-guard.ts` | Stripped IPv6 `[` `]` brackets in `validateUrlSyntax()` and `validateResolvedHost()` so `net.isIP()` catches `[::1]`, `[::ffff:127.0.0.1]`, `[fc00::1]`, `[fe80::1]`. | `master-security-audit.test.ts` (`SEC-02`) **PASS** |
| **SEC-03** | **HIGH** | `src/main/agent/attachment-service.ts` | Bounded `zlib.inflateSync` (`2 MB` per stream, `8 MB` total, `200` streams); added `%PDF-` and image magic-byte signature validation (blocking spoofed SVG/HTML); stripped null/control chars from extracted text. | `master-security-audit.test.ts` (`SEC-03`) **PASS** |
| **SEC-04** | **MEDIUM** | `src/main/security/injection-guard.ts` | Stripped zero-width/bidi override chars before scanning; added prompt-extraction, authority-spoofing, and forced-submission rules; sanitized `label` attribute in `wrapUntrustedContent()`. | `master-security-audit.test.ts` (`SEC-04`) **PASS** |
| **SEC-05** | **MEDIUM** | `src/main/browser/extension-service.ts` | Fixed sibling-directory prefix check (`resolvedRoot + path.sep`) and rejected symlinks/non-files in `readIconAsDataUrl()`. | `typecheck`, `build`, `test:e2e` **PASS** |
| **SEC-06** | **LOW** | `src/main/browser/download-manager.ts` | Stripped null bytes, ASCII control chars, and bidi RTLO overrides from download filenames in `resolveUniqueFilePath()`. | `master-security-audit.test.ts` (`SEC-06`) **PASS** |

## Open Upstream Findings (Not Force-Upgraded)

- **Production (`npm audit --omit=dev`):** `0` critical, `3` high (`linkedom` → `htmlparser2` → `domutils`). Mitigated in `reader-extractor.ts` and `research-extractor.ts` by 2 MB UTF-8 caps and O(n) `isSafeHtmlStructure(50_000, 128)`.
- **Dev-only (`npm audit`):** `1` critical (`cross-spawn 7.0.0–7.1.0`, Windows command injection), `1` high (`tar <=8.0.1`, symlink containment), `7` moderate (`electron-builder` chain). Build-time tools only, not shipped in app runtime.
