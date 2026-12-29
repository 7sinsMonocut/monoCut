"""Hair, coats and skirts that swing: finds what hangs loosely, and gives it chains of small bones.

Cloth is loose where the way to the leg through the body is much longer than the straight way, or where it is far from the leg.
Hair is what has the color of the top of the head and hangs together with it.
"""
import math

import torch

import mesh

ROUND = 8  # Chains around the body at most.
STEPS = 3  # Bones in a chain.


def ramp(x, low, high):
    t = ((x - low) / (high - low)).clamp(0, 1)
    return t * t * (3 - 2 * t)


def apart(points, start, end):
    """How far points are from a line."""
    a, b = (torch.as_tensor(v, device=points.device).float() for v in (start, end))
    way = b - a
    t = ((points - a) @ way / (way @ way)).clamp(0, 1)
    return (points - a - t[:, None] * way).norm(dim=1)


def slim(points, w, through, names, bones, tips, tall):
    """An arm moves only what lies within its own thickness. Hair and a coat that hang beside it stay with the body."""
    w = w.clone()
    trunk = [names.index(b) for b in ("spine", "chest", "upperChest")]
    heights = torch.tensor([float(bones[b][1] + tips[b][1]) / 2 for b in ("spine", "chest", "upperChest")], device=points.device)
    rest = [i for i, n in enumerate(names) if not any(n.endswith(part) for part in ("Shoulder", "UpperArm", "LowerArm", "Hand"))]
    body = through[:, rest].amin(1)
    for side in ("left", "right"):
        arm = [names.index(side + part) for part in ("UpperArm", "LowerArm", "Hand")]
        far = torch.stack([apart(points, bones[side + part], tips[side + part]) for part in ("UpperArm", "LowerArm")], 1).amin(1)
        a, b = (torch.as_tensor(bones[side + part], device=points.device).float() for part in ("UpperArm", "Hand"))
        along = ((points - a) @ (b - a)) / ((b - a) @ (b - a))
        # What is much closer to the arm than to the body is surely sleeve. It shows how thick the arm is.
        sure = ramp(body / through[:, arm].amin(1), 1.8, 2.6)
        clear = (sure > 0.99) & (along > 0.2) & (along < 0.9)
        thick = float(far[clear].quantile(0.8)) if int(clear.sum()) > 100 else 0.035 * tall
        thick = min(max(thick, 0.022 * tall), 0.07 * tall)
        keep = 1 - ramp(far, 1.1 * thick, 1.5 * thick)
        # The hand has its own shape, and nothing is tied to it.
        keep = torch.maximum(torch.maximum(keep, sure), ramp(along, 0.9, 1.0))[:, None]
        lost = (w[:, arm] * (1 - keep)).sum(1, keepdim=True)
        w[:, arm] = w[:, arm] * keep
        near = 1 / ((points[:, 1:2] - heights).abs() + 0.02 * tall) ** 2
        w[:, trunk] = w[:, trunk] + lost * near / near.sum(1, keepdim=True)
    return w


def cloth(points, faces, w, far, names, bones, tips, tall):
    """How loose each corner of a coat or skirt is, and how thick a leg is."""
    legs = [side + part for side in ("left", "right") for part in ("UpperLeg", "LowerLeg")]
    straight = torch.stack([apart(points, bones[b], tips[b]) for b in legs], 1).amin(1)
    through = far[:, [names.index(b) for b in legs]].amin(1)
    detour = through / straight.clamp_min(0.02 * tall)
    low = points[:, 1] < bones["leftUpperLeg"][1]
    calm = low & (detour < 1.25) & (straight < 0.08 * tall)
    thick = float(straight[calm].quantile(0.6)) if int(calm.sum()) > 200 else 0.045 * tall
    thick = min(max(thick, 0.025 * tall), 0.06 * tall)
    loose = torch.maximum(ramp(straight, thick * 1.7, thick * 2.6), ramp(detour, 1.7, 2.6) * ramp(straight, thick * 0.8, thick * 1.2))
    # It begins below the hips, and hands or feet are never cloth.
    top = 0.5 * float(bones["hips"][1] + bones["leftUpperLeg"][1])
    loose = loose * ramp(top - points[:, 1], -0.01 * tall, 0.06 * tall)
    # Both layers of the cloth are equally loose.
    from scipy.spatial import cKDTree
    limbs = [side + part for side in ("left", "right") for part in ("UpperArm", "LowerArm", "Hand", "Foot", "Toes")]
    pulled = ramp(w[:, [names.index(b) for b in limbs]].sum(1), 0.1, 0.3)
    # A hand that touches the coat pulls on all of it, so what is held has to be close to the limb as well.
    close = torch.stack([apart(points, bones[b], [2 * t - a for a, t in zip(bones[b], tips[b])] if b.endswith("Hand") else tips[b]) for b in limbs], 1).amin(1)
    held = 1 - pulled * (1 - ramp(close, 0.045 * tall, 0.065 * tall))
    ankle = max(float(bones["leftFoot"][1]), float(bones["rightFoot"][1]))
    held = held * (1 - pulled * (points[:, 1] < ankle + 0.01 * tall))
    mine = ((straight > thick * 1.5) & (points[:, 1] < top) & (held > 0.5)).nonzero()[:, 0]
    if len(mine) > 50:
        p = points[mine].cpu().numpy()
        far, at = cKDTree(p).query(p, k=min(24, len(p)), distance_upper_bound=0.03 * tall, workers=-1)
        value = torch.cat((loose[mine], torch.zeros(1, device=loose.device)))[torch.from_numpy(at).to(loose.device)]
        loose[mine] = value.amax(1)
    loose = loose * held
    return mesh.smooth(loose[:, None], faces, 5, 0.5)[:, 0], thick


def hair(points, faces, normals, colors, bones, tips, tall):
    """How loose each corner of the hair is."""
    head, neck = bones["head"], bones["neck"]
    top = float(tips["head"][1])
    crown = (points[:, 1] > 0.3 * head[1] + 0.7 * top) & (normals[:, 1] > 0.3)
    if int(crown.sum()) < 20:
        return torch.zeros(len(points), device=points.device)
    color = colors[crown].median(0).values
    alike = 1 - ramp((colors - color).norm(dim=1), 0.16, 0.34)
    # The front of the neck and chest is skin or clothes, whatever its color.
    middle = (points[:, 0] - neck[0]).abs() < 0.045 * tall
    alike = torch.where(middle & (points[:, 2] > neck[2]) & (points[:, 1] < head[1] + 0.02 * tall), 0.0, alike)
    alike = mesh.smooth(alike[:, None], faces, 3, 0.5)[:, 0]
    mine = alike > 0.5
    part = mesh.pieces(len(points), faces[mine[faces].all(1)])
    share = torch.zeros(len(points), device=points.device).index_add_(0, part, (crown & mine).float())
    alike = torch.where(share[part] > 5, alike, 0.0)
    side = (points[:, [0, 2]] - torch.tensor([head[0], head[2]], device=points.device).float()).norm(dim=1)
    loose = alike * ramp(head[1] + 0.045 * tall - points[:, 1], 0.0, 0.06 * tall) * (side < 0.3 * tall)
    return mesh.smooth(loose[:, None], faces, 4, 0.5)[:, 0]


def chains(points, loose, middle, name, least):
    """Chains of joints down the loose part, one for each direction in which something hangs. Returns [(places, direction)]."""
    angle = torch.atan2(points[:, 0] - middle[0], points[:, 2] - middle[1])
    out, sides = [], []
    for k in range(ROUND):
        way = 2 * math.pi * k / ROUND
        off = (angle - way + math.pi) % (2 * math.pi) - math.pi
        mine = (off.abs() < math.pi / ROUND) & (loose > 0.4)
        if int(mine.sum()) < 12:
            continue
        p = points[mine]
        sides.append((k, way, p, float(p[:, 1].quantile(0.98)), float(p[:, 1].quantile(0.03))))
    # A skirt or coat hangs from one height all around, also where its upper part lies close to the body.
    whole = max((high for *_, high, _ in sides), default=0.0) if name == "cloth" else 0.0
    for k, way, p, own, low in sides:
        high = max(own, whole)
        if high - low < least:
            continue
        spots = []
        for i in range(STEPS + 1):
            y = high + (low - high) * i / STEPS
            near = torch.exp(-((p[:, 1] - min(y, own)) / (0.15 * (high - low))) ** 2)[:, None]
            x, z = ((p[:, [0, 2]] * near).sum(0) / near.sum()).tolist()
            spots.append([x, y, z])
        out.append((spots, way, f"{name}{k}"))
    return out, angle


def share(points, loose, found, angle):
    """How much each bone of the chains moves each corner, [corners, chains * STEPS]. Rows add up to `loose`."""
    side = torch.stack([(1 - ((angle - way + math.pi) % (2 * math.pi) - math.pi).abs() / (2 * math.pi / ROUND)).clamp_min(0) + 1e-6 for _, way, _ in found], 1)
    side = side / side.sum(1, keepdim=True)
    out = []
    for i, (spots, _, _) in enumerate(found):
        high, low = spots[0][1], spots[-1][1]
        at = ((high - points[:, 1]) / (high - low) * STEPS - 0.5).clamp(0, STEPS - 1)
        first = at.floor().long().clamp(max=STEPS - 1)
        part = ramp(at - first, 0.0, 1.0)
        w = torch.zeros((len(points), STEPS), device=points.device)
        w.scatter_(1, first[:, None], (1 - part)[:, None])
        w.scatter_add_(1, (first + 1).clamp(max=STEPS - 1)[:, None], part[:, None])
        out.append(w * side[:, i:i + 1])
    return torch.cat(out, 1) * loose[:, None]


def layers(points, w, loose, tall):
    """The inside and the outside of cloth lie close together, so they have to move as one: near corners share their pulls."""
    from scipy.spatial import cKDTree
    mine = (loose > 0.2).nonzero()[:, 0]
    if len(mine) < 50:
        return w
    p = points[mine].cpu().numpy()
    far, at = cKDTree(p).query(p, k=min(48, len(p)), workers=-1)
    near = torch.exp(-(torch.from_numpy(far).to(w.device).float() / (0.018 * tall)) ** 2)
    near = near / near.sum(1, keepdim=True)
    new = torch.zeros((len(mine), w.shape[1]), device=w.device)
    at = torch.from_numpy(at).to(w.device)
    for i in range(at.shape[1]):
        new += near[:, i:i + 1] * w[mine[at[:, i]]]
    # Where the cloth begins, the change comes in slowly.
    part = ramp(loose[mine], 0.2, 0.5)[:, None]
    out = w.clone()
    out[mine] = w[mine] * (1 - part) + new * part
    return out


def hang(points, faces, normals, colors, w, far, names, bones, tips, tall):
    """Returns the new pulls, more bones as (name, parent name, place), springs with names of bones, and colliders."""
    more, springs, touch, columns = [], [], [], []
    skirt, thick = cloth(points, faces, w, far, names, bones, tips, tall)
    locks = hair(points, faces, normals, colors, bones, tips, tall)
    skirt = skirt * (1 - locks)
    hips = [(bones["leftUpperLeg"][i] + bones["rightUpperLeg"][i]) / 2 for i in (0, 2)]
    for loose, middle, name, parent, how in (
        (skirt, hips, "cloth", "hips", {"stiffness": 1.0, "drag": 0.45, "gravity": 0.12, "radius": 0.008 * tall}),
        (locks, [bones["head"][0], bones["head"][2]], "hair", "head", {"stiffness": 1.4, "drag": 0.4, "gravity": 0.08, "radius": 0.006 * tall}),
    ):
        found, angle = chains(points, loose, middle, name, (0.07 if name == "cloth" else 0.045) * tall)
        if not found:
            continue
        columns.append((share(points, loose, found, angle), loose))
        for spots, _, label in found:
            chain = [f"{label}_{i}" for i in range(STEPS + 1)]
            more += [(chain[i], parent if not i else chain[i - 1], spots[i]) for i in range(STEPS + 1)]
            springs.append({"name": label, "joints": chain, **how})
    if not more:
        return w, [], [], []
    kept = torch.ones(len(points), device=points.device)
    for _, loose in columns:
        kept = kept * (1 - loose)
    # The tip of each chain moves nothing.
    parts = [w * kept[:, None]]
    for pull, _ in columns:
        pull = pull.view(len(points), -1, STEPS)
        parts.append(torch.cat((pull, torch.zeros_like(pull[..., :1])), 2).flatten(1))
    w = layers(points, torch.cat(parts, 1), skirt, tall)

    def capsule(bone, radius, short=1.0):
        way = [float(b - a) * short for a, b in zip(bones[bone], tips[bone])]
        touch.append((bone, {"capsule": {"offset": [0, 0, 0], "radius": round(radius, 4), "tail": [round(v, 4) for v in way]}}))
    for side in ("left", "right"):
        capsule(side + "UpperLeg", thick * 0.95)
        capsule(side + "LowerLeg", thick * 0.75)
    capsule("upperChest", 0.04 * tall)
    capsule("neck", 0.02 * tall)
    return w / w.sum(1, keepdim=True).clamp_min(1e-6), more, springs, touch
