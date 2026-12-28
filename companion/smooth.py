"""Frames between the frames of a video, for slow motion that does not stutter.

The new video has the same length and sound with more pictures per second, so the speed of a clip and its ramps stay as they are.
The network is RIFE 4.26 by Zhewei Huang and others (Practical-RIFE, MIT).
"""
import io
import json
import subprocess
import sys
import zipfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent)) if sys.argv[1:] == ["run"] else None
import ai  # noqa: E402
from progress import tell  # noqa: E402

ready, prepare = ai.ready, ai.prepare
LONGEST = 180
SAFE = ["-protocol_whitelist", "file,pipe", "-format_whitelist", "matroska,webm,mov,mp4,m4a,3gp,3g2,mj2"]


def job(options):
    """Called by the worker: `input` is a video, `result.zip` holds `smooth.mp4`."""
    import extensions
    import machine
    import settings
    entry = extensions.find(options["model"]) if options.get("model") else extensions.choose("motion")
    if not entry or entry["kind"] != "motion" or not extensions.installed(entry):
        raise ValueError("Install a model for smooth slow motion in Extensions first.")
    start, end, times = float(options.get("from") or 0) / 1000, float(options.get("to") or 0) / 1000, options.get("times")
    if not 0 <= start < end or end - start > LONGEST:
        raise ValueError(f"Choose a part of at most {LONGEST // 60} minutes.")
    if times not in (2, 3, 4, 6, 8):
        raise ValueError("Choose 2, 3, 4, 6 or 8 times as many frames.")
    want = {
        "weights": str(extensions.file(entry, entry["options"]["weights"])), "inside": entry["options"].get("inside", ""), "start": start, "length": end - start, "times": times,
        "drawn": options.get("drawn") is not False, "graphics": machine.graphics(machine.look(), settings.values()),
    }
    Path("smooth.json").write_text(json.dumps(want), encoding="utf8")
    ai.run(__file__, "The frames in between could not be made")
    with zipfile.ZipFile("result.part", "w", zipfile.ZIP_STORED) as out:
        out.write("smooth.mp4", "smooth.mp4")
    Path("result.part").replace("result.zip")


def network(want, device):
    """A function that gives the picture at a moment from 0 to 1 between two pictures."""
    import torch
    import torch.nn.functional as F
    from torch import nn

    class Step(nn.Module):
        def __init__(self, c):
            super().__init__()
            self.conv = nn.Conv2d(c, c, 3, 1, 1)
            self.beta = nn.Parameter(torch.ones(1, c, 1, 1))

        def forward(self, x):
            return F.leaky_relu(self.conv(x) * self.beta + x, 0.2)

    class Block(nn.Module):
        def __init__(self, given, c):
            super().__init__()
            part = lambda a, b: nn.Sequential(nn.Conv2d(a, b, 3, 2, 1), nn.LeakyReLU(0.2))
            self.conv0 = nn.Sequential(part(given, c // 2), part(c // 2, c))
            self.convblock = nn.Sequential(*(Step(c) for _ in range(8)))
            self.lastconv = nn.Sequential(nn.ConvTranspose2d(c, 52, 4, 2, 1), nn.PixelShuffle(2))

        def forward(self, x, flow, size):
            shrink = lambda v: F.interpolate(v, scale_factor=1 / size, mode="bilinear") if size != 1 else v
            x = shrink(x)
            if flow is not None:
                x = torch.cat((x, shrink(flow) / size), 1)
            out = self.lastconv(self.convblock(self.conv0(x)))
            out = F.interpolate(out, scale_factor=size, mode="bilinear") if size != 1 else out
            return out[:, :4] * size, out[:, 4:5], out[:, 5:]

    class Head(nn.Module):
        def __init__(self):
            super().__init__()
            self.cnn0, self.cnn1, self.cnn2 = nn.Conv2d(3, 16, 3, 2, 1), nn.Conv2d(16, 16, 3, 1, 1), nn.Conv2d(16, 16, 3, 1, 1)
            self.cnn3 = nn.ConvTranspose2d(16, 4, 4, 2, 1)

        def forward(self, x):
            for layer in (self.cnn0, self.cnn1, self.cnn2):
                x = F.leaky_relu(layer(x), 0.2)
            return self.cnn3(x)

    class Net(nn.Module):
        def __init__(self):
            super().__init__()
            for i, c in enumerate((192, 128, 96, 64, 32)):
                setattr(self, f"block{i}", Block(28 if i else 15, c))
            self.encode = Head()

        def forward(self, a, b, moment, fa, fb, sizes):
            when = torch.full_like(a[:, :1], moment)
            flow = mask = rest = None
            near, far = a, b
            for i, size in enumerate(sizes):
                block = getattr(self, f"block{i}")
                if flow is None:
                    flow, mask, rest = block(torch.cat((a, b, fa, fb, when), 1), None, size)
                else:
                    more, mask, rest = block(torch.cat((near, far, moved(fa, flow[:, :2]), moved(fb, flow[:, 2:4]), when, mask, rest), 1), flow, size)
                    flow = flow + more
                near, far = moved(a, flow[:, :2]), moved(b, flow[:, 2:4])
            mask = torch.sigmoid(mask)
            return near * mask + far * (1 - mask)

    grids = {}

    def moved(picture, flow):
        h, w = flow.shape[-2:]
        if (h, w) not in grids:
            y, x = torch.meshgrid(torch.linspace(-1, 1, h, device=device), torch.linspace(-1, 1, w, device=device), indexing="ij")
            grids[h, w] = torch.stack((x, y), 2)[None]
        # Positions need full precision, or fine lines jump by half a pixel.
        by = flow.float().permute(0, 2, 3, 1) * torch.tensor([2 / (w - 1), 2 / (h - 1)], device=device)
        return F.grid_sample(picture.float(), grids[h, w] + by, mode="bilinear", padding_mode="border", align_corners=True).to(picture.dtype)

    data = Path(want["weights"])
    raw = zipfile.ZipFile(data).read(want["inside"]) if want["inside"] else data.read_bytes()
    saved = {k.removeprefix("module."): v for k, v in torch.load(io.BytesIO(raw), map_location="cpu", weights_only=True).items()}
    net = Net()
    net.load_state_dict({k: v for k, v in saved.items() if not k.startswith(("teacher.", "caltime."))})
    exact = torch.float16 if device == "cuda" else torch.float32
    net.to(device, exact).eval()

    def between(one, two, moments):
        h, w = one.shape[-2:]
        # Very large pictures find their movement on a smaller copy.
        k = 2 if h * w > 2560 * 1440 else 1
        fit = 64 * k
        pad = (0, -w % fit, 0, -h % fit)
        a, b = (F.pad(x.to(device, exact), pad, mode="replicate") for x in (one, two))
        with torch.inference_mode():
            fa, fb = net.encode(a), net.encode(b)
            for moment in moments:
                yield net(a, b, moment, fa, fb, [s * k for s in (16, 8, 4, 2, 1)])[..., :h, :w].float().clamp(0, 1)

    return between


def plan(changes, rate, times, drawn):
    """For a run of repeated pictures: which moments of the output lie in it, and where between its two pictures each is.

    `changes` is how many source frames the first picture stays. A drawing held for up to four frames moves through all of them.
    A longer hold is a real pause, so only its last frame moves."""
    total = changes * times
    moving = total if drawn and changes <= 4 or changes == 1 else times
    return [max(0, i - (total - moving)) / moving for i in range(total)]


def smooth():
    import numpy as np
    import torch
    want = json.loads(Path("smooth.json").read_text(encoding="utf8"))
    device = "cuda" if torch.cuda.is_available() else "mps" if torch.backends.mps.is_available() else "cpu"
    seen = json.loads(subprocess.run(["ffprobe", "-v", "error", *SAFE, "-select_streams", "v:0", "-show_entries", "stream=width,height,avg_frame_rate:stream_side_data=rotation", "-of", "json", "-i", "input"],
                                     stdin=subprocess.DEVNULL, capture_output=True, check=True).stdout)["streams"][0]
    w, h = seen["width"], seen["height"]
    if any(abs(side.get("rotation", 0)) % 180 == 90 for side in seen.get("side_data_list", [])):
        w, h = h, w
    up, down = map(int, seen["avg_frame_rate"].split("/"))
    rate = min(60, up / down if down and up else 30)
    k = min(1, 2560 / max(w, h))
    w, h = max(2, round(w * k / 2) * 2), max(2, round(h * k / 2) * 2)
    times = want["times"]
    tell("Loading the model")
    between = network(want, device)
    cut = ["-ss", str(want["start"]), "-i", "input", "-t", str(want["length"])]
    reader = subprocess.Popen(["ffmpeg", "-nostdin", "-v", "error", *SAFE, *cut, "-map", "0:v:0", "-vf", f"fps={rate:.6f},scale={w}:{h}", "-pix_fmt", "rgb24", "-f", "rawvideo", "-"],
                              stdin=subprocess.DEVNULL, stdout=subprocess.PIPE)
    # Only the sound is cut to length. Rounding can give a picture more, and a writer that stopped early would lose the whole video.
    sound = ["-ss", str(want["start"]), "-t", str(want["length"]), "-i", "input"]
    writer = subprocess.Popen(["ffmpeg", "-y", "-v", "error", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{w}x{h}", "-r", f"{rate * times:.6f}", "-i", "-", *SAFE, *sound, "-map", "0:v", "-map", "1:a:0?",
                               "-vf", "scale=out_color_matrix=bt709:out_range=tv", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709",
                               "-c:v", "libx264", "-preset", "veryfast", "-crf", "15", "-g", str(max(12, round(rate * times / 2))), "-bf", "0", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "256k", "-movflags", "+faststart", "smooth.mp4"],
                              stdin=subprocess.PIPE)

    def read():
        raw = reader.stdout.read(w * h * 3)
        return torch.from_numpy(np.frombuffer(raw, np.uint8).reshape(h, w, 3).copy()) if len(raw) == w * h * 3 else None

    def write(picture):
        writer.stdin.write(picture.cpu().numpy().tobytes())

    ready_ = lambda x: x.to(device).permute(2, 0, 1)[None].float() / 255
    small = lambda x: torch.nn.functional.interpolate(ready_(x), size=(max(8, h // 8), max(8, w // 8)), mode="area")
    total, done = max(1, round(want["length"] * rate)), 0
    tell("Making the frames in between", 0)
    now = read()
    if now is None:
        raise ValueError("This video could not be read.")
    here, held = small(now), 1
    while True:
        after = read()
        done += 1
        if after is not None:
            there = small(after)
            apart = (there - here).abs()
            # Compression alone changes a repeated drawing by less than this.
            if want["drawn"] and float(apart.mean()) < 0.0012 and float(apart.max()) < 0.03:
                held += 1
                if held < 240:
                    continue
        moments = plan(held, rate, times, want["drawn"])
        # Another scene: nothing lies between two different shots.
        if after is None or float(apart.mean()) > 0.16:
            for _ in moments:
                write(now)
        else:
            still = [m for m in moments if m <= 0]
            for _ in still:
                write(now)
            for picture in between(ready_(now), ready_(after), moments[len(still):]):
                write((picture[0].permute(1, 2, 0) * 255).round().byte())
        tell(None, min(1, done / total))
        if after is None:
            break
        now, here, held = after, there, 1
    writer.stdin.close()
    if writer.wait() or reader.wait():
        raise ValueError("The new video could not be saved.")


if __name__ == "__main__":
    try:
        smooth()
    except Exception as exc:
        sys.exit(str(exc) or type(exc).__name__)
