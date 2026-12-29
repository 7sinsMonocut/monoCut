"""Eyes that close and a mouth that opens: small pieces of a second drawing that unroll in front of the face.

The same face is drawn twice, once with something changed. Where both differ is the piece. It starts rolled up to a line
of no height, so nothing of it is seen, and pulling it moves its corners to their full place.
"""
import numpy
import torch
import torch.nn.functional as F

SIDE = 1024
# Shapes of the mouth: how wide and how high compared with the full "ah".
MOUTHS = {"aa": (1.0, 1.0), "ih": (1.08, 0.34), "ou": (0.52, 0.5), "ee": (1.12, 0.5), "oh": (0.72, 0.82)}


def blur(x, size):
    return F.avg_pool2d(F.pad(x[None, None], (size,) * 4, mode="replicate"), 2 * size + 1, 1)[0, 0]


def grow(x, size):
    return F.max_pool2d(x.float()[None, None], 2 * size + 1, 1, size)[0, 0] > 0.5


def changed(one, two, weak=0.1):
    """Parts of two drawings [n, n, 3] that differ, biggest first: masks."""
    from scipy.ndimage import label
    n = one.shape[0]
    far = blur((one - two).abs().amax(-1), max(1, n // 340))
    marks, count = label(grow(far > weak, n // 100).cpu().numpy())
    marks = torch.from_numpy(marks).to(one.device)
    out = [marks == i for i in range(1, count + 1)]
    return sorted((m for m in out if int(m.sum()) > n * n * 0.0008), key=lambda m: -int(m.sum()))


def box(mask):
    ys, xs = mask.any(1).nonzero()[:, 0], mask.any(0).nonzero()[:, 0]
    return int(xs[0]), int(ys[0]), int(xs[-1]) + 1, int(ys[-1]) + 1


def core(mask):
    """The main part of a mask, without thin arms that reach into the hair."""
    from scipy.ndimage import label
    size = mask.shape[0] // 45
    marks, count = label(~grow(~mask, size).cpu().numpy())
    if not count:
        return mask
    many = numpy.bincount(marks.ravel())
    many[0] = 0
    return mask & grow(torch.from_numpy(marks == many.argmax()).to(mask.device), size)


def eyes(calm, shut):
    """The two parts around the eyes, the one on the left of the picture first."""
    n = calm.shape[0]
    found = [m for m in changed(calm, shut) if 0.25 * n < sum(box(m)[1::2]) / 2 < 0.75 * n]
    found = [core(m) for m in found]
    if len(found) < 2:
        return found
    # Lashes or a lid can be apart from their eye, so everything near one of the two biggest belongs to it.
    a, b = found[:2]
    ca, cb = (sum(box(m)[::2]) / 2 for m in (a, b))
    if abs(ca - cb) < 0.1 * n:
        return [a | b]
    lids = [a, b]
    for m in found[2:]:
        x0, y0, x1, y1 = box(m)
        i = 0 if abs((x0 + x1) / 2 - ca) < abs((x0 + x1) / 2 - cb) else 1
        u0, v0, u1, v1 = box((a, b)[i])
        reach = 0.03 * n
        # Clothes and hair can change a little as well. They are not part of an eye.
        if u0 - reach < (x0 + x1) / 2 < u1 + reach and v0 - reach < (y0 + y1) / 2 < v1 + reach:
            lids[i] = lids[i] | m
    return lids if ca < cb else lids[::-1]


def mouth(calm, wide):
    """The mouth itself, without the chin that sinks with it: a round part about the strongest change."""
    n = calm.shape[0]
    strong = inside(calm, wide)
    if strong is not None:
        x0, y0, x1, y1 = box(strong)
        y, x = torch.meshgrid(torch.arange(n, device=calm.device), torch.arange(n, device=calm.device), indexing="ij")
        a, b = (x1 - x0) * 0.66, (y1 - y0) * 0.6
        return ((x - (x0 + x1) / 2) / a) ** 2 + ((y - (y0 + y1) / 2) / b) ** 2 < 1
    for m in changed(calm, wide):
        x0, y0, x1, y1 = box(m)
        if 0.3 * n < (x0 + x1) / 2 < 0.7 * n and 0.4 * n < (y0 + y1) / 2 < 0.9 * n:
            return m
    return None


def inside(calm, wide):
    """The open mouth without its lines: the biggest filled place that became something else. A moved chin is only a line."""
    from scipy.ndimage import label
    n = calm.shape[0]
    far = blur((calm - wide).abs().amax(-1), max(1, n // 340)) > 0.2
    thick = n // 110
    marks, count = label(~grow(~far, thick).cpu().numpy())
    best = None
    for i in range(1, count + 1):
        m = torch.from_numpy(marks == i).to(calm.device)
        x0, y0, x1, y1 = box(m)
        if 0.3 * n < (x0 + x1) / 2 < 0.7 * n and 0.4 * n < (y0 + y1) / 2 < 0.9 * n and (best is None or m.sum() > best.sum()):
            best = m
    return None if best is None else grow(best, thick)


def curve(picture, mask, top, bottom):
    """The darkest row in each column between two heights, as a smooth arch: a function of x."""
    x0, _, x1, _ = box(mask)
    dark = blur(1 - picture.mean(-1), max(1, picture.shape[0] // 340))
    part = torch.where(mask, dark, 0.0)[int(top):int(bottom), x0:x1].cpu().numpy()
    strong, rows = part.max(0), part.argmax(0) + top
    x = numpy.arange(x0, x1)
    keep = strong > numpy.quantile(strong, 0.35)
    fit = numpy.polyfit(x[keep], rows[keep], 2, w=strong[keep])
    for _ in range(4):
        off = numpy.abs(numpy.polyval(fit, x) - rows)
        good = keep & (off <= max(3, numpy.median(off[keep]) * 1.5))
        if good.sum() < 12:
            break
        fit = numpy.polyfit(x[good], rows[good], 2, w=strong[good])
    return lambda v: ((torch.as_tensor(fit[0]) * v + fit[1]) * v + fit[2]).float()


class Pieces:
    """Collects pieces on one see-through sheet."""

    def __init__(self, place, device):
        """`place(x, y)` gives points in space for pixels of the face drawing."""
        self.place, self.dev = place, device
        self.sheet = torch.zeros((SIDE, SIDE, 4), device=device)
        self.at, self.row = [0, 0], 0
        self.points, self.uv, self.faces, self.pulls, self.count = [], [], [], {}, 0

    def add(self, picture, mask, names, lift, line=None, lid=None):
        """Put the part `mask` of a drawing on the sheet. `names` is {morph: (wide, high)}. It unrolls from `line`.

        `lid` holds two arches instead, the edge of the open and of the closed lid. The edge slides from one to the other.
        """
        n = picture.shape[0]
        soft = max(2, n // 128)
        full = grow(mask, soft * 2)
        alpha = blur(grow(mask, soft).float(), soft) * full
        x0, y0, x1, y1 = box(full)
        w, h = x1 - x0, y1 - y0
        scale = min(1.0, (SIDE - 8) / w, 500 / h)
        tw, th = max(2, int(w * scale)), max(2, int(h * scale))
        if self.at[0] + tw + 4 > SIDE:
            self.at, self.row = [0, self.at[1] + self.row + 4], 0
        if self.at[1] + th > SIDE:
            return False
        part = torch.cat((picture[y0:y1, x0:x1], alpha[y0:y1, x0:x1, None]), -1).permute(2, 0, 1)[None]
        part = F.interpolate(part, (th, tw), mode="bilinear", antialias=True, align_corners=False)[0].permute(1, 2, 0)
        u0, v0 = self.at
        self.sheet[v0:v0 + th, u0:u0 + tw] = part
        self.at[0] += tw + 4
        self.row = max(self.row, th)
        columns, rows = 20, 20
        gy, gx = torch.meshgrid(torch.linspace(0, 1, rows, device=self.dev), torch.linspace(0, 1, columns, device=self.dev), indexing="ij")
        gx, gy = gx.flatten(), gy.flatten()
        start = y0 + soft if line is None else line
        middle = (x0 + x1) / 2


        def lie(wide, high):
            x, y = middle + (x0 + gx * w - middle) * wide, start + (y0 + gy * h - start) * high
            p = self.place(x, y)
            if lid:
                # The lid passes in front of the highest place of its column, so no strand of hair pokes through on its way.
                p[:, 2] = F.max_pool1d(p[:, 2].view(rows, columns).amax(0)[None, None], 3, 1, 1)[0, 0].repeat(rows)
            p[:, 2] += lift
            return p
        if lid:
            x, y = x0 + gx * w, y0 + gy * h
            high, low = (f(x).clamp(y0 + 1, y1 - 1) for f in lid)
            high = torch.minimum(high, low - 1)
            # Everything starts as a line of no height on the edge of the open lid, just inside the head, and grows out of it.
            rest = self.place(x, high)
            rest[:, 2] -= 0.001
            # What lies below the lashes comes to the front last, so the eye stays open until the lid is down.
            rest[:, 2] -= 0.03 * ((y - low) / (0.14 * h) - 0.4).clamp(0, 1)
        else:
            rest = lie(1.0, 0.0)
        ids = torch.arange(rows * columns, device=self.dev).view(rows, columns)
        a, b, c, d = (i.flatten() for i in (ids[:-1, :-1], ids[:-1, 1:], ids[1:, 1:], ids[1:, :-1]))
        self.faces.append(torch.cat((torch.stack((a, d, c), 1), torch.stack((a, c, b), 1))) + self.count)
        self.points.append(rest)
        self.uv.append(torch.stack(((u0 + 0.5 + gx * (tw - 1)) / SIDE, (v0 + 0.5 + gy * (th - 1)) / SIDE), 1))
        for name, (wide, high) in names.items():
            self.pulls.setdefault(name, []).append((self.count, lie(wide, high) - rest))
        self.count += rows * columns
        return True

    def done(self):
        points, faces = torch.cat(self.points), torch.cat(self.faces)
        morphs = {}
        for name, parts in self.pulls.items():
            move = torch.zeros_like(points)
            for start, m in parts:
                move[start:start + len(m)] = m
            morphs[name] = move
        # Colors go on below the see-through part, so no dark rim shows.
        sheet = self.sheet.clone()
        return points, torch.cat(self.uv), faces, morphs, sheet
