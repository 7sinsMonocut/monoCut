"""Say or sing a recording again in another voice, with its timing, melody and feeling.

What is said is heard with ContentVec, the melody with RMVPE, and an RVC voice says it again (all MIT or Apache-2.0).
Voices that were added are in ~/.monocut/voices as plain numbers. They never enter a project.
"""
import json
import math
import re
import shutil
import subprocess
import sys
import zipfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent)) if sys.argv[1:] == ["run"] else None
from progress import tell  # noqa: E402

VOICES = Path.home() / ".monocut" / "voices"
LONGEST = 1200
ROOM = 2          # Seconds changed before and after the part in use, so its ends can still be moved.
STEP = 160        # Samples of a hundredth of a second for listening.
PIECE, EDGE = 2500, 100
SORRY = "The voice could not be changed"


def ready():
    import ai
    return ai.ready()


def prepare():
    import ai
    ai.prepare()


def folder(name):
    if not isinstance(name, str) or not re.fullmatch(r"\w[\w -]{0,39}", name) or name != name.strip():
        raise ValueError("Name the voice with up to 40 letters, digits, spaces or dashes.")
    return VOICES / name


def own():
    out = []
    for path in sorted(VOICES.glob("*/about.json")) if VOICES.is_dir() else []:
        try:
            about = json.loads(path.read_text(encoding="utf8"))
        except (OSError, ValueError):
            continue
        if (path.parent / "voice.safetensors").is_file():
            out.append({"id": path.parent.name, "name": path.parent.name, "own": True, "high": about.get("high")})
    return out


def supplied(entry):
    return [{"id": "*" + v["name"], "name": v["name"], "own": False, "high": v["high"]} for v in entry["options"].get("voices", [])]


def state():
    import extensions
    entry = extensions.choose("revoice")
    return {"voices": own() + (supplied(entry) if entry else [])}


def chosen():
    import extensions
    entry = extensions.choose("revoice")
    if not entry:
        raise ValueError("Install the model for changing voices in Extensions first.")
    return entry


def ask(want, sorry=SORRY):
    import ai
    Path("revoice.json").write_text(json.dumps(want), encoding="utf8")
    ai.run(__file__, sorry)


def add(options):
    """Keep the voice in `input`, a .pth file or a .zip with one."""
    place, high = folder(options.get("name")), options.get("high")
    if options.get("allowed") is not True:
        raise ValueError("Confirm that you may use this voice.")
    chosen()
    file = "input"
    if zipfile.is_zipfile("input"):
        with zipfile.ZipFile("input") as pack:
            # A .pth file is a zip as well, with its numbers in `data.pkl`.
            if not any(name.endswith("data.pkl") for name in pack.namelist()):
                found = [i for i in pack.infolist() if i.filename.lower().endswith(".pth") and not re.match(r"[DG]_", Path(i.filename).name) and i.file_size < 1024**3]
                if not found:
                    raise ValueError("There is no voice in this file. It should hold one that ends with .pth.")
                with pack.open(max(found, key=lambda i: i.file_size)) as source, open("found.pth", "wb") as target:
                    shutil.copyfileobj(source, target)
                file = "found.pth"
    ask({"do": "keep", "file": file}, "This voice could not be added")
    place.mkdir(parents=True, exist_ok=True)
    shutil.move("voice.safetensors", place / "voice.safetensors")
    (place / "about.json").write_text(json.dumps({"high": float(high) if high else None}), encoding="utf8")
    return state()


def learn(options):
    """Learn the voice in `input`, a recording of some minutes. What was learned is kept now and then, so stopping early loses little."""
    import extensions
    place = folder(options.get("name"))
    if options.get("allowed") is not True:
        raise ValueError("Confirm that this is your voice or that its owner agreed.")
    entry, rounds = chosen(), int(options.get("rounds") or 750)
    if not 1 <= rounds <= 10000:
        raise ValueError("Choose how long to practice.")
    done = subprocess.run(
        ["ffmpeg", "-y", "-nostdin", "-v", "error", "-protocol_whitelist", "file,pipe",
         "-format_whitelist", "wav,mp3,flac,ogg,matroska,webm,mov,mp4,m4a,3gp,3g2,mj2,aac",
         "-i", "input", "-t", "3600", "-vn", "-ac", "1", "-ar", "48000", "-c:a", "pcm_f32le", "lesson.wav"],
        stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
    if done.returncode:
        raise ValueError("This sound could not be read: " + done.stderr.decode(errors="replace")[-300:])
    of = entry["options"]
    ask({"do": "learn", "sound": "lesson.wav", "ear": str(extensions.file(entry, of["ear"]).parent), "pitch": str(extensions.file(entry, of["pitch"])),
         "weights": str(extensions.file(entry, of["weights"])), "judge": str(extensions.file(entry, of["judge"])), "voices": of["voices"], "rounds": rounds, "place": str(place)},
        "This voice could not be learned")
    return state()


def remove(options):
    place = folder(options.get("name"))
    if place.is_dir():
        shutil.rmtree(place)
    return state()


def job(options):
    """`input` is a sound. `result.zip` holds `voice.flac`, silent until the changed part begins, and `about.json`."""
    import extensions
    import os
    import stems
    entry = chosen()
    voice = next((v for v in own() + supplied(entry) if v["id"] == options.get("voice")), None)
    if not voice:
        raise ValueError("Choose a voice first.")
    start = max(0.0, float(options.get("from") or 0) / 1000 - ROOM)
    end = float(options["to"]) / 1000 + ROOM if options.get("to") else start + LONGEST
    if not 0.05 < end - start <= LONGEST + 2 * ROOM:
        raise ValueError(f"Choose a part of up to {LONGEST // 60} minutes.")
    music = options.get("music") is True
    if music and not extensions.choose("stems"):
        raise ValueError("To keep the music, install a model for separating voices in Extensions first.")
    done = subprocess.run(
        ["ffmpeg", "-y", "-nostdin", "-v", "error", "-protocol_whitelist", "file,pipe",
         "-format_whitelist", "wav,mp3,flac,ogg,matroska,webm,mov,mp4,m4a,3gp,3g2,mj2,aac",
         "-ss", str(start), "-i", "input", "-t", str(end - start), "-vn", "-ac", "2", "-ar", "44100", "-c:a", "pcm_f32le", "part.wav"],
        stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
    if done.returncode:
        raise ValueError("This sound could not be read: " + done.stderr.decode(errors="replace")[-300:])
    if music:
        tell("Taking the voice out of the music", 0)
        os.environ["MONOCUT_SPAN"] = "0 0.5"
        stems.split("part.wav", "parts")
        os.environ["MONOCUT_SPAN"] = "0.5 1"
    options_of = entry["options"]
    who = next((v["who"] for v in options_of.get("voices", []) if "*" + v["name"] == voice["id"]), 0)
    ask({
        "do": "change", "sound": "parts/voice.flac" if music else "part.wav", "backing": "parts/backing.flac" if music else "", "start": start,
        "ear": str(extensions.file(entry, options_of["ear"]).parent), "pitch": str(extensions.file(entry, options_of["pitch"])),
        "voice": str(VOICES / voice["id"] / "voice.safetensors") if voice["own"] else str(extensions.file(entry, options_of["weights"])), "who": who,
        "high": voice["high"] if options.get("fit", True) else None, "key": min(24.0, max(-24.0, float(options.get("key") or 0))),
    })
    with zipfile.ZipFile("result.part", "w", zipfile.ZIP_STORED) as out:
        out.write("voice.flac")
        out.write("about.json")
    Path("result.part").replace("result.zip")


# --- Inside the environment ------------------------------------------------------------------------------------------------------


def cuts(level, piece, room=500):
    """Where a long recording is cut, in steps of a hundredth of a second: in its quietest places. Always even numbers."""
    out, at = [0], 0
    while len(level) - at > piece + room:
        part = level[at + piece - room:at + piece]
        at += piece - room + int(part.argmin()) // 2 * 2
        out.append(at)
    return out + [len(level)]


def loudness(sound, hop):
    """How loud a sound is around each hundredth of a second."""
    import torch.nn.functional as F
    return F.avg_pool1d(sound.pow(2)[None, None], 4 * hop, hop, 2 * hop, count_include_pad=False)[0, 0].sqrt()


def change(want):
    import soundfile
    import torch
    import torch.nn.functional as F
    from pathlib import Path
    from torchaudio.functional import highpass_biquad, resample

    import voicenet
    device = "cuda" if torch.cuda.is_available() else "mps" if torch.backends.mps.is_available() else "cpu"
    if want["backing"]:
        tell("Loading the voice", 0)
    else:
        tell("Loading the voice")
    torch.manual_seed(1)
    sound, rate = soundfile.read(want["sound"], dtype="float32", always_2d=True)
    sound = torch.from_numpy(sound.mean(1))
    heard = highpass_biquad(resample(sound, rate, voicenet.SPEECH), voicenet.SPEECH, 50.0)
    if float(heard.abs().max()) < 1e-3:
        raise ValueError("There is no voice in this part.")
    heard = heard / heard.abs().max() * 0.9
    # Two steps are one piece of what the ear hears.
    steps = math.ceil(len(heard) / STEP / 2) * 2
    heard = F.pad(heard, (0, steps * STEP - len(heard)))
    level = F.avg_pool1d(loudness(heard, STEP)[None, None, :steps], 11, 1, 5)[0, 0]
    at = cuts(level, PIECE)
    around = F.pad(heard, (EDGE * STEP, EDGE * STEP)).to(device)

    def part(a, b):
        return around[a * STEP:(b + 2 * EDGE) * STEP]

    with torch.inference_mode():
        listener = voicenet.listener(want["pitch"]).to(device)
        highs = []
        for a, b in zip(at, at[1:]):
            tell("Listening to the melody", 0.25 * a / steps)
            highs.append(listener(part(a, b))[:b - a + 2 * EDGE])
        del listener
        sung = torch.cat([h[EDGE:-EDGE] for h in highs])
        there = sung[(sung > 0) & (level.to(device) > 0.02)]
        if not len(there):
            raise ValueError("No voice was heard in this part.")
        usual = float(there.median())
        key = 0.0
        if want["high"]:
            key = 12 * math.log2(want["high"] / usual)
            # With music around it only whole octaves stay in tune.
            key = float(round(key / 12) * 12 if want["backing"] else round(key))
            key = max(-24.0, min(24.0, key))
        key += want["key"]
        ear, voice = voicenet.Ear(Path(want["ear"])).to(device).eval(), voicenet.voice(want["voice"]).to(device)
        hop = voice.dec.hop
        out = torch.zeros((steps + 1) * hop)
        for (a, b), high in zip(zip(at, at[1:]), highs):
            tell("Speaking with the new voice", 0.3 + 0.65 * a / steps)
            said = ear(F.pad(part(a, b), (40, 40)), voice.version).repeat_interleave(2, 1)[:, :len(high)]
            made = voice(said, high[None, :said.shape[1]] * 2 ** (key / 12), want["who"]).float().cpu()[0]
            # Pieces overlap by a hundredth of a second, in quiet places.
            made = made[EDGE * hop:(EDGE + b - a + 1) * hop]
            fade = torch.linspace(0, 1, hop)
            if a:
                made[:hop] *= fade
            made[-hop:] *= 1 - fade
            out[a * hop:a * hop + len(made)] += made
    tell("Following the loudness", 0.96)
    out = out[:steps * hop]
    like = F.pad(resample(sound, rate, voice.rate), (0, len(out)))[:len(out)]
    was, now = loudness(like, hop), loudness(out, hop)
    # Loud and quiet follow the recording, and its silence stays silent.
    gain = ((was + 1e-5) / (now + 1e-3)).pow(0.75).clamp(max=4) * (was / (was + 1e-4))
    gain = F.interpolate(gain[None, None], size=len(out), mode="linear", align_corners=True)[0, 0]
    out = out * gain
    out = out * (like.pow(2).mean() / out.pow(2).mean().clamp_min(1e-12)).sqrt()
    if want["backing"]:
        backing, final = soundfile.read(want["backing"], dtype="float32", always_2d=True)
        backing = torch.from_numpy(backing.T)
        out = resample(out, voice.rate, final)
        out = backing + F.pad(out, (0, max(0, backing.shape[1] - len(out))))[:backing.shape[1]]
    else:
        final = 48000
        out = resample(out, voice.rate, final)[:round(len(sound) / rate * final)][None]
    # Loud places get quieter together instead of being cut off.
    out = out / max(1.0, float(out.abs().max()) / 0.98)
    out = F.pad(out, (round(want["start"] * final), 0))
    soundfile.write("voice.flac", out.T.numpy(), final, subtype="PCM_16")
    Path("about.json").write_text(json.dumps({"key": round(key, 1), "usual": round(usual)}), encoding="utf8")


def practice(want):
    import soundfile
    import torch

    import learn as school
    import voicenet
    device = "cuda" if torch.cuda.is_available() else "mps" if torch.backends.mps.is_available() else ""
    if not device:
        raise ValueError("learning needs a graphics card with 6 GB or more")
    place = Path(want["place"])

    def keep(state, usual):
        # The old voice stays until the new one is complete.
        place.mkdir(parents=True, exist_ok=True)
        voicenet.keep(state, "v2", school.RATE, place / "new.safetensors")
        (place / "new.safetensors").replace(place / "voice.safetensors")
        (place / "about.json").write_text(json.dumps({"high": round(usual)}), encoding="utf8")
    tell("Listening to the recording", 0)
    sound = torch.from_numpy(soundfile.read(want["sound"], dtype="float32")[0])
    state, usual, _ = school.learn(sound, want, device, keep)
    keep(state, usual)


def run():
    want = json.loads(Path("revoice.json").read_text(encoding="utf8"))
    if want["do"] == "keep":
        import voicenet
        state, version, rate = voicenet.opened(want["file"])
        voicenet.Voice(state, version, rate)
        voicenet.keep(state, version, rate, "voice.safetensors")
    elif want["do"] == "learn":
        practice(want)
    else:
        change(want)


if __name__ == "__main__":
    try:
        run()
    except Exception as exc:
        sys.exit(str(exc) or type(exc).__name__)
