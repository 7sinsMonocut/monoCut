"""Color a shape from a drawing of its front and one of its back, and lay the colors out as one picture.

What a drawing shows clearly is taken from it directly. Everything else (sides, hidden parts, and the ink lines around the outside)
takes the color of the closest clear places that face a similar way.
"""
import numpy
import torch
import torch.nn.functional as F

SHEET = (3072, 2048)
HALF = 1024  # Room for each view, and for the face.
SMALL = (2048, 1024)


def ink(picture, size):
    """Which pixels belong to a drawn line: thin, and darker than what lies on both sides of it."""
    light = picture.mean(-1)[None, None]
    wide = 2 * size + 1
    closed = -F.max_pool2d(-F.max_pool2d(light, wide, 1, size), wide, 1, size)
    return F.max_pool2d((closed - light > 0.07).float(), 3, 1, 1)[0, 0] > 0


class View:
    """A flat look at the character from the front (`way` 1) or the back (-1), and how it lies on a drawing."""

    def __init__(self, picture, mask, way, values, low, size, flip=False):
        """`picture` [h, w, 3] from 0 to 1, `mask` [h, w] of truth values, `values` the answers of the shape above zero inside."""
        dev = values.device
        self.way, self.dev, self.low, self.size = way, dev, low, size
        self.picture, self.mask = picture.flip(1) if flip else picture, mask.flip(1) if flip else mask
        order = values.flip(2) if way > 0 else values
        inside = order > 0
        self.hit = inside.any(2)
        first = inside.float().argmax(2)
        here = order.gather(2, first[..., None])[..., 0]
        before = order.gather(2, (first - 1).clamp_min(0)[..., None])[..., 0]
        part = first - 1 + (before / (before - here)).nan_to_num(0).clamp(0, 1)
        depth = (values.shape[2] - 1 - part if way > 0 else part) * size + low[2]
        self.depth = torch.where(self.hit, depth, torch.nan)
        self.fit()

    def fit(self):
        """Scale and place the drawing so that its outline covers the outline of the shape."""
        xs, ys = self.hit.any(1).nonzero()[:, 0], self.hit.any(0).nonzero()[:, 0]
        mx, my = self.mask.any(0).nonzero()[:, 0], self.mask.any(1).nonzero()[:, 0]
        x0, x1, y0, y1 = (float(v) * self.size + self.low[k] for v, k in ((xs[0], 0), (xs[-1], 0), (ys[0], 1), (ys[-1], 1)))
        sx, sy = float(mx[-1] - mx[0]) / (x1 - x0), float(my[-1] - my[0]) / (y1 - y0)
        spot = numpy.array([sx, float(mx[0]) - sx * x0, -sy, float(my[-1]) + sy * y0])
        n = self.hit.nonzero()[::7].float()
        gx, gy = n[:, 0] * self.size + self.low[0], n[:, 1] * self.size + self.low[1]
        free = (~self.hit).nonzero()[::7].float()
        ox, oy = free[:, 0] * self.size + self.low[0], free[:, 1] * self.size + self.low[1]
        soft = self.mask.float()[None, None]

        def score(s):
            a, b = (self.look(soft, s[0] * u + s[1], s[2] * v + s[3])[:, 0] for u, v in ((gx, gy), (ox, oy)))
            return float(a.sum() / (len(a) + b.sum()))
        best, step = score(spot), numpy.array([0.02 * sx, 8, 0.02 * sy, 8])
        middle = numpy.array([(x0 + x1) / 2, (y0 + y1) / 2])
        for _ in range(6):
            for i in range(4):
                for d in (-1, 1):
                    while True:
                        new = spot.copy()
                        new[i] += d * step[i]
                        if i in (0, 2):
                            new[i + 1] -= d * step[i] * middle[i // 2]
                        s = score(new)
                        if s <= best:
                            break
                        best, spot = s, new
            step /= 2
        self.spot, self.match = spot, best

    def look(self, sheet, x, y):
        """Values of [1, c, h, w] at pixels, as [n, c]."""
        h, w = sheet.shape[-2:]
        at = torch.stack(((x + 0.5) / w * 2 - 1, (y + 0.5) / h * 2 - 1), -1)[None, None]
        return F.grid_sample(sheet, at.to(sheet.dtype), mode="bilinear", padding_mode="border", align_corners=False)[0, :, 0].T

    def pixel(self, points):
        s = self.spot
        return points[:, 0] * s[0] + s[1], points[:, 1] * s[2] + s[3]

    def clear(self, line=5, close=None):
        """Which pixels show a surface that faces us, away from outlines. Also their places in space and directions.

        `close` (x, y, side) is the square of the face, where the drawing is followed up to the very edges: an eye half behind hair needs its lashes.
        """
        h, w = self.mask.shape
        y, x = torch.meshgrid(torch.arange(h, device=self.dev).float(), torch.arange(w, device=self.dev).float(), indexing="ij")
        s = self.spot
        gx, gy = ((x - s[1]) / s[0] - self.low[0]) / self.size, ((y - s[3]) / s[2] - self.low[1]) / self.size
        n = self.depth.shape[0]
        at = torch.stack((gy / (self.depth.shape[1] - 1) * 2 - 1, gx / (n - 1) * 2 - 1), -1)[None]
        filled = torch.where(self.hit, self.depth, 0.0)[None, None]
        known = F.grid_sample(self.hit.float()[None, None], at, align_corners=True)[0, 0]
        depth = F.grid_sample(filled, at, align_corners=True)[0, 0]
        # Steps in depth: another part of the body begins there.
        big = torch.where(known > 0.999, depth, torch.nan)
        high = F.max_pool2d(big.nan_to_num(-9)[None, None], 3, 1, 1)[0, 0]
        low = -F.max_pool2d((-big).nan_to_num(-9)[None, None], 3, 1, 1)[0, 0]
        pixel = 1 / abs(s[0])
        flat = (known > 0.999) & (high - low < 2 * pixel * 3.0) & self.mask
        good = -F.max_pool2d(-(flat.float())[None, None], 2 * line + 1, 1, line)[0, 0] > 0
        if close is not None:
            fx, fy, side = close
            inner = (x > fx + 0.1 * side) & (x < fx + 0.9 * side) & (y > fy + 0.3 * side) & (y < fy + 0.75 * side)
            good = good | (inner & (-F.max_pool2d(-(flat.float())[None, None], 3, 1, 1)[0, 0] > 0))
        # A corner beside a step in depth belongs to one of its two sides. Only the outline around everything stays out.
        reach = 2 * max(2, line // 2 if close is None else round(close[2] / 90)) + 1
        solid = known > 0.999
        own = -F.max_pool2d(-(solid & self.mask).float()[None, None], 2 * line + 1, 1, line)[0, 0] > 0
        if close is not None:
            own = own | (inner & solid & self.mask)
        top = F.max_pool2d(torch.where(solid, depth, -9.0)[None, None], reach, 1, reach // 2)[0, 0]
        end = -F.max_pool2d(torch.where(solid, -depth, -9.0)[None, None], reach, 1, reach // 2)[0, 0]
        self.range = [torch.where(own, a, torch.full_like(a, b)) for a, b in ((end, 99.0), (top, -99.0))]
        self.good, self.sheet_depth, self.own = good, depth, own
        place = torch.stack(((x - s[1]) / s[0], (y - s[3]) / s[2], depth), -1)
        dx = (depth.roll(-3, 1) - depth.roll(3, 1)) / (6 / s[0])
        dy = (depth.roll(-3, 0) - depth.roll(3, 0)) / (6 / s[2])
        face = torch.stack((-dx, -dy, torch.ones_like(dx)), -1) * self.way
        return place, face / face.norm(dim=-1, keepdim=True)

    def sees(self, points, normals, near):
        """Corners that this view shows clearly."""
        x, y = self.pixel(points)
        good = self.look(self.good.float()[None, None], x, y)[:, 0] > 0.99
        depth = self.look(self.sheet_depth[None, None], x, y)[:, 0]
        clear = good & ((points[:, 2] - depth).abs() < near) & (normals[:, 2] * self.way > 0.2)
        px, py = x.round().long().clamp(0, self.mask.shape[1] - 1), y.round().long().clamp(0, self.mask.shape[0] - 1)
        low, high = (v[py, px] for v in self.range)
        beside = torch.minimum((points[:, 2] - low).abs(), (points[:, 2] - high).abs()) < near / 2
        return clear | (beside & (low < 99) & (normals[:, 2] * self.way > 0.1))


    def shown(self, points, normals, faces, near):
        """How much of each face is really seen in this view, from 0 to 1, and how far it turns to us. On the outline it counts as hidden."""
        k = 5
        spots = torch.tensor([[i, j, k - 1 - i - j] for i in range(k) for j in range(k - i)], device=self.dev).float() / (k - 1) * 0.94 + 0.02
        place = torch.einsum("kc,tcd->tkd", spots, points[faces])
        x, y = self.pixel(place.reshape(-1, 3))
        front = self.look(torch.stack((self.sheet_depth, self.own.float()))[None], x, y)
        ahead = (place[..., 2].reshape(-1) - front[:, 0]) * self.way > -near
        corner = points[faces]
        way = torch.linalg.cross(corner[:, 1] - corner[:, 0], corner[:, 2] - corner[:, 0])
        turned = way[:, 2] * self.way / way.norm(dim=1).clamp_min(1e-12)
        return (ahead & (front[:, 1] > 0.5)).view(len(faces), -1).float().mean(1), turned


def woven(axes, bits):
    """One number for whole numbers in several directions, so that close numbers are close places."""
    code = torch.zeros_like(axes[0])
    for i in range(bits):
        for k, a in enumerate(axes):
            code |= ((a >> i) & 1) << (i * len(axes) + k)
    return code


def sheet(points, normals, faces, front, back, face=None, tall=1.6, apart=None):
    """Lay out the colors. `face` may hold (picture [n, n, 3], x, y, side): a sharper drawing of a square part of the front.

    Corners with different numbers in `apart` do not lend each other colors, so a hand leaves no skin on the coat beside it.
    Returns two pictures [h, w, 3], new corners as numbers of old ones, faces, the place of each corner on its picture, and the
    owner of each face: 0 front, 1 back, 2 for the second picture. That one has a small square for every two faces and must not be
    shown in smaller copies, because its squares would run into each other.
    """
    dev = points.device
    clouds, colors = [], []
    lean = 0.05 * tall / 1.6
    for view in (front, back):
        place, way = view.clear(max(3, round(view.mask.shape[0] * 0.003)), face[1:] if face is not None and view is front else None)
        # Lines stay where they were drawn. Only plain colors are lent to other places.
        pick = view.good & ~ink(view.picture, max(3, round(view.mask.shape[0] * 0.004)))
        pick[1::2] = pick[:, 1::2] = False
        clouds.append(torch.cat((place[pick], way[pick] * lean), 1))
        colors.append(view.picture[pick])
    out = torch.full((SHEET[1], SHEET[0], 3), 0.5, device=dev)
    small = torch.full((SMALL[1], SMALL[0], 3), 0.5, device=dev)
    near = 0.012 * tall / 1.6
    corner = [v.sees(points, normals, near) for v in (front, back)]
    owner = torch.full((len(faces),), 2, device=dev)
    for i in (1, 0):
        owner[corner[i][faces].all(1)] = i
    if face is not None:
        # The face is drawn exactly as seen, also where a strand of hair hangs before an eye.
        fx, fy, side = face[1:]
        x, y = front.pixel(points)
        x, y = ((v[faces].mean(1) - f) / side for v, f in ((x, fx), (y, fy)))
        seen, turned = front.shown(points, normals, faces, near / 3)
        # Around the eyes even steep places are taken, elsewhere they would only show a stretched drawing from the side.
        middle = (x > 0.2) & (x < 0.8) & (y > 0.3) & (y < 0.66)
        owner[(x > 0.04) & (x < 0.96) & (y > 0.02) & (y < 0.75) & (seen > 0.35) & (turned > torch.where(middle, 0.15, 0.42))] = 0
        # What a strand hides keeps the color around it, not the color of the strand.
        owner[middle & (owner == 0) & (seen < 0.1)] = 2
    uv = torch.zeros((len(faces), 3, 2), device=dev)
    for i, view in enumerate((front, back)):
        ys, xs = view.mask.any(1).nonzero()[:, 0], view.mask.any(0).nonzero()[:, 0]
        x0, y0, x1, y1 = int(xs[0]) - 4, int(ys[0]) - 4, int(xs[-1]) + 5, int(ys[-1]) + 5
        scale = min(1.0, HALF / (x1 - x0), SHEET[1] / (y1 - y0))
        wide, high = int((x1 - x0) * scale), int((y1 - y0) * scale)
        gy, gx = torch.meshgrid(torch.arange(high, device=dev).float(), torch.arange(wide, device=dev).float(), indexing="ij")
        flat = view.look(view.picture.permute(2, 0, 1)[None], (gx.flatten() + 0.5) / scale + x0 - 0.5, (gy.flatten() + 0.5) / scale + y0 - 0.5)
        out[:high, i * HALF:i * HALF + wide] = flat.view(high, wide, 3)
        x, y = view.pixel(points)
        u = ((x + 0.5 - x0) * scale + i * HALF) / SHEET[0]
        v = (y + 0.5 - y0) * scale / SHEET[1]
        mine = owner == i
        uv[mine] = torch.stack((u, v), -1)[faces[mine]]
        if i == 0 and face is not None:
            picture, fx, fy, side = face
            n = picture.shape[0]
            inner = (x > fx + 4) & (x < fx + side - 4) & (y > fy + 4) & (y < fy + side - 4)
            close = mine & inner[faces].all(1)
            # Its own edge fades into the big drawing, so no border shows.
            gy, gx = torch.meshgrid(torch.arange(n, device=dev).float(), torch.arange(n, device=dev).float(), indexing="ij")
            under = view.look(view.picture.permute(2, 0, 1)[None], fx + (gx.flatten() + 0.5) * side / n - 0.5, fy + (gy.flatten() + 0.5) * side / n - 0.5).view(n, n, 3)
            rim = torch.stack((gx, gy, n - 1 - gx, n - 1 - gy)).min(0).values
            soft = ((rim - n * 0.02) / (n * 0.08)).clamp(0, 1)[..., None]
            out[:n, 2 * HALF:2 * HALF + n] = picture * soft + under * (1 - soft)
            spot = torch.stack((((x + 0.5 - fx) * n / side + 2 * HALF) / SHEET[0], (y + 0.5 - fy) * n / side / SHEET[1]), -1)
            uv[close] = spot[faces[close]]
    rest = (owner == 2).nonzero()[:, 0]
    if len(rest):
        s = 64
        while (SMALL[0] // s) * (SMALL[1] // s) * 2 < len(rest):
            s -= 1
        cells = torch.stack(torch.meshgrid(torch.arange(SMALL[0] // s, device=dev) * s, torch.arange(SMALL[1] // s, device=dev) * s, indexing="xy"), -1).view(-1, 2)
        # Neighbors on the character are neighbors on the picture. At the edge of a face a little of the next square is seen.
        cells = cells[woven((cells[:, 0] // s, cells[:, 1] // s), 11).argsort()]
        middle = points[faces[rest]].mean(1)
        steps = ((middle - middle.amin(0)) / (middle.amax(0) - middle.amin(0)).max().clamp_min(1e-9) * 1023).long()
        rest = rest[woven((steps[:, 0], steps[:, 1], steps[:, 2]), 10).argsort()]
        cell, second = cells[torch.arange(len(rest), device=dev) // 2], torch.arange(len(rest), device=dev) % 2 == 1
        a, b = 1.0, s - 3.0
        one = torch.tensor([[a, a], [b, a], [a, b]], device=dev)
        two = torch.tensor([[s - a, s - a], [s - b, s - a], [s - a, s - b]], device=dev)
        spots = torch.where(second[:, None, None], two, one)
        uv[rest] = (spots + cell[:, None]) / torch.tensor(SMALL, device=dev).float()
        gy, gx = torch.meshgrid(torch.arange(s, device=dev).float() + 0.5, torch.arange(s, device=dev).float() + 0.5, indexing="ij")
        from scipy.spatial import cKDTree
        cloud, color = torch.cat(clouds), torch.cat(colors)
        if apart is not None:
            _, at = cKDTree(points.cpu().numpy()).query(cloud[:, :3].cpu().numpy(), workers=-1)
            cloud = torch.cat((cloud, apart[torch.from_numpy(at).to(dev)] * tall / 4), 1)
        tree = cKDTree(cloud.cpu().numpy())
        for flip in (False, True):
            use = (second == flip).nonzero()[:, 0]
            if not len(use):
                continue
            px, py = (s - gx, s - gy) if flip else (gx, gy)
            u, v = (px - a) / (b - a), (py - a) / (b - a)
            here = (px + py <= s + 0.01).flatten()
            weight = torch.stack((1 - u - v, u, v), -1).view(-1, 3)[here]
            weight = weight.clamp_min(0)
            weight = weight / weight.sum(1, keepdim=True)
            t = faces[rest[use]]
            place = torch.einsum("kc,tcd->tkd", weight, points[t]).reshape(-1, 3)
            way = torch.einsum("kc,tcd->tkd", weight, normals[t]).reshape(-1, 3)
            # A ledge that looks up or down, such as the lower end of a strand, takes the color of the strand and not of what is below it.
            ledge = ((way[:, 1:2].abs() / way.norm(dim=1, keepdim=True).clamp_min(1e-9) - 0.5) / 0.3).clamp(0, 1)
            place = place - way * ledge * 0.012 * tall / 1.6
            way = way * torch.cat((torch.ones_like(ledge), 1 - ledge, torch.ones_like(ledge)), 1)
            ask = [place, way * lean] + ([] if apart is None else [torch.einsum("kc,tcd->tkd", weight, apart[t]).reshape(-1, apart.shape[1]) * tall / 4])
            ask = torch.cat(ask, 1).cpu().numpy()
            far, at = tree.query(ask, k=12, workers=-1)
            w = torch.from_numpy(1 / (far + 0.004) ** 2).float().to(dev)
            found = (color[torch.from_numpy(at).to(dev)] * (w / w.sum(1, keepdim=True))[..., None]).sum(1)
            tx = (cell[use][:, None, 0] + gx.flatten()[here].long()).flatten()
            ty = (cell[use][:, None, 1] + gy.flatten()[here].long()).flatten()
            small[ty, tx] = found
    # Corners are split where their neighbors lie elsewhere on the sheet.
    key = torch.cat((faces.reshape(-1, 1).double(), (uv.view(-1, 2) * 16384).round().double(), (owner == 2).repeat_interleave(3)[:, None].double()), 1)
    _, new = torch.unique(key, dim=0, return_inverse=True)
    count = int(new.max()) + 1
    old = torch.zeros(count, dtype=torch.long, device=dev).scatter_(0, new, faces.flatten())
    spots = torch.zeros((count, 2), device=dev)
    spots[new] = uv.view(-1, 2)
    return out, small, old, new.view(-1, 3), spots, owner
