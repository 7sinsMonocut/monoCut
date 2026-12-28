"""Read lines aloud in a voice cloned from a short recording, with Qwen3-TTS (Apache-2.0).

    python3 clone.py setup    one-time download into ~/.monocut/voice
    python3 clone.py state    what is installed and the saved voices, as JSON

Everything runs on this computer. Saved voices stay in ~/.monocut/voice/voices and never enter a project.
Jobs run this file again inside its own environment. Nothing is downloaded unless setup is started.
"""
import json
import os
import re
import shutil
import subprocess
import sys
import wave
import zipfile
from pathlib import Path

HOME = Path.home() / ".monocut" / "voice"
MODEL = HOME / "model"
VOICES = HOME / "voices"
SOURCE = "https://huggingface.co/Qwen/Qwen3-TTS-12Hz-1.7B-Base/resolve/fd4b254389122332181a7c3db7f27e918eec64e3/"
# Each file with its SHA-256, so a changed file is refused.
FILES = {
    "config.json": "b4f01752d15a488abde3e1ab44723ae4f4b9e68a4037257b098b3737893cc1f9",
    "generation_config.json": "f1b90b4513f3b34c62851049e2492d7b4c5940daf1276f89c82b8ef04127f3aa",
    "merges.txt": "599bab54075088774b1733fde865d5bd747cbcc7a547c5bc12610e874e26f5e3",
    "preprocessor_config.json": "efdde1022ea9d76928bf7a9cd53139138f5ba2e466e837f08f6105ab1af1c119",
    "speech_tokenizer/config.json": "ee65bb901c876664ab8707c487157aa1a6ee57c65969b28fb5ec9dc211e68167",
    "speech_tokenizer/configuration.json": "6bc26d64eb5024b4d1dab5a52371958b429256d6c9d59787f1f5294a54e0cebd",
    "speech_tokenizer/preprocessor_config.json": "fcb3805e597e786d4067706e602f6688524640f8d3396790e2e09b5942fcbdfb",
    "tokenizer_config.json": "dc3c31c3bdaedd5016382bb3cbe07323026775ad51f5a4fb564505992ae4a670",
    "vocab.json": "ca10d7e9fb3ed18575dd1e277a2579c16d108e32f27439684afa0e10b1440910",
    "speech_tokenizer/model.safetensors": "836b7b357f5ea43e889936a3709af68dfe3751881acefe4ecf0dbd30ba571258",
    "model.safetensors": "38fc7fc51c5e776e840414b6fd443962e9411b9654888fd7913e4da643cb857c",
}
PACKAGES = ["qwen-tts==0.1.1"]
LANGUAGES = {"Auto", "Chinese", "English", "Japanese", "Korean", "German", "French", "Russian", "Portuguese", "Spanish", "Italian"}
RATE = 24000
WORDS = 45            # a longer reading drifts away from the voice
PACE = (90, 330)      # words per minute; outside this a reading was cut off, garbled or repeated
TRIES = 3


def state():
    from pack import ready
    done = ready(HOME) and all((MODEL / name).is_file() for name in FILES)
    names = sorted(p.parent.name for p in VOICES.glob("*/voice.wav")) if VOICES.is_dir() else []
    return {"ready": bool(done), "voices": names}


def setup():
    from pack import environment, fetch
    environment(HOME, PACKAGES, "import qwen_tts, soundfile, numpy", 14)
    for name, digest in FILES.items():
        if not (MODEL / name).is_file():
            fetch(SOURCE + name, digest, MODEL / name)
    return state()


def uninstall():
    """Remove the model and its software. Saved voices stay."""
    for name in ("model", "env"):
        shutil.rmtree(HOME / name, ignore_errors=True)
    return state()


def folder(name):
    if not isinstance(name, str) or not re.fullmatch(r"\w[\w -]{0,39}", name) or name != name.strip():
        raise ValueError("Name the voice with up to 40 letters, digits, spaces or dashes.")
    return VOICES / name


def add(options):
    """Save the recording in `input` as a voice. Knowing its words makes the copy closer."""
    place, words = folder(options.get("name")), str(options.get("text") or "").strip()
    if options.get("allowed") is not True:
        raise ValueError("Confirm that this is your voice or that its owner agreed.")
    # With the words the whole recording is used, so it has to stay short.
    limit = 30 if words else 60
    done = subprocess.run(
        ["ffmpeg", "-nostdin", "-v", "error", "-protocol_whitelist", "file,pipe",
         "-format_whitelist", "wav,mp3,flac,ogg,matroska,webm,mov,mp4,m4a,3gp,3g2,mj2,aac",
         "-ss", str(max(0, float(options.get("from") or 0))), "-i", "input", "-vn", "-t", str(limit + 1),
         "-af", "silenceremove=start_periods=1:start_threshold=-45dB,loudnorm=I=-20:TP=-3", "-ac", "1", "-ar", str(RATE),
         "-c:a", "pcm_s16le", "voice.wav"],
        stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
    if done.returncode:
        raise ValueError("This recording could not be read: " + done.stderr.decode(errors="replace")[-300:])
    with wave.open("voice.wav") as clip:
        seconds = clip.getnframes() / RATE
    if seconds < 3:
        raise ValueError("Use a recording of at least 3 seconds. 10 to 30 seconds work best.")
    if words and seconds > limit:
        raise ValueError("With its words, the recording can be 30 seconds at most.")
    place.mkdir(mode=0o700, parents=True, exist_ok=True)
    shutil.move("voice.wav", place / "voice.wav")
    (place / "words.txt").write_text(words, encoding="utf8")
    return state()


def remove(options):
    place = folder(options.get("name"))
    if place.is_dir():
        shutil.rmtree(place)
    return state()


def job(options):
    """Called by the worker: `input` is a JSON list of lines, `result.zip` holds one WAV for each, by position."""
    from pack import python
    if not state()["ready"]:
        raise ValueError("The cloned voice reader is not installed yet.")
    if not (folder(options.get("name")) / "voice.wav").is_file():
        raise ValueError("This voice is not saved on this computer.")
    if options.get("language", "English") not in LANGUAGES:
        raise ValueError("This voice cannot read that language.")
    done = subprocess.run([str(python(HOME)), "-I", str(Path(__file__).resolve()), "run"],
                          stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE,
                          env={**os.environ, "HF_HUB_OFFLINE": "1", "TRANSFORMERS_OFFLINE": "1"})
    if done.returncode:
        raise ValueError("Reading failed: " + done.stderr.decode(errors="replace").strip()[-400:])


def pieces(text):
    """Whole sentences, together up to WORDS words."""
    out = []
    for sentence in re.split(r"(?<=[.!?…。！？])\s+", text.strip()):
        if out and len((out[-1] + " " + sentence).split()) <= WORDS:
            out[-1] += " " + sentence
        else:
            out.append(sentence)
    return out


def tidy(sound):
    """Cut the quiet ends and stray pops, and bring every reading to one level."""
    import numpy as np
    step = RATE // 100
    count = len(sound) // step
    if count < 10:
        return sound
    # The loudest sample of each 10 ms, in dB.
    level = 20 * np.log10(np.abs(sound[:count * step]).reshape(count, step).max(1) + 1e-6)
    top = np.percentile(level, 95)

    def edge(level, silence):
        """Where speech begins. A stray pop before it is up to 80 ms long, not steadily loud, and then followed by silence."""
        at = 0
        while True:
            loud = np.flatnonzero(level[at:] > top - 32)
            if not loud.size:
                return None
            start = at + loud[0]
            quiet = np.flatnonzero(level[start:start + 13] < top - 40)
            if not quiet.size or quiet[0] > 8:
                return start
            end = start + quiet[0]
            rest = level[end:end + silence]
            if (level[start:end] > top - 12).sum() > 2 or len(rest) < silence or rest.max() > top - 36:
                return start
            at = end

    # At the end, a short sound after a brief pause can be a real t or k, so only a clearly separate one goes.
    first, last = edge(level, 2), edge(level[::-1], 12)
    if first is None or last is None or first >= count - last:
        return sound
    # Keep a little air before and after, but never the pop itself.
    before = 0
    while before < 5 and first - before > 0 and level[first - before - 1] < top - 30:
        before += 1
        if level[first - before] > top - 40 and before > 2:
            break
    after = 0
    while after < 8 and last - after > 0 and level[count - last + after] < top - 30:
        after += 1
    sound = sound[(first - before) * step:(count - last + after) * step].copy()
    voiced = sound[np.abs(sound) > 0.01]
    if voiced.size:
        sound *= min(0.1 / float(np.sqrt(np.mean(voiced**2))), 0.9 / float(np.abs(sound).max()))
    fade = np.sin(np.linspace(0, np.pi / 2, RATE // 100, dtype=np.float32)) ** 2
    sound[:fade.size] *= fade
    sound[-fade.size:] *= fade[::-1]
    return sound


def read():
    import numpy as np
    import soundfile
    import torch
    from qwen_tts import Qwen3TTSModel

    options = json.loads(Path("options").read_text(encoding="utf8"))
    lines = json.loads(Path("input").read_text(encoding="utf8"))
    if not isinstance(lines, list) or not 1 <= len(lines) <= 200 or not all(isinstance(t, str) and 0 < len(t.strip()) <= 5000 for t in lines):
        raise ValueError("Send 1 to 200 lines of up to 5000 characters.")
    place = folder(options["name"])
    gpu = torch.cuda.is_available()
    memory = torch.cuda.get_device_properties(0).total_memory / 1024**3 if gpu else 0
    # Six at once use about 9 GB.
    batch = 6 if memory > 11 else 3 if memory > 7 else 1
    model = Qwen3TTSModel.from_pretrained(str(MODEL), device_map="cuda:0" if gpu else "cpu", dtype=torch.bfloat16 if gpu else torch.float32)
    clip, rate = soundfile.read(place / "voice.wav", dtype="float32")
    words = (place / "words.txt").read_text(encoding="utf8").strip()
    known = {"ref_text": words} if words else {"x_vector_only_mode": True}
    # The reading is cut out of one sound that begins with the recording. Without silence between
    # them, the end of the recording's last word is heard as a pop before every line.
    prompt = model.create_voice_clone_prompt(ref_audio=(np.concatenate([clip, np.zeros(rate // 2, np.float32)]), rate), **known)
    lead = 0 if words == "" else len(prompt[0].ref_code)
    tokenizer, whole = model.model.speech_tokenizer, []
    decode = tokenizer.decode

    def keep(items, *args, **more):
        sounds, hz = decode(items, *args, **more)
        whole[:] = [(sound, len(sound) / len(item["audio_codes"])) for sound, item in zip(sounds, items)]
        return sounds, hz

    tokenizer.decode = keep

    def likeness(sound):
        v = model.model.extract_speaker_embedding(audio=sound, sr=RATE).float().cpu().numpy().ravel()
        return v / np.linalg.norm(v)

    home = likeness(clip)

    texts, owner = [], []
    for i, line in enumerate(lines):
        for piece in pieces(line):
            texts.append(piece)
            owner.append(i)
    best, score = {}, {}
    # Similar lengths together, so a short line does not wait for a long one.
    todo = sorted(range(len(texts)), key=lambda k: len(texts[k]))
    for attempt in range(TRIES):
        torch.manual_seed(int(options.get("seed", 0)) * 1000 + attempt)
        for at in range(0, len(todo), batch):
            group = todo[at:at + batch]
            model.generate_voice_clone(text=[texts[k] for k in group], language=[options.get("language", "English")] * len(group), voice_clone_prompt=prompt)
            # Start inside that silence, so the first sound of a word is never cut.
            sounds = [sound[max(0, int(lead * frame) - RATE // 8 if lead else 0):] for sound, frame in whole]
            for k, sound in zip(group, sounds):
                sound, count = tidy(np.asarray(sound, np.float32)), len(texts[k].split())
                pace = count / (len(sound) / RATE / 60)
                near = float(likeness(sound) @ home) if len(sound) > 2 * RATE else 1.0
                rank = (count < 4 and len(sound) < 4 * RATE or PACE[0] <= pace <= PACE[1], near)
                if k not in score or rank > score[k]:
                    best[k], score[k] = sound, rank
        # The voice of a reading is judged against how close this voice usually gets.
        # The scale is narrow: another take of this voice is within 0.01, another person about 0.03 to 0.08 away.
        usual = float(np.median([near for _, near in score.values()]))
        todo = [k for k in todo if not score[k][0] or score[k][1] < usual - 0.015]
        if not todo:
            break
    with zipfile.ZipFile("result.part", "w", zipfile.ZIP_DEFLATED) as out:
        for i in range(len(lines)):
            parts = []
            for k in (k for k in range(len(texts)) if owner[k] == i):
                parts += [best[k], np.zeros(int(0.12 * RATE), np.float32)]
            soundfile.write("line.wav", np.concatenate(parts[:-1]), RATE, subtype="PCM_16")
            out.write("line.wav", str(i))
        # Lines that never came out quite right, for a listen by hand.
        out.writestr("doubtful.json", json.dumps(sorted({owner[k] for k in todo})))
    Path("result.part").replace("result.zip")


if __name__ == "__main__":
    try:
        if sys.argv[1:] == ["run"]:
            read()
        elif sys.argv[1:] == ["setup"]:
            print("Downloading about 5 GB, plus shared software. This can take a while.", flush=True)
            print(json.dumps(setup()))
        else:
            print(json.dumps(state()))
    except Exception as exc:
        sys.exit(str(exc))
