"""From a solid shape and its drawings to a character file that can be moved."""
import io

import numpy
import torch
import torch.nn.functional as F

import body
import face
import mesh
import paint
import shape
import sway
import vrm

TALL = 1.6


def loose(values, share=0.004):
    """Take away small parts that float beside the character."""
    from scipy.ndimage import label
    small = F.max_pool3d((values > 0).float()[None, None], 4, 4)[0, 0] > 0
    marks, count = label(small.cpu().numpy(), structure=numpy.ones((3, 3, 3)))
    size = numpy.bincount(marks.ravel(), minlength=count + 1)
    size[0] = 0
    drop = torch.from_numpy(((marks > 0) & (size[marks] < share * size.sum())).astype("float32")).to(values.device)
    drop = F.interpolate(drop[None, None], values.shape, mode="nearest")[0, 0] > 0
    return torch.where(drop, -values.abs() - 1e-3, values)


def closed(values, reach=1):
    """Thin cloth comes with many tiny holes. Filling them keeps the surface simple; everything larger stays as it is."""
    def most(v):
        for axis in range(3):
            size, pad = [1, 1, 1], [0, 0, 0]
            size[axis], pad[axis] = 2 * reach + 1, reach
            v = F.max_pool3d(v[None, None], size, 1, pad)[0, 0]
        return v
    return -most(-most(values))


def png(sheet, kind="PNG"):
    from PIL import Image
    raw = io.BytesIO()
    Image.fromarray((sheet.clamp(0, 1) * 255).round().byte().cpu().numpy()).save(raw, kind, **({"quality": 93, "subsampling": 0} if kind == "JPEG" else {}))
    return raw.getvalue()


def make(path, name, values, front, back, seen, close=None, goal=48000, say=lambda text: None):
    """`values` is the grid of the shape as [x, y, z], above zero inside. `front` and `back` are (picture, mask) of the drawings.

    `seen` holds the 17 points of the pose reader in pixels of the front drawing.
    `close` holds the drawings of the face: calm, shut, wide, and x, y, side of their square in the front drawing.
    """
    dev = values.device
    values = closed(loose(values))
    n = values.shape[0]
    rows = (values > 0).any(2).any(0).nonzero()[:, 0]
    size = TALL / float(rows[-1] - rows[0] + 1)
    columns = (values > 0).any(2).any(1).nonzero()[:, 0]
    deep = (values > 0).any(1).any(0).nonzero()[:, 0]
    low = [-size * float(columns[0] + columns[-1]) / 2, -size * float(rows[0]), -size * float(deep[0] + deep[-1]) / 2]

    say("Building the surface")
    points, faces = shape.skin(values)
    points = (points + shape.SIDE) * (n - 1) / (2 * shape.SIDE) * size + torch.tensor(low, device=dev)
    faces = mesh.triangles(faces)
    points = mesh.smooth(points, faces, 2, 0.5)

    views = [paint.View(*front, 1, values, low, size)]
    views.append(max((paint.View(*back, -1, values, low, size, flip) for flip in (False, True)), key=lambda v: v.match))
    s = views[0].spot
    flat = {k: ((float(x) - s[1]) / s[0], (float(y) - s[3]) / s[2]) for k, (x, y) in zip(body.SEEN, seen)}
    # The face and the hands are what people look at, so they keep more of their shape.
    dear = torch.ones(len(points), device=dev)
    wide = abs(flat["leftShoulder"][0] - flat["rightShoulder"][0])
    for part, reach, much in (("nose", 0.75, 12), ("leftWrist", 0.6, 8), ("rightWrist", 0.6, 8)):
        x, y = flat[part]
        if part != "nose":
            # The hand goes on from the wrist, away from the elbow.
            ex, ey = flat[part.replace("Wrist", "Elbow")]
            x, y = x + 0.35 * (x - ex), y + 0.35 * (y - ey)
        dear[((points[:, 0] - x) ** 2 + (points[:, 1] - y) ** 2).sqrt() < reach * wide] = much
    points, faces = mesh.thin(points, faces, goal, dear)
    normals = mesh.normals(points, faces)

    say("Finding the joints")
    step = max(1, n // 128)
    solid = F.max_pool3d((values > 0).float()[None, None], step, step)[0, 0] > 0
    space = body.Space(solid, [v + size * (step - 1) / 2 for v in low], size * step)
    bones = body.skeleton(flat, space)
    names = list(body.PARENTS)
    tips = body.ends(bones, space)
    w, far = body.pulls(points, space, names, bones, tips)
    w = mesh.smooth(sway.slim(points, w, far, names, bones, tips, TALL), faces, 6, 0.6)
    # The head keeps its shape.
    neck, chin = bones["neck"][1], bones["head"][1]
    above = ((points[:, 1] - neck) / (chin - neck)).clamp(0, 1)[:, None]
    only = torch.zeros_like(w)
    only[:, names.index("head")] = 1
    middle = torch.tensor(bones["head"], device=dev).float()
    near = ((points[:, [0, 2]] - middle[[0, 2]]).norm(dim=1) < 0.16 * TALL)[:, None]
    w = torch.where(near, w * (1 - above) + only * above, w)

    say("Coloring")
    arms = torch.stack([w[:, [names.index(side + part) for part in ("UpperArm", "LowerArm", "Hand")]].sum(1) for side in ("left", "right")], 1)
    sheet, small, old, corners, uv, owner = paint.sheet(points, normals, faces, *views, apart=arms, face=None if close is None else (close["calm"], close["x"], close["y"], close["side"]), tall=TALL)
    # The color of each corner, away from lines.
    tint = torch.zeros((len(points), 3), device=dev)
    many = torch.zeros((len(points), 1), device=dev)
    for part, picture in ((owner != 2, sheet), (owner == 2, small)):
        c = corners[part]
        middle = uv[c].mean(1)
        shade = views[0].look(picture.permute(2, 0, 1)[None], middle[:, 0] * picture.shape[1] - 0.5, middle[:, 1] * picture.shape[0] - 0.5)
        for i in range(3):
            tint.index_add_(0, old[c[:, i]], shade)
            many.index_add_(0, old[c[:, i]], torch.ones_like(shade[:, :1]))
    say("Finding what swings")
    w, more, springs, touch = sway.hang(points, faces, normals, tint / many.clamp_min(1), w, far, names, bones, tips, TALL)
    turns, places = body.spread(bones)
    everything = {**bones, **{n: numpy.array(at) for n, _, at in more}}
    for n, parent, at in more:
        turns[n], places[n] = turns[parent], places[parent] + turns[parent] @ (numpy.array(at) - everything[parent])
    names += [n for n, _, _ in more]
    moved = body.moved(points, w, names, everything, turns, places)
    ids, strong = body.strongest(w[old])
    numbers = lambda t: t.detach().cpu().numpy()  # noqa: E731
    above = {**body.PARENTS, **{n: parent for n, parent, _ in more}}
    order = [(b, names.index(above[b]) if above[b] else -1, places[b], b if b in body.PARENTS else None) for b in names]
    springs = [{**s, "joints": [names.index(j) for j in s["joints"]]} for s in springs]
    touch = [(names.index(b), form) for b, form in touch]
    way = mesh.normals(moved, faces)
    # Inside the face the drawing has its own lines. More of them would cross the eyes wherever a strand of hair ends.
    inside = torch.zeros(len(corners), dtype=torch.bool, device=dev)
    if close is not None:
        x, y = views[0].pixel(points[old][corners].mean(1))
        x, y = (x - close["x"]) / close["side"], (y - close["y"]) / close["side"]
        inside = (x > 0.24) & (x < 0.76) & (y > 0.34) & (y < 0.7)
    # Where an arm joins the body the surface folds when it hangs down, and the line around it would show as a black patch.
    bend = ((arms[old][corners] > 0.08) & (arms[old][corners] < 0.92)).any(2).any(1)
    inside = inside | bend
    parts, looks = [], []
    for label, i, bare in (("Body", 0, False), ("Sides", 1, False), ("Front without lines", 0, True), ("Sides without lines", 1, True)):
        tris = corners[((owner == 2) == bool(i)) & (inside == bare)]
        if len(tris):
            use, tris = torch.unique(tris, return_inverse=True)
            parts.append({"name": label, "points": numbers(moved[old[use]]), "normals": numbers(way[old[use]]), "uv": numbers(uv[use]),
                          "joints": numbers(ids[use]), "weights": numbers(strong[use]), "faces": numbers(tris), "material": len(looks)})
            looks.append({"name": label, "picture": i, **({} if bare else {"line": 0.0012}), **({"plain": True} if i else {})})
    pictures, expressions = [png(sheet, "JPEG"), png(small, "JPEG")], {}
    if close is not None:
        view, m = views[0], close["calm"].shape[0]
        smoothed = view.sheet_depth

        def place(x, y):
            px, py = close["x"] + (x + 0.5) * close["side"] / m - 0.5, close["y"] + (y + 0.5) * close["side"] / m - 0.5
            depth = view.look(smoothed[None, None], px, py)[:, 0]
            flat = torch.stack(((px - s[1]) / s[0], (py - s[3]) / s[2]), 1).float()
            return torch.cat((flat, mesh.front(points, faces, flat, depth.float())[:, None]), 1)
        pieces = face.Pieces(place, dev)
        # The left eye of the character is on the right of the picture.
        both = face.eyes(close["calm"], close["shut"])
        for i, part in enumerate(both):
            side = {"blinkRight": (1, 1)} if len(both) == 2 and i == 0 else {"blinkLeft": (1, 1)}
            _, top, _, end = face.box(part)
            lid = [face.curve(close["calm"], part, top, top + 0.55 * (end - top)), face.curve(close["shut"], part, top + 0.3 * (end - top), end)]
            pieces.add(close["shut"], part, side, 0.0045, lid=lid)
        lips = face.mouth(close["calm"], close["wide"])
        if lips is not None:
            line = seam(close["calm"], lips)
            pieces.add(close["wide"], lips, face.MOUTHS, 0.004, line)
        if pieces.count:
            p, spots, tris, morphs, lids = pieces.done()
            head = numpy.zeros((len(p), 4), "uint16")
            head[:, 0] = names.index("head")
            pull = numpy.zeros((len(p), 4), "float32")
            pull[:, 0] = 1
            # They are lit like the face behind them.
            from scipy.spatial import cKDTree
            like = cKDTree(numbers(points)).query(numbers(p + next(iter(morphs.values()))))[1]
            parts.append({"name": "Face", "points": numbers(p), "normals": numbers(normals)[like], "uv": numbers(spots), "joints": head, "weights": pull,
                          "faces": numbers(tris), "material": len(looks), "morphs": {k: numbers(v) for k, v in morphs.items()}})
            pictures.append(png(lids))
            looks.append({"name": "Face", "picture": 2, "alpha": "BLEND"})
            expressions = {k: {k: 1} for k in morphs}
            expressions["blink"] = {k: 1 for k in ("blinkLeft", "blinkRight") if k in morphs}
    say("Writing the file")
    vrm.write(path, name, order, parts, pictures, looks, expressions, springs, touch)
    return {"swings": [s["name"] for s in springs], "match": [round(v.match, 3) for v in views], "corners": len(old), "faces": len(corners), "bones": {k: v.round(3).tolist() for k, v in bones.items()},
            "clear": [round(float((owner == i).float().mean()), 3) for i in range(3)], "sheet": sheet}


def seam(calm, mask):
    """The height of the closed lips inside the part that changes: its darkest row."""
    x0, y0, x1, y1 = face.box(mask)
    a, b = x0 + (x1 - x0) // 4, x1 - (x1 - x0) // 4
    rows = calm[y0:y0 + int((y1 - y0) * 0.7), a:b].amin(-1).mean(1)
    return y0 + int(rows.argmin())
