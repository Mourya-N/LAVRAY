# LAVRAY Security Qualification

- **Network Security:** Centralized IANA SSRF deny-set (`isForbiddenIp()`), dotted-decimal and hex-colon IPv4-mapped/compatible IPv6 decoding (`ipv4FromMappedV6Tail()`), DNS-resolution-time validation with socket lookup pinning, redirect revalidation, HTTPS→HTTP downgrade blocking, bounded RFC 9110 decompression chains (`maxOutputLength: 2 MiB`), `Cache-Control: no-store/private` exclusion (including on `304`).
- **Updater Security:** Ed25519 manifest signature verification, signed `expiresAt` replay protection, `revokedKeyIds`, SHA-512 streaming hash, archive magic-byte validation, `Content-Range` checks, path-traversal checks, crash recovery/rollback.
- **IPC & Secrets:** `handleTrusted(...)` sender/origin enforcement on all privileged IPC endpoints; OS-encrypted `SecretVault` (`safeStorage`).
- **Dependency Hygiene:** Version-scoped `overrides` in `package.json` keeping both full and `--omit=dev` `npm audit` clean.
