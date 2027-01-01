# LAVRAY Network Security

- **Source:** [fast-fetch.ts](file:///Users/mouuuryan/LAVRAY/src/main/browser/fast-fetch.ts), [register-handlers.ts](file:///Users/mouuuryan/LAVRAY/src/main/ipc/register-handlers.ts), [secrets.ts](file:///Users/mouuuryan/LAVRAY/src/main/security/secrets.ts)

## Protections Verified

1. **SSRF Deny-Set (`isForbiddenIp`):** Blocks `0.0.0.0/8`, `10.0.0.0/8`, `127.0.0.0/8`, `169.254.0.0/16`, `172.16.0.0/12`, `192.168.0.0/16`, `100.64.0.0/10` (incl. `100.100.100.200`), `198.18.0.0/15`, `192.88.99.0/24`, `192.0.0.0/24` (except `.9/.10`), `224.0.0.0/3`, IPv6 `::`, `::1`, `fc00::/7`, `fe80::/10`, `ff00::/8`, plus **both dotted-decimal and hex-colon IPv4-mapped/compatible IPv6** (e.g., `new URL('http://[::ffff:127.0.0.1]/')` → `[::ffff:7f00:1]`, `::ffff:a9fe:a9fe`).
2. **Anti-DNS-Rebinding:** `resolveAndCheckHost()` checks every DNS A/AAAA record before connecting and pins the validated IP into Node's `lookup` callback (supporting `options.all === true`). Re-executed on every redirect hop.
3. **Redirect & Scheme Hygiene:** Only `http:`/`https:`, no embedded credentials, max 5 redirect hops, HTTPS→HTTP downgrade blocked.
4. **Decompression Bounds:** Reverse-order RFC 9110 `Content-Encoding` chain decoding with `maxOutputLength: maxBytes` (`2 MiB`). Unsupported encodings throw cleanly.
5. **Cache Isolation & `304` Safety:** Partitioned by `cachePartition::url`; `Cache-Control: no-store`/`private` responses are never cached and trigger immediate eviction if returned on `304 Not Modified`.
6. **IPC & Secrets:** All new IPC handlers use `handleTrusted(...)`. API keys reside exclusively in OS-encrypted `SecretVault`; MCP snippets emit `<YOUR_LAVRAY_MCP_TOKEN>` placeholders by default.
