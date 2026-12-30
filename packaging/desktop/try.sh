#!/usr/bin/env bash
# Installs the finished package on this machine as a person would, lets the program make a video, and removes it again.
# Meant for the throwaway machines of GitHub Actions.
set -euo pipefail
cd "$(dirname "$0")/../.."
result="$PWD/dist/check.json"
rm -f "$result"
python=$(command -v python3 || command -v python)
# The button "Set up AI tools", and a model that writes down a spoken sentence.
listen() {
    rm -f dist/check-tools.json
    # A setup that hangs has to say so. macOS brings no timeout.
    limit=$(command -v timeout >/dev/null && echo "timeout 420" || true)
    $limit "$1" --check-tools dist/check-tools.json || { echo "The setup of the AI tools failed or hung."; cat dist/check-tools.json; exit 1; }
    cat dist/check-tools.json
    [ ! -f dist/speech.wav ] || "$python" packaging/desktop/listen.py
}
case "$(uname -s)" in
Linux)
    sudo apt-get install -y ./dist/monoCut.deb
    dpkg -s libwebkit2gtk-4.1-0 | grep ^Version
    listen monocut
    timeout 200 xvfb-run -a -s "-screen 0 1440x900x24" dbus-run-session -- monocut --check "$result"
    ;;
Darwin)
    hdiutil attach -quiet -mountpoint /tmp/monocut-disk dist/monoCut.dmg
    cp -R /tmp/monocut-disk/monoCut.app /Applications/
    hdiutil detach -quiet /tmp/monocut-disk
    codesign --verify --strict /Applications/monoCut.app
    listen /Applications/monoCut.app/Contents/MacOS/monoCut
    /Applications/monoCut.app/Contents/MacOS/monoCut --check "$result" &
    ;;
*)
    # The double slash keeps Git Bash from turning the switch into a path.
    dist/monoCut-Setup.exe //S
    app="$LOCALAPPDATA/Programs/monoCut"
    ls -la "$app"
    listen "$app/monoCut.exe"
    "$app/monoCut.exe" --check "$(cygpath -w "$result")" &
    ;;
esac
for _ in $(seq 180); do [ -s "$result" ] && break; sleep 1; done
[ -s "$result" ] || { echo "The program did not answer."; exit 1; }
sleep 1
cat "$result"
"$python" - "$result" <<'P'
import json, os, shutil, sys
got = json.load(open(sys.argv[1], encoding="utf8"))
if not got["result"].get("ok"):
    sys.exit("The check failed.")
if not got["result"].get("tools"):
    sys.exit("The page did not reach the AI tools.")
folder = os.path.dirname(got["file"])
for name in os.listdir(folder):
    if name.startswith("Untitled project."):
        shutil.copy(os.path.join(folder, name), os.path.join("dist", "check-video" + os.path.splitext(name)[1]))
P
if [ -n "${app:-}" ]; then
    sleep 2
    "$app/Uninstall.exe" //S
    sleep 5
    [ ! -e "$app/monoCut.exe" ] || { echo "Something was left behind."; exit 1; }
fi
