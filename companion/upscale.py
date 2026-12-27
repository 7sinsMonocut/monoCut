"""Enlarge manga and other line art 2x with a model made for it.

    python3 upscale.py setup manga|anime    one-time download into ~/.monocut/upscale
    python3 upscale.py state                what is installed, as JSON

Jobs run this file again inside its own environment. Nothing is downloaded unless setup is started.
"""
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import urllib.request
import zipfile
from pathlib import Path

HOME = Path.home() / ".monocut" / "upscale"
PYTHON = HOME / "env" / ("Scripts/python.exe" if os.name == "nt" else "bin/python")
MODELS = HOME / "models"
JANAI = "https://github.com/the-database/MangaJaNai/releases/download/1.0.0/"
ESRGAN = "https://github.com/xinntao/Real-ESRGAN/releases/download/v0.2.5.0/"
COLOR = "2x_IllustrationJaNai_V1_ESRGAN_120k.pth"
ANIME = "realesr-animevideov3.pth"
# Each download with its SHA-256, so a changed file is refused.
SETS = {
    "manga": [(JANAI + "MangaJaNai_V1_ModelsOnly.zip", "5156f4167875bba51a8ed52bd1c794b0d7277f7103f99b397518066e4dda7e55"),
              (JANAI + "IllustrationJaNai_V1_ModelsOnly.zip", "6f5496f5ded597474290403de73d7a46c3f8ed328261db2e6ff830a415a6f60b")],
    "anime": [(ESRGAN + ANIME, "b8a8376811077954d82ca3fcf476f1ac3da3e8a68a4f4d71363008000a18b75d")],
}
PACKAGES = ["torch", "spandrel", "pillow", "numpy"]
TILE, PAD = 512, 24


def state():
    env = PYTHON.is_file() and (HOME / "env" / "ready").is_file()
    return {"manga": bool(env and (MODELS / COLOR).is_file() and any(MODELS.glob("2x_MangaJaNai_*p_*.pth"))),
            "anime": bool(env and (MODELS / ANIME).is_file())}


def fetch(url, digest, target):
    part = target.with_suffix(".part")
    seen = hashlib.sha256()
    with urllib.request.urlopen(url, timeout=60) as src, part.open("wb") as out:
        while block := src.read(1 << 20):
            seen.update(block)
            out.write(block)
    if seen.hexdigest() != digest:
        part.unlink()
        raise ValueError(f"{target.name} is not the expected file. Nothing was installed.")
    part.replace(target)


def setup(kind):
    if kind not in SETS:
        raise ValueError("Choose manga or anime.")
    MODELS.mkdir(parents=True, exist_ok=True)

    def run(*args):
        done = subprocess.run(args, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
        if done.returncode:
            raise ValueError("Setup failed: " + done.stderr.decode(errors="replace")[-400:])

    ready = HOME / "env" / "ready"
    if not (PYTHON.is_file() and ready.is_file()):
        if shutil.disk_usage(Path.home()).free < 12 * 1024**3:
            raise ValueError("The enlarger needs 12 GB of free space while it installs.")
        uv = shutil.which("uv")
        if uv:
            run(uv, "venv", "--clear", "--python", "3.12", str(HOME / "env"))
            run(uv, "pip", "install", "--python", str(PYTHON), "--torch-backend", "auto", *PACKAGES)
        else:
            run(sys.executable, "-m", "venv", "--clear", str(HOME / "env"))
            run(str(PYTHON), "-m", "pip", "install", "--disable-pip-version-check", *PACKAGES)
        run(str(PYTHON), "-I", "-c", "import torch, spandrel, PIL, numpy")
        ready.touch()
    for url, digest in SETS[kind]:
        target = MODELS / url.rsplit("/", 1)[1]
        if target.suffix != ".zip":
            if not target.is_file():
                fetch(url, digest, target)
            continue
        fetch(url, digest, target)
        with zipfile.ZipFile(target) as pack:
            for item in pack.infolist():
                name = Path(item.filename).name
                # Only the 2x models that are used, and only by their plain name.
                if re.fullmatch(r"2x_[\w-]+_ESRGAN_\w+\.pth", name):
                    with pack.open(item) as src, (MODELS / (name + ".part")).open("wb") as out:
                        shutil.copyfileobj(src, out)
                    (MODELS / (name + ".part")).replace(MODELS / name)
        target.unlink()
    return state()


def job(options):
    """Called by the worker: `input` is a zip of pictures, `result.zip` holds the enlarged ones."""
    if not state().get(options.get("model")):
        raise ValueError("This enlarger is not installed yet.")
    done = subprocess.run([str(PYTHON), "-I", str(Path(__file__).resolve()), "run"],
                          stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
    if done.returncode:
        raise ValueError("Enlarging failed: " + done.stderr.decode(errors="replace").strip()[-400:])


def enlarge():
    import io

    import numpy as np
    import torch
    from PIL import Image
    from spandrel import ModelLoader

    device = "cuda" if torch.cuda.is_available() else "mps" if torch.backends.mps.is_available() else "cpu"
    options = json.loads(Path("options").read_text(encoding="utf8"))
    heights = {int(re.search(r"_(\d+)p_", p.name)[1]): p for p in MODELS.glob("2x_MangaJaNai_*p_*.pth")}
    loaded = {}

    def pick(image, page):
        if options["model"] == "anime":
            return MODELS / ANIME
        color = np.asarray(image.convert("HSV"))[..., 1]
        # A logo or tinted paper does not make a black and white page a color one.
        if (color > 35).mean() > 0.04 and color.mean() >= 12:
            return MODELS / COLOR
        # One model per page height, because screentone looks different at each.
        return heights[min(heights, key=lambda h: abs(h - page))]

    def model(path):
        if path not in loaded:
            loaded[path] = ModelLoader().load_from_file(path).to(device).eval()
        return loaded[path]

    def twice(image, net):
        rgb = np.asarray(image)
        h, w = rgb.shape[:2]
        k = net.scale
        out = np.zeros((h * k, w * k, 3), np.uint8)
        # Tiles with an overlap keep memory use flat for any picture size.
        for y in range(0, h, TILE):
            for x in range(0, w, TILE):
                y0, x0 = max(0, y - PAD), max(0, x - PAD)
                y1, x1 = min(h, y + TILE), min(w, x + TILE)
                piece = rgb[y0:min(h, y1 + PAD), x0:min(w, x1 + PAD)].copy()
                tile = torch.from_numpy(piece).permute(2, 0, 1)[None].to(device, torch.float32).div_(255)
                with torch.inference_mode():
                    big = net(tile)[0].clamp_(0, 1).mul_(255).round_().byte().permute(1, 2, 0).cpu().numpy()
                top, left = (y - y0) * k, (x - x0) * k
                out[y * k:y1 * k, x * k:x1 * k] = big[top:top + (y1 - y) * k, left:left + (x1 - x) * k]
        big = Image.fromarray(out)
        return big if k == 2 else big.resize((w * 2, h * 2), Image.LANCZOS)

    with zipfile.ZipFile("input") as src, zipfile.ZipFile("result.part", "w") as dst:
        for item in options["pictures"]:
            with src.open(item["name"]) as f:
                image = Image.open(io.BytesIO(f.read())).convert("RGB")
            if image.width * image.height > 40_000_000:
                raise ValueError("A picture is over 40 megapixels.")
            data = io.BytesIO()
            twice(image, model(pick(image, item["height"]))).save(data, "JPEG", quality=95, subsampling=0)
            dst.writestr(item["name"], data.getvalue())
    Path("result.part").replace("result.zip")


if __name__ == "__main__":
    try:
        if sys.argv[1:] == ["run"]:
            enlarge()
        elif sys.argv[1:2] == ["setup"]:
            print("Downloading. This can take several minutes.", flush=True)
            print(json.dumps(setup(sys.argv[2] if len(sys.argv) > 2 else "manga")))
        else:
            print(json.dumps(state()))
    except Exception as exc:
        sys.exit(str(exc))
