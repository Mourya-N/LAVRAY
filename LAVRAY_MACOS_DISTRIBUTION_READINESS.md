# LAVRAY macOS Distribution Readiness

- **Unsigned ARM64 Bundle:** Present at `release/mac-arm64/LAVRAY Browser.app` (`Mach-O 64-bit executable arm64`).
- **Entitlements & Signing Script:** [build/entitlements.mac.plist](file:///Users/mouuuryan/LAVRAY/build/entitlements.mac.plist) and [build/sign-and-notarize.sh](file:///Users/mouuuryan/LAVRAY/build/sign-and-notarize.sh) verified present.
- **Developer ID Certificate:** **`0 valid identities found`** (`BLOCKED — EXTERNAL REQUIREMENT`).
- **Apple Notarization & Stapling:** **NOT RUN** (requires Developer ID cert + `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID`).
- **Signed Auto-Update & Rollback:** **NOT QUALIFIED** (requires Developer ID signing credentials and HTTPS release feed).
- **Decision:** Do **not** distribute the unsigned bundle as a trusted public macOS release.
