# LAVRAY Release Runbook

1. Run `npm run typecheck && npm run build`.
2. Run `HAYA_EVAL_MODEL=haya-v2:latest npm run test:unit` (expect `67/67`, `0` skipped).
3. Run `npm run test:e2e` in a foreground macOS session (expect `37/37` incl. `[FULLSCREEN]`).
4. Confirm `.github/workflows/ci.yml` (`postgres:16-alpine`) passes `tests/integration/postgres-account.integration.test.ts`.
5. Run `npm run package` → `release/mac-arm64/LAVRAY Browser.app`.
6. With Developer ID cert in Keychain and `APPLE_ID` / `APPLE_APP_SPECIFIC_PASSWORD` / `APPLE_TEAM_ID` exported, run `build/sign-and-notarize.sh release/mac-arm64/LAVRAY Browser.app`.
7. Verify `spctl -a -t exec -vv`, generate SHA-256 checksums, publish signed HTTPS update metadata, and verify vN → vN+1 upgrade & rollback before public release.
