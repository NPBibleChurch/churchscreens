#!/bin/bash
# Builds ChurchScreens Player.app (universal) and, with --dmg, a DMG.
#   VERSION=1.0.0 scripts/build-app.sh [--dmg]
# Signing:   CODESIGN_IDENTITY="Developer ID Application: Your Church (TEAMID)"  (default: ad-hoc "-")
# Notarize:  NOTARY_PROFILE=<keychain profile from `xcrun notarytool store-credentials`>   (needs a Developer ID identity)
# Updates:   UPDATE_PUBLIC_KEY=<base64 ed25519 public key>  (see docs/mac-player.md for signing releases)
set -euo pipefail
cd "$(dirname "$0")/.."
VERSION="${VERSION:-1.0.0}"; BUILD="${BUILD:-$(date +%Y%m%d%H%M)}"
APP="dist/ChurchScreens Player.app"
rm -rf dist && mkdir -p dist

echo "▸ Compiling (arm64 + x86_64)"
swift build -c release --arch arm64 --arch x86_64
BIN="$(swift build -c release --arch arm64 --arch x86_64 --show-bin-path 2>/dev/null)/ChurchScreensPlayer"

echo "▸ Assembling bundle"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources" "$APP/Contents/Frameworks"
cp "$BIN" "$APP/Contents/MacOS/ChurchScreensPlayer"
sed -e "s/__VERSION__/$VERSION/" -e "s/__BUILD__/$BUILD/" -e "s#__UPDATE_KEY__#${UPDATE_PUBLIC_KEY:-}#" Resources/Info.plist > "$APP/Contents/Info.plist"
[ -f Resources/AppIcon.icns ] || swift scripts/make-icon.swift Resources/AppIcon.icns
cp Resources/AppIcon.icns "$APP/Contents/Resources/AppIcon.icns"
# libndi is not redistributable by us. If NDI_LIB points at a libndi.dylib you are licensed to ship, it is bundled; otherwise the
# app finds the NDI Tools runtime on the Mac at launch.
if [ -n "${NDI_LIB:-}" ]; then cp "$NDI_LIB" "$APP/Contents/Frameworks/libndi.dylib"; fi

ID="${CODESIGN_IDENTITY:--}"
echo "▸ Signing ($ID)"
OPTS=(--force --timestamp=none --entitlements Resources/entitlements.plist)
[ "$ID" != "-" ] && OPTS=(--force --timestamp --options runtime --entitlements Resources/entitlements.plist)
[ -f "$APP/Contents/Frameworks/libndi.dylib" ] && codesign "${OPTS[@]}" --sign "$ID" "$APP/Contents/Frameworks/libndi.dylib"
codesign "${OPTS[@]}" --sign "$ID" "$APP"
codesign --verify --deep --strict "$APP" && echo "  signature ok"

ZIP="dist/ChurchScreensPlayer-$VERSION.zip"
ditto -c -k --keepParent "$APP" "$ZIP"
echo "▸ Update archive: $ZIP  (sha256 $(shasum -a 256 "$ZIP" | cut -d' ' -f1))"

if [ "${1:-}" = "--dmg" ]; then
  echo "▸ Building DMG"
  STAGE=$(mktemp -d); cp -R "$APP" "$STAGE/"; ln -s /Applications "$STAGE/Applications"
  DMG="dist/ChurchScreensPlayer-$VERSION.dmg"
  hdiutil create -volname "ChurchScreens Player" -srcfolder "$STAGE" -ov -format UDZO "$DMG" >/dev/null
  [ "$ID" != "-" ] && codesign --force --sign "$ID" "$DMG"
  if [ -n "${NOTARY_PROFILE:-}" ] && [ "$ID" != "-" ]; then
    echo "▸ Notarizing"; xcrun notarytool submit "$DMG" --keychain-profile "$NOTARY_PROFILE" --wait && xcrun stapler staple "$DMG"
  else echo "  (not notarized: set CODESIGN_IDENTITY and NOTARY_PROFILE)"; fi
  echo "  $DMG"
fi
echo "✔ $APP"
