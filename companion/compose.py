"""Write songs, remake a song in another style, or read the words of a song, with ACE-Step 1.5 (MIT).

    python3 compose.py setup    one-time download into ~/.monocut/song
    python3 compose.py state    what is installed, as JSON

Everything runs on this computer. Jobs run this file again inside its own environment.
Nothing is downloaded unless setup is started.
"""
import gc
import json
import os
import shutil
import subprocess
import sys
import tarfile
import time
import zipfile
from pathlib import Path

HOME = Path.home() / ".monocut" / "song"
MODELS = HOME / "models"
SOURCE = HOME / "source"
COMMIT = "2e59c9d00d62c86ddb3d3b779203a20663f001f7"
CODE = ("https://codeload.github.com/ACE-Step/ACE-Step-1.5/tar.gz/" + COMMIT,
        "28401ef94845acd0476798cc1a0a4b6e2b179c04b3a0833d0d5a17fd86387962")
WEIGHTS = "https://huggingface.co/ACE-Step/Ace-Step1.5/resolve/19671f406d603126926c1b7e2adc169acbcade22/"
# Each file with its SHA-256, so a changed file is refused.
FILES = {
    "Qwen3-Embedding-0.6B/added_tokens.json": "c0284b582e14987fbd3d5a2cb2bd139084371ed9acbae488829a1c900833c680",
    "Qwen3-Embedding-0.6B/chat_template.jinja": "87a2728cb8dc9fe424d624542f6060ec05a1d285ebbec578bb078900e33396b5",
    "Qwen3-Embedding-0.6B/config.json": "bb23c1607cfe059a58d8f0196cf1cebb52082b1056b8e358a579da80a5759420",
    "Qwen3-Embedding-0.6B/merges.txt": "8831e4f1a044471340f7c0a83d7bd71306a5b867e95fd870f74d0c5308a904d5",
    "Qwen3-Embedding-0.6B/model.safetensors": "0437e45c94563b09e13cb7a64478fc406947a93cb34a7e05870fc8dcd48e23fd",
    "Qwen3-Embedding-0.6B/special_tokens_map.json": "76862e765266b85aa9459767e33cbaf13970f327a0e88d1c65846c2ddd3a1ecd",
    "Qwen3-Embedding-0.6B/tokenizer.json": "def76fb086971c7867b829c23a26261e38d9d74e02139253b38aeb9df8b4b50a",
    "Qwen3-Embedding-0.6B/tokenizer_config.json": "443bfa629eb16387a12edbf92a76f6a6f10b2af3b53d87ba1550adfcf45f7fa0",
    "Qwen3-Embedding-0.6B/vocab.json": "ca10d7e9fb3ed18575dd1e277a2579c16d108e32f27439684afa0e10b1440910",
    "acestep-5Hz-lm-1.7B/added_tokens.json": "db08b66a515fb5d6acca0b3492d25bb44e0deda6241fc1113ac0679d40558c48",
    "acestep-5Hz-lm-1.7B/chat_template.jinja": "a55ee1b1660128b7098723e0abcd92caa0788061051c62d51cbe87d9cf1974d8",
    "acestep-5Hz-lm-1.7B/config.json": "73515ca4bfd86a5b56f28bf680311d1911e159c85d7f7ceb2188e310007c9010",
    "acestep-5Hz-lm-1.7B/merges.txt": "8831e4f1a044471340f7c0a83d7bd71306a5b867e95fd870f74d0c5308a904d5",
    "acestep-5Hz-lm-1.7B/model.safetensors": "f161689da73e5ecefa28ff780d51c2d92a00f056d021d7933c779ed5c6cd7db8",
    "acestep-5Hz-lm-1.7B/special_tokens_map.json": "76e233bfc357b0b03d7b6e6ba8e799244f358552575a7cdadb78d3d19106b298",
    "acestep-5Hz-lm-1.7B/tokenizer.json": "35af56c3f5cb3ea2cc578aa28a8937770981d504f183ac5c8c38baf4bbd4af4d",
    "acestep-5Hz-lm-1.7B/tokenizer_config.json": "6cd70cdd89425971794f5235562edcc608b0629a6c4686ae51a8b8c8b8ba5e95",
    "acestep-5Hz-lm-1.7B/vocab.json": "ca10d7e9fb3ed18575dd1e277a2579c16d108e32f27439684afa0e10b1440910",
    "acestep-v15-turbo/config.json": "74745ff704ea49164c3d2d1c99fc0670f3fc635a869f0aec2d1311e6a52d400a",
    "acestep-v15-turbo/configuration_acestep_v15.py": "b89870c5c7a7ce060eb0bcdbb5ffc86b0b1a324ca325a26be552ea1b42496dc5",
    "acestep-v15-turbo/model.safetensors": "3f6e0797fad420a39bd33979eb6e840e30989e34a3794e843d23b60ec6e422d7",
    "acestep-v15-turbo/modeling_acestep_v15_turbo.py": "c1ab0dd547124fee7ada449b2b86eae8201dc7d15889932643bbb67e3c982444",
    "acestep-v15-turbo/silence_latent.pt": "a778e9dd942f5e8b2c09c55370782d318834432b03dabbcdf70e6ed49ad6358b",
    "vae/config.json": "14e019904df567f26df750317a70e2bd08f9f8f3c40ff4a24c97d1cd3f20ccd2",
    "vae/diffusion_pytorch_model.safetensors": "da17edb604c40deaf09e9b24974e590d1ca83a374070e5d0884cfa4bed9a99b0",
}
# Whisper writes down the words of a song that exists already (MIT).
LISTENER = "whisper-large-v3-turbo"
HEARING = "https://huggingface.co/openai/whisper-large-v3-turbo/resolve/41f01f3fe87f28c78e2fbf8b568835947dd65ed9/"
EARS = {
    "added_tokens.json": "3c51f66c4c21f9e126970078f11ae77a78c74aee8df606ee9daba86e467108e0",
    "config.json": "c5b526b3e3cd64cd8940dabb45e8ba726629e22d8ed389c29b552f9140daf04a",
    "generation_config.json": "cce11bfe3aaa6ae9e072ea2637caaec8795e68d9b67e655a5af16ee509681a4c",
    "merges.txt": "2df2990a395e35e8dfbc7511e08c12d56018d8d04691e0133e5d63b21e154dc6",
    "normalizer.json": "bf1c507dc8724ca9cf9903640dacfb69dae2f00edee4f21ceba106a7392f26dd",
    "preprocessor_config.json": "7ccc62c6f2765af1f3b46c00c9b5894426835a05021c8b9c01eecb6dfb542711",
    "special_tokens_map.json": "baea4ea09372eb4fca86b4e4346139fd73cb807d5087e9de0948e971739c3e74",
    "tokenizer.json": "297b13372ac43916285644fb9687add3cc62ee2a1adb60da3dc25cc94c1871fd",
    "tokenizer_config.json": "844b642c73a91359722f47b35705f7174686df33d252695d8572cf9ac03a6389",
    "vocab.json": "e2aa043ef015641d363d8288e7c241c85e36a5c761fb303598e0710233344387",
    "model.safetensors": "542566a422ae4f3fd23f1ba11add198fca01bbf82e66e6a2857b3f608b1eb9d1",
}
PACKAGES = [
    "torch==2.10.0", "torchaudio==2.10.0", "transformers==4.57.6", "diffusers==0.37.1", "accelerate==1.12.0",
    "numpy==2.3.5", "scipy==1.17.0", "soundfile==0.13.1", "loguru==0.7.3", "einops==0.8.2", "numba==0.63.1",
    "vector-quantize-pytorch==1.27.20", "pytorch-wavelets==1.3.0", "pywavelets==1.9.0", "toml==0.10.2", "diskcache==5.6.3",
    # pytorch-wavelets still needs pkg_resources, which newer setuptools no longer has.
    "setuptools==80.9.0",
]
WRITER = "acestep-5Hz-lm-1.7B"
SINGER = "acestep-v15-turbo"
LONGEST = 480
# Hybrid Demucs separates the singer. Its code is part of torchaudio.
SPLITTER = "hdemucs_high_trained.pt"
SPLITTING = ("https://download.pytorch.org/torchaudio/models/hdemucs_high_trained.pt", "a004b2790d73ffeaa535db458a1a79b539dfdbafbccc31f275d07e632ebd7816")
LANGUAGES = {
    "en": "English", "ja": "Japanese", "ko": "Korean", "zh": "Chinese", "es": "Spanish", "fr": "French", "de": "German", "it": "Italian",
    "pt": "Portuguese", "ru": "Russian", "hi": "Hindi", "bn": "Bengali", "ur": "Urdu", "ar": "Arabic", "tr": "Turkish", "id": "Indonesian",
    "vi": "Vietnamese", "th": "Thai", "pl": "Polish", "nl": "Dutch",
}


def names():
    return [*FILES, *(f"{LISTENER}/{name}" for name in EARS), SPLITTER]


def state():
    from pack import ready
    done = ready(HOME) and (SOURCE / COMMIT).is_file() and all((MODELS / name).is_file() for name in names())
    return {"ready": bool(done)}


def setup():
    from pack import environment, fetch
    environment(HOME, PACKAGES, "import torch, torchaudio, transformers, diffusers, soundfile, vector_quantize_pytorch, pytorch_wavelets", 28)
    if not (SOURCE / COMMIT).is_file():
        archive = HOME / "source.tar.gz"
        fetch(*CODE, archive)
        SOURCE.mkdir(parents=True, exist_ok=True)
        with tarfile.open(archive) as pack:
            # The archive holds one folder named after the version.
            for item in pack.getmembers():
                item.name = item.name.partition("/")[2]
                if item.name.startswith("acestep/") or item.name in ("LICENSE", "pyproject.toml"):
                    pack.extract(item, SOURCE, filter="data")
        archive.unlink()
        (SOURCE / COMMIT).touch()
    for name, digest in FILES.items():
        if not (MODELS / name).is_file():
            fetch(WEIGHTS + name, digest, MODELS / name)
    for name, digest in EARS.items():
        if not (MODELS / LISTENER / name).is_file():
            fetch(HEARING + name, digest, MODELS / LISTENER / name)
    if not (MODELS / SPLITTER).is_file():
        fetch(*SPLITTING, MODELS / SPLITTER)
    return state()


def uninstall():
    for place in (MODELS, SOURCE, HOME / "env"):
        shutil.rmtree(place, ignore_errors=True)
    return state()


def number(options, name, low, high, fallback):
    value = options.get(name)
    if value in (None, ""):
        return fallback
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not low <= value <= high:
        raise ValueError(f"{name.capitalize()} has to be between {low} and {high}.")
    return value


def pieces(parts):
    """Stretches of the original to remake instead of all of it: `start` and `end` in milliseconds.

    `voice` false leaves the singer out, `low` sings an octave lower, and `band` false leaves only the keys."""
    if not isinstance(parts, list) or len(parts) > 24:
        raise ValueError("Choose at most 24 parts.")
    out = []
    for part in parts:
        part = part if isinstance(part, dict) else {}
        start, end = number(part, "start", 0, 36e5, None), number(part, "end", 0, 36e5, None)
        if start is None or end is None or not 1000 <= end - start:
            raise ValueError("A part needs a start and an end at least a second later.")
        out.append({"start": start / 1000, "end": end / 1000, "voice": part.get("voice") is not False, "low": part.get("low") is True, "band": part.get("band") is not False})
    if sum(p["end"] - p["start"] for p in out) > LONGEST:
        raise ValueError("These parts are too long together.")
    return out


def pulse(beats):
    """Times of the beats in the original, in milliseconds."""
    if not isinstance(beats, list) or len(beats) > 4000 or not all(isinstance(b, (int, float)) and not isinstance(b, bool) and 0 <= b <= 36e5 for b in beats):
        raise ValueError("These beats cannot be used.")
    return sorted(b / 1000 for b in beats)


def scenes(wanted):
    """Pieces of a score: each has a style, a length and maybe a tempo and a key."""
    if not isinstance(wanted, list) or not 1 <= len(wanted) <= 200:
        raise ValueError("A score needs 1 to 200 scenes.")
    out = []
    for scene in wanted:
        scene = scene if isinstance(scene, dict) else {}
        style, key = str(scene.get("style") or "").strip(), str(scene.get("key") or "").strip()
        if not style or len(style) > 2000 or len(key) > 20:
            raise ValueError("Every scene needs a short description of its music.")
        out.append({"style": style, "key": key, "seconds": number(scene, "seconds", 10, LONGEST, 30), "tempo": number(scene, "tempo", 30, 300, None)})
    return out


def check(options):
    """The same rules before and inside the environment."""
    words = {k: str(options.get(k) or "").strip() for k in ("about", "style", "lyrics", "language", "key")}
    if len(words["about"]) > 2000 or len(words["style"]) > 2000 or len(words["lyrics"]) > 4096 or len(words["key"]) > 20:
        raise ValueError("Shorten the description to 2000 and the lyrics to 4096 characters.")
    if words["language"] and words["language"] not in LANGUAGES:
        raise ValueError("Unknown language.")
    mode = options.get("mode")
    if mode not in ("idea", "song", "remake", "read", "score"):
        raise ValueError("Unknown song job.")
    if mode == "idea" and not words["about"]:
        raise ValueError("Describe the song first.")
    if mode in ("song", "remake") and not (words["style"] or words["lyrics"]):
        raise ValueError("Describe the sound first.")
    return {
        **words, "mode": mode, "instrumental": options.get("instrumental") is True,
        "seconds": number(options, "seconds", 10, LONGEST, None), "tempo": number(options, "tempo", 30, 300, None),
        "seed": int(number(options, "seed", 0, 2**31 - 1, 0)), "count": int(number(options, "count", 1, 4, 1)),
        "keep": number(options, "keep", 0, 1, 0.9), "pace": number(options, "pace", 0.5, 1.5, 1), "parts": pieces(options.get("parts") or []), "beats": pulse(options.get("beats") or []),
        "soft": options.get("soft") is True, "scenes": scenes(options.get("scenes")) if mode == "score" else [],
    }


def guided(want):
    """Whether a remake follows a guide. Without a singer there is nothing to separate, and other styles need the original's chords."""
    return bool(want["soft"] or want["parts"] or not want["instrumental"])


def job(options):
    """Called by the worker. Ideas and words return JSON; songs come back as numbered sounds with `song.json` in `result.zip`."""
    from pack import python
    if not state()["ready"]:
        raise ValueError("The song model is not installed yet.")
    wanted = check(options)
    if wanted["mode"] in ("remake", "read"):
        shape = ["-ac", "1", "-ar", "16000"] if wanted["mode"] == "read" else ["-ac", "2", "-ar", "48000"]
        problem = decode("input", "original.wav", *shape)
        if problem:
            raise ValueError("This song could not be read: " + problem)
    if wanted["mode"] == "remake" and guided(wanted):
        # A newer model from Extensions hears the singer more cleanly. Without one the guide separates everything itself.
        import extensions
        import stems
        entry = extensions.choose("stems")
        if entry and entry["engine"] == "roformer":
            stems.split("input", "stems", entry)
    from progress import tell
    tell({"read": "Listening for the words", "idea": "Writing the song"}.get(wanted["mode"], "Making the music"))
    done = subprocess.run([str(python(HOME)), "-I", str(Path(__file__).resolve()), "run"],
                          stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE,
                          env={**os.environ, "HF_HUB_OFFLINE": "1", "TRANSFORMERS_OFFLINE": "1", "ACESTEP_CHECKPOINTS_DIR": str(MODELS),
                               "PYTORCH_CUDA_ALLOC_CONF": "expandable_segments:True"})
    if done.returncode or not (Path("result.zip").is_file() or Path("result.json").is_file()):
        said = done.stderr.decode(errors="replace").strip()
        if "out of memory" in said:
            raise ValueError("The graphics card has too little free memory. Close other programs or exports that use it and try again.")
        raise ValueError("The song could not be made: " + said[-400:])


def times(singer, made, want):
    """The lyrics with the time of each line (LRC), read from where the model looked while it sang. Empty when that fails."""
    if want["instrumental"] or not want["lyrics"]:
        return ""
    parts = [made.get(k) for k in ("pred_latents", "encoder_hidden_states", "encoder_attention_mask", "context_latents", "lyric_token_idss")]
    if any(p is None for p in parts):
        return ""
    try:
        got = singer.get_lyric_timestamp(*(p[:1] for p in parts), total_duration_seconds=parts[0].shape[1] / 25,
                                         vocal_language=want["language"] or "en", inference_steps=8)
        return got.get("lrc_text", "") if got.get("success") else ""
    except Exception as exc:
        # The song itself is fine without them.
        print("No line times:", exc, file=sys.stderr)
        return ""


def decode(name, target, *shape):
    """Turn a sound into plain samples. Returns the reason when it could not be read."""
    done = subprocess.run(
        ["ffmpeg", "-y", "-nostdin", "-v", "error", "-protocol_whitelist", "file,pipe",
         "-format_whitelist", "wav,mp3,flac,ogg,matroska,webm,mov,mp4,m4a,3gp,3g2,mj2,aac",
         "-i", str(name), "-vn", "-t", str(LONGEST), *shape, "-c:a", "pcm_s16le", target],
        stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
    return done.stderr.decode(errors="replace")[-300:] or "unknown format" if done.returncode else ""


def listen(files, language):
    """The sung words of each file with their times, and the language that was heard."""
    import soundfile
    import torch
    from transformers import pipeline
    gpu = torch.cuda.is_available()
    ears = pipeline("automatic-speech-recognition", model=str(MODELS / LISTENER), device=0 if gpu else -1, dtype=torch.float16 if gpu else torch.float32)
    # Word times only need the decoder's attention. The library also keeps the encoder's, about 6 GB for every 30 seconds.
    encoder, encode = ears.model.model.encoder, ears.model.model.encoder.forward
    encoder.forward = lambda *args, **more: encode(*args, **{**more, "output_attentions": False})
    # Without the last three options a long instrumental part is filled with invented or repeated words.
    ways = {"temperature": (0.0, 0.2, 0.4, 0.6, 0.8, 1.0), "condition_on_prev_tokens": False, "no_speech_threshold": 0.6,
            "logprob_threshold": -1.0, "compression_ratio_threshold": 1.35}
    songs = []
    for name in files:
        sound, rate = soundfile.read(name, dtype="float32")
        # One language for the whole song, heard from its middle, where singing is more likely than at the start.
        middle = max(0, len(sound) // 2 - 15 * rate)
        seen = ears.feature_extractor(sound[middle:middle + 30 * rate], sampling_rate=rate, return_tensors="pt").input_features
        heard = ears.tokenizer.decode(ears.model.detect_language(seen.to(ears.model.device, ears.model.dtype))[0]).strip("<|> ")
        ways["language"] = language or heard
        words, at = [], 0
        # One window at a time, so a long song needs no more memory than a short one.
        while at < len(sound) - rate // 10:
            window = sound[at:at + 30 * rate]
            final = at + len(window) >= len(sound)
            with torch.inference_mode():
                got = ears({"raw": window, "sampling_rate": rate}, return_timestamps="word", generate_kwargs=ways)["chunks"]
            found, last = [], 0.0
            for part in got:
                start, end = part["timestamp"]
                # The picture of the sound is padded to 30 seconds, so times past the end are clipped.
                start = min(last if start is None else start, len(window) / rate)
                last = min(max(start + 0.05, start if end is None else end), len(window) / rate)
                found.append({"text": part["text"].strip(), "start": start, "end": last})
            # A word at the edge may be cut off, so the next window hears it again.
            kept = found if final else [w for w in found if w["end"] < 28]
            words += [{"text": w["text"], "start": round((at / rate + w["start"]) * 1000), "end": round((at / rate + w["end"]) * 1000)} for w in kept]
            if final:
                break
            # Go on after the last whole word, but always move at least ten seconds.
            at += int((max(10.0, kept[-1]["end"]) if kept and len(kept) < len(found) else 28.0) * rate)
        songs.append(invented(words))
    return songs, ways["language"]


def invented(words):
    """Leave out marks without letters, and the polite phrases Whisper makes up where nobody sings."""
    words = [w for w in words if any(c.isalnum() for c in w["text"])]
    groups = []
    for w in words:
        if groups and w["start"] - groups[-1][-1]["end"] < 1500 and not groups[-1][-1]["text"].endswith((".", "!", "?")):
            groups[-1].append(w)
        else:
            groups.append([w])
    phantom = {"thank you", "thanks", "thank you for watching", "thanks for watching", "thank you so much", "bye", "music", "outro music", "intro music", "well be right back", "please subscribe"}
    said = ["".join(c for c in " ".join(w["text"] for w in g).lower() if c.isalnum() or c == " ") for g in groups]
    return [w for g, text in zip(groups, said) if text not in phantom for w in g]


def compose():
    want = check(json.loads(Path("options").read_text(encoding="utf8")))
    if want["mode"] == "read":
        songs, language = listen(["original.wav"], want["language"])
        Path("result.json").write_text(json.dumps({"words": songs[0], "language": language}), encoding="utf8")
        return
    # Isolated mode leaves this folder out, and the model's own code is not a package here.
    sys.path[:0] = [str(Path(__file__).resolve().parent), str(SOURCE)]
    import torch
    from acestep.handler import AceStepHandler
    from acestep.inference import GenerationConfig, GenerationParams, create_sample, generate_music
    from acestep.llm_inference import LLMHandler

    remake = want["mode"] == "remake"
    gpu = torch.cuda.is_available()
    if remake and guided(want):
        from guide import guide
        guide(want, decode, MODELS / SPLITTER)
        gc.collect()
        if gpu:
            torch.cuda.empty_cache()
    memory = torch.cuda.get_device_properties(0).total_memory / 1024**3 if gpu else 0
    # Below 16 GB the parts take turns on the graphics card.
    turns = gpu and memory < 15.5

    def words():
        writer = LLMHandler()
        if want["mode"] != "remake":
            said, good = writer.initialize(checkpoint_dir=str(MODELS), lm_model_path=WRITER, backend="pt", device="auto", offload_to_cpu=turns)
            if not good:
                raise ValueError(said)
        return writer

    def voice():
        singer = AceStepHandler()
        said, good = singer.initialize_service(project_root=str(HOME), config_path=SINGER, device="auto", offload_to_cpu=turns)
        if not good:
            raise ValueError(said)
        return singer

    writer = words()
    if want["mode"] == "idea":
        # The language option only labels the song; the writer follows it when the request says so too.
        about = want["about"] + (f"\nThe vocals and lyrics are in {LANGUAGES[want['language']]}." if want["language"] and not want["instrumental"] else "")
        got = create_sample(writer, about, instrumental=want["instrumental"], vocal_language=want["language"] or None)
        if not got.success:
            raise ValueError(got.error or got.status_message)
        Path("result.json").write_text(json.dumps({
            "style": got.caption, "lyrics": "" if got.instrumental else got.lyrics, "tempo": got.bpm, "key": got.keyscale,
            "seconds": got.duration, "language": got.language, "instrumental": bool(got.instrumental)}), encoding="utf8")
        return
    singer = voice()
    if want["mode"] == "score":
        from progress import tell
        made, parts = [], []
        for i, scene in enumerate(want["scenes"]):
            for again in range(3):
                tell(f"Piece {i + 1} of {len(want['scenes'])}", i / len(want["scenes"]))
                got = generate_music(singer, writer, GenerationParams(
                    task_type="text2music", caption=scene["style"], lyrics="[Instrumental]", instrumental=True, vocal_language="unknown",
                    bpm=scene["tempo"] and int(scene["tempo"]), keyscale=scene["key"], duration=scene["seconds"], inference_steps=8, shift=3.0, thinking=True),
                    GenerationConfig(batch_size=1, use_random_seed=False, seeds=[(want["seed"] + i) % 2**31], audio_format="flac"), save_dir="made")
                if (got.success and got.audios) or again == 2:
                    break
                # Another program took the memory, which leaves the models half on the card. Load them again after a moment.
                del singer, writer
                gc.collect()
                if gpu:
                    torch.cuda.empty_cache()
                time.sleep(15 * (again + 1))
                writer, singer = words(), voice()
            if not got.success or not got.audios:
                # The finished pieces are kept; the editor asks for the others again.
                if made:
                    print(got.error or got.status_message, file=sys.stderr)
                    break
                raise ValueError(got.error or got.status_message)
            # A scene gets four seconds of room for its fades. The music has to reach into them.
            touch(got.audios[0]["path"], scene["seconds"] - 2.5)
            parts.append(Path(got.audios[0]["path"]))
            made.append({"seed": want["seed"] + i, "tempo": scene["tempo"], "key": scene["key"], "timed": ""})
        return bundle(parts, made)
    params = GenerationParams(
        task_type="text2music" if not remake else "cover-nofsq" if want["soft"] else "cover", src_audio="original.wav" if remake else None, audio_cover_strength=want["keep"],
        caption=want["style"], lyrics="[Instrumental]" if want["instrumental"] else want["lyrics"], instrumental=want["instrumental"],
        vocal_language=want["language"] or "unknown", bpm=want["tempo"] and int(want["tempo"]), keyscale=want["key"],
        duration=-1 if remake or not want["seconds"] else want["seconds"], inference_steps=8, shift=3.0, thinking=not remake)
    seeds = [want["seed"] + i for i in range(want["count"])]
    made, parts = [], []
    for seed in seeds:
        # One at a time: two long songs together do not fit on common cards.
        got = generate_music(singer, writer, params, GenerationConfig(batch_size=1, use_random_seed=False, seeds=[seed], audio_format="flac"), save_dir="made")
        if not got.success or not got.audios:
            raise ValueError(got.error or got.status_message)
        if want["instrumental"]:
            touch(got.audios[0]["path"])
        known = got.extra_outputs.get("lm_metadata") or {}
        parts.append(Path(got.audios[0]["path"]))
        made.append({"seed": seed, "tempo": known.get("bpm") or want["tempo"], "key": known.get("keyscale") or want["key"],
                     "timed": times(singer, got.extra_outputs, want)})
    if want["lyrics"] and not want["instrumental"]:
        # Hearing the finished song gives better line times than the model's own. Make room for the listener first.
        del singer, writer, got
        gc.collect()
        if gpu:
            torch.cuda.empty_cache()
        try:
            for i, path in enumerate(parts):
                decode(path, f"take{i}.wav", "-ac", "1", "-ar", "16000")
            for take, words in zip(made, listen([f"take{i}.wav" for i in range(len(parts))], want["language"])[0]):
                take["words"] = words
        except Exception as exc:
            print("The takes were not timed:", exc, file=sys.stderr)
    bundle(parts, made)


def touch(path, seconds=None):
    """Small faults are repaired; without the repair the piece is still music."""
    try:
        from finish import finish
        finish(path, seconds)
    except Exception as exc:
        print("Not finished:", exc, file=sys.stderr)


def bundle(parts, made):
    with zipfile.ZipFile("result.part", "w", zipfile.ZIP_STORED) as out:
        for i, path in enumerate(parts):
            out.write(path, f"{i}.flac")
        out.writestr("song.json", json.dumps(made))
    Path("result.part").replace("result.zip")


if __name__ == "__main__":
    try:
        if sys.argv[1:] == ["run"]:
            compose()
        elif sys.argv[1:] == ["setup"]:
            print("Downloading about 12 GB, plus shared software. This can take a while.", flush=True)
            print(json.dumps(setup()))
        else:
            print(json.dumps(state()))
    except Exception as exc:
        sys.exit(str(exc))
