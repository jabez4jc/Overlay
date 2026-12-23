#!/bin/bash
# Builds the macOS installer for the Overlay Lyrics Bridge (Apple Silicon + Intel in one package).
#   [NDI_ARM64=<dir> NDI_X64=<dir>] companion/build-macos-pkg.sh <arm64 binary> <x64 binary> <version> [output.pkg]
# NDI_ARM64 and NDI_X64 are the dist/ndi folders of the two Mac builds (NDI® output); without them
# the app has no NDI® output.
# Installs /Applications/Overlay Lyrics Bridge.app (starts the bridge in the background and opens
# its window in the web browser; no Dock icon or Terminal window) and links /usr/local/bin/overlay-lyrics-bridge for Terminal use. Unsigned (no Apple Developer ID).
set -euo pipefail

ARM64="$1"; X64="$2"; VERSION="$3"
OUT="${4:-dist/overlay-lyrics-bridge-macos.pkg}"
ID="in.simplifyed.overlay-lyrics-bridge"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

ROOT="$WORK/root"
APP="$ROOT/Applications/Overlay Lyrics Bridge.app"
BIN="$APP/Contents/MacOS/overlay-lyrics-bridge"
mkdir -p "$APP/Contents/MacOS" "$WORK/scripts"

# One universal binary for both kinds of Mac, and the app's own executable: macOS then runs it
# natively (a script launcher made macOS start it under Rosetta on Apple Silicon).
lipo -create "$ARM64" "$X64" -output "$BIN"
chmod 755 "$BIN"

# NDI® output: the addon for both kinds of Mac (libndi.dylib is already universal), its licences,
# in Resources (codesign rejects the text files in Contents/MacOS). Each piece is signed before the app.
if [ -n "${NDI_ARM64:-}" ]; then
  NDI="$APP/Contents/Resources/ndi"
  mkdir -p "$NDI"
  find "$NDI_ARM64" -maxdepth 1 -type f ! -name grandiose.node -exec cp {} "$NDI/" \;
  lipo -create "$NDI_ARM64/grandiose.node" "$NDI_X64/grandiose.node" -output "$NDI/grandiose.node"
  for lib in "$NDI"/*.node "$NDI"/*.dylib; do codesign --sign - --force "$lib"; done
fi

cat > "$APP/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleName</key><string>Overlay Lyrics Bridge</string>
  <key>CFBundleDisplayName</key><string>Overlay Lyrics Bridge</string>
  <key>CFBundleIdentifier</key><string>$ID</string>
  <key>CFBundleVersion</key><string>$VERSION</string>
  <key>CFBundleShortVersionString</key><string>$VERSION</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleExecutable</key><string>overlay-lyrics-bridge</string>
  <key>LSMinimumSystemVersion</key><string>11.0</string>
  <key>LSUIElement</key><true/>
  <key>NSLocalNetworkUsageDescription</key><string>The Lyrics Bridge uses your local network to reach your lyrics app and ATEM switcher, and to send NDI® output to your video software.</string>
  <key>NSBonjourServices</key><array><string>_ndi._tcp</string></array>
</dict></plist>
PLIST
# Ad-hoc signed so Apple Silicon will run it. The bridge starts itself in the background, opens its
# page and returns, so the app quits at once.
codesign --sign - --force "$APP"

# Remove the previous app first, so files from older layouts (Contents/MacOS/launcher) don't linger.
cat > "$WORK/scripts/preinstall" <<'SH'
#!/bin/bash
rm -rf "/Applications/Overlay Lyrics Bridge.app"
exit 0
SH
chmod 755 "$WORK/scripts/preinstall"

cat > "$WORK/scripts/postinstall" <<'SH'
#!/bin/bash
mkdir -p /usr/local/bin
ln -sf "/Applications/Overlay Lyrics Bridge.app/Contents/MacOS/overlay-lyrics-bridge" /usr/local/bin/overlay-lyrics-bridge
exit 0
SH
chmod 755 "$WORK/scripts/postinstall"

# No extended attributes (e.g. a download's quarantine flag) may ride into the installed apps.
xattr -cr "$ROOT"

# Install exactly into /Applications (not wherever another copy of the app happens to be).
pkgbuild --analyze --root "$ROOT" "$WORK/components.plist" >/dev/null
/usr/libexec/PlistBuddy -c 'Set :0:BundleIsRelocatable false' "$WORK/components.plist"

mkdir -p "$(dirname "$OUT")"
pkgbuild --root "$ROOT" --component-plist "$WORK/components.plist" --scripts "$WORK/scripts" \
  --identifier "$ID" --version "$VERSION" --install-location / "$OUT"
echo "Built $OUT"
