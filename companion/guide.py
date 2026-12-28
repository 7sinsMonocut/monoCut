"""The track a remake follows: the singer of the original, evened out and darker, with a new soft arrangement.

Used for soft remakes; other styles get the singer alone. The song model stays close to what it hears. Given the original it copies the loud guitars and drums, so it is given this instead:
the separated voice, the chords without their bright part, a deep bass on the chord roots and a slow beat on the song's own pulse.
Runs inside the environment of the song model.
"""
from pathlib import Path

import soundfile
import torch
from torchaudio.functional import highpass_biquad, lowpass_biquad

RATE = 44100
# How loud each part is next to the voice.
KEYS, BASS, DRUMS = 0.55, 0.6, 0.8


def level(x):
    return x.pow(2).mean().sqrt() + 1e-6


def split(sound, weights):
    """The singer and the instruments of a stereo recording as separate tracks, with Hybrid Demucs."""
    from torchaudio.models import hdemucs_high
    names = ["drums", "bass", "other", "vocals"]
    device = "cuda" if torch.cuda.is_available() else "cpu"
    model = hdemucs_high(sources=names)
    model.load_state_dict(torch.load(weights, map_location="cpu", weights_only=True))
    model.to(device).eval()
    middle, size = sound.mean(), sound.std() + 1e-8
    whole = (sound - middle) / size
    # Ten seconds at a time with a second of overlap, so memory use does not grow with the song.
    piece, lap = 10 * RATE, RATE
    out, weight = torch.zeros(4, 2, sound.shape[1]), torch.zeros(sound.shape[1])
    for at in range(0, sound.shape[1], piece - lap):
        part = whole[:, at:at + piece]
        n = part.shape[1]
        with torch.inference_mode():
            got = model(torch.nn.functional.pad(part, (0, piece - n))[None].to(device))[0].cpu()[..., :n]
        fade = torch.minimum(torch.arange(1, n + 1), torch.arange(n, 0, -1)).clamp(max=lap) / lap
        out[..., at:at + n] += got * fade
        weight[at:at + n] += fade
    return dict(zip(names, out / weight * size))


def calm(voice):
    """Loud and quiet words brought together, without the sharp top of a shouted voice."""
    voice = lowpass_biquad(highpass_biquad(voice, RATE, 90), RATE, 3800)
    step = RATE // 50
    n = voice.shape[1] // step
    if n < 2:
        return voice
    loud = voice[:, :n * step].reshape(2, n, step).pow(2).mean((0, 2)).sqrt()
    # Follow the loudness of about half a second, and leave silence silent.
    smooth = torch.nn.functional.avg_pool1d(loud[None, None], 25, 1, 12, count_include_pad=False)[0, 0]
    goal = smooth[smooth > smooth.max() * 0.1].median()
    gain = (goal / smooth.clamp(min=goal * 0.35)).clamp(0.3, 2.8) ** 0.8
    gain = torch.nn.functional.interpolate(gain[None, None], size=voice.shape[1], mode="linear")[0]
    return voice * gain


def slow_beats(beats, start, end):
    """The beats inside a part, in seconds from its start, at a relaxed tempo of 55 to 110 a minute."""
    inside = [b - start for b in beats if start - 0.03 <= b < end - 0.05]
    if len(inside) < 8:
        return []
    # A straight line through all beats is steadier than each one alone.
    n = len(inside)
    mid, avg = (n - 1) / 2, sum(inside) / n
    gap = sum((i - mid) * (b - avg) for i, b in enumerate(inside)) / sum((i - mid) ** 2 for i in range(n))
    first = avg - gap * mid
    while gap < 60 / 110:
        gap *= 2
    first -= gap * int(first / gap)
    return [first + i * gap for i in range(-1, int((end - start) / gap) + 2)]


def rises(x, low, high, times):
    """How much a band of frequencies jumps up at each of these times."""
    x = lowpass_biquad(highpass_biquad(x.mean(0), RATE, low), RATE, high).abs()
    at = [int(t * RATE) for t in times]
    n = RATE // 14
    return [float(x[max(0, i):max(0, i) + n].mean() - x[max(0, i - n):max(1, i)].mean()) if 0 <= i < len(x) else 0.0 for i in at]


def hit(kind, noise):
    t = torch.arange(int(0.4 * RATE)) / RATE
    if kind == "kick":
        # The pitch falls from 120 to 48 Hz.
        return torch.sin(2 * torch.pi * (48 * t + 72 * 0.035 * (1 - torch.exp(-t / 0.035)))) * torch.exp(-t / 0.13)
    hiss = torch.randn(len(t), generator=noise)
    if kind == "snare":
        return (lowpass_biquad(highpass_biquad(hiss, RATE, 250), RATE, 2600) * torch.exp(-t / 0.07) + 0.5 * torch.sin(2 * torch.pi * 185 * t) * torch.exp(-t / 0.05)) * 0.7
    return highpass_biquad(hiss, RATE, 6000) * torch.exp(-t / 0.022) * 0.1


def drums(beats, original, length):
    """A slow, soft beat. The kick goes where the original is heavy, the snare where it is bright."""
    out = torch.zeros(length + RATE)
    noise = torch.Generator().manual_seed(1)
    low, high = rises(original, 40, 130, beats), rises(original, 1500, 6000, beats)
    size = lambda v: max(map(abs, v)) or 1
    turn = max(range(2), key=lambda o: sum(l / size(low) * (1 if i % 2 == o else -1) - h / size(high) * (1 if i % 2 == o else -1) for i, (l, h) in enumerate(zip(low, high))))
    gap = beats[1] - beats[0]
    for i, beat in enumerate(beats):
        place = (i - turn) % 4
        plan = [("snare", 0, 0.8)] if place % 2 else [("kick", 0, 1.0)]
        if place == 2:
            plan.append(("kick", 0.5, 0.7))
        # The second hat comes a little late, which gives the beat its lazy swing.
        for kind, late, loud in [*plan, ("hat", 0, 1.0), ("hat", 0.56, 0.6)]:
            at = int((beat + late * gap) * RATE)
            sound = hit(kind, noise) * loud
            if 0 <= at < length:
                out[at:at + len(sound)] += sound[:len(out) - at]
    return out[:length].expand(2, -1)


def roots(chords, beats, length):
    """A soft sine on the strongest low note of every two beats, between 41 and 82 Hz."""
    out = torch.zeros(length)
    mono = chords.mean(0)
    edges = [max(0, min(length, int(b * RATE))) for b in beats[::2]]
    edges = sorted({0, *edges, length})
    size = 1 << 16
    pitch = torch.arange(size // 2 + 1) * RATE / size
    names = (12 * torch.log2(pitch.clamp(min=1) / 440)).round().long() % 12
    for a, b in zip(edges, edges[1:]):
        if b - a < RATE // 10:
            continue
        part = mono[a:b][:size]
        heard = torch.fft.rfft(part * torch.hann_window(len(part)), size).abs()
        # Low notes say more about the root than high ones.
        heard = heard * ((pitch > 60) & (pitch < 700)) / pitch.clamp(min=60) ** 0.7
        name = int(torch.zeros(12).index_add_(0, names, heard).argmax())
        hz = 55 * 2 ** (name / 12)
        hz = hz / 2 if hz > 82.5 else hz
        t = torch.arange(b - a) / RATE
        shape = (t / 0.03).clamp(max=1) * ((b - a) / RATE - t).div(0.06).clamp(0, 1) * torch.exp(-t / 2.5)
        out[a:b] = (torch.sin(2 * torch.pi * hz * t) + 0.12 * torch.sin(4 * torch.pi * hz * t)) * shape
    return out.expand(2, -1)


def guide(want, decode, weights):
    """Write what the remake should follow to `original.wav`. `decode` is the reader of `compose.py`."""
    def read(source, *shape):
        if decode(source, "part.wav", "-ac", "2", *shape, "-ar", str(RATE)):
            raise ValueError("This song could not be read.")
        return torch.from_numpy(soundfile.read("part.wav", dtype="float32", always_2d=True)[0].T)

    sound = read("original.wav")
    singer = None
    if Path("stems/voice.flac").is_file():
        # Already separated by a better model. What is left without the singer still has to be split into its instruments.
        singer, sound = (read(f"stems/{name}.flac") for name in ("voice", "backing"))
        n = min(singer.shape[1], sound.shape[1])
        singer, sound = singer[:, :n], sound[:, :n]
    parts = want["parts"] or [{"start": 0, "end": sound.shape[1] / RATE, "voice": True, "low": False, "band": True}]
    known, out = {}, []
    if want["instrumental"]:
        parts = [{**p, "voice": False} for p in parts]
    for p in parts:
        here = (p["start"], p["end"])
        if here not in known:
            # A second more on both sides keeps the edges clean.
            a, b = int(here[0] * RATE), min(int(here[1] * RATE), sound.shape[1])
            before = min(a, RATE)
            if b - a < RATE:
                raise ValueError("A part lies outside the song.")
            if singer is not None and not want["soft"]:
                t = {"vocals": singer[:, a:b]}
            else:
                t = {k: v[:, before:before + b - a] for k, v in split(sound[:, a - before:b + RATE], weights).items()}
            if singer is not None and want["soft"]:
                # What still sounds like a voice there is an instrument.
                t.update(other=t["other"] + t["vocals"], vocals=singer[:, a:b])
            if not want["soft"]:
                # Other styles get the singer as recorded, and invent everything else.
                known[here] = {"voice": t["vocals"]}
                out.append(t["vocals"])
                continue
            beats = slow_beats(want["beats"], *here)
            keys = lowpass_biquad(highpass_biquad(t["other"], RATE, 90), RATE, 1200)
            t = {
                "voice": calm(t["vocals"]), "keys": keys,
                "bass": roots(t["bass"] + t["other"], beats or [i * 1.0 for i in range(int(here[1] - here[0]) + 1)], b - a),
                "drums": drums(beats, t["drums"] + t["bass"], b - a) if beats else lowpass_biquad(t["drums"], RATE, 2500),
            }
            known[here] = t
        t = known[here]
        voice = t["voice"]
        if not want["soft"]:
            out.append(voice)
            continue
        loud = level(voice) if level(voice) > 0.003 else level(t["keys"])
        if p["low"]:
            if "low" not in t:
                # Half the sample rate is an octave down and half the speed; the second step gives the speed back.
                soundfile.write("voice.wav", voice.T.numpy(), RATE)
                got = read("voice.wav", "-af", f"asetrate={RATE // 2},aresample={RATE},atempo=2")
                t["low"] = torch.nn.functional.pad(got, (0, max(0, voice.shape[1] - got.shape[1])))[:, :voice.shape[1]]
            voice = t["low"]
        plan = [("keys", KEYS)] + ([("bass", BASS), ("drums", DRUMS)] if p["band"] else [])
        mix = sum(t[k] / level(t[k]) * loud * amount for k, amount in plan) + (voice if p["voice"] else 0)
        n = RATE // 50
        ramp = torch.linspace(0, 1, n)
        mix[:, :n] *= ramp
        mix[:, -n:] *= ramp.flip(0)
        out.append(mix)
    # A few quiet seconds leave room for the ending.
    whole = torch.cat([*out, torch.zeros(2, 5 * RATE)] if want["parts"] else out, 1)
    soundfile.write("guide.wav", (whole / whole.abs().max().clamp(min=1e-6) * 0.8).T.numpy(), RATE)
    if decode("guide.wav", "original.wav", "-af", f"atempo={want['pace']:.4f}", "-ac", "2", "-ar", "48000"):
        raise ValueError("The parts could not be put together.")
