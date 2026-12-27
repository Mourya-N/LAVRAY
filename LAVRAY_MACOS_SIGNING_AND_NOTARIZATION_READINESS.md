# LAVRAY Browser — macOS Signing, Notarization & Distribution Readiness

- **Timestamp (UTC):** `2026-12-27T17:36:43Z`
- **Repository:** `/Users/mouuuryan/LAVRAY`
- **Branch:** `main`
- **Baseline HEAD:** `08228044cc77c24a06b9a725c0998a13effa5820`
- **Status:** **`BLOCKED`** for public macOS distribution.

---

## 1. Current Signing & Gatekeeper Evidence

| Check | Command | Actual Output | Status |
|---|---|---|---|
| Signing identities | `security find-identity -v -p codesigning` | `0 valid identities found` | `BLOCKED` |
| Existing bundle signature | `codesign -dv --verbose=4 "release/mac-arm64/LAVRAY Browser.app"` | `Identifier=Electron`, `Format=app bundle with Mach-O thin (arm64)`, `CodeDirectory ... flags=0x20002(adhoc,linker-signed)`, `Signature=adhoc`, `Info.plist=not bound`, `TeamIdentifier=not set`, `Sealed Resources=none` | `BLOCKED` |
| Gatekeeper assessment | `spctl -a -vv "release/mac-arm64/LAVRAY Browser.app"` | `internal error in Code Signing subsystem` | `BLOCKED` |
| Auto-updater | `grep -rnE "autoUpdater\|electron-updater\|checkForUpdates" src package.json` | `NO_AUTO_UPDATER` | `BLOCKED` |

Note: The inspected `release/mac-arm64/LAVRAY Browser.app` bundle was rebuilt on `2026-12-27T18:23:44Z` with `HEAD 0822804` and the `package.json` `build.files` exclusions active (`app.asar` `55M`, `PACKAGED_SMOKE_PASS`), and remains unsigned (`Signature=adhoc`) because no valid Developer ID Application identity is installed.

---

## 2. Hardened Runtime & Entitlements Audit (`build/entitlements.mac.plist`)

Configured in `package.json` (`build.mac.hardenedRuntime: true`, `entitlements` and `entitlementsInherit` both pointing to `build/entitlements.mac.plist`, `gatekeeperAssess: false`):

| Entitlement | Value | Notes |
|---|---|---|
| `com.apple.security.cs.allow-jit` | `true` | Required by V8 / Electron renderer |
| `com.apple.security.cs.allow-unsigned-executable-memory` | `true` | Required by V8 / Electron |
| `com.apple.security.cs.disable-library-validation` | `true` | Review before submission; required only if loading non-Apple/non-Team-ID native addons or Chromium plugins |
| `com.apple.security.device.audio-input` | `true` | Paired with `NSMicrophoneUsageDescription` in `extendInfo` |
| `com.apple.security.network.client` | `true` | Required for browser networking and local/remote AI APIs |
| `com.apple.security.files.user-selected.read-write` | `true` | Required for user-initiated uploads/downloads |

`extendInfo` includes `NSMicrophoneUsageDescription` and `NSSpeechRecognitionUsageDescription`.

---

## 3. External Setup Checklist for Public macOS Release

1. **Apple Developer Program & Certificate:**
   - Enroll/confirm active Apple Developer Program membership.
   - Install a valid **Developer ID Application** certificate (with private key) into the signing keychain or CI secret (`CSC_LINK` + `CSC_KEY_PASSWORD`).
2. **Notarization Credentials:**
   - Configure an App Store Connect API key (`APPLE_API_KEY`, `APPLE_API_KEY_ID`, `APPLE_API_ISSUER`) or app-specific password (`APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID`).
   - Add `afterSign` / `notarize` configuration in `package.json` (or `electron-builder` notarization config) and confirm `xcrun notarytool` + `xcrun stapler staple` run cleanly.
3. **Rebuild & Bundle Hygiene:**
   - Rebuild fresh from clean `HEAD` with the `package.json` `build.files` exclusions active (`!dist/e2e/**/*`, `!dist/**/*.map`, `!dist/phase*-runner.cjs`, `!dist/career-bundle.cjs`).
   - Optionally restrict unpacked `better-sqlite3` prebuilds to target arch only (`darwin-arm64` for ARM64 builds) to avoid signing/notarizing Linux/Windows `.node` binaries.
   - Set `"gatekeeperAssess": true` in `package.json` once signing is enabled.
4. **Post-Sign Verification Commands:**
   ```bash
   codesign --verify --deep --strict --verbose=2 "release/mac-arm64/LAVRAY Browser.app"
   xcrun stapler validate "release/mac-arm64/LAVRAY Browser.app"
   spctl -a -vv "release/mac-arm64/LAVRAY Browser.app"
   ```
5. **Signed Auto-Update & Rollback Pipeline:**
   - Integrate `electron-updater` (or an equivalent signed manifest updater).
   - Host signed release artifacts + checksum/signature metadata over HTTPS with staged rollout and rollback plan.
   - Verify update download signature enforcement, corrupted-update rejection, and rollback before public launch.
6. **Fresh Clean-Machine Smoke Test:**
   - Download the notarized `.dmg` onto a separate macOS machine (no dev tools installed), verify Gatekeeper opens it without quarantine override, confirm microphone/voice, local search, HAYA, and VPN UI behave normally.
