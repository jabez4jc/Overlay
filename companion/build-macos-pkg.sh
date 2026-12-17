#!/bin/bash
# Builds the macOS installer for the Overlay Lyrics Bridge (Apple Silicon + Intel in one package).
#   companion/build-macos-pkg.sh <arm64 binary> <x64 binary> <version> [output.pkg]
# Installs into /Applications:
#   Overlay Lyrics Bridge.app        — opens Terminal and runs the bridge
#   Overlay Lyrics Bridge Setup.app  — opens Terminal and runs the bridge's setup again
# and links /usr/local/bin/overlay-lyrics-bridge for Terminal use. Unsigned (no Apple Developer ID).
set -euo pipefail

ARM64="$1"; X64="$2"; VERSION="$3"
OUT="${4:-dist/overlay-lyrics-bridge-macos.pkg}"
ID="in.simplifyed.overlay-lyrics-bridge"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

ROOT="$WORK/root"
APP="$ROOT/Applications/Overlay Lyrics Bridge.app"
SETUP_APP="$ROOT/Applications/Overlay Lyrics Bridge Setup.app"
RES="$APP/Contents/Resources"
mkdir -p "$RES" "$WORK/scripts"

# One universal binary for both kinds of Mac; ad-hoc signed so Apple Silicon will run it.
lipo -create "$ARM64" "$X64" -output "$RES/overlay-lyrics-bridge"
chmod 755 "$RES/overlay-lyrics-bridge"
codesign --sign - --force "$RES/overlay-lyrics-bridge"

# Terminal runs .command files; these start the bridge (or its setup) in a visible window.
printf '#!/bin/bash\nexec "%s/overlay-lyrics-bridge"\n' "/Applications/Overlay Lyrics Bridge.app/Contents/Resources" > "$RES/start.command"
printf '#!/bin/bash\nexec "%s/overlay-lyrics-bridge" --setup\n' "/Applications/Overlay Lyrics Bridge.app/Contents/Resources" > "$RES/setup.command"
chmod 755 "$RES/start.command" "$RES/setup.command"

make_launcher() { # <bundle> <name> <bundle id> <command file>
  local bundle="$1"
  mkdir -p "$bundle/Contents/MacOS"
  cat > "$bundle/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleName</key><string>$2</string>
  <key>CFBundleDisplayName</key><string>$2</string>
  <key>CFBundleIdentifier</key><string>$3</string>
  <key>CFBundleVersion</key><string>$VERSION</string>
  <key>CFBundleShortVersionString</key><string>$VERSION</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleExecutable</key><string>launcher</string>
  <key>LSMinimumSystemVersion</key><string>11.0</string>
</dict></plist>
PLIST
  printf '#!/bin/bash\nopen -a Terminal "%s"\n' "$4" > "$bundle/Contents/MacOS/launcher"
  chmod 755 "$bundle/Contents/MacOS/launcher"
  codesign --sign - --force "$bundle"
}
make_launcher "$SETUP_APP" "Overlay Lyrics Bridge Setup" "$ID.setup" "/Applications/Overlay Lyrics Bridge.app/Contents/Resources/setup.command"
make_launcher "$APP" "Overlay Lyrics Bridge" "$ID" "/Applications/Overlay Lyrics Bridge.app/Contents/Resources/start.command"

cat > "$WORK/scripts/postinstall" <<'SH'
#!/bin/bash
mkdir -p /usr/local/bin
ln -sf "/Applications/Overlay Lyrics Bridge.app/Contents/Resources/overlay-lyrics-bridge" /usr/local/bin/overlay-lyrics-bridge
exit 0
SH
chmod 755 "$WORK/scripts/postinstall"

# No extended attributes (e.g. a download's quarantine flag) may ride into the installed apps.
xattr -cr "$ROOT"

# Install exactly into /Applications (not wherever another copy of the app happens to be).
pkgbuild --analyze --root "$ROOT" "$WORK/components.plist" >/dev/null
/usr/libexec/PlistBuddy -c 'Set :0:BundleIsRelocatable false' -c 'Set :1:BundleIsRelocatable false' "$WORK/components.plist"

mkdir -p "$(dirname "$OUT")"
pkgbuild --root "$ROOT" --component-plist "$WORK/components.plist" --scripts "$WORK/scripts" \
  --identifier "$ID" --version "$VERSION" --install-location / "$OUT"
echo "Built $OUT"
