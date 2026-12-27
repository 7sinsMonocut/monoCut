#!/bin/sh
# Install a completed build without root access or a dependency on the checkout.
set -eu
cd "$(dirname "$0")/../.."
data="${XDG_DATA_HOME:-$HOME/.local/share}"
app="$data/monoCut"
mkdir -p "$app" "$HOME/.local/bin" "$data/applications"
install -m644 dist/monoCut.html "$app/index.html.new"
mv "$app/index.html.new" "$app/index.html"
install -m644 dist/icon-512.png "$app/icon.png"
cat > "$HOME/.local/bin/monocut" <<'LAUNCH'
#!/bin/sh
app="${XDG_DATA_HOME:-$HOME/.local/share}/monoCut"
for browser in google-chrome google-chrome-stable microsoft-edge chromium chromium-browser; do
    if command -v "$browser" >/dev/null 2>&1; then
        exec "$browser" --user-data-dir="$app/chrome" --app="file://$app/index.html"
    fi
done
exec xdg-open "$app/index.html"
LAUNCH
chmod 755 "$HOME/.local/bin/monocut"
cat > "$data/applications/monocut.desktop" <<DESKTOP
[Desktop Entry]
Type=Application
Name=monoCut
Comment=Edit videos, narration and subtitles locally
Exec="$HOME/.local/bin/monocut"
Icon=$app/icon.png
Terminal=false
StartupNotify=true
Categories=AudioVideo;Video;AudioVideoEditing;
DESKTOP
if command -v update-desktop-database >/dev/null; then update-desktop-database "$data/applications"; fi
echo "Installed monoCut in $app"
