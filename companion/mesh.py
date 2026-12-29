"""Tools for surfaces: fewer faces, smooth normals, and which points a flat view sees. Everything runs in batches on `torch`."""
import torch


def triangles(faces):
    """Split faces with four corners in two."""
    return torch.cat((faces[:, [0, 1, 2]], faces[:, [0, 2, 3]]))


def crossed(points, faces):
    """The normal of each face, as long as twice its area."""
    a, b, c = (points[faces[:, i]] for i in range(3))
    return torch.cross(b - a, c - a, dim=-1)


def normals(points, faces):
    n = torch.zeros_like(points)
    flat = crossed(points, faces)
    for i in range(3):
        n.index_add_(0, faces[:, i], flat)
    return n / n.norm(dim=-1, keepdim=True).clamp_min(1e-12)


def edges(faces):
    """Every edge once, lower number first."""
    e = torch.cat((faces[:, [0, 1]], faces[:, [1, 2]], faces[:, [2, 0]])).sort(1).values
    code = torch.unique(e[:, 0] * (int(faces.max()) + 1) + e[:, 1])
    n = int(faces.max()) + 1
    return torch.stack((code // n, code % n), 1)


def smooth(values, faces, times=1, share=0.5):
    """Mix what each corner holds with its neighbors."""
    e = edges(faces)
    many = torch.zeros(len(values), device=values.device).index_add_(0, e.flatten(), torch.ones(e.numel(), device=values.device)).clamp_min(1)
    for _ in range(times):
        total = torch.zeros_like(values).index_add_(0, e[:, 0], values[e[:, 1]]).index_add_(0, e[:, 1], values[e[:, 0]])
        values = values * (1 - share) + share * total / many[:, None]
    return values


def pieces(count, faces):
    """A number for each corner that is the same for everything that hangs together."""
    name = torch.arange(count, device=faces.device)
    while True:
        low = name[faces].min(1).values
        new = name.scatter_reduce(0, faces.flatten(), low.repeat_interleave(3), "amin")
        new = new[new]
        if torch.equal(new, name):
            return name
        name = new


def tidy(points, faces):
    """Leave out corners that no face uses."""
    used, new = torch.unique(faces, return_inverse=True)
    return points[used], new, used


def thin(points, faces, goal, dear=None):
    """Join corners where it changes the shape least (quadric error) until about `goal` faces are left.

    Each round joins many edges at once, chosen so that none of them touches the same faces. `dear` makes corners more expensive.
    """
    p = points.double()
    middle, size = p.mean(0), (p.max(0).values - p.min(0).values).max()
    p, t, dev = (p - middle) / size, faces.clone(), points.device
    flat = crossed(p, t)
    area = flat.norm(dim=-1, keepdim=True)
    n = flat / area.clamp_min(1e-30)
    plane = torch.cat((n, -(n * p[t[:, 0]]).sum(-1, keepdim=True)), -1)
    each = plane[:, :, None] * plane[:, None, :] * area[..., None]
    q = torch.zeros((len(p), 4, 4), dtype=p.dtype, device=dev)
    for i in range(3):
        q.index_add_(0, t[:, i], each)
    if dear is not None:
        q = q * dear.to(p.dtype)[:, None, None]
    # Corners that could not move last time let others go first.
    tired = torch.zeros(len(p), dtype=p.dtype, device=dev)
    luck = torch.Generator(dev).manual_seed(1)
    stuck = 0
    while len(t) > goal and stuck < 40:
        e = edges(t)
        a, b = e[:, 0], e[:, 1]
        both = q[a] + q[b]
        # The best place for the joined corner; close to the middle where the shape does not say.
        half, long = (p[a] + p[b]) / 2, (p[a] - p[b]).norm(dim=-1)
        pull = 1e-3 * both[:, :3, :3].diagonal(dim1=1, dim2=2).sum(-1).clamp_min(1e-14)
        left = both[:, :3, :3] + pull[:, None, None] * torch.eye(3, dtype=p.dtype, device=dev)
        spot = torch.linalg.solve(left, pull[:, None] * half - both[:, :3, 3])
        far = (spot - half).norm(dim=-1) > long
        spot = torch.where(far[:, None], half, spot)
        h = torch.cat((spot, torch.ones_like(spot[:, :1])), 1)
        cost = torch.einsum("ei,eij,ej->e", h, both, h).abs() + 1e-7 * long ** 3
        # A little chance breaks long rows in which each edge waits for the next.
        cost = (cost + 1e-14) * (0.6 + 0.8 * torch.rand(len(e), dtype=p.dtype, device=dev, generator=luck))
        cost = torch.where(torch.maximum(tired[a], tired[b]) > 0.3, torch.inf, cost)
        # An edge goes when nothing near it is cheaper.
        rank = torch.empty_like(a)
        rank[cost.argsort()] = torch.arange(len(e), device=dev)
        high = len(e)
        best = torch.full((len(p),), high, device=dev).scatter_reduce(0, a, rank, "amin").scatter_reduce(0, b, rank, "amin")
        near = best.scatter_reduce(0, a, best[b], "amin").scatter_reduce(0, b, best[a], "amin")
        go = (rank == near[a]) & (rank == near[b])
        go &= rank < max(64, int(high * 0.6))
        pick = torch.nonzero(go)[:, 0]
        pick = pick[rank[pick].argsort()][:max(1, (len(t) - goal) // 2 + 1)]
        # Two corners with more than two shared neighbors would leave a fold.
        spoke = torch.cat((e, e.flip(1)))
        owner = torch.full((len(p),), -1, device=dev)
        owner[a[pick]] = owner[b[pick]] = torch.arange(len(pick), device=dev)
        mine = owner[spoke[:, 0]] >= 0
        rim = owner[spoke[mine, 0]] * len(p) + spoke[mine, 1]
        _, times = torch.unique(rim, return_counts=True)
        shared = torch.zeros(len(pick), dtype=torch.long, device=dev).index_add_(0, torch.unique(rim) // len(p), (times > 1).long())
        fine = shared == 2
        # Faces must not turn over.
        new = p.clone()
        new[a[pick]] = new[b[pick]] = spot[pick]
        home = owner[t]
        whose = home.max(1).values
        inner = ((home == whose[:, None]) & (home >= 0)).sum(1) >= 2
        moved = (whose >= 0) & ~inner
        old, now = crossed(p, t[moved]), crossed(new, t[moved])
        bad = (old * now).sum(-1) <= 0.2 * old.norm(dim=-1) * now.norm(dim=-1)
        fine[whose[moved][bad]] = False
        tired *= 0.7
        tired[a[pick[~fine]]] += 1
        tired[b[pick[~fine]]] += 1
        pick = pick[fine]
        if len(pick) < 8:
            stuck += 1
        else:
            stuck = 0
        keep, gone = a[pick], b[pick]
        p[keep] = spot[pick]
        q[keep] = both[pick]
        to = torch.arange(len(p), device=dev)
        to[gone] = keep
        t = to[t]
        t = t[(t[:, 0] != t[:, 1]) & (t[:, 1] != t[:, 2]) & (t[:, 2] != t[:, 0])]
    p, t, _ = tidy(p, t)
    return (p * size + middle).to(points.dtype), t


def front(points, faces, at, other):
    """How far forward (z) the surface lies at places [n, 2] seen from the front. `other` is used where nothing is hit."""
    low, high = at.amin(0) - 0.01, at.amax(0) + 0.01
    t = points[faces].float()
    near = ((t[..., :2].amax(1) > low) & (t[..., :2].amin(1) < high)).all(1)
    t = t[near]
    a, b, c = t[:, 0], t[:, 1], t[:, 2]
    area = (b[:, 0] - a[:, 0]) * (c[:, 1] - a[:, 1]) - (c[:, 0] - a[:, 0]) * (b[:, 1] - a[:, 1])
    keep = area > 1e-12
    a, b, c, area = a[keep], b[keep], c[keep], area[keep]
    out = other.clone()
    for i in range(0, len(at), 256):
        x, y = at[i:i + 256, None, 0], at[i:i + 256, None, 1]
        u = ((x - a[:, 0]) * (c[:, 1] - a[:, 1]) - (c[:, 0] - a[:, 0]) * (y - a[:, 1])) / area
        v = ((b[:, 0] - a[:, 0]) * (y - a[:, 1]) - (x - a[:, 0]) * (b[:, 1] - a[:, 1])) / area
        z = a[:, 2] + u * (b[:, 2] - a[:, 2]) + v * (c[:, 2] - a[:, 2])
        best = torch.where((u >= -1e-4) & (v >= -1e-4) & (u + v <= 1.0001), z, -torch.inf).amax(1)
        out[i:i + 256] = torch.where(best.isfinite(), best, other[i:i + 256])
    return out
