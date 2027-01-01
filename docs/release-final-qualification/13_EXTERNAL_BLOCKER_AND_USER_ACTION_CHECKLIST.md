# 13 — External Blocker and User Action Checklist

1. **Apple Developer ID Signing & Notarization (`BLOCKED`, owner: User / Apple):**
   - Enroll/configure Developer ID Application certificate (`CSC_LINK`, `CSC_KEY_PASSWORD`) and App Store Connect notarization credentials in CI/keychain.
   - Sign, notarize (`xcrun notarytool submit --wait`), staple, and verify with `codesign --verify --deep --strict` and `spctl --assess --type execute`.
2. **Production Update Hosting & Offline Ed25519 Keys (`BLOCKED`, owner: User / Hosting Provider):**
   - Generate offline Ed25519 release signing keypair (keep private key out of Git).
   - Provision HTTPS CDN serving versioned artifacts + signed `manifest.json` (with `expiresAt`).
   - Supply `feedUrl`, `trustedPublicKeys`, and `allowedOrigins` to `UpdaterService` in `src/main/index.ts` (or build-time config) and test a live staging update.
3. **PostgreSQL 16 Live CI (`BLOCKED`, owner: User / GitHub):**
   - Push authorized commits and inspect the `LAVRAY CI` GitHub Actions run (`postgres:16-alpine` with `REQUIRE_POSTGRES=1`), or start Docker Desktop locally and run the integration test.
4. **Cross-Platform Runners (`NOT TESTED`, owner: Platform Runners):**
   - Execute install/launch/SQLite/FTS5/upgrade/uninstall checks on native Intel macOS, Windows x64, and Linux x64 hosts before advertising those platforms.
5. **Live WireGuard & Kernel PF (`BLOCKED`, owner: User / Privileged Host):**
   - Test with a real WireGuard peer `.conf` and authorized temporary PF child anchor before advertising verified system-wide packet-level VPN enforcement.
