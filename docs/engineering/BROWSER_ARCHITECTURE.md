# LAVRAY Browser Architecture

- **Primary Engine:** Electron `42.11.18` with isolated Chromium `WebContentsView` tabs for full interactive rendering, CSS, JS, WebGL, media, and extensions.
- **Fast Document Path:** [fast-fetch.ts](file:///Users/mouuuryan/LAVRAY/src/main/browser/fast-fetch.ts) (`FastFetchEngine`) for lightweight HTTP/HTTPS retrieval, metadata, Markdown, links, bounded-concurrency batching (`fetchBatch`), and LRU/TTL caching with `ETag`/`304` revalidation.
- **Robots Policy:** [robots-policy.ts](file:///Users/mouuuryan/LAVRAY/src/main/browser/robots-policy.ts) (`RobotsPolicyCache`) providing RFC 9309-aligned `User-agent`, `Allow`/`Disallow` longest-match, wildcard `*`/`$`, and `Crawl-delay` parsing with TTL caching.
- **Intelligence Layer:** HAYA orchestrator (`src/main/agent/`) with `ASK` (read-only) and `AGENT` (authorized multi-step execution) modes.
- **Persistence & Search:** Local-first SQLite (`better-sqlite3` with WAL + FTS5) + OS-encrypted `SecretVault` (`safeStorage`).
