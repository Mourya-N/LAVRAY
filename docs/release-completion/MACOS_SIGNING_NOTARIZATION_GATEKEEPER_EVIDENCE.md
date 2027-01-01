# macOS Signing, Notarization & Gatekeeper Evidence

- **Status:** **BLOCKED** (no Apple Developer ID Application signing identity present on this host)

## Verified Local Tooling & Config

- `build/entitlements.mac.plist`: present and configured with:
  - `com.apple.security.cs.allow-jit`
  - `com.apple.security.cs.allow-unsigned-executable-memory`
  - `com.apple.security.cs.disable-library-validation`
  - `com.apple.security.device.audio-input`
  - `com.apple.security.network.client`
  - `com.apple.security.files.user-selected.read-write`
- `package.json` `build.mac`: `hardenedRuntime: true`, `entitlements`, `entitlementsInherit`, `NSMicrophoneUsageDescription`, `NSSpeechRecognitionUsageDescription`.

## Observed Signing State

- `security find-identity -v -p codesigning` → **`0 valid identities found`**
- `codesign -dv --verbose=2 "release/mac-arm64/LAVRAY Browser.app"`:
  - `Signature=adhoc`
  - `TeamIdentifier=not set`
  - `Sealed Resources=none`
- `spctl --assess --verbose=2 "release/mac-arm64/LAVRAY Browser.app"`:
  - `code has no resources but signature indicates they must be present`
- `file` verification:
  - `release/mac-arm64/LAVRAY Browser.app/Contents/MacOS/LAVRAY Browser`: `Mach-O 64-bit executable arm64`
  - `release/mac/LAVRAY Browser.app/Contents/MacOS/LAVRAY Browser`: `Mach-O 64-bit executable x86_64`

## Steps to Close Gate

1. Provision an Apple Developer Program **Developer ID Application** certificate into a macOS signing keychain (or CI secret `CSC_LINK` + `CSC_KEY_PASSWORD`).
2. Configure App Store Connect notarization credentials (`APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID` or App Store Connect API key).
3. Build signed DMG, run `xcrun notarytool submit --wait`, staple with `xcrun stapler staple`, and verify with `codesign --verify --deep --strict` and `spctl --assess --type execute`.
