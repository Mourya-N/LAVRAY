# LAVRAY Fast Fetch Engine

- **Source:** [fast-fetch.ts](file:///Users/mouuuryan/LAVRAY/src/main/browser/fast-fetch.ts)
- **IPC:** `lavray:fast-fetch:fetch`, `lavray:fast-fetch:prefetch` (via `handleTrusted`)
- **UI:** [ExternalAgentsSettingsSection.tsx](file:///Users/mouuuryan/LAVRAY/src/renderer/components/views/ExternalAgentsSettingsSection.tsx)

## Purpose

Provides a lightweight, non-Chromium HTTP/HTTPS retrieval path for instant document previews, metadata extraction, Markdown conversion, and HAYA reading workflows without spinning up a full renderer or GPU pipeline. Full interactive browsing continues to use Chromium `WebContentsView`.

## Key Capabilities

- **Keep-alive connection pooling:** Shared HTTP/HTTPS agents (`maxSockets: 16`, `maxFreeSockets: 8`).
- **Network security & SSRF protection:** Centralized IPv4/IPv6/IANA deny-set (`isForbiddenIp()`), hex & dotted IPv4-mapped/compatible IPv6 decoding (`ipv4FromMappedV6Tail()`), DNS-resolution-time validation with socket lookup pinning (handling `options.all`), and manual redirect revalidation (max 5 hops, blocks HTTPS→HTTP downgrade).
- **Bounded decompression:** RFC 9110 reverse-order decoding of `gzip`/`x-gzip`, `deflate`, and `br` with `maxOutputLength: maxBytes` (default `2 MiB`) at every stage; rejects unsupported encodings.
- **Partitioned caching & revalidation:** LRU + TTL cache keyed by `cachePartition::url`, `ETag`/`Last-Modified` → `304 Not Modified` revalidation, `Cache-Control: no-store`/`private` exclusion (including on `304` responses), and concurrent in-flight request deduplication.
- **Extraction & telemetry:** Title, `lang`, canonical URL, description, `og:title`, `og:image`, cleaned Markdown, links (up to 100, `javascript:` filtered), word count, and phase timings (`dnsMs`, `ttfbMs`, `downloadMs`, `parseMs`, `totalMs`).

## Limitations

- Does not execute JavaScript; pages requiring client-side rendering or interactive controls escalate to Chromium `WebContentsView`.
- Localhost latency must never be conflated with public internet RTT (see [PERFORMANCE_QUALIFICATION.md](PERFORMANCE_QUALIFICATION.md)).
