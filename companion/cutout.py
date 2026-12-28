"""Remove the background of a picture or a video with the model chosen in Extensions.

A picture comes back as `subject.png`, see-through around the subject, and `background.png` with the subject painted over.
A video comes back as `mask.webm`: white where the subject is. The video itself is not touched. When it is asked for,
`plate.mp4` is the same part with the subject painted over, so that both can move apart.
"""
import json
import subprocess
import sys
import zipfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent)) if sys.argv[1:] == ["run"] else None
import ai  # noqa: E402
from progress import tell  # noqa: E402

SOURCE = ai.HOME / "birefnet"
SIZE = 1024
LONGEST = 600
# The model code of BiRefNet (MIT), at fixed versions. The small model has its own copy with one setting changed.
CODE = {
    "birefnet/birefnet.py": ("https://huggingface.co/ZhengPeng7/BiRefNet/resolve/ee8863f3d5a45cee9a24359528309b5b8b8ced06/birefnet.py", "208771ae626f653d64128fbf2d6ac9f8e645c5cc5e286258a73ec3322bbfe5ef"),
    "birefnet/BiRefNet_config.py": ("https://huggingface.co/ZhengPeng7/BiRefNet/resolve/ee8863f3d5a45cee9a24359528309b5b8b8ced06/BiRefNet_config.py", "e7b8c2a74f6cea6a59553d517f71d47f2c1d90e670a13416af17c25fe2f3dc52"),
    "birefnet_lite/birefnet.py": ("https://huggingface.co/ZhengPeng7/BiRefNet_lite/resolve/2ae66b9b0d60c56f52edeb37328a1fa5e425bfcc/birefnet.py", "af8568b5be406bf4d2a68a7ed6d72e40f73b37a1fb6fc9ebd71b5b3cbcd069c9"),
    "birefnet_lite/BiRefNet_config.py": ("https://huggingface.co/ZhengPeng7/BiRefNet/resolve/ee8863f3d5a45cee9a24359528309b5b8b8ced06/BiRefNet_config.py", "e7b8c2a74f6cea6a59553d517f71d47f2c1d90e670a13416af17c25fe2f3dc52"),
}


def ready():
    return ai.ready() and all((SOURCE / name).is_file() for name in CODE)


def prepare():
    from pack import fetch
    ai.prepare()
    for name, (url, digest) in CODE.items():
        if not (SOURCE / name).is_file():
            fetch(url, digest, SOURCE / name)


def job(options):
    """Called by the worker: `input` is a picture or a video, `result.zip` holds the parts."""
    import extensions
    entry = extensions.find(options["model"]) if options.get("model") else extensions.choose("cutout")
    if not entry or entry["kind"] != "cutout" or not extensions.installed(entry):
        raise ValueError("Install a model for removing backgrounds in Extensions first.")
    want = {"code": entry["options"].get("code", "birefnet"), "weights": str(extensions.file(entry, entry["options"]["weights"])), "video": options.get("video") is True, "plate": options.get("plate") is True}
    if want["video"]:
        start, end = float(options.get("from") or 0) / 1000, float(options.get("to") or 0) / 1000
        if not 0 <= start < end or end - start > LONGEST:
            raise ValueError(f"Choose a part of at most {LONGEST // 60} minutes.")
        want.update(start=start, length=end - start)
    Path("cutout.json").write_text(json.dumps(want), encoding="utf8")
    ai.run(__file__, "The background could not be removed")
    with zipfile.ZipFile("result.part", "w", zipfile.ZIP_STORED) as out:
        for name in ("subject.png", "background.png", "mask.webm", "plate.mp4"):
            if Path(name).is_file():
                out.write(name, name)
    Path("result.part").replace("result.zip")


def network(want, device):
    """A function from pictures (n, 3, height, width) between 0 and 1 to masks of the same size."""
    import importlib

    import torch
    sys.path.insert(0, str(SOURCE))
    code = importlib.import_module(want["code"] + ".birefnet")
    config = importlib.import_module(want["code"] + ".BiRefNet_config")
    if want["weights"].endswith(".safetensors"):
        from safetensors.torch import load_file
        saved = load_file(want["weights"])
    else:
        saved = torch.load(want["weights"], map_location="cpu", weights_only=True)
    model = code.BiRefNet(bb_pretrained=False, config=config.BiRefNetConfig(bb_pretrained=False))
    model.load_state_dict({k.removeprefix("module.").removeprefix("_orig_mod."): v for k, v in saved.items()})
    kind = torch.float16 if device == "cuda" else torch.float32
    model.to(device, kind).eval()
    middle, spread = (torch.tensor(v, device=device).view(1, 3, 1, 1) for v in ((0.485, 0.456, 0.406), (0.229, 0.224, 0.225)))

    def look(pictures):
        small = torch.nn.functional.interpolate(pictures.to(device), (SIZE, SIZE), mode="bilinear", antialias=True)
        with torch.inference_mode():
            mask = model(((small - middle) / spread).to(kind))[-1].float().sigmoid()
        return torch.nn.functional.interpolate(mask, pictures.shape[-2:], mode="bilinear", antialias=True).clamp(0, 1)

    return look


def blur(x, size):
    """The average of a square around each pixel. Running sums take the same time for any size."""
    import torch
    r = max(1, int(size)) // 2
    x = torch.nn.functional.pad(x, [r] * 4, mode="replicate").double()
    for axis in (-1, -2):
        total = torch.cumsum(torch.cat([torch.zeros_like(x.narrow(axis, 0, 1)), x], axis), axis)
        n = total.shape[axis] - 2 * r - 1
        x = (total.narrow(axis, 2 * r + 1, n) - total.narrow(axis, 0, n)) / (2 * r + 1)
    return x.float()


def subject(picture, mask):
    """The own color of the subject at soft edges such as hair, without what shone through."""
    out = picture
    for size in (max(picture.shape[-2:]) // 12, 7):
        front = blur(out * mask, size) / (blur(mask, size) + 1e-5)
        back = blur(picture * (1 - mask), size) / (blur(1 - mask, size) + 1e-5)
        out = (front + mask * (picture - mask * front - (1 - mask) * back)).clamp(0, 1)
    return out


def fill(picture, mask):
    """The picture with the subject painted over from its surroundings: smaller and smaller copies close the hole, then sharpen again."""
    import torch
    import torch.nn.functional as F
    # A wider hole, so no colored rim stays behind.
    reach = max(5, max(picture.shape[-2:]) // 90) | 1
    keep = 1 - (F.max_pool2d((mask > 0.03).float(), reach, 1, reach // 2))
    steps = [(picture * keep, keep)]
    while min(steps[-1][0].shape[-2:]) > 2:
        color, weight = steps[-1]
        shape = [max(1, (s + 1) // 2) for s in color.shape[-2:]]
        steps.append((F.interpolate(color, shape, mode="area"), F.interpolate(weight, shape, mode="area")))
    out = steps[-1][0] / steps[-1][1].clamp(min=1e-4)
    for color, weight in reversed(steps[:-1]):
        out = F.interpolate(out, color.shape[-2:], mode="bilinear")
        known = weight.clamp(0, 1)
        out = color + out * (1 - known) if color is not steps[0][0] else picture * keep + out * (1 - keep)
    # Smooth only the painted part.
    soft = blur(blur(out, reach * 2), reach * 2)
    edge = blur(1 - keep, reach).clamp(0, 1) * (1 - keep)
    return torch.lerp(out, soft, edge).clamp(0, 1)


def still(want, device):
    import numpy as np
    import torch
    from PIL import Image, ImageOps
    image = ImageOps.exif_transpose(Image.open("input")).convert("RGB")
    if image.width * image.height > 40_000_000:
        raise ValueError("This picture is over 40 megapixels.")
    tell("Loading the model")
    look = network(want, device)
    tell("Finding the subject")
    picture = torch.from_numpy(np.asarray(image).copy()).permute(2, 0, 1)[None].float() / 255
    mask = look(picture).cpu()
    if float(mask.mean()) < 0.002:
        raise ValueError("No clear subject was found in this picture.")
    save = lambda x: Image.fromarray((x[0].permute(1, 2, 0) * 255).round().byte().numpy())
    save(torch.cat([subject(picture, mask), mask], 1)).save("subject.png")
    save(fill(picture, mask)).save("background.png")


def moving(want, device):
    import numpy as np
    import torch
    safe = ["-protocol_whitelist", "file,pipe", "-format_whitelist", "matroska,webm,mov,mp4,m4a,3gp,3g2,mj2"]
    seen = json.loads(subprocess.run(["ffprobe", "-v", "error", *safe, "-select_streams", "v:0", "-show_entries", "stream=width,height,avg_frame_rate:stream_side_data=rotation", "-of", "json", "-i", "input"],
                                     stdin=subprocess.DEVNULL, capture_output=True, check=True).stdout)["streams"][0]
    w, h = seen["width"], seen["height"]
    if any(abs(side.get("rotation", 0)) % 180 == 90 for side in seen.get("side_data_list", [])):
        w, h = h, w
    up, down = map(int, seen["avg_frame_rate"].split("/"))
    rate = min(60, up / down if down else 30)
    k = min(1, (1920 if want.get("plate") else 1280) / max(w, h))
    w, h = max(2, round(w * k / 2) * 2), max(2, round(h * k / 2) * 2)
    tell("Loading the model")
    look = network(want, device)
    reader = subprocess.Popen(["ffmpeg", "-nostdin", "-v", "error", *safe, "-ss", str(want["start"]), "-i", "input", "-t", str(want["length"]),
                               "-vf", f"fps={rate:.4f},scale={w}:{h}", "-pix_fmt", "rgb24", "-f", "rawvideo", "-"], stdin=subprocess.DEVNULL, stdout=subprocess.PIPE)
    writer = subprocess.Popen(["ffmpeg", "-y", "-v", "error", "-f", "rawvideo", "-pix_fmt", "gray", "-s", f"{w}x{h}", "-r", f"{rate:.4f}", "-i", "-", "-pix_fmt", "yuv420p", "-color_range", "tv",
                               "-c:v", "libvpx-vp9", "-deadline", "realtime", "-cpu-used", "8", "-row-mt", "1", "-b:v", "0", "-crf", "24", "-g", "30", "mask.webm"], stdin=subprocess.PIPE)
    painter = subprocess.Popen(["ffmpeg", "-y", "-v", "error", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{w}x{h}", "-r", f"{rate:.4f}", "-i", "-", *safe, "-ss", str(want["start"]), "-t", str(want["length"]), "-i", "input",
                                "-map", "0:v", "-map", "1:a:0?", "-vf", "scale=out_color_matrix=bt709:out_range=tv", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709",
                                "-c:v", "libx264", "-preset", "veryfast", "-crf", "15", "-g", "24", "-bf", "0", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "256k", "-movflags", "+faststart", "plate.mp4"], stdin=subprocess.PIPE) if want.get("plate") else None
    total, done, near = max(1, round(want["length"] * rate)), 0, []
    memory = torch.cuda.get_device_properties(0).total_memory / 1024**3 if device == "cuda" else 0
    batch = 4 if memory > 11 else 2 if memory > 7 else 1

    def write(mask, picture):
        writer.stdin.write((mask * 255).round().byte().numpy().tobytes())
        if painter:
            empty = fill(picture.to(device)[None], mask.to(device)[None, None])[0]
            painter.stdin.write((empty.permute(1, 2, 0) * 255).round().byte().cpu().numpy().tobytes())

    tell("Following the subject", 0)
    while True:
        raw = reader.stdout.read(w * h * 3 * batch)
        frames = np.frombuffer(raw[:len(raw) // (w * h * 3) * (w * h * 3)], np.uint8).reshape(-1, h, w, 3)
        if not len(frames):
            break
        pictures = torch.from_numpy(frames.copy()).permute(0, 3, 1, 2).float() / 255
        for mask, picture in zip(look(pictures)[:, 0].cpu(), pictures):
            # The middle value of three frames removes parts that flicker for a moment.
            near = [*near[-2:], (mask, picture)]
            if len(near) == 2:
                write(*near[0])
            elif len(near) == 3:
                write(torch.stack([m for m, _ in near]).median(0).values, near[1][1])
            done += 1
        tell(None, min(1, done / total))
    if not done:
        raise ValueError("This video could not be read.")
    write(*near[-1])
    for out in (writer, painter):
        if out:
            out.stdin.close()
    if writer.wait() or (painter and painter.wait()) or reader.wait():
        raise ValueError("The mask could not be saved.")


def cut():
    import torch
    want = json.loads(Path("cutout.json").read_text(encoding="utf8"))
    device = "cuda" if torch.cuda.is_available() else "mps" if torch.backends.mps.is_available() else "cpu"
    (moving if want["video"] else still)(want, device)


if __name__ == "__main__":
    try:
        cut()
    except Exception as exc:
        sys.exit(str(exc) or type(exc).__name__)
