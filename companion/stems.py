"""Separate a song into its voice and instruments with the model chosen in Extensions.

`voice.flac` and `backing.flac` always come back. Models that hear more add `drums.flac`, `bass.flac` and so on.
"""
import json
import subprocess
import sys
import tarfile
import zipfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent)) if sys.argv[1:] == ["run"] else None
from ai import HOME  # noqa: E402
from progress import tell  # noqa: E402

RATE = 44100
LONGEST = 1200
SOURCE = HOME / "roformer"
# The model code of ZFTurbo's Music-Source-Separation-Training (MIT).
COMMIT = "7782c264f1b8bd038835883ea6f3d0b20ae52c2c"
CODE = ("https://codeload.github.com/ZFTurbo/Music-Source-Separation-Training/tar.gz/" + COMMIT,
        "1b885f4c90a0c1bcbb031f314effb7db17cb9d6f4f06ca663c416305730259c0")
USED = ("LICENSE", "models/bs_roformer/attend.py", "models/bs_roformer/bs_roformer.py", "models/bs_roformer/mel_band_roformer.py")


def ready():
    import ai
    return ai.ready() and (SOURCE / COMMIT).is_file()


def prepare():
    import ai
    from pack import fetch
    ai.prepare()
    archive = HOME / "roformer.tar.gz"
    fetch(*CODE, archive)
    with tarfile.open(archive) as pack:
        for item in pack.getmembers():
            item.name = item.name.partition("/")[2]
            if item.name in USED:
                pack.extract(item, SOURCE, filter="data")
    archive.unlink()
    (SOURCE / COMMIT).touch()


def read(source, target):
    """Turn a sound into plain samples. Returns the reason when it could not be read."""
    done = subprocess.run(
        ["ffmpeg", "-y", "-nostdin", "-v", "error", "-protocol_whitelist", "file,pipe",
         "-format_whitelist", "wav,mp3,flac,ogg,matroska,webm,mov,mp4,m4a,3gp,3g2,mj2,aac",
         "-i", source, "-vn", "-t", str(LONGEST), "-ac", "2", "-ar", str(RATE), "-c:a", "pcm_f32le", target],
        stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
    return done.stderr.decode(errors="replace")[-300:] or "unknown format" if done.returncode else ""


def plan(entry):
    """What the program inside the environment needs to know."""
    import extensions
    return {"engine": entry["engine"], **entry["options"], "weights": str(extensions.file(entry, entry["options"]["weights"]))}


def split(name, folder, entry=None):
    """Separate the sound `name` into `folder`. Returns the entry used, or None when none is installed."""
    import ai
    import extensions
    entry = entry or extensions.choose("stems")
    if not entry:
        return None
    problem = read(name, "mix.wav")
    if problem:
        raise ValueError("This sound could not be read: " + problem)
    Path(folder).mkdir(exist_ok=True)
    Path("stems.json").write_text(json.dumps({**plan(entry), "folder": str(folder)}), encoding="utf8")
    ai.run(__file__, "The sound could not be separated")
    Path("mix.wav").unlink()
    return entry


def job(options):
    """Called by the worker: `input` is a sound, `result.zip` holds the parts."""
    import extensions
    entry = None
    if options.get("model"):
        entry = extensions.find(options["model"])
        if entry["kind"] != "stems" or not extensions.installed(entry):
            raise ValueError("This model is not installed.")
    if not split("input", "parts", entry):
        raise ValueError("Install a model for separating voices in Extensions first.")
    with zipfile.ZipFile("result.part", "w", zipfile.ZIP_STORED) as out:
        for path in sorted(Path("parts").glob("*.flac")):
            out.write(path, path.name)
    Path("result.part").replace("result.zip")


def network(want):
    """The model and the names of what it hears."""
    import torch
    if want["engine"] == "hdemucs":
        from torchaudio.models import hdemucs_high
        names = ["drums", "bass", "other", "voice"]
        model = hdemucs_high(sources=names)
        model.load_state_dict(torch.load(want["weights"], map_location="cpu", weights_only=True))
        return model, names
    # Its folder is called `models`, like a file here, so this folder steps back.
    sys.path[:] = [str(SOURCE), *(p for p in sys.path if p != str(Path(__file__).resolve().parent))]
    shape = {k: tuple(v) if isinstance(v, list) else v for k, v in want["shape"].items()}
    if want["model"] == "mel_band_roformer":
        from models.bs_roformer.mel_band_roformer import MelBandRoformer as Kind
    else:
        from models.bs_roformer.bs_roformer import BSRoformer as Kind
    model = Kind(**shape)
    saved = torch.load(want["weights"], map_location="cpu", weights_only=True)
    model.load_state_dict(saved.get("state_dict") or saved.get("state") or saved)
    return model.float(), want["parts"]


def separate():
    import soundfile
    import torch
    want = json.loads(Path("stems.json").read_text(encoding="utf8"))
    device = "cuda" if torch.cuda.is_available() else "mps" if torch.backends.mps.is_available() else "cpu"
    tell("Loading the model")
    mix = torch.from_numpy(soundfile.read("mix.wav", dtype="float32", always_2d=True)[0].T)
    model, names = network(want)
    model.to(device).eval()
    length = mix.shape[1]
    # Hybrid Demucs expects one loudness.
    middle, size = (mix.mean(), mix.std() + 1e-8) if want["engine"] == "hdemucs" else (0, 1)
    piece = int(want.get("piece", 10 * RATE))
    step = piece // 2 if want["engine"] != "hdemucs" else piece - RATE
    out, weight = torch.zeros(len(names), 2, length), torch.zeros(length)
    # Every sample is heard at least twice, except at the very ends.
    starts = list(range(-(piece - step), length, step)) if length > piece else [0]
    tell("Separating voice and instruments", 0)
    for i, at in enumerate(starts):
        a, b = max(0, at), min(length, at + piece)
        part = torch.nn.functional.pad(mix[:, a:b], (a - at, piece - (a - at) - (b - a)))
        with torch.inference_mode(), torch.autocast(device, torch.float16, enabled=device == "cuda" and want["engine"] != "hdemucs"):
            got = model(((part - middle) / size)[None].to(device))[0].float().cpu()
        got = got.reshape(len(names), 2, -1)
        fade = torch.minimum(torch.arange(1, piece + 1), torch.arange(piece, 0, -1)).clamp(max=piece // 10) / (piece // 10)
        n = min(got.shape[2], piece)
        got, fade = got[..., a - at:min(n, b - at)], fade[a - at:min(n, b - at)]
        out[..., a:a + got.shape[2]] += got * fade
        weight[a:a + got.shape[2]] += fade
        tell(None, (i + 1) / len(starts))
    out = torch.nan_to_num(out / weight.clamp(min=1e-6)) * size
    parts = dict(zip(names, out))
    # What is left without the voice, so both together are exactly the original.
    if "voice" in parts:
        parts["backing"] = mix - parts["voice"]
    tell("Saving")
    for name, sound in parts.items():
        soundfile.write(Path(want["folder"]) / (name + ".flac"), sound.clamp(-1, 1).T.numpy(), RATE, subtype="PCM_16")


if __name__ == "__main__":
    try:
        separate()
    except Exception as exc:
        sys.exit(str(exc) or type(exc).__name__)
