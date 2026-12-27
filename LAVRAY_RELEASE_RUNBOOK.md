# LAVRAY Release Runbook

1. **Pre-flight:** Ensure clean `main`, `npm run typecheck`, `npm run build`, and `HAYA_EVAL_MODEL=haya-v2:latest npm run test:unit` all exit `0`.
2. **Database CI:** Confirm `.github/workflows/ci.yml` (`postgres:16-alpine`) passes `tests/integration/postgres-account.integration.test.ts`.
3. **Interactive E2E:** Run `npm run test:e2e` inside an active foreground macOS Space and confirm **`37/37`** including `[FULLSCREEN]`.
4. **Package (ARM64):** Run `npm run package` → produces `release/mac-arm64/LAVRAY Browser.app`.
5. **Sign & Notarize:** Install Developer ID Application certificate in Keychain, export `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID`, and run `build/sign-and-notarize.sh release/mac-arm64/LAVRAY Browser.app`.
6. **Verify:** Confirm `spctl -a -t exec -vv` accepts the stapled app and publish SHA-256 checksums.
7. **Auto-Update & Rollback:** Publish signed HTTPS update metadata, test vN → vN+1 upgrade, and verify rollback on checksum mismatch.
