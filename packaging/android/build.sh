#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
: "${ANDROID_HOME:?Set ANDROID_HOME to your Android SDK}"
sdk="$ANDROID_HOME/platforms/${ANDROID_PLATFORM:-android-36.1}/android.jar"
tools="$ANDROID_HOME/build-tools/${ANDROID_BUILD_TOOLS:-36.0.0}"
version=$(cargo pkgid --offline | sed 's/.*@//')
version_code=$(python3 -c 'import sys; a,b,c=map(int,sys.argv[1].split(".")); print(a*10000+b*100+c)' "$version")
build=$(mktemp -d)
trap 'rm -rf "$build"' EXIT
mkdir -p "$build"/{classes,assets,res/drawable-nodpi}
cp dist/index.html docs/people-1.bin "$build/assets/"
cp dist/icon-192.png "$build/res/drawable-nodpi/icon.png"
sed -e "s/android:versionCode=\"1\"/android:versionCode=\"$version_code\"/" \
    -e "s/android:versionName=\"0.1.0\"/android:versionName=\"$version\"/" \
    packaging/android/AndroidManifest.xml > "$build/AndroidManifest.xml"
"$tools/aapt2" compile --dir "$build/res" -o "$build/res.zip"
"$tools/aapt2" link -I "$sdk" --manifest "$build/AndroidManifest.xml" \
    -A "$build/assets" -o "$build/app.apk" "$build/res.zip"
javac --release 8 -cp "$sdk" -d "$build/classes" packaging/android/EditorActivity.java packaging/android/RecorderService.java
"$tools/d8" --lib "$sdk" --min-api 26 --output "$build" "$build"/classes/io/github/milfyfk/monocut/*.class
(cd "$build" && zip -q app.apk classes.dex)
"$tools/zipalign" -f 4 "$build/app.apk" "$build/aligned.apk"

# Keep a persistent local signing identity for sideload updates.
umask 077
mkdir -p .signing
if [[ ! -f .signing/monocut.p12 ]]; then
    openssl rand -hex 32 > .signing/password
    keytool -genkeypair -alias monocut -keystore .signing/monocut.p12 -storetype PKCS12 \
        -storepass:file .signing/password -keyalg RSA -keysize 3072 -validity 10000 -dname "CN=monoCut"
fi
"$tools/apksigner" sign --ks .signing/monocut.p12 --ks-pass file:.signing/password \
    --out dist/monoCut.apk "$build/aligned.apk"
"$tools/apksigner" verify --verbose dist/monoCut.apk
chmod 644 dist/monoCut.apk
