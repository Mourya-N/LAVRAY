# LAVRAY Browser — File Ingestion & Database Security Report

**Date:** 2026-12-27  
**Repository:** `/Users/mouuuryan/LAVRAY`

## File Ingestion Security
- **`AttachmentService` (`SEC-03`):** `10 MB` image / `15 MB` PDF / `2 MB` text caps; independent `%PDF-` and PNG/JPEG/GIF/WEBP magic-byte checks (SVG/HTML spoofed as images rejected); bounded `zlib.inflateSync` (`2 MB` per stream, `8 MB` total, `200` streams); null/control-char stripping.
- **`resume-parser.ts` (`IND-03`):** `15 MB` cap, `%PDF-` header check, null/control/bidi stripping, `350,000`-char text limit.
- **`SearchBackgroundService`:** Magic-byte inspect rejecting SVG/HTML/HEIC, `20 MB` cap, `16,384 px` dimension cap (`[SEARCH-BG]` E2E **PASS**).
- **`ExtensionService` (`SEC-05`):** Zip-Slip, symlink, special-file, `5,000`-entry / `200 MB` caps, strict `resolvedRoot + path.sep` + `lstatSync` icon check.
- **`DownloadManager` (`SEC-06`):** `path.basename`, null/control/bidi RTLO strip, executable/script confirmation prompt.
- **No antivirus claim:** LAVRAY does **not** bundle an AV/malware scanner.

## Database Security
- SQLite (`browser-repo.ts`, `platform-repo.ts`) and PostgreSQL (`postgres-repository.ts`) use parameterized `?` and `$1..$n` placeholders across inspected query paths.
- SQLi test `"' OR '1'='1' --"` returned `0` rows (`master-security-audit.test.ts` **PASS**).
- `MemoryService.save()` refuses private-mode persistence and sensitive secrets/keys (**PASS**).
- **Blocked:** `postgres-account.integration.test.ts` skipped locally (`DOCKER_DOWN`).
