"""Put a skeleton into a standing character: joints, how much each bone pulls each corner, and the T pose files start from.

Space is in meters: x to the right of the picture (the left of the character), y up, z towards the viewer.
"""
import numpy
import torch
import torch.nn.functional as F

PARENTS = {
    "hips": None, "spine": "hips", "chest": "spine", "upperChest": "chest", "neck": "upperChest", "head": "neck",
    "leftShoulder": "upperChest", "leftUpperArm": "leftShoulder", "leftLowerArm": "leftUpperArm", "leftHand": "leftLowerArm",
    "rightShoulder": "upperChest", "rightUpperArm": "rightShoulder", "rightLowerArm": "rightUpperArm", "rightHand": "rightLowerArm",
    "leftUpperLeg": "hips", "leftLowerLeg": "leftUpperLeg", "leftFoot": "leftLowerLeg", "leftToes": "leftFoot",
    "rightUpperLeg": "hips", "rightLowerLeg": "rightUpperLeg", "rightFoot": "rightLowerLeg", "rightToes": "rightFoot",
}
# The order in which the pose reader names its points.
SEEN = ["nose", "leftEye", "rightEye", "leftEar", "rightEar", "leftShoulder", "rightShoulder", "leftElbow", "rightElbow", "leftWrist", "rightWrist", "leftHip", "rightHip", "leftKnee", "rightKnee", "leftAnkle", "rightAnkle"]


class Space:
    """Which small cubes of space are inside the character."""

    def __init__(self, solid, low, size):
        """`solid` is [x, y, z] of truth values whose first point is at `low`, with `size` meters between points."""
        self.solid, self.low, self.size = solid, torch.as_tensor(low, device=solid.device).float(), float(size)

    def cell(self, place):
        at = ((torch.as_tensor(place, device=self.solid.device).float() - self.low) / self.size).round().long()
        return at.clamp(torch.zeros(3, device=at.device).long(), torch.tensor(self.solid.shape, device=at.device) - 1)

    def depth(self, x, y, near=None, wide=2):
        """The middle, back and front of the body at a point of the picture. Of several parts, the one closest to `near` counts."""
        cx, cy, _ = self.cell([x, y, 0.0]).tolist()
        part = self.solid[max(0, cx - wide):cx + wide + 1, max(0, cy - wide):cy + wide + 1].float().mean((0, 1)) > 0.4
        runs, start = [], None
        for i, v in enumerate(part.tolist() + [False]):
            if v and start is None:
                start = i
            elif not v and start is not None:
                runs.append((start, i - 1))
                start = None
        if not runs:
            return None
        z = [(self.low[2].item() + a * self.size, self.low[2].item() + b * self.size) for a, b in runs]
        back, front = max(z, key=lambda r: r[1] - r[0]) if near is None else min(z, key=lambda r: abs((r[0] + r[1]) / 2 - near) - 0.3 * (r[1] - r[0]))
        return (back + front) / 2, back, front


def skeleton(seen, space):
    """Places of all bones from the 17 points `seen` as {name: (x, y)} in meters."""
    p = {k: numpy.array(v, dtype=float) for k, v in seen.items()}
    mid = lambda a, b, t=0.5: p[a] * (1 - t) + p[b] * t  # noqa: E731
    shoulders, hips, ears = mid("leftShoulder", "rightShoulder"), mid("leftHip", "rightHip"), mid("leftEar", "rightEar")
    ears = numpy.array([shoulders[0] * 0.5 + ears[0] * 0.5, ears[1]])
    flat = {"hips": hips * 0.94 + shoulders * 0.06}
    base = ears * 0.3 + shoulders * 0.7
    for name, t in (("spine", 0.2), ("chest", 0.42), ("upperChest", 0.68)):
        flat[name] = flat["hips"] * (1 - t) + base * t
    flat["neck"], flat["head"] = base, ears * 0.53 + shoulders * 0.47
    for side in ("left", "right"):
        s = p[side + "Shoulder"]
        flat[side + "Shoulder"] = numpy.array([base[0] * 0.78 + s[0] * 0.22, s[1] * 0.6 + base[1] * 0.4])
        flat[side + "UpperArm"], flat[side + "LowerArm"], flat[side + "Hand"] = s, p[side + "Elbow"], p[side + "Wrist"]
        flat[side + "UpperLeg"], flat[side + "LowerLeg"], flat[side + "Foot"] = p[side + "Hip"], p[side + "Knee"], p[side + "Ankle"]
    out, middle = {}, None
    for name, at in flat.items():
        parent = PARENTS[name]
        near = out[parent][2] if parent else None
        found = space.depth(*at, near)
        z = found[0] if found else near if near is not None else 0.0
        if name in ("hips", "spine", "chest", "upperChest"):
            # A cape or long hair makes the back deeper than the body, so the spine stays in one line.
            middle = z if middle is None else 0.65 * middle + 0.35 * z
            z = middle
        out[name] = numpy.array([*at, z])
    for side in ("left", "right"):
        foot = out[side + "Foot"]
        ground = 0.02  # Feet stand at 0.
        front = space.depth(foot[0], 0.4 * foot[1], foot[2])
        out[side + "Toes"] = numpy.array([foot[0], ground, foot[2] + 0.6 * max(0.05, (front[2] if front else foot[2] + 0.12) - foot[2])])
    return {name: out[name] for name in PARENTS}


def ends(bones, space):
    """Where each bone points to: the next joint, or the end of the body."""
    tips = {"hips": "spine", "spine": "chest", "chest": "upperChest", "upperChest": "neck", "neck": "head"}
    for side in ("left", "right"):
        tips.update({side + a: side + b for a, b in (("Shoulder", "UpperArm"), ("UpperArm", "LowerArm"), ("LowerArm", "Hand"), ("UpperLeg", "LowerLeg"), ("LowerLeg", "Foot"), ("Foot", "Toes"))})
    out = {a: bones[b] for a, b in tips.items()}
    top = space.low[1].item() + space.size * space.solid.any(2).any(0).nonzero().max().item()
    out["head"] = numpy.array([bones["head"][0], top - 0.35 * (top - bones["head"][1]), bones["head"][2]])
    for side in ("left", "right"):
        arm = bones[side + "Hand"] - bones[side + "LowerArm"]
        out[side + "Hand"] = bones[side + "Hand"] + arm * 0.45
        out[side + "Toes"] = bones[side + "Toes"] + numpy.array([0, 0, 0.03])
    return out


def reach(space, lines):
    """How far every cube inside the character is from each bone, walking only through the body. Returns cubes and distances."""
    from scipy.sparse import coo_matrix
    from scipy.sparse.csgraph import connected_components, dijkstra
    solid = space.solid
    cells = solid.nonzero()
    ids = torch.full(solid.shape, -1, dtype=torch.long, device=solid.device)
    ids[tuple(cells.T)] = torch.arange(len(cells), device=solid.device)
    wide = F.pad(ids, (1, 1, 1, 1, 1, 1), value=-1)
    a, b, far = [], [], []
    for i in range(27):
        step = torch.tensor([i // 9 - 1, i // 3 % 3 - 1, i % 3 - 1], device=solid.device)
        if i <= 13:
            continue
        other = wide[tuple((cells + 1 + step).T)]
        ok = other >= 0
        a.append(ok.nonzero()[:, 0])
        b.append(other[ok])
        far.append(torch.full((int(ok.sum()),), float(step.float().norm()) * space.size))
    a, b, far = torch.cat(a).cpu().numpy(), torch.cat(b).cpu().numpy(), torch.cat(far).numpy()
    n = len(cells)
    graph = coo_matrix((far, (a, b)), shape=(n, n)).tocsr()
    # Loose parts are tied to the closest cube of the rest, so everything belongs to some bone.
    count, part = connected_components(graph, directed=False)
    if count > 1:
        from scipy.spatial import cKDTree
        spots = cells.cpu().numpy()
        main = numpy.bincount(part).argmax()
        base = numpy.flatnonzero(part == main)
        tree = cKDTree(spots[base])
        rows, columns, more = [], [], []
        for k in range(count):
            if k != main:
                own = numpy.flatnonzero(part == k)
                d, at = tree.query(spots[own])
                rows.append(own[d.argmin()])
                columns.append(base[at[d.argmin()]])
                more.append(max(1.0, d.min()) * space.size)
        graph = graph + coo_matrix((more, (rows, columns)), shape=(n, n)).tocsr()
    out = []
    spots = cells.float()
    for start, end in lines:
        way = torch.linspace(0, 1, 24, device=solid.device)[:, None]
        start, end = (torch.as_tensor(v, device=solid.device).float() for v in (start, end))
        want = (start + (end - start) * way - space.low) / space.size
        near = torch.unique(torch.cdist(want, spots).argmin(1)).cpu().numpy()
        out.append(dijkstra(graph, directed=False, indices=near, min_only=True))
    return cells, torch.from_numpy(numpy.stack(out, 1)).float().to(solid.device)


def pulls(points, space, names, bones, tips):
    """How much each bone moves each corner, [corners, bones], and how far they are from it through the body."""
    cells, far = reach(space, [(bones[n], tips[n]) for n in names])
    ids = torch.full(space.solid.shape, -1, dtype=torch.long, device=points.device)
    ids[tuple(cells.T)] = torch.arange(len(cells), device=points.device)
    at = space.cell(points)
    mine = ids[tuple(at.T)]
    lost = (mine < 0).nonzero()[:, 0]
    if len(lost):
        from scipy.spatial import cKDTree
        tree = cKDTree(cells.cpu().numpy())
        mine[lost] = torch.from_numpy(tree.query(((points[lost] - space.low) / space.size).cpu().numpy())[1]).to(points.device)
    d = far[mine].clamp_min(space.size * 0.5)
    w = (d.min(1, keepdim=True).values / d) ** 4
    return w / w.sum(1, keepdim=True), d


def strongest(w, count=4):
    """The strongest bones of each corner, as files keep them."""
    top, ids = w.topk(min(count, w.shape[1]), 1)
    top = torch.where(top < 0.01, 0.0, top)
    return ids, top / top.sum(1, keepdim=True)


def turn(a, b):
    """The smallest turn that brings direction `a` to direction `b`."""
    a, b = a / numpy.linalg.norm(a), b / numpy.linalg.norm(b)
    v, c = numpy.cross(a, b), float(a @ b)
    k = numpy.array([[0, -v[2], v[1]], [v[2], 0, -v[0]], [-v[1], v[0], 0]])
    return numpy.eye(3) + k + k @ k / (1 + c)


def spread(bones):
    """The T pose: each bone's turn and its new place."""
    turns, places = {}, {}
    for name, parent in PARENTS.items():
        turns[name] = turns[parent] if parent else numpy.eye(3)
        for side, way in (("left", 1.0), ("right", -1.0)):
            for part, tip in (("UpperArm", "LowerArm"), ("LowerArm", "Hand")):
                if name == side + part:
                    turns[name] = turn(bones[side + tip] - bones[name], numpy.array([way, 0, 0]))
        places[name] = bones[name] if not parent else places[parent] + turns[parent] @ (bones[name] - bones[parent])
    return turns, places


def moved(points, w, names, bones, turns, places, straight=False):
    """Points after the turn of the bones. `straight` turns directions, which have no place."""
    t = torch.tensor(numpy.stack([turns[n] for n in names]), device=points.device).float()
    a = torch.tensor(numpy.stack([bones[n] for n in names]), device=points.device).float()
    b = torch.tensor(numpy.stack([places[n] for n in names]), device=points.device).float()
    mix = torch.einsum("vb,bij->vij", w, t)
    out = torch.einsum("vij,vj->vi", mix, points)
    return out if straight else out + w @ (b - torch.einsum("bij,bj->bi", t, a))
