#!/bin/sh
# Install a completed build without root access or a dependency on the checkout.
# With a finished desktop program (cd desktop && cargo build --release) `monocut` is that program;
# otherwise it is a window of Chrome or Edge. `monocut-browser` is always the browser window.
set -eu
cd "$(dirname "$0")/../.."
data="${XDG_DATA_HOME:-$HOME/.local/share}"
app="$data/monoCut"
mkdir -p "$app" "$HOME/.local/bin" "$data/applications"
install -m644 dist/monoCut.html "$app/index.html.new"
mv "$app/index.html.new" "$app/index.html"
install -m644 dist/icon-512.png "$app/icon.png"
for asset in dist/icon.svg dist/icon-*.png dist/manifest.webmanifest; do
    [ -f "$asset" ] && install -m644 "$asset" "$app/"
done
cat > "$HOME/.local/bin/monocut-browser.new" <<'LAUNCH'
#!/bin/sh
app="${XDG_DATA_HOME:-$HOME/.local/share}/monoCut"
profile="${XDG_CONFIG_HOME:-$HOME/.config}/monoCut/chrome"
mkdir -p "$profile"
for browser in google-chrome google-chrome-stable microsoft-edge chromium chromium-browser; do
    if command -v "$browser" >/dev/null 2>&1; then
        if [ ! -e "$profile/window-initialized" ]; then
            : > "$profile/window-initialized"
            exec "$browser" --user-data-dir="$profile" --force-dark-mode --start-maximized --app="file://$app/index.html"
        fi
        exec "$browser" --user-data-dir="$profile" --force-dark-mode --app="file://$app/index.html"
    fi
done
exec xdg-open "$app/index.html"
LAUNCH
chmod 755 "$HOME/.local/bin/monocut-browser.new"
mv "$HOME/.local/bin/monocut-browser.new" "$HOME/.local/bin/monocut-browser"
program=desktop/target/release/monocut
if [ -x "$program" ] && ! ldd "$program" | grep -q "not found"; then
    install -m755 "$program" "$HOME/.local/bin/monocut.new"
    kind="the desktop program"
    if ! command -v ffmpeg >/dev/null && ! ls /usr/lib/*/gstreamer-1.0/libgstvideoparsersbad.so /usr/lib*/gstreamer-1.0/libgstvideoparsersbad.so >/dev/null 2>&1; then
        echo "MP4 export needs one more package: sudo apt install ffmpeg"
    fi
else
    cp "$HOME/.local/bin/monocut-browser" "$HOME/.local/bin/monocut.new"
    kind="a browser window"
fi
mv "$HOME/.local/bin/monocut.new" "$HOME/.local/bin/monocut"
sed -e "s|^Exec=monocut-browser|Exec=\"$HOME/.local/bin/monocut-browser\"|" \
    -e "s|^Exec=monocut |Exec=\"$HOME/.local/bin/monocut\" |" -e "/^TryExec=/d" -e "s|^Icon=.*|Icon=$app/icon.png|" \
    packaging/desktop/monocut.desktop > "$data/applications/monocut.desktop"
rm -f "$data/applications/monocut-tools.desktop"
mkdir -p "$data/mime/packages"
install -m644 packaging/desktop/monocut-mime.xml "$data/mime/packages/monocut.xml"
if command -v update-mime-database >/dev/null; then update-mime-database "$data/mime"; fi
if command -v update-desktop-database >/dev/null; then update-desktop-database "$data/applications"; fi
echo "Installed monoCut in $app: monocut opens $kind"
mkdir -p "$app/tools"
install -m644 companion/*.py companion/*.json companion/README.md "$app/tools/"
rm -rf "$app/tools/extensions"
install -d "$app/tools/extensions"
install -m644 companion/extensions/*.json "$app/tools/extensions/"
ln -sfn ../index.html "$app/tools/monoCut.html"
python=$(command -v python3)
if [ -x "$PWD/.tools/voice/bin/python" ]; then python="$PWD/.tools/voice/bin/python"; fi
printf '%s\n' "$python" > "$app/tools/python-path"
cat > "$HOME/.local/bin/monocut-tools" <<'LAUNCH'
#!/bin/sh
tools="${XDG_DATA_HOME:-$HOME/.local/share}/monoCut/tools"
read -r interpreter < "$tools/python-path"
if [ ! -x "$interpreter" ]; then interpreter=python3; fi
exec "$interpreter" "$tools/start.py" "$@"
LAUNCH
chmod 755 "$HOME/.local/bin/monocut-tools"
