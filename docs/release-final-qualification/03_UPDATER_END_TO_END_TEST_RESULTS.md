# 03 — Updater End-to-End Test Results

- **Test Suite:** `tests/unit/secure-updater.test.ts`
- **Result:** **22 passed / 22 total** (executed inside full unit suite under Node `v22.24.0` LTS / Electron `42.11.18`)
- **Scope Note:** Uses ephemeral Ed25519 test keypairs and an isolated `127.0.0.1` loopback fixture server (`allowInsecureTestLoopback: true`, test-only). Production HTTPS CDN delivery and live app-bundle replacement via a hosted feed remain **`BLOCKED`**.

## Covered Scenarios

1. Valid signed update check, Ed25519 verify, download, SHA-512 verify, and stage
2. Same-version `up_to_date` handling
3. Malformed metadata JSON rejected (`INVALID_MANIFEST`)
4. Tampered manifest after signing rejected (`INVALID_SIGNATURE`)
5. Unsigned manifest rejected (`UNSIGNED_MANIFEST`)
6. Untrusted/wrong signing key rejected (`INVALID_SIGNATURE`)
7. Tampered downloaded package rejected (`CHECKSUM_MISMATCH`) and `.part` deleted
8. Wrong platform/arch manifest rejected (`PLATFORM_MISMATCH`)
9. Wrong release channel rejected (`CHANNEL_MISMATCH`)
10. Semver downgrade attempt blocked (`DOWNGRADE_BLOCKED`)
11. Interrupted download resumed via HTTP `Range`
12. HTTP 503 error handled cleanly (`HTTP_ERROR`)
13. Corrupted archive magic bytes rejected even with matching SHA-512 (`CORRUPTED_ARCHIVE`)
14. Insufficient disk space preflight rejected (`INSUFFICIENT_DISK_SPACE`)
15. Interrupted `applying` crash state recovered as `rolled_back`
16. Unrelated `lavray.db` user database preserved across staging/rollback
17. Unreachable server handled cleanly (`UpdaterError`)
18. Malicious redirect to untrusted origin blocked (`UNTRUSTED_ORIGIN`)
19. Production URL validator blocks HTTP, embedded credentials, private/loopback SSRF IPs, and untrusted origins
20. Expired signed manifest rejected (`MANIFEST_EXPIRED`)
21. Revoked `keyId` rejected (`REVOKED_SIGNING_KEY`)
22. `UpdaterService` fails closed (`configured: false`) when production feed and keys are unconfigured
