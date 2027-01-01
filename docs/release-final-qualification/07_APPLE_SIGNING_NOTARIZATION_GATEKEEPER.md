# 07 — Apple Signing, Notarization & Gatekeeper

- **Status:** **BLOCKED**
- **Host Check:** `security find-identity -v -p codesigning` → **`0 valid identities found`**.
- **Existing Bundle State:** `release/mac-arm64/LAVRAY Browser.app` is ad-hoc signed (`Signature=adhoc`, `TeamIdentifier=not set`), and `spctl --assess` fails.
- **Configuration Verified:** `build/entitlements.mac.plist` and `package.json` `build.mac` (`hardenedRuntime: true`, `entitlements`, `entitlementsInherit`, microphone/speech usage descriptions) are present.
- **Exact User Action to Close:** Provision an Apple Developer ID Application certificate (`CSC_LINK`/`CSC_KEY_PASSWORD`) and App Store Connect notarization credentials in CI/keychain, build signed DMG, run `xcrun notarytool submit --wait`, staple, and verify with `codesign --verify --deep --strict` and `spctl --assess --type execute`.
