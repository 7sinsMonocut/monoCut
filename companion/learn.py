"""Learn a voice from a recording of some minutes, so other recordings can be said again with it.

It goes on from the studio voices: the voice net practices to rebuild short parts of the recording while a second net judges what
sounds made up. The way of learning is that of VITS and RVC (both MIT). Runs inside the environment, see `revoice.py`.
"""
import math

import torch
import torch.nn.functional as F
from torch import nn

import voicenet
from progress import tell

RATE, HOP, WIDE = 48000, 480, 2048
LONG = 400    # Hundredths of a second that are understood at once,
SHORT = 36    # and how many of them become sound in each step.


class Posterior(nn.Module):
    """The plan of a sound that is already there."""

    def __init__(self, size=192, who=256):
        super().__init__()
        self.pre = nn.Conv1d(WIDE // 2 + 1, size, 1)
        self.enc = voicenet.Gates(size, who, 5, 16)
        self.proj = nn.Conv1d(size, 2 * size, 1)

    def forward(self, shape, g):
        middle, spread = self.proj(self.enc(self.pre(shape), g)).chunk(2, 1)
        return middle + torch.randn_like(middle) * spread.exp(), spread


class Ears(nn.Module):
    """One judge. `every` looks at each so-manieth sample, 1 at all of them."""

    def __init__(self, every):
        super().__init__()
        self.every = every
        if every == 1:
            plan = [(1, 16, 15, 1, 1), (16, 64, 41, 4, 4), (64, 256, 41, 4, 16), (256, 1024, 41, 4, 64), (1024, 1024, 41, 4, 256), (1024, 1024, 5, 1, 1)]
            self.convs = nn.ModuleList(nn.Conv1d(a, b, k, s, k // 2, groups=g) for a, b, k, s, g in plan)
            self.conv_post = nn.Conv1d(1024, 1, 3, padding=1)
        else:
            sizes = [1, 32, 128, 512, 1024, 1024]
            self.convs = nn.ModuleList(nn.Conv2d(a, b, (5, 1), (3 if i < 4 else 1, 1), (2, 0)) for i, (a, b) in enumerate(zip(sizes, sizes[1:])))
            self.conv_post = nn.Conv2d(1024, 1, (3, 1), padding=(1, 0))

    def forward(self, x):
        if self.every > 1:
            x = F.pad(x, (0, -x.shape[2] % self.every), "reflect")
            x = x.view(x.shape[0], 1, -1, self.every)
        steps = []
        for conv in self.convs:
            x = F.leaky_relu(conv(x), 0.1)
            steps.append(x)
        x = self.conv_post(x)
        return x.flatten(1), [*steps, x]


class Judges(nn.Module):
    def __init__(self):
        super().__init__()
        self.discriminators = nn.ModuleList(Ears(n) for n in (1, 2, 3, 5, 7, 11, 17, 23, 37))

    def forward(self, x):
        return [judge(x) for judge in self.discriminators]


def normed(model, names):
    """Practice changes direction and length of a weight apart from each other, as in the files this goes on from."""
    from torch.nn.utils.parametrizations import weight_norm
    for name in names:
        weight_norm(model.get_submodule(name))


def shape(sound):
    """Loudness of all pitches over time, [batch, bands, steps], one step for each hundredth of a second."""
    edge = (WIDE - HOP) // 2
    sound = F.pad(sound[:, None], (edge, edge), "reflect")[:, 0]
    return (torch.stft(sound, WIDE, HOP, WIDE, torch.hann_window(WIDE, device=sound.device), center=False, return_complex=True).abs().pow(2) + 1e-6).sqrt()


def heard(sound, folder, pitch, device, say):
    """What is said and how high it is for all of a 48 kHz recording: ([steps, 768], [steps])."""
    from torchaudio.functional import resample
    low = resample(sound, RATE, voicenet.SPEECH)
    steps = len(low) // 320 * 2
    low = low[:steps * 160]
    around = F.pad(low, (16000, 16000)).to(device)
    ear, listener = voicenet.Ear(folder).to(device).eval(), voicenet.listener(pitch).to(device)
    said, high = [], []
    with torch.inference_mode():
        for a in range(0, steps, 2000):
            say(a / steps)
            b = min(steps, a + 2000)
            part = around[a * 160:(b + 200) * 160]
            said.append(ear(F.pad(part, (40, 40)), "v2")[0, 50:50 + (b - a) // 2].repeat_interleave(2, 0).cpu())
            high.append(listener(part)[100:100 + b - a].cpu())
    return torch.cat(said), torch.cat(high)


def plain(voice):
    """The numbers of a voice as they are kept, without the part that only learning needs."""
    out = {k: v for k, v in voice.state_dict().items() if ".parametrizations." not in k}
    out.update({name + ".weight": part.weight for name, part in voice.named_modules() if hasattr(part, "parametrizations")})
    return {k: v.detach().clone().cpu() for k, v in out.items() if not k.startswith("enc_q.")}


def learn(sound, want, device, keep=lambda state, usual: None):
    """`sound` is 48 kHz, one side. Returns the numbers of the new voice and its usual height in Hz. `keep` gets them now and then."""
    from pathlib import Path
    from torchaudio.functional import highpass_biquad, melscale_fbanks
    sound = highpass_biquad(sound, RATE, 48.0)
    level = F.avg_pool1d(sound.pow(2)[None, None], HOP * 4, HOP, HOP * 2, count_include_pad=False)[0, 0].sqrt()
    loud = level > max(1e-3, 0.12 * float(level.quantile(0.9)))
    sound = sound * (0.1 / float(level[loud[:len(level)]].pow(2).mean().sqrt()))
    sound = sound / max(1.0, float(sound.abs().max()) / 0.95)
    said, high = heard(sound, Path(want["ear"]), want["pitch"], device, lambda share: tell("Listening to the recording", 0.05 * share))
    steps = min(len(said), len(high), len(sound) // HOP)
    loud = loud[:steps].float()
    # Only parts in which somebody speaks most of the time.
    busy = F.avg_pool1d(loud[None, None], LONG, 1)[0, 0]
    starts = (busy > 0.45).nonzero()[:, 0]
    if len(starts) < 1000 or float(loud.sum()) < 4000:
        raise ValueError("There is too little speech in this recording. Use at least one minute, better ten.")
    sung = high[(high > 0) & (loud[:len(high)] > 0)] if len(high) == steps else high[:steps][high[:steps] > 0]
    usual = float(sung.median())
    sound, said, high = sound[:steps * HOP].to(device), said[:steps].to(device), high[:steps].to(device)

    raw = torch.load(want["weights"], map_location="cpu", weights_only=True)["model"]
    state = voicenet.joined(raw)
    # Practice begins with a studio voice of about the same height.
    first = min(want["voices"], key=lambda v: abs(math.log(v["high"] / usual)))["who"]
    state["emb_g.weight"] = state["emb_g.weight"][first:first + 1].clone()
    voice = voicenet.Voice({k: v for k, v in state.items() if not k.startswith("enc_q.")}, "v2", RATE)
    voice.enc_q = Posterior()
    voice.enc_q.load_state_dict({k[6:]: v for k, v in state.items() if k.startswith("enc_q.")})
    normed(voice, [k[:-9] for k in raw if k.endswith("weight_g")])
    raw = torch.load(want["judge"], map_location="cpu", weights_only=True)["model"]
    judges = Judges()
    judges.load_state_dict(voicenet.joined(raw))
    normed(judges, [k[:-9] for k in raw if k.endswith("weight_g")])
    voice.to(device).train()
    judges.to(device).train()
    rules = {"lr": 1e-4, "betas": (0.8, 0.99), "eps": 1e-9, "fused": device == "cuda"}
    # Every round has the same sizes, so the card can look for its fastest way once.
    torch.backends.cudnn.benchmark = True
    makes, judge = torch.optim.AdamW(voice.parameters(), **rules), torch.optim.AdamW(judges.parameters(), **rules)
    bank = melscale_fbanks(WIDE // 2 + 1, 0, RATE / 2, 128, RATE, "slaney", "slaney").T.to(device)
    mel = lambda x: (bank @ shape(x)).clamp_min(1e-5).log()  # noqa: E731
    half = torch.autocast(device, torch.bfloat16, enabled=device == "cuda")
    rounds, notes = want["rounds"], []
    slow = torch.optim.lr_scheduler.ExponentialLR(makes, 0.1 ** (1 / rounds)), torch.optim.lr_scheduler.ExponentialLR(judge, 0.1 ** (1 / rounds))
    dice = torch.Generator().manual_seed(3)
    # Eight parts at once take 5.3 GB. Small cards get four.
    many = 4 if device == "cuda" and torch.cuda.mem_get_info()[0] < 6 * 1024**3 else 8
    for i in range(rounds):
        at = starts[torch.randint(len(starts), (many,), generator=dice)].tolist()
        y = torch.stack([sound[a * HOP:(a + LONG) * HOP] for a in at])
        x, h = torch.stack([said[a:a + LONG] for a in at]), torch.stack([high[a:a + LONG] for a in at])
        g = voice.emb_g.weight[:1].expand(many, -1)[..., None]
        seen = shape(y)
        with half:
            plan, wide = voice.enc_q(seen, g)
            middle, spread = voice.enc_p(x, voicenet.coarse(h))
            through = voice.flow(plan, g, back=False)
            cut = torch.randint(LONG - SHORT, (many,), generator=dice).tolist()
            made = voice.dec(torch.stack([p[:, c:c + SHORT] for p, c in zip(plan, cut)]), torch.stack([p[c:c + SHORT] for p, c in zip(h, cut)]), g)
        made = made.float()[:, None]
        real = torch.stack([p[c * HOP:(c + SHORT) * HOP] for p, c in zip(y, cut)])[:, None]
        with half:
            lost = sum((1 - a).float().pow(2).mean() + b.float().pow(2).mean() for (a, _), (b, _) in zip(judges(real), judges(made.detach())))
        judge.zero_grad(set_to_none=True)
        lost.backward()
        nn.utils.clip_grad_norm_(judges.parameters(), 1000)
        judge.step()
        with half:
            true, mine = judges(real), judges(made)
        alike = F.l1_loss(mel(made[:, 0]), mel(real[:, 0]))
        same = sum((a.float().detach() - b.float()).abs().mean() for (_, p), (_, q) in zip(true, mine) for a, b in zip(p, q))
        fooled = sum((1 - b.float()).pow(2).mean() for b, _ in mine)
        middle, spread, wide, through = (v.float() for v in (middle, spread, wide, through))
        near = (spread - wide - 0.5 + 0.5 * (through - middle).pow(2) * (-2 * spread).exp()).sum(1).mean()
        makes.zero_grad(set_to_none=True)
        (45 * alike + 2 * same + fooled + near).backward()
        nn.utils.clip_grad_norm_(voice.parameters(), 1000)
        makes.step()
        for part in slow:
            part.step()
        if i % 10 == 0:
            notes.append((i, *(float(v.detach()) for v in (alike, near, same, fooled, lost))))
            if not math.isfinite(notes[-1][1]):
                raise ValueError("Learning went wrong. Try a cleaner recording.")
            tell("Learning the voice", 0.05 + 0.94 * i / rounds)
        if i and i % 250 == 0:
            keep(plain(voice), usual)
    return plain(voice), usual, notes
