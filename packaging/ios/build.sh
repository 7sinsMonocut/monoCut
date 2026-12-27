#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
d="$PWD/dist"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir "$tmp/monoCut"
cp -R packaging/ios/{Editor.swift,monoCut.xcodeproj,README.md} dist/index.html "$tmp/monoCut/"
(cd "$tmp" && zip -qr "$d/monoCut-iOS-Xcode.zip" monoCut)
