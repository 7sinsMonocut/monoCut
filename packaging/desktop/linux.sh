#!/bin/sh
file=/usr/share/monocut/index.html
profile="${XDG_CONFIG_HOME:-$HOME/.config}/monoCut/chrome"
mkdir -p "$profile"
for browser in google-chrome google-chrome-stable microsoft-edge chromium chromium-browser; do
    if command -v "$browser" >/dev/null 2>&1; then
        if [ ! -e "$profile/window-initialized" ]; then
            : > "$profile/window-initialized"
            exec "$browser" --user-data-dir="$profile" --force-dark-mode --start-maximized --app="file://$file"
        fi
        exec "$browser" --user-data-dir="$profile" --force-dark-mode --app="file://$file"
    fi
done
exec xdg-open "$file"
