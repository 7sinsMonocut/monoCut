"""Build a solid shape from one picture with TripoSG (MIT, VAST-AI-Research).

The picture is read by DINOv2. A transformer turns noise into 2048 sets of numbers that describe the shape,
and a small decoder answers for any point in space how far inside or outside it is.
Only the layers are written here. Their names follow the published weights.
"""
import json
from pathlib import Path

import numpy
import torch
import torch.nn.functional as F
from torch import nn

SIDE = 1.005  # The shape lives in a cube from -SIDE to SIDE.


class Norm(nn.LayerNorm):
    """Layer norm in full precision."""

    def forward(self, x):
        return F.layer_norm(x.float(), self.normalized_shape, self.weight.float(), self.bias.float(), self.eps).to(x.dtype)


class Root(nn.Module):
    def __init__(self, width):
        super().__init__()
        self.weight = nn.Parameter(torch.ones(width))

    def forward(self, x):
        return (x.float() * torch.rsqrt(x.float().pow(2).mean(-1, keepdim=True) + 1e-6)).to(x.dtype) * self.weight


class Look(nn.Module):
    """Attention, to the same numbers or to `other`."""

    def __init__(self, width, heads, source=None, even=False, tidy=False):
        super().__init__()
        self.heads = heads
        self.to_q = nn.Linear(width, width, bias=False)
        self.to_k = nn.Linear(source or width, width, bias=False)
        self.to_v = nn.Linear(source or width, width, bias=False)
        self.to_out = nn.ModuleList([nn.Linear(width, width)])
        if even:
            self.norm_q, self.norm_k = Root(width // heads), Root(width // heads)
        if tidy:
            self.norm_cross = nn.LayerNorm(source)
        self.even, self.tidy = even, tidy

    def pair(self, other):
        """What the numbers of `other` offer. It stays the same for all questions about one shape."""
        if self.tidy:
            other = self.norm_cross(other)
        k, v = self.split(self.to_k(other), self.to_v(other))
        return (self.norm_k(k) if self.even else k), v

    def split(self, *parts):
        """The weights were trained with the parts side by side before they are shared out to the heads, so the heads cut across them."""
        return [p.transpose(1, 2) for p in torch.cat(parts, -1).unflatten(-1, (self.heads, -1)).chunk(len(parts), -1)]

    def forward(self, x, other=None, pair=None):
        if pair is None and other is None:
            q, k, v = self.split(self.to_q(x), self.to_k(x), self.to_v(x))
            if self.even:
                k = self.norm_k(k)
        else:
            q, (k, v) = self.split(self.to_q(x))[0], pair or self.pair(other)
        if self.even:
            q = self.norm_q(q)
        return self.to_out[0](F.scaled_dot_product_attention(q, k, v).transpose(1, 2).flatten(2))


class Wide(nn.Module):
    def __init__(self, width):
        super().__init__()
        first = nn.Module()
        first.proj = nn.Linear(width, width * 4)
        self.net = nn.ModuleList([first, nn.Identity(), nn.Linear(width * 4, width)])

    def forward(self, x):
        return self.net[2](F.gelu(self.net[0].proj(x)))


class Block(nn.Module):
    def __init__(self, width, heads, own=True, source=None, even=False, tidy=False, skip=False):
        super().__init__()
        if own:
            self.norm1, self.attn1 = Norm(width), Look(width, heads, even=even)
        if source:
            self.norm2, self.attn2 = Norm(width), Look(width, heads, source, even, tidy)
        self.norm3, self.ff = Norm(width), Wide(width)
        if skip:
            self.skip_linear, self.skip_norm = nn.Linear(width * 2, width), Norm(width)
        self.own, self.source, self.skip = own, source, skip

    def forward(self, x, other=None, before=None, pair=None):
        if self.skip:
            x = self.skip_norm(self.skip_linear(torch.cat((before, x), -1)))
        if self.own:
            x = x + self.attn1(self.norm1(x))
        if self.source:
            x = x + self.attn2(self.norm2(x), other, pair)
        return x + self.ff(self.norm3(x))


class Painter(nn.Module):
    """Takes a step from noise towards a shape that fits the picture."""

    def __init__(self, width=2048, heads=16, layers=21, inside=64, source=1024):
        super().__init__()
        self.width, self.half = width, layers // 2
        self.time_proj = nn.Module()
        self.time_proj.linear_1, self.time_proj.linear_2 = nn.Linear(width, width * 4), nn.Linear(width * 4, width)
        self.proj_in, self.proj_out = nn.Linear(inside, width), nn.Linear(width, inside)
        self.blocks = nn.ModuleList(Block(width, heads, source=source, even=True, skip=i > layers // 2) for i in range(layers))
        self.norm_out = nn.LayerNorm(width)

    def pairs(self, picture):
        return [b.attn2.pair(picture) for b in self.blocks]

    def forward(self, x, time, pairs):
        rate = torch.exp(-numpy.log(10000) * torch.arange(self.width // 2, device=x.device).float() / (self.width // 2))
        wave = time * rate
        now = torch.cat((wave.sin(), wave.cos()))[None].to(x.dtype)
        now = self.time_proj.linear_2(F.gelu(self.time_proj.linear_1(now)))
        x = torch.cat((now[:, None].expand(len(x), 1, -1), self.proj_in(x)), 1)
        kept = []
        for i, block in enumerate(self.blocks):
            x = block(x, before=kept.pop() if i > self.half else None, pair=pairs[i])
            if i < self.half:
                kept.append(x)
        return self.proj_out(self.norm_out(x)[:, 1:])


class Solid(nn.Module):
    """Answers how far inside the shape points are. Above zero is inside."""

    def __init__(self, width=1024, heads=8, layers=16, inside=64):
        super().__init__()
        self.post_quant = nn.Linear(inside, width)
        d = self.decoder = nn.Module()
        d.blocks = nn.ModuleList([Block(width, heads) for _ in range(layers)] + [Block(width, heads, own=False, source=width, tidy=True)])
        d.proj_query, d.norm_out, d.proj_out = nn.Linear(51, width), nn.LayerNorm(width), nn.Linear(width, 1)

    def hold(self, numbers):
        x = self.post_quant(numbers)
        for block in self.decoder.blocks[:-1]:
            x = block(x)
        self.pair = self.decoder.blocks[-1].attn2.pair(x)

    def forward(self, points, most=60000):
        d, out = self.decoder, []
        kind = self.post_quant.weight.dtype
        for part in points.float().split(most):
            wave = (part[..., None] * 2.0 ** torch.arange(8, device=part.device)).flatten(-2)
            q = d.proj_query(torch.cat((part, wave.sin(), wave.cos()), -1).to(kind)[None])
            out.append(d.proj_out(d.norm_out(d.blocks[-1](q, pair=self.pair)))[0, :, 0].float())
        return torch.cat(out)


def load(make, path, device, kind):
    from safetensors.torch import load_file
    with torch.device("meta"):
        net = make()
    names = set(net.state_dict())
    weights = {k: v.to(device, kind) for k, v in load_file(path).items() if k in names}
    net.load_state_dict(weights, assign=True)
    return net.eval().requires_grad_(False)


def squared(picture, box):
    """The part `box` of a picture on white, as the model saw its examples: a tenth of free space on each side."""
    from PIL import Image
    x0, y0, x1, y1 = box
    wide, tall = x1 - x0, y1 - y0
    side = round(max(wide, tall) * 1.2)
    out = Image.new("RGB", (side, side), "white")
    out.paste(picture.crop(box), ((side - wide) // 2, (side - tall) // 2))
    return out


def think(folder, picture, device, kind, seed=0, steps=50, power=7.0, tell=lambda part: None):
    """Numbers that describe the shape in a square picture."""
    from PIL import Image
    from transformers import Dinov2Model
    folder = Path(folder)
    small = picture.resize((256, 256), Image.BICUBIC).crop((16, 16, 240, 240))
    pixels = (torch.from_numpy(numpy.asarray(small, dtype="float32")) / 255 - torch.tensor([0.485, 0.456, 0.406])) / torch.tensor([0.229, 0.224, 0.225])
    eye = Dinov2Model.from_pretrained(folder / "image_encoder_dinov2", dtype=kind, local_files_only=True).to(device)
    with torch.inference_mode():
        seen = eye(pixels.permute(2, 0, 1)[None].to(device, kind)).last_hidden_state
    del eye
    net = load(Painter, folder / "transformer" / "diffusion_pytorch_model.safetensors", device, kind)
    with torch.inference_mode():
        pairs = net.pairs(torch.cat((torch.zeros_like(seen), seen)))
        x = torch.randn((1, 2048, 64), generator=torch.Generator("cpu").manual_seed(seed)).to(device)
        for i in range(steps):
            free, led = net(x.to(kind).expand(2, -1, -1), 1000 * (1 - i / steps), pairs).float().chunk(2)
            x = x + (free + power * (led - free)) / steps
            tell((i + 1) / steps)
    del net, pairs
    if device == "cuda":
        torch.cuda.empty_cache()
    return x


def grid(ask, device, first=128, last=512):
    """The answers on a grid. It is refined only near the surface, so 512 steps cost little more than 128."""
    n = first
    line = torch.linspace(-SIDE, SIDE, n, device=device)
    values = ask(torch.stack(torch.meshgrid(line, line, line, indexing="ij"), -1).view(-1, 3)).view(n, n, n)
    while n < last:
        # Every value next to a change of sign, one step further out.
        inside = (values > 0).to(torch.float32)[None, None]
        edge = F.max_pool3d(inside, 3, 1, 1) - (1 - F.max_pool3d(1 - inside, 3, 1, 1))
        n *= 2
        # Corner points of the finer grid do not fall on the old ones, so the near ones are all asked again.
        size = (n, n, n)
        values = F.interpolate(values[None, None], size, mode="trilinear", align_corners=True)[0, 0]
        near = torch.nonzero(F.interpolate(F.max_pool3d(edge, 3, 1, 1), size, mode="nearest")[0, 0] > 0)
        values[near[:, 0], near[:, 1], near[:, 2]] = ask(near.float() * (2 * SIDE / (n - 1)) - SIDE)
    return values


def skin(values):
    """A closed surface of four-cornered faces around the inside of a grid (surface nets): corners and faces."""
    v = values
    n = v.shape[0]
    solid = v > 0
    # A cell is crossed when its eight corners disagree. Its point is the middle of the crossings on its edges.
    corners = [(i, j, k) for i in (0, 1) for j in (0, 1) for k in (0, 1)]

    def at(t, c):
        return t[c[0]:n - 1 + c[0], c[1]:n - 1 + c[1], c[2]:n - 1 + c[2]]
    count = sum(at(solid, c).to(torch.uint8) for c in corners)
    cells = torch.nonzero((count > 0) & (count < 8))
    ids = torch.full((n - 1,) * 3, -1, dtype=torch.int32, device=v.device)
    ids[cells[:, 0], cells[:, 1], cells[:, 2]] = torch.arange(len(cells), dtype=torch.int32, device=v.device)
    total = torch.zeros((len(cells), 3), device=v.device)
    hits = torch.zeros((len(cells), 1), device=v.device)
    for a in corners:
        for axis in range(3):
            if a[axis]:
                continue
            step = torch.zeros(3, dtype=torch.long, device=v.device)
            step[axis] = 1
            p = cells + torch.tensor(a, device=v.device)
            q = p + step
            va, vb = v[p[:, 0], p[:, 1], p[:, 2]], v[q[:, 0], q[:, 1], q[:, 2]]
            cross = (va > 0) != (vb > 0)
            way = torch.where(cross, va / (va - vb + 1e-12 * (va == vb)), 0.0)
            total += torch.where(cross[:, None], p.float() + way[:, None] * step, 0.0)
            hits += cross[:, None]
    points = total / hits
    faces = []
    for axis in range(3):
        one, two = (axis + 1) % 3, (axis + 2) % 3
        low = [slice(1, n - 1)] * 3
        low[axis] = slice(0, n - 1)
        high = list(low)
        high[axis] = slice(1, n)
        a, b = solid[tuple(low)], solid[tuple(high)]
        found = torch.nonzero(a != b)
        start = torch.ones(3, dtype=torch.long, device=v.device)
        start[axis] = 0
        p = found + start
        out = a[found[:, 0], found[:, 1], found[:, 2]]

        def cell(i, j):
            q = p.clone()
            q[:, one] -= i
            q[:, two] -= j
            return ids[q[:, 0], q[:, 1], q[:, 2]]
        ring = torch.stack((cell(1, 1), cell(0, 1), cell(0, 0), cell(1, 0)), 1)
        faces.append(torch.where(out[:, None], ring, ring.flip(1)))
    return points * (2 * SIDE / (n - 1)) - SIDE, torch.cat(faces).long()


def build(folder, picture, device, kind, seed=0, steps=50, fine=512, tell=lambda part: None):
    """Corners and four-cornered faces of the character in a square picture, and the values of the grid."""
    numbers = think(folder, picture, device, kind, seed, steps, tell=lambda p: tell(p * 0.8))
    with torch.inference_mode():
        net = load(Solid, Path(folder) / "vae" / "diffusion_pytorch_model.safetensors", device, kind)
        net.hold(numbers.to(kind))
        values = grid(net, device, last=fine)
        tell(0.95)
        points, faces = skin(values)
    return points.float().cpu().numpy(), faces.cpu().numpy(), values.half().cpu().numpy()
