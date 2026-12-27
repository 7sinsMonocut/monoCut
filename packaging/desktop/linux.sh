#!/bin/sh
file=/usr/share/monocut/index.html
for browser in google-chrome google-chrome-stable microsoft-edge chromium chromium-browser; do
    if command -v "$browser" >/dev/null 2>&1; then
        exec "$browser" --app="file://$file"
    fi
done
exec xdg-open "$file"
