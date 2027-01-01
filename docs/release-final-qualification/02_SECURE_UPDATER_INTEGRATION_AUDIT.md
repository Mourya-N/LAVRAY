# 02 — Secure Updater Integration Audit

- **Candidate:** `7b4b637` + local Track A hardening & integration
- **Status:** **PASS (local architecture, crypto & IPC boundary)** | **BLOCKED (production hosting & keys)**

## Findings Before This Pass

- `src/main/updater/secure-updater.ts` existed only as an isolated class (zero references in `src/main/index.ts` or `src/main/ipc/register-handlers.ts`).
- `SignedUpdateManifest` lacked an optional signed `expiresAt` replay-protection field.
- `SecureUpdaterConfig` lacked an explicit `revokedKeyIds` rejection check.

## Fixes Implemented

1. **Manifest Expiry & Key Revocation (`src/main/updater/secure-updater.ts`):**
   - Added `expiresAt?: string` to `SignedUpdateManifest` and `canonicalizeManifest()`; rejects malformed or expired manifests with `MANIFEST_EXPIRED` / `INVALID_MANIFEST`.
   - Added `revokedKeyIds?: string[]` to `SecureUpdaterConfig`; fails closed with `REVOKED_SIGNING_KEY` prior to signature verification.
2. **Main-Process Ownership (`src/main/updater/updater-service.ts`, `src/main/index.ts`):**
   - Instantiated `UpdaterService` in `src/main/index.ts` with `userDataDir`, `app.getVersion()`, and `channel: 'stable'`.
   - Fails closed (`configured: false`, zero network calls, zero fabricated URLs/keys) until production `feedUrl`, `trustedPublicKeys`, and `allowedOrigins` are provisioned.
3. **Narrow Sender-Validated IPC (`src/shared/ipc-channels.ts`, `src/main/ipc/register-handlers.ts`):**
   - Added `UPDATER_STATUS` (`lavray:updater:status`), `UPDATER_CHECK` (`lavray:updater:check`), and `UPDATER_CANCEL` (`lavray:updater:cancel`).
   - All 3 use `handleTrusted(...)` (validates BrowserWindow & sender frame origin) and accept **zero** renderer-supplied URLs, manifests, keys, or filesystem paths.
