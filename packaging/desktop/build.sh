#!/usr/bin/env bash
# The desktop program and its installer for the system this runs on, from a finished `npm run build`.
# Linux: dist/monoCut.deb   macOS: dist/monoCut.dmg   Windows (Git Bash, with NSIS): dist/monoCut-Setup.exe
set -euo pipefail
cd "$(dirname "$0")/../.."
version=$(sed -n 's/^version = "\(.*\)"/\1/p' desktop/Cargo.toml | head -1)
[ "$version" = "$(sed -n 's/^version = "\(.*\)"/\1/p' Cargo.toml | head -1)" ] || { echo "desktop/Cargo.toml and Cargo.toml have different versions"; exit 1; }
id=io.github._7sinsMonocut.monoCut
here=packaging/desktop
build=$(mktemp -d)
trap 'rm -rf "$build"' EXIT
compile() { (cd desktop && cargo build --release --locked "$@"); }

case "$(uname -s)" in
Linux)
    compile
    root="$build/linux" share="$build/linux/usr/share"
    install -Dm755 desktop/target/release/monocut "$root/usr/bin/monocut"
    # The older way, in a window of Chrome or Edge. Projects autosaved with version 0.9.0 are kept there.
    install -Dm755 $here/linux-browser.sh "$root/usr/bin/monocut-browser"
    install -Dm644 dist/monoCut.html "$share/monocut/index.html"
    for size in 32 48 64 128 256 512; do install -Dm644 "dist/icon-$size.png" "$share/icons/hicolor/${size}x${size}/apps/monocut.png"; done
    install -Dm644 $here/monocut.desktop "$share/applications/$id.desktop"
    install -Dm644 $here/monocut-mime.xml "$share/mime/packages/monocut.xml"
    install -Dm644 LICENSE "$share/doc/monocut/copyright"
    mkdir -p "$root/DEBIAN"
    cat > "$root/DEBIAN/control" <<CONTROL
Package: monocut
Version: $version
Section: video
Priority: optional
Architecture: $(dpkg --print-architecture)
Installed-Size: $(du -sk "$root/usr" | cut -f1)
Maintainer: 7sinsMonocut <374717665+7sinsMonocut@users.noreply.github.com>
Depends: libwebkit2gtk-4.1-0, libgtk-3-0t64 | libgtk-3-0, gstreamer1.0-plugins-good, gstreamer1.0-plugins-bad, xdg-utils, curl
Recommends: ffmpeg, gstreamer1.0-plugins-ugly, gstreamer1.0-libav, xdg-user-dirs
Homepage: https://github.com/7sinsMonocut/monoCut
Description: Video editor that works on this computer
 Cut, grade, animate and mix video in a program of its own.
 Nothing is uploaded and no account is needed.
CONTROL
    dpkg-deb --root-owner-group --build "$root" dist/monoCut.deb
    ;;
Darwin)
    export MACOSX_DEPLOYMENT_TARGET=13.3
    rustup target add aarch64-apple-darwin x86_64-apple-darwin
    compile --target aarch64-apple-darwin --target x86_64-apple-darwin
    app="$build/disk/monoCut.app/Contents"
    mkdir -p "$app/MacOS" "$app/Resources"
    lipo -create -output "$app/MacOS/monoCut" desktop/target/{aarch64,x86_64}-apple-darwin/release/monocut
    cp dist/icon.icns "$app/Resources/"
    sed "s/@VERSION@/$version/g" $here/Info.plist > "$app/Info.plist"
    # Signed without an Apple account: macOS asks once before the first start.
    codesign --force --sign - --entitlements $here/entitlements.plist --options runtime "$build/disk/monoCut.app"
    ln -s /Applications "$build/disk/Applications"
    hdiutil create -quiet -volname monoCut -srcfolder "$build/disk" -ov -format UDZO dist/monoCut.dmg
    ;;
*)
    compile
    cp desktop/target/release/monocut.exe dist/monoCut.exe
    # The part of Windows that shows the page. Windows 11 has it; the installer runs this only where it is missing.
    curl -sSfL -o dist/webview2.exe 'https://go.microsoft.com/fwlink/p/?LinkId=2124703'
    (cd dist && makensis -NOCD -V2 -DAPP_VERSION="$version" ../$here/windows.nsi)
    ;;
esac
