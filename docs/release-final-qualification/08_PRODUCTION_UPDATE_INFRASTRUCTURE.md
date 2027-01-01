# 08 — Production Update Infrastructure

- **Local Module & IPC Status:** **PASS** (`src/main/updater/secure-updater.ts`, `src/main/updater/updater-service.ts`, sender-validated IPC in `register-handlers.ts`, wired in `src/main/index.ts`, **22/22** tests pass)
- **Production Infrastructure Status:** **BLOCKED** (no HTTPS feed server, CDN, or offline Ed25519 signing keys exist yet)

## Required External Provisioning Checklist

1. **HTTPS Hosting / CDN:** Provision a TLS-terminated origin serving immutable versioned artifacts and signed `manifest.json` per channel (`stable`, `beta`).
2. **Offline Ed25519 Keypair:** Generate outside Git; store private key in HSM/CI secret manager; pin SPKI public key(s) by `keyId` inside main-process `UpdaterService` config.
3. **Key Rotation & Revocation:** Support overlapping `trustedPublicKeys` during rotation and use `revokedKeyIds` for compromised keys (already implemented in `SecureUpdater`).
4. **Manifest Expiry & Replay Protection:** Publish signed `expiresAt` ISO-8601 timestamps (already enforced in `SecureUpdater`).
5. **Channel & Staged Rollout Policy:** Separate `stable` and `beta` feeds; monitor crash/rollback telemetry before expanding rollout percentages.
6. **End-to-End Acceptance:** Test real signed update download, install, restart, and rollback against a staging HTTPS feed prior to Public Beta GO.
