#!/usr/bin/env bash
set -euo pipefail

# Production macOS Developer ID Signing & Apple Notarization Workflow
# Requires:
#   - Valid Developer ID Application certificate in login Keychain
#   - APPLE_ID, APPLE_APP_SPECIFIC_PASSWORD, APPLE_TEAM_ID environment variables

APP_PATH="${1:-release/mac-arm64/LAVRAY Browser.app}"

if [ ! -d "${APP_PATH}" ]; then
  echo "ERROR: App bundle not found at ${APP_PATH}. Run 'npm run package' first." >&2
  exit 1
fi

IDENTITY_COUNT="$(security find-identity -v -p codesigning | grep -c 'Developer ID Application' || true)"
if [ "${IDENTITY_COUNT}" -eq 0 ]; then
  echo "BLOCKED: No 'Developer ID Application' signing certificate found in Keychain." >&2
  echo "App remains unsigned at ${APP_PATH}." >&2
  exit 2
fi

SIGN_IDENTITY="${APPLE_SIGN_IDENTITY:-Developer ID Application}"
echo "[release] Signing ${APP_PATH} with Hardened Runtime..."
codesign --force --deep --options runtime --timestamp \
  --entitlements build/entitlements.mac.plist \
  --sign "${SIGN_IDENTITY}" "${APP_PATH}"

codesign --verify --deep --strict --verbose=2 "${APP_PATH}"

if [ -z "${APPLE_ID:-}" ] || [ -z "${APPLE_APP_SPECIFIC_PASSWORD:-}" ] || [ -z "${APPLE_TEAM_ID:-}" ]; then
  echo "BLOCKED: Signed cleanly, but APPLE_ID / APPLE_APP_SPECIFIC_PASSWORD / APPLE_TEAM_ID are unset for notarization." >&2
  exit 3
fi

ZIP_PATH="/tmp/lavray-notarize.zip"
rm -f "${ZIP_PATH}"
ditto -c -k --keepParent "${APP_PATH}" "${ZIP_PATH}"
xcrun notarytool submit "${ZIP_PATH}" \
  --apple-id "${APPLE_ID}" \
  --password "${APPLE_APP_SPECIFIC_PASSWORD}" \
  --team-id "${APPLE_TEAM_ID}" \
  --wait

xcrun stapler staple "${APP_PATH}"
spctl -a -t exec -vv "${APP_PATH}"
rm -f "${ZIP_PATH}"
echo "[release] Signed, notarized, and stapled successfully."
