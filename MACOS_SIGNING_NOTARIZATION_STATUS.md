# macOS Signing & Notarization Status

- **Timestamp (UTC):** `2027-01-01T07:38:53Z`
- **Repository:** `/Users/mouuuryan/LAVRAY` · **HEAD:** `9a8a195210d107aa0bbaf65424b2b315d24bd453`
- **Status:** **`BLOCKED`** — no Apple Developer ID Application signing identity installed.

---

## Verified Local Environment

- `security find-identity -v -p codesigning` → **`0 valid identities found`**
- Tools present: `/usr/bin/xcrun`, `/usr/bin/codesign`, `/usr/sbin/spctl`
- Both `release/mac-arm64/LAVRAY Browser.app` and `release/mac/LAVRAY Browser.app` were built with `hardenedRuntime: true` and `build/entitlements.mac.plist`, but signing was skipped (`adhoc` / unsigned local artifacts).
- Entitlements configured in `build/entitlements.mac.plist`: `allow-jit`, `allow-unsigned-executable-memory`, `disable-library-validation`, `device.audio-input`, `network.client`, `files.user-selected.read-write`.

## Required External Prerequisites & Verification Steps

1. Install a valid **Developer ID Application** certificate (or CI secrets `CSC_LINK` + `CSC_KEY_PASSWORD`).
2. Configure notarization credentials (`APPLE_API_KEY`, `APPLE_API_KEY_ID`, `APPLE_API_ISSUER`) and enable notarization + `"gatekeeperAssess": true` in `package.json`.
3. Run `npm run dist` and verify:
   ```bash
   codesign --verify --deep --strict --verbose=2 "release/mac-arm64/LAVRAY Browser.app"
   xcrun stapler validate "release/mac-arm64/LAVRAY Browser.app"
   spctl -a -vv "release/mac-arm64/LAVRAY Browser.app"
   ```
   *(Repeat for `release/mac/LAVRAY Browser.app` if shipping Intel macOS.)*
