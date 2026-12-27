# LAVRAY Browser — Input Validation & File Ingestion Audit

**Date:** 2026-12-27  
**Repository:** `/Users/mouuuryan/LAVRAY`

---

## 1. External Input Surfaces Reviewed

| Input Surface | Controls Verified | Status |
|---|---|---|
| IPC payloads | `validateIpcPayload(ZodSchema, payload)` + `validateIpcSender()` | **PASS** |
| SQLite / PostgreSQL queries | Parameterized `?` and `$1..$n` placeholders; zero interpolated user SQL | **PASS** |
| Search / Reader HTML | 2 MB UTF-8 cap + O(n) `isSafeHtmlStructure(50_000, 128)` + new strict DOM allowlist `sanitizeReaderHtml()` (`SEC-01`) | **PASS** |
| Outbound URL fetches (`SsrfGuard`) | Scheme allowlist (`http:`/`https:`), credential block, hostname blocklist, private/reserved IPv4 & IPv6 block, bracket stripping (`SEC-02`), manual redirect re-validation, DNS rebinding check, max byte cap | **PASS** |
| Downloads (`DownloadManager`) | `path.basename`, executable/script confirmation prompt, null-byte / control-char / bidi RTLO stripping (`SEC-06`) | **PASS** |
| Extension packages (`ExtensionService`) | Zip-Slip check, symlink rejection, 5,000-entry & 200 MB caps, strict `resolvedRoot + path.sep` + `lstatSync` icon check (`SEC-05`) | **PASS** |
| WireGuard `.conf` imports | Hook directive rejection (`PostUp`, `PreUp`, `PostDown`, `SaveConfig`, `Table`), 16 KB cap, symlink rejection, `0600` `O_NOFOLLOW` temp writes | **PASS** |
| Memory persistence (`MemoryService`) | Refuses private browsing persistence (`isPrivate`), refuses secrets/tokens/keys via `containsSensitiveText()` | **PASS** |

---

## 2. Uploaded-File Ingestion Pipeline (`AttachmentService`)

Hardened in **SEC-03** (`src/main/agent/attachment-service.ts`):

1. **Configurable size limits:** Images `10 MB`, PDFs `15 MB`, text/code `2 MB`, folder ingest `120` files / `350,000` chars.
2. **Independent magic-byte signature validation:**
   - `hasPdfSignature(buf)` requires `%PDF-` header (both `ingestBuffer` and `ingestSingleFile`).
   - `hasValidImageSignature(buf)` validates `PNG`, `JPEG`, `GIF87a`/`GIF89a`, and `RIFF..WEBP` — rejecting SVG/HTML payloads disguised as images.
3. **PDF decompression-bomb defense:**
   - Per-stream `zlib.inflateSync(streamRaw, { maxOutputLength: maxOut })` capped at `2 MB`.
   - Cumulative inflated byte budget capped at `8 MB`.
   - Maximum `200` streams scanned per PDF.
   - Stops cleanly on `ERR_BUFFER_TOO_LARGE` without crashing the main process.
4. **Text sanitization:** `sanitizeExtractedText()` strips null bytes (`\0`) and ASCII control chars (preserving `\t`, `\n`, `\r`).
5. **Malware scanning disclosure:** LAVRAY does **not** include an antivirus/malware engine. Never claim AV scanning.
6. **Residual limitation:** PDF text extraction uses a bounded local FlateDecode parser rather than an out-of-process sandboxed PDF engine; scanned/image-only PDFs return metadata without OCR unless a vision model is invoked explicitly by the user.
