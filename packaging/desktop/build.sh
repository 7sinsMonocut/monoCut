#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
d="$PWD/dist"
version=$(cargo pkgid --offline | sed 's/.*@//')
build=$(mktemp -d)
trap 'rm -rf "$build"' EXIT
linux="$build/linux"
install -Dm755 packaging/desktop/linux.sh "$linux/usr/bin/monocut"
install -Dm644 dist/index.html "$linux/usr/share/monocut/index.html"
for asset in dist/icon.svg dist/icon-*.png dist/manifest.webmanifest; do
    [ -f "$asset" ] && install -Dm644 "$asset" "$linux/usr/share/monocut/$(basename "$asset")"
done
for size in 32 48 64 128 256 512; do
    install -Dm644 "dist/icon-$size.png" "$linux/usr/share/icons/hicolor/${size}x${size}/apps/monocut.png"
done
mkdir -p "$linux/DEBIAN" "$linux/usr/share/applications"
cat > "$linux/DEBIAN/control" <<CONTROL
Package: monocut
Version: $version
Section: video
Priority: optional
Architecture: all
Maintainer: milfyfk <360555068+milfyfk@users.noreply.github.com>
Depends: xdg-utils
Description: Local single-track video editor using Rust and WebAssembly
 Uses a locally installed WebCodecs-capable browser.
CONTROL
cat > "$linux/usr/share/applications/monocut.desktop" <<'DESKTOP'
[Desktop Entry]
Type=Application
Name=monoCut
Comment=Edit videos locally
Exec=monocut
TryExec=monocut
Icon=monocut
Terminal=false
StartupNotify=true
Categories=AudioVideo;Video;AudioVideoEditing;
Keywords=video;editor;trim;subtitle;
DESKTOP
dpkg-deb --root-owner-group --build "$linux" dist/monoCut.deb

mac="$build/monoCut.app/Contents"
mkdir -p "$mac"/{MacOS,Resources}
install -m755 packaging/desktop/mac.sh "$mac/MacOS/monoCut"
cp dist/{index.html,icon.icns} "$mac/Resources/"
cat > "$mac/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>CFBundleName</key><string>monoCut</string>
<key>CFBundleIdentifier</key><string>io.github.milfyfk.monocut</string>
<key>CFBundleExecutable</key><string>monoCut</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleIconFile</key><string>icon.icns</string>
<key>CFBundleShortVersionString</key><string>$version</string>
<key>CFBundleVersion</key><string>$version</string>
</dict></plist>
PLIST
(cd "$build" && zip -qr "$d/monoCut-macOS.zip" monoCut.app)
(cd dist && makensis -NOCD -V2 -DAPP_VERSION="$version" ../packaging/desktop/windows.nsi)
