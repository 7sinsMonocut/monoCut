"""Shared setup for the optional model packs: a separate environment and checked downloads."""
import hashlib
import os
import shutil
import subprocess
import sys
import time
import urllib.request
from pathlib import Path


def python(home):
    return home / "env" / ("Scripts/python.exe" if os.name == "nt" else "bin/python")


def ready(home):
    return python(home).is_file() and (home / "env" / "ready").is_file()


def fetch(url, digest, target, report=None):
    """Download to `target`, and keep it only when its SHA-256 matches. A dropped connection continues where it stopped.

    `report` is told how much is done, from 0 to 1."""
    target.parent.mkdir(parents=True, exist_ok=True)
    part = target.with_name(target.name + ".part")
    failures = 0
    while True:
        have = part.stat().st_size if part.exists() else 0
        try:
            request = urllib.request.Request(url, headers={"Range": f"bytes={have}-"} if have else {})
            with urllib.request.urlopen(request, timeout=60) as src:
                # Some servers ignore the range and send everything again.
                with part.open("ab" if have and src.status == 206 else "wb") as out:
                    whole = (src.length or 0) + out.tell()
                    while block := src.read(1 << 20):
                        out.write(block)
                        failures = 0
                        if report and whole:
                            report(out.tell() / whole)
                    if src.length:
                        raise OSError("the connection closed early")
            break
        except OSError as error:
            if getattr(error, "code", None) == 416:
                break       # Everything was there already.
            failures += 1
            if failures > 10 or getattr(error, "code", 500) < 500:
                raise ValueError(f"The download stopped: {error}. Start it again to continue where it stopped.") from error
            time.sleep(min(60, 2**failures))
    seen = hashlib.sha256()
    with part.open("rb") as src:
        while block := src.read(1 << 20):
            seen.update(block)
    if seen.hexdigest() != digest:
        part.unlink()
        raise ValueError(f"{target.name} is not the expected file. Nothing was installed.")
    part.replace(target)


def environment(home, packages, check, gigabytes):
    """Create `home`/env once. An interrupted setup starts over."""
    if ready(home):
        return
    if shutil.disk_usage(Path.home()).free < gigabytes * 1024**3:
        raise ValueError(f"This needs {gigabytes} GB of free space while it installs.")
    home.mkdir(parents=True, exist_ok=True)

    def run(*args):
        done = subprocess.run(args, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
        if done.returncode:
            raise ValueError("Setup failed: " + done.stderr.decode(errors="replace")[-400:])

    env, exe, uv = str(home / "env"), str(python(home)), shutil.which("uv")
    if uv:
        run(uv, "venv", "--clear", "--python", "3.12", env)
        run(uv, "pip", "install", "--python", exe, "--torch-backend", "auto", *packages)
    else:
        run(sys.executable, "-m", "venv", "--clear", env)
        run(exe, "-m", "pip", "install", "--disable-pip-version-check", *packages)
    run(exe, "-I", "-c", check)
    (home / "env" / "ready").touch()
