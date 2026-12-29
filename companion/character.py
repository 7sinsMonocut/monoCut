"""Make a 3D character that can speak and move from one picture: a VRM file, the open format of VTuber avatars.

The picture model draws the character again from the front, from behind, and the face with closed eyes and an open mouth.
A second model turns the front into a solid shape. The rest is measured and computed here: joints, colors, eyelids, lips, and what swings.
The shape is TripoSG by VAST (MIT), the joints are read with ViTPose (Apache-2.0). `result.zip` holds the character and its drawings.
"""
import json
import os
import subprocess
import sys
import zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE)) if sys.argv[1:] == ["run"] else None
import ai  # noqa: E402
from progress import tell  # noqa: E402

ready, prepare = ai.ready, ai.prepare
WIDE, TALL = 1184, 1728
TRIES = 3
PAGE = "Plain white background, flat even light, no shadow."
FRONT = ("Redraw exactly this character, same face, same hair, same clothes and same colors, as a character sheet front view: standing straight and facing the camera, "
         "neutral A-pose with both arms held away from the body at 45 degrees and open hands, legs slightly apart, feet visible, calm face with open eyes and closed mouth. "
         "Nothing in the hands. Long hair hangs straight down behind the back, close to the body, and does not touch the arms. "
         "Whole body from head to feet. " + PAGE)
BACK = ("Character sheet back view: this same character seen exactly from behind, same standing A-pose, same size, same position, same outline. "
        "The back of the head with the same hair from behind; the face is not visible. The backs of the hands. "
        "The same clothes from behind, closed at the back: every shirt, jacket, coat and skirt ends at exactly the same height as in this picture, nothing is longer and nothing is added. "
        "Same legs and shoes below. Whole body from head to feet. " + PAGE)
FACE = ("The same anime drawing redrawn in high resolution: crisp clean line art, sharp detailed eyes. "
        "Same face, same position, same framing, same colors, same expression. White background.")
SHUT = ("Close both eyes: eyelids fully closed, relaxed, a dark curved lash line. "
        "Keep everything else exactly the same: same face, same position, same hair, same mouth.")
OPEN = ("Open the mouth wide as if saying 'ah', showing the dark red inside of the mouth. "
        "Keep everything else exactly the same: same eyes open, same position, same hair.")


def job(options):
    """Called by the worker: `input` is a picture of one character. `result.zip` holds `avatar.vrm`, `front.png` and `back.png`."""
    import extensions
    import machine
    import settings
    entry = extensions.find(options["model"]) if options.get("model") else extensions.choose("avatar")
    if not entry or entry["kind"] != "avatar" or not extensions.installed(entry):
        raise ValueError("Install the model for 3D avatars in Extensions first.")
    found = extensions.catalog()[0]
    painter = extensions.choose("images")
    if not painter or not painter["options"].get("change"):
        painter = next((e for e in found.values() if e["kind"] == "images" and e["options"].get("change") and extensions.installed(e)), None)
    if not painter:
        raise ValueError("The drawings need a picture model that can change pictures. Install FLUX.2 klein in Extensions first.")
    now, wish = machine.look(), settings.values()
    strength = {"graphics": machine.graphics(now, wish), "power": machine.power(now, wish)}
    seed = options.get("seed", 7)
    if isinstance(seed, bool) or not isinstance(seed, int) or not 0 <= seed < 2**31 - 10:
        raise ValueError("The number for chance is not valid.")
    want = {
        "name": str(options.get("name") or "").strip()[:80] or "Avatar", "seed": seed, "folder": str(extensions.folder(entry)), **strength,
        "painter": {**painter["options"], "folder": str(extensions.folder(painter)), "avoid": "", "count": 1, "fill": False, "change": True, **strength},
    }
    Path("character.json").write_text(json.dumps(want), encoding="utf8")
    ai.run(__file__, "The avatar could not be made")
    with zipfile.ZipFile("result.part", "w", zipfile.ZIP_STORED) as out:
        for name in ("avatar.vrm", "front.png", "back.png"):
            out.write(name, name)
    Path("result.part").replace("result.zip")


class Drawings:
    """The picture model, started once for each drawing. It leaves the graphics card before the next step."""

    def __init__(self, want):
        self.want = want

    def __call__(self, name, words, source, prompt, share, size=(WIDE, TALL), again=0):
        """`share` is the part of the whole job from 0 to 1 that this drawing covers."""
        folder = Path(name)
        folder.mkdir(exist_ok=True)
        source.save(folder / "input", "PNG")
        ask = {**self.want["painter"], "prompt": prompt, "width": size[0], "height": size[1], "seed": self.want["seed"] + again}
        (folder / "images.json").write_text(json.dumps(ask), encoding="utf8")
        tell(words if not again else words + f", try {again + 1}", share[0])
        done = subprocess.run([sys.executable, "-I", str(HERE / "images.py"), "run"], cwd=folder, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE,
                              env={**os.environ, "MONOCUT_SPAN": f"{share[0]} {share[1]}"})
        if done.returncode:
            raise ValueError(done.stderr.decode(errors="replace").strip()[-400:] or "The drawing stopped.")
        from PIL import Image
        return Image.open(folder / "picture0.png").convert("RGB")


def given():
    """The picture on white, not larger than the picture model reads it."""
    from PIL import Image, ImageOps
    image = ImageOps.exif_transpose(Image.open("input"))
    if image.width * image.height > 40_000_000:
        raise ValueError("This picture is over 40 megapixels.")
    if min(image.size) < 128:
        raise ValueError("This picture is too small. Use one with at least 128 pixels on each side.")
    image = image.convert("RGBA")
    page = Image.new("RGBA", image.size, "white")
    page.alpha_composite(image)
    page.thumbnail((1440, 1440), Image.LANCZOS)
    return page.convert("RGB")


def outline(picture):
    """What is not background [h, w], and the closed white places inside it, which can be a gap or white clothes."""
    import numpy
    from scipy.ndimage import binary_opening, label
    colors = numpy.asarray(picture).astype("int16")
    page = colors.min(2) >= 237
    # A shadow on the floor is gray and has no line around it, so it joins the page there.
    rows = numpy.where((~page).any(1))[0]
    if len(rows):
        floor = numpy.zeros_like(page)
        floor[int(rows[-1] - 0.12 * (rows[-1] - rows[0])):] = True
        shade = floor & (colors.min(2) >= 120) & (colors.max(2) - colors.min(2) < 34)
        step = numpy.abs(numpy.diff(colors.mean(2), axis=0, prepend=255)) + numpy.abs(numpy.diff(colors.mean(2), axis=1, prepend=255))
        marks, count = label(page | (shade & (step < 60)))
        rim = numpy.unique(numpy.concatenate((marks[0], marks[-1], marks[:, 0], marks[:, -1])))
        page |= numpy.isin(marks, rim[rim > 0])
    marks, count = label(page)
    rim = numpy.unique(numpy.concatenate((marks[0], marks[-1], marks[:, 0], marks[:, -1])))
    outside = numpy.isin(marks, rim[rim > 0])
    solid = binary_opening(~outside, iterations=1)
    marks, count = label(solid)
    if not count:
        raise ValueError("The picture model drew nothing. Try another picture.")
    size = numpy.bincount(marks.ravel())
    size[0] = 0
    solid = marks == size.argmax()
    holes, count = label(solid & page)
    size = numpy.bincount(holes.ravel(), minlength=count + 1)
    holes[size[holes] < max(40, 0.0002 * solid.sum())] = 0
    return solid, holes


def box(mask):
    import numpy
    ys, xs = numpy.where(mask.any(1))[0], numpy.where(mask.any(0))[0]
    return int(xs[0]), int(ys[0]), int(xs[-1]) + 1, int(ys[-1]) + 1


class Reader:
    """Finds the 17 usual points of a body in a drawing."""

    def __init__(self, folder):
        from transformers import AutoProcessor, VitPoseForPoseEstimation
        self.eye = AutoProcessor.from_pretrained(folder, local_files_only=True)
        self.net = VitPoseForPoseEstimation.from_pretrained(folder, local_files_only=True).eval()

    def __call__(self, picture, around):
        import torch
        x0, y0, x1, y1 = around
        boxes = [[[float(x0), float(y0), float(x1 - x0), float(y1 - y0)]]]
        with torch.inference_mode():
            found = self.eye.post_process_pose_estimation(self.net(**self.eye(picture, boxes=boxes, return_tensors="pt")), boxes=boxes)[0][0]
        return found["keypoints"].float().numpy(), found["scores"].float().numpy()


def fault(solid, points, sure):
    """What is wrong with a drawing of the front, in plain words, and how bad. Nothing when it can be used."""
    h, w = solid.shape
    x0, y0, x1, y1 = box(solid)
    out = []
    if y0 < 3 or y1 > h - 3 or x0 < 3 or x1 > w - 3:
        out.append((3, "the character does not fit on the page"))
    if y1 - y0 < 0.5 * h:
        out.append((2, "the character is too small"))
    if sure[[5, 6, 11, 12]].min() < 0.35:
        out.append((4, "no body was found"))
    if sure[[15, 16]].min() < 0.3:
        out.append((3, "the feet were not found"))
    wide = abs(points[5][0] - points[6][0]) or 1
    # The right side of the character is on the left of the picture.
    for wrist, hip, way in ((9, 11, 1), (10, 12, -1)):
        if sure[wrist] < 0.3 or (points[wrist][0] - points[hip][0]) * way < 0.35 * wide:
            out.append((2, "the arms are too close to the body"))
    if points[5][0] < points[6][0]:
        out.append((4, "the character is seen from behind"))
    return max(out) if out else None


def head(points, solid):
    """x, y and side of a square around the head in the drawing."""
    top = box(solid)[1]
    shoulders = (points[5][1] + points[6][1]) / 2
    side = int(1.12 * (shoulders - top))
    middle = (points[5][0] + points[6][0] + points[3][0] + points[4][0]) / 4
    return int(middle - side / 2), int(top - 0.05 * side), side


def alike(one, two):
    """How well two outlines cover each other, also when one is turned around."""
    return max((one & t).sum() / (one | t).sum() for t in (two, two[:, ::-1]))


def clothes(front, solid, back, behind):
    """How much the colors just inside the outline agree, from 0 to 1. From behind, the outline shows the same clothes at the same heights."""
    import numpy
    from scipy.ndimage import uniform_filter
    rows = []
    for picture, mask in ((front, solid), (back, behind)):
        x0, y0, x1, y1 = box(mask)
        soft = uniform_filter(numpy.asarray(picture).astype("float32"), (5, 5, 0))
        inset, out = max(6, (x1 - x0) // 45), []
        for y in numpy.linspace(y0, y1 - 1, 202)[1:-1].astype(int):
            xs = numpy.where(mask[y])[0]
            out.append((soft[y, min(xs[0] + inset, xs[-1])], soft[y, max(xs[-1] - inset, xs[0])]) if len(xs) else (numpy.zeros(3),) * 2)
        rows.append(numpy.array(out))
    one, two = rows
    # Light falls differently from behind, so only clearly other colors count.
    far = numpy.minimum(numpy.abs(one - two).max(-1), numpy.abs(one - two[:, ::-1]).max(-1))
    return float((far < 70).mean())


def make():
    import numpy
    import torch
    from PIL import Image

    want = json.loads(Path("character.json").read_text(encoding="utf8"))
    draw, folder = Drawings(want), Path(want["folder"])
    picture = given()
    tell("Getting ready", 0)
    read = Reader(folder / "vitpose")

    best = None
    for again in range(TRIES):
        front = draw("front", "Drawing the front", picture, FRONT, (0.02, 0.14), again=again)
        solid, holes = outline(front)
        points, sure = read(front, box(solid))
        wrong = fault(solid, points, sure)
        if best is None or (wrong or (0,))[0] < best[0]:
            best = ((wrong or (0, ""))[0], (wrong or (0, ""))[1], front, solid, holes, points)
        if not wrong:
            break
    bad, why, front, solid, holes, points = best
    if bad > 2:
        raise ValueError(f"The drawing of the whole body did not work: {why}. Use a picture of one character with a clear body.")

    best = None
    for again in range(TRIES):
        back = draw("back", "Drawing the back", front, BACK, (0.14, 0.26), again=again)
        behind, gaps = outline(back)
        match, same = alike(solid, behind), clothes(front, solid, back, behind)
        if best is None or match + same > best[0] + best[4]:
            best = match, back, behind, gaps, same
        if match > 0.88 and same > 0.9:
            break
    match, back, behind, gaps, same = best
    # A back that does not belong to this outline would put colors in wrong places.
    if match < 0.6:
        back, behind, gaps = front.transpose(Image.FLIP_LEFT_RIGHT), solid[:, ::-1], holes[:, ::-1]

    x, y, side = head(points, solid)
    crop = Image.new("RGB", (side, side), "white")
    crop.paste(front, (-x, -y))
    crop = crop.resize((1024, 1024), Image.LANCZOS)
    calm = draw("calm", "Drawing the face", crop, FACE, (0.26, 0.34), (1024, 1024))
    shut, wide = expressions(draw, calm)

    tell("Thinking about the shape", 0.5)
    import figure
    import shape
    device = "cuda" if torch.cuda.is_available() else "mps" if torch.backends.mps.is_available() else "cpu"
    exact = torch.float16 if device != "cpu" else torch.float32
    page = numpy.where(solid[..., None], numpy.asarray(front), 255).astype("uint8")
    _, _, values = shape.build(folder / "triposg", shape.squared(Image.fromarray(page), box(solid)), device, exact, want["seed"], tell=lambda p: tell(None, 0.5 + 0.38 * p))
    values = torch.from_numpy(values).to(device).float()

    def sheet(p):
        return torch.from_numpy(numpy.asarray(p).copy()).to(device).float() / 255
    front.save("front.png")
    back.save("back.png")
    known = iter(numpy.linspace(0.89, 0.99, 8))
    figure.make("avatar.vrm", want["name"], values, (sheet(front), filled(solid, holes, values, 1)), (sheet(back), filled(behind, gaps, values, -1)), points,
                {"calm": sheet(calm), "shut": sheet(shut), "wide": sheet(wide), "x": x, "y": y, "side": side}, say=lambda text: tell(text, next(known, 0.99)))
    tell(None, 1)


def expressions(draw, calm):
    """The face with closed eyes and with an open mouth, drawn again when nothing useful changed."""
    import face
    import numpy
    import torch

    def sheet(p):
        return torch.from_numpy(numpy.asarray(p).copy()).float() / 255
    best = None
    for again in range(TRIES):
        shut = draw("shut", "Drawing closed eyes", calm, SHUT, (0.34, 0.42), (1024, 1024), again)
        count = len(face.eyes(sheet(calm), sheet(shut)))
        if best is None or count > best[0]:
            best = count, shut
        if count == 2:
            break
    for again in range(TRIES):
        wide = draw("wide", "Drawing an open mouth", calm, OPEN, (0.42, 0.5), (1024, 1024), again)
        if face.mouth(sheet(calm), sheet(wide)) is not None:
            break
    return best[1], wide


def filled(solid, holes, values, way):
    """The outline without the gaps between arms, body and legs. White clothes stay: the shape is solid there."""
    import numpy
    import torch
    from scipy.ndimage import binary_erosion
    inside = (values > 0).any(2).cpu().numpy()
    if way < 0:
        inside = inside[::-1]
    xs, ys = numpy.where(inside.any(1))[0], numpy.where(inside.any(0))[0]
    x0, y0, x1, y1 = box(solid)
    out = solid.copy()
    for i in range(1, int(holes.max()) + 1):
        hole = holes == i
        # Its rim can lie a little beside the shape, so only the middle is asked. White clothes are never see-through anywhere.
        middle = binary_erosion(hole, iterations=max(2, solid.shape[0] // 250))
        py, px = numpy.where(middle if middle.sum() > 30 else hole)
        if not len(px):
            continue
        gx = xs[0] + (px - x0) / max(1, x1 - 1 - x0) * (xs[-1] - xs[0])
        gy = ys[-1] - (py - y0) / max(1, y1 - 1 - y0) * (ys[-1] - ys[0])
        if inside[gx.round().astype(int), gy.round().astype(int)].mean() < (0.9 if middle.sum() > 30 else 0.5):
            out[hole] = False
    return torch.from_numpy(out).to(values.device)


if __name__ == "__main__":
    try:
        make()
    except Exception as exc:
        if os.environ.get("MONOCUT_TRACE"):
            raise
        sys.exit(str(exc) or type(exc).__name__)
