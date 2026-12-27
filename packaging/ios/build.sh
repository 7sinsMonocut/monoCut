#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
d="$PWD/dist"
version=$(cargo pkgid --offline | sed 's/.*@//')
version_code=$(python3 -c 'a,b,c=map(int,"'"$version"'".split(".")); print(a*10000+b*100+c)')
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir "$tmp/monoCut"
cp -R packaging/ios/{Editor.swift,monoCut.xcodeproj,README.md} dist/index.html "$tmp/monoCut/"
python3 - "$tmp/monoCut/monoCut.xcodeproj/project.pbxproj" "$version" "$version_code" <<'PY'
from pathlib import Path
import sys
path = Path(sys.argv[1])
text = path.read_text()
path.write_text(text.replace('MARKETING_VERSION = 0.1.0;', f'MARKETING_VERSION = {sys.argv[2]};')
                 .replace('CURRENT_PROJECT_VERSION = 1;', f'CURRENT_PROJECT_VERSION = {sys.argv[3]};'))
PY
(cd "$tmp" && zip -qr "$d/monoCut-iOS-Xcode.zip" monoCut)
