"""The networks that change a voice: what is said (ContentVec), how high it is (RMVPE), and a voice that says it again (RVC).

Written for monoCut to read the files of these projects. Their layout is that of VITS by Jaehyeon Kim (MIT), RVC by the RVC-Project
(MIT) and RMVPE by Dream-High (Apache-2.0). Only numbers are read from a voice file, never code.
"""
import math

import torch
import torch.nn.functional as F
from torch import nn

SPEECH = 16000  # Samples a second for listening.
HOP = 160       # 100 steps a second.
# How a voice becomes sound again: (rates, kernels) for the two generations of files.
SHAPES = {
    ("v1", 32000): ([10, 4, 2, 2, 2], [16, 16, 4, 4, 4]), ("v1", 40000): ([10, 10, 2, 2], [16, 16, 4, 4]), ("v1", 48000): ([10, 6, 2, 2, 2], [16, 16, 4, 4, 4]),
    ("v2", 32000): ([10, 8, 2, 2], [20, 16, 4, 4]), ("v2", 40000): ([10, 10, 2, 2], [16, 16, 4, 4]), ("v2", 48000): ([12, 10, 2, 2], [24, 20, 4, 4]),
}
KERNELS, SPREADS = (3, 7, 11), (1, 3, 5)


def joined(state):
    """Files keep some weights as a direction and a length. Here they are one again."""
    out = {}
    for name, value in state.items():
        if not torch.is_tensor(value):
            continue
        if name.endswith("weight_g"):
            continue
        if name.endswith("weight_v"):
            v, g = value.float(), state[name[:-1] + "g"].float()
            out[name[:-2]] = v * (g / v.norm(dim=(1, 2), keepdim=True))
        else:
            out[name] = value.float() if value.is_floating_point() else value
    return out


class Norm(nn.Module):
    def __init__(self, size):
        super().__init__()
        self.gamma, self.beta = nn.Parameter(torch.ones(size)), nn.Parameter(torch.zeros(size))

    def forward(self, x):
        return F.layer_norm(x.transpose(1, 2), self.gamma.shape, self.gamma, self.beta, 1e-5).transpose(1, 2)


class Attention(nn.Module):
    """Looks at the whole passage, and knows how far away its close neighbors are."""

    def __init__(self, size, heads, near=10):
        super().__init__()
        self.heads, self.near = heads, near
        for name in "qkvo":
            setattr(self, "conv_" + name, nn.Conv1d(size, size, 1))
        self.emb_rel_k = nn.Parameter(torch.zeros(1, 2 * near + 1, size // heads))
        self.emb_rel_v = nn.Parameter(torch.zeros(1, 2 * near + 1, size // heads))

    def forward(self, x):
        b, c, t = x.shape
        q, k, v = (getattr(self, "conv_" + n)(x).view(b, self.heads, c // self.heads, t).transpose(2, 3) for n in "qkv")
        q = q / math.sqrt(c // self.heads)
        score = q @ k.transpose(2, 3)
        # Only places up to `near` steps away have a number of their own.
        here = torch.arange(t, device=x.device)[:, None]
        to = here + torch.arange(-self.near, self.near + 1, device=x.device)
        real = (to >= 0) & (to < t)
        spot = to.clamp(0, t - 1).expand(b, self.heads, t, -1)
        score = score.scatter_add(3, spot, (q @ self.emb_rel_k[0].T) * real)
        share = score.softmax(-1)
        out = share @ v + (share.gather(3, spot) * real) @ self.emb_rel_v[0]
        return self.conv_o(out.transpose(2, 3).reshape(b, c, t))


class Forward(nn.Module):
    def __init__(self, size, wide, kernel):
        super().__init__()
        self.conv_1, self.conv_2 = nn.Conv1d(size, wide, kernel, padding=kernel // 2), nn.Conv1d(wide, size, kernel, padding=kernel // 2)

    def forward(self, x):
        return self.conv_2(self.conv_1(x).relu())


class Layers(nn.Module):
    def __init__(self, size, wide, heads, count, kernel):
        super().__init__()
        self.attn_layers = nn.ModuleList(Attention(size, heads) for _ in range(count))
        self.norm_layers_1 = nn.ModuleList(Norm(size) for _ in range(count))
        self.ffn_layers = nn.ModuleList(Forward(size, wide, kernel) for _ in range(count))
        self.norm_layers_2 = nn.ModuleList(Norm(size) for _ in range(count))

    def forward(self, x):
        for a, n, f, m in zip(self.attn_layers, self.norm_layers_1, self.ffn_layers, self.norm_layers_2):
            x = n(x + a(x))
            x = m(x + f(x))
        return x


class Words(nn.Module):
    """From what is said and how high to a plan of the sound."""

    def __init__(self, heard, size, wide, heads, count, kernel, pitched):
        super().__init__()
        self.size = size
        self.emb_phone = nn.Linear(heard, size)
        if pitched:
            self.emb_pitch = nn.Embedding(256, size)
        self.encoder = Layers(size, wide, heads, count, kernel)
        self.proj = nn.Conv1d(size, 2 * size, 1)

    def forward(self, heard, pitch):
        x = self.emb_phone(heard)
        if pitch is not None:
            x = x + self.emb_pitch(pitch)
        x = F.leaky_relu(x * math.sqrt(self.size), 0.1)
        return self.proj(self.encoder(x.transpose(1, 2))).chunk(2, 1)


class Gates(nn.Module):
    def __init__(self, size, who, kernel=5, count=3):
        super().__init__()
        self.size = size
        self.in_layers = nn.ModuleList(nn.Conv1d(size, 2 * size, kernel, padding=kernel // 2) for _ in range(count))
        self.res_skip_layers = nn.ModuleList(nn.Conv1d(size, 2 * size if i + 1 < count else size, 1) for i in range(count))
        self.cond_layer = nn.Conv1d(who, 2 * size * count, 1)

    def forward(self, x, g):
        out = 0
        for one, two, who in zip(self.in_layers, self.res_skip_layers, self.cond_layer(g).split(2 * self.size, 1)):
            a, b = (one(x) + who).chunk(2, 1)
            y = two(a.tanh() * b.sigmoid())
            if y.shape[1] > self.size:
                more, y = y.chunk(2, 1)
                x = x + more
            out = out + y
        return out


class Coupling(nn.Module):
    def __init__(self, size, who):
        super().__init__()
        self.pre, self.post = nn.Conv1d(size // 2, size, 1), nn.Conv1d(size, size // 2, 1)
        self.enc = Gates(size, who)

    def forward(self, x, g, back):
        a, b = x.chunk(2, 1)
        m = self.post(self.enc(self.pre(a), g))
        return torch.cat((a, b - m if back else b + m), 1)


class Flow(nn.Module):
    """Takes a voice out of a sound, or puts one in."""

    def __init__(self, size, who):
        super().__init__()
        # Files count the turns between the steps as well.
        self.flows = nn.ModuleList(Coupling(size, who) if i % 2 == 0 else nn.Identity() for i in range(8))

    def forward(self, x, g, back=True):
        for part in reversed(self.flows) if back else self.flows:
            x = part(x, g, back) if isinstance(part, Coupling) else x.flip(1)
        return x


class Block(nn.Module):
    def __init__(self, size, kernel):
        super().__init__()
        self.convs1 = nn.ModuleList(nn.Conv1d(size, size, kernel, dilation=d, padding=(kernel - 1) * d // 2) for d in SPREADS)
        self.convs2 = nn.ModuleList(nn.Conv1d(size, size, kernel, padding=kernel // 2) for _ in SPREADS)

    def forward(self, x):
        for a, b in zip(self.convs1, self.convs2):
            x = x + b(F.leaky_relu(a(F.leaky_relu(x, 0.1)), 0.1))
        return x


class Hum(nn.Module):
    def __init__(self):
        super().__init__()
        self.l_linear = nn.Linear(1, 1)

    def forward(self, x):
        return self.l_linear(x[..., None])[..., 0].tanh()


class Mouth(nn.Module):
    """Turns the plan into sound. A hum with the wanted pitch leads it."""

    def __init__(self, size, first, rates, kernels, who, rate, pitched):
        super().__init__()
        self.rate, self.hop = rate, math.prod(rates)
        self.conv_pre = nn.Conv1d(size, first, 7, padding=3)
        self.cond = nn.Conv1d(who, first, 1)
        self.ups, self.resblocks, hums = nn.ModuleList(), nn.ModuleList(), nn.ModuleList()
        for i, (r, k) in enumerate(zip(rates, kernels)):
            wide = first >> (i + 1)
            self.ups.append(nn.ConvTranspose1d(2 * wide, wide, k, r, padding=(k - r) // 2))
            self.resblocks.extend(Block(wide, kernel) for kernel in KERNELS)
            step = math.prod(rates[i + 1:])
            hums.append(nn.Conv1d(1, wide, 2 * step, step, padding=step // 2) if step > 1 else nn.Conv1d(1, wide, 1))
        if pitched:
            self.m_source, self.noise_convs = Hum(), hums
        self.conv_post = nn.Conv1d(first >> len(rates), 1, 7, padding=3, bias=False)

    def forward(self, x, pitch, g):
        x = self.conv_pre(x) + self.cond(g)
        if pitch is not None:
            high = pitch.repeat_interleave(self.hop, 1)
            sung = (high > 0).float()
            hum = (torch.cumsum(high.double() / self.rate, 1) % 1 * 2 * math.pi).sin().float() * sung
            hum = self.m_source(hum + torch.randn_like(hum) * (0.03 * sung + 0.1 / 3 * (1 - sung)))[:, None]
        for i, up in enumerate(self.ups):
            x = up(F.leaky_relu(x, 0.1))
            if pitch is not None:
                x = x + self.noise_convs[i](hum)
            x = sum(b(x) for b in self.resblocks[3 * i:3 * i + 3]) / 3
        return self.conv_post(F.leaky_relu(x)).tanh()[:, 0]


class Voice(nn.Module):
    def __init__(self, state, version, rate):
        super().__init__()
        rates, kernels = SHAPES[version, rate]
        heard, size = state["enc_p.emb_phone.weight"].shape[1], state["enc_p.emb_phone.weight"].shape[0]
        people, who = state["emb_g.weight"].shape
        wide = state["enc_p.encoder.ffn_layers.0.conv_1.weight"].shape
        count = 1 + max(int(k.split(".")[3]) for k in state if k.startswith("enc_p.encoder.ffn_layers."))
        self.pitched = "enc_p.emb_pitch.weight" in state
        self.version, self.rate, self.heard, self.people = version, rate, heard, people
        self.enc_p = Words(heard, size, wide[0], 2, count, wide[2], self.pitched)
        self.flow = Flow(size, who)
        self.dec = Mouth(size, state["dec.conv_pre.weight"].shape[0], rates, kernels, who, rate, self.pitched)
        self.emb_g = nn.Embedding(people, who)
        self.load_state_dict(state)

    def forward(self, heard, pitch, who=0, loose=0.66666):
        """`heard` [1, steps, size] and `pitch` in Hz [1, steps], 0 where nothing is sung. Returns samples."""
        g = self.emb_g(torch.tensor([min(who, self.people - 1)], device=heard.device))[..., None]
        middle, spread = self.enc_p(heard, coarse(pitch) if self.pitched else None)
        plan = middle + spread.exp() * torch.randn_like(middle) * loose
        return self.dec(self.flow(plan, g), pitch if self.pitched else None, g)


def coarse(pitch):
    """The pitch as one of 255 steps, as the voices were taught."""
    mel = 1127 * (1 + pitch / 700).log()
    low, high = 1127 * math.log(1 + 50 / 700), 1127 * math.log(1 + 1100 / 700)
    return torch.where(mel > 0, (mel - low) * 254 / (high - low) + 1, mel).clamp(1, 255).round().long()


def opened(path):
    """The numbers of a voice file, its generation and sample rate. Files that hold anything but numbers and plain lists are refused."""
    try:
        saved = torch.load(path, map_location="cpu", weights_only=True)
    except Exception as error:
        raise ValueError("This is not a voice file, or it holds more than plain numbers, so it is not opened.") from error
    state = saved.get("weight") or saved.get("model") if isinstance(saved, dict) else None
    if not isinstance(state, dict) or "enc_p.emb_phone.weight" not in state or "emb_g.weight" not in state:
        raise ValueError("This file is not a finished RVC voice. Those end with .pth and have 50 to 80 MB. Files that begin with D_ or G_ are from the middle of learning.")
    state = joined(state)
    version = "v1" if state["enc_p.emb_phone.weight"].shape[1] == 256 else "v2"
    kernels = [state[f"dec.ups.{i}.weight"].shape[2] for i in range(5) if f"dec.ups.{i}.weight" in state]
    fits = [rate for (v, rate), (_, k) in SHAPES.items() if k == kernels and v == version]
    if not fits:
        raise ValueError("This voice was made with settings that are not known here.")
    # Two rates share their kernels in the first generation. The file says which one it is, or else its hum does.
    said = str(saved.get("sr", "")) + " " + str((saved.get("config") or [""])[-1])
    rate = next((r for r in fits if str(r) in said or f"{r // 1000}k" in said), None)
    if rate is None:
        step = state.get("dec.noise_convs.0.weight")
        rate = next((r for r in fits if step is not None and step.shape[2] == 2 * math.prod(SHAPES[version, r][0][1:])), fits[0])
    return {k: v for k, v in state.items() if not k.startswith("enc_q.")}, version, rate


def keep(state, version, rate, path):
    """Save a voice as plain numbers, in a file that cannot hold anything else."""
    from safetensors.torch import save_file
    save_file({k: (v.half() if v.is_floating_point() else v).contiguous() for k, v in state.items()}, str(path), {"version": version, "rate": str(rate)})


def voice(path):
    if str(path).endswith(".safetensors"):
        from safetensors import safe_open
        with safe_open(str(path), "pt") as file:
            about = file.metadata()
            return Voice({k: file.get_tensor(k).float() for k in file.keys()}, about["version"], int(about["rate"])).eval()
    return Voice(*opened(path)).eval()


# --- The height of a voice -------------------------------------------------------------------------------------------------------


class Pair(nn.Module):
    def __init__(self, a, b):
        super().__init__()
        self.conv = nn.Sequential(nn.Conv2d(a, b, 3, padding=1, bias=False), nn.BatchNorm2d(b), nn.ReLU(), nn.Conv2d(b, b, 3, padding=1, bias=False), nn.BatchNorm2d(b), nn.ReLU())
        if a != b:
            self.shortcut = nn.Conv2d(a, b, 1)

    def forward(self, x):
        return self.conv(x) + (self.shortcut(x) if hasattr(self, "shortcut") else x)


class Down(nn.Module):
    def __init__(self, a, b):
        super().__init__()
        self.conv = nn.ModuleList(Pair(a if i == 0 else b, b) for i in range(4))

    def forward(self, x):
        for part in self.conv:
            x = part(x)
        return x


class Up(nn.Module):
    def __init__(self, a, b):
        super().__init__()
        self.conv1 = nn.Sequential(nn.ConvTranspose2d(a, b, 3, 2, padding=1, output_padding=1, bias=False), nn.BatchNorm2d(b), nn.ReLU())
        self.conv2 = nn.ModuleList(Pair(2 * b if i == 0 else b, b) for i in range(4))

    def forward(self, x, side):
        x = torch.cat((self.conv1(x), side), 1)
        for part in self.conv2:
            x = part(x)
        return x


class Listener(nn.Module):
    """RMVPE: how high a voice is, also with music around it."""

    def __init__(self):
        super().__init__()
        part = nn.Module
        self.unet = part()
        self.unet.encoder, self.unet.intermediate, self.unet.decoder = part(), part(), part()
        wide = [16, 32, 64, 128, 256]
        self.unet.encoder.bn = nn.BatchNorm2d(1)
        self.unet.encoder.layers = nn.ModuleList(Down(a, b) for a, b in zip([1, *wide], wide))
        self.unet.intermediate.layers = nn.ModuleList(Down(256 if i == 0 else 512, 512) for i in range(4))
        self.unet.decoder.layers = nn.ModuleList(Up(2 * b, b) for b in reversed(wide))
        self.cnn = nn.Conv2d(16, 3, 3, padding=1)
        gru = part()
        gru.gru = nn.GRU(3 * 128, 256, batch_first=True, bidirectional=True)
        self.fc = nn.ModuleList([gru, nn.Linear(512, 360)])

    def forward(self, sound, sure=0.03):
        """Hz for each hundredth of a second of the 16 kHz `sound` [samples], 0 where there is no voice."""
        from torchaudio.functional import melscale_fbanks
        dev = sound.device
        shape = torch.stft(sound[None], 1024, HOP, 1024, torch.hann_window(1024, device=dev), center=True, pad_mode="reflect", return_complex=True).abs()
        bank = melscale_fbanks(513, 30, 8000, 128, SPEECH, "slaney", "htk").to(dev)
        mel = (shape.transpose(1, 2) @ bank).clamp_min(1e-5).log()
        steps = mel.shape[1]
        x = F.pad(mel, (0, 0, 0, -steps % 32))[:, None].to(self.cnn.weight.dtype)
        x, sides = self.unet.encoder.bn(x), []
        for part in self.unet.encoder.layers:
            x = part(x)
            sides.append(x)
            x = F.avg_pool2d(x, 2)
        for part in self.unet.intermediate.layers:
            x = part(x)
        for part, side in zip(self.unet.decoder.layers, reversed(sides)):
            x = part(x, side)
        x = self.cnn(x).transpose(1, 2).flatten(2)
        there = self.fc[1](self.fc[0].gru(x)[0]).sigmoid()[0, :steps].float()
        # The place of the peak between its neighbors, in steps of 20 cents.
        best, at = there.max(1)
        near = (at[:, None] + torch.arange(-4, 5, device=dev))
        real = (near >= 0) & (near < 360)
        weight = there.gather(1, near.clamp(0, 359)) * real
        cents = (weight * (near * 20 + 1997.3794084376191)).sum(1) / weight.sum(1).clamp_min(1e-9)
        return torch.where(best > sure, 10 * 2 ** (cents / 1200), 0.0)


def listener(path):
    model = Listener()
    model.load_state_dict(torch.load(path, map_location="cpu", weights_only=True))
    return model.eval()


class Ear(nn.Module):
    """ContentVec: what is said, without who says it."""

    def __init__(self, folder):
        super().__init__()
        from transformers import HubertConfig, HubertModel
        state = torch.load(folder / "pytorch_model.bin", map_location="cpu", weights_only=True)
        self.net = HubertModel(HubertConfig.from_json_file(folder / "config.json"))
        self.final_proj = nn.Linear(768, 256)
        self.final_proj.load_state_dict({k: state.pop("final_proj." + k).float() for k in ("weight", "bias")})
        self.net.load_state_dict({k: v.float() for k, v in state.items()})

    def forward(self, sound, version):
        """[1, steps, size] with 50 steps a second."""
        got = self.net(sound[None], output_hidden_states=version == "v1")
        return self.final_proj(got.hidden_states[9]) if version == "v1" else got.last_hidden_state
