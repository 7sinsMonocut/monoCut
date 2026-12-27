#!/bin/sh
# Open the packaged, offline editor with the default browser.
root=$(cd "$(dirname "$0")/.." && pwd)
exec /usr/bin/open "$root/Resources/index.html"
