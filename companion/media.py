"""FFmpeg and ffprobe for computers that do not have them. They are free programs of their own (GPL), kept beside monoCut."""
import gzip
import os
import platform
import shutil
import sys
from pathlib import Path

HOME = Path.home() / ".monocut" / "base" / "media"
SOURCE = "https://github.com/eugeneware/ffmpeg-static/releases/download/b6.1.1/"
# The SHA-256 of each packed file, so a changed one is refused.
FILES = {
    "win32-x64": ("8883a3dffbd0a16cf4ef95206ea05283f78908dbfb118f73c83f4951dcc06d77", "f309e6223ad89d2fe54bccd420a7709b66fd27540674e92309578ed491a43c8d"),
    "darwin-arm64": ("8923876afa8db5585022d7860ec7e589af192f441c56793971276d450ed3bbfa", "d986a8ec7b030899fe66a8a288ed809a3543338705a3ce178cfb85869c5d80be"),
    "darwin-x64": ("929b375c1182d956c51f7ac25e0b2b0411fb01f6f407aa15c9758efeb4242106", "d4da574d6e2e197bd259b47d69cf262df9e312af24ad960444f6d806d3d4c186"),
    "linux-x64": ("bfe8a8fc511530457b528c48d77b5737527b504a3797a9bc4866aeca69c2dffa", "25d9b6ccb05e3d9de9e04e31e2506d8dd7f9f0418981965ac6df12e8d3afd067"),
    "linux-arm64": ("754a678672298bc68156adff58aa7385a592c2b30b1d0ae8750c45c915c4bac0", "2ab6aba60ee84412dff9188720703376cb4e7aaf7e0b5e43aa8249f2acae5bf8"),
}


def kind():
    # Windows on ARM runs programs made for x64.
    chip = "arm64" if platform.machine().lower() in ("arm64", "aarch64") and sys.platform != "win32" else "x64"
    return f"{'win32' if sys.platform == 'win32' else 'darwin' if sys.platform == 'darwin' else 'linux'}-{chip}"


def paths():
    """Programs of this computer come first, those monoCut fetched after them."""
    own = [str(HOME), str(HOME.parent / "bin")]
    now = [p for p in os.environ.get("PATH", "").split(os.pathsep) if p and p not in own]
    os.environ["PATH"] = os.pathsep.join(now + own)


def state():
    return {"ready": bool(shutil.which("ffmpeg") and shutil.which("ffprobe"))}


def setup():
    from pack import fetch
    from progress import tell
    paths()
    if state()["ready"]:
        return state()
    if shutil.disk_usage(Path.home()).free < 1024**3:
        raise ValueError("This needs 1 GB of free space.")
    for i, (name, digest) in enumerate(zip(("ffmpeg", "ffprobe"), FILES[kind()])):
        target = HOME / (name + (".exe" if os.name == "nt" else ""))
        if target.is_file():
            continue
        packed = HOME / (name + ".gz")
        tell("Downloading FFmpeg, which reads and writes video", i / 2)
        fetch(f"{SOURCE}{name}-{kind()}.gz", digest, packed, lambda share: tell(None, (i + share) / 2))
        part = target.with_name(target.name + ".part")
        with gzip.open(packed) as src, part.open("wb") as out:
            shutil.copyfileobj(src, out, 1 << 20)
        part.chmod(0o755)
        part.replace(target)
        packed.unlink()
    return state()
